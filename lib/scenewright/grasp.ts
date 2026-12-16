/** Hand poses around material, with a common anchor for both the prop and actor.
 * The grip stays fixed relative to the palm while the arm and wrist move.
 * Always check the rendered skin as well as the underlying bone targets. */
import {handRig,type Digit,type HandPose} from "scenewright/anatomy";
import {quaternion,slerp,transformPoint,type Rotation,type Quaternion,type Vec3 as V} from "scenewright/character";
import type {HandGoal} from "scenewright/actor";
import {reach} from "scenewright/contact";

type Side="left"|"right";
const I:Quaternion=[0,0,0,1];
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,k:number):V=>[a[0]*k,a[1]*k,a[2]*k];
const norm=(a:V)=>Math.hypot(...a);
const unit=(a:V)=>mul(a,1/norm(a));
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const rotate=(q:Rotation,v:V)=>transformPoint({position:[0,0,0],rotation:quaternion(q)},v);
const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x));
const product=([a,b,c,d]:Quaternion,[x,y,z,w]:Quaternion):Quaternion=>
  [d*x+a*w+b*z-c*y,d*y+b*w+c*x-a*z,d*z+c*w+a*y-b*x,d*w-a*x-b*y-c*z];
const inv=([x,y,z,w]:Quaternion):Quaternion=>[-x,-y,-z,w];
function rotateTo(u:V,v:V){
  const a=unit(u),b=unit(v);
  if(dot(a,b)<-.9999999)return quaternion([...unit(cross(a,Math.abs(a[2])>.9?[1,0,0]:[0,0,1])),0]);
  return quaternion([...cross(a,b),1+dot(a,b)]);
}
const digits:Digit[]=["index","middle","ring","little"];

/** Place a grip in world space. bar is the handle direction, palm points
 * from the hand towards it. They need not be perpendicular. */
export function gripTurn(bar:V,palm:V):Quaternion{
  if(![bar,palm].every(a=>a?.length===3&&a.every(Number.isFinite))||norm(cross(bar,palm))<1e-9)
    throw Error("Supply a handle direction and a nonparallel palm direction");
  const x=unit(bar),y=unit(cross(palm,x));
  const q=rotateTo([1,0,0],x);
  const up=rotate(q,[0,1,0]);
  const a=Math.atan2(dot(x,cross(up,y)),dot(up,y))*.5;
  return product([...mul(x,Math.sin(a)),Math.cos(a)],q);
}

interface Settings {
  /** Same scale as handRig or actor().dims.k. */
  scale?:number;
  /** Extra forearm length in the standalone hand mesh. */
  forearm?:number;
  /** Choose what is drawn at each tip. For actor hands without a skin use
   * "suit" or "skeleton". For a skinned hand use "skin". */
  tips?:"skin"|"suit"|"skeleton";
  /** Extra radial margin, metres. Calibrate against the final skin resolution. */
  margin?:number;
}
function build(side:Side,settings:Settings){
  const {scale=1,tips="skin"}=settings;
  const rig=handRig({side,scale,forearm:settings.forearm}),s=side==="left"?-1:1;
  const mark=(name:string)=>rig.marks[name].at;
  const vector=(id:Digit,j:number)=>sub(mark(id+(j===2?"Tip":j+1)),mark(id+j));
  const tip=tips==="suit"?.0076*scale:tips==="skeleton"?.00208*scale:0;
  const thumbTip=tips==="suit"?.0076*1.18*scale:tips==="skeleton"?.0027*scale:0;
  function thumb(target:V,approach:V) {
    const a=vector("thumb",0),b=vector("thumb",1),c=vector("thumb",2);
    const root=mark("thumb0");
    const pole=mul([.091*s,.044,.046],scale);
    // Vary terminal approach just enough to reach with constant length.
    let dir=unit(approach),end=sub(target,mul(dir,norm(c)));
    for(let i=0;i<=60&&norm(sub(end,root))>norm(a)+norm(b)-.0002*scale;i++){
      const t=(i+1)/61;
      dir=unit(add(mul(unit(approach),1-t),mul(unit(sub(target,root)),t)));
      end=sub(target,mul(dir,norm(c)));
    }
    const p=reach({root,target:end,pole,lengths:[norm(a),norm(b)]});
    if(p.error>.00001*scale)throw Error("Thumb cannot reach this grasp. Reduce the requested gap or diameter");
    const q0=rotateTo(a,sub(p.elbow,root));
    const q1=rotateTo(b,sub(p.end,p.elbow));
    const q2=rotateTo(c,dir);
    return {thumb0:q0,thumb1:product(inv(q0),q1),thumb2:product(inv(q1),q2)};
  }
  function result(anchor:V,rotateMap:Record<string,Rotation>,relaxed:Partial<Record<Digit,number>>,start:Record<string,Rotation>={},
    refine?:(closed:number)=>Record<string,Rotation>) {
    function gesture(closed=1):HandPose{
      if(!(closed>=0&&closed<=1))throw Error("Grip closure should be between 0 and 1");
      return {rotate:{...Object.fromEntries(Object.entries(rotateMap).map(([name,q])=>[name,slerp(start[name]??I,q,closed)])),...refine?.(closed)},
        curl:relaxed,spread:1.2};
    }
    function goal(at:V,turn:Rotation=I,closed=1):HandGoal{
      return {at,turn,anchor,...gesture(closed)};
    }
    function pose(at:V,turn:Rotation=I,closed=1):HandPose{
      return {...gesture(closed),wrist:sub(at,rotate(turn,anchor)),turn};
    }
    return {rig,anchor,pose,goal,gesture};
  }
  return {s,scale,tips,rig,mark,vector,tip,thumbTip,thumb,result};
}

