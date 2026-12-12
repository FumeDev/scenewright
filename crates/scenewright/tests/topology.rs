//! Authoring through real operation batches, rendering data and CPU geometry queries.
use scenewright::scene::{
    lower::{lower, View},
    mesh::{build, Built},
    ops::apply,
    Scene, Shape,
};
use serde_json::{json, Value};
use std::sync::Arc;

fn cage(ops: Value) -> Value {
    json!({"kind":"cage","positions":[
        [-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],
        [-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],
        "faces":[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[3,7,6,2],[0,4,7,3]],
        "ops":ops})
}
fn parse(v: Value) -> Shape {
    serde_json::from_value(v).unwrap()
}
fn built(v: Value) -> Arc<Built> {
    build(&parse(v)).unwrap().unwrap()
}
fn info(v: Value) -> Value {
    let Shape::Cage(c) = parse(v) else { unreachable!() };
    c.topology().unwrap()
}
fn rejects(v: Value, what: &str) {
    let error = build(&parse(v)).err().expect("unexpected success");
    assert!(error.contains(what), "{error} should contain {what}");
}
fn unit_normals(m: &Built) {
    for v in m.vertices.chunks_exact(8) {
        assert!((v[4] * v[4] + v[5] * v[5] + v[6] * v[6] - 1.).abs() < 1e-5);
    }
}

#[test]
fn catmull_clark_counts_and_extraordinary_weights() {
    let v = cage(json!([{"op":"catmullClark"}]));
    let topo = info(v.clone());
    assert_eq!(topo["vertices"], 26);
    assert_eq!(topo["edges"], 48);
    assert_eq!(topo["quads"], 24);
    assert_eq!(topo["valenceHistogram"]["3"], 8);
    assert_eq!(topo["boundaryLoops"], 0);
    assert_eq!(topo["closed"], true);
    assert_eq!(topo["eulerCharacteristic"], 2);
    let m = built(v);
    assert_eq!(m.indices.len() / 3, 48);
    assert!(m
        .vertices
        .chunks_exact(8)
        .any(|v| v[..3].iter().all(|s| (*s + 5. / 9.).abs() < 1e-6)));
    assert!(m.vertices.chunks_exact(8).any(|v| v[..3] == [0., -0.75, -0.75]));
    unit_normals(&m)
}

#[test]
fn creases_and_corner_uvs_survive_subdivision() {
    let mut v = cage(json!([{"op":"catmullClark","levels":2}]));
    v["creases"] = json!([[4, 5], [5, 6], [6, 7], [7, 4]]);
    assert_eq!(info(v.clone())["creaseEdges"], 16);
    let m = built(v);
    let mut normals = vec![];
    for pt in m.vertices.chunks_exact(8) {
        if pt[0].abs() < 1e-6 && (pt[1] + 0.9375).abs() < 1e-6 && (pt[2] as f64 + m.center[2] - 1.).abs() < 1e-6 {
            normals.push(pt[4..7].to_vec());
        }
    }
    assert!(normals.len() >= 2, "{normals:?}");
    assert!(normals.iter().any(|n| n[2] > 0.999));
    assert!(normals.iter().any(|n| n[1] < -0.5));
    let m = built(json!({"kind":"cage","positions":[[0,0,0],[1,0,0],[1,1,0],[0,1,0]],
        "faces":[[0,1,2],[0,2,3]],
        "cornerUvs":[[[0,0],[1,0],[1,1]],[[4,0],[5,1],[4,1]]],
        "ops":[{"op":"catmullClark","linear":true}]}));
    let mut us = m
        .vertices
        .chunks_exact(8)
        .filter(|v| v[0] == 0. && v[1] == 0.)
        .map(|v| v[3])
        .collect::<Vec<_>>();
    us.sort_by(f32::total_cmp);
    assert_eq!(us, vec![0.5, 4.5]);
}

#[test]
fn oriented_loop_cut_visits_closed_strip_once() {
    let v = cage(json!([{"op":"loopCut","edge":[0,1],"at":0.25}]));
    assert_eq!(info(v.clone())["quads"], 10);
    let m = built(v);
    assert!(m.vertices.chunks_exact(8).any(|x| x[0] == -0.5));
    assert!(!m.vertices.chunks_exact(8).any(|x| x[0] == 0.5));
}

#[test]
fn bridge_two_caps_and_inset() {
    let mut v = cage(json!([{"op":"bridge","from":[0,1,2,3],"to":[4,5,6,7],"steps":4},
                          {"op":"inset","faces":[1],"width":0.2,"depth":0.5}]));
    v["faces"] = json!([[0, 3, 2, 1], [4, 5, 6, 7]]);
    let topo = info(v.clone());
    assert_eq!(topo["closed"], true);
    assert_eq!(topo["quads"], 22);
    assert_eq!(topo["eulerCharacteristic"], 2);
    let m = built(v);
    assert_eq!(m.size, [2., 2., 2.5]);
    unit_normals(&m);
}

#[test]
fn quadratic_rounding_closes_edge_strips_and_caps() {
    let v = cage(json!([{"op":"round","width":0.25,"segments":5}]));
    let topo = info(v.clone());
    assert_eq!(topo["closed"], true);
    assert_eq!(topo["quads"], 66);
    assert_eq!(topo["eulerCharacteristic"], 2);
    let m = built(v);
    assert_eq!(m.size, [2.; 3]);
    unit_normals(&m);
    for v in m.vertices.chunks_exact(8) {
        assert!(v[0] * v[4] + v[1] * v[5] + v[2] * v[6] > 0., "{v:?}");
    }
}
#[test]
fn relaxation_preserves_closed_volume() {
    let v = cage(
        json!([{"op":"catmullClark","linear":true},{"op":"relax","amount":0.4,"iterations":3,"preserveVolume":true}]),
    );
    let topo = info(v.clone());
    assert!((topo["signedVolume"].as_f64().unwrap() - 8.).abs() < 1e-7);
    unit_normals(&built(v));
}

#[test]
fn rejects_broken_topology_without_panicking() {
    let mut v = cage(json!([]));
    v["faces"][0][0] = json!(999);
    rejects(v, "missing point");
    let mut v = cage(json!([]));
    v["faces"][1] = json!([7, 6, 5, 4]);
    rejects(v, "wound");
    rejects(
        json!({"kind":"cage","positions":[[0,0,0],[1,0,0],[0,1,0],[-1,0,0],[0,-1,0]],"faces":[[0,1,2],[0,3,4]]}),
        "fan",
    );
    rejects(cage(json!([{"op":"round","width":1.5}])), "collapses");
    rejects(cage(json!([{"op":"loopCut","edge":[0,2]}])), "existing edge");
    rejects(
        cage(json!([{"op":"select","name":"motion","field":"time"}])),
        "static geometry",
    );
    rejects(cage(json!([{"op":"mapPoints","field":0}])), "vector");
    rejects(cage(json!([{"op":"inset","width":0.1,"faces":[0,0]}])), "repeated");
}

#[test]
fn modifiers_can_promote_triangles_to_quads() {
    let m = built(json!({"kind":"geometry","source":{"kind":"box","size":[1,1,1]},
        "modifiers":[{"op":"topology","pairQuads":true,"ops":[{"op":"catmullClark","levels":2}]}]}));
    assert_eq!(m.indices.len() / 3, 192);
    unit_normals(&m);
}

#[test]
fn field_references_recompile_and_roundtrip() {
    let shape = cage(json!([
        {"op":"select","name":"upper","field":{"field":"top"}},
        {"op":"catmullClark","linear":true},
        {"op":"mapPoints","selection":"upper","field":{"field":"move"}}
    ]));
    let a = apply(
        &Scene::default(),
        &[
            json!({"op":"field","name":"top","expr":{"y":"normal"}}),
            json!({"op":"field","name":"move","expr":{"add":["position",[0,0.25,0]]}}),
            json!({"op":"add","path":"unit","shape":shape}),
        ],
    )
    .unwrap();
    let b = Scene::parse(&a.scene.to_text()).unwrap();
    let m = build(b.objects["unit"].shape.as_ref().unwrap()).unwrap().unwrap();
    assert!((m.size[1] - 2. - 0.25 / (3f64).sqrt()).abs() < 1e-6);
    let c = apply(
        &b,
        &[json!({"op":"field","name":"move","expr":{"add":["position",[0,1,0]]}})],
    )
    .unwrap();
    assert!(c.resolved.nodes["unit"].own.unwrap().size()[1] > 2.5);
    assert_eq!(
        lower(&c.scene, &View::default()).unwrap()["objects"][0]["shape"]["kind"],
        "mesh"
    );
}

#[test]
fn rational_quarter_cylinder_and_analytic_normals() {
    let r = 0.5f64.sqrt();
    let mut v = json!({"kind":"patch","control":[[[1,0,0],[1,1,0],[0,1,0]],[[1,0,1],[1,1,1],[0,1,1]]],
        "weights":[[1,r,1],[1,r,1]],"steps":[4,1]});
    let m = built(v.clone());
    assert_eq!(m.indices.len() / 3, 8);
    for p in m.vertices.chunks_exact(8) {
        let x = p[0] + 0.5;
        let y = p[1] + 0.5;
        assert!((x * x + y * y - 1.).abs() < 1e-6);
        assert!(
            (p[4] - x).abs() < 1e-6 && (p[5] - y).abs() < 1e-6 && p[6].abs() < 1e-6,
            "{p:?}"
        );
    }
    v["chordError"] = json!(0.001);
    let dense = built(v);
    assert!(dense.indices.len() > m.indices.len());
}

#[test]
fn stitched_control_nets_enforce_first_three_derivatives() {
    let patch = parse(json!({"kind":"patch","degree":[4,1],"steps":[6,2],
        "control":[[[0,0,0],[1,0,0],[2,0.05,0],[3,0.12,0],[4,0.19,0]],
                   [[0,0,1],[1,0,1],[2,0.05,1],[3,0.12,1],[4,0.19,1]]],
        "continueU":[{"continuity":3,"control":[[[8,0.5,0]],[[8,0.5,1]]]}]}));
    let Shape::Patch(ref p) = patch else { unreachable!() };
    let metrics = p.continuity().unwrap();
    assert!(metrics["seams"][0]["maxDerivativeResiduals"]
        .as_array()
        .unwrap()
        .iter()
        .all(|v| v.as_f64().unwrap() < 1e-10));
    let m = build(&patch).unwrap().unwrap();
    assert_eq!(m.size[0], 8.);
    assert_eq!(m.indices.len() / 3, 48);
    unit_normals(&m);
}

#[test]
fn patch_knots_and_validation() {
    let mut v = json!({"kind":"patch","degree":[1,1],"steps":[3,1],"knotsU":[0,0,0.5,1,1],
        "control":[[[0,0,0],[1,0,0],[1,1,0]],[[0,0,1],[1,0,1],[1,1,1]]]});
    let m = built(v.clone());
    assert_eq!(m.indices.len() / 3, 8);
    let ns = m
        .vertices
        .chunks_exact(8)
        .filter(|p| p[3] == 0.5)
        .map(|p| p[4..7].to_vec())
        .collect::<Vec<_>>();
    assert!(ns.contains(&vec![0., -1., 0.]) && ns.contains(&vec![1., 0., 0.]));
    v["knotsU"] = json!([0, 0, 0, 0, 1]);
    rejects(v.clone(), "knots");
    v["weights"] = json!([[1, -2]]);
    rejects(v, "weights");
}

#[test]
fn documented_scene_compiles_after_roundtrip() {
    let ops: Vec<Value> = serde_json::from_str(include_str!("../../../examples/scenes/topology.ops.json")).unwrap();
    let result = apply(&Scene::default(), &ops).unwrap();
    let issues = scenewright::scene::report::issues(&result.scene, &result.resolved);
    assert!(issues.iter().all(|i| i.level == "note"), "{issues:?}");
    let copy = Scene::parse(&result.scene.to_text()).unwrap();
    let frame = lower(&copy, &View::default()).unwrap();
    assert_eq!(frame["objects"].as_array().unwrap().len(), 2);
}

#[test]
fn mirror_welds_only_the_boundary_and_preserves_winding() {
    let v = cage(json!([{"op":"deleteFaces","faces":[5]},{"op":"mirror","normal":[1,0,0],"offset":-1}]));
    let topo = info(v.clone());
    assert_eq!(topo["vertices"], 12);
    assert_eq!(topo["quads"], 10);
    assert_eq!(topo["eulerCharacteristic"], 2);
    assert_eq!(topo["closed"], true);
    assert!((topo["signedVolume"].as_f64().unwrap() - 16.).abs() < 1e-9);
    assert_eq!(built(v).size, [4., 2., 2.]);
    rejects(cage(json!([{"op":"mirror","normal":[1,0,0],"offset":-1}])), "double");
}

#[test]
fn solidify_adds_closed_shell_and_creased_rim() {
    let v = json!({"kind":"cage","positions":[[0,0,0],[1,0,0],[1,1,0],[0,1,0]],
                 "faces":[[0,1,2,3]],"ops":[{"op":"solidify","thickness":0.05,"offset":-1,"rimCrease":true}]});
    let topo = info(v.clone());
    assert_eq!(topo["closed"], true);
    assert_eq!(topo["creaseEdges"], 8);
    assert!((topo["signedVolume"].as_f64().unwrap() - 0.05).abs() < 1e-10);
    let m = built(v);
    assert_eq!(m.size, [1., 1., 0.05]);
    assert_eq!(m.center, [0.5, 0.5, -0.025]);
    unit_normals(&m);
}

#[test]
fn geodesic_weight_falloff_ignores_nearby_disconnected_faces() {
    let v = json!({"kind":"cage","positions":[[0,0,0],[1,0,0],[1,1,0],[0,1,0],
                       [0,0,-0.01],[1,0,-0.01],[1,1,-0.01],[0,1,-0.01]],
                 "faces":[[0,1,2,3],[4,5,6,7]], "creases":[[0,1]],
                 "ops":[{"op":"selectFeatures","name":"rim","creases":true,"radius":2},
                        {"op":"offset","selection":"rim","by":[0,0,1]}]});
    let m = built(v);
    let mut z = m
        .vertices
        .chunks_exact(8)
        .map(|p| ((p[2] as f64 + m.center[2]) * 100.).round() as i32)
        .collect::<Vec<_>>();
    z.sort();
    assert_eq!(z, vec![-1, -1, -1, -1, 50, 50, 100, 100]);
}

#[test]
fn lattice_uses_bernstein_support_and_masks() {
    let v = cage(json!([
        {"op":"catmullClark","linear":true},
        {"op":"select","name":"top","field":{"y":"position"}},
        {"op":"lattice","grid":[3,2,3],"selection":"top","moves":[[[1,1,1],[0,2,0]]]}
    ]));
    let m = built(v);
    assert_eq!(m.size, [2., 2.5, 2.]);
    rejects(
        cage(json!([{"op":"lattice","grid":[3,2,3],"moves":[[[3,0,1],[0,2,0]]]}])),
        "in-range",
    );
}
