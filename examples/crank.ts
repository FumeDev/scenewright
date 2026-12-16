/** A slider crank in millimetres. One angular signal drives the whole rig. */
import {video,buffer} from "scenewright";
import {surfaces} from "scenewright/surfaces";
import {finish} from "scenewright/finishes";
import {hardware,boltCircle} from "scenewright/hardware";
import {rehearse,gpuAt} from "scenewright/rehearse";

const fps=30,duration=5,r=39,L=165;
const angle=(t:number)=>.79+2*Math.PI*(.56*t+.04*t*t);
const slide=(t:number)=>-84+r*Math.cos(angle(t))+Math.sqrt(L*L-(r*Math.sin(angle(t)))**2);
const machine=hardware({units:"mm",fps,duration,palette:{
  brass:finish.turned({plane:"xy",color:"#eeb267",scale:1.7}),
  nickel:finish.brushed({color:"#d2dade",roughness:.31}),
  teal:finish.enamel({color:"#125861",accent:"#84aa94",roughness:.29}),
  red:finish.enamel({color:"#b42e16",roughness:.28}),
  black:finish.brushed({color:"#1b282c",roughness:.46}),
},parts:{
  foot:{box:[372,22,106],corner:7,at:[0,11,0],paint:finish.walnut({scale:1.2})},
  bead:{box:[370,3,105],at:[0,18,1],paint:"brass"},
  case:{box:[352,164,28],at:[0,103,0],corner:13,paint:"teal",children:{
    screws:{bolt:[4.6,3],at:[0,0,15.5],repeat:[[-165,71,0],[165,71,0],[-165,-71,0],[165,-71,0]],paint:"nickel"},
    boss:{shaft:[16,16],at:[-84,0,20],paint:"black"},
    wheel:{at:[-84,0,29],angle,shaft:[73,17],knurl:120,bore:59,paint:"brass",children:{
      lip:{shaft:[59,12],bore:55,paint:"black"},
      arms:{box:[47,13,12],corner:3,repeat:boltCircle(6,34),radial:true,paint:"red"},
      caps:{bolt:[2.8,3],at:[0,0,7.5],repeat:boltCircle(6,51),paint:"brass"},
      hub:{shaft:[16,17]},axle:{bolt:[9,6],at:[0,0,11],paint:"nickel"},
      rivets:{bolt:[3.6,3],at:[0,0,10],repeat:boltCircle(6,64),paint:"nickel"},
      pin:{at:[r,0,15],shaft:[4.6,34],paint:"nickel",sockets:{bearing:[0,0,11]},
        children:{cap:{bolt:[7,5],at:[0,0,19.5],paint:"brass"}}},
    }},
    ways:{shaft:[4.1,147],axis:[1,0,0],right:[0,0,-1],at:[84,0,32],repeat:[[0,26,0],[0,-26,0]],paint:"nickel"},
    stays:{box:[16,76,26],at:[0,0,27],repeat:[[12,0,0],[156,0,0]],paint:"black"},
    locks:{bolt:[5,5],at:[0,0,42],repeat:[[12,26,0],[12,-26,0],[156,26,0],[156,-26,0]],paint:"brass"},
    ram:{box:[34,40,26],at:t=>[slide(t),0,32],paint:"red",sockets:{spring:[17,0,0]},children:{
      bushes:{shaft:[8,36],axis:[1,0,0],right:[0,0,-1],bore:4.3,repeat:[[0,-26,0],[0,26,0]],paint:"brass"},
      wrist:{shaft:[4.6,16],at:[0,0,21],sockets:{bearing:[0,0,2]},paint:"nickel"},
      button:{bolt:[7,5],at:[0,0,31.5],paint:"brass"},
      pointer:{plate:{outline:[[-4,-17],[0,-28],[4,-17],[4,10],[-4,10]],depth:3},
        at:[0,-29,14],corner:1,bevel:.44},
    }},
    inset:{box:[129,6,4],corner:2,at:[83,56,15],paint:"black"},
    stripe:{box:[106,1.6,2],at:[83,56,17],paint:"brass"},
    ruler:{box:[135,17,4],at:[81,-55,16],paint:"black",children:{
      ticks:{box:[.9,5,1],at:[0,2,2.5],repeat:Array.from({length:31},(_,j)=>[4*j-60,0,0]),paint:"nickel"},
      long:{box:[1.8,5,1],at:[0,-3,2.5],repeat:Array.from({length:7},(_,j)=>[20*j-60,0,0]),paint:"brass"},
    }},
  }},
},links:{
  beam:{kind:"bar",from:"pin.bearing",to:"wrist.bearing",length:L,radius:6.8,bore:4.8,paint:finish.brushed({plane:"zx"}),trim:"brass"},
  spring:{kind:"spring",from:"ram.spring",to:["case",148,0,32],turns:6,coil:6,radius:.72,paint:"nickel",trim:"brass"},
},mates:{stroke:{a:["case",0,0,32],b:"ram",range:[42,120]}}});

const scene=surfaces({parts:[machine.surface(buffer)],patches:{
  desk:{cells:[1,1],position:"swPlane(u,v,vec3f(0.),vec3f(140,0,0),vec3f(0,0,140))",
    ...finish.concrete({scale:2,color:"#20313b",accent:"#0d151a"}),mirror:.11},
}});
export default video({size:[1120,672],fps,duration},()=>scene.render({
  camera:t=>{
    const k=.5-.5*Math.cos(t*Math.PI/duration);
    return {eye:[-.21+.44*k,.253+.002*k,.53],aim:[0,.094,.024],fov:28.6};
  },
  center:[0,.098,0],radius:.26,mapSize:1536,softness:.18,supersample:2,
  sun:[-.51,.89,.61],key:"#ffe5ce",rim:{from:[.78,.46,-.5],color:"#badffc",power:1.1},
  intensity:3.1,fill:.89,ao:16,finish:{grain:.003,vignette:.27},
}));
export const checks=rehearse({
  "pin spacing and travel":{tolerance:1e-7,sample:t=>machine.audit(t)},
  "both rails pass through the moving sleeves":{at:[0,.5,1,1.5,2,2.5,3,3.5,4,4.5],tolerance:.00003,
    sample:t=>Math.max(...[-26,26].map(y=>{
      const rail=machine.pose(t).guard(["case",12,y,32],["case",156,y,32],4.1);
      const gap=gpuAt(t).clearance(machine.surfaceOf(scene,"bushes"),rail).gap;
      return Math.abs(gap-.0002);
    }))},
  "GPU bearings and surfaces":{at:[0,.5,1,1.5,2,2.5,3,3.5,4,4.5,149/30],tolerance:1e-5,
    sample:t=>machine.gpuAudit(t,scene,gpuAt(t))},
});
