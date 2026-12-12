//! Free-surface topology, solver scale and lowered scene playback, all in QuickJS.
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
use serde_json::Value;
use std::{fs, path::PathBuf};

fn execute(name: &str, body: &str) -> Value {
    let dir = std::env::temp_dir().join(format!("sw-liquid-{}-{}", name, std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("check.ops.ts");
    fs::write(
        &path,
        format!(
            r#"
import {{ simulateParticles, fluidVolume, fluidMesh }} from "scenewright/particles";
function close(x,y,tol=1e-5){{if(!Number.isFinite(x) || Math.abs(x-y)>tol) throw new Error(x+" expected "+y)}}
function check(ok,message){{if(!ok) throw new Error(message)}}
const base={{duration:0.1, rate:10, radius:.05, gravity:[0,0,0], substeps:1, contact:false}};
{body}"#
        ),
    )
    .unwrap();
    let result = run_operations(&path).unwrap_or_else(|e| panic!("{e:#}"));
    fs::remove_dir_all(dir).unwrap();
    result
}

#[test]
fn free_surface_welds_cavities_and_stacked_droplets_with_opposite_winding() {
    execute(
        "cavity",
        r#"
// A closed box of particles with empty space inside, plus two separate drops
// directly above it in the same XZ column. No single-valued height can fit it.
const centers = [];
for(let x=-3;x<=3;x++)for(let y=-3;y<=3;y++)for(let z=-3;z<=3;z++){
 if(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))===3)centers.push([x*.1,y*.1,z*.1]);
}
centers.push([0,.58,0], [0,.91,0]);
const cloud=simulateParticles({...base,emitters:[{position:(_,i)=>centers[i],count:centers.length}]});
const {positions:p,triangles:faces,volume,samples}=fluidMesh(cloud,0);
check(samples<30000 && volume>0, "expected sparse positive surface");
const n=p.length, parent=p.map((_,i)=>i), edges=new Map();
const find=i=>{while(i!==parent[i])i=parent[i]; return i};
for(const tri of faces){
 for(let k=0;k<3;k++){
  const i=tri[k], j=tri[(k+1)%3];
  check(i!==j && p[i] && p[j],"bad edge");
  const key=Math.min(i,j)*n+Math.max(i,j);
  const e=edges.get(key)??[0,0];
  e[0]++; e[1]+=i<j?1:-1; edges.set(key,e);
  parent[find(i)]=find(j);
 }
}
for(const [count,orientation] of edges.values()){
 check(count===2 && orientation===0,"crack or flipped neighboring triangles");
}
const signed=new Map();
for(const [i,j,k] of faces){
 const a=p[i],b=p[j],c=p[k],component=find(i);
 const det=a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);
 signed.set(component,(signed.get(component)??0)+det/6);
}
const volumes=Array.from(signed.values()).sort((a,b)=>a-b);
check(volumes.length===4 && volumes[0]<-.05 && volumes[1]>0 && volumes[2]<.002 && volumes[3]>.28,
 "bad cavity or droplet volumes "+JSON.stringify(volumes));
close(volume,volumes.reduce((a,b)=>a+b,0),1e-10);
const isolated=simulateParticles({...base,emitters:[{count:1,position:[-11,25,3]}]});
const sphere=fluidMesh(isolated,0,{cell:.015,smooth:0});
const analyticRadius=2.7*base.radius*Math.sqrt(1-Math.cbrt(.56));
close(sphere.volume/(4*Math.PI*analyticRadius**3/3),1,.05);
close(sphere.center[0],-11,.0006);
export default [];
"#,
    );
}

#[test]
fn compressed_4096_particle_block_reconstructs_and_keeps_its_centroid() {
    execute(
        "scale",
        r#"
const batch=simulateParticles({...base,iterations:2, fluid:{}, emitters:[{count:4096,
  position:[0,1,0],shape:{kind:"grid",cells:[16,16,16],spacing:.0975}}]});
check(batch.stats.maxActive===4096 && batch.stats.peakCompression>.01,"no compression solve");
check(batch.stats.gridBuilds===3 && batch.stats.neighborPairs>100000,"missing pairs");
check(batch.stats.candidateTests<1400000,"unexpected grid cost");
const center=[0,0,0];
for(let i=0;i<batch.count;i++){
 const p=batch.at(i,.1);
 for(let j=0;j<3;j++)center[j]+=p[j]/batch.count;
}
close(center[0],0);close(center[1],1);close(center[2],0);
const mesh=fluidMesh(batch,.1);
check(mesh.active===4096 && mesh.volume>3 && mesh.volume<5,"wrong block volume "+mesh.volume);
check(mesh.triangles.length>10000 && mesh.samples<80000,"invalid sparse surface");
export default [];
"#,
    );
}

#[test]
fn grid_agrees_with_exhaustive_pairs_and_handles_large_empty_spans() {
    execute(
        "hash",
        r#"
const n=191, support=.21;
const cloud=simulateParticles({...base,seed:491,fluid:{support,mass:.01},
 emitters:[{count:n,position:[-.2,.119,.3],shape:{kind:"box",size:[1,1,1]}}]});
check(cloud.stats.gridBuilds===1,"stationary solve repeated an unchanged projection");
let pairs=0;
const degree=Array(n).fill(0);
for(let i=0;i<n;i++)for(let j=0;j<i;j++){
 const a=cloud.at(i,0),b=cloud.at(j,0);
 if(Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])<=support*1.000001){
  pairs++;degree[i]++;degree[j]++;
 }
}
check(cloud.stats.neighborPairs===pairs && cloud.stats.peakNeighbors===Math.max(...degree),"grid skipped or duplicated a pair");
const wide=simulateParticles({...base,emitters:[{count:2,position:(_,i)=>[500*i,800*i,-200*i]}]});
const mesh=fluidMesh(wide,0);
check(mesh.samples<200 && mesh.triangles.length>100,"empty space consumed memory or lost a droplet");
export default [];
"#,
    );
}

