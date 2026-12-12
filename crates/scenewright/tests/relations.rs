use scenewright::{
    graph::Signal,
    scene::{
        eval::{resolve, world_at},
        lower::{lower, View},
        ops::apply,
        receipt, Scene,
    },
};
use serde_json::{json, Value};
fn rig() -> Scene {
    let ops: Vec<Value> =
        serde_json::from_str(include_str!("../../../examples/scenes/rig.ops.json")).unwrap();
    apply(&Scene::default(), &ops).unwrap().scene
}
fn sample(v: &Value, t: f64) -> f64 {
    serde_json::from_value::<Signal>(v.clone())
        .unwrap()
        .scalar(t)
}
#[test]
fn two_bone_follows_in_world_and_survives_copy_and_move() {
    let s = rig();
    let r = resolve(&s).unwrap();
    for k in 0..=96 {
        let t = k as f64 / 48.;
        let a = world_at(&s, &r, "arm/elbow/tip", t).t;
        let b = world_at(&s, &r, "goal", t).t;
        for i in 0..3 {
            assert!((a[i] - b[i]).abs() < 1e-7, "{t} {a:?} {b:?}");
        }
    }
    let moved = apply(&s, &[json!({"op":"move","path":"goal","to":"handle"})])
        .unwrap()
        .scene;
    assert_eq!(moved.objects["arm"].constraints[0].target(), Some("handle"));
    let copy=apply(&moved,&[
        json!({"op":"add","path":"arm/cap","position":[0,0,0],"constraints":[{"kind":"follow","target":"arm/elbow"}]}),
        json!({"op":"copy","path":"arm","to":"other"})]).unwrap().scene;
    assert_eq!(
        copy.objects["other/cap"].constraints[0].target(),
        Some("other/elbow")
    );
}
#[test]
fn edit_real_lens_and_guard_cuts() {
    let s = rig();
    let other = apply(&s, &[json!({"op":"camera","name":"wide","aperture":2.8})])
        .unwrap()
        .scene;
    assert_eq!(
        receipt::changes(&s, &other)[0]["activeFrames"],
        json!([[0, 24]])
    );
    let data = lower(
        &other,
        &View {
            engine: Some("pathtrace".into()),
            ..View::default()
        },
    )
    .unwrap();
    let c = &data["camera"];
    assert_eq!(c["cuts"], json!([1.]));
    assert!((sample(&c["aperture"], 0.9999) - 2.8).abs() < 1e-5);
    assert_eq!(sample(&c["aperture"], 1.), 3.5);
    let only = lower(
        &other,
        &View {
            camera: Some("wide".into()),
            ..View::default()
        },
    )
    .unwrap();
    assert_eq!(only["camera"]["aperture"], json!(2.8));
    assert!(only["camera"]["cuts"].is_null());
    for v in [
        json!({"op":"render","shots":[{"at":0,"camera":"lost"}]}),
        json!({"op":"render","shots":[{"at":0.01,"camera":"wide"}]}),
        json!({"op":"set","path":"goal","constraints":[{"kind":"follow","target":"arm"}]}),
        json!({"op":"set","path":"goal","constraints":[{"kind":"roll","radius":0,"meters":3}]}),
        json!({"op":"set","path":"goal","constraints":[{"kind":"follow","target":"mount","typo":1}]}),
    ] {
        assert!(apply(&s, &[v.clone()]).is_err(), "{v}");
    }
}
#[test]
fn annotated_path_uses_length_and_is_weighted() {
    let s=apply(&Scene::default(),&[
        json!({"op":"add","path":"x","position":[0,0,0],"constraints":[{"kind":"path","points":[[0,0,0],[2,0,0],[2,0,1]],"meters":{"keys":[[0,0],[2,3]]},"orient":true}]}),
        json!({"op":"add","path":"f","position":[0,0,0],"constraints":[{"kind":"follow","target":"x","weight":0.5,"during":[0,1]}]}),
        json!({"op":"render","duration":2})]).unwrap().scene;
    let r = resolve(&s).unwrap();
    assert_eq!(world_at(&s, &r, "f", 1.).t, [0.75, 0., 0.]);
    assert_eq!(world_at(&s, &r, "f", 2.).t, [0.; 3]);
    let d = lower(&s, &View::default()).unwrap();
    assert!(d["objects"].as_array().unwrap().is_empty());
}

