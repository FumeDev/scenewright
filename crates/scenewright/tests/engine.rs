//! End-to-end tests on the real GPU: script → graph → frames → numbers.

use std::path::{Path, PathBuf};

use scenewright::diag::Failure;
use scenewright::exec::{Engine, Program};
use scenewright::perceive::{capture, stats};
use scenewright::script::run_script;

fn example(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples").join(name)
}

fn open(name: &str, scale: f64) -> (Engine, Program) {
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(&example(name), &mut engine.fonts).expect("script");
    let program = Program::compile(&mut engine, out.graph, scale).expect("compile");
    (engine, program)
}

#[test]
fn first_example_renders_clean_frames() {
    let (mut engine, mut program) = open("first.ts", 0.25);
    for f in [0, 45, 119] {
        program.render_frame(&mut engine, f).unwrap();
        let st = stats(&capture(&engine, &program, None).unwrap(), None).unwrap();
        assert_eq!(st.nan_or_inf, 0.0);
        assert!(st.brightness > 0.05 && st.contrast > 0.02, "frame {f}: {st}");
        assert!(st.max[0] <= 1.01, "frame {f}: compositing must not exceed 1.0, got {}", st.max[0]);
    }
}

#[test]
fn every_node_records_where_it_was_created() {
    let mut engine = Engine::new().unwrap();
    let out = run_script(&example("first.ts"), &mut engine.fonts).unwrap();
    for node in &out.graph.nodes {
        let site = node.stack.first().unwrap_or_else(|| panic!("node {} has no stack", node.id));
        assert!(site.file.ends_with("first.ts"), "{site}");
    }
    let bg = out.graph.node("background").unwrap();
    assert_eq!(bg.stack[0].line, 6, "background is created by the image() call on line 6");
}

#[test]
fn simulation_is_seekable_and_deterministic() {
    // Sequential playback…
    let (mut engine, mut program) = open("particles.ts", 0.25);
    for f in 0..=20 {
        program.render_frame(&mut engine, f).unwrap();
    }
    let sequential = capture(&engine, &program, None).unwrap().display;

    // …then jump backwards and forwards on the same program (rewind + replay)…
    program.render_frame(&mut engine, 5).unwrap();
    program.render_frame(&mut engine, 20).unwrap();
    let replayed = capture(&engine, &program, None).unwrap().display;
    assert!(sequential == replayed, "rewinding and replaying must give identical pixels");

    // …and a cold seek straight to the frame in a fresh program.
    let (mut engine2, mut program2) = open("particles.ts", 0.25);
    program2.render_frame(&mut engine2, 20).unwrap();
    let cold = capture(&engine2, &program2, None).unwrap().display;
    assert!(sequential == cold, "a cold seek must give identical pixels");
}

#[test]
fn preview_scale_does_not_move_things() {
    let center = |scale: f64| {
        let (mut engine, mut program) = open("first.ts", scale);
        program.render_frame(&mut engine, 100).unwrap();
        let cap = capture(&engine, &program, Some("titles")).unwrap();
        let st = stats(&cap, None).unwrap();
        let c = st.content_center.expect("titles visible");
        // Back to video pixels.
        [c[0] as f64 / scale, c[1] as f64 / scale]
    };
    let (a, b) = (center(0.25), center(0.5));
    assert!((a[0] - b[0]).abs() < 6.0 && (a[1] - b[1]).abs() < 6.0, "{a:?} vs {b:?}");
}

