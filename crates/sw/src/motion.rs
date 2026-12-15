use super::*;
use image::imageops::{crop_imm, resize, FilterType};
use scenewright::perceive::Tile;
use scenewright::scene::{contact, eval::resolve, Scene};

pub fn verify(file: &Path) -> Result<()> {
    let scene = Scene::load(file)?;
    let events = contact::impacts(&scene, &resolve(&scene)?)?;
    let passed = !events.is_empty() && events.iter().all(|e| e.passed);
    println!(
        "{}",
        serde_json::to_string_pretty(&serde_json::json!({"passed":passed,"contacts":events}))?
    );
    anyhow::ensure!(!events.is_empty(), "no scheduled contacts on this scene");
    anyhow::ensure!(passed, "scheduled contact failed");
    Ok(())
}

pub fn inspect(common: &Common, around: &str, index: usize, count: u32, out: &str) -> Result<()> {
    anyhow::ensure!((1..=16).contains(&count), "choose 1–16 consecutive frames");
    let mut center = [0.5, 0.5];
    let mut passed = true;
    let t = if around == "impact" {
        anyhow::ensure!(
            common.camera.is_none() && common.look.is_none() && common.size.is_none(),
            "impact crops use the scene camera and aspect ratio"
        );
        let scene =
            Scene::load(common.scene.as_ref().context(
                "impact needs a scene with scheduled contacts, or use --around SECONDS",
            )?)?;
        let r = resolve(&scene)?;
        let impacts = contact::impacts(&scene, &r)?;
        let event = impacts.get(index.wrapping_sub(1)).with_context(|| {
            format!(
                "no impact #{index}, found {} scheduled contacts (1-based)",
                impacts.len()
            )
        })?;
        println!("{}", serde_json::to_string(event)?);
        passed = event.passed;
        center = contact::crop_center(&scene, &r, event)?;
        if center.iter().any(|x| !(0.0..=1.).contains(x)) {
            eprintln!("warning: impact projects outside the camera frame");
        }
        event.at
    } else {
        around
            .parse::<f64>()
            .context("--around needs impact or seconds")?
    };
    let mut engine = engine_for(common, Some(16))?;
    let script = load(&common.script, &mut engine)?;
    let mut program = Program::compile(&mut engine, script.graph, common.scale)?;
    let total = program.graph.frame_count();
    let fps = program.fps();
    anyhow::ensure!(
        total > 0 && (0.0..=total as f64 / fps).contains(&t),
        "inspection time outside the film"
    );
    let n = count.min(total);
    let first = ((t * fps).round() as u32)
        .saturating_sub(n / 2)
        .min(total - n);
    let mut overview = Vec::new();
    let mut detail = Vec::new();
    for f in first..first + n {
        program.render_frame(&mut engine, f)?;
        let cap = capture(&engine, &program, None)?;
        let (w, h) = (cap.width, cap.height);
        let frame =
            image::RgbaImage::from_raw(w, h, cap.display).context("invalid capture size")?;
        let width = w.min(320);
        let height = ((width as f64 * h as f64 / w as f64).round() as u32).max(1);
        let tile = |img: &image::RgbaImage, label| Tile {
            label,
            width,
            height,
            rgba: resize(img, width, height, FilterType::Triangle).into_raw(),
        };
        overview.push(tile(&frame, format!("f{f}  {:.3}s", f as f64 / fps)));
        let (cw, ch) = ((w / 3).max(1), (h / 3).max(1));
        let offset = |x: f64, full: u32, part: u32| {
            ((x * full as f64).round() as u32)
                .saturating_sub(part / 2)
                .min(full - part)
        };
        let crop = crop_imm(
            &frame,
            offset(center[0], w, cw),
            offset(center[1], h, ch),
            cw,
            ch,
        )
        .to_image();
        detail.push(tile(&crop, format!("3x  f{f}")));
    }
    overview.extend(detail);
    let (w, h, rgba) = scenewright::perceive::contact_sheet(&mut engine, overview, n)?;
    write_png(out, w, h, &rgba)?;
    println!("{n} consecutive frames and details → {out}");
    anyhow::ensure!(passed, "selected contact failed");
    Ok(())
}
