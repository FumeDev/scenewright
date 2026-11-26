//! Image kernels: user-written WGSL that the engine validates, reflects and runs.
//!
//! A kernel is a plain WGSL file that defines
//!
//! ```wgsl
//! struct Params { speed: f32, tint: vec3f }            // optional; any name → auto-bound
//! fn image(uv: vec2f, t: f32, p: Params) -> vec4f { … } // or fn image(uv: vec2f, t: f32)
//! ```
//!
//! The engine appends its own entry points AFTER the user's code, so every diagnostic line number
//! is the line number in the user's file.

use std::collections::BTreeMap;
use std::time::Instant;

use naga::valid::{Capabilities, ValidationFlags, Validator};

use crate::Gpu;

/// One reflected parameter of a kernel's `Params` struct.
#[derive(Debug, Clone)]
pub struct ParamInfo {
    pub name: String,
    pub ty: String,
    pub offset: u32,
    /// Number of f32/i32/u32 components (1–4).
    pub components: u32,
    pub scalar: ScalarKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScalarKind {
    F32,
    I32,
    U32,
}

/// A diagnostic pointing at the user's source.
#[derive(Debug, Clone)]
pub struct Diagnostic {
    pub line: u32,
    pub column: u32,
    pub message: String,
    pub source_line: String,
    pub notes: Vec<String>,
}

impl std::fmt::Display for Diagnostic {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        writeln!(f, "error at line {}, column {}: {}", self.line, self.column, self.message)?;
        writeln!(f, "  {:>4} | {}", self.line, self.source_line)?;
        writeln!(f, "       | {}^", " ".repeat(self.column.saturating_sub(1) as usize))?;
        for n in &self.notes {
            writeln!(f, "  note: {n}")?;
        }
        Ok(())
    }
}

#[derive(Debug, Default, Clone, Copy)]
pub struct CompileTimings {
    pub validate_ms: f64,
    pub pipeline_ms: f64,
}

pub struct ImageKernel {
    pub params: Vec<ParamInfo>,
    pub timings: CompileTimings,
    pipeline: wgpu::RenderPipeline,
    frame_buf: wgpu::Buffer,
    params_buf: Option<wgpu::Buffer>,
    params_bytes: Vec<u8>,
    bind_group: wgpu::BindGroup,
}

const WRAPPER_HEAD: &str = r#"
// ---- engine wrapper (appended after user code; user line numbers are unchanged) ----
struct SwFrame { time: f32, frame: u32, resolution: vec2f }
@group(0) @binding(0) var<uniform> sw_frame: SwFrame;
@vertex fn sw_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
"#;

fn diag_at(source: &str, offset: usize, message: String, notes: Vec<String>) -> Diagnostic {
    let offset = offset.min(source.len());
    let before = &source[..offset];
    let line = before.matches('\n').count() as u32 + 1;
    let line_start = before.rfind('\n').map(|i| i + 1).unwrap_or(0);
    let column = (offset - line_start) as u32 + 1;
    let source_line = source[line_start..].lines().next().unwrap_or("").to_string();
    Diagnostic { line, column, message, source_line, notes }
}

