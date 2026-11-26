//! Spike 3: the whole path. TypeScript script → graph → native per-frame evaluation → GPU → MP4.
//!
//! cargo run --release --bin script_bench -- --script examples/hello.ts --out out/spike3.mp4

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::Instant;

use anyhow::{Context, Result};
use m0_spikes::kernel::{ImageKernel, Over};
use m0_spikes::script::run_script;
use m0_spikes::text::{Fonts, Text};
use m0_spikes::{arg, Encoder, Gpu, Nv12Sink};
use serde::Deserialize;
use vello::kurbo::Affine;
use vello::peniko::Color;
use vello::{AaConfig, AaSupport, RenderParams, Renderer, RendererOptions, Scene};

const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;

#[derive(Deserialize, Debug)]
struct Site {
    line: u32,
    col: u32,
}

#[derive(Deserialize, Debug)]
#[serde(untagged)]
enum Value {
    Num(f32),
    Vec(Vec<f32>),
}

impl Value {
    fn to_vec(&self) -> Vec<f32> {
        match self {
            Value::Num(n) => vec![*n],
            Value::Vec(v) => v.clone(),
        }
    }
}

/// A parameter over time. Evaluated natively, per frame — the script is not involved.
#[derive(Deserialize, Debug)]
#[serde(untagged)]
enum Signal {
    Keys { keys: Vec<(f32, Value, String)> },
    Const(Value),
}

fn ease(name: &str, p: f32) -> f32 {
    match name {
        "outCubic" => 1.0 - (1.0 - p).powi(3),
        "inOutCubic" => {
            if p < 0.5 {
                4.0 * p * p * p
            } else {
                1.0 - (-2.0 * p + 2.0).powi(3) / 2.0
            }
        }
        _ => p,
    }
}

impl Signal {
    fn at(&self, t: f32) -> Vec<f32> {
        match self {
            Signal::Const(v) => v.to_vec(),
            Signal::Keys { keys } => {
                let first = &keys[0];
                if t <= first.0 {
                    return first.1.to_vec();
                }
                for w in keys.windows(2) {
                    let (a, b) = (&w[0], &w[1]);
                    if t <= b.0 {
                        let p = ease(&b.2, (t - a.0) / (b.0 - a.0).max(1e-6));
                        let (va, vb) = (a.1.to_vec(), b.1.to_vec());
                        return va.iter().zip(&vb).map(|(x, y)| x + (y - x) * p).collect();
                    }
                }
                keys.last().unwrap().1.to_vec()
            }
        }
    }
}

#[derive(Deserialize, Debug)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Layer {
    Kernel { src: String, params: BTreeMap<String, Signal>, site: Option<Site> },
    Text { text: String, size: f32, weight: f32, at: [f64; 2], color: [f32; 4], opacity: Signal, y: Signal, site: Option<Site> },
}

#[derive(Deserialize, Debug)]
struct VideoDoc {
    size: [u32; 2],
    fps: u32,
    duration: f32,
    layers: Vec<Layer>,
}

