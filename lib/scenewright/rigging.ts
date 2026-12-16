/** Author skeletons in absolute rest coordinates, then control them with
 * angles and end-effector goals. The same rig drives skin, sockets and tests. */
import {skeleton,envelopes,smoothWeights,solveIK,transformPoint,fk,skinned,poseMesh,bakeSkin,
  type Joint,type Pose,type Motion,type Rig,type Rotation,type Vec3,type Weights,type SkinOptions} from "scenewright/character";
import type {Mesh,ObjectOptions} from "scenewright/stage";
import {landmark} from "scenewright/sculpt";
type V=Vec3;
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const check=(v:V)=>v?.length===3 && v.every(Number.isFinite);

export interface JointMark {
  /** Absolute coordinates, not parent offsets. Use at:[x,y,z]. */
  at:V;
  parent?:string;
  /** Absolute end of the influence capsule. Default first child. */
  to?:V;
  /** Influence radius in metres. A marker without influence can still be driven. */
  radius?:number;
  influence?:boolean;
  hinge?:Joint["hinge"];
}
export interface Controls {
  /** Degrees in the parent frame. Optional local translations, e.g. a root trajectory. */
  rotate?:Record<string,Rotation>;
  move?:Record<string,V>;
  /** Connected ancestor and descendant. The chain is inferred. Multiple goals
   * are solved in order and residuals remeasured after the final pose. */
  reach?:{from:string; end:string; to:V; pole?:V;weight?:number}[];
}
export interface BindingOptions {
  /** Number of mesh-adjacency weight smoothing passes. Default 3. */
  blend?:number;
  /** Local smoothing passes, 0 to blend. Useful for broad shoulders next to
   * tightly hinged joints, or to lock a seam at its seeded weights. */
  passes?:(rest:V, vertex:number)=>number;
  /** Optional manual ownership for narrow parts. Return a bone name, explicit weights,
   * or undefined for automatic. Applied before and after smoothing. */
  paint?:(position:V,vertex:number)=>string|Weights|undefined;
  /** As paint, but adjacent vertices share this initial distribution during smoothing. */
  seed?:(position:V,vertex:number)=>string|Weights|undefined;
}

/** Make a rig using named landmarks. Parents may appear after their children.
 * solve({rotate,move,reach}) returns a Pose, final world frames, residual error
 * in metres and point(name, localOffset). Call bindSkin with its rig and motion.
 * armature({a:{at:[0,0,0]},b:{at:[0,.2,0],parent:"a"}}).solve({rotate:{a:[0,0,45]}}) */
export function armature(marks:Record<string,JointMark>) {
  const visited=new Set<string>(),visiting=new Set<string>(),bones:Joint[]=[];
  const get=(id:string):JointMark=>{
    if(!Object.hasOwn(marks,id)) throw Error("Unknown joint "+id+". Available: "+Object.keys(marks).join(", "));
    return marks[id];
  };
  function visit(name:string) {
    if(visited.has(name))return;
    if(visiting.has(name))throw Error("Joint cycle through "+name);
    visiting.add(name);
    const j=get(name);
    if(!check(j.at)||j.to&&!check(j.to))throw Error(name+" needs a finite rest location");
    if(j.parent!==undefined)visit(j.parent);
    const offset=j.parent===undefined?j.at:sub(j.at,get(j.parent).at);
    bones.push({name,parent:j.parent,offset,tail:j.to?sub(j.to,j.at):undefined,hinge:j.hinge,radius:j.radius,influence:j.influence});
    visited.add(name);visiting.delete(name);
  }
  Object.keys(marks).forEach(visit);
  const rig=skeleton(bones);
  function chain(from:string,end:string) {
    const out=[end];get(from);get(end);
    while(out[0]!==from) {
      const parent=get(out[0]).parent;
      if(!parent)throw Error(from+" must be an ancestor of "+end);
      out.unshift(parent);
    }
    if(out.length<2)throw Error("Reach needs two or more joints");
    return out;
  }
  function solve(controls:Controls={}) {
    const {rotate={},move={},reach=[]}=controls;
    let pose:Pose=Object.create(null);
    for(const [id,rotation] of Object.entries(rotate)) {
      get(id);
      if(!(rotation.length===3||rotation.length===4)||!rotation.every(Number.isFinite))throw Error("Expected rotation for "+id);
      pose[id]={rotation};
    }
    for(const [id,translation] of Object.entries(move)) {
      get(id);
      if(!check(translation))throw Error("Expected translation for "+id);
      pose[id]={...pose[id],translation};
    }
    for(const target of reach){
      if(!check(target.to)||target.pole&&!check(target.pole))throw Error("Invalid target or pole");
      pose=solveIK(rig,pose,{chain:chain(target.from,target.end),target:target.to,pole:target.pole,weight:target.weight}).pose;
    }
    const world=fk(rig,pose);
    const point=(id:string,local:V=[0,0,0]):V=>{get(id);return transformPoint(world[id],local);};
    const residuals=reach.map(r=>({end:r.end,error:Math.hypot(...sub(point(r.end),r.to))}));
    const error=residuals.reduce((n,r)=>Math.max(n,r.error),0);
    const detail=residuals.map(r=>r.end+" misses by "+(r.error*1000).toFixed(3)+" mm").join(", ");
    return {pose,world,point,residuals,error,detail};
  }
  const motion=(fn:(t:number)=>Controls):Motion=>t=>solve(fn(t)).pose;
  return {rig,solve,chain,motion};
}

