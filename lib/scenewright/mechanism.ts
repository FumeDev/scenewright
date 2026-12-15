/**
 * Constraint-driven mechanisms for scene operations. SI units, +Y up.
 * Times are seconds, angles are degrees unless explicitly named radians.
 * The design model, its event log and the emitted tracks share one clock.
 */
import type {Operation, Part, V3} from "scenewright/scene";

const TAU = Math.PI * 2, DEG = 360 / TAU, EPS = 1e-10;
const zero = (): V3 => [0,0,0];
const sum = (a: V3,b: V3): V3 => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub = (a: V3,b: V3): V3 => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul = (v: V3,s: number): V3 => [v[0]*s,v[1]*s,v[2]*s];
const dot = (a: V3,b: V3) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm = (v: V3) => Math.sqrt(dot(v,v));
const mix = (a: V3,b: V3,u: number) => sum(a,mul(sub(b,a),u));
const clamp = (x: number,a=0,b=1) => Math.max(a,Math.min(b,x));
const wrap = (x: number,p: number) => (x%p+p)%p;
const add = (path: string,part: Part): Operation => ({op:"add",path,check:false,...part});
const vec = (v: V3): V3 => { if (v.length!==3 || !v.every(Number.isFinite)) throw Error("Expected a finite 3-vector"); return v };
function positive(x: number,label: string) {
  if (!Number.isFinite(x) || x <= 0) throw Error(label+" must be positive and finite");
  return x;
}
function integer(x: number,label: string) {
  if (!Number.isSafeInteger(x) || x<1) throw Error(label+" must be a positive integer");
  return x;
}
function sorted(times: number[]) {
  return times.sort((a,b)=>a-b).filter((t,i,a)=>!i || t-a[i-1]>EPS);
}
export type MotionKeys = [number,V3][];
function track(keys: MotionKeys,loop: boolean) {
  return loop ? {keys,loop:"repeat" as const} : {keys};
}

export type Cue = number | {phase: number} | {after: string; offset?: number};
export interface EventTime { name: string; at: number }
/** Absolute times, fractional phases and named dependencies may be mixed in any order. */
export function schedule(cues: Record<string,Cue>,period?: number) {
  if (period!==undefined) positive(period,"period");
  const times: Record<string,number> = Object.create(null);
  const visiting = new Set<string>();
  function resolve(name: string): number {
    if (name in times) return times[name];
    if (visiting.has(name)) throw Error("Cyclic event dependency at "+name);
    if (!Object.prototype.hasOwnProperty.call(cues,name)) throw Error("Unknown event "+name);
    visiting.add(name);
    const cue = cues[name];
    let t: number;
    if (typeof cue==="number") t=cue;
    else if ("after" in cue) t=resolve(cue.after)+(cue.offset??0);
    else {
      if (!period || !(cue.phase>=0 && cue.phase<=1)) throw Error(name+" requires a period and a phase in [0,1]");
      t=period*cue.phase;
    }
    if (!Number.isFinite(t) || t<0 || (period && t>period+EPS)) throw Error(name+" falls outside the timeline");
    visiting.delete(name);
    return times[name]=t;
  }
  const events = Object.keys(cues).map(name=>({name,at:resolve(name)})).sort((a,b)=>a.at-b.at);
  return {times,events};
}

/** Frictionless normal impulse on A. The unit normal points from B to A. */
export function impact(a: {velocity: V3; mass: number},b: {velocity: V3; mass: number},normal: V3,restitution=1) {
  const n=mul(normal,1/positive(norm(vec(normal)),"normal length"));
  if (!(restitution>=0 && restitution<=1)) throw Error("Restitution must be in [0,1]");
  const ia=1/positive(a.mass,"mass A"), ib=b.mass===Infinity ? 0 : 1/positive(b.mass,"mass B");
  const approach=Math.min(0,dot(sub(vec(a.velocity),vec(b.velocity)),n));
  const impulse=mul(n,-(1+restitution)*approach/(ia+ib));
  return {impulse,velocityA:sum(a.velocity,mul(impulse,ia)),velocityB:sub(b.velocity,mul(impulse,ib))};
}

export interface Runner { name: string; radius: number; keys: MotionKeys }
export type Obstacle =
  | { name: string; size: V3; keys: MotionKeys } // translating axis-aligned box
  | { name: string; a: V3; b: V3; radius: number }; // fixed capsule, e.g. one rail span
export interface ContactRequirement { a: string; b: string; at: number; tolerance?: number }
export interface Clearance {
  a: string; b: string; gap: number; at: number;
  /** First time the physical surfaces touched or overlapped, without a tolerance margin. */
  firstContact?: number;
}
export interface MotionAudit {
  ok: boolean;
  worst?: Clearance;
  penetrations: Clearance[];
  missed: Clearance[];
  pairs: number;
}
function valid(keys: MotionKeys,name: string) {
  if (!keys.length) throw Error("Missing keys for "+name);
  let last=-Infinity;
  for (const [t,p] of keys) {
    vec(p);
    if (!Number.isFinite(t) || t<=last) throw Error("Non-increasing key time for "+name);
    last=t;
  }
}
function sample(keys: MotionKeys,t: number,i: number): V3 {
  if (t<=keys[i][0] || i+1===keys.length) return keys[i][1];
  const [s,a]=keys[i], [e,b]=keys[i+1];
  return mix(a,b,clamp((t-s)/(e-s)));
}
function lookup(keys: MotionKeys,t: number) {
  let lo=0, hi=keys.length;
  while (lo+1<hi) {
    const mid=(lo+hi)>>1;
    if (keys[mid][0]>t) hi=mid;
    else lo=mid;
  }
  return sample(keys,t,lo);
}
type Body = Runner | Obstacle;
function gapAt(a: Runner,b: Body,t: number) {
  const p=lookup(a.keys,t);
  if (!("keys" in b)) {
    const edge=sub(b.b,b.a), w=sub(p,b.a);
    return norm(sub(w,mul(edge,clamp(dot(w,edge)/(dot(edge,edge)||1)))))-a.radius-b.radius;
  }
  const d=sub(p,lookup(b.keys,t));
  if ("radius" in b) return norm(d)-a.radius-b.radius;
  const q=d.map((v,i)=>Math.abs(v)-b.size[i]/2);
  return Math.hypot(...q.map(v=>Math.max(0,v)))+Math.min(0,Math.max(...q))-a.radius;
}

/**
 * Exact continuous minimum signed gap over the linear position keys, in metres.
 * On each common interval relative motion is linear. Split at every closest-feature
 * transition so squared distance is quadratic, including rounded box edges/corners.
 */
