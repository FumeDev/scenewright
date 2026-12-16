// A single square sheet. The last flap reaches over the earlier packet,
// then peels back on the same axis. All print follows the original UV.
import {video} from "scenewright";
import {layeredPaper} from "scenewright/layers";
import {surfaces} from "scenewright/surfaces";
import {rehearse} from "scenewright/rehearse";
import {cameraPath} from "scenewright/cinema";

const letter=layeredPaper({
  size:[.28,.28],center:[0,.00045,0],thickness:.0008,
  turns:[{axis:[[0,0,0],[0,1,0]],degrees:45,during:[0,2.5]}],
  folds:[
    {pick:[0,0],onto:[.5,.5],degrees:180,during:[.1,.9]},
    {pick:[1,1],onto:[.5,.5],degrees:180,during:[.1,.9]},
    {pick:[1,0],onto:[.39,.61],degrees:180,during:[1,1.8]},
    {pick:[0,1],onto:[.63,.37],degrees:180,during:[1.9,2.7]},
    {pick:[0,1],hinge:4,degrees:-125,during:[3.3,4.25]}
  ],
  front:{paintSetup:`
    let r=fract(18.*vec2f(u+v,u-v))-.5;
    let print=1.-smoothstep(.022,.046,abs(length(r)-.43));`,
    color:"mix(vec3f(.8,.62,.37),vec3f(.51,.27,.114),print)",
    bump:"(vec2f(swNoise(vec2f(u,v)*730.),swNoise(vec2f(v,u)*620.))-.5)*.13"},
  back:{paintSetup:`
    let d=min(min(u,1.-u),min(v,1.-v));
    let q=vec2f(u-.102,v-.898);
    let r=length(q);
    let star=.026+.011*cos(8.*atan2(q.y,q.x+.000001));
    let line=min(abs(d-.027),abs(d-.018)*1.8);
    let foil=1.-smoothstep(.0012,.0026,min(line,min(abs(r-.05),abs(r-star))));
    let red=mix(vec3f(.22,.018,.013),vec3f(.48,.057,.025),smoothstep(-.5,.41,u-v));`,
    color:"mix(red*(.87+.24*swNoise(vec2f(u,v)*430.)),vec3f(.99,.62,.19),foil)",
    roughness:"mix(.68,.39,foil)",metal:"foil*.83"},
  edge:"#d1a363"
});
const set=surfaces({parts:[letter.part()],patches:{
  table:{cells:[1,1],position:"vec3f(6.*u-3.,0.,6.*v-3.)",color:"#142828",roughness:.72}
}});
const lens=cameraPath([
  {time:0,eye:[.032,.54,-.34],aim:[0,0,0],fov:34},
  {time:1.04,eye:[-.03,.49,-.318],aim:[0,0,-.02],fov:35},
  {time:1.95,eye:[-.082,.422,-.302],aim:[0,.026,.032],fov:36},
  {time:2.98,eye:[-.104,.241,-.28],aim:[0,0,0],fov:31},
  {time:4.5,eye:[-.136,.247,-.324],aim:[0,.033,.022],fov:38}
]);
export default video({size:[960,600],fps:30,duration:4.5},()=>set.render({
  camera:lens.at,sun:[-.48,.73,-.52],center:[0,.04,0],radius:.26,
  softness:.12,supersample:2,mapSize:2048,ao:16,fill:.85,intensity:3.1,
  key:"#ffecd4",rim:{from:[.92,.6,.25],color:"#ffd98d",power:.76},
  finish:{grain:.009,glow:.11}
}));
export const checks=rehearse({
  "gold seal follows flap":{at:[0,1.4,2.3,3,3.8,4.4],tolerance:1e-7,sample:t=>{
    const mark=letter.at(t).anchor({uv:[.102,.898],side:-1});
    const gpu=set.point(t,"stockBack",.102,.898);
    return Math.hypot(...gpu.map((x,i)=>x-mark.point[i]));
  }},
  "packet clearance":{tolerance:0,unit:"count",sample:t=>letter.audit(t).clashes.length},
  "whole sheet in frame":{unit:"px",tolerance:0,sample:t=>letter.at(t).points.reduce((err,p)=>{
    const [x,y]=lens.project(t,p,[960,600]);
    return Math.max(err,20-x,x-940,20-y,y-580);
  },0)},
  "table clearance":{tolerance:1e-7,sample:t=>Math.max(0,-letter.audit(t).minY)}
});
