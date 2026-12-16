// Calibrate a prism and servo mirror from their intended light path.
import { video, buffer, image, videoInfo } from "scenewright";
import { optics, mirrorNormal, bendingPrism } from "scenewright/optics";
import { cameraPath, finishFilm } from "scenewright/cinema";
import { rehearse } from "scenewright/rehearse";
type V=[number,number,number];
const from:V=[-.73,.16,0],entry:V=[-.21,.16,0],glass={index:1.75,abbe:19};
const prism=bendingPrism({from,entry,out:[.7,0,-1],travel:.17,depth:.32,glass});
const turn:V=[prism.exit[0]+.28,.16,prism.exit[2]-.4];
const target=(t:number):V=>[.86,.16+.074*Math.sin(t*1.57),0];
const bench=optics(t=>({
  items:{
    prism:prism.item,
    servo:{kind:"plate",center:turn,normal:mirrorNormal(prism.exit,turn,target(t)),size:[.24,.22],material:"mirror"},
    mount:{kind:"box",center:[turn[0],.079,turn[2]-.041],size:[.036,.158,.034],color:[.48,.26,.095]},
    pedestal:{kind:"box",center:[turn[0],.011,turn[2]],size:[.27,.022,.16],color:[.13,.125,.112]},
    screen:{kind:"plate",center:[.86,.18,0],normal:[-1,0,.22],size:[.78,.36],color:[.52,.55,.56]},
    base:{kind:"plate",center:[0,0,0],normal:[0,1,0],size:[20,20],polish:.09,color:[.055,.075,.097]},
    foot:{kind:"box",center:[-.82,.059,0],size:[.09,.118,.07],color:[.1,.12,.15]},
    collar:{kind:"box",center:[-.753,.16,0],size:[.018,.105,.105],color:[.46,.26,.09]},
    source:{kind:"box",center:[-.818,.16,0],size:[.17,.095,.095],color:[.15,.19,.22]},
  },
  beams:{line:{from,toward:entry,nm:[415,435,455,475,495,515,535,550,565,585,605,630,660],radius:.007}},
  lamp:{at:[-.5,1.2,.35],intensity:1.4,disk:{radius:.07,normal:[0,-1,0],samples:8},color:[1,.91,.79]}
}));
const lens=cameraPath([
  {time:0,eye:[-.55,1.8,1.84],aim:[-.025,.13,-.095],fov:32},
  {time:4,eye:[-.83,1.43,1.59],aim:[-.01,.12,-.08],fov:34}
]);
export default video({size:[960,540],fps:24,duration:4},()=>finishFilm(
  bench.render({buffer,image,videoInfo},{camera:lens.at,haze:3,gain:55,samples:2}),
  {exposure:1.12,grain:.008,glow:.08}
));
export const checks=rehearse({
  "green focus":{tolerance:1e-6,unit:"m",sample:t=>{
    const ray=bench.at(t).footprint("screen").hits.find(s=>s.nm===550);
    return ray?Math.hypot(...ray.to.map((v,k)=>v-target(t)[k])):null;
  }},
  "all bands arrive":{tolerance:0,unit:"count",sample:t=>Math.abs(13-bench.at(t).footprint("screen").hits.length)}
});
