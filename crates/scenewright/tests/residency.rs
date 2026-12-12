//! Check actual GPU samples. Two adjacent source pixels on opposite sides
//! of a page edge must stay distinct, even on a set with more than 36 images.
use scenewright::{
    exec::{Engine, Program},
    graph::NodeKind,
    perceive::capture,
    scene::{ops::apply, Scene},
    script::run_script,
};
use serde_json::json;
use std::fs;

#[test]
fn resident_source_texels_and_a_sparse_udim_survive_upload() {
    let dir = std::env::temp_dir().join(format!("sw-resident-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    for id in (1001..1040).chain([1999]) {
        let img = if id == 1001 {
            image::RgbImage::from_fn(8192, 3, |x, _| {
                image::Rgb([if x % 2 == 1 { 255 } else { 0 }, 0, 0])
            })
        } else {
            image::RgbImage::from_pixel(7, 5, image::Rgb([0, if id == 1999 { 255 } else { 0 }, 0]))
        };
        img.save(dir.join(format!("chart.{id}.png"))).unwrap();
    }
    let shader = r#"fn surface(pt: SurfacePoint, base: Surface) -> Surface {
        var s = base;
        let a = material_image_at(pt.local,pt.normal,vec2f(125.5/8192.,0.5)).r;
        let b = material_image_at(pt.local,pt.normal,vec2f(126.5/8192.,0.5)).r;
        let edge = material_image_at(pt.local,pt.normal,vec2f(126./8192.,0.5)).r;
        let last = material_image_at(pt.local,pt.normal,vec2f(9.0,100.0)).g;
        s.color = vec3f(a, b, 0.5*(edge+last));
        return s;
    }"#;
    let mut engine = Engine::new().unwrap();
    let start = Scene {
        dir: dir.clone(),
        ..Scene::default()
    };
    for (maps,hook,expected,n) in [
        (json!({"baseColor":"chart.<UDIM>.png"}),shader,[1.,0.,0.75],40),
        (json!({"height":"chart.1001.png","normal":"chart.1002.png","normalScale":0}),
         "fn surface(pt: SurfacePoint, base: Surface) -> Surface { return material_surface(pt,base); }",
         [1.,1.,1.],0),
    ] {
        let mut material = json!({"textures":maps,"color":"#ffffff","shader":hook,"imageMap":"uv"});
        if n==0 {material["displacement"] = json!({"scale":0.00001,"levels":0});}
        let scene=apply(&start,&[
            json!({"op":"add","path":"sample","position":[0,0,0],"shape":{"kind":"box","size":[1,1,0.1]},"material":material}),
            json!({"op":"camera","name":"main","position":[0,0,2],"lookAt":[0,0,0],"fov":35}),
            json!({"op":"render","camera":"main","size":[96,64]}),
        ]).unwrap().scene;
        scene.save(&dir.join(format!("{n}.scene.json"))).unwrap();
        let script=dir.join(format!("{n}.ts"));
        fs::write(&script,format!(r#"import {{sceneFilm}} from "scenewright/world";
            export default sceneFilm("./{n}.scene.json",{{pass:"albedo"}});"#)).unwrap();
        let graph=run_script(&script,&mut engine.fonts).unwrap().graph;
        let count=graph.nodes.iter().map(|node|match &node.kind {
            NodeKind::Picture(p) => p.pages.len(),
            _ => 0,
        }).sum::<usize>();
        assert_eq!(count,n);
        let mut program=Program::compile(&mut engine,graph,1.).unwrap();
        program.render_frame(&mut engine,0).unwrap();
        let img=capture(&engine,&program,None).unwrap();
        let rgb=img.linear[32*96+48];
        for c in 0..3 {assert!((rgb[c]-expected[c]).abs()<0.01,"{rgb:?} vs {expected:?}");}
    }
    fs::remove_dir_all(dir).unwrap();
}
