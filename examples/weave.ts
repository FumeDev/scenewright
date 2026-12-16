// One shared surface for motion, shade, shadows, reflections and checks.
// sw verify weave.ts --json. Set jaw to .009 to make the pads pierce the ribbon.
import {video} from "scenewright";
import {surfaces} from "scenewright/surfaces";
import {cameraPath} from "scenewright/cinema";
import {rehearse} from "scenewright/rehearse";
const jaw=.0272;
const move=cameraPath([
  {time:0,eye:[.52,.33,.89],aim:[.05,.32,0],fov:24},
  {time:1.6,eye:[-.13,.38,1.23],aim:[0,.37,0],fov:34},
  {time:3,eye:[-.79,.51,1.42],aim:[0,.32,0],fov:32}
]);
const s=surfaces({
  code:`
  fn latch(t:f32)->f32{return smoothstep(.2,.86,t)-smoothstep(2.1,2.75,t);}
  fn baseSilk(u:f32,v:f32,t:f32)->vec3f{
    let x=u-.5;
    let z=(v-.5)*.24;
    return vec3f(x,.26+x*x+.027*sin(x*18.-t*3.+v*8.)+.008*cos(x*15.+v*28.),z);
  }
  fn gripPoint(t:f32)->vec3f{
    return mix(baseSilk(.5,.5,t),vec3f(-.035*sin(3.*t),.47,0.),smoothstep(.87,1.42,t)-smoothstep(1.68,2.09,t));
  }
  fn pad(i:u32,t:f32)->vec3f{
    return gripPoint(t)+vec3f(0.,select(-1.,1.,i==0u)*(${jaw}+.13*(1.-latch(t))),0.);
  }
  fn silk(u:f32,v:f32,t:f32)->vec3f{
    let d=length(vec2f(u-.5,(v-.5)*.24));
    let p=swGrip(baseSilk(u,v,t),baseSilk(.5,.5,t),gripPoint(t),vec3f(0,1,0),.35,d,latch(t));
    return p;
  }`,
  patches:{
    ribbon:{cells:[160,64],position:"silk(u,v,t)",
      color:"mix(vec3f(.27,.007,.027),vec3f(.91,.48,.08),1.-smoothstep(.007,.01,abs(abs(v-.5)-.46)))",
      roughness:.36,sheen:.85},
    pads:{copies:2,cells:[40,20],wrapU:true,position:"swBall(u,v,pad(i,t),vec3f(.035,.027,.035))",
      color:"#bc8540",metal:.92,roughness:.24},
    axle:{copies:2,cells:[32,4],wrapU:true,position:"swRod(u,v,pad(i,t),pad(i,t)+vec3f(0,0,-.41),.011)",
      color:"#9a7956",metal:.94},
    rail:{copies:2,cells:[32,4],wrapU:true,position:"swRod(u,v,pad(i,t)+vec3f(0,0,-.41),vec3f(0.,.75,-.41),.012)",
      color:"#af9073",metal:.87},
    plinth:{cells:[1,1],position:"swPlane(u,v,vec3f(0.),vec3f(4,0,0),vec3f(0,0,4))",
      color:"#29303d",mirror:.32}
  }
});
export default video({size:[640,480],fps:30,duration:3},()=>s.render({
  camera:move.at,sun:[-.43,.71,.26],radius:.84,center:[0,.29,0],mapSize:1024
}));
export const checks=rehearse({
  "pad surfaces clear":{unit:"count",tolerance:0,
    sample:t=>s.intersections(t,"ribbon","pads")},
  "both pads touch without piercing":s.grip({
    during:[.9,2.1],cloth:["ribbon",.5,.5],pads:[["pads",0],["pads",1]],guard:["axle"],tolerance:.0005
  })
});