/// Parse + validate user kernel source. Returns the reflected params and whether `image` takes them.
pub fn check_kernel(user_src: &str) -> Result<(Vec<ParamInfo>, bool, u32), Vec<Diagnostic>> {
    let module = naga::front::wgsl::parse_str(user_src).map_err(|e| {
        let off = e.location(user_src).map(|l| l.offset as usize).unwrap_or(0);
        let notes = e.labels().skip(1).map(|(_, m)| m.to_string()).collect();
        let first = e.labels().next().map(|(_, m)| m.to_string()).unwrap_or_default();
        let msg = if first.is_empty() { e.message().to_string() } else { format!("{} ({first})", e.message()) };
        vec![diag_at(user_src, off, msg, notes)]
    })?;
    let mut validator = Validator::new(ValidationFlags::all(), Capabilities::empty());
    validator.validate(&module).map_err(|e| {
        let mut out = Vec::new();
        let mut msg = e.as_inner().to_string();
        let mut src: Option<&dyn std::error::Error> = std::error::Error::source(e.as_inner());
        while let Some(s) = src {
            msg.push_str(": ");
            msg.push_str(&s.to_string());
            src = s.source();
        }
        let mut spans = e.spans().peekable();
        if spans.peek().is_none() {
            out.push(diag_at(user_src, 0, msg.clone(), vec![]));
        }
        for (span, label) in spans {
            let off = span.to_range().map(|r| r.start).unwrap_or(0);
            out.push(diag_at(user_src, off, format!("{msg} ({label})"), vec![]));
        }
        out
    })?;

    // Find `fn image`.
    let image = module.functions.iter().find(|(_, f)| f.name.as_deref() == Some("image"));
    let Some((_, image)) = image else {
        return Err(vec![Diagnostic {
            line: 1,
            column: 1,
            message: "kernel must define `fn image(uv: vec2f, t: f32) -> vec4f` (optionally with a third `p: Params` argument)".into(),
            source_line: user_src.lines().next().unwrap_or("").into(),
            notes: vec![],
        }]);
    };
    let takes_params = match image.arguments.len() {
        2 => false,
        3 => true,
        n => {
            return Err(vec![Diagnostic {
                line: 1,
                column: 1,
                message: format!("`fn image` takes {n} arguments; expected (uv: vec2f, t: f32) or (uv: vec2f, t: f32, p: Params)"),
                source_line: String::new(),
                notes: vec![],
            }])
        }
    };

    // Reflect the Params struct.
    let mut params = Vec::new();
    let mut span = 0;
    if takes_params {
        let ty = &module.types[image.arguments[2].ty];
        if let naga::TypeInner::Struct { members, span: s } = &ty.inner {
            span = *s;
            for m in members {
                let inner = &module.types[m.ty].inner;
                let (components, scalar) = match inner {
                    naga::TypeInner::Scalar(sc) => (1, *sc),
                    naga::TypeInner::Vector { size, scalar } => (*size as u32, *scalar),
                    other => {
                        return Err(vec![Diagnostic {
                            line: 1,
                            column: 1,
                            message: format!(
                                "Params.{}: unsupported type {other:?}; use f32, i32, u32, vec2f, vec3f or vec4f",
                                m.name.clone().unwrap_or_default()
                            ),
                            source_line: String::new(),
                            notes: vec![],
                        }])
                    }
                };
                let (kind, prefix) = match scalar.kind {
                    naga::ScalarKind::Float => (ScalarKind::F32, "f"),
                    naga::ScalarKind::Sint => (ScalarKind::I32, "i"),
                    _ => (ScalarKind::U32, "u"),
                };
                let ty = if components == 1 { format!("{prefix}32") } else { format!("vec{components}{prefix}") };
                params.push(ParamInfo { name: m.name.clone().unwrap_or_default(), ty, offset: m.offset, components, scalar: kind });
            }
        }
    }
    Ok((params, takes_params, span))
}

