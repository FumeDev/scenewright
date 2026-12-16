/** A bonded arch above a separate tiled deck. Watching which pieces
 * actually hit another support is enough to time the second collapse. */
import {buffer,video} from "scenewright";
import {fracture,sectors,type BrittlePanel} from "scenewright/fracture";
import {finish} from "scenewright/finishes";
import {surfaces} from "scenewright/surfaces";
import {gpuAt,rehearse} from "scenewright/rehearse";

const fps=30,duration=4;
const ceramic=finish.ceramic({color:"#205559",accent:"#173438",scale:5});
const stone=finish.marble({scale:4,roughness:.44});
const piers=[-1,1].map((s,i):BrittlePanel=>({
  name:"pier"+i,center:[s*.831,.46,0],size:[.338,.92,.35],cells:[1,5],
  jitter:0,joint:.02,strength:30,support:["bottom"],edge:stone,
  face:finish.marble({scale:4,color:"flutes(p)",roughness:.36}),
}));
const study=fracture({fps,duration,masonry:{friction:.21},restitution:.18,panels:[
  {name:"arc",center:[0,.92,0],size:[2,2,.26],...sectors(13,{inner:.66,end:Math.PI}),joint:.075,
    support:[],wave:1.65,strength:.65,decay:.66,transfer:.96,
    face:finish.ceramic({color:"inlay(p.xy-vec2f(0.,.92),shard_arcId(i))",scale:5}),edge:ceramic},
  {name:"deck",center:[0,.54,-.4],size:[1.30,.11,1.13],cells:[11,1],joint:.03,jitter:0,
    support:[],decay:.26,wave:1.2,strength:1.05,transfer:.19,
    face:finish.brushed({color:"#d6a660",scale:6}),edge:finish.walnut({plane:"zx",scale:5})},
  ...piers,
],links:[
  {from:["pier0",.5,.9],to:["arc",.09,.55]},
  {from:["pier1",.5,.9],to:["arc",.91,.55]},
  {from:["pier0",.5,.5],to:["deck",.045,.5]},
  {from:["pier1",.5,.5],to:["deck",.955,.5]},
],drivers:[{name:"weight",radius:.108,paint:finish.hammered({scale:4}),path:[
  [0,[0,1.86,1.35]],[.5,[0,1.78,.238]],[2.5,[0,5.6,3.1]],
]}]});

// Tiny cues use the solver's actual contact times and witness points.
const flecks=study.emissions({minimum:1.3,count:14});
const scene=surfaces({parts:[study.surface(buffer)],
  bindings:()=>({seeds:buffer(flecks.length,{data:flecks.map(e=>({origin:e.origin,time:e.time,velocity:e.velocity,pad:0}))})}),
  code:`
  struct Fleck {origin:vec3f,time:f32,velocity:vec3f,pad:f32}
  var<storage,read> seeds:array<Fleck>;
  fn grit(u:f32,v:f32,t:f32,i:u32)->vec3f {
    let seed=seeds[i];let age=t-seed.time;
    if(age<0.||age>.42){return seed.origin;}
    let c=seed.origin+age*seed.velocity-vec3f(0.,4.905*age*age,0.);
    let r=.011*(1.-smoothstep(.15,.42,age))*smoothstep(0.,.025,c.y);
    return swBall(u,v,c,r*vec3f(.8,1.5,1.));
  }
  fn flutes(p:vec3f)->vec3f{
    let h=abs(p.y-.46);
    let gold=vec3f(.84,.45,.09);
    let ribs=abs(cos(57.*(abs(p.x)-.831)));
    let line=smoothstep(.86,.96,ribs)*(1.-smoothstep(.31,.32,h));
    return select(vec3f(.83,.77,.68)*(1.-line*.41),gold,h>.421||(h>.377&&h<.388));
  }
  fn inlay(q:vec2f,i:u32)->vec3f {
    let r=length(q);let a=atan2(q.y,q.x);
    let gold=vec3f(.92,.52,.14);
    let dark=vec3f(.009,.084,.096);
    let tile=select(dark,vec3f(.80,.69,.48),i%2u==0u);
    let band=abs(r-.825-.048*sin(26.*a));
    let jewel=length(vec2f(r-.826,.19*cos(13.*a)));
    let glaze=select(tile,gold,band<.011||abs(r-.707)<.009||abs(r-.954)<.009);
    return select(glaze,select(dark,vec3f(.56,.059,.023),jewel<.026),jewel<.037);
  }`,
  patches:{
    grit:{copies:flecks.length,cells:[5,4],wrapU:true,position:"grit(u,v,t,i)",color:"#f6c983",roughness:.55},
    stone:{cells:[1,1],position:"swPlane(u,v,vec3f(0.),vec3f(200,0,0),vec3f(0,0,200))",
      ...finish.concrete({color:"#23313b",accent:"#101520",scale:9,roughness:.61}),mirror:.1},
  },
});
export default video({size:[960,640],fps,duration},()=>scene.render({
  camera:t=>{
    const k=.5-.5*Math.cos(Math.PI*Math.min(1,Math.max(0,(t-.32)/3.2)));
    return {eye:[1.55+.79*k,2.52+.82*k,3.47-1.55*k],aim:[-.12*k,1.03-.79*k,-.04-.23*k],fov:38+1*k};
  },
  center:[0,.82,-.36],radius:2.1,softness:.16,sun:[-.4,.9,.67],mapSize:1024,
  rim:{from:[.54,.53,-1],power:.89,color:"#adf4ff"},fill:.82,ao:16,
}));
const hit=study.events.find(e=>e.kind==="contact"&&study.pieces[e.piece].panel==="deck");
export const checks=rehearse({
  "GPU contact trajectory":{at:[0,.5,.8,1,1.2,1.4,2,3,3.9],tolerance:2e-5,sample:t=>study.gpuAudit(t,scene,gpuAt(t))},
  "solid contacts":{tolerance:.0001,sample:t=>study.penetration(t)},
  "independent deck trigger":{at:[3],unit:"count",tolerance:0,sample:()=>hit&&typeof hit.source==="number"&&
    study.status(hit.time-.00001,"deck").released===0&&study.status(3,"deck").released>0?0:1},
  "contact witnesses and support":{at:[.5,1,2,3.9],tolerance:.00001,sample:t=>study.audit(t)},
  "settled":{at:[3.9],tolerance:.0001,sample:t=>study.settling(t,.3)},
});
