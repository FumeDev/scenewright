use base64::Engine;
use scenewright::scene::{
    lower::{lower, View},
    ops::apply,
    Scene,
};
use serde_json::{json, Value};

fn raw(s: &Scene, size: [u32; 2]) -> (Vec<[f32; 8]>, Vec<u32>) {
    raw_view(
        s,
        View {
            size: Some(size),
            ..View::default()
        },
    )
}
fn raw_view(s: &Scene, view: View) -> (Vec<[f32; 8]>, Vec<u32>) {
    let doc = lower(s, &view).unwrap();
    let shape = &doc["objects"][0]["shape"];
    assert_eq!(shape["preserveOrigin"], true);
    let read = |k: &str| {
        base64::engine::general_purpose::STANDARD
            .decode(shape[k].as_str().unwrap())
            .unwrap()
    };
    let v = read("vertices")
        .chunks_exact(32)
        .map(|p| {
            std::array::from_fn(|k| f32::from_le_bytes(p[k * 4..k * 4 + 4].try_into().unwrap()))
        })
        .collect();
    let t = read("indices")
        .chunks_exact(4)
        .map(|p| u32::from_le_bytes(p.try_into().unwrap()))
        .collect();
    (v, t)
}
fn primitive(shape: Value, d: Value) -> Scene {
    apply(
        &Scene::default(),
        &[json!({"op":"add","path":"sample","shape":shape,"material":{"displacement":d}})],
    )
    .unwrap()
    .scene
}
fn neutral(shape: Value) -> Vec<[f32; 8]> {
    let s = primitive(shape, json!({"scale":1,"field":0.5,"levels":0}));
    raw(&s, [160, 90]).0
}

