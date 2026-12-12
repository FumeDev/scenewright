// Two flexible lamp stems using the same two-link reach. One uses linear
// skinning, one uses dual quaternions. Their shades are rigid attachments.
import { add, program, type Operation } from "scenewright/scene";
import { bakeSkin, clip, jointOperations, layer, skeleton, solveIK, type Motion, type Vec3 } from "scenewright/character";

const duration = 4;
const rig = skeleton([
  { name: "base", offset: [0,-0.5,0], radius: 0.14 },
  { name: "joint", parent: "base", offset: [0,0.5,0], radius: 0.14 },
  { name: "socket", parent: "joint", offset: [0,0.5,0], influence: false },
]);
const pan = clip([
  [0, { socket: { rotation: [15,-40,0] } }],
  [2, { socket: { rotation: [0,40,0] } }, "smooth"],
  [4, { socket: { rotation: [15,-40,0] } }, "smooth"],
], {loop:true});
const samples = {duration,rate:30};

function lamp(path: string, side: number): Operation[] {
  const motion: Motion = t => {
    const phase = t * Math.PI / 2;
    const target: Vec3 = [-side*(0.18+0.16*Math.sin(phase)), 0.26+0.12*Math.cos(phase), 0.13];
    const solved = solveIK(rig, {}, {chain:["base","joint","socket"], target, pole:[side,0,-0.2]});
    return layer(solved.pose, pan.sample(t));
  };
  const skin = bakeSkin(rig, motion, {
    ...samples, method:side<0 ? "linear" : "dualQuaternion",
    correctives:[{center:[side*0.05,0,0],radius:0.2,delta:[side*0.014,0,0],
      weight:(_,t)=>0.5-0.5*Math.cos(Math.PI*t/2)}],
  });
  const socket = path + "/base/joint/socket";
  const rings = Array.from({length:49}, (_,i): Vec3 => [0,i/48-0.5,0]);
  return [
    add(path, {position:[side*0.62,0.61,0],check:false}),
    add(path+"/stand", {shape:{kind:"cylinder",radius:0.215,height:0.11}, position:[0,-0.555,0],material:"brushed"}),
    add(path+"/sleeve", {shape:{kind:"tube",path:rings,radius:0.055,sides:24,straight:true},
      skin,material:{color:side<0?"#0d6168":"#cb6036",roughness:0.42,
        channels:{height:{mul:[0.00032,{cos:{mul:[{"y":"position"},470]}}]}}}}),
    ...jointOperations(path,rig,motion,samples),
    add(socket+"/ring", {shape:{kind:"cylinder",radius:0.068,height:0.081},material:"brushed"}),
    add(socket+"/shade", {shape:{kind:"cylinder",radius:0.145,topRadius:0.082,height:0.14},
      position:[0,0.014,0.074],rotation:[-90,0,0],material:"brushed"}),
    add(socket+"/lens", {shape:{kind:"cylinder",radius:0.134,height:0.012},
      position:[0,0.014,0.15],rotation:[-90,0,0],
      material:{base:"glossy",color:"#ffdfc2",emissive:[2.9,1.86,1.22]}}),
  ];
}
export default program(
  {op:"material",name:"brushed",base:"metal",roughness:0.35,color:"#bcac93",channels:{anisotropy:0.6}},
  lamp("left",-1),lamp("right",1),
  {op:"world",ground:{color:"#494754",roughness:0.46},background:"#747480",sun:{azimuth:-50,elevation:26,size:4}},
  {op:"camera",name:"main",target:["left","right"],azimuth:15,elevation:11,distance:4.05,fov:24},
  {op:"render",duration,size:[960,540],fps:30,camera:"main",samples:32,bounces:5},
);
