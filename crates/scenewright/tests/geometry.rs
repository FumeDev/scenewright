//! CPU tests of the actual operation, resolution and scene lowering paths.
use scenewright::scene::{
    lower::{lower, View},
    mesh::{build, sample_shape, Built},
    ops::apply,
    Scene, Shape,
};
use serde_json::{json, Value};
use std::sync::Arc;

fn built(value: Value) -> Arc<Built> {
    let shape: Shape = serde_json::from_value(value).unwrap();
    build(&shape).unwrap().unwrap()
}

#[test]
fn loft_interpolation_and_cache() {
    let s = json!({"kind":"loft","sides":16,"interpolation":"cubic","steps":4,"sections":[
        {"z":-1,"width":1,"height":2},{"z":0,"width":2,"height":1},{"z":1,"width":1,"height":1}
    ]});
    let a = built(s.clone());
    assert_eq!(a.size, [2., 2., 2.]);
    assert_eq!(a.indices.len() / 3, 16 * 2 * 8 + 14 * 2);
    assert!(Arc::ptr_eq(&a, &built(s)));
    for v in a.vertices.chunks_exact(8) {
        assert!(v[3] >= 0. && v[3] <= 1. && v[7] >= 0. && v[7] <= 1.);
        assert!((v[4] * v[4] + v[5] * v[5] + v[6] * v[6] - 1.).abs() < 1e-5);
        assert!(v[0] * v[4] + v[1] * v[5] + v[2] * v[6] > 0.);
    }
}

#[test]
fn sweep_concave_caps_follow_turns() {
    let mut s = json!({"kind":"sweep","profile":[[0,0],[0,2],[1,2],[1,1],[2,1],[2,0]],"path":[[0,0,0],[0,0,4]]});
    let m = built(s.clone());
    assert_eq!(m.indices.len() / 3, 20);
    assert_eq!(m.size, [2., 2., 4.]);
    let mut cap_area = 0.;
    for t in m.indices.chunks_exact(3) {
        let v = |i: usize| &m.vertices[t[i] as usize * 8..t[i] as usize * 8 + 8];
        let a = v(0);
        let b = v(1);
        let c = v(2);
        if a[6].abs() > 0.99 {
            let signed = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
            assert!(signed * a[2] > 0.);
            cap_area += signed.abs() * 0.5
        }
    }
    assert_eq!(cap_area, 6.);
    s["path"] = json!([[0, 0, 0], [0, 0, 4], [4, 0, 4], [4, 4, 4]]);
    let m = built(s);
    assert_eq!(m.indices.len() / 3, 44);
    assert!(m.vertices.iter().all(|v| v.is_finite()));
}

#[test]
fn displacement_selection_is_interpolated_across_shared_edges() {
    let scene = apply(
        &Scene::default(),
        &[
            json!({"op":"field","name":"rise","expr":0.3}),
            json!({"op":"add","path":"patch","shape":{"kind":"geometry","source":{"kind":"plane","size":[2,2]},"modifiers":[
                {"op":"select","name":"east","field":{"x":"position"}},
                {"op":"subdivide","levels":2},
                {"op":"displace","field":{"field":"rise"},"selection":"east"}
            ]}}),
        ],
    )
    .unwrap()
    .scene;
    let s = Scene::parse(&scene.to_text()).unwrap();
    let m = build(s.objects["patch"].shape.as_ref().unwrap()).unwrap().unwrap();
    assert_eq!(m.indices.len() / 3, 32);
    assert_eq!(m.vertices.len() / 8, 25);
    for v in m.vertices.chunks_exact(8) {
        assert!((v[1] - 0.15 * v[0]).abs() < 1e-6);
        assert!((v[3] - (v[0] + 1.) / 2.).abs() < 1e-6);
    }
    let updated = apply(&s, &[json!({"op":"field","name":"rise","expr":0.5})]).unwrap();
    assert!((updated.resolved.nodes["patch"].own.unwrap().size()[1] - 0.5).abs() < 1e-6);
}

