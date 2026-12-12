//! Transmitted sunlight, spectral sampling, and refractive photon transport.
use scenewright::{
    exec::{Engine, Program},
    graph::NodeKind,
    perceive::capture,
    scene::{
        lower::{lower, View},
        ops::apply,
        Scene,
    },
    script::{run_script, FAST_RENDER, HARDWARE_RAYS},
    vector::Fonts,
    wgsl::{compile_kernel, KernelKind},
};
use serde_json::json;
use std::{
    fs,
    path::PathBuf,
    sync::{atomic::Ordering, Mutex},
};

static BACKEND: Mutex<()> = Mutex::new(());
fn folder(test: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("sw-lightpath-{}-{test}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn receiver_radius_and_photon_budget_are_checked_and_round_trip() {
    let op = |value| json!({"op":"render","caustics":value});
    for c in [
        json!({}),
        json!({"radius":0}),
        json!({"radius":0.002,"photons":3}),
        json!({"radius":0.02,"photons":2097153}),
        json!({"radius":0.02,"photones":1024}),
    ] {
        assert!(apply(&Scene::default(), &[op(c)]).is_err());
    }
    let value = json!({"radius":0.002,"photons":131072});
    let scene=apply(&Scene::default(),&[
        json!({"op":"add","path":"lens","shape":{"kind":"sphere","radius":0.1},"material":"glass"}),
        op(value.clone())
    ]).unwrap().scene;
    let restored = Scene::parse(&scene.to_text()).unwrap();
    assert_eq!(
        lower(&restored, &View::default()).unwrap()["caustics"],
        value
    );
    let off = apply(&restored, &[op(json!(null))]).unwrap().scene;
    assert!(off.render.caustics.is_none());
}

const PANE: &str = r##"
import {stage, box, video, orbit, key, wgsl} from "scenewright/std";
export default video({size:[96,80],duration:1,fps:24},()=>stage([
    box({ id:"receiver",size:[20,0.1,20],position:[0,-0.05,0],color:key([0,[1,1,1]]),ior:1 }),
    box({ id:"pane",size:[1.2,THICKNESS,1.2],position:[0,1.25,0],material:"glass",
        color:key([0,[1,1,1]]), roughness:0.001, ior:1.5,
        shader:wgsl`fn surface(pt: SurfacePoint, base: Surface) -> Surface {
            var m=base; m.absorption=vec3f(4.0,2.0,0.0); m.abbe=ABBE; return m;
        }`}),
],{
    render:"pathtrace",samples:8,tonemap:false,denoise:false,ground:false,clamp:0,bounces:0,
    lighting:"sunset",sun:{azimuth:0,elevation:89.99,size:0.08,color:[1,1,1],intensity:1},
    ambient:{sky:[0,0,0],ground:[0,0,0]}, camera:orbit({target:[0,0,0],azimuth:0,elevation:28,distance:3,fov:12}),
    EXTRA
}));
"##;

#[test]
fn glass_transport_and_photon_graph_compile_on_both_backends() {
    let _guard = BACKEND.lock().unwrap();
    let dir = folder("compile");
    let mut fonts = Fonts::new();
    for (hardware, fast) in [(false, false), (true, false), (false, true), (true, true)] {
        let file = dir.join(format!("shot-{hardware}-{fast}.ts"));
        fs::write(&file,PANE.replace("ABBE","43.0").replace("THICKNESS","0.2").replace("EXTRA",
            "caustics:{radius:0.07,photons:4096},fog:{density:0.06,shader:wgsl`fn fog_density(p: vec3f,t:f32)->f32 {return 0.5;}`}")).unwrap();
        let old_hw = HARDWARE_RAYS.swap(hardware, Ordering::Relaxed);
        let old_fast = FAST_RENDER.swap(fast, Ordering::Relaxed);
        let result = run_script(&file, &mut fonts);
        HARDWARE_RAYS.store(old_hw, Ordering::Relaxed);
        FAST_RENDER.store(old_fast, Ordering::Relaxed);
        let g = result.unwrap().graph;
        let mut traced = false;
        for n in &g.nodes {
            let k = match &n.kind {
                NodeKind::Compute(c) => {
                    if n.id.ends_with(".photon-trace") {
                        assert!(c.stateless);
                        assert!(c.kernel.code.contains("const TR_DISPERSE = true;"));
                        assert!(c.kernel.code.contains("fn tr_deposit("));
                        traced = true;
                    }
                    KernelKind::Compute {
                        step: c.step.clone(),
                        init: c.init.clone(),
                    }
                }
                NodeKind::Image(_) => KernelKind::Image,
                _ => continue,
            };
            if let Err(e) = compile_kernel(&k, n.kind.kernel().unwrap()) {
                panic!("{}: {e:#?}", n.id);
            }
        }
        assert!(traced);
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn gpu_beer_lambert_shadow_and_refracted_flux_agree_for_a_parallel_slab() {
    let _guard = BACKEND.lock().unwrap();
    let dir = folder("slab");
    let mut engine = Engine::new().unwrap();
    let old = HARDWARE_RAYS.load(Ordering::Relaxed);
    for (step, (thickness, photons, hard)) in
        [(0.2, false, false), (0.4, false, true), (0.2, true, true)]
            .into_iter()
            .enumerate()
    {
        let path = dir.join(format!("slab-{step}.ts"));
        let extra = if photons {
            "caustics:{radius:0.07,photons:65536}"
        } else {
            ""
        };
        fs::write(
            &path,
            PANE.replace("ABBE", "0.0")
                .replace("THICKNESS", &thickness.to_string())
                .replace("EXTRA", extra),
        )
        .unwrap();
        HARDWARE_RAYS.store(hard && engine.gpu.ray_query, Ordering::Relaxed);
        let result = run_script(&path, &mut engine.fonts);
        HARDWARE_RAYS.store(old, Ordering::Relaxed);
        let mut program = Program::compile(&mut engine, result.unwrap().graph, 1.).unwrap();
        program.render_frame(&mut engine, 0).unwrap();
        let img = capture(&engine, &program, None).unwrap();
        let mut got = [0.; 3];
        for y in 29..51 {
            for x in 33..63 {
                for (k, v) in got.iter_mut().enumerate() {
                    *v += img.linear[y * 96 + x][k] as f64 / (22. * 30.);
                }
            }
        }
        for (k, sigma) in [4., 2., 0.].into_iter().enumerate() {
            // Normal incidence. Both boundaries lose four percent, then extinction in the interior.
            let want = 3. / std::f64::consts::PI * 0.96 * 0.96 * f64::exp(-sigma * thickness);
            assert!(
                (got[k] / want - 1.).abs() < if photons { 0.09 } else { 0.015 },
                "photon mode {photons}, {thickness}m, channel {k}: got {got:?}, want {want}"
            );
        }
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn optics_example_lowers_and_compiles_with_dispersion_and_world_radiance() {
    let _guard = BACKEND.lock().unwrap();
    let dir = folder("optics");
    let path =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../examples/scenes/optics.ops.ts");
    let ops = scenewright::script::run_operations(&path).unwrap();
    let scene = apply(&Scene::default(), ops.as_array().unwrap())
        .unwrap()
        .scene;
    let doc = lower(&scene, &View::default()).unwrap();
    assert!(doc["caustics"]["photons"].as_u64().unwrap() >= 65536);
    assert!(doc["environment"]["shader"]
        .as_str()
        .unwrap()
        .contains("radiance("));
    scene.save(&dir.join("optics.scene.json")).unwrap();
    let path = dir.join("study.ts");
    fs::write(
        &path,
        r#"import {sceneFilm} from "scenewright/world";
    export default sceneFilm("./optics.scene.json",{engine:"pathtrace"});"#,
    )
    .unwrap();
    let graph = run_script(&path, &mut Fonts::new()).unwrap().graph;
    let mut shooter = false;
    for n in graph.nodes {
        let kind = match &n.kind {
            NodeKind::Compute(c) => {
                if c.step == "tr_shoot" {
                    assert!(c.kernel.code.contains("const TR_DISPERSE = true;"));
                    shooter = true;
                }
                KernelKind::Compute {
                    step: c.step.clone(),
                    init: c.init.clone(),
                }
            }
            NodeKind::Image(_) => KernelKind::Image,
            _ => continue,
        };
        if let Err(e) = compile_kernel(&kind, n.kind.kernel().unwrap()) {
            panic!("{}: {e:#?}", n.id);
        }
    }
    assert!(shooter);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn optical_tables_reject_ambiguous_values_and_bad_units() {
    let curve = json!([[380, 1.55], [470, 1.53], [710, 1.49]]);
    for channels in [
        json!({"absorption":{"spectrum":[[380,-0.001],[690,1]]}}),
        json!({"color":{"spectrum":[[380,0.5],[680,1.01]]}}),
        json!({"absorption":{"spectrum":[[380,0.5],[380.0000001,1]]}}),
        json!({"ior":{"spectrum":curve},"abbe":40}),
        json!({"ior":{"spectrum":[[380,0.5],[680,2.4]]}}),
        json!({"ior":{"spectrum":[[680,1.5],[470,1.6]]}}),
        json!({"roughness":{"spectrum":curve}}),
        json!({"emissive":{"spectrum":curve,"extra":1}}),
    ] {
        let material = json!({"op":"material","name":"table","channels":channels});
        assert!(apply(&Scene::default(), &[material]).is_err(), "{channels}");
    }
    for bad in [
        json!([[400, 0], [700, 0]]),
        json!([[400, 1]]),
        json!([[400, 1], [700, -1]]),
        json!([[250, 1], [3000, 1]]),
        json!([[400, 1], [399, 2]]),
    ] {
        let response =
            json!({"op":"render","sensorResponse":{"red":curve,"green":curve,"blue":bad}});
        assert!(apply(&Scene::default(), &[response]).is_err(), "{bad}");
        let illum = json!({"op":"world","sun":{"spectrum":bad}});
        assert!(apply(&Scene::default(), &[illum]).is_err(), "{bad}");
    }
}

#[test]
fn tabulated_optics_compile_for_raster_camera_shadows_and_photons() {
    let _guard = BACKEND.lock().unwrap();
    let dir = folder("spectral");
    let path =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../examples/scenes/spectral.ops.ts");
    let ops = scenewright::script::run_operations(&path).unwrap();
    let mut s = apply(&Scene::default(), ops.as_array().unwrap())
        .unwrap()
        .scene;
    let extra = json!({"op":"add","path":"sample","shape":{"kind":"sphere","radius":0.005},
        "position":[0.01,0.03,0.04], "material":{"base":"metal","channels":{
            "emissive":{"spectrum":[[400,1],[650,2]]},"conductorEta":{"spectrum":[[400,1.59],[700,0.14]]},
            "conductorK":{"spectrum":[[400,1.95],[700,4.08]]},
            "filmNm":320,"filmIor":{"spectrum":[[400,1.47],[650,1.42]]},
            "coatIor":{"spectrum":[[400,1.49],[650,1.43]]}}}});
    s = apply(&s, &[extra]).unwrap().scene;
    let restored = Scene::parse(&s.to_text()).unwrap();
    let data = lower(&restored, &View::default()).unwrap();
    assert_eq!(data["sensorResponse"]["blue"][2][0], 455.0);
    assert_eq!(data["sun"]["spectrum"][0][1], 0.51);
    restored.save(&dir.join("spectral.scene.json")).unwrap();
    let mut fonts = Fonts::new();
    for engine in ["realtime", "pathtrace"] {
        let file = dir.join("camera.ts");
        fs::write(
            &file,
            format!(
                r#"import {{sceneFilm}} from "scenewright/world";
            export default sceneFilm("./spectral.scene.json",{{engine:"{engine}"}});"#
            ),
        )
        .unwrap();
        let g = run_script(&file, &mut fonts).unwrap().graph;
        let mut photons = false;
        for n in &g.nodes {
            let k = match &n.kind {
                NodeKind::Compute(c) => {
                    if c.step == "tr_shoot" {
                        photons = true;
                        for pattern in [
                            "const TR_DISPERSE = true;",
                            "const TR_WAVE = true;",
                            "fn tr_sample_green(",
                            "let wavelengths = vec3f(sw_wavelength());",
                            "let wavelengths = sw_wavelengths();",
                            "power *= spectral_power;",
                        ] {
                            assert!(c.kernel.code.contains(pattern), "missing {pattern}");
                        }
                    }
                    KernelKind::Compute {
                        step: c.step.clone(),
                        init: c.init.clone(),
                    }
                }
                NodeKind::Image(_) => KernelKind::Image,
                _ => continue,
            };
            if let Err(e) = compile_kernel(&k, n.kind.kernel().unwrap()) {
                panic!("{}: {e:#?}", n.id);
            }
        }
        assert_eq!(photons, engine == "pathtrace");
    }
    let clear = apply(&restored, &[json!({"op":"render","sensorResponse":null})])
        .unwrap()
        .scene;
    assert!(clear.render.sensor_response.is_none());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn gpu_measured_sensor_sun_and_absorption_match_spectral_quadrature() {
    let _guard = BACKEND.lock().unwrap();
    let dir = folder("spectral-slab");
    let scene=apply(&Scene::default(), &[json!({"op":"material","name":"filter","base":"glass",
        "channels":{"absorption":{"spectrum":[[350,0],[750,8]]},"ior":{"spectrum":[[350,2],[750,1.2]]}}})]).unwrap().scene;
    let shader = scenewright::scene::field::shader(&scene, &scene.materials["filter"])
        .unwrap()
        .unwrap();
    let begin = PANE.find("fn surface(").unwrap();
    let end = PANE[begin..].find('`').unwrap() + begin;
    let mut source = PANE.to_owned();
    source.replace_range(begin..end, &shader);
    source=source.replace("THICKNESS","0.2")
        .replace("intensity:1}", "intensity:1,spectrum:[[350,1.5],[750,0.3]]}")
        .replace("EXTRA", "sensorResponse:{red:[[660,0],[673,1],[735,0]],green:[[510,0],[580,1],[585,0]],blue:[[350,0],[390,1],[408,0]]}");
    let path = dir.join("spectral.ts");
    fs::write(&path, source).unwrap();
    let mut engine = Engine::new().unwrap();
    let graph = run_script(&path, &mut engine.fonts).unwrap().graph;
    let mut program = Program::compile(&mut engine, graph, 1.).unwrap();
    program.render_frame(&mut engine, 0).unwrap();
    let img = capture(&engine, &program, None).unwrap();
    for (k, [lo, peak, hi]) in [[660., 673., 735.], [510., 580., 585.], [350., 390., 408.]]
        .into_iter()
        .enumerate()
    {
        let mut got = 0.;
        for y in 29..51 {
            for x in 33..63 {
                got += img.linear[y * 96 + x][k] as f64 / (22. * 30.);
            }
        }
        // Integrate illuminant × two Fresnel transmissions × extinction
        // against the normalized triangular sensitivity without using the GPU CDF.
        let mut want = 0.;
        for j in 0..10000 {
            let nm = lo + (hi - lo) * (j as f64 + 0.5) / 10000.;
            let response = if nm < peak {
                (nm - lo) / (peak - lo)
            } else {
                (hi - nm) / (hi - peak)
            };
            let t = (nm - 350.) / 400.;
            let index = 2. - 0.8 * t;
            let transmit = 1. - ((index - 1.) / (index + 1.)).powi(2);
            let spectral = (1.5 - 1.2 * t) * transmit * transmit * (-1.6 * t).exp();
            want += 3. / std::f64::consts::PI * spectral * response * 2. / 10000.;
        }
        assert!(
            (got / want - 1.).abs() < 0.025,
            "sensor {k} got {got}, expected {want}"
        );
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn solid_scattering_channels_are_typed_and_exclude_incompatible_lobes() {
    let scatter =
        json!({"scattering":[210,250,280],"absorption":[12,30,41],"scatterAnisotropy":0.25});
    let material = |v| json!({"op":"material","name":"medium","channels":v});
    for bad in [
        json!({"scattering":12}),
        json!({"scattering":[12,15,-1]}),
        json!({"scattering":[12,15,1],"absorption":[0,0,-1]}),
        json!({"scattering":[12,15,1],"scatterAnisotropy":1}),
        json!({"scatterAnisotropy":0.3}),
        json!({"scattering":{"spectrum":[[400,-1],[520,24]]}}),
        json!({"scattering":{"spectrum":[[400,1.0e8],[520,24]]}}),
    ] {
        assert!(
            apply(&Scene::default(), &[material(bad.clone())]).is_err(),
            "{bad}"
        );
    }
    for (key, value) in [
        ("scatter", json!(0.01)),
        ("base", json!("glass")),
        ("base", json!("metal")),
        ("translucency", json!(0.5)),
        ("transmission", json!(1.0)),
        ("coat", json!({"weight":0.3})),
    ] {
        let mut bad = material(scatter.clone());
        bad[key] = value;
        assert!(apply(&Scene::default(), &[bad]).is_err(), "{key}");
    }
    let medium = apply(&Scene::default(), &[material(scatter)])
        .unwrap()
        .scene;
    let shader = scenewright::scene::field::shader(&medium, &medium.materials["medium"])
        .unwrap()
        .unwrap();
    assert!(shader.contains("s.coefficientWalk = true;"));
    assert!(shader.contains("s.scattering =") && shader.contains("s.scatterAnisotropy ="));
    let mix =
        json!({"op":"material","name":"blend","mix":{"a":"medium","b":"medium","weight":0.5}});
    assert!(apply(&medium, &[mix]).is_err());
    let legacy = json!({"op":"material","name":"old","scatter":0.01});
    assert!(apply(&Scene::default(), &[legacy]).is_ok());
}

#[test]
fn solid_walk_compiles_on_both_backends_with_rgb_fields_and_spectral_coefficients() {
    let _guard = BACKEND.lock().unwrap();
    let dir = folder("subsurface");
    let path =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../examples/scenes/subsurface.ops.ts");
    let ops = scenewright::script::run_operations(&path).unwrap();
    let scene = apply(&Scene::default(), ops.as_array().unwrap())
        .unwrap()
        .scene;
    let restored = Scene::parse(&scene.to_text()).unwrap();
    let data = lower(&restored, &View::default()).unwrap();
    let objs = data["objects"].as_array().unwrap();
    let shader = |id| {
        objs.iter().find(|o| o["id"] == id).unwrap()["material"]["shader"]
            .as_str()
            .unwrap()
    };
    assert!(shader("/ivory").contains("let wavelengths = sw_wavelengths();"));
    assert!(shader("/green").contains("sin("));
    restored.save(&dir.join("subsurface.scene.json")).unwrap();
    let script = dir.join("study.ts");
    fs::write(
        &script,
        r#"import {sceneFilm} from "scenewright/world";
       export default sceneFilm("./subsurface.scene.json",{engine:"pathtrace"});"#,
    )
    .unwrap();
    let mut fonts = Fonts::new();
    for hardware in [false, true] {
        let old = HARDWARE_RAYS.swap(hardware, Ordering::Relaxed);
        let graph = run_script(&script, &mut fonts);
        HARDWARE_RAYS.store(old, Ordering::Relaxed);
        let mut traced = false;
        for n in graph.unwrap().graph.nodes {
            let k = match &n.kind {
                NodeKind::Compute(c) => KernelKind::Compute {
                    step: c.step.clone(),
                    init: c.init.clone(),
                },
                NodeKind::Image(_) => KernelKind::Image,
                _ => continue,
            };
            let kernel = n.kind.kernel().unwrap();
            if kernel.code.contains("fn tr_solid_walk(") {
                for pattern in [
                    "const TR_SOLID = true;",
                    "const TR_WAVE = true;",
                    "const TR_GLASS = true;",
                    "let walk = tr_solid_walk(",
                ] {
                    assert!(kernel.code.contains(pattern), "missing {pattern}");
                }
                traced = true;
            }
            if let Err(e) = compile_kernel(&k, kernel) {
                panic!("{}: {e:#?}", n.id);
            }
        }
        assert!(traced);
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn gpu_solid_white_furnace_conserves_scattering_and_attenuates_ballistic_light() {
    let _guard = BACKEND.lock().unwrap();
    let dir = folder("solid-energy");
    let script = dir.join("solid.ts");
    fs::write(
        &script,
        r#"
import {box,stage,video,orbit,wgsl} from "scenewright/std";
export default video({size:[72,64],duration:1,fps:24},()=>stage([
    box({id:"slab",size:[3,3,0.2],position:[0,0,0],ior:1,roughness:0.1,
      shader:wgsl`fn surface(pt: SurfacePoint, base: Surface) -> Surface {
          var m=base;
          m.scattering=vec3f(0.0,2.0,9.0);
          m.absorption=vec3f(2.0,0.0,0.0);
          m.scatterAnisotropy=0.42;
          return m;
      }`}),
],{
    render:"pathtrace",samples:16,tonemap:false,denoise:false,adaptive:false,
    ground:false,clamp:0,bounces:3,backdrop:true,lighting:"sunset",sun:{intensity:0},
    ambient:{sky:[1,1,1],ground:[1,1,1]},
    camera:orbit({target:[0,0,0],azimuth:0,elevation:0,distance:3,fov:7}),
}));
"#,
    )
    .unwrap();
    let mut engine = Engine::new().unwrap();
    let graph = run_script(&script, &mut engine.fonts).unwrap().graph;
    let mut program = Program::compile(&mut engine, graph, 1.).unwrap();
    program.render_frame(&mut engine, 0).unwrap();
    let img = capture(&engine, &program, None).unwrap();
    // Green and blue are conservative despite dissimilar scattering rates.
    // Red can only traverse the slab on unscattered paths. Its expected
    // survival under near-normal incidence is exp(-2 * 0.2).
    for (channel, expected) in [(-0.4f64).exp(), 1., 1.].into_iter().enumerate() {
        let measured =
            img.linear.iter().map(|p| p[channel] as f64).sum::<f64>() / img.linear.len() as f64;
        assert!(
            (measured / expected - 1.).abs() < 0.025,
            "band {channel}: measured {measured}, expected {expected}"
        );
    }
    fs::remove_dir_all(dir).unwrap();
}
