//! The path tracer's quicker ways must show the same scene: the GPU's ray-tracing hardware in
//! place of the hierarchy walk written in WGSL (the same picture), and the fast mode (nearly).
//!
//! In a file of its own because it flips process-wide switches the other tests must not see.

use std::path::PathBuf;
use std::sync::atomic::Ordering;

use scenewright::exec::{Engine, Program};
use scenewright::perceive::capture;
use scenewright::script::{run_script, HARDWARE_RAYS};

// The ray backend switch is process-wide. Keep both comparisons exclusive even
// when the test harness is running test cases in parallel.
static BACKEND: std::sync::Mutex<()> = std::sync::Mutex::new(());

const SCENE: &str = r##"
import { box, key, lathe, orbit, sphere, stage, video } from "scenewright/std";
export default video({ size: [320, 180], fps: 24, duration: 1 }, () => stage([
  box({ id: "wall", size: [3, 2, 0.1], position: [0, 1, -1], color: "#c9b79a" }),
  box({ id: "red", size: [0.5, 0.9, 0.5], on: [-0.6, 0], color: "#b5322a", rotate: [0, 25, 0] }),
  sphere({ id: "ball", radius: 0.3, on: [0.5, 0.2], color: "#e9e4d8", material: "glossy" }),
  lathe({ id: "cup", profile: [[0, 0], [0.12, 0], [0.14, 0.3], [0.13, 0.3], [0.11, 0.02], [0, 0.02]], on: [0, 0.5], color: "#3f6d8f" }),
], {
  id: "shot", render: "pathtrace", samples: 64, bounces: 4, QUALITY
  ground: { color: "#8a8378" }, backdrop: true,
  sun: { azimuth: 40, elevation: 35, intensity: 2 },
  camera: orbit({ distance: 3.2, azimuth: key([0, 20], [1, 26]), elevation: 14, target: [0, 0.45, 0] }),
}));
"##;

fn render(name: &str, quality: &str, hardware: bool, frame: u32) -> (Vec<[f32; 4]>, bool) {
    let dir = std::env::temp_dir().join(format!("sw-rays-{}-{name}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path: PathBuf = dir.join("film.ts");
    std::fs::write(&path, SCENE.replace("QUALITY", quality)).unwrap();
    let mut engine = Engine::new().expect("gpu");
    let has = engine.gpu.ray_query;
    HARDWARE_RAYS.store(hardware && has, Ordering::Relaxed);
    let out = run_script(&path, &mut engine.fonts).expect("script");
    let mut program = Program::compile(&mut engine, out.graph, 1.0).expect("compile");
    program.render_frame(&mut engine, frame).unwrap();
    let pixels = capture(&engine, &program, None).unwrap().linear;
    let _ = std::fs::remove_dir_all(dir);
    (pixels, has)
}

/// Mean absolute difference of two pictures, as a share of the first one's mean brightness.
fn difference(a: &[[f32; 4]], b: &[[f32; 4]]) -> f32 {
    let level: f32 = a.iter().map(|p| (p[0] + p[1] + p[2]) / 3.0).sum::<f32>() / a.len() as f32;
    let diff: f32 = a.iter().zip(b).map(|(p, q)| ((p[0] - q[0]).abs() + (p[1] - q[1]).abs() + (p[2] - q[2]).abs()) / 3.0).sum::<f32>() / a.len() as f32;
    diff / level
}

#[test]
fn hardware_rays_and_the_fast_mode_show_the_same_scene() {
    let _guard = BACKEND.lock().unwrap();
    let (reference, _) = render("soft", "", false, 12);
    assert!(reference.iter().any(|p| p[0] > 0.05), "the reference picture is empty");

    // Ray-tracing hardware: the same paths, so the same picture up to the last digits of a hit.
    let (hard, has) = render("hard", "", true, 12);
    if has {
        let d = difference(&reference, &hard);
        eprintln!("hardware rays differ by {:.2}%", d * 100.0);
        assert!(d < 0.02, "hardware rays differ from the WGSL walk by {:.1}% of the picture's brightness", d * 100.0);
    } else {
        eprintln!("this GPU has no ray queries: only the WGSL walk was tested");
    }

    // The fast mode, after the twelve frames before it: the same scene, within what it gives away.
    let (fast, _) = render("fast", "quality: \"fast\",", true, 12);
    let d = difference(&reference, &fast);
    eprintln!("fast mode differs by {:.2}% per pixel", d * 100.0);
    assert!(d < 0.08, "the fast mode differs from the final one by {:.1}% of the picture's brightness", d * 100.0);
    let mean = |p: &[[f32; 4]]| p.iter().map(|x| x[0] + x[1] + x[2]).sum::<f32>() / p.len() as f32;
    let (a, b) = (mean(&reference), mean(&fast));
    eprintln!("fast mode is {:+.2}% as bright", (b / a - 1.0) * 100.0);
    assert!((a - b).abs() < 0.04 * a, "the fast mode's picture is {:.1}% brighter than the final one", (b / a - 1.0) * 100.0);
}

#[test]
fn rigid_children_and_gpu_skinned_meshes_share_the_same_frame() {
    use scenewright::{scene::{ops::apply, Scene}, script::run_operations};
    let _guard = BACKEND.lock().unwrap();
    let mut engine = Engine::new().expect("gpu");
    if !engine.gpu.ray_query {
        return;
    }
    // Seeking directly to the middle of the action must place every rigid part
    // before a changed vertex buffer triggers a rebuild of the ray hierarchy.
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../examples/scenes/character.ops.ts");
    let ops = run_operations(&path).unwrap();
    let lamps = apply(&Scene::default(), ops.as_array().unwrap()).unwrap().scene;
    let dir = std::env::temp_dir().join(format!("sw-rays-{}-rigged", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    lamps.save(&dir.join("lamps.scene.json")).unwrap();
    let film = dir.join("test.ts");
    std::fs::write(&film, r#"import { sceneFilm } from "scenewright/world";
        export default sceneFilm("./lamps.scene.json", {engine:"pathtrace",size:[256,144],samples:8});"#).unwrap();
    let mut draw = |hardware| {
        HARDWARE_RAYS.store(hardware, Ordering::Relaxed);
        let out = run_script(&film, &mut engine.fonts).unwrap();
        let mut program = Program::compile(&mut engine, out.graph, 1.0).unwrap();
        program.render_frame(&mut engine, 60).unwrap();
        capture(&engine, &program, None).unwrap().linear
    };
    let reference = draw(false);
    let hardware = draw(true);
    let _ = std::fs::remove_dir_all(dir);
    assert_eq!(reference.len(), 256 * 144);
    let d = difference(&reference, &hardware);
    eprintln!("rigged scene hardware difference {:.3}%", d * 100.);
    assert!(d < 0.02, "skinned scene diverged between ray backends by {:.2}%", d * 100.);
}