#[test]
fn zero_relief_preserves_curved_shading_after_refinement() {
    let s = primitive(
        json!({"kind":"sphere","radius":1}),
        json!({"scale":1,"field":0.5,"levels":2}),
    );
    let (vertices, _) = raw_view(
        &s,
        View {
            rest: true,
            ..View::default()
        },
    );
    assert!(vertices.len() > 30_000);
    for [x, y, z, _, nx, ny, nz, _] in vertices {
        let radius = (x * x + y * y + z * z).sqrt();
        for (p, n) in [(x, nx), (y, ny), (z, nz)] {
            assert!(
                (p / radius - n).abs() < 0.0002,
                "a facet changed the smooth normal"
            );
        }
    }
}
#[test]
fn a_height_gradient_rotates_the_shading_normal() {
    let s = primitive(
        json!({"kind":"plane","size":[1,1]}),
        json!({"scale":0.25,"field":{"x":"uv"},"levels":2}),
    );
    let (vertices, _) = raw(&s, [160, 90]);
    for [_, _, _, _, nx, ny, nz, _] in vertices {
        assert!((nx + 0.25 * ny).abs() < 1e-6 && ny > 0.97 && nz.abs() < 1e-6);
    }
}
#[test]
fn implicit_fixed_topology_fits_the_last_complete_level() {
    let fixed = View {
        rest: true,
        ..View::default()
    };
    let shape = json!({"kind":"plane","size":[1,1]});
    let s = primitive(
        shape.clone(),
        json!({"scale":0.1,"field":1,"maxTriangles":30}),
    );
    let (_, idx) = raw_view(&s, fixed.clone());
    assert_eq!(idx.len() / 3, 8);
    let exact = primitive(
        shape,
        json!({"scale":0.1,"field":1,"maxTriangles":30,"levels":2}),
    );
    assert!(lower(&exact, &fixed)
        .unwrap_err()
        .to_string()
        .contains("maxTriangles"));
}
#[test]
fn box_faces_keep_stage_texture_axes_and_orientation() {
    let vertices = neutral(json!({"kind":"box","size":[2,4,6]}));
    assert_eq!(vertices.len(), 24);
    for [x, y, z, u, nx, ny, nz, v] in vertices {
        let p = [x, y / 2., z / 3.];
        let n = [nx, ny, nz];
        let face = n.iter().position(|v| v.abs() > 0.99).unwrap();
        let i = face * 2 + usize::from(n[face] < 0.);
        let (a, b) = [(2, 1), (1, 2), (0, 2), (2, 0), (1, 0), (0, 1)][i];
        assert_eq!(u, 0.5 + 0.5 * p[a] * n[face]);
        assert_eq!(v, 0.5 - 0.5 * p[b]);
    }
}
#[test]
fn cylinder_and_cone_use_full_height_and_planar_caps() {
    for top in [0., 1., 2.] {
        let shape = if top == 0. {
            json!({"kind":"cone","height":4,"radius":2})
        } else {
            json!({"kind":"cylinder","height":4,"radius":2,"topRadius":top})
        };
        let mut centers = 0;
        for [x, y, z, u, _, ny, _, v] in neutral(shape) {
            let r = if y > 0. { top } else { 2. };
            if ny.abs() > 0.99 {
                assert!(
                    (u - (0.5 + 0.5 * x / r)).abs() < 1e-6
                        && (v - (0.5 + 0.5 * z / r)).abs() < 1e-6
                );
                centers += usize::from(x == 0. && z == 0.);
            } else {
                let (s, c) = (u * std::f32::consts::TAU).sin_cos();
                assert!((x - r * s).abs() < 1e-6 && (z - r * c).abs() < 1e-6);
                assert_eq!(v, if y > 0. { 0. } else { 1. });
            }
        }
        assert_eq!(centers, if top == 0. { 1 } else { 2 });
    }
}
#[test]
fn torus_v_increases_toward_the_top_of_the_tube() {
    use std::f32::consts::TAU;
    for [x, y, z, u, nx, ny, nz, v] in neutral(json!({"kind":"torus","radius":2,"tube":1})) {
        let (s, c) = (u * TAU).sin_cos();
        let (a, b) = (v * TAU).sin_cos();
        for (measured, expected) in [
            (x, (2. + b) * s),
            (y, a),
            (z, (2. + b) * c),
            (nx, b * s),
            (ny, a),
            (nz, b * c),
        ] {
            assert!((measured - expected).abs() < 0.000002);
        }
    }
}
fn study(d: Value) -> Scene {
    apply(
        &Scene::default(),
        &[
            json!({"op":"field","name":"bump","expr":{"x":"uv"}}),
            json!({"op":"add","path":"panel","shape":{"kind":"mesh",
        "positions":[[-1,-1,0],[1,-1,0],[1,1,0],[-1,-1,0],[1,1,0],[-1,1,0]],
        "triangles":[[0,1,2],[3,4,5]],"uvs":[[1,0],[1,0],[1,0],[0,0],[0,0],[0,0]]},
        "position":[0,0,0],"material":{"displacement":d}}),
            json!({"op":"camera","name":"main","position":[0,0,5],"lookAt":[0,0,0],"fov":35}),
            json!({"op":"render","camera":"main"}),
        ],
    )
    .unwrap()
    .scene
}
#[test]
fn both_uv_islands_share_the_same_displaced_seam_even_after_refinement() {
    let scene = study(json!({"field":{"field":"bump"},"scale":0.2,"levels":6,"pixelSize":12}));
    let (vertices, idx) = raw(&scene, [960, 540]);
    let (_, small) = raw(&scene, [160, 90]);
    assert!(small.len() < idx.len() && small.len() > 6);
    assert!(vertices.iter().any(|v| v[2] > 0.09));
    assert!(vertices.iter().any(|v| v[2] < -0.09));
    for v in vertices {
        if v[0] == v[1] {
            assert_eq!(v[2], 0.);
        }
        assert!(v[6] > 0.);
    }
}
#[test]
fn physical_height_changes_silhouette_and_is_budgeted() {
    let scene = study(json!({"field":1,"scale":0.2,"midlevel":0.25,"levels":1}));
    let (v, t) = raw(&scene, [960, 540]);
    assert_eq!(t.len(), 24);
    for p in v {
        assert!((p[2] - 0.15).abs() < 0.00001)
    }
    let bad = study(json!({"field":1,"scale":0.2,"maxTriangles":3}));
    assert!(lower(&bad, &View::default())
        .unwrap_err()
        .to_string()
        .contains("maxTriangles"));
}
#[test]
fn registered_height_uses_channel_and_uv_coordinates() {
    let dir = std::env::temp_dir().join(format!("sw-relief-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    image::RgbaImage::from_pixel(11, 9, image::Rgba([0u8, 255, 100, 127]))
        .save(dir.join("tile.1001.png"))
        .unwrap();
    let mut start = Scene::default();
    start.dir = dir.clone();
    let ops = [
        json!({"op":"add","path":"surface","shape":{"kind":"plane","size":[1,1]},"material":{"imageMap":"uv",
        "textures":{"height":{"file":"tile.<UDIM>.png","channel":"g"}},"displacement":{"scale":0.2,"levels":2}}}),
    ];
    let s = apply(&start, &ops).unwrap().scene;
    let (v, _) = raw(&s, [960, 540]);
    for p in v {
        assert!((p[1] - 0.1).abs() < 0.00001)
    }
    std::fs::remove_dir_all(dir).unwrap();
}
