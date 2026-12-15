//! Scenewright in a browser.
//!
//! The same engine as the command line — the graph, the kernel front-end, the executor, the
//! text and shape renderer — compiled to WebAssembly and drawing to a canvas through WebGPU.
//! What differs is what a browser forbids or already has:
//!
//!   - the script runs in the page's own JavaScript engine (not in an embedded one): this crate
//!     strips the TypeScript, and the page evaluates the modules and hands back the graph;
//!   - nothing blocks: the GPU device is opened asynchronously, and nothing is read back;
//!   - there is no disk: the page fetches files and hands their bytes over before they are used;
//!   - no ffmpeg: no footage, no sound, no encoding. A film is watched, not exported.
#![cfg(target_arch = "wasm32")]

use std::collections::HashMap;
use std::path::Path;

use scenewright::diag::Failure;
use scenewright::exec::{Engine, Program};
use scenewright::gpu::Gpu;
use scenewright::graph::Graph;
use scenewright::script::{self, SourceInfo};
use scenewright::vector::{Fonts, Prepared};
use wasm_bindgen::prelude::*;

const SHOW_WGSL: &str = r#"
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return V(vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0), p);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
    // Scene-linear, premultiplied, over black → the screen's encoding.
    let c = clamp(textureSampleLevel(src, samp, v.uv, 0.0).rgb, vec3f(0.0), vec3f(1.0));
    return vec4f(select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)), 1.0);
}
"#;

fn fail(e: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&e.to_string())
}

/// An error as the command line would print it: every diagnostic with its file, line and notes.
fn report(e: anyhow::Error) -> JsValue {
    match e.downcast_ref::<Failure>() {
        Some(f) => JsValue::from_str(&f.to_string()),
        None => JsValue::from_str(&format!("error: {e:#}")),
    }
}

/// One film open on one canvas.
#[wasm_bindgen]
pub struct Session {
    engine: Engine,
    program: Option<Program>,
    canvas: web_sys::HtmlCanvasElement,
    surface: wgpu::Surface<'static>,
    format: wgpu::TextureFormat,
    show: wgpu::RenderPipeline,
    sampler: wgpu::Sampler,
    /// What is needed to turn positions in the stripped JavaScript back into TypeScript lines.
    sources: HashMap<String, SourceInfo>,
}

/// Open the GPU for a canvas.
#[wasm_bindgen]
pub async fn open(canvas: web_sys::HtmlCanvasElement) -> Result<Session, JsValue> {
    let instance = wgpu::Instance::default();
    let surface = instance.create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone())).map_err(fail)?;
    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions { power_preference: wgpu::PowerPreference::HighPerformance, compatible_surface: Some(&surface), ..Default::default() })
        .await
        .map_err(|e| fail(format!("this browser offers no WebGPU adapter: {e}")))?;
    let gpu = Gpu::open(&adapter).await.map_err(report)?;
    let caps = surface.get_capabilities(&adapter);
    // A plain (not sRGB) format: the picture is encoded for the screen by the shader above.
    let format = caps.formats.iter().copied().find(|f| !f.is_srgb()).unwrap_or(caps.formats[0]);
    let device = &gpu.device;
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("show"), source: wgpu::ShaderSource::Wgsl(SHOW_WGSL.into()) });
    let show = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("show"),
        layout: None,
        vertex: wgpu::VertexState { module: &module, entry_point: Some("vs"), buffers: &[], compilation_options: Default::default() },
        fragment: Some(wgpu::FragmentState { module: &module, entry_point: Some("fs"), targets: &[Some(format.into())], compilation_options: Default::default() }),
        primitive: Default::default(),
        depth_stencil: None,
        multisample: Default::default(),
        multiview_mask: None,
        cache: None,
    });
    let sampler = device.create_sampler(&wgpu::SamplerDescriptor { mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, ..Default::default() });
    Ok(Session { engine: Engine::with_gpu(gpu, Fonts::new()), program: None, canvas, surface, format, show, sampler, sources: HashMap::new() })
}

/// The engine's own library, as [module name, TypeScript source] pairs.
#[wasm_bindgen]
pub fn library() -> String {
    serde_json::to_string(&script::LIBS.iter().map(|l| (l.0, l.2)).collect::<Vec<_>>()).unwrap()
}

#[wasm_bindgen]
impl Session {
    /// TypeScript → JavaScript for one module. `name` is how call stacks will show it.
    /// Returns JSON: `{ js, imports }` — the code, and the modules it imports.
    pub fn strip(&mut self, name: &str, source: &str) -> Result<String, JsValue> {
        // A library module's name has no extension; it is TypeScript all the same.
        let file = if name.contains('.') { name.to_string() } else { format!("{name}.ts") };
        let (js, info) = script::strip_types(&file, name, source).map_err(|d| JsValue::from_str(&Failure::one(d).to_string()))?;
        let out = serde_json::json!({ "js": js, "imports": info.imports }).to_string();
        self.sources.insert(name.to_string(), info);
        Ok(out)
    }

    /// An exception the script threw, as the command line would report it: the message, the
    /// TypeScript file and line, and that line of source.
    pub fn explain(&self, message: &str, stack: &str) -> String {
        Failure::one(script::explain_exception(message, stack, &self.sources)).to_string()
    }

