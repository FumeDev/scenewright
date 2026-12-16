// sw verify strand.ts. A free tip swings through a quarter turn.
// Replace strandPose with Cartesian point interpolation to reproduce length loss.
import { sampled, video } from "scenewright";
import { studio } from "scenewright/author";
import { lengthError, strandPose, strandClearance, strandCrossing } from "scenewright/strand";
import { rehearse } from "scenewright/rehearse";

const a = [[0,.4,0],[.1,.4,0],[.2,.4,0],[.3,.4,0]];
const b = [[0,.4,0],[0,.3,0],[0,.2,0],[0,.1,0]];
const s = studio({world:{lighting:"studio"}});
export default video({size:[320,180],fps:24,duration:1},()=>{
  a.forEach((_,i)=>s.sphere("link"+i,{radius:.035, color:"#1ca8a4",
    position:sampled(t=>strandPose(a,b,t)[i],{rate:24})}));
  s.camera("main",{target:[.15,.25,0],distance:1.1,elevation:8,fov:26});
  return s.render();
});
// Check the interpolated joint positions used in the native scene.
const pose = (t:number) => a.map((_,i)=>s.pointAt("link"+i,t));
export const checks = rehearse({
  "length":{tolerance:.0003,sample:t=>lengthError(pose(t),.3)},
  "non-neighbor clearance":{tolerance:0,sample:t=>strandClearance(pose(t),.035)},
  "linear segment sweep":{unit:"count",tolerance:0,intervals:true,
    sample:(t,prev)=>strandCrossing(pose(prev),pose(t))}
},{substeps:2});
