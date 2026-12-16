/** Shape an editable mesh by sections and brush strokes. Metres, +Y up,
 * +Z front. Use the resulting topology in a rig, a solid or a scene. */
import {customMesh, type Mesh} from "scenewright/stage";
import {solidMesh, type Solid} from "scenewright/solid";
type V=[number,number,number];
type UV=[number,number];

const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const scale=(p:V,s:number):V=>[p[0]*s,p[1]*s,p[2]*s];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=(a:V)=>Math.sqrt(dot(a,a));
const unit=(a:V):V=>scale(a,1/Math.max(length(a),1e-18));
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const point=(m:Mesh,i:number):V=>[m.vertices[8*i],m.vertices[8*i+1],m.vertices[8*i+2]];
function finite(v:V){if(v.length!==3 || !v.every(Number.isFinite))throw Error("Expected finite XYZ coordinates");return v;}
function meshData(m:Mesh) {
  const positions:V[]=[],uvs:UV[]=[];
  for(let j=0;j<m.vertices.length;j+=8){
    positions.push([m.vertices[j],m.vertices[j+1],m.vertices[j+2]]);
    uvs.push([m.vertices[j+3],m.vertices[j+7]]);
  }
  return {positions,uvs,indices:m.indices.slice()};
}

/** A horizontal cross section, in metres. Use a roundness of 2 for an ellipse,
 * above 2 for a squarer section. Omit back for front/back symmetry. Offsets
 * shift the section center. Twist about the vertical axis is in degrees. */
export type Section=[y:number,halfWidth:number,front:number,back?:number,x?:number,z?:number,roundness?:number,twist?:number];
/** Local sculpture in rest coordinates. Apply from a point or a polyline.
 * radius may be an XYZ ellipsoid. A positive push inflates along the current
 * normal. A negative push carves. pull translates by a vector, pinch gathers
 * toward the stroke, polish relaxes the local topology. Apply each stroke once
 * regardless of path sampling density. Mirror reflects both path and pull. */
export interface Stroke {
  at:V|V[];
  radius:number|V;
  push?:number;
  pull?:V;
  pinch?:number;
  polish?:number;
  mirror?:boolean;
  /** Restrict to outward normals within a hemisphere. */
  facing?:V;
}

export interface Sculpture {
  /** Provide a base or ordered sections, never both. */
  base?:Mesh|Solid;
  sections?:Section[];
  /** Samples around a section. Default 64. */
  sides?:number;
  /** Rings between each adjacent section pair. Default 6. */
  steps?:number;
  /** For implicit solids, use a cell smaller than half the thinnest part. */
  cell?:number;
  strokes?:Stroke[];
  /** Local relief in metres along the normal, anchored in the original UV. */
  detail?:(point:V,u:number,v:number,normal:V)=>number;
}

function sampleCurve(x:number[],y:number[]) {
  const h=x.slice(1).map((t,i)=>t-x[i]);
  const slope=h.map((d,i)=>(y[i+1]-y[i])/d);
  const m=x.map((_,i)=>{
    if(!i)return slope[0];
    if(i===x.length-1)return slope[i-1];
    const a=slope[i-1], b=slope[i], l=h[i-1],r=h[i];
    return a*b<=0?0:3*(l+r)/((2*r+l)/a+(r+2*l)/b);
  });
  return (k:number,u:number)=>y[k]+u*u*(3-2*u)*(y[k+1]-y[k])+u*(1-u)*h[k]*((1-u)*m[k]-u*m[k+1]);
}

