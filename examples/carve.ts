// sw verify carve.ts. For an unsupported cut, lower frames[4][0][1] by .01 after baking.
import { sampled, video } from "scenewright";
import { studio } from "scenewright/author";
import { carve } from "scenewright/carve";
import { rehearse } from "scenewright/rehearse";
const fps=24, duration=1, radius=.035;
const job = carve({size:[.4,.08,.2], cells:[32,16], radius,
  path:[[0,[-.14,.14,0]], [.2,[-.14,.087,0]], [.8,[.14,.087,0]], [1,[.14,.14,0]]]});
const stock = job.bake({fps,duration}), frames = stock.deform.frames;
export default video({size:[320,180],fps,duration},()=>{
  const s=studio({world:{lighting:"studio",ground:true}});
  s.mesh("stock",{...stock,color:"#99603c"});
  const toolHeight=.20;
  const profile=Array.from({length:9},(_,i):[number,number]=>{
    const a=i*Math.PI/16; return [radius*Math.sin(a),radius*(1-Math.cos(a))];
  });
  profile.push([radius,toolHeight],[0,toolHeight]);
  s.lathe("cutter",{profile,position:sampled(t=>{
    const [x,y,z]=job.center(t); return [x,y+toolHeight/2-radius,z];
  },{rate:fps}),color:"#bcc8d5"});
  s.camera("main",{target:[0,.07,0],distance:.72,azimuth:-14,elevation:35,fov:28});
  return s.render();
});
export const checks = rehearse({
  "stock follows cutter":{intervals:true,tolerance:1e-6,
    sample:(t,prev)=>job.audit({from:prev,to:t,before:frames[Math.round(prev*fps)],after:frames[Math.round(t*fps)]}),
    hint:"Cut only the vertices reached by the tool in this interval."}
});
