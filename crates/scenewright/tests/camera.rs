//! Camera rig, shutter and optics tests. No GPU required.
use scenewright::graph::Signal;
use scenewright::scene::{
    eval::{pose, resolve, world_at, Affine},
    lower::{lower, View},
    ops::apply,
    Scene,
};
use serde_json::{json, Value};

fn build(ops: Value) -> Scene {
    apply(&Scene::default(), ops.as_array().unwrap()).unwrap().scene
}
fn at(v: &Value, t: f64) -> Vec<f64> {
    serde_json::from_value::<Signal>(v.clone()).unwrap().eval(t)
}
fn close(a: f64, b: f64) {
    assert!((a - b).abs() < 2e-5, "{a} differs from {b}");
}

#[test]
fn physical_lens_crops_gate_resolves_zoom_and_exposure() {
    let scene = build(json!([
        {"op":"render","fps":24,"duration":1,"size":[1600,900],"exposure":0.5,"shutter":0.9},
        {"op":"camera","name":"lens","position":[0,1,5],"lookAt":[0,1,0],"sensorMm":[36,24],"focalLengthMm":{"keys":[[0,50],[1,100]]},
          "shutterSeconds":0.015625,"aperture":4,"apertureBlades":7,"iso":200,"focus":{"keys":[[0,2],[1,5]]}}
    ]));
    let out = lower(&scene, &View::default()).unwrap();
    let cam = &out["camera"];
    close(out["shutter"].as_f64().unwrap(), 24. / 64.);
    close(out["exposure"].as_f64().unwrap(), 1.);
    close(cam["sensorHeightMm"].as_f64().unwrap(), 20.25);
    assert_eq!(cam["apertureBlades"], 7);
    close(at(&cam["fov"], 0.5)[0], 2. * (20.25_f64 / 150.).atan().to_degrees());
    close(at(&cam["focus"], 0.5)[0], 3.5);
    // A portrait crop is limited by sensor height.
    let r = resolve(&scene).unwrap();
    close(
        pose(&scene, &r, scene.cameras.get("lens"), 0.5).fov,
        2. * (24_f64 / 100.).atan().to_degrees(),
    );
}

#[test]
fn rig_tracks_multiple_descendants_and_keeps_the_eye_on_its_rail() {
    let scene = build(json!([
        {"op":"render","duration":2},
        {"op":"add","path":"group/a","position":{"keys":[[0,[-5,1,0]],[2,[1,1,0]]]},"shape":{"kind":"sphere","radius":0.5}},
        {"op":"add","path":"b","position":[5,1,0],"shape":{"kind":"sphere","radius":0.5}},
        {"op":"camera","name":"pan","position":[0,2,10],"lookAt":["group","b"],"targetOffset":[0,0.25,0],"focus":"group/a",
          "travel":{"keys":[[0,[0,0,0]],[2,[1,0,0]]]}}
    ]));
    let out = lower(&scene, &View::default()).unwrap();
    let c = &out["camera"];
    for t in [0.0, 1.0, 2.0] {
        let a = at(&c["azimuth"], t)[0].to_radians();
        let e = at(&c["elevation"], t)[0].to_radians();
        let d = at(&c["distance"], t)[0];
        let p = at(&c["target"], t);
        close(p[0], 1.5 * t);
        close(p[1], 1.25);
        close(p[0] + a.sin() * e.cos() * d, 0.5 * t);
        close(p[1] + e.sin() * d, 2.);
        close(p[2] + a.cos() * e.cos() * d, 10.);
        close(at(&c["focus"], t)[0], -5. + 3. * t);
    }
}

#[test]
fn damping_tracks_a_keyed_point_and_rest_export_freezes_it() {
    let scene = build(json!([
        {"op":"render","duration":2},
        {"op":"camera","name":"orbit","target":{"keys":[[0,[1,0,0]],[2,[11,0,0]]]},"distance":15,"damping":0.3}
    ]));
    let out = lower(&scene, &View::default()).unwrap();
    let p = at(&out["camera"]["target"], 1.);
    assert!(p[0] > 1. && p[0] < 6.);
    let rest = lower(
        &scene,
        &View {
            rest: true,
            ..View::default()
        },
    )
    .unwrap();
    assert_eq!(rest["camera"]["target"], json!([1.0, 0.0, 0.0]));
}