function sectionsMesh(sections:Section[], sides:number,steps:number) {
  if(!Number.isSafeInteger(sides)||!Number.isSafeInteger(steps)||sides<4||steps<1||sections.length<2||sides*steps*(sections.length-1)>1_000_000)
    throw Error("Use at least two sections, four sides, one step and up to a million vertices");
  const y=sections.map(s=>s[0]);
  const values=sections.map(([h,r,f,b=f,x=0,z=0,n=2,t=0],i)=>{
    if(![h,r,f,b,x,z,n,t].every(Number.isFinite)||(i&&y[i-1]>=h)||n<1||n>16
       || Math.min(r,f,b)<0 || (Math.min(r,f,b)===0 && !((i===0||i===sections.length-1)&&r+f+b===0)))
      throw Error("Section "+i+" needs increasing height, positive radii (all zero at a pole) and roundness 1–16");
    return [r,f,b,x,z,n,t];
  });
  const curves=values[0].map((_,j)=>sampleCurve(y,values.map(row=>row[j])));
  if(!values.some(row=>row[0]>0))throw Error("Add a finite ring between poles");
  const positions:V[]=[], indices:number[]=[],uvs:UV[]=[];
  const rows:number[][]=[];
  const rings=steps*(sections.length-1);
  const sp=(x:number,e:number)=>Math.sign(x)*Math.pow(Math.abs(x)<1e-12?0:Math.abs(x),e);
  for(let j=0;j<=rings;j++){
    const k=Math.min(Math.floor(j/steps),sections.length-2),a=(j-k*steps)/steps;
    const yy=y[k]+(y[k+1]-y[k])*a;
    const [r,f,b,cx,cz,n,deg]=curves.map(fn=>fn(k,a));
    const tw=deg*Math.PI/180;
    const row:number[]=[];
    for(let i=0;i<(r===0?1:sides);i++) {
      const angle=2*Math.PI*(i/sides-.5);
      const x=r*sp(Math.sin(angle),2/n),z=(Math.cos(angle)>0?f:b)*sp(Math.cos(angle),2/n);
      row.push(positions.length);positions.push([cx+x*Math.cos(tw)+z*Math.sin(tw),yy,cz+z*Math.cos(tw)-x*Math.sin(tw)]);
      uvs.push([r===0?.5:i/sides,(yy-y[0])/(y[y.length-1]-y[0])]);
    }
    rows.push(row);
    if(j>0){
      const prev=rows[j-1];
      for(let i=0;i<sides;i++) {
        const l=(i+1)%sides;
        if(prev.length===1&&row.length===1)throw Error("Add a finite ring between poles");
        if(prev.length>1)indices.push(prev[i],prev[l],row[l%row.length]);
        if(row.length>1)indices.push(prev[i%prev.length],row[l],row[i]);
      }
    }
  }
  for(const j of [0,rings]) {
    const rim=rows[j];
    if(rim.length===1)continue;
    const k=j===0?0:y.length-1;
    const c=positions.length;
    positions.push([values[k][3],y[k],values[k][4]]);
    uvs.push([.5,j/rings]);
    for(let i=0;i<sides;i++){
      const a=rim[i],b=rim[(i+1)%sides];
      if(j===0)indices.push(c,b,a);else indices.push(c,a,b);
    }
  }
  return customMesh({positions,indices,uvs});
}

