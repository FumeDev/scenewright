/** Pose an actor from planted sole, palm, finger or wrist goals in world space.
 * Y up, +Z forward. An actor facing us has their right on screen left. */
import {reach} from "scenewright/contact";
import {quaternion,transformPoint,type Frame,type Quaternion,type Rotation,type Vec3 as V} from "scenewright/character";
import {handRig,type HandPose,type Digit} from "scenewright/anatomy";
import {puppet,type Markers} from "scenewright/puppet";

const sides=["left","right"] as const;
type Side=typeof sides[number];
type Effector=`${Side}Hand`|`${Side}Foot`;
const scale=(v:V,k:number):V=>[k*v[0],k*v[1],k*v[2]];
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const length=(v:V)=>Math.hypot(...v);
const clip=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v));
const mix=(a:V,b:V,t:number):V=>add(scale(a,1-t),scale(b,t));
const zero:V=[0,0,0];
const rotate=(q:Quaternion,v:V)=>transformPoint({rotation:q,position:zero},v);
const times=([a,b,c,d]:Quaternion,[x,y,z,w]:Quaternion):Quaternion=>
  [d*x+a*w+b*z-c*y,d*y+b*w+c*x-a*z,d*z+c*w+a*y-b*x,d*w-a*x-b*y-c*z];
const location=(v:V)=>v?.length===3&&v.every(Number.isFinite);
const point=(position:V,rotation:Quaternion,delta:V)=>add(position,rotate(rotation,delta));
const distance=(a:V,b:V)=>length(sub(a,b));
/** Rotate one direction to another without twisting the forearm. */
function align(u:V,v:V):Quaternion{
  const a=scale(u,1/length(u)),b=scale(v,1/length(v));
  const q:Quaternion=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0],1+a[0]*b[0]+a[1]*b[1]+a[2]*b[2]];
  if(length(q.slice(0,3) as V)<1e-8&&q[3]<1e-8)
    return quaternion(Math.abs(a[0])<.75?[0,-a[2],a[1],0]:[-a[1],a[0],0,0]);
  return quaternion(q);
}
type Goal = {
  /** World-space point, metres. */
  at:V;
  /** World-space side of bending, not a direction vector. */
  pole?:V;
  /** Whole end effector in world space, Euler degrees or quaternion. */
  turn?:Rotation;
  /** A free gesture may be clamped without moving the trunk. Default true. */
  lock?:boolean;
};
export type FootGoal=Goal&{
  /** Which point of the foot is planted. Default sole below the ankle. */
  anchor?:"sole"|"toe"|"heel";
  /** Lift individual toe chains relative to the sole, degrees, big toe first.
   * Used by skeleton figures. The "toe" plant still refers to the shoe sole. */
  toes?:number|[number,number,number,number,number];
};
export type HandGoal=Goal&Pick<HandPose,"curl"|"spread"|"oppose"|"rotate">&{
  /** Wrist by default. Palm is a point .073 m up the hand and .014 m forward,
   * scaled with height. A local offset is in metres. */
  anchor?:"palm"|"wrist"|`${Digit}Tip`|V;
};
export interface ActorPose {
  /** Requested pelvis centre. Default [0,.932,0] scaled with height. */
  hips?:V;
  /** Pelvis rotation in world space. Euler order Y·X·Z or XYZW quaternion. */
  turn?:Rotation;
  /** Relative rotation of upper trunk and head. */
  chest?:Rotation;
  head?:Rotation;
  /** Jaw opening degrees. */
  jaw?:number;
  /** Left and right shoulder girdle rotations around the sternum. Relative
   * to chest. Use small values to protract a shoulder or raise a clavicle. */
  scapula?:Partial<Record<Side,Rotation>>;
  leftFoot?:V|FootGoal;
  rightFoot?:V|FootGoal;
  leftHand?:V|HandGoal;
  rightHand?:V|HandGoal;
  /** Maximum pelvis translation to satisfy simultaneous planted limbs, metres.
   * Use zero to inspect an authored pose exactly. Default .20 × body scale. */
  adjust?:number;
}
export interface ActorOptions {
  height?:number;
  /** Override lengths in metres. Lengths are fixed across the motion. */
  leg?:[thigh:number,shin:number];
  arm?:[upper:number,forearm:number];
  hips?:number;
  shoulders?:number;
}
function lengths(l:[number,number],lo:number,hi:number) {
  const radius=(angle:number)=>Math.sqrt(l[0]**2+l[1]**2+2*l[0]*l[1]*Math.cos(angle*Math.PI/180));
  return {inner:radius(hi),outer:radius(lo)};
}
type Task={
  id:Effector;origin:V;target:V;side:Side;arm:boolean;anchor:V;rotation:Quaternion;goal:Goal;
  off:V;pole:V;lengths:[number,number];inner:number;outer:number;hand?:HandPose;
};
type Notice={id:Effector;error:number;desired:V;actual:V;locked:boolean;angle:number};

