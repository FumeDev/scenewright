// sw verify probe.ts --json. Change clearance to -.08 to drive a corner through the cloth.
// Check the whole contact patch. A single attached point can conceal penetration elsewhere.
import {video,buffer,compute,derive,draw} from "scenewright";
import {rehearse,gpuAt,type GpuSurface} from "scenewright/rehearse";
const clearance=.025;
const kernel=`
struct Corner { p:vec3f }
var<storage,read_write> corners:array<Corner>;
struct Params { gap:f32 }
fn step(i:u32,t:f32,p:Params) {
  var m=array<vec3f,7>(
    vec3f(-.8,0.,-.5),vec3f(.8,0.,-.5),vec3f(-.8,0.,.5),vec3f(.8,0.,.5),
    vec3f(-.1,.34,.1),vec3f(.1,.34,.1),vec3f(.15,p.gap+.2*abs(cos(PI*t)),.1));
  corners[i].p=m[i];
}
struct V { @builtin(position) pos:vec4f, @location(0) shade:f32 }
fn vertex(i:u32,j:u32)->V{
  var ids=array<u32,9>(0u,1u,3u,0u,3u,2u,4u,5u,6u);
  let a=corners[ids[j]].p;
  return V(vec4f(a.x,a.y+a.z*.6,.5-a.z*.4,1.),select(0.,1.,j>5u));
}
fn fragment(v:V)->vec4f{
  return vec4f(mix(vec3f(.02,.36,.33),vec3f(1.,.47,.06),v.shade),1.);
}`;
export default video({size:[320,180],duration:1,fps:24},()=>{
  const corners=buffer(7,{id:"surface"});
  const bind={corners},params={gap:clearance};
  derive(()=>compute(kernel,{bind,params}));
  return draw(kernel,{bind,instances:1,vertices:9,depth:true,clear:[.03,.04,.06,1]});
});
const cloth:GpuSurface={buffer:"surface",field:"p",grids:[{cells:[1,1]}]};
const finger:GpuSurface={buffer:"surface",field:"p",faces:[[4,5,6]]};
export const checks=rehearse({
  "no clipping":{at:[.25,.5,.75],unit:"count",tolerance:0,
    sample:t=>gpuAt(t).intersections(cloth,finger)},
  "tip clearance":{at:[.5],tolerance:0,
    sample:t=>Math.max(0,.01-gpuAt(t).point("surface","p",6)[1])}
});