#[test]
fn complete_turns_survive_lowering_for_parent_and_child() {
    let scene = build(json!([
        {"op":"render","engine":"pathtrace","duration":1,"fps":10,"motionSubsteps":8,"shutter":1},
        {"op":"add","path":"rotor","position":[0,2,0],"shape":{"kind":"sphere","radius":0.1},
         "rotation":{"keys":[[0,[0,0,0]],[1,[3600,0,0]]]}},
        {"op":"add","path":"rotor/rim","position":[0,0,0],"rotation":[0,0,90],"shape":{"kind":"cylinder","height":0.25,"radius":0.45}}
    ]));
    let out = lower(&scene, &View::default()).unwrap();
    let root = &out["objects"][0]["motion"];
    let child = &out["objects"][1]["motion"];
    close(at(&root["rotate"], 0.0123)[0], 44.28);
    assert_eq!(child["rotate"]["rate"], 80.);
    let r = resolve(&scene).unwrap();
    for i in 0..160 {
        let t = i as f64 / 160.;
        let angles = at(&child["rotate"], t).try_into().unwrap();
        let got = Affine::trs([0.; 3], angles, [1.; 3]);
        let expected = world_at(&scene, &r, "rotor/rim", t);
        for row in 0..3 {
            for col in 0..3 {
                close(got.m[row][col], expected.m[row][col]);
            }
        }
    }
}

#[test]
fn malformed_lenses_and_incompatible_camera_controls_fail_atomically() {
    for op in [
        json!({"op":"camera","name":"x","sensorMm":[1,0]}),
        json!({"op":"camera","name":"x","fov":30,"focalLengthMm":50}),
        json!({"op":"camera","name":"x","iso":100}),
        json!({"op":"camera","name":"x","focalLengthMm":{"keys":[[0,10],[1,0]]}}),
        json!({"op":"camera","name":"x","target":{"keys":[[0,2],[1,3]]}}),
        json!({"op":"camera","name":"x","travel":[1,0,0]}),
        json!({"op":"camera","name":"x","apertureBlades":2}),
        json!({"op":"camera","name":"x","shutterSeconds":0.1}),
        json!({"op":"render","motionSubsteps":0}),
        json!({"op":"camera","name":"x","rollingReadoutSeconds":0.05}),
        json!({"op":"camera","name":"x","readoutBands":1}),
        json!({"op":"render","lens":{"balance":[1,1,-1]}}),
    ] {
        assert!(apply(&Scene::default(), &[op.clone()]).is_err(), "{op}");
    }
}

#[test]
fn replacing_fov_and_renaming_the_focus_path_preserve_camera_validity() {
    let scene = build(json!([
        {"op":"add","path":"subject","shape":{"kind":"sphere","radius":0.2}},
        {"op":"camera","name":"main","target":"subject","focus":"subject","fov":60},
        {"op":"camera","name":"main","focalLengthMm":35},
        {"op":"move","path":"subject","to":"renamed"}
    ]));
    let cam = &scene.cameras["main"];
    assert!(cam.fov.is_none());
    assert_eq!(serde_json::to_value(&cam.focus).unwrap(), json!("renamed"));
    let next = apply(&scene, &[json!({"op":"remove","path":"renamed"})]).unwrap();
    assert!(next.scene.cameras["main"].focus.is_none());
}

