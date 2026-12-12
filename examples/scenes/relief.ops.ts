/** A bronze cast of a procedural relief. The bronze height field changes
 * silhouettes, occlusion and shadows. The finer pores only perturb normals. */
import {add, program, type Scalar, type Vector} from "scenewright/scene";
const p:Vector="position";
const x:Scalar={x:p}, z:Scalar={z:p};
const r:Scalar={length:{mul:[p,[1,0,1]]}};
const grain:Scalar={fbm:[{mul:[p,1900]},4]};
const ripple:Scalar={sin:{add:[{mul:[r,346]},{mul:[4.4,{sin:{add:[{mul:[x,39]},{mul:[z,11]}]}}]}]}};
const hill:Scalar={mul:[{smoothstep:[-0.9,1,ripple]},{sub:[1,{smoothstep:[0.099,0.128,r]}]}]};
const pose=[0,0.037,0] as [number,number,number];
export default program(
  {op:"world",background:"#b6a798",ground:{color:"#73695c",roughness:0.71},
    sun:{azimuth:-102,elevation:13,size:2.2,intensity:3.6},
    environment:{width:512,shader:`fn radiance(d:vec3f,t:f32)->vec3f{
      let edge=smoothstep(0.81,0.87,dot(d,normalize(vec3f(-0.15,0.55,-1.))));
      return vec3f(0.45,0.49,0.56)*(0.27+0.36*max(d.y,0.))+vec3f(2.4,1.95,1.7)*edge;
    }`}},
  {op:"field",name:"ripple",expr:hill},
  {op:"material",name:"foundry",metallic:0.91,roughness:0.34,color:"#c59863",
    displacement:{field:{field:"ripple"},scale:0.016,midlevel:0,levels:8,pixelSize:4,maxTriangles:210000},
    channels:{height:{mul:[grain,0.00008]},roughness:{add:[0.23,{mul:[grain,0.32]}]},
      color:{mix:[[0.23,0.092,0.035],[0.76,0.43,0.19],{field:"ripple"}]}}},
  add("frame",{position:[0,0.018,0],shape:{kind:"box",size:[0.292,0.036,0.292],radius:0.006},
    material:{metallic:0.76,color:"#45382a",roughness:0.39,channels:{height:{mul:[0.00006,grain]}}}}),
  add("cast",{position:pose,shape:{kind:"plane",size:[0.271,0.271]},material:"foundry"}),
  {op:"camera",name:"main",position:[0.242,0.209,0.324],lookAt:[0,0.038,0],fov:29},
  {op:"render",camera:"main",size:[960,540],samples:32,bounces:5,indirectClamp:8}
);
