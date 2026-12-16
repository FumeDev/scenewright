// Three articulated actuators address five independently hinged controls.
import {buffer,video} from "scenewright";
import {driveKit,type Lever,type Finger,type Press} from "scenewright/drivekit";
import {surfaces} from "scenewright/surfaces";
import {rehearse,gpuAt} from "scenewright/rehearse";

const fps=30,duration=6;
const levers:Lever[]=Array.from({length:5},(_,i)=>{
  const x=(i-2)*.152;
  return {name:"k"+i,point:[x,.169,.11],size:[.126,.045,.128],
    pivot:[x,.146,-.04],angle:22,stem:.014,
    response:i===2?"toggle":i===0||i===4?"latch":"decay",decay:.38,frequency:i===1||i===3?3:undefined};
});
const fingers:Finger[]=[-.228,0,.228].map((x,i)=>({
  name:"f"+i,root:[x,.339,-.126],pole:[x,.56,.15],
  lengths:[.17,.16,.082],pad:.026,radius:.015,hover:.043,
}));
const play=(at:number,i:number,hold=.22):Press=>({
  at,lever:"k"+i,finger:"f"+(i<2?0:i===2?1:2),hold,
});
const machine=driveKit({levers,fingers,defaults:{down:.15,approach:.18,lift:.16,transfer:.28},
  carriage:{position:t=>[.027*Math.sin(2.2*t),0,0]},
  masters:[{lever:"k2",targets:["k1","k3"],decay:2.6}],
  keepouts:[{name:"deck",center:[0,.02,.04],size:[.86,.04,.5]}],
  presses:[
    play(.55,0),play(.82,4),play(1.14,2,.71),
    play(1.62,1),play(1.92,3),play(2.6,0),play(2.6,4),
    play(2.8,2),play(3.8,1,.48),play(3.8,3,.48),
    play(4.29,2),play(5.02,0),play(5.02,4),
  ],resets:[{lever:"k0",at:2},{lever:"k4",at:2.2},{lever:"k0",at:3.45},{lever:"k4",at:3.45}],
});
const finish=machine.surface(buffer,{fps,duration,
  face:{color:`mix(vec3f(.84,.72,.51),vec3f(.12,.046,.019),
    select(0.,1.,abs(v-.86)<.022&&abs(u-.5)<.15))`,roughness:.29,coat:.22},
  body:{color:"#74502f",metal:.48,roughness:.36},
  stems:{color:"#d89b48",metal:.82},
  links:{color:"mix(vec3f(.055,.12,.15),vec3f(.84,.42,.11),select(0.,1.,abs(v-.17)<.035||abs(v-.81)<.035))",metal:.73,coat:.4},
  joints:{color:"#f1ba64",metal:.88,roughness:.26},
  pads:{color:"#cd4a2e",roughness:.43},
});
const scene=surfaces({parts:[finish],code:`
  fn channel(i:u32)->f32{return (f32(i)-2.)*.152;}
  fn mount(i:u32)->f32{return (f32(i)-1.)*.228;}
  fn chassis(u:f32,v:f32)->vec3f{
    let a=TAU*u;
    let b=PI*v;
    let q=vec3f(cos(a)*sin(b),-cos(b),sin(a)*sin(b));
    return vec3f(0.,.02,.04)+vec3f(.43,.02,.25)*sign(q)*pow(abs(q),vec3f(.21));
  }`,patches:{
  deck:{cells:[96,64],wrapU:true,position:"chassis(u,v)",color:"#143842",metal:.53,coat:.43,roughness:.27},
  bridge:{cells:[32,1],wrapU:true,position:"swRod(u,v,vec3f(-.343,.339,-.126),vec3f(.343,.339,-.126),.013)",color:"#cfab70",metal:.85},
  axle:{cells:[32,1],wrapU:true,position:"swRod(u,v,vec3f(-.36,.146,-.04),vec3f(.36,.146,-.04),.014)",color:"#8d9eaa",metal:.81},
  supports:{copies:2,cells:[24,1],wrapU:true,position:"swRod(u,v,vec3f((2.*f32(i)-1.)*.343,.03,-.126),vec3f((2.*f32(i)-1.)*.343,.339,-.126),.019)",
    color:"#203f4e",metal:.69},
  ends:{copies:2,cells:[24,12],wrapU:true,position:"swBall(u,v,vec3f((2.*f32(i)-1.)*.343,.339,-.126),vec3f(.022))",color:"#cca963",metal:.78},
  feet:{copies:5,cells:[24,1],wrapU:true,position:"swRod(u,v,vec3f(channel(i),.03,-.04),vec3f(channel(i),.146,-.04),.017)",color:"#37414a",metal:.78},
  housings:{copies:3,cells:[32,12],wrapU:true,position:"swCapsule(u,v,driveBasePoint(vec3f(mount(i)-.024,.339,-.126),t),driveBasePoint(vec3f(mount(i)+.024,.339,-.126),t),.028)",
    color:"#233141",metal:.65,coat:.45},
  collars:{copies:5,cells:[24,12],wrapU:true,position:"swBall(u,v,vec3f(channel(i),.04,.22),vec3f(.024,.008,.024))",color:"#ce8f42",metal:.85},
  bulbs:{copies:5,cells:[32,16],wrapU:true,position:"swBall(u,v,vec3f(channel(i),.046,.22),vec3f(.017,.012,.017))",
    color:"select(vec3f(.98,.29,.05),vec3f(.07,.87,.76),i%2u==1u)*(.12+.88*driveControl(i,t).y)",coat:.6,emission:"driveControl(i,t).y*5.+abs(driveControl(i,t).w)*1.8"},
  bench:{cells:[1,1],position:"swPlane(u,v,vec3f(0.),vec3f(20,0,0),vec3f(0,0,20))",color:"#162230",roughness:.85,mirror:.12},
}});
export default video({size:[960,540],fps,duration},()=>scene.render({
  camera:t=>({eye:[.55*Math.cos(t*.49),.75,1.22],aim:[0,.178,.05],fov:29.5}),
  radius:.78,center:[0,.2,0],mapSize:1024,sun:[-.46,.7,.58],intensity:2.2,
  rim:{from:[.38,.65,-.73],power:1.24,color:"#bcddff"},fill:.85,background:"#18253a",softness:.14,
}));
export const checks=rehearse({
  "reach contact and clearance":{tolerance:.000001,sample:t=>machine.audit(t,.001)},
  "GPU links and seats":{at:[0,.6,.8,1.2,1.8,2.7,3.1,4.2,4.4,5.2,5.8],
    tolerance:.000002,sample:t=>machine.gpuAudit(t,scene,gpuAt(t))},
});
