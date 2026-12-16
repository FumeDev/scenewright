/** Dynamic garments on an actor performance. World metres, +Z forward.
 * Reuse the same performance and frame rate as the visible figure. */
import type {buffer} from "scenewright";
import type {Performance} from "scenewright/actor";
import {liftCloth,type ClothPickup} from "scenewright/pickup";
import {cloth,clothPart,type ClothBody,type ClothOptions,type ClothStyle} from "scenewright/cloth";

type V=[number,number,number];
type Vec=readonly number[];
type Pose=ReturnType<Performance["pose"]>;
type Markers=Pose["joints"];
type Grid=[number,number];
const move=(p:Vec,a:Vec,d:number):V=>[p[0]+a[0]*d,p[1]+a[1]*d,p[2]+a[2]*d];
const between=(a:Vec,b:Vec,u:number):V=>[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,a[2]+(b[2]-a[2])*u];
const distance=(a:Vec,b:Vec)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
function local(j:Markers,frame:string,p:Vec,x:number,y:number,z:number){
  return move(move(move(p,j[frame+"X"],x),j[frame+"Y"],y),j[frame+"Z"],z);
}

/** Pose-following capsule proxies, in stable order. Tune to a custom suit
 * with the bodies callback. They approximate skin and omit fingers and hair. */
export function wardrobeBodies(act:Performance,t:number):ClothBody[]{
  const j=act.pose(t).joints,{k,shoulders,hips}=act.dims;
  const guards:ClothBody[]=[];
  const add=(name:string,r:number,a:V,b?:V)=>guards.push({name,a,b,radius:r*k});
  const bar=(name:string,axis:string,p:V,r:number,width:number)=>
    add(name,r,move(p,j[axis+"X"],-width),move(p,j[axis+"X"],width));
  const seat=local(j,"hips",j.hips,0,.017*k,-.009*k);
  bar("seat","hips",seat,.138,Math.max(0,hips*.5-.068*k));
  bar("hips","hips",seat,.091,Math.max(0,hips*.5-.005*k));
  bar("waist","hips",j.waist,.10,.032*k);
  bar("ribcage","chest",between(j.waist,j.sternum,.66),.124,.05*k);
  bar("shoulders","chest",j.sternum,.09,Math.max(0,.5*shoulders-.051*k));
  add("head",.111,j.head);
  for(const s of ["left","right"]){
    const hip=j[s+"Hip"],knee=j[s+"Knee"],ankle=j[s+"Ankle"];
    const elbow=j[s+"Elbow"],wrist=j[s+"Wrist"],mid=between(hip,knee,.38);
    add(s+" thigh",.094,move(hip,j.hipsZ,.006*k),move(mid,j.hipsZ,.019*k));
    add(s+" seat",.088,move(hip,j.hipsZ,-.041*k),move(mid,j.hipsZ,-.026*k));
    add(s+" knee",.092,mid,knee);
    add(s+" shin",.073,knee,ankle);
    add(s+" shoe",.06,ankle,move(j[s+"Toe"],j[s+"FootY"],.036*k));
    add(s+" sleeve",.068,j[s+"Shoulder"],elbow);
    const fore=between(elbow,wrist,.55),hand=s+"Hand";
    add(s+" cuff",.05,elbow,fore);
    add(s+" wrist",.032,fore,wrist);
    add(s+" hand",.019,wrist,move(wrist,j[hand+"Y"],.094*k));
    bar(s+" palm",hand,move(wrist,j[hand+"Y"],.056*k),.022,.023*k);
  }
  return guards;
}