function brushes(mesh:Mesh, strokes:Stroke[], detail?:Sculpture["detail"]) {
  if(!strokes.length&&!detail)return mesh;
  const {positions,indices,uvs}=meshData(mesh);
  const neighbors=positions.map(()=>new Set<number>());
  for(let i=0;i<indices.length;i+=3)for(let j=0;j<3;j++) {
    const a=indices[i+j],b=indices[i+(j+1)%3];
    neighbors[a].add(b);neighbors[b].add(a);
  }
  function local(i:number) {
    const p=positions[i],vertex=mesh.vertices;
    return {p,n:[vertex[8*i+4],vertex[8*i+5],vertex[8*i+6]] as V};
  }
  for(const stroke of strokes) {
    const {push=0,pull=[0,0,0],pinch=0,polish=0,mirror=false,facing}=stroke;
    const rad:V=typeof stroke.radius==="number"?[stroke.radius,stroke.radius,stroke.radius]:stroke.radius;
    if(![push,pinch,polish].every(Number.isFinite)||Math.min(...finite(rad))<=0||Math.abs(pinch)>1||!(polish>=0&&polish<=1)||facing&&length(finite(facing))===0)
      throw Error("Use positive radius, pinch within [-1,1], polish within [0,1] and nonzero facing");
    finite(pull);
    const path:V[]=typeof stroke.at[0]==="number"?[stroke.at as V]:stroke.at as V[];
    if(!path.length)throw Error("Brush needs an anchor or a path");
    const norm=(v:V):V=>[v[0]/rad[0],v[1]/rad[1],v[2]/rad[2]];
    const knots=path.map(p=>norm(finite(p)));
    const pieces=knots.map((a,i)=>{
      const d=sub(knots[Math.min(knots.length-1,i+1)],a);
      return {a,d,inv:1/Math.max(dot(d,d),1e-20)};
    });
    const next:V[]=positions.slice();
    for(let i=0;i<positions.length;i++){
      const {p,n}=local(i);
      let delta:V=[0,0,0],sum=0;
      for(const side of (mirror?[1,-1]:[1])){
        const reflect=(a:V):V=>[side*a[0],a[1],a[2]];
        const q=norm(reflect(p)); let best=1;let diff:V=[0,0,0];
        for(const {a,d,inv} of pieces) {
          const rel=sub(q,a);
          const r=sub(rel,scale(d,clamp(dot(rel,d)*inv)));
          const sq=dot(r,r);
          if(sq<best){diff=r;best=sq;}
        }
        if(best>=1)continue;
        const w=(1-best)**3*(facing?clamp(dot(n,reflect(unit(facing)))*2):1);
        const toward=reflect([-diff[0]*rad[0],-diff[1]*rad[1],-diff[2]*rad[2]]);
        const tangent=sub(toward,scale(n,dot(n,toward)));
        let offset=add(add(scale(n,push),reflect(pull)),scale(tangent,pinch));
        if(polish && neighbors[i].size) {
          let avg:V=[0,0,0];
          for(const j of neighbors[i])avg=add(avg,sub(positions[j],p));
          offset=add(offset,scale(avg,polish/neighbors[i].size));
        }
        sum+=w;delta=add(delta,scale(offset,w));
      }
      if(sum>0)next[i]=finite(add(p,scale(delta,1/Math.max(1,sum))));
    }
    for(let i=0;i<next.length;i++)positions[i]=next[i];
    mesh=customMesh({positions,indices,uvs});
  }
  if(detail){
    for(let i=0;i<positions.length;i++){
      const {p,n}=local(i);
      const d=detail([...p],...uvs[i],[...n]);
      if(!Number.isFinite(d))throw Error("Detail must return finite displacement in metres");
      positions[i]=finite(add(p,scale(n,d)));
    }
    mesh=customMesh({positions,indices,uvs});
  }
  return mesh;
}

/** Loft sections from bottom to top, or start with a mesh or blended solid.
 * The result is a Mesh for shape, solidOf and bindSkin. Front center is u=.5,
 * seam at the back. A closed loft shares the last edge, so use periodic
 * functions of u for relief. Brush paths use current world-space rest points.
 * Topology stays fixed through edits to existing vertices. Use a small enough
 * displacement to avoid local folding, then inspect silhouette and strain.
 * sculpt({sections:[[0,0,0],[.1,.07,.08],[.2,0,0]], strokes:[{at:[0,.1,.08],radius:.05,push:.01}]}) */
export function sculpt(plan:Sculpture):Mesh {
  if (!!plan.base===!!plan.sections)throw Error("Choose exactly one of base or sections");
  if(plan.cell!==undefined && !(Number.isFinite(plan.cell)&&plan.cell>0))throw Error("Expected positive finite cell size");
  const mesh=plan.base?("op" in plan.base?solidMesh(plan.base,{cell:plan.cell}):plan.base)
     :sectionsMesh(plan.sections!,plan.sides??64,plan.steps??6);
  return brushes(mesh,plan.strokes??[],plan.detail);
}

/** Bind a detail or contact marker to the closest rest triangle. Re-evaluate
 * the same barycentric point and normal after deformation. No nearest-vertex
 * hopping when skin slides. Lift is signed distance along the face normal. */
