/** Timed controls and articulated actuators. Metres, seconds, degrees, +Y up. */
import type {buffer} from "scenewright";
import type {Patch,SurfacePart} from "scenewright/surfaces";

type V=[number,number,number];
type P=[number,number];
type Track=V|((t:number)=>V);
export interface Lever {
  name:string;
  /** Rest center of the touch face. Size is width, thickness, depth.
   * The normal points toward the actuator. Axis runs along width. */
  point:V;
  size:V;
  axis?:V;
  normal?:V;
  /** Travel along -normal, or rotate about the pivot and axis instead. */
  travel?:number;
  pivot?:V;
  angle?:number;
  /** Link from pivot to underside center. Zero hides it. */
  stem?:number;
  /** Seconds for the unloaded return. A detent stays depressed until reset. */
  spring?:number;
  detent?:boolean;
  /** Independent output, driven by the downstroke. Default follows travel.
   * latch stores the depth, toggle flips a bit, decay falls exponentially. */
  response?:"follow"|"latch"|"toggle"|"decay";
  /** Exponential decay time constant (s), measured from the bottom. */
  decay?:number;
  /** Optional longer time constant while held at the bottom. */
  heldDecay?:number;
  /** Optional damped resonator in Hz. A strike adds velocity. Damping
   * changes preserve displacement and velocity. Use with response decay. */
  frequency?:number;
  /** Minimum press depth to fire an output. Default 0. */
  threshold?:number;
}
export interface Finger {
  name:string;
  /** Fixed or sampled world-space mount, bend guide and idle pad center. */
  root:Track;
  pole:Track;
  home?:Track;
  /** Two or more rigid links, root to pad center. */
  lengths:readonly number[];
  /** Radius of the spherical contact pad. */
  pad:number;
  /** Capsule radius of every link. Default .57 times pad. */
  radius?:number;
  /** Standoff of the hovering pad above its next or previous key. */
  hover?:number;
  /** Preferred final link direction from tip toward wrist. Defaults to
   * the moving face normal. Used for three or more links. */
  approach?:Track;
}
export interface StrokeTiming {
  /** Seconds approaching contact, descending, holding and withdrawing. */
  approach?:number;
  down?:number;
  hold?:number;
  lift?:number;
  /** Time to move between hovering targets. */
  transfer?:number;
  /** Fraction of available lever travel, (0,1]. */
  depth?:number;
}
export interface Press extends StrokeTiming {
  /** First physical touch, before downstroke. */
  at:number;
  lever:string;
  /** Defaults to the lever name. */
  finger?:string;
  /** Face coordinates in metres relative to the center, along axis
   * and axis cross normal. */
  offset?:P;
}
export interface DriveSpec {
  levers:readonly Lever[];
  fingers:readonly Finger[];
  presses:readonly Press[];
  defaults?:StrokeTiming;
  /** One rigid mount for all finger roots, poles, homes and explicit
   * approach vectors. Its rotation precedes translation. Targets remain
   * in world space. Defaults to world coordinates. */
  carriage?:{position:Track;axis?:Track;angle?:number|((t:number)=>number)};
  /** A master at the bottom extends the decay time of other channels
   * until release (or explicit detent reset). Omit targets for all
   * decay channels. Overlapping masters use the longest time constant. */
  masters?:readonly {lever:string;targets?:readonly string[];decay:number}[];
  /** Explicit output reset. Also unloads a physical detent. */
  resets?:readonly {lever:string;at:number}[];
  /** Optional named capsule obstacles. The visible fixture is user-supplied. */
  obstacles?:readonly {name:string;a:Track;b:Track;radius:number}[];
  /** Oriented fixture volumes, for decks, walls or framing. */
  keepouts?:readonly {name:string;center:Track;size:V;axis?:V;normal?:V}[];
}
export interface LeverPose {
  point:V; axis:V; normal:V; forward:V;
  depth:number; output:number; held:boolean;
  /** Signed resonator motion and derivative, or zero without frequency. */
  motion:number; velocity:number;
  /** Actual world position at an arbitrary face offset, optionally
   * lifted along the current normal (negative goes into the key). */
  seat:(offset?:P,lift?:number)=>V;
}
export interface FingerPose {
  joints:V[];
  /** Achieved pad center, normal toward the actuator and lowest pad point. */
  center:V;
  normal:V;
  contact:V;
  /** Requested pad center and reach residual. */
  target:V;
  error:number;
  /** Active contact only, undefined during transfers and idle. */
  lever?:string;
  /** Intended cap during approach, touch and lift. */
  tracking?:string;
  offset?:P;
}
type Paint=Partial<Pick<Patch,"color"|"roughness"|"metal"|"coat"|"emission"|"bump"|"scatter">>;
export interface DriveStyle {
  fps:number;duration:number;
  /** Prefix for WGSL helpers, patch names and buffer binding. Default drive. */
  name?:string;
  face?:Paint; body?:Paint; stems?:Paint; links?:Paint; joints?:Paint; pads?:Paint;
}
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,s:number):V=>[a[0]*s,a[1]*s,a[2]*s];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=(a:V)=>Math.sqrt(dot(a,a));
const mix=(a:V,b:V,f:number)=>add(a,mul(sub(b,a),f));
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(x:number)=>{const u=clamp(x);return u*u*(3-2*u);};
const positive=(x:number)=>Number.isFinite(x)&&x>0;
const valid=(p:V)=>p.length===3&&p.every(Number.isFinite);
function need(value:boolean,message:string){if(!value)throw Error("driveKit: "+message);}
function unit(p:V) {
  const l=length(p);
  need(positive(l)&&l>1e-10,"zero direction or parallel axes");
  return mul(p,1/l);
}
function sample(track:Track,t:number):V {
  const p=typeof track==="function"?track(t):track;
  need(valid(p),"non-finite track at "+t);
  return [...p];
}
function turn(p:V,n:V,angle:number) {
  const c=Math.cos(angle);
  return add(add(mul(p,c),mul(cross(n,p),Math.sin(angle))),mul(n,(1-c)*dot(n,p)));
}
function perpendicular(n:V,guide:V) {
  const flat=sub(guide,mul(n,dot(n,guide)));
  if(length(flat)>1e-9)return unit(flat);
  return unit(cross(n,Math.abs(n[1])<.95?[0,1,0]:[0,0,1]));
}

