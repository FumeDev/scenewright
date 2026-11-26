//! Spike 1: Vello 2D render → GPU NV12 conversion → pipelined readback → H.264.
//!
//! Measures three things on an animated 1080p motion-graphics frame:
//!   render      scene build + GPU render only
//!   readback    + NV12 conversion and readback to CPU memory
//!   encode      + H.264 encode into an MP4
//!
//! cargo run --release --bin render_bench -- --frames 600 --shapes 150 --out out/spike1.mp4

use std::time::Instant;

use anyhow::Result;
use m0_spikes::text::{Fonts, Text};
use m0_spikes::{arg, Encoder, Gpu, Nv12Sink};
use vello::kurbo::{Affine, Circle, Point, Rect, RoundedRect, Vec2};
use vello::peniko::{Color, Fill, Gradient};
use vello::{AaConfig, AaSupport, RenderParams, Renderer, RendererOptions, Scene};

const W: u32 = 1920;
const H: u32 = 1080;
const FPS: u32 = 30;

fn build_scene(scene: &mut Scene, t: f64, shapes: usize, title: &Text, sub: &Text) {
    scene.reset();
    let (w, h) = (W as f64, H as f64);

    // Background gradient.
    let bg = Gradient::new_linear(Point::new(0.0, 0.0), Point::new(w, h))
        .with_stops([Color::from_rgb8(0x10, 0x22, 0x33), Color::from_rgb8(0xa0, 0x33, 0xff)]);
    scene.fill(Fill::NonZero, Affine::IDENTITY, &bg, None, &Rect::new(0.0, 0.0, w, h));

    // A field of drifting translucent circles.
    for i in 0..shapes {
        let f = i as f64;
        let x = (f * 137.508 + t * (20.0 + (f % 7.0) * 9.0)).rem_euclid(w + 200.0) - 100.0;
        let y = h * 0.5 + (f * 0.37 + t * 0.9).sin() * h * 0.42 + (f * 1.7).cos() * 40.0;
        let r = 10.0 + (f * 0.71).sin().abs() * 34.0;
        let a = 40 + ((f * 13.0) as u32 % 90) as u8;
        scene.fill(
            Fill::NonZero,
            Affine::IDENTITY,
            Color::from_rgba8(255, 255, 255, a),
            None,
            &Circle::new((x, y), r),
        );
    }

    // Card with a soft shadow, sliding and fading.
    let card_x = 260.0 + (t * 0.8).sin() * 120.0;
    let card = Rect::new(card_x, 600.0, card_x + 640.0, 900.0);
    scene.draw_blurred_rounded_rect(
        Affine::translate((0.0, 18.0)),
        card,
        Color::from_rgba8(0, 0, 0, 150),
        40.0,
        28.0,
    );
    scene.fill(
        Fill::NonZero,
        Affine::IDENTITY,
        Color::from_rgba8(255, 255, 255, 60),
        None,
        &RoundedRect::from_rect(card, 40.0),
    );
    sub.draw(scene, Affine::translate((card_x + 48.0, 700.0)), Color::from_rgb8(255, 255, 255));

    // Title: rotates gently around its own center while drifting.
    let (tw, th) = title.size();
    let center = Vec2::new(w * 0.5 + (t * 0.6).cos() * 160.0, 330.0 + (t * 1.3).sin() * 40.0);
    let xf = Affine::translate(center)
        * Affine::rotate((t * 0.7).sin() * 0.12)
        * Affine::scale(1.0 + (t * 1.1).sin() * 0.06)
        * Affine::translate((-tw * 0.5, -th * 0.5));
    title.draw(scene, xf * Affine::translate((0.0, 8.0)), Color::from_rgba8(0, 0, 0, 110));
    title.draw(scene, xf, Color::from_rgb8(255, 255, 255));
}

