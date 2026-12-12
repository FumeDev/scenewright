//! The executor: compiles a graph into GPU resources and renders any frame of it.
//!
//! Conventions every kernel can rely on:
//!   - textures hold premultiplied, scene-linear RGBA (16-bit float by default);
//!   - `sw.resolution` is the node's logical size in video pixels, independent of preview scale;
//!   - nodes run in declaration order; stateful nodes (compute, feedback) advance one frame at a
//!     time from frame 0, so every frame is reproducible and seekable.

mod shutter;

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use crate::clock::Instant;

use anyhow::Result;
use vello::peniko::Color;
use vello::{AaConfig, AaSupport, RenderParams, RendererOptions, Scene};

use crate::diag::{suggest, Diagnostic, Failure, Severity};
use crate::gpu::Gpu;
use crate::graph::{bind_output, bind_target, Blend, Cull, Format, Graph, Node, NodeKind, Signal, Target, Topology};
use crate::media::ClipDecoder;
use crate::vector::{Fonts, ItemState, Prepared};
use crate::wgsl::{compile_kernel, pack_param, CompiledKernel, FieldInfo, KernelKind, ParamInfo, ResourceKind, Scalar};

const FRAME_UNIFORM_BYTES: u64 = 48;

/// Straight-alpha linear (decoded by the sRGB view) → premultiplied linear.
const VECTOR_RESOLVE_WGSL: &str = r#"
@group(0) @binding(0) var src: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let c = textureLoad(src, vec2u(pos.xy), 0);
    return vec4f(c.rgb * c.a, c.a);
}
"#;

/// Copies a texture texel for texel (sample accumulation target → the node's own texture).
const COPY_WGSL: &str = r#"
@group(0) @binding(0) var src: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    return textureLoad(src, vec2u(pos.xy), 0);
}
"#;

/// A buffer whose rows are signals: one (row, field, signal) cell per value to write.
struct Live {
    cells: Vec<(usize, FieldInfo, Signal)>,
    scratch: Vec<u8>,
    stride: usize,
    /// During one frame's shutter: the cells that move enough to matter, and the bytes they span.
    /// The rest hold still for the frame (a crowd's bob moves millimeters in 1/60 s).
    moving: Option<(Vec<usize>, std::ops::Range<usize>)>,
}

/// How far a value may move across a shutter and still be held still for the frame: 1 cm, 0.01°,
/// or 1% of a color — nothing a viewer could see as blur.
const STILL: f64 = 0.01;

/// Test the ends, middle and interior knots. A point on a spinning object
/// may return to the same place at all three regular probe times.
fn moves(sig: &Signal, t0: f64, t1: f64) -> bool {
    if matches!(sig, Signal::Const(_)) {
        return false;
    }
    let (a, m, b) = (sig.eval(t0), sig.eval((t0 + t1) / 2.0), sig.eval(t1));
    if a.iter().zip(&m).chain(a.iter().zip(&b)).any(|(x, y)| (x - y).abs() > STILL) {
        return true;
    }
    match sig {
        Signal::Sampled { sampled, rate, start, dims } => {
            // Only look within this shutter, regardless of the film's length.
            let d = (*dims).max(1);
            let first = ((t0 - start) * rate).ceil() as usize;
            let end = (((t1 - start) * rate).ceil() as usize).min(sampled.len() / d);
            (first..end).any(|i| a.iter().zip(&sampled[i * d..]).any(|(x, y)| (*x - *y as f64).abs() > STILL))
        }
        Signal::Keys { keys, r#loop } => {
            // Once a loop wraps, original key times no longer bound the interval.
            if *r#loop != crate::graph::Loop::None && keys.last().is_some_and(|last| t1 > last.0) {
                return true;
            }
            let first = keys.partition_point(|k| k.0 <= t0);
            keys[first..].iter().take_while(|k| k.0 < t1)
                .any(|k| (0..a.len().min(k.1.len())).any(|i| (a[i] - k.1.get(i)).abs() > STILL))
        }
        Signal::Const(_) => false,
    }
}

#[test]
fn shutter_detects_motion_between_coincident_probes() {
    let orbit = Signal::Sampled {
        sampled: vec![0., 0., 1., 0., 0., 0., -1., 0., 0., 0.],
        start: 2.0, rate: 240.0, dims: 2,
    };
    assert!(moves(&orbit, 2.0, 2.0 + 1.0 / 60.0));
    assert!(!moves(&orbit, 1.0, 2.0));
    assert!(!moves(&orbit, 2.1, 2.2));
    let pulse: Signal = serde_json::from_str(r#"{"keys":[[0,0],[0.001,1],[0.002,0]]}"#).unwrap();
    assert!(moves(&pulse, 0.0, 1.0 / 60.0));
    assert!(!moves(&pulse, 1.0, 2.0));
}

impl Live {
    /// Write constant cells into the scratch once and keep only the ones that change: a crowd of
    /// 47 000 still copies is then nothing to re-evaluate per frame.
    fn new(cells: Vec<(usize, FieldInfo, Signal)>, bytes: usize, stride: usize) -> Live {
        let (fixed, cells): (Vec<_>, Vec<_>) = cells.into_iter().partition(|(_, _, s)| matches!(s, Signal::Const(_)));
        let mut l = Live { cells: fixed, scratch: vec![0u8; bytes], stride, moving: None };
        l.fill(0.0, None);
        l.cells = cells;
        l
    }
    fn write(&mut self, gpu: &Gpu, buffer: &wgpu::Buffer, t: f64) {
        match self.moving.take() {
            Some((cells, span)) => {
                self.fill(t, Some(&cells));
                if !span.is_empty() {
                    gpu.queue.write_buffer(buffer, span.start as u64, &self.scratch[span.clone()]);
                }
                self.moving = Some((cells, span));
            }
            None => {
                self.fill(t, None);
                gpu.queue.write_buffer(buffer, 0, &self.scratch);
            }
        }
    }
    /// Start a frame's shutter, `t0` to `t1`: everything written at its middle, and from here on
    /// `write` updates only what moves enough to be seen as blur.
    fn begin_shutter(&mut self, gpu: &Gpu, buffer: &wgpu::Buffer, t0: f64, t1: f64) {
        self.moving = None;
        self.write(gpu, buffer, (t0 + t1) / 2.0);
        let cells: Vec<usize> = (0..self.cells.len()).filter(|&c| moves(&self.cells[c].2, t0, t1)).collect();
        let span = cells.iter().fold(usize::MAX..0, |r, &c| {
            let (row, f, _) = &self.cells[c];
            let o = row * self.stride + f.offset as usize;
            r.start.min(o)..r.end.max(o + f.components as usize * 4)
        });
        let span = if span.start < span.end { span.start / 4 * 4..span.end.div_ceil(4) * 4 } else { 0..0 };
        self.moving = Some((cells, span));
    }
    fn end_shutter(&mut self) {
        self.moving = None;
    }
    fn fill(&mut self, t: f64, only: Option<&[usize]>) {
        let all: Vec<usize>;
        let which = match only {
            Some(w) => w,
            None => {
                all = (0..self.cells.len()).collect();
                &all
            }
        };
        for &c in which {
            let (row, f, sig) = &self.cells[c];
            let v = sig.eval(t);
            for c in 0..f.components as usize {
                let x = v.get(c).copied().unwrap_or(0.0);
                let o = row * self.stride + f.offset as usize + c * 4;
                let b = match f.scalar {
                    Scalar::F32 => (x as f32).to_le_bytes(),
                    Scalar::I32 => (x as i32).to_le_bytes(),
                    Scalar::U32 => (x as u32).to_le_bytes(),
                };
                self.scratch[o..o + 4].copy_from_slice(&b);
            }
        }
    }
}

/// The GPU's ray-tracing structure of a buffer of objects (`rays` on a buffer node): one
/// bottom-level structure per distinct mesh, and a top level holding one instance per row.
struct World {
    tlas: wgpu::Tlas,
    blas: Vec<wgpu::Blas>,
    /// Moving meshes: (which blas, the buffer node its corners come from, that buffer, its size).
    dynamic: Vec<(usize, usize, wgpu::Buffer, wgpu::BlasTriangleGeometrySizeDescriptor)>,
    /// Per row: which `blas`, the mask while visible, and the signals that place it
    /// (position, offset, rotate, scale, visible).
    rows: Vec<(usize, u8, [Signal; 5])>,
    /// The instances as last built (12 transform numbers and the mask per row).
    built: Vec<f32>,
    /// During one frame's shutter: the rows that move enough to matter (see `Live::moving`).
    moving: Option<Vec<usize>>,
}

impl World {
    /// Rebuild the structures of moving meshes from the corners just written, and the top level
    /// over them, recorded into `enc` after the kernel that wrote them.
    fn rebuild_dynamic(&mut self, enc: &mut wgpu::CommandEncoder, written: &[usize], time:f64) {
        if !self.dynamic.iter().any(|d|written.contains(&d.1)){return;}
        // A dynamic BLAS rebuild may be encoded before the live object buffer.
        // Snapshot the current frame's instances here. Otherwise that earlier
        // command can overwrite the newer TLAS submitted by update() on a seek.
        self.place_at(time);
        let parts: Vec<_> = self.dynamic.iter().filter(|d| written.contains(&d.1)).collect();
        let entries: Vec<wgpu::BlasBuildEntry> = parts
            .iter()
            .map(|(b, _, buffer, size)| wgpu::BlasBuildEntry {
                blas: &self.blas[*b],
                geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                    size,
                    vertex_buffer: buffer,
                    first_vertex: 0,
                    vertex_stride: 12,
                    index_buffer: None,
                    first_index: None,
                    transform_buffer: None,
                    transform_buffer_offset: None,
                }]),
            })
            .collect();
        enc.build_acceleration_structures(entries.iter(), std::iter::once(&self.tlas));
    }

    /// Row `k` at time `t`: 12 transform numbers and its mask (0 when hidden).
    fn instance(&self, k: usize, t: f64) -> [f32; 13] {
        let (_, mask, sig) = &self.rows[k];
        let v3 = |s: &Signal| -> [f64; 3] {
            let v = s.eval(t);
            // (As the buffer itself is filled: components a signal does not give are 0.)
            [v.first().copied().unwrap_or(0.0), v.get(1).copied().unwrap_or(0.0), v.get(2).copied().unwrap_or(0.0)]
        };
        let (p, o, r, sc) = (v3(&sig[0]), v3(&sig[1]), v3(&sig[2]), v3(&sig[3]));
        let visible = sig[4].eval(t).first().copied().unwrap_or(1.0) >= 0.5;
        // The same transform the kernels use: world = Ry·Rx·Rz · scale · local + position + offset.
        let (rx, ry, rz) = (r[0].to_radians(), r[1].to_radians(), r[2].to_radians());
        let (cx, sx, cy, sy, cz, sz) = (rx.cos(), rx.sin(), ry.cos(), ry.sin(), rz.cos(), rz.sin());
        let rot = [
            [cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx],
            [cx * sz, cx * cz, -sx],
            [-sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx],
        ];
        let s = sc.map(|v| if v.abs() < 1e-6 { 1e-6 } else { v });
        let mut m = [0f32; 13];
        for (row, rot_row) in rot.iter().enumerate() {
            m[row * 4..row * 4 + 4].copy_from_slice(&[(rot_row[0] * s[0]) as f32, (rot_row[1] * s[1]) as f32, (rot_row[2] * s[2]) as f32, (p[row] + o[row]) as f32]);
        }
        // Something scaled away to nothing is not there (and has no inverse to trace with).
        let shown = visible && sc.iter().all(|v| v.abs() >= 1e-6);
        m[12] = if shown { *mask as f32 } else { 0.0 };
        m
    }

    /// Bring the instances to time `t` (during a shutter, only the moving rows); rebuilds the top
    /// level only if something moved, and touches only the instances that did.
    fn place_at(&mut self, t: f64) -> bool {
        if self.built.len() != self.rows.len() * 13 {
            self.built = vec![f32::NAN; self.rows.len() * 13];
        }
        let rows: Vec<usize> = match &self.moving {
            Some(m) => m.clone(),
            None => (0..self.rows.len()).collect(),
        };
        let mut changed = false;
        for k in rows {
            let m = self.instance(k, t);
            if m[..] == self.built[k * 13..k * 13 + 13] {
                continue;
            }
            changed = true;
            self.built[k * 13..k * 13 + 13].copy_from_slice(&m);
            let instance = (m[12] > 0.0).then(|| wgpu::TlasInstance::new(&self.blas[self.rows[k].0], m[..12].try_into().unwrap(), k as u32, m[12] as u8));
            if let Some(slot) = self.tlas.get_mut_single(k) {
                *slot = instance;
            }
        }
        changed
    }

    fn update(&mut self, gpu: &Gpu, t: f64) {
        if !self.place_at(t) {
            return;
        }
        let mut enc = gpu.device.create_command_encoder(&Default::default());
        enc.build_acceleration_structures(std::iter::empty(), std::iter::once(&self.tlas));
        gpu.queue.submit([enc.finish()]);
    }

    /// Start a frame's shutter (see `Live::begin_shutter`).
    fn begin_shutter(&mut self, gpu: &Gpu, t0: f64, t1: f64) {
        self.moving = None;
        self.update(gpu, (t0 + t1) / 2.0);
        let moving = (0..self.rows.len())
            .filter(|&k| {
                // Several revolutions may put the matrix at the same angle at
                // all three probe times. Keep it in sync with the live ray buffer.
                if self.rows[k].2.iter().any(|sig| moves(sig, t0, t1)) { return true; }
                let (a, m, b) = (self.instance(k, t0), self.instance(k, (t0 + t1) / 2.0), self.instance(k, t1));
                a.iter().zip(&m).chain(a.iter().zip(&b)).any(|(x, y)| ((x - y).abs() as f64) > STILL || (x.is_nan() != y.is_nan()))
            })
            .collect();
        self.moving = Some(moving);
    }
    fn end_shutter(&mut self) {
        self.moving = None;
    }
}

/// What a multi-sample image node needs besides its texture.
struct Accum {
    view: wgpu::TextureView,
    /// The other layers' accumulation targets and copy bindings (see `Rt::Image::layers`).
    layer_views: Vec<wgpu::TextureView>,
    layer_copies: Vec<wgpu::BindGroup>,
    /// The kernel's pipeline again, adding `sample / n` into the accumulation target.
    pipeline: wgpu::RenderPipeline,
    copy: wgpu::RenderPipeline,
    copy_bind: wgpu::BindGroup,
    samples: u32,
    shutter: f64,
    rolling_readout: f64,
    readout_bands: u32,
    /// Live buffers this node reads: (node index, buffer handle).
    live: Vec<(usize, wgpu::Buffer)>,
    resample: shutter::Plan,
    /// How many horizontal bands each pass is drawn in. A pass that keeps the GPU busy for long
    /// is split, so no single draw can stall the machine (or other programs' graphics).
    bands: u32,
    /// Measured seconds one pass takes (0 = not measured yet).
    pass_seconds: f64,
}

/// Per-device cache. Both keys use full content equality. A live row or a writable
/// storage binding must always have its own allocation, including across reloads.
#[derive(Default)]
struct Reuse {
    kernels: HashMap<(KernelKind,String),CompiledKernel>,
    buffers: HashMap<Vec<u8>,wgpu::Buffer>,
    bytes: usize,
    kernel_hits: usize,
    buffer_hits: usize,
}

pub struct Engine {
    reuse: Reuse,
    pub gpu: Gpu,
    /// Upper limit on `samples` of multi-sample kernels (previews and checks lower it).
    pub max_samples: Option<u32>,
    /// Draw multi-sample passes on a single pixel: used to time what the passes cost apart
    /// from their pixels, when estimating how long a full-size render will take.
    pub sample_one_pixel: bool,
    /// Also describe every compiled node for another executor (see `Program::web`).
    pub describe: bool,
    pub fonts: Fonts,
    vello: Option<vello::Renderer>,
    linear: wgpu::Sampler,
    nearest: wgpu::Sampler,
    shadow: wgpu::Sampler,
    repeat: wgpu::Sampler,
}

impl Engine {
    pub fn new() -> Result<Self> {
        let gpu = Gpu::new()?;
        Ok(Self::with_gpu(gpu, Fonts::new()))
    }

    /// Cumulative kernel cache hits, immutable buffer hits and retained upload bytes.
    pub fn reuse_stats(&self) -> (usize,usize,usize) {
        (self.reuse.kernel_hits,self.reuse.buffer_hits,self.reuse.bytes)
    }

