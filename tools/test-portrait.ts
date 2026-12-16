// sw verify tools/test-portrait.ts
// Exercise compiled WGSL with more than one rig in a single GPU buffer.
import {video} from "scenewright";
import {portrait,type Portrait} from "scenewright/portrait";
import {surfaces} from "scenewright/surfaces";
import {rehearse,type MotionRule} from "scenewright/rehearse";

for(const invalid of [{catchlight:[0,0,0]}, {gaze:[0,1.1]}, {features:{chin:.79}},
  {diffusion:-.01}, {lookAt:[0,0,NaN]}, {browDensity:1.1}, {features:{eyeHeight:1.23}},
  {parting:-2}, {freckles:1.01}, {brows:-.1}, {pupil:NaN}] as Portrait[]){
  let caught=false;
  try{portrait({...invalid,detail:"far"});}catch{caught=true;}
  if(!caught)throw Error("Portrait accepted "+JSON.stringify(invalid));
}
const lead=portrait({name:"A",copies:2,parting:-.7,bun:true,flyaways:.31,stubble:.42,
  place:"p+vec3f(-.3+.2*f32(i),0.,0.)",
  blink:"select(clamp(1.-abs(4.*t-1.),0.,1.),0.,i==1u)",
  gaze:"vec2f(1.-2.*smoothstep(.25,.5,t),0.)",
  part:"smoothstep(.5,.75,t)",brows:"smoothstep(.5,.75,t)"});
const mid=portrait({name:"B",detail:"medium",cut:"coils",skin:"#744736",iris:"#503022",stubble:.93,
  features:{eyes:1.2,eyeWidth:1.15,chin:1.2},scale:.91,place:"p+vec3f(.1,0.,0.)",
  gaze:[-.5,.2],squint:.44,smile:.88});
const far=portrait({name:"C",detail:"far",cut:"crop",place:"p+vec3f(.3,0.,0.)",
  lookAt:"vec3f(.52-.44*smoothstep(0.,.5,t),0.,.36)"});
const vertices=(rig:typeof lead)=>Object.values(rig.patches).reduce((n,p)=>n+(p.cells[0]+1)*(p.cells[1]+1)*(p.copies??1),0);
if(vertices(mid)>22000||vertices(far)>4500||!lead.patches.AStubble||mid.patches.BStubble||!mid.patches.BHair||!far.patches.CEyes)
  throw Error("Unexpected portrait LOD budget or extra patches "+[vertices(mid),vertices(far)]);
for(const rig of [lead,mid,far])for(const [key,patch] of Object.entries(rig.patches))
  if(patch.rest?.some(p=>!p.every(Number.isFinite)))throw Error("Nonfinite point in "+key);
const set=surfaces({parts:[lead,mid,far]});
export default video({size:[1152,416],fps:24,duration:1},()=>set.render({
  camera:()=>({eye:[0,0,1.1],aim:[0,0,0],fov:17}),sun:[-.56,.52,.91],
  mapSize:1024,radius:.6,background:"#22232b",supersample:2
}));
// Each aperture is a separate measurement because closed-eye triangles
// intentionally collapse to a curve at the apex of the blink.
const eyelids:Record<string,MotionRule>={};
for(let j=0;j<4;j++){
  eyelids["lid separation and closure for eye "+j]={
    at:[0,.125,.25,.375,.5],tolerance:.000002,sample:t=>{
      let worst=0;
      for(let k=0;k<=12;k++){
        const u=k/12;
        const a=set.point(t,"AEyes",u,1,j),b=set.point(t,"AEyes",u,0,j);
        if(k===0||k===12||t===.25&&j<2)
          worst=Math.max(worst,Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]));
        if(k===6){
          const open=j<2?Math.min(1,Math.abs(t*4-1)):1;
          worst=Math.max(worst,Math.abs(a[1]-b[1]-.00811*open));
        }
      }
      return worst;
    }
  };
}
export const checks=rehearse({
  ...eyelids,
  "corneal bulge follows gaze for opposite eye handedness":{at:[0,.5],tolerance:.00001,sample:t=>{
    // At matching lateral UVs the orbital recess cancels, isolating
    // the two moving corneas. Compare the right and left eye directly.
    const right=set.point(t,"AEyes",.6875,.5,1)[2];
    const left=set.point(t,"AEyes",.6875,.5,0)[2];
    return Math.max(0,.00038-(t===0?1:-1)*(right-left));
  }},
  "world target tracks across a translated head":{at:[0,.5],tolerance:.00001,sample:t=>{
    const right=set.point(t,"CEyes",.6875,.5,1)[2];
    const left=set.point(t,"CEyes",.6875,.5,0)[2];
    return Math.max(0,.00032-(t===0?1:-1)*(right-left));
  }},
  "mouth opening lowers the chin":{at:[0,.75],tolerance:.000002,sample:t=>{
    const y=set.point(t,"ASkin",.5,0)[1];
    return Math.abs(y+(t===0?.099:.1031));
  }},
  "brow lift raises the roots":{at:[0,.75],tolerance:.000002,sample:t=>{
    const brow=set.point(t,"ABrows",0,0,98)[1];
    const root=lead.patches.ABrows.rest![98*24];
    const dx=Math.abs(root[0])-31.2;
    return Math.abs(brow-.001*(root[1]+(t===0?0:5-.1*dx)));
  }}
});
