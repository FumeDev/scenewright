/** Reach to the material in its free motion. Close around it, move under
 * load, then drop the constraint. No attraction force before contact. */
import {cloth,type ClothOptions} from "scenewright/cloth";
import {gripTurn} from "scenewright/grasp";
import {quaternion,transformPoint,type Rotation} from "scenewright/character";
import type {MotionRule} from "scenewright/rehearse";

type V=[number,number,number];
type UV=[number,number];
type Point=readonly number[];
type Track=Point|((t:number)=>Point);
const at=(q:Track,t:number)=>xyz(typeof q==="function"?q(t):q);
function xyz(p:Point):V{
  if(p?.length!==3||!p.every(Number.isFinite))throw Error("Expected a finite pickup position in metres");
  return [p[0],p[1],p[2]];
}
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const scale=(p:V,k:number):V=>[p[0]*k,p[1]*k,p[2]*k];
const mix=(a:V,b:V,u:number):V=>[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,a[2]+(b[2]-a[2])*u];
const length=(a:V,b:V)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const ease=(x:number)=>{const u=Math.min(1,Math.max(0,x));return u*u*u*(10+u*(6*u-15));};
const zero:V=[0,0,0];

export interface Pickup {
  /** World position of the open grip before the approach. */
  from:Track;
  /** Approach start in seconds. During is the load-bearing interval.
   * End is the time when the open grip has retreated. */
  start:number;
  during:UV;
  end:number;
  /** World-space displacement while holding. A vector gives minimum-jerk
   * interpolation. A callback receives normalized progress and seconds,
   * returns displacement, and MUST start at zero. */
  move:Point|((progress:number,t:number)=>Point);
  /** Open rest destination after release. Defaults to from. */
  to?:Track;
  /** Time to finish closing before take and reopen after release. By
   * default a quarter of each approach. The open grip first reaches the
   * moving material and follows it while the fingers close. */
  close?:number;
  open?:number;
  /** Optional arch offsets, added at the middle of approach and exit. */
  arc?:V;
  exitArc?:V;
  /** Maximum allowable gap at transfer, metres. Default .001. */
  tolerance?:number;
}

/** A world-space hand target. Use a measured pad midpoint or IK contact
 * marker with lock(). Feed grip(t) into the hand and only lock() into the
 * object. The target function must be the unassisted path of that object. */
export function pickup(free:(t:number)=>Point,options:Pickup){
  const {start,during:[take,release],end,from,to=from,close=(take-start)*.25,
    open=(end-release)*.25,move,tolerance=.001,arc=zero,exitArc=arc}=options;
  if(![start,take,release,end,close,open,tolerance].every(Number.isFinite)||
     start<0||close<=0||open<=0||!(start+close<take&&take<release&&release+open<end)||tolerance<0)
    throw Error("Allow time to approach, close, hold, open and withdraw in order");
  xyz(arc);xyz(exitArc);
  const meet=xyz(free(take));
  function carried(t:number){
    const u=(t-take)/(release-take);
    const d=typeof move==="function"?xyz(move(u,t)):mix(zero,xyz(move),ease(u));
    return add(meet,d);
  }
  if(length(carried(take),meet)>1e-9)throw Error("Pickup displacement must start at zero. Approach the free point before lifting");
  const released=carried(release);
  function travel(a:V,b:V,u:number,bow:V):V{
    const q=ease(u);return add(mix(a,b,q),mix(zero,bow,4*q*(1-q)));
  }
  function grip(t:number){
    if(!Number.isFinite(t))throw Error("Expected finite pickup time");
    const holding=t>=take&&t<=release;
    let closed=0,p:V,phase:"rest"|"approach"|"close"|"carry"|"open"|"retreat";
    if(t<=start){p=at(from,t);phase="rest";}
    else if(t<take-close){
      p=travel(at(from,t),xyz(free(t)),(t-start)/(take-close-start),arc);phase="approach";
    }else if(t<take){
      p=xyz(free(t));closed=ease(1-(take-t)/close);phase="close";
    }else if(holding){
      p=carried(t);closed=1;phase="carry";
    }else if(t<release+open){
      p=[...released];closed=1-ease((t-release)/open);phase="open";
    }else if(t<end){
      p=travel(released,at(to,t),(t-release-open)/(end-release-open),exitArc);phase="retreat";
    }else{p=at(to,t);phase="rest";}
    return {at:p,closed,holding,phase};
  }
  /** Transfer is forbidden when the real grip misses the intended point.
   * The returned function can be sampled out of order and at subframes. */
  function lock(actual:(t:number)=>Point=t=>grip(t).at){
    const target=xyz(actual(take)),error=length(target,meet);
    if(error>tolerance+1e-9)
      throw Error("Grip misses free material by "+(1000*error).toFixed(3)+" mm at "+take+"s. Move the hand closer or choose a reachable point");
    return (t:number):V|null=>{
      if(!Number.isFinite(t))throw Error("Expected finite pickup time");
      return t<take||t>release?null:xyz(actual(t));
    };
  }
  return {meet,released,grip,lock};
}
export type PickupPlan=ReturnType<typeof pickup>;

export interface ClothPickup extends Pickup {
  /** Capture an existing unpinned material vertex. Use k/columns,l/rows. */
  uv:UV;
  /** For an IK arm, return its achieved pad midpoint or contact mark.
   * Default assumes the mechanism reaches the target exactly. */
  actual?:(t:number,plan:PickupPlan&{turn:(t:number)=>Rotation})=>Point;
  /** Contact patch radius in metres, measured along the free fabric at
   * first touch. Zero locks one point. A finite contact also holds the
   * direction of the fold without chasing rapidly changing normals. */
  radius?:number;
  /** Direction from the grip into the material, in UV. The default looks
   * inward on a boundary, and toward the top on an interior point. */
  inward?:UV;
  /** Delta rotation of the held patch in world space. Must start at zero.
   * Progress runs from 0 at contact to 1 at release. */
  rotate?:(progress:number)=>Rotation;
}