impl ImageKernel {
    /// Validate, reflect and compile a user kernel for a given target format.
    pub fn compile(gpu: &Gpu, user_src: &str, format: wgpu::TextureFormat) -> Result<Self, Vec<Diagnostic>> {
        let t = Instant::now();
        let (params, takes_params, span) = check_kernel(user_src)?;
        let validate_ms = t.elapsed().as_secs_f64() * 1e3;

        let t = Instant::now();
        let mut src = String::with_capacity(user_src.len() + 1024);
        src.push_str(user_src);
        src.push_str(WRAPPER_HEAD);
        if takes_params {
            src.push_str(
                "@group(0) @binding(1) var<uniform> sw_params: Params;\n\
                 @fragment fn sw_fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {\n\
                     return image(pos.xy / sw_frame.resolution, sw_frame.time, sw_params);\n}\n",
            );
        } else {
            src.push_str(
                "@fragment fn sw_fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {\n\
                     return image(pos.xy / sw_frame.resolution, sw_frame.time);\n}\n",
            );
        }
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("kernel"),
            source: wgpu::ShaderSource::Wgsl(src.into()),
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("kernel"),
            layout: None,
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("sw_vs"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("sw_fs"),
                targets: &[Some(format.into())],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });
        let frame_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("kernel-frame"),
            size: 16,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let params_size = (span.max(4) as u64).div_ceil(16) * 16;
        let params_buf = takes_params.then(|| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("kernel-params"),
                size: params_size,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        });
        let mut entries = vec![wgpu::BindGroupEntry { binding: 0, resource: frame_buf.as_entire_binding() }];
        if let Some(b) = &params_buf {
            entries.push(wgpu::BindGroupEntry { binding: 1, resource: b.as_entire_binding() });
        }
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("kernel"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &entries,
        });
        let pipeline_ms = t.elapsed().as_secs_f64() * 1e3;
        Ok(Self {
            params,
            timings: CompileTimings { validate_ms, pipeline_ms },
            pipeline,
            frame_buf,
            params_buf,
            params_bytes: vec![0; params_size as usize],
            bind_group,
        })
    }

    /// Set parameters by name. Unknown names and wrong component counts are errors, not silent no-ops.
    pub fn set_params(&mut self, values: &BTreeMap<&str, Vec<f32>>) -> Result<(), String> {
        for (name, v) in values {
            let Some(info) = self.params.iter().find(|p| p.name == *name) else {
                let known: Vec<_> = self.params.iter().map(|p| format!("{}: {}", p.name, p.ty)).collect();
                return Err(format!("kernel has no param `{name}`. Params: {}", known.join(", ")));
            };
            if v.len() as u32 != info.components {
                return Err(format!("param `{name}` is {} ({} components) but got {} values", info.ty, info.components, v.len()));
            }
            for (i, x) in v.iter().enumerate() {
                let o = info.offset as usize + i * 4;
                let bytes = match info.scalar {
                    ScalarKind::F32 => x.to_le_bytes(),
                    ScalarKind::I32 => (*x as i32).to_le_bytes(),
                    ScalarKind::U32 => (*x as u32).to_le_bytes(),
                };
                self.params_bytes[o..o + 4].copy_from_slice(&bytes);
            }
        }
        Ok(())
    }

    /// Draw the kernel into `view` for a given time.
    pub fn render(&self, gpu: &Gpu, view: &wgpu::TextureView, size: (u32, u32), time: f32, frame: u32) {
        let mut fb = [0u8; 16];
        fb[0..4].copy_from_slice(&time.to_le_bytes());
        fb[4..8].copy_from_slice(&frame.to_le_bytes());
        fb[8..12].copy_from_slice(&(size.0 as f32).to_le_bytes());
        fb[12..16].copy_from_slice(&(size.1 as f32).to_le_bytes());
        gpu.queue.write_buffer(&self.frame_buf, 0, &fb);
        if let Some(b) = &self.params_buf {
            gpu.queue.write_buffer(b, 0, &self.params_bytes);
        }
        let mut enc = gpu.device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("kernel"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
                })],
                ..Default::default()
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &self.bind_group, &[]);
            pass.draw(0..3, 0..1);
        }
        gpu.queue.submit([enc.finish()]);
    }
}

/// Draws one texture over another with alpha blending (the seed of the compositor).
pub struct Over {
    pipeline: wgpu::RenderPipeline,
    bind_group: wgpu::BindGroup,
}

impl Over {
    pub fn new(gpu: &Gpu, layer: &wgpu::TextureView, format: wgpu::TextureFormat, premultiplied: bool) -> Self {
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("over"),
            source: wgpu::ShaderSource::Wgsl(
                r#"
@group(0) @binding(0) var layer: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    return textureLoad(layer, vec2u(pos.xy), 0);
}
"#
                .into(),
            ),
        });
        let blend = if premultiplied {
            wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING
        } else {
            wgpu::BlendState::ALPHA_BLENDING
        };
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("over"),
            layout: None,
            vertex: wgpu::VertexState { module: &module, entry_point: Some("vs"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fs"),
                targets: &[Some(wgpu::ColorTargetState { format, blend: Some(blend), write_mask: wgpu::ColorWrites::ALL })],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("over"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(layer) }],
        });
        Self { pipeline, bind_group }
    }

    pub fn draw(&self, gpu: &Gpu, target: &wgpu::TextureView) {
        let mut enc = gpu.device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("over"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Load, store: wgpu::StoreOp::Store },
                })],
                ..Default::default()
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &self.bind_group, &[]);
            pass.draw(0..3, 0..1);
        }
        gpu.queue.submit([enc.finish()]);
    }
}
