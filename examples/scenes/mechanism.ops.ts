import {add,program} from "scenewright/scene";
import {auditMotion,cradle,drive,flight,gate,gearTrain,mechanism,rolling,screw} from "scenewright/mechanism";

// All positions describe the marble center. The wire guides are offset to support it.
// The screw advances one pitch per arriving runner. A timed launch catches the return.
const duration=4;
const course=mechanism({
  start:[-.24,.065,0], name:"mill", radius:.012, count:8, loop:true, duration, mass:.012,
  material:["chrome","copper"], railMaterial:"gold",
  cues:{crest:{phase:.25},release:{after:"crest",offset:1.2}},
  steps:[
    screw("rise",[-.24,.365,0],{center:[-.29,0],until:"crest"}),
    drive("cross",[.19,.365,0],{seconds:1}),
    rolling("drop",[.27,.305,0],{until:"release"}),
    flight("jump",[.2,.145,.06],{seconds:.2}),
    drive("return",[-.24,.065,0],{until:duration}),
  ],
});
const latch=gate({
  name:"latch",center:[-.025,.376,0],offset:[0,.043,0],size:[.01,.028,.044],
  period:duration,times:course.events.filter(e=>e.name==="cross").map(e=>e.at+.5),
  rise:.12,hold:.12,material:"copper",
});
// The audit covers linearly interpolated runners, the rail capsules and translating latch.
// The rotating screw and gears need separate checks.
auditMotion(course.runners,{obstacles:[...course.obstacles,latch.obstacle],strict:true});
const gears=gearTrain({
  teeth:[24,12,18],module:.005,origin:[-.18,.235,-.054],duration,turns:3,loop:true,
  material:"gold",accent:"jade",
});
const pendulum=cradle({
  center:[.146,.184,-.044],radius:.014,period:course.spacing*2,mass:.014,amplitude:13,wireMaterial:"gold",
});
const top=.184+pendulum.length;
export default program(
  {op:"material",name:"gold",color:"#e8ad54",metallic:.82,roughness:.26},
  {op:"material",name:"jade",color:"#17685e",metallic:.12,roughness:.29},
  {op:"material",name:"copper",color:"#dd5731",metallic:.38,roughness:.23},
  {op:"material",name:"ivory",color:"#efe5c5",roughness:.39},
  add("plinth",{shape:{kind:"box",size:[.76,.031,.32],radius:.014},position:[0,.016,0],material:"jade"}),
  add("deck",{shape:{kind:"box",size:[.731,.006,.293],radius:.002},position:[0,.034,0],material:"gold"}),
  add("panel",{shape:{kind:"box",size:[.595,.23,.02],radius:.009},position:[.027,.189,-.103],material:"ivory"}),
  ...[-.18,-.09,-.015].map((x,i)=>add("pin"+i,{shape:{kind:"cylinder",radius:.008,height:.046},
    position:[x,.235,-.075],rotation:[90,0,0],material:"jade"})),
  ...[.055,.237].map((x,i)=>add("frame"+i,{shape:{kind:"cylinder",radius:.006,height:top-.037},
    position:[x,(top+.037)/2,-.126],material:"jade"})),
  ...[.055,.237].map((x,i)=>add("cantilever"+i,{shape:{kind:"box",size:[.012,.012,.094],radius:.003},
    position:[x,top,-.085],material:"jade"})),
  ...[-.232,.285].map((x,i)=>add("stand"+i,{shape:{kind:"box",size:[.027,.118,.019],radius:.003},
    position:[x,.096,-.103],material:"jade"})),
  add("mount",{shape:{kind:"box",size:[.021,.034,.077],radius:.003},position:[-.025,.31,-.068],material:"gold"}),
  add("beam",{shape:{kind:"box",size:[.207,.012,.016],radius:.003},position:[.146,top,-.044],material:"jade"}),
  add("guide",{shape:{kind:"box",size:[.032,.132,.016],radius:.005},position:[-.025,.371,-.034],material:"jade"}),
  course.ops, latch.ops, gears.ops, pendulum.ops,
  {op:"world",lighting:"soft",ground:{color:"#e7dcc8",roughness:.48},sun:{azimuth:115,elevation:43,intensity:2.4,size:7}},
  {op:"camera",name:"hero",position:[.34,.445,1.03],lookAt:[0,.22,0],fov:30},
  {op:"render",camera:"hero",duration,fps:30,size:[960,540],engine:"pathtrace",samples:12,bounces:4},
);