/** Create a human proportions rig. A hard contact can move the pelvis inside
 * adjust. Impossible reaches clamp with a measured residual. No hidden stretch.
 * const body=actor({height:1.72}); const r=body.solve({leftFoot:[.12,0,0]});
 * r.joints.leftKnee, r.contacts.leftFoot.actual, r.error and r.detail are in
 * world units. Reach controls joint centres. Test visible pads separately.
 * body.perform("lead",t=>controls) also prepares a GPU marker table for surfaces. */
export function actor(options:ActorOptions={}) {
  const h=options.height??1.74,k=h/1.74;
  const leg=options.leg??[.445*k,.438*k],arm=options.arm??[.313*k,.272*k];
  const hips=options.hips??.188*k,shoulders=options.shoulders??.372*k;
  if(![k,...leg,...arm,hips,shoulders].every(v=>v>0&&Number.isFinite(v)))throw Error("Use positive actor dimensions in metres");
  const dims={k,h,leg,arm,hips,shoulders,ankle:.075*k};
  const resting:V=[0,leg[0]+leg[1]+.049*k,0];
  const hands={left:handRig({side:"left",scale:k,forearm:0}),right:handRig({side:"right",scale:k,forearm:0})};
  function solve(input:ActorPose={}){
    const desired=input.hips??resting,adjust=input.adjust??.2*k;
    if(!location(desired)||!(Number.isFinite(adjust)&&adjust>=0))throw Error("Check pelvis position and adjustment range");
    const turns=quaternion(input.turn),chest=times(turns,quaternion(input.chest)),head=times(chest,quaternion(input.head));
    const pelvic=(x:number,y:number,z:number)=>rotate(turns,[x*k,y*k,z*k]);
    const torso=(x:number,y:number,z:number)=>rotate(chest,[x*k,y*k,z*k]);
    const waist=pelvic(0,.135,0);
    const clavicle=add(waist,torso(0,.373,0));
    const neck=add(clavicle,torso(0,.073,.009));
    const work:Task[]=[];
    for(const side of sides){
      const sign=side==="left"?1:-1;
      const foot=input[side+"Foot" as "leftFoot"|"rightFoot"];
      const footPos=add(desired,pelvic(sign*(.015+hips*.5/k),-resting[1]/k,.018));
      const step:FootGoal=Array.isArray(foot)?{at:foot}:foot??{at:footPos,lock:false};
      const orientation=step.turn?quaternion(step.turn):turns;
      const anchor:V=scale([0,-.075,step.anchor==="toe"?.172:step.anchor==="heel"?-.053:0],k);
      const off=rotate(orientation,anchor);
      work.push({id:side+"Foot" as Effector,side,arm:false,anchor,off,goal:step,rotation:orientation,
        origin:pelvic(sign*hips*.5/k,0,0),target:sub(step.at,off),pole:step.pole??add(desired,pelvic(sign*.17,-.43,.62)),
        lengths:leg,...lengths(leg,1,158)});
      const hand=input[side+"Hand" as "leftHand"|"rightHand"];
      const relaxed=add(desired,add(waist,torso(sign*(shoulders*.5/k+.055),-.177,.054)));
      const grip:HandGoal=Array.isArray(hand)?{at:hand}:hand??{at:relaxed,lock:false};
      const q=grip.turn?quaternion(grip.turn):times(chest,quaternion([180,sign*90,0]));
      const handPose:HandPose={turn:q,curl:grip.curl??.12,oppose:grip.oppose??.14,spread:grip.spread??2,rotate:grip.rotate};
      let local:V,reachOffset:V;
      if(typeof grip.anchor==="string"&&grip.anchor.endsWith("Tip")){
        reachOffset=hands[side].solve(handPose).point(grip.anchor);
        local=rotate([-q[0],-q[1],-q[2],q[3]],reachOffset);
      }else{
        local=Array.isArray(grip.anchor)?grip.anchor:grip.anchor==="palm"?scale([0,.073,.014],k):zero;
        reachOffset=rotate(q,local);
      }
      const scapula=times(chest,quaternion(input.scapula?.[side]));
      work.push({id:side+"Hand" as Effector,side,arm:true,goal:grip,hand:handPose,rotation:q,anchor:local,off:reachOffset,
        origin:add(clavicle,rotate(scapula,[sign*shoulders*.5,0,0])),target:sub(grip.at,reachOffset),
        pole:grip.pole??add(desired,add(clavicle,torso(sign*.46,-.35,-.48))),lengths:arm,...lengths(arm,1,154)});
    }
    for(const w of work)if(!location(w.target)||!location(w.pole))throw Error("Expected finite target and pole for "+w.id);
    let root=desired;
    // Project the shared root into all limb reach bands. Keep the best
    // simultaneous solution if the shells do not intersect.
    function miss(r:V){
      let e=0;
      for(const w of work)if(w.goal.lock!==false){
        const d=distance(add(r,w.origin),w.target);
        e=Math.max(e,d-w.outer,w.inner-d);
      }
      return e;
    }
    let best=miss(root),chosen=root;
    if(adjust>0&&best>1e-9)for(let it=0;it<48;it++){
      for(const w of work)if(w.goal.lock!==false){
        const diff=sub(w.target,add(root,w.origin)),d=length(diff);
        const err=d-clip(d,w.inner,w.outer);
        if(!err)continue;
        root=add(root,d>1e-10?scale(diff,err/d):[0,-err,0]);
        const delta=sub(root,desired),n=length(delta);
        if(n>adjust)root=add(desired,scale(delta,adjust/n));
      }
      const e=miss(root);
      if(e<best){chosen=root;best=e;}
      if(e<1e-8)break;
    }
    root=chosen;
    const eye=add(add(root,neck),rotate(head,scale([0,.107,.018],k)));
    const joints:Markers={hips:root,waist:add(root,waist),sternum:add(root,clavicle),neck:add(root,neck),head:eye};
    const frames:Record<string,Frame>={hips:{position:root,rotation:turns},chest:{position:joints.sternum,rotation:chest},head:{position:eye,rotation:head}};
    const contacts={} as Record<Effector,Notice>;
    const palms={} as Record<Side,HandPose>;
    const jaw=input.jaw??0;
    if(!(jaw>=0&&jaw<=39))throw Error("Jaw opening should be in 0–39 degrees");
    joints.jawOpen=[jaw*Math.PI/180,0,0];
    let com=scale(mix(root,joints.sternum,.53),.5);
    com=add(com,scale(eye,.08));
    for(const w of work){
      const {side,arm:isArm,target,inner,outer}=w;
      const origin=add(root,w.origin);
      const delta=sub(target,origin),d=length(delta);
      const aim=d>1e-9?add(origin,scale(delta,clip(d,inner,outer)/d)):add(origin,[0,-inner,0]);
      const r=reach({root:origin,target:aim,pole:w.pole,lengths:w.lengths});
      const j=r.elbow,end=r.end,contact=add(end,w.off);
      const [a,b]=w.lengths;
      const angle=Math.acos(clip((distance(origin,end)**2-a*a-b*b)/(2*a*b),-1,1))*180/Math.PI;
      contacts[w.id]={id:w.id,error:distance(contact,w.goal.at),actual:contact,desired:w.goal.at,locked:w.goal.lock!==false,angle};
      if(isArm){
        if(!w.goal.turn&&length(w.off)<1e-9){
          w.rotation=times(align(rotate(w.rotation,[0,1,0]),sub(end,j)),w.rotation);
          w.hand={...w.hand,turn:w.rotation};
        }
        joints[side+"Shoulder"]=origin;joints[side+"Elbow"]=j;joints[side+"Wrist"]=end;
        frames[side+"Blade"]={position:origin,rotation:times(chest,quaternion(input.scapula?.[side]))};
        joints[side+"Palm"]=point(end,w.rotation,scale([0,.073,.014],k));
        palms[side]={...w.hand,wrist:end};
        frames[side+"Hand"]={position:end,rotation:w.rotation};
        const hand=hands[side].solve(palms[side]);
        for(const name of Object.keys(hands[side].marks))if(name!=="wrist"){
          const key=side+name[0].toUpperCase()+name.slice(1);
          joints[key]=hand.point(name);
        }
        com=add(com,scale(mix(j,origin,.29),.05));
      }else{
        frames[side+"Foot"]={position:end,rotation:w.rotation};
        joints[side+"Hip"]=origin;joints[side+"Knee"]=j;joints[side+"Ankle"]=end;
        joints[side+"Sole"]=point(end,w.rotation,scale([0,-.075,0],k));
        joints[side+"Heel"]=point(end,w.rotation,scale([0,-.075,-.053],k));
        joints[side+"Toe"]=point(end,w.rotation,scale([0,-.075,.172],k));
        const toes=(w.goal as FootGoal).toes??0;
        for(let digit=0;digit<5;digit++){
          const lift=typeof toes==="number"?toes:toes[digit];
          if(!Number.isFinite(lift)||lift< -52||lift>85)throw Error("Toe lift should be in -52..85 degrees");
          const sign=side==="left"?1:-1,prefix=side+"Toe"+digit;
          const x=(digit-2)*.018*sign,z=.108-.0012*digit*digit;
          let m=point(end,w.rotation,scale([x,-.061,z],k));
          joints[prefix+"Base"]=m;
          const total=.054-.0011*digit*digit;
          for(const [b,portion] of [.51,.26,.23].entries()){
            const angle=(lift*(1-.15*b)-4)*Math.PI/180;
            m=point(m,w.rotation,scale([0,Math.sin(angle),Math.cos(angle)],k*portion*total));
            joints[prefix+(b===2?"Tip":"Link"+b)]=m;
          }
        }
        com=add(com,scale(mix(j,origin,.31),.16));
      }
    }
    joints.mass=com;
    for(const [id,frame] of Object.entries(frames)){
      joints[id+"X"]=rotate(frame.rotation,[1,0,0]);
      joints[id+"Y"]=rotate(frame.rotation,[0,1,0]);
      joints[id+"Z"]=rotate(frame.rotation,[0,0,1]);
    }
    const errors=Object.values(contacts).filter(c=>c.locked).sort((a,b)=>b.error-a.error);
    const error=errors[0]?.error??0,shift=distance(root,desired);
    const detail=(errors.length?errors.map(c=>c.id+" "+(1000*c.error).toFixed(2)+" mm").join(", "):"No locked targets")+
      ". Pelvis adjusted "+(shift*1000).toFixed(2)+" mm.";
    return {joints,contacts,frames,hands:palms,shift,error,detail};
  }
  function perform(name:string,controls:(t:number)=>ActorPose) {
    let t0=-Infinity,row:ReturnType<typeof solve>;
    function pose(t:number) {
      if(t!==t0){row=solve(controls(t));t0=t;}
      return row;
    }
    const rig=puppet(name,t=>pose(t).joints);
    const check=(t:number)=>{
      const r=pose(t);
      if(!Object.values(r.contacts).some(c=>c.locked))return null;
      return {error:r.error,detail:r.detail};
    };
    return {rig,pose,check,name,dims,hands};
  }
  return {dims,resting,solve,perform,hands};
}
export type Performance=ReturnType<ReturnType<typeof actor>["perform"]>;