    pub fn with_gpu(gpu: Gpu, fonts: Fonts) -> Self {
        let sampler = |filter| {
            gpu.device.create_sampler(&wgpu::SamplerDescriptor {
                address_mode_u: wgpu::AddressMode::ClampToEdge,
                address_mode_v: wgpu::AddressMode::ClampToEdge,
                mag_filter: filter,
                min_filter: filter,
                ..Default::default()
            })
        };
        let linear = sampler(wgpu::FilterMode::Linear);
        let nearest = sampler(wgpu::FilterMode::Nearest);
        // For shadow maps: compares a reference depth against the stored one, with filtering.
        let shadow = gpu.device.create_sampler(&wgpu::SamplerDescriptor {
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            compare: Some(wgpu::CompareFunction::LessEqual),
            ..Default::default()
        });
        let repeat = gpu.device.create_sampler(&wgpu::SamplerDescriptor {
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        Self { reuse:Reuse::default(), gpu, max_samples: None, sample_one_pixel: false, describe: false, fonts, vello: None, linear, nearest, shadow, repeat }
    }

    /// Rasterize a vector scene to straight-alpha sRGB RGBA8 bytes (used for contact sheets).
    pub fn render_scene(&mut self, scene: &Scene, width: u32, height: u32) -> Result<Vec<u8>> {
        let texture = self.gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("scene"),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = texture.create_view(&Default::default());
        let params = RenderParams { base_color: Color::from_rgba8(0, 0, 0, 255), width, height, antialiasing_method: AaConfig::Area };
        let (device, queue) = (self.gpu.device.clone(), self.gpu.queue.clone());
        self.vello()?
            .render_to_texture(&device, &queue, scene, &view, &params)
            .map_err(|e| anyhow::anyhow!("vector render failed: {e}"))?;
        self.gpu.read_texture(&texture, 4)
    }

    fn vello(&mut self) -> Result<&mut vello::Renderer> {
        if self.vello.is_none() {
            let r = vello::Renderer::new(
                &self.gpu.device,
                RendererOptions { antialiasing_support: AaSupport::area_only(), ..Default::default() },
            )
            .map_err(|e| anyhow::anyhow!("failed to start the vector renderer: {e}"))?;
            self.vello = Some(r);
        }
        Ok(self.vello.as_mut().unwrap())
    }
}

struct KernelRt {
    frame_buf: wgpu::Buffer,
    params_buf: Option<wgpu::Buffer>,
    params_bytes: Vec<u8>,
    params: Vec<(ParamInfo, Signal)>,
    bg0: wgpu::BindGroup,
    bg1: wgpu::BindGroup,
}

struct Tex {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
    /// Logical size in video pixels.
    logical: (f64, f64),
    format: wgpu::TextureFormat,
}

enum Rt {
    Skipped,
    Buffer { buffer: wgpu::Buffer, bytes: u64, stride: u32, init: Option<Vec<u8>>, fields: Vec<FieldInfo> },
    /// `layers`: the kernel's other outputs, when it returns a struct of vec4f (name, texture).
    Image { k: KernelRt, pipeline: wgpu::RenderPipeline, tex: Tex, layers: Vec<(String, Tex)>, prev: Option<Tex>, acc: Option<Accum> },
    Compute {
        k: KernelRt,
        step: wgpu::ComputePipeline,
        init: Option<wgpu::ComputePipeline>,
        count: u64,
        dispatch: (u32, u32),
        row: u32,
        /// One frame uniform per run of the kernel within a video frame, and one set of params
        /// per substep: all written before the frame's single submit, picked by dynamic offset.
        frames: Vec<u8>,
        slot: u32,
        params_slot: u32,
    },
    Draw {
        k: KernelRt,
        pipeline: wgpu::RenderPipeline,
        /// The color texture, if this draw owns one (not for `into` draws or depth-only draws).
        tex: Option<Tex>,
        /// The depth texture other kernels may sample, if this draw owns one and is not multisampled.
        depth_view: Option<wgpu::TextureView>,
        pass: PassViews,
        /// Logical and physical size of the target, for the frame uniform.
        logical: (f64, f64),
        physical: (f64, f64),
        instances: u32,
        vertices: u32,
        clear: wgpu::Color,
    },
    /// Vello writes straight-alpha sRGB into `raw_view`; `resolve` turns that into the engine's
    /// premultiplied-linear convention in `tex`.
    Vector { tex: Tex, raw: wgpu::Texture, raw_view: wgpu::TextureView, resolve: wgpu::RenderPipeline, resolve_bind: wgpu::BindGroup, items: Vec<Prepared> },
    /// A video file: decoded YUV planes are uploaded and converted to RGB on the GPU.
    Clip { tex: Tex, planes: [wgpu::Texture; 3], convert: wgpu::RenderPipeline, convert_bind: wgpu::BindGroup, decoder: Box<ClipDecoder>, at: Signal },
    /// A still image, uploaded once.
    Picture { tex: Tex },
}

/// What a draw pass renders into. Draws that share a target hold clones of the same views.
#[derive(Clone)]
struct PassViews {
    /// Color attachment (the multisampled surface when anti-aliasing), None for depth-only.
    color: Option<wgpu::TextureView>,
    /// Where the multisampled color resolves to.
    resolve: Option<wgpu::TextureView>,
    depth: Option<wgpu::TextureView>,
    /// Clear first (the draw that owns the target) or keep what is there (`into` draws).
    clear: bool,
    samples: u32,
    format: wgpu::TextureFormat,
    depth_write: bool,
}

impl Rt {
    fn tex(&self) -> Option<&Tex> {
        match self {
            Rt::Image { tex, .. } | Rt::Vector { tex, .. } | Rt::Clip { tex, .. } | Rt::Picture { tex } => Some(tex),
            Rt::Draw { tex, .. } => tex.as_ref(),
            _ => None,
        }
    }
}

/// Things loaded from disk before any GPU resource is made, so failures become diagnostics.
enum Loaded {
    Clip(Box<ClipDecoder>),
    Picture(crate::media::PictureTexture),
    Vector(Vec<Prepared>),
}

fn yuv_wgsl(bt601: bool, full_range: bool) -> String {
    let (kr_r, kg_b, kg_r, kb_b) = if bt601 { (1.402, 0.344136, 0.714136, 1.772) } else { (1.5748, 0.1873, 0.4681, 1.8556) };
    let scale = if full_range {
        "let yy = y; let cb = u - 0.5; let cr = v - 0.5;".to_string()
    } else {
        "let yy = (y - 0.062745) * 1.164384; let cb = (u - 0.501961) * 1.138393; let cr = (v - 0.501961) * 1.138393;".to_string()
    };
    format!(
        r#"
@group(0) @binding(0) var ty: texture_2d<f32>;
@group(0) @binding(1) var tu: texture_2d<f32>;
@group(0) @binding(2) var tv: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
struct V {{ @builtin(position) pos: vec4f, @location(0) uv: vec2f }}
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {{
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return V(vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0), p);
}}
@fragment fn fs(pin: V) -> @location(0) vec4f {{
    let y = textureSampleLevel(ty, samp, pin.uv, 0.0).r;
    let u = textureSampleLevel(tu, samp, pin.uv, 0.0).r;
    let v = textureSampleLevel(tv, samp, pin.uv, 0.0).r;
    {scale}
    let rgb = clamp(vec3f(yy + {kr_r} * cr, yy - {kg_b} * cb - {kg_r} * cr, yy + {kb_b} * cb), vec3f(0.0), vec3f(1.0));
    // Display-encoded → linear; the sRGB target encodes it back losslessly.
    let lin = select(pow((rgb + 0.055) / 1.055, vec3f(2.4)), rgb / 12.92, rgb <= vec3f(0.04045));
    return vec4f(lin, 1.0);
}}
"#
    )
}

/// Turn script rows into the flat number list the layout expects: named rows are matched to
/// fields by name, array rows and bare numbers are taken in declaration order.
fn flatten_rows(fields: &[FieldInfo], rows: &[serde_json::Value]) -> Result<Vec<f64>, String> {
    let layout = || fields.iter().map(|f| format!("{}: {} number(s)", f.name, f.components)).collect::<Vec<_>>().join(", ");
    let mut out = Vec::new();
    fn numbers(v: &serde_json::Value, out: &mut Vec<f64>) -> bool {
        match v {
            serde_json::Value::Number(n) => {
                out.push(n.as_f64().unwrap_or(0.0));
                true
            }
            serde_json::Value::Array(a) => a.iter().all(|x| numbers(x, out)),
            _ => false,
        }
    }
    for (r, row) in rows.iter().enumerate() {
        match row {
            serde_json::Value::Object(map) => {
                for key in map.keys() {
                    if !fields.iter().any(|f| f.name == *key) {
                        let hint = suggest(key, fields.iter().map(|f| f.name.as_str())).map(|s| format!(" Did you mean `{s}`?")).unwrap_or_default();
                        return Err(format!("`data` row {r} has a field `{key}` that the element struct does not.{hint} Fields: {}", layout()));
                    }
                }
                for f in fields {
                    let Some(v) = map.get(&f.name) else {
                        return Err(format!("`data` row {r} is missing field `{}`. Fields: {}", f.name, layout()));
                    };
                    let before = out.len();
                    if !numbers(v, &mut out) || out.len() - before != f.components as usize {
                        return Err(format!("`data` row {r}: field `{}` needs {} number(s)", f.name, f.components));
                    }
                }
            }
            other => {
                if !numbers(other, &mut out) {
                    return Err(format!("`data` row {r} must be numbers, an array of numbers, or an object keyed by field name"));
                }
            }
        }
    }
    Ok(out)
}

/// Pack rows into buffer bytes following the element's field layout.
fn pack_rows(fields: &[FieldInfo], stride: u32, count: u64, rows: &[serde_json::Value]) -> Result<Vec<u8>, String> {
    let per: usize = fields.iter().map(|f| f.components as usize).sum();
    if per == 0 {
        return Err("its element type is not a flat struct of scalars and vectors, so `data` cannot be laid out".into());
    }
    let data = &flatten_rows(fields, rows)?;
    if data.len() != per * count as usize {
        return Err(format!(
            "`data` holds {} numbers = {:.2} elements of {per} numbers each, but the buffer has {count} elements",
            data.len(),
            data.len() as f64 / per as f64
        ));
    }
    let mut bytes = vec![0u8; (stride as u64 * count) as usize];
    let mut it = data.iter();
    for e in 0..count as usize {
        for f in fields {
            for c in 0..f.components as usize {
                let v = *it.next().unwrap();
                let o = e * stride as usize + f.offset as usize + c * 4;
                let b = match f.scalar {
                    Scalar::F32 => (v as f32).to_le_bytes(),
                    Scalar::I32 => (v as i32).to_le_bytes(),
                    Scalar::U32 => (v as u32).to_le_bytes(),
                };
                bytes[o..o + 4].copy_from_slice(&b);
            }
        }
    }
    Ok(bytes)
}

/// What perception needs to know about a node's texture.
pub struct TextureInfo<'a> {
    pub texture: &'a wgpu::Texture,
    pub view: &'a wgpu::TextureView,
    pub float: bool,
    pub logical: (f64, f64),
}

pub struct Program {
    pub graph: Graph,
    /// Preview scale applied to every texture (1.0 = full resolution).
    pub scale: f64,
    pub warnings: Vec<Diagnostic>,
    nodes: Vec<Rt>,
    needed: Vec<usize>,
    /// Stateful nodes and everything upstream of them: what must run on every frame step.
    step_set: Vec<usize>,
    /// Frame the stateful nodes have advanced to (-1 = nothing run yet).
    state_frame: i64,
    /// Nodes whose texture has been cleared because they are outside their `when` window.
    cleared: Vec<bool>,
    /// Live buffers, by node index.
    live: Vec<Option<Live>>,
    /// Ray-tracing structures of buffers made with `rays`, by node index.
    worlds: Vec<Option<World>>,
    /// Milliseconds spent building each node (kernel compile + pipelines), by node index.
    pub build_ms: Vec<f64>,
    /// Buffers a compute kernel writes, by node index: with feedback textures, the simulation state.
    written: Vec<bool>,
    /// Saved copies of the simulation state, by frame, so going back in time need not replay from 0.
    checkpoints: Vec<Checkpoint>,
    /// Save the state every this many frames (0 = never).
    checkpoint_every: i64,
    /// How many frame steps have been run in total (a seek that replays 100 frames adds 100).
    pub steps_run: u64,
    /// Nodes whose result is the same on every frame: no clock, constant params, unchanging inputs.
    /// They run once and are skipped after that.
    unchanging: Vec<bool>,
    /// Which unchanging nodes hold their result, and the sample limit it was made under.
    settled: Vec<bool>,
    settled_under: (Option<u32>, bool),
    /// How many times each node has run, by node index.
    pub runs: Vec<u64>,
    /// Vector layers: the time each was last drawn at (a layer whose animations have all ended
    /// is not drawn again while time stays past that point).
    drawn_at: Vec<Option<f64>>,
    /// With `Engine::describe`: each node as plain data another executor can build from —
    /// kernels as WGSL text with their bindings, targets with their sizes and formats.
    pub web: Vec<serde_json::Value>,
}

/// The simulation state as it was after `frame`.
struct Checkpoint {
    frame: i64,
    buffers: Vec<(usize, wgpu::Buffer)>,
    textures: Vec<(usize, wgpu::Texture)>,
}

fn texture_format(f: Format) -> wgpu::TextureFormat {
    match f {
        Format::Rgba16f => wgpu::TextureFormat::Rgba16Float,
        Format::Rgba8 => wgpu::TextureFormat::Rgba8UnormSrgb,
    }
}

fn node_err(node: &Node, msg: impl Into<String>) -> Diagnostic {
    Diagnostic::error(format!("{} {:?}: {}", node.kind.name(), node.id, msg.into())).stack(&node.stack)
}

impl Program {
    /// Compile every node. All problems across all nodes are reported together.
    pub fn compile(engine: &mut Engine, graph: Graph, scale: f64) -> Result<Self> {
        Self::compile_with_roots(engine, graph, scale, &[])
    }