export interface WardrobeGrip {
  /** Exact material vertex [column / columns, row / rows]. */
  uv:Grid;
  /** Solved marker name or custom target. Return null to release. */
  at:string|((t:number,pose:Pose)=>Vec|null);
  during?:Grid;
}
export interface WardrobeOptions extends Omit<ClothOptions,
  "cells"|"wrap"|"pin"|"guide"|"rest"|"bodies">{
  kind:"cape"|"skirt";
  cells?:Grid;
  /** Vertical drop in metres. For a skirt u=0 faces front, .5 rear. */
  length?:number|((u:number)=>number);
  /** Additional radius at skirt hem, or half-width added on each cape side. */
  flare?:number;
  /** Extra distance behind the performer at the rear hem, metres. */
  train?:number;
  /** Number of folds and amplitude at hem, metres. */
  pleats?:Grid;
  /** Extra clearance at the waist or across the back, metres. */
  ease?:number;
  /** Guide frequency in Hz. Zero frees all fabric except grips and the top. */
  follow?:number;
  /** Optional replacement for the default waist or shoulder seam. */
  mount?:(u:number,t:number,pose:Pose)=>Vec;
  /** Sculpt or disable the default spring target per vertex. */
  guide?:(u:number,v:number,t:number,target:V,pose:Pose)=>Vec|null;
  grips?:readonly WardrobeGrip[];
  /** Reach the freely moving garment before adding the hand constraint.
   * Use .pickup.grip and .pickup.turn to pose the gripping hand. */
  pickup?:ClothPickup;
  /** Adjust actor proxies or append props. Keep names and order stable. */
  bodies?:(t:number,guards:ClothBody[],pose:Pose)=>readonly ClothBody[];
}
export interface WardrobeLimits {strain?:number;body?:number;self?:number;pin?:number}

/** Solve once per shot. Use .part("silk",buffer,style) in surfaces().
 * Store .bake for later clothPlayback and clothPart. No implicit floor. */
