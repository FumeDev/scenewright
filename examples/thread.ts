// Feed a bight through a moving ring. Pass the free end through the bight,
// take in the slack and withdraw the end. All distances are in metres.
import {video,buffer} from "scenewright";
import {threading,threadEye} from "scenewright/threading";
import {lengthError} from "scenewright/strand";
import {ropeTube} from "scenewright/rope";
import {surfaces} from "scenewright/surfaces";
import {cameraPath} from "scenewright/cinema";
import {rehearse} from "scenewright/rehearse";
const fps=24,radius=.018,length=3.28;
const keys=[
  // time, crown depth, half-width, material at the rear bend
  [0,-.09,.11,3.09],[1.1,.42,.11,2.91],[2.3,.42,.11,2.07],
  [3.25,.28,.06,2.23],[4.6,.42,.1,2.9]
].map(([time,depth,half,material])=>({
  time,material,
  eyes:{ring:{center:[.04*Math.sin(time),.65,0],axis:[0,1,0],across:[1,0,0],inner:.17,wire:.024}},
  via:[[-.54,.33,0],{bight:"loop",eye:"ring",depth,half,back:.32},
    [.12,.14,-.38],[0,.32,-.54],{through:"loop",run:.36}]
}));
const plan=threading({keys,length,radius,anchor:3});
const tube=ropeTube({pose:plan.pose,fps,duration:plan.duration,segments:320});
const scene=surfaces({parts:[threadEye(plan,"ring",fps,buffer)],code:tube.code,patches:{
  braid:{...tube.patch,sheen:.6,color:`mix(mix(vec3f(.75,.04,.011),vec3f(.93,.56,.19),
    smoothstep(.67,.87,cos(TAU*(32.*v+.17*cos(TAU*u*4.))))),vec3f(.012,.36,.42),smoothstep(.9,.907,v))`},
  ferrules:{copies:2,cells:[28,16],wrapU:true,position:"swBall(u,v,cordCenter(f32(i),t),vec3f(.021))",color:"#ffce77",metal:.8},
  stone:{cells:[1,1],position:"swPlane(u,v,vec3f(0),vec3f(64,0,0),vec3f(0,0,64))",color:"#1c293a",mirror:.13}
}});
const camera=cameraPath([
  {time:0,eye:[-1.48,1.75,2.61],aim:[-.92,.45,0],fov:39},
  {time:1.2,eye:[-.43,1.42,1.71],aim:[-.15,.66,-.08],fov:37},
  {time:2.5,eye:[.84,1.28,1.28],aim:[0,.76,0],fov:32},
  {time:3.4,eye:[.94,1.04,.94],aim:[0,.76,0],fov:30},
  {time:4.6,eye:[.34,1.59,1.98],aim:[-.16,.6,0],fov:36}
]);
export default video({fps,duration:plan.duration,size:[800,540]},()=>scene.render({
  camera:camera.at,radius:1.7,center:[-.3,.6,0],sun:[-.6,.81,.43],mapSize:1024
},{cord:buffer(tube.data.length,{data:tube.data})}));
export const checks=rehearse({
  "swept cord and eye":{unit:"count",at:[0],tolerance:0,sample:()=>plan.audit.safe?0:1},
  "length between frames":{tolerance:1e-9,at:Array.from({length:109},(_,i)=>(i+.5)/fps),
    sample:t=>lengthError(plan.polyline(t).map(k=>k.position),length)},
  "ferrule clearance":{unit:"count",tolerance:0,sample:t=>scene.intersections(t,"ferrules","ring")},
  "ring clearance":{unit:"count",tolerance:0,sample:t=>scene.intersections(t,"braid","ring")},
  "self clearance":{unit:"count",tolerance:0,sample:t=>scene.intersections(t,"braid")},
  "tail enters and leaves":{unit:"count",at:[1.1,2.3,3.25,4.55],tolerance:0,
    sample:t=>Math.abs(plan.passages("loop",t).length-Number(t>2&&t<3.5))}
});
