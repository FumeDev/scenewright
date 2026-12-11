//! Compile both lighting paths through the real script runtime and Naga without a GPU.
use scenewright::graph::NodeKind;
use scenewright::scene::{
    lower::{lower, View},
    ops::apply,
    Scene,
};
use scenewright::script::run_script;
use scenewright::vector::Fonts;
use scenewright::wgsl::{compile_kernel, KernelKind};
use serde_json::json;

fn layered() -> Scene {
    apply(&Scene::default(), &[
        json!({"op":"world","environment":{"field":{"add":[[0.5,0.6,0.7],{"mul":["position",0.1]}]},"intensity":2,"rotation":30},
               "volume":{"scattering":0.03,"absorption":0.01,"radius":3,"field":{"noise":"position"}}}),
        json!({"op":"material","name":"a","color":"#234","coat":{"weight":0.6},"channels":{"height":{"mul":[0.0002,{"noise":{"mul":["position",400]}}]},"roughness":{"noise":"position"}}}),
        json!({"op":"material","name":"b","color":[0.3,0.4,0.5],"emissive":[0.5,0.2,0.3],"metallic":0.9}),
        json!({"op":"material","name":"ab","mix":{"a":"a","b":"b","weight":{"noise":"position"}}}),
        json!({"op":"add","path":"sample","shape":{"kind":"sphere","radius":0.7},
          "material":{"color":"#102233","coat":{"weight":0.7,"roughness":0.12,"ior":1.7},"channels":{"roughness":{"noise":"position"}}}}),
        json!({"op":"add","path":"test","shape":{"kind":"sphere","radius":0.5},"position":[2,0.5,0],
          "material":{"mix":{"a":"ab","b":"a","weight":0.4},"coat":{"ior":1.45},"channels":{"coat":{"noise":"position"}}}}),
    ]).unwrap().scene
}

#[test]
fn transport_coefficients_and_spatial_domains_survive_round_trip() {
    let scene = layered();
    let copy = Scene::parse(&scene.to_text()).unwrap();
    assert_eq!(scene.world, copy.world);
    let lowered = lower(&copy, &View::default()).unwrap();
    assert!(lowered["environment"]["shader"]
        .as_str()
        .unwrap()
        .contains("fn radiance("));
    assert!(lowered["fog"]["shader"]["code"]
        .as_str()
        .unwrap()
        .contains("fn fog_density("));
    assert_eq!(lowered["fog"]["density"], 0.04);
    assert_eq!(lowered["fog"]["color"], json!([0.75, 0.75, 0.75]));
    assert_eq!(lowered["objects"][0]["material"]["coat"]["ior"], 1.7);
    let m = &lowered["objects"][1]["material"];
    assert_eq!(m["sampleEmission"], true);
    // Two children, one shared subgraph, one root.
    assert_eq!(
        m["shader"].as_str().unwrap().matches("var swLayer").count(),
        4
    );
    assert!(m["shader"]
        .as_str()
        .unwrap()
        .contains("swLayer3.coatIor = 1.45"));
    let mut changed = copy.clone();
    changed.materials.get_mut("a").unwrap().color = Some(json!("#fff"));
    let after = lower(&changed, &View::default()).unwrap();
    assert_ne!(after["objects"][1]["material"]["shader"], m["shader"]);
    assert!(after["objects"][1]["material"]["shader"]
        .as_str()
        .unwrap()
        .contains("swLayer0.color = vec3f(1.0, 1.0, 1.0)"));
}

#[test]
fn invalid_transport_fails_before_rendering() {
    for op in [
        json!({"op":"world","environment":{"field":2}}),
        json!({"op":"world","environment":{"field":[1,1,1],"image":"missing.hdr"}}),
        json!({"op":"world","volume":{"scattering":-1,"absorption":2}}),
        json!({"op":"world","volume":{"absorption":2,"anisotropy":1}}),
        json!({"op":"world","volume":{"absorption":2,"field":[1,0,1]}}),
        json!({"op":"material","name":"layer","coat":{"weight":1.5}}),
        json!({"op":"material","name":"layer","base":"glass","coat":{}}),
    ] {
        assert!(
            apply(&Scene::default(), std::slice::from_ref(&op)).is_err(),
            "{op}"
        );
    }
}

