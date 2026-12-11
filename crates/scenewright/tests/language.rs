//! Public operation and compilation boundary, no GPU needed.
use scenewright::scene::{
    field::Program,
    lower::{lower, View},
    ops::{apply, record, undo},
    Scene,
};
use serde_json::{json, Value};
use std::collections::BTreeMap;

fn make(ops: Value) -> Scene {
    apply(&Scene::default(), ops.as_array().unwrap())
        .unwrap()
        .scene
}

#[test]
fn templates_stay_live_after_copy_reload_and_redefinition() {
    let scene = make(json!([
        {"op":"define","name":"part","params":{"w":"length"},"shape":{"kind":"box","size":["$w",{"calc":{"mul":[2,"$w"]}},0.01]}},
        {"op":"define","name":"pair","params":{"size":{"type":"length","default":{"cm":10}}},"objects":{
            "a":{"definition":"part","params":{"w":"$size"}},
            "b":{"definition":"part","params":{"w":"$size"},"position":[1,0,0]}
        }},
        {"op":"add","path":"one","definition":"pair"},
        {"op":"copy","path":"one","to":"two","position":[0,0,3],"params":{"size":{"mm":200}}}
    ]));
    let source = scene.to_text();
    assert!(!source.contains("one/a"));
    let scene = Scene::parse(&source).unwrap();
    assert_eq!(scene.objects.len(), 6);
    assert_eq!(scene.to_text(), source);
    let next=apply(&scene,&[json!({"op":"define","name":"part","params":{"w":"length"},"shape":{"kind":"sphere","radius":"$w"}})]).unwrap();
    assert_eq!(next.resolved.nodes["two/a"].shape_size, Some([0.4; 3]));
    assert_eq!(next.resolved.nodes["one/b"].shape_size, Some([0.2; 3]));
    assert!(apply(
        &scene,
        &[json!({"op":"set","path":"one/a","position":[0,1,0]})]
    )
    .is_err());
    assert!(apply(
        &scene,
        &[json!({"op":"set","path":"one","params":{"size":{"deg":45}}})]
    )
    .is_err());
    let path = std::env::temp_dir().join(format!("swlang-{}.scene.json", std::process::id()));
    record(&path, &scene, &[]).unwrap();
    assert_eq!(undo(&path).unwrap().0.to_text(), source);
    let _ = std::fs::remove_file(scenewright::scene::ops::history_file(&path));
}

#[test]
fn reject_cycles_collisions_and_types_atomically() {
    for bad in [
        json!([{"op":"define","name":"loop","objects":{"again":{"definition":"loop"}}}]),
        json!([{"op":"define","name":"d","objects":{"part":{}}},{"op":"add","path":"t","definition":"d"},{"op":"add","path":"t/part"}]),
        json!([{"op":"define","name":"d","shape":{"kind":"sphere","radius":1}},{"op":"add","path":"p","definition":"d","shape":{"kind":"sphere","radius":2}}]),
        json!([{"op":"field","name":"a","expr":{"field":"b"}},{"op":"field","name":"b","expr":{"field":"a"}}]),
        json!([{"op":"field","name":"n","expr":{"noise":1}}]),
        json!([{"op":"field","name":"n","expr":{"div":[1,0]}}]),
        json!([{"op":"material","name":"m","channels":{"roughness":"normal"}}]),
        json!([{"op":"material","name":"m","channels":{"color":{"field":"missing"}}}]),
    ] {
        let s = Scene::default();
        assert!(apply(&s, bad.as_array().unwrap()).is_err(), "{bad}");
        assert!(s.objects.is_empty());
    }
}

#[test]
fn cpu_evaluation_shares_vector_subexpressions() {
    let defs = BTreeMap::from([("n".into(), json!({"dot":["position","normal"]}))]);
    let p = Program::compile(
        &json!({"mix":[[0,0,0],[1,2,3],{"mul":[{"field":"n"},{"field":"n"}]}]}),
        &defs,
    )
    .unwrap();
    assert_eq!(p.dependencies().collect::<Vec<_>>(), vec!["n"]);
    assert_eq!(
        p.evaluate([1., 0.5, 2.], [0., 1., 0.], [0.; 2], 0.),
        [0.25, 0.5, 0.75]
    );
    let p = Program::scalar(&json!({"noise":"position"})).unwrap();
    assert_eq!(p.sample([0.; 3], [0.; 3], [0.; 2], 0.), 0.);
    assert!(Program::scalar(&json!("time")).is_err());
}