/** Grip a thin object between index and thumb. Axis through both tips is
 * local +Y, palm faces +Z. Both tips target their own side of the gap.
 * g.goal(at,turn,closure) for actor or g.pose(...) for handRig. */
export function pinch(side:Side,options:Settings&{gap?:number}={}) {
  const h=build(side,options),{scale,rig,tip,thumbTip}=h;
  const gap=(options.gap??.001*scale)+2*(options.margin??0);
  if(!(gap>=0&&gap<=.02*scale))throw Error("Use a pinch gap within 0–20 mm times hand scale");
  const finger:Record<string,Rotation>={index0:[49,0,0],index1:[88,0,0],index2:[35,0,0]};
  const p=rig.solve({rotate:finger}).point("indexTip");
  const anchor=sub(p,[0,tip+gap*.5,0]);
  const target=sub(anchor,[0,thumbTip+gap*.5,0]);
  const map={...finger,...h.thumb(target,[0,1,0])};
  // Rotating straight from the open pose sweeps the thumb through the held
  // point just before contact. Close from below with a small lateral arc.
  const close=(c:number)=>{
    const u=1-c;
    const touch=add(target,mul([.023*h.s*u,-.016*u,-.005*u],scale));
    return h.thumb(touch,[-.36*h.s*u,1,.23*u]);
  };
  const grip=h.result(anchor,map,{middle:.29,ring:.38,little:.46},{},close);
  return {...grip,gap};
}

/** Wrap the fingers around a cylinder along the local X axis. A tangent
 * construction chooses flexion independently for each segment. The opposed
 * thumb is solved to the near side of the cylinder. The clearance reported
 * by study() uses rounded proxies, excluding the webbing and thumb.
 * g.goal(barCenter,gripTurn(axis,inward),amount) for an actor.
 * g.pose(...) for a single hand. */
export function handleGrip(side:Side,options:Settings&{radius:number}) {
  const h=build(side,options),{scale:k,tips,mark,vector}=h;
  const r=options.radius;
  if(!(r>=.008*k&&r<=.034*k))throw Error("Use a handle radius of 8 to 34 mm times hand scale");
  const skin=tips==="skin";
  const extra=options.margin??0;
  if(!Number.isFinite(extra)||Math.abs(extra)>.004*k)throw Error("Use a grip margin within 4 mm times hand scale");
  const pad=(d:number,j:number)=>(skin?[.0094,.0086,.0075][j]+[.00055,.00065,.00011,.00034][d]:
    tips==="suit"?.0096-.001*j:.0043-.00035*j)*(d===3?.85:1)*k+extra;
  const center:V=[0,.09*k,r+(tips==="skeleton"?.009:.018)*k];
  const map:Record<string,Rotation>={};
  for(const [d,id] of digits.entries()){
    let point=mark(id+"0"),angle=0;
    for(let j=0;j<3;j++){
      const v=vector(id,j),delta=sub(center,point),distance=Math.hypot(delta[1],delta[2]);
      const aim=Math.atan2(delta[2],delta[1])-Math.asin(Math.min(1,(r+pad(d,j))/distance));
      const base=Math.atan2(v[2],v[1]);
      const turn=clamp(((aim-base-angle+Math.PI*3)%(Math.PI*2))-Math.PI,
        -.12,[78,104,79][j]*Math.PI/180);
      angle+=turn;
      map[id+j]=[turn*180/Math.PI,0,0];
      point=add(point,rotate([angle*180/Math.PI,0,0],v));
    }
  }
  const a=.51,off=r+h.thumbTip+(skin?.001:.0005)*k+extra;
  const thumbGoal=add(center,[.018*k*h.s,-off*Math.cos(a),off*Math.sin(a)]);
  Object.assign(map,h.thumb(thumbGoal,[-.43*h.s,.89,-.38]));
  const grip=h.result(center,map,{},{thumb0:[29,-31*h.s,-32*h.s]});
  function study(closed=1){
    const hand=h.rig.solve(grip.gesture(closed));
    return digits.map((id,d)=>{
      let gap=Infinity;
      for(let j=0;j<3;j++){
        const a=sub(hand.point(id+j),center),b=sub(hand.point(id+(j===2?"Tip":j+1)),center);
        a[0]=b[0]=0;
        const ab=sub(b,a),t=clamp(-dot(a,ab)/dot(ab,ab),0,1);
        gap=Math.min(gap,norm(add(a,mul(ab,t)))-r-pad(d,j));
      }
      return {digit:id,gap};
    });
  }
  return {...grip,study,radius:r};
}