export function landmark(rest:Mesh,near:V,lift=0) {
  finite(near);
  if(!Number.isFinite(lift))throw Error("Expected finite lift");
  let best=Infinity;
  let face:V|undefined,offset=-1;
  let weights:V=[0,0,0];
  for(let j=0;j<rest.indices.length;j+=3) {
    const ids=rest.indices.slice(j,j+3) as V;
    const [a,b,c]=ids.map(i=>point(rest,i)), u=sub(b,a),v=sub(c,a),w=sub(near,a);
    const uu=dot(u,u),uv=dot(u,v),vv=dot(v,v),det=uu*vv-uv*uv;
    if(!(det>1e-16*uu*vv))continue;
    const y=(dot(u,w)*vv-dot(v,w)*uv)/det,z=(dot(v,w)*uu-dot(u,w)*uv)/det;
    const consider=(q:V)=>{
      const p=add(add(scale(a,q[0]),scale(b,q[1])),scale(c,q[2]));
      const e=sub(p,near),d=dot(e,e);
      if(d<best){best=d;weights=q;face=ids;offset=j;}
    };
    if(y>=0&&z>=0&&y+z<=1)consider([1-y-z,y,z]);
    else for(let k=0;k<3;k++) {
      const l=(k+1)%3,A=point(rest,ids[k]),d=sub(point(rest,ids[l]),A);
      const t=clamp(dot(sub(near,A),d)/dot(d,d));
      const bary:V=[0,0,0];bary[k]=1-t;bary[l]=t;consider(bary);
    }
  }
  if(!face)throw Error("Landmark needs a nondegenerate surface");
  const vertices:V=face;
  function at(mesh:Mesh=rest) {
    if(mesh.vertices.length!==rest.vertices.length || mesh.indices.length!==rest.indices.length ||
       vertices.some((v,k)=>mesh.indices[offset+k]!==v))
      throw Error("Landmark needs matching rest topology");
    const [a,b,c]=vertices.map(i=>point(mesh,i)),n=unit(cross(sub(b,a),sub(c,a)));
    if(length(n)<.99)throw Error("Landmark triangle collapsed");
    const p=add(add(scale(a,weights[0]),scale(b,weights[1])),scale(c,weights[2]));
    return {point:add(p,scale(n,lift)),normal:n};
  }
  return {face:vertices,weights,at,distance:Math.sqrt(best)};
}

/** Measure local stretching and collapse over matching final mesh topology.
 * Returns the maximum absolute fractional edge strain. A rigid move has zero.
 * This does not test collisions. */
export function strain(rest:Mesh,posed:Mesh){
  if(rest.vertices.length!==posed.vertices.length || rest.indices.length!==posed.indices.length ||
    !rest.indices.length || !rest.indices.every((v,i)=>v===posed.indices[i]))throw Error("strain needs matching triangle topology");
  let error=0, min=Infinity,max=0;let edge=[-1,-1];
  for(let i=0;i<rest.indices.length;i++) {
    const a=rest.indices[i],b=rest.indices[i-i%3+(i+1)%3];
    const d=length(sub(point(rest,a),point(rest,b)));
    if(!(d>1e-12))throw Error("Rest mesh has a collapsed edge");
    const ratio=length(sub(point(posed,a),point(posed,b)))/d;
    min=Math.min(min,ratio);max=Math.max(max,ratio);
    if(Math.abs(ratio-1)>error){error=Math.abs(ratio-1);edge=[a,b];}
  }
  return {error,edge,min,max,detail:"Edge "+edge.join("–")+" length ratio range "+min.toFixed(4)+" to "+max.toFixed(4)};
}

/** Loft a closed shape with a pole at each end into a renderable surface patch.
 * Use {...sculptPatch(plan),position:"headPose(p,t)",color:"#cb9471"}.
 * p is the brushed rest position. Every instance shares this geometry. */