function sweep(a: Runner,b: Body): Clearance {
  const result: Clearance={a:a.name,b:b.name,gap:Infinity,at:0};
  const ka=a.keys, kb="keys" in b ? b.keys : [[ka[0][0],b.a]] as MotionKeys;
  const radius=a.radius+("radius" in b ? b.radius : 0);
  const edge="a" in b ? sub(b.b,b.a) : undefined;
  const half="size" in b ? mul(b.size,.5) : undefined;
  let ia=0, ib=0, t=Math.min(ka[0][0],kb[0][0]);
  function record(at: number,gap: number) {
    if (gap<result.gap) { result.gap=gap; result.at=at }
    if (gap<=EPS && result.firstContact===undefined) result.firstContact=at;
  }
  // p and q are the endpoints of the relative closest-point vector.
  function quadratic(p: V3,q: V3,s: number,dt: number) {
    const v=sub(q,p), vv=dot(v,v);
    const u=vv ? clamp(-dot(p,v)/vv) : 0;
    const nearest=norm(sum(p,mul(v,u)))-radius;
    if (nearest<=EPS && result.firstContact===undefined) {
      const c=dot(p,p)-radius*radius, pv=dot(p,v);
      // Stable smaller root for an approaching pair, including grazing impact.
      const first=c<=0 ? 0 : c/(-pv+Math.sqrt(Math.max(0,pv*pv-vv*c)) || Infinity);
      result.firstContact=s+dt*clamp(first,0,u);
    }
    record(s+dt*u,nearest);
  }
  while (true) {
    const next=Math.min(t<ka[0][0]?ka[0][0]:ka[ia+1]?.[0]??Infinity,t<kb[0][0]?kb[0][0]:kb[ib+1]?.[0]??Infinity);
    if (!Number.isFinite(next)) {
      if (result.gap===Infinity) record(t,gapAt(a,b,t));
      break;
    }
    const p=sub(sample(ka,t,ia),sample(kb,t,ib)), q=sub(sample(ka,next,ia),sample(kb,next,ib));
    const dt=next-t;
    if (!half && !edge) quadratic(p,q,t,dt);
    else {
      const cuts=[0,1];
      const cut=(u: number)=> { if (u>0 && u<1) cuts.push(u) };
      const v=sub(q,p);
      if (edge) {
        const start=dot(p,edge), slope=dot(v,edge);
        cut(-start/slope); cut((dot(edge,edge)-start)/slope);
      }
      if (half) for (let k=0;k<3;k++) {
        cut((half[k]-p[k])/v[k]); cut((-half[k]-p[k])/v[k]);
      }
      cuts.sort((x,y)=>x-y);
      const delta=(d: V3): V3 => edge ? sub(d,mul(edge,clamp(dot(d,edge)/(dot(edge,edge)||1)))) :
        d.map((x,k)=>x-clamp(x,-half![k],half![k])) as V3;
      for (let i=1;i<cuts.length;i++) {
        const l=cuts[i-1], r=cuts[i];
        if (l===r) continue;
        const x=mix(p,q,l), y=mix(p,q,r);
        const dx=delta(x), dy=delta(y);
        quadratic(dx,dy,t+l*dt,(r-l)*dt);
        // Inside a box, signed distance is the maximum of six affine planes.
        // Its minimum lies at a segment endpoint or pairwise plane crossing.
        if (half && norm(dx)+norm(dy)<EPS) {
          const planes=(d: V3)=>[d[0]-half[0],-d[0]-half[0],d[1]-half[1],-d[1]-half[1],d[2]-half[2],-d[2]-half[2]];
          const f=planes(x), g=planes(y);
          const test=(u: number)=>record(t+(l+(r-l)*u)*dt,Math.max(...f.map((z,j)=>z+(g[j]-z)*u))-radius);
          test(0); test(1);
          for (let j=0;j<6;j++) for (let k=0;k<j;k++) {
            const u=(f[j]-f[k])/(f[j]-f[k]-g[j]+g[k]);
            if (u>0 && u<1) test(u);
          }
        }
      }
    }
    t=next;
    if (ka[ia+1]?.[0]===t) ia++;
    if (kb[ib+1]?.[0]===t) ib++;
  }
  return result;
}

// A long spiral has many capsule spans. Bounding intervals in time lets us
// skip distant spans without sampling or sacrificing the global minimum.
interface Window {
  start:number; end:number; lo:V3; hi:V3; children?:[Window,Window];
}
function windows(keys:MotionKeys,start=0,end=keys.length-1):Window {
  const lo:V3=[Infinity,Infinity,Infinity], hi:V3=[-Infinity,-Infinity,-Infinity];
  const include=(v:V3)=>{
    for (let k=0;k<3;k++) {lo[k]=Math.min(lo[k],v[k]); hi[k]=Math.max(hi[k],v[k])}
  };
  if (end-start<=6) {
    for (let i=start;i<=end;i++) include(keys[i][1]);
    return {lo,hi,start,end};
  }
  const mid=(start+end)>>1, a=windows(keys,start,mid), b=windows(keys,mid,end);
  include(a.lo);include(a.hi);include(b.lo);include(b.hi);
  return {lo,hi,start,end,children:[a,b]};
}
function railSweep(a:Runner,b:Extract<Obstacle,{a:V3}>,tree:Window,cutoff:number):Clearance|undefined {
  const lo=b.a.map((x,i)=>Math.min(x,b.b[i])), hi=b.a.map((x,i)=>Math.max(x,b.b[i]));
  let best:Clearance|undefined, first:number|undefined;
  function visit(w:Window) {
    const range=a.radius+b.radius+Math.max(EPS,cutoff);
    for (let k=0;k<3;k++) if (lo[k]-w.hi[k]>range || w.lo[k]-hi[k]>range) return;
    if (w.children) {visit(w.children[0]);visit(w.children[1]);return}
    const hit=sweep({...a,keys:a.keys.slice(w.start,w.end+1)},b);
    if (first===undefined) first=hit.firstContact;
    if (!best || hit.gap<best.gap) {best=hit;cutoff=Math.min(cutoff,hit.gap)}
  }
  visit(tree);
  if (best && first!==undefined) best.firstContact=first;
  return best;
}

