// Two grips draw a loose knot tight, then ease back. Only frame zero is authored.
// sw verify cinch.ts checks length, contact and linear sweeps between saved poses.
import {video,buffer} from "scenewright";
import {ropePath,ropeTube} from "scenewright/rope";
import {tether} from "scenewright/tether";
import {strandClearance,strandCrossing,lengthError} from "scenewright/strand";
import {surfaces} from "scenewright/surfaces";
import {rehearse} from "scenewright/rehearse";

const fps=30,duration=3,segments=68,radius=.023;
// An open trefoil with free space above and below each crossing.
const through=Array.from({length:37},(_,i)=>{
  const a=Math.PI+.42+i*(2*Math.PI-.84)/36;
  return [.14*(Math.sin(a)+2*Math.sin(2*a)),.6-.14*(Math.cos(a)-2*Math.cos(2*a)),.07*Math.sin(3*a)];
});
through.unshift([.64,1,.07]);
through.push([-.64,1,-.07]);
const route=ropePath({radius,bend:.031,through});
const motion=tether({initial:route.fit(route.length),fps,duration,segments,iterations:48,
  pins:[0,1].map(u=>({u,at:(t:number)=>[(1-2*u)*(.64+.395*(1-Math.cos(2*t))),1,(1-2*u)*.07]}))
});
const tube=ropeTube({fps,duration,segments,pose:motion.pose});
const s=surfaces({code:tube.code,patches:{
  silk:{...tube.patch,sheen:.65,color:`
    mix(mix(vec3f(.017,.22,.26),vec3f(.89,.18,.048),smoothstep(.45,.55,v)),
      vec3f(.98,.76,.4),smoothstep(.82,.93,cos(TAU*(v*20.+.1*cos(TAU*u*3.)))))`},
  grips:{cells:[32,18],copies:2,wrapU:true,
    position:"swBall(u,v,cordCenter(f32(i),t),vec3f(.061))",color:"#dfac63",metal:.8},
  wall:{cells:[1,1],position:"swPlane(u,v,vec3f(0,0,-.32),vec3f(8,0,0),vec3f(0,8,0))",color:"#343045"}
}});
export default video({size:[800,540],fps,duration},()=>s.render({
  camera:t=>{
    const u=Math.min(1,Math.max(0,(t-1.5)/1.42)),zoom=u*u*(3-2*u);
    const y=.18+zoom*(motion.pose(t).at(.5*route.length)[1]-.18);
    return {eye:[.38*zoom,y+.52-.35*zoom,4-3.12*zoom],aim:[0,y,0],fov:33};
  },
  radius:2,center:[0,.2,0],mapSize:1024,sun:[-.42,.7,.83]
},{cord:buffer(tube.data.length,{data:tube.data})}));
const points=(t:number)=>motion.pose(t).points(segments);
export const checks=rehearse({
  "tube self intersections":{unit:"count",tolerance:0,sample:t=>s.intersections(t,"silk")},
  "solver residual":{tolerance:.0005,sample:motion.residual},
  "length":{tolerance:.003,sample:t=>lengthError(points(t),route.length)},
  "self clearance":{tolerance:0,sample:t=>strandClearance(points(t),radius)},
  "no linear crossings":{unit:"count",intervals:true,tolerance:0,
    sample:(t,prev)=>strandCrossing(points(prev),points(t))}
});
