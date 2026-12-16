// sw verify hold.ts --json. To seed a gap, change only pinPoint's local:sole to local:[0,-.055,0].
import { sampled, video } from "scenewright";
import { material, studio, type V3 } from "scenewright/author";
import { pinPoint, contactError, reach } from "scenewright/contact";
import { rehearse, frameError } from "scenewright/rehearse";

const s = studio({ world:{lighting:"studio", ground:true} });
const hold: [number,number] = [.25,.75], sole: V3 = [0,-.04,0];
const top = (t:number):V3 => [.24*(t-.5), .10, 0];
const arm = (t:number) => {
  const pose = {position:[0,.22,0] as V3};
  const pad = pinPoint({time:t, hold, blend:.2, pose, local:sole, target:top(t)});
  return reach({root:[0,.42,0], lengths:[.2,.2], target:pad.position, pole:[-.4,.3,0]});
};
const size: [number,number] = [320,180];
export default video({size, fps:24, duration:1}, () => {
  s.box("carrier",{size:[.16,.1,.13],position:sampled(t=>[top(t)[0],.05,0],{rate:24}),material:material.brushedBrass()});
  s.sphere("pad",{radius:.04,position:sampled(t=>arm(t).end,{rate:24}),color:"#146488"});
  s.camera("main",{target:[0,.13,0],distance:.85,azimuth:20,elevation:18,fov:28});
  return s.render();
});
export const checks = rehearse({
  "pad on carrier": {during:hold,tolerance:.0001, hint:"Pin the local pad surface, then check reach and sampling rate.",
    sample:t=>contactError(s.pointAt("pad",t,sole),s.pointAt("carrier",t,[0,.05,0]))},
  "arm can reach": {tolerance:1e-6, sample:arm},
  "contact in shot": {during:hold,tolerance:0,unit:"px",
    sample:t=>frameError(s.screenAt("pad",t,sole),size,16)}
}, {substeps:2});