#[test]
fn compact_scatter_is_deterministic_and_has_real_bounds() {
    let s = make(json!([
        {"op":"field","name":"mask","expr":{"smoothstep":[-1,1,{"x":"position"}]}},
        {"op":"add","path":"set","shape":{"kind":"sphere","radius":0.02},"instances":{
          "surface":{"kind":"plane","size":[2,2]},"count":500,"spacing":0.08,"density":{"field":"mask"},"seed":933}}
    ]));
    let saved = s.to_text();
    assert!(saved.len() < 1600);
    let a = lower(&s, &View::default()).unwrap();
    let b = lower(&Scene::parse(&saved).unwrap(), &View::default()).unwrap();
    assert_eq!(a, b);
    assert_eq!(a["objects"].as_array().unwrap().len(), 1);
    let rows = &s.objects["set"].rows.as_ref().unwrap();
    assert!(rows.len() > 50 && rows.len() < 500);
    for (i, r) in rows.iter().enumerate() {
        for q in &rows[..i] {
            assert!((0..3).map(|j| (r.pos[j] - q.pos[j]).powi(2)).sum::<f64>() >= 0.08 * 0.08);
        }
    }
    let bounds = scenewright::scene::eval::resolve(&s)
        .unwrap()
        .extent
        .unwrap();
    assert!(bounds.size()[0] > 1. && bounds.min[1].abs() < 1e-6);
}

#[test]
fn shared_mesh_payload_and_named_channels_survive_reload() {
    let ops: Value =
        serde_json::from_str(include_str!("../../../examples/scenes/fields.ops.json")).unwrap();
    let s = make(ops);
    let text = s.to_text();
    assert!(!text.contains("dependencies"));
    let lowered = lower(&Scene::parse(&text).unwrap(), &View::default()).unwrap();
    let shapes: Vec<_> = lowered["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|v| v["shape"]["kind"] == "mesh")
        .collect();
    assert_eq!(shapes.len(), 2);
    assert!(shapes[0]["shape"]["vertices"].is_string());
    assert!(shapes[1]["shape"]["vertices"].is_null());
    assert_eq!(shapes[0]["shape"]["key"], shapes[1]["shape"]["key"]);
    assert!(shapes[0]["material"]["shader"]
        .as_str()
        .unwrap()
        .contains("fbm3"));
}

#[test]
fn typescript_program_builds_the_same_document_as_its_recorded_operations() {
    let path =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/scenes/array.ops.ts");
    let ops = scenewright::script::run_operations(&path).unwrap();
    let scene = make(ops);
    assert_eq!(scene.objects.len(), 35);
    let restored = Scene::parse(&scene.to_text()).unwrap();
    assert_eq!(restored.objects, scene.objects);
}

#[test]
fn motion_fields_recompile_without_baking_samples_into_the_source() {
    let s = make(json!([
        {"op":"render","duration":2,"fps":20,"motionSubsteps":5},
        {"op":"field","name":"phase","expr":{"mul":["time",360]}},
        {"op":"add","path":"part","shape":{"kind":"box","size":[1,1,1]},
            "drivers":{"rotation":[0,{"field":"phase"},0],"position":["time",0.5,0]}}
    ]));
    let text = s.to_text();
    assert!(!text.contains("sampled") && text.contains("drivers"));
    let s = Scene::parse(&text).unwrap();
    assert!((s.objects["part"].rotation.as_ref().unwrap().eval(0.253)[1] - 91.08).abs() < 1e-4);
    let updates = apply(
        &s,
        &[
            json!({"op":"set","path":"part","color":"#232323"}),
            json!({"op":"field","name":"phase","expr":{"mul":["time",90]}}),
        ],
    )
    .unwrap()
    .scene;
    assert_eq!(
        updates.objects["part"].rotation.as_ref().unwrap().eval(2.),
        vec![0., 180., 0.]
    );
    assert_eq!(
        lower(&updates, &View::default()).unwrap()["objects"][0]["motion"]["rotate"]["rate"],
        json!(100.0)
    );
    assert!(apply(&s, &[json!({"op":"set","path":"part","rotation":[0,1,0]})]).is_err());
    assert!(apply(
        &s,
        &[json!({"op":"field","name":"phase","expr":{"x":"position"}})]
    )
    .is_err());
    assert!(apply(
        &s,
        &[json!({"op":"set","path":"part","drivers":null,"position":[0,0,0]})]
    )
    .unwrap()
    .scene
    .objects["part"]
        .rotation
        .is_none());
}
