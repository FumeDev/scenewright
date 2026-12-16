// A short approach, two-foot gap jump and walk-out on a second platform.
import { video } from "scenewright";
import { actor } from "scenewright/actor";
import { footwork } from "scenewright/footwork";
import { figure } from "scenewright/bodies";
import { surfaces } from "scenewright/surfaces";
import { rehearse } from "scenewright/rehearse";

const fps=30,duration=6.8;
// Align the last index phalanx (2,20,3 mm) with the beacon's X axis.
const pitch=Math.atan2(Math.hypot(2,20),3)*180/Math.PI;
const roll=Math.atan2(2,20)*180/Math.PI;
const motion=footwork(actor(),{route:[
  {time:.14,at:[-2.2,0,0]},
  {time:2.44,at:[-.56,0,0]},
  {time:2.97,at:[.56,0,0],jump:true},
  {time:5.24,at:[2.2,0,0]}
],actions:[{during:[5.4,6.12],pose:{head:[17,0,0]}}],
  holds:[{side:"right",during:[5.6,6.1],fade:[.52,.5],
    goal:{anchor:"indexTip",at:[2.72,1.32,.22],turn:[pitch,90,roll],spread:0,
      curl:{thumb:.3,index:0,middle:.7,ring:.8,little:.9}}}]});
const runner=motion.perform("solo");
const set=surfaces({parts:[figure(runner,{suit:"#165e63",shoes:"#151a21"})],patches:{
  beacon:{cells:[48,24],wrapU:true,position:"swBall(u,v,vec3f(2.7866,1.32,.22),vec3f(.059))",color:"#ffa85d",emission:"2.4*smoothstep(5.6,5.7,t)"},
  post:{cells:[24,8],wrapU:true,position:"swCapsule(u,v,vec3f(2.7866,.018,.22),vec3f(2.7866,1.28,.22),.018)",metal:.84,color:"#a08061"},
  platform:{copies:2,cells:[2,2],position:"swPlane(u,v,vec3f(select(-2.115,2.115,i==1u),0,0),vec3f(3.53,0,0),vec3f(0,0,2.4))",color:"#ccd3c9"},
  edge:{copies:2,cells:[1,1],position:"swPlane(u,v,vec3f(select(-.35,.35,i==1u),-.25,0),vec3f(0,.50,0),vec3f(0,0,2.4))",color:"#967d67"},
  fascia:{copies:2,cells:[1,1],position:"swPlane(u,v,vec3f(select(-2.115,2.115,i==1u),-.25,1.2),vec3f(3.53,0,0),vec3f(0,.5,0))",color:"#977061"}
}});
export default video({size:[960,540],fps,duration},()=>set.render({
  camera:t=>{
    const x=motion.pose(t).joints.hips[0]*.88;
    const y=.95+.16*Math.exp(-(((t-2.7)/.42)**2));
    return {eye:[x+1.84,1.36,4.2],aim:[x,y,0],fov:32};
  },radius:3.7,center:[0,.8,0],sun:[-.57,.91,.42],intensity:2.2,softness:.24,
  background:"#283342",rim:{from:[.61,.52,-.72],color:"#f8b27c",power:1.56}
}));
export const checks=rehearse({
  "planted feet and flight":{tolerance:.00001,unit:"m",sample:motion.audit},
  "tip meets light on GPU":{tolerance:.00002,unit:"m",during:[5.6,6.1],sample:t=>{
    const a=set.point(t,"soloRightIndex2",0,1),b=set.point(t,"beacon",.5,.5);
    return Math.hypot(...a.map((x,i)=>x-b[i]));
  }},
  "shoe pivots on GPU":{tolerance:.00002,unit:"m",sample:t=>{
    const joints=runner.pose(t).joints;
    let error=0;
    for(const {side,anchor} of motion.sample(t).support){
      const name=side==="left"?"soloLeftFoot":"soloRightFoot";
      const p=set.point(t,name,anchor==="toe"?.25:.75,1/6);
      const expected=joints[side+(anchor==="toe"?"Toe":"Heel")];
      error=Math.max(error,Math.hypot(...p.map((x,i)=>x-expected[i])));
    }
    return error;
  }},
  "toe and heel above platform":{tolerance:.00001,unit:"m",sample:t=>Math.max(0,-motion.audit(t).lowest)}
});
