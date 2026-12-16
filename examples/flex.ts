// A seamless fabric sleeve flexes over a pair of fixed-length links.
import {video} from "scenewright";
import {surfaces} from "scenewright/surfaces";
import {volumeRig,type VolumePose} from "scenewright/volumes";
import {rehearse} from "scenewright/rehearse";

const pose=(t:number):VolumePose=>{
  const a=1.08*(1-Math.cos(Math.PI*t));
  return {joints:{shoulder:[-.31,.26,0],elbow:[0,.26,0],wrist:[.27*Math.cos(a),.26+.27*Math.sin(a),0]}};
};
const arm=volumeRig({
  rest:pose(0).joints,cell:.005,blend:.019,
  bones:{
    upper:{from:"shoulder",to:"elbow",profile:[[0,.064],[.46,.067,.055],[.85,.046],[1,.04]]},
    lower:{from:"elbow",to:"wrist",profile:[[0,.04],[.31,.054,.044],[.83,.033],[1,.027]]}
  },
  correct:[{strokes:[{at:[-.145,.327,0],radius:[.137,.066,.08],push:.017}],
    amount:(_p,t)=>.5-.5*Math.cos(Math.PI*t)}]
});
export const study=(t:number)=>({topology:arm.topology,bones:arm.measure(pose(t)).detail});
const sleeve=arm.part("sleeve",pose,{
  color:"mix(vec3f(.024,.172,.145),vec3f(.61,.41,.132),smoothstep(.235,.236,p.x)-smoothstep(.248,.249,p.x))",
  roughness:.46,sheen:.45,coat:.12
});
const s=surfaces({parts:[sleeve],patches:{
  plinth:{cells:[1,1],position:"swPlane(u,v,vec3f(0.,.18,0.),vec3f(5,0,0),vec3f(0,0,5))",color:"#352e30",mirror:.24}
}});
export default video({size:[840,600],fps:30,duration:2},()=>s.render({
  camera:t=>({eye:[.28*t-.43,.62,1.02],aim:[-.055,.34,0],fov:29}),
  center:[0,.34,0],radius:.56,softness:.07,mapSize:1024,background:"#182330",
  rim:{from:[.4,.62,-.8],power:1.52,color:"#ffe6b5"}
}));
export const checks=rehearse({
 "link lengths":{tolerance:1e-6,sample:t=>arm.measure(pose(t)).error},
 "one closed mesh":{at:[0],tolerance:0,sample:()=>arm.topology.boundary+arm.topology.nonmanifold+Math.abs(arm.topology.components-1)}
});
