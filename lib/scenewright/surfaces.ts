/** Batched procedural geometry. A patch is a rectangular lattice in material
 * space. Every vertex is evaluated once per frame. The same position buffer
 * drives the depth pass, the beauty pass, the planar reflection and gpuAt(). */
import {buffer,compute,derive,draw,depthOf,image,rgb,videoInfo,picture,type Buf,type Tex} from "scenewright";
import {finishFilm,project,type View} from "scenewright/cinema";
import {gpuAt,watchSurface,type GpuSurface,type MotionRule,type Guard} from "scenewright/rehearse";
import {surfaceRays,type OpticalSurface} from "scenewright/transport";
import {materialPages} from "scenewright";
import {PAGE_WGSL} from "scenewright/pages";

type V3=[number,number,number];
export interface Patch {
  /** U,V cell counts. Corners are at exact fractions, inclusive 0 and 1. */
  cells:[number,number];
  /** Indexed mesh topology in place of a rectangular grid. Prefer meshPatch()
   * which also populates rest positions and validates the number of vertices. */
  mesh?:{triangles:readonly (readonly number[])[];uvs?:readonly (readonly number[])[];flat?:boolean};
  copies?:number;
  /** WGSL vec3f expression in metres. u,v and t are f32, i is the u32 copy index.
   * Available helpers include swBall(u,v,center,radii), swRod(u,v,a,b,radius),
   * swCapsule(u,v,a,b,radius), swPlane(u,v,center,spanU,spanV). */
  position:string;
  /** Row-major rest points for one patch or a repeating sequence of patches.
   * The number of grids must divide copies. Access the current point as
   * p in position and paint. Use sculptPatch or groom to generate these. */
  rest?:V3[];
  /** sRGB hex or WGSL linear vec3f expression. Same variables plus w (world XYZ),
   * p (rest XYZ when supplied, otherwise w) and n (normal oriented toward camera).
   * Paint material features in u,v or p so they follow the deforming mesh. */
  color:string;
  /** Scalars can be numbers or WGSL expressions in the same variables as color. */
  roughness?:number|string;
  metal?:number|string;
  sheen?:number|string;
  /** Woven yarn response, 0–1. Replaces the polished dielectric highlight
   * with two oriented fibre lobes. Use 1 for cloth. Anisotropy controls
   * the warp/weft balance and angle rotates the weave in material space. */
  fiber?:number|string;
  /** Optional depth-aware scattering radius in metres for skin, wax and
   * other translucent materials. A practical portrait value is .003.
   * Uses an additional image pass, confined to diffusion-enabled surfaces. */
  diffusion?:number|string;
  emission?:number|string;
  /** Soft wrapped diffuse and warm scattering approximation for skin, wax or cloth, 0–1. */
  scatter?:number|string;
  /** WGSL vec2f slopes along the surface tangents for pores, brushing and grain. */
  bump?:string;
  /** Optional WGSL for material functions and types. Identical blocks are shared. */
  paintCode?:string;
  /** Additional material textures bound only to the drawing passes. */
  paintMaps?:Record<string,{path:string;data:boolean}>;
  /** Material expression. Negative values discard the fragment. */
  mask?:string;
  /** Additional self-lit color in linear space. */
  glow?:string;
  /** Statements local to the material case. In addition to paint coordinates,
   * px,py and wx,wy are rest and world pixel derivatives, uvx,uvy are UV
   * derivatives, weft is the tangent and viewDir points to the camera. */
  paintSetup?:string;
  /** Directional GGX highlights. Signed strength and angle from weft in radians. */
  anisotropy?:number|string;
  anisotropyAngle?:number|string;
  /** Dielectric top coat strength, 0–1. */
  coat?:number|string;
  /** 0–1 fraction of a reflected world pass. Use only on a flat receiver at mirrorY. */
  mirror?:number;
  /** Sharp reflections or transmitted rays through the actual moving mesh.
   * Try ...glass() or ...reflector() from scenewright/transport. */
  optical?:OpticalSurface;
  /** Exclude small details from the secondary hierarchy. Default true. */
  inRays?:boolean;
  /** Stitch normals across periodic boundaries with identical positions. */
  wrapU?:boolean;
  wrapV?:boolean;
}
/** Use an indexed mesh in the same light, shadow, GPU checks and material
 * system as parametric surfaces. The local index k:u32 in your position
 * expression addresses positions[k]. UVs are interpolated from vertices.
 * Smooth normals use current area-weighted incident faces. Pass flat:true
 * for folded sheets or individual facets. */
export function meshPatch({positions,triangles,uvs,flat=false}:{
  positions:V3[];triangles:readonly (readonly number[])[];uvs?:readonly (readonly number[])[];flat?:boolean;
}){
  if(positions.length<3||!triangles.length||uvs&&uvs.length!==positions.length)
    throw Error("Each mesh needs at least three vertices, faces and one UV per vertex if supplied");
  return {cells:[1,1] as [number,number],mesh:{triangles,uvs,flat},rest:positions,position:"p"};
}
export interface SurfacePart {
  code?:string;
  patches:Record<string,Patch>;
  /** Deferred bindings. Evaluated inside the video callback. */
  bindings?:()=>Record<string,Buf|Tex>;
}
export interface SurfaceOptions extends Partial<SurfacePart> {
  /** Stable GPU position buffer name. Defaults to "surfaces". */
  id?:string;
  /** WGSL declarations and helper functions available to all patches. */
  code?:string;
  /** Compose actors, props and environment in the same lighting and readback buffer. */
  parts?:SurfacePart[];
}
/** Select one copy of a pad for each required touch. All selected pads
 * and all guard patches must clear the entire held patch during the hold. */
export interface GripOptions {
  during:[number,number];
  cloth:[patch:string,u:number,v:number,copy?:number];
  /** Select a whole patch or an indexed region, e.g. [name,0,hand.pad("thumb")].
   * All declared regions must be distinct. The guard uses the entire patch. */
  pads:[patch:string,copy?:number,region?:((vertex:number)=>boolean)][];
  guard?:string[];
  /** Largest allowed distance from the held point to EACH pad, metres. */
  tolerance?:number;
}
export interface SurfaceShot {
  /** Equirectangular Radiance HDR or LDR panorama. Rotation in degrees. */
  environment?:{path:string;strength?:number;rotation?:number};
  /** Maximum imported texture edge (default 1536) and storage (default 384 MiB). */
  textureSize?:number;
  textureBudgetMiB?:number;
  /** Sampled at every output frame. Pass cameraPath(...).at or your own function. */
  camera:(time:number)=>View;
  up?:V3;
  near?:number;
  /** World direction toward key, center and radius in metres of the moving shadow volume. */
  sun?:V3;
  center?:V3|((time:number)=>V3);
  radius?:number;
  /** Square depth map resolution. */
  mapSize?:number;
  /** Apparent light radius as a fraction of the distance to the light. A
   * wider source gives increasingly soft shadows farther from contact.
   * Omit for the cheaper 3×3 filter. Try .22 for a large studio softbox. */
  softness?:number;
  /** Optional additional grazing light, e.g. {from:[.4,.5,-.7],color:"#d5e9ff",power:1}. */
  rim?:{from:V3;color?:string;power?:number};
  /** Rasterize twice the width and height and resolve back to delivery size.
   * Useful for hero shots with fine fibres. Increases GPU cost. */
  supersample?:1|2;
  /** Approximate entrance pupil diameter in metres for depth of field. The
   * focus plane passes through camera.aim unless focus is given. Try .006. */
  aperture?:number;
  /** Distance along the view axis in metres. */
  focus?:number|((t:number)=>number);
  /** Optional planar reflection at world Y, enabled for patches with mirror>0. */
  mirrorY?:number;
  /** Maximum number of secondary interfaces for optical patches (1–24).
   * No extra geometry passes when the scene has no optical materials. */
  rayDepth?:number;
  background?:string;
  key?:string;
  intensity?:number;
  fill?:number;
  /** Exponential aerial perspective per metre. */
  haze?:number;
  /** Number of contact darkening samples. Default 8. 0 disables the pass. */
  ao?:0|8|16;
  /** Set false when compositing additional HDR passes before tone mapping. */
  finish?:false|Parameters<typeof finishFilm>[1];
}

