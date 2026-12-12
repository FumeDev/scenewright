//! Editable character documents and bind-space deformation ordering.
use scenewright::{
    graph::NodeKind,
    scene::{
        eval::{resolve, world_at},
        lower::{lower, View},
        ops::apply,
        report::describe_json,
        verify::{verify, Spec},
        Scene,
    },
    script::run_script,
    vector::Fonts,
    wgsl::{compile_kernel, KernelKind},
};
use serde_json::{json, Value};
use std::fs;

fn scene(rig: Value) -> Scene {
    let mut ops = vec![
        json!({"op":"add","path":"arm","position":[0,0,0],"rig":rig}),
        json!({"op":"add","path":"arm/sleeve","position":[0,1,0],"shape":{"kind":"tube","path":[[0,-1,0],[0,0,0],[0,1,0]],"straight":true,"radius":0.07},"rigBind":{}}),
        json!({"op":"add","path":"arm/tool","joint":{"name":"tip"},"shape":{"kind":"sphere","radius":0.06}}),
        json!({"op":"render","duration":2,"fps":24}),
    ];
    ops[0]["rig"]["rate"] = json!(12);
    let done = apply(&Scene::default(), &ops).unwrap();
    done.scene
}
fn skeleton() -> Value {
    json!({"joints":[{"name":"base","offset":[0,0,0]},{"name":"elbow","parent":"base","offset":[0,1,0]},{"name":"tip","parent":"elbow","offset":[0,1,0],"influence":false}]})
}
fn near(a: [f64; 3], b: [f64; 3]) {
    for i in 0..3 {
        assert!((a[i] - b[i]).abs() < 2e-5, "{a:?} vs {b:?}")
    }
}

#[test]
fn documented_character_edits_reopen_with_the_new_target() {
    let mut doc = Scene::default();
    for block in include_str!("../../../CHARACTER.md")
        .split("```json\n")
        .skip(1)
    {
        let v: Value = serde_json::from_str(block.split("```").next().unwrap()).unwrap();
        let ops = v.as_array().cloned().unwrap_or_else(|| vec![v]);
        let applied = apply(&doc, &ops).unwrap();
        doc = Scene::parse(&applied.scene.to_text()).unwrap();
    }
    let resolved = resolve(&doc).unwrap();
    near(world_at(&doc, &resolved, "arm/tool", 1.0).t, [0.7, 1., 0.]);
    assert_eq!(
        doc.objects["arm/sleeve"]
            .skin
            .as_ref()
            .unwrap()
            .correctives
            .len(),
        1
    );
}

#[test]
fn animated_ik_attaches_rigid_parts_and_persists_only_source() {
    let mut rig = skeleton();
    rig["ik"] = json!({"reach":{"chain":["base","elbow","tip"],"target":{"keys":[[0,[1,1,0]],[2,[-1,1,0]]]},"pole":[0,0,1]}});
    let s = scene(rig);
    let text = s.to_text();
    assert!(
        !text.contains("sampled") && !text.contains("\"frames\"") && !text.contains("\"skin\""),
        "{text}"
    );
    let s = Scene::parse(&text).unwrap();
    assert_eq!(s.to_text(), text);
    let r = resolve(&s).unwrap();
    for k in 0..=24 {
        let t = k as f64 / 12.;
        near(world_at(&s, &r, "arm/tool", t).t, [1. - t, 1., 0.]);
    }
    let info = describe_json(&s, &r);
    let rig = &info["objects"]["arm"]["rig"];
    assert_eq!(rig["skins"], 1);
    assert_eq!(rig["mounts"], 1);
    assert!(rig["ik"]["reach"]["maxResidual"].as_f64().unwrap() < 1e-7);
    let edit = apply(
        &s,
        &[
            json!({"op":"set","path":"arm","rig":{"ik":{"reach":{"target":[3,0,0]}}}}),
            json!({"op":"set","path":"arm/tool","color":"#417cba"}),
            json!({"op":"set","path":"arm/sleeve","color":"#019aab"}),
            json!({"op":"copy","path":"arm","to":"next","position":[2,0,0]}),
        ],
    )
    .unwrap();
    near(
        world_at(&edit.scene, &edit.resolved, "arm/tool", 0.5).t,
        [2., 0., 0.],
    );
    near(
        world_at(&edit.scene, &edit.resolved, "next/tool", 0.5).t,
        [4., 0., 0.],
    );
    let delta = describe_json(&edit.scene, &edit.resolved)["objects"]["arm"]["rig"]["ik"]["reach"]
        ["maxResidual"]
        .as_f64()
        .unwrap();
    assert!((delta - 1.).abs() < 1e-6);
    assert_eq!(s.to_text(), text);
}