    /// Compile, also keeping `extra_roots` alive even though the output does not use them
    /// (inspection buffers such as a stage's object-id pass).
    pub fn compile_with_roots(engine: &mut Engine, graph: Graph, scale: f64, extra_roots: &[String]) -> Result<Self> {
        let mut diags = graph.validate();
        if diags.iter().any(|d| d.severity == Severity::Error) {
            return Err(Failure(diags).into());
        }
        let needed = graph.needed_from(extra_roots);
        let n = graph.nodes.len();
        let index: HashMap<String, usize> = graph.nodes.iter().enumerate().map(|(i, n)| (n.id.clone(), i)).collect();
        let mut build_ms = vec![0.0; n];

        // Phase A: validate + reflect every kernel.
        let mut kernels: Vec<Option<CompiledKernel>> = (0..n).map(|_| None).collect();
        for &i in &needed {
            let node = &graph.nodes[i];
            let kind = match &node.kind {
                NodeKind::Image(_) => KernelKind::Image,
                NodeKind::Compute(c) => KernelKind::Compute { step: c.step.clone(), init: c.init.clone() },
                NodeKind::Draw(d) => {
                    // A draw into another draw's target writes whatever that target holds.
                    let owner = d.into.as_deref().and_then(|r| graph.node(r)).map(|n| &n.kind);
                    let color = match owner {
                        Some(NodeKind::Draw(root)) => root.color,
                        _ => d.color,
                    };
                    KernelKind::Draw { depth_only: !color }
                }
                _ => continue,
            };
            let t = Instant::now();
            let source = node.kind.kernel().unwrap();
            let key = (kind.clone(), source.code.clone());
            if let Some(hit) = engine.reuse.kernels.get(&key) {
                engine.reuse.kernel_hits += 1;
                kernels[i] = Some(hit.clone());
                build_ms[i] += t.elapsed().as_secs_f64() * 1e3;
                continue;
            }
            match compile_kernel(&kind, source) {
                Ok(k) => {
                    if engine.reuse.kernels.len() >= 128 { engine.reuse.kernels.clear(); }
                    if source.code.len() < 256 * 1024 { engine.reuse.kernels.insert(key, k.clone()); }
                    kernels[i] = Some(k);
                },
                Err(ds) => diags.extend(ds.into_iter().map(|d| {
                    let d = d.note(format!("in {} node {:?}", node.kind.name(), node.id));
                    Diagnostic { stack: node.stack.clone(), ..d }
                })),
            }
            build_ms[i] += t.elapsed().as_secs_f64() * 1e3;
        }

        // Phase B: check bindings and params against the reflected kernels; settle buffer layouts.
        let mut written = vec![false; n];
        // Per node: does anything in it depend on which frame it is? (settled after phase C)
        let mut varies: Vec<bool> = (0..n).map(|i| kernels[i].as_ref().map(|k| k.reads_clock).unwrap_or(false)).collect();
        // Per buffer: the compute nodes that write it.
        let mut writers: Vec<Vec<usize>> = vec![Vec::new(); n];
        let mut strides: HashMap<usize, (u32, bool, String)> = HashMap::new();
        let mut layouts: HashMap<usize, Vec<FieldInfo>> = HashMap::new();
        for &i in &needed {
            let node = &graph.nodes[i];
            let Some(k) = &kernels[i] else { continue };
            let bind = node.kind.bind().unwrap();
            let feedback = match &node.kind {
                NodeKind::Image(im) => im.feedback.as_deref(),
                _ => None,
            };
            let names: Vec<&str> = k.resources.iter().map(|r| r.name.as_str()).collect();
            for (name, target) in bind {
                if !names.contains(&name.as_str()) && !k.unused.contains(name) {
                    let mut d = node_err(node, format!("binds `{name}`, but the kernel declares no such global"));
                    if let Some(s) = suggest(name, names.iter().copied()) {
                        d = d.note(format!("did you mean `{s}`?"));
                    }
                    d = d.note(if names.is_empty() {
                        "the kernel declares no inputs. Declare one at the top of the kernel, e.g. `var src: texture_2d<f32>;`".to_string()
                    } else {
                        format!("kernel inputs: {}", names.join(", "))
                    });
                    diags.push(d);
                    continue;
                }
                let _ = target;
            }
            if !k.outputs.is_empty() && feedback.is_some() {
                diags.push(node_err(node, "an image kernel that returns several layers cannot also take `feedback`"));
            }
            if !k.outputs.is_empty() && engine.describe {
                diags.push(node_err(node, "an image kernel that returns several layers cannot run in the browser player yet"));
            }
            if let Some(fb) = feedback {
                match k.resources.iter().find(|r| r.name == fb) {
                    Some(r) if r.kind == ResourceKind::Texture => {}
                    Some(_) => diags.push(node_err(node, format!("feedback `{fb}` must be declared `var {fb}: texture_2d<f32>;`"))),
                    None => diags.push(node_err(node, format!("feedback `{fb}`: the kernel declares no `var {fb}: texture_2d<f32>;`"))),
                }
            }
            for r in &k.resources {
                if Some(r.name.as_str()) == feedback {
                    continue;
                }
                let Some(target) = bind.get(&r.name) else {
                    diags.push(
                        node_err(node, format!("kernel input `{}` is not bound", r.name))
                            .note(format!("add `bind: {{ {}: <node> }}` when creating this node", r.name)),
                    );
                    continue;
                };
                let (tid, wants_depth) = bind_target(target);
                let j = index[tid];
                let tnode = &graph.nodes[j];
                match (&r.kind, &tnode.kind) {
                    (ResourceKind::DepthTexture, NodeKind::Draw(d)) if wants_depth && d.depth && d.msaa == 1 && d.into.is_none() => {}
                    (ResourceKind::DepthTexture, _) => diags.push(
                        node_err(node, format!("`{}` is a `texture_depth_2d` in the kernel: bind it to the depth of a draw node, e.g. `{}: shadowPass.depth`", r.name, r.name))
                            .note("that draw needs `depth: true` and `msaa: 1` (a multisampled depth buffer cannot be sampled)"),
                    ),
                    (ResourceKind::Texture, _) if wants_depth => diags.push(node_err(
                        node,
                        format!("`{}` is bound to a depth buffer; declare it `var {}: texture_depth_2d;`", r.name, r.name),
                    )),
                    (ResourceKind::Texture, NodeKind::Image(_)) if bind_output(target).is_some() => {
                        let layer = bind_output(target).unwrap();
                        let names = kernels[j].as_ref().map(|k| k.outputs.clone()).unwrap_or_default();
                        // (The first layer is the node itself.)
                        if !names.iter().skip(1).any(|n| n == layer) {
                            diags.push(node_err(node, format!("`{}` is bound to {:?}, but image node {:?} has no layer `{layer}`", r.name, target, tnode.id)).note(if names.len() > 1 {
                                format!("its other layers: {} (the first, `{}`, is the node itself)", names[1..].join(", "), names[0])
                            } else {
                                "only an image kernel that returns a struct of vec4f has layers".to_string()
                            }));
                        }
                    }
                    (ResourceKind::Texture, k2) if k2.is_texture() && bind_output(target).is_none() => {}
                    (ResourceKind::Texture, _) => diags.push(node_err(
                        node,
                        format!("`{}` is a texture in the kernel but is bound to {} node {:?}, which has no color texture of its own", r.name, tnode.kind.name(), tnode.id),
                    )),
                    (ResourceKind::Storage { stride, runtime_array, fields, read_only }, NodeKind::Buffer(_)) => {
                        written[j] |= !*read_only;
                        if !*read_only {
                            writers[j].push(i);
                        }
                        layouts.entry(j).or_insert_with(|| fields.clone());
                        match strides.get(&j) {
                            Some((s, ra, who)) if s != stride || ra != runtime_array => diags.push(
                                node_err(
                                    node,
                                    format!(
                                        "buffer {:?} has {}-byte elements in `{who}` but {}-byte elements here (`{}`)",
                                        tnode.id, s, stride, r.name
                                    ),
                                )
                                .note("every kernel sharing a buffer must declare the same element struct"),
                            ),
                            Some(_) => {}
                            None => {
                                strides.insert(j, (*stride, *runtime_array, node.id.clone()));
                            }
                        }
                    }
                    (ResourceKind::Accel, NodeKind::Buffer(b)) if b.rays.is_some() && engine.gpu.ray_query => {}
                    (ResourceKind::Accel, NodeKind::Buffer(b)) if b.rays.is_some() => diags.push(node_err(
                        node,
                        format!("`{}` is an `acceleration_structure`, but this GPU (or this build) has no ray queries; check `hardwareRays()` before using one", r.name),
                    )),
                    (ResourceKind::Accel, _) => diags.push(node_err(
                        node,
                        format!("`{}` is an `acceleration_structure` in the kernel: bind it to a buffer of objects made with `rays` (see buffer())", r.name),
                    )),
                    (ResourceKind::Storage { .. }, _) => diags.push(node_err(
                        node,
                        format!("`{}` is a storage buffer in the kernel but is bound to {} node {:?}; bind a buffer()", r.name, tnode.kind.name(), tnode.id),
                    )),
                }
            }
            // Params: every graph param must exist in the kernel and vice versa.
            let params = node.kind.params().unwrap();
            let pnames: Vec<&str> = k.params.iter().map(|p| p.name.as_str()).collect();
            for (name, sig) in params {
                match k.params.iter().find(|p| p.name == *name) {
                    None => {
                        let mut d = node_err(node, format!("sets param `{name}`, but the kernel's Params struct has no such field"));
                        if let Some(s) = suggest(name, pnames.iter().copied()) {
                            d = d.note(format!("did you mean `{s}`?"));
                        }
                        let list: Vec<String> = k.params.iter().map(|p| format!("{}: {}", p.name, p.ty)).collect();
                        diags.push(d.note(if list.is_empty() {
                            "the kernel takes no params (its function has no `p: Params` argument)".into()
                        } else {
                            format!("kernel params: {}", list.join(", "))
                        }));
                    }
                    Some(p) if sig.arity() as u32 != p.components => diags.push(node_err(
                        node,
                        format!("param `{name}` is {} ({} component(s)) but was given {} value(s)", p.ty, p.components, sig.arity()),
                    )),
                    _ => {}
                }
            }
            let missing: Vec<String> =
                k.params.iter().filter(|p| !params.contains_key(&p.name)).map(|p| format!("{}: {}", p.name, p.ty)).collect();
            if !missing.is_empty() {
                diags.push(node_err(node, format!("kernel params not set: {}", missing.join(", "))).note("set every Params field in `params: { … }`"));
            }
        }
        for &i in &needed {
            let node = &graph.nodes[i];
            if let NodeKind::Buffer(_) = node.kind {
                // If a kernel that binds it failed to compile, that error is the real one.
                let waiting_on_broken_kernel = needed.iter().any(|&j| {
                    kernels[j].is_none() && graph.nodes[j].kind.bind().map(|b| b.values().any(|t| *t == node.id)).unwrap_or(false)
                });
                if !strides.contains_key(&i) && !waiting_on_broken_kernel {
                    diags.push(node_err(node, "is never bound by a kernel, so its element layout is unknown"));
                }
            }
            if let NodeKind::Compute(c) = &node.kind {
                // Running over more elements than a bound buffer holds is normal (particles
                // adding into a grid); more than every bound buffer holds is likely a slip.
                let sizes: Vec<u64> = c
                    .bind
                    .values()
                    .filter_map(|target| index.get(bind_target(target).0))
                    .filter_map(|&j| match (&graph.nodes[j].kind, strides.get(&j)) {
                        (NodeKind::Buffer(b), Some((_, true, _))) => Some(b.count),
                        _ => None,
                    })
                    .collect();
                if let Some(&largest) = sizes.iter().max() {
                    if c.count > largest {
                        let mut d = node_err(node, format!("runs over {} elements, but its largest buffer holds {largest}; reads and writes past the end are ignored", c.count));
                        d.severity = Severity::Warning;
                        diags.push(d);
                    }
                }
            }
        }
        for &i in &needed {
            let NodeKind::Vector(v) = &graph.nodes[i].kind else { continue };
            for item in &v.items {
                let crate::graph::VectorItem::Text { font: Some(font), stack, .. } = item else { continue };
                if !engine.fonts.has_family(font) {
                    let families = engine.fonts.families();
                    let mut d = Diagnostic::error(format!("{}: font {font:?} is not installed", item.label())).stack(stack);
                    if let Some(s) = suggest(font, families.iter().map(String::as_str)) {
                        d = d.note(format!("did you mean {s:?}?"));
                    }
                    diags.push(d.note("list available families with `sw fonts`, or load a file with loadFont(\"./font.ttf\")"));
                }
            }
        }
        shutter::validate(&graph, &writers, &mut diags);
        // Load everything that comes from disk, and lay out vector items.
        let mut loaded: Vec<Option<Loaded>> = (0..n).map(|_| None).collect();
        let mut buffer_bytes: HashMap<usize, Vec<u8>> = HashMap::new();
        let mut live: Vec<Option<Live>> = (0..n).map(|_| None).collect();
        for &i in &needed {
            let node = &graph.nodes[i];
            let t = Instant::now();
            match &node.kind {
                NodeKind::Clip(c) => match ClipDecoder::new(std::path::Path::new(&c.src)) {
                    Ok(d) => loaded[i] = Some(Loaded::Clip(Box::new(d))),
                    Err(e) => diags.push(node_err(node, format!("{e:#}"))),
                },
                NodeKind::Picture(p) => match if p.pages.is_empty() {
                    crate::media::load_picture_texture(std::path::Path::new(&p.src), p.data)
                } else {
                    crate::pages::load(p, engine.gpu.device.limits().max_texture_dimension_2d)
                } {
                    Ok(tex) => loaded[i] = Some(Loaded::Picture(tex)),
                    Err(e) => diags.push(node_err(node, format!("{e:#}"))),
                },
                NodeKind::Vector(v) => {
                    let mut items = Vec::new();
                    for it in &v.items {
                        match Prepared::new(&mut engine.fonts, it) {
                            Ok(p) => items.push(p),
                            Err(e) => diags.push(Diagnostic::error(format!("{}: {e}", it.label())).stack(it.stack())),
                        }
                    }
                    loaded[i] = Some(Loaded::Vector(items));
                }
                NodeKind::Buffer(b) => {
                    if let (true, Some((stride, runtime_array, _))) = (b.has_live(), strides.get(&i)) {
                        let rows = b.live_rows();
                        let fields = layouts.get(&i).map(Vec::as_slice).unwrap_or(&[]);
                        let count = if *runtime_array { b.count as usize } else { 1 };
                        let mut cells = Vec::new();
                        if rows.len() != count {
                            diags.push(node_err(node, format!("`live` has {} row(s) but the buffer has {count} element(s)", rows.len())));
                        }
                        for (r, row) in rows.iter().enumerate() {
                            for (name, sig) in row.fields() {
                                let name = &name;
                                match fields.iter().find(|f| f.name == **name) {
                                    None => {
                                        let hint = suggest(name, fields.iter().map(|f| f.name.as_str())).map(|s| format!(" Did you mean `{s}`?")).unwrap_or_default();
                                        diags.push(node_err(node, format!("`live` row {r} has a field `{name}` that the element struct does not.{hint} Fields: {}", fields.iter().map(|f| f.name.as_str()).collect::<Vec<_>>().join(", "))));
                                    }
                                    Some(f) if sig.arity() > f.components as usize => {
                                        diags.push(node_err(node, format!("`live` row {r}: field `{name}` holds {} number(s) but was given {}", f.components, sig.arity())));
                                    }
                                    Some(f) => cells.push((r, f.clone(), sig)),
                                }
                            }
                        }
                        live[i] = Some(Live::new(cells, (*stride as usize * count).div_ceil(4) * 4, *stride as usize));
                    }
                    if let (Some(text), Some((stride, runtime_array, _))) = (&b.bytes, strides.get(&i)) {
                        use base64::Engine as _;
                        let want = if *runtime_array { b.count * *stride as u64 } else { *stride as u64 };
                        match base64::engine::general_purpose::STANDARD.decode(text) {
                            Ok(bytes) if bytes.len() as u64 == want => {
                                buffer_bytes.insert(i, bytes);
                            }
                            Ok(bytes) => diags.push(node_err(node, format!("`bytes` holds {} bytes, but {} element(s) of {stride} bytes each need {want}: the element struct in the kernel does not match the data", bytes.len(), b.count))),
                            Err(e) => diags.push(node_err(node, format!("`bytes` is not valid base64: {e}"))),
                        }
                    }
                    if let (Some(file), Some((stride, runtime_array, _))) = (&b.file, strides.get(&i)) {
                        let want = if *runtime_array { b.count * *stride as u64 } else { *stride as u64 };
                        match crate::assets::load(&file.format, std::path::Path::new(&file.path)) {
                            Ok(asset) if asset.bytes.len() as u64 == want => {
                                buffer_bytes.insert(i, asset.bytes.clone());
                            }
                            Ok(asset) => diags.push(node_err(
                                node,
                                format!(
                                    "the file holds {} element(s) of {} bytes, but the kernel's element struct is {stride} bytes and the buffer has {} element(s)",
                                    asset.count, asset.stride, b.count
                                ),
                            )),
                            Err(e) => diags.push(node_err(node, format!("{e:#}"))),
                        }
                    }
                    if let (Some(data), Some((stride, runtime_array, _))) = (&b.data, strides.get(&i)) {
                        let count = if *runtime_array { b.count } else { 1 };
                        match pack_rows(layouts.get(&i).map(Vec::as_slice).unwrap_or(&[]), *stride, count, data) {
                            Ok(bytes) => {
                                buffer_bytes.insert(i, bytes);
                            }
                            Err(e) => diags.push(node_err(node, e)),
                        }
                    }
                }
                _ => {}
            }
            build_ms[i] += t.elapsed().as_secs_f64() * 1e3;
        }
        if diags.iter().any(|d| d.severity == Severity::Error) {
            return Err(Failure(diags).into());
        }

        // Phase C: GPU resources, in order.
        let device = &engine.gpu.device;
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let internal_scope = device.push_error_scope(wgpu::ErrorFilter::Internal);
        let mut nodes: Vec<Rt> = (0..n).map(|_| Rt::Skipped).collect();
        let video = (graph.size[0] as f64, graph.size[1] as f64);
        let make_tex = |target: &Target, label: &str| -> Tex {
            let logical = match (target.size, target.scale) {
                (Some(s), _) => (s[0] as f64, s[1] as f64),
                (None, Some(k)) => (video.0 * k, video.1 * k),
                _ => video,
            };
            let format = texture_format(target.format);
            let size = wgpu::Extent3d {
                width: ((logical.0 * scale).round() as u32).max(1),
                height: ((logical.1 * scale).round() as u32).max(1),
                depth_or_array_layers: 1,
            };
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size,
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                    | wgpu::TextureUsages::TEXTURE_BINDING
                    | wgpu::TextureUsages::COPY_SRC
                    | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            });
            let view = texture.create_view(&Default::default());
            Tex { texture, view, logical, format }
        };

        let mut web: Vec<serde_json::Value> = vec![serde_json::Value::Null; n];
        let mut worlds: Vec<Option<World>> = (0..n).map(|_| None).collect();
        for &i in &needed {
            let node = &graph.nodes[i];
            let t = Instant::now();
            // For `Engine::describe`: the kernel as text and its bindings, noted while they are at hand.
            let mut described: Option<serde_json::Value> = None;
            let rt = match &node.kind {
                NodeKind::Buffer(b) => {
                    let (stride, runtime_array, _) = &strides[&i];
                    let bytes = if *runtime_array { b.count * *stride as u64 } else { *stride as u64 };
                    let init = buffer_bytes.remove(&i);
                    let immutable = init.as_ref().filter(|data| !written[i] && live[i].is_none()
                        && b.rays.is_none() && data.len() >= 64 && data.len() <= 32 << 20);
                    let buffer = if let Some(hit) = immutable.and_then(|v|engine.reuse.buffers.get(v)) {
                        engine.reuse.buffer_hits += 1;
                        hit.clone()
                    } else {
                        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
                            label: Some(&node.id),
                            size: bytes.max(4).div_ceil(4) * 4,
                            // (Any buffer may hold a moving mesh's corners for the ray-tracing hardware.)
                            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC | wgpu::BufferUsages::COPY_DST | if engine.gpu.ray_query { wgpu::BufferUsages::BLAS_INPUT } else { wgpu::BufferUsages::empty() },
                            mapped_at_creation: false,
                        });
                        if let Some(data) = &init { engine.gpu.queue.write_buffer(&buffer, 0, data); }
                        if let Some(data) = immutable {
                            if engine.reuse.bytes + data.len() > 128 << 20 || engine.reuse.buffers.len() >= 4096 {
                                engine.reuse.buffers.clear();
                                engine.reuse.bytes = 0;
                            }
                            engine.reuse.bytes += data.len();
                            engine.reuse.buffers.insert(data.clone(), buffer.clone());
                        }
                        buffer
                    };
                    if let Some(l) = &mut live[i] {
                        l.write(&engine.gpu, &buffer, 0.0);
                    }
                    if let (Some(rays), true, true) = (&b.rays, b.has_live(), engine.gpu.ray_query) {
                        let rows = b.live_rows();
                        // (Validated: `tris` names an earlier buffer filled from `bytes`.)
                        let Rt::Buffer { init: Some(tris), .. } = &nodes[index[&rays.tris]] else { unreachable!("`rays.tris` validated") };
                        let dynamic: Vec<Option<(usize, wgpu::Buffer)>> = rays
                            .parts
                            .iter()
                            .map(|p| {
                                let j = *index.get(p.dynamic.as_deref()?)?;
                                match &nodes[j] {
                                    Rt::Buffer { buffer, .. } => Some((j, buffer.clone())),
                                    _ => None,
                                }
                            })
                            .collect();
                        worlds[i] = Some(build_world(&engine.gpu, &node.id, tris, rays, &rows, dynamic));
                    }
                    Rt::Buffer { buffer, bytes, stride: *stride, init, fields: layouts.get(&i).cloned().unwrap_or_default() }
                }
                NodeKind::Clip(c) => {
                    let Some(Loaded::Clip(decoder)) = loaded[i].take() else { unreachable!() };
                    let (w, h) = (decoder.width, decoder.height);
                    let plane = |w: u32, h: u32, label: &str| {
                        device.create_texture(&wgpu::TextureDescriptor {
                            label: Some(label),
                            size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
                            mip_level_count: 1,
                            sample_count: 1,
                            dimension: wgpu::TextureDimension::D2,
                            format: wgpu::TextureFormat::R8Unorm,
                            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                            view_formats: &[],
                        })
                    };
                    let planes = [plane(w, h, "clip-y"), plane(w / 2, h / 2, "clip-u"), plane(w / 2, h / 2, "clip-v")];
                    let format = wgpu::TextureFormat::Rgba8UnormSrgb;
                    let texture = device.create_texture(&wgpu::TextureDescriptor {
                        label: Some(&node.id),
                        size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
                        mip_level_count: 1,
                        sample_count: 1,
                        dimension: wgpu::TextureDimension::D2,
                        format,
                        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
                        view_formats: &[],
                    });
                    let view = texture.create_view(&Default::default());
                    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                        label: Some("clip-convert"),
                        source: wgpu::ShaderSource::Wgsl(yuv_wgsl(decoder.info.bt601, decoder.info.full_range).into()),
                    });
                    let convert = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                        label: Some("clip-convert"),
                        layout: None,
                        vertex: wgpu::VertexState { module: &module, entry_point: Some("vs"), buffers: &[], compilation_options: Default::default() },
                        fragment: Some(wgpu::FragmentState { module: &module, entry_point: Some("fs"), targets: &[Some(format.into())], compilation_options: Default::default() }),
                        primitive: Default::default(),
                        depth_stencil: None,
                        multisample: Default::default(),
                        multiview_mask: None,
                        cache: None,
                    });
                    let views: Vec<_> = planes.iter().map(|p| p.create_view(&Default::default())).collect();
                    let convert_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                        label: Some("clip-convert"),
                        layout: &convert.get_bind_group_layout(0),
                        entries: &[
                            wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&views[0]) },
                            wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&views[1]) },
                            wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&views[2]) },
                            wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::Sampler(&engine.linear) },
                        ],
                    });
                    let logical = (decoder.info.width as f64, decoder.info.height as f64);
                    Rt::Clip { tex: Tex { texture, view, logical, format }, planes, convert, convert_bind, decoder, at: c.at.clone() }
                }
                NodeKind::Picture(_) => {
                    let Some(Loaded::Picture(tex)) = loaded[i].take() else { unreachable!() };
                    let (w, h, data) = (tex.width, tex.height, tex.bytes);
                    let format = if tex.hdr { wgpu::TextureFormat::Rgba16Float } else { wgpu::TextureFormat::Rgba8UnormSrgb };
                    let texture = device.create_texture(&wgpu::TextureDescriptor {
                        label: Some(&node.id),
                        size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
                        mip_level_count: 1,
                        sample_count: 1,
                        dimension: wgpu::TextureDimension::D2,
                        format,
                        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC,
                        view_formats: &[],
                    });
                    // A full material atlas can exceed the device's maximum staging
                    // buffer length. Submit bounded rows so uploads can be recycled.
                    let stride = w * if tex.hdr { 8 } else { 4 };
                    let rows = ((64 * 1024 * 1024) / stride).max(1);
                    for y in (0..h).step_by(rows as usize) {
                        let height = rows.min(h - y);
                        let mut dst = texture.as_image_copy();
                        dst.origin.y = y;
                        engine.gpu.queue.write_texture(
                            dst,
                            &data[(y * stride) as usize..((y + height) * stride) as usize],
                            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(stride), rows_per_image: Some(height) },
                            wgpu::Extent3d { width: w, height, depth_or_array_layers: 1 },
                        );
                        if y + height < h { engine.gpu.queue.submit([]); }
                    }
                    let view = texture.create_view(&Default::default());
                    Rt::Picture { tex: Tex { texture, view, logical: (w as f64, h as f64), format } }
                }
                NodeKind::Vector(v) => {
                    let (w, h) = ((video.0 * scale).round() as u32, (video.1 * scale).round() as u32);
                    let raw = device.create_texture(&wgpu::TextureDescriptor {
                        label: Some(&node.id),
                        size: wgpu::Extent3d { width: w.max(1), height: h.max(1), depth_or_array_layers: 1 },
                        mip_level_count: 1,
                        sample_count: 1,
                        dimension: wgpu::TextureDimension::D2,
                        format: wgpu::TextureFormat::Rgba8Unorm,
                        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
                        view_formats: &[wgpu::TextureFormat::Rgba8UnormSrgb],
                    });
                    let raw_view = raw.create_view(&Default::default());
                    // Reading through the sRGB view decodes Vello's colors to linear.
                    let decode_view = raw.create_view(&wgpu::TextureViewDescriptor {
                        format: Some(wgpu::TextureFormat::Rgba8UnormSrgb),
                        usage: Some(wgpu::TextureUsages::TEXTURE_BINDING),
                        ..Default::default()
                    });
                    let tex = make_tex(&Target::default(), &format!("{}-premultiplied", node.id));
                    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                        label: Some("vector-resolve"),
                        source: wgpu::ShaderSource::Wgsl(VECTOR_RESOLVE_WGSL.into()),
                    });
                    let resolve = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                        label: Some("vector-resolve"),
                        layout: None,
                        vertex: wgpu::VertexState { module: &module, entry_point: Some("vs"), buffers: &[], compilation_options: Default::default() },
                        fragment: Some(wgpu::FragmentState { module: &module, entry_point: Some("fs"), targets: &[Some(tex.format.into())], compilation_options: Default::default() }),
                        primitive: Default::default(),
                        depth_stencil: None,
                        multisample: Default::default(),
                        multiview_mask: None,
                        cache: None,
                    });
                    let resolve_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                        label: Some("vector-resolve"),
                        layout: &resolve.get_bind_group_layout(0),
                        entries: &[wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&decode_view) }],
                    });
                    let Some(Loaded::Vector(items)) = loaded[i].take() else { unreachable!() };
                    let _ = v;
                    Rt::Vector { tex, raw, raw_view, resolve, resolve_bind, items }
                }
                _ => {
                    let k = kernels[i].take().unwrap();
                    let is_compute = matches!(node.kind, NodeKind::Compute(_));
                    if engine.describe {
                        let feedback = match &node.kind {
                            NodeKind::Image(im) => im.feedback.clone(),
                            _ => None,
                        };
                        let binds: Vec<serde_json::Value> = k
                            .resources
                            .iter()
                            .map(|r| {
                                let own = Some(&r.name) == feedback.as_ref();
                                let target = if own { i } else { index[bind_target(&node.kind.bind().unwrap()[&r.name]).0] };
                                let kind = match &r.kind {
                                    ResourceKind::Texture => "texture",
                                    ResourceKind::DepthTexture => "depth",
                                    ResourceKind::Accel => "rays",
                                    ResourceKind::Storage { read_only: true, .. } => "storage-read",
                                    ResourceKind::Storage { .. } => "storage",
                                };
                                serde_json::json!({ "binding": r.binding, "kind": kind, "node": target, "previous": own })
                            })
                            .collect();
                        described = Some(serde_json::json!({
                            "wgsl": crate::wgsl::kernel_wgsl(&k).unwrap_or_else(|e| format!("// could not be written as text: {e}")),
                            "paramsSize": (k.params_size as usize).div_ceil(16) * 16,
                            "hasParams": k.params_size > 0,
                            "hasInit": k.has_init,
                            "binds": binds,
                        }));
                    }
                    let vis = if is_compute { wgpu::ShaderStages::COMPUTE } else { wgpu::ShaderStages::VERTEX_FRAGMENT };
                    let uniform = |binding, size: u64| wgpu::BindGroupLayoutEntry {
                        binding,
                        visibility: vis,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: is_compute,
                            min_binding_size: wgpu::BufferSize::new(size),
                        },
                        count: None,
                    };
                    let mut e0 = vec![uniform(0, FRAME_UNIFORM_BYTES)];
                    if k.params_size > 0 {
                        e0.push(uniform(1, k.params_size as u64));
                    }
                    for (binding, filtering) in [
                        (2, wgpu::SamplerBindingType::Filtering),
                        (3, wgpu::SamplerBindingType::NonFiltering),
                        (4, wgpu::SamplerBindingType::Comparison),
                        (5, wgpu::SamplerBindingType::Filtering),
                    ] {
                        e0.push(wgpu::BindGroupLayoutEntry { binding, visibility: vis, ty: wgpu::BindingType::Sampler(filtering), count: None });
                    }
                    let bgl0 = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: Some("sw-group0"), entries: &e0 });
                    let e1: Vec<_> = k
                        .resources
                        .iter()
                        .map(|r| wgpu::BindGroupLayoutEntry {
                            binding: r.binding,
                            visibility: vis,
                            ty: match &r.kind {
                                ResourceKind::Texture => wgpu::BindingType::Texture {
                                    sample_type: wgpu::TextureSampleType::Float { filterable: true },
                                    view_dimension: wgpu::TextureViewDimension::D2,
                                    multisampled: false,
                                },
                                ResourceKind::DepthTexture => wgpu::BindingType::Texture {
                                    sample_type: wgpu::TextureSampleType::Depth,
                                    view_dimension: wgpu::TextureViewDimension::D2,
                                    multisampled: false,
                                },
                                ResourceKind::Accel => wgpu::BindingType::AccelerationStructure { vertex_return: false },
                                ResourceKind::Storage { read_only, .. } => wgpu::BindingType::Buffer {
                                    ty: wgpu::BufferBindingType::Storage { read_only: *read_only },
                                    has_dynamic_offset: false,
                                    min_binding_size: None,
                                },
                            },
                            count: None,
                        })
                        .collect();
                    let bgl1 = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: Some("sw-group1"), entries: &e1 });
                    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                        label: Some(&node.id),
                        bind_group_layouts: &[Some(&bgl0), Some(&bgl1)],
                        immediate_size: 0,
                    });
                    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                        label: Some(&node.id),
                        source: wgpu::ShaderSource::Naga(Cow::Owned(k.module.clone())),
                    });

                    // Group 0: frame uniform, params, samplers. A compute kernel runs many times
                    // within one frame (substeps, repeats), each run with its own uniform values:
                    // its buffers hold one slot per run, selected by a dynamic offset.
                    let align = device.limits().min_uniform_buffer_offset_alignment.max(1);
                    let slot = (FRAME_UNIFORM_BYTES as u32).div_ceil(align) * align;
                    let (runs, substeps) = match &node.kind {
                        // One slot per run of `step`, and one more for `init`.
                        NodeKind::Compute(c) => (c.substeps as u64 * c.repeats.iter().map(|r| r.1 as u64).product::<u64>() + 1, c.substeps as u64),
                        _ => (1, 1),
                    };
                    let frame_buf = device.create_buffer(&wgpu::BufferDescriptor {
                        label: Some("sw-frame"),
                        size: if is_compute { slot as u64 * runs } else { FRAME_UNIFORM_BYTES },
                        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                        mapped_at_creation: false,
                    });
                    let params_one = (k.params_size as usize).div_ceil(16) * 16;
                    let params_slot = if is_compute { (params_one as u32).div_ceil(align) * align } else { params_one as u32 };
                    let params_bytes = vec![0u8; if is_compute { params_slot as usize * substeps as usize } else { params_one }];
                    let params_buf = (k.params_size > 0).then(|| {
                        device.create_buffer(&wgpu::BufferDescriptor {
                            label: Some("sw-params"),
                            size: params_bytes.len() as u64,
                            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                            mapped_at_creation: false,
                        })
                    });
                    fn whole(buffer: &wgpu::Buffer, size: u64, slotted: bool) -> wgpu::BindingResource<'_> {
                        if slotted {
                            wgpu::BindingResource::Buffer(wgpu::BufferBinding { buffer, offset: 0, size: wgpu::BufferSize::new(size) })
                        } else {
                            buffer.as_entire_binding()
                        }
                    }
                    let mut g0 = vec![wgpu::BindGroupEntry { binding: 0, resource: whole(&frame_buf, FRAME_UNIFORM_BYTES, is_compute) }];
                    if let Some(b) = &params_buf {
                        g0.push(wgpu::BindGroupEntry { binding: 1, resource: whole(b, params_one as u64, is_compute) });
                    }
                    g0.push(wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&engine.linear) });
                    g0.push(wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::Sampler(&engine.nearest) });
                    g0.push(wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&engine.shadow) });
                    g0.push(wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::Sampler(&engine.repeat) });
                    let bg0 = device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("sw-group0"), layout: &bgl0, entries: &g0 });

                    // Feedback: a second texture that holds this node's previous frame.
                    let (feedback, target) = match &node.kind {
                        NodeKind::Image(im) => (im.feedback.clone(), Some(&im.target)),
                        NodeKind::Draw(d) => (None, Some(&d.target)),
                        _ => (None, None),
                    };
                    let tex = match &node.kind {
                        NodeKind::Image(_) => target.map(|t| make_tex(t, &node.id)),
                        _ => None,
                    };
                    // A draw either owns its target (color, depth, anti-aliasing surface) or
                    // renders into the target of the draw named by `into`.
                    let mut draw_setup: Option<(Option<Tex>, Option<wgpu::TextureView>, PassViews, (f64, f64), (f64, f64))> = None;
                    if let NodeKind::Draw(d) = &node.kind {
                        if let Some(root) = &d.into {
                            let Rt::Draw { pass, logical, physical, .. } = &nodes[index[root]] else { unreachable!("`into` validated") };
                            draw_setup = Some((None, None, PassViews { clear: false, depth_write: d.depth_write, ..pass.clone() }, *logical, *physical));
                        } else {
                            let own = d.color.then(|| make_tex(&d.target, &node.id));
                            let logical = match (d.target.size, d.target.scale) {
                                (Some(s), _) => (s[0] as f64, s[1] as f64),
                                (None, Some(k)) => (video.0 * k, video.1 * k),
                                _ => video,
                            };
                            let size = wgpu::Extent3d {
                                width: ((logical.0 * scale).round() as u32).max(1),
                                height: ((logical.1 * scale).round() as u32).max(1),
                                depth_or_array_layers: 1,
                            };
                            let format = texture_format(d.target.format);
                            let surface = |format, usage, label: &str| {
                                device
                                    .create_texture(&wgpu::TextureDescriptor {
                                        label: Some(label),
                                        size,
                                        mip_level_count: 1,
                                        sample_count: d.msaa,
                                        dimension: wgpu::TextureDimension::D2,
                                        format,
                                        usage,
                                        view_formats: &[],
                                    })
                                    .create_view(&Default::default())
                            };
                            let (color, resolve) = match (&own, d.msaa > 1) {
                                (Some(t), true) => (Some(surface(format, wgpu::TextureUsages::RENDER_ATTACHMENT, "msaa-color")), Some(t.view.clone())),
                                (Some(t), false) => (Some(t.view.clone()), None),
                                (None, _) => (None, None),
                            };
                            let depth = d.depth.then(|| {
                                let usage = if d.msaa == 1 {
                                    wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING
                                } else {
                                    wgpu::TextureUsages::RENDER_ATTACHMENT
                                };
                                surface(wgpu::TextureFormat::Depth32Float, usage, "depth")
                            });
                            let depth_view = if d.msaa == 1 { depth.clone() } else { None };
                            let pass = PassViews { color, resolve, depth, clear: true, samples: d.msaa, format, depth_write: d.depth_write };
                            draw_setup = Some((own, depth_view, pass, logical, (size.width as f64, size.height as f64)));
                        }
                    }
                    let prev = match (&feedback, target) {
                        (Some(_), Some(t)) => Some(make_tex(t, &format!("{}-prev", node.id))),
                        _ => None,
                    };

                    // Group 1: the kernel's own inputs.
                    let bind = node.kind.bind().unwrap();
                    let mut g1 = Vec::new();
                    for r in &k.resources {
                        let resource = if Some(&r.name) == feedback.as_ref() {
                            wgpu::BindingResource::TextureView(&prev.as_ref().unwrap().view)
                        } else {
                            let (tid, wants_depth) = bind_target(&bind[&r.name]);
                            match (&nodes[index[tid]], wants_depth) {
                                (Rt::Buffer { .. }, _) if r.kind == ResourceKind::Accel => {
                                    wgpu::BindingResource::AccelerationStructure(&worlds[index[tid]].as_ref().expect("checked in phase B").tlas)
                                }
                                (Rt::Buffer { buffer, .. }, _) => buffer.as_entire_binding(),
                                (Rt::Draw { depth_view: Some(v), .. }, true) => wgpu::BindingResource::TextureView(v),
                                (Rt::Image { layers, .. }, _) if bind_output(&bind[&r.name]).is_some() => {
                                    let want = bind_output(&bind[&r.name]).unwrap();
                                    wgpu::BindingResource::TextureView(&layers.iter().find(|(n, _)| n == want).expect("checked in phase B").1.view)
                                }
                                (other, _) => wgpu::BindingResource::TextureView(&other.tex().expect("binding target validated above").view),
                            }
                        };
                        g1.push(wgpu::BindGroupEntry { binding: r.binding, resource });
                    }
                    let bg1 = device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("sw-group1"), layout: &bgl1, entries: &g1 });

                    let params_map = node.kind.params().unwrap();
                    let params = k.params.iter().map(|p| (p.clone(), params_map[&p.name].clone())).collect();
                    let krt = KernelRt { frame_buf, params_buf, params_bytes, params, bg0, bg1 };

                    // `color`: Some(format) to write color; `depth`: Some(write?) to test against a depth buffer.
                    // (An image kernel with layers writes `outputs` targets of the same format.)
                    let outputs = k.outputs.len().max(1);
                    let render_pipeline = |blend: Option<wgpu::BlendState>, topology, color: Option<wgpu::TextureFormat>, cull: Option<wgpu::Face>, depth: Option<bool>, samples: u32| {
                        let targets: Vec<Option<wgpu::ColorTargetState>> = (0..if color.is_some() { outputs } else { 1 }).map(|_| color.map(|format| wgpu::ColorTargetState { format, blend, write_mask: wgpu::ColorWrites::ALL })).collect();
                        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                            label: Some(&node.id),
                            layout: Some(&layout),
                            vertex: wgpu::VertexState { module: &module, entry_point: Some("sw_vs"), buffers: &[], compilation_options: Default::default() },
                            fragment: color.map(|_| wgpu::FragmentState {
                                module: &module,
                                entry_point: Some("sw_fs"),
                                targets: &targets,
                                compilation_options: Default::default(),
                            }),
                            primitive: wgpu::PrimitiveState { topology, cull_mode: cull, ..Default::default() },
                            depth_stencil: depth.map(|write| wgpu::DepthStencilState {
                                format: wgpu::TextureFormat::Depth32Float,
                                depth_write_enabled: Some(write),
                                depth_compare: Some(wgpu::CompareFunction::Less),
                                stencil: Default::default(),
                                bias: Default::default(),
                            }),
                            multisample: wgpu::MultisampleState { count: samples, ..Default::default() },
                            multiview_mask: None,
                            cache: None,
                        })
                    };
                    match &node.kind {
                        NodeKind::Image(im) => {
                            let tex = tex.unwrap();
                            let layers: Vec<(String, Tex)> = k.outputs.iter().skip(1).map(|name| (name.clone(), make_tex(&im.target, &format!("{}#{name}", node.id)))).collect();
                            let pipeline = render_pipeline(None, wgpu::PrimitiveTopology::TriangleList, Some(tex.format), None, None, 1);
                            let acc = (im.samples > 1 || im.rolling_readout > 0.0 || (im.shutter > 0.0 && im.feedback.is_none())).then(|| {
                                // Samples add up in a float target: 32-bit where the GPU can blend it.
                                let format = if engine.gpu.float32_blend { wgpu::TextureFormat::Rgba32Float } else { wgpu::TextureFormat::Rgba16Float };
                                let texture = device.create_texture(&wgpu::TextureDescriptor {
                                    label: Some(&format!("{}-samples", node.id)),
                                    size: tex.texture.size(),
                                    mip_level_count: 1,
                                    sample_count: 1,
                                    dimension: wgpu::TextureDimension::D2,
                                    format,
                                    usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
                                    view_formats: &[],
                                });
                                let view = texture.create_view(&Default::default());
                                let layer_views: Vec<wgpu::TextureView> = layers
                                    .iter()
                                    .map(|(name, _)| {
                                        device
                                            .create_texture(&wgpu::TextureDescriptor {
                                                label: Some(&format!("{}#{name}-samples", node.id)),
                                                size: tex.texture.size(),
                                                mip_level_count: 1,
                                                sample_count: 1,
                                                dimension: wgpu::TextureDimension::D2,
                                                format,
                                                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
                                                view_formats: &[],
                                            })
                                            .create_view(&Default::default())
                                    })
                                    .collect();
                                let part = wgpu::BlendComponent { src_factor: wgpu::BlendFactor::Constant, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add };
                                let pipeline = render_pipeline(Some(wgpu::BlendState { color: part, alpha: part }), wgpu::PrimitiveTopology::TriangleList, Some(format), None, None, 1);
                                let module = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("copy"), source: wgpu::ShaderSource::Wgsl(COPY_WGSL.into()) });
                                let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                                    label: Some("copy"),
                                    entries: &[wgpu::BindGroupLayoutEntry {
                                        binding: 0,
                                        visibility: wgpu::ShaderStages::FRAGMENT,
                                        ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: false }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
                                        count: None,
                                    }],
                                });
                                let copy_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: Some("copy"), bind_group_layouts: &[Some(&bgl)], immediate_size: 0 });
                                let copy = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                                    label: Some("copy"),
                                    layout: Some(&copy_layout),
                                    vertex: wgpu::VertexState { module: &module, entry_point: Some("vs"), buffers: &[], compilation_options: Default::default() },
                                    fragment: Some(wgpu::FragmentState { module: &module, entry_point: Some("fs"), targets: &[Some(tex.format.into())], compilation_options: Default::default() }),
                                    primitive: Default::default(),
                                    depth_stencil: None,
                                    multisample: Default::default(),
                                    multiview_mask: None,
                                    cache: None,
                                });
                                let copy_bind = device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("copy"), layout: &bgl, entries: &[wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) }] });
                                let layer_copies = layer_views.iter().map(|v| device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("copy"), layout: &bgl, entries: &[wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(v) }] })).collect();
                                let mut live_inputs: Vec<(usize, wgpu::Buffer)> = Vec::new();
                                let resample = shutter::Plan::new(&graph, &index, &writers, i, im.shutter > 0.0 || im.rolling_readout > 0.0);
                                for &j in &resample.inputs {
                                    if let (Rt::Buffer { buffer, .. }, true) = (&nodes[j], live[j].is_some()) {
                                        live_inputs.push((j, buffer.clone()));
                                    }
                                }
                                Accum { view, layer_views, layer_copies, pipeline, copy, copy_bind, samples: im.samples, shutter: im.shutter,
                                    rolling_readout: im.rolling_readout, readout_bands: im.readout_bands.unwrap_or(32).clamp(2,8192),
                                    live: live_inputs, resample, bands: 1, pass_seconds: 0.0 }
                            });
                            Rt::Image { k: krt, pipeline, tex, layers, prev, acc }
                        }
                        NodeKind::Draw(d) => {
                            let (tex, depth_view, pass, logical, physical) = draw_setup.take().unwrap();
                            let add = wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add };
                            let blend = match d.blend {
                                Blend::Opaque => None,
                                Blend::Alpha => Some(wgpu::BlendState::ALPHA_BLENDING),
                                Blend::Add => Some(wgpu::BlendState { color: add, alpha: add }),
                            };
                            let topology = match d.topology {
                                Topology::Triangles => wgpu::PrimitiveTopology::TriangleList,
                                Topology::Lines => wgpu::PrimitiveTopology::LineList,
                                Topology::Points => wgpu::PrimitiveTopology::PointList,
                            };
                            let cull = match d.cull {
                                Cull::None => None,
                                Cull::Back => Some(wgpu::Face::Back),
                                Cull::Front => Some(wgpu::Face::Front),
                            };
                            let pipeline = render_pipeline(
                                blend,
                                topology,
                                pass.color.as_ref().map(|_| pass.format),
                                cull,
                                pass.depth.as_ref().map(|_| pass.depth_write),
                                pass.samples,
                            );
                            let clear = wgpu::Color { r: d.clear[0], g: d.clear[1], b: d.clear[2], a: d.clear[3] };
                            Rt::Draw { k: krt, pipeline, tex, depth_view, pass, logical, physical, instances: d.instances as u32, vertices: d.vertices, clear }
                        }
                        NodeKind::Compute(c) => {
                            let pipe = |entry: &str| {
                                device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                                    label: Some(&node.id),
                                    layout: Some(&layout),
                                    module: &module,
                                    entry_point: Some(entry),
                                    compilation_options: Default::default(),
                                    cache: None,
                                })
                            };
                            let groups = c.count.div_ceil(64);
                            let gx = groups.min(32768) as u32;
                            let gy = groups.div_ceil(gx as u64) as u32;
                            Rt::Compute {
                                step: pipe("sw_step"),
                                init: k.has_init.then(|| pipe("sw_init")),
                                k: krt,
                                count: c.count,
                                dispatch: (gx, gy),
                                row: gx * 64,
                                frames: vec![0u8; (slot as u64 * runs) as usize],
                                slot,
                                params_slot,
                            }
                        }
                        _ => unreachable!(),
                    }
                }
            };
            if engine.describe {
                web[i] = describe(&graph, &index, i, &rt, described.take(), scale);
            }
            nodes[i] = rt;
            build_ms[i] += t.elapsed().as_secs_f64() * 1e3;
        }
        // (In a browser these answers arrive later, as events the page listens for.)
        #[cfg(not(target_arch = "wasm32"))]
        {
            if let Some(err) = pollster::block_on(internal_scope.pop()) {
                let text = err.to_string();
                let mut d = Diagnostic::error(format!("the GPU's shader compiler rejected a kernel that passed validation: {}", text.lines().take(6).collect::<Vec<_>>().join(" | ")));
                if text.contains("packed_float3") {
                    d = d.note("cause: a vec3f struct field with an f32 packed right after it, multiplied by a matrix. Store such data as vec4f (use .xyz), or order struct fields so each vec3f is followed by another vec3f");
                }
                let _ = pollster::block_on(scope.pop());
                return Err(Failure::one(d).into());
            }
            if let Some(err) = pollster::block_on(scope.pop()) {
                return Err(Failure::one(
                    Diagnostic::error(format!("the GPU rejected the compiled graph: {err}"))
                        .note("this is an engine bug or an unsupported kernel construct; the message above names the node"),
                )
                .into());
            }
        }
        #[cfg(target_arch = "wasm32")]
        {
            drop(internal_scope);
            drop(scope);
        }

        // Stateful closure: compute nodes, feedback images, and everything upstream of them.
        let mut in_step = vec![false; n];
        for &i in &needed {
            let stateful = match &graph.nodes[i].kind {
                NodeKind::Compute(c) => !c.stateless,
                NodeKind::Image(im) => im.feedback.is_some(),
                _ => false,
            };
            if stateful {
                let mut stack = vec![i];
                while let Some(j) = stack.pop() {
                    if std::mem::replace(&mut in_step[j], true) {
                        continue;
                    }
                    if let Some(bind) = graph.nodes[j].kind.bind() {
                        stack.extend(bind.values().filter_map(|t| index.get(bind_target(t).0).copied()));
                    }
                    // A buffer needs the kernels that fill it. (Missing this, a step that read a
                    // capture drawn from sorted splats saw it drawn before the sort ever ran — and
                    // a picture that never changes is not drawn again: it stayed black.)
                    stack.extend(writers[j].iter().copied());
                    // A shared draw target needs every draw that renders into it.
                    for (m, other) in graph.nodes.iter().enumerate() {
                        if matches!(&other.kind, NodeKind::Draw(o) if o.into.as_deref() == Some(graph.nodes[j].id.as_str())) {
                            stack.push(m);
                        }
                    }
                }
            }
        }
        let step_set: Vec<usize> = needed.iter().copied().filter(|i| in_step[*i]).collect();

        // Which nodes give the same result on every frame? Start from what each node is by itself,
        // then take away any node that reads something that changes, until nothing more changes.
        for &i in &needed {
            let node = &graph.nodes[i];
            let moving = |params: &BTreeMap<String, Signal>| params.values().any(|s| !s.is_constant());
            varies[i] |= match &node.kind {
                NodeKind::Buffer(_) => live[i].is_some(),
                NodeKind::Image(im) => im.feedback.is_some() || moving(&im.params) || node.when.is_some(),
                NodeKind::Draw(d) => moving(&d.params) || node.when.is_some(),
                NodeKind::Compute(c) => !c.stateless || moving(&c.params),
                NodeKind::Picture(_) => false,
                NodeKind::Vector(_) | NodeKind::Clip(_) => true,
            };
        }
        loop {
            let mut changed = false;
            for &i in &needed {
                if varies[i] {
                    continue;
                }
                let node = &graph.nodes[i];
                let mut v = writers[i].iter().any(|&w| varies[w]);
                if let Some(bind) = node.kind.bind() {
                    v |= bind.values().any(|t| index.get(bind_target(t).0).map(|&j| varies[j]).unwrap_or(true));
                }
                match &node.kind {
                    // Draws into one target make one picture: all of them, or none.
                    NodeKind::Draw(d) => {
                        let root = d.into.as_deref().unwrap_or(&node.id);
                        v |= graph.nodes.iter().enumerate().any(|(m, o)| {
                            varies[m] && (o.id == root || matches!(&o.kind, NodeKind::Draw(x) if x.into.as_deref() == Some(root)))
                        });
                    }
                    // Kernels of one loop run together.
                    NodeKind::Compute(c) if c.group.is_some() => {
                        v |= graph.nodes.iter().enumerate().any(|(m, o)| varies[m] && matches!(&o.kind, NodeKind::Compute(x) if x.group == c.group));
                    }
                    _ => {}
                }
                if v {
                    varies[i] = true;
                    changed = true;
                }
            }
            if !changed {
                break;
            }
        }
        let unchanging: Vec<bool> = (0..n).map(|i| !varies[i] && !matches!(graph.nodes[i].kind, NodeKind::Buffer(_))).collect();

        let warnings = diags;
        Ok(Self { graph, scale, warnings, nodes, needed, step_set, state_frame: -1, cleared: vec![false; n], live, build_ms, written, checkpoints: Vec::new(), checkpoint_every: 0, steps_run: 0, worlds, unchanging, settled: vec![false; n], settled_under: (None, false), runs: vec![0; n], drawn_at: vec![None; n], web })
    }

    pub fn fps(&self) -> f64 {
        self.graph.fps
    }

    /// Physical size of the final picture: video size × preview scale, rounded for H.264.
    pub fn output_size(&self) -> (u32, u32) {
        let w = ((self.graph.size[0] as f64 * self.scale / 4.0).round() as u32).max(1) * 4;
        let h = ((self.graph.size[1] as f64 * self.scale / 2.0).round() as u32).max(1) * 2;
        (w, h)
    }

    /// The texture a node produced, if it is a texture node that was built.
    pub fn texture(&self, id: &str) -> Option<TextureInfo<'_>> {
        let (node, layer) = match id.split_once('#') {
            Some((n, l)) => (n, Some(l)),
            None => (id, None),
        };
        let i = self.graph.nodes.iter().position(|n| n.id == node)?;
        let tex = match (layer, &self.nodes[i]) {
            (None, rt) => rt.tex(),
            (Some(l), Rt::Image { layers, .. }) => layers.iter().find(|(n, _)| n == l).map(|(_, t)| t),
            _ => None,
        };
        tex.map(|tex| TextureInfo {
            texture: &tex.texture,
            view: &tex.view,
            float: tex.format == wgpu::TextureFormat::Rgba16Float,
            logical: tex.logical,
        })
    }

    pub fn output(&self) -> TextureInfo<'_> {
        self.texture(&self.graph.output).expect("output validated at compile")
    }

    /// Raw contents of a buffer node.
    pub fn read_buffer(&self, engine: &Engine, id: &str) -> Option<Result<(Vec<u8>, u32)>> {
        let i = self.graph.nodes.iter().position(|n| n.id == id)?;
        match &self.nodes[i] {
            Rt::Buffer { buffer, bytes, stride, .. } => Some(engine.gpu.read_buffer(buffer, bytes.div_ceil(4) * 4).map(|b| (b, *stride))),
            _ => None,
        }
    }

    /// The fields of one element of a buffer node, as the kernels that bind it declare them.
    pub fn buffer_fields(&self, id: &str) -> Option<&[FieldInfo]> {
        let i = self.graph.nodes.iter().position(|n| n.id == id)?;
        match &self.nodes[i] {
            Rt::Buffer { fields, .. } => Some(fields),
            _ => None,
        }
    }

    /// Ids of the buffers a compute kernel writes: where simulations keep their state.
    pub fn written_buffers(&self) -> Vec<&str> {
        self.needed.iter().filter(|&&i| self.written[i] && matches!(self.nodes[i], Rt::Buffer { .. })).map(|&i| self.graph.nodes[i].id.as_str()).collect()
    }

    /// Ids of the buffer nodes that were built.
    pub fn buffer_nodes(&self) -> Vec<&str> {
        self.needed.iter().filter(|&&i| matches!(self.nodes[i], Rt::Buffer { .. })).map(|&i| self.graph.nodes[i].id.as_str()).collect()
    }

    /// Every vector item of a node (groups flattened) as it is at `frame`.
    pub fn vector_states(&self, id: &str, frame: u32) -> Vec<ItemState> {
        let t = frame as f64 / self.graph.fps;
        let mut out = Vec::new();
        let Some(i) = self.graph.nodes.iter().position(|n| n.id == id) else { return out };
        let (Rt::Vector { items, .. }, NodeKind::Vector(v)) = (&self.nodes[i], &self.graph.nodes[i].kind) else { return out };
        if let Some([a, b]) = self.graph.nodes[i].when {
            if t < a || t >= b {
                return out;
            }
        }
        for (k, (p, it)) in items.iter().zip(&v.items).enumerate() {
            let it = following(&self.graph, it, t);
            p.states(&it, t, vello::kurbo::Affine::IDENTITY, 1.0, &format!("{id}/{k}"), &mut out);
        }
        out
    }

    /// A coverage mask (0–255 per pixel, `width`×`height`) of one text item, addressed by the
    /// `path` that `vector_states` reports ("node/2/0").
    /// Split an item path ("intro/words/2/0") into its vector node's id ("intro/words") and the
    /// item indices ([2, 0]). A script may put slashes in node ids, so the node is the
    /// longest leading part that names one.
    pub fn split_item_path<'a>(&self, path: &'a str) -> (&'a str, Vec<usize>) {
        let mut cut = path.len();
        loop {
            let head = &path[..cut];
            if self.graph.node(head).is_some() {
                let rest = path[cut..].split('/').filter(|p| !p.is_empty()).filter_map(|p| p.parse().ok()).collect();
                return (head, rest);
            }
            match head.rfind('/') {
                Some(i) => cut = i,
                None => return (path.split('/').next().unwrap_or(""), vec![]),
            }
        }
    }

    pub fn text_mask(&self, engine: &mut Engine, path: &str, frame: u32, width: u32, height: u32) -> Result<Vec<u8>> {
        let t = frame as f64 / self.graph.fps;
        let (id, indices) = self.split_item_path(path);
        let i = self.graph.nodes.iter().position(|n| n.id == id).ok_or_else(|| anyhow::anyhow!("no node {id:?}"))?;
        let (Rt::Vector { items, .. }, NodeKind::Vector(v)) = (&self.nodes[i], &self.graph.nodes[i].kind) else {
            anyhow::bail!("{id:?} is not a vector node")
        };
        let mut scene = Scene::new();
        if let Some((first, rest)) = indices.split_first() {
            if let (Some(p), Some(it)) = (items.get(*first), v.items.get(*first)) {
                let to_pixels = vello::kurbo::Affine::scale_non_uniform(width as f64 / self.graph.size[0] as f64, height as f64 / self.graph.size[1] as f64);
                let it = following(&self.graph, it, t);
                p.draw_text_mask(&it, t, to_pixels, rest, &mut scene);
            }
        }
        let rgba = engine.render_scene(&scene, width, height)?;
        Ok(rgba.chunks_exact(4).map(|p| p[0]).collect())
    }

    /// The `when` window of the node an item path ("node/2/0") belongs to: its scene, in effect.
    pub fn window_of(&self, item_path: &str) -> Option<[f64; 2]> {
        let (id, _) = self.split_item_path(item_path);
        self.graph.node(id).and_then(|n| n.when)
    }

    /// Ids of the vector nodes that run.
    pub fn vector_nodes(&self) -> Vec<String> {
        self.needed.iter().filter(|&&i| matches!(self.nodes[i], Rt::Vector { .. })).map(|&i| self.graph.nodes[i].id.clone()).collect()
    }

    /// Clips that are showing at `frame`: (node id, source seconds).
    pub fn clips_at(&self, frame: u32) -> Vec<(String, f64)> {
        let t = frame as f64 / self.graph.fps;
        self.graph
            .nodes
            .iter()
            .zip(&self.nodes)
            .filter_map(|(n, rt)| match rt {
                Rt::Clip { at, .. } if n.when.map(|[a, b]| t >= a && t < b).unwrap_or(true) => Some((n.id.clone(), at.scalar(t))),
                _ => None,
            })
            .collect()
    }

    /// How many times each clip's decoder had to restart (seek), by node id.
    pub fn clip_restarts(&self) -> Vec<(String, u32)> {
        self.graph
            .nodes
            .iter()
            .zip(&self.nodes)
            .filter_map(|(n, rt)| match rt {
                Rt::Clip { decoder, .. } => Some((n.id.clone(), decoder.restarts)),
                _ => None,
            })
            .collect()
    }

    /// How many times a node has run so far (None if there is no such node).
    pub fn runs_of(&self, id: &str) -> Option<u64> {
        self.graph.nodes.iter().position(|n| n.id == id).map(|i| self.runs[i])
    }

    /// Ids of the nodes that actually run, in order.
    pub fn active_nodes(&self) -> Vec<&str> {
        self.needed.iter().map(|&i| self.graph.nodes[i].id.as_str()).collect()
    }

    /// Render `frame`. Stateful nodes are advanced (or rewound and replayed) as needed, so any
    /// frame can be requested in any order and always gives the same pixels.
    pub fn render_frame(&mut self, engine: &mut Engine, frame: u32) -> Result<()> {
        self.render_frame_profiled(engine, frame, None)
    }

    /// Forget that the current frame was drawn, so the next `render_frame` of it draws again
    /// (after a setting such as the sample limit changed). False, and nothing forgotten, for a
    /// program that carries state from frame to frame: that one cannot draw a frame twice.
    pub fn redraw(&mut self) -> bool {
        if !self.step_set.is_empty() {
            return false;
        }
        self.state_frame = i64::MIN / 2;
        true
    }

    /// Like `render_frame`, but waits for the GPU after each node and records milliseconds per node.
    pub fn render_frame_profiled(&mut self, engine: &mut Engine, frame: u32, mut profile: Option<&mut Vec<f64>>) -> Result<()> {
        let target = frame as i64;
        if self.state_frame == target {
            return Ok(());
        }
        if self.step_set.is_empty() {
            self.state_frame = target - 1;
        } else if self.state_frame > target || target - self.state_frame > self.checkpoint_every.max(1) {
            // Start from the latest saved state before the target, if that is closer than where we are.
            let best = self.checkpoints.iter().filter(|c| c.frame < target).max_by_key(|c| c.frame).map(|c| c.frame);
            match best {
                Some(at) if self.state_frame > target || at > self.state_frame => self.restore(engine, at),
                _ if self.state_frame > target => self.reset_state(engine),
                _ => {}
            }
        }
        while self.state_frame < target {
            let g = self.state_frame + 1;
            let set = if g == target { self.needed.clone() } else { self.step_set.clone() };
            let prof = if g == target { profile.as_deref_mut() } else { None };
            self.run(engine, &set, g as u32, prof)?;
            self.state_frame = g;
            self.steps_run += 1;
            if self.checkpoint_every > 0 && g % self.checkpoint_every == 0 && !self.checkpoints.iter().any(|c| c.frame == g) {
                self.save(engine, g);
            }
        }
        Ok(())
    }

    /// The nodes that hold simulation state: buffers compute kernels write, and feedback textures.
    fn state_nodes(&self) -> (Vec<usize>, Vec<usize>) {
        let buffers = self.step_set.iter().copied().filter(|&i| self.written[i] && matches!(self.nodes[i], Rt::Buffer { .. })).collect();
        let textures = self.step_set.iter().copied().filter(|&i| matches!(self.nodes[i], Rt::Image { prev: Some(_), .. })).collect();
        (buffers, textures)
    }

    /// Bytes one saved state takes.
    pub fn state_bytes(&self) -> u64 {
        let (buffers, textures) = self.state_nodes();
        let b: u64 = buffers.iter().map(|&i| if let Rt::Buffer { buffer, .. } = &self.nodes[i] { buffer.size() } else { 0 }).sum();
        let t: u64 = textures
            .iter()
            .map(|&i| match &self.nodes[i] {
                Rt::Image { prev: Some(p), .. } => p.texture.width() as u64 * p.texture.height() as u64 * if p.format == wgpu::TextureFormat::Rgba16Float { 8 } else { 4 },
                _ => 0,
            })
            .sum();
        b + t
    }

    /// Keep copies of the simulation state as frames go by, using at most `budget` bytes of GPU
    /// memory, so that going back in time replays from the nearest copy instead of from frame 0.
    /// For long-lived sessions (the server); a one-shot render never looks back and needs none.
    pub fn keep_checkpoints(&mut self, budget: u64) {
        let each = self.state_bytes();
        let frames = (self.graph.duration * self.graph.fps).ceil().max(1.0) as u64;
        let room = if each == 0 { 0 } else { (budget / each).min(512) };
        self.checkpoint_every = if room == 0 { 0 } else { frames.div_ceil(room).max(1) as i64 };
    }

    /// How many frames apart saved states are (0 = none are kept).
    pub fn checkpoint_interval(&self) -> i64 {
        self.checkpoint_every
    }

    fn save(&mut self, engine: &Engine, frame: i64) {
        let (buffers, textures) = self.state_nodes();
        let device = &engine.gpu.device;
        let mut enc = device.create_command_encoder(&Default::default());
        let mut c = Checkpoint { frame, buffers: Vec::new(), textures: Vec::new() };
        for i in buffers {
            let Rt::Buffer { buffer, .. } = &self.nodes[i] else { continue };
            let copy = device.create_buffer(&wgpu::BufferDescriptor { label: Some("checkpoint"), size: buffer.size(), usage: wgpu::BufferUsages::COPY_SRC | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
            enc.copy_buffer_to_buffer(buffer, 0, &copy, 0, buffer.size());
            c.buffers.push((i, copy));
        }
        for i in textures {
            let Rt::Image { prev: Some(p), .. } = &self.nodes[i] else { continue };
            let copy = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("checkpoint"),
                size: p.texture.size(),
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: p.format,
                usage: wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            });
            enc.copy_texture_to_texture(p.texture.as_image_copy(), copy.as_image_copy(), p.texture.size());
            c.textures.push((i, copy));
        }
        engine.gpu.queue.submit([enc.finish()]);
        self.checkpoints.push(c);
    }

    fn restore(&mut self, engine: &Engine, frame: i64) {
        let Some(c) = self.checkpoints.iter().find(|c| c.frame == frame) else { return };
        let mut enc = engine.gpu.device.create_command_encoder(&Default::default());
        for (i, copy) in &c.buffers {
            if let Rt::Buffer { buffer, .. } = &self.nodes[*i] {
                enc.copy_buffer_to_buffer(copy, 0, buffer, 0, buffer.size());
            }
        }
        for (i, copy) in &c.textures {
            if let Rt::Image { prev: Some(p), .. } = &self.nodes[*i] {
                enc.copy_texture_to_texture(copy.as_image_copy(), p.texture.as_image_copy(), p.texture.size());
            }
        }
        engine.gpu.queue.submit([enc.finish()]);
        self.state_frame = frame;
    }

    /// Rewind stateful nodes to "before frame 0": zero every buffer and every feedback texture.
    fn reset_state(&mut self, engine: &Engine) {
        let mut enc = engine.gpu.device.create_command_encoder(&Default::default());
        for rt in &self.nodes {
            match rt {
                Rt::Buffer { buffer, init: None, .. } => enc.clear_buffer(buffer, 0, None),
                Rt::Buffer { buffer, init: Some(data), .. } => engine.gpu.queue.write_buffer(buffer, 0, data),
                Rt::Image { prev: Some(p), .. } => drop(begin(&mut enc, &p.view, wgpu::Color::TRANSPARENT)),
                _ => {}
            }
        }
        engine.gpu.queue.submit([enc.finish()]);
        self.state_frame = -1;
        // Buffers were just emptied, including ones an unchanging kernel had filled.
        self.settled.iter_mut().for_each(|s| *s = false);
    }

    /// The buffers compute node `i` writes.
    fn writes_of(&self, i: usize) -> Vec<usize> {
        let Some(bind) = self.graph.nodes[i].kind.bind() else { return vec![] };
        let index: HashMap<&str, usize> = self.graph.nodes.iter().enumerate().map(|(k, n)| (n.id.as_str(), k)).collect();
        bind.values().filter_map(|t| index.get(bind_target(t).0).copied()).filter(|&j| self.written[j]).collect()
    }

    /// The compute nodes that step together with node `i`, in order (just `i` if it has no group).
    fn group_of(&self, i: usize) -> Vec<usize> {
        let NodeKind::Compute(c) = &self.graph.nodes[i].kind else { return vec![i] };
        let Some(g) = c.group else { return vec![i] };
        self.needed.iter().copied().filter(|&j| matches!(&self.graph.nodes[j].kind, NodeKind::Compute(o) if o.group == Some(g))).collect()
    }

    /// Run a group of compute kernels for one video frame. A simulation: at its first frame every
    /// `init` runs once; after that each substep runs every kernel in order, `repeat` blocks
    /// looping as declared. A stateless group: `init`s, then one round of steps, on every frame.
    /// All of it is one compute pass in the frame's single submit.
    fn step_group(&mut self, engine: &Engine, enc: &mut wgpu::CommandEncoder, members: &[usize], frame: u32, exposure_offset: f64) {
        let fps = self.graph.fps;
        let size = (self.graph.size[0] as f64, self.graph.size[1] as f64);
        let t0 = self.graph.nodes[members[0]].t0;
        let local_frame = frame as i64 - (t0 * fps).round() as i64;
        if local_frame < 0 {
            return; // the simulation has not started yet
        }
        let of = |i: usize| match &self.graph.nodes[i].kind {
            NodeKind::Compute(c) => c,
            _ => unreachable!(),
        };
        let stateless = of(members[0]).stateless;
        let (starting, stepping) = (stateless || local_frame == 0, stateless || local_frame > 0);
        let substeps = if stepping { of(members[0]).substeps } else { 1 };
        let paths: Vec<&[(u32, u32)]> = members.iter().map(|&i| of(i).repeats.as_slice()).collect();
        // The order of runs within one substep: (member, index within its innermost repeat).
        fn expand(paths: &[&[(u32, u32)]], lo: usize, hi: usize, depth: usize, turn: u32, out: &mut Vec<(usize, u32)>) {
            let mut m = lo;
            while m < hi {
                match paths[m].get(depth) {
                    None => {
                        out.push((m, turn));
                        m += 1;
                    }
                    Some(&(block, times)) => {
                        let mut end = m + 1;
                        while end < hi && paths[end].get(depth).map(|r| r.0) == Some(block) {
                            end += 1;
                        }
                        for k in 0..times {
                            expand(paths, m, end, depth + 1, k, out);
                        }
                        m = end;
                    }
                }
            }
        }
        let mut order = Vec::new();
        expand(&paths, 0, members.len(), 0, 0, &mut order);
        let dt = if stateless { 1.0 / fps } else if stepping { 1.0 / (fps * substeps as f64) } else { 0.0 };
        let now = local_frame as f64 / fps + exposure_offset;
        // Uniform values for every run, then the passes that use them.
        let mut used = vec![0u32; members.len()];
        let mut runs: Vec<(usize, u32, u32, bool)> = Vec::new(); // (member, frame offset, params offset, is init)
        for s in 0..substeps {
            let t = if stateless { now } else if stepping { (local_frame as f64 - 1.0) / fps + dt * (s as f64 + 1.0) } else { 0.0 };
            for &i in members {
                let Rt::Compute { k, params_slot, .. } = &mut self.nodes[i] else { continue };
                let at = (*params_slot * s) as usize;
                for (info, sig) in &k.params {
                    pack_param(&mut k.params_bytes[at..], info, &sig.eval(t + t0));
                }
            }
            let mut plan: Vec<(usize, u32, bool)> = Vec::new();
            if starting && s == 0 {
                plan.extend((0..members.len()).map(|m| (m, 0, true)));
            }
            if stepping {
                plan.extend(order.iter().map(|&(m, turn)| (m, turn, false)));
            }
            for (m, turn, is_init) in plan {
                let Rt::Compute { count, row, frames, slot, params_slot, init, .. } = &mut self.nodes[members[m]] else { continue };
                if is_init && init.is_none() {
                    continue;
                }
                let at = (used[m] * *slot) as usize;
                frames[at..at + FRAME_UNIFORM_BYTES as usize].copy_from_slice(&frame_bytes(t, dt, local_frame as u32, *count as u32, size, size, *row, (0, 1), turn));
                runs.push((m, at as u32, *params_slot * s, is_init));
                used[m] += 1;
            }
        }
        for (m, &i) in members.iter().enumerate() {
            let Rt::Compute { k, frames, slot, params_slot, .. } = &self.nodes[i] else { continue };
            if used[m] == 0 {
                continue;
            }
            engine.gpu.queue.write_buffer(&k.frame_buf, 0, &frames[..(used[m] * *slot) as usize]);
            if let Some(buf) = &k.params_buf {
                engine.gpu.queue.write_buffer(buf, 0, &k.params_bytes[..(*params_slot * substeps) as usize]);
            }
        }
        let mut pass = enc.begin_compute_pass(&Default::default());
        for (m, frame_at, params_at, is_init) in runs {
            let Rt::Compute { k, step, init, dispatch, .. } = &self.nodes[members[m]] else { continue };
            pass.set_pipeline(if is_init { init.as_ref().unwrap() } else { step });
            if k.params_buf.is_some() {
                pass.set_bind_group(0, &k.bg0, &[frame_at, params_at]);
            } else {
                pass.set_bind_group(0, &k.bg0, &[frame_at]);
            }
            pass.set_bind_group(1, &k.bg1, &[]);
            pass.dispatch_workgroups(dispatch.0, dispatch.1, 1);
        }
    }

    fn run(&mut self, engine: &mut Engine, set: &[usize], frame: u32, mut profile: Option<&mut Vec<f64>>) -> Result<()> {
        let fps = self.graph.fps;
        let time = frame as f64 / fps;
        if let Some(p) = profile.as_deref_mut() {
            p.clear();
            p.resize(self.nodes.len(), 0.0);
            engine.gpu.wait_idle();
        }
        let mut enc = engine.gpu.device.create_command_encoder(&Default::default());
        // A different sample limit changes what multi-sample kernels (and those that read it) produce.
        let under = (engine.max_samples, engine.sample_one_pixel);
        if under != self.settled_under {
            self.settled.iter_mut().for_each(|s| *s = false);
            self.settled_under = under;
        }

        // Draws already recorded as part of an earlier draw's render pass (see the Draw step).
        let mut drawn_in_pass: Vec<usize> = Vec::new();
        for (pos, &i) in set.iter().enumerate() {
            if drawn_in_pass.contains(&i) {
                continue;
            }
            let started = Instant::now();
            let (t0, when) = (self.graph.nodes[i].t0, self.graph.nodes[i].when);
            // Outside its window a node does not run, and its texture is transparent.
            // (Pictures are static uploads: they stay as they are; their consumers are windowed.)
            if let (Some([a, b]), false) = (when, matches!(self.nodes[i], Rt::Picture { .. })) {
                if time < a - 1e-9 || time >= b - 1e-9 {
                    if !self.cleared[i] {
                        if let Some(tex) = self.nodes[i].tex() {
                            drop(begin(&mut enc, &tex.view, wgpu::Color::TRANSPARENT));
                        }
                        self.cleared[i] = true;
                    }
                    continue;
                }
            }
            let was_cleared = std::mem::replace(&mut self.cleared[i], false);
            if self.unchanging[i] {
                if self.settled[i] && !was_cleared && profile.is_none() {
                    continue;
                }
                self.settled[i] = true;
            }
            // Text and shapes whose animations are all over look the same from then on.
            if let NodeKind::Vector(v) = &self.graph.nodes[i].kind {
                let quiet = v.items.iter().map(|it| it.settles_at()).fold(f64::NEG_INFINITY, f64::max) + 1e-6;
                if matches!(self.drawn_at[i], Some(at) if at >= quiet) && time >= quiet && !was_cleared && profile.is_none() {
                    continue;
                }
                self.drawn_at[i] = Some(time);
            }
            self.runs[i] += 1;
            // Kernels see time from the node's own origin; signals stay in absolute time.
            let node_time = time - t0;
            let local_frame = frame as i64 - (t0 * fps).round() as i64;
            match &mut self.nodes[i] {
                Rt::Skipped | Rt::Picture { .. } => {}
                Rt::Buffer { buffer, .. } => {
                    if let Some(l) = &mut self.live[i] {
                        l.write(&engine.gpu, buffer, time);
                    }
                    if let Some(w) = &mut self.worlds[i] {
                        w.update(&engine.gpu, time);
                    }
                }
                Rt::Clip { tex, planes, convert, convert_bind, decoder, at } => {
                    let (w, h) = (decoder.width, decoder.height);
                    let (bytes, changed) = decoder.frame_at(at.scalar(time))?;
                    if changed || was_cleared {
                        let y_len = (w * h) as usize;
                        let c_len = y_len / 4;
                        let parts = [(&bytes[..y_len], w, h), (&bytes[y_len..y_len + c_len], w / 2, h / 2), (&bytes[y_len + c_len..], w / 2, h / 2)];
                        for (plane, (data, pw, ph)) in planes.iter().zip(parts) {
                            engine.gpu.queue.write_texture(
                                plane.as_image_copy(),
                                data,
                                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(pw), rows_per_image: Some(ph) },
                                wgpu::Extent3d { width: pw, height: ph, depth_or_array_layers: 1 },
                            );
                        }
                        let mut pass = begin(&mut enc, &tex.view, wgpu::Color::BLACK);
                        pass.set_pipeline(convert);
                        pass.set_bind_group(0, &*convert_bind, &[]);
                        pass.draw(0..3, 0..1);
                    }
                }
                Rt::Image { acc: Some(_), .. } => {
                    // Temporarily move this image out so pure upstream compute
                    // groups can be dispatched against the rest of the graph.
                    let mut image = std::mem::replace(&mut self.nodes[i], Rt::Skipped);
                    let Rt::Image { k, tex, layers, acc: Some(acc), .. } = &mut image else { unreachable!() };
                    // Buffer and uniform writes take effect per submit, so every sample is its own.
                    let done = std::mem::replace(&mut enc, engine.gpu.device.create_command_encoder(&Default::default()));
                    engine.gpu.queue.submit([done.finish()]);
                    let n = acc.samples.min(engine.max_samples.unwrap_or(u32::MAX)).max(1);
                    let (mut queued, mut since) = (0u32, Instant::now());
                    // Once per frame, find what moves across the shutter; only that is updated per sample.
                    let timed = acc.shutter != 0.0 || acc.rolling_readout != 0.0;
                    if timed {
                        let (t0, t1) = (time, time + (acc.shutter + acc.rolling_readout) / fps);
                        for (j, buffer) in &acc.live {
                            if let Some(l) = &mut self.live[*j] {
                                l.begin_shutter(&engine.gpu, buffer, t0, t1);
                            }
                            if let Some(w) = &mut self.worlds[*j] {
                                w.begin_shutter(&engine.gpu, t0, t1);
                            }
                        }
                    }
                    let (width, height) = (tex.texture.width(), tex.texture.height());
                    // Scan timing must not depend on dynamic GPU load balancing.
                    // Each scan has one moment, even if it needs several draws.
                    let scans = if acc.rolling_readout > 0.0 { acc.readout_bands.min(height) } else { 1 };
                    for s in 0..n {
                        let slices = acc.bands.div_ceil(scans).clamp(1, height / scans);
                        let bands = scans * slices;
                        for band in 0..bands {
                            let scan = band / slices;
                            let stripe = band % slices;
                            let start = height * scan / scans;
                            let end = height * (scan + 1) / scans;
                            let y0 = start + (end - start) * stripe / slices;
                            let y1 = start + (end - start) * (stripe + 1) / slices;
                            let mut one = engine.gpu.device.create_command_encoder(&Default::default());
                            if stripe == 0 {
                                let delay = (scan as f64 + 0.5) / scans as f64 * acc.rolling_readout;
                                let at = time + ((s as f64 + 0.5) / n as f64 * acc.shutter + delay) / fps;
                                if timed {
                                    for (j, buffer) in &acc.live {
                                        if let Some(l) = &mut self.live[*j] {
                                            l.write(&engine.gpu, buffer, at);
                                        }
                                        if let Some(w) = &mut self.worlds[*j] {
                                            w.update(&engine.gpu, at);
                                        }
                                    }
                                    self.resample(engine, &mut one, &acc.resample, frame, at);
                                }
                                write_uniforms(&engine.gpu, k, at - t0, at, 1.0 / fps, local_frame.max(0) as u32, 0, tex, 0, (s, n));
                            }
                            {
                                let load = if s == 0 && band == 0 { wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT) } else { wgpu::LoadOp::Load };
                                let attachments: Vec<Option<wgpu::RenderPassColorAttachment>> = std::iter::once(&acc.view)
                                    .chain(acc.layer_views.iter())
                                    .map(|view| Some(wgpu::RenderPassColorAttachment { view, depth_slice: None, resolve_target: None, ops: wgpu::Operations { load, store: wgpu::StoreOp::Store } }))
                                    .collect();
                                let mut pass = one.begin_render_pass(&wgpu::RenderPassDescriptor { label: None, color_attachments: &attachments, ..Default::default() });
                                let w = 1.0 / n as f64;
                                pass.set_blend_constant(wgpu::Color { r: w, g: w, b: w, a: w });
                                if engine.sample_one_pixel {
                                    pass.set_scissor_rect(0, y0, 1, 1);
                                } else {
                                    pass.set_scissor_rect(0, y0, width, y1 - y0);
                                }
                                pass.set_pipeline(&acc.pipeline);
                                pass.set_bind_group(0, &k.bg0, &[]);
                                pass.set_bind_group(1, &k.bg1, &[]);
                                pass.draw(0..3, 0..1);
                            }
                            if s + 1 == n && band + 1 == bands {
                                for (target, bind) in std::iter::once((&tex.view, &acc.copy_bind)).chain(layers.iter().map(|(_, t)| &t.view).zip(acc.layer_copies.iter())) {
                                    let mut pass = begin(&mut one, target, wgpu::Color::TRANSPARENT);
                                    pass.set_pipeline(&acc.copy);
                                    pass.set_bind_group(0, bind, &[]);
                                    pass.draw(0..3, 0..1);
                                }
                            }
                            engine.gpu.queue.submit([one.finish()]);
                        }
                        // Let about a tenth of a second of work queue up, then wait for it: passes
                        // must not pile up behind each other, but waiting after each one wastes time.
                        queued += 1;
                        if acc.pass_seconds == 0.0 || queued as f64 * acc.pass_seconds >= 0.1 || s + 1 == n {
                            engine.gpu.wait_idle();
                            let per_pass = since.elapsed().as_secs_f64() / queued as f64;
                            // The very first pass also pays for warming the pipeline up.
                            acc.pass_seconds = if acc.pass_seconds == 0.0 { per_pass * 0.5 } else { acc.pass_seconds * 0.7 + per_pass * 0.3 };
                            // Aim for single draws of at most ~60 ms.
                            let per_band = acc.pass_seconds / acc.bands as f64;
                            if per_band > 0.06 && acc.bands < 256 {
                                acc.bands *= 2;
                            } else if per_band < 0.012 && acc.bands > 1 {
                                acc.bands /= 2;
                            }
                            queued = 0;
                            since = Instant::now();
                        }
                    }
                    if timed {
                        for (j, buffer) in &acc.live {
                            if let Some(l) = &mut self.live[*j] {
                                l.end_shutter();
                                l.write(&engine.gpu, buffer, time);
                            }
                            if let Some(w) = &mut self.worlds[*j] {
                                w.end_shutter();
                                w.update(&engine.gpu, time);
                            }
                        }
                        if !acc.resample.is_empty() {
                            // Restore once, before any guide, later draw or
                            // second image reads the shared geometry.
                            let mut restore = engine.gpu.device.create_command_encoder(&Default::default());
                            self.resample(engine, &mut restore, &acc.resample, frame, time);
                            engine.gpu.queue.submit([restore.finish()]);
                        }
                    }
                    self.nodes[i] = image;
                }
                Rt::Image { k, pipeline, tex, layers, prev, .. } => {
                    if let (Some(prev), true) = (prev.as_ref(), local_frame <= 0) {
                        drop(begin(&mut enc, &prev.view, wgpu::Color::TRANSPARENT));
                    }
                    // A single-sample kernel is told the sample limit in force (0 = none), so filters can adapt to previews.
                    write_uniforms(&engine.gpu, k, node_time, time, 1.0 / fps, local_frame.max(0) as u32, 0, tex, 0, (0, engine.max_samples.unwrap_or(0)));
                    {
                        let attachments: Vec<Option<wgpu::RenderPassColorAttachment>> = std::iter::once(&tex.view)
                            .chain(layers.iter().map(|(_, t)| &t.view))
                            .map(|view| Some(wgpu::RenderPassColorAttachment { view, depth_slice: None, resolve_target: None, ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store } }))
                            .collect();
                        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor { label: None, color_attachments: &attachments, ..Default::default() });
                        pass.set_pipeline(pipeline);
                        pass.set_bind_group(0, &k.bg0, &[]);
                        pass.set_bind_group(1, &k.bg1, &[]);
                        pass.draw(0..3, 0..1);
                    }
                    if let Some(prev) = prev {
                        enc.copy_texture_to_texture(tex.texture.as_image_copy(), prev.texture.as_image_copy(), tex.texture.size());
                    }
                }
                Rt::Draw { .. } => {
                    // Every draw into one picture that follows this one in order, with nothing else
                    // in between, goes into the same render pass. One pass per draw would load and
                    // store (and resolve, when anti-aliased) the whole picture once per object.
                    let root = match &self.graph.nodes[i].kind {
                        NodeKind::Draw(d) => d.into.clone().unwrap_or_else(|| self.graph.nodes[i].id.clone()),
                        _ => unreachable!(),
                    };
                    let mut members = vec![i];
                    for &j in &set[pos + 1..] {
                        let NodeKind::Draw(d) = &self.graph.nodes[j].kind else { break };
                        if d.into.as_deref() != Some(root.as_str()) {
                            break;
                        }
                        let n = &self.graph.nodes[j];
                        let active = n.when.map(|[a, b]| time >= a - 1e-9 && time < b - 1e-9).unwrap_or(true);
                        if active {
                            members.push(j);
                        }
                        drawn_in_pass.push(j);
                    }
                    for &m in &members {
                        let (mt0, mframe) = (self.graph.nodes[m].t0, frame as i64 - (self.graph.nodes[m].t0 * fps).round() as i64);
                        if let Rt::Draw { k, logical, physical, instances, .. } = &mut self.nodes[m] {
                            write_uniforms_raw(&engine.gpu, k, time - mt0, time, 1.0 / fps, mframe.max(0) as u32, *instances, *logical, *physical, 0, (0, 1));
                        }
                        if m != i {
                            self.runs[m] += 1;
                        }
                    }
                    let Rt::Draw { pass, clear, .. } = &self.nodes[i] else { unreachable!() };
                    let color = pass.color.as_ref().map(|view| wgpu::RenderPassColorAttachment {
                        view,
                        depth_slice: None,
                        resolve_target: pass.resolve.as_ref(),
                        ops: wgpu::Operations {
                            load: if pass.clear { wgpu::LoadOp::Clear(*clear) } else { wgpu::LoadOp::Load },
                            store: wgpu::StoreOp::Store,
                        },
                    });
                    let attachments: Vec<_> = color.into_iter().map(Some).collect();
                    let mut rp = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: None,
                        color_attachments: &attachments,
                        depth_stencil_attachment: pass.depth.as_ref().map(|view| wgpu::RenderPassDepthStencilAttachment {
                            view,
                            depth_ops: Some(wgpu::Operations {
                                load: if pass.clear { wgpu::LoadOp::Clear(1.0) } else { wgpu::LoadOp::Load },
                                store: wgpu::StoreOp::Store,
                            }),
                            stencil_ops: None,
                        }),
                        ..Default::default()
                    });
                    for &m in &members {
                        let Rt::Draw { k, pipeline, instances, vertices, .. } = &self.nodes[m] else { continue };
                        rp.set_pipeline(pipeline);
                        rp.set_bind_group(0, &k.bg0, &[]);
                        rp.set_bind_group(1, &k.bg1, &[]);
                        rp.draw(0..*vertices, 0..*instances);
                    }
                }
                Rt::Compute { .. } => {
                    // A group steps as one: it runs where its first kernel stands.
                    let members = self.group_of(i);
                    if members[0] == i {
                        self.step_group(engine, &mut enc, &members, frame, 0.0);
                        // Moving meshes whose corners this group just wrote: rebuild their structures.
                        let wrote: Vec<usize> = members.iter().flat_map(|&m| self.writes_of(m)).collect();
                        for w in self.worlds.iter_mut().flatten() {
                            w.rebuild_dynamic(&mut enc, &wrote, time);
                        }
                    }
                }
                Rt::Vector { tex, raw, raw_view, resolve, resolve_bind, items } => {
                    let NodeKind::Vector(v) = &self.graph.nodes[i].kind else { unreachable!() };
                    let mut scene = Scene::new();
                    let to_pixels = vello::kurbo::Affine::scale(self.scale);
                    for (p, item) in items.iter().zip(&v.items) {
                        let item = following(&self.graph, item, time);
                        p.draw(&mut scene, &item, time, to_pixels, 1.0);
                    }
                    let params = RenderParams {
                        base_color: Color::from_rgba8(0, 0, 0, 0),
                        width: raw.width(),
                        height: raw.height(),
                        antialiasing_method: AaConfig::Area,
                    };
                    let device = engine.gpu.device.clone();
                    let queue = engine.gpu.queue.clone();
                    engine
                        .vello()?
                        .render_to_texture(&device, &queue, &scene, raw_view, &params)
                        .map_err(|e| anyhow::anyhow!("vector render failed: {e}"))?;
                    let mut pass = begin(&mut enc, &tex.view, wgpu::Color::TRANSPARENT);
                    pass.set_pipeline(resolve);
                    pass.set_bind_group(0, &*resolve_bind, &[]);
                    pass.draw(0..3, 0..1);
                }
            }
            if let Some(p) = profile.as_deref_mut() {
                let done = std::mem::replace(&mut enc, engine.gpu.device.create_command_encoder(&Default::default()));
                engine.gpu.queue.submit([done.finish()]);
                engine.gpu.wait_idle();
                p[i] = started.elapsed().as_secs_f64() * 1e3;
            }
        }
        engine.gpu.queue.submit([enc.finish()]);
        Ok(())
    }
}

