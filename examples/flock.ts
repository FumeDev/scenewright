// A wave of lifted arms passes down the ranks. As the lanes narrow,
// performers lower their elbows early and open them again when space returns.
import {buffer,video} from "scenewright";
import {formation} from "scenewright/formation";
import {ensemble,ensemblePart} from "scenewright/ensemble";
import {surfaces} from "scenewright/surfaces";
import {cameraPath} from "scenewright/cinema";
import {rehearse} from "scenewright/rehearse";
const fps=24,duration=5;
function ranks(spacing:number,z:number) {
  return Array.from({length:28},(_,i)=>{
    const lane=i%7-3;
    return [lane*spacing,z-1.52*Math.floor(i/7)-.3*Math.abs(lane)];
  });
}
const plan=formation({radius:.46,keys:[
  {points:ranks(1.92,0),marks:{lead:3}},
  {points:ranks(1.12,3.2),time:2.5,ordered:true},
  {points:ranks(1.88,6.4),time:duration,ordered:true}
]});
const clip=ensemble({plan,fps,ease:.38,gesture:({id,t,side})=>{
  const wave=3.45*t-.75*Math.floor(id/7)-.31*Math.abs(id%7-3)+.17*side;
  return {raise:88+62*Math.sin(wave),forward:8*Math.cos(wave),bend:18+14*Math.cos(wave)};
}});
const company=ensemblePart(plan,clip,buffer,{lead:"lead",hat:"#173245",gloves:"#ffd584",
  coat:"select(mix(vec3f(.012,.11,.19),vec3f(.04,.52,.51),chorusPeople[i].look.z),vec3f(1.,.14,.028),i==3u)"});
const scene=surfaces({parts:[company],patches:{
  floor:{cells:[1,1],position:"swPlane(u,v,vec3f(0),vec3f(140,0,0),vec3f(0,0,140))",
    color:`mix(vec3f(.45,.23,.122),vec3f(.782,.519,.32),
      1.-smoothstep(.02,.035,abs(length(w.xz)-7.45)))`}
}});
const cam=cameraPath([
  {time:0,eye:[-1,10.4,9.7],aim:[0,.7,-2.3],fov:40},
  {time:2.5,eye:[-3,6.2,10.1],aim:[0,1.,.77],fov:39},
  {time:5,eye:[2,4.4,11.4],aim:[0,1.28,5.6],fov:35}
]);
export default video({size:[800,480],duration,fps},()=>scene.render({
  camera:cam.at,sun:[-.62,.82,.33],center:[0,1,0],radius:10,mapSize:1536
}));
export const checks=rehearse({
  "upper body sweeps":{unit:"count",tolerance:0,sample:t=>clip.interval(t).conflicts},
  "gloves clear":{unit:"count",tolerance:0,sample:t=>scene.intersections(t,"chorusHand")},
  "lead glove follows hand":{tolerance:.00002,sample:t=>{
    const id=plan.id("lead"),h=plan.person(id).height;
    const p=scene.point(t,"chorusHand",0,0,2*company.copy(id));
    const q=clip.arm(id,-1,t).hand;
    return Math.hypot(p[0]-q[0],p[1]+.038*h-q[1],p[2]-q[2]);
  }}
});
