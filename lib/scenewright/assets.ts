/** Portable local asset packages. Run sw assets import before authoring.
 * Paths are relative to the script. No network requests occur during a film. */
import {load,rgb,buffer,videoInfo,type Buf} from "scenewright";
import {meshPatch,type SurfacePart,type Patch} from "scenewright/surfaces";
import {rig,type RigAsset,type RigPose,type Rig,type RigSample} from "scenewright/retarget";
type V=[number,number,number];
type Maps=Record<string,string>;
type ImportedMaterial={
  name:string;baseColor:number[];roughness:number;metallic:number;emissive:number[];
  normalScale?:number;occlusionStrength?:number;alphaMode:string;alphaCutoff:number;
  baseColorMap?:string;normalMap?:string;metallicRoughnessMap?:string;occlusionMap?:string;emissiveMap?:string;
};
type Primitive={positions:V[],indices:number[],uv?:[number,number][],weights?:number[][],joints?:number[][],material?:number};
type Document=RigAsset&{folder:string;kind:string;maps?:Maps;image?:string;height?:number;materials:ImportedMaterial[];
  meshes:{name:string;primitives:Primitive[]}[];warnings:string[]};
type Paint=Omit<Partial<Patch>,"mesh"|"position"|"rest"|"cells"|"copies">&{color:string};
const clean=(dir:string)=>dir.replace(/\/asset\.json$/,"").replace(/\/$/,"");
function open(dir:string):Document{
  const source=load(clean(dir)+"/asset.json");
  const d=JSON.parse(source.code);
  d.folder=source.file!.replaceAll("\\","/").replace(/(^|\/)asset\.json$/,"")||".";
  if(d.version!==1)throw Error("Expected a package from sw assets import");
  return d;
}
function file(dir:string,path:string){
  if(!path||/^(?:[a-z]+:|\/)|\\|(?:^|\/)\.\.(?:\/|$)/i.test(path))throw Error("Expected a local package file");
  return clean(dir)+"/"+path;
}
const f=(n:number)=>{if(!Number.isFinite(n))throw Error("Expected a finite material number");return n.toExponential(8)};
const vec=(a:number[])=>"vec3f("+a.slice(0,3).map(f).join(",")+")";
function key(path:string){
  let h=0x811c9dc5;
  for(let j=0;j<path.length;j++)h=Math.imul(h^path.charCodeAt(j),16777619);
  return "swImage"+(h>>>0).toString(16);
}
export interface MaterialOptions {
  /** Tint multiplies the color. Dye replaces its hue and keeps variation. */
  tint?:string;dye?:string;
  repeat?:number|[number,number];
  /** Use a vec2f WGSL expression in u,v,p,w for world or material coordinates. */
  uv?:string;
  normal?:number;roughness?:number;metal?:number;
  /** Directional yarn sheen and a woven highlight, including on moving cloth. */
  woven?:boolean;angle?:number;
  maps?:"all"|"color"|"none";
}
function paint(dir:string,images:Maps,o:MaterialOptions,m?:ImportedMaterial):Paint{
  const maps:NonNullable<Patch["paintMaps"]>={};
  const repeat=typeof o.repeat==="number"?[o.repeat,o.repeat]:o.repeat??[1,1];
  let setup=`let swAssetUV=fract((${o.uv??"vec2f(u,v)"})*vec2f(${repeat.map(f).join(",")}));\n`;
  function lookup(tag:string,fallback:string){
    if(!images[tag]||o.maps==="none"||o.maps==="color"&&tag!=="color")return fallback;
    const path=file(dir,images[tag]),data=!["color","glow"].includes(tag);
    const name=key(path+data);
    maps[name]={path,data};
    return name+"(swAssetUV,uvx*vec2f("+repeat.map(f).join(",")+"),uvy*vec2f("+repeat.map(f).join(",")+"))";
  }
  const base=m?.baseColor??[1,1,1,1];
  setup+=`let swAssetPixel=${lookup("color","vec4f(1.)")};
    let swAssetAlbedo=swAssetPixel.rgb*${vec(base)};
    let swAssetColor=${o.dye?vec(rgb(o.dye))+"*(.44+1.15*dot(swAssetAlbedo,vec3f(.213,.715,.072)))":"swAssetAlbedo"}*${vec(rgb(o.tint??"#ffffff"))};
    let swAssetArm=${lookup("arm","vec4f(1.)")};
    let swAssetAO=mix(1.,${lookup("ao",m?"vec4f(1.)":"swAssetArm")}.r,${f(m?.occlusionStrength??1)});
    let swAssetRough=${lookup("roughness","swAssetArm")}.g*${f(m?.roughness??(images.arm||images.roughness?1:.5))};
    let swAssetMetal=${lookup("metal","swAssetArm")}.b*${f(m?.metallic??(images.arm||images.metal?1:0))};
    let swAssetSlope=(${lookup("normal","vec4f(.5,.5,1.,1.)")}.xy*2.-1.)*${f(o.normal??m?.normalScale??1)};
    let swAssetGlow=${lookup("glow","vec4f(1.)")}.rgb*${vec(m?.emissive??[0,0,0])};
  `;
  return {paintMaps:maps,paintSetup:setup,color:"swAssetColor*swAssetAO",roughness:o.roughness??"swAssetRough",
    metal:o.metal??"swAssetMetal",bump:"swAssetSlope",glow:"swAssetGlow",
    ...(m&&m.alphaMode!=="OPAQUE"?{mask:"swAssetPixel.a*"+f(base[3])+"-"+f(m.alphaMode==="MASK"?m.alphaCutoff:.5)}:{}),
    ...(o.woven?{fiber:1,anisotropy:.74,anisotropyAngle:(o.angle??0)*Math.PI/180,sheen:.67,scatter:.16}:{} )};
}
/** Spread onto any Patch or pass to clothPart. For patterned finishes use
 * color:"mix(swAssetColor, ..., motif)" and append to paintSetup. */