fn main() -> Result<()> {
    let script = PathBuf::from(arg("--script", "crates/m0-spikes/assets/hello.ts"));
    let out = arg("--out", "out/spike3.mp4");
    if let Some(dir) = Path::new(&out).parent() {
        std::fs::create_dir_all(dir)?;
    }
    let total = Instant::now();
    let fonts = Rc::new(RefCell::new(Fonts::new()));

    // 1. Script → graph.
    let output = run_script(&script, fonts.clone())?;
    let t = output.timings;
    println!("== script → graph");
    println!("strip types {:.2} ms · start sandbox {:.2} ms · run script {:.2} ms", t.strip_ms, t.runtime_ms, t.eval_ms);

    // Determinism: a second run must produce a byte-identical graph.
    let again = run_script(&script, fonts.clone())?;
    println!("deterministic: {}", if again.graph == output.graph { "yes (two runs, identical graph)" } else { "NO" });

    let doc: VideoDoc = serde_json::from_value(output.graph.clone()).context("graph does not match the schema")?;
    let [w, h] = doc.size;
    let frames = (doc.duration * doc.fps as f32).round() as u32;
    println!("graph: {}x{} @ {} fps, {:.1}s, {} layers", w, h, doc.fps, doc.duration, doc.layers.len());

    // 2. Provenance: every node knows the source line that made it.
    println!("\n== provenance (node → line in {})", script.display());
    let src_lines: Vec<String> = std::fs::read_to_string(&script)?.lines().map(str::to_string).collect();
    for layer in &doc.layers {
        let (label, site) = match layer {
            Layer::Kernel { src, site, .. } => (format!("kernel {src}"), site),
            Layer::Text { text, site, .. } => (format!("text {text:?}"), site),
        };
        let line = site.as_ref().and_then(|s| output.ts_line(s.line, s.col));
        match line {
            Some(l) => println!("  {:<34} line {:>3}: {}", label, l, src_lines.get(l as usize - 1).map(|s| s.trim()).unwrap_or("")),
            None => println!("  {label:<34} (no site)"),
        }
    }

    // 3. Build GPU resources from the graph.
    let t_build = Instant::now();
    let gpu = Gpu::new()?;
    let target = gpu.create_target(w, h, "frame");
    let view = target.create_view(&Default::default());
    let layer_tex = gpu.create_target(w, h, "vector-layer");
    let layer_view = layer_tex.create_view(&Default::default());
    let over = Over::new(&gpu, &layer_view, FORMAT, true);
    let mut renderer = Renderer::new(
        &gpu.device,
        RendererOptions { antialiasing_support: AaSupport::area_only(), ..Default::default() },
    )
    .map_err(|e| anyhow::anyhow!("vello: {e}"))?;

    let base = script.parent().unwrap_or(Path::new("."));
    let mut kernels: Vec<Option<ImageKernel>> = Vec::new();
    let mut texts: Vec<Option<Text>> = Vec::new();
    for layer in &doc.layers {
        match layer {
            Layer::Kernel { src, .. } => {
                let path = base.join(src);
                let code = std::fs::read_to_string(&path).with_context(|| format!("kernel {}", path.display()))?;
                let k = ImageKernel::compile(&gpu, &code, FORMAT).map_err(|d| {
                    for x in &d {
                        eprint!("{}: {x}", path.display());
                    }
                    anyhow::anyhow!("kernel failed to compile")
                })?;
                kernels.push(Some(k));
                texts.push(None);
            }
            Layer::Text { text, size, weight, .. } => {
                kernels.push(None);
                texts.push(Some(Text::new(&mut fonts.borrow_mut(), text, *size, *weight)));
            }
        }
    }
    println!("\n== execute");
    println!("gpu: {} · build resources {:.0} ms", gpu.adapter_info.name, t_build.elapsed().as_secs_f64() * 1e3);

    // 4. Render every frame from the graph.
    let params = RenderParams { base_color: Color::from_rgba8(0, 0, 0, 0), width: w, height: h, antialiasing_method: AaConfig::Area };
    let mut scene = Scene::new();
    let mut sink = Nv12Sink::new(&gpu, &target, doc.fps, Encoder::X264, &out, 6)?;
    let t_render = Instant::now();
    for i in 0..frames {
        let time = i as f32 / doc.fps as f32;
        scene.reset();
        let mut any_vector = false;
        for (idx, layer) in doc.layers.iter().enumerate() {
            match layer {
                Layer::Kernel { params: p, .. } => {
                    let k = kernels[idx].as_mut().unwrap();
                    let values: BTreeMap<&str, Vec<f32>> = p.iter().map(|(n, s)| (n.as_str(), s.at(time))).collect();
                    k.set_params(&values).map_err(anyhow::Error::msg)?;
                    k.render(&gpu, &view, (w, h), time, i);
                }
                Layer::Text { at, color, opacity, y, .. } => {
                    let o = opacity.at(time)[0].clamp(0.0, 1.0);
                    if o <= 0.0 {
                        continue;
                    }
                    let dy = y.at(time)[0] as f64;
                    let c = Color::new([color[0], color[1], color[2], color[3] * o]);
                    let shadow = Color::new([0.0, 0.0, 0.0, 0.45 * o]);
                    let t = texts[idx].as_ref().unwrap();
                    t.draw(&mut scene, Affine::translate((at[0], at[1] + dy + 4.0)), shadow);
                    t.draw(&mut scene, Affine::translate((at[0], at[1] + dy)), c);
                    any_vector = true;
                }
            }
        }
        if any_vector {
            renderer
                .render_to_texture(&gpu.device, &gpu.queue, &scene, &layer_view, &params)
                .map_err(|e| anyhow::anyhow!("vello render: {e}"))?;
            over.draw(&gpu, &view);
        }
        sink.push_frame(&gpu)?;
    }
    sink.finish(&gpu)?;
    let secs = t_render.elapsed().as_secs_f64();
    println!(
        "{frames} frames in {:.2} s → {:.0} fps ({:.1}x realtime), wrote {out}",
        secs,
        frames as f64 / secs,
        frames as f64 / secs / doc.fps as f64
    );
    println!("\nwhole run, cold start to finished MP4: {:.2} s", total.elapsed().as_secs_f64());
    Ok(())
}