/** Bake only through the moment of contact to find the moving fold,
 * then run the loaded simulation with the same initial conditions. The
 * free simulation receives no hand target. The actual contact sample
 * and all earlier states are measured before loading the material.
 * Use .motion with clothPart(), .grip for the hand and .checks for verify.
 * For the final surface also check pad separation and crossings. */
export function liftCloth(options:ClothOptions,action:ClothPickup){
  const {cells:[x,y],wrap=false,pin,fps,duration}=options;
  const {uv:[u,v],during:[take,release],actual,tolerance=.001}=action;
  const i=Math.round(u*x),j=Math.round(v*y),w=x+(wrap?0:1);
  if(!(u>=0&&u<=1&&v>=0&&v<=1)||Math.abs(i-x*u)>1e-7||Math.abs(j-y*v)>1e-7)
    throw Error("Pick a cloth vertex at [column / columns,row / rows]. Nearest is ["+i+"/"+x+","+j+"/"+y+"]");
  if(!(take>0&&take<release&&release<=duration)||[take,release].some(t=>Math.abs(t*fps-Math.round(t*fps))>1e-7))
    throw Error("Place pickup and release on output frames within the clip");
  const column=i%w,row=j,material:UV=[column/x,row/y];
  const passive=cloth({...options,duration:take});
  const points=passive.bake.frames.map(frame=>frame[row*w+column]);
  const last=points.length-1;
  function free(t:number){
    if(!Number.isFinite(t))throw Error("Expected finite pickup time");
    const f=Math.min(last,Math.max(0,t*fps)),a=Math.floor(f);
    return mix(points[a],points[Math.min(a+1,last)],f-a);
  }
  const aim=pickup(free,action);
  const radius=action.radius??0;
  if(!(Number.isFinite(radius)&&radius>=0))throw Error("Expected a nonnegative grip radius");
  const center=row*w+column,sheet=passive.bake.frames[last];
  // Traverse connected edges, so touching layers are never accidentally
  // welded. A material region remains rigid while inside the actual jaws.
  const distance=new Map<number,number>([[center,0]]);
  const queue=[center];
  for(let k=0;k<queue.length&&radius>0;k++){
    const a=queue[k],r=Math.floor(a/w),c=a%w;
    for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,1]]){
      const h=r+dy,g=c+dx;
      if(h<0||h>y||!wrap&&(g<0||g>=w))continue;
      const b=h*w+(g+w)%w,dist=distance.get(a)!+length(sheet[a],sheet[b]);
      if(dist>radius||(distance.get(b)??Infinity)<=dist)continue;
      distance.set(b,dist);queue.push(b);
    }
  }
  const beforeU=wrap?(column+w-1)%w:Math.max(column-1,0);
  const afterU=wrap?(column+1)%w:Math.min(column+1,x);
  const du=sub(sheet[row*w+afterU],sheet[row*w+beforeU]);
  const dv=sub(sheet[Math.min(y,row+1)*w+column],sheet[Math.max(0,row-1)*w+column]);
  const a=wrap?0:column===0?1:column===x?-1:0,b=row===0?1:row===y?-1:0;
  const [dx,dy]=action.inward??[a,a||b?b:-1];
  if(![dx,dy].every(Number.isFinite)||Math.hypot(dx,dy)<1e-9)
    throw Error("Expected a nonzero UV direction into the material");
  const X=sub(scale(dv,dx),scale(du,dy)),Z=add(scale(du,dx),scale(dv,dy));
  function delta(t:number){
    if(!Number.isFinite(t))throw Error("Expected finite pickup time");
    const u=Math.max(0,Math.min(1,(t-take)/(release-take)));
    return quaternion(action.rotate?.(u));
  }
  if(Math.abs(delta(take)[3])<1-1e-10)throw Error("Start the grip rotation at zero");
  function turn(t:number){
    const frame={position:zero,rotation:delta(t)};
    return gripTurn(transformPoint(frame,X),transformPoint(frame,Z));
  }
  const plan={...aim,turn};
  const achieved=actual?(t:number)=>actual(t,plan):(t:number)=>plan.grip(t).at;
  const load=plan.lock(achieved);
  const motion=cloth({...options,pin:(a,b,t)=>{
    const existing=pin?.(a,b,t)??null;
    const id=Math.round(b*y)*w+Math.round(a*x);
    if(t<=take||t>release||!distance.has(id))return existing;
    if(existing)throw Error("Cannot pick up a fixed vertex. Release its other support first");
    const origin=load(t)!;
    return id===center?origin:transformPoint({position:origin,rotation:delta(t)},sub(sheet[id],sheet[center]));
  }});
  const position=(t:number)=>motion.point(t,...material);
  const before=(t:number)=>length(position(t),free(t));
  const contact=(t:number)=>length(position(t),xyz(achieved(t)));
  const checks:Record<string,MotionRule>={
    passive:{during:[0,take],tolerance:1e-6,unit:"m",sample:before,
      hint:"Keep the free material independent of the hand before contact."},
    loaded:{during:[take,release],tolerance,unit:"m",sample:contact,
      hint:"Check the real pad midpoint and the picked material vertex."}
  };
  return {...plan,free,material,position,contact,before,motion,checks,heldVertices:distance.size};
}
