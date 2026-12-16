/** Sculpt by drawing anatomical cross sections along named bones. The
 * construction volumes also define skinning, attachment and corrective shapes.
 * The only per-frame input is the pose of those same landmarks. */
import {videoInfo} from "scenewright";
import {poseMesh,quaternion,transformPoint,smoothWeights,
  type Vec3 as V,type Quaternion,type Rotation,type Weights,type Skin,type BindTransform} from "scenewright/character";
import {customMesh,type Mesh} from "scenewright/stage";
import {union,solidOf,type Solid} from "scenewright/solid";
import {sculpt,landmark,type Sculpture,type Section,type Stroke} from "scenewright/sculpt";
import {modelPart,type ModelStyle} from "scenewright/models";
import type {Markers} from "scenewright/puppet";

const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const mul=(a:V,k:number):V=>[k*a[0],k*a[1],k*a[2]];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=(p:V)=>Math.sqrt(dot(p,p));
const xyz=(p:V)=>p?.length===3&&p.every(Number.isFinite);
const unit=(p:V)=>mul(p,1/norm(p));
const rotate=(q:Quaternion,a:V)=>transformPoint({position:[0,0,0],rotation:q},a);
const product=([a,b,c,d]:Quaternion,[x,y,z,w]:Quaternion):Quaternion=>
  [d*x+a*w+b*z-c*y,d*y+b*w+c*x-a*z,d*z+c*w+a*y-b*x,d*w-a*x-b*y-c*z];
const vertex=(m:Mesh,i:number):V=>[m.vertices[8*i],m.vertices[8*i+1],m.vertices[8*i+2]];
function point(row:Markers,name:string):V{
  const p=row[name];
  if(!xyz(p))throw Error("Volume needs a finite point at "+name);
  return p;
}

/** Distance along the bone as a fraction, radii in metres. The front vector
 * points at the second radius. Offset shifts the section forward. */
export type Band=[along:number,width:number,front?:number,back?:number,offset?:number,side?:number];
export interface Volume {
  from:string;
  to:string;
  /** A constant radius or ordered cross sections. Ends have rounded caps.
   * To terminate exactly at a pole use zero width at that end. */
  profile:number|Band[];
  /** World rest direction. Projected into the plane of each section. */
  front?:V;
  /** Stretch the two rounded caps by these factors, default [1,1]. */
  caps?:[number,number];
  /** Weight falloff in metres at shared joints. */
  feather?:number;
  /** Blend with these bones even if the joint names differ. */
  joins?:string[];
}
export interface VolumePose {
  joints:Markers;
  /** Preferred orientation per volume, in degrees or quaternion relative to rest.
   * Its swing is adjusted to point at the actual end landmark. Supply torso or
   * parent rotation to avoid an ambiguous half-turn when an arm folds back. */
  turn?:Record<string,Rotation>;
}
export interface VolumePlan {
  rest:Markers;
  bones:Record<string,Volume>;
  /** Metres. Use at least four cells across the thinnest feature. */
  cell:number;
  /** Fillet at an intersection. Default 2.5 cells. */
  blend?:number;
  /** Smooth on the mesh, independent of spatial proximity. Default two passes. */
  smooth?:number;
  /** Brush edits and a local relief callback in rest coordinates. */
  strokes?:Stroke[];
  detail?:Sculpture["detail"];
  /** Extra solid volumes. They inherit weights from nearby bones. */
  add?:Solid[];
  /** Optional painted override. Return undefined to use the automatic weights. */
  paint?:(p:V,weights:Weights)=>Weights|undefined;
  /** Pose-driven sculpting, e.g. bulge a flexed muscle or pinch a sleeve. */
  correct?:{strokes:Stroke[];amount:(pose:VolumePose,t:number)=>number}[];
}

