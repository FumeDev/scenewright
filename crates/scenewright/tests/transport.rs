//! Exercise generated renderer graphs, including temporal passes, on a CPU-only machine.
use scenewright::graph::{Graph, NodeKind};
use scenewright::scene::{
    lower::{lower, View},
    ops::apply,
    Scene,
};
use scenewright::script::{run_script, FAST_RENDER, HARDWARE_RAYS};
use scenewright::vector::Fonts;
use scenewright::wgsl::{compile_kernel, KernelKind};
use serde_json::{json, Value};
use std::{fs, sync::atomic::Ordering};

fn example() -> Scene {
    let ops: Vec<Value> =
        serde_json::from_str(include_str!("../../../examples/scenes/transport.ops.json")).unwrap();
    apply(&Scene::default(), &ops).unwrap().scene
}

#[test]
fn material_fields_receive_differentials_without_changing_world_fields() {
    let scene = example();
    let scene = Scene::parse(&scene.to_text()).unwrap();
    let doc = lower(&scene, &View::default()).unwrap();
    let shaders = doc["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|obj| obj["material"]["shader"].as_str())
        .collect::<Vec<_>>()
        .join("\n");
    for text in [
        "filtered_fbm3(",
        "filtered_noise3(",
        "sw_wave_filter(",
        "pt.localDx",
        "pt.localDy",
        ".conductorEta =",
        ".conductorK =",
        ".anisotropy =",
        ".absorption =",
    ] {
        assert!(shaders.contains(text), "{text}");
    }
    let environment = doc["environment"]["shader"].as_str().unwrap();
    assert!(!environment.contains("pt."));
    assert!(!environment.contains("filtered_"));
}

#[test]
fn reject_wrong_channel_shapes() {
    for (key, value) in [
        ("anisotropy", json!([0, 1, 0])),
        ("conductorEta", json!(0.35)),
        ("conductorK", json!(1.23)),
        ("tangent", json!(1)),
        ("absorption", json!(0.2)),
    ] {
        let mut op = json!({"op":"add","path":"sample","shape":{"kind":"sphere","radius":0.5},
            "material":{"channels":{}}});
        op["material"]["channels"][key] = value;
        assert!(apply(&Scene::default(), &[op]).is_err(), "{key}");
    }
}

fn compile_graph(graph: &Graph) {
    for node in &graph.nodes {
        let kind = match &node.kind {
            NodeKind::Image(_) => KernelKind::Image,
            NodeKind::Compute(c) => KernelKind::Compute {
                step: c.step.clone(),
                init: c.init.clone(),
            },
            NodeKind::Draw(d) => {
                let color = d
                    .into
                    .as_deref()
                    .and_then(|id| graph.node(id))
                    .and_then(|root| {
                        if let NodeKind::Draw(other) = &root.kind {
                            Some(other.color)
                        } else {
                            None
                        }
                    })
                    .unwrap_or(d.color);
                KernelKind::Draw { depth_only: !color }
            }
            _ => continue,
        };
        if let Err(errors) = compile_kernel(&kind, node.kind.kernel().unwrap()) {
            panic!("{}: {errors:#?}", node.id);
        }
    }
}

#[test]
fn raster_trace_and_temporal_kernels_compile_with_both_image_projections() {
    let dir = std::env::temp_dir().join(format!("sw-transport-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let mut scene = example();
    scene.dir = dir.clone();
    for (file, color) in [("warm.png", [210u8, 57, 17]), ("cool.png", [12u8, 50, 195])] {
        image::RgbImage::from_pixel(9, 7, image::Rgb(color))
            .save(dir.join(file))
            .unwrap();
    }
    let scene = apply(&scene, &[
        json!({"op":"add","path":"box","shape":{"kind":"box","size":[0.1,0.1,0.1],"radius":0.005},
            "position":[-3,0.05,0],"material":{"image":"warm.png","imageBump":0.0001,"imageSize":0.02}}),
        json!({"op":"add","path":"label","shape":{"kind":"sphere","radius":0.1},"position":[3,0.1,0],
            "material":{"image":"cool.png","imageMap":"uv","channels":{"roughness":{"fbm":[{"mul":["uv",16]},6]}}}}),
        json!({"op":"add","path":"warp","shape":{"kind":"sphere","radius":0.1},"position":[3,0.1,0.5],
            "material":{"channels":{"color":{"cos":{"add":["world",{"noise":"position"}]}},
                "roughness":{"noise":{"mul":["world",{"fbm":["uv",4]}]}}}}}),
    ]).unwrap().scene;
    scene.save(&dir.join("test.scene.json")).unwrap();
    let mut fonts = Fonts::new();
    for (engine, fast, hardware) in [
        ("realtime", false, false),
        ("pathtrace", false, false),
        ("pathtrace", true, false),
        ("pathtrace", true, true),
    ] {
        let file = dir.join(format!("{engine}-{fast}-{hardware}.ts"));
        fs::write(
            &file,
            format!(
                r#"import {{ sceneFilm }} from "scenewright/world";
            export default sceneFilm("./test.scene.json", {{engine:"{engine}"}});"#
            ),
        )
        .unwrap();
        let old_fast = FAST_RENDER.swap(fast, Ordering::Relaxed);
        let old_hw = HARDWARE_RAYS.swap(hardware, Ordering::Relaxed);
        let result = run_script(&file, &mut fonts);
        FAST_RENDER.store(old_fast, Ordering::Relaxed);
        HARDWARE_RAYS.store(old_hw, Ordering::Relaxed);
        let graph = result.unwrap().graph;
        let image = |suffix: &str| {
            let n = graph.nodes.iter().find(|n| n.id.ends_with(suffix)).unwrap();
            let NodeKind::Image(img) = &n.kind else {
                panic!("{} should be an image", n.id);
            };
            img
        };
        let sheet = graph.nodes.iter().find(|n| n.id.ends_with(".pages")).unwrap();
        let NodeKind::Picture(p) = &sheet.kind else { panic!("expected resident pages"); };
        let plan = scenewright::pages::layout(&p.pages,p.budget,8192).unwrap();
        assert_eq!(plan.maps.len(),2);
        for info in plan.maps {
            assert_eq!(info.resident,[9,7]);
            assert_eq!(info.levels,4);
        }
        if fast {
            assert!(image(".age")
                .kernel
                .code
                .contains("abs(visibility - old.g)"));
            assert_eq!(image(".tint").params["watch_shadows"].scalar(0.), 1.);
        }
        compile_graph(&graph);
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn texture_maps_decode_by_role_and_share_registered_tiles() {
    let dir = std::env::temp_dir().join(format!("sw-registered-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    for (name, values) in [
        ("surface", [190u8, 122, 64, 255]),
        ("orm", [173, 55, 21, 193]),
        ("normal", [128, 128, 255, 0]),
    ] {
        image::RgbaImage::from_pixel(7, 5, image::Rgba(values))
            .save(dir.join(format!("{name}.png")))
            .unwrap();
    }
    let start = Scene {
        dir: dir.clone(),
        ..Scene::default()
    };
    let mut ops: Vec<Value> =
        serde_json::from_str(include_str!("../../../examples/scenes/textures.ops.json")).unwrap();
    // Same path used as a color and as raw data requires separate tiles.
    ops.push(json!({"op":"add","path":"emitter","shape":{"kind":"sphere","radius":0.1},
        "position":[0,2,0],"material":{"textures":{"emissive":"surface.png","roughness":"surface.png",
            "metallic":"orm.png","occlusion":{"file":"orm.png","channel":"a"}},
        "channels":{"coat":{"noise":"position"}}}}));
    let scene = apply(&start, &ops).unwrap().scene;
    let file = dir.join("test.scene.json");
    scene.save(&file).unwrap();
    let restored = Scene::load(&file).unwrap();
    assert_eq!(restored.materials, scene.materials);
    let doc = lower(&restored, &View::default()).unwrap();
    let maps = &doc["objects"][0]["material"]["image"]["maps"];
    assert_eq!(maps["orm"]["data"], true);
    assert_eq!(maps["normal"]["data"], true);
    assert_eq!(maps["baseColor"]["data"], false);
    for invalid in [
        json!({"orm":"orm.png","metallic":"surface.png"}),
        json!({"normal":"normal.png","normalScale":-1}),
        json!({"normal":{"file":"normal.png","channel":"r"}}),
        json!({"roughness":{"file":"surface.png","channel":"xy"}}),
        json!({"baseColor":"missing.png"}),
        json!({"occlusionStrength":0.4}),
        json!({}),
    ] {
        let op = json!({"op":"material","name":"invalid","textures":invalid});
        assert!(apply(&start, std::slice::from_ref(&op)).is_err(), "{op}");
    }
    let mut fonts = Fonts::new();
    for engine in ["realtime", "pathtrace"] {
        let script = dir.join(format!("{engine}.ts"));
        fs::write(
            &script,
            format!(
                r#"import {{sceneFilm}} from "scenewright/world";
            export default sceneFilm("./test.scene.json", {{engine:"{engine}"}});"#
            ),
        )
        .unwrap();
        let graph = run_script(&script, &mut fonts).unwrap().graph;
        let mut modes = vec![];
        let mut kernels = String::new();
        for n in &graph.nodes {
            if let NodeKind::Picture(p) = &n.kind {
                modes.extend(p.pages.iter().map(|s|s.data));
            }
            if let Some(k) = n.kind.kernel() {
                kernels.push_str(&k.code);
            }
        }
        modes.sort();
        assert_eq!(modes, vec![false, true, true, true]);
        for expected in [
            "s.occlusion = mix(",
            "s.metallic *= texel",
            "s.roughness *= texel",
            "sw_uv_slope(pt, s.tangent",
            "sw_height_gradient(pt,hx,hy)",
            "s.emissive *= texel",
        ] {
            assert!(kernels.contains(expected), "{engine} missing {expected}");
        }
        compile_graph(&graph);
    }
    fs::remove_dir_all(dir).unwrap();
}
