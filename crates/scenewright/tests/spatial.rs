//! Regression tests for shape-aware static fields, projection and distributions.
use scenewright::scene::{
    field::Program,
    mesh::{build, Built},
    ops::apply,
    Scene, Shape,
};
use serde_json::{json, Value};
use std::{collections::BTreeMap, sync::Arc};

fn run(v: Value) -> Arc<Built> {
    let shape: Shape = serde_json::from_value(v).unwrap();
    build(&shape).unwrap().unwrap()
}
fn geo(modifiers: Value) -> Value {
    json!({"kind":"geometry","source":{"kind":"plane","size":[1,1]},"modifiers":modifiers})
}
fn field(v: Value, p: [f64; 3]) -> [f64; 3] {
    Program::compile(&v, &BTreeMap::new())
        .unwrap()
        .evaluate(p, [0., 1., 0.], [0.; 2], 0.)
}
fn approx(a: [f64; 3], b: [f64; 3]) {
    for k in 0..3 {
        assert!((a[k] - b[k]).abs() < 2e-5, "{a:?} differs from {b:?}");
    }
}

#[test]
fn distance_inside_outside_and_mapped_coordinates() {
    let target = json!({"shape":{"kind":"box","size":[2,2,2]},"position":[4,0,0],"scale":[0.5,2,1]});
    let signed = json!({"surface":{"target":target,"channel":"signedDistance"}});
    approx(field(signed.clone(), [4., 0., 0.]), [-0.5; 3]);
    approx(field(signed, [4., 3., 0.]), [1.; 3]);
    let nearest = json!({"surface":{"target":target,"channel":"position","at":{"add":["position",[4,0,0]]}}});
    approx(field(nearest, [0., 3., 0.]), [4., 2., 0.]);
    let nearest_normal = json!({"surface":{"target":target,"channel":"normal"}});
    approx(field(nearest_normal, [5., 1., 0.]), [1., 0., 0.]);
}

#[test]
fn rays_miss_finitely_and_return_the_nearest_side() {
    let target = json!({"shape":{"kind":"plane","size":[2,2]},"position":[0,1,0]});
    let f = |channel: &str, both: bool| json!({"surface":{"target":target,"channel":channel,"ray":[0,-1,0],"bidirectional":both,"maxDistance":2}});
    approx(field(f("hit", false), [0.; 3]), [0.; 3]);
    approx(field(f("hit", true), [0.; 3]), [1.; 3]);
    approx(field(f("distance", false), [0.; 3]), [2.; 3]);
    approx(field(f("distance", true), [0.; 3]), [1.; 3]);
    approx(field(f("uv", true), [0.5, 0., -0.5]), [0.75, 0.25, 0.]);
    approx(field(f("position", false), [0.5, 0., -0.5]), [0.5, 0., -0.5]);
}

#[test]
fn transfer_uv_normal_and_named_weights() {
    let target = json!({"kind":"cage","positions":[[-1,1,-1],[-1,1,1],[1,1,1],[1,1,-1]],"faces":[[0,1,2,3]],
      "cornerUvs":[[[0,0],[0,2],[2,2],[2,0]]],"weights":{"row":[0,0,1,1]}});
    let shape = geo(json!([
        {"op":"subdivide","levels":2},
        {"op":"project","target":target,"uv":true,"normals":true,"offset":0.1,"ray":"normal","requireHit":true}
    ]));
    let b = run(shape);
    assert!((b.center[1] - 1.1).abs() < 1e-6);
    for v in b.vertices.chunks_exact(8) {
        assert!((v[3] - v[0] - 1.).abs() < 1e-6 && (v[7] - v[2] - 1.).abs() < 1e-6);
        assert_eq!(&v[4..7], &[0., 1., 0.]);
    }
    let shape = geo(json!([
        {"op":"project","target":target,"amount":0,"weights":{"mask":"row"}},
        {"op":"translate","by":[0,1,0],"selection":"mask"}
    ]));
    let b = run(shape);
    approx(b.size, [1., 0.5, 1.]);
    approx(b.center, [0., 0.5, 0.]);
    let w = json!({"surface":{"target":target,"channel":{"weight":"row"}}});
    approx(field(w, [0.25, 1., 0.]), [0.625; 3]);
}