const scalar=(x:number|string):string=>{
  if(typeof x==="string" && x.trim())return "("+x+")";
  if(!Number.isFinite(x))throw Error("Expected a finite number or WGSL expression");
  return Number(x).toExponential(9);
};
const vec=(v:number[])=>"vec3f("+v.map(scalar).join(",")+")";
const color=(s:string)=>s.startsWith("#")?vec(rgb(s)):"("+s+")";
const normal=(p:number[])=>{
  const l=Math.hypot(...p);
  if(!Number.isFinite(l)|| l<1e-8)throw Error("Expected a nonzero finite direction");
  return p.map(x=>x/l);
};
const cross=(a:number[],b:number[])=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

/** Parametric primitives and contact constraints for surfaces() or raw WGSL.
 * swGrip(p,anchor,hold,normal,falloff,distance,weight) translates the anchor
 * onto hold and flattens the inner patch into the tangent plane between pads.
 * Use material distance for distance. Supply a unit jaw axis for normal.
 * swOutside pushes a point out of a capsule with a chosen skin clearance.
 * These are geometric constraints, independent of the cloth dynamics. */
export const surfaceWGSL=`
fn swSafe(a:vec3f)->vec3f{return a*inverseSqrt(max(dot(a,a),1e-20));}
fn swHash(k:vec2f)->f32{
  var h=fract(k.xyx*vec3f(.1031,.11369,.13787));
  h+=vec3f(dot(h,h.yzx+19.19));
  return fract((h.x+h.y)*h.z);
}
fn swNoise(k:vec2f)->f32{
  let x=floor(k);
  let f=smoothstep(vec2f(0.),vec2f(1.),fract(k));
  return mix(mix(swHash(x),swHash(x+vec2f(1,0)),f.x),mix(swHash(x+vec2f(0,1)),swHash(x+vec2f(1,1)),f.x),f.y);
}
fn swPlane(u:f32,v:f32,c:vec3f,du:vec3f,dv:vec3f)->vec3f{return c+(u-.5)*du+(v-.5)*dv;}
fn swBall(u:f32,v:f32,c:vec3f,r:vec3f)->vec3f{
  let a=TAU*u;let b=PI*v;
  return c+r*vec3f(cos(a)*sin(b),-cos(b),sin(a)*sin(b));
}
fn swRing(u:f32,axis:vec3f)->vec3f{
  let r=swSafe(cross(axis,select(vec3f(0,1,0),vec3f(1,0,0),abs(axis.y)>.97)));
  return r*cos(TAU*u)+cross(axis,r)*sin(TAU*u);
}
fn swRod(u:f32,v:f32,a:vec3f,b:vec3f,r:f32)->vec3f{
  return mix(a,b,v)+r*swRing(u,swSafe(b-a));
}
fn swCapsule(u:f32,v:f32,a:vec3f,b:vec3f,r:f32)->vec3f{
  let axis=swSafe(b-a);
  let k=clamp(2.*(v-.75),0.,.5)+clamp(2.*(v-.25),-.5,0.);
  return mix(a,b,clamp(2.*v-.5,0.,1.))+r*(axis*sin(PI*k)+swRing(u,axis)*cos(PI*k));
}
fn swGrip(p:vec3f,anchor:vec3f,hold:vec3f,normal:vec3f,falloff:f32,distanceUV:f32,weight:f32)->vec3f{
  let d=distanceUV/max(falloff,1e-7);
  let q=p+(hold-anchor)*(1.-smoothstep(.0,1.,d));
  let n=swSafe(normal);
  let planar=q-dot(q-hold,n)*n*(1.-smoothstep(.28,.64,d));
  return mix(p,planar,clamp(weight,0.,1.));
}
fn swOutside(p:vec3f,a:vec3f,b:vec3f,r:f32)->vec3f{
  let ab=b-a;
  let nearest=a+ab*clamp(dot(p-a,ab)/max(dot(ab,ab),1e-18),0.,1.);
  let d=p-nearest;
  let fallback=select(vec3f(1,0,0),swRing(0.,swSafe(ab)),dot(ab,ab)>1e-16);
  return nearest+select(fallback,swSafe(d),dot(d,d)>1e-16)*max(length(d),r);
}
`;

type Layout = Patch & {name:string;start:number;offset:number;index:number;copies:number;vertices:number;quads:number;table:number;attrs:number};

/** Define outside video(). Call render inside. No custom draw pipeline needed.
 * In verification, surface("sleeve",i) retrieves the actual grid i, point(t,name,u,v,i)
 * interpolates the actual triangle at UV. Call intersections(t,"sleeve","hand") to test
 * every copy at the sampled frame, or omit the second name to check a patch against
 * itself. True triangles and positions are shared. No continuous contact guarantee. */
