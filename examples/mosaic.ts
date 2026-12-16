// A suspended ceramic sun breaks over a second, independently bonded shelf.
import {buffer,video} from "scenewright";
import {fracture} from "scenewright/fracture";
import {surfaces} from "scenewright/surfaces";
import {gpuAt,rehearse} from "scenewright/rehearse";
const fps=30,duration=3.5;
const study=fracture({fps,duration,seed:38,gravity:4.8,panels:[
  {name:"sun",center:[0,.78,0],size:[1.24,.84,.022],cells:[17,12],support:["left","right"],
    strength:.61,decay:.31,wave:1.63,transfer:.37,
    face:{color:"glaze(p,shard_sunId(i))",coat:.55,roughness:.22},
    edge:{color:"#d6b284",roughness:.68}},
  {name:"shelf",center:[0,.24,-.13],normal:[0,1,0],size:[1.28,.65,.025],cells:[15,6],
    support:["left","right"],strength:.93,decay:.31,wave:2.8,transfer:.26,
    face:{color:"#115b64",coat:.48},edge:{color:"#a5d8cb"}},
],drivers:[{name:"pearl",radius:.078,path:[
  [0,[-.89,1.28,1.38]],[1,[-.06,.8,.089]],[1.8,[.61,.41,-1.02]],[4,[2,.58,-1.9]]],
  gain:1.59,paint:{color:"#efa95a",metal:.88,roughness:.19}}]});
const scene=surfaces({parts:[study.surface(buffer)],code:`
  fn glaze(p:vec3f,k:u32)->vec3f{
    let q=p.xy-vec2f(-.06,.8);
    let a=atan2(q.y,q.x);
    let r=length(q);
    let stripe=select(0.,1.,sin(18.*a+4.*r)>0.);
    let rim=sin(51.*r+2.1*cos(9.*a));
    let teal=mix(vec3f(.008,.064,.12),vec3f(.028,.405,.42),stripe);
    let orange=mix(vec3f(.68,.075,.024),vec3f(.99,.46,.055),stripe);
    var c=mix(teal,orange,select(0.,1.,r<.29+.063*cos(9.*a)));
    if(abs(r-.15)<.009||abs(r-.36)<.005||rim>.97){c=vec3f(1.,.76,.32);}
    if(r<.119){c=vec3f(.99,.6,.065);}
    return c*(.68+.49*swHash(vec2f(f32(k),.13)));
  }`,patches:{
  post:{copies:2,cells:[32,1],wrapU:true,position:`swRod(u,v,vec3f(.66*(2.*f32(i)-1.),0.,0.),vec3f(.66*(2.*f32(i)-1.),1.23,0.),.04)`,
    color:"#97693b",metal:.84,roughness:.28},
  finial:{copies:2,cells:[32,16],wrapU:true,position:`swBall(u,v,vec3f(.66*(2.*f32(i)-1.),1.23,0.),vec3f(.04))`,
    color:"#edbc7a",metal:.78},
  rail:{copies:2,cells:[24,1],wrapU:true,position:`swRod(u,v,vec3f(.64*(2.*f32(i)-1.),.218,-.46),vec3f(.64*(2.*f32(i)-1.),.218,.2),.011)`,
    color:"#ad8344",metal:.82},
  bench:{cells:[1,1],position:"swPlane(u,v,vec3f(0),vec3f(80,0,0),vec3f(0,0,80))",
    color:"#132035",mirror:.17,roughness:.82},
}});
export default video({size:[864,648],fps,duration},()=>scene.render({
  camera:t=>{
    const pan=.5-.5*Math.cos(Math.PI*Math.min(1,t/1.5));
    const down=.5-.5*Math.cos(Math.PI*Math.max(0,t-1.35)/(duration-1.35));
    return {eye:[1.28-.78*pan+.91*down,1.36+.8*down,2.58-.78*down],
      aim:[0,.64-.17*down,-.12],fov:34};
  },
  center:[0,.65,.06],sun:[-.48,.83,.76],radius:1.8,softness:.19,mapSize:1024,
  background:"#162135",rim:{from:[.22,.84,-.79],color:"#ffe6b8",power:.73},fill:.8,
}));
const hit=study.events.find(e=>e.kind==="contact"&&e.source==="pearl");
const relay=study.events.find(e=>e.kind==="contact"&&typeof e.source==="number");
export const checks=rehearse({
  "GPU fragment motion":{at:[.8,1.2,1.6,2.5,3.4],tolerance:1e-5,sample:t=>study.gpuAudit(t,scene,gpuAt(t))},
  "clear of surviving tiles":{tolerance:1e-5,sample:t=>study.clearance(t)},
  "contact and support":{at:[0,1,1.4,2,3.4],tolerance:1e-6,sample:t=>study.audit(t)},
  "pearl touches first":{at:[1],unit:"s",tolerance:1e-6,sample:()=>hit?Math.abs(hit.time-1):null},
  "debris hits shelf later":{at:[3],unit:"count",tolerance:0,sample:()=>relay&&hit&&relay.time>hit.time&&study.status(3,"shelf").released>0?0:1},
});