#[test]
fn adaptive_subdivision_keeps_full_mesh_for_export_motion_and_checks() {
    let a=apply(&Scene::default(),&[
        json!({"op":"add","path":"surface","shape":{"kind":"geometry","source":{"kind":"plane","size":[2,2]},"modifiers":[{"op":"subdivide","levels":4,"pixelSize":8}]}}),
        json!({"op":"camera","name":"main","target":"surface","distance":1000}),
        json!({"op":"render","duration":1,"camera":"main"})
    ]).unwrap();
    let get = |s: &Scene, rest: bool| {
        lower(
            s,
            &View {
                rest,
                ..Default::default()
            },
        )
        .unwrap()["objects"][0]["shape"]["indices"]
            .as_str()
            .unwrap()
            .len()
    };
    let full = get(&a.scene, true);
    assert!(get(&a.scene, false) < full);
    let b = apply(
        &a.scene,
        &[json!({"op":"set","path":"surface","position":{"keys":[[0,[0,0,0]],[1,[1,0,0]]]}})],
    )
    .unwrap();
    assert_eq!(get(&b.scene, false), full);
    assert_eq!(a.resolved.nodes["surface"].own.unwrap().size(), [2., 0., 2.]);
}

#[test]
fn isosurface_is_closed_when_field_stays_inside_domain() {
    let m = built(json!({"kind":"isosurface","size":[2,2,2],"cells":16,"field":{"length":"position"},"level":0.5}));
    assert_eq!(m.size, [1.; 3]);
    let mut counts = std::collections::BTreeMap::new();
    for t in m.indices.chunks_exact(3) {
        for k in 0..3 {
            let (a, b) = (t[k], t[(k + 1) % 3]);
            assert_ne!(a, b);
            *counts.entry((a.min(b), a.max(b))).or_insert(0) += 1;
        }
    }
    assert!(counts.values().all(|n| *n == 2));
    for v in m.vertices.chunks_exact(8) {
        assert!(v[0] * v[4] + v[1] * v[5] + v[2] * v[6] > 0.4);
    }
}

#[test]
fn seeded_area_sampling_preserves_prefix_and_local_space() {
    let shape: Shape = serde_json::from_value(json!({"kind":"mesh",
        "positions":[[0,0,0],[0,0,1],[1,0,0],[4,0,0],[4,0,3],[7,0,0]],"triangles":[[0,1,2],[3,4,5]]}))
    .unwrap();
    let a = sample_shape(&shape, 1024, 987).unwrap();
    assert_eq!(&a[..6], sample_shape(&shape, 6, 987).unwrap());
    assert_ne!(&a[..6], sample_shape(&shape, 6, 988).unwrap());
    let smaller = a.iter().filter(|s| s.position[0] < 0.).count();
    assert!((70..140).contains(&smaller));
    for s in a {
        assert_eq!(s.normal, [0., 1., 0.])
    }
}

#[test]
fn modifiers_on_analytic_shapes_have_valid_normals() {
    for source in [
        json!({"kind":"box","size":[2,2,2],"radius":0.1,"soft":0.2}),
        json!({"kind":"sphere","radius":1}),
        json!({"kind":"cylinder","radius":1,"height":2}),
        json!({"kind":"cone","radius":1,"height":2}),
    ] {
        let m = built(
            json!({"kind":"geometry","source":source,"modifiers":[{"op":"subdivide","smooth":true},{"op":"smooth","amount":0.15}]}),
        );
        for v in m.vertices.chunks_exact(8) {
            assert!(v[0] * v[4] + v[1] * v[5] + v[2] * v[6] > 0., "{source}: {v:?}");
        }
    }
}

#[test]
fn reject_invalid_geometry_in_atomic_batches() {
    for shape in [
        json!({"kind":"sweep","profile":[[0,0],[1,0],[2,0]],"path":[[0,0,0],[0,0,1]]}),
        json!({"kind":"sweep","profile":[[0,0],[1,0],[0,1]],"path":[[0,0,0],[0,0,1],[0,0,0]]}),
        json!({"kind":"loft","sections":[{"z":1,"width":1,"height":1},{"z":1,"width":1,"height":1}]}),
        json!({"kind":"isosurface","field":1,"size":[1,1,1],"cells":4}),
        json!({"kind":"geometry","source":{"kind":"plane","size":[1,1]},"modifiers":[{"op":"subdivide","levels":11}]}),
        json!({"kind":"geometry","source":{"kind":"plane","size":[1,1]},"modifiers":[{"op":"displace","field":"normal"}]}),
        json!({"kind":"geometry","source":{"kind":"plane","size":[1,1]},"modifiers":[{"op":"translate","by":[1,0,0],"selection":"unknown"}]}),
    ] {
        let s = Scene::default();
        let ops = [
            json!({"op":"add","path":"group"}),
            json!({"op":"add","path":"group/test","shape":shape}),
        ];
        assert!(apply(&s, &ops).is_err(), "{shape}");
        assert!(s.objects.is_empty());
    }
}

