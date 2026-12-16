// A spiral finial cut from a single blank. sw verify checks every frame interval.
import { sampled, video, key } from "scenewright";
import { material, studio } from "scenewright/author";
import { billet, rotary, turningProfile } from "scenewright/forge";
import { rehearse } from "scenewright/rehearse";

const fps=24, duration=6, bit=.022, height=.26;
const silhouette=turningProfile([[0,.069],[.08,.074],[.2,.048],[.51,.089],[.78,.04],[.95,.055],[1,.05]]);
const job=rotary({height,stock:billet(.196,.196),cells:[64,52],
  target:(u,a)=>silhouette(u)+.007*Math.sin(Math.PI*u)*Math.cos(8*a-11*u),
  passes:[{during:[.375,4.875],turns:-18,bit}]});
const body=job.bake({fps,duration}), frames=body.deform.frames;
const chips=job.chips(96);
const s=studio({
    render:{lens:{vignette:.45,grain:.024}},
    world:{lighting:"studio",ground:false,background:"#14232c",
      sun:{azimuth:-48,elevation:48,intensity:1.45},ambient:{sky:"#deeaff",ground:"#c4a68d",intensity:.55}},
    materials:{oak:material.wood({color:[.62,.27,.08]}),brass:material.brushedBrass(),
      iron:material.anodizedAluminum({color:[.05,.09,.12]}),steel:material.brushedSteel()},
  });
export default video({size:[720,720],fps,duration},()=>{
  s.plane("bench",{size:[100,100],position:[0,-.05,0],material:material.slate({color:[.016,.032,.04]})});
  s.cylinder("base",{radius:.12,height:.021,position:[0,-.0395,0],material:"iron"});
  s.cylinder("ring",{radius:.112,height:.004,position:[0,-.027,0],material:"brass"});
  s.group("spindle",{rotation:sampled(t=>[0,job.pose(t).yaw+Math.max(0,t-4.875)*-44,0],{rate:fps})});
  s.cylinder("spindle/chuck",{radius:.055,height:.025,position:[0,-.0125,0],material:"iron"});
  s.mesh("spindle/wood",{...body,material:"oak"});
  s.group("tool",{position:sampled(t=>{
    const [x,y,z]=job.pose(t).center;
    return [x+Math.max(0,t-4.875)*.4,y,z];
  },{rate:fps}),rotation:[0,0,-90],check:false});
  s.sphere("tool/nose",{radius:bit,position:[0,0,0],material:"steel"});
  s.cylinder("tool/shank",{radius:bit,height:.12,position:[0,.06,0],material:"steel"});
  s.cylinder("tool/collar",{radius:.03,height:.03,position:[0,.135,0],material:"brass"});
  s.cylinder("tool/housing",{radius:.038,height:.32,position:[0,.31,0],material:"iron"});
  chips.forEach(({origin:[x,y,z],time},i)=>{
    const v=.4+.32*Math.sin(1.4*i);
    s.box("chip"+i,{size:[.009,.002,.004],color:"#ecad60",check:false,
      visible:key([0,0],[time,1,"step"]),
      position:sampled(t=>{
        const d=Math.max(0,t-time),fall=v*d-4.905*d*d;
        const flight=Math.min(d,(v+Math.sqrt(v*v+19.62*(y+.045)))/9.81);
        return [x+(.45+.32*Math.cos(i*6.7))*flight,Math.max(-.045,y+fall),z+(.39+.4*Math.cos(i))*flight];
      },{rate:fps}),rotation:sampled(t=>[i*73,800*Math.min(.3,Math.max(0,t-time)),20],{rate:fps})});
  });
  s.camera("main",{target:[.018,.122,0],distance:.77,fov:31,elevation:16,azimuth:key([0,-24],[6,16])});
  return s.render();
});
export const checks=rehearse({
  "wood follows tool":{intervals:true,tolerance:1e-6,sample:(t,prev)=>job.audit({
    from:prev,to:t,before:frames[Math.round(prev*fps)],after:frames[Math.round(t*fps)]})},
  "native cutter and spindle":{during:[.375,4.875],tolerance:1e-5,sample:t=>{
    const {center:[x,y,z],yaw}=job.pose(t), a=yaw*Math.PI/180;
    const [u,v,w]=s.pointAt("tool/nose",t), [p,q,r]=s.pointAt("spindle/chuck",t,[.05,0,0]);
    return Math.max(Math.hypot(x-u,y-v,z-w),Math.hypot(.05*Math.cos(a)-p,q+.0125,-.05*Math.sin(a)-r));
  }},
  "mean excess stock":{at:[5],tolerance:.003,sample:()=>job.finish().mean}
});