/** Audit all runner pairs, plus each runner against each supplied obstacle. */
export function auditMotion(runners: Runner[],options: {
  obstacles?: Obstacle[]; required?: ContactRequirement[]; tolerance?: number; strict?: boolean;
}={}): MotionAudit {
  const tolerance=options.tolerance??.00001;
  if (!(tolerance>=0 && Number.isFinite(tolerance))) throw Error("Invalid contact tolerance");
  const all: Body[]=[...runners,...(options.obstacles??[])];
  const bodies=new Map<string,Body>();
  for (const b of all) {
    if (bodies.has(b.name)) throw Error("Duplicate body "+b.name);
    bodies.set(b.name,b);
    if ("keys" in b) valid(b.keys,b.name);
    else {vec(b.a); vec(b.b)}
    if ("radius" in b) positive(b.radius,b.name+" radius");
    else vec(b.size).forEach(x=>positive(x,b.name+" size"));
  }
  const report: MotionAudit={ok:true,penetrations:[],missed:[],pairs:0};
  for (let i=0;i<runners.length;i++) {
    const runner=runners[i], tree=runner.keys.length>16 && options.obstacles?.length ? windows(runner.keys) : undefined;
    for (let j=i+1;j<all.length;j++) {
      const b=all[j];
      report.pairs++;
      const hit=tree && "a" in b ? railSweep(runner,b,tree,report.worst?.gap??Infinity) : sweep(runner,b);
      if (!hit) continue;
      if (!report.worst || hit.gap<report.worst.gap) report.worst=hit;
      if (hit.gap< -tolerance) report.penetrations.push(hit);
    }
  }
  for (const c of options.required??[]) {
    const a=bodies.get(c.a), b=bodies.get(c.b);
    if (!a || !b || a===b || !("keys" in a) || !("radius" in a)) throw Error("Required contact needs a runner and distinct target");
    if (!Number.isFinite(c.at) || !(Number.isFinite(c.tolerance??0) && (c.tolerance??0)>=0)) throw Error("Invalid contact time or tolerance");
    const gap=gapAt(a,b,c.at);
    if (Math.abs(gap)>(c.tolerance??tolerance)) report.missed.push({...c,gap});
  }
  report.ok=!report.penetrations.length && !report.missed.length;
  if (options.strict && !report.ok) throw Error("Motion constraint failed "+JSON.stringify(report.penetrations[0]??report.missed[0]));
  return report;
}

export interface Timing {
  /** A fixed duration, or a deadline on the mechanism's master clock. */
  seconds?: number;
  until?: number | string;
  /** Maximum force along the track in newtons, excluding impulses and normal force. */
  maxForce?: number;
  /** Maximum change of linear momentum on entry, in N·s. */
  maxImpulse?: number;
}
export type Step = {name:string; to:V3} & Timing & (
  | {kind:"rolling"; speed?:number}
  | {kind:"flight"}
  | {kind:"bounce"; restitution?:number; padRadius?:number}
  | {kind:"funnel"; center:[number,number]; turns:number}
  | {kind:"lift"; returnOffset?:V3; platform?:boolean}
  | {kind:"drive"}
  | {kind:"spiral"; center:[number,number]; turns:number}
  | {kind:"screw"; center:[number,number]}
);
type Options<K> = Omit<Extract<Step,{kind:K}>,"name"|"kind"|"to">;
export const rolling=(name:string,to:V3,options:Options<"rolling">={}): Step=>({...options,name,to,kind:"rolling"});
export const flight=(name:string,to:V3,options:Options<"flight">={}): Step=>({...options,name,to,kind:"flight"});
export const bounce=(name:string,to:V3,options:Options<"bounce">={}): Step=>({...options,name,to,kind:"bounce"});
export const funnel=(name:string,to:V3,options:Options<"funnel">): Step=>({...options,name,to,kind:"funnel"});
export const lift=(name:string,to:V3,options:Options<"lift">={}): Step=>({...options,name,to,kind:"lift"});
export const drive=(name:string,to:V3,options:Options<"drive">={}): Step=>({...options,name,to,kind:"drive"});
export const spiral=(name:string,to:V3,options:Options<"spiral">): Step=>({...options,name,to,kind:"spiral"});
export const screw=(name:string,to:V3,options:Options<"screw">): Step=>({...options,name,to,kind:"screw"});