#[test]
fn projection_target_and_ray_dependencies_roundtrip() {
    let a = apply(
        &Scene::default(),
        &[
            json!({"op":"field","name":"lift","expr":0.1}),
            json!({"op":"field","name":"direction","expr":[0,1,0]}),
            json!({"op":"add","path":"plate","shape":geo(json!([{
                "op":"project","target":{"kind":"geometry","source":{"kind":"plane","size":[2,2]},
                "modifiers":[{"op":"displace","field":{"field":"lift"}}]},
                "ray":{"field":"direction"},"requireHit":true
            }]))}),
        ],
    )
    .unwrap();
    let s = Scene::parse(&a.scene.to_text()).unwrap();
    let m = build(s.objects["plate"].shape.as_ref().unwrap()).unwrap().unwrap();
    approx(m.center, [0., 0.1, 0.]);
    let b = apply(&s, &[json!({"op":"field","name":"lift","expr":0.4})]).unwrap();
    let m = build(b.scene.objects["plate"].shape.as_ref().unwrap())
        .unwrap()
        .unwrap();
    approx(m.center, [0., 0.4, 0.]);
}

#[test]
fn signed_distance_drives_remeshing_and_field_offsets() {
    let f = json!({"surface":{"target":{"kind":"box","size":[1,1,1]},"channel":"signedDistance"}});
    let b = run(json!({"kind":"isosurface","size":[2,2,2],"cells":20,"level":0.08,"field":f}));
    approx(b.size, [1.16; 3]);
    let g = geo(json!([{"op":"subdivide","levels":3},{"op":"displace","field":f}]));
    approx(run(g).size, [1., 0.5, 1.]);
}

#[test]
fn invalid_target_projection_and_domain_give_errors() {
    let plane = json!({"kind":"plane","size":[1,1]});
    let target = json!({"shape":plane,"position":[0,1,0]});
    for (op, why) in [
        (
            json!({"op":"project","target":target,"ray":[0,-1,0],"requireHit":true}),
            "missed target",
        ),
        (json!({"op":"project","target":target,"ray":[0,0,0]}), "nonzero"),
        (
            json!({"op":"project","target":target,"weights":{"weight":"absent"}}),
            "no weight",
        ),
        (
            json!({"op":"project","target":target,"bidirectional":true}),
            "needs a ray",
        ),
        (json!({"op":"project","target":target,"maxDistance":0}), "maxDistance"),
    ] {
        let shape: Shape = serde_json::from_value(geo(json!([op]))).unwrap();
        let e = build(&shape).err().unwrap();
        assert!(e.contains(why), "{e}");
    }
    let open = json!({"surface":{"target":plane,"channel":"signedDistance"}});
    assert!(Program::compile(&open, &BTreeMap::new())
        .unwrap_err()
        .to_string()
        .contains("closed manifold"));
    let lookup = json!({"surface":{"target":plane,"channel":"distance"}});
    let material = apply(
        &Scene::default(),
        &[
            json!({"op":"material","name":"sample","channels":{"roughness":lookup}}),
            json!({"op":"add","path":"plane","shape":plane,"material":"sample"}),
        ],
    );
    let error = material.err().unwrap().to_string();
    assert!(error.contains("cannot run in a shader"), "{error}");
}

#[test]
fn nearest_curve_metrics_and_uniform_arc_length() {
    let target = json!([[0, 0, 0], [1, 0, 0], [1, 0, 3]]);
    for (channel, expected) in [
        ("distance", [0.75; 3]),
        ("position", [1., 0., 1.]),
        ("tangent", [0., 0., 1.]),
        ("fraction", [0.5; 3]),
        ("along", [2.; 3]),
    ] {
        let v = json!({"curve":{"target":target,"channel":channel}});
        approx(field(v, [1., 0.75, 1.]), expected);
    }
    let sample = json!({"curve":{"target":target,"channel":"position","fraction":0.75}});
    approx(field(sample, [0.; 3]), [1., 0., 2.]);
    let spline = json!({"points":[[-2,0,1],[-1,0,0],[1,0,0],[2,0,1]],"interpolation":"cubic","steps":32});
    let q = field(
        json!({"curve":{"target":spline,"channel":"position","fraction":0.5}}),
        [0.; 3],
    );
    approx(q, [0., 0., -0.125]);
    let u = field(json!({"curve":{"target":spline,"channel":"fraction"}}), q);
    approx(u, [0.5; 3]);
}