#[test]
fn verify_time_bounds_and_replay_fitted_edit() {
    use scenewright::scene::verify::{self, Spec};
    let s = rig();
    let original = s.to_text();
    let spec: Spec =
        serde_json::from_str(include_str!("../../../examples/scenes/rig.verify.json")).unwrap();
    let result = verify::verify(&s, &resolve(&s).unwrap(), &spec, |_, _| unreachable!()).unwrap();
    assert!(result.passed);
    assert_eq!(result.measurements[0].samples, 193);
    let spec: Spec =
        serde_json::from_str(include_str!("../../../examples/scenes/rig.fit.json")).unwrap();
    let fit = verify::fit(&s, &spec, |_, _| unreachable!()).unwrap();
    assert!(fit.report.passed && fit.initial_loss > 0.05);
    let fixed = apply(&s, fit.ops.as_array().unwrap()).unwrap();
    assert!(
        verify::verify(&fixed.scene, &fixed.resolved, &spec, |_, _| unreachable!())
            .unwrap()
            .passed
    );
    assert_eq!(original, s.to_text());
}
#[test]
fn verify_motion_and_reject_bad_specs() {
    use scenewright::scene::verify::{self, Spec};
    let s = rig();
    for rule in [
        json!({"path":"mount","metric":"foo","min":0}),
        json!({"path":"arm","metric":"x"}),
        json!({"path":"goal","metric":"distance","max":1}),
        json!({"path":"arm","metric":"inFrame","min":0,"during":[0,3]}),
        json!({"path":"mount","metric":"depth","min":0,"camera":"absent"}),
    ] {
        if let Ok(spec) = serde_json::from_value::<Spec>(json!({"rules":[rule]})) {
            assert!(
                verify::verify(&s, &resolve(&s).unwrap(), &spec, |_, _| unreachable!()).is_err()
            );
        }
    }
    let spec:Spec=serde_json::from_value(json!({"rules":[{"path":"goal","metric":"speed","max":0.01},{"path":"goal","metric":"acceleration","max":0.0},{"path":"arm","metric":"clearance","target":"mount","min":0.5}]})).unwrap();
    let m = verify::verify(&s, &resolve(&s).unwrap(), &spec, |_, _| unreachable!()).unwrap();
    assert!(!m.passed && m.measurements.iter().all(|r| r.worst_error > 0.));
}
#[test]
fn shape_keys_have_deduplicated_frames_and_validated_weights() {
    let ops: Vec<Value> =
        serde_json::from_str(include_str!("../../../examples/scenes/morph.ops.json")).unwrap();
    let s = apply(&Scene::default(), &ops).unwrap().scene;
    let data = lower(&s, &View::default()).unwrap();
    let d = &data["objects"][0]["deform"];
    assert_eq!(d["frames"], 49);
    assert_eq!(d["vertices"], 12);
    assert_eq!(d["points"], 6);
    assert!(d["bounds"][1][1].as_f64().unwrap() > 0.51);
    for param in [
        json!({"kind":"cache","frames":[[[1,2,3]]],"rate":30}),
        json!({"kind":"morph","targets":{"a":{"weight":0,"deltas":[[6,[0,0,0]]]}}}),
        json!({"kind":"morph","targets":{"a":{"weight":0,"deltas":[[0,[1,0,0]],[0,[0,1,0]]]}}}),
    ] {
        assert!(apply(&s, &[json!({"op":"set","path":"fold","deform":param})]).is_err());
    }
}

