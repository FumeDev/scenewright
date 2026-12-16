/** A tabletop orrery. Every moving planet keeps its own solid texture. */
import {video} from "scenewright";
import {finish,type Finish} from "scenewright/finishes";
import {surfaces,type Patch} from "scenewright/surfaces";
import {rehearse} from "scenewright/rehearse";

type V=[number,number,number];
// Draw a cutaway profile in radius / height millimetres.
function lathe(rows:[number,number][],material:Finish):Patch {
  const rest:V[]=[];
  for(const [r,h] of rows)for(let j=0;j<=192;j++){
    const a=j*Math.PI/96;
    rest.push([.001*r*Math.cos(a),.001*h,.001*r*Math.sin(a)]);
  }
  return {cells:[192,rows.length-1],rest,position:"p",wrapU:true,...material};
}

function planet(radius:number,orbit:string,material:Finish):Patch {
  const rest:V[]=[];
  for(let j=0;j<=48;j++)for(let k=0;k<=96;k++){
    const a=k*Math.PI/48,b=j*Math.PI/48,r=radius*.001;
    rest.push([r*Math.cos(a)*Math.sin(b),-r*Math.cos(b),r*Math.sin(a)*Math.sin(b)]);
  }
  return {cells:[96,48],rest,wrapU:true,position:orbit+"+spin(p,2.2*t)",...material};
}

const gold=finish.turned({scale:1.3,metal:.72,roughness:.32});
const scene=surfaces({code:`
 fn spin(p:vec3f,a:f32)->vec3f{
   return vec3f(p.x*cos(a)-p.z*sin(a),p.y,p.z*cos(a)+p.x*sin(a));
 }
 fn polar(r:f32,h:f32,a:f32)->vec3f{return spin(vec3f(.001*r,.001*h,0.),a);}
 fn earth(t:f32)->vec3f{return polar(55.,40.,1.52+.52*t);}
 fn mars(t:f32)->vec3f{return polar(34.,30.,-1.15+.73*t);}
 fn moon(t:f32)->vec3f{return earth(t)+polar(20.,0.,2.6-2.*t);}
 fn indexMark(u:f32,v:f32,i:u32)->vec3f{
   let a=f32(i)*TAU/96.;
   let long=i%8u==0u;
   return swCapsule(u,v,polar(select(83.,78.,long),22.2,a),polar(86.,22.2,a),select(.00035,.0009,long));
 }
`,patches:{
  desk:{cells:[1,1],position:"swPlane(u,v,vec3f(0.),vec3f(2.,0.,0.),vec3f(0.,0.,2.))",
    ...finish.walnut({plane:"xz",angle:-18,seed:3,scale:1.25,color:"#643e28",roughness:.68})},
  foot:lathe([[82,0],[86,0],[87,1],[87,4],[86,5],[82,5]],gold),
  casing:lathe([[83,4],[90,4],[93,5],[95,8],[95,16],[94,18],[91,19],[84,19]],
    finish.leather({scale:1.7,wear:"smoothstep(.093,.095,length(p.xz))*.28"})),
  bezel:lathe([[88,18],[92,18],[93,19],[93,20],[92,21],[91,21],[90,23],[89,23],[88,22],[87,19]],gold),
  dial:lathe([[65,19],[68,22],[87,22],[89,19]],
    finish.enamel({color:"#123140",accent:"#469c98",scale:1.6,roughness:.33})),
  marks:{copies:96,cells:[12,8],wrapU:true,position:"indexMark(u,v,i)",color:"#f5d78b",metal:.82,roughness:.29},
  dots:{copies:12,cells:[16,10],wrapU:true,position:"swBall(u,v,polar(74.,22.,f32(i)*TAU/12.),vec3f(.0016))",
    ...finish.ivory()},
  bed:lathe([[0,19],[64,19],[65,19.5],[66,22.2],[67,23],[68,23],[69,21]],gold),
  tracks:{copies:2,cells:[192,10],wrapU:true,wrapV:true,
    position:"polar(34.+21.*f32(i)+.6*cos(TAU*v),19.+.6*sin(TAU*v),TAU*u)",
    color:"#513127",roughness:.5,metal:.66},
  hub:lathe([[0,19],[14,19],[15,20],[15,22],[14,23],[8,23],[7,24],[7,34],[0,34]],
    finish.brushed({color:"#cb9953",plane:"xz"})),
  sun:planet(18,"vec3f(0.,.048,0.)",finish.hammered({scale:.76,relief:.77})),
  globe:planet(12,"earth(t)",finish.copper({age:.58,scale:.52,seed:2})),
  red:planet(6.5,"mars(t)",finish.enamel({color:"#cc3218",scale:.6})),
  crank:{cells:[24,1],wrapU:true,position:"swRod(u,v,vec3f(0.,.021,0.),mars(t)-vec3f(0.,.009,0.),.0011)",
    color:"#deae67",metal:.91,roughness:.26},
  axle:{cells:[24,1],wrapU:true,position:"swRod(u,v,mars(t)-vec3f(0.,.011,0.),mars(t),.00165)",
    color:"#e4b86d",metal:.9,roughness:.3},
  pearl:planet(4.5,"moon(t)",finish.marble({scale:.12})),
  post:{cells:[32,1],wrapU:true,position:"swRod(u,v,earth(t)-vec3f(0.,.021,0.),earth(t),.002)",
    color:"#e4b86d",metal:.9,roughness:.3},
  arms:{cells:[32,1],copies:2,wrapU:true,position:`select(
    swRod(u,v,vec3f(0.,.025,0.),earth(t)-vec3f(0.,.015,0.),.0019),
    swRod(u,v,earth(t),moon(t),.00065),i==1u)`,color:"#deae67",metal:.91,roughness:.26},
}});

export default video({size:[1024,640],fps:24,duration:5},()=>scene.render({
  camera:t=>{
    const k=.5-.5*Math.cos(Math.PI*t/5);
    return {eye:[.086-.116*k,.102+.195*k,.159+.122*k],aim:[.002-.002*k,.043-.033*k,.034-.027*k],fov:26};
  },
  radius:.148,center:[0,.026,0],sun:[-.76,.57,-.39],mapSize:1024,softness:.12,
  rim:{from:[.28,.69,-1],power:.67,color:"#c1e2ff"},key:"#ffe0ba",fill:.65,intensity:4.2,
  ao:16,aperture:.0024,supersample:2,finish:{grain:.003,vignette:.29},
}));

const at=Array.from({length:12},(_,i)=>i*10/24).concat(119/24);
export const checks=rehearse({
  "sphere clearances":{at,tolerance:.000002,sample:t=>{
    const spheres=["sun","globe","pearl","red"].map(name=>{
      const a=scene.point(t,name,0,0),b=scene.point(t,name,0,1);
      return {x:a[0],z:a[2],y:(b[1]+a[1])/2,r:(b[1]-a[1])/2};
    });
    let overlap=0;
    for(const [i,a] of spheres.entries()) for(const b of spheres.slice(i+1))
      overlap=Math.max(overlap,a.r+b.r-Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z));
    return overlap;
  }},
  "planet stays seated over the rotating post":{at,tolerance:.000002,
    sample:t=>{
      const [x,y,z]=scene.point(t,"globe",0,0);
      return Math.hypot(x-.055*Math.cos(1.52+.52*t),y-.028,z-.055*Math.sin(1.52+.52*t));
    }},
});
