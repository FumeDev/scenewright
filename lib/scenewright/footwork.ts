/** Contact-led travel for actor(). World metres and seconds, facing +Z.
 * Place a few route keys. Feet alternate at distance stations, with
 * independent heel strikes, support, toe pivots and clearance arcs. */
import type {actor,ActorPose,HandGoal,FootGoal} from "scenewright/actor";
import {quaternion,slerp,transformPoint,type Vec3 as V,type Rotation} from "scenewright/character";
type Body=ReturnType<typeof actor>;
type Side="left"|"right";
type Window=[number,number];
const sides=["left","right"] as const;
const sign=(s:Side)=>s==="left"?1:-1;
const opposite=(s:Side):Side=>s==="left"?"right":"left";
const zero:V=[0,0,0],rad=Math.PI/180;
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,k:number):V=>[a[0]*k,a[1]*k,a[2]*k];
const len=(a:V)=>Math.hypot(...a);
const mix=(a:V,b:V,u:number)=>add(a,mul(sub(b,a),u));
const clip=(x:number,lo=0,hi=1)=>Math.min(hi,Math.max(lo,x));
const ease=(x:number)=>clip(x)**2*(3-2*clip(x));
const smooth=(x:number)=>clip(x)**3*(10-15*clip(x)+6*clip(x)**2);
const positive=(x:number)=>x>0&&Number.isFinite(x);
const dir=(yaw:number):V=>[Math.sin(yaw*rad),0,Math.cos(yaw*rad)];
const across=(yaw:number)=>dir(yaw+90);
const turn=(r:Rotation|undefined,p:V)=>transformPoint({position:zero,rotation:quaternion(r)},p);
const wrapped=(a:number)=>a-360*Math.floor((a+180)/360);
const softMin=(a:number,b:number,w:number)=>Math.min(a,b)-.25*w*clip(1-Math.abs(a-b)/w)**2;

export interface RouteKey {
  time:number;
  /** Support plane underneath the pelvis. Adjacent equal positions hold. */
  at:V;
  /** Degrees toward +X. Defaults to the neighboring path direction. */
  yaw?:number;
  /** Close both feet here before starting another walking sequence. */
  stop?:boolean;
  /** Fly from previous key to this key. The two key times are the actual
   * toe release and touchdown. Allow ~.4 s on either side to load and recover. */
  jump?:boolean;
}
export interface ActionCue {
  /** Full-weight hold interval. Ramps are outside it. */
  during:Window;
  /** Fade in and out in seconds, default .32 each. */
  fade?:number|Window;
  /** Sparse overrides of the walk, e.g. only head or rightHand. */
  pose:ActorPose|((t:number,base:ActorPose)=>ActorPose);
}
export interface FootworkOptions {
  route:RouteKey[];
  /** Desired distance to the other foot, metres. Default .56 at 1.74 m. */
  step?:number;
  /** Distance between the two footprint tracks. Default .17 at 1.74 m. */
  width?:number;
  first?:Side;
  /** Minimum mid-swing toe/heel clearance above interpolated ground. */
  lift?:number;
  arms?:"quiet"|"relaxed"|"drive";
  /** Overall swing multiplier. */
  swing?:number;
  /** Gravitational acceleration magnitude. Default 9.81. */
  gravity?:number;
  actions?:ActionCue[];
  /** Hand holds. A moving goal is evaluated at the current time during
   * approaches and releases too. Set turn for a fixed palm orientation. */
  holds?:{side:Side;during:Window;fade?:number|Window;goal:HandGoal|((t:number)=>HandGoal)}[];
}
interface Station {at:V;yaw:number;time:number}
interface Step extends Station {side:Side;lift:number;strike:number;push:number;heel:number;from:Station}
type Support={side:Side;anchor:"heel"|"sole"|"toe";at:V};
type Sample={pose:ActorPose;support:Support[];phase:number;speed:number;mass?:V};
type Block={start:number;end:number;sample:(t:number)=>Sample};