export interface MechanismSpec {
  start: V3;
  steps: Step[];
  name?: string;
  radius: number;
  mass?: number;
  gravity?: number;
  /** Free rolling may use the velocity inherited from the previous segment. */
  speed?: number;
  duration?: number;
  loop?: boolean;
  count?: number;
  cues?: Record<string,Cue>;
  material?: string | string[];
  railMaterial?: string;
  railRadius?: number;
  /** Maximum error of the piecewise linear centerline, in metres. */
  error?: number;
  /** Set false to model your own track and drive geometry. */
  hardware?: boolean;
  /** Throw on runner penetration, or report for inspection using strict:false. */
  strict?: boolean;
  tolerance?: number;
}
export interface State {position:V3; velocity:V3; acceleration:V3}
export interface Segment {
  step: Step; start: number; end: number; from: V3;
  peakForce: number; entryImpulse: V3; initial: State; final: State;
  rebound?: {normal:V3; restitution:number};
  /** Local seconds measured from the start of this step. */
  at: (seconds:number)=>State;
  keys: MotionKeys;
}
function solveStep(step:Step,from:V3,start:number,inherited:number,times:Record<string,number>,g:number,mass:number,error:number): Segment {
  const to=vec(step.to), d=sub(to,from), length=norm(d);
  // A full turn may end at the starting point while travelling a nonzero arc.
  if (step.kind!=="spiral") positive(length,step.name+" path length");
  const e=mul(d,length?1/length:0);
  let seconds=step.seconds;
  if (step.until!==undefined) {
    const deadline=typeof step.until==="string" ? times[step.until] : step.until;
    if (!Number.isFinite(deadline)) throw Error("Unknown deadline "+step.until);
    if (seconds!==undefined && Math.abs(start+seconds-deadline)>EPS) throw Error("Conflicting times for "+step.name);
    seconds=deadline-start;
  }
  const along=(distance:number,speed:number,a:number):State=>({
    position:sum(from,mul(e,distance)),velocity:mul(e,speed),acceleration:mul(e,a)
  });
  let evalMotion:(t:number)=>State, maxAcceleration=0, peakForce=0;
  if (step.kind==="rolling") {
    // No-slip homogeneous solid sphere with I = 2 m r² / 5.
    const a=-g*e[1]*5/7;
    let v=step.speed??inherited;
    if (seconds===undefined) {
      const square=v*v+2*a*length;
      if (square< -EPS || v<0 || !(v+Math.sqrt(Math.max(0,square))>EPS)) throw Error(step.name+" stalls, supply entry speed or a drive");
      seconds=2*length/(v+Math.sqrt(Math.max(0,square)));
    } else {
      const required=length/seconds-a*seconds/2;
      if (step.speed!==undefined && Math.abs(v-required)>EPS) throw Error(step.name+" speed conflicts with arrival time");
      v=required;
    }
    if (v< -EPS || v+a*seconds< -EPS) throw Error(step.name+" reverses direction, shorten its duration or use drive()");
    if (Math.abs(e[1])>1-EPS) throw Error(step.name+" vertical rolling track needs a lift or a fall");
    maxAcceleration=Math.abs(a);
    evalMotion=t=>along(t*(v+a*t/2),v+a*t,a);
  } else if (step.kind==="flight" || step.kind==="bounce") {
    if (seconds===undefined && d[1]>=0) throw Error(step.name+" requires a flight time for a level or rising target");
    const T=seconds=seconds??Math.sqrt(-2*d[1]/g);
    const gravity:V3=[0,-g,0], initial=sub(mul(d,1/T),mul(gravity,T/2));
    maxAcceleration=g;
    evalMotion=t=>({position:sum(from,mul(sum(initial,mul(gravity,t/2)),t)),velocity:sum(initial,mul(gravity,t)),acceleration:gravity});
  } else {
    const T=seconds=positive(seconds??NaN,step.name+" duration (seconds or until)");
    const speed=length/T;
    peakForce=mass*g*Math.abs(e[1]);
    evalMotion=t=>along(t*speed,speed,0);
    if (step.kind==="screw" && (Math.hypot(d[0],d[2])>EPS || d[1]<=0)) throw Error(step.name+" screw needs a vertical rise");
    if (step.kind==="lift") {
      maxAcceleration=6*length/(T*T);
      peakForce+=mass*maxAcceleration;
      evalMotion=t=>{
        const u=t/T;
        return along(length*u*u*(3-2*u),speed*6*u*(1-u),speed*6*(1-2*u)/T);
      };
    } else if (step.kind==="spiral" || step.kind==="funnel") {
      const [x,z]=step.center, radius=positive(Math.hypot(from[0]-x,from[2]-z),step.name+" spiral radius");
      const end=positive(Math.hypot(to[0]-x,to[2]-z),step.name+" end radius");
      if (step.kind==="funnel" && !(end<radius && to[1]<from[1])) throw Error(step.name+" funnel must spiral down and inward");
      const radial=step.kind==="funnel" ? (end-radius)/T : 0;
      const angle=Math.atan2(from[2]-z,from[0]-x), w=step.turns*TAU/T;
      if (!Number.isFinite(w) || !w) throw Error("Invalid spiral turn count");
      maxAcceleration=Math.hypot(radius*w*w,2*radial*w);
      // Tangential force is m (a - gravity) dot the unit tangent.
      // Check both endpoint radii and the derivative's only interior root.
      const vertical=d[1]/T;
      const force=(r:number)=>mass*Math.abs(radial*w*w*r+g*vertical)/Math.hypot(radial,r*w,vertical);
      const critical=vertical ? radial*(radial**2+vertical**2)/(g*vertical) : 0;
      peakForce=Math.max(force(radius),force(end),force(clamp(critical,end,radius)));
      evalMotion=t=>{
        const r=radius+radial*t,c=Math.cos(angle+w*t),s=Math.sin(angle+w*t);
        return {position:[x+r*c,from[1]+t*vertical,z+r*s],velocity:[radial*c-r*s*w,vertical,radial*s+r*c*w],
          acceleration:[-r*c*w*w-2*radial*s*w,0,-r*s*w*w+2*radial*c*w]};
      };
      if (norm(sub(evalMotion(T).position,to))>EPS) throw Error(step.name+" turn count does not reach the target about its center");
    }
  }
  const T=positive(seconds,step.name+" duration");
  if (step.maxForce!==undefined && !(peakForce<=step.maxForce)) throw Error(step.name+" needs "+peakForce+" N of drive force");
  const at=(t:number)=>evalMotion(clamp(t,0,T));
  const initial=at(0), final=at(T);
  // Linear interpolation of a twice differentiable trajectory has error <= aMax dt²/8.
  const count=Math.max(1,Math.ceil(T*Math.sqrt(maxAcceleration/(8*error))));
  if (!(count<=100000)) throw Error(step.name+" needs too many keys, increase error");
  const keys:MotionKeys=Array.from({length:count+1},(_,i)=>[start+T*i/count,i===0?from:i===count?to:at(T*i/count).position]);
  return {step,start,end:start+T,from,peakForce,entryImpulse:zero(),initial,final,at,keys};
}

/** Shift one period, inserting an exact interpolated sample at the wrap point. */
function shiftKeys(keys: MotionKeys,period:number,offset:number): MotionKeys {
  const phase=wrap(offset,period), seam=lookup(keys,phase);
  const shifted:MotionKeys=[[0,seam],[period,seam]];
  for (const [t,p] of keys.slice(0,-1)) {
    const s=wrap(t-phase,period);
    if (s>EPS && s<period-EPS) shifted.push([s,p]);
  }
  return shifted.sort((a,b)=>a[0]-b[0]);
}

export interface RailOptions {
  name:string; path:V3[]; radius:number; railRadius?:number; material?:string;
  /** Trim interfering rail tips at the incoming and outgoing handoffs. */
  incoming?:MotionKeys; outgoing?:MotionKeys;
}
// Retract each tip only as far as its swept clearance requires. Never move
// an interior feature to hide an overlap with a different part of the course.
function trimTip(points:V3[],keys:MotionKeys,radius:number,wire:number) {
  const runner={name:"runner",keys,radius};
  const gap=(a:V3,b:V3)=>sweep(runner,{name:"tip",a,b,radius:wire}).gap;
  if (gap(points[0],points[0])>=-EPS && gap(points[0],mix(points[0],points[1],.5))>=-EPS) return;
  let i=0;
  while (i+1<points.length && gap(points[i+1],points[i+1])< -EPS) i++;
  if (i+1===points.length) throw Error("No rail clearance at a handoff, lengthen or redirect the path");
  if (i) points.splice(0,i);
  const first=points[0], second=points[1];
  let lo=0,hi=1;
  for (let j=0;j<34;j++) {
    const mid=(lo+hi)/2;
    if (gap(mix(first,second,mid),second)< -EPS) lo=mid;
    else hi=mid;
  }
  if (hi>1-1e-7) points.shift();
  else points[0]=mix(first,second,hi);
  if (points.length<2) throw Error("A track tip has no clearance");
}
/** Construct a pair of round rails tangent to a specified sphere centerline. */
export function rails(options:RailOptions) {
  const {name,path}=options, radius=positive(options.radius,"runner radius"), r=positive(options.railRadius??radius*.16,"rail radius");
  if (path.length<2) throw Error(name+" needs at least two points");
  const off=radius*.66, height=Math.sqrt((radius+r)**2-off**2);
  const ops:Operation[]=[], obstacles:Obstacle[]=[];
  for (const side of [-1,1]) {
    const id=name+(side<0?"/left":"/right");
    const points=path.map((p,i)=>{
      const tangent=sub(vec(path[Math.min(i+1,path.length-1)]),vec(path[Math.max(i-1,0)]));
      const run=positive(Math.hypot(tangent[0],tangent[2]),name+" horizontal tangent");
      const lateral:V3=[-tangent[2]/run,0,tangent[0]/run];
      const k=tangent[1]/run, up:V3=[-k*tangent[0],run,-k*tangent[2]];
      return sum(vec(p),sum(mul(lateral,off*side),mul(up,-height/norm(up))));
    });
    if (options.incoming) trimTip(points,options.incoming,radius,r);
    if (options.outgoing) {
      points.reverse();
      trimTip(points,options.outgoing,radius,r);
      points.reverse();
    }
    ops.push(add(id,{shape:{kind:"tube",path:points,radius:r,straight:true},material:options.material??"metal"}));
    for (let i=1;i<points.length;i++) obstacles.push({name:id+"/"+i,radius:r,a:points[i-1],b:points[i]});
  }
  return {ops,obstacles};
}

