// One continuous bronze body. Independent triangle projections and finite GPU rays.
import {buffer,video} from "scenewright";
import {casting} from "scenewright/casting";
import {surfaces} from "scenewright/surfaces";
import {rehearse} from "scenewright/rehearse";
const height=1.13;
function moth(x:number,y:number) {
  const a=Math.abs(x);
  const oval=(u:number,v:number,r:number,s:number,t:number)=>{
    const c=Math.cos(t),d=Math.sin(t);
    return (((a-u)*c+(y-v)*d)/r)**2+(((y-v)*c-(a-u)*d)/s)**2<1;
  };
  return oval(.433,.29,.509,.278,.69)||oval(.34,-.306,.405,.29,-.88)
      ||oval(0,-.02,.116,.666,0)||oval(.138,.554,.237,.047,1.04);
}
const sculpture=casting({center:[0,height,0],size:[1.42,1.42,1.42],cells:44,fillet:.058,bias:.0015,relax:4,
  stock:(x,y,z)=>.755-Math.hypot(x,(y-height)*.85,z),
  views:[
    {name:"garden",source:[0,height,3.5],center:[0,height,-2.28],size:[2.06,2.06],target:moth},
    {name:"heart",source:[3.5,height,0],center:[-2.28,height,0],size:[2.06,2.06],
      target:(x,y)=>{
        const a=x*1.36,b=(y+.08)*1.5;
        return (a*a+b*b-1)**3-a*a*b**3<0;
      }},
  ]});
const report=sculpture.report([144,144]);
const bottom=Math.min(...sculpture.mesh.positions.map(p=>p[1]));
const art=sculpture.surface(buffer,{name:"bronze",material:{color:"#ce8343",metal:.69,roughness:.36,coat:.24},
  receivers:{
    garden:{position:"vec3f(-.46*(1.-smoothstep(.2,1.6,t)),1.13,3.5)",color:"#936c47",power:"128.*(.008+.992*smoothstep(.2,1.6,t))"},
    heart:{position:"vec3f(3.5,1.13,-.4*(1.-smoothstep(1.8,3.2,t)))",color:"#577895",power:"118.*(.008+.992*smoothstep(1.8,3.2,t))"},
  }});
const scene=surfaces({parts:[art],patches:{
  stand:{cells:[80,1],wrapU:true,position:`swRod(u,v,vec3f(0),vec3f(0,${bottom},0),.36)`,
    color:"#202534",metal:.63,roughness:.34},
  lip:{cells:[80,1],wrapU:true,position:`swRod(u,v,vec3f(0,${bottom-.016},0),vec3f(0,${bottom},0),.363)`,
    color:"#ddae5a",metal:.87},
  lid:{cells:[80,1],wrapU:true,position:`vec3f(.363*v*cos(TAU*u),${bottom},.363*v*sin(TAU*u))`,color:"#8b673e",metal:.76},
  west:{cells:[1,1],position:"swPlane(u,v,vec3f(-2.295,1.13,0),vec3f(0,0,-2.1),vec3f(0,2.1,0))",
    color:"#c09561",metal:.71},
  east:{cells:[1,1],position:"swPlane(u,v,vec3f(0,1.13,-2.295),vec3f(2.1,0,0),vec3f(0,2.1,0))",
    color:"#c09561",metal:.71},
  foot:{cells:[80,1],wrapU:true,position:"swRod(u,v,vec3f(0),vec3f(0,.036,0),.383)",
    color:"#c88942",metal:.88},
  floor:{cells:[1,1],position:"swPlane(u,v,vec3f(0),vec3f(24,0,0),vec3f(0,0,24))",
    color:"#101621",mirror:.21,roughness:.88},
}});
export default video({size:[960,540],fps:30,duration:6},()=>scene.render({
  camera:t=>{
    const a=.78+.05*Math.cos(Math.PI*t/6);
    return {eye:[5.15*Math.sin(a),1.62,5.15*Math.cos(a)],aim:[-.38,1.02,-.38],fov:28};
  },
  center:[0,1,0],radius:3,sun:[-.7,.88,.25],intensity:1.45,fill:.61,haze:0,
  rim:{from:[.75,.38,.45],power:1.25,color:"#ffc97b"},background:"#111725",
}));
export const checks=rehearse({
  "one closed casting":{at:[0],unit:"count",tolerance:0,sample:()=>report.audit.closed&&report.audit.shells===1?0:1},
  "triangle silhouette loss":{at:[0],unit:"ratio",tolerance:.05,sample:()=>1-report.worst},
});
