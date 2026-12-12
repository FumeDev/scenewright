//! Scoped geometry programs through scene edits, cache, mesh and scene lowering.
use scenewright::scene::{
    lower::{lower, View},
    mesh::{build, Built},
    ops::apply,
    Scene, Shape,
};
use serde_json::{json, Value};
use std::sync::Arc;

fn plane(modifiers: Value) -> Shape {
    serde_json::from_value(
        json!({"kind":"geometry","source":{"kind":"plane","size":[1,1]},"modifiers":modifiers}),
    )
    .unwrap()
}
fn mesh(ops: Value) -> Arc<Built> {
    build(&plane(ops)).unwrap().unwrap()
}
fn near(x: f64, y: f64) {
    assert!((x - y).abs() < 1e-6, "expected {x} ~= {y}");
}

#[test]
fn nested_scopes_bind_named_fields_without_serializing_the_expansion() {
    let source = plane(json!([
        {"op":"repeat","name":"row","mode":"copies","count":2,"body":[
            {"op":"repeat","name":"cell","mode":"copies","count":3,"body":[
                {"op":"transform","by":[{"mul":[{"iteration":"index"},2]},
                    {"mul":[{"iteration":"row.fraction"},{"field":"rise"}]},
                    {"mul":[{"iteration":"row.index"},{"iteration":"count"}]}]},
                {"op":"displace","direction":[0,1,0],"field":{"mul":[{"iteration":"cell.phase"},{"field":"rise"}]}}
            ]}
        ]}
    ]));
    let result = apply(
        &Scene::default(),
        &[
            json!({"op":"field","name":"rise","expr":3}),
            json!({"op":"add","path":"tiles","shape":source}),
        ],
    )
    .unwrap();
    let text = result.scene.to_text();
    assert!(!text.contains("dependencies"));
    assert_eq!(text.matches("\"iteration\"").count(), 5);
    let loaded = Scene::parse(&text).unwrap();
    assert_eq!(text, loaded.to_text());
    let first = build(loaded.objects["tiles"].shape.as_ref().unwrap())
        .unwrap()
        .unwrap();
    assert_eq!(first.indices.len(), 36);
    assert_eq!(first.vertices.len(), 8 * 4 * 6);
    for (i, v) in first.vertices.chunks_exact(8).enumerate() {
        let cell = i / 4;
        near(
            v[0] as f64 + first.center[0],
            (cell % 3) as f64 * 2. + v[3] as f64 - 0.5,
        );
        near(v[1] as f64 + first.center[1], cell as f64);
        near(
            v[2] as f64 + first.center[2],
            (cell / 3) as f64 * 3. + v[7] as f64 - 0.5,
        );
    }
    let revised = apply(&loaded, &[json!({"op":"field","name":"rise","expr":1.5})]).unwrap();
    near(revised.resolved.nodes["tiles"].own.unwrap().size()[1], 2.5);
    near(first.size[1], 5.);
}

#[test]
fn iterate_refreshes_local_masks_and_retains_the_final_one() {
    let r = mesh(json!([
        {"op":"select","name":"whole","field":1},
        {"op":"repeat","count":3,"body":[
            {"op":"select","name":"lift","field":{"iteration":"fraction"}},
            {"op":"transform","selection":"lift","by":[0,1,0]}
        ]},
        {"op":"translate","selection":"lift","by":[2,0,0]},
        {"op":"translate","selection":"whole","by":[0,0,-2]}
    ]));
    assert_eq!(r.center, [2., 1.5, -2.]);
    assert_eq!(r.indices.len(), 6);
}

#[test]
fn trail_carries_the_previous_result_and_preserves_source_uvs() {
    let r = mesh(
        json!([{"op":"repeat","mode":"trail","keepSource":true,"count":3,"body":[
            {"op":"transform","scale":0.5,"by":[1,0,0]}
        ]}]),
    );
    assert_eq!(r.indices.len(), 24);
    assert_eq!(r.vertices.len(), 8 * 16);
    for (k, v) in r.vertices.chunks_exact(8).enumerate() {
        let scale = 0.5f64.powi((k / 4) as i32);
        near(
            v[0] as f64 + r.center[0],
            2. * (1. - scale) + scale * (v[3] as f64 - 0.5),
        );
        near(v[2] as f64 + r.center[2], scale * (v[7] as f64 - 0.5));
    }
}

#[test]
fn branch_handles_partial_masks_and_condition_per_copy() {
    let r = mesh(json!([{"op":"repeat","mode":"copies","count":2,"body":[
        {"op":"choose","condition":{"iteration":"fraction"},
            "then":[{"op":"branch","paths":[[],[
                {"op":"select","name":"tip","field":0.7},{"op":"subdivide"}
            ]]}],
            "otherwise":[{"op":"translate","by":[0,-2,0]}]}
    ]},{"op":"translate","selection":"tip","by":[0,10,0]}]));
    assert_eq!(r.indices.len(), (2 + 2 + 8) * 3);
    near(r.center[1], 2.5);
    near(r.size[1], 9.);
    for (k, v) in r.vertices.chunks_exact(8).enumerate() {
        near(
            v[1] as f64 + r.center[1],
            if k < 4 {
                -2.
            } else if k < 8 {
                0.
            } else {
                7.
            },
        );
    }
}

