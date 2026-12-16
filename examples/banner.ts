// A hanging pennant brushes a ceramic float, dips into water, then rises.
// Wet fibres keep their darker colour. Only the top hem is locked.
import {buffer,video} from "scenewright";
import {cloth,clothPart} from "scenewright/cloth";
import {surfaces} from "scenewright/surfaces";
import {rehearse} from "scenewright/rehearse";

const fps=24,duration=4,level=.12;
const height=(t:number)=>1.62-.34*(1-Math.cos(.5*Math.PI*t));
const cut=(u:number,v:number)=>[(u-.5)*(1.04+.12*v),1.62-1.33*v,.076*v*Math.sin(6*Math.PI*u)];
const fabric=cloth({
  cells:[14,16],fps,duration,rest:cut,substeps:2,iterations:5,
  pin:(u,v,t)=>v===0?[(u-.5)*1.04,height(t),0]:null,
  bodies:()=>[{a:[.48,.24,-.13],radius:.18,name:"float"}],
  water:{level,current:[-.27,0,.2],dry:5,drag:16},
  wind:(_,t)=>[.3,0,-1.1+.65*Math.sin(4*t)],skin:.004
});
const silk=clothPart("silk",fabric,buffer,{
  color:`mix(vec3f(.67,.048,.014),vec3f(1.,.68,.235),
    1.-smoothstep(.008,.014,min(abs(min(min(u,1.-u),min(v,1.-v))-.049),
      abs(length(vec2f(u-.5,(v-.46)*1.27))-.23))))`,
  bump:"vec2f(.018*sin(871.*u),.018*sin(1054.*v))",darken:.68,sheen:.6
});
const s=surfaces({parts:[silk],code:`
  fn spar(t:f32)->vec3f{return vec3f(0,1.65505-.34*(1.-cos(.5*PI*t)),0);}`,
  patches:{
    rod:{cells:[36,6],wrapU:true,position:"swRod(u,v,spar(t)-vec3f(.68,0,0),spar(t)+vec3f(.68,0,0),.035)",color:"#d6a450",metal:.9},
    ends:{copies:2,cells:[24,12],wrapU:true,position:"swBall(u,v,spar(t)+vec3f(.68*(2.*f32(i)-1.),0,0),vec3f(.052))",color:"#ecc576",metal:.8},
    float:{cells:[48,32],wrapU:true,position:"swBall(u,v,vec3f(.48,.24,-.13),vec3f(.18))",color:"#36a6aa",coat:.9},
    water:{cells:[1,1],position:"swPlane(u,v,vec3f(0,.12,0),vec3f(20,0,0),vec3f(0,0,20))",color:"#164b56",bump:"vec2f(.08,.044)*sin(82.*length(w.xz*vec2f(.32,1.))-7.*t)*exp(-2.5*abs(w.z))",roughness:.19,mirror:.39}
  }
});
export default video({size:[600,720],fps,duration},()=>s.render({
  camera:t=>({eye:[.91-.47*t,1.23,3.1],aim:[0,.84,0],fov:37}),
  mirrorY:level,radius:1.45,center:[0,.8,0],mapSize:1024,sun:[-.55,.7,.49],background:"#0d242e"
}));
export const checks=rehearse({
  "peak strain":{unit:"ratio",at:[0],tolerance:.06,sample:()=>fabric.worst.strain},
  "wet hem after lift":{unit:"ratio",at:[duration-1/fps],tolerance:.2,
    sample:t=>1-fabric.saturation(t,.5,1)},
  "attached hem":s.grip({during:[0,duration-1/fps],cloth:["silk",.5,0],pads:[["rod"]],tolerance:.0002}),
  "float clearance":{unit:"count",tolerance:0,sample:t=>s.intersections(t,"silk","float")},
  "no fold crossings":{unit:"count",tolerance:0,sample:t=>s.intersections(t,"silk")},
  "cache position":{tolerance:.00001,sample:t=>{
    const q=fabric.point(t,.38,.84),p=s.point(t,"silk",.38,.84);
    return Math.hypot(...q.map((x,i)=>x-p[i]));
  }}
});
