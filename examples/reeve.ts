// The pulling cord enters the blue fold, the cuffs draw together, then
// the free tip retreats. All four ends travel on fixed-length geometry.
import {buffer,video} from "scenewright";
import {cameraPath} from "scenewright/cinema";
import {gpuAt,rehearse} from "scenewright/rehearse";
import {surfaces} from "scenewright/surfaces";
import {lacing} from "scenewright/lacing";
const fps=24,duration=4;
function pose(t:number){
 const x=Math.sin(Math.PI*t/2),w=.5-.5*Math.cos(Math.PI*t/2),tight=Math.exp(-8*(t-2.2)**2);
 const ax=.04*x,half=.102-.047*tight;
 return {ax,half,left:-.43+.12*w,right:.45-.1*w,level:.56+.09*x,depth:.42-.12*tight,
    feed:-.12+.38*w,tailX:.23+.06*x};
}

const motion=lacing({duration,fps,substeps:2,gap:.001,speed:2,
 marks:{tip:{cord:"flame",metres:1.74},front:{cord:"flame",metres:1.72,u:.17},
        back:{cord:"flame",metres:1.72,u:.67}},
 holds:[{hand:"feed",mark:"front",during:[0,1.4]},{hand:"pull",mark:"back",during:[1.3,2.7]},
   {hand:"feed",mark:"front",during:[2.6,4]}],
 guards:t=>{
   const {left,right}=pose(t);
   return {west:{a:[left,.52,-.16],b:[left,.52,.16],radius:.078},
           east:{a:[right,.52,-.51],b:[right,.52,-.17],radius:.078}};
 },
 cords:{
  azure:{length:2.85,radius:.016,bend:.044,segments:180,sides:10,route:t=>{
    const {ax,half,level,depth}=pose(t);
    return {eyes:{base:{center:[ax,level,0],axis:[0,1,0],across:[1,0,0],inner:.15,wire:0}},
     via:[[-.18,.18,0],{around:"west",turn:"cw"},{bight:"loop",eye:"base",depth,half,back:.23},[.28,.19,0]]};
  }},
  flame:{length:1.74,radius:.014,bend:.04,segments:128,sides:10,route:t=>{
    const {feed,tailX}=pose(t);
    return {via:[[.18,.21,-.34],{around:"east",turn:"ccw"},[tailX,.83,-.34],{through:"azure:loop",run:.245}],
     feed:[3,1.74-feed]};
  }}
 }});
const metal={color:"#e6b269",metal:.88,roughness:.25};
const woven=(base:string,stitches:number)=>({
  color:`mix(vec3f(${base}),vec3f(.98,.79,.39),smoothstep(.68,.86,cos(TAU*(v*${stitches}.+.19*cos(4.*TAU*u)))))`,
  bump:"vec2f(.05,.09)*sin(TAU*(u*9.+v*119.))",sheen:.7
});
const scene=surfaces({parts:[motion.part(buffer,{
  azure:woven(".014,.36,.63",52),flame:woven(".94,.067,.018",32),
  west:metal,east:metal
})],patches:{
  blueEnds:{...metal,copies:2,cells:[18,10],wrapU:true,position:"swBall(u,v,azureCenter(f32(i),t),vec3f(.016))"},
  redEnds:{...metal,copies:2,cells:[18,10],wrapU:true,position:"swBall(u,v,flameCenter(f32(i),t),vec3f(.014))"},
  panel:{cells:[1,1],position:"swPlane(u,v,vec3f(0,0,-.72),vec3f(20,0,0),vec3f(0,20,0))",
    color:"vec3f(.019,.041,.058)+.014*swNoise(w.xy*73.)"}
}});
const cam=cameraPath([
  {time:0,eye:[-.32,.84,2.16],aim:[0,.49,-.12],fov:34},
  {time:1.3,eye:[.89,1.34,1.24],aim:[0,.79,0],fov:32},
  {time:2.2,eye:[.56,1.02,.82],aim:[-.015,.785,0],fov:31},
  {time:3.25,eye:[-.88,1.05,1.16],aim:[-.02,.755,0],fov:32},
  {time:4,eye:[-.62,.76,2.18],aim:[0,.49,-.15],fov:34}
]);
export default video({fps,duration,size:[760,580]},()=>scene.render({
  camera:cam.at,sun:[-.61,.75,.7],radius:1.3,center:[0,.45,0],mapSize:1024,
  rim:{from:[.6,.3,-.66],power:1.4,color:"#a5efff"}
}));
export const checks=rehearse({
  "continuous link bounds":{at:[0],tolerance:.005,unit:"ratio",sample:()=>motion.report.strain},
  "cord against cord":{unit:"count",tolerance:0,sample:t=>scene.intersections(t,"azure","flame")},
  "fold skin":{unit:"count",tolerance:0,sample:t=>scene.intersections(t,"azure")},
  "tail skin":{unit:"count",tolerance:0,sample:t=>scene.intersections(t,"flame")},
  "cuffs":{unit:"count",tolerance:0,sample:t=>
    ["west","east"].reduce((n,g)=>n+scene.intersections(t,"azure",g).count+scene.intersections(t,"flame",g).count,0)},
  "drawn lengths":{tolerance:.0009,sample:t=>{
    const blue=motion.readback(scene,gpuAt(t),"azure"),red=motion.readback(scene,gpuAt(t),"flame");
    return Math.max(blue.error,red.error,blue.drift,red.drift);
  }},
  "handoff on skin":{tolerance:.00001,sample:t=>{
    const front=t<=1.4||t>=2.6;
    const p=scene.point(t,"flame",front?.17:.67,1.72/1.74);
    const grasp=motion.hand(front?"feed":"pull",t,[0,0,0]);
    return Math.hypot(...p.map((x,i)=>x-grasp[i]));
  }},
  "tracked tip":{tolerance:.00001,sample:t=>{
    const a=scene.point(t,"flame",0,1),b=scene.point(t,"flame",.5,1),target=motion.mark("tip",t);
    return Math.hypot(...target.map((x,i)=>x-(a[i]+b[i])*.5));
  }}
});