function drawBone(name:string,spec:Volume,plan:VolumePlan) {
  const head=point(plan.rest,spec.from),tail=point(plan.rest,spec.to);
  const axis=sub(tail,head),len=norm(axis);
  if(!(len>1e-8))throw Error(name+" needs two distinct joint centres");
  const y=unit(axis);
  const front=spec.front??(Math.abs(y[2])<.92?[0,0,1]:[0,1,0]);
  if(!xyz(front)||norm(cross(y,front))<1e-7)throw Error(name+" needs a front across the bone");
  const x=unit(cross(y,front)),z=cross(x,y);
  const profile:Band[]=typeof spec.profile==="number"?[[0,spec.profile],[1,spec.profile]]:spec.profile;
  const caps=spec.caps??[1,1];
  if(profile.length<2||caps.some(k=>!Number.isFinite(k)||k<=0))throw Error(name+" needs at least two bands and positive cap scales");
  const bands:Section[]=profile.map(([t,w,f=w,b=f,c=0,d=0],i)=>{
    if(i&&t<=profile[i-1][0]||![t,w,f,b,c,d].every(Number.isFinite)||Math.min(w,f,b)<0)
      throw Error(name+" needs increasing band positions and nonnegative finite radii");
    return [len*t,w,f,b,d,c];
  });
  const first=bands[0],last=bands[bands.length-1];
  function cap([t,w,f,b=f,d,c]:Section,dir:number,k:number):Section[]{
    if(!w)return [];
    const r=Math.min(w,(f+b)/2)*k;
    return [Math.PI/6,Math.PI/3,Math.PI*.5].map(a=>{
      const s=a===Math.PI*.5?0:Math.cos(a);
      return [t+dir*r*Math.sin(a),w*s,f*s,b*s,d,c];
    });
  }
  const sections=[...cap(first,-1,caps[0]).reverse(),...bands,...cap(last,1,caps[1])];
  const radius=Math.max(...bands.map(s=>Math.max(s[1],s[2],s[3]??0)));
  if(!(radius>0))throw Error(name+" needs a nonzero radius");
  const sides=Math.max(14,Math.min(56,Math.ceil(2*Math.PI*radius/plan.cell)));
  const raw=sculpt({sections,sides,steps:3});
  const positions=Array.from({length:raw.vertices.length/8},(_,i)=>{
    const [u,v,w]=vertex(raw,i);
    return add(head,add(add(mul(x,u),mul(y,v)),mul(z,w)));
  });
  const solid=solidOf(customMesh({positions,indices:raw.indices}));
  const feather=spec.feather??Math.max(plan.cell*.58,radius*.116);
  if(!(feather>0&&Number.isFinite(feather)))throw Error(name+" needs a positive feather");
  // Local signed radial residual on each elliptical section. Tapering extends
  // to a pole. Outside the end profiles the closest end is a safe weight seed.
  function cost(p:V){
    const q=sub(p,head),v=dot(q,y);
    let j=1;
    while(j<sections.length-1&&sections[j][0]<v)++j;
    const a=sections[j-1],b=sections[j];
    const k=Math.max(0,Math.min(1,(v-a[0])/(b[0]-a[0])));
    const lerp=(i:number)=>(a[i]??0)*(1-k)+(b[i]??0)*k;
    const u=dot(q,x)-lerp(4),w=dot(q,z)-lerp(5);
    const rx=Math.max(.0000001,lerp(1)),rz=Math.max(.0000001,lerp(w>=0?2:3));
    const ellipse=Math.sqrt((u/rx)**2+(w/rz)**2);
    const d=(ellipse-1)*Math.min(rx,rz),dy=v-lerp(0);
    return (dy?Math.sqrt(d*d+dy*dy):d)/feather;
  }
  function transform(pose:VolumePose) {
    const start=point(pose.joints,spec.from),end=point(pose.joints,spec.to);
    const delta=sub(end,start),d=norm(delta);
    if(!(d>1e-8))throw Error(name+" collapsed, keep its endpoints distinct");
    const guide=quaternion(pose.turn?.[name]);
    const a=rotate(guide,y),b=mul(delta,1/d);
    const turn:Quaternion=[...cross(a,b),1+dot(a,b)];
    const swing=turn[3]>1e-10?quaternion(turn):quaternion([...rotate(guide,x),0]);
    const q=product(swing,guide);
    const row:BindTransform=[...sub(start,rotate(q,head)),...q];
    return {row,error:Math.abs(len-d)};
  }
  return {solid,bone:{name,head,tail,radius},cost,transform,spec};
}

function topology(mesh:Mesh){
  const count=mesh.vertices.length/8,indices=mesh.indices;
  const root=Array.from({length:count},(_,i)=>i);
  function find(i:number){while(root[i]!==i){root[i]=root[root[i]];i=root[i];}return i;}
  const edges=new Map<number,number>();
  for(let i=0;i<indices.length;i+=3)for(let k=0;k<3;k++){
    const a=indices[i+k],b=indices[i+(k+1)%3];
    const key=Math.min(a,b)*count+Math.max(a,b);
    edges.set(key,(edges.get(key)??0)+1);
    root[find(a)]=find(b);
  }
  let boundary=0,nonmanifold=0;
  for(const n of edges.values())if(n<2)boundary++;else if(n>2)nonmanifold++;
  return {vertices:count,triangles:indices.length/3,components:new Set(root.map(find)).size,boundary,nonmanifold};
}