function elevator(name:string,s:Segment,r:number,material:string,period:number,offset:V3|undefined,loop:boolean) {
  const seconds=s.end-s.start, gap=period-seconds;
  const foot:V3=[0,-1.12*r,0], from=sum(s.from,foot), to=sum(s.step.to,foot);
  const keys:MotionKeys=s.keys.map(([t,p])=>[t-s.start,sum(p,foot)]);
  const size:V3=[2.4*r,.24*r,2.4*r];
  if (loop) {
    if (!(gap>EPS)) throw Error("Lift needs time for the return stroke");
    const by=vec(offset??[0,0,-4*r]);
    keys.push([seconds+gap*.2,sum(to,by)],[seconds+gap*.8,sum(from,by)],[period,from]);
  }
  return {keys:loop?shiftKeys(keys,period,-s.start):s.keys.map(([t,p]):[number,V3]=>[t,sum(p,foot)]),name,size,material};
}

function auger(name:string,s:Segment,r:number,rr:number,material:string,spacing:number) {
  if (s.step.kind!=="screw") throw Error("Expected screw");
  const [x,z]=s.step.center, rise=s.step.to[1]-s.from[1], T=s.end-s.start;
  const R=positive(Math.hypot(s.from[0]-x,s.from[2]-z),name+" orbit radius"), pitch=rise*spacing/T;
  const angle=Math.atan2(s.from[2]-z,s.from[0]-x);
  if (R<=r+rr || pitch<2*(r+rr)) throw Error(name+" insufficient screw radius or pitch. Increase rise or reduce runner count");
  // Height to the tangent of the helical wire at closest approach.
  const k=pitch/TAU;
  let l=0, h=Math.PI;
  for (let i=0;i<56;i++) {
    const a=(l+h)/2, d=Math.hypot(2*R*Math.sin(a/2),R*R*Math.sin(a)/k);
    if (d<r+rr) l=a; else h=a;
  }
  const offset=k*h+R*R*Math.sin(h)/k;
  if (2*offset>pitch) throw Error(name+" screw flights would pinch the runner. Increase the pitch");
  const points:V3[]=[], n=Math.ceil((rise+2*offset)/pitch*64);
  for (let i=0;i<=n;i++) {
    const y=-2*offset+(rise+2*offset)*i/n, a=angle+(y+offset)/k;
    points.push([R*Math.cos(a),y,R*Math.sin(a)]);
  }
  const shaft=R-r-rr;
  // Solid helical web between the shaft and the rounded load-bearing edge.
  const positions:V3[]=[], triangles:V3[]=[];
  for (const [i,[u,y,v]] of points.entries()) {
    const k=shaft/R;
    positions.push([u*k,y-rr*.6,v*k],[u,y-rr*.6,v],[u,y+rr*.6,v],[u*k,y+rr*.6,v*k]);
    if (i) for (let j=0;j<4;j++) {
      const a=(i-1)*4+j,b=(i-1)*4+(j+1)%4;
      triangles.push([a,b,b+4],[a,b+4,a+4]);
    }
  }
  const end=positions.length-4;
  triangles.push([0,2,1],[0,3,2],[end,end+1,end+2],[end,end+2,end+3]);
  return [
    add(name,{position:[x,s.from[1],z],rotation:track([[0,[0,-360*s.start/spacing,0]],[spacing,[0,360-360*s.start/spacing,0]]],true)}),
    add(name+"/web",{shape:{kind:"mesh",positions,triangles,flat:true},material}),
    add(name+"/thread",{shape:{kind:"tube",path:points,radius:rr,straight:true},material}),
    add(name+"/axle",{shape:{kind:"cylinder",height:rise+4*offset,radius:shaft},position:[0,rise/2,0],material}),
  ];
}

/**
 * Solve a timed itinerary, compile editable tracks, and audit the entire runner
 * population. The returned impulses identify where a guide, catcher or launcher
 * must act. No hidden retiming or unchecked geometric jump is applied at a seam.
 */