#[test]
fn embedded_scene_uses_the_films_clock_and_diagnostic_sample() {
    use scenewright::{graph::NodeKind, script::run_script, vector::Fonts};
    let scene = build(json!([
        {"op":"render","engine":"pathtrace","fps":24,"duration":1,"samples":8},
        {"op":"add","path":"subject","position":{"keys":[[0,[0,0,0]],[1,[1,0,0]]]},"shape":{"kind":"sphere","radius":0.2}},
        {"op":"camera","name":"main","shutterSeconds":0.01,"rollingReadoutSeconds":0.005,"target":"subject","distance":3}
    ]));
    let dir = std::env::temp_dir().join(format!("sw-camera-clock-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let source = dir.join("rig.scene.json");
    scene.save(&source).unwrap();
    let film = dir.join("embed.ts");
    std::fs::write(
        &film,
        r#"import { video } from "scenewright";
import { world } from "scenewright/world";
export default video({size:[320,180], fps:60, duration:1}, () => world("./rig.scene.json"));"#,
    )
    .unwrap();
    let graph = run_script(&film, &mut Fonts::new()).unwrap().graph;
    let exposure = graph.nodes.iter().find_map(|node| match &node.kind {
        NodeKind::Image(im) if im.shutter > 0.0 => Some(im),
        _ => None,
    }).unwrap();
    close(exposure.shutter, 0.6);
    close(exposure.rolling_readout, 0.3);
    assert!(matches!(&graph.stages[0].camera.target, Signal::Sampled { rate, .. } if *rate == 240.0));
    let too_fast = View { fps: Some(120.0), ..View::default() };
    assert!(lower(&scene, &too_fast).unwrap_err().0.contains("shutterSeconds"));

    let diagnostic = dir.join("inspect.ts");
    std::fs::write(
        &diagnostic,
        r#"import { sceneFilm } from "scenewright/world";
export default sceneFilm("./rig.scene.json", {pass:"properties"});"#,
    )
    .unwrap();
    let graph = run_script(&diagnostic, &mut Fonts::new()).unwrap().graph;
    let draw = graph.nodes.iter().find(|n| n.id == "scene.color").unwrap();
    assert!(matches!(&draw.kind, NodeKind::Draw(d) if d.msaa == 1));
    for file in [source, film, diagnostic] {
        std::fs::remove_file(file).unwrap();
    }
    std::fs::remove_dir(dir).unwrap();
}

#[test]
fn compiled_optics_and_round_motion_bounds_work_without_a_gpu() {
    use scenewright::{
        graph::{NodeKind, RoundBound},
        script::run_script,
        stage3d::motion_findings,
        vector::Fonts,
        wgsl::{compile_kernel, KernelKind},
    };
    let scene = build(json!([
        {"op":"render","engine":"pathtrace","fps":24,"duration":1,"samples":8,"lens":{"distortion":0.03,"dispersion":0.002,"balance":[1.02,1,0.98]}},
        {"op":"add","path":"deck","shape":{"kind":"box","size":[10,0.1,10]}},
        {"op":"add","path":"hub","position":[0,0.55,0],"rotation":{"keys":[[0,[0,0,0]],[1,[1224,0,0]]]}},
        {"op":"add","path":"hub/roller","rotation":[0,0,90],"shape":{"kind":"cylinder","radius":0.45,"height":0.22}},
        {"op":"camera","name":"main","sensorMm":[36,24],"focalLengthMm":55,"shutterSeconds":0.01,"rollingReadoutSeconds":0.005,"readoutBands":16,"iso":200,"aperture":4,"apertureBlades":7,
         "target":"hub","focus":"hub/roller","distance":4}
    ]));
    let dir = std::env::temp_dir().join(format!("sw-camera-optics-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let scene_file = dir.join("rig.scene.json");
    let film = dir.join("lens.ts");
    scene.save(&scene_file).unwrap();
    std::fs::write(
        &film,
        r#"import { sceneFilm } from "scenewright/world";
export default sceneFilm("./rig.scene.json", {});"#,
    )
    .unwrap();
    let mut g = run_script(&film, &mut Fonts::new()).unwrap().graph;
    std::fs::remove_file(scene_file).unwrap();
    std::fs::remove_file(film).unwrap();
    std::fs::remove_dir(dir).unwrap();
    let mut lens = false;
    let mut shutter = false;
    for node in &g.nodes {
        let NodeKind::Image(image) = &node.kind else { continue };
        if node.id == "scene.lens" {
            compile_kernel(&KernelKind::Image, &image.kernel).unwrap();
            lens = true;
        }
        if image.shutter > 0.0 {
            compile_kernel(&KernelKind::Image, &image.kernel).unwrap();
            close(image.shutter, 0.24);
            close(image.rolling_readout, 0.12);
            assert_eq!(image.readout_bands, Some(16));
            close(image.params["rolling_readout"].scalar(0.), 0.12);
            close(image.params["gate_height_mm"].scalar(0.), 20.25);
            close(image.params["blades"].scalar(0.), 7.);
            assert_eq!(image.params["focus_point"].arity(), 3);
            shutter = true;
        }
    }
    assert!(lens && shutter);
    let (_, moments) = motion_findings(&g);
    assert!(moments.is_empty(), "{moments:?}");
    let roller = g.stages[0].objects.iter_mut().find(|o| o.id == "/hub/roller").unwrap();
    assert_eq!(roller.round, RoundBound::Cylinder);
    roller.position[1] -= 0.12;
    let (_, moments) = motion_findings(&g);
    assert!(!moments.is_empty(), "a real intersection should still be flagged");
}

#[test]
fn declared_edits_reset_tracking_and_reach_the_renderer() {
    let scene = build(json!([
        {"op":"render","duration":2,"fps":24,"camera":"cut"},
        {"op":"camera","name":"cut","position":[0,1,5],"damping":1,"cuts":[1],
         "lookAt":{"keys":[[0,[0,0,0]],[1,[10,0,0],"step"]]}}
    ]));
    let output = lower(&scene, &View::default()).unwrap();
    assert_eq!(output["camera"]["cuts"], json!([1.0]));
    close(at(&output["camera"]["target"], 1.0)[0], 10.);
    for cuts in [json!([1,1]), json!([1.5,1]), json!([0]), json!([0.01]), json!([2])] {
        assert!(apply(&scene, &[json!({"op":"camera","name":"cut","cuts":cuts})]).is_err());
    }
}
