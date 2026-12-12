use scenewright::scene::{
    ops::apply,
    verify::{verify, Report, Spec},
    Scene,
};
use serde_json::{json, Value};

fn measure(ops: Value, spec: Value) -> Result<Report, String> {
    let done = apply(&Scene::default(), ops.as_array().unwrap()).unwrap();
    let spec: Spec = serde_json::from_value(spec).unwrap();
    verify(&done.scene, &done.resolved, &spec, |_, _| unreachable!()).map_err(|e| e.to_string())
}
fn base() -> Value {
    json!([
       {"op":"camera","name":"cam","position":[0,0,5],"lookAt":[0,0,0],"fov":90},
       {"op":"render","camera":"cam","size":[160,160],"fps":2,"duration":1},
       {"op":"add","path":"target","position":[0,0,0]},
       {"op":"add","path":"target/face","position":[0,0,0],"check":false,"shape":{"kind":"mesh",
         "positions":[[-1,-1,0],[1,-1,0],[1,1,0],[-1,1,0]],"triangles":[[0,1,2],[0,2,3]]}},
       {"op":"add","path":"wall","position":[0,0,2]},
       {"op":"add","path":"wall/panel","position":[0.5,0,0],"check":false,"shape":{"kind":"box","size":[1,2,0.1]}}
    ])
}
#[test]
fn projected_area_and_frontmost_blockers() {
    let mut ops = base();
    ops.as_array_mut().unwrap().push(json!({"op":"add","path":"behind","position":[0,0,-1],"shape":{"kind":"box","size":[4,4,0.1]}}));
    let result = measure(ops,json!({"rules":[
        {"metric":"visibleFraction","path":"target","grid":[40,40],"min":0.5,"max":0.5},
        {"metric":"visiblePixels","path":"target","grid":[40,40],"min":512,"max":512},
        {"metric":"projectedPixels","path":"target","grid":[40,40],"min":1024,"max":1024},
        {"metric":"visibleFraction","path":"target","grid":[40,40],"blockers":["behind"],"min":1}
    ]})).unwrap();
    assert!(result.passed, "{result:?}");
    let hit = result.measurements[0].visibility.as_ref().unwrap();
    assert_eq!((hit.projected_rays, hit.visible_rays), (64, 32));
    assert_eq!(hit.blocker_rays["wall/panel"], 32);
}

#[test]
fn keyed_parent_moves_blocker_and_its_visibility_is_inherited() {
    let mut ops = base();
    ops[4]["position"] = json!({"keys":[[0,[4,0,2]],[1,[-0.5,0,2]]]});
    ops[5]["shape"]["size"] = json!([2, 2, 0.1]);
    let spec = json!({"rules":[{"metric":"visibleFraction","path":"target","min":0.9,"blockers":["wall"]}]});
    let result = measure(ops.clone(), spec.clone()).unwrap();
    let m = &result.measurements[0];
    assert!(
        !result.passed && m.worst_at == 1. && m.high == 1. && m.low == 0.,
        "{m:?}"
    );
    let hit = m.visibility.as_ref().unwrap();
    assert_eq!(hit.blocker_rays["wall/panel"], hit.projected_rays);
    ops[4]["visible"] = json!(0);
    assert!(measure(ops, spec).unwrap().passed);
}

#[test]
fn triangle_bounds_overlap_but_the_surface_misses() {
    let mut ops = base();
    ops[3]["shape"] = json!({"kind":"sphere","radius":0.45});
    ops[5]["shape"] = json!({"kind":"mesh","positions":[[-0.6,0.6,0],[0.6,-0.6,0],[0.6,0.6,0]],"triangles":[[0,1,2]]});
    ops[5]["position"] = json!([0.4, 0.4, 0]);
    let result = measure(
        ops,
        json!({"rules":[{"metric":"visibleFraction","path":"target","grid":[80,80],"min":1}]}),
    )
    .unwrap();
    assert!(result.passed, "{result:?}");
}

#[test]
fn deformation_is_evaluated_between_frames() {
    let mut ops: Value =
        serde_json::from_str(include_str!("../../../examples/scenes/exposure.ops.json")).unwrap();
    ops.as_array_mut().unwrap().push(json!({"op":"add","path":"wall","position":[0,0.55,1],"shape":{"kind":"box","size":[0.4,1,0.1]}}));
    let result = measure(
        ops,
        json!({"samplesPerFrame":2,"rules":[{"metric":"visibleFraction","path":"panel","min":1}]}),
    )
    .unwrap();
    let m = &result.measurements[0];
    assert!(
        !result.passed && m.high == 1. && m.low == 0. && m.worst_at == 1. / 48.,
        "{m:?}"
    );
    let hit = m.visibility.as_ref().unwrap();
    assert_eq!(hit.blocker_rays["wall"], hit.projected_rays);
}

#[test]
fn offscreen_and_invalid_queries_report_why() {
    let mut ops = base();
    ops[2]["position"] = json!([40, 0, 0]);
    let result = measure(
        ops,
        json!({"rules":[{"metric":"visibleFraction","path":"target","min":1}]}),
    )
    .unwrap();
    let hit = result.measurements[0].visibility.as_ref().unwrap();
    assert_eq!(hit.visible_fraction, 0.);
    assert!(hit.diagnostics[0].contains("No projected samples"));
    for rule in [
        json!({"metric":"visiblePixels","path":"target","grid":[0,20],"min":1}),
        json!({"metric":"visiblePixels","path":"target","grid":[4096,4096],"min":1}),
        json!({"metric":"visiblePixels","path":"target","blockers":["target/face"],"min":1}),
        json!({"metric":"visiblePixels","path":"target","blockers":["missing"],"min":1}),
        json!({"metric":"depth","path":"target","grid":[20,20],"min":1}),
    ] {
        assert!(
            measure(base(), json!({"rules":[rule]})).is_err(),
            "{rule:?}"
        );
    }
}