export function sculptPatch(plan:Omit<Sculpture,"base"> & {sections:Section[]}) {
  const first=plan.sections[0],last=plan.sections[plan.sections.length-1];
  if(!first||!last||first[1]!==0||last[1]!==0)throw Error("A patch needs a zero-radius pole at each end");
  const mesh=sculpt(plan),x=plan.sides??64,y=(plan.steps??6)*(plan.sections.length-1);
  const rest:V[]=[];
  for(let j=0;j<=y;j++)for(let i=0;i<=x;i++){
    rest.push(point(mesh,j===0?0:j===y?mesh.vertices.length/8-1:1+(j-1)*x+i%x));
  }
  return {cells:[x,y] as [number,number],rest,wrapU:true,position:"p"};
}

/** Draw many tapered curves as parallel-transport tubes. A field of whiskers,
 * thread, tendrils, cables or combed hair. path and radius use a stable copy index
 * i and length parameter v=0..1. Provide a repeating set of rest patches to
 * surfaces; pose the resulting p via position on the GPU. Open ends.
 * Long curves with a sharp reversal need more samples or an explicit bend. */
export function groom({count,sides=4,steps=10,path,radius}:{
  count:number;sides?:number;steps?:number;
  path:(i:number,v:number)=>V;
  radius:number|((i:number,v:number)=>number);
}) {
  if(![count,sides,steps].every(x=>Number.isSafeInteger(x)&&x>0)||sides<3||count*(steps+1)*(sides+1)>2_000_000)
    throw Error("Use positive counts, at least three sides and up to two million groom points");
  const rest:V[]=[];
  for(let i=0;i<count;i++){
    const p=Array.from({length:steps+1},(_,j)=>finite(path(i,j/steps)));
    let right:V=[1,0,0],prev:V|undefined;
    for(let j=0;j<=steps;j++){
      const z=unit(sub(p[Math.min(j+1,steps)],p[Math.max(0,j-1)]));
      if(length(z)<.99)throw Error("Stationary groom point at curve "+i+", sample "+j);
      const v=j/steps,r=typeof radius==="number"?radius:radius(i,v);
      if(!(r>=0&&Number.isFinite(r)))throw Error("Groom radius must be finite and nonnegative");
      if(!prev)right=unit(cross(z,Math.abs(z[1])<.94?[0,1,0]:[1,0,0]));
      else{
        const d=dot(prev,z);
        if(d<-.9999)throw Error("Groom reverses at curve "+i+", sample "+j+". Round the turn.");
        const axis=cross(prev,z);
        right=unit(add(add(right,cross(axis,right)),scale(cross(axis,cross(axis,right)),1/(1+d))));
      }
      const up=cross(z,right);
      for(let k=0;k<=sides;k++){
        const a=2*Math.PI*(k%sides)/sides;
        rest.push(add(add(p[j],scale(right,r*Math.cos(a))),scale(up,r*Math.sin(a))));
      }
      prev=z;
    }
  }
  return {copies:count,cells:[sides,steps] as [number,number],rest,wrapU:true,position:"p"};
}

/** Rebuild with the same connectivity. Some authored meshes use the
 * opposite winding to their shading normals. Preserve that convention. */
export function remesh(source:Mesh,positions:V[]){
  if(positions.length*8!==source.vertices.length)throw Error("Expected one position per vertex");
  let changed=false;
  const uvs:UV[]=positions.map((p,i)=>{
    finite(p);
    if(p.some((x,k)=>x!==source.vertices[i*8+k]))changed=true;
    return [source.vertices[i*8+3],source.vertices[i*8+7]];
  });
  if(!changed)return source;
  const result=customMesh({positions,indices:source.indices.slice(),uvs});
  const prior=customMesh({positions:positions.map((_,i)=>point(source,i)),indices:source.indices});
  for(let i=4;i<source.vertices.length;i+=8){
    if(dot(source.vertices.slice(i,i+3) as V,prior.vertices.slice(i,i+3) as V)<0)
      for(let j=0;j<3;j++)result.vertices[i+j]*=-1;
  }
  return result;
}

