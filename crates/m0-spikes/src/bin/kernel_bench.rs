//! Spike 2: user-written GPU kernels.
//!
//! Proves: a kernel file is validated before it touches the GPU, its parameters are reflected and
//! bound by name, errors point at the user's own line, edits hot-reload in milliseconds, and a
//! kernel pass composes with a Vello text layer in the same frame.
//!
//! cargo run --release --bin kernel_bench -- --kernel examples/kernels/orbs.wgsl --out out/spike2.mp4

use std::collections::BTreeMap;
use std::time::Instant;

use anyhow::Result;
use m0_spikes::kernel::{check_kernel, ImageKernel, Over};
use m0_spikes::text::{Fonts, Text};
use m0_spikes::{arg, Encoder, Gpu, Nv12Sink};
use vello::kurbo::Affine;
use vello::peniko::Color;
use vello::{AaConfig, AaSupport, RenderParams, Renderer, RendererOptions, Scene};

const W: u32 = 1920;
const H: u32 = 1080;
const FPS: u32 = 30;
const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;

fn print_diags(diags: &[m0_spikes::kernel::Diagnostic]) {
    for d in diags {
        print!("{d}");
    }
}

fn main() -> Result<()> {
    let path = arg("--kernel", "crates/m0-spikes/assets/kernels/orbs.wgsl");
    let out = arg("--out", "out/spike2.mp4");
    let frames: u32 = arg("--frames", "300").parse()?;
    let src = std::fs::read_to_string(&path)?;
    if let Some(dir) = std::path::Path::new(&out).parent() {
        std::fs::create_dir_all(dir)?;
    }

    let gpu = Gpu::new()?;
    println!("gpu: {} ({:?})\nkernel: {path} ({} lines)\n", gpu.adapter_info.name, gpu.adapter_info.backend, src.lines().count());

    // 1. Validate + reflect + compile.
    let mut kernel = ImageKernel::compile(&gpu, &src, FORMAT).map_err(|d| {
        print_diags(&d);
        anyhow::anyhow!("kernel failed to compile")
    })?;
    println!("== compile");
    println!("validate + reflect: {:.2} ms   gpu pipeline: {:.2} ms", kernel.timings.validate_ms, kernel.timings.pipeline_ms);
    println!("\n== reflected params (bound by name, no manual layout)");
    for p in &kernel.params {
        println!("  {:<12} {:<6} offset {}", p.name, p.ty, p.offset);
    }

    let target = gpu.create_target(W, H, "frame");
    let view = target.create_view(&Default::default());

    let set = |k: &mut ImageKernel, t: f32| {
        let mut v = BTreeMap::new();
        v.insert("sun_angle", vec![0.6 + t * 0.15]);
        v.insert("bounce", vec![0.9 + (t * 0.5).sin() * 0.4]);
        v.insert("fog", vec![0.0025]);
        v.insert("tint", vec![0.95, 0.45 + 0.25 * (t * 0.7).sin(), 0.25]);
        k.set_params(&v)
    };

    // 2. Kernel-only throughput.
    for i in 0..5 {
        set(&mut kernel, 0.0).map_err(anyhow::Error::msg)?;
        kernel.render(&gpu, &view, (W, H), 0.0, i);
    }
    gpu.wait_idle();
    let t = Instant::now();
    for i in 0..frames {
        let time = i as f32 / FPS as f32;
        set(&mut kernel, time).map_err(anyhow::Error::msg)?;
        kernel.render(&gpu, &view, (W, H), time, i);
        if i % 4 == 3 {
            gpu.wait_idle();
        }
    }
    gpu.wait_idle();
    let secs = t.elapsed().as_secs_f64();
    println!("\n== throughput, 1080p, {frames} frames");
    println!("{:<44} {:>8.2} ms/frame {:>7.0} fps", "kernel render only", secs * 1e3 / frames as f64, frames as f64 / secs);

    // 3. Kernel + Vello text layer + composite + encode.
    let mut renderer = Renderer::new(
        &gpu.device,
        RendererOptions { antialiasing_support: AaSupport::area_only(), ..Default::default() },
    )
    .map_err(|e| anyhow::anyhow!("vello: {e}"))?;
    let layer = gpu.create_target(W, H, "text-layer");
    let layer_view = layer.create_view(&Default::default());
    let over = Over::new(&gpu, &layer_view, FORMAT, true);
    let mut fonts = Fonts::new();
    let title = Text::new(&mut fonts, "Every pixel here is user code", 84.0, 700.0);
    let caption = Text::new(&mut fonts, "ray-marched in one WGSL kernel · text by Vello · one GPU frame graph", 34.0, 500.0);
    let params = RenderParams {
        base_color: Color::from_rgba8(0, 0, 0, 0),
        width: W,
        height: H,
        antialiasing_method: AaConfig::Area,
    };
    let mut scene = Scene::new();

    let mut sink = Nv12Sink::new(&gpu, &target, FPS, Encoder::X264, &out, 6)?;
    let t = Instant::now();
    for i in 0..frames {
        let time = i as f32 / FPS as f32;
        set(&mut kernel, time).map_err(anyhow::Error::msg)?;
        kernel.render(&gpu, &view, (W, H), time, i);

        scene.reset();
        let a = ((time - 0.3) / 0.8).clamp(0.0, 1.0);
        let ease = 1.0 - (1.0 - a).powi(3);
        let alpha = (ease * 255.0) as u8;
        let y = 880.0 + (1.0 - ease as f64) * 40.0;
        title.draw(&mut scene, Affine::translate((96.0, y + 4.0)), Color::from_rgba8(0, 0, 0, alpha / 2));
        title.draw(&mut scene, Affine::translate((96.0, y)), Color::from_rgba8(255, 255, 255, alpha));
        caption.draw(&mut scene, Affine::translate((98.0, y + 104.0)), Color::from_rgba8(255, 255, 255, (alpha as f32 * 0.8) as u8));
        renderer
            .render_to_texture(&gpu.device, &gpu.queue, &scene, &layer_view, &params)
            .map_err(|e| anyhow::anyhow!("vello render: {e}"))?;
        over.draw(&gpu, &view);

        sink.push_frame(&gpu)?;
    }
    sink.finish(&gpu)?;
    let secs = t.elapsed().as_secs_f64();
    println!("{:<44} {:>8.2} ms/frame {:>7.0} fps", "kernel + text layer + composite + x264", secs * 1e3 / frames as f64, frames as f64 / secs);
    println!("    wrote {out}");

    // 4. Hot reload: edit the source, recompile, keep going.
    let edited = src.replace("const STEPS: i32 = 72;", "const STEPS: i32 = 48;");
    anyhow::ensure!(edited != src, "edit marker not found");
    let t = Instant::now();
    let k2 = ImageKernel::compile(&gpu, &edited, FORMAT).map_err(|_| anyhow::anyhow!("edited kernel failed"))?;
    k2.render(&gpu, &view, (W, H), 1.0, 0);
    gpu.wait_idle();
    println!("\n== hot reload (edit → validated → compiled → first new frame on GPU)");
    println!("{:.2} ms total (validate {:.2} ms, pipeline {:.2} ms)", t.elapsed().as_secs_f64() * 1e3, k2.timings.validate_ms, k2.timings.pipeline_ms);

    // 5. Errors point at the user's own line — caught before the GPU ever sees the code.
    println!("\n== diagnostics");
    let cases = [
        ("misspelled function", src.replace("d = smin(d, sd_sphere(p - c, 0.75), 0.35);", "d = smmin(d, sd_sphere(p - c, 0.75), 0.35);")),
        ("type mismatch", src.replace("var refl = 0.55;", "var refl = vec2f(0.55);")),
        ("missing semicolon", src.replace("let ca = t * 0.25;", "let ca = t * 0.25")),
    ];
    for (label, bad) in cases {
        anyhow::ensure!(bad != src, "case {label}: marker not found");
        let t = Instant::now();
        match check_kernel(&bad) {
            Ok(_) => println!("[{label}] unexpectedly valid"),
            Err(d) => {
                println!("[{label}] rejected in {:.2} ms:", t.elapsed().as_secs_f64() * 1e3);
                print_diags(&d);
            }
        }
    }
    let mut bad = BTreeMap::new();
    bad.insert("sun_angel", vec![1.0]);
    println!("[unknown param] {}", kernel.set_params(&bad).unwrap_err());
    let mut bad = BTreeMap::new();
    bad.insert("tint", vec![1.0]);
    println!("[wrong arity]   {}", kernel.set_params(&bad).unwrap_err());
    Ok(())
}