fn main() -> Result<()> {
    let frames: u32 = arg("--frames", "600").parse()?;
    let shapes: usize = arg("--shapes", "150").parse()?;
    let out = arg("--out", "out/spike1.mp4");
    let ring: usize = arg("--ring", "6").parse()?;
    let aa = match arg("--aa", "area").as_str() {
        "msaa8" => AaConfig::Msaa8,
        "msaa16" => AaConfig::Msaa16,
        _ => AaConfig::Area,
    };
    if let Some(dir) = std::path::Path::new(&out).parent() {
        std::fs::create_dir_all(dir)?;
    }

    let only = arg("--only", "");
    let t0 = Instant::now();
    let gpu = Gpu::new()?;
    let t_device = t0.elapsed().as_secs_f64() * 1e3;
    println!("gpu: {} ({:?})", gpu.adapter_info.name, gpu.adapter_info.backend);
    let mut renderer = Renderer::new(
        &gpu.device,
        RendererOptions {
            antialiasing_support: if aa == AaConfig::Area { AaSupport::area_only() } else { AaSupport::all() },
            ..Default::default()
        },
    )
    .map_err(|e| anyhow::anyhow!("vello: {e}"))?;
    let t_vello = t0.elapsed().as_secs_f64() * 1e3;
    let target = gpu.create_target(W, H, "frame");
    let view = target.create_view(&Default::default());

    let mut fonts = Fonts::new();
    let title = Text::new(&mut fonts, "Ship faster", 190.0, 800.0);
    let sub = Text::new(&mut fonts, "GPU-native video,\nwritten as code.", 54.0, 500.0);
    let t_text = t0.elapsed().as_secs_f64() * 1e3;
    println!(
        "startup: device {:.0} ms, vello pipelines {:.0} ms, fonts + text layout {:.0} ms",
        t_device, t_vello - t_device, t_text - t_vello
    );

    let params = RenderParams { base_color: Color::from_rgb8(0, 0, 0), width: W, height: H, antialiasing_method: aa };
    let mut scene = Scene::new();
    let render = |i: u32, scene: &mut Scene, renderer: &mut Renderer| -> Result<()> {
        build_scene(scene, i as f64 / FPS as f64, shapes, &title, &sub);
        renderer
            .render_to_texture(&gpu.device, &gpu.queue, scene, &view, &params)
            .map_err(|e| anyhow::anyhow!("vello render: {e}"))
    };

    // Warm up (first frames compile/populate caches).
    for i in 0..10 {
        render(i, &mut scene, &mut renderer)?;
    }
    gpu.wait_idle();

    println!("\n1080p, {frames} frames, {shapes} shapes + 2 text blocks, AA {aa:?}");
    println!("{:<34} {:>10} {:>10} {:>12}", "stage", "ms/frame", "fps", "x realtime");
    let report = |name: &str, secs: f64| {
        let fps = frames as f64 / secs;
        println!("{:<34} {:>10.2} {:>10.0} {:>11.1}x", name, secs * 1e3 / frames as f64, fps, fps / FPS as f64);
    };

    // CPU-only cost of building the scene description.
    if only.is_empty() {
    let t = Instant::now();
    for i in 0..frames {
        build_scene(&mut scene, i as f64 / FPS as f64, shapes, &title, &sub);
    }
    report("scene build only (CPU)", t.elapsed().as_secs_f64());

    // A. render only
    let t = Instant::now();
    for i in 0..frames {
        render(i, &mut scene, &mut renderer)?;
        if i % 8 == 7 {
            gpu.wait_idle();
        }
    }
    gpu.wait_idle();
    report("render", t.elapsed().as_secs_f64());

    // B. render + NV12 convert + readback
    let mut sink = Nv12Sink::new(&gpu, &target, FPS, Encoder::None, "", ring)?;
    let t = Instant::now();
    for i in 0..frames {
        render(i, &mut scene, &mut renderer)?;
        sink.push_frame(&gpu)?;
    }
    sink.finish(&gpu)?;
    report("render + readback", t.elapsed().as_secs_f64());
    }

    // C. full pipeline to MP4, both encoders
    for (enc, label, suffix) in [
        (Encoder::X264, "render + readback + x264 veryfast", "x264"),
        (Encoder::VideoToolbox, "render + readback + VideoToolbox", "vt"),
    ] {
        if !only.is_empty() && only != suffix {
            continue;
        }
        let path = out.replace(".mp4", &format!("-{suffix}.mp4"));
        let mut sink = Nv12Sink::new(&gpu, &target, FPS, enc, &path, ring)?;
        let t = Instant::now();
        for i in 0..frames {
            render(i, &mut scene, &mut renderer)?;
            sink.push_frame(&gpu)?;
        }
        sink.finish(&gpu)?;
        report(label, t.elapsed().as_secs_f64());
        println!("    wrote {path}");
    }
    Ok(())
}