    /// Hand the engine a file's bytes under the path scripts and graphs will use for it.
    pub fn provide(&mut self, path: &str, bytes: Vec<u8>) {
        scenewright::files::provide(path, bytes);
    }

    /// Register a font file. The first one given is also what text without a `font` uses.
    pub fn font(&mut self, bytes: Vec<u8>) -> String {
        self.engine.fonts.load_fallback(bytes).into_iter().next().unwrap_or_default()
    }

    // ---- what scripts ask the host for (`__sw` in the library) ----

    pub fn measure(&mut self, text: &str, style: &str) -> Vec<f64> {
        script::host_measure(&mut self.engine.fonts, text, style)
    }

    pub fn words(&mut self, text: &str, style: &str) -> String {
        script::host_words(&mut self.engine.fonts, text, style)
    }

    #[wasm_bindgen(js_name = pathBounds)]
    pub fn path_bounds(&self, d: &str) -> Result<Vec<f64>, JsValue> {
        Prepared::path_bounds(d).map(|b| b.to_vec()).map_err(|e| fail(format!("path(): {e}")))
    }

    #[wasm_bindgen(js_name = inlineScene)]
    pub fn inline_scene(&self, ops: &str, from: &str, view: &str) -> Result<String, JsValue> {
        script::host_inline_scene(ops, Path::new(from).parent().unwrap_or(Path::new("")), Some(view)).map_err(fail)
    }

    #[wasm_bindgen(js_name = inspectScene)]
    pub fn inspect_scene(&self, ops: &str, from: &str) -> Result<String, JsValue> {
        script::host_inline_scene(ops, Path::new(from).parent().unwrap_or(Path::new("")), None).map_err(fail)
    }

    pub fn bvh(&self, meshes: &str) -> Result<String, JsValue> {
        script::host_bvh(meshes).map_err(fail)
    }

    /// Size of a picture file that has been provided.
    pub fn picture(&self, path: &str) -> Result<String, JsValue> {
        let (w, h) = scenewright::media::picture_size(Path::new(path)).map_err(report)?;
        Ok(serde_json::json!({ "path": path, "width": w, "height": h }).to_string())
    }

    /// What a data file that has been provided holds (see `dataFile` in the library).
    pub fn data(&self, path: &str, format: &str) -> Result<String, JsValue> {
        let asset = scenewright::assets::load(format, Path::new(path)).map_err(report)?;
        Ok(serde_json::json!({ "path": path, "format": format, "count": asset.count, "stride": asset.stride, "bounds": asset.bounds }).to_string())
    }

    // ---- the film ----

    /// Compile the graph a script produced (as JSON). Returns what the page needs to know
    /// about it; an error carries the same diagnostics the command line prints.
    pub fn load(&mut self, graph: &str, scale: f64) -> Result<String, JsValue> {
        let mut value: serde_json::Value = serde_json::from_str(graph).map_err(fail)?;
        script::map_provenance(&mut value, &self.sources);
        let graph: Graph = serde_json::from_value(value).map_err(|e| fail(format!("the script's default export is not a valid video graph: {e}")))?;
        let program = Program::compile(&mut self.engine, graph, scale).map_err(report)?;
        let (w, h) = program.output_size();
        self.canvas.set_width(w);
        self.canvas.set_height(h);
        self.surface.configure(
            &self.engine.gpu.device,
            &wgpu::SurfaceConfiguration {
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                format: self.format,
                width: w,
                height: h,
                present_mode: wgpu::PresentMode::Fifo,
                desired_maximum_frame_latency: 2,
                alpha_mode: wgpu::CompositeAlphaMode::Opaque,
                color_space: wgpu::SurfaceColorSpace::Auto,
                view_formats: vec![],
            },
        );
        let g = &program.graph;
        let info = serde_json::json!({
            "size": g.size, "picture": [w, h], "fps": g.fps, "duration": g.duration, "frames": g.frame_count(),
            "nodes": program.active_nodes().len(),
            "warnings": program.warnings.iter().map(|w| w.to_string()).collect::<Vec<_>>(),
        });
        self.program = Some(program);
        Ok(info.to_string())
    }

    /// Draw one frame of the film to the canvas.
    pub fn render(&mut self, frame: u32) -> Result<(), JsValue> {
        let program = self.program.as_mut().ok_or_else(|| fail("no film is loaded"))?;
        program.render_frame(&mut self.engine, frame).map_err(report)?;
        let device = &self.engine.gpu.device;
        let target = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t) | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            other => return Err(fail(format!("the canvas gave no picture to draw into: {other:?}"))),
        };
        let view = target.texture.create_view(&Default::default());
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("show"),
            layout: &self.show.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(program.output().view) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&self.sampler) },
            ],
        });
        let mut enc = device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: None,
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
                })],
                ..Default::default()
            });
            pass.set_pipeline(&self.show);
            pass.set_bind_group(0, &bind, &[]);
            pass.draw(0..3, 0..1);
        }
        self.engine.gpu.queue.submit([enc.finish()]);
        self.engine.gpu.queue.present(target);
        Ok(())
    }
}