export function material(dir:string,options:MaterialOptions={}){
  const d=open(dir);
  if(d.kind!=="material"||!d.maps)throw Error("Expected a material asset at "+dir);
  return paint(d.folder,d.maps,options);
}
/** Use as render({environment:environment("./assets/studio")}). */
export function environment(dir:string,options:{rotation?:number;strength?:number}={}){
  const d=open(dir);
  if(d.kind!=="environment"||!d.image)throw Error("Expected a light panorama at "+dir);
  return {path:file(dir,d.image),...options};
}
/** Read a rig or motion library without rendering any geometry. */
export function motion(dir:string){return rig(open(dir));}

export interface AssetOptions extends RigSample {
  height?:number;at?:V;
  /** 'source' preserves the original coordinates. 'floor' centers XZ and grounds Y. */
  origin?:"source"|"floor";
  /** Additional world transform as WGSL in p (posed position), t and i. */
  place?:string;
  maps?:"all"|"color"|"none";
  /** Override appearance per original material. False omits the part. */
  materials?:Record<string,Partial<Patch>|false>;
  /** Optional replacement for imported playback. Sampled at the film fps. */
  pose?:(t:number,rig:Rig)=>RigPose;
}
function point(m:number[],p:V):V{
  return [0,1,2].map(j=>m[j]*p[0]+m[4+j]*p[1]+m[8+j]*p[2]+m[12+j]) as V;
}
/** Return an editable rig, animation clips, named attachment positions, bounds,
 * material names and a renderable surface part. Use a unique shader-safe name. */