/// One built node as plain data (see `Program::web`).
/// Build the ray-tracing structure of a buffer of objects: one bottom level per distinct mesh
/// (a run of `BvhTri` rows: v0, e1, e2 in the first three vec4s), one instance per row.
fn build_world(gpu: &Gpu, label: &str, tris: &[u8], rays: &crate::graph::RayWorld, rows: &[crate::graph::LiveRow], dynamic: Vec<Option<(usize, wgpu::Buffer)>>) -> World {
    let device = &gpu.device;
    let stride = crate::bvh::TRI_BYTES;
    let mut ranges: Vec<(u64, u64)> = Vec::new();
    let mut of_row = Vec::new();
    // (A moving mesh gets a structure of its own, never shared.)
    let mut moving_of_range: Vec<Option<(usize, wgpu::Buffer)>> = Vec::new();
    for (part, dyn_buf) in rays.parts.iter().zip(&dynamic) {
        let key = (part.tri, part.tris);
        let shared = if dyn_buf.is_some() { None } else { ranges.iter().zip(&moving_of_range).position(|(r, m)| *r == key && m.is_none()) };
        of_row.push(shared.unwrap_or_else(|| {
            ranges.push(key);
            moving_of_range.push(dyn_buf.clone());
            ranges.len() - 1
        }));
    }
    let mut made = Vec::new();
    for (first, count) in &ranges {
        // Three corners per triangle, in the order of the table: a hit's primitive index is
        // then the triangle's row (after `first`), where the kernel finds its normals and uvs.
        let mut corners: Vec<u8> = Vec::with_capacity(*count as usize * 36);
        for k in *first..*first + *count {
            let row = &tris[k as usize * stride..(k as usize + 1) * stride];
            let f = |o: usize| f32::from_le_bytes([row[o], row[o + 1], row[o + 2], row[o + 3]]);
            let (v0, e1, e2) = ([f(0), f(4), f(8)], [f(16), f(20), f(24)], [f(32), f(36), f(40)]);
            for c in [v0, [v0[0] + e1[0], v0[1] + e1[1], v0[2] + e1[2]], [v0[0] + e2[0], v0[1] + e2[1], v0[2] + e2[2]]] {
                for x in c {
                    corners.extend_from_slice(&x.to_le_bytes());
                }
            }
        }
        let vertices = device.create_buffer(&wgpu::BufferDescriptor { label: Some("ray-mesh"), size: corners.len().max(36) as u64, usage: wgpu::BufferUsages::BLAS_INPUT | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        gpu.queue.write_buffer(&vertices, 0, &corners);
        let size = wgpu::BlasTriangleGeometrySizeDescriptor {
            vertex_format: wgpu::VertexFormat::Float32x3,
            vertex_count: *count as u32 * 3,
            index_format: None,
            index_count: None,
            flags: wgpu::AccelerationStructureGeometryFlags::OPAQUE,
        };
        let blas = device.create_blas(
            &wgpu::CreateBlasDescriptor { label: Some(label), flags: wgpu::AccelerationStructureFlags::PREFER_FAST_TRACE, update_mode: wgpu::AccelerationStructureUpdateMode::Build },
            wgpu::BlasGeometrySizeDescriptors::Triangles { descriptors: vec![size.clone()] },
        );
        made.push((blas, vertices, size));
    }
    let moving: Vec<(usize, usize, wgpu::Buffer, wgpu::BlasTriangleGeometrySizeDescriptor)> = moving_of_range
        .iter()
        .enumerate()
        .filter_map(|(b, m)| m.as_ref().map(|(node, buffer)| (b, *node, buffer.clone(), made[b].2.clone())))
        .collect();
    let mut enc = device.create_command_encoder(&Default::default());
    let entries: Vec<wgpu::BlasBuildEntry> = made
        .iter()
        .map(|(blas, vertices, size)| wgpu::BlasBuildEntry {
            blas,
            geometry: wgpu::BlasGeometries::TriangleGeometries(vec![wgpu::BlasTriangleGeometry {
                size,
                vertex_buffer: vertices,
                first_vertex: 0,
                vertex_stride: 12,
                index_buffer: None,
                first_index: None,
                transform_buffer: None,
                transform_buffer_offset: None,
            }]),
        })
        .collect();
    enc.build_acceleration_structures(entries.iter(), std::iter::empty());
    gpu.queue.submit([enc.finish()]);
    drop(entries);
    let tlas = device.create_tlas(&wgpu::CreateTlasDescriptor {
        label: Some(label),
        max_instances: rays.parts.len().max(1) as u32,
        flags: wgpu::AccelerationStructureFlags::PREFER_FAST_TRACE,
        update_mode: wgpu::AccelerationStructureUpdateMode::Build,
    });
    let signal = |row: &crate::graph::LiveRow, name: &str, fill: f64| {
        row.get(name).unwrap_or_else(|| if name == "visible" { Signal::constant(fill) } else { Signal::Const(crate::graph::Value::Vec(vec![fill; 3])) })
    };
    let rows = rays
        .parts
        .iter()
        .zip(rows)
        .zip(of_row)
        .map(|((part, row), b)| (b, part.mask, [signal(row, "position", 0.0), signal(row, "offset", 0.0), signal(row, "rotate", 0.0), signal(row, "scale", 1.0), signal(row, "visible", 1.0)]))
        .collect();
    let mut world = World { tlas, blas: made.into_iter().map(|(b, _, _)| b).collect(), dynamic: moving, rows, built: Vec::new(), moving: None };
    // The meshes must be finished before the first top level is built from them: built in the
    // same breath, the top level came out empty on Metal (measured: every ray missed).
    gpu.wait_idle();
    world.update(gpu, 0.0);
    world
}

fn describe(graph: &Graph, index: &HashMap<String, usize>, i: usize, rt: &Rt, kernel: Option<serde_json::Value>, scale: f64) -> serde_json::Value {
    use serde_json::json;
    let node = &graph.nodes[i];
    let mut v = json!({ "id": node.id, "kind": node.kind.name(), "t0": node.t0, "when": node.when });
    if let Some(k) = kernel {
        for (key, value) in k.as_object().unwrap() {
            v[key] = value.clone();
        }
    }
    let format = |f: wgpu::TextureFormat| if f == wgpu::TextureFormat::Rgba16Float { "rgba16float" } else { "rgba8unorm-srgb" };
    if let Some(tex) = rt.tex() {
        v["size"] = json!([tex.texture.width(), tex.texture.height()]);
        v["logical"] = json!([tex.logical.0, tex.logical.1]);
        v["format"] = json!(format(tex.format));
    }
    match (&node.kind, rt) {
        (NodeKind::Buffer(b), Rt::Buffer { buffer, .. }) => {
            v["bytes"] = json!(buffer.size());
            v["live"] = json!(b.has_live());
        }
        (NodeKind::Image(im), Rt::Image { prev, .. }) => {
            v["feedback"] = json!(prev.is_some());
            v["samples"] = json!(im.samples);
        }
        (NodeKind::Draw(d), Rt::Draw { pass, logical, physical, instances, vertices, .. }) => {
            v["logical"] = json!([logical.0, logical.1]);
            v["size"] = json!([physical.0 as u32, physical.1 as u32]);
            v["format"] = json!(format(pass.format));
            v["instances"] = json!(instances);
            v["vertices"] = json!(vertices);
            v["blend"] = json!(match d.blend { Blend::Opaque => "opaque", Blend::Alpha => "alpha", Blend::Add => "add" });
            v["topology"] = json!(match d.topology { Topology::Triangles => "triangle-list", Topology::Lines => "line-list", Topology::Points => "point-list" });
            v["cull"] = json!(match d.cull { Cull::None => "none", Cull::Back => "back", Cull::Front => "front" });
            v["depth"] = json!(pass.depth.is_some());
            v["depthWrite"] = json!(pass.depth_write);
            v["msaa"] = json!(pass.samples);
            v["color"] = json!(pass.color.is_some());
            v["into"] = json!(d.into.as_ref().map(|r| index[r.as_str()]));
            v["clear"] = json!(d.clear);
        }
        (NodeKind::Compute(c), Rt::Compute { count, dispatch, row, .. }) => {
            v["count"] = json!(count);
            v["dispatch"] = json!([dispatch.0, dispatch.1]);
            v["row"] = json!(row);
            v["substeps"] = json!(c.substeps);
            v["repeats"] = json!(c.repeats);
            v["group"] = json!(c.group);
            v["stateless"] = json!(c.stateless);
        }
        (NodeKind::Picture(p), _) => {
            v["src"] = json!(p.src);
            if p.data { v["data"] = json!(true); }
            if !p.pages.is_empty() {
                v["pages"] = json!(p.pages);
                v["budget"] = json!(p.budget);
            }
        }
        _ => {}
    }
    let _ = scale;
    v
}

impl Program {
    /// The first contents of a buffer node (None: it starts as zeros), for `Engine::describe` exports.
    pub fn buffer_start(&self, i: usize) -> Option<&[u8]> {
        match &self.nodes[i] {
            Rt::Buffer { init, .. } => init.as_deref(),
            _ => None,
        }
    }

    /// A live buffer's contents at a time, as the bytes the engine would upload.
    pub fn live_bytes_at(&mut self, i: usize, t: f64) -> Option<Vec<u8>> {
        let l = self.live[i].as_mut()?;
        for (row, f, sig) in &l.cells {
            let v = sig.eval(t);
            for c in 0..f.components as usize {
                let x = v.get(c).copied().unwrap_or(0.0);
                let o = row * l.stride + f.offset as usize + c * 4;
                let b = match f.scalar {
                    Scalar::F32 => (x as f32).to_le_bytes(),
                    Scalar::I32 => (x as i32).to_le_bytes(),
                    Scalar::U32 => (x as u32).to_le_bytes(),
                };
                l.scratch[o..o + 4].copy_from_slice(&b);
            }
        }
        Some(l.scratch.clone())
    }

    /// A kernel node's `Params` uniform at a time (video seconds), as bytes; and whether any of
    /// its params change over time at all.
    pub fn params_bytes_at(&self, i: usize, t: f64) -> Option<(Vec<u8>, bool)> {
        let k = match &self.nodes[i] {
            Rt::Image { k, .. } | Rt::Draw { k, .. } | Rt::Compute { k, .. } => k,
            _ => return None,
        };
        k.params_buf.as_ref()?;
        let one = k.params.iter().map(|(p, _)| p.offset as usize + p.components as usize * 4).max().unwrap_or(0).div_ceil(16) * 16;
        let mut bytes = vec![0u8; one];
        for (info, sig) in &k.params {
            pack_param(&mut bytes, info, &sig.eval(t));
        }
        Some((bytes, k.params.iter().any(|(_, s)| !s.is_constant())))
    }

    /// Indices of the nodes that run, in order.
    pub fn needed(&self) -> &[usize] {
        &self.needed
    }
}

/// An item as it should be drawn at time `t`: if it follows a 3D object, its position is
/// replaced by where that object is on screen now (and it hides when the object is behind the camera).
fn following<'a>(graph: &Graph, item: &'a crate::graph::VectorItem, t: f64) -> Cow<'a, crate::graph::VectorItem> {
    let Some(follow) = &item.xform().follow else { return Cow::Borrowed(item) };
    let mut moved = item.clone();
    match crate::stage3d::follow_at(graph, follow, t) {
        Some(at) => moved.xform_mut().at = at,
        None => moved.xform_mut().opacity = Signal::constant(0.0),
    }
    Cow::Owned(moved)
}