/** Draw a rig directly in bind pose. One closed surface is extracted from
 * the union. Distinct unconnected volumes are reported in .topology.
 * volumeRig({cell:.004,rest:{a:[0,0,0],b:[0,.28,0]},bones:{
 *   arm:{from:"a",to:"b",profile:[[0,.04],[.5,.052],[1,.028]]}
 * }}).part("sleeve", t=>({joints:...}), {color:"#903112"})
 * Keep segment lengths constant. Use .measure(pose) to detect drift. */
export function volumeRig(plan:VolumePlan) {
  const entries=Object.entries(plan.bones),{cell,blend=2.5*cell}=plan;
  if(!entries.length||!(cell>0&&blend>=0&&Number.isFinite(cell+blend)))throw Error("Give volumeRig bones, a positive finite cell and nonnegative blend");
  const volumes=entries.map(([id,spec])=>drawBone(id,spec,plan));
  const solid=union([...volumes.map(b=>b.solid),...(plan.add??[])],{blend});
  const mesh=sculpt({base:solid,cell,strokes:plan.strokes,detail:plan.detail});
  const stats=topology(mesh);
  const bones=volumes.map(b=>b.bone);
  for(const a of volumes)for(const key of a.spec.joins??[])if(!Object.hasOwn(plan.bones,key))
    throw Error(a.bone.name+" joins unknown volume "+key);
  const near=volumes.map(a=>volumes.map(b=>a.spec.joins?.includes(b.bone.name)||b.spec.joins?.includes(a.bone.name)||
    [a.spec.from,a.spec.to].some(k=>k===b.spec.from||k===b.spec.to)));
  const rows=Array.from({length:stats.vertices},(_,i)=>{
    const p=vertex(mesh,i),cost=volumes.map(b=>b.cost(p));
    const winner=cost.indexOf(Math.min(...cost));
    const weights:Weights=Object.create(null);
    for(let j=0;j<volumes.length;j++)if(near[winner][j]&&cost[j]-cost[winner]<6)
      weights[bones[j].name]=Math.exp(cost[winner]-cost[j]);
    return plan.paint?.(p,weights)??weights;
  });
  const weights=smoothWeights(mesh,rows,plan.smooth??2,.66);
  const correct=(plan.correct??[]).map(c=>{
    const moved=sculpt({base:mesh,strokes:c.strokes});
    return {offsets:weights.map((_,i)=>sub(vertex(moved,i),vertex(mesh,i))),amount:c.amount};
  });
  function measure(pose:VolumePose){
    const frame:BindTransform[]=[];
    let error=0,limiting="";
    for(const b of volumes){
      const r=b.transform(pose);frame.push(r.row);
      if(r.error>error){error=r.error;limiting=b.bone.name;}
    }
    return {frame,error,detail:error>=1e-8?limiting+" changed length by "+(error*1000).toFixed(4)+" mm":"All lengths preserved"};
  }
  function bake(move:(t:number)=>VolumePose,options:{rate:number;duration:number;tolerance?:number}):Skin{
    const {rate,duration,tolerance=.0001}=options;
    if(!(rate>0&&duration>0&&Number.isFinite(rate*duration)&&rate*duration<=1_000_000&&tolerance>=0&&Number.isFinite(tolerance)))
      throw Error("Use a positive rate and duration, a finite tolerance and at most one million samples");
    const frames:BindTransform[][]=[];
    const correctives=correct.map(c=>({offsets:c.offsets,weights:[] as number[]}));
    for(let i=0;i<Math.max(1,Math.round(rate*duration));i++){
      const t=i/rate,pose=move(t),r=measure(pose);
      if(r.error>tolerance)throw Error("volumeRig at "+t+" s, "+r.detail+". Check the end target or solve a fixed-length chain with reach.");
      frames.push(r.frame);
      correct.forEach((c,j)=>{
        const a=c.amount(pose,t);
        if(!Number.isFinite(a))throw Error("Nonfinite corrective weight "+j+" at "+t);
        correctives[j].weights.push(a);
      });
    }
    return {rate,bones,weights,frames,correctives,method:"dualQuaternion"};
  }
  function part(name:string,move:(t:number)=>VolumePose,style:ModelStyle,options:{tolerance?:number}={}){
    return modelPart(name,{mesh,skin:()=>{
      const {fps:rate,duration}=videoInfo();
      return bake(move,{rate,duration,...options});
    }},style);
  }
  /** CPU study of a single pose using the same weights, palettes and correctives. */
  function at(move:(t:number)=>VolumePose,t:number) {
    const skin=bake(()=>move(t),{rate:1,duration:1});
    correct.forEach((c,j)=>skin.correctives![j].weights[0]=c.amount(move(t),t));
    return poseMesh(mesh,skin,0);
  }
  return {mesh,solid,bones,weights,topology:stats,measure,part,bake,at,
    anchor:(near:V,lift=0)=>landmark(mesh,near,lift)};
}
