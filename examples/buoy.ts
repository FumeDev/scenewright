/** A measured pour strikes a striped float. No scripted motion on the buoy. */
import {buffer,video} from "scenewright";
import {liquid} from "scenewright/liquid";
import {finish} from "scenewright/finishes";
import {glass} from "scenewright/transport";
import {surfaces} from "scenewright/surfaces";
import {rehearse,gpuAt} from "scenewright/rehearse";

const fps=30,duration=4;
const ease=(x:number)=>{const u=Math.min(1,Math.max(0,x));return u*u*(3-2*u);};
const study=liquid({duration,rate:180,vessels:{
  pitcher:{radius:.032,height:.085,ml:175,slosh:0,wall:.003,
    pose:t=>({lip:[-.035,.225,0],tilt:13+64*(ease((t-.32)/2.45)-ease((t-2.9)/.8))}),
    paint:finish.ceramic({color:"#f2dfbc"})},
  basin:{radius:.09,height:.098,ml:1560,pose:{bottom:[.025,.004,0]},wall:.004,
    paint:glass({tint:"#dcf3fb",ior:1.5}),bodies:{
      cork:{radii:[.035,.028,.028],relativeDensity:.43,angularDrag:14,drag:9,split:[1,0,0],
        paint:finish.enamel({color:"band(p)"})},
    }},
}});
const pour=study.part(buffer,{fps,liquid:glass({tint:"#60caca",ior:1.333,roughness:.12})});
const scene=surfaces({parts:[pour],code:`
  fn band(q:vec3f)->vec3f{
    let paint=select(vec3f(.94,.87,.71),vec3f(.82,.062,.012),abs(q.y)>.006);
    return select(paint,vec3f(.012,.042,.055),abs(abs(q.y)-.008)<.001);
  }`,
  patches:{
    table:{cells:[1,1],position:"swPlane(u,v,vec3f(0.),vec3f(20,0,0),vec3f(0,0,20))",
      ...finish.walnut({scale:2,plane:"xz",angle:32})},
    lip:{cells:[112,10],wrapU:true,wrapV:true,position:pour.world("pitcher",
      "vec3f(.033*cos(TAU*u),.079,.033*sin(TAU*u))+vec3f(cos(TAU*v)*cos(TAU*u),sin(TAU*v),cos(TAU*v)*sin(TAU*u))*.00255"),
      color:"#e0a85e",metal:.89,roughness:.25},
  },
});
export default video({size:[864,648],fps,duration},()=>scene.render({
  camera:t=>{
    const k=ease((t-.4)/2.55);
    return {eye:[.18-.15*k,.34-.12*k,.49-.18*k],aim:[-.016+.05*k,.13-.059*k,0],fov:31};
  },
  center:[0,.125,0],radius:.34,sun:[-.56,.78,.41],softness:.21,
  rim:{from:[.72,.38,-.63],color:"#d1f7ff",power:1.16},fill:.88,mapSize:1024,
  background:"#253e51",rayDepth:9,finish:{grain:.002},
}));
export const checks=rehearse({
  "volume ledger":{unit:"ratio",tolerance:1e-9,sample:t=>study.at(t).error/study.total},
  "GPU body and liquid":{at:[0,1,1.5,1.9,2,2.5,3,3.9],tolerance:1e-5,sample:t=>pour.gpuAudit(t,scene,gpuAt(t))},
});