/** Rest-space selections survive later strokes. xyz is normalized to the original bounds. */
export type Region=(p:V,xyz:V,index:number)=>number;
export type Axis="x"|"y"|"z";
const dim=(a:Axis)=>({x:0,y:1,z:2})[a];
function positive(x:number){
  if(!Number.isFinite(x)||x<=0)throw Error("Use a finite positive dimension or factor");
  return x;
}
function fade(d:number){const t=clamp(d);return 1-t*t*(3-2*t);}
export function region(side:"lower"|"upper"|"left"|"right"|"front"|"back"):Region {
  const [k,sign]={lower:[1,-1],upper:[1,1],left:[0,-1],right:[0,1],front:[2,1],back:[2,-1]}[side];
  return (_,xyz)=>fade(.5-sign*(xyz[k]-.5)*2);
}
/** Soft selection around a point or a continuous polyline, radius in metres. */
export function along(path:V[],radius:number):Region{
  positive(radius);
  if(!path.length)throw Error("Empty selection path");
  const verts=path.map(p=>finite(p).slice() as V);
  return p=>{
    let d=length(sub(p,verts[0]));
    for(let i=1;i<verts.length;i++){
      const a=verts[i-1],v=sub(verts[i],a),w=sub(p,a);
      d=Math.min(d,length(sub(w,scale(v,clamp(dot(v,w)/Math.max(dot(v,v),1e-30))))));
    }
    return fade(d/radius);
  };
}
export const near=(center:V,radius:number):Region=>along([center],radius);

/** Build a closed, welded tube around a sampled path. Tangents are transported
 * by groom. Use positive radii, no exact reversals. */
export function sweep(path:V[],radius:number|((fraction:number)=>number),sides=24):Mesh{
  const steps=path.length-1;
  if(steps<1)throw Error("Sweep needs two or more points");
  for(let i=1;i<path.length;i++)if(length(sub(finite(path[i]),finite(path[i-1])))<1e-12)
    throw Error("Stationary sweep point at "+i);
  const {rest}=groom({count:1,steps,sides,path:(_,v)=>path[Math.round(v*steps)],
    radius:(_,v)=>positive(typeof radius==="number"?radius:radius(v))});
  const positions:V[]=[],uvs:UV[]=[],indices:number[]=[];
  for(let j=0;j<=steps;j++)for(let i=0;i<sides;i++){
    positions.push(rest[j*(sides+1)+i]);
    uvs.push([i/sides,j/steps]);
    if(!j)continue;
    const a=(j-1)*sides+i,b=(j-1)*sides+(i+1)%sides;
    indices.push(a,b,b+sides,a,b+sides,a+sides);
  }
  for(const j of [0,steps]){
    const c=positions.length;
    positions.push(path[j]);uvs.push([.5,j/steps]);
    for(let i=0;i<sides;i++){
      const a=j*sides+i,b=j*sides+(i+1)%sides;
      indices.push(c,j?a:b,j?b:a);
    }
  }
  return customMesh({positions,uvs,indices});
}

/** Chain edits on one topology. No mutations of the supplied mesh.
 * Use mark() before editing and at() on any corresponding posed vertex buffer. */
