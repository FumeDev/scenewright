//! Milestone 0 spikes: shared GPU plumbing.
//!
//! `Gpu`        — headless wgpu device.
//! `Nv12Sink`   — converts an RGBA8 texture to packed NV12 on the GPU (one compute dispatch),
//!                reads it back through a ring of staging buffers, and streams it to an encoder.

pub mod kernel;
pub mod script;
pub mod text;

use std::io::Write;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::Arc;
use std::thread::JoinHandle;

use anyhow::{Context, Result};

pub struct Gpu {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub adapter_info: wgpu::AdapterInfo,
}

impl Gpu {
    pub fn new() -> Result<Self> {
        pollster::block_on(async {
            let instance = wgpu::Instance::default();
            let adapter = instance
                .request_adapter(&wgpu::RequestAdapterOptions {
                    power_preference: wgpu::PowerPreference::HighPerformance,
                    ..Default::default()
                })
                .await
                .context("no GPU adapter")?;
            let (device, queue) = adapter
                .request_device(&wgpu::DeviceDescriptor {
                    label: Some("scenewright"),
                    required_features: wgpu::Features::empty(),
                    required_limits: adapter.limits(),
                    ..Default::default()
                })
                .await
                .context("request_device")?;
            Ok(Self { device, queue, adapter_info: adapter.get_info() })
        })
    }

    /// Block until everything submitted so far has finished on the GPU.
    pub fn wait_idle(&self) {
        let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
    }