/** Assign dominant influences in the rest mesh. Diffuse along actual triangle
 * edges so the smoothing step cannot jump gaps between digits or panels. Use
 * paint for stacked surfaces or detached details, especially across a tight joint. */
export function skinWeights(mesh:Mesh,rig:Rig,options:BindingOptions={}) {
  const bones=envelopes(rig).map(b=>{
    const axis=sub(b.tail,b.head);
    return {...b,axis,length2:dot(axis,axis)};
  });
  const pins=new Map<number,Weights>();
  const radiusSet=new Set(bones.map(b=>b.name));
  const blend=options.blend??3;
  if(!Number.isInteger(blend)||blend<0||blend>64)throw Error("Use 0–64 smoothing passes");
  const limits=options.passes?[] as number[]:undefined;
  const weights=Array.from({length:mesh.vertices.length/8},(_,i):Weights=>{
    const p=mesh.vertices.slice(i*8,i*8+3) as V;
    if(limits)limits.push(options.passes!(p,i));
    const fixed=options.paint?.(p,i);
    const start=fixed??options.seed?.(p,i);
    if(start!==undefined) {
      const row=typeof start==="string"?{[start]:1}:start;
      const entries=Object.entries(row);
      if(!entries.length||entries.length>4||entries.some(([id,w])=>!radiusSet.has(id)||!Number.isFinite(w)||w<0))
        throw Error("Paint 1–4 valid influences at vertex "+i);
      const sum=entries.reduce((s,[,w])=>s+w,0);
      if(!(sum>0&&Number.isFinite(sum)))throw Error("Expected positive total weight");
      const pin=Object.fromEntries(entries.map(([id,w])=>[id,w/sum]));
      if(fixed!==undefined)pins.set(i,pin);
      return pin;
    }
    let best=Infinity,owner="";
    for(const bone of bones){
      const d=sub(p,bone.head);
      const a=dot(d,bone.axis);
      const t=Math.min(1,Math.max(0,a/Math.max(bone.length2,1e-18)));
      // Prefer the span interior where two bones share a joint. Radius
      // normalizes the distance to a cap only within its local neighborhood.
      const r2=Math.max(0,dot(d,d)-2*t*a+t*t*bone.length2);
      const score=r2/(.5+.5*bone.radius/(bone.radius+Math.sqrt(r2)))+
        Math.min(.03*bone.radius*bone.radius,bone.length2*.01)*Math.abs(2*t-1);
      if(score<best){best=score;owner=bone.name;}
    }
    return {[owner]:1};
  });
  const merged=blend||limits?smoothWeights(mesh,weights,blend,.65,limits):weights;
  for(const [i,w] of pins)merged[i]=w;
  return merged;
}

/** Bind a sculpted mesh once, bake a compact dual-quaternion palette, and
 * mount landmarks on its deformed triangles. draw() uses the same skin and
 * correctives as at(t). Pass draw() to stage() inside video(). Point queries
 * are in the same frame as the bind mesh, before stage placement or rotation. */
export function bindSkin(mesh:Mesh, rig:Rig, motion:Motion, options:SkinOptions & BindingOptions) {
  const skin=bakeSkin(rig,motion,{...options,method:options.method??"dualQuaternion",
    weights:options.weights??skinWeights(mesh,rig,options)});
  let lastTime=-Infinity,cached:Mesh;
  function at(t:number) {
    if(!Number.isFinite(t)||t<0||t>options.duration)throw Error("Skin time outside clip");
    if(t!==lastTime){cached=poseMesh(mesh,skin,t);lastTime=t;}
    return cached;
  }
  function attach(near:V,lift=0) {
    const mark=landmark(mesh,near,lift);
    return (t:number)=>mark.at(at(t));
  }
  return {mesh,rig,skin,at,attach,draw:(style:ObjectOptions={})=>skinned(mesh,skin,style)};
}