export function mechanism(spec:MechanismSpec) {
  const name=spec.name??"machine", radius=positive(spec.radius,"runner radius"), count=integer(spec.count??1,"runner count");
  const loop=spec.loop??false, g=positive(spec.gravity??9.81,"gravity"), mass=positive(spec.mass??1,"mass");
  const error=positive(spec.error??radius*.002,"motion error"), cues=schedule(spec.cues??{},spec.duration);
  if (!spec.steps.length || (!loop && count>1)) throw Error("Provide at least one step and use loop:true for multiple runners");
  const segments:Segment[]=[], ids=new Set<string>();
  let from=vec(spec.start), time=0, speed=spec.speed??0;
  for (const step of spec.steps) {
    if (ids.has(step.name) || !step.name) throw Error("Duplicate or empty step name "+step.name);
    ids.add(step.name);
    const s=solveStep(step,from,time,speed,cues.times,g,mass,error);
    segments.push(s);
    from=step.to; time=s.end; speed=norm(s.final.velocity);
  }
  const duration=positive(spec.duration??time,"duration");
  if (Math.abs(time-duration)>EPS) throw Error("Solved duration "+time+"s conflicts with requested "+duration+"s. Use until on the last drive");
  if (loop && norm(sub(from,spec.start))>EPS) throw Error("Open loop, final target must meet the start");
  const spacing=duration/count, keys:MotionKeys=[[0,spec.start]];
  const events:(EventTime & {impulse:V3; runner:number})[]=[];
  const ops:Operation[]=[], runners:Runner[]=[], obstacles:Obstacle[]=[];
  const hardware=spec.hardware??true, material=spec.railMaterial??"metal", rr=positive(spec.railRadius??radius*.16,"rail radius");
  for (let i=0;i<segments.length;i++) {
    const s=segments[i], step=s.step, path=name+"/"+step.name;
    const incoming=i ? segments[i-1].final.velocity : loop ? segments[segments.length-1].final.velocity : zero();
    s.entryImpulse=mul(sub(s.initial.velocity,incoming),mass);
    if (step.kind==="bounce") {
      // A smooth passive bumper transmits only normal momentum. Invert the
      // event to get its normal and coefficient of restitution.
      const normal=mul(s.entryImpulse,1/positive(norm(s.entryImpulse),step.name+" bounce impulse"));
      const approach=-dot(incoming,normal), restitution=dot(s.initial.velocity,normal)/approach;
      if (!(approach>0 && restitution>=-EPS && restitution<=1+EPS)) throw Error(step.name+" needs an active launcher, a passive bounce cannot reach this target");
      if (step.restitution!==undefined && !(Math.abs(step.restitution-restitution)<=EPS)) throw Error(step.name+" needs restitution "+restitution);
      s.rebound={normal,restitution:clamp(restitution)};
    }
    if (step.maxImpulse!==undefined && !(norm(s.entryImpulse)<=step.maxImpulse+EPS)) throw Error(step.name+" needs "+norm(s.entryImpulse)+" N·s");
    for (let j=0;j<count;j++) events.push({name:step.name,runner:j,at:loop?wrap(s.start-j*spacing,duration):s.start,impulse:s.entryImpulse});
    for (let j=1;j<s.keys.length;j++) keys.push(s.keys[j]);
    if (!hardware || step.kind==="flight") continue;
    if (step.kind==="bounce") {
      const r=positive(step.padRadius??radius*1.4,"bumper radius");
      const center=sub(s.from,mul(s.rebound!.normal,r+radius));
      ops.push(add(path,{shape:{kind:"sphere",radius:r},position:center,material}));
      obstacles.push({name:path,a:center,b:center,radius:r});
    } else if (step.kind==="funnel") {
      const [x,z]=step.center;
      const outer=Math.hypot(s.from[0]-x,s.from[2]-z), inner=Math.hypot(step.to[0]-x,step.to[2]-z);
      const slope=(s.from[1]-step.to[1])/(outer-inner), offset=radius/Math.hypot(1,slope);
      const b=inner+slope*offset, a=outer+slope*offset, low=step.to[1]-offset, high=s.from[1]-offset;
      const profile=[[b,low],[b+rr,low],[a+rr,high],[a,high],[b,low]];
      ops.push(add(path,{shape:{kind:"lathe",profile},position:[x,(low+high)/2,z],material}));
    } else if (step.kind==="lift") {
      if (step.platform===false) continue;
      // Reuse the smallest repeating set of carriers with time to return empty.
      let plates=1;
      while (plates<count && (count%plates || plates*spacing<=s.end-s.start+EPS)) plates++;
      const period=loop?plates*spacing:duration;
      for (let j=0;j<plates;j++) {
        const p=elevator(path+"/carrier"+j,s,radius,material,period,step.returnOffset,loop);
        const positions=loop?shiftKeys(p.keys,period,j*spacing):p.keys;
        ops.push(add(p.name,{shape:{kind:"box",size:p.size,radius:radius*.04},position:track(positions,loop),material}));
        const whole:MotionKeys=[];
        for (let k=0;k<count/plates;k++) for (const [t,v] of positions) if (!k || t>0) whole.push([k*period+t,v]);
        obstacles.push({name:p.name,size:p.size,keys:whole});
      }
    } else if (step.kind==="screw") ops.push(...auger(path,s,radius,rr,material,spacing));
    else {
      const incoming=segments[i-1]??(loop ? segments[segments.length-1] : undefined);
      const outgoing=segments[i+1]??(loop ? segments[0] : undefined);
      const rail=rails({name:path,path:step.kind==="spiral"?s.keys.map(k=>k[1]):[s.from,step.to],radius,railRadius:rr,material,
        incoming:incoming===s?undefined:incoming?.keys,outgoing:outgoing===s?undefined:outgoing?.keys});
      ops.push(...rail.ops); obstacles.push(...rail.obstacles);
    }
  }
  if (loop) keys[keys.length-1]=[duration,spec.start];
  const colors=Array.isArray(spec.material)?spec.material:[spec.material??"chrome"];
  if (!colors.length) throw Error("Provide at least one runner material");
  for (let j=0;j<count;j++) {
    const k=loop?shiftKeys(keys,duration,j*spacing):keys;
    const path=name+"/runner"+j;
    runners.push({name:path,radius,keys:k});
    ops.push(add(path,{shape:{kind:"sphere",radius},material:colors[j%colors.length],position:track(k,loop)}));
  }
  const report=auditMotion(runners,{strict:spec.strict??true,tolerance:spec.tolerance});
  events.sort((a,b)=>a.at-b.at);
  const at=(t:number,runner=0)=>{
    if (!Number.isFinite(t) || !Number.isInteger(runner) || runner<0 || runner>=count) throw Error("Invalid sample time or runner index");
    const time=loop?wrap(t+runner*spacing,duration):clamp(t,0,duration);
    const s=segments.find(s=>time<s.end)??segments[segments.length-1];
    return {...s.at(time-s.start),step:s.step.name};
  };
  return {ops,segments,events,duration,spacing,runners,obstacles,report,at,cues};
}