export function form(base:Mesh){
  if(!base.vertices.length||!base.indices.length)throw Error("Empty base mesh");
  const [lo,hi]=base.bounds,mid=scale(add(lo,hi),.5);
  const rest=meshData(base);
  const coords=rest.positions.map(p=>p.map((x,k)=>hi[k]===lo[k] ? .5 : (x-lo[k])/(hi[k]-lo[k])) as V);
  const marks=new Map<string,ReturnType<typeof landmark>>();
  let mesh=base;
  function edit(where:Region,fn:(p:V,n:V,i:number)=>V) {
    const {positions}=meshData(mesh);
    for(let i=0;i<positions.length;i++){
      const w=where(rest.positions[i],coords[i],i);
      if(!Number.isFinite(w))throw Error("Nonfinite selection at "+i);
      if(w<=0)continue;
      const p=positions[i],n=mesh.vertices.slice(8*i+4,8*i+7) as V;
      positions[i]=finite(add(p,scale(sub(fn(p,n,i),p),clamp(w))));
    }
    mesh=remesh(mesh,positions);
    return api;
  }
  const api={
    get mesh(){return mesh;},
    mark(name:string,p:V,lift=0){
      if(!name||marks.has(name))throw Error("Expected unique landmark: "+name);
      marks.set(name,landmark(mesh,p,lift));return api;
    },
    at(name:string,posed:Mesh=mesh){
      const m=marks.get(name);
      if(!m)throw Error("Unknown landmark "+name);
      return m.at(posed);
    },
    broaden(where:Region,factor:number,axis:Axis="x"){
      positive(factor);const k=dim(axis);
      return edit(where,p=>{const q=p.slice() as V;q[k]=mid[k]+(p[k]-mid[k])*factor;return q;});
    },
    taper(axis:Axis,factor:number,where:Region=()=>1){
      positive(factor);const k=dim(axis);
      return edit(where,(p,_,i)=>p.map((x,j)=>j===k?x:x+(x-mid[j])*coords[i][k]*(factor-1)) as V);
    },
    inflate(where:Region,metres:number){
      if(!Number.isFinite(metres))throw Error("Nonfinite displacement");
      return edit(where,(p,n)=>add(p,scale(n,metres)));
    },
    crease(where:Region,depth:number){return api.inflate(where,-positive(depth));},
    pull(where:Region,offset:V){finite(offset);return edit(where,p=>add(p,offset));},
    /** Original material coordinates drive the relief through all edits. */
    relief(detail:NonNullable<Sculpture["detail"]>){
      return edit(()=>1,(p,n,i)=>add(p,scale(n,detail(rest.positions[i],...rest.uvs[i],n))));
    },
    smooth({preserveEdges=true,angle=50,strength=.36,passes=1,where=()=>1}:{
      preserveEdges?:boolean;angle?:number;strength?:number;passes?:number;where?:Region}={}){
      if(!(angle>=0&&angle<=180&&strength>=0&&strength<=1&&Number.isInteger(passes)&&passes>0&&passes<=100))
        throw Error("Use 0–180 degrees, strength 0–1 and 1–100 passes");
      const adj=rest.positions.map(()=>new Set<number>());
      const edges=new Map<number,{count:number;n:V}>();
      const hold=new Set<number>(),f=mesh.indices,N=adj.length;
      for(let i=0;i<f.length;i+=3){
        const p=point(mesh,f[i]);
        const n=unit(cross(sub(point(mesh,f[i+1]),p),sub(point(mesh,f[i+2]),p)));
        for(let j=0;j<3;j++){
          const a=f[i+j],b=f[i+(j+1)%3],key=Math.min(a,b)*N+Math.max(a,b);
          adj[a].add(b);adj[b].add(a);
          const edge=edges.get(key);
          if(!edge)edges.set(key,{count:1,n});
          else if(++edge.count>2||dot(n,edge.n)<Math.cos(angle*Math.PI/180)){hold.add(a);hold.add(b);}
        }
      }
      for(const [key,e] of edges)if(e.count===1){hold.add(Math.floor(key/N));hold.add(key%N);}
      for(let j=0;j<passes;j++)edit(where,(p,_,i)=>{
        if(!adj[i].size||preserveEdges&&hold.has(i))return p;
        let sum:V=[0,0,0];
        for(const k of adj[i])sum=add(sum,point(mesh,k));
        return add(scale(p,1-strength),scale(sum,strength/adj[i].size));
      });
      return api;
    },
    /** Produce a separate handed counterpart. Reverse winding to keep normals outward. */
    mirror(axis:Axis,plane=0){
      if(!Number.isFinite(plane))throw Error("Invalid mirror plane");
      const {positions,indices,uvs}=meshData(mesh),k=dim(axis);
      for(const p of positions)p[k]=2*plane-p[k];
      for(let i=0;i<indices.length;i+=3)[indices[i],indices[i+1]]=[indices[i+1],indices[i]];
      const normals=positions.map((_,i)=>{
        const n=mesh.vertices.slice(8*i+4,8*i+7) as V;n[k]*=-1;return n;
      });
      return customMesh({positions,indices,uvs,normals});
    },
    inspect(){return strain(base,mesh);}
  };
  return api;
}
