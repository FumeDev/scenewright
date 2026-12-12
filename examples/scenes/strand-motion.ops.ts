// A gust pushes a row of hanging fibers against a fixed crossbar.
// The upper support slides horizontally. The solver subtracts the support
// transform before the rig applies it to the returned vertex cache.
import { groom, type GroomDynamics } from "scenewright/character";
import { gridMesh } from "scenewright/stage";
import { add, program } from "scenewright/scene";

const top=0.26, travel=0.022, rodY=0.141, rodZ=0.043, rodRadius=0.012;
const emitter=gridMesh([0.163,0.006],4);
const yarn=groom(emitter,{
  seed:7, count:32, segments:9, sides:5, radius:0.00112, variation:0.026, taper:0.74,
  guides:[[[0,0,0],[0,-0.215,0]]], frizz:0.00028,
  weights:Array.from({length:emitter.vertices.length/8},()=>({slider:1})),
});
const dynamics:GroomDynamics={
  duration:1, rate:24, substeps:5, iterations:16, damping:3.4, drag:8, bend:15,
  wind:t=>[0.13,0,1.55*Math.sin(5.05*t)],
  frame:t=>({position:[travel*(t-0.5),top,0],rotation:[0,0,0,1]}),
  colliders:[{kind:"capsule",a:[-0.128,rodY,rodZ],b:[0.128,rodY,rodZ],radius:rodRadius}],
};
const {deform,stats}=yarn.simulate(dynamics);
if (!stats.projections || stats.maxTipOffset<0.04 ||
    stats.maxRelativeStretch>0.03 || stats.maxPenetration>0.0005) {
  throw new Error("Unexpected strand motion "+JSON.stringify(stats));
}
export default program(
  {op:"world",ground:{color:"#625752",roughness:0.51},
    environment:{width:512,field:{mix:[[0.13,0.12,0.1],[1.6,1.59,1.7],{smoothstep:[0.08,0.95,{y:"position"}]}]}},
    sun:{size:8,intensity:1.9,azimuth:-34,elevation:37}},
  {op:"material",name:"satin",color:"#186667",roughness:0.45,channels:{anisotropy:-0.72}},
  {op:"material",name:"brass",base:"metal",color:"#ddb16b",roughness:0.235},
  add("stand",{position:[0,0,0],check:false}),
  add("stand/base",{position:[0,0.009,0.018],shape:{kind:"box",size:[0.30,0.018,0.135],radius:0.003},
    material:{color:"#422715",roughness:0.34,channels:{height:{mul:[0.000065,{fbm:[{mul:["position",[40,1220,1200]]},4]}]}}}}),
  ...[-1,1].map((s,i)=>add("stand/post"+i,{position:[s*0.128,0.142,rodZ],material:"brass",
    shape:{kind:"cylinder",radius:0.005,height:0.248}})),
  ...[-1,1].map((s,i)=>add("stand/arm"+i,{position:[s*0.128,top,rodZ/2],rotation:[90,0,0],material:"brass",
    shape:{kind:"cylinder",radius:0.005,height:rodZ+0.01}})),
  add("stand/rod",{position:[0,rodY,rodZ],rotation:[0,0,90],material:"brass",
    shape:{kind:"cylinder",radius:rodRadius,height:0.262}}),
  add("stand/rail",{position:[0,top,0],rotation:[0,0,90],material:"brass",
    shape:{kind:"cylinder",radius:0.003,height:0.263}}),
  add("stand/holder",{position:[0,top,0],rig:{
    joints:[{name:"slider",offset:[0,0,0]}],
    controls:{slider:{translation:{keys:[[0,[-travel/2,0,0]],[1,[travel/2,0,0]]]}}},
  }}),
  add("stand/holder/sleeve",{joint:{name:"slider",rotation:[0,0,90]},material:"brass",
    shape:{kind:"cylinder",radius:0.007,height:0.184}}),
  add("stand/holder/fringe",{...yarn.part,deform,material:"satin"}),
  {op:"camera",name:"main",position:[0.545,0.301,0.82],lookAt:[0,0.132,0.023],
    sensorMm:[36,24],focalLengthMm:57,focus:"stand/rod",aperture:10},
  {op:"render",size:[960,540],camera:"main",duration:1,fps:24,engine:"pathtrace",
    samples:32,bounces:5,lens:{grain:0.02,vignette:0.14}},
);