#[test]
fn snapshot_switches_track_birth_death_stride_and_world_position() {
    let ops = execute(
        "sequence",
        r#"
const cloud=simulateParticles({...base,duration:1,rate:10,emitters:[
 {count:1,position:[-8,2,4],velocity:[1,0,0],start:.1,lifetime:.5},
 {count:1,position:[-8,3,4],start:.4,lifetime:.4},
]});
check(!fluidMesh(cloud,0).triangles.length,"particle visible before birth");
const still=fluidVolume("still",cloud,{at:.3});
check(still.length===1 && !still[0].visible && still[0].path==="still","bad frozen mesh");
export default [...still,...fluidVolume("splash",cloud,{stride:2})];
"#,
    );
    let s = apply(&Scene::default(), ops.as_array().unwrap())
        .unwrap()
        .scene;
    assert_eq!(ops.as_array().unwrap().len(), 4);
    for (time, active) in [
        (0., ""),
        (0.19, ""),
        (0.2, "splash/frame.2"),
        (0.4, "splash/frame.3"),
        (0.61, "splash/frame.4"),
        (0.8, ""),
    ] {
        let shown: Vec<_> = s
            .objects
            .iter()
            .filter(|(_, o)| o.visible.as_ref().is_some_and(|v| v.scalar(time) > 0.5))
            .map(|(id, _)| id.as_str())
            .collect();
        assert_eq!(shown.join(""), active, "{time}");
    }
    let data = lower(&s, &View::default()).unwrap();
    let still = data["objects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["id"] == "/still")
        .unwrap();
    assert_eq!(still["shape"]["kind"], "mesh");
    assert!((ops[0]["position"][0].as_f64().unwrap() + 7.8).abs() < 0.002);
}

#[test]
fn reconstruction_limits_apply_across_all_snapshots() {
    execute(
        "budget",
        r#"
const bad=(fn,word)=>{let ok=false;try{fn()}catch(e){ok=String(e).includes(word)} check(ok,"expected rejection "+word)};
const track=simulateParticles({...base,emitters:[{count:1,position:[0,0,0]}]});
const one=fluidMesh(track,0).triangles.length;
bad(()=>fluidVolume("x",track,{maxTriangles:one+1}),"maxTriangles");
bad(()=>fluidMesh(track,.2),"time");
bad(()=>fluidMesh(track,0,{threshold:0}),"threshold");
bad(()=>fluidMesh(track,0,{cell:.002,support:1}),"kernel taps");
bad(()=>fluidVolume("x",track,{at:0,stride:1}),"stride");
const long=simulateParticles({...base,duration:13,emitters:[{count:1,position:[0,0,0]}]});
bad(()=>fluidVolume("long",long),"128 snapshots");
check(fluidVolume("long",long,{stride:26}).length===6,"stride did not bound snapshots");
export default [];
"#,
    );
}

#[test]
fn splash_example_lowers_every_snapshot() {
    let path =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../examples/scenes/splash.ops.ts");
    let ops = run_operations(&path).unwrap_or_else(|e| panic!("{e:#}"));
    let scene = apply(&Scene::default(), ops.as_array().unwrap())
        .unwrap()
        .scene;
    let data = lower(&scene, &View::default()).unwrap();
    let liquid: Vec<_> = data["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|o| o["id"].as_str().unwrap().starts_with("/splash/"))
        .collect();
    assert!(liquid.len() >= 10);
    assert!(liquid.iter().all(|o| o["visible"]["keys"].is_array()));
    let dir = std::env::temp_dir().join(format!("sw-liquid-splash-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    scene.save(&dir.join("splash.scene.json")).unwrap();
    let script = dir.join("study.ts");
    fs::write(
        &script,
        r#"import {sceneFilm} from "scenewright/world";
        export default sceneFilm("./splash.scene.json",{engine:"pathtrace"});"#,
    )
    .unwrap();
    let graph = run_script(&script, &mut Fonts::new()).unwrap().graph;
    let mut compiled = 0;
    for n in graph.nodes {
        let kind = match &n.kind {
            NodeKind::Compute(c) => KernelKind::Compute {
                step: c.step.clone(),
                init: c.init.clone(),
            },
            NodeKind::Image(_) => KernelKind::Image,
            _ => continue,
        };
        if let Err(e) = compile_kernel(&kind, n.kind.kernel().unwrap()) {
            panic!("{}: {e:#?}", n.id);
        }
        compiled += 1;
    }
    assert!(compiled > 0);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
#[ignore = "full particle budget and one 3D reconstruction, about twelve seconds in QuickJS"]
fn full_particle_budget_reconstructs_32768_active_particles() {
    let start = std::time::Instant::now();
    let stats = execute(
        "block",
        r#"
const motion=simulateParticles({
  duration:.01, rate:100, substeps:1, iterations:2, radius:.02, fluid:{},
  emitters:[{count:32768,position:[0,1.5,0],shape:{kind:"grid",cells:[32,32,32],spacing:.0399},jitter:.0001}],
});
const mesh=fluidMesh(motion,.01);
check(mesh.active===32768 && motion.stats.gridBuilds===3,"incomplete solve");
check(mesh.samples>250000 && mesh.triangles.length>100000,"incomplete reconstruction");
close(mesh.volume/(motion.stats.volume*mesh.active),1,.05);
export default [motion.stats,{samples:mesh.samples,triangles:mesh.triangles.length,volume:mesh.volume}];
"#,
    );
    eprintln!("Solve and mesh took {:?}  {}", start.elapsed(), stats);
}