#[test]
fn clip_layer_mask_additive_control_and_joint_limit_regenerate_palettes() {
    let mut rig = skeleton();
    rig["joints"][1]["hinge"] = json!({"axis":[0,0,1],"min":-120,"max":45});
    rig["clips"] = json!({"turn":[[0,{}],[1,{"base":{"rotation":[0,0,90]},"elbow":{"rotation":[0,0,-90]}},"smooth"]]});
    rig["layers"] = json!([{"clip":"turn","loop":"pingpong","mask":{"base":1}}]);
    rig["controls"] = json!({"elbow":{"rotation":[0,0,100],"weight":1}});
    let s = scene(rig);
    let r = resolve(&s).unwrap();
    let q = 0.5f64.sqrt();
    near(world_at(&s, &r, "arm/tool", 0.).t, [-q, 1. + q, 0.]);
    near(world_at(&s, &r, "arm/tool", 1.).t, [-1. - q, -q, 0.]);
    near(world_at(&s, &r, "arm/tool", 2.).t, [-q, 1. + q, 0.]);
    let edited = apply(
        &s,
        &[
            json!({"op":"set","path":"arm","rig":{"controls":{"elbow":{"weight":0}}}}),
            json!({"op":"render","duration":3}),
        ],
    )
    .unwrap();
    near(
        world_at(&edited.scene, &edited.resolved, "arm/tool", 1.).t,
        [-2., 0., 0.],
    );
    let palette = edited.scene.objects["arm/sleeve"].skin.as_ref().unwrap();
    assert_eq!(palette.frames.len(), 37);
    near(palette.bones[0].head, [0., -1., 0.]);
    near(
        palette.frames[12][0][..3].try_into().unwrap(),
        [-1., -1., 0.],
    );
    let removed = apply(
        &edited.scene,
        &[json!({"op":"set","path":"arm","rig":{"controls":{"elbow":null}}})],
    )
    .unwrap();
    assert!(!removed.scene.to_text().contains("\"controls\""));
}

#[test]
fn long_chain_fabrik_and_invalid_controls() {
    let mut rig = skeleton();
    rig["joints"][2]["name"] = json!("wrist");
    rig["joints"]
        .as_array_mut()
        .unwrap()
        .push(json!({"name":"tip","parent":"wrist","offset":[0,1,0]}));
    rig["ik"] = json!({"hold":{"chain":["base","elbow","wrist","tip"],"target":[0.6,1.5,0],"pole":[0,0,1],"iterations":64}});
    let scene = scene(rig);
    near(
        world_at(&scene, &resolve(&scene).unwrap(), "arm/tool", 0.75).t,
        [0.6, 1.5, 0.],
    );
    for change in [
        json!({"ik":{"hold":{"chain":["base","tip"]}}}),
        json!({"ik":{"hold":{"target":2}}}),
        json!({"pose":{"missing":{"rotation":[1,1,1]}}}),
        json!({"pose":{"base":{"rotation":[0,0,0,0]}}}),
        json!({"layers":[{"clip":"unknown"}]}),
        json!({"rate":0}),
    ] {
        assert!(
            apply(&scene, &[json!({"op":"set","path":"arm","rig":change})]).is_err(),
            "{change}"
        );
    }
}

