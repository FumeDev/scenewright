"""Regression probes for the embedded animation library. Run after a release build.

The default test exercises actual GPU positions. --cpu avoids GPU setup and only
runs the numerical, topology and kinematics checks.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import json
import subprocess

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("sw", type=Path, nargs="?", default=ROOT / "target/release/sw")
parser.add_argument("--cpu", action="store_true")


def check(sw, folder, name, source, status="passed"):
    file = folder / f"{name}.ts"
    file.write_text(source)
    r = subprocess.run(
        [sw, "verify", file, "--json"], cwd=folder, text=True, capture_output=True
    )
    assert r.stdout.startswith("{"), (r.stderr[-800:], r.stdout[-800:])
    value = json.loads(r.stdout)
    assert value["status"] == status, (value, r.stderr)
    assert (r.returncode == 0) == (status == "passed"), (r.returncode, status)
    print(name, value["status"], sum(t["samples"] for t in value["results"]), "samples")
    return {t["id"]: t for t in value["results"]}


RELATIONS = """
import {rehearse,meshContact} from "scenewright/rehearse";
import {assembly,boundary,plane,repair,seat} from "scenewright/relations";
import {surface} from "scenewright/solid";
import {boxMesh} from "scenewright/stage";
import {form,sweep} from "scenewright/sculpt";
import {volumeRig} from "scenewright/volumes";
const block=boxMesh([.5,.05,.5]);
const limit=boundary(surface(block));
const path=sweep([[0,.0298,0],[0,.06,0],[.01,.09,0]],.009,8);
const pushed=repair(path,[limit],{clearance:.005,maxMove:.003,tolerance:1e-7});
if(!pushed.passed||!pushed.moved||pushed.before<.00018||meshContact(pushed.mesh,block).count)
  throw Error("Mesh projection failed");
if(limit.measure([0,.01,0]).gap>=0)throw Error("Interior signed distance");
const hand=seat(path,[0,.025,0],[0,1,0],{clearance:.0001});
if(!hand.passed||meshContact(hand.mesh,block).count)throw Error("Plane seating failed");
const rest={base:[0,.13,0],bend:[.1,.13,0],tip:[.1,.03,0]};
const frame=assembly({base:{at:rest.base,fixed:true},bend:{at:rest.bend,parent:"base"},
  tip:{at:rest.tip,parent:"bend",radius:.03}}).reach("tip",[.06,.03,0],[1,1,0]).contact("tip",plane([0,0,0]));
