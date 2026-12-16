// Touch the unassisted lower corner of a suspended fabric sample. The
// hand reaches first, then the solver can load the cloth. No guide forces.
import {buffer,video} from "scenewright";
import {clothPart} from "scenewright/cloth";
import {finish} from "scenewright/finishes";
import {pinch} from "scenewright/grasp";
import {liftCloth} from "scenewright/pickup";
import {rehearse} from "scenewright/rehearse";
import {surfaces} from "scenewright/surfaces";

const fps=24,duration=3.75;
const rest=(u:number,v:number)=>[.154*u,.209*(1-v),.011*(1-Math.cos(6*Math.PI*u))];
const held:[number,number]=[1.125,2.75];
const sample=liftCloth({fps,duration,cells:[20,26],rest,skin:.001,settle:.05,
 pin:(u,v)=>v===0?rest(u,v):null,damping:4.6,bend:.12,iterations:10,substeps:4,
 contact:{sweep:false,strain:.05},
 wind:(_,t)=>[0,0,.36*Math.cos(3*t)]},
 {uv:[0,1],radius:.013,from:[-.083,-.045,.075],to:[-.125,-.07,.061],start:.08,
  during:held,end:3.72,close:.32,open:.10,rotate:u=>{
   const a=.5-.5*Math.cos(Math.PI*Math.min(1,u*1.35));
   return [-10*a,11*a,-10*a];
  },move:u=>{
   const a=.5-.5*Math.cos(Math.PI*Math.min(1,u*1.35));
   return [-.024*a,.009*a,.018*a];
 }});
const fingers=pinch("right",{gap:.001,forearm:.128});
const hand=fingers.rig.skin(t=>{
 const {at,closed}=sample.grip(t);
 return fingers.pose(at,sample.turn(t),closed);
},{duration,rate:fps,cell:.002});
const silk=finish.silk({color:"#882441",accent:"#cd4b48",uv:[.192,.209],angle:89});
const fabric=clothPart("fabric",sample.motion,buffer,{...silk,refine:2,
 paintSetup:silk.paintSetup+`
    let border=abs(.948-v-.009*sin(68.*u)-.006*sin(25.*u));
    let thread=(1.-smoothstep(.001,.004,border))+.8*(1.-smoothstep(.004,.008,abs(v-.979)));`,
 color:"mix(swFinRGB,vec3f(.78,.43,.13),thread)",metal:"swFinMetal+.82*thread"});
const set=surfaces({parts:[fabric,hand.part("grasp")],patches:{
 backdrop:{cells:[1,1],position:"swPlane(u,v,vec3f(0.,.12,-.31),vec3f(2.,0.,0.),vec3f(0.,2.,0.))",color:"#344048"},
 rail:{cells:[48,12],wrapU:true,position:"swRod(u,v,vec3f(-.08,.213,0),vec3f(.42,.213,0),.011)",...finish.brushed({color:"#c89860",uv:[.069,.5]})}
}});
export const study=(t:number)=>({phase:sample.grip(t),material:sample.position(t),worst:sample.motion.worst});
export default video({size:[720,860],fps,duration},()=>set.render({
 camera:t=>({eye:[.085+.016*t,.024+.022*t,.27],aim:[-.024,.026,.014],fov:42}),sun:[.72,.82,.31],
 center:[.036,.08,.02],mapSize:1536,radius:.29,softness:.26,ao:16,fill:.93,
 intensity:2.6,key:"#feeee3",rim:{from:[-.75,.28,-.49],power:1.2},supersample:2,aperture:.005
}));
export const checks=rehearse({
 ...sample.checks,
 grasp:set.grip({during:held,cloth:["fabric",...sample.material],
    pads:[["grasp",0,hand.pad("index")],["grasp",0,hand.pad("thumb")]],tolerance:.001}),
 clearance:{tolerance:0,unit:"count",sample:t=>set.intersections(t,"grasp","fabric")},
 fingers:{tolerance:0,unit:"count",sample:t=>set.intersections(t,"grasp")},
 cloth:{tolerance:0,unit:"count",sample:t=>set.intersections(t,"fabric")}
});
