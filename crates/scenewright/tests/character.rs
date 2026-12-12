//! Character authoring and deformation kernels, exercised without opening a GPU.
use scenewright::{
    graph::NodeKind,
    scene::{
        lower::{lower, View},
        ops::apply,
        Scene,
    },
    script::{run_operations, run_script},
    vector::Fonts,
    wgsl::{compile_kernel, KernelKind},
};
use serde_json::{json, Value};
use std::{fs, path::PathBuf};

fn directory(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("sw-character-{name}-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn clip_ik_fk_and_skin_math() {
    let dir = directory("math");
    let file = dir.join("math.ops.ts");
    fs::write(&file,r#"
import { skeleton, solveIK, fk, clip, blend, layer, retarget, poseMesh, bakeSkin, smoothWeights, jointOperations } from "scenewright/character";
const near = (a,b)=>{if(Math.abs(a-b)>1e-5 || !Number.isFinite(a)) throw new Error(a+" vs "+b)};
const rig=skeleton([
  {name:"a",offset:[0,0,0]},
  {name:"b",parent:"a",offset:[1,0,0]},
  {name:"c",parent:"b",offset:[1,0,0]},
  {name:"d",parent:"c",offset:[1,0,0],influence:false},
]);
const target=[1,1,0];
const result=solveIK(rig,{}, {chain:["a","b","c"],target,pole:[0,1,0]});
near(result.residual,0);
near(fk(rig,result.pose).b.position[1],1);
near(solveIK(rig,{}, {chain:["a","b","c","d"],target:[1.6,1.4,0.2],pole:[0,1,0],iterations:90}).residual,0);
near(solveIK(rig,{}, {chain:["a","b","c"],target:[5,0,0]}).residual,3);
const limited=skeleton([{name:"root",offset:[0,0,0],hinge:{axis:[0,0,1],min:-30,max:30}},{name:"end",parent:"root",offset:[1,0,0]}]);
near(fk(limited,{root:{rotation:[0,0,90]}}).end.position[1],0.5);
const loop=clip([[0,{a:{rotation:[0,0,170]}}],[1,{a:{rotation:[0,0,-170]}}]],{loop:true});
near(fk(rig,loop.sample(1.5)).b.position[0],-1);
const pose=layer(blend({}, {a:{rotation:[0,0,90]}}, 0.5),{a:{rotation:[0,0,45]}});
near(fk(rig,pose).b.position[1],1);
near(fk(rig,blend({},pose,1,{b:1})).b.position[0],1);
const mapped=retarget(rig,limited,{a:{translation:[3,0,0]}},{root:"a",end:"b"});
near(mapped.root.translation[0],1);
const groups=jointOperations("r",rig,loop.sample,{duration:0.9,rate:20});
near(groups[0].rotation.keys[10][1][2],180);
const mesh={vertices:[1,0,0,0,0,0,1,0, 0,1,0,0,0,0,1,0, 0,0,0,0,0,0,1,0],indices:[0,1,2],bounds:[[0,0,0],[1,1,0]]};
const weights=smoothWeights(mesh,[{a:1},{b:1},{b:1}],1,0.5);
near(weights[0].a,0.5);
const twist=skeleton([{name:"a",offset:[0,0,0]},{name:"b",offset:[0,0,0]}]);
const skin=bakeSkin(twist,t=>({b:{rotation:[0,0,t*180]}}),{duration:1,rate:2,weights,
  correctives:[{offsets:[[0,0,0.1],[0,0,0],[0,0,0]],weight:(_,t)=>t}]});
const dual=poseMesh(mesh,skin,1),linear=poseMesh(mesh,{...skin,method:"linear"},1);
near(dual.vertices[0],0);near(dual.vertices[1],1);near(dual.vertices[2],0.1);
near(linear.vertices[0],0);near(linear.vertices[1],0);near(linear.vertices[2],0.1);
near(poseMesh(mesh,skin,0.25).vertices[2],0.025);
export default [];
"#).unwrap();
    assert_eq!(run_operations(&file).unwrap(), json!([]));
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn scene_character_roundtrip_and_kernels() {
    let dir = directory("render");
    let path =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../examples/scenes/character.ops.ts");
    let ops = run_operations(&path).unwrap();
    let scene = apply(&Scene::default(), ops.as_array().unwrap())
        .unwrap()
        .scene;
    let copy = Scene::parse(&scene.to_text()).unwrap();
    assert_eq!(
        scene.objects["left/sleeve"]
            .skin
            .as_ref()
            .unwrap()
            .frames
            .len(),
        121
    );
    let doc = lower(&copy, &View::default()).unwrap();
    let skin_count = doc["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|o| o.get("skin").is_some())
        .count();
    assert_eq!(skin_count, 2);
    copy.save(&dir.join("lamps.scene.json")).unwrap();
    let mut fonts = Fonts::new();
    for engine in ["realtime", "pathtrace"] {
        let file = dir.join(format!("{engine}.ts"));
        fs::write(
            &file,
            format!(
                r#"import {{ sceneFilm }} from "scenewright/world";
        export default sceneFilm("./lamps.scene.json", {{ engine:"{engine}" }});"#
            ),
        )
        .unwrap();
        let graph = run_script(&file, &mut fonts).unwrap().graph;
        let mut methods = vec![];
        for n in &graph.nodes {
            if let NodeKind::Compute(c) = &n.kind {
                compile_kernel(
                    &KernelKind::Compute {
                        step: c.step.clone(),
                        init: c.init.clone(),
                    },
                    &c.kernel,
                )
                .unwrap();
                if c.kernel.code.contains("fn q_product") {
                    methods.push(c.params["use_dual"].scalar(0.) as i32);
                    assert!(c.bind.contains_key("corrections"));
                }
            }
        }
        methods.sort();
        assert_eq!(methods, vec![0, 1]);
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn malformed_scene_skin_is_rejected_before_rendering() {
    let valid = json!({"method":"dualQuaternion","rate":24,"bones":[{"name":"joint","head":[0,0,0],"tail":[1,0,0],"radius":0.25}],"frames":[[[0,0,0,0,0,0,1]]]});
    let test = |skin: Value| {
        apply(
            &Scene::default(),
            &[json!({"op":"add","path":"body","shape":{"kind":"sphere","radius":1},"skin":skin})],
        )
    };
    assert!(test(valid.clone()).is_ok());
    for (key, value) in [
        ("rate", json!(0)),
        ("frames", json!([[]])),
        ("frames", json!([[[0, 0, 0, 0, 0, 0, 0]]])),
        ("weights", json!([{"unknown":1}])),
        (
            "correctives",
            json!([{"center":[0,0,0],"delta":[1,0,0],"radius":-1,"weights":[1]}]),
        ),
    ] {
        let mut skin = valid.clone();
        skin[key] = value;
        assert!(test(skin).is_err(), "{key}");
    }
}

#[test]
fn stationary_contacts_retime_and_track_a_moving_anchor() {
    let dir = directory("contact");
    let file = dir.join("lock.ops.ts");
    fs::write(&file,r#"
import { skeleton, fk, detectContacts, lockContacts, poseWeight, remapMotion, transformPoint } from "scenewright/character";
const rig = skeleton([{name:"hip",offset:[0,1.9,0]}, {name:"knee",parent:"hip",offset:[0,-0.9,0]},
  {name:"ankle",parent:"knee",offset:[0,-0.9,0]}]);
const chain=["hip","knee","ankle"], offset=[0,-0.1,0];
const source=t=>({hip:{translation:[0.08*t,0,0]}});
const mapped=remapMotion(rig,rig,source,{times:[[0,1],[1,0],[2,0]]});
const near = (a,b)=>{if(Math.abs(a-b)>1e-5 || !Number.isFinite(a)) throw new Error(a+" vs "+b)};
near(mapped(0.25).hip.translation[0],0.06);
near(mapped(1.5).hip.translation[0],0);
const center={knee:{rotation:[75,0,0]}};
near(poseWeight(center,center,30),1);
near(poseWeight({},center,30),0);
const options={duration:1,rate:30,minimum:0.3};
const detected=detectContacts(rig,source,[{chain,offset}],options);
near(detected.length,1);
near(detected[0].anchor[0],0.04);
const locked=lockContacts(rig,source,detected,options);
for (const t of [0.85,0.05,0.25,0.5,0.321,0.85]) {
  near(locked.errors(t)[0].distance,0);
  const point=transformPoint(fk(rig,locked.sample(t)).ankle,offset);
  near(point[0],0.04);near(point[1],0);
}
if (locked.correction(0)[1]>=0) throw new Error("root did not keep target in reach");
const moving=lockContacts(rig,source,[{chain,offset,anchor:t=>[0.1*t,0.25,0],start:0,end:1,pole:[0,0,1]}],options);
near(moving.errors(0.777)[0].distance,0);
const noCorrection=lockContacts(rig,source,detected,{...options,maxCorrection:0});
if(noCorrection.errors(0)[0].distance<=0.0001) throw new Error("expected residual");
export default [];
"#).unwrap();
    run_operations(&file).unwrap();
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn walking_example_locks_and_replays() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../examples/scenes/walk.ops.ts");
    let ops = run_operations(&path).unwrap();
    let scene = apply(&Scene::default(), ops.as_array().unwrap())
        .unwrap()
        .scene;
    let resolved = scenewright::scene::eval::resolve(&scene).unwrap();
    let path = "figure/pelvis/leftHip/leftKnee/leftAnkle/sole";
    for i in 0..50 {
        let t = i as f64 / 80.;
        let w = scenewright::scene::eval::world_at(&scene, &resolved, path, t);
        let sole = w.apply([0., -0.013, -0.06]);
        assert!(sole[1].abs() < 0.001, "t={t}: sole {sole:?}");
        assert!(
            (sole[2] - 1.08 * (0.57 / 2. - 1.5)).abs() < 0.001,
            "t={t}: sole {sole:?}"
        );
    }
    let doc = lower(&scene, &View::default()).unwrap();
    assert!(doc["objects"].as_array().unwrap().iter().any(|o| o["id"]
        .as_str()
        .unwrap()
        .ends_with("leftAnkle/sole")
        && o.get("motion").is_some()));
}
