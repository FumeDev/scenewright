/** Mix sculpted, rigged and cached triangle meshes with parametric surfaces. */
import {buffer,type Buf} from "scenewright";
import {meshPatch,type Patch,type SurfacePart} from "scenewright/surfaces";
import {skinned,type Skin} from "scenewright/character";
import type {Mesh} from "scenewright/stage";

type V=[number,number,number];
export type ModelStyle=Omit<Patch,"rest"|"mesh"|"cells"|"position"|"wrapU"|"wrapV"> & {
  /** WGSL on deformed coordinates p, copy index i and seconds t. */
  place?:string;
  flat?:boolean;
};
export interface Sheet {
  positions:V[];
  triangles:readonly (readonly number[])[];
  uvs?:readonly (readonly number[])[];
  flat?:boolean;
  deform?:{rate:number;frames:readonly (readonly V[])[]};
}
export type SurfaceModel = Mesh | Sheet | {mesh:Mesh;skin:Skin|(()=>Skin)};

function unpack(mesh:Mesh):Sheet {
  const positions:V[]=[],uvs:[number,number][]=[],triangles:V[]=[];
  const {vertices:v,indices:f}=mesh;
  for(let j=0;j<v.length;j+=8){
    positions.push([v[j],v[j+1],v[j+2]]);uvs.push([v[j+3],v[j+7]]);
  }
  for(let j=0;j<f.length;j+=3)triangles.push([f[j],f[j+1],f[j+2]]);
  return {positions,triangles,uvs};
}

/** Convert a stage Mesh to a single Patch. Use the original point p in the
 * position expression, or pass the entire mesh to modelPart for skinning. */
export function fromMesh(mesh:Mesh,flat=false){
  return meshPatch({...unpack(mesh),flat});
}

/** Supply a Mesh (including sculpt), a bindSkin result or a paper.bake result.
 * No manual draw calls. UV, rest paint, shadows and grip checks share topology.
 * modelPart("sash",sheet.bake({fps,duration}),{color:"#d6a13e",flat:true})
 * surfaces({parts:[modelPart("arm",live,{color:"#b46b4c",scatter:.7})]})
 * Read a specific GPU vertex with s.vertex(t,"arm",index) or a UV with
 * s.point(t,"sash",u,v). UVs should be unique at a queried location. */
export function modelPart(name:string,source:SurfaceModel,style:ModelStyle):SurfacePart {
  if(!/^[A-Za-z][A-Za-z0-9]*$/.test(name))throw Error("Model name must start with a letter and contain only letters and digits");
  const shape="positions" in source?source:unpack("skin" in source?source.mesh:source);
  const {place="p",flat=shape.flat??false,...material}=style;
  const kind="swModel"+name;
  let input="p",code="";
  let bindings:(()=>Record<string,Buf>)|undefined;
  if("skin" in source) {
    code=`struct ${kind}Vertex { pos_u:vec4f,normal_v:vec4f }
      var<storage,read> ${kind}Data:array<${kind}Vertex>;`;
    bindings=()=>({[kind+"Data"]:skinned(source.mesh,typeof source.skin==="function"?source.skin():source.skin).live!});
    input=kind+"Data[k].pos_u.xyz";
  }else if(shape.deform){
    const {frames,rate}=shape.deform,n=shape.positions.length;
    if(!frames.length||!(Number.isFinite(rate)&&rate>0)||frames.length*n>5_592_405)
      throw Error("Model cache needs a positive rate and 1 to 5,592,405 points");
    for(const row of frames)if(row.length!==n||row.some(p=>p.length!==3||!p.every(Number.isFinite)))
      throw Error("Model "+name+" needs matching finite XYZ rows throughout its motion");
    code=`var<storage,read> ${kind}Data:array<f32>;
      fn ${kind}At(k:u32,f:u32)->vec3f{
        let a=3u*(${n}u*f+k);
        return vec3f(${kind}Data[a],${kind}Data[a+1u],${kind}Data[a+2u]);
      }
      fn ${kind}Pose(k:u32,t:f32)->vec3f{
        let f=clamp(t*${rate.toExponential(9)},0.,${frames.length-1}.);
        return mix(${kind}At(k,u32(f)),${kind}At(k,min(u32(f)+1u,${frames.length-1}u)),fract(f));
      }`;
    bindings=()=>({[kind+"Data"]:buffer(3*n*frames.length,{data:frames.flat(2) as number[]})});
    input=kind+"Pose(k,t)";
  }
  code+=`\nfn ${kind}Place(p:vec3f,i:u32,t:f32)->vec3f{return ${place};}\n`;
  return {code,bindings,patches:{[name]:{...meshPatch({...shape,flat}),...material,
    position:kind+"Place("+input+",i,t)"}}};
}