fn begin<'a>(enc: &'a mut wgpu::CommandEncoder, view: &'a wgpu::TextureView, clear: wgpu::Color) -> wgpu::RenderPass<'a> {
    enc.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: None,
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations { load: wgpu::LoadOp::Clear(clear), store: wgpu::StoreOp::Store },
        })],
        ..Default::default()
    })
}

#[allow(clippy::too_many_arguments)]
#[allow(clippy::too_many_arguments)]
fn write_uniforms(gpu: &Gpu, k: &mut KernelRt, time: f64, abs_time: f64, dt: f64, frame: u32, count: u32, tex: &Tex, row: u32, sample: (u32, u32)) {
    let physical = (tex.texture.width() as f64, tex.texture.height() as f64);
    write_uniforms_raw(gpu, k, time, abs_time, dt, frame, count, tex.logical, physical, row, sample);
}

#[allow(clippy::too_many_arguments)]
/// `time` is what the kernel sees (node-local); `abs_time` is video time, used for signals.
#[allow(clippy::too_many_arguments)]
fn write_uniforms_raw(gpu: &Gpu, k: &mut KernelRt, time: f64, abs_time: f64, dt: f64, frame: u32, count: u32, logical: (f64, f64), physical: (f64, f64), row: u32, sample: (u32, u32)) {
    let fb = frame_bytes(time, dt, frame, count, logical, physical, row, sample, 0);
    gpu.queue.write_buffer(&k.frame_buf, 0, &fb);
    if let Some(buf) = &k.params_buf {
        for (info, sig) in &k.params {
            pack_param(&mut k.params_bytes, info, &sig.eval(abs_time));
        }
        gpu.queue.write_buffer(buf, 0, &k.params_bytes);
    }
}