export function model(dir:string,name:string,o:AssetOptions={}){
  if(!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name))throw Error("Choose an alphanumeric model name");
  const doc=open(dir);
  if(!doc.meshes?.length)throw Error("Expected a mesh package at "+dir);
  const skeleton=rig(doc);
  const pose=(t:number)=>o.pose?o.pose(t,skeleton):skeleton.pose(t,{clip:o.clip,controls:o.controls,loop:o.loop});
  const min:V=[Infinity,Infinity,Infinity],max:V=[-Infinity,-Infinity,-Infinity];
  const parts:{prim:Primitive;node:number;skin?:number;material?:ImportedMaterial;override?:Partial<Patch>}[]=[];
  const visit=(i:number)=>{
    const node=doc.nodes[i];
    for(const prim of node.mesh===undefined?[]:doc.meshes[node.mesh].primitives){
      const m=prim.material===undefined?undefined:doc.materials[prim.material];
      const override=m&&Object.hasOwn(o.materials??{},m.name)?o.materials![m.name]:undefined;
      const matrix=skeleton.rest.world[i];
      for(const v of prim.positions){
        const a=point(matrix,v);
        for(let j=0;j<3;j++){min[j]=Math.min(min[j],a[j]);max[j]=Math.max(max[j],a[j]);}
      }
      if(override!==false)parts.push({prim,node:i,skin:node.skin,material:m,override});
    }
    for(const j of node.children)visit(j);
  };
  for(const root of doc.roots??doc.nodes.map((_,i)=>i).filter(i=>doc.nodes[i].parent<0))visit(root);
  if(!parts.length)throw Error("No visible primitives in "+dir);
  const height=o.height??doc.height;
  const scale=height===undefined?1:height/(max[1]-min[1]);
  if(!Number.isFinite(scale)||scale<=0)throw Error("Expected positive target and source heights");
  const floor=(o.origin??(height?"floor":"source"))==="floor";
  const shift:V=[0,1,2].map(j=>(o.at?.[j]??0)-(floor?scale*(j===1?min[j]:(min[j]+max[j])/2):0)) as V;
  const socket=(id:string|number,t:number):V=>pose(t).position(id).map((x,j)=>x*scale+shift[j]) as V;
  const patches:Record<string,Patch>={},groups:Record<string,string[]>={};
  const prefix="swAsset"+name;
  const links:{j:number[],w:number[]}[]=[];
  const transforms:{node:number;skin?:number;start:number}[]=[];
  let width=0;
  for(const [i,{prim,node,skin,material:m,override}] of parts.entries()){
    const id=name+i;
    const index=links.length;
    const use=skin!==undefined&&prim.weights&&prim.joints;
    const ref=transforms.find(x=>x.node===node&&x.skin===(use?skin:undefined));
    const first=ref?.start??width;
    if(!ref){
      transforms.push({node,skin:use?skin:undefined,start:first});
      width+=use?doc.skins[skin!].joints.length:1;
    }
    for(let k=0;k<prim.positions.length;k++){
      const weights=use?prim.weights![k]:[1,0,0,0],ids=use?prim.joints![k]:[0,0,0,0];
      const list=weights.map((v,i)=>({v,id:ids[i]})).sort((a,b)=>b.v-a.v).slice(0,4);
      while(list.length<4)list.push({v:0,id:0});
      const sum=list.reduce((n,x)=>n+x.v,0);
      if(!(sum>0))throw Error("Missing skin weight at "+id+" vertex "+k);
      links.push({j:list.map(x=>first+x.id),w:list.map(x=>x.v/sum)});
    }
    const triangles=[];
    for(let k=0;k<prim.indices.length;k+=3)triangles.push(prim.indices.slice(k,k+3));
    const images:Maps={};
    if(m)for(const [tag,src] of Object.entries({color:m.baseColorMap,arm:m.metallicRoughnessMap,normal:m.normalMap,ao:m.occlusionMap,glow:m.emissiveMap}))if(src)images[tag]=src;
    const style=paint(doc.folder,images,{maps:o.maps},m);
    const material=override?.paintSetup!==undefined?{color:override.color??"#ffffff"}:style;
    patches[id]={...meshPatch({positions:prim.positions,triangles,uvs:prim.uv}),...material,...override,
      position:prefix+"Pose(p,k+"+index+"u,t,i)"};
    const label=m?.name??"default";
    if(!Object.hasOwn(groups,label))Object.defineProperty(groups,label,{value:[],enumerable:true});
    groups[label].push(id);
  }
  const code=`
    struct ${prefix}Link {j:vec4f,w:vec4f}
    struct ${prefix}Matrix {a:vec4f,b:vec4f,c:vec4f}
    var<storage,read> ${prefix}Weights:array<${prefix}Link>;
    var<storage,read> ${prefix}Matrices:array<${prefix}Matrix>;
    fn ${prefix}Place(p:vec3f,t:f32,i:u32)->vec3f{return ${o.place??"p"};}
    fn ${prefix}Pose(rest:vec3f,k:u32,t:f32,i:u32)->vec3f{
      let link=${prefix}Weights[k];
      let frame=min(sw.frame,arrayLength(&${prefix}Matrices)/${width}u-1u);
      var sum=vec3f(0.);
      let v=vec4f(rest,1.);
      for(var b=0u;b<4u;b++){
        if(link.w[b]>0.){
          let m=${prefix}Matrices[frame*${width}u+u32(link.j[b])];
          sum+=vec3f(dot(v,m.a),dot(v,m.b),dot(v,m.c))*link.w[b];
        }
      }
      return ${prefix}Place(sum*${f(scale)}+${vec(shift)},t,i);
    }
  `;
  const bindings=():Record<string,Buf>=>{
    const {fps,duration}=videoInfo();
    const count=o.pose||doc.animations.length&&o.clip!==null?Math.max(1,Math.round(fps*duration)):1;
    const rows=[];
    for(let k=0;k<count;k++){
      const p=pose(k/fps);
      for(const tr of transforms){
        const matrices=tr.skin===undefined?[p.world[tr.node]]:p.palette(tr.skin);
        for(const m of matrices){
          rows.push({a:[m[0],m[4],m[8],m[12]],b:[m[1],m[5],m[9],m[13]],c:[m[2],m[6],m[10],m[14]]});
        }
      }
    }
    return {[prefix+"Weights"]:buffer(links.length,{data:links}),[prefix+"Matrices"]:buffer(rows.length,{data:rows})};
  };
  const part:SurfacePart={code,patches,bindings};
  return {...part,part,rig:skeleton,pose,socket,scale,shift,bounds:{min,max},groups,
    clips:doc.animations.map(a=>({name:a.name,duration:a.duration})),warnings:doc.warnings};
}
export const character=model;
export const assets={model,character,material,motion,environment};
