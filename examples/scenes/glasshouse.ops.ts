// Centred, hollow lathe profiles with thick heels. All dimensions below are mm.
// Lighting comes from procedural softboxes specified in world directions.
import { add, program, type Operation } from "scenewright/scene";
type Profile = [number,number][];
const m = (x: number) => x / 1000;
const softboxes = `
fn radiance(d: vec3f, t: f32) -> vec3f {
    let u = d.x / max(0.001,abs(d.z));
    let v = d.y / max(0.001,abs(d.z));
    let key = (1.-smoothstep(0.54,0.58,abs(u+1.3))) * (1.-smoothstep(1.4,1.6,abs(v-0.72))) * step(0.,d.z);
    let flags = (1.-smoothstep(0.01,0.025,abs(fract((u+0.05)*2.)-0.5)));
    let edge = (1.-smoothstep(0.32,0.34,abs(u-1.3))) * (1.-smoothstep(1.8,1.84,abs(v-0.7))) * step(d.z,0.);
    let wall = smoothstep(-0.65,0.25,d.y) * (1.-smoothstep(0.1,0.77,d.y));
    let sky = vec3f(0.023,0.022,0.022)+vec3f(0.21,0.235,0.27)*max(d.y,0.);
    return sky+vec3f(0.85,0.71,0.53)*wall*step(d.z,0.) + vec3f(6.,5.4,4.8)*key*(1.-flags) + vec3f(9.,7.8,5.9)*edge;
}`;
const body: Profile = [[0,1.3],[27,1.3],[30,0.1],[32,0.1],[33.6,0.7],[34.5,2.1],[35,4.4],[35,9.6],
  [34.95,10.5],[34.8,11],[34.8,80],[34.7,82],[34.3,84],[33.7,85.6],[32.6,86.8],[30.4,88],
  [26,89.3],[17,90.5],[14.3,91.5],[13,93.2],[13,100],[10,100],[10,93],[11.6,90],[16.5,88],
  [25,86.5],[29,85],[31,83.4],[31.6,81.6],[31.8,80],[31.8,13],[31.4,11.5],[30.3,10],[28.6,9],[25,8.5],[0,9.8]];
function turned(path:string,profile:Profile,material:string):Operation{
  const ys=profile.map(p=>p[1]);
  return add(path,{shape:{kind:"lathe",profile:profile.map(p=>p.map(m))},material,
    position:[0,m((Math.max(...ys)+Math.min(...ys))/2),0]});
}
function vessel(id:string,x:number,z:number,level:number,liquid:string,cap:string):Operation[]{
  const child=(suffix:string)=>id+"/"+suffix;
  return [
    add(id,{position:[m(x),0,m(z)],check:false}),
    turned(child("bottle"),body,"flint"),
    {op:"fill",container:child("bottle"),path:child("liquid"),level,gap:0.00042,meniscus:0.0013,material:liquid},
    turned(child("collar"),[[0,94],[13.5,94],[14,94.35],[14,96],[13.7,96.4],[13.7,102],[0,102]],"gold"),
    turned(child("cap"),[[0,98],[20,98],[20.8,98.8],[20.8,100],[20.4,100.4],[20.4,125.6],
      [20.8,126],[20.8,127.2],[20.4,127.9],[19.3,128.3],[0,128.3]],cap),
    add(child("flutes"),{shape:{kind:"cylinder",height:m(25.8),radius:m(0.58)},material:cap,
      instances:Array.from({length:96},(_,i)=>{const a=i*Math.PI/48;
        return {pos:[m(20.35*Math.sin(a)),m(113),m(20.35*Math.cos(a))]};})}),
    ...[98.4,126.5].map((y,i)=>add(child("lip"+i),{shape:{kind:"torus",radius:m(20.6),tube:m(0.37)},position:[0,m(y),0],material:"gold"})),
  ];
}
export default program(
 {op:"world",environment:{shader:softboxes,width:1024},ground:false,sun:{intensity:0,size:2}},
 {op:"material",name:"flint",base:"glass",color:"#ffffff",roughness:0.019,ior:1.517,
   channels:{abbe:62,absorption:[1.4,0.41,0.75],height:{mul:[0.000015,{fbm:[{mul:["position",210]},3]}]}}},
 {op:"material",name:"amber",base:"glass",color:"#ffffff",ior:1.38,roughness:0.009,channels:{absorption:[1.7,16,56]}},
 {op:"material",name:"jade",base:"glass",color:"#ffffff",ior:1.36,roughness:0.013,channels:{absorption:[39,11,17]}},
 {op:"material",name:"gold",base:"metal",color:"#dfb887",roughness:0.235,
   channels:{conductorEta:[0.31,0.79,1.46],conductorK:[3.19,2.62,1.96],anisotropy:0.42,tangent:[0,1,0]}},
 {op:"material",name:"enamel",base:"metal",roughness:0.275,color:"#353638",
   coat:{weight:0.59,ior:1.49,roughness:0.19},channels:{filmNm:325,filmIor:1.72}},
 {op:"field",name:"striation",expr:{fbm:[{mul:["position",[65,210,610]]},6]}},
 {op:"material",name:"grain",color:"#4c392b",roughness:0.47,channels:{
    color:{mix:[[0.024,0.013,0.009],[0.198,0.097,0.038],{field:"striation"}]},
    roughness:{mix:[0.3,0.55,{field:"striation"}]},height:{mul:[0.00011,{field:"striation"}]}}},
 {op:"material",name:"resin",color:"#59402e",roughness:0.2,coat:{weight:0.65,roughness:0.16}},
 {op:"material",name:"wood",mix:{a:"grain",b:"resin",mode:"lobes",weight:{smoothstep:[0.47,0.85,{field:"striation"}]}}},
 add("shelf",{shape:{kind:"box",radius:0.003,size:[1.9,0.06,1.1]},position:[0,-0.03,0],material:"wood"}),
 vessel("near",-24,14,0.635,"amber","gold"),
 vessel("far",48,-60,0.79,"jade","enamel"),
 {op:"camera",name:"main",position:[0.028,0.142,0.451],lookAt:[0.011,0.059,-0.015],sensorMm:[36,24],
   focalLengthMm:54,focus:"near/bottle",aperture:5.6,apertureBlades:9},
 {op:"render",size:[960,540],engine:"pathtrace",camera:"main",samples:96,bounces:18,
   adaptiveThreshold:0.02,indirectClamp:3.5,lens:{vignette:0.14,grain:0.028,bloom:0.028}},
);