#[test]
fn curve_instances_have_deterministic_transforms_tints_and_warp() {
    let result = apply(
        &Scene::default(),
        &[
            json!({"op":"field","name":"width","expr":{"add":[1,{"x":"uv"}]}}),
            json!({"op":"add","path":"rows","shape":{"kind":"box","size":[0.1,0.2,0.5]},
         "instances":{"curve":[[0,1,0],[1,1,0],[1,1,3]],"count":5,"offset":0.2,
           "tint":[{"x":"uv"},{"y":"uv"},1],"scaleField":{"field":"width"},
           "warp":{"surface":{"target":{"kind":"plane","size":[8,8]},"channel":"position","ray":[0,-1,0]}}}}),
        ],
    )
    .unwrap();
    let rows = result.scene.objects["rows"].rows.as_ref().unwrap();
    assert_eq!(rows.len(), 5);
    approx(rows[0].pos, [0., 0., -0.2]);
    approx(rows[2].pos, [1.2, 0., 1.]);
    approx(rows[3].tint, [0.75, 3., 1.]);
    assert!((rows[0].yaw - 90.).abs() < 1e-10 && rows[2].yaw.abs() < 1e-10);
    assert_eq!(rows[4].scale, 2.);
    let s = Scene::parse(&result.scene.to_text()).unwrap();
    assert_eq!(s.objects["rows"].rows.as_ref(), Some(rows));
}

#[test]
fn closed_curves_skip_the_duplicate_seam_and_support_seeded_jitter() {
    let curve = json!({"points":[[0,0,0],[1,0,0],[1,0,1],[0,0,1]],"closed":true});
    let rows = |jitter: f64, seed: usize| {
        let a = apply(
            &Scene::default(),
            &[
                json!({"op":"add","path":"studs","shape":{"kind":"sphere","radius":0.03},
             "instances":{"curve":curve,"count":4,"jitter":jitter,"seed":seed}}),
            ],
        )
        .unwrap();
        a.scene.objects["studs"].rows.clone().unwrap()
    };
    let clean = rows(0., 0);
    approx(clean[0].pos, [0., 0., 0.]);
    approx(clean[3].pos, [0., 0., 1.]);
    assert_eq!(rows(0.3, 4), rows(0.3, 4));
    assert_ne!(rows(0.3, 4), rows(0.3, 5));
    let v = json!({"curve":{"target":curve,"fraction":1.25,"channel":"position"}});
    approx(field(v, [0.; 3]), [1., 0., 0.]);
}

#[test]
fn invalid_curves_and_parameters_are_rejected() {
    let target = json!([[0, 0, 0], [1, 0, 0]]);
    for q in [
        json!({"target":[[0,0,0],[0,0,0]],"channel":"distance"}),
        json!({"target":target,"channel":"distance","fraction":0.5}),
        json!({"target":target,"channel":"position","fraction":"uv"}),
        json!({"target":target,"channel":"position","at":0.1}),
        json!({"target":target,"channel":"position","at":"position","fraction":0.2}),
    ] {
        assert!(Program::compile(&json!({"curve":q}), &BTreeMap::new()).is_err());
    }
}

#[test]
fn complete_spatial_demo_roundtrips_and_has_no_issues() {
    let ops: Vec<Value> = serde_json::from_str(include_str!("../../../examples/scenes/spatial.ops.json")).unwrap();
    let a = apply(&Scene::default(), &ops).unwrap();
    let issues = scenewright::scene::report::issues(&a.scene, &a.resolved);
    assert!(issues.iter().all(|i| i.level == "note"), "{issues:?}");
    let s = Scene::parse(&a.scene.to_text()).unwrap();
    assert_eq!(s.objects["tiles"].rows.as_ref().unwrap().len(), 36);
    let m = build(s.objects["vault"].shape.as_ref().unwrap()).unwrap().unwrap();
    assert!(m.size[1] > 0.4);
}
