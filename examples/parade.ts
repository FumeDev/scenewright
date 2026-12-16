// An opening fan folds into a pinwheel. The scarlet marshal keeps the same
// identity through the handoff. All marks are XZ in metres.
import {video,buffer} from "scenewright";
import {formation,fromMask,alongPath,marchers,plantedFoot} from "scenewright/formation";
import {surfaces} from "scenewright/surfaces";
import {cameraPath} from "scenewright/cinema";
import {rehearse} from "scenewright/rehearse";

const block=fromMask(Array(6).fill("##########"),1.19);
const fan=Array.from({length:5},(_,i)=>alongPath(
  [[-6.6,-3.5+1.3*i],[0,-1.5+1.3*i],[6.6,-3.5+1.3*i]],12)).flat();
const wheel=Array.from({length:5},(_,i)=>Array.from({length:12},(_,j)=>{
  const r=1.62+1.05*Math.floor(j/2),a=i*2*Math.PI/5+.14*r+(j%2-.5)*1.1/r;
  return [r*Math.sin(a),r*Math.cos(a)];
})).flat();
const plan=formation({radius:.423,speed:2.25,keys:[
  {points:block,marks:{marshal:25},hold:.35},
  {points:fan,hold:.25},
  {points:wheel,marks:{marshal:0},hold:.7}
]});
const duration=plan.duration;
const move=cameraPath([
  {time:0,eye:[-4,6.7,11.4],aim:[0,.75,.7],fov:44},
  {time:duration*.44,eye:[-.2,16,11],aim:[0,.5,0],fov:41},
  {time:duration,eye:[1,22,1.2],aim:[0,0,0],fov:39}
]);
const s=surfaces({parts:[marchers(plan,buffer,{lead:"marshal"})],patches:{
  court:{cells:[1,1],position:"swPlane(u,v,vec3f(0),vec3f(220,0,0),vec3f(0,0,220))",
    color:`mix(mix(vec3f(.415,.194,.103),vec3f(.18,.072,.052),smoothstep(7.44,7.49,length(w.xz))),
      vec3f(.795,.646,.438),
      1.-smoothstep(.025,.04,abs(length(w.xz)-7.37)))`}
}});
export default video({size:[800,560],fps:24,duration},()=>s.render({
  camera:move.at,radius:10,center:[0,.8,0],sun:[-.68,.9,.35],mapSize:1536
}));
export const checks=rehearse({
  "swept discs":{at:[0],tolerance:0,sample:()=>Math.max(0,-plan.report.clearance)},
  "boot clearance":{unit:"count",tolerance:0,sample:t=>s.intersections(t,"marchBoot")},
  "left boot sole":{tolerance:.00002,sample:t=>{
    const p=s.point(t,"marchBoot",0,0,2*plan.id("marshal"));
    const expected=plantedFoot(plan,"marshal",t,-1);
    const toe=.021*plan.person("marshal").height;
    const [x,y,z]=expected.position;
    return Math.hypot(p[0]-x-toe*Math.sin(expected.yaw),p[1]-y,p[2]-z-toe*Math.cos(expected.yaw));
  }}
});
