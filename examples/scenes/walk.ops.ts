// An original articulated wooden figure. The camera travels with its mean
// velocity while the body rises, turns and transfers weight between steps.
import { add, program, type Operation } from "scenewright/scene";
import { jointOperations, lockContacts, orientJoint, skeleton, solveIK,
  type Contact, type Joint, type Pose, type Vec3 } from "scenewright/character";

const pi = Math.PI, period = 1.12, cycles = 3, stride = 1.08;
const duration = period * cycles, stance = 0.57, settings = {duration,rate:60};
const sides = ["left","right"];
const rig = skeleton([
  {name:"pelvis",offset:[0,0,0]},
  {name:"lumbar",parent:"pelvis",offset:[0,0.105,0]},
  {name:"chest",parent:"lumbar",offset:[0,0.18,0]},
  {name:"neck",parent:"chest",offset:[0,0.213,0]},
  {name:"head",parent:"neck",offset:[0,0.126,0.012]},
  ...sides.flatMap((s,i):Joint[] => {
    const side = i*2-1;
    return [
      {name:s+"Hip",parent:"pelvis",offset:[side*0.094,0,0]},
      {name:s+"Knee",parent:s+"Hip",offset:[0,-0.456,0]},
      {name:s+"Ankle",parent:s+"Knee",offset:[0,-0.433,0]},
      {name:s+"Shoulder",parent:"chest",offset:[side*0.205,0.135,0]},
      {name:s+"Elbow",parent:s+"Shoulder",offset:[0,-0.313,0]},
      {name:s+"Wrist",parent:s+"Elbow",offset:[0,-0.257,0]},
    ];
  }),
]);
const travel = (t:number) => (t/period-cycles/2)*stride;
const chain = (i:number) => ["Hip","Knee","Ankle"].map(n => sides[i]+n);
const pole = (i:number,t:number):Vec3 => [(2*i-1)*0.15,0.48,travel(t)+1];
const station = (i:number,k:number) => stride*(k-i/2+stance/2-cycles/2);
const contacts:Contact[] = [];
for (let i=0;i<2;i++) for (let k=0;k<=cycles;k++) {
  const side = i*2-1, start = period*(k-i/2);
  contacts.push({chain:chain(i),pole:t=>pole(i,t),start,end:start+stance*period,fade:0.036,
    offset:[0,-0.092,0],anchor:[side*0.099,0,station(i,k)],orientation:[0,side*4,0]});
}
function gait(t:number):Pose {
  const q = t/period, phase = q*2*pi, w = Math.sin(phase), f = Math.cos(phase);
  const y = 0.945 - 0.024*Math.cos(phase*2-0.3);
  let pose: Pose = {
    pelvis: {translation:[-0.034*w,y,travel(t)],rotation:[1,5.4*f,-3.0*w]},
    lumbar: {rotation:[4,-6.3*f,4.4*w]},
    chest: {rotation:[-0.9+0.8*Math.cos(phase*2),-5.5*f,1.4*w]},
    neck: {rotation:[-2,4.4*f,-1.7*w]},
    head: {rotation:[-1.5,1.6*f + 6*Math.sin(phase/3),-0.4*w]},
  };
  for (let i=0;i<2;i++) {
    const s = sides[i], side = i*2-1;
    const cycle = q+i/2, k=Math.floor(cycle), p=cycle-k;
    const u=Math.max(0,(p-stance)/(1-stance));
    const swing=Math.sin(pi*u), z=station(i,k)+stride*u*u*(3-2*u);
    const lift=0.145*swing**1.2*(1+0.18*Math.cos(pi*u));
    const flex = (26*Math.sin(2*pi*u)+9)*swing;
    pose[s+"Shoulder"]={rotation:[9-side*22*Math.cos(phase-0.16),side*6,side*(7+1.3*w)]};
    pose[s+"Elbow"]={rotation:[-23-side*7*f,-side*9,side*2]};
    pose[s+"Wrist"]={rotation:[-5+side*6*w,0,-side*7]};
    const ankle:Vec3 = [side*(0.099+0.027*swing),0.092+lift,z];
    pose=solveIK(rig,pose,{chain:chain(i),target:ankle,pole:pole(i,t)}).pose;
    pose=orientJoint(rig,pose,s+"Ankle",[flex,side*4,0]);
  }
  return pose;
}
const walk = lockContacts(rig,gait,contacts,{...settings,smoothing:0.055,follow:0.35,maxCorrection:0.07});
for (let i=0;i<=120;i++) {
  for (const e of walk.errors(i*duration/120)) {
    if (e.weight > 0.99999 && e.distance > 0.001) throw new Error(e.joint+" contact moved "+e.distance+"m");
  }
}
const root="figure/pelvis", spine=root+"/lumbar", upper=spine+"/chest";
const parts:Operation[]=[];
function oval(path:string,position:Vec3,scale:Vec3,material="ash") {
  parts.push(add(path,{shape:{kind:"sphere",radius:1},position,scale,material}));
}
function segment(path:string,length:number,base:number,top:number,fullness:number) {
  const span=length-0.046;
  const profile=[[0,0],[base*0.63,span*0.015],[base*0.89,span*0.05],[base,span*0.13],
    [base*0.9+top*0.17,span*0.3],[fullness,span*0.59],[top*1.025,span*0.78],
    [top,span*0.87],[top*0.87,span*0.954],[top*0.55,span*0.99],[0,span]];
  parts.push(add(path+"/shell",{shape:{kind:"lathe",profile},position:[0,-length/2,0],
    scale:[0.93,1,1.07],material:"ash"}));
}
oval(root+"/block",[0,0.018,-0.007],[0.162,0.111,0.108]);
oval(spine+"/waist",[0,0.024,0],[0.099,0.115,0.079],"carbon");
oval(upper+"/ribs",[0,0.033,0],[0.182,0.203,0.121]);
oval(upper+"/neck/post",[0,0.019,0],[0.060,0.096,0.056],"carbon");
oval(upper+"/neck/head/crown",[0,0.018,0],[0.092,0.122,0.104]);
oval(upper+"/neck/head/jaw",[0,-0.042,0.021],[0.076,0.078,0.098]);
for (let i=0;i<2;i++) {
  const side=i*2-1,s=sides[i], hip=root+"/"+s+"Hip", knee=hip+"/"+s+"Knee", ankle=knee+"/"+s+"Ankle";
  const arm=upper+"/"+s+"Shoulder", elbow=arm+"/"+s+"Elbow", hand=elbow+"/"+s+"Wrist";
  for (const [joint,r] of [[hip,0.069],[knee,0.058],[ankle,0.043],[arm,0.062],[elbow,0.044],[hand,0.034]] as const) {
    oval(joint+"/bearing",[0,0,0],[r,r,r],"carbon");
    parts.push(add(joint+"/pin",{shape:{kind:"cylinder",height:r*0.15,radius:r*0.4},
      position:[side*r*0.965,0,0],rotation:[0,0,90],material:"brass"}));
  }
  segment(hip,0.456,0.059,0.079,0.082);
  segment(knee,0.433,0.042,0.062,0.067);
  segment(arm,0.313,0.045,0.061,0.056);
  segment(elbow,0.257,0.031,0.047,0.049);
  oval(hand+"/palm",[0,-0.066,0.005],[0.033,0.082,0.048]);
  oval(hand+"/thumb",[-side*0.013,-0.045,0.045],[0.022,0.036,0.021]);
  oval(ankle+"/instep",[0,-0.035,0.036],[0.055,0.053,0.102]);
  oval(ankle+"/toe",[0,-0.051,0.105],[0.057,0.035,0.084]);
  parts.push(add(ankle+"/sole",{shape:{kind:"box",size:[0.11,0.026,0.253],radius:0.012},
    position:[0,-0.079,0.060],material:"carbon"}));
}
export default program(
  {op:"material",name:"ash",channels:{
    color:{mix:[[0.34,0.154,0.066],[0.68,0.41,0.20],{fbm:[{mul:["position",[89,5,90]]},5]}]},
    roughness:{mix:[0.32,0.48,{noise:{mul:["position",74]}}]},
    height:{mul:[0.000075,{fbm:[{mul:["position",[280,9,315]]},4]}]}},coat:{weight:0.34,roughness:0.23}},
  {op:"material",name:"carbon",color:"#2a3135",roughness:0.48,metallic:0.24},
  {op:"material",name:"brass",color:"#bf8546",roughness:0.23,metallic:1,channels:{anisotropy:0.55}},
  add("figure",{check:false,position:[0,0,0]}),
  jointOperations("figure",rig,walk.sample,settings),parts,
  add("floor",{shape:{kind:"box",size:[28,0.12,28],radius:0.01},position:[0,-0.06,0],
    material:{channels:{color:{mix:[[0.085,0.104,0.11],[0.18,0.205,0.22],{fbm:[{mul:["position",5]},5]}]},
      roughness:{mix:[0.38,0.52,{noise:{mul:["position",47]}}]}}}}),
  {op:"world",ground:false,background:"#71818b",sun:{azimuth:-21,elevation:24,size:4,intensity:1.4}},
  {op:"camera",name:"main",target:{keys:[[0,[0,0.88,travel(0)]],[duration,[0,0.88,travel(duration)]]]},
    azimuth:59,elevation:6,distance:4.6,fov:25},
  {op:"render",camera:"main",duration,size:[960,540],fps:30,samples:32,bounces:5},
);
