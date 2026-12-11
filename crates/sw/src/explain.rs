//! Read surface attributes through the same material hooks as the preview.
use crate::{
    frame_of, load, parse_nums,
    scene_cmd::{scene_film, ViewFlags},
    At,
};
use anyhow::{ensure, Result};
use scenewright::{
    exec::{Engine, Program},
    perceive::capture,
    scene::Scene,
    stage3d,
};
use serde_json::json;
use std::path::Path;

pub fn run(file: &Path, pixel: &str, camera: &Option<String>, at: f64) -> Result<()> {
    let [x, y] = parse_nums::<2>(pixel, "--pixel")?;
    let doc = Scene::load(file)?;
    let [w, h] = doc.render.size();
    ensure!(
        x >= 0. && x < w as f64 && y >= 0. && y < h as f64 && x.fract() == 0. && y.fract() == 0.,
        "pixel must be integer X,Y inside {w}x{h}"
    );
    ensure!(
        at.is_finite() && at >= 0.,
        "time must be finite and nonnegative"
    );
    let mut engine = Engine::new()?;
    let mut info = json!({"pixel":[x,y],"domain":"raster before optics"});
    for pass in ["properties", "normals", "albedo"] {
        let script = scene_film(
            file,
            &ViewFlags {
                pass: Some(pass.into()),
                camera: camera.clone(),
                realtime: true,
                ..Default::default()
            },
            None,
        )?;
        let graph = load(&script, &mut engine)?.graph;
        let roots = if pass == "properties" {
            stage3d::id_nodes(&graph)
        } else {
            vec![]
        };
        let mut program = Program::compile_with_roots(&mut engine, graph, 1., &roots)?;
        let frame = frame_of(
            &At {
                at: Some(at),
                frame: None,
                node: None,
            },
            &program,
        )?;
        program.render_frame(&mut engine, frame)?;
        if pass == "properties" {
            info["frame"] = json!(frame);
            let mut hit = None;
            for state in stage3d::stage_states(&program, frame) {
                if let Some(id) = stage3d::object_at(&engine, &program, &state, x, y)? {
                    hit = Some(id.trim_start_matches('/').to_string());
                    info["fovDegrees"] = json!(state.fov);
                    break;
                }
            }
            info["object"] = json!(hit);
            let Some(name) = hit else { break };
            let obj = doc.object(&name)?;
            info["material"] = json!(obj.material);
            info["generated"] = json!(obj.generated);
        }
        let image = capture(&engine, &program, None)?;
        let px = image.linear[(y as u32 * image.width + x as u32) as usize];
        match pass {
            "properties" => {
                info["roughness"] = json!(px[0]);
                info["metallic"] = json!(px[1]);
                info["distanceMeters"] = json!(px[2]);
                info["pixelFootprintMeters"] = json!(
                    2. * px[2] as f64
                        * (info["fovDegrees"].as_f64().unwrap().to_radians() / 2.).tan()
                        / h as f64
                );
            }
            "normals" => info["shadingNormal"] = json!([px[0], px[1], px[2]].map(|v| v * 2. - 1.)),
            _ => info["linearAlbedo"] = json!(&px[..3]),
        }
    }
    let (kernels, buffers, bytes) = engine.reuse_stats();
    info["reuse"] = json!({"kernelHits":kernels,"bufferHits":buffers,"bytes":bytes});
    println!("{}", serde_json::to_string_pretty(&info)?);
    Ok(())
}