function curve(keys:Station[]){
  const slopes=keys.map((p,i)=>{
    const a=keys[i-1],b=keys[i+1];
    if(!a||!b)return zero;
    return p.at.map((x,j)=>{
      const u=(x-a.at[j])/(p.time-a.time),v=(b.at[j]-x)/(b.time-p.time);
      return u*v>0?2*u*v/(u+v):0;
    }) as V;
  });
  return (time:number):Station=>{
    const j=keys.findIndex(k=>k.time>time),i=j<0?keys.length-2:Math.max(0,j-1);
    const a=keys[i],b=keys[i+1],dt=b.time-a.time,u=clip((time-a.time)/dt);
    const at=add(mix(a.at,b.at,ease(u)),mul(sub(mul(slopes[i],1-u),mul(slopes[i+1],u)),dt*u*(1-u)));
    return {at,time,yaw:a.yaw+(b.yaw-a.yaw)*ease(u)};
  };
}

/** Build once, sample in arbitrary order. perform(name) supplies a figure()
 * performance. audit(t) checks actual planted markers and COM, including
 * overrides. Inspect steps and jumps to sync props, sound and the camera. */
export function footwork(body:Body,options:FootworkOptions){
  const {route,arms="relaxed",first="left",gravity=9.81,swing=1}=options;
  const {k,hips,leg,shoulders,arm}=body.dims;
  const {step=.56*k,width=.17*k,lift=.071*k}=options;
  const legLength=leg[0]+leg[1],standing=body.resting[1];
  if(route.length<2||![step,width,lift,gravity].every(positive)||!(swing>=0&&Number.isFinite(swing)))
    throw Error("footwork: supply at least two keys and positive step, width, lift and gravity");
  const keys:Station[]=[];
  route.forEach(({at,time,yaw,jump},i)=>{
    if(at?.length!==3||!at.every(Number.isFinite)||!Number.isFinite(time)||time<0||i&&time<=route[i-1].time||
       yaw!==undefined&&!Number.isFinite(yaw)||!i&&jump)
      throw Error("footwork: invalid XYZ, yaw or increasing key time at route["+i+"]");
    let d=zero;
    for(let j=i+1;j<route.length&&Math.hypot(d[0],d[2])<1e-8;j++)d=sub(route[j].at,at);
    if(i&&Math.hypot(d[0],d[2])>1e-8&&!route[i].stop&&!jump){
      const prev=sub(at,route[i-1].at);
      if(len(prev)>0&&len(add(mul(prev,1/len(prev)),mul(d,1/len(d))))>1e-6)
        d=add(mul(prev,1/len(prev)),mul(d,1/len(d)));
    }
    const last=keys[i-1]?.yaw??0;
    const heading=yaw??(Math.hypot(d[0],d[2])<1e-8?last:Math.atan2(d[0],d[2])/rad);
    keys.push({at,time,yaw:last+wrapped(heading-last)});
  });
  const steps:Step[]=[],blocks:Block[]=[],jumps:{takeoff:number;landing:number;origin:V;velocity:V}[]=[];
  const print=(p:Station,side:Side):Station=>({...p,at:add(p.at,mul(across(p.yaw),sign(side)*width/2)),yaw:p.yaw+sign(side)*4});
  // Convert all pivots to the same sole effector before blending. A heel
  // has negative Z, a toe positive Z. A positive pitch lifts the heel.
  function pivot(p:Station,side:Side,pitch:number){
    const offset=(pitch<0?-.053:pitch>0?.172:0)*k;
    const at=add(p.at,mul(dir(p.yaw),offset));
    const rotation:V=[pitch,p.yaw,0];
    const foot:FootGoal={at:sub(at,turn(rotation,[0,0,offset])),turn:rotation};
    const support:Support={at,side,anchor:pitch<0?"heel":pitch>0?"toe":"sole"};
    return {foot,support};
  }
  function hand(pose:ActorPose,side:Side,angle:number,flex:number){
    const s=sign(side),root=pose.hips!;
    const clavicle=add(root,turn(pose.turn,[0,.135*k,0]));
    const local=(v:V)=>add(clavicle,turn(pose.turn,turn(pose.chest,v)));
    const a=angle*rad,b=(angle+flex)*rad;
    const elbow=add([s*shoulders/2,.373*k,0],mul([s*.135,-Math.cos(a)*.99085,Math.sin(a)*.99085],arm[0]));
    const wrist=add(elbow,mul([s*.017,-Math.cos(b)*.99985,Math.sin(b)*.99985],arm[1]));
    const goal:HandGoal={at:local(wrist),pole:local(elbow),lock:false,curl:arms==="drive"?.58:.23};
    if(side==="left")pose.leftHand=goal;else pose.rightHand=goal;
  }
  const bend=arms==="drive"?76:arms==="quiet"?13:25;
  function stance(p:Station,lower=0,lean=0,pitch=0,forward=0,reach=0):Sample{
    const pose:ActorPose={hips:add(add(p.at,[0,standing-lower,0]),mul(dir(p.yaw),forward)),
      turn:[0,p.yaw,0],chest:[lean,0,0],head:[-.73*lean,0,0],adjust:0};
    const support:Support[]=[];
    for(const side of sides){
      const q=pivot(print(p,side),side,pitch);
      if(side==="left")pose.leftFoot=q.foot;else pose.rightFoot=q.foot;
      support.push(q.support);
      hand(pose,side,-.39*bend+reach,bend);
    }
    return {pose,support,phase:0,speed:0};
  }

  function walk(points:Station[]){
    const start=points[0].time,end=points[points.length-1].time;
    if(end<=start)throw Error("footwork: leave time to load or recover around the jump near "+start+"s");
    const path=curve(points),count=Math.max(40,Math.ceil((end-start)*80));
    if(count>100000)throw Error("footwork: split very long routes into shorter sections");
    const times=[start],lengths=[0];
    let previous=path(start);
    for(let i=1;i<=count;i++){
      const t=start+(end-start)*i/count,q=path(t);
      times.push(t);
      lengths.push(lengths[i-1]+Math.hypot(len(sub(q.at,previous.at)),.28*k*rad*(q.yaw-previous.yaw)));
      previous=q;
    }
    const distance=lengths[count];
    if(distance<1e-7){blocks.push({start,end,sample:()=>stance(points[0])});return;}
    // Shorter end strides leave time to accelerate and bring the feet together.
    const strides=Math.max(1,Math.round(distance/step+.46));
    if(!(strides<=10000))throw Error("footwork: check step and route dimensions in metres");
    const stations:Station[]=[];
    for(let j=0;j<=strides;j++){
      const s=j===0?0:j===strides?distance:distance*(j-.23)/(strides-.46);
      const i=Math.max(1,lengths.findIndex(v=>v>=s));
      stations.push(path(times[i-1]+(times[i]-times[i-1])*(s-lengths[i-1])/(lengths[i]-lengths[i-1])));
    }
    const travel=distance/strides,energy=clip(travel/(.43*k)),perFoot:{left:Step[];right:Step[]}={left:[],right:[]};
    const spots={left:print(stations[0],"left"),right:print(stations[0],"right")};
    const sideAt=(i:number)=>i%2?first:opposite(first);
    const between=(i:number,u:number)=>stations[i].time+(stations[i+1].time-stations[i].time)*u;
    for(let i=1;i<=strides+1;i++){
      const side=sideAt(i),dest=print(stations[Math.min(strides,i)],side);
      const last=i===strides+1;
      const off=i===1?between(0,.08):between(i-2,i===2?.72:i===strides+1?.44:.61);
      const strike=last?between(strides-1,.94):between(i-1,i===1?(strides===1?.41:.55):i===strides?.26:.39);
      const event:Step={...dest,side,from:spots[side],lift:off,strike,
        push:i===1?0:energy*(last?20:34),heel:last?0:energy*13};
      // A single short stride also needs a swing interval for the trailing foot.
      if(strides===1&&last)event.lift=between(0,.55);
      spots[side]=dest;steps.push(event);perFoot[side].push(event);
    }
    function footAt(side:Side,t:number){
      const list=perFoot[side];
      const upcoming=list.findIndex(s=>s.strike>t);
      const next=list[upcoming],prev=list[upcoming<0?list.length-1:upcoming-1];
      if(next&&t>next.lift){
        const a=pivot(next.from,side,next.push).foot,b=pivot(next,side,-next.heel).foot;
        const u=clip((t-next.lift)/(next.strike-next.lift)),v=ease(u);
        const pitch=next.push*(1-ease(u/.84))-next.heel*ease((u-.37)/.63)+energy*18*Math.sin(Math.PI*ease(u/.72))**2;
        const yaw=next.from.yaw+(next.yaw-next.from.yaw)*v;
        const at=mix(a.at,b.at,v);
        at[1]=next.from.at[1]+(next.at[1]-next.from.at[1])*v+
          -k*softMin(-.172*Math.sin(pitch*rad),.053*Math.sin(pitch*rad),.012*Math.max(1e-8,Math.sin(Math.PI*u)**2))+lift*energy*Math.sin(Math.PI*u)**2;
        const foot:FootGoal={at,turn:[pitch,yaw,0],lock:false};
        return {foot,support:undefined};
      }
      const p=prev??next.from;
      const stanceTime=(next?.lift??end)-(prev?.strike??start);
      const heel=prev?prev.heel*(1-ease((t-prev.strike)/Math.min(.135,stanceTime*.34))):0;
      const push=next?next.push*(1-ease((next.lift-t)/Math.min(.19,stanceTime*.45))):0;
      return pivot(p,side,push-heel);
    }
    function sample(t:number):Sample{
      const pos=path(t),v=sub(path(t+.02).at,path(t-.02).at),speed=len(v)/.04;
      const acceleration=mul(sub(add(path(t+.085).at,path(t-.085).at),mul(pos.at,2)),1/.085**2);
      const section=stations.findIndex(p=>p.time>=t);
      const i=clip(section<0?strides:section,1,strides);
      const a=stations[i-1].time,b=stations[i].time;
      const u=clip((t-a)/(b-a)),dt=b-a;
      const left=i>1?2*dt/(b-stations[i-2].time):1;
      const right=i<strides?2*dt/(stations[i+1].time-a):1;
      const phase=i-1+ease(u)+u*(1-u)*((1-u)*left-u*right),angle=phase*Math.PI;
      const weight=energy*ease((t-start)/Math.min(.42,(end-start)*.34))*ease((end-t)/Math.min(.42,(end-start)*.34));
      const phaseSign=sign(first),sway=-phaseSign*Math.cos(angle)*weight;
      const twist=phaseSign*Math.sin(angle)*weight;
      const lean=clip((acceleration[0]*dir(pos.yaw)[0]+acceleration[2]*dir(pos.yaw)[2])*1.7,-8,12)*weight;
      const bank=-clip((acceleration[0]*across(pos.yaw)[0]+acceleration[2]*across(pos.yaw)[2])*2.5,-11,11)*weight;
      const root=add(pos.at,mul(across(pos.yaw),.043*k*sway));
      root[1]+=standing-k*weight*(.009+.051*Math.sin(angle)**2);
      const turnHip:V=[0,pos.yaw-6*twist,2.6*sway];
      const pose:ActorPose={hips:root,turn:turnHip,chest:[lean+3*weight,14*twist,bank-4*sway],head:[-.72*lean-2*weight,-6*twist,-.55*bank+1.5*sway],adjust:0};
      const support:Support[]=[];
      for(const side of sides){
        const q=footAt(side,t);
        if(side==="left")pose.leftFoot=q.foot;else pose.rightFoot=q.foot;
        if(q.support)support.push(q.support);
        const ankle=add(q.foot.at,turn(q.foot.turn,[0,.075*k,0]));
        const off=turn(turnHip,[sign(side)*hips*.5,0,0]);
        const horizontal=Math.hypot(root[0]+off[0]-ankle[0],root[2]+off[2]-ankle[2]);
        const ceiling=ankle[1]-off[1]+Math.sqrt(Math.max(0,(legLength-.008*k)**2-horizontal**2));
        root[1]=softMin(root[1],Math.max(ceiling,pos.at[1]+standing-.19*k),.012*k);
      }
      const drive=(arms==="quiet"?5:arms==="drive"?36:22)*swing*weight*phaseSign*Math.sin(angle-.21);
      for(const side of sides)hand(pose,side,-.39*bend-sign(side)*drive,bend+4*weight-sign(side)*drive*.19);
      return {pose,support,speed,phase};
    }
    blocks.push({start,end,sample});
  }

  const lead=.4,settle=.38;
  function jump(a:Station,b:Station){
    const start=a.time,end=b.time,T=end-start;
    const horizontal=sub(b.at,a.at);horizontal[1]=0;
    const gap=len(horizontal),offset=Math.min(.12*k,.16*gap);
    const advance=gap?mul(horizontal,offset/gap):zero;
    function shift(pose:ActorPose,dx:V){
      pose.hips=add(pose.hips!,dx);
      for(const side of sides){
        const h=(side==="left"?pose.leftHand:pose.rightHand) as HandGoal;
        h.at=add(h.at,dx);h.pole=add(h.pole!,dx);
      }
    }
    function load(u:number,landing:boolean){
      const wind=ease(u/.52),thrust=clip((u-.52)/.48)**2;
      const armWind=ease(u/.4),sweep=ease((u-.35)/.65);
      const q=stance(landing?b:a,k*(.139*wind-(landing?.151:.207)*thrust),25*wind-(landing?16:19)*ease((u-.45)/.55),
        (landing?18:27)*thrust,0,(landing?11:-24)*armWind+(landing?16:79)*sweep);
      shift(q.pose,mul(advance,(landing?-1:1)*thrust));
      return q;
    }
    const take=load(1,false),land=load(1,true),p=take.pose,q=land.pose;
    const origin=body.solve(p).joints.mass,target=body.solve(q).joints.mass;
    const velocity=add(mul(sub(target,origin),1/T),[0,.5*gravity*T,0]);
    jumps.push({takeoff:start,landing:end,origin,velocity});
    // Match both endpoint mass velocities without unplanting a toe.
    // Differentiate the rig mass with respect to pelvis translation once.
    // A short Hermite correction dies off at the deep crouch.
    function match(landing:boolean){
      const dt=landing?-settle:lead,h=1e-5;
      function mass(u:number,delta:V){
        const r=load(u,landing);shift(r.pose,delta);
        return body.solve(r.pose).joints.mass;
      }
      const base=landing?target:origin;
      const columns:V[]=[[h,0,0],[0,h,0],[0,0,h]];
      const J=columns.map(d=>mul(sub(mass(1,d),base),1/h));
      const tangent=mul(sub(base,mass(1-h,zero)),1/(h*dt));
      const need=sub(add(velocity,[0,landing?-gravity*T:0,0]),tangent);
      let diff=zero;
      for(let i=0;i<12;i++){
        const predicted=add(mul(J[0],diff[0]),add(mul(J[1],diff[1]),mul(J[2],diff[2])));
        diff=add(diff,mul(sub(need,predicted),.81));
      }
      return (u:number)=>{
        const m=load(u,landing),x=clip((u-.56)/.44);
        shift(m.pose,mul(diff,dt*.44*x*x*(x-1)));
        return m;
      };
    }
    const launch=match(false),recover=match(true);
    let depart=zero,arrive=zero;
    // Ease both sole velocities out of (and back into) a stationary toe
    // pivot. The correction vanishes with two derivatives within 40 ms.
    const release=(s:number)=>s*clip(1-s/Math.min(.04,T*.25))**3;
    function flight(t:number):Sample{
      if(t<=start)return launch(1+(t-start)/lead);
      if(t>=end)return recover(1-(t-end)/settle);
      const dt=t-start,u=dt/T,arc=Math.sin(Math.PI*u)**2;
      const mass=add(origin,mul(add(velocity,[0,-.5*gravity*dt,0]),dt));
      const yaw=a.yaw+(b.yaw-a.yaw)*ease(u);
      const pose:ActorPose={hips:mix(p.hips!,q.hips!,u),turn:[0,yaw,0],adjust:0,
        chest:[6+3*u+6*arc,0,0],head:[-.73*(6+3*u+6*arc),0,0]};
      for(const side of sides){
        const left=side==="left",f=(left?p.leftFoot:p.rightFoot) as FootGoal,g=(left?q.leftFoot:q.rightFoot) as FootGoal;
        const foot=mix(f.at,g.at,u),fix=sub(mul(depart,release(dt)),mul(arrive,release(T-dt)));
        const at=add(add(foot,fix),add(mul(dir(yaw),.09*k*arc*sign(side)),[0,.129*k*arc,0]));
        const goal:FootGoal={at,turn:slerp(f.turn!,g.turn!,ease(u)),lock:false};
        if(left)pose.leftFoot=goal;else pose.rightFoot=goal;
        hand(pose,side,-.39*bend+55-28*ease(u)+22*arc,bend);
      }
      // Uniform translation leaves all local IK geometry unchanged. Solve
      // once to remove the mass shift due to moving arms and tucked legs.
      const correction=sub(mass,body.solve(pose).joints.mass);
      pose.hips=add(pose.hips!,correction);
      for(const goal of [pose.leftFoot,pose.rightFoot,pose.leftHand,pose.rightHand] as FootGoal[]){
        goal.at=add(goal.at,correction);
        if(goal.pole)goal.pole=add(goal.pole,correction);
      }
      return {pose,support:[],phase:u,speed:len(add(velocity,[0,-gravity*dt,0])),mass};
    }
    // Translation of a planted leg changes the mass distribution too.
    // Differentiate through that coupling rather than easing the COM arc.
    const eps=Math.min(T*1e-5,1e-6);
    const toe=(t:number)=>body.solve(flight(t).pose).joints.leftToe;
    const A=toe(start),B=toe(end);
    for(let i=0;i<10;i++){
      const v0=mul(sub(toe(start+eps),A),1/eps),v1=mul(sub(B,toe(end-eps)),1/eps);
      depart=sub(depart,v0);arrive=sub(arrive,v1);
      if(Math.max(len(v0),len(v1))<1e-5)break;
    }
    blocks.push({start:start-lead,end:end+settle,sample:flight});
  }
  for(let i=0;i<keys.length-1;){
    if(route[i+1].jump){
      if(i&&route[i].jump)
        throw Error("footwork: insert a recovery and preparation pause between jumps");
      jump(keys[i],keys[i+1]);i++;continue;
    }
    const held=(i:number)=>len(sub(keys[i+1].at,keys[i].at))<1e-8&&keys[i].yaw===keys[i+1].yaw;
    let j=i+1;
    while(j+1<keys.length&&!route[j+1].jump&&!route[j].stop&&!held(j-1)&&!held(j))j++;
    const points=keys.slice(i,j+1).map(p=>({...p}));
    if(route[i].jump)points[0].time+=settle;
    if(route[j+1]?.jump)points[points.length-1].time-=lead;
    for(let s=1;s<points.length;s++)if(points[s].time<=points[s-1].time)
      throw Error("footwork: allow "+lead+"s to prepare before a jump and "+settle+"s after landing near key "+i);
    walk(points);i=j;
  }
  const cues:ActionCue[]=[...(options.actions??[])];
  for(const {side,goal,during,fade} of options.holds??[])cues.push({during,fade,pose:t=>{
    const g=typeof goal==="function"?goal(t):goal;
    return side==="left"?{leftHand:g}:{rightHand:g};
  }});
  const actions=cues.map(({during:[a,b],fade=.32,pose})=>{
    const [x,y]=typeof fade==="number"?[fade,fade]:fade;
    if(![a,b,x,y].every(Number.isFinite)||b<a||x<0||y<0)
      throw Error("footwork: check action times and nonnegative fade durations");
    if(jumps.some(j=>a-x<j.landing&&b+y>j.takeoff))
      throw Error("footwork: keep action ramps outside ballistic flight. Finish before takeoff or start after landing.");
    return {a,b,x,y,pose};
  });

  /** Blend in a common end-effector frame. Converting a palm or fingertip
   * goal to wrist space prevents an anchor switch from teleporting a hand. */
  function blend(p:ActorPose,change:ActorPose,u:number){
    const q={...p,...change};
    if(u>=1)return q;
    const out:ActorPose={...p};
    if(change.hips)out.hips=mix(p.hips!,change.hips,u);
    if(change.jaw!==undefined)out.jaw=(p.jaw??0)*(1-u)+change.jaw*u;
    for(const r of ["turn","chest","head"] as const)if(change[r])out[r]=slerp(p[r]??zero,change[r],u);
    if(change.adjust!==undefined)out.adjust=(p.adjust??0)*(1-u)+change.adjust*u;
    const x=body.solve(p),y=body.solve(q);
    for(const side of sides)for(const limb of ["Foot","Hand"] as const){
      const key=`${side}${limb}` as const;
      if(!change[key])continue;
      const goal=q[key]!,base=p[key]!;
      const a=Array.isArray(base)?{at:base}:base,b=Array.isArray(goal)?{at:goal}:goal;
      const joint=side+(limb==="Hand"?"Wrist":"Sole");
      const end=add(y.joints[joint],sub(y.contacts[key].desired,y.contacts[key].actual));
      const target={at:mix(x.joints[joint],end,u),turn:slerp(x.frames[key].rotation,y.frames[key].rotation,u),lock:b.lock};
      if(limb==="Foot"){
        const pole=(z:typeof x)=>add(z.joints.hips,turn(z.frames.hips.rotation,[sign(side)*.17*k,-.43*k,.62*k]));
        out[side==="left"?"leftFoot":"rightFoot"]={...target,pole:mix(a.pole??pole(x),b.pole??pole(y),u)};
      }
      else{
        const h0=a as HandGoal,h1=b as HandGoal;
        const f=(j:number,l:number)=>j*(1-u)+l*u;
        const curl=(h:HandGoal,d:"thumb"|"index"|"middle"|"ring"|"little")=>typeof h.curl==="number"?h.curl:h.curl?(h.curl[d]??0):.12;
        const finger=(d:Parameters<typeof curl>[1])=>f(curl(h0,d),curl(h1,d));
        const pole=(z:typeof x)=>add(z.joints.sternum,turn(z.frames.chest.rotation,[sign(side)*.46*k,-.35*k,-.48*k]));
        const rotate:Record<string,Rotation>={};
        for(const id of Object.keys({...h0.rotate,...h1.rotate}))
          rotate[id]=slerp(h0.rotate?.[id]??zero,h1.rotate?.[id]??zero,u);
        out[side==="left"?"leftHand":"rightHand"]={...target,rotate,
          curl:{thumb:finger("thumb"),index:finger("index"),middle:finger("middle"),ring:finger("ring"),little:finger("little")},
          spread:f(h0.spread??2,h1.spread??2),oppose:f(h0.oppose??.14,h1.oppose??.14),
          pole:mix(a.pole??pole(x),b.pole??pole(y),u)};
      }
    }
    return out;
  }
  let cachedTime=NaN,cached:Sample;
  function sample(t:number){
    if(!Number.isFinite(t))throw Error("footwork: finite time expected");
    if(t===cachedTime)return cached;
    const block=blocks.find(b=>b.start<=t&&b.end>=t);
    const row=block?block.sample(t):stance(t<blocks[0].start?keys[0]:keys[keys.length-1]);
    for(const {a,b,x,y,pose} of actions){
      const u=t<a?(x?smooth((t-a+x)/x):0):t>b?(y?smooth((b+y-t)/y):0):1;
      if(u<=0)continue;
      const override=typeof pose==="function"?pose(t,row.pose):pose;
      row.pose=blend(row.pose,override,u);
      row.support=row.support.filter(s=>!(s.side==="left"?override.leftFoot:override.rightFoot));
    }
    cached=row;cachedTime=t;
    return row;
  }
  const controls=(t:number)=>sample(t).pose;
  const pose=(t:number)=>body.solve(controls(t));
  function measure(t:number,p:ReturnType<typeof pose>){
    const {support,mass}=sample(t);
    let slip=0;
    for(const s of support){
      const name=s.side+s.anchor[0].toUpperCase()+s.anchor.slice(1);
      slip=Math.max(slip,len(sub(p.joints[name],s.at)));
    }
    const ballistic=mass?len(sub(p.joints.mass,mass)):0;
    const lowest=Math.min(...sides.flatMap(side=>["Heel","Toe"].map(end=>p.joints[side+end][1])));
    const error=Math.max(p.error,slip,ballistic);
    return {error,slip,ballistic,lowest,detail:p.detail+" Planted drift "+(slip*1000).toFixed(3)+" mm. Flight residual "+(ballistic*1000).toFixed(3)+" mm."};
  }
  const audit=(t:number)=>measure(t,pose(t));
  /** Include each support transition and both endpoints. ground returns
   * world floor Y, or null at a gap. Unsupported counts planted samples
   * with no floor. Only specified contact markers are measured. */
  function scan({fps=60,during=[Math.min(keys[0].time,blocks[0].start),Math.max(keys[keys.length-1].time,blocks[blocks.length-1].end)],ground}:{
    fps?:number;during?:Window;ground?:(x:number,z:number,t:number)=>number|null
  }={}){
    const [start,end]=during,n=Math.ceil((end-start)*fps);
    if(!positive(fps)||!(end>=start)||!Number.isFinite(n)||n>100000)
      throw Error("footwork scan: use positive fps and at most 100000 intervals");
    const times=new Set<number>([start,end]);
    for(let i=1;i<n;i++)times.add(start+i/fps);
    for(const t of [...steps.flatMap(s=>[s.lift,s.strike]),...jumps.flatMap(j=>[j.takeoff,j.landing]),
                    ...actions.flatMap(c=>[c.a-c.x,c.a,c.b,c.b+c.y])])
      if(t>start&&t<end)times.add(t);
    let maxError=0,maxSlip=0,maxBallistic=0,maxSwingMiss=0,penetration=0,unsupported=0,peakWristSpeed=0;
    let worst:{time:number;detail:string}|undefined,prior:ReturnType<Body["solve"]>|undefined,lastTime=start;
    for(const t of [...times].sort((a,b)=>a-b)){
      const row=sample(t),p=pose(t),a=measure(t,p);
      if(a.error>maxError){
        maxError=a.error;worst={time:t,detail:a.detail};
      }
      maxSlip=Math.max(maxSlip,a.slip);maxBallistic=Math.max(maxBallistic,a.ballistic);
      for(const side of sides){
        const foot=p.contacts[side==="left"?"leftFoot":"rightFoot"];
        if(!foot.locked)maxSwingMiss=Math.max(maxSwingMiss,foot.error);
        if(prior&&t-lastTime>1e-8){
          const key=side+"Wrist";
          peakWristSpeed=Math.max(peakWristSpeed,len(sub(p.joints[key],prior.joints[key]))/(t-lastTime));
        }
        if(ground)for(const end of ["Heel","Toe"]){
          const [x,y,z]=p.joints[side+end],floor=ground(x,z,t);
          if(floor!==null){
            if(!Number.isFinite(floor))throw Error("footwork: ground must return a finite Y or null");
            penetration=Math.max(penetration,floor-y);
          }
        }
      }
      if(ground)for(const s of row.support){
        const [x,y,z]=s.at,h=ground(x,z,t);
        if(h===null){unsupported++;continue;}
        if(!Number.isFinite(h))throw Error("footwork: ground must return a finite Y or null");
        if(Math.abs(y-h)>maxError){
          maxError=Math.abs(y-h);worst={time:t,detail:s.side+" "+s.anchor+" at "+y+" m but floor is "+h+" m"};
        }
      }
      lastTime=t;prior=p;
    }
    return {maxError,maxSlip,maxBallistic,maxSwingMiss,penetration,unsupported,peakWristSpeed,
      worst:maxError>1e-8?worst:undefined,samples:times.size};
  }
  return {steps,jumps,sample,controls,pose,audit,scan,perform:(name:string)=>body.perform(name,controls)};
}
