// sw verify tools/test-kinematics-gpu.ts
import {video} from "scenewright";
import {actor} from "scenewright/actor";
import {figure} from "scenewright/bodies";
import {kinematics} from "scenewright/kinematics";
import {surfaces} from "scenewright/surfaces";
import {rehearse} from "scenewright/rehearse";

// A supported knee bend. The gauge passes through the moving suit at .5 s.
const rider=actor().perform("rider",t=>{
  const bend=Math.sin(Math.PI*t)**2;
  return {leftFoot:[.145,0,0],rightFoot:[-.145,0,0],hips:[0,.93-.24*bend,-.09*bend],chest:[14*bend,0,0]};
});
const set=surfaces({parts:[figure(rider,{face:false,fit:{cell:.018}})],patches:{
  gauge:{cells:[24,24],wrapU:true,color:"#d27649",
    position:"swCapsule(u,v,vec3f(-.43,1.,.39-.38*sin(PI*t)),vec3f(.43,1.,.39-.38*sin(PI*t)),.02)"},
  fixed:{cells:[24,24],wrapU:true,color:"#72b5de",
    position:"swCapsule(u,v,vec3f(-.43,.65,.68),vec3f(.43,.65,.68),.03)"}
}});
const motion=kinematics(rider,{during:[0,1],hz:48});
const probe=kinematics(rider,{during:[0,1],props:{
  gauge:t=>({a:[-.43,1,.39-.38*Math.sin(Math.PI*t)],b:[.43,1,.39-.38*Math.sin(Math.PI*t)],radius:.02})
}});
export default video({size:[480,540],fps:24,duration:1},()=>set.render({
  camera:()=>({eye:[1.5,1.27,3],aim:[0,.8,0],fov:37}),sun:[-.5,.8,.6],radius:1.4,center:[0,1,0],mapSize:512
}));
const at=[0,.5];
const crossed=probe.crossings(set,{at,against:["gauge"]});
const estimateRule=probe.rules(["prop"])["rider prop"];
export const checks=rehearse({
  ...motion.rules(),
  "clear bar avoids suit and shoes":motion.crossings(set,{at,parts:["riderSuit","riderLeftFoot","riderRightFoot"],against:["fixed"]}),
  "proxy and triangles detect embedded gauge":{at,tolerance:0,unit:"count",sample:(t,prev)=>{
    const actual=crossed.sample(t,prev);
    const approx=estimateRule.sample(t,prev);
    if(!actual||typeof actual==="number"||approx===null)return null;
    const estimate=typeof approx==="number"?approx:approx.error;
    return Number((actual.error>0)!==(t===.5))+Number((estimate>.01)!==(t===.5));
  }},
  "rendered outsole sits flat":{at,tolerance:.000001,sample:t=>{
    let error=0;
    for(let i=0;i<40;i++)error=Math.max(error,Math.abs(set.point(t,"riderLeftFoot",i/40,1/6)[1]));
    return error;
  }}
});
