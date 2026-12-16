// The tailor's inspection. Catch a turning cape, inspect the edging and let go.
import {buffer,video} from "scenewright";
import {actor} from "scenewright/actor";
import {wearAndReach} from "scenewright/dressing";
import {surfaces} from "scenewright/surfaces";
import {rehearse} from "scenewright/rehearse";
import {figure} from "scenewright/bodies";
import {finish} from "scenewright/finishes";
const duration=2.5,fps=24;
const base=actor().perform("mina",t=>({
  turn:[0,10*Math.sin(1.6*t),0],head:[0,-21-12*Math.sin(1.6*t),0],
  rightHand:[-.37,.98,.09],leftHand:{at:[.38,.96,.145],pole:[.61,.99,.2]}
}));
const dress=wearAndReach(base,{
  duration,fps,cells:[9,10],kind:"cape",length:.739,pleats:[3,.019],
  ease:.045,train:.11,flare:.19,iterations:12,substeps:3,bend:.045
},{
  hand:"right",uv:[0,.6],start:.1,during:[1,1.75],end:2.45,
  tips:"skin",move:[-.061,.075,.005],arc:[-.115,.035,0]
});
const hands=dress.skinHands(),suit=figure(dress.actor,{
  hide:["hands"],suit:"#1f283a",face:{hair:"#341a21",bun:true}
});
const dye=finish.silk({color:"#0b8177",accent:"#145362",uv:[.65,.8],contrast:.42});
const silk=dress.garment.part("silk",buffer,{...dye,refine:3,
  paintSetup:dye.paintSetup+`
    let hem=min(min(u,1.-u),min(v,1.-v));
    let edge=min(abs(hem-.032),abs(hem-.045));
    let petals=abs(length(vec2f(fract(14.*u)-.5,(v-.9)*14.))-.36);
    let gold=1.-smoothstep(.001,.003,min(edge,petals*.053));`,
  color:"mix(swFinRGB,vec3f(.97,.53,.17),gold)",metal:"swFinMetal+.68*gold"
});
const scene=surfaces({parts:[suit,silk,...hands.parts],patches:{
  clasps:{copies:2,cells:[20,12],wrapU:true,color:"#ecba76",metal:.8,
    position:"swCapsule(u,v,silkPoint(.14+.72*f32(i),0.,t),silkPoint(.14+.72*f32(i),0.,t)+.078*mina(t).chestZ,.019)"}
}});
export default video({duration,fps,size:[640,760]},()=>scene.render({
  camera:t=>{
    const u=Math.sin(Math.PI*t/duration)**2;
    return {eye:[-1.24+.38*u,1.25-.18*u,-1.85+.94*u],aim:[-.11-.19*u,1.21-.16*u,-.10],fov:33-8*u};
  },
  sun:[-.69,.72,-.49],center:[0,1,0],radius:1.27,mapSize:1536,
  rim:{from:[.77,.48,.4],power:2.05,color:"#ffd996"},background:"#3a302e"
}));
export const checks=rehearse({
  ...dress.verify(scene,"silk",{pad:hands.pad}),
  folds:{unit:"count",tolerance:0,sample:t=>scene.intersections(t,"silk")}
});