const result=frame.solve();
if(!result.passed)throw Error(result.detail);
const body=volumeRig({cell:.004,rest,bones:{
  proximal:{from:"base",to:"bend",profile:.014},distal:{from:"bend",to:"tip",profile:.013}
}});
const shape=form(body.mesh).mark("heel",[.1,.018,0]);
const moved=body.at(()=>result,0);
const heel=shape.at("heel",moved);
if(!heel.point.every(Number.isFinite)||Math.abs(heel.point[0]-.06)>.016)throw Error("Skin landmark drift");
export const checks=rehearse({lengths:frame.verify(()=>result.joints,[0,.04],1e-6)},{fps:25,duration:.08});
"""



SCULPT = """
import {sculpt,sculptPatch,landmark,groom,strain} from "scenewright/sculpt";
import {armature,bindSkin} from "scenewright/rigging";
import {handRig} from "scenewright/anatomy";
import {cameraPath,keepInShot,project} from "scenewright/cinema";
import {rehearse} from "scenewright/rehearse";
const rig=armature({
  tip:{at:[0,.2,0],influence:false,parent:"link"},
  base:{at:[0,0,0],radius:.03},link:{at:[0,.1,0],parent:"base",radius:.03}
});
const shape={sections:[[0,0,0],[.1,.04,.04],[.2,0,0]],sides:16,steps:4};
const mesh=sculpt(shape);
const brush={at:[.028,.1,.028],radius:.015,pull:[.01,0,0],mirror:true};
const edited=sculpt({base:mesh,strokes:[brush]});
const back=sculptPatch({...shape,strokes:[brush]});
const skin=bindSkin(mesh,rig.rig,t=>rig.solve({rotate:{base:[0,0,t*90]}}).pose,{duration:1,rate:24});
const at=skin.attach([0,.1,.04]);
function assert(ok,msg){if(!ok)throw Error(msg);}
const near=(x,y)=>Math.abs(x-y)<1e-7;
const close=(a,b)=>a.every((x,k)=>near(x,b[k]));
function throws(fn){try{fn();}catch(e){return true;}return false;}
function p(m,i){return m.vertices.slice(i*8,i*8+3);}
const marker=landmark(mesh,[0,.1,.04]);
const shift=rig.solve({reach:[{from:"base",end:"tip",to:[.09,.1,.04],pole:[.1,0,0]}]});
const checkMath=()=>{
 assert(throws(()=>armature({a:{at:[0,0,0],parent:"a"}})),"cycle");
 assert(throws(()=>rig.chain("tip","link")),"direction");
 assert(shift.error<.0001,"near IK");
 assert(near(rig.solve({reach:[{from:"base",end:"tip",to:[0,.32,0]}]}).error,.12),"far IK");
 const contact=[0,.1,.04];
 assert(marker.distance<1e-7&&close(marker.at(mesh).point,contact),"rest triangle");
 const broken={...mesh,indices:mesh.indices.map(n=>n+1)};
 assert(throws(()=>marker.at(broken))&&throws(()=>strain(mesh,broken)),"changed topology");
 assert(close(at(1).point,[-.1,0,.04]),"rigged triangle");
 assert(near(strain(mesh,skin.at(.5)).error,0),"rigid edge");
 assert(throws(()=>sculpt({...shape,sections:[[0,0,0],[1,0,0]]})),"collapsed profile");
 assert(throws(()=>sculpt({...shape,strokes:[{...brush,radius:0}]})),"radius");
 assert(throws(()=>sculpt({...shape,strokes:[{...brush,at:[]}]})),"empty stroke");
 const ring=1+3*16;
 const dx=(i)=>p(edited,ring+i)[0]-p(mesh,ring+i)[0];
 assert(dx(10)>.009&&near(dx(6),-dx(10))&&near(dx(2),0),"mirror");
 assert(back.rest.length===17*9&&close(back.rest[4*17+10],p(edited,ring+10)),"patch");
 const fur=groom({count:5,steps:4,sides:3,radius:(i,v)=>.001*(1-v),path:(i,v)=>[.02*i,v,v*v*.1]});
 assert(fur.rest.length===100&&close(fur.rest[16],[0,1,.1]),"tips");
 assert(throws(()=>groom({count:1,steps:2,path:()=>[0,0,0],radius:.1})),"stationary");
 assert(throws(()=>handRig({scale:-.4})),"hand scale");
 const a=handRig(),b=handRig({side:"left"});
 for(const turn of [0,.27,.7,1]){
  const left=b.solve({curl:turn,oppose:turn,spread:3});
  const right=a.solve({curl:turn,oppose:turn,spread:3});
  for(const key of Object.keys(a.marks)){
   const [x,y,z]=right.point(key);
   assert(close(left.point(key),[-x,y,z]),"hand symmetry "+key);
  }
 }
 const size=[360,640];
 const lens=cameraPath([{time:0,eye:[0,0,.2],aim:[0,0,0],fov:25},{time:1,eye:[1,1,.2],aim:[0,0,0],fov:35}]);
 assert(near(lens.at(.5).fov,30)&&close(lens.at(-1).eye,[0,0,.2]),"lens");
 const p0=[1,.2,.1],fitted=keepInShot(lens.at(0),[{at:p0,radius:.1}],{size,margin:.08});
 const [x,y,z]=project(fitted,p0,size);
 assert(fitted.retreat>0&&x>=22&&x<=338&&y>=22&&y<=618&&z>0,"frame");
 return 0;
};
export const checks=rehearse({
  "model":{at:[0],tolerance:0,sample:checkMath}
},{duration:1,fps:24});
"""

MESH = """
import {video} from "scenewright";
import {surfaces,meshPatch} from "scenewright/surfaces";
import {modelPart} from "scenewright/models";
import {sculptPatch} from "scenewright/sculpt";
import {rehearse,gpuAt} from "scenewright/rehearse";
import {paper} from "scenewright/paper";
const fold=paper({size:[.3,.2],center:[0,.05,0],folds:[{crease:[[.45,0],[.45,1]],pick:[.8,.4],during:[.1,.7],degrees:67}]});
const cache=fold.bake({fps:12,duration:1});
const v0=[.73,.526];
const s=surfaces({parts:[modelPart("paper",cache,{color:"#af7144"})],patches:{
  panel:{...meshPatch({positions:[[0,.2,0],[.2,.2,.1],[0,.2,.3]],triangles:[[0,1,2]]}),
    copies:2,position:"p+vec3f(.41*f32(i),0,0)",color:"#8f1518"},
  cast:{...sculptPatch({sections:[[-.1,0,0],[0,.055,.042],[.1,0,0]],sides:20,steps:4}),
    position:"p+vec3f(.26,.16,.21)",color:"vec3f(.4,.21+p.y,.07)",metal:.9},
  base:{cells:[1,1],position:"swPlane(u,v,vec3f(0.),vec3f(4,0,0),vec3f(0,0,4))",color:"#29323b",mirror:.2}
}});
export default video({fps:12,duration:1,size:[320,200]},()=>s.render({
  camera:t=>({eye:[-.62,.56,.77],aim:[.1,.13,.1],fov:43}),mapSize:256,softness:.1,radius:.72,
  aperture:.008,supersample:2,rim:{from:[1,1,-1],color:"#ffe4df"}
}));
export const checks=rehearse({
  fold:{tolerance:1e-6,sample:t=>{
    const p=s.point(t,"paper",...v0), ref=fold.grip(t,v0).point;
    return Math.hypot(...p.map((x,j)=>x-ref[j]));
  }},
  "odd face":{at:[0,1],tolerance:1e-6,sample:t=>Math.abs(s.vertex(t,"panel",1,1)[0]-.61)},
  "ground":{unit:"count",tolerance:0,sample:t=>s.intersections(t,"paper","base")},
  "mesh witness":{at:[0],tolerance:1e-6,sample:t=>Math.abs(gpuAt(t).nearest([.015,.29,.05],s.surface("panel",0)).error-.09)},
  "cast":{at:[0],tolerance:1e-6,sample:t=>Math.abs(s.point(t,"cast",.5,.5)[2]-.252)}
});
"""

GRIP = """
import {video} from "scenewright";
import {surfaces} from "scenewright/surfaces";
import {rehearse} from "scenewright/rehearse";
const s=surfaces({patches:{
  sheet:{cells:[17,15],position:"swPlane(u,v,vec3f(0.),vec3f(.3,0,0),vec3f(0,0,.31))",color:"#b98932"},
  pads:{cells:[16,12],copies:2,wrapU:true,position:"swBall(u,v,vec3f(0.,select(-1.,1.,i==0u)*DISTANCE,0.),vec3f(.017))",color:"#417712"}
}});
export default video({fps:10,duration:.4,size:[192,120]},()=>s.render({
 camera:t=>({eye:[.05,.22,.25],aim:[0,0,0],fov:42}),mapSize:128,radius:.25,ao:0,finish:false
}));
export const checks=rehearse({
  "both":s.grip({during:[0,.3],pads:[["pads",0],["pads",1]],cloth:["sheet",.5,.5],tolerance:.0005}),
  "midpoint":{tolerance:.0003,sample:t=>{
    const q=s.point(t,"sheet",.5,.5),a=s.point(t,"pads",0,0,0),b=s.point(t,"pads",0,1,1);
    return Math.hypot(...q.map((v,k)=>v-(a[k]+b[k])/2));
  }}
});
"""

if __name__ == "__main__":
    args = parser.parse_args()
    sw = args.sw.resolve()
    with TemporaryDirectory() as path:
        folder = Path(path)
        check(sw, folder, "sculpt", SCULPT)
        check(sw, folder, "relations", RELATIONS)
        if not args.cpu:
            data = check(sw, folder, "triangles", MESH)
            assert data["odd face"]["samples"] == 2
            check(sw, folder, "touch", GRIP.replace("DISTANCE", ".0171"))
            gap = check(sw, folder, "air", GRIP.replace("DISTANCE", ".027"), "failed")
            assert gap["both"]["failed"] == 4 and gap["midpoint"]["failed"] == 0
            cross = check(sw, folder, "pierce", GRIP.replace("DISTANCE", ".011"), "failed")
            for report in cross.values():
                assert report["collisionSamples"] == 4
            assert cross["midpoint"]["worst"]["error"] < 1e-6
            assert cross["midpoint"]["worst"]["crossings"] > 0
            check(sw, folder, "gesture", (ROOT / "examples/gesture.ts").read_text())
