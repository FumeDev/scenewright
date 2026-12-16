// Pull down on one end while raising a guide. Both tips and the woven
// chevrons ride on the material. Run sw verify cord.ts for contact checks.
import {buffer,video} from "scenewright";
import {ropePath,ropeTube,ropeClearance} from "scenewright/rope";
import {surfaces} from "scenewright/surfaces";
import {rehearse} from "scenewright/rehearse";
const fps=24,duration=3,segments=192,radius=.017,gap=.0003;
const travel=(t:number)=>.5-.5*Math.cos(2*Math.PI*t/duration);
function wheels(t:number){
  return [[-.27,.72+.07*travel(t),0],[.27,.72,0]].map(at=>({at,radius:.08,turn:"cw" as const}));
}
function pose(t:number){
  const x=.27+.08+radius+gap;
  return ropePath({radius,gap,through:[[-x,.32-.22*travel(t),0],...wheels(t),[x,.63,0]]}).fit(1.74);
}
const tube=ropeTube({fps,duration,segments,pose});
const s=surfaces({
  code:tube.code+`
    fn hub(i:u32,t:f32)->vec3f{
      let lift=.035*(1.-cos(TAU*t/3.));
      return select(vec3f(-.27,.72+lift,0.),vec3f(.27,.72,0.),i==1u);
    }`,
  patches:{
    braid:{...tube.patch,sheen:.6,color:`
      mix(mix(vec3f(.79,.074,.013),vec3f(.98,.72,.34),
        smoothstep(.65,.79,cos(TAU*(v*19.+.21*cos(TAU*u*4.))))),
        vec3f(.009,.084,.11),1.-smoothstep(.024,.026,abs(v-.45)))`},
    tips:{cells:[28,16],copies:2,wrapU:true,position:"swBall(u,v,cordCenter(f32(i),t),vec3f(.037,.046,.037))",
      color:"#ebb973",metal:.86,roughness:.24},
    guides:{cells:[64,4],copies:2,wrapU:true,position:"swRod(u,v,hub(i,t)-vec3f(0,0,.13),hub(i,t)+vec3f(0,0,.04),.08)",
      color:"#ae6e31",metal:.78},
    rims:{cells:[64,28],copies:2,wrapU:true,position:"swBall(u,v,hub(i,t)+vec3f(0,0,.04),vec3f(.08,.08,.014))",
      color:"#ebbc77",metal:.89},
    hubs:{cells:[36,20],copies:2,wrapU:true,position:"swBall(u,v,hub(i,t)+vec3f(0,0,.052),vec3f(.033,.033,.012))",
      color:"#334149",metal:.72},
    panel:{cells:[1,1],position:"swPlane(u,v,vec3f(0,0,-.13),vec3f(4,0,0),vec3f(0,4,0))",color:"#19454b"}
  }
});
export default video({size:[640,540],fps,duration},()=>s.render({
  camera:()=>({eye:[.38,.62,1.85],aim:[0,.49,0],fov:29}),sun:[-.54,.77,.6],radius:.83,center:[0,.5,0],mapSize:1024
},{cord:buffer(tube.data.length,{data:tube.data})}));
export const checks=rehearse({
  "band follows material":{tolerance:tube.chordBound+.000002,sample:t=>{
    const a=s.point(t,"braid",0,.45),b=s.point(t,"braid",.5,.45),target=pose(t).at(.45*tube.length);
    return Math.hypot(...a.map((x,i)=>(x+b[i])/2-target[i]));
  }},
  "no mesh clipping":{unit:"count",tolerance:0,sample:t=>s.intersections(t,"braid","guides")},
  "clearance including self":{tolerance:0,sample:t=>ropeClearance(pose(t),segments,
    wheels(t).map(({at,radius})=>({a:at,radius})))}
});