fn assert_closed(b: &Built) {
    // Vertex indices can split for UVs or shading normals. Count by position.
    let mut map = std::collections::BTreeMap::new();
    let points: Vec<_> = b
        .vertices
        .chunks_exact(8)
        .map(|v| [0, 1, 2].map(|j| (v[j] * 1e6).round() as i64))
        .collect();
    for t in b.indices.chunks_exact(3) {
        for i in 0..3 {
            let a = points[t[i] as usize];
            let b = points[t[(i + 1) % 3] as usize];
            assert_ne!(a, b);
            assert!(map.insert((a, b), 1).is_none(), "duplicated edge: {a:?} {b:?}");
        }
    }
    for (a, b) in map.keys() {
        assert!(map.contains_key(&(*b, *a)), "open edge: {a:?} {b:?}")
    }
}

#[test]
fn convex_bevel_chamfers_feature_edges_and_preserves_watertightness() {
    let m = built(json!({"kind":"geometry","source":{"kind":"box","size":[2,2,2]},"modifiers":[
        {"op":"selectEdges","name":"sharp","minAngle":60},
        {"op":"bevel","width":0.2,"selection":"sharp"}
    ]}));
    assert_eq!(m.size, [2.; 3]);
    assert!(m.indices.len() > 36);
    assert_closed(&m);
    for v in m.vertices.chunks_exact(8) {
        assert!(v[0].abs() + v[1].abs() + v[2].abs() <= 2.70001);
        assert!(v[0] * v[4] + v[1] * v[5] + v[2] * v[6] > 0.9);
    }
}

#[test]
fn extrusion_of_cap_or_face_region_builds_only_a_perimeter_rim() {
    let patch = built(json!({"kind":"geometry","source":{"kind":"plane","size":[1,1]},"modifiers":[
        {"op":"extrude","by":[0,1,0],"cap":true}
    ]}));
    assert_eq!(patch.size, [1.; 3]);
    assert_eq!(patch.indices.len(), 36);
    assert_closed(&patch);
    let raised = built(json!({"kind":"geometry","source":{"kind":"box","size":[1,1,1]},"modifiers":[
        {"op":"extrude","by":[0,1,0],"field":{"y":"normal"}}
    ]}));
    assert_eq!(raised.size, [1., 2., 1.]);
    assert_eq!(raised.indices.len(), 60);
    assert_closed(&raised);
}

#[test]
fn selection_by_boundary_avoids_the_interior() {
    let m = built(json!({"kind":"geometry","source":{"kind":"plane","size":[1,1]},"modifiers":[
        {"op":"subdivide","levels":2},
        {"op":"selectEdges","boundary":true,"name":"rim"},
        {"op":"translate","selection":"rim","by":[0,0.25,0]}
    ]}));
    for v in m.vertices.chunks_exact(8) {
        if v[0].abs().max(v[2].abs()) == 0.5 {
            assert_eq!(v[1], 0.125)
        } else {
            assert_eq!(v[1], -0.125)
        }
    }
}

#[test]
fn documented_geometry_programs_are_executable_and_round_trip() {
    for block in include_str!("../../../GEOMETRY.md").split("```json\n").skip(1) {
        let v: Value = serde_json::from_str(block.split("```").next().unwrap()).unwrap();
        let ops = if v.is_array() {
            v.as_array().unwrap().clone()
        } else {
            vec![json!({"op":"add","path":"sample","shape":v})]
        };
        let a = apply(&Scene::default(), &ops).unwrap();
        let scene = Scene::parse(&a.scene.to_text()).unwrap();
        let payload = lower(&scene, &View::default()).unwrap();
        for object in payload["objects"].as_array().unwrap() {
            assert_eq!(object["shape"]["kind"], "mesh");
            assert!(!object["shape"]["indices"].as_str().unwrap().is_empty());
        }
    }
}

