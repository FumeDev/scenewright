// The prop and the hand use the same grip centre. Check real triangles
// throughout the approach, closure and release, including between fingers.
import {video} from "scenewright";
import {surfaces} from "scenewright/surfaces";
import {handleGrip} from "scenewright/grasp";
import {finish} from "scenewright/finishes";
import {rehearse,meshClearance,meshContact,type Guard} from "scenewright/rehearse";

const duration=2.6,fps=30,radius=.0175;
const guard:Guard={a:[-.25,0,0],b:[.25,0,0],radius};
const grip=handleGrip("right",{radius,forearm:.16});
function ease(x:number){return .5-.5*Math.cos(Math.PI*Math.max(0,Math.min(1,x)));}
const closed=(t:number)=>ease((t-.13)/.68)-ease((t-1.85)/.65);
const pose=(t:number)=>grip.pose([0,0,0],[-18+22*t/duration,0,0],closed(t));
const hand=grip.rig.skin(pose,{duration,rate:fps,cell:.002});
export const study=(t:number)=>{
  const m=hand.at(t);
  return {closed:closed(t),gap:meshClearance(m,guard).gap,self:meshContact(m).count};
};
const set=surfaces({parts:[hand.part("hand")],patches:{
  bar:{cells:[64,24],wrapU:true,position:"swRod(u,v,vec3f(-.25,0,0),vec3f(.25,0,0),.0175)",
    ...finish.brushed({color:"#dcb377",uv:[.11,.5],angle:90,roughness:.28})},
  wall:{cells:[1,1],position:"swPlane(u,v,vec3f(0.,0.,-.3),vec3f(2.,0.,0.),vec3f(0.,2.,0.))",color:"#28313c"}
}});
export default video({size:[720,780],duration,fps},()=>set.render({
 camera:t=>{
   const theta=1.19-.68*t;
   const m=closed(t);
   return {eye:[.32*Math.sin(theta),.067-.04*t,.32*Math.cos(theta)],aim:[0,-.007-.018*m,-.014],fov:44-8*m};
 },radius:.29,mapSize:1536,softness:.16,supersample:2,rim:{from:[-.58,.83,-.75],power:1.8},
 background:"#102533",intensity:2.8,aperture:.009
}));
export const checks=rehearse({
 "bar clearance":{tolerance:0,sample:t=>set.clearance(t,"hand",guard)},
 "contact under load":{during:[.84,1.83],tolerance:.0006,sample:t=>Math.abs(set.clearance(t,"hand",guard).gap)},
 "no pierced fingers":{tolerance:0,unit:"count",sample:t=>set.intersections(t,"hand")}
});