/// The `sw` uniform as bytes.
#[allow(clippy::too_many_arguments)]
fn frame_bytes(time: f64, dt: f64, frame: u32, count: u32, logical: (f64, f64), physical: (f64, f64), row: u32, sample: (u32, u32), iteration: u32) -> [u8; FRAME_UNIFORM_BYTES as usize] {
    let mut fb = [0u8; FRAME_UNIFORM_BYTES as usize];
    fb[0..4].copy_from_slice(&(time as f32).to_le_bytes());
    fb[4..8].copy_from_slice(&(dt as f32).to_le_bytes());
    fb[8..12].copy_from_slice(&frame.to_le_bytes());
    fb[12..16].copy_from_slice(&count.to_le_bytes());
    fb[16..20].copy_from_slice(&(logical.0 as f32).to_le_bytes());
    fb[20..24].copy_from_slice(&(logical.1 as f32).to_le_bytes());
    fb[24..28].copy_from_slice(&row.to_le_bytes());
    fb[28..32].copy_from_slice(&sample.0.to_le_bytes());
    fb[40..44].copy_from_slice(&sample.1.to_le_bytes());
    fb[32..36].copy_from_slice(&(physical.0 as f32).to_le_bytes());
    fb[36..40].copy_from_slice(&(physical.1 as f32).to_le_bytes());
    fb[44..48].copy_from_slice(&iteration.to_le_bytes());
    fb
}