export interface GearSpec {
  teeth:number[]; module:number; origin:V3; duration:number;
  /** Counterclockwise angle of each successive center line around Z, in degrees. */
  bearings?:number[];
  turns?:number; phase?:number; loop?:boolean;
  depth?:number; material?:string; accent?:string; name?:string;
  /** Disk approximations are used when supplying masses in kg. */
  masses?:number[];
  /** Resistive torque at the last wheel in N·m. */
  load?:number;
  /** Smooth start and stop. Default drive speed is constant. */
  ease?:boolean; maxTorque?:number;
}
function gearMesh(teeth:number,module:number,depth:number) {
  const pitch=module*teeth/2, base=pitch*Math.cos(20/DEG), tip=pitch+module, root=pitch-1.25*module;
  const involute=(r:number)=>{
    const t=Math.sqrt(Math.max(0,(r/base)**2-1));
    return t-Math.atan(t);
  };
  // Twenty degree involute flanks, nominal 3% backlash, radial root relief.
  const width=(r:number)=>.97*Math.PI/(2*teeth)+involute(pitch)-involute(r);
  const radii=Array.from({length:6},(_,i)=>Math.max(root,base)+(tip-Math.max(root,base))*i/5);
  if (root<base) radii.unshift(root);
  const ring:V3[]=[];
  for (let i=0;i<teeth;i++) {
    for (const side of [-1,1]) for (let j=0;j<radii.length;j++) {
      const r=radii[side<0?j:radii.length-1-j], a=i*TAU/teeth+side*width(r);
      ring.push([r*Math.cos(a),r*Math.sin(a),depth/2]);
    }
  }
  const n=ring.length, positions:V3[]=[...ring,...ring.map(([x,y,z]):V3=>[x,y,-z]),[0,0,depth/2],[0,0,-depth/2]];
  const triangles:V3[]=[];
  for (let i=0;i<n;i++) {
    const j=(i+1)%n;
    triangles.push([2*n,i,j],[2*n+1,j+n,i+n],[i,i+n,j+n],[i,j+n,j]);
  }
  return {kind:"mesh",positions,triangles,flat:true};
}
function gcd(a:number,b:number):number {return b ? gcd(b,a%b) : a}

/** External planar spur gears, with ratios, mount locations and tooth phase solved together. */
export function gearTrain(spec:GearSpec) {
  const {teeth,origin}=spec, module=positive(spec.module,"gear module"), T=positive(spec.duration,"gear duration");
  const loop=spec.loop??false, name=spec.name??"gears", depth=positive(spec.depth??module*2,"gear depth");
  if (!teeth.length || teeth.some(n=>!Number.isSafeInteger(n) || n<8 || n>1000)) throw Error("Each wheel needs 8 to 1000 teeth");
  if (spec.masses && spec.masses.length!==teeth.length) throw Error("Supply one mass per wheel");
  const minimumTurns=teeth.reduce((m,n)=>m/gcd(m,n)*n,1)/teeth[0];
  const turns=spec.turns??(loop?minimumTurns:1);
  if (!Number.isFinite(turns) || !Number.isFinite(spec.phase??0)) throw Error("Invalid drive angle");
  const wheels:{center:V3; pitchRadius:number; ratio:number; phase:number; teeth:number}[]=[];
  let center=vec(origin), phase=spec.phase??0, ratio=1, inertia=0;
  for (const [i,n] of teeth.entries()) {
    const pitchRadius=n*module/2;
    if (i) {
      const prev=wheels[i-1], line=spec.bearings?.[i-1]??0, r=prev.pitchRadius+pitchRadius;
      center=vec(sum(center,[r*Math.cos(line/DEG),r*Math.sin(line/DEG),0]));
      // One tooth center must face the other wheel's space center.
      phase=wrap(line+180+(prev.teeth*(line-phase)-180)/n,360/n);
      ratio=-ratio*prev.teeth/n;
    }
    for (const old of wheels.slice(0,-1)) if (norm(sub(old.center,center))<old.pitchRadius+pitchRadius+2*module-EPS)
      throw Error("Non-neighbouring gear envelopes collide at wheel "+i);
    if (loop && Math.abs(turns*ratio-Math.round(turns*ratio))>EPS) throw Error("Gear markers need an integer number of turns. Use a multiple of "+minimumTurns);
    if (spec.masses) inertia+=positive(spec.masses[i],"wheel mass")*pitchRadius*pitchRadius*ratio*ratio/2;
    wheels.push({center,pitchRadius,ratio,phase,teeth:n});
  }
  const load=spec.load??0;
  if (!Number.isFinite(load) || load<0) throw Error("Load must be finite and non-negative");
  const reflectedLoad=load*Math.abs(ratio)*Math.sign(turns);
  const peakTorque=Math.abs(reflectedLoad)+(spec.ease ? Math.abs(turns)*TAU*inertia*6/(T*T) : 0);
  if (spec.maxTorque!==undefined && !(peakTorque<=spec.maxTorque)) throw Error("Motor needs "+peakTorque+" N·m");
  const at=(seconds:number)=>{
    const u=(loop?wrap(seconds,T):clamp(seconds,0,T))/T;
    const theta=turns*360*(spec.ease ? u*u*(3-2*u) : u);
    const omega=turns*TAU/T*(spec.ease ? 6*u*(1-u) : 1);
    const alpha=spec.ease ? turns*TAU/(T*T)*6*(1-2*u) : 0;
    return {angles:wheels.map(w=>w.phase+w.ratio*theta),radiansPerSecond:wheels.map(w=>w.ratio*omega),torque:inertia*alpha+reflectedLoad};
  };
  const ops:Operation[]=[];
  for (const [i,w] of wheels.entries()) {
    const path=name+"/wheel"+i, r=w.pitchRadius;
    const keys:MotionKeys=[[0,[0,0,w.phase]],[T,[0,0,w.phase+turns*w.ratio*360]]];
    const rotation=track(keys,loop);
    // Bezier with linear time and clamped endpoints matches the cubic in at().
    const part=spec.ease ? {...rotation,keys:[keys[0],[...keys[1],[1/3,0,2/3,1]]]} : rotation;
    ops.push(add(path,{position:w.center,rotation:part}),
      add(path+"/rim",{shape:gearMesh(w.teeth,module,depth),material:spec.material??"metal"}),
      add(path+"/hub",{shape:{kind:"cylinder",radius:.28*r,height:1.6*depth},rotation:[90,0,0],material:spec.accent??"chrome"}),
      add(path+"/index",{shape:{kind:"cylinder",radius:.079*r,height:depth*.13},position:[r*.57,0,depth*.56],rotation:[90,0,0],material:spec.accent??"chrome"}));
  }
  return {ops,wheels,at,minimumTurns,peakTorque,inertia};
}

