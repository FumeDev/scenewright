// A planted foot and one raised knee. Switch look to "skeleton" to study joint geometry.
import {video} from "scenewright";
import {actor} from "scenewright/actor";
import {figure} from "scenewright/bodies";
import {surfaces} from "scenewright/surfaces";
import {rehearse} from "scenewright/rehearse";
const body=actor(),look:"suit"|"skeleton"="suit";
const act=body.perform("sol",t=>{
  const u=.5-.5*Math.cos(Math.PI*t);
  return {
    hips:[-.105*u,.912-.092*u,0],turn:[0,-12*u,0],chest:[4*u,28*u,6*u],head:[0,-32*u,0],
    rightFoot:[-.135,0,0],leftFoot:{at:[.13,.27*u,.37*u],turn:[15*u,9,0]},
    rightHand:{at:[-.26-.14*u,.91+.37*u,.092+.29*u],curl:.18+.36*u},
    leftHand:{at:[.28+.13*u,.91+.05*u,-.16*u],curl:.16,spread:5}
  };
});
const dancer=figure(act,{mode:look,suit:"#09605b",face:{hair:"#352223",bun:true,blink:"smoothstep(.51,.63,t)-smoothstep(.65,.78,t)"}});
const s=surfaces({parts:[dancer],patches:{
  deck:{cells:[1,1],position:"swPlane(u,v,vec3f(0.),vec3f(15,0,0),vec3f(0,0,15))",
    color:"#212932",mirror:.31,roughness:.33}
}});
export default video({size:[600,820],fps:30,duration:2},()=>s.render({
 camera:t=>({eye:[-.81+1.72*t,.94,3.06],aim:[0,.86,0],fov:36}),
 center:[0,.85,0],radius:1.5,softness:.11,mapSize:1536,
 rim:{from:[.26,.47,-.82],power:1.62,color:"#ffe3bf"},background:"#1c2634",intensity:3.2
}));
export const checks=rehearse({
 "anchors":{tolerance:1e-6,sample:act.check},
 "right ankle to knee":{tolerance:1e-6,sample:t=>{
   const j=act.pose(t).joints;
   return Math.abs(Math.hypot(...j.rightAnkle.map((a,k)=>a-j.rightKnee[k]))-body.dims.leg[1]);
 }}
});