#[test]
fn mistakes_come_back_with_fixes() {
    let dir = std::env::temp_dir().join(format!("sw-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("bad.ts");
    std::fs::write(
        &path,
        r#"import { image, video, wgsl } from "scenewright";
export default video({ size: [640, 360], duration: 1 }, () => {
  return image(wgsl`
struct Params { speed: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f { return vec4f(uv, p.speed * t, 1.0); }`, { params: { sped: 1 } });
});
"#,
    )
    .unwrap();
    let mut engine = Engine::new().unwrap();
    let out = run_script(&path, &mut engine.fonts).unwrap();
    let err = Program::compile(&mut engine, out.graph, 1.0).err().expect("must fail");
    let text = err.downcast_ref::<Failure>().expect("a Failure").to_string();
    assert!(text.contains("did you mean `speed`"), "{text}");
    assert!(text.contains("bad.ts:3"), "error must point at the image() call line: {text}");
    let _ = std::fs::remove_dir_all(&dir);
}

// ------------------------------------------------------------------ milestone 2

fn temp_script(name: &str, source: &str) -> (PathBuf, PathBuf) {
    let dir = std::env::temp_dir().join(format!("sw-test-{}-{name}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("film.ts");
    std::fs::write(&path, source).unwrap();
    (dir, path)
}

fn open_path(path: &Path, scale: f64) -> (Engine, Program) {
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(path, &mut engine.fonts).expect("script");
    let program = Program::compile(&mut engine, out.graph, scale).expect("compile");
    (engine, program)
}

fn mean_brightness(engine: &Engine, program: &Program, node: &str) -> f32 {
    stats(&capture(engine, program, Some(node)).unwrap(), None).unwrap().brightness
}

#[test]
fn clips_are_frame_accurate_in_any_order() {
    // A clip whose every frame is a flat grey that encodes its index: frame N has luma 40 + 6N.
    let (dir, path) = temp_script(
        "clip",
        r#"import { clip, video } from "scenewright";
export default video({ size: [320, 180], fps: 30, duration: 1 }, () => clip("./ramp.mp4", { id: "c", trim: [0.2, 1.2] }));
"#,
    );
    let status = std::process::Command::new("ffmpeg")
        .args(["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=320x180:r=30:d=2,format=gray,geq=lum='40+6*N'"])
        .args(["-c:v", "libx264", "-preset", "veryfast", "-crf", "8", "-pix_fmt", "yuv420p"])
        .arg(dir.join("ramp.mp4"))
        .status()
        .unwrap();
    assert!(status.success());
    let (mut engine, mut program) = open_path(&path, 1.0);
    // Video frame f shows source time 0.2 + f/30 → source frame 6 + f.
    let mut seen = std::collections::HashMap::new();
    for f in [0u32, 1, 2, 10, 25, 3, 10, 0] {
        program.render_frame(&mut engine, f).unwrap();
        let b = mean_brightness(&engine, &program, "c");
        if let Some(prev) = seen.insert(f, b) {
            assert!((prev - b).abs() < 1e-4, "frame {f} differs when revisited: {prev} vs {b}");
        }
    }
    // Recover the source frame index from the grey level: brightness·255 = 40 + 6N.
    for (f, b) in &seen {
        let n = (*b as f64 * 255.0 - 40.0) / 6.0;
        let expected = 6.0 + *f as f64;
        assert!((n - expected).abs() < 0.35, "video frame {f} should show source frame {expected}, got {n:.2}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn scenes_have_their_own_clock_and_window() {
    let (dir, path) = temp_script(
        "scenes",
        r#"import { image, video, wgsl, key } from "scenewright";
import { sequence } from "scenewright/std";
// Each scene is a grey whose level is its LOCAL time, driven two ways: kernel `t` and a keyframe.
const scene = (id: string) => () => image(wgsl`
struct Params { k: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f { return vec4f(t, p.k, 0.0, 1.0); }`, { id, params: { k: key([0, 0], [1, 1]) } });
export default video({ size: [320, 180], fps: 30, duration: 2 }, () =>
  sequence([{ duration: 1, build: scene("a") }, { duration: 1, build: scene("b") }], { id: "out" }));
"#,
    );
    let (mut engine, mut program) = open_path(&path, 1.0);
    // 1.5 s into the video is 0.5 s into scene b: both its clock and its keyframe must say 0.5.
    program.render_frame(&mut engine, 45).unwrap();
    let cap = capture(&engine, &program, Some("b")).unwrap();
    let px = cap.linear[0];
    assert!((px[0] - 0.5).abs() < 0.02 && (px[1] - 0.5).abs() < 0.02, "scene-local time: {px:?}");
    let out = capture(&engine, &program, None).unwrap().linear[0];
    assert!((out[0] - 0.5).abs() < 0.02, "the sequence shows scene b after the cut: {out:?}");
    // Scene a is outside its window: it did not run and is transparent.
    assert_eq!(capture(&engine, &program, Some("a")).unwrap().linear[0][3], 0.0);
    // Back in scene a.
    program.render_frame(&mut engine, 15).unwrap();
    let a = capture(&engine, &program, None).unwrap().linear[0];
    assert!((a[0] - 0.5).abs() < 0.02, "{a:?}");
    assert_eq!(capture(&engine, &program, Some("b")).unwrap().linear[0][3], 0.0);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn script_data_reaches_kernels() {
    let (dir, path) = temp_script(
        "data",
        r#"import { buffer, draw, video, wgsl } from "scenewright";
export default video({ size: [400, 200], fps: 30, duration: 1 }, () => {
  const dots = buffer(2, { id: "dots", data: [[300, 50, 1.0], [300, 150, 1.0]] });
  return draw(wgsl`
struct Dot { pos: vec2f, gain: f32 }
var<storage, read> dots: array<Dot>;
struct V { @builtin(position) position: vec4f, @location(0) g: f32 }
fn vertex(i: u32, v: u32) -> V { return V(px_to_clip(dots[i].pos + quad_corner(v) * 20.0), dots[i].gain); }
fn fragment(v: V) -> vec4f { return vec4f(v.g, v.g, v.g, 1.0); }`, { id: "out", instances: 2, bind: { dots }, clear: [0, 0, 0, 1] });
});
"#,
    );
    let (mut engine, mut program) = open_path(&path, 1.0);
    program.render_frame(&mut engine, 0).unwrap();
    let st = stats(&capture(&engine, &program, None).unwrap(), None).unwrap();
    let c = st.content_center.expect("dots drawn");
    assert!((c[0] - 300.0).abs() < 2.0 && (c[1] - 100.0).abs() < 2.0, "dots where the script put them: {c:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn layout_checks_catch_what_a_viewer_would() {
    let (dir, path) = temp_script(
        "lint",
        r##"import { text, vector, video } from "scenewright";
import { over, solid } from "scenewright/std";
export default video({ size: [1280, 720], fps: 30, duration: 3 }, () => over(solid([0.9, 0.9, 0.9]), vector([
  text("This headline runs off the right edge", { id: "wide", at: [700, 100], size: 80, color: "#101010" }),
  text("first line", { id: "one", at: [100, 400], size: 60, color: "#101010" }),
  text("second line", { id: "two", at: [120, 420], size: 60, color: "#101010" }),
  text("pale on pale", { id: "pale", at: [100, 600], size: 60, color: "#f2f2f2" }),
  text("fine print", { id: "tiny", at: [900, 650], size: 11, color: "#101010" }),
], { id: "titles" })));
"##,
    );
    let (mut engine, mut program) = open_path(&path, 0.5);
    let findings = scenewright::lint::lint_layout(&mut engine, &mut program, &[30, 60]).unwrap();
    let text: String = findings.iter().map(|d| d.to_string()).collect();
    assert!(text.contains("wide") && text.contains("cut off by the frame"), "{text}");
    assert!(text.contains("overlaps"), "{text}");
    assert!(text.contains("pale") && text.contains("low contrast"), "{text}");
    assert!(text.contains("tiny") && text.contains("hard to read"), "{text}");
    assert!(!text.contains("one: text \"first line\" (titles/1) has low contrast"), "dark text on a light background is fine: {text}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn one_import_named_rows_and_scene_aware_overlap() {
    // Everything from "scenewright/std"; buffer rows by field name; two scenes whose centered
    // titles share the frame during a fade must NOT count as overlapping text.
    let (dir, path) = temp_script(
        "m2b",
        r##"import { arrow, buffer, card, draw, over, place, sequence, solid, text, vector, video, wgsl, rgb } from "scenewright/std";
const beat = (word: string) => () => over(solid(rgb("#101828")), vector([
  place(card(text(word, { size: 120, weight: 800, color: "#101828" }), { color: "#7cf2c8", radius: 40, padding: [60, 30] }), "center"),
  arrow([300, 600], [900, 600], { bend: 80 }),
]));
export default video({ size: [1280, 720], fps: 30, duration: 3.4 }, () => {
  const dots = buffer(2, { data: [{ pos: [100, 100], gain: 1 }, { gain: 1, pos: [200, 100] }] });
  draw(wgsl`
struct Dot { pos: vec2f, gain: f32 }
var<storage, read> dots: array<Dot>;
struct V { @builtin(position) position: vec4f }
fn vertex(i: u32, v: u32) -> V { return V(px_to_clip(dots[i].pos + quad_corner(v) * 4.0 * ease_out(dots[i].gain))); }
fn fragment(v: V) -> vec4f { return vec4f(1.0); }`, { id: "dots", bind: { dots } });
  return sequence([{ duration: 2, build: beat("Make it work") }, { duration: 2, build: beat("Make it right"), transition: { type: "fade", duration: 0.6 } }], { id: "out" });
});
"##,
    );
    let (mut engine, mut program) = open_path(&path, 0.5);
    let findings = scenewright::lint::lint_layout(&mut engine, &mut program, &[20, 50, 80]).unwrap();
    let text: String = findings.iter().map(|d| d.to_string()).collect();
    assert!(!text.contains("overlaps"), "texts of different scenes meet only in the transition: {text}");
    let _ = std::fs::remove_dir_all(&dir);
}

// ------------------------------------------------------------------ milestone 3

use scenewright::stage3d::{id_nodes, lint_stages, measure_coverage, stage_states};

fn open_3d(path: &Path, scale: f64) -> (Engine, Program) {
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(path, &mut engine.fonts).expect("script");
    let roots = id_nodes(&out.graph);
    let program = Program::compile_with_roots(&mut engine, out.graph, scale, &roots).expect("compile");
    (engine, program)
}

#[test]
fn projected_boxes_agree_with_rendered_pixels() {
    // The engine predicts where each 3D object lands on screen from the stage's description.
    // The GPU, running the library's WGSL, decides where it actually lands. They must agree.
    let (mut engine, mut program) = open_3d(&example("product.ts"), 0.25);
    for frame in [0, 90, 170] {
        program.render_frame(&mut engine, frame).unwrap();
        let mut states = stage_states(&program, frame);
        measure_coverage(&engine, &program, &mut states).unwrap();
        let stage = program.graph.stages[0].clone();
        let cap = capture(&engine, &program, stage.id_node.as_deref()).unwrap();
        let (sx, sy) = (program.graph.size[0] as f64 / cap.width as f64, program.graph.size[1] as f64 / cap.height as f64);
        for (meta, state) in stage.objects.iter().zip(&states[0].objects) {
            let (mut x0, mut y0, mut x1, mut y1, mut n) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN, 0u32);
            for (i, px) in cap.linear.iter().enumerate() {
                if px[0].round() as u32 == meta.index {
                    let (x, y) = ((i as u32 % cap.width) as f64 * sx, (i as u32 / cap.width) as f64 * sy);
                    x0 = x0.min(x);
                    y0 = y0.min(y);
                    x1 = x1.max(x + sx);
                    y1 = y1.max(y + sy);
                    n += 1;
                }
            }
            assert!(n > 20, "{} is drawn (frame {frame})", meta.id);
            let s = state.screen.expect("in front of the camera");
            let slack = 10.0;
            assert!(
                x0 >= s[0] - slack && y0 >= s[1] - slack && x1 <= s[2] + slack && y1 <= s[3] + slack,
                "frame {frame}: {} drawn at {:.0},{:.0}→{:.0},{:.0} but predicted {:.0},{:.0}→{:.0},{:.0}",
                meta.id, x0, y0, x1, y1, s[0], s[1], s[2], s[3]
            );
            // And the prediction is tight: the pixels fill a good part of the predicted box.
            let fill = ((x1 - x0) * (y1 - y0)) / ((s[2] - s[0]) * (s[3] - s[1])).max(1.0);
            assert!(fill > 0.3, "frame {frame}: {} fills only {:.0}% of its predicted box", meta.id, fill * 100.0);
            assert!(state.coverage.unwrap() > 0.0);
        }
    }
}

#[test]
fn shadows_darken_the_floor() {
    let script = |shadows: bool| {
        format!(
            r##"import {{ box, orbit, stage, video }} from "scenewright/std";
export default video({{ size: [640, 360], fps: 30, duration: 1 }}, () =>
  stage([box({{ id: "block", size: [1, 1.4, 1], color: "#cc4422" }})], {{ id: "s", shadows: {shadows}, ground: {{ color: "#cccccc" }}, camera: orbit({{ azimuth: 20, elevation: 35, fill: 0.5 }}) }}));
"##
        )
    };
    let brightness = |shadows: bool| {
        let (dir, path) = temp_script(if shadows { "sh1" } else { "sh0" }, &script(shadows));
        let (mut engine, mut program) = open_path(&path, 1.0);
        program.render_frame(&mut engine, 0).unwrap();
        let st = stats(&capture(&engine, &program, None).unwrap(), None).unwrap();
        let _ = std::fs::remove_dir_all(&dir);
        st.brightness
    };
    let (with, without) = (brightness(true), brightness(false));
    assert!(with < without - 0.003, "a cast shadow must darken part of the floor: {with} vs {without}");
}

#[test]
fn checks_catch_3d_mistakes() {
    let (dir, path) = temp_script(
        "lint3d",
        r##"import { box, orbit, sphere, stage, video } from "scenewright/std";
export default video({ size: [1280, 720], fps: 30, duration: 2 }, () => {
  const wall = box({ id: "wall", size: [3, 2, 0.4], color: "#888888" });
  return stage([
    wall,
    sphere({ id: "hidden", radius: 0.3, position: [0, 0.3, -1.5] }),      // directly behind the wall
    sphere({ id: "lost", radius: 0.3, on: [60, 0] }),                     // far outside the view
    box({ id: "floater", size: 0.4, position: [2.6, 1.5, 0] }),           // in mid-air
    box({ id: "sunk", size: 0.6, position: [-2.6, 0.1, 0] }),             // center too low: half underground
    box({ id: "clash", size: [1, 1, 1], position: [1.2, 0.5, 0] }),       // overlaps the wall
  ], { id: "s", camera: orbit({ target: wall, azimuth: 0, elevation: 2, fill: 0.45 }) });
});
"##,
    );
    let (mut engine, mut program) = open_3d(&path, 0.25);
    let mut findings = lint_stages(&mut engine, &mut program, &[0, 30, 59]).unwrap();
    // (Objects passing through each other are judged on every frame, by the motion checks.)
    findings.extend(scenewright::stage3d::motion_findings(&program.graph).0);
    let text: String = findings.iter().map(|d| d.to_string()).collect();
    for needle in ["\"hidden\" is in the camera's view but never visible", "\"lost\" is never in the camera's view", "\"floater\" floats", "\"sunk\" sinks", "pass through each other"] {
        assert!(text.contains(needle), "expected a finding containing {needle:?} in:\n{text}");
    }
    assert!(!text.contains("\"wall\" is"), "the wall itself is fine:\n{text}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn glb_models_import_with_materials_and_transforms() {
    let model = scenewright::model::load_model(&example("media/mug.glb")).unwrap();
    assert_eq!(model.parts.len(), 2, "one part per material");
    assert_eq!(model.triangles, 1568);
    assert!((model.bounds[1][1] - 9.5).abs() < 0.01, "the file is in centimeters: {:?}", model.bounds);
    // The handle's node is translated +4.1 in X: its vertices must have moved with it.
    let handle = model.parts.iter().find(|p| p.name == "brass").unwrap();
    let max_x = handle.vertices.chunks(8).map(|v| v[0]).fold(f32::MIN, f32::max);
    assert!(max_x > 6.5, "node transform applied: {max_x}");
    assert!((handle.metallic - 1.0).abs() < 1e-6);
    // No normals in the file for the handle: they were computed and are unit length.
    let n = &handle.vertices[4..7];
    assert!(((n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt() - 1.0).abs() < 1e-3);
}

#[test]
fn labels_follow_objects_and_bars_grow_from_the_floor() {
    let (dir, path) = temp_script(
        "follow",
        r##"import { box, key, orbit, sequence, solid, rgb, over, stage, text, vector, video } from "scenewright/std";
export default video({ size: [1280, 720], fps: 30, duration: 4 }, () => sequence([
  { duration: 2, build: () => solid(rgb("#000000")) },
  { duration: 2, build: () => {
    const bar = box({ id: "bar", size: [0.6, 2, 0.6], on: [1, 0], pivot: "base", scale: key([0, [1, 0.1, 1]], [1, [1, 1, 1]]) });
    const shot = stage([bar], { id: "shot", camera: orbit({ target: [0, 1, 0], azimuth: key([0, -30], [2, 30]), elevation: 10, distance: 8 }) });
    return over(shot, vector([text("top", { id: "tag", size: 40, follow: { stage: shot, object: bar, at: "top" }, anchor: "bottom" })], { id: "labels" }));
  } },
]));
"##,
    );
    let (_engine, program) = open_3d(&path, 0.25);
    // Frame 30 is before the 3D scene: the stage knows it is not on screen.
    assert!(!stage_states(&program, 30)[0].showing);
    let mut last_y = f64::MAX;
    for frame in [63, 75, 105] {
        let stage = &stage_states(&program, frame)[0];
        assert!(stage.showing);
        let bar = &stage.objects[0];
        // Growing from the base: the bottom stays on the floor while the top rises.
        assert!((bar.center[1] - bar.size[1] / 2.0).abs() < 1e-6, "frame {frame}: bottom at {}", bar.center[1] - bar.size[1] / 2.0);
        let s = bar.screen.unwrap();
        let tag = program.vector_states("labels", frame).into_iter().find(|i| i.id.as_deref() == Some("tag")).unwrap();
        let (cx, bottom) = ((tag.bounds[0] + tag.bounds[2]) / 2.0, tag.bounds[3]);
        assert!((cx - (s[0] + s[2]) / 2.0).abs() < 1.0 && (bottom - s[1]).abs() < 1.0, "frame {frame}: label at {cx:.0},{bottom:.0}, box top center {:.0},{:.0}", (s[0] + s[2]) / 2.0, s[1]);
        assert!(s[1] <= last_y + 1e-6, "the top keeps rising");
        last_y = s[1];
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn groups_appear_as_one_object_and_stale_targets_are_refused() {
    let (dir, path) = temp_script(
        "group3d",
        r##"import { box, cone, group3d, key, onTopOf, orbit, sphere, stage, video } from "scenewright/std";
export default video({ size: [1280, 720], fps: 30, duration: 2 }, () => {
  const block = box({ id: "block", size: 1 });
  const stem = cone({ radius: 0.2, height: 0.5, color: "#d4af37", material: "metal" });
  const cup = onTopOf(stem, sphere({ radius: 0.2, color: "#ffffff" }));
  const trophy = onTopOf(block, group3d([stem, cup], { id: "trophy", visible: key([0, 0], [1, 1, "step"]) }));
  return stage([block, trophy], { id: "s", camera: orbit({ target: [block, trophy], azimuth: 20, elevation: 10, fill: 0.6 }) });
});
"##,
    );
    let (mut engine, mut program) = open_3d(&path, 0.5);
    let look = |engine: &mut Engine, program: &mut Program, frame: u32| {
        program.render_frame(engine, frame).unwrap();
        let mut states = stage_states(program, frame);
        measure_coverage(engine, program, &mut states).unwrap();
        states.remove(0)
    };
    let before = look(&mut engine, &mut program, 10);
    assert_eq!(before.objects.len(), 2, "the group is one object");
    let trophy = &before.objects[1];
    assert!(!trophy.visible && trophy.coverage.unwrap() == 0.0, "hidden until 1 s: {:?}", trophy.coverage);
    // It sits on the block: 1 m + 0.5 m cone + 0.4 m ball.
    assert!((trophy.center[1] - 1.45).abs() < 1e-6 && (trophy.size[1] - 0.9).abs() < 1e-6, "{:?} {:?}", trophy.center, trophy.size);
    let after = look(&mut engine, &mut program, 45);
    assert!(after.objects[1].visible && after.objects[1].coverage.unwrap() > 0.002);
    // `fill: 0.6`: block and trophy together span 60% of the frame's height (within a few pixels of slack for the box's far corners).
    let (top, bottom) = (after.objects[1].screen.unwrap()[1], after.objects[0].screen.unwrap()[3]);
    assert!(((bottom - top) / 720.0 - 0.6).abs() < 0.02, "spans {:.3} of the height", (bottom - top) / 720.0);
    let _ = std::fs::remove_dir_all(&dir);

    // Targeting the copy that is not in the stage is the classic placement mistake.
    let (dir, path) = temp_script(
        "stale",
        r##"import { box, onTopOf, orbit, sphere, stage, video } from "scenewright/std";
export default video({ size: [1280, 720], fps: 30, duration: 1 }, () => {
  const block = box({ id: "block", size: 1 });
  const ball = sphere({ id: "ball", radius: 0.3 });
  return stage([block, onTopOf(block, ball)], { camera: orbit({ target: ball }) });
});
"##,
    );
    let err = run_script(&path, &mut scenewright::vector::Fonts::new()).err().expect("must fail").to_string();
    assert!(err.contains("not the copy that is in the stage"), "{err}");
    let _ = std::fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------- the path tracer, against closed-form answers

/// Render frame 0 of a script and return the output as linear floats.
fn traced(name: &str, source: &str) -> (usize, usize, Vec<[f32; 4]>) {
    let (dir, path) = temp_script(name, source);
    let (mut engine, mut program) = open_path(&path, 1.0);
    program.render_frame(&mut engine, 0).unwrap();
    let cap = capture(&engine, &program, None).unwrap();
    let _ = std::fs::remove_dir_all(&dir);
    (cap.width as usize, cap.height as usize, cap.linear)
}

/// Mean of the red channel over a centered square of side 2 * half + 1.
fn center_mean(img: &(usize, usize, Vec<[f32; 4]>), half: usize) -> f64 {
    let (w, h, px) = img;
    let (mut sum, mut n) = (0.0, 0);
    for y in h / 2 - half..=h / 2 + half {
        for x in w / 2 - half..=w / 2 + half {
            sum += px[y * w + x][0] as f64;
            n += 1;
        }
    }
    sum / n as f64
}

const TRACE_HEAD: &str = r##"import { box, key, orbit, shape, sphere, sphereMesh, stage, video, wgsl } from "scenewright/std";
const grey = (v: number) => key([0, [v, v, v]]);     // a linear color (hex strings are sRGB)
const exact = { render: "pathtrace" as const, denoise: false, tonemap: false, clamp: 0, ground: false as const, lighting: "sunset" as const };
const dark = { sky: [0, 0, 0] as [number, number, number], ground: [0, 0, 0] as [number, number, number] };
"##;

fn assert_close(what: &str, got: f64, want: f64, tolerance: f64) {
    assert!((got - want).abs() <= tolerance * want.abs(), "{what}: rendered {got:.5}, the exact answer is {want:.5} (off by {:.2}%)", (got / want - 1.0) * 100.0);
}

#[test]
fn a_grey_ball_in_even_light_reflects_exactly_its_albedo() {
    // The furnace test: under light of 1 from everywhere, a matte surface of albedo 0.5 shows 0.5
    // and the empty background shows 1. Any energy the materials invent or lose shows up here.
    let img = traced(
        "furnace",
        &format!(
            r##"{TRACE_HEAD}
export default video({{ size: [256, 256], fps: 30, duration: 1 }}, () =>
  stage([shape(sphereMesh(1, 64), {{ id: "ball", color: grey(0.5), ior: 1 }})], {{
    ...exact, samples: 256, bounces: 8, backdrop: true, sun: {{ intensity: 0 }}, ambient: {{ sky: [1, 1, 1], ground: [1, 1, 1] }},
    camera: orbit({{ target: [0, 1, 0], distance: 6 }}),
  }}));
"##
        ),
    );
    assert_close("ball", center_mean(&img, 12), 0.5, 0.01);
    assert_close("background", img.2[5 * img.0 + 5][0] as f64, 1.0, 0.001);

    // A glossy coat (index of refraction 1.5) and a rough metal must not gain energy either:
    // a white object in white light may come out darker than 1, never brighter.
    for (what, material) in [("coated", r##"color: grey(1), ior: 1.5, roughness: 0.4"##), ("metal", r##"color: grey(1), material: "metal", roughness: 0.5"##), ("glass", r##"color: grey(1), material: "glass""##)] {
        let img = traced(
            "furnace2",
            &format!(
                r##"{TRACE_HEAD}
export default video({{ size: [256, 256], fps: 30, duration: 1 }}, () =>
  stage([shape(sphereMesh(1, 64), {{ id: "ball", {material} }})], {{
    ...exact, samples: 256, bounces: 24, backdrop: true, sun: {{ intensity: 0 }}, ambient: {{ sky: [1, 1, 1], ground: [1, 1, 1] }},
    camera: orbit({{ target: [0, 1, 0], distance: 6 }}),
  }}));
"##
            ),
        );
        let v = center_mean(&img, 12);
        assert!(v <= 1.005 && v > 0.9, "{what}: a white object in white light shows {v:.4}");
    }
}

#[test]
fn light_bouncing_inside_a_closed_sphere_adds_up_to_the_geometric_series() {
    // Inside a closed matte sphere of albedo 0.5 whose wall gives off light of 1, every direction
    // shows 1 + 0.5 + 0.25 + … With ten bounces: (1 - 0.5^11) / (1 - 0.5).
    let img = traced(
        "sphere",
        &format!(
            r##"{TRACE_HEAD}
export default video({{ size: [128, 128], fps: 30, duration: 1 }}, () =>
  stage([shape(sphereMesh(1, 48), {{ id: "wall", position: [0, 0, 0], color: grey(0.5), emissive: [1, 1, 1], ior: 1 }})], {{
    ...exact, samples: 1024, bounces: 10, sun: {{ intensity: 0 }}, ambient: dark,
    camera: orbit({{ target: [0, 0, 0], distance: 0.3, fov: 60 }}),
  }}));
"##
        ),
    );
    assert_close("inside the sphere", center_mean(&img, 40), (1.0 - 0.5f64.powi(11)) / 0.5, 0.01);
}

#[test]
fn a_sunlit_plane_shows_albedo_over_pi_times_the_light_falling_on_it() {
    // Sun of strength 3 at 30° above the horizon on a matte plane of albedo 0.6: 0.6 / π · (3 · sin 30° + sky).
    let img = traced(
        "sunlit",
        &format!(
            r##"{TRACE_HEAD}
export default video({{ size: [128, 128], fps: 30, duration: 1 }}, () =>
  stage([box({{ id: "slab", size: [30, 0.2, 30], color: grey(0.6), ior: 1 }})], {{
    ...exact, samples: 256, bounces: 4, ambient: dark, sun: {{ azimuth: 0, elevation: 30, color: [1, 1, 1], intensity: 1 }},
    camera: orbit({{ target: [0, 0.2, 0], elevation: 60, distance: 6 }}),
  }}));
"##
        ),
    );
    // The open-sky lighting also has a glow along the horizon, 8% of the sun's strength times
    // (1 - |y|)^6, which adds 2π · 0.24 / 56 to the light falling on the plane.
    let falling = 3.0 * 0.5 + 2.0 * std::f64::consts::PI * 0.24 / 56.0;
    assert_close("plane", center_mean(&img, 20), 0.6 / std::f64::consts::PI * falling, 0.01);
}

#[test]
fn glass_and_fog_let_through_what_physics_says() {
    let scene = |extra: &str, options: &str| {
        format!(
            r##"{TRACE_HEAD}
export default video({{ size: [128, 128], fps: 30, duration: 1 }}, () =>
  stage([box({{ id: "panel", size: [6, 6, 0.1], position: [0, 0, -2], color: grey(0), emissive: [1, 1, 1], ior: 1 }}), {extra}], {{
    ...exact, samples: 2048, bounces: 24, sun: {{ intensity: 0 }}, ambient: dark, {options}
    camera: orbit({{ target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 4, fov: 4 }}),
  }}));
"##
        )
    };
    let far = r##"sphere({ id: "far", radius: 0.05, position: [0, 50, 0] })"##;

    // A pane of glass (index 1.5) seen straight on reflects 4% at each face; counting the light
    // that rattles between the faces, (1 - R) / (1 + R) = 92.3% gets through.
    let pane = traced("pane", &scene(r##"box({ id: "pane", size: [6, 6, 0.2], position: [0, 0, 0], material: "glass", color: grey(1), ior: 1.5 })"##, ""));
    assert_close("through glass", center_mean(&pane, 20), 0.96 / 1.04, 0.01);

    // Absorbing fog, 0.3 per meter, in a ball 2 m across: exp(-0.6) survives (Beer–Lambert).
    let fog = traced("fog", &scene(far, "fog: { density: 0.3, color: [0, 0, 0], radius: 1, center: [0, 0, 0] },"));
    assert_close("through fog", center_mean(&fog, 6), (-0.6f64).exp(), 0.02);

    // The same through a density function that halves it everywhere: exp(-0.3).
    let thin = traced("fog2", &scene(far, "fog: { density: 0.3, color: [0, 0, 0], radius: 1, center: [0, 0, 0], shader: wgsl`fn fog_density(p: vec3f, t: f32) -> f32 { return 0.5; }` },"));
    assert_close("through thinner fog", center_mean(&thin, 6), (-0.3f64).exp(), 0.02);
}

#[test]
fn kernels_can_take_many_samples_per_frame_and_tables_can_be_keyframed() {
    // Two general core features the path tracer is built on, tested without it.
    let (dir, path) = temp_script(
        "samples",
        r##"import { buffer, image, key, video, wgsl } from "scenewright";
export default video({ size: [64, 64], fps: 30, duration: 1 }, () => {
  // A table whose one row is keyframed: 30 per second.
  const table = buffer(1, { id: "table", live: [{ v: key([0, 0], [1, 30]) }] });
  // 64 passes per frame, spread over the whole frame interval.
  image(wgsl`
struct Row { v: f32 }
var<storage, read> rows: array<Row>;
struct Params { k: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    return vec4f(f32(sw.sample) / f32(sw.samples), p.k, rows[0].v, f32(sw.samples));
}`, { id: "many", samples: 64, shutter: 1, params: { k: key([0, 0], [1, 30]) }, bind: { rows: table } });
  // One pass: the table as it is at the frame's own time.
  return image(wgsl`
struct Row { v: f32 }
var<storage, read> rows: array<Row>;
fn image(uv: vec2f) -> vec4f { return vec4f(rows[0].v, f32(sw.samples), 0.0, 1.0); }`, { id: "once", bind: { rows: table } });
});
"##,
    );
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(&path, &mut engine.fonts).expect("script");
    let mut program = Program::compile_with_roots(&mut engine, out.graph, 1.0, &["many".to_string()]).expect("compile");
    program.render_frame(&mut engine, 0).unwrap();
    let many = capture(&engine, &program, Some("many")).unwrap().linear[0];
    // Mean of s / 64 over s = 0..63, and of a value that rises by 1 over the frame.
    assert!((many[0] - 63.0 / 128.0).abs() < 1e-5, "average of the sample index: {}", many[0]);
    assert!((many[1] - 0.5).abs() < 1e-4, "a keyframed param averaged over the shutter: {}", many[1]);
    assert!((many[2] - 0.5).abs() < 1e-4, "a keyframed table row averaged over the shutter: {}", many[2]);
    assert_eq!(many[3], 64.0);
    program.render_frame(&mut engine, 15).unwrap();
    let once = capture(&engine, &program, Some("once")).unwrap().linear[0];
    assert!((once[0] - 15.0).abs() < 1e-4, "the table at frame 15: {}", once[0]);
    // A preview limit lowers the sample count, and single-pass kernels are told the limit.
    engine.max_samples = Some(8);
    program.render_frame(&mut engine, 0).unwrap();
    assert_eq!(capture(&engine, &program, Some("many")).unwrap().linear[0][3], 8.0);
    assert_eq!(capture(&engine, &program, Some("once")).unwrap().linear[0][1], 8.0);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn the_lens_and_the_shutter_blur_by_the_right_amount() {
    // Depth of field: a small light 40 m away, focus at 4 m, background blur 10% of the frame.
    // Its disc should be 0.1 × (1 − 4/40) = 9% of the frame tall: 23 of 256 pixels, plus 4 for its own size.
    let lens = |blur: &str| {
        traced(
            "lens",
            &format!(
                r##"{TRACE_HEAD}
export default video({{ size: [256, 256], fps: 30, duration: 1 }}, () =>
  stage([sphere({{ id: "light", radius: 0.2, position: [0, 0, 0], color: grey(0), emissive: [60, 60, 60], ior: 1 }})], {{
    ...exact, samples: 2048, bounces: 2, sun: {{ intensity: 0 }}, ambient: dark,
    camera: orbit({{ target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 40, focus: 4, {blur} }}),
  }}));
"##
            ),
        )
    };
    let width = |img: &(usize, usize, Vec<[f32; 4]>)| {
        let row = &img.2[128 * img.0..129 * img.0];
        let peak = row.iter().map(|p| p[0]).fold(0.0, f32::max);
        row.iter().filter(|p| p[0] > peak * 0.1).count()
    };
    assert!(width(&lens("")) <= 5, "without a lens it is its own size: {} px", width(&lens("")));
    let w = width(&lens("blur: 0.1"));
    assert!((24..=28).contains(&w), "blur disc is {w} px wide, expected about 26");

    // Motion blur: a 0.2 m wide light moving 3 m/s, seen 40.6 px per meter, shutter open the whole frame.
    // It travels 0.1 m while the shutter is open: the streak is about 4 px longer, and no light is gained or lost.
    let moving = |shutter: &str| {
        traced(
            "shutter",
            &format!(
                r##"{TRACE_HEAD}
export default video({{ size: [256, 256], fps: 30, duration: 1 }}, () =>
  stage([box({{ id: "bar", size: [0.2, 1, 0.2], position: [0, 0, 0], color: grey(0), emissive: [1, 1, 1], ior: 1, offset: key([0, [0, 0, 0]], [1, [3, 0, 0]]) }})], {{
    ...exact, samples: 512, bounces: 1, sun: {{ intensity: 0 }}, ambient: dark, {shutter}
    camera: orbit({{ target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 10 }}),
  }}));
"##
            ),
        )
    };
    // (total coverage, where its middle is, how many pixels are partly covered)
    let measure = |img: &(usize, usize, Vec<[f32; 4]>)| {
        let row = &img.2[128 * img.0..129 * img.0];
        let sum = row.iter().map(|p| p[3] as f64).sum::<f64>();
        let middle = row.iter().enumerate().map(|(x, p)| x as f64 * p[3] as f64).sum::<f64>() / sum;
        (sum, middle, row.iter().filter(|p| p[3] > 0.05 && p[3] < 0.95).count())
    };
    let (still_sum, still_middle, still_soft) = measure(&moving(""));
    let (blur_sum, blur_middle, blur_soft) = measure(&moving("shutter: 1,"));
    assert!((blur_sum / still_sum - 1.0).abs() < 0.03, "coverage is conserved: {still_sum:.2} → {blur_sum:.2}");
    // Averaged over the open shutter the bar is half its travel further on: 0.05 m = 2.03 px.
    assert!((blur_middle - still_middle - 2.03).abs() < 0.15, "the middle moved {:.2} px, expected 2.03", blur_middle - still_middle);
    // And each end fades over the 4 px it travels, instead of being a hard edge.
    assert!(still_soft <= 2 && (7..=9).contains(&blur_soft), "soft-edged pixels: {still_soft} → {blur_soft}");
}

#[test]
fn the_motion_buffer_reports_how_far_things_moved() {
    let (dir, path) = temp_script(
        "motion",
        &format!(
            r##"{TRACE_HEAD}
export default video({{ size: [256, 256], fps: 30, duration: 1 }}, () =>
  stage([box({{ id: "bar", size: [0.6, 1, 0.2], position: [0, 0, 0], offset: key([0, [0, 0, 0]], [1, [3, 0, 0]]) }})], {{
    ...exact, id: "s", samples: 4, sun: {{ intensity: 0 }},
    camera: orbit({{ target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 10 }}),
  }}));
"##
        ),
    );
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(&path, &mut engine.fonts).expect("script");
    let mut program = Program::compile_with_roots(&mut engine, out.graph, 1.0, &["s.motion".to_string()]).expect("compile");
    program.render_frame(&mut engine, 15).unwrap();
    let cap = capture(&engine, &program, Some("s.motion")).unwrap();
    // At frame 15 the bar is 1.5 m right of center: 40.6 px per meter at this distance and lens.
    let px = cap.linear[128 * 256 + 128 + 61];
    assert_eq!(px[2], 1.0, "the bar is under this pixel");
    // 3 m/s is 0.1 m per frame: 4.06 px to the right, none vertically.
    assert!((px[0] - 4.06).abs() < 0.1 && px[1].abs() < 0.01, "moved by {:.3}, {:.3} px", px[0], px[1]);
    assert_eq!(cap.linear[10][2], 0.0, "nothing in the corner");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn glass_stays_glass_inside_a_group() {
    // A group is traced one row per piece; each piece must keep its own material, clear ones included.
    let (dir, path) = temp_script(
        "groupglass",
        r##"import { cylinder, group3d, onTopOf, sphere, stage, video } from "scenewright/std";
export default video({ size: [320, 180], fps: 30, duration: 1 }, () => {
  const body = sphere({ radius: 0.3, material: "glass", ior: 1.33 });
  const cap = onTopOf(body, cylinder({ radius: 0.1, height: 0.1, material: "metal" }));
  return stage([group3d([body, cap], { id: "bottle" })], { id: "s", render: "pathtrace", samples: 4 });
});
"##,
    );
    let out = run_script(&path, &mut scenewright::vector::Fonts::new()).expect("script");
    let rows = out.graph.nodes.iter().find(|n| n.id == "s.objects").map(|n| match &n.kind {
        scenewright::graph::NodeKind::Buffer(b) => b.live.clone().unwrap(),
        _ => panic!("not a buffer"),
    });
    let rows = rows.expect("the traced objects table");
    let clear: Vec<(f64, f64)> = rows.iter().map(|r| (r["transmission"].scalar(0.0), r["ior"].scalar(0.0))).collect();
    assert_eq!(clear, vec![(1.0, 1.33), (0.0, 1.5)], "transmission and ior per piece");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn sample_points_stay_evenly_spread_for_any_sample_count() {
    // A matte wall under a sky that is bright above and dark below: what it shows depends on
    // which directions the bounce samples cover. An uneven pattern (the first version of the
    // stratified sampler was, whenever the count was not a full grid) shows up as a wrong answer.
    // The exact answer, by fine numerical integration of the same sky over the wall's hemisphere:
    let sky = |y: f64| {
        let t = ((y * 0.5 + 0.5 - 0.35) / 0.3).clamp(0.0, 1.0);
        t * t * (3.0 - 2.0 * t)
    };
    let (n, mut falling) = (1500, 0.0);
    for i in 0..n {
        let theta = (i as f64 + 0.5) / n as f64 * std::f64::consts::FRAC_PI_2;
        for j in 0..n {
            let phi = (j as f64 + 0.5) / n as f64 * std::f64::consts::TAU;
            falling += sky(theta.sin() * phi.sin()) * theta.cos() * theta.sin();
        }
    }
    falling *= std::f64::consts::FRAC_PI_2 / n as f64 * std::f64::consts::TAU / n as f64;
    let exact = 0.5 / std::f64::consts::PI * falling;
    // 20 samples: two halves of 10, which is not a full grid.
    for samples in [20, 64, 150] {
        let img = traced(
            "wall",
            &format!(
                r##"{TRACE_HEAD}
export default video({{ size: [192, 192], fps: 30, duration: 1 }}, () =>
  stage([box({{ id: "wall", size: [30, 30, 0.2], position: [0, 0, 0], color: grey(0.5), ior: 1 }})], {{
    ...exact, samples: {samples}, bounces: 2, sun: {{ intensity: 0 }}, ambient: {{ sky: [1, 1, 1], ground: [0, 0, 0] }},
    camera: orbit({{ target: [0, 0, 0.1], azimuth: 0, elevation: 0, distance: 6 }}),
  }}));
"##
            ),
        );
        assert_close(&format!("wall at {samples} samples"), center_mean(&img, 60), exact, 0.015);
    }
}

// ------------------------------------------------------------------ milestone 5

fn floats(bytes: &[u8]) -> Vec<f32> {
    bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect()
}

#[test]
fn simulation_stages_alternate_in_the_declared_order() {
    // Three kernels on one value. Only the right interleaving gives the right number.
    let (dir, path) = temp_script(
        "loops",
        r##"import { buffer, compute, image, key, repeat, simulate, video, wgsl } from "scenewright";
export default video({ size: [64, 64], fps: 30, duration: 1 }, () => {
  const cell = buffer(1, { id: "cell" });
  const hits = buffer(4, { id: "hits" });
  const head = `struct Cell { a: f32, b: f32, turns: f32, dt: f32, k: f32 }
var<storage, read_write> cell: array<Cell>;
struct Params { k: f32 }`;
  simulate({ substeps: 3 }, () => {
    compute(head + `fn step(i: u32, t: f32, p: Params) { cell[0].a += 1.0; cell[0].dt = sw.dt; cell[0].k = p.k; }`, { bind: { cell }, params: { k: key([0, 0], [1, 30]) } });
    repeat(4, () => {
      compute(head + `fn step(i: u32, t: f32, p: Params) { cell[0].b = cell[0].b * 2.0 + cell[0].a; }`, { bind: { cell }, params: { k: 0 } });
      compute(head + `fn step(i: u32, t: f32, p: Params) { cell[0].b -= 1.0; cell[0].turns += f32(sw.iteration); }`, { bind: { cell }, params: { k: 0 } });
    });
  });
  // Many elements adding into few counters at once: atomics, the basis of grids and hashing.
  compute(`var<storage, read_write> hits: array<atomic<u32>>;
fn step(i: u32) { atomicAdd(&hits[i % 4u], 1u); }`, { id: "tally", bind: { hits }, count: 1000 });
  return image(wgsl`
struct Cell { a: f32, b: f32, turns: f32, dt: f32, k: f32 }
var<storage, read> cell: array<Cell>;
fn image(uv: vec2f) -> vec4f { return vec4f(cell[0].a, cell[0].b, cell[0].turns, 1.0); }`, { bind: { cell } });
});
"##,
    );
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(&path, &mut engine.fonts).expect("script");
    let mut program = Program::compile_with_roots(&mut engine, out.graph, 1.0, &["tally".to_string()]).expect("compile");
    program.render_frame(&mut engine, 2).unwrap();
    // The same loop on the CPU: 2 frames × 3 substeps × (A, then 4 × (B, C)).
    let (mut a, mut b, mut turns) = (0.0f32, 0.0f32, 0.0f32);
    for _ in 0..2 * 3 {
        a += 1.0;
        for k in 0..4 {
            b = b * 2.0 + a;
            b -= 1.0;
            turns += k as f32;
        }
    }
    let cell = floats(&program.read_buffer(&engine, "cell").unwrap().unwrap().0);
    assert_eq!(cell[0], a);
    assert_eq!(cell[1], b, "the stages must alternate: A, then (B, C) four times, per substep");
    assert_eq!(cell[2], turns, "sw.iteration counts turns of the innermost repeat");
    assert!((cell[3] - 1.0 / 90.0).abs() < 1e-7, "sw.dt is a third of a frame: {}", cell[3]);
    assert!((cell[4] - 2.0).abs() < 1e-5, "params are evaluated at each substep's own time: {}", cell[4]);
    let hits = program.read_buffer(&engine, "hits").unwrap().unwrap().0;
    let hits: Vec<u32> = hits.chunks_exact(4).map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
    assert_eq!(hits, vec![500, 500, 500, 500], "1000 atomic adds per frame, two frames");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn checkpoints_make_going_back_cheap_and_change_nothing() {
    let (mut engine, mut program) = open("particles.ts", 0.25);
    program.keep_checkpoints(256 << 20);
    assert!(program.checkpoint_interval() > 0, "state: {} bytes", program.state_bytes());
    for f in 0..=60 {
        program.render_frame(&mut engine, f).unwrap();
    }
    let before = program.steps_run;
    program.render_frame(&mut engine, 41).unwrap();
    let replayed = program.steps_run - before;
    assert!(replayed <= program.checkpoint_interval() as u64, "going back 19 frames replayed {replayed} steps");
    let back = capture(&engine, &program, None).unwrap().display;
    let (mut engine2, mut program2) = open("particles.ts", 0.25);
    program2.render_frame(&mut engine2, 41).unwrap();
    assert!(back == capture(&engine2, &program2, None).unwrap().display, "a frame reached through a checkpoint must be identical");
}

#[test]
fn what_never_changes_runs_once_and_derived_data_follows_the_frame() {
    let (dir, path) = temp_script(
        "settled",
        r##"import { buffer, compute, derive, image, key, repeat, video, wgsl } from "scenewright";
export default video({ size: [64, 64], fps: 30, duration: 2 }, () => {
  // No clock, constant params: the same picture on every frame.
  const still = image(wgsl`
struct Params { k: f32 }
fn image(uv: vec2f, p: Params) -> vec4f { return vec4f(uv, p.k, 1.0); }`, { id: "still", params: { k: 0.25 } });
  // Not a simulation: a table worked out afresh for each frame from that frame's params.
  const table = buffer(4, { id: "table" });
  const fixed = buffer(4, { id: "fixed" });
  derive(() => {
    compute(`struct Params { v: f32 }
var<storage, read_write> table: array<f32>;
fn init(i: u32, t: f32, p: Params) { table[i] = p.v; }
fn step(i: u32, t: f32, p: Params) { table[i] += f32(sw.iteration) + 100.0 * f32(i); }`, { id: "fill", bind: { table }, params: { v: key([0, 0], [2, 60]) } });
    repeat(3, () => compute(`var<storage, read_write> table: array<f32>;
fn step(i: u32) { table[i] += 1.0; }`, { id: "bump", bind: { table } }));
  });
  derive(() => compute(`var<storage, read_write> fixed: array<f32>;
fn step(i: u32) { fixed[i] = f32(i) * 2.0; }`, { id: "once", bind: { fixed } }));
  return image(wgsl`
var still: texture_2d<f32>;
var<storage, read> table: array<f32>;
var<storage, read> fixed: array<f32>;
fn image(uv: vec2f, t: f32) -> vec4f { return vec4f(sample(still, uv).rg, table[1], fixed[3]); }`, { id: "out", bind: { still, table, fixed } });
});
"##,
    );
    let (mut engine, mut program) = open_path(&path, 1.0);
    for f in [0, 1, 2, 30, 7] {
        program.render_frame(&mut engine, f).unwrap();
        let px = capture(&engine, &program, None).unwrap().linear[0];
        // init: v(t) = 30 t = f; step: + 0 + 100 · 1; then three bumps.
        assert!((px[2] - (f as f32 + 103.0)).abs() < 1e-3, "frame {f}: the derived table holds {}", px[2]);
        assert_eq!(px[3], 6.0);
    }
    assert_eq!(program.runs_of("still"), Some(1), "a picture that cannot change is made once");
    assert_eq!(program.runs_of("once"), Some(1), "so is a table that cannot change");
    assert_eq!(program.runs_of("fill"), Some(5), "a derived table is redone for each frame asked for, and never replayed");
    assert_eq!(program.runs_of("out"), Some(5));
    assert_eq!(program.steps_run, 5, "seeking from frame 30 back to 7 replays nothing");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_splat_lands_where_the_camera_says_with_the_right_size_and_order() {
    // One round splat of radius σ = 0.1 m, 5 m from a 40° camera on a 400-pixel-high picture:
    // its screen radius is σ · focal / distance, and a nearer opaque splat hides a farther one.
    let (dir, path) = temp_script(
        "splat",
        r##"import { orbit, splatCloud, splats, video } from "scenewright/std";
export default video({ size: [400, 400], fps: 30, duration: 1 }, () => {
  const cloud = splatCloud([
    { at: [0, 1, 0], size: 0.1, color: [1, 1, 1], opacity: 1 },
    { at: [1, 1, -1], size: 0.2, color: [1, 0, 0], opacity: 1 },     // far: red
    { at: [1, 1, 1], size: 0.2, color: [0, 1, 0], opacity: 1 },      // near: green, in front of it
  ]);
  return splats(cloud, { id: "view", camera: orbit({ target: [0, 1, 0], distance: 5, azimuth: 0, elevation: 0, fov: 40 }) });
});
"##,
    );
    let (mut engine, mut program) = open_path(&path, 1.0);
    program.render_frame(&mut engine, 0).unwrap();
    let img = capture(&engine, &program, None).unwrap();
    let at = |x: usize, y: usize| img.linear[y * 400 + x];
    let focal = 400.0 / (2.0 * (20.0f64).to_radians().tan());
    let sigma = 0.1 * focal / 5.0;
    // Pixel centers are at half-integers: pixel 200 is half a pixel right of the middle.
    for off in [0.0f64, 6.0, 11.0, 18.0] {
        let d = off + 0.5;
        let want = (-0.5 * (d * d + 0.25) / (sigma * sigma + 0.3)).exp();
        let got = at(200 + off as usize, 200)[3] as f64;
        assert!((got - want).abs() < 0.01, "coverage {off} px from the center: {got:.4}, expected {want:.4}");
    }
    // The red splat is 6 m away and 1 m to the right; the green one 4 m away and 1 m to the right.
    let green_x = (200.0 + 1.0 * focal / 4.0) as usize;
    let c = at(green_x, 200);
    assert!(c[1] > 0.95 && c[0] < 0.02, "the nearer splat must cover the farther one: {c:?}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_look_around_puts_each_direction_in_its_place_and_lights_a_ball() {
    let head = r##"import { environment, image, key, orbit, shape, sphereMesh, splatCloud, splatPanorama, stage, video } from "scenewright/std";
const wall = (at: [number, number, number], color: [number, number, number]) => ({ at, size: 0.6, color, opacity: 1 });
// A coloured blob on each axis around the point (0, 1, 0).
const cloud = splatCloud([
  wall([4, 1, 0], [1, 0, 0]), wall([-4, 1, 0], [0, 1, 0]), wall([0, 5, 0], [0, 0, 1]),
  wall([0, -3, 0], [1, 1, 0]), wall([0, 1, 4], [0, 1, 1]), wall([0, 1, -4], [1, 0, 1]),
]);"##;
    let (dir, path) = temp_script(
        "pano",
        &format!("{head}\nexport default video({{ size: [64, 64], fps: 30, duration: 1 }}, () => splatPanorama(cloud, {{ id: \"pano\", at: [0, 1, 0], face: 64, boost: 1 }}));\n"),
    );
    let (mut engine, mut program) = open_path(&path, 1.0);
    program.render_frame(&mut engine, 0).unwrap();
    let img = capture(&engine, &program, Some("pano")).unwrap();
    assert_eq!((img.width, img.height), (256, 128));
    let at = |u: f64, v: f64| img.linear[(v * 128.0) as usize * 256 + (u * 256.0) as usize];
    let near = |c: [f32; 4], want: [f32; 3], what: &str| {
        assert!((0..3).all(|k| (c[k] - want[k]).abs() < 0.08), "{what}: the panorama shows {c:?}, expected {want:?}");
    };
    // Longitude across with +Z in the middle and +X a quarter turn to the right; up at the top.
    near(at(0.5, 0.5), [0.0, 1.0, 1.0], "+Z");
    near(at(0.75, 0.5), [1.0, 0.0, 0.0], "+X");
    near(at(0.25, 0.5), [0.0, 1.0, 0.0], "-X");
    near(at(0.002, 0.5), [1.0, 0.0, 1.0], "-Z");
    near(at(0.6, 0.002), [0.0, 0.0, 1.0], "up");
    near(at(0.3, 0.998), [1.0, 1.0, 0.0], "down");
    let _ = std::fs::remove_dir_all(&dir);

    // An even panorama of (0.2, 0.4, 0.8) on a matte ball of albedo 0.5: half of it comes back.
    for (render, tolerance) in [("pathtrace", 0.02), ("realtime", 0.12)] {
        let (dir, path) = temp_script(
            "panolight",
            &format!(
                r##"import {{ environment, image, key, orbit, shape, sphereMesh, stage, video }} from "scenewright/std";
export default video({{ size: [128, 128], fps: 30, duration: 1 }}, () => {{
  const even = image(`fn image(uv: vec2f) -> vec4f {{ return vec4f(0.2, 0.4, 0.8, 1.0); }}`, {{ size: [128, 64] }});
  return stage([shape(sphereMesh(1, 64), {{ id: "ball", color: key([0, [0.5, 0.5, 0.5]]), ior: 1, roughness: 1 }})], {{
    render: "{render}", environment: environment(even), denoise: false, tonemap: false, clamp: 0, ground: false, samples: 256, bounces: 8,
    camera: orbit({{ target: [0, 1, 0], distance: 6 }}),
  }});
}});
"##
            ),
        );
        let (mut engine, mut program) = open_path(&path, 1.0);
        program.render_frame(&mut engine, 0).unwrap();
        let img = capture(&engine, &program, None).unwrap();
        let mut sum = [0.0f64; 3];
        for y in 56..72 {
            for x in 56..72 {
                for k in 0..3 {
                    sum[k] += img.linear[y * 128 + x][k] as f64 / 256.0;
                }
            }
        }
        for (k, want) in [0.1, 0.2, 0.4].into_iter().enumerate() {
            assert!((sum[k] - want).abs() <= tolerance * want + 0.004, "{render}: channel {k} of the ball shows {:.4}, expected {want}", sum[k]);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[test]
fn objects_in_a_capture_are_hidden_by_it_and_shadow_its_floor() {
    let (dir, path) = temp_script(
        "insplats",
        r##"import { inSplats, orbit, sphere, splatCloud, video, type SplatRow } from "scenewright/std";
export default video({ size: [320, 180], fps: 30, duration: 1 }, () => {
  const rows: SplatRow[] = [];
  // A grey floor…
  for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) rows.push({ at: [(i - 29.5) * 0.1, 0, (j - 29.5) * 0.1], size: [0.08, 0.002, 0.08], color: [0.6, 0.6, 0.6] });
  // …and a red screen standing between the camera and the left half of the ball.
  for (let i = 0; i < 10; i++) for (let j = 0; j < 14; j++) rows.push({ at: [-0.8 + i * 0.075, 0.1 + j * 0.075, 2], size: [0.06, 0.06, 0.002], color: [1, 0, 0] });
  // …under a bright ceiling: where the light comes from.
  rows.push({ at: [0, 6, 0], size: [8, 0.01, 8], color: [0.85, 0.85, 0.85] });
  const ball = sphere({ id: "ball", radius: 0.5, color: [0.9, 0.9, 0.9], material: "matte" });
  return inSplats(splatCloud(rows), [ball], {
    id: "shot", render: "pathtrace", samples: 64, tonemap: false,
    camera: orbit({ target: [0, 0.5, 0], distance: 6, azimuth: 0, elevation: 10, fov: 40 }),
  });
});
"##,
    );
    let (mut engine, mut program) = open_path(&path, 1.0);
    program.render_frame(&mut engine, 0).unwrap();
    let shot = capture(&engine, &program, None).unwrap();
    let plain = capture(&engine, &program, Some("shot.splats")).unwrap();
    let px = |img: &scenewright::perceive::Capture, x: usize, y: usize| img.linear[y * 320 + x];
    // Left half of the ball: the screen is in front of it.
    let hidden = px(&shot, 147, 90);
    assert!(hidden[0] > 0.8 && hidden[1] < 0.15, "the screen must hide the ball behind it: {hidden:?}");
    // Right half: the ball, lit only by the capture — white from the ceiling, grey from the floor,
    // and a red cast from the screen it faces. (With no capture it would be black.)
    let seen = px(&shot, 170, 92);
    assert!(seen[1] > 0.1 && seen[0] > seen[1] * 1.05 && seen[0] < 1.5, "the visible half of the ball: {seen:?}");
    // The floor beside the ball's foot is darker than the same floor without the ball; far away it is unchanged.
    let (near_with, near_without) = (px(&shot, 176, 113), px(&plain, 176, 113));
    assert!(near_with[1] < near_without[1] * 0.9, "the ball must shadow the floor: {} with, {} without", near_with[1], near_without[1]);
    let (far_with, far_without) = (px(&shot, 270, 113), px(&plain, 270, 113));
    assert!((far_with[1] / far_without[1] - 1.0).abs() < 0.03, "far from the ball the floor is untouched: {} with, {} without", far_with[1], far_without[1]);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_network_in_a_kernel_computes_what_the_same_network_computes_on_the_cpu() {
    // Layers 2 → (Fourier features, 14) → 9 tanh → 6 sin → 3 sigmoid, with made-up weights.
    // Widths that are not multiples of four exercise the padding.
    let (freq, widths, acts) = (3usize, [14usize, 9, 6, 3], ["tanh", "sin", "sigmoid"]);
    let mut seed = 12345u32;
    let mut next = || {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        (seed >> 8) as f32 / 8388608.0 - 1.0
    };
    let count: usize = (0..3).map(|k| widths[k] * widths[k + 1] + widths[k + 1]).sum();
    let weights: Vec<f32> = (0..count).map(|_| next() * 0.8).collect();
    let (dir, path) = temp_script(
        "network",
        r##"import { image, loadNetwork, neuralFilter, neuralImage, video } from "scenewright/std";
export default video({ size: [16, 16], fps: 30, duration: 1 }, () => {
  const field = neuralImage(loadNetwork("./net.json"), { id: "field", linear: true });
  // A filter whose one layer averages the 3×3 neighbourhood: a box blur, as a network.
  const ramp = image(`fn image(uv: vec2f) -> vec4f { return vec4f(uv.x, uv.y * uv.y, 1.0 - uv.x, 1.0); }`, { id: "ramp" });
  neuralFilter(loadNetwork("./blur.json"), ramp, { id: "blurred", radius: 1 });
  return field;
});
"##,
    );
    let bytes = |v: &[f32]| v.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<u8>>();
    std::fs::write(dir.join("net.f32"), bytes(&weights)).unwrap();
    std::fs::write(
        dir.join("net.json"),
        r#"{ "inputs": 2, "encoding": { "frequencies": 3 }, "weights": "net.f32",
  "layers": [{ "units": 9, "activation": "tanh" }, { "units": 6, "activation": "sin" }, { "units": 3, "activation": "sigmoid" }] }"#,
    )
    .unwrap();
    // 27 inputs (3 × 3 pixels × RGB) → 3 outputs: each output averages its own channel.
    let mut blur = vec![0.0f32; 27 * 3 + 3];
    for o in 0..3 {
        for tap in 0..9 {
            blur[o * 27 + tap * 3 + o] = 1.0 / 9.0;
        }
    }
    std::fs::write(dir.join("blur.f32"), bytes(&blur)).unwrap();
    std::fs::write(dir.join("blur.json"), r#"{ "inputs": 27, "weights": "blur.f32", "layers": [{ "units": 3, "activation": "linear" }] }"#).unwrap();

    let mut engine = Engine::new().expect("gpu");
    let out = run_script(&path, &mut engine.fonts).expect("script");
    let mut program = Program::compile_with_roots(&mut engine, out.graph, 1.0, &["blurred".to_string()]).expect("compile");
    program.render_frame(&mut engine, 0).unwrap();
    let field = capture(&engine, &program, Some("field")).unwrap();
    let forward = |x: f32, y: f32| -> Vec<f32> {
        let mut a = Vec::new();
        for v in [x, y] {
            a.push(v);
            let mut f = std::f32::consts::PI;
            for _ in 0..freq {
                a.push((f * v).sin());
                a.push((f * v).cos());
                f *= 2.0;
            }
        }
        let mut at = 0;
        for k in 0..3 {
            let (nin, nout) = (widths[k], widths[k + 1]);
            let b: Vec<f32> = (0..nout)
                .map(|o| {
                    let s = weights[at + nin * nout + o] + (0..nin).map(|i| weights[at + o * nin + i] * a[i]).sum::<f32>();
                    match acts[k] {
                        "tanh" => s.tanh(),
                        "sin" => s.sin(),
                        _ => 1.0 / (1.0 + (-s).exp()),
                    }
                })
                .collect();
            at += nin * nout + nout;
            a = b;
        }
        a
    };
    let mut worst = 0.0f32;
    for y in 0..16 {
        for x in 0..16 {
            let want = forward((x as f32 + 0.5) / 16.0, (y as f32 + 0.5) / 16.0);
            let got = field.linear[y * 16 + x];
            for c in 0..3 {
                worst = worst.max((got[c] - want[c]).abs());
            }
        }
    }
    assert!(worst < 1e-3, "the network on the GPU differs from the CPU by up to {worst}");

    let (ramp, blurred) = (capture(&engine, &program, Some("ramp")).unwrap(), capture(&engine, &program, Some("blurred")).unwrap());
    for (x, y) in [(5usize, 5usize), (9, 12), (1, 14)] {
        for c in 0..3 {
            let mean: f32 = (0..9).map(|k| ramp.linear[(y + k / 3 - 1) * 16 + x + k % 3 - 1][c]).sum::<f32>() / 9.0;
            assert!((blurred.linear[y * 16 + x][c] - mean).abs() < 2e-3, "blur at ({x}, {y}) channel {c}: {} vs {mean}", blurred.linear[y * 16 + x][c]);
        }
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_generated_picture_is_made_once_and_reused() {
    let (dir, path) = temp_script(
        "generated",
        r##"import { generatedPicture, video } from "scenewright/std";
export default video({ size: [32, 32], fps: 30, duration: 1 }, () => generatedPicture("swatch", { color: "0x3366cc", note: "a blue swatch" }));
"##,
    );
    // The provider paints a flat picture with ffmpeg and notes that it ran.
    std::fs::write(
        dir.join("scenewright.json"),
        r#"{ "providers": { "swatch": { "command": ["sh", "-c", "ffmpeg -loglevel error -y -f lavfi -i color=c=0x3366cc:s=32x32 -frames:v 1 \"$2\" && echo ran >> runs.txt", "swatch"], "extension": "png" } } }"#,
    )
    .unwrap();
    for _ in 0..2 {
        let (mut engine, mut program) = open_path(&path, 1.0);
        program.render_frame(&mut engine, 0).unwrap();
        let px = capture(&engine, &program, None).unwrap().display;
        assert!((px[0] as i32 - 0x33).abs() <= 3 && (px[1] as i32 - 0x66).abs() <= 3 && (px[2] as i32 - 0xcc).abs() <= 3, "the swatch shows {:?}", &px[..3]);
    }
    assert_eq!(std::fs::read_to_string(dir.join("runs.txt")).unwrap().lines().count(), 1, "the second run must reuse the stored picture");
    let _ = std::fs::remove_dir_all(&dir);
}

// ------------------------------------------------------------------ milestone 6

#[test]
fn an_override_layer_changes_what_the_script_made_without_touching_the_script() {
    let source = r##"import { box, image, key, orbit, over, rect, solid, stage, text, vector, video, wgsl, rgb } from "scenewright/std";
export default video({ size: [640, 360], fps: 30, duration: 2 }, () => {
  const title = text("Original", { id: "title", at: [40, 40], size: 48, color: "#ffffff" });
  const bar = rect({ id: "bar", at: [40, 300], size: [200, 20], color: "#00ff00" });
  const tint = image(wgsl`struct Params { level: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f { return vec4f(p.level, 0.0, 0.0, 1.0); }`, { id: "tint", params: { level: 0.25 } });
  const shot = stage([box({ id: "crate", size: 1, color: "#888888" })], { id: "shot", camera: orbit({ azimuth: 10, distance: 6 }) });
  return over(over(tint, shot), vector([title, bar], { id: "labels" }));
});
"##;
    let (dir, path) = temp_script("overrides", source);
    std::fs::write(
        dir.join("film.overrides.json"),
        r##"{ "version": 1, "overrides": {
  "title": { "at": [300, 200], "text": "Changed", "color": "#ff0000" },
  "tint": { "params": { "level": 0.75 } },
  "crate": { "offset": [0, 2, 0] },
  "shot": { "camera": { "azimuth": 80 } },
  "ghost": { "at": [1, 2] }
} }"##,
    )
    .unwrap();
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(&path, &mut engine.fonts).expect("script");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), source, "the script itself is never rewritten");
    assert_eq!(out.overrides_applied, 4);
    assert_eq!(out.graph.overrides_unused, vec!["ghost".to_string()], "an entry that matches nothing is reported");
    let ids: Vec<&str> = out.graph.editable.iter().map(|e| e.id.as_str()).collect();
    for id in ["title", "bar", "tint", "crate", "shot"] {
        assert!(ids.contains(&id), "{id} should be listed as editable: {ids:?}");
    }
    let title = out.graph.editable.iter().find(|e| e.id == "title").unwrap();
    assert_eq!(title.values["text"], "Original", "the listing keeps what the script itself said");
    assert!(title.stack.first().map(|s| s.line == 3).unwrap_or(false), "and where it was made: {:?}", title.stack);

    let mut program = Program::compile(&mut engine, out.graph, 1.0).expect("compile");
    program.render_frame(&mut engine, 0).unwrap();
    // The text moved, changed and turned red; the bar did not move.
    let items = program.vector_states("labels", 0);
    let t = items.iter().find(|s| s.id.as_deref() == Some("title")).unwrap();
    assert_eq!(t.text.as_deref(), Some("Changed"));
    assert!((t.bounds[0] - 300.0).abs() < 4.0 && (t.bounds[1] - 200.0).abs() < 12.0, "title box {:?}", t.bounds);
    assert!(t.color[0] > 0.99 && t.color[1] < 0.01);
    let b = items.iter().find(|s| s.id.as_deref() == Some("bar")).unwrap();
    assert!((b.bounds[0] - 40.0).abs() < 1.0);
    // The kernel's parameter, the object's place and the camera changed too.
    let tint = capture(&engine, &program, Some("tint")).unwrap().linear[0];
    assert!((tint[0] - 0.75).abs() < 1e-3, "tint level {}", tint[0]);
    let stages = scenewright::stage3d::stage_states(&program, 0);
    assert!((stages[0].azimuth - 80.0).abs() < 1e-6, "camera azimuth {}", stages[0].azimuth);
    assert!((stages[0].objects[0].center[1] - 2.5).abs() < 1e-6, "the crate's center is at y = {}", stages[0].objects[0].center[1]);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_package_is_imported_by_name_from_a_folder_below_it() {
    let dir = std::env::temp_dir().join(format!("sw-test-{}-package", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(dir.join("packages/tinted")).unwrap();
    std::fs::create_dir_all(dir.join("films/deep")).unwrap();
    std::fs::write(dir.join("packages/tinted/sw-package.json"), r#"{ "name": "tinted", "version": "1.0.0", "main": "main.ts" }"#).unwrap();
    std::fs::write(dir.join("packages/tinted/shade.ts"), "export const SHADE = 0.5;\n").unwrap();
    std::fs::write(
        dir.join("packages/tinted/main.ts"),
        r##"import { image } from "scenewright/std";
import { SHADE } from "./shade.ts";
/** A flat picture of one brightness. */
export function tinted(level: number) { return image(`fn image(uv: vec2f) -> vec4f { return vec4f(${level * SHADE}, 0.0, 0.0, 1.0); }`); }
"##,
    )
    .unwrap();
    let path = dir.join("films/deep/film.ts");
    std::fs::write(&path, "import { video } from \"scenewright/std\";\nimport { tinted } from \"tinted\";\nexport default video({ size: [16, 16], fps: 30, duration: 1 }, () => tinted(0.5));\n").unwrap();
    let (mut engine, mut program) = open_path(&path, 1.0);
    program.render_frame(&mut engine, 0).unwrap();
    assert!((capture(&engine, &program, None).unwrap().linear[0][0] - 0.25).abs() < 1e-3);
    // A name that is not a package says what is available.
    std::fs::write(&path, "import { video } from \"scenewright/std\";\nimport { tinted } from \"tintd\";\nexport default video({ size: [16, 16], fps: 30, duration: 1 }, () => tinted(0.5));\n").unwrap();
    let mut engine = Engine::new().unwrap();
    let err = run_script(&path, &mut engine.fonts).err().expect("an unknown package must fail").to_string();
    assert!(err.contains("tinted"), "the message should name the package that exists: {err}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn an_element_is_placed_many_times_and_held_to_its_promise() {
    let dir = std::env::temp_dir().join(format!("sw-test-{}-element", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(dir.join("elements")).unwrap();
    // A stool: a seat with a surface() shader of its own (red stripes), on a plain grey leg.
    std::fs::write(
        dir.join("elements/stool.ts"),
        r##"import { box, element, wgsl } from "scenewright/std";
export default element({ name: "stool", size: [0.4, 0.5, 0.4], about: "a stool" }, (o: { tall?: number }) => [
  box({ size: [0.1, 0.45 * (o.tall ?? 1), 0.1], position: [0, 0.225 * (o.tall ?? 1), 0], color: [0.5, 0.5, 0.5] }),
  box({ size: [0.4, 0.05, 0.4], position: [0, 0.45 * (o.tall ?? 1) + 0.025, 0], color: [0.5, 0.5, 0.5],
    shader: wgsl`fn surface(pt: SurfacePoint, base: Surface) -> Surface { var s = base; s.color = vec3f(1.0, 0.0, 0.0); return s; }` }),
]);
"##,
    )
    .unwrap();
    let film = dir.join("film.ts");
    std::fs::write(
        &film,
        r##"import { orbit, stage, video } from "scenewright/std";
import stool from "./elements/stool.ts";
export default video({ size: [320, 180], fps: 30, duration: 1 }, () =>
  stage([stool({ on: [-0.5, 0] }), stool({ id: "tall-one", on: [0.5, 0], tall: 2 })], { id: "room", tonemap: false, camera: orbit({ azimuth: 0, elevation: 90, distance: 3, target: [0, 0.4, 0] }) }));
"##,
    )
    .unwrap();
    let mut engine = Engine::new().unwrap();
    let out = run_script(&film, &mut engine.fonts).expect("two copies of one element must not collide");
    let els = &out.graph.elements;
    assert_eq!(els.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["stool1", "tall-one"]);
    assert!(els[0].issues.is_empty(), "the first copy keeps its promise: {:?}", els[0].issues);
    // The tall copy is 0.95 m high, against a declared 0.5 m: reported, in words.
    assert_eq!(els[1].issues.len(), 1, "{:?}", els[1].issues);
    assert!(els[1].issues[0].contains("height (y) is 95.0 cm, but it declares 50.0 cm"), "{}", els[1].issues[0]);
    assert!(els[1].defined.first().map(|s| s.file.ends_with("stool.ts")).unwrap_or(false), "{:?}", els[1].defined);
    // The seat keeps its own shader inside the copy: seen from straight above, the middle of each stool is red.
    let mut program = Program::compile(&mut engine, out.graph, 1.0).unwrap();
    program.render_frame(&mut engine, 0).unwrap();
    let stages = scenewright::stage3d::stage_states(&program, 0);
    let img = capture(&engine, &program, None).unwrap();
    for o in &stages[0].objects {
        let s = o.screen.unwrap();
        let (x, y) = ((s[0] + s[2]) / 2.0 * 320.0 / 320.0, (s[1] + s[3]) / 2.0);
        let px = img.linear[(y as usize) * 320 + x as usize];
        assert!(px[0] > 0.2 && px[1] < 0.05 * px[0].max(0.01) + 0.02, "{}: the seat should be red from its own shader, got {px:?}", o.id);
    }

    // Built in centimeters, floating and off-center: three issues, each saying what is wrong.
    std::fs::write(
        dir.join("elements/bad.ts"),
        r##"import { box, element } from "scenewright/std";
export default element({ name: "crate", size: [0.5, 0.5, 0.5] }, () => box({ size: [50, 50, 50], position: [30, 40, 0] }));
"##,
    )
    .unwrap();
    let out = run_script(&dir.join("elements/bad.ts"), &mut engine.fonts).expect("an element's file runs as its turntable");
    let issues = &out.graph.elements[0].issues;
    assert!(issues.iter().any(|i| i.contains("centimeters")), "{issues:?}");
    assert!(issues.iter().any(|i| i.contains("lowest point")), "{issues:?}");
    assert!(issues.iter().any(|i| i.contains("centered")), "{issues:?}");
    assert_eq!(out.graph.duration, 4.0, "the turntable film");

    // A file that makes a whole film cannot be imported into another.
    std::fs::write(dir.join("other.ts"), "import { image, video } from \"scenewright/std\";\nexport default video({ size: [16, 16], duration: 1 }, () => image(`fn image(uv: vec2f) -> vec4f { return vec4f(1.0); }`));\n").unwrap();
    std::fs::write(&film, "import { image, video } from \"scenewright/std\";\nimport other from \"./other.ts\";\nconst parts = [other];\nexport default video({ size: [16, 16], duration: 1 }, () => image(`fn image(uv: vec2f) -> vec4f { return vec4f(0.0); }`));\n").unwrap();
    let err = run_script(&film, &mut engine.fonts).err().expect("must fail").to_string();
    assert!(err.contains("video() was already called") && err.contains("element("), "{err}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn one_kernel_can_write_several_layers() {
    // Two layers from one run of the kernel, averaged over samples; a second node reads the
    // second layer by name. A wrong layer name is a diagnostic, not a crash.
    let (dir, path) = temp_script(
        "layers",
        r#"import { image, layerOf, video, wgsl } from "scenewright";
export default video({ size: [64, 32], fps: 10, duration: 1 }, () => {
  const both = image(wgsl`
struct Out { first: vec4f, second: vec4f }
fn image(uv: vec2f) -> Out { return Out(vec4f(0.25, 0.0, 0.0, 1.0), vec4f(0.0, f32(sw.sample % 2u), 0.0, 1.0)); }`, { id: "both", samples: 4 });
  return image(wgsl`
var a: texture_2d<f32>;
var b: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f { return vec4f(texel(a, vec2i(0)).r, texel(b, vec2i(0)).g, 0.0, 1.0); }`, { id: "out", bind: { a: both, b: layerOf(both, "second") } });
});
"#,
    );
    let (mut engine, mut program) = open_path(&path, 1.0);
    program.render_frame(&mut engine, 0).unwrap();
    let c = capture(&engine, &program, Some("out")).unwrap();
    let px = c.linear[0];
    assert!((px[0] - 0.25).abs() < 0.01 && (px[1] - 0.5).abs() < 0.01, "layers read back as {px:?}: want 0.25 from the first and the average 0.5 of the second");

    std::fs::write(&path, std::fs::read_to_string(&path).unwrap().replace("layerOf(both, \"second\")", "layerOf(both, \"secnd\")")).unwrap();
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(&path, &mut engine.fonts).expect("script");
    let err = Program::compile(&mut engine, out.graph, 1.0).err().expect("a wrong layer name must not compile");
    let text = format!("{err:#}") + &err.downcast_ref::<Failure>().map(|f| format!("{f:?}")).unwrap_or_default();
    assert!(text.contains("no layer `secnd`") && text.contains("second"), "unhelpful error: {text}");
    let _ = std::fs::remove_dir_all(dir);
}


#[test]
fn a_race_keeps_cars_apart_and_cuts_are_known() {
    // Six cars in two lanes, closing on each other, one directed to pass and one to bump: the
    // motion checks must find no car passing through another, and the edit's cuts must reach
    // the engine so a cut is not mistaken for a camera move.
    let (dir, path) = temp_script(
        "race",
        r##"import { box, bump, cameras, chase, oval, pass, race, stage, trackSurface, video, type Rig } from "scenewright/std";
export default video({ size: [320, 180], fps: 30, duration: 10 }, () => {
  const track = oval({ straight: 120, radius: 40, width: 14, banking: 10 });
  const rig = (): Rig => ({ body: box({ size: [1.9, 0.9, 4.6], radius: 0.05, color: "#c33" }), wheelbase: 2.7, wheelTrack: 1.6, wheelRadius: 0.33, rideHeight: 0.2 });
  const cars = [0, 1, 2, 3, 4, 5].map((k) => ({ id: `car-${k}`, rig: rig(), start: { s: 60 - Math.floor(k / 2) * 8, lane: k % 2 ? -2.5 : 2.5 }, pace: 40 + (k % 3) }));
  const r = race(track, cars, [pass("car-2", "car-0", { at: 2 }), bump("car-3", "car-1", { at: 5 })]);
  const edit = cameras([[0, chase(r, "car-0")], [4, chase(r, "car-3", { behind: 8 })]]);
  return stage([trackSurface(track), ...r.objects], { id: "s", camera: { ...edit, fov: 40 } });
});
"##,
    );
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(&path, &mut engine.fonts).expect("script");
    let g = &out.graph;
    assert_eq!(g.actors.len(), 6, "every car is an actor");
    assert_eq!(g.stages[0].camera.cuts, vec![4.0], "the cut reaches the engine");
    let (found, _) = scenewright::stage3d::motion_findings(g);
    let text: String = found.iter().map(|d| d.to_string()).collect();
    assert!(!text.contains("pass through each other"), "cars must not overlap:\n{text}");
    assert!(!text.contains("without a declared cut"), "the declared cut is not a jump:\n{text}");
    // The race is one race: the order just before and at the cut is the same.
    let before: Vec<String> = scenewright::stage3d::race_order(g, 4.0 - 1.0 / 30.0).into_iter().map(|r| r.id).collect();
    let after: Vec<String> = scenewright::stage3d::race_order(g, 4.0).into_iter().map(|r| r.id).collect();
    assert_eq!(before, after);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn rolling_readout_times_the_image_and_live_rows_together() {
    let (dir, path) = temp_script(
        "rolling-readout",
        r#"import { buffer, image, key, video, wgsl } from "scenewright";
export default video({ size: [32, 32], fps: 20, duration: 1 }, () => {
  const v = key([0, 0], [1, 20]);
  const rows = buffer(1, { live: [{ x: v }] });
  return image(wgsl`
struct Row { x: f32 }
var<storage, read> data: array<Row>;
struct Params { x: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    return vec4f(t * 20.0, p.x, data[0].x, 1.0);
}`, { params: { x: v }, bind: { data: rows }, samples: 4, shutter: 0.25, rollingReadout: 0.5, readoutBands: 4 });
});"#,
    );
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(&path, &mut engine.fonts).expect("script");
    let mut program = Program::compile(&mut engine, out.graph, 1.0).expect("compile");
    program.render_frame(&mut engine, 0).unwrap();
    let image = capture(&engine, &program, None).unwrap();
    for y in 0..32 {
        let expected = 0.125 + (y / 8) as f32 * 0.125 + 0.0625;
        for &v in &image.linear[y * 32][..3] {
            assert!((v - expected).abs() < 1e-4, "row {y} should be {expected}, got {v}");
        }
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn shutter_resamples_pure_groups_and_restores_geometry_after_random_seeks() {
    let (dir, path) = temp_script(
        "shutter-derive",
        r##"import { buffer, compute, derive, image, key, video, wgsl } from "scenewright";
export default video({ size: [16,16], fps: 24, duration: 1 }, () => {
  const control = buffer(1, { live: [{ v: key([0, 0], [1, 24]) }] });
  const pos = buffer(1), packed = buffer(1), fixed = buffer(1);
  derive(() => compute(`struct Row { v: f32 }
var<storage,read> control: array<Row>;
var<storage,read_write> pos: array<vec4f>;
fn step(i: u32, t: f32) { pos[i] = vec4f(control[i].v, t * 24.0, 0.0, 1.0); }`,
    { bind: { pos, control } }), { shutter: true });
  derive(() => compute(`var<storage,read> pos: array<vec4f>;
var<storage,read_write> packed: array<vec4f>;
fn step(i: u32) { packed[i] = pos[i] * 2.0; }`,
    { bind: { pos, packed } }), { shutter: true });
  derive(() => compute(`var<storage,read_write> fixed: array<f32>;
fn step(i: u32, t: f32) { fixed[i] = t * 24.0; }`, { bind: { fixed } }));
  image(wgsl`
var<storage,read> packed: array<vec4f>;
var<storage,read> fixed: array<f32>;
fn image(uv: vec2f) -> vec4f { return vec4f(packed[0].xy, fixed[0], 1.0); }`,
    { id: "exposed", bind: { packed, fixed }, samples: 8, shutter: 1 });
  return image(wgsl`
var<storage,read> packed: array<vec4f>;
fn image(uv: vec2f) -> vec4f { return packed[0]; }`,
    { id: "restored", bind: { packed } });
});"##,
    );
    let mut engine = Engine::new().unwrap();
    let graph = run_script(&path, &mut engine.fonts).unwrap().graph;
    let mut program = Program::compile_with_roots(&mut engine, graph, 1.0, &["exposed".into()]).unwrap();
    for frame in [0, 7, 1] {
        program.render_frame(&mut engine, frame).unwrap();
        let exposed = capture(&engine, &program, Some("exposed")).unwrap().linear[0];
        let restored = capture(&engine, &program, Some("restored")).unwrap().linear[0];
        let f = frame as f32;
        for k in 0..2 {
            assert!((exposed[k] - (2.0 * f + 1.0)).abs() < 0.02, "frame {frame} exposure {exposed:?}");
            assert!((restored[k] - 2.0 * f).abs() < 0.02, "frame {frame} nominal {restored:?}");
        }
        assert!((exposed[2] - f).abs() < 0.02, "frame {frame} opt-out {exposed:?}");
    }
    let _ = std::fs::remove_dir_all(dir);
}
