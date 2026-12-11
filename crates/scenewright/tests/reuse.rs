//! Exercise the persistent engine, including a second live graph on the same device.
use scenewright::{
    exec::{Engine, Program},
    perceive::capture,
    script::run_script,
};
use std::path::Path;

fn compile(engine: &mut Engine, path: &Path) -> Program {
    let film = run_script(path, &mut engine.fonts).unwrap();
    Program::compile(engine, film.graph, 1.0).unwrap()
}

#[test]
fn cameras_can_share_mesh_uploads_but_compute_cannot_share_writable_storage() {
    let dir = std::env::temp_dir().join(format!("sw-reuse-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("test.ts");
    let mut engine = Engine::new().unwrap();
    let mut previous = (0, 0, 0);
    let mut pictures = vec![];
    for look in ["front", "top"] {
        let scene =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/scenes/desk.scene.json");
        std::fs::write(
            &file,
            format!(
                r#"import {{ sceneFilm }} from "scenewright/world";
export default sceneFilm({:?}, {{ look: "{look}", engine: "realtime", size: [160, 96] }});"#,
                scene.canonicalize().unwrap()
            ),
        )
        .unwrap();
        let mut program = compile(&mut engine, &file);
        program.render_frame(&mut engine, 0).unwrap();
        pictures.push(capture(&engine, &program, None).unwrap().linear);
        let now = engine.reuse_stats();
        if look == "top" {
            assert!(
                now.0 > previous.0 && now.1 > previous.1 && now.2 > 0,
                "{previous:?} -> {now:?}"
            );
        }
        previous = now;
    }
    assert!(pictures[0] != pictures[1]);
    std::fs::write(
        &file,
        r#"import { buffer, compute, image, video, wgsl } from "scenewright";
export default video({size:[64,64], duration:1}, () => {
  const data = Array.from({length:32}, () => ({v:0.125}));
  const cells = buffer(32, {id:"cells", data});
  compute(`struct Row { v:f32 }
var<storage,read_write> cells:array<Row>;
fn step(i:u32){ cells[i].v += 0.25; }`, {bind:{cells}});
  return image(wgsl`struct Row { v:f32 }
var<storage,read> cells:array<Row>;
fn image(uv:vec2f)->vec4f { return vec4f(cells[0].v,0.,0.,1.); }`, {bind:{cells}});
});"#,
    )
    .unwrap();
    let mut a = compile(&mut engine, &file);
    let mut b = compile(&mut engine, &file);
    a.render_frame(&mut engine, 1).unwrap();
    let value = |p: &Program, e: &Engine| {
        let data = p.read_buffer(e, "cells").unwrap().unwrap().0;
        f32::from_le_bytes(data[..4].try_into().unwrap())
    };
    assert_eq!(value(&a, &engine), 0.375);
    assert_eq!(value(&b, &engine), 0.125);
    b.render_frame(&mut engine, 1).unwrap();
    assert_eq!(value(&b, &engine), 0.375);
    assert_eq!(value(&a, &engine), 0.375);
    let _ = std::fs::remove_dir_all(dir);
}