#[test]
fn query_resolves_children_and_instances_and_measures_world_distance() {
    let a=apply(&Scene::default(),&[
        json!({"op":"add","path":"group","position":[5,0,0]}),
        json!({"op":"add","path":"group/panel","shape":{"kind":"plane","size":[1,1]},"position":[-10,0,0]}),
        json!({"op":"add","path":"group/boxes","shape":{"kind":"box","size":[1,1,0.5]},"position":[0,0,0],"scale":[1,2,1],"instances":[{"pos":[0,0,0]},{"pos":[3,0,0]}]})
    ]).unwrap();
    let hit = scenewright::scene::mesh::closest(&a.scene, &a.resolved, "group", [8.15, 3., 0.1]).unwrap();
    assert_eq!(hit.path, "group/boxes");
    assert_eq!(hit.instance, Some(1));
    assert_eq!(hit.inside, Some(false));
    assert_eq!(hit.boundary_distance, None);
    assert!((hit.surface_area - 7.).abs() < 1e-6);
    assert!((hit.distance - 2.).abs() < 1e-6);
    assert!((hit.thickness.unwrap() - 2.).abs() < 1e-6);
    assert_eq!(hit.normal, [0., 1., 0.]);
    assert_eq!(hit.face_normal, hit.normal);
    assert_eq!(hit.curvature, 0.);
    let inner = scenewright::scene::mesh::closest(&a.scene, &a.resolved, "group/boxes", [8., 0., 0.]).unwrap();
    assert_eq!(inner.inside, Some(true));
    assert!((inner.distance - 0.25).abs() < 1e-6);
}

#[test]
fn query_matches_uvs_after_bvh_reordering_and_degenerate_culling() {
    let mut pos = Vec::new();
    let mut uv = Vec::new();
    let mut tris = vec![[0, 1, 1]];
    for i in (0..10).rev() {
        let k = pos.len();
        let x = i * 2;
        pos.extend([[x, 0, 0], [x, 0, 1], [x + 1, 0, 0]]);
        uv.extend([[i, 0], [i, 1], [i + 1, 0]]);
        tris.push([k, k + 1, k + 2]);
    }
    let a = apply(
        &Scene::default(),
        &[json!({"op":"add","path":"tiles","shape":{"kind":"mesh","positions":pos,"uvs":uv,"triangles":tris}})],
    )
    .unwrap();
    for i in 0..10 {
        let hit = scenewright::scene::mesh::closest(&a.scene, &a.resolved, "tiles", [i as f64 * 2. + 0.1, 1., 0.2]).unwrap();
        assert_eq!(hit.triangle, 10 - i);
        assert!((hit.uv[0] - i as f64 - 0.1).abs() < 1e-5);
        assert!((hit.uv[1] - 0.2).abs() < 1e-5);
        assert_eq!(hit.tangent, Some([1., 0., 0.]));
        assert!((hit.boundary_distance.unwrap() - 0.1).abs() < 1e-5);
        assert_eq!(hit.inside, None);
        assert_eq!(hit.thickness, None);
    }
}

#[test]
fn query_curvature_on_sphere_uses_interpolated_normals() {
    let a = apply(
        &Scene::default(),
        &[json!({"op":"add","path":"ball","shape":{"kind":"sphere","radius":2},"position":[0,0,0]})],
    )
    .unwrap();
    let hit = scenewright::scene::mesh::closest(&a.scene, &a.resolved, "ball", [0.8, 0.5, 3.]).unwrap();
    assert!(hit.closed);
    assert!((hit.curvature - 0.5).abs() < 0.025, "{hit:?}");
    assert!((hit.thickness.unwrap() - 4.).abs() < 0.025);
}