export function wardrobe(act:Performance,options:WardrobeOptions){
  const {k,hips,shoulders}=act.dims,wrap=options.kind==="skirt";
  const {kind,cells=wrap?[16,10]:[10,12],length=wrap?.84*k:1.11*k,
    flare=(wrap?.165:.24)*k,train=(wrap?0:.27)*k,pleats=[0,0],ease=0,
    follow=1.05,grips=[],pickup:action,mount:custom,guide,bodies,...physics}=options;
  const [x,y]=cells,[folds,amplitude]=pleats;
  if(!["skirt","cape"].includes(kind)||![x,y].every(n=>Number.isSafeInteger(n)&&n>0)||
    !Number.isInteger(folds)||folds*3>x||![flare,train,folds,amplitude,ease,follow].every(n=>n>=0&&Number.isFinite(n)))
    throw Error("Use a cape or skirt with nonnegative dimensions and at least three columns per fold");
  const width=x+(wrap?0:1),tau=2*Math.PI;
  const columns=Array.from({length:width},(_,i)=>{
    const u=i/x,theta=tau*u,dx=Math.sin(theta),dz=Math.cos(theta);
    const drop=typeof length==="number"?length:length(u);
    if(!(drop>0&&Number.isFinite(drop)))throw Error("Use positive garment length at u="+u);
    const wave=amplitude*Math.cos(theta*folds);
    return {u,dx,dz,drop,wave};
  });
  const key=(u:number,v:number)=>Math.round(v*y)*width+(Math.round(u*x)%width);
  const locks=new Map<number,WardrobeGrip>();
  for(const grip of grips){
    const {uv:[u,v],during}=grip,id=key(u,v);
    if(!(u>=0&&u<=1&&v>0&&v<=1)||Math.abs(u*x-Math.round(u*x))+Math.abs(v*y-Math.round(v*y))>1e-7)
      throw Error("Grip must use a material vertex below the mounted seam. Try ["+Math.round(u*x)+"/"+x+","+Math.max(1,Math.round(v*y))+"/"+y+"]");
    if(locks.has(id))throw Error("Duplicate grip. Use one callback per material vertex");
    if(during&&!(during[0]>=0&&during[0]<=during[1]&&during[1]<=physics.duration))
      throw Error("Grip interval must lie within the shot");
    locks.set(id,grip);
  }
  let time=NaN,pose:Pose,anchors:V[]=[];
  function prepare(t:number){
    if(time===t)return;
    pose=act.pose(t);
    const j=pose.joints;
    anchors=columns.map(({u,dx,dz})=>{
      if(custom){
        const p=custom(u,t,pose);
        if(p.length!==3||!p.every(Number.isFinite))throw Error("Invalid mount vertex at u="+u);
        return [p[0],p[1],p[2]];
      }
      if(wrap)return local(j,"hips",j.waist,dx*(hips*.5+.056*k+ease),0,dz*(.124*k+ease));
      return local(j,"chest",j.sternum,(u-.5)*shoulders,.018*k,-.101*k-ease);
    });
    time=t;
  }
  function mount(t:number,u:number):V{
    if(!(u>=0&&u<=1))throw Error("Expected a mount coordinate in [0,1]");
    prepare(t);
    const a=Math.min(x-1,Math.floor(u*x));
    return between(anchors[a],anchors[(a+1)%width],u*x-a);
  }
  function cut(u:number,v:number,t:number):V{
    prepare(t);
    const i=Math.round(u*x)%width,{drop,dx,dz,wave}=columns[i],p=anchors[i];
    const frame=wrap?"hips":"chest",j=pose.joints;
    // Open rapidly over the seat. A straight waist-to-floor cone cuts
    // through the thighs even when the hem has ample walking room.
    const dart=wrap?.054*k*(1-Math.exp(-drop*v/(.075*k)))*(1-v):0;
    const spread=wrap?((flare+wave)*v+dart)*dx:(2*u-1)*flare*v;
    const depth=wrap?((flare+wave)*v+dart)*dz:-wave*v;
    const tail=wrap?((1-dz)*.5)**3:1;
    const q=move(move(p,j[frame+"X"],spread),j[frame+"Z"],depth-train*tail*v*v);
    q[1]-=drop*v;
    return q;
  }
  function pin(u:number,v:number,t:number){
    if(v===0)return mount(t,u);
    const grip=locks.get(key(u,v)),range=grip?.during;
    if(!grip||range&&(t+1e-9<range[0]||t>range[1]+1e-9))return null;
    prepare(t);
    if(typeof grip.at==="function")return grip.at(t,pose);
    const point=pose.joints[grip.at];
    if(!Array.isArray(point))throw Error("Unknown actor marker "+grip.at);
    return point;
  }
  const fabric:ClothOptions={substeps:2,iterations:5,...physics,cells,wrap,
    rest:(u,v)=>cut(u,v,0),pin,
    guide:follow?{hz:follow,at:(u,v,t)=>{
      const p=cut(u,v,t);
      return guide?guide(u,v,t,p,pose):p;
    }}:undefined,
    bodies:t=>{
      const guards=wardrobeBodies(act,t);
      return bodies?bodies(t,guards,act.pose(t)):guards;
    }};
  const pickup=action?liftCloth(fabric,action):undefined;
  const motion=pickup?.motion??cloth(fabric);
  /** Re-evaluate prescribed targets against the material, at output samples. */
  function pinError(t:number){
    let error=0;
    if(pickup&&pickup.grip(t).holding)error=pickup.contact(t);
    for(const {u} of columns)error=Math.max(error,distance(mount(t,u),motion.point(t,u,0)));
    for(const {uv:[u,v]} of grips){
      const p=pin(u,v,t);
      if(p)error=Math.max(error,distance(p,motion.point(t,u,v)));
    }
    return error;
  }
  function limits({strain=.12,body=.001,self=.001,pin=.0001}:WardrobeLimits={}){
    if(![strain,body,self,pin].every(n=>Number.isFinite(n)&&n>=0))throw Error("Use finite nonnegative wardrobe limits");
    const worst=motion.worst;
    let error=0;
    for(const r of motion.bake.reports)error=Math.max(error,pinError(r.time));
    const failures:string[]=[];
    if(motion.diagnostics&&!motion.diagnostics.ok)failures.push(motion.diagnostics.detail);
    if(motion.diagnostics&&motion.diagnostics.compression>strain)
      failures.push("swept compression "+motion.diagnostics.compression+", increase substeps");
    if(error>pin)failures.push("attachment "+error+" m, match actor and garment fps");
    if(worst.strain>strain){
      const e=worst.strainAt!;
      failures.push("strain "+worst.strain+" on UV ["+e.a+"] to ["+e.b+"] at "+e.time+" s, add fabric, soften guide or approach grips gradually");
    }
    if(worst.body>body)failures.push("body shortfall "+worst.body+" m, increase ease or adjust proxies");
    if(physics.self===false)failures.push("self-contact disabled");
    else if(worst.self>self)failures.push("fold shortfall "+worst.self+" m, reduce pleat depth or increase substeps");
    return {ok:!failures.length,pin:error,strain:worst.strain,body:worst.body,
      self:physics.self===false?null:worst.self,detail:[...failures,worst.detail].join(". ")};
  }
  return {...motion,mount,pinError,limits,pickup,
    part:(name:string,makeBuffer:typeof buffer,style:ClothStyle)=>clothPart(name,motion,makeBuffer,style)};
}
