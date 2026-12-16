// A held pouring lip, gravity-driven jet and a ceramic bowl with a floating fruit.
import { video, buffer } from "scenewright";
import { liquid } from "scenewright/liquid";
import { surfaces } from "scenewright/surfaces";
import { cameraPath } from "scenewright/cinema";
import { rehearse } from "scenewright/rehearse";

const fps=30,duration=4;
function ease(x:number){const u=Math.min(1,Math.max(0,x));return u*u*(3-2*u);}
const flow=liquid({duration,rate:180,vessels:{
  jug:{radius:.038,height:.095,ml:320,slosh:.35,
    pose:t=>({lip:[-.02,.236,0],tilt:12+62*(ease((t-.3)/2)-ease((t-2.5)/1.2))}),
    color:"mix(vec3f(.018,.079,.086),vec3f(.54,.34,.096),1.-smoothstep(.008,.012,abs(v-.64)))"},
  bowl:{radius:.074,height:.052,ml:160,pose:{bottom:[.048,.003,0]},wall:.003,
    float:{radius:.013,relativeDensity:.62,offset:[-.036,-.012],color:"#d84a2c"}}
}});
const pour=flow.part(buffer,{fps,color:"#efae49"});
const brass={cells:[48,16] as [number,number],wrapU:true,color:"#b99562",metal:.88,roughness:.29};
const scene=surfaces({parts:[pour],patches:{
  foot:{...brass,position:"swBall(u,v,vec3f(-.02,.006,-.14),vec3f(.065,.006,.065))"},
  pillar:{...brass,position:"swCapsule(u,v,vec3f(-.02,.008,-.14),vec3f(-.02,.236,-.14),.009)"},
  spindle:{...brass,position:"swCapsule(u,v,vec3f(-.02,.236,-.14),vec3f(-.02,.236,-.056),.009)"},
  lever:{...brass,position:"swCapsule(u,v,vec3f(-.02,.236,-.056),"+pour.world("jug",[0,.059,-.056])+",.006)"},
  hinge:{...brass,position:"swCapsule(u,v,"+pour.world("jug",[0,.059,-.056])+","+pour.world("jug",[0,.059,-.048])+",.009)"},
  table:{cells:[2,2],position:"swPlane(u,v,vec3f(0.),vec3f(50,0,0),vec3f(0,0,50))",color:"#151b24",mirror:.17,roughness:.45}
}});
const lens=cameraPath([
  {time:0,eye:[.31,.43,.61],aim:[-.022,.131,0],fov:34},
  {time:2,eye:[.09,.392,.597],aim:[-.019,.131,0],fov:34},
  {time:4,eye:[-.11,.43,.60],aim:[-.01,.131,0],fov:34}
]);
export default video({size:[960,540],fps,duration},()=>scene.render({
  camera:lens.at,center:[0,.16,0],radius:.42,supersample:2,aperture:.002,sun:[-.55,.96,.36],key:"#fff0dd",softness:.18,
  rim:{from:[.6,.45,-.7],color:"#ffcc91",power:1.7},intensity:2.4,fill:.92,haze:0,
  finish:{grain:.008,glow:.07,exposure:1.1}
}));
export const checks=rehearse({
  "balance ml":{tolerance:1e-7,sample:t=>flow.at(t).error},
  "no lost ml":{tolerance:0,sample:t=>flow.at(t).blocked+flow.at(t).spilled},
  "received ml":{at:[3.9],tolerance:.01,sample:t=>Math.abs(flow.at(t).cups.bowl.ml-422.49)},
  "lip on GPU":{tolerance:.00001,unit:"m",sample:t=>{
    const a=scene.point(t,"pour_jug_surface",0,.5),g=flow.at(t).cups.jug;
    return g.overflow>0?Math.hypot(...a.map((v,i)=>v-g.lip[i])):0;
  }}
});