export interface CradleSpec {
  name?:string; center:V3; count?:number; radius:number; amplitude?:number; mass?:number; gravity?:number;
  /** Specify a length OR a full period. Supplying both checks compatibility. */
  length?:number; period?:number;
  material?:string; wireMaterial?:string; samplesPerSwing?:number;
}
/** Equal masses, rigid massless tethers and instantaneous elastic transfer through a touching row. */
export function cradle(spec:CradleSpec) {
  const name=spec.name??"cradle", center=vec(spec.center), n=integer(spec.count??5,"cradle count");
  const r=positive(spec.radius,"cradle radius"), g=positive(spec.gravity??9.81,"gravity"), mass=positive(spec.mass??1,"mass");
  const amplitude=positive(spec.amplitude??34,"amplitude")/DEG;
  if (n<2 || amplitude>=Math.PI/2) throw Error("Use two or more balls and an amplitude below 90°");
  // Complete elliptic integral of the first kind via the arithmetic-geometric mean.
  let a=1,b=Math.cos(amplitude/2);
  for (let i=0;i<12;i++) [a,b]=[(a+b)/2,Math.sqrt(a*b)];
  const length=positive(spec.length??(spec.period===undefined ? 10*r : g*(spec.period*a/TAU)**2),"pendulum length");
  if (length<=r) throw Error("Tether length must exceed ball radius");
  const period=TAU*Math.sqrt(length/g)/a;
  if (spec.period!==undefined && Math.abs(period-positive(spec.period,"period"))>EPS) throw Error("The length and beat are inconsistent under gravity");
  const q=period/4, steps=integer(spec.samplesPerSwing??48,"swing resolution"), dt=q/steps;
  const angles=[amplitude];
  let theta=amplitude, w=0;
  const accel=(x:number)=>-g/length*Math.sin(x);
  for (let i=1;i<=steps;i++) {
    const a1=accel(theta), w2=w+dt*a1/2, a2=accel(theta+dt*w/2);
    const w3=w+dt*a2/2, a3=accel(theta+dt*w2/2), w4=w+dt*a3, a4=accel(theta+dt*w3);
    theta+=dt*(w+2*w2+2*w3+w4)/6; w+=dt*(a1+2*a2+2*a3+a4)/6;
    angles.push(i===steps ? 0 : theta);
  }
  const speed=2*Math.sqrt(g*length)*Math.sin(amplitude/2);
  const events=[{name:"right",at:q,impulse:mass*speed},{name:"left",at:3*q,impulse:mass*speed}];
  const ops:Operation[]=[], runners:Runner[]=[];
  for (let i=0;i<n;i++) {
    const x=(2*i-n+1)*r, pivot=sum(center,[x,length,0]), path=name+"/ball"+i;
    const keys:MotionKeys=[], rotations:MotionKeys=[];
    for (let j=0;j<=4*steps;j++) {
      const d=i===0 ? -angles[Math.min(steps,j,4*steps-j)] : i===n-1 ? angles[Math.min(steps,Math.abs(j-2*steps))] : 0;
      const t=j*dt;
      keys.push([t,sum(pivot,[length*Math.sin(d),-length*Math.cos(d),0])]);
      rotations.push([t,[0,0,d*DEG]]);
    }
    runners.push({name:path,radius:r,keys});
    ops.push(add(path,{position:track(keys,true),shape:{kind:"sphere",radius:r},material:spec.material??"chrome"}),
      add(path+"Wire",{position:pivot,rotation:track(rotations,true)}),
      add(path+"Wire/stem",{position:[0,-length/2,0],shape:{kind:"cylinder",radius:.036*r,height:length},material:spec.wireMaterial??"metal"}));
  }
  return {ops,runners,length,period,speed,events,report:auditMotion(runners,{strict:true})};
}

interface Actuator {
  name:string; center:V3; size:V3; period:number;
  /** Peak times in seconds. Events can straddle the seam. */
  times:number[]; rise:number; hold?:number; material?:string;
}
function pulses(spec:Actuator,delta:V3,base:V3) {
  const T=positive(spec.period,"period"), rise=positive(spec.rise,"rise"), h=(spec.hold??0)/2;
  if (!spec.times.length || !(h>=0 && 2*(rise+h)<=T+EPS)) throw Error("Invalid actuator events or pulse width");
  const times=[0,T], centers=spec.times.map(t=>wrap(t,T)).sort((a,b)=>a-b);
  for (let i=0;i<centers.length;i++) {
    const c=centers[i], next=centers[i+1]??centers[0]+T;
    if (!Number.isFinite(c) || next-c<2*(rise+h)-EPS) throw Error(spec.name+" has overlapping actuator pulses");
    for (const offset of [-rise-h,-h,h,rise+h]) times.push(wrap(c+offset,T));
  }
  const keys:MotionKeys=sorted(times).map(t=>{
    const d=Math.min(...centers.map(c=>Math.abs(wrap(t-c+T/2,T)-T/2)));
    return [t,sum(base,mul(delta,clamp(1+(h-d)/rise)))];
  });
  keys[keys.length-1]=[T,keys[0][1]];
  return keys;
}
export function gate(spec:Actuator & {offset:V3}) {
  const keys=pulses(spec,vec(spec.offset),vec(spec.center));
  const obstacle={name:spec.name,keys,size:vec(spec.size)};
  const ops=[add(spec.name,{shape:{kind:"box",size:spec.size},position:track(keys,true),material:spec.material??"metal"})];
  return {ops,obstacle};
}
export function seesaw(spec:Actuator & {angle:number; rest?:number}) {
  const base:V3=[0,0,spec.rest??-spec.angle];
  const keys=pulses(spec,[0,0,spec.angle-base[2]],base);
  const ops=[add(spec.name,{position:vec(spec.center),rotation:track(keys,true)}),
    add(spec.name+"/plank",{shape:{kind:"box",size:spec.size},material:spec.material??"metal"}),
    add(spec.name+"/pin",{shape:{kind:"cylinder",radius:spec.size[1]*.6,height:spec.size[2]*1.3},rotation:[90,0,0],material:"chrome"})];
  return {ops,keys};
}

/**
 * Inverse ballistic launch. The ball waits at start until release, then enters
 * native rigid-body simulation with CCD. Impacts can change the nominal landing.
 * Merge the returned worldPhysics with your scene's world.physics.
 */
export function projectile(spec:{
  name:string; start:V3; target:V3; seconds?:number; release?:number; radius:number;
  mass:number; gravity?:number; bounce?:number; material?:string;
}) {
  const g=positive(spec.gravity??9.81,"gravity"), mass=positive(spec.mass,"mass");
  const radius=positive(spec.radius,"projectile radius"), release=spec.release??0, bounce=spec.bounce??.5;
  if (!Number.isFinite(release) || release<0 || !(bounce>=0 && bounce<=1)) throw Error("Invalid launch time or restitution");
  const s=solveStep(flight(spec.name,spec.target,{seconds:spec.seconds}),vec(spec.start),release,0,{},g,mass,radius*.002);
  const velocity=s.initial.velocity;
  const ops=[add(spec.name,{shape:{kind:"sphere",radius},position:spec.start,material:spec.material??"chrome",
    physics:{mass,velocity,start:release,ccd:true,bounce,linearDamping:0,angularDamping:0}})];
  return {ops,velocity,impulse:mul(velocity,mass),arrival:s.end,at:s.at,worldPhysics:{gravity:[0,-g,0] as V3}};
}