export function surfaces(options:SurfaceOptions) {
  const id=options.id??"surfaces";
  let vertices=0,quads=0;
  const inputs=[...(options.parts??[]),options];
  const patches=inputs.flatMap(source=>Object.entries(source.patches??{}));
  const names=new Set<string>();
  const topology:{x:number[]}[]=[];
  const parts:Layout[]=patches.map(([name,p],index)=>{
    if(names.has(name))throw Error("Duplicate surface patch "+name+". Use distinct names for each part.");
    names.add(name);
    const [nx,ny]=p.cells,copies=p.copies??1;
    if (!name || ![nx,ny,copies].every(k=>Number.isSafeInteger(k)&&k>0) || !p.position?.trim() || !p.color?.trim())
      throw Error("Give patch "+name+" positive integer cells and copies, position and color");
    if ((p.wrapU&&nx<3)||(p.wrapV&&ny<3)) throw Error("Use at least three cells across a wrapped dimension");
    if (p.mirror!==undefined && !(p.mirror>=0&&p.mirror<=1)) throw Error("Mirror must be in [0,1]");
    const part={...p,name,index,start:vertices,offset:quads,copies,vertices:(nx+1)*(ny+1),quads:nx*ny,table:0,attrs:0};
    if(p.mesh) {
      const {triangles,uvs,flat}=p.mesh,n=p.rest?.length??0;
      if(n<3 || !triangles.length || uvs && uvs.length!==n)
        throw Error("Use meshPatch for indexed patch "+name);
      part.vertices=n;part.quads=Math.ceil(triangles.length/2);
      part.table=topology.length;
      const fan=Array.from({length:n},():number[][]=>[]);
      for(const face of triangles){
        if(face.length!==3||face.some(j=>!Number.isSafeInteger(j)||j<0||j>=n))
          throw Error("Expected three valid vertex indices in "+name);
        topology.push({x:[face[0],face[1],face[2],0]});
        if(!flat)for(let k=0;k<3;k++)fan[face[k]].push([face[(k+1)%3],face[(k+2)%3]]);
      }
      if(triangles.length%2)topology.push({x:[0,0,0,0]});
      part.attrs=topology.length;
      for(let j=0;j<n;j++)topology.push({x:[]});
      for(let j=0;j<n;j++){
        const uv=uvs?.[j]??[0,0];
        if(uv.length!==2||!uv.every(Number.isFinite))
          throw Error("Expected finite UV at "+name+" vertex "+j);
        topology[part.attrs+j].x=[uv[0],uv[1],topology.length,fan[j].length];
        for(const [a,b] of fan[j])topology.push({x:[a,b,0,0]});
      }
      if(topology.length>8_388_608)throw Error("Indexed surface exceeds the topology budget. Reduce tessellation or use flat faces.");
    }
    vertices+=part.vertices*copies;quads+=part.quads*copies;
    return part;
  });
  if(!vertices || vertices>8_388_608)throw Error("Use 1 to 8,388,608 surface vertices, including every copy");
  const byName=new Map(parts.map(p=>[p.name,p]));
  function lookup(name:string,copy?:number) {
    const p=byName.get(name);
    if(!p)throw Error("Unknown patch "+name+". Options: "+[...byName.keys()].join(", "));
    if(copy!==undefined&&(!Number.isInteger(copy)||copy<0||copy>=p.copies))throw Error("Copy index outside "+name);
    return p;
  }
  function surface(name:string,copy?:number):GpuSurface {
    const p=lookup(name,copy);
    if(p.mesh) {
      const faces:number[][]=[];
      const n=copy===undefined?p.copies:1;
      for(let i=0;i<n;i++){
        const start=p.start+(copy??i)*p.vertices;
        for(const tri of p.mesh.triangles)faces.push(tri.map(k=>k+start));
      }
      return {buffer:id,field:"p",faces};
    }
    return {buffer:id,field:"p",grids:Array.from({length:copy===undefined?p.copies:1},(_,i)=>({start:p.start+(copy??i)*p.vertices,cells:p.cells}))};
  }
  function row(name:string,u:number,v:number,copy=0) {
    const p=lookup(name,copy),[x,y]=p.cells;
    if(p.mesh)throw Error("Use vertex(t,name,index,copy) to read an indexed vertex");
    if(!(u>=0&&u<=1&&v>=0&&v<=1))throw Error("Use UV fractions from 0 to 1");
    return p.start+copy*p.vertices+Math.round(v*y)*(x+1)+Math.round(u*x);
  }
  function vertex(t:number,name:string,index:number,copy=0):V3 {
    const p=lookup(name,copy);
    if(!Number.isInteger(index)||index<0||index>=p.vertices)throw Error("Vertex index outside "+name);
    watchSurface(id+"."+name+"["+copy+"]",surface(name,copy));
    return gpuAt(t).point(id,"p",p.start+p.vertices*copy+index);
  }
  /** Barycentric sampling on the actual rendered diagonal, even between grid rows. */
  function point(t:number,name:string,u:number,v:number,copy=0):V3 {
    watchSurface(id+"."+name+"["+copy+"]",surface(name,copy));
    const p=lookup(name,copy),[nx,ny]=p.cells;
    if(p.mesh){
      const uv=p.mesh.uvs;
      if(uv)for(const tri of p.mesh.triangles){
        const [a,b,c]=tri.map(i=>uv[i]);
        const x=b[0]-a[0],y=b[1]-a[1],xx=c[0]-a[0],yy=c[1]-a[1],area=x*yy-y*xx;
        if(Math.abs(area)<1e-14)continue;
        const l=((u-a[0])*yy-(v-a[1])*xx)/area,m=((v-a[1])*x-(u-a[0])*y)/area;
        if(Math.min(l,m,1-l-m)<-1e-9)continue;
        const [A,B,C]=gpuAt(t).rows(id,"p",tri.map(i=>i+p.start+copy*p.vertices));
        return [0,1,2].map(k=>(1-l-m)*A[k]+l*B[k]+m*C[k]) as V3;
      }
      throw Error("No containing UV triangle in "+name+". Supply UVs or read vertex(t,name,index,copy).");
    }
    const index=row(name,u,v,copy);
    const gpu=gpuAt(t),x=u*nx,y=v*ny;
    if(Number.isInteger(x)&&Number.isInteger(y))return gpu.point(id,"p",index);
    const i=Math.min(nx-1,Math.floor(x)),j=Math.min(ny-1,Math.floor(y));
    const a=p.start+copy*p.vertices+j*(nx+1)+i,dx=x-i,dy=y-j;
    const [A,B,C]=gpu.rows(id,"p",[a,a+(dx>=dy?1:nx+1),a+nx+2]);
    const interp=(k:number)=>A[k]*(1-Math.max(dx,dy))+B[k]*Math.abs(dx-dy)+C[k]*Math.min(dx,dy);
    return [interp(0),interp(1),interp(2)];
  }
  function grip({during,cloth,pads,guard=[],tolerance=.001}:GripOptions):MotionRule {
    if(!pads.length)throw Error("Provide at least one grip pad");
    const key=(name:string,i:number)=>{const p=lookup(name,i);return p.start+i*p.vertices;};
    const held=key(cloth[0],cloth[3]??0);
    const parts=new Map<number,GpuSurface>();
    function include(name:string,i:number){
      const start=key(name,i);
      if(start===held)throw Error("A grip pad or guard cannot be the held patch");
      parts.set(start,surface(name,i));
    }
    const used=new Map<number,Set<number>|null>();
    const required=pads.map(([name,i=0,region],slot)=>{
      include(name,i);
      const start=key(name,i),mesh=parts.get(start)!;
      const label=name+"["+i+"]";
      if(!region){
        if(used.has(start))throw Error("Repeated grip pad. Specify distinct copy indices or regions.");
        used.set(start,null);
        return {label,mesh};
      }
      if(!mesh.faces)throw Error("Use an indexed mesh for grip regions");
      if(used.get(start)===null)throw Error("A grip pad cannot also be its own region");
      const seen=used.get(start)??new Set<number>();
      used.set(start,seen);
      const faces=mesh.faces.filter((f,k)=>{
        if(!f.every(v=>region(v-start)))return false;
        if(seen.has(k))throw Error("Overlapping grip regions on "+label);
        seen.add(k);return true;
      });
      if(!faces.length)throw Error("Grip region "+slot+" has no complete triangles");
      return {label:label+" region "+slot,mesh:{...mesh,faces}};
    });
    for(const name of guard)for(let i=0;i<lookup(name).copies;i++)include(name,i);
    const other:GpuSurface={buffer:id,field:"p",grids:[...parts.values()].flatMap(x=>x.grids??[]),
      faces:[...parts.values()].flatMap(x=>x.faces??[])};
    const label=id+".grip("+required.map(p=>p.label).concat(guard).join(",")+")";
    return {during,tolerance,unit:"m",hint:"Drive both pads from the same UV anchor. Flatten the held region with swGrip and keep nearby shapes clear.",
      sample:t=>{
        const p=point(t,...cloth),gpu=gpuAt(t);
        watchSurface(label,other);
        let error=-1,detail="";
        for(const pad of required){
          const hit=gpu.nearest(p,pad.mesh);
          if(hit.error>error){
            error=hit.error;
            detail=pad.label+" gap "+(1000*error).toFixed(3)+" mm, nearest point "+hit.point.map(x=>x.toPrecision(5)).join(", ");
          }
        }
        return {error,detail};
      }};
  }
  function intersections(t:number,a:string,b?:string) {
    return gpuAt(t).intersections(surface(a),b===undefined?undefined:surface(b));
  }
  /** Closest gap in metres between the actual triangles and a round guard.
   * Negative inside. error measures only penetration. Use abs(gap) for contact. */
  function clearance(t:number,name:string,guard:Guard,copy?:number) {
    return gpuAt(t).clearance(surface(name,copy),guard);
  }
  const triCode=topology.length?`
    struct SwTopology {x:vec4f}
    var<storage,read> swTopology:array<SwTopology>;
  `:"";
  const shared=surfaceWGSL+"\n"+inputs.map(p=>p.code??"").join("\n")+"\n";
  const rest:V3[]=[];
  const mapping=parts.map(p=>{
    const [x,y]=p.cells,stride=x+1;
    const first=rest.length;
    if(p.rest){
      if(!p.rest.length||p.rest.length%p.vertices!==0 || (p.copies*p.vertices)%p.rest.length!==0)
        throw Error("Rest grid for "+p.name+" must have "+p.vertices+" points per distinct copy");
      for(const point of p.rest){
        if(point.length!==3||!point.every(Number.isFinite))throw Error("Invalid rest XYZ point in "+p.name);
        rest.push(point);
      }
    }
    return `if (j<${p.start+p.vertices*p.copies}u) {
      let localId=j-${p.start}u;
      let i=localId/${p.vertices}u;
      let k=localId%${p.vertices}u;
      ${p.mesh?`let attr=swTopology[${p.attrs}u+k].x;let u=attr.x;let v=attr.y;`:
        `let u=f32(k%${stride}u)/${x}.;let v=f32(k/${stride}u)/${y}.;`}
      ${p.rest?"let p=swRest["+first+"u+localId%"+p.rest.length+"u].p;":""}
      swMesh[j].p=(${p.position});
      return;
    }`;
  }).join("\n");
  let cursor=0;
  const cells=parts.map(p=>{
    const [x,y]=p.cells;
    const first=cursor;
    if(p.rest)cursor+=p.rest.length;
    if(p.mesh)return `if (j<${p.offset+p.quads*p.copies}u) {
      let nCell=j-${p.offset}u;
      let i=nCell/${p.quads}u;
      let k=nCell%${p.quads}u;
      let abc=vec3u(swTopology[${p.table}u+2u*k+h/3u].x.xyz);
      let xy=vec2u(abc[h%3u],${p.attrs}u);
      let ring=vec2u(abc[(h+1u)%3u],abc[(h+2u)%3u]);
      return SwCell(${p.start}u+i*${p.vertices}u,i,${p.index}u,xy,vec2u(0u),ring,${first}u);
    }`;
    return `if (j<${p.offset+p.quads*p.copies}u) {
      let nCell=j-${p.offset}u;
      let i=nCell/${p.quads}u;
      let k=nCell%${p.quads}u;
      let xy=vec2u(k%${x}u,k/${x}u)+delta;
      let q=vec2u(${x}u,${y}u);
      let start=${p.start}u+i*${p.vertices}u;
      let other=vec2u(${p.wrapU?x-1:0}u,${p.wrapV?y-1:0}u);
      return SwCell(start,i,${p.index}u,xy,q,other,${p.rest?first+"u+(i*"+p.vertices+"u)%"+p.rest.length+"u":"4294967295u"});
    }`;
  }).join("\n");
  const paintCode=[...new Set(parts.map(p=>p.paintCode??""))].join("\n");
  const coats=parts.map(p=>`case ${p.index}u: {
      ${p.paintSetup??""}
      return SwCoat(${color(p.color)},${scalar(p.metal??0)},${scalar(p.roughness??.38)},${scalar(p.sheen??0)},${scalar(p.emission??0)},${scalar(p.mirror??0)},${scalar(p.scatter??0)},${p.bump??"vec2f(0.)"},${scalar(p.coat??0)},${scalar(p.anisotropy??0)},${scalar(p.anisotropyAngle??0)},${scalar(p.fiber??0)},${scalar(p.diffusion??0)},${p.mask??"1."},${p.glow??"vec3f(0.)"});
    }`).join("\n");
  const shape=triCode+`
    struct SwPoint {p:vec3f}
    ${rest.length?"var<storage,read> swRest:array<SwPoint>;":""}
    var<storage,read_write> swMesh:array<SwPoint>;
    fn step(j:u32,t:f32) {
      ${mapping}
    }`;
  function render(shot:SurfaceShot,extra:Record<string,Buf|Tex>={}):Tex {
    const bind={...extra};
    for(const part of inputs)for(const [k,v] of Object.entries(part.bindings?.()??{})){
      if(Object.hasOwn(bind,k))throw Error("Duplicate shader binding "+k);
      bind[k]=v;
    }
    const {camera,up=[0,1,0],near=.01,sun=[-.54,.85,.55],center=[0,0,0],radius=3,mapSize=2048,
      mirrorY=0,background="#191d29",key="#ffe1b8",intensity=3.1,fill=1,haze=.012,ao=8,finish={}}=shot;
    if(![radius,near,haze,intensity,fill,mirrorY].every(Number.isFinite)||!(radius>0&&near>0&&haze>=0&&intensity>=0&&fill>=0)
      || !Number.isInteger(mapSize)||mapSize<32||mapSize>8192||![0,8,16].includes(ao))throw Error("Invalid light, map, AO or camera setting");
    const light=normal(sun),r=normal(cross(light,Math.abs(light[1])>.96?[1,0,0]:[0,1,0])),top=cross(r,light);
    const {softness=0,rim,supersample=1,aperture=0,focus}=shot;
    if(![1,2].includes(supersample)||!(Number.isFinite(aperture)&&aperture>=0))throw Error("Use supersample 1 or 2 and a nonnegative aperture");
    if(!(softness>=0&&softness<=1) || rim&&!(Number.isFinite(rim.power??1)&&(rim.power??1)>=0))
      throw Error("Choose softness in [0,1] and nonnegative rim power");
    const mirror=parts.some(p=>p.mirror);
    const panorama=shot.environment;
    const maps:Record<string,Tex>={};
    const sources=new Map<string,string>();
    const pages:{src:string,data:boolean}[]=[];
    let sampler="";
    for(const p of parts)for(const [key,m] of Object.entries(p.paintMaps??{})){
      const spec=JSON.stringify(m);
      if(sources.has(key)&&sources.get(key)!==spec)throw Error("Conflicting paint texture "+key);
      if(!sources.has(key)){
        sampler+=`fn ${key}(uv:vec2f,dx:vec2f,dy:vec2f)->vec4f{
          return sw_mip_image(vec4f(${pages.length}.,1.,0.,0.),uv,dx,dy,16.);
        }\n`;
        pages.push({src:m.path,data:m.data});
      }
      sources.set(key,spec);
    }
    if(pages.length){
      maps.swPages=materialPages(pages.map(m=>({...m,maxSize:shot.textureSize??1536})),id+".maps",shot.textureBudgetMiB??384);
      sampler=PAGE_WGSL.replaceAll("//IMAGES","").replaceAll("SURFACE_IMAGES","swPages")+sampler;
    }
    if(panorama){
      maps.swPanorama=picture(panorama.path);
      // Cosine-weighted integration in direction space. Filtering the
      // environment once avoids isolated sharp sun samples on rough skin.
      maps.swSkyFilter=image(`var src:texture_2d<f32>;
        fn image(uv:vec2f)->vec4f{
          let az=(uv.x-.5)*TAU;let el=fract(uv.y*2.)*PI;
          let n=vec3f(cos(az)*sin(el),cos(el),sin(az)*sin(el));
          let x=vec3f(-sin(az),0.,cos(az));let y=cross(n,x);
          let radius=select(.175,1.,uv.y>.5);
          var sum=vec3f(0.);
          for(var i=0;i<128;i++){
            let a=2.399963*f32(i);
            let r=radius*sqrt((f32(i)+.5)/128.);
            let d=(x*cos(a)+y*sin(a))*r+sqrt(1.-r*r)*n;
            let coord=vec2f(atan2(d.z,d.x)/TAU+.5,acos(clamp(d.y,-1.,1.))/PI);
            sum+=min(sample(src,coord).rgb,vec3f(6.));
          }
          return vec4f(sum/128.,1.);
        }`,{size:[144,144],bind:{src:maps.swPanorama}});
    }
    if(Object.keys(maps).length+(mirror?2:1)+Object.values(bind).filter(x=>x.kind!=="buffer").length>16)
      throw Error("More than 16 sampled textures in a draw. Use maps:'color' on secondary models, share materials or omit unused maps");
    const diffusion=parts.some(p=>p.diffusion);
    for(const p of parts)if(typeof p.diffusion==="number"&&(!Number.isFinite(p.diffusion)||p.diffusion<0))
      throw Error("Use a nonnegative diffusion radius in metres for "+p.name);
    const {size,fps,duration}=videoInfo();
    const frames=Math.max(1,Math.round(fps*duration));
    const lensRows=Array.from({length:frames},(_,i)=>{
      const t=i/fps,v=camera(t),aim=typeof center==="function"?center(t):center;
      project(v,aim,size,up);
      const distance=typeof focus==="function"?focus(t):focus??Math.hypot(...v.eye.map((x,k)=>x-v.aim[k]));
      if(!(Number.isFinite(distance)&&distance>0))throw Error("Expected positive focus distance at "+t+"s");
      return {eye:v.eye,aim:v.aim,settings:[1/Math.tan(v.fov*Math.PI/360),(v.roll??0)*Math.PI/180,distance],sunCenter:aim};
    });
    const swLens=buffer(frames,{id:id+".lens",data:lensRows});
    const swMesh=buffer(vertices,{id});
    const swRest=rest.length?buffer(rest.length,{id:id+".rest",data:rest.map(p=>({p}))}):undefined;
    const indices:Record<string,Buf>=topology.length?{swTopology:buffer(topology.length,{id:id+".index",data:topology})}:{};
    derive(()=>compute(shared+shape,{bind:{...bind,...indices,swMesh,...(swRest?{swRest}:{})},count:vertices}));
    const lookup=triCode+`
      struct SwPoint {p:vec3f}
      var<storage,read> swMesh:array<SwPoint>;
      struct SwLens {eye:vec3f,aim:vec3f,settings:vec3f,sunCenter:vec3f}
      var<storage,read> swLens:array<SwLens>;
      struct SwCell {start:u32,copy:u32,mat:u32,xy:vec2u,q:vec2u,other:vec2u,rest:u32}
      fn swCell(j:u32,h:u32)->SwCell{
        let delta=vec2u(select(0u,1u,h==1u||h==2u||h==4u),select(0u,1u,h==2u||h>=4u));
        ${cells}
        return SwCell();
      }
      fn swAt(c:SwCell,xy:vec2u)->vec3f{return swMesh[c.start+select(xy.y*(c.q.x+1u),0u,c.q.y==0u)+xy.x].p;}
      fn swFrame(t:f32)->SwLens{return swLens[min(u32(t*${scalar(fps)}+.5),${frames-1}u)];}
      fn swSun(w:vec3f,ctr:vec3f)->vec4f{
        let d=(w-ctr)/${scalar(radius)};
        return vec4f(dot(d,${vec(r)}),dot(d,${vec(top)}),.5-dot(d,${vec(light)})*.125,1.);
      }
    `;
    const rays=parts.some(p=>p.optical)?surfaceRays(parts,lookup,id,shot.rayDepth??8,{swMesh,swLens,...indices}):undefined;
    const shadow=draw(lookup+`
      struct SwShadow { @builtin(position) pos:vec4f }
      fn vertex(j:u32,h:u32,t:f32)->SwShadow{
        let c=swCell(j,h);
        ${rays?.noShadow?"if("+rays.noShadow+"){return SwShadow(vec4f(2.,2.,2.,1.));}":""}
        return SwShadow(swSun(swAt(c,c.xy),swFrame(t).sunCenter));
      }
      fn fragment(v:SwShadow)->vec4f{return vec4f(1.);}
    `,{id:id+".shadow",vertices:6,instances:quads,depth:true,color:false,size:[mapSize,mapSize],bind:{swMesh,swLens,...indices}});

    function pass(reflecting:boolean, reflection?:Tex) {
      const skip=parts.filter(p=>p.mirror).map(p=>"c.mat=="+p.index+"u").join("||");
      const shotCode=`
        var swShadows:texture_depth_2d;
        ${swRest?"var<storage,read> swRest:array<SwPoint>;":""}
        ${reflection?"var swReflection:texture_2d<f32>;":""}
        struct SwV {
          @builtin(position) pos:vec4f,
          @location(0) world:vec3f, @location(1) normal:vec3f,
          @location(2) uv:vec2f, @location(3) @interpolate(flat) part:vec2u,
          @location(4) weft:vec3f, @location(5) rest:vec3f
        }
        fn swSurfaceAt(c:SwCell)->SwV{
          let w=swAt(c,c.xy);
          var normal=vec3f(0.);
          var tangent=vec3f(0.);
          var uv=vec2f(0.);
          var orig=w;
          ${topology.length?`if(c.q.y==0u){
            let q=swTopology[c.xy.y+c.xy.x].x;
            uv=q.xy;
            orig=swRest[c.rest+c.xy.x].p;
            if(q.w<.5){
              normal=swSafe(cross(swMesh[c.start+c.other.x].p-w,swMesh[c.start+c.other.y].p-w));
            }else{
              var area=vec3f(0.);
              for(var m=0u;m<u32(q.w);m++){
                let edge=vec2u(swTopology[u32(q.z)+m].x.xy);
                area+=cross(swMesh[c.start+edge.x].p-w,swMesh[c.start+edge.y].p-w);
              }
              normal=swSafe(area);
            }
          }else`:""}{
          let prev=select(c.xy-vec2u(1u),c.other,c.xy==vec2u(0u));
          let next=select(c.xy+vec2u(1u),c.q-c.other,c.xy==c.q);
          let du=swAt(c,vec2u(next.x,c.xy.y))-swAt(c,vec2u(prev.x,c.xy.y));
          let dv=swAt(c,vec2u(c.xy.x,next.y))-swAt(c,vec2u(c.xy.x,prev.y));
          normal=swSafe(cross(du,dv));tangent=swSafe(du);uv=vec2f(c.xy)/vec2f(c.q);
          ${swRest?"if(c.rest!=4294967295u){orig=swRest[c.rest+c.xy.y*(c.q.x+1u)+c.xy.x].p;}":""}
          }
          return SwV(vec4f(0.),w,normal,uv,vec2u(c.mat,c.copy),tangent,orig);
        }
        fn vertex(j:u32,h:u32,t:f32)->SwV{
          let c=swCell(j,h);
          var surface=swSurfaceAt(c);
          let w=surface.world;
          let lens=swFrame(t);
          let f=swSafe(lens.aim-lens.eye);
          let x=swSafe(cross(f,${vec(up)}));
          let right=x*cos(lens.settings.y)+cross(x,f)*sin(lens.settings.y);
          let up=cross(right,f);
          let point=${reflecting?"vec3f(w.x,2.*"+scalar(mirrorY)+"-w.y,w.z)":"w"};
          let v=point-lens.eye;
          let z=dot(v,f);
          let screen=vec2f(dot(v,right)*${scalar(size[1]/size[0])},dot(v,up))*lens.settings.x;
          var clip=vec4f(screen,z-${scalar(near)},z);
          ${reflecting?"if("+skip+"){clip=vec4f(2.,2.,2.,1.);}":""}
          surface.pos=clip;return surface;
        }
        struct SwCoat {base:vec3f,metal:f32,rough:f32,sheen:f32,emit:f32,mirror:f32,scatter:f32,bump:vec2f,coat:f32,direction:f32,angle:f32,fiber:f32,diffusion:f32,mask:f32,glow:vec3f}
        ${Object.keys(maps).map(k=>"var "+k+":texture_2d<f32>;").join("\n")}
        ${sampler}
        ${paintCode}
        fn swPaint(k:u32,i:u32,u:f32,v:f32,w:vec3f,n:vec3f,t:f32,p:vec3f,px:vec3f,py:vec3f,
          uvx:vec2f,uvy:vec2f,wx:vec3f,wy:vec3f,weft:vec3f,viewDir:vec3f)->SwCoat{
          switch k {
            ${coats}
            default:{return SwCoat();}
          }
        }
        fn swVisibility(w:vec3f,n:vec3f,l:vec3f,ctr:vec3f)->f32{
          let res=f32(textureDimensions(swShadows).x);
          let texelSize=${scalar(2*radius)}/res;
          let p=swSun(w+texelSize*(n*sign(dot(n,l))*1.55+l*.6),ctr);
          let uv=p.xy*vec2f(.5,-.5)+.5;
          if(any(uv<vec2f(0.))||any(uv>vec2f(1.))||p.z<0.||p.z>1.){return 1.;}
          var visibility=0.;
          ${softness?`
          let slope=.25*vec2f(dot(n,${vec(r)}),-dot(n,${vec(top)}))/max(.32,dot(l,n));
          var total=0.;var weight=0.;
          let angle=TAU*swHash(floor(uv*res));
          for(var k=0;k<12;k++){
            let a=2.399963*f32(k)+angle;
            let off=${scalar(.086*softness)}*vec2f(cos(a),sin(a))*sqrt((.25+f32(k))/12.);
            let blocker=textureLoad(swShadows,clamp(vec2i((uv+off)*res),vec2i(0),vec2i(i32(res)-1)),0);
            let dz=p.z+clamp(dot(off,slope),-.0015,.0015)-blocker;
            if(dz>.25/res){total+=max(0.,p.z-blocker);weight+=1.;}
          }
          let diameter=clamp(total/max(weight,1.)*${scalar(4*softness)},1.34/res,.046);
          for(var k=0;k<24;k++){
            let a=2.399963*f32(k)+angle;
            let off=diameter*vec2f(cos(a),sin(a))*sqrt((.36+f32(k))/24.);
            visibility+=textureSampleCompareLevel(swShadows,shadow_sampler,uv+off,p.z+dot(off,slope)-.14/res);
          }
          return mix(visibility/24.,1.,smoothstep(.90,1.,max(abs(p.x),abs(p.y))));
          `:`
          for(var a=-1;a<=1;a++){
            for(var b=-1;b<=1;b++){
              visibility+=textureSampleCompareLevel(swShadows,shadow_sampler,uv+vec2f(f32(a),f32(b))*1.32/res,p.z-.11/res);
            }
          }
          return mix(visibility/9.,1.,smoothstep(.90,1.,max(abs(p.x),abs(p.y))));
          `}
        }
        fn swStrip(r:vec3f,d:vec3f,axis:vec3f,width:f32,rough:f32)->f32 {
          let z=dot(r,d);
          let x=dot(r,axis);
          return smoothstep(.4,.91,z)*exp(-x*x/(width*width+rough*rough*.24))/(1.+rough*4.);
        }
        ${panorama?`
        fn swRoom(dir:vec3f,rough:f32)->vec3f{
          let r=swSafe(dir);
          let uv=vec2f(fract(atan2(r.z,r.x)/TAU+.5+${scalar((panorama.rotation??0)/360)}),acos(clamp(r.y,-1.,1.))/PI);
          let q=vec2f(uv.x,clamp(uv.y*.5,.004,.496));
          let gloss=sample(swSkyFilter,q).rgb;
          let diffuse=sample(swSkyFilter,q+vec2f(0.,.5)).rgb;
          let direct=min(sample(swPanorama,uv).rgb,vec3f(24.));
          return mix(mix(direct,gloss,smoothstep(.03,.37,rough)),diffuse,smoothstep(.3,.98,rough))*${scalar(panorama.strength??1)};
        }
        `:`fn swRoom(r:vec3f,rough:f32)->vec3f{
          let env=mix(vec3f(.044,.034,.032),vec3f(.24,.31,.45),smoothstep(-.45,.87,r.y));
          let a=swStrip(r,normalize(vec3f(-.85,.38,.35)),normalize(vec3f(.35,0.,.85)),.105,rough);
          let b=swStrip(r,normalize(vec3f(.88,.28,-.37)),normalize(vec3f(.37,0.,.88)),.055,rough);
          let c=swStrip(r,normalize(vec3f(.1,.95,.2)),normalize(vec3f(0.,.2,-.95)),.22,rough);
          return env+vec3f(3.8,2.97,2.2)*a+vec3f(1.76,2.64,3.8)*b+vec3f(2.2,2.3,2.45)*c;
        }`}
        struct SwPigment {radiance:vec3f,n:vec3f,base:vec3f,rough:f32,mirror:f32,diffusion:f32,mask:f32}
        fn swShade(pin:SwV,t:f32,V:vec3f,wx:vec3f,wy:vec3f,px:vec3f,py:vec3f,uvx:vec2f,uvy:vec2f)->SwPigment{
          let w=pin.world;
          let lens=swFrame(t);
          let N=swSafe(pin.normal);
          let normal=select(-N,N,dot(N,V)>=0.);
          // A triangle's next edge changes across every face. Recover the
          // continuous material direction instead, also for skinned meshes.
          let det=uvx.x*uvy.y-uvx.y*uvy.x;
          let uvT=(wx*uvy.y-wy*uvx.y)*sign(det);
          let aligned=cross(normal,select(vec3f(0,1,0),vec3f(0,0,1),abs(normal.y)>.985));
          let raw=select(select(aligned,swSafe(uvT),abs(det)>1e-14),pin.weft,dot(pin.weft,pin.weft)>.0001);
          let weft=swSafe(raw-normal*dot(normal,raw));
          let coat=swPaint(pin.part.x,pin.part.y,pin.uv.x,pin.uv.y,w,normal,t,pin.rest,px,py,uvx,uvy,wx,wy,weft,V);
          let n=swSafe(normal+weft*coat.bump.x+cross(normal,weft)*coat.bump.y);
          let base=max(coat.base,vec3f(0.));
          let metal=clamp(coat.metal,0.,1.);
          let rough=clamp(coat.rough,.085,1.);
          let alpha=rough*rough;let a2=alpha*alpha;
          let L=${vec(light)};
          let H=swSafe(L+V);
          let nv=clamp(dot(n,V),.002,1.);
          let nl=max(0.,dot(n,L));
          let nh=clamp(dot(n,H),0.,1.);
          let f0=mix(vec3f(.04),base,metal);
          let fresnel=f0+(1.-f0)*pow(1.-max(0.,min(1.,dot(H,V))),5.);
          let axisY=swSafe(cross(n,weft));
          let brush=cross(axisY,n)*cos(coat.angle)+axisY*sin(coat.angle);
          let across=cross(n,brush);
          let stretch=exp2(clamp(coat.direction,-1.,1.)*1.65);
          let along=dot(H,brush)/stretch;
          let perp=dot(H,across)*stretch;
          let d=select(nh*nh*(a2-1.)+1.,along*along+perp*perp+a2*nh*nh,abs(coat.direction)>.0001);
          let D=a2/(PI*d*d+.0000001);
          let k=(rough+1.)*(rough+1.)*.125;
          let spec=D*fresnel/(4.*(nv*(1.-k)+k)*(nl*(1.-k)+k));
          let shade=swVisibility(w,n,L,lens.sunCenter);
          let key=${color(key)}*${scalar(intensity)};
          let diff=(1.-metal)*base;
          let env=swRoom(reflect(-V,n),rough);
          let edge=pow(1.-nv,4.);
          let sky=${panorama?"swRoom(n,1.)":"mix(vec3f(.115,.089,.068),vec3f(.32,.391,.53),n.y*.5+.5)"};
          let bounce=diff*sky+env*mix(f0,max(vec3f(1.-rough),f0),edge);
          let wrap=clamp(coat.scatter,0.,1.);
          let soft=max(vec3f(0.),(dot(n,L)+wrap*vec3f(.46,.22,.12))/(1.+wrap*vec3f(.46,.22,.12)));
          var radiance=(diff*(1.-fresnel)/PI*soft+min(spec,vec3f(8.))*nl)*key*shade;
          radiance+=wrap*sqrt(base)*vec3f(.14,.039,.023)*pow(max(0.,-dot(L,V)),3.)*(1.-nl)*key;
          let fiber=clamp(coat.fiber,0.,1.)*(1.-smoothstep(.09,.65,metal));
          if(fiber>0.) {
            // A bundle of parallel filaments reflects on a cone about its
            // own axis. Its broad colored band slides across the folds while
            // smaller lights catch individual cross yarns. Keep metal thread
            // and varnished trim on the conductor / clear coat path.
            let width=.095+.39*rough*rough;
            let balance=.5+.43*clamp(coat.direction,-1.,1.);
            let h1=dot(brush,H)/width;
            let h2=dot(across,H)/width;
            let lobe=mix(exp(-h1*h1),exp(-h2*h2),balance);
            let tint=mix(sqrt(base),vec3f(.69,.725,.75),.075+.1*edge);
            let sil=pow(1.-nv,2.6);
            let weave=mix(1.-abs(dot(brush,V)),1.-abs(dot(across,V)),balance);
            let fuzz=clamp(coat.sheen,0.,1.);
            let lift=(.03+.34*fuzz)*(.15+.85*weave)*sil;
            let grazing=.26+.74*pow(1.-clamp(dot(H,V),0.,1.),2.);
            let flash=(.068+.43*fuzz)*(.32+.68*nh)*lobe*grazing;
            let diffuse=diff*(.87-.18*fuzz)*(soft+.12*wrap*(1.-nl))/PI;
            let lit=(diffuse+tint*flash*sqrt(nl))*key*shade;
            let backlight=clamp(-dot(n,L),0.,1.);
            let bled=backlight*key*shade*diff*(.12+.58*wrap);
            let room=(diff*sky*.88+tint*lift*(sky*.74+vec3f(.27)))*${scalar(fill)};
            radiance=mix(radiance,lit+room+bled+base*coat.emit,fiber);
          }
          let glaze=clamp(coat.coat,0.,1.)*(.038+.962*edge);
          radiance+=glaze*(swRoom(reflect(-V,n),.09)+key*shade*pow(nh,320.)*6.);
          radiance+=(1.-fiber)*(bounce*${scalar(fill)}+base*coat.emit);
          ${rim?`
          let back=${vec(normal(rim.from))};
          let edgeColor=${color(rim.color??"#ffeadb")}*${scalar(rim.power??1)};
          let stroke=pow(max(0.,dot(n,back)),1.35)*(.15+.85*pow(1.-nv,1.8));
          radiance+=edgeColor*stroke*(sqrt(base)+f0+vec3f(.03));
          `:""}
          let silk=exp(-25.*pow(abs(dot(brush,H)),2.))*(.2+sqrt(1.-nv));
          radiance+=(1.-fiber)*coat.sheen*sqrt(base)*(.46*edge+silk*(.19+.35*shade*nl))*key;
          return SwPigment(radiance+coat.glow,n,base,rough,coat.mirror,coat.diffusion,coat.mask);
        }
        ${rays?.code??""}
        fn fragment(pin:SwV,t:f32)->vec4f{
          let w=pin.world;
          let wx=dpdx(w);let wy=dpdy(w);
          let px=dpdx(pin.rest);let py=dpdy(pin.rest);
          let uvx=dpdx(pin.uv);let uvy=dpdy(pin.uv);
          ${reflecting?"if(w.y<"+scalar(mirrorY)+"-.0001){discard;}":""}
          let lens=swFrame(t);
          let eye=${reflecting?"vec3f(lens.eye.x,2.*"+scalar(mirrorY)+"-lens.eye.y,lens.eye.z)":"lens.eye"};
          let V=swSafe(eye-w);
          let coat=swShade(pin,t,V,wx,wy,px,py,uvx,uvy);
          ${parts.some(p=>p.mask)?"if(coat.mask<0.){discard;}":""}
          let edge=pow(1.-clamp(dot(coat.n,V),.002,1.),4.);
          var radiance=${rays?"swTransport(V,pin,coat,t,min(length(wx),length(wy)))":"coat.radiance"};
          ${reflection?`if(coat.mirror>0.){
            let st=pin.pos.xy/sw.physical;
            let sampleR=sample(swReflection,st);
            radiance=mix(radiance,sampleR.rgb,coat.mirror*(.54+.46*edge));
          }`:""}
          let air=1.-exp(-length(w-eye)*${scalar(haze)});
          return vec4f(mix(radiance,${color(background)},air),${diffusion&&!reflecting?"clamp(coat.diffusion,0.,100.)":"1."});
        }
      `;
      return draw(shared+lookup+shotCode,{
        id:id+(reflecting?".reflection":".beauty"),vertices:6,instances:quads,depth:true,blend:"opaque",
        scale:reflecting?.65:supersample,clear:[...rgb(background),diffusion&&!reflecting?0:1] as [number,number,number,number],
        bind:{...bind,...indices,...maps,swMesh,swLens,swShadows:depthOf(shadow),...rays?.bind,...(swRest?{swRest}:{}),...(reflection?{swReflection:reflection}:{})}
      });
    }
    const plate=pass(false,mirror?pass(true):undefined);
    // The temporary alpha channel stores a world-space radius. Read only
    // neighboring samples from the scattering mask, reject depth jumps,
    // and restore opaque alpha even when the caller disables film finish.
    const lit=diffusion?image(`
      var col:texture_2d<f32>;
      var depthTex:texture_depth_2d;
      struct SwLens {eye:vec3f,aim:vec3f,settings:vec3f,sunCenter:vec3f}
      var<storage,read> swLens:array<SwLens>;
      fn viewZ(p:vec2i)->f32{
        return ${scalar(near)}/max(1.-textureLoad(depthTex,p,0),1e-7);
      }
      fn image(uv:vec2f,t:f32)->vec4f{
        let pixel=vec2i(uv*sw.physical);
        let middle=textureLoad(col,pixel,0);
        let radius=middle.a;
        if(radius<=0.){return vec4f(middle.rgb,1.);}
        let z=viewZ(pixel);
        let lens=swLens[min(u32(t*${scalar(fps)}+.5),${frames-1}u)].settings.x;
        let size=min(22.,.5*sw.physical.y*radius*lens/z);
        if(size<.51){return vec4f(middle.rgb,1.);}
        var weight=vec3f(1.);
        var sum=middle.rgb;
        let high=vec2i(textureDimensions(col))-1;
        for(var j=0;j<10;j++){
          let a=2.39996*f32(j);
          let r=(f32(j)+.75)/10.;
          let uvStep=vec2i(round(vec2f(cos(a),sin(a))*r*size));
          if(all(uvStep==vec2i(0))){continue;}
          for(var side=-1;side<=1;side+=2){
            let p=clamp(pixel+side*uvStep,vec2i(0),high);
            let sampleColor=textureLoad(col,p,0);
            if(sampleColor.a<=0.){continue;}
            let d=abs(viewZ(p)-z)/min(radius,sampleColor.a);
            let w=exp(-vec3f(2.9,8.8,13.7)*(r*r+.36*d*d));
            sum+=sampleColor.rgb*w;weight+=w;
          }
        }
        return vec4f(mix(middle.rgb,sum/weight,.68),1.);
      }`,{id:id+".diffusion",scale:supersample,bind:{col:plate,depthTex:depthOf(plate),swLens}}):plate;
    const contact=ao?image(`
      var col:texture_2d<f32>;
      var depthTex:texture_depth_2d;
      fn swDistance(pixel:vec2i)->f32{
        let z=textureLoad(depthTex,clamp(pixel,vec2i(0),vec2i(textureDimensions(depthTex))-1),0);
        return ${scalar(near)}/max(1.-z,1e-7);
      }
      fn image(uv:vec2f)->vec4f{
        let px=vec2i(uv*sw.physical);
        let z=swDistance(px);
        let center=textureLoad(col,px,0);
        var occ=0.;
        for(var s=0;s<${ao};s++){
          let a=2.39996*f32(s);
          let radius=(.0025+.014*(f32(s)+.5)/${ao}.)*sw.physical.y;
          let xy=vec2i(round(vec2f(cos(a),sin(a))*radius));
          let dz=vec2f(z-swDistance(px+xy),z-swDistance(px-xy))/z;
          // Opposite slopes cancel on an unobstructed plane.
          let response=clamp(dz/(radius/sw.physical.y+.0001),vec2f(-1.),vec2f(1.))*(1.-smoothstep(vec2f(.02),vec2f(.09),abs(dz)));
          occ+=max(0.,response.x+response.y-.1);
        }
        return vec4f(center.rgb*max(.52,1.-.6*occ/${ao}.),1.);
      }`,{id:id+".contact",scale:supersample,bind:{col:lit,depthTex:depthOf(plate)}}):lit;
    const resolved=aperture?image(`
      var source:texture_2d<f32>;
      var depthTex:texture_depth_2d;
      struct SwLens {eye:vec3f,aim:vec3f,settings:vec3f,sunCenter:vec3f}
      var<storage,read> swLens:array<SwLens>;
      fn swCoC(st:vec2f,lens:vec3f)->f32{
        let dims=vec2i(textureDimensions(depthTex));
        let z=textureLoad(depthTex,clamp(vec2i(st*vec2f(dims)),vec2i(0),dims-1),0);
        return clamp((1./lens.z-(1.-z)/${scalar(near)})*lens.x*${scalar(aperture*.25)}*sw.physical.y,-18.,18.);
      }
      fn image(uv:vec2f,t:f32)->vec4f{
        let lens=swLens[min(u32(t*${scalar(fps)}+.5),${frames-1}u)].settings;
        let z=swCoC(uv,lens);
        let c=sample(source,uv);
        if(abs(z)<.65){return c;}
        var sum=c.rgb;var weight=1.;
        let off=hash21(floor(uv*sw.physical))*6.28318;
        for(var k=0;k<28;k++){
          let a=off+2.399963*f32(k);
          let radius=abs(z)*sqrt((.78+f32(k))/28.);
          let st=clamp(uv+vec2f(cos(a),sin(a))*radius/sw.physical,vec2f(0.),vec2f(1.));
          let zz=swCoC(st,lens);
          let w=1.-smoothstep(abs(zz)-.61,abs(zz)+.55,radius);
          let cover=select(w,1.,zz>z&&z<0.);
          sum+=sample(source,st).rgb*cover;
          weight+=cover;
        }
        return vec4f(sum/weight,1.);
      }`,{id:id+".focus",bind:{source:contact,depthTex:depthOf(plate),swLens}}):
      supersample===1?contact:image("var source:texture_2d<f32>; fn image(uv:vec2f)->vec4f{return sample(source,uv);}",
        {id:id+".resolve",bind:{source:contact}});
    return finish===false?resolved:finishFilm(resolved,finish);
  }
  return {render,surface,point,row,vertex,intersections,clearance,grip,vertices,quads,id};
}