#[test]
fn morph_is_applied_before_skin_in_visibility_camera_and_gpu_graph() {
    let done=apply(&Scene::default(), &[
        json!({"op":"add","path":"panel","position":[0,0,0],
            "shape":{"kind":"mesh","positions":[[-0.5,-0.5,0],[0.5,-0.5,0],[0.5,0.5,0],[-0.5,0.5,0]],"triangles":[[0,1,2],[0,2,3]],"flat":true},
            "deform":{"kind":"morph","targets":{"slide":{"weight":{"keys":[[0,0],[1,1]]},"deltas":[[0,[1,0,0]],[1,[1,0,0]],[2,[1,0,0]],[3,[1,0,0]]]}}},
            "rig":{"joints":[{"name":"base","offset":[0,0,0]}],"pose":{"base":{"rotation":[0,0,90]}}}
        }),
        json!({"op":"add","path":"wall","position":[0,0.6,2],"shape":{"kind":"box","size":[0.9,0.9,0.01]}}),
        json!({"op":"camera","name":"front","position":[0,0,5],"lookAt":[0,0,0],"fov":90}),
        json!({"op":"render","camera":"front","duration":1,"fps":24,"size":[160,160]})
    ]).unwrap();
    let spec: Spec = serde_json::from_value(json!({"rules":[
        {"metric":"visibleFraction","path":"panel","during":[1,1],"max":0,"grid":[80,80]},
        {"metric":"screenY","path":"panel","during":[1,1],"min":0.19,"max":0.21}
    ]}))
    .unwrap();
    let result = verify(&done.scene, &done.resolved, &spec, |_, _| unreachable!()).unwrap();
    assert!(result.passed, "{result:?}");
    let doc = lower(&done.scene, &View::default()).unwrap();
    let obj = doc["objects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["id"] == "/panel")
        .unwrap();
    assert!(obj["deform"].is_object() && obj["skin"].is_object());
    let dir = std::env::temp_dir().join(format!("sw-bind-stack-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    done.scene.save(&dir.join("panel.scene.json")).unwrap();
    let file = dir.join("test.ts");
    fs::write(&file,r#"import {sceneFilm} from "scenewright/world"; export default sceneFilm("./panel.scene.json",{engine:"pathtrace"});"#).unwrap();
    let graph = run_script(&file, &mut Fonts::new()).unwrap().graph;
    let mut source = None;
    let mut uses_skin = false;
    for node in graph.nodes {
        if let NodeKind::Compute(c) = &node.kind {
            compile_kernel(
                &KernelKind::Compute {
                    step: c.step.clone(),
                    init: c.init.clone(),
                },
                &c.kernel,
            )
            .unwrap();
            if c.kernel.code.contains("fn transformed(") {
                source = Some(c.bind["deformed"].clone());
            }
            if c.kernel.code.contains("fn q_product") {
                assert_eq!(source.as_ref(), Some(&c.bind["rest"]));
                uses_skin = true;
            }
        }
    }
    assert!(uses_skin);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn weighted_cloth_pins_take_the_pose_once_then_release() {
    let ops = [
        json!({"op":"add","path":"actor","position":[0,3,0],"rig":{
            "joints":[{"name":"left","offset":[-0.25,0,0]},{"name":"right","offset":[0.25,0,0]}],
            "controls":{"left":{"translation":{"keys":[[0,[0.05,0,0]],[1,[0.1,0,0]]]}},
                        "right":{"translation":{"keys":[[0,[0.05,0,0]],[1,[0.3,0,0]]]}}}
        }}),
        json!({"op":"add","path":"actor/silk",
            "rigBind":{"weights":[{"left":1},{"right":1},{"left":0.5,"right":0.5},{"left":1}]},
            "shape":{"kind":"mesh","positions":[[-0.25,-0.5,0],[0.25,-0.5,0],[0.25,0.5,0],[-0.25,0.5,0]],"triangles":[[0,1,2],[0,2,3]]},
            "cloth":{"pins":[{"skin":true,"edge":"yMax","release":0.5}],"colliders":[]}
        }),
        json!({"op":"render","duration":1,"fps":24}),
    ];
    let done = apply(&Scene::default(), &ops).unwrap();
    let cache = scenewright::scene::physics::cloth_track(
        &done.scene,
        &done.resolved,
        "actor/silk",
        25,
        24.,
    )
    .unwrap();
    let point = |frame: usize, vertex: usize| {
        let i = 3 * (cache.stats.particles * frame + cache.map[vertex] as usize);
        [0, 1, 2].map(|k| cache.positions[i + k] as f64)
    };
    near(point(0, 2), [0.30, 0.5, 0.]);
    near(point(12, 2), [0.375, 0.5, 0.]);
    near(point(12, 3), [-0.175, 0.5, 0.]);
    assert!(point(24, 2)[1] < 0.3);
    let doc = lower(&done.scene, &View::default()).unwrap();
    let o = &doc["objects"][0];
    assert!(
        o["deform"].is_object() && o.get("skin").is_none(),
        "duplicate skin pass"
    );
    let invalid = json!({"op":"set","path":"actor/silk","cloth":{"pins":[{"edge":"yMax","skin":true,"target":"actor"}]}});
    assert!(apply(&done.scene, &[invalid]).is_err());
}

#[test]
fn groom_is_seeded_interpolates_root_weights_and_stays_attached() {
    let dir = std::env::temp_dir().join(format!("sw-groom-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let file = dir.join("fibres.ops.ts");
    fs::write(&file,r#"import {groom} from "scenewright/character";
        import {gridMesh} from "scenewright/stage";
        const source=gridMesh([1,1],4);
        const n=source.vertices.length/8;
        const config={seed:45,count:48,radius:0.00004,segments:5,sides:4,
          density:r=>r.point[0]>0?1:0,
          guides:[[[0,0,0],[0,0.2,0],[0.1,0.4,0]], [[0.5,0,0],[0.5,0.1,0],[0.7,0.4,0]]],
          clump:0.45,curl:0.003,turns:1.5,frizz:0.001,
          weights:Array.from({length:n},(_,i)=>({left:i/n,right:1-i/n}))};
        const a=groom(source,config),b=groom(source,config);
        const check=(ok,m)=>{if(!ok)throw new Error(m)};
        check(JSON.stringify(a)===JSON.stringify(b),"seed");
        const {part,roots}=a;
        check(roots.every(r=>r.point[0]>0 && Math.abs(r.barycentric.reduce((x,y)=>x+y)-1)<1e-6),"sampling");
        check(part.shape.triangles.length===48*5*4*2,"faces");
        check(part.shape.positions.length===48*6*4,"points");
        for(let i=0;i<roots.length;i++){
          const index=24*i;
          for(let k=0;k<3;k++){
            const p=part.shape.positions.slice(index,index+4).reduce((sum,row)=>sum+row[k],0)/4;
            check(Math.abs(p-roots[i].point[k])<1e-8,"root");
          }
          const row=part.rigBind.weights[index];
          const inherited=roots[i].barycentric.reduce((sum,w,j)=>sum+w*source.indices[3*roots[i].triangle+j]/n,0);
          check(Math.abs((row.left??0)-inherited)<1e-8,"weight");
          check(JSON.stringify(row)===JSON.stringify(part.rigBind.weights[index+22]),"binding");
        }
        const target=a.sway([0.1,0,0],1);
        check(target.deltas.length===48*5*4&&target.deltas.every(([i])=>i%24>=4),"root slide");
        export default [];"#).unwrap();
    scenewright::script::run_operations(&file).unwrap();
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn guide_brush_uses_a_single_skinned_groom_mesh() {
    let file = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../examples/scenes/brush.ops.ts");
    let ops = scenewright::script::run_operations(&file).unwrap();
    let done = apply(&Scene::default(), ops.as_array().unwrap()).unwrap();
    let s = &done.scene;
    let bind = s.objects["brush/hair"].skin.as_ref().unwrap();
    assert_eq!(bind.frames.len(), 121);
    assert_eq!(bind.bones.len(), 3);
    let info = describe_json(s, &done.resolved);
    assert_eq!(info["objects"]["brush"]["rig"]["layers"], 2);
    let head = world_at(s, &done.resolved, "brush/socket", 1.65).t;
    assert!(head[1] > 0.05);
    for issue in info["issues"].as_array().unwrap() {
        assert_eq!(issue["level"], "note", "{issue}");
    }
}

#[test]
fn joint_correctives_use_final_pose_after_limits_and_keep_edits_small() {
    let done=apply(&Scene::default(),&[
      json!({"op":"add","path":"muscle","position":[0,0,0],"shape":{"kind":"sphere","radius":0.1},
        "rig":{
          "joints":[{"name":"arm","offset":[0,0,0],"rotation":[0,60,0]},
                    {"name":"elbow","offset":[0,0.1,0],"rotation":[0,0,25],"parent":"arm","hinge":{"axis":[1,0,0],"min":-90,"max":90}}],
          "controls":{"elbow":{"rotation":{"keys":[[0,[0,0,0]],[1,[120,0,0]]]}}},
          "correctives":{"bicep":{"shape":{"center":[0,0,0],"radius":0.09,"delta":[0,0.02,0]},
              "driver":{"rotations":{"elbow":[90,0,0]},"widthDegrees":45}}},
          "rate":8
        }
      }),
      json!({"op":"render","duration":1})
    ]).unwrap();
    let edited = apply(
        &done.scene,
        &[json!({"op":"set","path":"muscle","rig":{"correctives":{"bicep":{"weight":0.2}}}})],
    )
    .unwrap();
    let skin = edited.scene.objects["muscle"].skin.as_ref().unwrap();
    let scenewright::scene::skin::Corrective::Radial { weights, .. } = &skin.correctives[0] else {
        panic!("radial shape lost")
    };
    assert!(weights[0].abs() < 1e-8);
    assert!((weights[8] - 0.2).abs() < 1e-7);
    assert!(weights[4] > 0. && weights[4] < 0.2);
    assert!(edited.scene.to_text().contains("widthDegrees"));
    assert!(!edited.scene.to_text().contains("\"weights\""));
}

#[test]
fn butterfly_keeps_a_copy_editable_without_changing_the_original() {
    let ops: Vec<Value> =
        serde_json::from_str(include_str!("../../../examples/scenes/butterfly.ops.json")).unwrap();
    let done = apply(&Scene::default(), &ops).unwrap();
    let scene = Scene::parse(&done.scene.to_text()).unwrap();
    assert_eq!(scene.to_text(), done.scene.to_text());
    let edit=apply(&scene,&[
        json!({"op":"copy","path":"display","to":"display2","position":[0.4,0,0]}),
        json!({"op":"set","path":"display2/moth","rig":{"controls":{"left":{"rotation":[0,0,30]}}}})
    ]).unwrap();
    let p = |path| world_at(&edit.scene, &edit.resolved, path, 0.36).t;
    assert!(p("display/moth/L")[1] > p("display2/moth/L")[1] + 0.01);
    assert!((p("display/moth/R")[1] - p("display2/moth/R")[1]).abs() < 1e-6);
    let doc = lower(&scene, &View::default()).unwrap();
    assert!(doc["objects"].as_array().unwrap().len() >= 12);
}

#[test]
fn strand_motion_example_keeps_cache_and_rig_editable() {
    let file = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../examples/scenes/strand-motion.ops.ts");
    let ops = scenewright::script::run_operations(&file).unwrap();
    let scene = apply(&Scene::default(), ops.as_array().unwrap())
        .unwrap()
        .scene;
    let saved = scene.to_text();
    let doc = Scene::parse(&saved).unwrap();
    let obj = &doc.objects["stand/holder/fringe"];
    let Some(scenewright::scene::deform::Deform::Cache { frames, rate }) = &obj.deform else {
        panic!("missing cache")
    };
    assert_eq!(*rate, 24.);
    assert_eq!(frames.len(), 25);
    assert_eq!(frames[0].len(), 32 * 10 * 5);
    for strand in 0..32 {
        let root = strand * 10 * 5;
        assert!(frames
            .iter()
            .all(|f| f[root..root + 5] == frames[0][root..root + 5]));
    }
    assert!(obj.skin.is_some());
    let wire = lower(&doc, &View::default()).unwrap();
    let visible = wire["objects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["id"] == "/stand/holder/fringe")
        .unwrap();
    assert!(visible["skin"].is_object());
    assert_eq!(visible["deform"]["frames"], 25);
}

#[test]
fn strand_sphere_contacts_are_deterministic_with_fixed_roots_and_finite_budget() {
    let dir = std::env::temp_dir().join(format!("sw-groom-proxy-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let file = dir.join("proxy.ops.ts");
    fs::write(&file,r#"
import {groom} from "scenewright/character";
import {gridMesh} from "scenewright/stage";
const hair=groom(gridMesh([0.002,0.002],2),{count:2,length:0.12,variation:0,segments:6,sides:4,radius:0.0002});
const proxy={kind:"sphere",radius:0.016,center:t=>[0.024-0.034*t,0.07,0]};
const cfg={duration:0.5,rate:20,iterations:18,substeps:6,gravity:[0,0,0],colliders:[proxy]};
const first=hair.simulate(cfg), second=hair.simulate(cfg);
if (JSON.stringify(first)!==JSON.stringify(second)) throw new Error("repeatability");
const {frames}=first.deform;
const {stats}=first;
if (!stats.projections || stats.maxRelativeStretch>0.012 || stats.maxPenetration>0.0001) throw new Error("contact "+JSON.stringify(stats));
for (let step=0;step<frames.length;step++){
  const frame=frames[step];
  for(let k=0;k<2;k++){
    const at=k*28;
    let prior;
    for(let i=0;i<=6;i++) {
      const ring=frame.slice(at+i*4,at+i*4+4);
      if(!i && JSON.stringify(ring)!==JSON.stringify(hair.part.shape.positions.slice(at,at+4))) throw new Error("root slip");
      const p=[0,1,2].map(j=>ring.reduce((sum,v)=>sum+v[j],0)/4);
      if(prior) {
        const segment=p.map((x,j)=>x-prior[j]);
        const delta=proxy.center(step/20).map((x,j)=>x-prior[j]);
        const l=Math.hypot(...segment);
        const t=Math.max(0,Math.min(1,segment.reduce((s,x,j)=>s+x*delta[j],0)/(l*l)));
        if(Math.abs(l-0.02)>0.00025 || Math.hypot(...segment.map((x,j)=>x*t-delta[j]))<proxy.radius-0.0001)
          throw new Error("centerline stretch or penetration");
      }
      prior=p;
    }
  }
}
const still=hair.simulate({duration:0.2,gravity:[0,0,0]});
if(still.stats.maxTipOffset>1e-9) throw new Error("drift");
for(const invalid of [{duration:1e6},{iterations:0},{substeps:33},{wind:[NaN,0,0]},{colliders:[{kind:"sphere",radius:-2}]}]) {
  let caught=false;
  try{ hair.simulate({...cfg,...invalid}); }catch(e){caught=true;}
  if(!caught)throw new Error("accepted invalid dynamics");
}
export default [];
"#).unwrap();
    scenewright::script::run_operations(&file).unwrap();
    fs::remove_dir_all(dir).unwrap();
}
