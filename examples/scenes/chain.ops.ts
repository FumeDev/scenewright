import {add, dominoChain, material, program} from "scenewright/scene";

// Grow from 5 mm to 284 m by setting initialHeight to .005, count to 28 and duration to 18.
// Keep a local camera at the handoff, even as the subject changes scale.
const count = 6, growth = 1.5, initialHeight = .05, duration = 4;
const gapRatio = .54, thicknessRatio = .12;
const chain = dominoChain({count,initialHeight,growth,thicknessRatio,gapRatio,duration,
  pivot:"bottom-leading-edge",motion:"contact-constrained", material:"glaze"});
const target = [], distance = [];
let x = 0;
for (let i=0;i<count;i++) {
  const h = initialHeight * growth ** i;
  const t = (i+1)*duration/count;
  target.push([t,[x+.48*h,.65*h,0]]);
  distance.push([t,3.55*h]);
  x += (gapRatio+growth*thicknessRatio)*h;
}
export default program(
  {op:"material",name:"glaze",color:"#e04722",roughness:.29,coat:{weight:.3,roughness:.14}},
  {op:"material",name:"ivoryTile",color:"#ede4c9",roughness:.35},
  chain,
  Array.from({length:Math.floor(count/2)},(_,i)=>(
    {op:"set" as const,path:"domino/"+(2*i+2)+"/tile",material:"ivoryTile"})),
  add("floor",{shape:{kind:"box",size:[x*6,.02,x*6]},position:[0,-.01,0],
    material:material.concrete({aggregateSize:.003,weathering:.72,seams:Math.max(.32,x/48)})}),
  {op:"world",lighting:"soft",sun:{azimuth:148,elevation:38,intensity:3,size:2}},
  {op:"camera",name:"track",target:{keys:target},distance:{keys:distance},azimuth:-12,elevation:14,fov:39},
  {op:"render",duration,engine:"pathtrace",bounces:4,fps:30,camera:"track",size:[960,540],samples:16},
);
