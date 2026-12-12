//! Exercise the shipped scene-script bindings in QuickJS without a GPU.
use scenewright::{
    scene::{
        eval::{resolve, world_at},
        lower::{lower, View},
        ops::apply,
        Scene,
    },
    script::run_operations,
};
use serde_json::Value;
use std::{fs, path::PathBuf};

fn execute(name: &str, body: &str) -> Value {
    let dir = std::env::temp_dir().join(format!("sw-particles-{}-{}", name, std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("check.ops.ts");
    fs::write(
        &path,
        format!(
            r#"
import {{ simulateParticles, particleOperations, fluidSurface }} from "scenewright/particles";
function close(x,y,tol=1e-5){{if(!Number.isFinite(x) || Math.abs(x-y)>tol) throw new Error(x+" expected "+y)}}
function check(ok,message){{if(!ok) throw new Error(message)}}
{body}"#
        ),
    )
    .unwrap();
    run_operations(&path).unwrap_or_else(|e| panic!("{e:#}"))
}

#[test]
fn analytic_freefall_and_drag_are_reproducible() {
    execute(
        "freefall",
        r#"
const defaults={duration:1,rate:20,radius:0.02,contact:false,emitters:[{position:[1,7,3],count:1,velocity:[2,0,-1]}]};
for(const substeps of [1,3,8]){
 const a=simulateParticles({...defaults,substeps});
 const p=a.at(0,1);
 close(p[0],3); close(p[1],7-9.81/2); close(p[2],2);
 const b=simulateParticles({...defaults,substeps,gravity:[0,0,0],wind:[1,0,0],drag:2});
 close(b.at(0,1)[0],2+(1-Math.exp(-2))/2);
 const c=simulateParticles({...defaults,substeps,gravity:[0,0,0],acceleration:(t,p,v,i)=>[2,0,0]});
 close(c.at(0,1)[0],4);
}
const sample=seed=>simulateParticles({...defaults,seed,emitters:[{position:[0,1,0],count:7,shape:{kind:"sphere",radius:0.5},spread:1}]});
const one=sample(8),two=sample(8),other=sample(42);
check(one.positions.every((x,k)=>two.positions[k]===x),"repeat did not match");
check(one.positions[0]!==other.positions[0],"seed ignored");
export default [];
"#,
    );
}

#[test]
fn elastic_wall_particle_contact_and_translating_boundaries() {
    execute(
        "contact",
        r#"
const settings={duration:1,radius:0.1,gravity:[0,0,0],rate:50,substeps:2,
 emitters:[{count:1,position:[0,1,0],velocity:[0,-2,0]}]};
const plane=simulateParticles({...settings,colliders:[{kind:"plane",point:[0,0,0],normal:[0,2,0],bounce:0.5}]});
close(plane.at(0,1)[1],0.65,0.012);
const body=simulateParticles({...settings,colliders:[{kind:"box",center:[0,-0.1,0],size:[2,0.2,2]}]});
close(body.at(0,1)[1],0.1);
const push=simulateParticles({...settings,colliders:[{kind:"sphere",center:[0,0,0],radius:0.2,velocity:[0,0.25,0]}]});
close(push.at(0,1)[1],0.55,0.01);
const collision=simulateParticles({...settings,contact:{bounce:1,friction:0},
 emitters:[{count:1,position:[-0.6,1,0],velocity:[1,0,0]},{count:1,position:[0.6,1,0],velocity:[-1,0,0]}]});
close(collision.at(0,1)[0],-0.6,0.015); close(collision.at(1,1)[0],0.6,0.015);
check(collision.stats.peakNeighbors===1,"missing collision");
export default [];
"#,
    );
}

#[test]
fn density_reduces_compression_preserves_centroid_and_deposits_exact_volume() {
    execute(
        "density",
        r#"
const settings={duration:0.05,rate:20,substeps:1,iterations:6,radius:0.05,contact:false,gravity:[0,0,0],
 fluid:{restDensity:1000,support:0.2,viscosity:1},emitters:[{count:27,position:[0,0.2,0],shape:{kind:"grid",cells:[3,3,3],spacing:0.081}}]};
const batch=simulateParticles(settings);
check(batch.stats.peakCompression>0.1,"initial volume was not compressed");
check(batch.stats.endCompression<0.2*batch.stats.peakCompression,"incompressibility did not improve");
check(batch.stats.gridBuilds===7 && batch.stats.peakNeighbors>6,"neighbors were not rebuilt");
const center=[0,0,0];
for(let i=0;i<batch.count;i++){
 const p=batch.at(i,0.05);
 for(let j=0;j<3;j++)center[j]+=p[j]/batch.count;
}
close(center[0],0);close(center[1],0.2);close(center[2],0);
const surface=fluidSurface("pool",batch,{origin:[-0.3,0,-0.3],size:[0.6,0.6],cells:[12,12],film:0.001});
for(const frame of surface.deform.frames){
 let volume=0;
 for(const [i,j,k] of surface.shape.triangles) {
   const a=frame[i],b=frame[j],c=frame[k];
   volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;
 }
 close(volume,27*0.001+0.36*0.001,1e-7);
}
export default [];
"#,
    );
}

#[test]
fn budgets_and_inputs_are_validated_inside_script_runtime() {
    execute(
        "limits",
        r#"
const base={duration:1,radius:0.04,rate:24,emitters:[{count:1,position:[0,1,0]}]};
const bad=(fn,word)=>{let ok=false;try{fn()}catch(e){ok=String(e).includes(word)}check(ok,"expected rejection: "+word)};
bad(()=>simulateParticles({...base,rate:0}),"rate");
bad(()=>simulateParticles({...base,emitters:[{position:[0,0,0],count:32769}]}),"count");
bad(()=>simulateParticles({...base,emitters:[{position:[0,0,0],count:6}],neighborLimit:2}),"neighborLimit");
bad(()=>simulateParticles({...base,emitters:[{position:[0,0,0],count:1700}],duration:50}),"sampled centers");
bad(()=>simulateParticles({...base,colliders:[{kind:"plane",point:[0,0,0],normal:[0,0,0]}]}),"plane normal");
bad(()=>simulateParticles({...base,fluid:{mass:1e6}}),"support");
bad(()=>simulateParticles({...base,velocity:[0,0,0],wind:()=>[1,NaN,0]}),"wind");
bad(()=>simulateParticles({...base,iterations:16,duration:100,emitters:[{position:[0,0,0],count:50}]}),"step budget");
bad(()=>fluidSurface("liquid",simulateParticles(base),{origin:[0,0,0],size:[1,1],cells:[180,180]}),"point samples");
export default [];
"#,
    );
}

#[test]
fn emitted_spheres_have_binary_motion_and_lifetime_visibility() {
    let ops = execute(
        "visibility",
        r#"
const track=simulateParticles({duration:1,radius:0.04,rate:20,gravity:[0,0,0],contact:false,
    emitters:[{position:(t,i)=>[t,1,i],count:3,velocity:[2,0,0],interval:0.25,lifetime:0.4}]});
export default particleOperations("drops",track);
"#,
    );
    let s = apply(&Scene::default(), ops.as_array().unwrap()).unwrap().scene;
    let obj = &s.objects["drops/particle.2"];
    let visible = obj.visible.as_ref().unwrap();
    assert_eq!(visible.scalar(0.24), 0.);
    assert_eq!(visible.scalar(0.25), 1.);
    assert_eq!(visible.scalar(0.66), 0.);
    let p = world_at(&s, &resolve(&s).unwrap(), "drops/particle.2", 0.5).t;
    assert!((p[0] - 0.75).abs() < 1e-6);
    assert_eq!(p[2], 1.);
    assert!(ops[0]["position"]["sampled"].as_str().is_some());
}

#[test]
fn particle_examples_produce_renderable_scene_documents() {
    for name in ["particles", "fluid"] {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(format!("../../examples/scenes/{name}.ops.ts"));
        let ops = run_operations(&path).unwrap_or_else(|e| panic!("{e:#}"));
        let s = apply(&Scene::default(), ops.as_array().unwrap()).unwrap().scene;
        let data = lower(&s, &View::default()).unwrap();
        let objects = data["objects"].as_array().unwrap();
        if name == "particles" {
            assert_eq!(objects.len(), 57);
            assert!(objects.iter().any(|o| o["motion"]["offset"]["sampled"].is_string()));
        } else {
            let fluid = objects.iter().find(|o| o["id"] == "/liquid").unwrap();
            assert_eq!(fluid["deform"]["frames"], 49);
            assert!(fluid["deform"]["positions"].as_str().unwrap().len() < 1_000_000);
        }
    }
}