/** Analytic arbitrary-length chain. Recursively intersect the sphere
 * of the last link with the entire reachable annulus of its prefix.
 * Choose the closest feasible approach direction, and use the pole
 * to resolve the remaining bends. No link is stretched, even at a miss. */
export function linkChain({root,target,pole,lengths,approach}:{
  root:V;target:V;pole:V;lengths:readonly number[];approach?:V;
}) {
  need(valid(root)&&valid(target)&&valid(pole)&&lengths.length>=2&&lengths.length<=64&&lengths.every(positive),"invalid link chain");
  let total=0,longest=0;
  const spans=lengths.map(l=>{
    total+=l;longest=Math.max(longest,l);return [Math.max(0,2*longest-total),total];
  });
  const delta=sub(target,root),distance=length(delta),toward=sub(pole,root);
  const axis:V=distance>1e-12?mul(delta,1/distance):length(toward)>1e-9?unit(toward):[0,0,1];
  const near=spans[spans.length-1][0];
  const end=add(root,mul(axis,Math.max(near,Math.min(total,distance))));
  const joints=new Array<V>(lengths.length+1);
  joints[0]=[...root];joints[lengths.length]=end;
  for(let i=lengths.length-1;i>=1;i--) {
    const tip=joints[i+1],d=length(sub(root,tip)),l=lengths[i];
    const aim=i===lengths.length-1&&i>1&&approach?unit(approach):sub(pole,tip);
    if(d<1e-11) {
      joints[i]=add(tip,mul(length(aim)>1e-10?unit(aim):axis,l));
      continue;
    }
    const towardRoot=mul(sub(root,tip),1/d);
    const [min,max]=spans[i-1],den=2*d*l;
    const low=(d*d+l*l-max*max)/den,high=(d*d+l*l-min*min)/den;
    const preferred=length(aim)>1e-10?dot(aim,towardRoot)/length(aim):0;
    const c=Math.min(1,Math.max(-1,Math.min(high,Math.max(low,preferred))));
    const side=perpendicular(towardRoot,length(cross(aim,towardRoot))>1e-9?aim:toward);
    joints[i]=add(tip,add(mul(towardRoot,c*l),mul(side,Math.sqrt(Math.max(0,1-c*c))*l)));
  }
  return {joints,end,error:length(sub(end,target)),near,far:total};
}

type Capsule={a:V;b:V;r:number;label:string};
type Box={center:V;axes:V[];half:V;label:string};
function between(a:Capsule,b:Capsule) {
  const u=sub(a.b,a.a),v=sub(b.b,b.a),w=sub(a.a,b.a);
  const uu=dot(u,u),vv=dot(v,v),uv=dot(u,v),uw=dot(u,w),vw=dot(v,w),den=uu*vv-uv*uv;
  let s=den>1e-14*uu*vv?clamp((uv*vw-vv*uw)/den):0;
  const t=vv?clamp((uv*s+vw)/vv):0;
  s=uu?clamp((uv*t-uw)/uu):0;
  return length(sub(add(w,mul(u,s)),mul(v,t)))-a.r-b.r;
}
// Distance to an oriented cap is piecewise quadratic on a segment.
// Split at slab crossings, minimizing the active squared distances.
function boxGap(c:Capsule,box:Box) {
  const delta=sub(c.a,box.center),vector=sub(c.b,c.a);
  const a=box.axes.map(v=>dot(v,delta)),d=box.axes.map(v=>dot(v,vector));
  const knots=[0,1],h=box.half;
  for(let i=0;i<3;i++)if(d[i]!==0)for(const sign of [-1,1]) {
    const t=(sign*h[i]-a[i])/d[i];
    if(t>0&&t<1)knots.push(t);
  }
  knots.sort((x,y)=>x-y);
  let best=Infinity;
  for(let k=1;k<knots.length;k++) {
    const low=knots[k-1],high=knots[k],mid=(low+high)*.5;
    let num=0,den=0;
    for(let i=0;i<3;i++) {
      const p=a[i]+d[i]*mid;
      if(Math.abs(p)>h[i]){num+=d[i]*(Math.sign(p)*h[i]-a[i]);den+=d[i]*d[i];}
    }
    const t=den?Math.max(low,Math.min(high,num/den)):mid;
    let dist=0;
    for(let i=0;i<3;i++)dist+=Math.max(0,Math.abs(a[i]+t*d[i])-h[i])**2;
    best=Math.min(dist,best);
  }
  return Math.sqrt(best)-c.r;
}
function boxSeparation(a:Box,b:Box) {
  const delta=sub(a.center,b.center);
  let gap=-Infinity;
  function test(n:V) {
    if(length(n)<1e-8)return;
    let separation=Math.abs(dot(n,delta));
    for(let i=0;i<3;i++)separation-=a.half[i]*Math.abs(dot(n,a.axes[i]))+b.half[i]*Math.abs(dot(n,b.axes[i]));
    gap=Math.max(gap,separation/length(n));
  }
  for(const x of a.axes){test(x);for(const y of b.axes)test(cross(x,y));}
  for(const y of b.axes)test(y);
  return gap;
}

