use scenewright::scene::{mesh::build, ops::apply, Scene};
use serde_json::{json, Value};

fn cube() -> Value {
    json!({"kind":"cage","positions":[
        [-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],
        [-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],
        "faces":[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[3,7,6,2],[0,4,7,3]]})
}
fn scene(shape: Value) -> Scene {
    apply(
        &Scene::default(),
        &[json!({"op":"add","path":"part","shape":shape})],
    )
    .unwrap()
    .scene
}
fn edit(s: &Scene, steps: Value) -> Scene {
    apply(s, &[json!({"op":"editMesh","path":"part","steps":steps})])
        .unwrap()
        .scene
}
fn info(s: &Scene) -> Value {
    s.inspect_mesh("part", None, 12).unwrap()
}
fn inspect(s: &Scene, q: Value) -> Value {
    s.inspect_mesh("part", Some(&q), 12).unwrap()
}
fn fail(s: &Scene, op: Value, want: &str) {
    let before = s.to_text();
    let error = apply(s, &[op]).err().expect("should fail");
    assert!(error.0.contains(want), "{} should contain {want}", error.0);
    assert_eq!(s.to_text(), before);
}
fn rendered(s: &Scene) {
    let shape = s.objects["part"].shape.as_ref().unwrap();
    let m = build(shape).unwrap().unwrap();
    assert!(!m.indices.is_empty());
    assert!(m.vertices.iter().all(|x| x.is_finite()));
    for t in m.indices.chunks_exact(3) {
        let p = |i: usize| &m.vertices[t[i] as usize * 8..][..3];
        let a = [0, 1, 2].map(|i| p(1)[i] - p(0)[i]);
        let b = [0, 1, 2].map(|i| p(2)[i] - p(0)[i]);
        let area = [0, 1, 2].map(|i| a[i] * b[(i + 1) % 3] - a[(i + 1) % 3] * b[i]);
        assert!(area.iter().map(|x| x * x).sum::<f32>() > 1e-20);
    }
}
#[test]
fn inspection_and_predicate_guards() {
    let base = scene(cube());
    let top = inspect(
        &base,
        json!({"where":{"normal":[0,1,0],"angle":0,"area":[3.9,4.1]},"expect":1}),
    );
    assert_eq!(top["items"][0]["id"], "f4");
    assert_eq!(top["items"][0]["neighbors"].as_array().unwrap().len(), 4);
    let e = inspect(
        &base,
        json!({"domain":"edge","where":{"direction":[1,0,0],"y":[0.9,1.1],"dihedral":[89,91]}}),
    );
    assert_eq!(e["matched"], 2);
    assert_eq!(
        inspect(&base, json!({"domain":"vertex","where":{"valence":3}}))["matched"],
        8
    );
    let mut q = json!({"offset":2});
    let page = base.inspect_mesh("part", Some(&q), 2).unwrap();
    assert_eq!(page["nextOffset"], 4);
    q["offset"] = page["nextOffset"].clone();
    assert_eq!(
        base.inspect_mesh("part", Some(&q), 2).unwrap()["nextOffset"],
        Value::Null
    );
    assert!(base
        .inspect_mesh("part", Some(&json!({"where":{"angel":10}})), 3)
        .is_err());
    assert!(base
        .inspect_mesh("part", Some(&json!({"where":{"ids":["f19"]}})), 3)
        .is_err());
    fail(
        &base,
        json!({"op":"editMesh","path":"part","steps":[{"op":"select","name":"bad","where":{"x":[-1,1]},"expect":1}]}),
        "matched 6",
    );
    fail(
        &base,
        json!({"op":"editMesh","path":"part","steps":[{"op":"check","closed":false}]}),
        "closed=false",
    );
}
#[test]
fn named_replay_persists_and_guards_against_stale_edits() {
    let mut shape = cube();
    shape["ops"] = json!([{"op":"editMesh","steps":[
        {"op":"select","name":"lid","where":{"normal":[0,1,0]},"expect":1},
        {"op":"inset","from":"lid","width":0.15,"as":"lip"}
    ]},{"op":"catmullClark","levels":2}]);
    let base = scene(shape);
    let original = info(&base);
    let patch = json!({"op":"editMesh","path":"part","expectRevision":original["revision"],"steps":[
        {"op":"extrude","from":"lip.cap","distance":-0.4,"as":"basin"},
        {"op":"select","name":"outer","where":{"adjacent":"lid","without":["lip"]},"expect":4},
        {"op":"check","closed":true,"minArea":0.0001,"minLength":0.001}
    ]});
    let changed = apply(&base, &[patch.clone()]).unwrap().scene;
    let r = info(&changed);
    assert_eq!(r["features"]["lid"]["count"], 1);
    assert_eq!(r["features"]["basin.rim"]["count"], 4);
    assert_eq!(r["topology"]["faces"], 14);
    assert_eq!(r["finishingOps"], 1);
    assert_ne!(r["revision"], original["revision"]);
    fail(&changed, patch, "stale mesh revision");
    let parsed = Scene::parse(&changed.to_text()).unwrap();
    assert_eq!(r, info(&parsed));
    let before = inspect(&parsed, json!({"where":{"feature":"basin"}}));
    let s = apply(
        &parsed,
        &[
            json!({"op":"editMesh","path":"part","before":"lip","steps":[
                {"op":"select","name":"base","where":{"normal":[0,-1,0]}},
                {"op":"inset","from":"base","width":0.2,"as":"foot"}
            ]}),
        ],
    )
    .unwrap()
    .scene;
    let after = inspect(&s, json!({"where":{"feature":"basin"}}));
    assert_eq!(before["items"][0]["id"], after["items"][0]["id"]);
    assert_eq!(before["items"][0]["center"], after["items"][0]["center"]);
    rendered(&s);
}
#[test]
fn quad_adjacency_and_region_extrusion_are_watertight() {
    let s = edit(
        &scene(cube()),
        json!([
          {"op":"select","domain":"edge","name":"seed","where":{"direction":[1,0,0],"nearest":[0,1,1]},"expect":1},
          {"op":"select","domain":"edge","name":"ring","where":{"ring":"seed"},"expect":4},
          {"op":"select","name":"top","where":{"normal":[0,1,0]},"expect":1},
          {"op":"loopCut","from":"seed","direction":[1,0,0],"at":0.25,"as":"belt"},
          {"op":"check","from":"top","expect":2},
          {"op":"check","from":"ring","expect":8},
          {"op":"select","domain":"edge","name":"chain","where":{"loop":"belt","x":[-0.51,-0.49]},"expect":4},
          {"op":"select","domain":"edge","name":"rim","where":{"rimOf":"top"},"expect":6},
          {"op":"extrude","from":"top","by":[0,0.3,0],"as":"rise"},
          {"op":"check","from":"rise","expect":6,"closed":true},
          {"op":"select","name":"adj","where":{"adjacent":"top"},"expect":6},
          {"op":"mask","from":"rise.rim","name":"upper"},
          {"op":"transform","from":"top","scale":[0.7,1,0.7],"rotation":[0,10,0]},
          {"op":"crease","from":"rise.rim"}
        ]),
    );
    assert_eq!(info(&s)["topology"]["faces"], 16);
    assert_eq!(
        inspect(&s, json!({"domain":"edge","where":{"crease":true}}))["matched"],
        6
    );
    rendered(&s);
}
#[test]
fn selective_bevel_handles_one_two_and_three_edges_at_a_corner() {
    for (filter, n) in [
        (json!({"ids":["e(v4,v5)"]}), 1),
        (json!({"y":[1,1]}), 4),
        (json!({"ids":["e(v4,v5)","e(v4,v7)","e(v0,v4)"]}), 3),
        (json!({}), 12),
    ] {
        for segments in [1, 2, 5] {
            let s = edit(
                &scene(cube()),
                json!([
                    {"op":"select","name":"cut","domain":"edge","where":filter,"expect":n},
                    {"op":"bevel","from":"cut","width":0.12,"segments":segments,"as":"fillet"},
                    {"op":"check","closed":true,"from":"fillet.rails","expect":n*2,"minLength":0.001}
                ]),
            );
            assert_eq!(
                info(&s)["features"]["fillet"]["count"].as_u64().unwrap() >= n * segments,
                true
            );
            rendered(&s);
        }
    }
}
#[test]
fn split_and_dissolve_keep_live_selections() {
    let mut base = cube();
    base["faces"][1] = json!([4, 5, 6]);
    base["faces"].as_array_mut().unwrap().push(json!([4, 6, 7]));
    let s = edit(
        &scene(base),
        json!([
            {"op":"select","name":"front","where":{"normal":[0,0,1]},"expect":2},
            {"op":"select","domain":"edge","name":"seam","where":{"dihedral":[0,0.01]},"expect":1},
            {"op":"dissolve","from":"seam"},
            {"op":"check","from":"front","expect":1},
            {"op":"check","from":"seam","expect":0},
            {"op":"select","domain":"edge","name":"border","where":{"rimOf":"front"}},
            {"op":"crease","from":"border"},
            {"op":"split","from":"border","at":0.5,"as":"new"},
            {"op":"check","from":"border","expect":8,"closed":true}
        ]),
    );
    assert_eq!(info(&s)["topology"]["vertices"], 12);
    assert_eq!(
        inspect(&s, json!({"domain":"edge","where":{"crease":true}}))["matched"],
        8
    );
    rendered(&s);
}
#[test]
fn bridge_hole_fill_and_tombstones() {
    let s = edit(
        &scene(cube()),
        json!([
            {"op":"select","name":"front","where":{"normal":[0,0,1]}},
            {"op":"select","name":"rear","where":{"normal":[0,0,-1]}},
            {"op":"inset","from":"front","width":0.4,"as":"a"},
            {"op":"inset","from":"rear","width":0.4,"as":"b"},
            {"op":"select","name":"openings","where":{"any":["front","rear"]}},
            {"op":"delete","from":"openings"},
            {"op":"check","from":"front","expect":0,"closed":false}
        ]),
    );
    let through = edit(
        &s,
        json!([
            {"op":"bridge","from":"a.rim","to":"b.rim","steps":3,"as":"channel"},
            {"op":"check","from":"channel","expect":12,"closed":true}
        ]),
    );
    let filled = edit(
        &s,
        json!([
            {"op":"select","name":"boundary","domain":"edge","where":{"loop":"a.rim"},"expect":4},
            {"op":"fill","from":"boundary","as":"cover"},
            {"op":"fill","from":"b.rim","as":"plug"},
            {"op":"check","closed":true}
        ]),
    );
    assert_eq!(
        inspect(&filled, json!({"where":{"ids":["f5"]}}))["items"][0]["id"],
        "f5"
    );
    rendered(&through);
    rendered(&filled);
}
#[test]
fn weld_disconnects_duplicate_ids_but_preserves_each_uv() {
    let base = json!({"kind":"cage","positions":[[0,0,0],[1,0,0],[1,1,0],[0,0,0],[1,1,0],[0,1,0]],"faces":[[0,1,2],[3,4,5]],
        "cornerUvs":[[[0,0],[1,0],[1,1]],[[1,0],[1,1],[0,1]]]});
    let s = edit(
        &scene(base),
        json!([
            {"op":"select","domain":"vertex","name":"cracks","expect":6},
            {"op":"weld","from":"cracks","expect":2},
            {"op":"check","from":"cracks","expect":4},
            {"op":"select","name":"pair","where":{"nearest":[0,0,0],"grow":1},"expect":2}
        ]),
    );
    assert_eq!(info(&s)["topology"]["boundaryEdges"], 4);
    rendered(&s);
}

#[test]
fn compact_camera_study_replays_and_lowers() {
    let ops: Vec<Value> =
        serde_json::from_str(include_str!("../../../examples/scenes/editmesh.ops.json")).unwrap();
    let scene = apply(&Scene::default(), &ops).unwrap().scene;
    let s = Scene::parse(&scene.to_text()).unwrap();
    let r = s.inspect_mesh("range/shell", None, 1).unwrap();
    assert_eq!(r["features"]["front"]["count"], 1);
    assert_eq!(r["features"]["recess"]["count"], 4);
    assert_eq!(r["topology"]["closed"], true);
    let doc = scenewright::scene::lower::lower(&s, &Default::default()).unwrap();
    assert!(doc["objects"].as_array().unwrap().len() > 32);
}

#[test]
fn in_place_parameter_edit_replays_downstream_steps_and_exposes_prior_context() {
    let s = edit(
        &scene(cube()),
        json!([
            {"op":"select","name":"top","where":{"normal":[0,1,0]},"expect":1},
            {"op":"inset","from":"top","width":0.2,"as":"lip"},
            {"op":"extrude","from":"lip.cap","distance":0.1,"as":"block"}
        ]),
    );
    let q = inspect(
        &s,
        json!({"where":{"feature":"top"},"before":"block","recipe":true}),
    );
    assert_eq!(q["steps"], 2);
    assert_eq!(q["recipe"][2]["distance"], 0.1);
    let patch = json!({"op":"editMesh","path":"part","expectRevision":q["revision"],"patch":{"lip":{"width":0.55},"block":{"distance":0.2}}});
    let changed = apply(&s, &[patch]).unwrap().scene;
    let cap = inspect(&changed, json!({"where":{"feature":"block.cap"}}));
    assert_eq!(cap["totalSteps"], 3);
    assert_eq!(cap["items"][0]["id"], "f4");
    assert_eq!(cap["items"][0]["center"], json!([0., 1.2, 0.]));
    assert!((cap["items"][0]["area"].as_f64().unwrap() - 0.81).abs() < 1e-7);
    fail(
        &s,
        json!({"op":"editMesh","path":"part","patch":{"top":{"where":{"sides":4}}}}),
        "matched 6",
    );
    fail(
        &s,
        json!({"op":"editMesh","path":"part","patch":{"top":{"name":"roof"}}}),
        "identity",
    );
    fail(
        &s,
        json!({"op":"editMesh","path":"part","patch":{"lip":{"width":2}}}),
        "decrease width",
    );
}

#[test]
fn bindings_and_copies_do_not_lose_the_recipe() {
    let mut c = cube();
    c["ops"] = json!([{"op":"select","name":"mask","field":{"field":"falloff"}}]);
    let s = apply(
        &Scene::default(),
        &[
            json!({"op":"field","name":"falloff","expr":{"y":"position"}}),
            json!({"op":"add","path":"part","shape":c}),
        ],
    )
    .unwrap()
    .scene;
    let patch = json!({"op":"editMesh","path":"part","expectRevision":info(&s)["revision"],"steps":[
        {"op":"select","name":"top","where":{"normal":[0,1,0]}},
        {"op":"inset","from":"top","width":0.2,"as":"lip"}
    ]});
    let changed = apply(
        &s,
        &[
            patch,
            json!({"op":"copy","path":"part","to":"twin","position":[5,0,0]}),
        ],
    )
    .unwrap()
    .scene;
    let reread = Scene::parse(&changed.to_text()).unwrap();
    assert_eq!(info(&reread)["steps"], 2);
    assert_eq!(
        info(&reread)["revision"],
        reread.inspect_mesh("twin", None, 0).unwrap()["revision"]
    );
    assert!(!reread.to_text().contains("dependencies"));
}

#[test]
fn curved_corner_caps_never_fold_over_the_edge_strips() {
    let s = edit(
        &scene(cube()),
        json!([
           {"op":"select","domain":"edge","name":"all"},
           {"op":"bevel","from":"all","as":"round","width":0.2,"segments":8}
        ]),
    );
    let q = inspect(&s, json!({"where":{"feature":"round.caps"}}));
    for f in q["items"].as_array().unwrap() {
        let score = (0..3)
            .map(|j| f["normal"][j].as_f64().unwrap() * f["center"][j].as_f64().unwrap())
            .sum::<f64>();
        assert!(score > 0., "inverted cap {f}");
    }
}

#[test]
fn preview_uses_every_selected_element_before_pagination_and_obeys_the_replay_cursor() {
    let base = scene(cube());
    let selected = edit(
        &base,
        json!([
            {"op":"select","name":"front","where":{"normal":[0,0,1],"angle":1},"expect":1},
            {"op":"inset","from":"front","width":0.2,"as":"rim"}
        ]),
    );
    let q = json!({"domain":"edge","before":"rim","where":{"rimOf":"front"},"expect":4});
    let (report, preview) = selected
        .inspect_mesh_preview("part", Some(&q), 0, true)
        .unwrap();
    assert_eq!(report["matched"], 4);
    assert_eq!(report["items"], json!([]));
    assert_eq!(report["topology"]["faces"], 6);
    assert_eq!(report, selected.inspect_mesh("part", Some(&q), 0).unwrap());
    let preview = preview.unwrap();
    assert_eq!(preview.dimensions(), (960, 540));
    let orange = |p: &image::Rgb<u8>| p[0] > 220 && p[1] < 165 && p[2] < 85;
    assert!(preview.pixels().filter(|p| orange(p)).count() > 1400);
    let (_, after) = selected
        .inspect_mesh_preview(
            "part",
            Some(&json!({"where":{"feature":"rim.cap"}})),
            1,
            true,
        )
        .unwrap();
    assert_ne!(preview.as_raw(), after.unwrap().as_raw());
    let invalid = json!({"domain":"vertex","expect":400});
    assert!(selected
        .inspect_mesh_preview("part", Some(&invalid), 0, true)
        .is_err());
}