    /// Render target usable by Vello (storage), render passes, sampling and readback.
    pub fn create_target(&self, width: u32, height: u32, label: &str) -> wgpu::Texture {
        self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::STORAGE_BINDING
                | wgpu::TextureUsages::RENDER_ATTACHMENT
                | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Encoder {
    /// Discard frames after readback (measures render + readback only).
    None,
    /// libx264 -preset veryfast -crf 18
    X264,
    /// h264_videotoolbox (hardware)
    VideoToolbox,
}

impl Encoder {
    pub fn parse(s: &str) -> Result<Self> {
        Ok(match s {
            "none" => Self::None,
            "x264" => Self::X264,
            "vt" | "videotoolbox" => Self::VideoToolbox,
            other => anyhow::bail!("unknown encoder {other:?}; use none | x264 | vt"),
        })
    }
}

const NV12_WGSL: &str = r#"
struct Params { w: u32, h: u32 }
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> dst: array<u32>;
@group(0) @binding(2) var<uniform> params: Params;

// BT.709, limited range. Input is display-referred R'G'B'.
fn y8(c: vec3f) -> u32 {
    let y = 0.062745 + dot(c, vec3f(0.182586, 0.614231, 0.062007));
    return u32(clamp(y, 0.0, 1.0) * 255.0 + 0.5);
}
fn cbcr8(c: vec3f) -> vec2u {
    let cb = 0.501961 + dot(c, vec3f(-0.100644, -0.338572, 0.439216));
    let cr = 0.501961 + dot(c, vec3f(0.439216, -0.398942, -0.040274));
    return vec2u(clamp(vec2f(cb, cr), vec2f(0.0), vec2f(1.0)) * 255.0 + 0.5);
}

// One invocation writes one u32 = 4 output bytes.
// Rows [0, h) are luma; rows [h, h + h/2) are interleaved chroma.
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let wq = params.w / 4u;
    if (id.x >= wq) { return; }
    if (id.y < params.h) {
        var word = 0u;
        for (var i = 0u; i < 4u; i++) {
            let c = textureLoad(src, vec2u(id.x * 4u + i, id.y), 0).rgb;
            word |= y8(c) << (8u * i);
        }
        dst[id.y * wq + id.x] = word;
    } else if (id.y < params.h + params.h / 2u) {
        let row = id.y - params.h;
        var word = 0u;
        for (var k = 0u; k < 2u; k++) {
            let px = vec2u((id.x * 2u + k) * 2u, row * 2u);
            let c = (textureLoad(src, px, 0).rgb
                   + textureLoad(src, px + vec2u(1u, 0u), 0).rgb
                   + textureLoad(src, px + vec2u(0u, 1u), 0).rgb
                   + textureLoad(src, px + vec2u(1u, 1u), 0).rgb) * 0.25;
            let uv = cbcr8(c);
            word |= (uv.x | (uv.y << 8u)) << (16u * k);
        }
        dst[params.h * wq + row * wq + id.x] = word;
    }
}
"#;

struct Slot {
    buffer: wgpu::Buffer,
    ready: Arc<AtomicBool>,
}

/// GPU RGBA → NV12 conversion, pipelined readback, and an encoder process.
pub struct Nv12Sink {
    width: u32,
    height: u32,
    pipeline: wgpu::ComputePipeline,
    bind_group: wgpu::BindGroup,
    packed: wgpu::Buffer,
    size: u64,
    slots: Vec<Slot>,
    /// Slot indices with a readback in flight, oldest first.
    pending: std::collections::VecDeque<usize>,
    next_slot: usize,
    tx: Option<SyncSender<Vec<u8>>>,
    writer: Option<JoinHandle<Result<()>>>,
    child: Option<Child>,
    pub frames_out: u64,
}

impl Nv12Sink {
    /// `source` is the RGBA8 texture that will hold each finished frame.
    pub fn new(
        gpu: &Gpu,
        source: &wgpu::Texture,
        fps: u32,
        encoder: Encoder,
        out_path: &str,
        ring: usize,
    ) -> Result<Self> {
        let (width, height) = (source.width(), source.height());
        anyhow::ensure!(width % 4 == 0 && height % 2 == 0, "width must be a multiple of 4 and height even");
        let size = (width as u64) * (height as u64) * 3 / 2;
        let device = &gpu.device;

        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("nv12"),
            source: wgpu::ShaderSource::Wgsl(NV12_WGSL.into()),
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("nv12"),
            layout: None,
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        let packed = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("nv12-packed"),
            size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let params = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("nv12-params"),
            size: 8,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        gpu.queue.write_buffer(&params, 0, bytemuck::cast_slice(&[width, height]));
        let view = source.create_view(&Default::default());
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("nv12"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) },
                wgpu::BindGroupEntry { binding: 1, resource: packed.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: params.as_entire_binding() },
            ],
        });
        let slots = (0..ring.max(1))
            .map(|i| Slot {
                buffer: device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some(&format!("nv12-staging-{i}")),
                    size,
                    usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                }),
                ready: Arc::new(AtomicBool::new(false)),
            })
            .collect();

        let (mut child, mut tx, mut writer) = (None, None, None);
        if encoder != Encoder::None {
            let mut cmd = Command::new("ffmpeg");
            cmd.args(["-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "nv12"])
                .args(["-s", &format!("{width}x{height}"), "-r", &fps.to_string(), "-i", "-"]);
            match encoder {
                Encoder::X264 => {
                    let preset = std::env::var("SW_X264_PRESET").unwrap_or_else(|_| "veryfast".into());
                    cmd.args(["-c:v", "libx264", "-preset", &preset, "-crf", "18"])
                }
                Encoder::VideoToolbox => cmd.args(["-c:v", "h264_videotoolbox", "-b:v", "12M"]),
                Encoder::None => unreachable!(),
            };
            cmd.args(["-pix_fmt", "yuv420p", "-color_range", "tv", "-colorspace", "bt709"])
                .args(["-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", out_path])
                .stdin(Stdio::piped());
            let mut c = cmd.spawn().context("failed to start ffmpeg")?;
            let mut stdin = c.stdin.take().unwrap();
            let (s, r) = sync_channel::<Vec<u8>>(8);
            writer = Some(std::thread::spawn(move || -> Result<()> {
                for frame in r {
                    stdin.write_all(&frame)?;
                }
                Ok(())
            }));
            tx = Some(s);
            child = Some(c);
        }

        Ok(Self {
            width, height, pipeline, bind_group, packed, size, slots,
            pending: Default::default(), next_slot: 0, tx, writer, child, frames_out: 0,
        })
    }

    /// Queue the current contents of the source texture as the next video frame.
    /// Never stalls the GPU unless the readback ring is full.
    pub fn push_frame(&mut self, gpu: &Gpu) -> Result<()> {
        if self.pending.len() == self.slots.len() {
            self.drain_one(gpu, true)?;
        }
        let slot_index = self.next_slot;
        self.next_slot = (self.next_slot + 1) % self.slots.len();

        let mut enc = gpu.device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_compute_pass(&Default::default());
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &self.bind_group, &[]);
            pass.dispatch_workgroups((self.width / 4).div_ceil(8), (self.height * 3 / 2).div_ceil(8), 1);
        }
        let slot = &self.slots[slot_index];
        enc.copy_buffer_to_buffer(&self.packed, 0, &slot.buffer, 0, self.size);
        gpu.queue.submit([enc.finish()]);

        slot.ready.store(false, Ordering::Release);
        let ready = slot.ready.clone();
        slot.buffer.slice(..).map_async(wgpu::MapMode::Read, move |r| {
            r.expect("map failed");
            ready.store(true, Ordering::Release);
        });
        self.pending.push_back(slot_index);

        // Opportunistically hand finished frames to the encoder without blocking.
        let _ = gpu.device.poll(wgpu::PollType::Poll);
        while self.drain_one(gpu, false)? {}
        Ok(())
    }

    /// Emit the oldest pending frame if it is mapped. With `block`, wait for it.
    fn drain_one(&mut self, gpu: &Gpu, block: bool) -> Result<bool> {
        let Some(&idx) = self.pending.front() else { return Ok(false) };
        let slot = &self.slots[idx];
        if !slot.ready.load(Ordering::Acquire) {
            if !block {
                return Ok(false);
            }
            while !slot.ready.load(Ordering::Acquire) {
                let _ = gpu.device.poll(wgpu::PollType::wait_indefinitely());
            }
        }
        if let Some(tx) = &self.tx {
            let data = slot.buffer.slice(..).get_mapped_range()?.to_vec();
            tx.send(data).ok().context("encoder exited early")?;
        } else {
            // Touch the data so the readback cost is real even when discarding.
            let view = slot.buffer.slice(..).get_mapped_range()?;
            std::hint::black_box(view[view.len() / 2]);
        }
        slot.buffer.unmap();
        self.pending.pop_front();
        self.frames_out += 1;
        Ok(true)
    }

    /// Flush every pending frame and wait for the encoder to finish the file.
    pub fn finish(mut self, gpu: &Gpu) -> Result<()> {
        while self.drain_one(gpu, true)? {}
        drop(self.tx.take());
        if let Some(w) = self.writer.take() {
            w.join().expect("writer thread panicked")?;
        }
        if let Some(mut c) = self.child.take() {
            let status = c.wait()?;
            anyhow::ensure!(status.success(), "ffmpeg exited with {status}");
        }
        Ok(())
    }
}

/// Tiny flag parser: `--key value` pairs.
pub fn arg(name: &str, default: &str) -> String {
    let args: Vec<String> = std::env::args().collect();
    args.iter()
        .position(|a| a == name)
        .and_then(|i| args.get(i + 1).cloned())
        .unwrap_or_else(|| default.to_string())
}
