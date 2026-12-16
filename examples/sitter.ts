// A procedural studio portrait. The eyes settle before the smile.
// sw frame sitter.ts --at 1.3 -o close.png
import {video} from "scenewright";
import {puppet} from "scenewright/puppet";
import {portrait} from "scenewright/portrait";
import {surfaces} from "scenewright/surfaces";
import {cameraPath} from "scenewright/cinema";
import {rehearse} from "scenewright/rehearse";

const sun:[number,number,number]=[-.84,.7,.72];
const lens=cameraPath([
  {time:0,eye:[-.36,.042,.294],aim:[0,-.029,.022],fov:45},
  {time:1.1,eye:[0,.015,.478],aim:[0,-.031,.024],fov:42},
  {time:2,eye:[.24,.029,.398],aim:[0,-.028,.032],fov:44}
]);
const mark=puppet("mark",t=>({eye:lens.at(t).eye}));
const subject=portrait({
  name:"lead",stubble:.81,place:"settle(p,t)",hair:"#341f19",cut:"swept",parting:-.45,flyaways:.58,
  iris:"#625139",skin:"#b67c67",freckles:.32,maturity:.56,browDensity:.83,
  features:{jaw:1.054,chin:1.03,eyes:.975,eyeHeight:1.01,lipFullness:.97,bridge:1.09,cheeks:.93,browHeight:.91},
  catchlight:sun,blink:"smoothstep(.69,.78,t)-smoothstep(.81,.95,t)",
  lookAt:"mark(t).eye",gaze:"vec2f(.42,-.28)*(1.-smoothstep(.48,.63,t))",
  brows:".37*(smoothstep(.51,1.14,t)-smoothstep(1.16,1.89,t))",
  squint:".102+.12*smoothstep(1.18,1.81,t)",smile:".68*smoothstep(.92,1.96,t)",
  part:".108*(1.-smoothstep(.38,1.1,t))+.27*smoothstep(1.43,1.97,t)"
});
const set=surfaces({parts:[subject,mark],code:`
  fn settle(local:vec3f,t:f32)->vec3f{
    let pivot=vec3f(0.,-.057,-.016);
    let p=local-pivot;
    let turn=-.105+.11*smoothstep(.3,1.02,t)+.12*smoothstep(1.29,1.98,t);
    let nod=.057*sin(2.7*t-.42)+.067*exp(-pow(abs((t-.82)*6.),2.));
    let x=p.x*cos(turn)+p.z*sin(turn);
    let z=p.z*cos(turn)-p.x*sin(turn);
    return pivot+vec3f(x,p.y*cos(nod)-z*sin(nod),p.y*sin(nod)+z*cos(nod));
  }
  fn studioNeck(u:f32,v:f32)->vec3f{
    let a=TAU*u;
    let r=.044+.009*(2.*v-1.)*(2.*v-1.)+.003*exp(-pow(abs((abs(cos(a))-.23-.72*v)*9.),2.));
    return vec3f(r*cos(a),-.197+.16*v,(r+.001)*sin(a)-.016-.009*v);
  }
  fn knit(u:f32,v:f32)->vec3f{
    let a=TAU*u;
    let r=.052+.025*(1.-v)*(1.-v)+.00043*sin(76.*a)+.0016*sin(6.*PI*v+a*3.);
    return vec3f(r*cos(a),-.211+.079*v+.002*cos(3.*a),r*sin(a)-.019);
  }
`,patches:{
  neck:{cells:[92,48],wrapU:true,position:"studioNeck(u,v)",color:"#a26b58",roughness:.61,scatter:.87,diffusion:.0024},
  collar:{cells:[304,40],wrapU:true,position:"knit(u,v)",color:"#182928",roughness:.76,sheen:.15,
    bump:"vec2f(.16*cos(76.*u*TAU),swNoise(vec2f(u*580.,v*240.))*.19)"},
  mantle:{cells:[96,60],wrapU:true,position:"swBall(u,v,vec3f(0.,-.251,-.021),vec3f(.209,.102,.116))",color:"#182928",roughness:.71,sheen:.17}
}});
export default video({size:[720,900],fps:30,duration:2},()=>set.render({
  camera:lens.at,sun,radius:.22,center:[0,-.02,0],mapSize:2048,
  background:"#2b292a",key:"#fff1e4",intensity:2.05,fill:.75,haze:0,ao:16,supersample:2,
  aperture:.011,focus:t=>{const {eye}=lens.at(t);return Math.hypot(Math.abs(eye[0])-.028,eye[1],eye[2]-.068)},
  softness:.42,rim:{from:[.78,.65,-.72],color:"#ffc58d",power:1.49},
  finish:{glow:.1,grain:.016,exposure:1}
}));
export const checks=rehearse({
  "opening at center of iris":{at:[0,.8,1.1],tolerance:.00015,sample:t=>{
    const upper=set.point(t,"leadEyes",.5,1),lower=set.point(t,"leadEyes",.5,0);
    const gap=Math.hypot(upper[0]-lower[0],upper[1]-lower[1],upper[2]-lower[2]);
    return t===.8?Math.abs(gap):Math.max(0,.00775-gap);
  }}
});
