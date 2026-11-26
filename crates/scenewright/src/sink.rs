//! Getting pictures out: display transform, GPU NV12 conversion, pipelined readback, encoder.

use std::io::Write;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::Arc;
use std::thread::JoinHandle;

use anyhow::{Context, Result};

use crate::gpu::Gpu;

/// Display transform: linear premultiplied RGBA (any size) → sRGB-encoded RGBA8 over black.
pub struct Present {
    pipeline: wgpu::RenderPipeline,
    sampler: wgpu::Sampler,
    pub target: wgpu::Texture,
    view: wgpu::TextureView,
}

const PRESENT_WGSL: &str = r#"
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return V(vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0), p);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
    // Premultiplied over black is just the color. NaN and negatives become 0.
    let c = max(textureSampleLevel(src, samp, v.uv, 0.0).rgb, vec3f(0.0));
    let lin = min(c, vec3f(1.0));
    let enc = select(1.055 * pow(lin, vec3f(1.0 / 2.4)) - 0.055, lin * 12.92, lin <= vec3f(0.0031308));
    return vec4f(enc, 1.0);
}
"#;

impl Present {
    /// An 8-bit display picture (for PNGs).
    pub fn new(gpu: &Gpu, width: u32, height: u32) -> Self {
        Self::with_format(gpu, width, height, wgpu::TextureFormat::Rgba8Unorm)
    }

    /// A display picture kept in floating point: video frames are rounded to 8 bits only once,
    /// in the conversion to YUV, where the rounding is dithered.
    pub fn for_video(gpu: &Gpu, width: u32, height: u32) -> Self {
        Self::with_format(gpu, width, height, wgpu::TextureFormat::Rgba16Float)
    }

    fn with_format(gpu: &Gpu, width: u32, height: u32, format: wgpu::TextureFormat) -> Self {
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("present"),
            source: wgpu::ShaderSource::Wgsl(PRESENT_WGSL.into()),
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("present"),
            layout: None,
            vertex: wgpu::VertexState { module: &module, entry_point: Some("vs"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState { module: &module, entry_point: Some("fs"), targets: &[Some(format.into())], compilation_options: Default::default() }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let target = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("display"),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = target.create_view(&Default::default());
        Self { pipeline, sampler, target, view }
    }

    pub fn size(&self) -> (u32, u32) {
        (self.target.width(), self.target.height())
    }

    /// Draw `src` into the display texture.
    pub fn draw(&self, gpu: &Gpu, src: &wgpu::TextureView) {
        let bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("present"),
            layout: &self.pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(src) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&self.sampler) },
            ],
        });
        let mut enc = gpu.device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("present"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &self.view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
                })],
                ..Default::default()
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &bind, &[]);
            pass.draw(0..3, 0..1);
        }
        gpu.queue.submit([enc.finish()]);
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Quality {
    /// Fastest encode, larger file. For iteration.
    Draft,
    /// Default delivery quality.
    Final,
    /// Slower, smaller, cleaner.
    High,
    /// Hardware encoder (VideoToolbox).
    Hardware,
}

impl Quality {
    pub fn parse(s: &str) -> Result<Self> {
        Ok(match s {
            "draft" => Self::Draft,
            "final" => Self::Final,
            "high" => Self::High,
            "hardware" | "hw" => Self::Hardware,
            other => anyhow::bail!("unknown quality {other:?}; use draft | final | high | hardware"),
        })
    }
}

const NV12_WGSL: &str = r#"
struct Params { w: u32, h: u32, dither: u32, pad: u32 }
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> dst: array<u32>;
@group(0) @binding(2) var<uniform> params: Params;

// Where to round between two 8-bit levels: a fixed fine pattern in 0..1, different at every
// pixel ("interleaved gradient noise"). Rounding everything at 0.5 turns a smooth dark gradient
// into visible steps; rounding at a varying threshold spreads each step into an even mix of
// the two levels, which the eye (and the encoder) reads as the smooth gradient it is.
fn threshold(px: vec2u) -> f32 {
    if (params.dither == 0u) { return 0.5; }
    return fract(52.9829189 * fract(0.06711056 * f32(px.x) + 0.00583715 * f32(px.y)));
}

