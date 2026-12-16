// A spiral shell in bronze. Three passes, one sparse history, no mesh cache.
import { buffer, video } from "scenewright";
import { rotary, turningProfile } from "scenewright/forge";
import { surfaces } from "scenewright/surfaces";
import { rehearse } from "scenewright/rehearse";

const fps=30, duration=30;
const form=turningProfile([[0,.065],[.08,.066],[.22,.047],[.52,.093],[.85,.055],[1,.035]]);
const job=rotary({
  height:.24, stock:.108, cells:[200,140], park:.29, mount:{axis:[0,1,.16],origin:[0,.06,0]},
  target:(u,a)=>{
    const flute=.009*Math.sin(Math.PI*u)*Math.cos(10*a-9*u);
    const ribs=.0035*Math.cos(28*a+20*u)*Math.exp(-8*(1-Math.cos(a)) - 28*(u-.54)**2);
    return form(u)+flute+ribs;
  },
  passes:[
    {during:[.6,3],bit:.004,trace:[[0,-30,.08,.059],[1,330,.08,.059]]},
    {during:[4,19],bit:.013,turns:54},
    {during:[20,28],bit:.004,sector:[-32,32],band:[.36,.72],strokes:40},
  ],
});
const shell=job.surface(buffer,{fps,duration,name:"bronze",stock:{
  color:"mix(vec3f(.38,.11,.034),vec3f(.95,.52,.18),.4+.45*swNoise(vec2f(32.*u,60.*v)))",
  metal:.74,roughness:.37,coat:.27,
}});
const scene=surfaces({parts:[shell],patches:{
  collet:{cells:[48,2],wrapU:true,position:"swRod(u,v,bronzeTool(vec3f(.114,0,0),t),bronzeTool(vec3f(.4,0,0),t),.023)",
    color:"#65727f",metal:.86,roughness:.23},
  grip:{cells:[48,2],wrapU:true,position:"swRod(u,v,bronzeTool(vec3f(.099,0,0),t),bronzeTool(vec3f(.114,0,0),t),.018)",
    color:"#dcb270",metal:.8},
  chuck:{cells:[64,2],wrapU:true,position:"swRod(u,v,bronzeWorld(vec3f(0,-.033,0)),bronzeWorld(vec3f(0,0,0)),.051)",
    color:"#303e49",metal:.72},
  plinth:{cells:[64,16],wrapU:true,position:"swBall(u,v,vec3f(0,.006,0),vec3f(.12,.029,.12))",
    color:"#526677",metal:.65},
  floor:{cells:[2,2],position:"swPlane(u,v,vec3f(0),vec3f(60,0,0),vec3f(0,0,60))",
    color:"#11222b",roughness:.41,mirror:.21},
}});
export default video({size:[768,768],fps,duration},()=>scene.render({
  camera:t=>{
    const a=.15+.88*Math.sin(1.56*t/duration);
    return {eye:[.64*Math.sin(a),.36,.64*Math.cos(a)],aim:[.012,.178,.024],fov:35};
  },
  center:[0,.18,0],radius:.34,fill:1.32,intensity:3.2,background:"#122331",mapSize:1024,
}));
const at=[0,2,7,14,19.5,23,29];
export const checks=rehearse({
  "GPU stock follows cut":{at,tolerance:2e-6,sample:t=>{
    const points=job.mesh(t).positions;
    let error=0;
    for(const i of [0,25,50,100,175]) for(const j of [0,11,70,125,140]) {
      const [x,y,z]=job.worldStock(t,points[j*200+i]);
      const [a,b,c]=scene.point(t,"bronze",i/200,j/140);
      error=Math.max(error,Math.hypot(a-x,b-y,c-z));
    }
    return error;
  }},
  "GPU cutter follows pose":{at,tolerance:2e-6,sample:t=>{
    const [x,y,z]=job.worldTool(t), [a,b,c]=scene.point(t,"bronzeBall",0,.5);
    return Math.hypot(a-x-job.pose(t).bit,b-y,c-z);
  }},
});