#[test]
fn lighting_kernels_compile() {
    let dir = std::env::temp_dir().join(format!("sw-light-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let scene = layered();
    let file = dir.join("light.scene.json");
    scene.save(&file).unwrap();
    let mut fonts = Fonts::new();
    for engine in ["pathtrace", "realtime"] {
        let film = dir.join(format!("{engine}.ts"));
        std::fs::write(
            &film,
            format!(
                r#"import {{ sceneFilm }} from "scenewright/world";
            export default sceneFilm("./light.scene.json", {{ engine: "{engine}" }});"#
            ),
        )
        .unwrap();
        let graph = run_script(&film, &mut fonts).unwrap().graph;
        assert!(graph
            .nodes
            .iter()
            .any(|node| node.id == "scene.environment.map"));
        for node in &graph.nodes {
            let kind = match &node.kind {
                NodeKind::Image(_) => KernelKind::Image,
                NodeKind::Compute(c) => KernelKind::Compute {
                    step: c.step.clone(),
                    init: c.init.clone(),
                },
                NodeKind::Draw(d) => {
                    let owner = d
                        .into
                        .as_deref()
                        .and_then(|r| graph.node(r))
                        .map(|n| &n.kind);
                    let color = if let Some(NodeKind::Draw(root)) = owner {
                        root.color
                    } else {
                        d.color
                    };
                    KernelKind::Draw { depth_only: !color }
                }
                _ => continue,
            };
            if let Err(errors) = compile_kernel(&kind, node.kind.kernel().unwrap()) {
                panic!("{}: {errors:#?}", node.id);
            }
        }
        std::fs::remove_file(film).unwrap();
    }
    std::fs::remove_file(file).unwrap();
    std::fs::remove_dir(dir).unwrap();
}

#[test]
fn programmable_emitter_example_is_replayable() {
    let ops: serde_json::Value =
        serde_json::from_str(include_str!("../../../examples/scenes/radiance.ops.json")).unwrap();
    let scene = apply(&Scene::default(), ops.as_array().unwrap())
        .unwrap()
        .scene;
    let lowered = lower(&scene, &View::default()).unwrap();
    let rim = lowered["objects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["id"] == "/rim")
        .unwrap();
    assert_eq!(rim["material"]["sampleEmission"], true);
}

#[test]
fn mixes_reject_bad_inputs_and_cycles() {
    for (mix, error) in [
        (json!({"a":"a","b":"b","weight":0.3}), "cycle"),
        (
            json!({"a":"absent","b":"b","weight":0}),
            "unknown mix material",
        ),
        (json!({"a":"b","b":"b","weight":[1,1,1]}), "scalar field"),
        (
            json!({"a":"b","b":"glassChild","weight":0.4}),
            "opaque materials",
        ),
    ] {
        let err = apply(
            &Scene::default(),
            &[
                json!({"op":"material","name":"b","color":"#654321"}),
                json!({"op":"material","name":"glassChild","base":"glass"}),
                json!({"op":"material","name":"a","mix":mix}),
            ],
        )
        .unwrap_err()
        .0;
        assert!(err.contains(error), "{err}");
    }
}

#[test]
fn height_gradients_validate_their_domain_and_scale() {
    let s = layered();
    for patch in [
        json!({"op":"material","name":"a","heightStep":0}),
        json!({"op":"material","name":"a","channels":{"height":"position"}}),
        json!({"op":"material","name":"a","channels":{"height":{"x":"world"}}}),
        json!({"op":"material","name":"a","channels":{"height":0.01,"normal":"normal"}}),
        json!({"op":"material","name":"a","channels":{"transmission":0.5}}),
    ] {
        assert!(apply(&s, &[patch.clone()]).is_err(), "{patch}");
    }
    let low = lower(&s, &View::default()).unwrap();
    let shader = low["objects"][1]["material"]["shader"].as_str().unwrap();
    assert!(shader.contains("object_turn * (vec3f("));
    assert_eq!(shader.matches("pt.local + vec3f").count(), 3);
    assert_eq!(shader.matches("pt.local - vec3f").count(), 3);
}