#[test]
fn transform_accepts_a_spatial_field_and_rebuilds_normals() {
    let r = mesh(json!([
        {"op":"transform","rotation":[0,90,0],"pivot":[1,0,0],"scale":[2,1,1]},
        {"op":"transform","by":[0,{"x":"position"},0]}
    ]));
    near(r.center[0], 1.);
    near(r.center[1], 1.);
    near(r.center[2], 2.);
    near(r.size[2], 2.);
    for v in r.vertices.chunks_exact(8) {
        near(v[0] as f64, v[1] as f64);
        near(v[4] as f64, -0.5f64.sqrt());
        near(v[5] as f64, 0.5f64.sqrt());
    }
}

#[test]
fn mixed_shading_branches_keep_inverse_transpose_normals() {
    let shape: Shape = serde_json::from_value(json!({"kind":"geometry",
        "source":{"kind":"patch","degree":[2,1],"steps":[2,1],
         "control":[[[1,0,0],[1,1,0],[0,1,0]],[[1,0,1],[1,1,1],[0,1,1]]],
         "weights":[[1,0.7071067811865476,1],[1,0.7071067811865476,1]]},
        "modifiers":[{"op":"branch","paths":[
            [{"op":"transform","scale":[2,1,1]}],
            [{"op":"displace","field":3,"direction":[0,0,1]}]
        ]}]
    }))
    .unwrap();
    let r = build(&shape).unwrap().unwrap();
    assert_eq!(r.indices.len(), 8 * 3);
    let mut matched = false;
    for v in r.vertices.chunks_exact(8) {
        near((v[4] * v[4] + v[5] * v[5] + v[6] * v[6]) as f64, 1.);
        if v[2] < 0. && (v[3] - 0.5).abs() < 1e-5 {
            near(v[4] as f64, 1. / 5f64.sqrt());
            near(v[5] as f64, 2. / 5f64.sqrt());
            matched = true;
        }
    }
    assert!(matched);
}

#[test]
fn loops_are_bounded_and_errors_identify_the_iteration() {
    let invalid = |ops: Value, expected: &str| {
        let message = build(&plane(ops)).err().expect("invalid program accepted");
        assert!(message.contains(expected), "{message} expected {expected}");
    };
    invalid(
        json!([{"op":"repeat","count":4097,"body":[{"op":"transform"}]}]),
        "4096",
    );
    invalid(
        json!([{"op":"repeat","count":1,"body":[]}]),
        "nonempty body",
    );
    invalid(json!([{"op":"branch","paths":[[]]}]), "paths");
    invalid(
        json!([{"op":"choose","condition":{"x":"position"},"then":[]}]),
        "constant scalar",
    );
    invalid(
        json!([{"op":"repeat","count":2,"body":[{"op":"transform","scale":{"sub":[1,{"iteration":"fraction"}]}}]}]),
        "iteration 1",
    );
    invalid(
        json!([{"op":"repeat","count":2,"body":[{"op":"select","name":"f","field":{"iteration":"other.index"}}]}]),
        "no active repeat",
    );
    let mut body = json!([{"op":"transform"}]);
    for _ in 0..9 {
        body = json!([{"op":"repeat","count":1,"body":body}]);
    }
    invalid(body, "eight levels");
    invalid(
        json!([{"op":"repeat","count":4096,"body":[{"op":"repeat","count":128,"body":[{"op":"translate","by":[0,0,0]}]}]}]),
        "65536",
    );
}

#[test]
fn spiral_light_is_a_single_compact_program_and_lowers_to_full_mesh() {
    let ops: Vec<Value> = serde_json::from_str(include_str!(
        "../../../examples/scenes/spiral-light.ops.json"
    ))
    .unwrap();
    let result = apply(&Scene::default(), &ops).unwrap();
    let loaded = Scene::parse(&result.scene.to_text()).unwrap();
    let geometry = build(loaded.objects["lamp/slats"].shape.as_ref().unwrap())
        .unwrap()
        .unwrap();
    assert_eq!(geometry.indices.len(), 3 * (3 * 8 * 2 + 12) * 80);
    near(geometry.size[1], 0.36);
    let wire = lower(&loaded, &View::default()).unwrap();
    let largest = wire["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|o| o["shape"]["indices"].as_str())
        .map(str::len)
        .max()
        .unwrap();
    assert!(largest >= geometry.indices.len() * 4);
}