#[test]
fn edit_impacts_transitive_followers_and_only_their_cameras() {
    use scenewright::scene::dependency;
    let s = rig();
    let changed = apply(
        &s,
        &[json!({"op":"set","path":"goal","position":[0.5,0.6,0.1]})],
    )
    .unwrap()
    .scene;
    let impact = dependency::impact(&s, &changed, &[]);
    assert!(impact["objects"]
        .as_array()
        .unwrap()
        .contains(&json!("arm/elbow/tip")));
    assert_eq!(impact["cameras"]["detail"], json!([[24, 48]]));
    assert_eq!(impact["cameras"]["wide"], json!([[0, 24]]));
    let changed = apply(&s, &[json!({"op":"camera","name":"detail","aperture":3.2})])
        .unwrap()
        .scene;
    let impact = dependency::impact(&s, &changed, &receipt::changes(&s, &changed));
    assert_eq!(impact["objectCount"], 0);
    assert_eq!(impact["cameras"], json!({"detail":[[24,48]]}));
}
#[test]
fn unchanged_distribution_keeps_the_compiled_buffer() {
    use std::sync::Arc;
    let ops: Vec<Value> =
        serde_json::from_str(include_str!("../../../examples/scenes/spatial.ops.json")).unwrap();
    let s = apply(&Scene::default(), &ops).unwrap().scene;
    let changed = apply(
        &s,
        &[json!({"op":"camera","name":"alternate","target":"tiles"})],
    )
    .unwrap()
    .scene;
    assert!(Arc::ptr_eq(
        s.objects["tiles"].rows.as_ref().unwrap(),
        changed.objects["tiles"].rows.as_ref().unwrap()
    ));
    let changed = apply(
        &s,
        &[json!({"op":"set","path":"tiles","instances":[{"pos":[1,0,0]}]})],
    )
    .unwrap()
    .scene;
    assert_eq!(changed.objects["tiles"].rows.as_ref().unwrap().len(), 1);
}
#[test]
fn three_band_coating_and_lobes_are_emitted() {
    let s=apply(&Scene::default(),&[
 json!({"op":"material","name":"a","roughness":0.1,"coat":{"ior":1.5,"weight":0.9},"channels":{"filmNm":520,"filmIor":1.34}}),
 json!({"op":"material","name":"b","roughness":0.8}),
 json!({"op":"material","name":"finish","mix":{"a":"a","b":"b","mode":"lobes","weight":0.4}}),
 json!({"op":"add","path":"test","shape":{"kind":"sphere","radius":1},"material":"finish"}),
 json!({"op":"render","indirectClamp":0,"adaptiveThreshold":0.03,"denoiseStrength":1.2})
 ]).unwrap().scene;
    let data = lower(&s, &View::default()).unwrap();
    let code = data["objects"][0]["material"]["shader"].as_str().unwrap();
    assert!(code.contains("sw_lobe_weight") && code.contains("filmNm"));
    assert_eq!(data["adaptiveThreshold"], 0.03);
    assert!(apply(&s, &[json!({"op":"render","adaptiveThreshold":-1})]).is_err());
}

#[test]
fn weighted_rotation_takes_short_arc_and_keeps_nonuniform_scale() {
    let s = apply(&Scene::default(), &[
        json!({"op":"add","path":"guide","position":[0,0,0],"rotation":[0,-170,0]}),
        json!({"op":"add","path":"driven","position":[1,2,3],"scale":[0.5,2,3],"rotation":[0,170,0],
          "constraints":[{"kind":"copyRotation","target":"guide","weight":{"keys":[[0,0],[1,1]]}}]}),
    ]).unwrap().scene;
    let r = resolve(&s).unwrap();
    for i in 0..=10 {
        let t = i as f64 / 10.;
        let a = world_at(&s, &r, "driven", t);
        let want = scenewright::scene::eval::Affine::trs(
            [1., 2., 3.], [0., 170. + 20. * t, 0.], [0.5, 2., 3.],
        );
        assert_eq!(a.t, want.t);
        for (x, y) in a.m.iter().flatten().zip(want.m.iter().flatten()) {
            assert!((x - y).abs() < 1e-9, "t={t}, got {a:?}, want {want:?}");
        }
    }
}

#[test]
fn bounded_simplex_solves_coupled_rotated_axes_and_respects_proposal_limit() {
    use scenewright::scene::verify;
    let s=apply(&Scene::default(),&[
        json!({"op":"add","path":"mount","rotation":[0,0,45],"position":[0,0,0]}),
        json!({"op":"add","path":"mount/hand","position":[0,0,0]}),
    ]).unwrap().scene;
    let mut spec:verify::Spec=serde_json::from_value(json!({
        "ops":[{"op":"set","path":"mount/hand","position":[0.,0.,0.]}],
        "method":"simplex","iterations":100,"maxEvaluations":100,
        "variables":[{"pointer":"/0/position/0","min":-2,"max":2},{"pointer":"/0/position/1","min":-2,"max":2}],
        "rules":[{"metric":"x","path":"mount/hand","min":0.831,"max":0.8311},
                 {"metric":"y","path":"mount/hand","min":-0.261,"max":-0.2609}]
    })).unwrap();
    let solve=|spec:&verify::Spec|verify::fit(&s,spec,|_,_|unreachable!()).unwrap();
    let r=solve(&spec);
    assert!(r.report.passed && r.evaluations<=100, "{r:?}");
    assert_eq!(solve(&spec).ops,r.ops);
    for method in [verify::Method::Simplex,verify::Method::Coordinate] {
        spec.method=Some(method);
        spec.max_evaluations=Some(2);
        let r=solve(&spec);
        assert_eq!(r.evaluations+r.rejected,2);
        assert!(!r.report.passed);
    }
}
