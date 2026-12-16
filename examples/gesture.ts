// Anatomical influences and contact checks share a single skinned mesh.
import {video} from "scenewright";
import {surfaces} from "scenewright/surfaces";
import {handRig,type HandPose} from "scenewright/anatomy";
import {rehearse} from "scenewright/rehearse";
const hand=handRig({forearm:.16});
const pose=(t:number):HandPose=>{
 const v=.5-.5*Math.cos(Math.PI*t);
 return {curl:{index:.08+.17*v,middle:.16+.24*v,ring:.32+.17*v,little:.38+.18*v,thumb:.17+.2*v},
    spread:1.55+.4*v,oppose:.21*v,turn:[-2,162-137*v,6]};
};
const live=hand.skin(pose,{duration:2,rate:30,cell:.00176});
const nail=live.attach([.035,.167,-.007]);
const s=surfaces({parts:[live.part("hand")]});
export default video({size:[624,780],fps:30,duration:2},()=>s.render({
 camera:t=>({eye:[.02,.074,.42],aim:[-.004,.064,0],fov:36}),sun:[-.52,.46,.81],radius:.22,center:[0,.06,0],
 mapSize:1536,background:"#1a242d",key:"#fff0e3",intensity:2.81,fill:.78,ao:16,softness:.25,
 rim:{from:[.74,.54,-.83],color:"#ffddbb",power:2.4},supersample:2,aperture:.008
}));
export const checks=rehearse({
  "self":{at:[0,.25,.5,.75,1,1.25,1.5,1.75],unit:"count",tolerance:0,sample:t=>s.intersections(t,"hand")},
  "nail follows the distal phalanx":{at:[0,.5,1,1.5],tolerance:.024,sample:t=>{
    const tip=hand.solve(pose(t)).point("indexTip");
    return Math.hypot(...nail(t).point.map((x,k)=>x-tip[k]));
  }},
  "gpu vertices":{at:[0,.5,1,1.5],tolerance:1e-6,sample:t=>{
    const mesh=live.at(t),i=Math.floor(mesh.vertices.length/16);
    return Math.hypot(...s.vertex(t,"hand",i).map((x,k)=>x-mesh.vertices[8*i+k]));
  }}
});
