// Coastal wind. A gilt silk mantle dips into shallow water, then lifts.
import {buffer,video} from "scenewright";
import {actor} from "scenewright/actor";
import {figure} from "scenewright/bodies";
import {finish} from "scenewright/finishes";
import {rehearse} from "scenewright/rehearse";
import {surfaces} from "scenewright/surfaces";
import {wardrobe} from "scenewright/wardrobe";

const duration=2.5,fps=24,level=.185;
const sol=actor().perform("sol",t=>{
  const a=.5-.5*Math.cos(2*Math.PI*t/duration);
  return {hips:[-.06*a,.928-.095*a,0],turn:[0,12*a,0],chest:[2,17*a,4*a],head:[0,28*a,0],
    leftFoot:[.136,0,.092],rightFoot:[-.145,0,-.032],
    leftHand:[.365+.16*a,1.01+.21*a,.18],rightHand:[-.34,1.01,.19]};
});
const cape=wardrobe(sol,{kind:"cape",duration,fps,cells:[10,12],contact:{strain:.06},
  length:u=>1.24-.16*(2*u-1)**2,train:.34,pleats:[3,.038],follow:.9,
  wind:(_,t)=>[1,0,-1.35-3*Math.exp(-14*(t-1.71)**2)],
  water:{level,drag:13,dry:7}});
const dye=finish.silk({color:"#cc282c",accent:"#7a1d3b",uv:[.68,1.27]});
const silk=cape.part("veil",buffer,{...dye,
  paintSetup:dye.paintSetup+`
    let radial=abs(vec2f(u-.5,(v-.51)*1.63));
    let star=min(dot(radial,vec2f(.35,1.)),dot(radial,vec2f(1.,.35)));
    let halo=abs(length(radial)-.195);`,
  color:`mix(swFinRGB,vec3f(1.,.58,.14),
    1.-smoothstep(.003,.006,min(abs(min(min(u,1.-u),min(v,1.-v))-.046),
    min(halo,min(abs(star-.095),star-.062)))))`,darken:.68,wet:{coat:.58}});
const suit=figure(sol,{fit:false,suit:"#134052",face:{hair:"#361f23",bun:true}});
const s=surfaces({parts:[suit,silk],patches:{
  clasps:{copies:2,cells:[24,10],wrapU:true,metal:.84,color:"#ffd789",
    position:"swCapsule(u,v,veilPoint(.2+.6*f32(i),0.,t),veilPoint(.2+.6*f32(i),0.,t)+.062*sol(t).chestZ,.018)"},
  water:{cells:[1,1],position:"swPlane(u,v,vec3f(0,.185,0),vec3f(140,0,0),vec3f(0,0,140))",
    color:"#1b6978",mirror:.53,roughness:.19,
    bump:"vec2f(.034,.019)*sin(54.*length(w.xz*vec2f(1.,.87))-5.*t)+vec2f(.013,.029)*sin(61.*w.z+1.8*t)"}
}});
export default video({duration,fps,size:[576,704]},()=>s.render({
  camera:t=>({eye:[1.79-1.29*t,1.32,-2.81],aim:[0,.96,-.1],fov:39}),
  sun:[.65,.77,-.54],mirrorY:level,center:[0,.93,0],radius:1.54,mapSize:1024,
  rim:{from:[-.77,.48,.4],power:1.92,color:"#ffd996"},background:"#173949"
}));
export const checks=rehearse({
  "seam on shoulder frame":{tolerance:.00001,sample:t=>{
    const p=s.point(t,"veil",.2,0),q=cape.mount(t,.2);
    return Math.hypot(...p.map((x,i)=>x-q[i]));
  }},
  "torso clearance":{unit:"count",tolerance:0,sample:t=>s.intersections(t,"veil","solTorso")},
  "limb clearance":{unit:"count",tolerance:0,sample:t=>
    ["LeftArm","RightArm","LeftLeg","RightLeg"].reduce((n,key)=>n+s.intersections(t,"veil","sol"+key).count,0)},
  "fold clearance":{unit:"count",tolerance:0,sample:t=>s.intersections(t,"veil")},
  "contact shortfall":{at:[0],tolerance:.001,sample:()=>Math.max(cape.worst.body,cape.worst.self)},
  "peak strain":{unit:"ratio",at:[0],tolerance:.06,sample:()=>cape.worst.strain},
  "hem darkens":{unit:"ratio",at:[duration-1/fps],tolerance:.5,sample:t=>1-cape.saturation(t,.5,1)}
});
