// Three connected hinges. The moving pad and the checks use the mesh cache.
import { sampled, video } from "scenewright";
import { studio, material } from "scenewright/author";
import { paper } from "scenewright/paper";
import { rehearse } from "scenewright/rehearse";

const fps=30, duration=3;
const sheet=paper({size:[.48,.19],center:[0,.001,0],folds:[
  {crease:[[.25,0],[.25,1]],pick:[1,.5],during:[.2,2.3],degrees:78},
  {crease:[[.50,0],[.50,1]],pick:[1,.5],during:[.2,2.3],degrees:-156},
  {crease:[[.75,0],[.75,1]],pick:[1,.5],during:[.2,2.3],degrees:156},
]});
const mesh=sheet.bake({fps,duration});
const frame=(t:number)=>mesh.deform.frames[Math.round(t*fps)];
const uv:[number,number]=[.90,.5];
const fit=sheet.fitPad({uv,maximum:.018,during:[0,duration],fps:fps*2});
const radius=.85*fit.radius;
const pad=(t:number)=>sheet.grip(t,uv,frame(t)).pads(radius)[0];

export default video({size:[960,540],fps,duration},()=>{
  const s=studio({world:{lighting:"studio",ground:false,
    sun:{azimuth:-60,elevation:42,intensity:1.55}}});
  s.plane("desk",{size:[4,4],castShadow:false,material:material.slate({color:[.026,.046,.062]})});
  s.mesh("paper",{...mesh,color:"#ef834b"});
  s.sphere("guide",{radius,position:sampled(pad,{rate:fps}),material:material.brushedBrass()});
  s.camera("main",{target:[-.038,.04,0],distance:.84,fov:26,azimuth:8,elevation:27});
  return s.render();
});
export const checks=rehearse({
  "pad tangency":{tolerance:1e-7,unit:"m",sample:t=>Math.abs(sheet.clearance(t,pad(t),radius,frame(t)).gap)},
  "rigid panels":{tolerance:1e-7,sample:t=>sheet.audit(t,frame(t)).strain},
  "clear desk":{tolerance:0,unit:"m",sample:t=>Math.max(0,-sheet.audit(t,frame(t)).minY)},
  "no crossings":{tolerance:0,unit:"count",sample:t=>sheet.audit(t,frame(t)).piercings.length}
});