#[test]
fn constant_half_density_samples_both_triangles_and_disallows_dynamic_inputs() {
    let mut add = json!({"op":"add","path":"points","shape":{"kind":"sphere","radius":0.01},
        "instances":{"surface":{"kind":"plane","size":[1,1]},"count":2048,"seed":17,"density":0.5}});
    let scene = apply(&Scene::default(), &[add.clone()]).unwrap().scene;
    let rows = scene.objects["points"].rows.as_ref().unwrap();
    let lower = rows.iter().filter(|r| r.pos[0] < r.pos[2]).count();
    assert!((400..620).contains(&lower) && (400..620).contains(&(rows.len() - lower)));
    add["instances"]["density"] = json!({"add":[0.5,"time"]});
    assert!(apply(&Scene::default(), &[add.clone()]).is_err());
    add["instances"]["density"] = json!(1);
    add["instances"]["tint"] = json!("view");
    assert!(apply(&Scene::default(), &[add]).is_err());
}

#[test]
fn instance_placement_considers_individual_supports_and_copies_in_one_batch() {
    let a = apply(
        &Scene::default(),
        &[
            json!({"op":"add","path":"legs","shape":{"kind":"box","size":[1,1,1]},
               "instances":[{"pos":[0,0,0]},{"pos":[4,2,0]}]}),
            json!({"op":"copy","path":"legs","to":"more","step":[0,0,4]}),
            json!({"op":"add","path":"tile","shape":{"kind":"box","size":[0.5,0.5,0.5]},
               "place":{"on":"legs","at":[-2,0]}}),
        ],
    )
    .unwrap();
    assert_eq!(a.resolved.nodes["more"].own.unwrap().center(), [0., 1.5, 4.]);
    assert_eq!(a.resolved.nodes["tile"].own.unwrap().min[1], 1.);
}

#[test]
fn definition_paths_and_extrusion_fields_survive_round_trip() {
    let a = apply(
        &Scene::default(),
        &[
            json!({"op":"field","name":"top","expr":{"y":"normal"}}),
            json!({"op":"define","name":"part","objects":{
                "rise":{"shape":{"kind":"geometry","source":{"kind":"box","size":[1,1,1]},
                    "modifiers":[{"op":"extrude","by":[0,0.2,0],"field":{"field":"top"}}]},
                    "place":{"on":"/base/"}}
            }}),
            json!({"op":"add","path":"base","shape":{"kind":"box","size":[1,1,1]}}),
            json!({"op":"add","path":"part","definition":"part","position":[0,0,0]}),
        ],
    )
    .unwrap();
    let scene = Scene::parse(&a.scene.to_text()).unwrap();
    scene.validate().unwrap();
    let state = scenewright::scene::eval::resolve(&scene).unwrap();
    assert_eq!(state.nodes["part/rise"].rests_on.as_deref(), Some("base"));
    assert!((state.nodes["part/rise"].own.unwrap().max[1] - 2.2).abs() < 1e-6);
}

#[test]
fn invalid_intermediate_placements_fail_without_panicking() {
    for place in [json!({"on":"absent"}), json!({"on":"ground","at":[]}), json!({})] {
        let a = apply(
            &Scene::default(),
            &[
                json!({"op":"add","path":"a","shape":{"kind":"box","size":[1,1,1]},"place":place}),
                json!({"op":"copy","path":"a","to":"b","step":[1,0,0]}),
            ],
        );
        assert!(a.is_err());
    }
}

#[test]
fn instance_sets_cannot_silently_collide_as_one_prototype() {
    let mut set = json!({"op":"add","path":"set","shape":{"kind":"sphere","radius":0.1},"instances":[{"pos":[1,0,0]}]});
    let mut ball = json!({"op":"add","path":"ball","shape":{"kind":"sphere","radius":0.1},"position":[0,1,0]});
    assert!(apply(
        &Scene::default(),
        &[set.clone(), ball.clone(), json!({"op":"settle","path":"ball"})]
    )
    .unwrap_err()
    .0
    .contains("instance set"));
    ball["physics"] = json!({});
    assert!(apply(&Scene::default(), &[set.clone(), ball.clone()])
        .unwrap_err()
        .0
        .contains("instance set"));
    set["physics"] = json!({"body":"none"});
    assert!(apply(&Scene::default(), &[set, ball]).is_ok());
}