// BT.709, limited range. Input is display-referred R'G'B'.
fn y8(c: vec3f, px: vec2u) -> u32 {
    let y = 0.062745 + dot(c, vec3f(0.182586, 0.614231, 0.062007));
    return u32(clamp(y, 0.0, 1.0) * 255.0 + threshold(px));
}
fn cbcr8(c: vec3f, px: vec2u) -> vec2u {
    let cb = 0.501961 + dot(c, vec3f(-0.100644, -0.338572, 0.439216));
    let cr = 0.501961 + dot(c, vec3f(0.439216, -0.398942, -0.040274));
    return vec2u(clamp(vec2f(cb, cr), vec2f(0.0), vec2f(1.0)) * 255.0 + vec2f(threshold(px + vec2u(29u, 71u)), threshold(px + vec2u(113u, 37u))));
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
            let px = vec2u(id.x * 4u + i, id.y);
            word |= y8(textureLoad(src, px, 0).rgb, px) << (8u * i);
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
            let uv = cbcr8(c, px / 2u);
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

/// GPU RGBA8 → packed NV12 in one compute dispatch, a ring of staging buffers, and ffmpeg.
pub struct VideoSink {
    width: u32,
    height: u32,
    pipeline: wgpu::ComputePipeline,
    bind_group: wgpu::BindGroup,
    packed: wgpu::Buffer,
    size: u64,
    slots: Vec<Slot>,
    pending: std::collections::VecDeque<usize>,
    next_slot: usize,
    tx: Option<SyncSender<Vec<u8>>>,
    writer: Option<JoinHandle<Result<()>>>,
    child: Option<Child>,
    pub frames: u64,
}

impl VideoSink {
    /// `display` is the RGBA8 texture each finished frame is presented into.
    /// `audio` is an optional WAV file to mux in as the soundtrack.
    pub fn new(gpu: &Gpu, display: &wgpu::Texture, fps: f64, quality: Quality, out_path: &str, audio: Option<&std::path::Path>) -> Result<Self> {
        let (width, height) = (display.width(), display.height());
        anyhow::ensure!(width % 4 == 0 && height % 2 == 0, "output width must be a multiple of 4 and height even, got {width}x{height}");
        let size = (width as u64) * (height as u64) * 3 / 2;
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("nv12"), source: wgpu::ShaderSource::Wgsl(NV12_WGSL.into()) });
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
            size: 16,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        // SW_NO_DITHER=1 switches the dithering off, for comparisons.
        let dither = u32::from(std::env::var_os("SW_NO_DITHER").is_none());
        gpu.queue.write_buffer(&params, 0, bytemuck::cast_slice(&[width, height, dither, 0]));
        let view = display.create_view(&Default::default());
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("nv12"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) },
                wgpu::BindGroupEntry { binding: 1, resource: packed.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: params.as_entire_binding() },
            ],
        });
        let slots = (0..6)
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

        if let Some(dir) = std::path::Path::new(out_path).parent() {
            if !dir.as_os_str().is_empty() {
                std::fs::create_dir_all(dir)?;
            }
        }
        // The frames are already BT.709 limited-range NV12. Saying so on the INPUT side means
        // ffmpeg passes them to the encoder untouched: no swscale pass (which is slower, and
        // crashes at some sizes in ffmpeg 9.0).
        let color = ["-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"];
        let mut cmd = Command::new("ffmpeg");
        cmd.args(["-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "nv12"])
            .args(["-s", &format!("{width}x{height}"), "-r", &format!("{fps}")])
            .args(color)
            .args(["-i", "-"]);
        if let Some(wav) = audio {
            cmd.arg("-i").arg(wav).args(["-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "192k"]);
        }
        match quality {
            Quality::Draft => cmd.args(["-c:v", "libx264", "-preset", "ultrafast", "-crf", "20"]),
            // Dark, smooth pictures are where H.264 shows: `aq-mode 3` gives dark areas their
            // share of the bits, and the quality level is set where the measured crawl in a
            // path-traced floor stops improving much (see PLAN.md, "output").
            Quality::Final => cmd.args(["-c:v", "libx264", "-preset", "veryfast", "-crf", "14", "-aq-mode", "3"]),
            Quality::High => cmd.args(["-c:v", "libx264", "-preset", "medium", "-crf", "12", "-aq-mode", "3"]),
            Quality::Hardware => cmd.args(["-c:v", "h264_videotoolbox", "-b:v", "12M"]),
        };
        cmd.args(["-pix_fmt", "nv12"]).args(color).args(["-movflags", "+faststart", out_path]).stdin(Stdio::piped());
        let mut child = cmd.spawn().context("failed to start ffmpeg (is it installed and on PATH?)")?;
        let mut stdin = child.stdin.take().unwrap();
        let (tx, rx) = sync_channel::<Vec<u8>>(8);
        // SW_DUMP_NV12=path also saves the raw frames exactly as the encoder gets them (for testing encoder settings).
        let mut dump = match std::env::var_os("SW_DUMP_NV12") {
            Some(path) => Some(std::fs::File::create(&path).with_context(|| format!("cannot write {}", std::path::Path::new(&path).display()))?),
            None => None,
        };
        let writer = std::thread::spawn(move || -> Result<()> {
            for frame in rx {
                stdin.write_all(&frame)?;
                if let Some(file) = &mut dump {
                    file.write_all(&frame)?;
                }
            }
            Ok(())
        });

        Ok(Self {
            width, height, pipeline, bind_group, packed, size, slots,
            pending: Default::default(), next_slot: 0, tx: Some(tx), writer: Some(writer), child: Some(child), frames: 0,
        })
    }

    /// Queue the display texture's current contents as the next frame. Stalls the GPU only when
    /// the readback ring is full.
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
            // An error here means the buffer was dropped mid-flight (the render was aborted).
            if r.is_ok() {
                ready.store(true, Ordering::Release);
            }
        });
        self.pending.push_back(slot_index);

        let _ = gpu.device.poll(wgpu::PollType::Poll);
        while self.drain_one(gpu, false)? {}
        Ok(())
    }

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
        let data = slot.buffer.slice(..).get_mapped_range()?.to_vec();
        slot.buffer.unmap();
        if let Some(tx) = &self.tx {
            if tx.send(data).is_err() {
                let status = self.child.take().and_then(|mut c| c.wait().ok());
                anyhow::bail!(
                    "ffmpeg stopped accepting frames after {} frame(s){}",
                    self.frames,
                    status.map(|s| format!(" ({s})")).unwrap_or_default()
                );
            }
        }
        self.pending.pop_front();
        self.frames += 1;
        Ok(true)
    }

    /// Flush pending frames and wait for the encoder to finish writing the file.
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