type Stroke=Required<StrokeTiming>&{
  at:number;bottom:number;release:number;lever:number;finger:number;offset:P;
  fires:boolean;
};
type Operation={at:number;stroke?:Stroke;start:number;output:number};
export interface DriveEvent {kind:"touch"|"bottom"|"fire"|"release"|"reset";time:number;lever:string;finger?:string}

function prior<T extends {at:number}>(list:T[],t:number) {
  let first=0,last=list.length;
  while(first<last) {
    const mid=(first+last)>>1;
    if(list[mid].at<=t)first=mid+1;else last=mid;
  }
  return first-1;
}

/** Build the schedule once. Query named levers/fingers at arbitrary times,
 * scan before rendering, or assemble a SurfacePart from the same poses. */
export function driveKit(spec:DriveSpec) {
  const {levers,fingers,obstacles=[]}=spec;
  const events:DriveEvent[]=[];
  const controls=new Map<string,number>(),arms=new Map<string,number>();
  need(levers.length>0&&fingers.length>0,"supply levers and fingers");
  const bases=levers.map((l,i)=>{
    need(!!l.name&&!controls.has(l.name)&&valid(l.point)&&l.size.length===3&&l.size.every(positive),
      "invalid or duplicate lever "+l.name);
    controls.set(l.name,i);
    const normal=unit(l.normal??[0,1,0]),axis=unit(l.axis??(Math.abs(normal[0])>.99?[0,0,1]:[1,0,0]));
    need(Math.abs(dot(normal,axis))<1e-6,"axis must lie in face of "+l.name);
    const pivot=l.pivot,angle=(l.angle??0)*Math.PI/180,travel=l.travel??0;
    if(pivot) {
      need(valid(pivot)&&positive(Math.abs(angle))&&travel===0&&
        dot(cross(axis,sub(l.point,pivot)),normal)*angle<0,"hinge must depress "+l.name+"; check pivot, axis and angle sign");
    } else need(positive(travel)&&angle===0,"give travel or pivot with angle for "+l.name);
    need(positive(l.spring??.21)&&positive(l.decay??.4)&&(l.threshold??0)>=0&&(l.threshold??0)<=1&&
      Number.isFinite(l.stem??0)&&(l.stem??0)>=0,"invalid spring, threshold or stem on "+l.name);
    need(positive(l.heldDecay??1)&&positive(l.frequency??1)&&
      (!(l.frequency||l.heldDecay)||l.response==="decay"),"frequency and heldDecay require decay response");
    const stem=pivot?l.stem??Math.min(...l.size)*.32:0;
    return {normal,axis,pivot,angle,travel,stem};
  });
  const gauges=fingers.map((f,i)=>{
    need(!!f.name&&!arms.has(f.name)&&positive(f.pad)&&positive(f.radius??1)&&
      positive(f.hover??1)&&f.lengths.length>=2&&f.lengths.every(positive),"invalid finger "+f.name);
    arms.set(f.name,i);
    return {radius:f.radius??.57*f.pad,hover:f.hover??2*f.pad};
  });
  const get=(map:Map<string,number>,name:string)=>{
    const i=map.get(name);if(i===undefined)throw Error("driveKit: unknown "+name);return i;
  };
  const byArm=fingers.map(():Stroke[]=>[]),ops=levers.map(():Operation[]=>[]);
  for(const p of spec.presses) {
    const {at,offset=[0,0]}=p,lever=get(controls,p.lever),finger=get(arms,p.finger??p.lever);
    const {approach=.14,down=.1,hold=.1,lift=.13,transfer=.18,depth=1}={...spec.defaults,...p};
    need(Number.isFinite(at)&&at>=0&&[approach,down,lift,transfer,depth].every(positive)&&
      Number.isFinite(hold)&&hold>=0&&depth<=1,"invalid stroke at "+at);
    const l=levers[lever];
    need(Math.abs(offset[0])<=l.size[0]/2&&Math.abs(offset[1])<=l.size[2]/2,"press outside "+l.name);
    // Avoid delaying an exact frame boundary by one sample when, for
    // example, .55 + .15 rounds just above .70 in binary.
    const bottom=Math.round((at+down)*1e12)/1e12;
    const release=Math.round((at+down+hold)*1e12)/1e12;
    need(Number.isFinite(release)&&bottom>at&&release>=bottom,"indistinguishable press times");
    const stroke={at,bottom,release,approach,down,hold,lift,transfer,depth,lever,finger,offset,
      fires:depth>=(l.threshold??0)};
    byArm[finger].push(stroke);
    ops[lever].push({at,stroke,start:0,output:0});
    const mark=(kind:DriveEvent["kind"],time:number)=>events.push({kind,time,lever:l.name,finger:fingers[finger].name});
    mark("touch",at);mark("bottom",bottom);if(stroke.fires)mark("fire",bottom);mark("release",release);
  }
  for(const reset of spec.resets??[]) {
    const i=get(controls,reset.lever);
    need(Number.isFinite(reset.at)&&reset.at>=0,"invalid reset");
    ops[i].push({at:reset.at,start:0,output:0});
    events.push({kind:"reset",time:reset.at,lever:reset.lever});
  }
  events.sort((a,b)=>a.time-b.time);
  for(const [i,list] of byArm.entries()) {
    list.sort((a,b)=>a.at-b.at);
    need(list.length>0||!!fingers[i].home,"unused finger needs a home: "+fingers[i].name);
    for(let j=1;j<list.length;j++)need(list[j-1].release<list[j].at-1e-9,
      "overlapping strokes on "+fingers[i].name+" at "+list[j].at+"; leave time to lift");
  }
  function displacement(l:Lever,op:Operation|undefined,t:number) {
    if(!op)return 0;
    const s=op.stroke;
    if(s&&t<s.bottom)return op.start+(s.depth-op.start)*smooth((t-s.at)/s.down);
    if(s&&(l.detent||t<=s.release))return s.depth;
    const u=clamp((t-(s?s.release:op.at))/(l.spring??.21));
    // Critically damped return with zero velocity at both endpoints.
    const x=8*u,weight=(1+x)*Math.exp(-x);
    return (s?s.depth:op.start)*weight*(1-smooth((u-.7)/.3));
  }
  function clearanceTimes(prev?:Stroke,next?:Stroke){
    const last=(prev??next)!,coming=(next??prev)!;
    const gap=prev&&next?next.at-prev.release:Infinity;
    const move=last.lever!==coming.lever||last.offset[0]!==coming.offset[0]||last.offset[1]!==coming.offset[1];
    const scale=Math.min(1,gap/(last.lift+coming.approach+(move?coming.transfer:0)));
    return {scale,gap,rise:prev?prev.release+last.lift*scale:-Infinity,
      descend:next?next.at-coming.approach*scale:Infinity};
  }
  /** Editable timing rows from the same springs and pad paths as the film.
   * In seconds, or first corresponding sample number when given fps.
   * release ends loaded contact, clear ends the pad lift, rest ends the
   * spring return. Rest is null for an unreset detent or interrupted return. */
  function timeline(fps?:number){
    need(fps===undefined||positive(fps),"invalid timeline fps");
    const when=(t:number)=>fps===undefined?t:Math.ceil(t*fps-1e-9);
    const lifts=new Map<Stroke,number>();
    for(const list of byArm)list.forEach((s,j)=>lifts.set(s,clearanceTimes(s,list[j+1]).rise));
    return ops.flatMap((list,i)=>list.flatMap((op,j)=>{
      const s=op.stroke,l=levers[i];
      if(!s)return [];
      const next=list[j+1];
      let reset:number|null=null,rest:number|null=s.release+(l.spring??.21);
      if(l.detent){
        // A partially latched control can be pressed deeper before reset.
        if(next&&!next.stroke){reset=next.at;rest=next.at+(l.spring??.21);}else rest=null;
      }
      const limit=list[j+(reset===null?1:2)]?.at;
      if(rest!==null&&limit!==undefined&&limit<rest-1e-10)rest=null;
      return [{lever:l.name,finger:fingers[s.finger].name,touch:when(s.at),bottom:when(s.bottom),fire:s.fires,
        release:when(s.release),clear:when(lifts.get(s)!),reset:reset===null?null:when(reset),
        rest:rest===null?null:when(rest),depth:s.depth}];
    })).sort((a,b)=>a.touch-b.touch);
  }
  ops.forEach((list,i)=>{
    const l=levers[i];
    list.sort((a,b)=>a.at-b.at);
    let value=0;
    list.forEach((op,j)=>{
      const prev=list[j-1],s=op.stroke;
      if(prev)need(prev.at<op.at&&(!prev.stroke||prev.stroke.release<=op.at+1e-10),
        "overlap or reset during press on "+l.name+" at "+op.at);
      op.start=displacement(l,prev,op.at);
      op.output=value;
      if(!s){value=0;return;}
      need(s.depth>op.start+1e-9,"requested depth already reached on "+l.name+"; reset detent or wait for return");
      if(s.fires){value=l.response==="toggle"?1-value:s.depth;}
    });
  });
  function mount(t:number) {
    const c=spec.carriage;
    const origin:V=c?sample(c.position,t):[0,0,0],axis=unit(c?.axis?sample(c.axis,t):[0,1,0]);
    const angle=(typeof c?.angle==="function"?c.angle(t):c?.angle??0)*Math.PI/180;
    need(Number.isFinite(angle),"invalid carriage rotation");
    const vector=(p:V)=>turn(p,axis,angle);
    return {point:(p:V)=>add(origin,vector(p)),vector};
  }
  function world(p:V,t:number) {return mount(t).point(p);}

  // Compile a continuous oscillator clock. A change of damping cannot
  // teleport a moving part. Carry x and v across each boundary and
  // apply an instantaneous velocity impulse on a fresh strike.
  type Ring={at:number;x:number;v:number;rate:number;output:number};
  function evolve(a:Ring,t:number,w:number):Ring {
    const dt=t-a.at,k=a.rate,d=Math.exp(-dt*k);
    const s=Math.sin(w*dt),c=Math.cos(w*dt),b=w?(a.v+k*a.x)/w:0;
    const x=d*(a.x*c+b*s),v=d*w*(b*c-a.x*s)-k*x;
    return {at:t,x,v,rate:k,output:a.output*d};
  }
  const masters=(spec.masters??[]).map(m=>{
    need(positive(m.decay),"invalid master decay");
    const lever=get(controls,m.lever);
    const targets=m.targets?.map(name=>get(controls,name));
    need(!targets||targets.every(i=>levers[i].response==="decay"),"master targets require decay response");
    return {lever,targets,decay:m.decay};
  });
  const clocks=levers.map((l,i)=>{
    const trace:Ring[]=[];
    if(l.response!=="decay")return trace;
    const changes:{at:number;on?:number;off?:number;tau?:number;kick?:number;reset?:boolean}[]=[];
    let serial=0;
    function window(channel:number,tau:number) {
      let detent=-1;
      for(const op of ops[channel]) {
        const s=op.stroke;
        if(!s) {
          if(detent>=0)changes.push({at:op.at,off:detent});
          detent=-1;continue;
        }
        if(!s.fires)continue;
        if(detent>=0)continue;
        const id=serial++;
        changes.push({at:s.bottom,on:id,tau});
        if(levers[channel].detent)detent=id;
        else changes.push({at:s.release,off:id});
      }
    }
    if(l.heldDecay)window(i,l.heldDecay);
    for(const m of masters)if(m.targets?.includes(i)??(m.lever!==i))window(m.lever,m.decay);
    for(const op of ops[i]) {
      if(!op.stroke)changes.push({at:op.at,reset:true});
      else if(op.stroke.fires)changes.push({at:op.stroke.bottom,kick:op.stroke.depth});
    }
    const active=new Map<number,number>(),w=2*Math.PI*(l.frequency??0),tau=l.decay??.4;
    let state:Ring={at:0,x:0,v:0,rate:1/tau,output:0};
    for(const e of changes.sort((a,b)=>a.at-b.at)) {
      state=evolve(state,e.at,w);
      if(e.on!==undefined)active.set(e.on,e.tau!);
      else if(e.off!==undefined)active.delete(e.off);
      else if(e.reset){state.x=0;state.v=0;state.output=0;}
      else {state.v+=w*e.kick!;state.output=e.kick!;}
      state.rate=1/Math.max(tau,...active.values());
      trace.push(state);
    }
    return trace;
  });

  function lever(name:string,t:number):LeverPose {
    need(t>=0&&Number.isFinite(t),"invalid sample time");
    const i=get(controls,name),l=levers[i],base=bases[i],list=ops[i],op=list[prior(list,t)];
    const s=op?.stroke,depth=displacement(l,op,t);
    let output=depth,motion=0,velocity=0;
    if(l.response&&l.response!=="follow") {
      const fired=!!s&&s.fires&&t>=s.bottom;
      output=!op||!s?0:fired?(l.response==="toggle"?1-op.output:s.depth):op.output;
      if(l.response==="decay") {
        const key=clocks[i][prior(clocks[i],t)];
        const state=key&&evolve(key,t,2*Math.PI*(l.frequency??0));
        output=state?.output??0;motion=state?.x??0;velocity=state?.v??0;
      }
    }
    const {axis,pivot}=base,angle=base.angle*depth;
    const point=pivot?add(pivot,turn(sub(l.point,pivot),axis,angle)):sub(l.point,mul(base.normal,base.travel*depth));
    const normal=turn(base.normal,axis,angle),forward=cross(axis,normal);
    const seat=([x,z]:P=[0,0],lift=0)=>add(point,add(add(mul(axis,x),mul(forward,z)),mul(normal,lift)));
    return {point,normal,forward,axis,depth,output,motion,velocity,held:!!s&&t<=s.release,seat};
  }
  function finger(name:string,t:number):FingerPose {
    need(t>=0&&Number.isFinite(t),"invalid sample time");
    const i=get(arms,name),f=fingers[i],list=byArm[i],j=prior(list,t),prev=list[j],next=list[j+1];
    const active=prev&&t<=prev.release?prev:undefined;
    const base=mount(t);
    const cap=(s:Stroke)=>lever(levers[s.lever].name,t);
    const hover=gauges[i].hover;
    let target:V,normal:V,tracking=active?levers[active.lever].name:undefined;
    if(active) {
      const face=cap(active);
      target=face.seat(active.offset,f.pad);normal=face.normal;
    } else if(!prev&&!next) {
      target=base.point(sample(f.home!,t));normal=[0,1,0];
    } else {
      const last=prev??next,coming=next??prev,a=cap(last),b=cap(coming);
      const restA=a.seat(last.offset,f.pad+hover),restB=b.seat(coming.offset,f.pad+hover);
      const idle=f.home?base.point(sample(f.home,t)):restA;
      const transfer=coming.transfer;
      const {scale,gap,rise,descend}=clearanceTimes(prev,next);
      const viaHome=!!f.home&&gap>=last.lift+coming.approach+2*transfer;
      if(t<rise) {
        tracking=levers[last.lever].name;
        normal=a.normal;
        target=a.seat(last.offset,f.pad+hover*smooth((t-last.release)/(last.lift*scale)));
      } else if(t>=descend) {
        tracking=levers[coming.lever].name;
        normal=b.normal;
        target=b.seat(coming.offset,f.pad+hover*smooth((coming.at-t)/(coming.approach*scale)));
      } else {
        let blend=0;
        if(viaHome) {
          const out=prev?smooth((t-rise)/transfer):1;
          blend=next?smooth(1-(descend-t)/transfer):0;
          target=mix(mix(restA,idle,out),restB,blend);
        } else {
          blend=next?smooth(1-(descend-t)/(transfer*scale)):0;
          target=mix(restA,restB,blend);
        }
        const n=mix(a.normal,b.normal,blend);
        normal=length(n)>1e-8?unit(n):a.normal;
      }
    }
    const chain=linkChain({root:base.point(sample(f.root,t)),pole:base.point(sample(f.pole,t)),target,lengths:f.lengths,
      approach:f.approach?base.vector(sample(f.approach,t)):normal});
    return {joints:chain.joints,center:chain.end,normal,contact:sub(chain.end,mul(normal,f.pad)),
      target,error:chain.error,tracking,lever:active?levers[active.lever].name:undefined,offset:active?.offset};
  }

  function pose(t:number) {
    return {levers:levers.map(l=>lever(l.name,t)),fingers:fingers.map(f=>finger(f.name,t))};
  }
  /** Check analytic poses, or supply a measured pose with the same layout.
   * Margin applies to unintentional pairs. Attached parts share joints.
   * Caps use oriented boxes. Stems, links, pads and fixtures use capsules. */
  function audit(t:number,margin=0,actual=pose(t)) {
    need(Number.isFinite(margin)&&margin>=0,"invalid clearance margin");
    let error=0,detail="",clearance=Infinity,nearest="",contact=0,reach=0,link=0;
    function check(value:number,label:string) {
      need(Number.isFinite(value),"invalid measurement "+label);
      if(value>error){error=value;detail=label;}
    }
    function test(a:Capsule|Box,b:Capsule|Box,gap:number) {
      if(gap<clearance){clearance=gap;nearest=a.label+" / "+b.label;}
      if(gap<margin)check(margin-gap,a.label+" / "+b.label+" gap "+gap.toPrecision(4)+" m");
    }
    const boxes:Box[]=[],stems:(Capsule|undefined)[]=[];
    actual.levers.forEach((l,i)=>{
      const spec=levers[i],base=bases[i];
      const center=l.seat([0,0],-spec.size[1]/2);
      boxes.push({label:spec.name+" cap",center,axes:[l.axis,l.normal,l.forward],half:mul(spec.size,.5)});
      stems.push(base.pivot&&base.stem?{label:spec.name+" stem",a:base.pivot,b:center,r:base.stem}:undefined);
      check(length(sub(l.point,lever(spec.name,t).point)),"unexpected travel on "+spec.name);
    });
    const obstaclesNow=obstacles.map(o=>{
      need(positive(o.radius),"invalid obstacle radius");
      return {a:sample(o.a,t),b:sample(o.b,t),r:o.radius,label:o.name};
    });
    const keepouts:Box[]=(spec.keepouts??[]).map(o=>{
      const axis=unit(o.axis??[1,0,0]),normal=unit(o.normal??[0,1,0]);
      need(o.size.every(positive)&&Math.abs(dot(axis,normal))<1e-6,"invalid keepout "+o.name);
      return {label:o.name,center:sample(o.center,t),half:mul(o.size,.5),axes:[axis,normal,cross(axis,normal)]};
    });
    function guard(c:Capsule,own=-1,stem=false) {
      for(let i=0;i<boxes.length;i++) {
        if(own!==i)test(c,boxes[i],boxGap(c,boxes[i]));
        const s=stems[i];
        if(s&&(!stem||own!==i))test(c,s,between(c,s));
      }
      for(const o of obstaclesNow)test(c,o,between(c,o));
      for(const box of keepouts)test(c,box,boxGap(c,box));
    }
    for(let i=0;i<boxes.length;i++) {
      const a=boxes[i],stem=stems[i];
      if(stem)guard(stem,i,true);
      for(let j=0;j<i;j++)test(a,boxes[j],boxSeparation(a,boxes[j]));
      for(const o of obstaclesNow)test(a,o,boxGap(o,a));
      for(const box of keepouts)test(a,box,boxSeparation(a,box));
    }
    const links:{chain:number;index:number;body:Capsule}[]=[];
    actual.fingers.forEach((arm,i)=>{
      const f=fingers[i],g=gauges[i],expected=finger(f.name,t);
      const residual=length(sub(arm.center,expected.target));
      reach=Math.max(reach,residual);
      check(residual,f.name+" cannot reach pad center");
      const own=expected.tracking?get(controls,expected.tracking):-1;
      if(expected.lever) {
        const cap=actual.levers[own],offset=sub(arm.contact,cap.seat(expected.offset));
        const gap=dot(offset,cap.normal),slip=length(sub(offset,mul(cap.normal,gap)));
        const miss=length(offset);
        contact=Math.max(contact,miss);
        check(miss,f.name+" on "+expected.lever+" gap "+gap.toPrecision(4)+" slip "+slip.toPrecision(4)+" m");
      }
      for(let j=0;j<f.lengths.length;j++) {
        const a=arm.joints[j],b=arm.joints[j+1],err=Math.abs(length(sub(b,a))-f.lengths[j]);
        link=Math.max(link,err);check(err,f.name+" link "+j+" length");
        const body={a,b,r:g.radius,label:f.name+" link "+j};
        guard(body);
        links.push({chain:i,index:j,body});
      }
      const pad={a:arm.center,b:arm.center,r:f.pad,label:f.name+" pad"};
      guard(pad,own);
      if(own>=0)check(-boxGap(pad,boxes[own]),f.name+" pad penetrates "+expected.lever!);
      links.push({chain:i,index:f.lengths.length,body:pad});
    });
    for(let i=0;i<links.length;i++)for(let j=0;j<i;j++) {
      const a=links[i],b=links[j];
      if(a.chain===b.chain&&Math.abs(a.index-b.index)<=1)continue;
      test(a.body,b.body,between(a.body,b.body));
    }
    return {error,detail,reach,contact,link,clearance,nearest,time:t};
  }
  /** Check every event and uniform substeps. This is a sampled audit. */
  function scan({fps,duration,substeps=2,margin=0}:{fps:number;duration:number;substeps?:number; margin?:number}) {
    const rate=fps*substeps;
    need(positive(fps)&&positive(duration)&&Number.isInteger(substeps)&&substeps>=1&&rate*duration<1e6,"invalid scan");
    const times=new Set([0,duration]);
    for(let i=1;i<rate*duration;i++)times.add(i/rate);
    for(const e of events)if(e.time<=duration)times.add(e.time);
    let worst=audit(0,margin),closest=worst;
    for(const t of times) {
      const q=audit(t,margin);
      if(q.error>worst.error)worst=q;
      if(q.clearance<closest.clearance)closest=q;
    }
    return {error:worst.error,detail:worst.detail,time:worst.time,closest,samples:times.size};
  }

  const visibleStems=bases.flatMap((b,i)=>b.stem?[i]:[]);
  const links=fingers.flatMap((f,i)=>f.lengths.map((_,j)=>({i,j})));
  /** Return a batched part for surfaces(). Index levers and fingers in
   * input order. NAMEControl(i,t) is vec4(depth,output,held,motion).
   * NAMEBasePoint(local,t) places a rigid fixture on the carriage.
   * NAMESeat(i, localXYZ, t) uses [width, lift, depth] in metres.
   * NAMEJoint(fingerIndex,jointIndex,t) returns world position. */
  function surface(make:typeof buffer,{name="drive",fps,duration,face,body,stems,links:bars,joints,pads}:DriveStyle):SurfacePart {
    const frames=Math.round(fps*duration);
    need(positive(fps)&&positive(duration)&&frames>0&&/^[A-Za-z][A-Za-z0-9_]*$/.test(name),"invalid surface timing or prefix");
    const patch:Record<string,Patch>={},tag=name+"Data",n=levers.length;
    const offset=fingers.length+links.length+visibleStems.length;
    const stride=5*n+3*fingers.length+links.length+4;
    const rows=offset+stride*frames;
    need(rows<=4194304,"drive cache exceeds 64 MiB; shorten the shot");
    const data=new Float32Array(4*rows);
    let fingerStart=5*n;
    fingers.forEach((f,i)=>{
      data.set([fingerStart,f.lengths.length,0,0],4*i);
      fingerStart+=3+f.lengths.length;
    });
    links.forEach(({i,j},k)=>data.set([i,j,0,0],4*(fingers.length+k)));
    visibleStems.forEach((i,k)=>data.set([i,0,0,0],4*(fingers.length+links.length+k)));
    for(let frame=0;frame<frames;frame++) {
      const state=pose(frame/fps);
      let row=offset+frame*stride;
      const put=(p:V,s:number)=>data.set([...p,s],4*row++);
      state.levers.forEach((l,i)=>{
        put(l.point,l.depth);put(l.normal,l.output);put(l.axis,l.held?1:0);
        put(levers[i].size,bases[i].stem);put(bases[i].pivot??l.point,l.motion);
      });
      state.fingers.forEach((a,i)=>{
        put(a.center,fingers[i].pad);put(a.normal,a.lever?1:0);
        for(const p of a.joints)put(p,gauges[i].radius);
      });
      const m=mount(frame/fps);
      put(m.point([0,0,0]),0);put(m.vector([1,0,0]),0);put(m.vector([0,1,0]),0);put(m.vector([0,0,1]),0);
    }
    const code=`
      struct ${name}Row { p:vec4f }
      var<storage,read> ${tag}:array<${name}Row>;
      fn ${name}Base(t:f32)->u32{
        return ${offset}u+min(${frames-1}u,u32(t*${fps.toExponential(9)}+.5))*${stride}u;
      }
      fn ${name}BasePoint(p:vec3f,t:f32)->vec3f{
        let j=${name}Base(t)+${stride-4}u;
        return ${tag}[j].p.xyz+p.x*${tag}[j+1u].p.xyz+p.y*${tag}[j+2u].p.xyz+p.z*${tag}[j+3u].p.xyz;
      }
      fn ${name}Control(i:u32,t:f32)->vec4f{
        let j=${name}Base(t)+5u*i;
        return vec4f(${tag}[j].p.w,${tag}[j+1u].p.w,${tag}[j+2u].p.w,${tag}[j+4u].p.w);
      }
      fn ${name}Seat(i:u32,p:vec3f,t:f32)->vec3f{
        let j=${name}Base(t)+5u*i;
        let n=${tag}[j+1u].p.xyz;let axis=${tag}[j+2u].p.xyz;
        return ${tag}[j].p.xyz+axis*p.x+n*p.y+cross(axis,n)*p.z;
      }
      fn ${name}Cap(i:u32,u:f32,v:f32,t:f32,side:u32)->vec3f{
        let size=${tag}[${name}Base(t)+5u*i+3u].p.xyz;
        var p=vec3f(u-.5,0.,v-.5);
        if(side==1u){p.y=-1.;}
        if(side>=2u){
          let q=select(-.5,.5,side%2u==1u);
          p=select(vec3f(q,v-1.,u-.5),vec3f(u-.5,v-1.,q),side>=4u);
        }
        return ${name}Seat(i,p*size,t);
      }
      fn ${name}Stem(i:u32,u:f32,v:f32,t:f32)->vec3f{
        let k=u32(${tag}[${fingers.length+links.length}u+i].p.x);
        let j=${name}Base(t)+5u*k;
        let s=${tag}[j+3u].p;
        let tip=${name}Seat(k,vec3f(0.,-.5*s.y,0.),t);
        return swCapsule(u,v,${tag}[j+4u].p.xyz,tip,s.w);
      }
      fn ${name}Joint(i:u32,k:u32,t:f32)->vec3f{
        return ${tag}[${name}Base(t)+u32(${tag}[i].p.x)+2u+k].p.xyz;
      }
      fn ${name}Link(i:u32,u:f32,v:f32,t:f32,hub:bool)->vec3f{
        let id=vec2u(${tag}[${fingers.length}u+i].p.xy);
        let j=${name}Base(t)+u32(${tag}[id.x].p.x)+2u+id.y;
        let a=${tag}[j].p;let b=${tag}[j+1u].p;
        if(hub){return swBall(u,v,a.xyz,vec3f(a.w));}
        return swRod(u,v,a.xyz,b.xyz,a.w);
      }
      fn ${name}Pad(i:u32,u:f32,v:f32,t:f32)->vec3f{
        let j=${name}Base(t)+u32(${tag}[i].p.x);
        let c=${tag}[j].p;let n=${tag}[j+1u].p.xyz;
        return c.xyz+c.w*(sin(PI*v)*swRing(u,n)-cos(PI*v)*n);
      }`;
    const steel={color:"#6b7f92",metal:.74,roughness:.32};
    patch[name+"Face"]={cells:[2,2],copies:n,position:name+"Cap(i,u,v,t,0u)",color:"#e4d4ac",coat:.29,...face};
    patch[name+"Shell"]={cells:[1,1],copies:n*5,position:name+"Cap(i/5u,u,v,t,i%5u+1u)",color:"#324456",...body};
    if(visibleStems.length)patch[name+"Stem"]={cells:[20,12],wrapU:true,copies:visibleStems.length,
      position:name+"Stem(i,u,v,t)",...steel,...stems};
    patch[name+"Links"]={cells:[20,1],copies:links.length,wrapU:true,position:name+"Link(i,u,v,t,false)",...steel,...bars};
    patch[name+"Joints"]={cells:[20,12],copies:links.length,wrapU:true,position:name+"Link(i,u,v,t,true)",
      color:"#c99248",metal:.83,roughness:.27,...joints};
    patch[name+"Pads"]={cells:[24,16],copies:fingers.length,wrapU:true,position:name+"Pad(i,u,v,t)",
      color:"#f06a3c",roughness:.42,...pads};
    return {patches:patch,code,bindings:()=>({[tag]:make(rows,{id:tag,bytes:encode(data)})})};
  }

  /** At a film frame read actual GPU face corners, pad poles and both
   * ends of every link. Measures contact and independent rod lengths. */
  function gpuAudit(t:number,scene:{id:string;row:(name:string,u:number,v:number,i:number)=>number},
      gpu:{rows:(buffer:string,field:string,indices:number[])=>number[][]},name="drive") {
    const rows:number[]=[];
    const row=(id:string,u:number,v:number,i:number)=>rows.push(scene.row(name+id,u,v,i));
    levers.forEach((_,i)=>{row("Face",0,0,i);row("Face",1,0,i);row("Face",0,1,i);row("Face",1,1,i);});
    fingers.forEach((_,i)=>{row("Pads",0,0,i);row("Pads",0,1,i);});
    links.forEach((_,i)=>{for(const v of [0,1]){row("Links",0,v,i);row("Links",.5,v,i);}});
    const points=gpu.rows(scene.id,"p",rows);
    need(points.length===rows.length,"incomplete GPU readback");
    let index=0,error=0,detail="";
    const read=()=>points[index++] as V;
    function check(e:number,label:string) {
      need(Number.isFinite(e),"invalid GPU measurement");
      if(e>error){error=e;detail=label;}
    }
    const expected=pose(t);
    const faces=levers.map((l,i)=>{
      const a=read(),b=read(),c=read(),d=read(),x=l.size[0],z=l.size[2];
      const cap=expected.levers[i];
      for(const [p,u,v] of [[a,-1,-1],[b,1,-1],[c,-1,1],[d,1,1]] as [V,number,number][])
        check(length(sub(p,cap.seat([u*x/2,v*z/2]))),l.name+" face motion");
      return ([u,v]:P)=>mix(mix(a,b,.5+u/x),mix(c,d,.5+u/x),.5+v/z);
    });
    fingers.forEach((f,i)=>{
      const a=read(),b=read(),finger=expected.fingers[i];
      if(finger.lever)check(length(sub(a,faces[get(controls,finger.lever)](finger.offset!))),f.name+" contact");
      check(length(sub(mix(a,b,.5),finger.target)),f.name+" pad center");
      check(Math.abs(length(sub(a,b))-2*f.pad),f.name+" pad diameter");
    });
    for(const {i,j} of links) {
      const a=mix(read(),read(),.5),b=mix(read(),read(),.5),f=fingers[i];
      check(Math.abs(length(sub(a,b))-f.lengths[j]),f.name+" link "+j+" stretch");
      check(length(sub(a,expected.fingers[i].joints[j])),f.name+" link "+j+" base");
      check(length(sub(b,expected.fingers[i].joints[j+1])),f.name+" link "+j+" end");
    }
    return {error,detail};
  }
  return {events,timeline,pose,world,lever,finger,audit,scan,surface,gpuAudit};
}

function encode(values:Float32Array) {
  const bytes=new Uint8Array(values.buffer),chars="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const chunks:string[]=[];
  let out="";
  for(let i=0;i<bytes.length;i+=3) {
    const n=(bytes[i]<<16)|((bytes[i+1]??0)<<8)|(bytes[i+2]??0);
    out+=chars[n>>18]+chars[(n>>12)&63]+(i+1<bytes.length?chars[(n>>6)&63]:"=")+(i+2<bytes.length?chars[n&63]:"=");
    if(out.length>=8192){chunks.push(out);out="";}
  }
  return chunks.join("")+out;
}
