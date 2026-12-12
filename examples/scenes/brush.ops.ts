// A flexible calligraphy brush lifts off a painted mark. The hairs are a single
// skinned mesh. Edit the handle and flex clips directly in the resulting scene.
import { customMesh } from "scenewright/stage";
import { groom, type EditableRig, type Vec3 } from "scenewright/character";
import { add, program, type Operation } from "scenewright/scene";

const sides=48, count=880;
const ring=Array.from({length:sides},(_,i):Vec3=>[
  0.00565*Math.cos(i*2*Math.PI/sides),0,0.00565*Math.sin(i*2*Math.PI/sides),
]);
const base=customMesh({positions:[[0,0,0],...ring],
  indices:ring.flatMap((_,i)=>[0,1+i,1+(i+1)%sides])});
const hairs=groom(base,{
  count, segments:10, sides:3, seed:23, radius:0.000245, taper:0.16,
  length:({point:[x,,z]})=>0.041-0.011*Math.pow(Math.hypot(x,z)/0.00565,3),
  variation:0.031, frizz:0.00019, curl:0.00010,turns:0.75,
  comb:({point:[x,,z]},t,p)=>{
    const spread=(1-t*t*t)*(1+0.12*Math.sin(t*Math.PI));
    return [x*spread-0.003*t*t,p[1],z*spread];
  }
});
const rig:EditableRig={
  rate:48,
  joints:[
    {name:"grip",offset:[0,0,0],tail:[0,-0.012,0],radius:0.005},
    {name:"belly",parent:"grip",offset:[0,-0.016,0],radius:0.0045},
    {name:"tip",parent:"belly",offset:[0,-0.015,0],tail:[0,-0.01,0],radius:0.0038},
  ],
  clips:{
    lift:[[0,{grip:{rotation:[0,0,24]}}],[0.35,{grip:{rotation:[0,0,24]}}],
      [1.65,{grip:{rotation:[0,-9,17],translation:[0.016,0.016,-0.010]}},"smooth"],
      [2.5,{grip:{rotation:[0,-12,18],translation:[0.02,0.018,-0.012]}},"smooth"]],
    flex:[[0,{belly:{rotation:[0,0,-4]},tip:{rotation:[0,0,-14]}}],
      [0.45,{belly:{rotation:[0,0,-4]},tip:{rotation:[0,0,-14]}}],
      [0.9,{belly:{rotation:[0,0,2]},tip:{rotation:[0,0,6]}},"smooth"],
      [1.2,{tip:{rotation:[0,0,-2]}},"smooth"],[1.7,{},"smooth"]],
  },
  layers:[{clip:"lift"},{clip:"flex",mode:"add",mask:{belly:1,tip:1}}],
  controls:{tip:{rotation:[0,0,-1]}},
};
const bristles=`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var m=base;
    let id=floor(pt.uv.y*${count}.);
    let a=fract(52.982*fract(id*0.06711));
    let b=fract(92.74*fract(id*0.01688));
    let wet=smoothstep(0.38,0.75,pt.uv.x+(b-0.5)*0.23);
    m.color=mix(mix(vec3f(0.19,0.075,0.027),vec3f(0.85,0.66,0.44),a),
      vec3f(0.004,0.029,0.037)*(0.5+b*0.55),wet);
    m.roughness=mix(0.39,0.225,wet)+a*0.04;
    m.anisotropy=-0.76;
    return m;
}`;
const paper=`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var m=base;
    let p=pt.world.xz;
    let px=sw_filter_width(pt.worldDx,pt.worldDy);
    let h=filtered_fbm2(p*1500.,px*1500.,4);
    let grain=filtered_noise2(p*4100.,px*4100.);
    let thread=filtered_noise2(p*vec2f(1300.,10700.),px*10700.);
    let axis=vec2f(p.x-0.008,p.y-0.014-0.22*(p.x-0.008)-0.002*sin(93.*(p.x-0.008)));

    let weight=0.0058+0.0026*sin(-axis.x*83.)+0.00068*(h-0.5)+0.00052*(thread-0.5);
    let flow=length(vec2f(max(axis.x,0.),axis.y));
    let mask=(1.-smoothstep(weight-0.00032,weight+0.00028,flow))*(1.-smoothstep(0.82,1.,thread));
    let color=vec3f(0.81,0.73,0.601)*(0.798+0.14*h+0.14*grain+0.127*thread);
    m.color=mix(color,vec3f(0.005,0.036,0.043)*(0.75+0.34*h+0.89*thread),mask);
    m.roughness=mix(0.75,0.31,mask)+0.14*(h-0.5);
    m.normal=normalize(m.normal+vec3f(grain-0.5,0.,thread-0.5)*0.3);
    return m;
}`;
const studio=`
fn radiance(d:vec3f,t:f32)->vec3f {
    let q=d.xy/max(abs(d.z),0.001);
    let key=step(0.,d.z)*(1.-smoothstep(0.66,0.75,abs(q.x+1.15)))*(1.-smoothstep(0.92,1.,abs(q.y-1.14)));
    let rim=step(d.z,0.)*(1.-smoothstep(0.16,0.19,abs(q.x-0.98)))*(1.-smoothstep(0.9,1.13,abs(q.y-0.63)));
    return vec3f(0.16,0.17,0.2)+vec3f(0.55,0.50,0.38)*max(d.y,0.)+
      vec3f(5.4,4.7,3.9)*key+vec3f(8.3,8.2,7.9)*rim;
}`;
function lathe(path:string,profile:[number,number][],material:string,offset:Vec3):Operation{
  return add(path,{shape:{kind:"lathe",profile:profile.map(p=>p.map(v=>v/1000))},material,position:offset});
}
export default program(
  {op:"world",ground:false,environment:{shader:studio,width:1024},sun:{azimuth:-42,elevation:34,intensity:1.2,size:8}},
  {op:"material",name:"ferrule",base:"metal",color:"#dba272",roughness:0.244,channels:{
    anisotropy:0.4,conductorEta:[0.4,0.88,1.42],conductorK:[3.34,2.46,1.96],
    roughness:{mix:[0.24,0.32,{noise:{mul:["position",[132,8400,132]]}}]}}},
  {op:"material",name:"lacquer",color:"#301513",roughness:0.285,coat:{weight:0.76,roughness:0.18},channels:{
    color:{mix:[[0.025,0.011,0.005],[0.091,0.026,0.015],{fbm:[{mul:["position",[1300,52,1410]]},4]}]}}},
  {op:"material",name:"ceramic",color:"#abb7aa",roughness:0.37,coat:{weight:0.8,roughness:0.216},
    channels:{height:{mul:[0.000014,{fbm:[{mul:["position",3100]},3]}]}}},
  add("sheet",{shape:{kind:"box",size:[1.4,0.002,1.4],radius:0.0002},position:[0,-0.001,0],
    material:{color:"#ece1ce",roughness:0.72,shader:paper}}),
  add("brush",{position:[-0.007,0.0397,0.014],rig,check:false}),
  add("brush/hair",{...hairs.part,rigBind:{},material:{color:"#996231",roughness:0.35,shader:bristles}}),
  add("brush/socket",{joint:{name:"grip"}}),
  lathe("brush/socket/sleeve",[[0,-0.2],[5.75,-0.2],[5.98,-0.15],[6.0,0.17],[5.95,0.5],[5.91,0.6],[5.89,1.2],
    [5.82,8],[5.72,8.6],[5.82,9.2],[5.82,9.9],[5.73,10.4],[5.81,11],[5.83,12],[5.76,12.2],[0,12.2]],"ferrule",[0,0.006,0]),
  lathe("brush/socket/handle",[[0,0],[5.1,0],[5.55,0.3],[5.62,3.3],[6.25,19],[6.1,33],[5.8,49],[4.6,89],
    [3.5,138],[3.29,148],[2.95,149],[2.4,149.7],[0,149.8]],"lacquer",[0,0.0871,0]),
  // Contents share the vessel's bounds, so omit this pair from box overlap checks.
  add("inkwell",{position:[0.033,0,-0.044],check:false}),
  lathe("inkwell/cup",[[0,1],[17,1],[18,0],[20,0],[21,0.8],[22,3],[23.5,4],[28,10],[28.5,14],[28,16],[27.2,16.5],
    [26.8,16.5],[26.2,15.8],[26,14],[25,11],[22,7],[19,4.3],[0,4.3]],"ceramic",[0,0.00825,0]),
  {op:"fill",container:"inkwell/cup",path:"inkwell/ink",level:0.66,meniscus:0.0005,
    material:{color:"#031f24",roughness:0.14,coat:{weight:0.76,roughness:0.092}}},
  {op:"camera",name:"main",position:[0.101,0.104,0.298],lookAt:[0.004,0.028,0],sensorMm:[36,24],
    focalLengthMm:77,focus:"brush/hair",aperture:9,apertureBlades:9},
  {op:"render",duration:2.5,fps:24,camera:"main",engine:"pathtrace",size:[960,540],samples:48,bounces:6,
    lens:{grain:0.023,vignette:0.14},indirectClamp:4},
);
