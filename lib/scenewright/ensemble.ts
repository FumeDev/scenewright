/** Upper-body choreography with finite-radius swept clearance in metres.
 * Bake in Node for large groups. The same solved joint samples drive
 * collision checks, per-person queries and the instanced GPU rig. */
import {marchers,type FormationPlan,type MarcherOptions} from "scenewright/formation";
import type {buffer} from "scenewright";
import type {SurfacePart} from "scenewright/surfaces";
type Vec=readonly number[];
type V=[number,number,number];
type Side=-1|1;
const clamp=(x:number)=>Math.min(1,Math.max(0,x));
const mix=(a:Vec,b:Vec,u:number):V=>[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,a[2]+(b[2]-a[2])*u];
const dist=(a:Vec,b:Vec)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const delta=(a:Vec,b:Vec):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a:Vec,b:Vec,k:number):V=>[a[0]+k*b[0],a[1]+k*b[1],a[2]+k*b[2]];
function point(p:Vec){
  if(p?.length!==3||!p.every(Number.isFinite))throw Error("Expected finite XYZ coordinates");
  return p;
}
function positive(x:number,label:string){
  if(!(x>0&&Number.isFinite(x)))throw Error("Use positive "+label);
  return x;
}
export interface MemberCapsule {
  name:string;
  a:Vec;
  /** Omit b for a ball. */
  b?:Vec;
  radius:number;
}
export interface Member {
  id:string|number;
  parts:readonly MemberCapsule[];
}
export interface EnsembleWitness {
  time:number;
  pair:[number|string,number|string];
  parts:[string,string];
  /** Measured surface separation at the witness, metres. */
  clearance:number;
  /** False when further subdivision is needed to establish a collision. */
  confirmed:boolean;
  detail:string;
}
export interface SweepReport {
  safe:boolean;
  /** Number of distinct part pairs flagged in this interval. */
  conflicts:number;
  unresolved:number;
  candidates:number;
  probes:number;
  /** Guaranteed lower bound when safe. Capped at the requested gap. */
  lower:number;
  witness?:EnsembleWitness;
}
type Shape={a:Vec;b:Vec;c:Vec;d:Vec;r:number;name:string;arm:number};
type Agent={id:string|number;lo:V;hi:V;parts:Shape[]};
function agent(id:string|number):Agent {
  return {id,lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity],parts:[]};
}
function shape(actor:Agent,name:string,r:number,a:Vec,b:Vec,c:Vec,d:Vec,arm=-1){
  actor.parts.push({a,b,c,d,name,r,arm});
  for(let k=0;k<3;k++){
    actor.lo[k]=Math.min(actor.lo[k],a[k]-r,b[k]-r,c[k]-r,d[k]-r);
    actor.hi[k]=Math.max(actor.hi[k],a[k]+r,b[k]+r,c[k]+r,d[k]+r);
  }
}

// Exact closest points of two closed line segments at one instant.
function separation(a:Vec,b:Vec,c:Vec,d:Vec){
  const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=d[0]-c[0],vy=d[1]-c[1],vz=d[2]-c[2];
  const x=a[0]-c[0],y=a[1]-c[1],z=a[2]-c[2];
  const A=ux*ux+uy*uy+uz*uz,B=ux*vx+uy*vy+uz*vz,C=vx*vx+vy*vy+vz*vz;
  const D=ux*x+uy*y+uz*z,E=vx*x+vy*y+vz*z;
  const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,det=nx*nx+ny*ny+nz*nz;
  let s=det?clamp(((vy*z-vz*y)*nx+(vz*x-vx*z)*ny+(vx*y-vy*x)*nz)/det):0;
  const t=C?clamp((E+B*s)/C):0;
  s=A?clamp((B*t-D)/A):0;
  return Math.sqrt((x+s*ux-t*vx)**2+(y+s*uy-t*vy)**2+(z+s*uz-t*vz)**2);
}

function blank(gap:number):SweepReport{
  return {safe:true,conflicts:0,unresolved:0,candidates:0,probes:0,lower:gap};
}
type Conflict=(a:Shape,b:Shape)=>void;
function check(actors:Agent[],gap:number,from:number,to:number,onConflict?:Conflict){
  const out=blank(gap);
  actors.sort((a,b)=>a.lo[0]-b.lo[0]);
  for(let i=0;i<actors.length;i++){
    const A=actors[i];
    for(let j=i+1;j<actors.length;j++){
      const B=actors[j];
      if(B.lo[0]>A.hi[0]+gap)break;
      if(A.lo[2]>B.hi[2]+gap||B.lo[2]>A.hi[2]+gap||A.lo[1]>B.hi[1]+gap||B.lo[1]>A.hi[1]+gap)continue;
      out.candidates++;
      for(const x of A.parts)for(const y of B.parts){
        const r=x.r+y.r,pad=r+gap;
        let skip=false;
        for(let k=0;k<3;k++){
          if(Math.max(x.a[k],x.b[k],x.c[k],x.d[k])+pad<Math.min(y.a[k],y.b[k],y.c[k],y.d[k])||
             Math.min(x.a[k],x.b[k],x.c[k],x.d[k])-pad>Math.max(y.a[k],y.b[k],y.c[k],y.d[k])){
            skip=true;break;
          }
        }
        if(skip)continue;
        const da=delta(x.c,x.a),db=delta(x.d,x.b),dc=delta(y.c,y.a),dd=delta(y.d,y.b);
        // Every point velocity is a convex combination of its endpoints.
        // Use relative velocities so rigid translation costs one probe.
        const bound=Math.max(dist(da,dc),dist(da,dd),dist(db,dc),dist(db,dd));
        const visit=(u:number,half:number,depth:number):boolean=>{
          const d=separation(mix(x.a,x.c,u),mix(x.b,x.d,u),mix(y.a,y.c,u),mix(y.b,y.d,u))-r;
          out.probes++;
          if(d-half*bound>=gap)return true;
          if(d>=gap&&depth<12)return visit(u-half/2,half/2,depth+1)&&visit(u+half/2,half/2,depth+1);
          out.lower=Math.min(out.lower,d-half*bound);
          out.safe=false;out.conflicts++;
          if(d>=gap)out.unresolved++;
          if(!out.witness||d<out.witness.clearance){
            const time=from+(to-from)*u;
            out.witness={time,clearance:d,confirmed:d<gap,pair:[A.id,B.id],parts:[x.name,y.name],
              detail:A.id+" "+x.name+" vs "+B.id+" "+y.name+" at "+time+" s, "+d+" m clearance"+
                (d<gap?" (need "+gap+" m)":" (unresolved sweep)")};
          }
          onConflict?.(x,y);
          return false;
        };
        visit(.5,.5,0);
      }
    }
  }
  return out;
}

/** Certify clearance between different members for one interval of linear
 * endpoint motion. Stable IDs, part order, names and radii are required.
 * Nearby pairs are selected by swept bounding boxes in 3D. Overlaps within
 * a member (e.g. elbow joints) are intentionally excluded. */
export function ensembleSweep(start:readonly Member[],end:readonly Member[],options:{from?:number;to?:number;gap?:number}={}){
  const {from=0,to=1,gap=0}=options;
  if(!Number.isFinite(from)||!Number.isFinite(to)||from>=to||!(gap>=0&&Number.isFinite(gap)))
    throw Error("Use increasing times and a nonnegative gap");
  if(start.length!==end.length||start.length<2)throw Error("Need at least two matching members");
  const seen=new Set<number|string>();
  const actors=start.map((m,i)=>{
    const b=end[i];
    if(seen.has(m.id)||m.id!==b.id||m.parts.length!==b.parts.length||!m.parts.length)
      throw Error("Keep unique member IDs and the same parts in the same order");
    seen.add(m.id);
    const A=agent(m.id);
    m.parts.forEach((p,j)=>{
      const q=b.parts[j];
      if(p.name!==q.name||p.radius!==q.radius)throw Error("Keep capsule names and radii fixed between poses");
      shape(A,p.name,positive(p.radius,"capsule radius"),point(p.a),point(p.b??p.a),point(q.a),point(q.b??q.a));
    });
    return A;
  });
  return check(actors,gap,from,to);
}

export interface EnsembleRoot {
  /** Ground point between the feet. */
  position:Vec;
  /** Forward is +Z at zero, positive radians turn toward +X. */
  yaw:number;
  height:number;
  /** Optional vertical shift of shoulders and torso, metres. */
  bounce?:number;
}
export interface ArmCue {
  id:number;
  t:number;
  side:Side;
  root:EnsembleRoot;
}
export interface Gesture {
  /** Degrees of elevation from hanging (0) through horizontal (90) to overhead (180). */
  raise:number;
  /** Horizontal aim in degrees. 0 outward, 90 forward, negative behind. */
  forward?:number;
  /** Elbow bend in degrees toward the front of the body. */
  bend?:number;
  /** Keep this arm authored and make its neighbours yield. */
  fixed?:boolean;
}
export interface EnsembleOptions {
  /** Use a FormationPlan, or supply count, duration and root for custom rigs. */
  plan?:FormationPlan;
  count?:number;
  duration?:number;
  root?:(id:number,t:number)=>EnsembleRoot;
  fps:number;
  gesture:(cue:ArmCue)=>Gesture;
  /** Anticipation and recovery time around a near miss. */
  ease?:number;
  /** Extra separation between capsule surfaces in metres. */
  gap?:number;
  /** Set false for an audit without changing the gesture. */
  correct?:boolean;
  /** Throw on remaining collisions. Defaults to true when correcting. */
  strict?:boolean;
}

type Arm={shoulder:V;elbow:V;hand:V;tuck:number};
type Actor={root:V;h:number;left:Arm;right:Arm};
export interface EnsembleBake {fps:number;duration:number;frames:Actor[][]}
export type SolvedArm=Readonly<Arm>;
export interface EnsembleReport extends SweepReport {
  /** Part-pair intervals that would have failed before pose correction. */
  initial:number;
  /** Distinct people whose arm paths changed at least once. */
  adjusted:number;
  passes:number;
  peakHandSpeed:number;
}
type Target={yaw:number;raise:number;forward:number;bend:number;fixed:boolean};
const rad=Math.PI/180;
function target(yaw:number,g:Gesture):Target{
  const {raise,forward=0,bend=10,fixed=false}=g;
  if(!(raise>=0&&raise<=180&&Math.abs(forward)<=100&&bend>=0&&bend<=150))
    throw Error("Gesture angles in degrees: raise 0–180, forward -100–100, bend 0–150");
  return {yaw,raise:raise*rad,forward:forward*rad,bend:bend*rad,fixed};
}
function armAt(root:V,h:number,s:Side,g:Target,tuck:number):Arm{
  const right:V=[s*Math.cos(g.yaw),0,-s*Math.sin(g.yaw)],front:V=[Math.sin(g.yaw),0,Math.cos(g.yaw)];
  const reach=1-tuck;
  const angle=g.raise*reach,aim=g.forward*reach;
  const bend=g.bend*reach+rad*48*tuck;
  const side=Math.sin(angle)*Math.cos(aim),f=Math.sin(angle)*Math.sin(aim);
  const shoulder=add([root[0],root[1]+.791*h,root[2]],right,.117*h);
  const upper=add(add([0,-Math.cos(angle),0],right,side),front,f);
  const elbow=add(shoulder,upper,.171*h);
  const pole=add(add([0,0,0],front,Math.cos(aim)),right,-Math.sin(aim));
  const fore=add(add([0,0,0],upper,Math.cos(bend)),pole,Math.sin(bend));
  return {shoulder,elbow,hand:add(elbow,fore,.174*h),tuck};
}

// Match the marchers() upper body frame, including the stride bounce.
// Arms are solved in world coordinates and can also drive a custom rig.
function formationRoot(plan:FormationPlan,id:number,t:number):EnsembleRoot{
  const pose=plan.sample(id,t),person=plan.person(id);
  const leg=plan.legs.find(l=>t<=l.end)??plan.legs[plan.legs.length-1];
  if(!leg)throw Error("Give marchers two formation keys. Repeat a layout to stand still");
  const v=clamp((t-leg.start)/(leg.end-leg.start)),path=leg.paths[id],m=path.length-1;
  const s=v*v*(3-2*v)*m,k=Math.min(m-1,Math.floor(s));
  const travelled=path[k]+(path[k+1]-path[k])*(s-k);
  const phase=travelled/Math.max(1e-8,path[m])*Math.max(1,Math.round(path[m]/person.stride));
  const bounce=person.height*.009*Math.min(1,path[m])*Math.sin(2*Math.PI*phase)**2;
  return {height:person.height,position:pose.position,yaw:pose.yaw,bounce};
}
function memberSweep(start:Actor[],end:Actor[],id:number){
  const a=start[id],b=end[id],h=a.h,out=agent(id);
  const axis=(p:Vec,y:number):V=>[p[0],p[1]+y*h,p[2]];
  shape(out,"torso",.13*h,axis(a.root,.45),axis(a.root,.842),axis(b.root,.45),axis(b.root,.842));
  shape(out,"head",.10*h,axis(a.root,.90),axis(a.root,1.035),axis(b.root,.90),axis(b.root,1.035));
  function limb(x:Arm,y:Arm,index:number,label:string){
    shape(out,label+" sleeve",.035*h,x.shoulder,x.elbow,y.shoulder,y.elbow,index);
    shape(out,label+" forearm",.032*h,x.elbow,x.hand,y.elbow,y.hand,index);
    shape(out,label+" hand",.039*h,x.hand,x.hand,y.hand,y.hand,index);
  }
  limb(a.left,b.left,2*id,"left");limb(a.right,b.right,2*id+1,"right");
  return out;
}
function summarize(reports:SweepReport[],gap:number){
  const combined=blank(gap);
  for(const r of reports){
    combined.safe&&=r.safe;
    combined.conflicts+=r.conflicts;combined.probes+=r.probes;
    combined.candidates+=r.candidates;combined.unresolved+=r.unresolved;
    combined.lower=Math.min(r.lower,combined.lower);
    if(r.witness&&(!combined.witness||r.witness.clearance<combined.witness.clearance))
      combined.witness=r.witness;
  }
  return combined;
}

/** Bake gestures with fixed bone lengths at each sample. Correct dangerous
 * arm movements by anticipating neighbouring capsules and lowering the elbow.
 * Ground paths are never moved. Use report and interval() for diagnostics.
 * Linear sweeps between baked joint positions exclude within-person contacts. */
export function ensemble(options:EnsembleOptions){
  const {plan,fps,gesture,root,count=plan?.count,duration=plan?.duration,gap=.025,ease=.32,correct=true,strict=correct}=options;
  if(count===undefined||duration===undefined||!Number.isSafeInteger(count)||count<1||(!root&&!plan))
    throw Error("Supply plan or count, duration and root");
  if(plan&&(plan.count!==count||root))throw Error("Use the plan's count and root, or omit plan for custom trajectories");
  if(![gap,ease].every(x=>x>=0&&Number.isFinite(x)))throw Error("Expected finite nonnegative gap and ease");
  const last=Math.max(1,Math.ceil(positive(fps,"fps")*positive(duration,"duration")-1e-9));
  const targets:Target[][]=[],frames:Actor[][]=[];
  const at=(f:number)=>Math.min(f/fps,duration);
  for(let f=0;f<=last;f++){
    const t=at(f),row:Actor[]=[],desired:Target[]=[];
    for(let id=0;id<count;id++){
      const sample=root?root(id,t):formationRoot(plan!,id,t);
      const {yaw,height:h,position,bounce=0}=sample;
      point(position);positive(h,"person height");
      if(!Number.isFinite(yaw)||!Number.isFinite(bounce)||f&&frames[0][id].h!==h)
        throw Error("Keep height fixed and yaw and bounce finite for person "+id+" at "+t+" s");
      const p:V=[position[0],position[1]+bounce,position[2]];
      const solve=(side:Side)=>{
        const g=target(yaw,gesture({id,t,side,root:sample}));
        desired.push(g);return armAt(p,h,side,g,0);
      };
      row.push({root:p,h,left:solve(-1),right:solve(1)});
    }
    frames.push(row);targets.push(desired);
  }
  const countArms=2*count,span=Math.ceil(ease*fps);
  const weights=new Float32Array((last+1)*countArms);
  const dirty=new Uint8Array(last).fill(1),reports=Array<SweepReport>(last);
  const touched=new Set<number>();
  let passes=0,initial=0;
  for(;;){
    passes++;
    const need=new Set<number>();
    for(let f=0;f<last;f++)if(dirty[f]){
      dirty[f]=0;
      const actors=frames[f].map((_,id)=>memberSweep(frames[f],frames[f+1],id));
      const adjust=(a:Shape,b:Shape)=>{
        for(const arm of [a.arm,b.arm])if(arm>=0){
          if(!targets[f][arm].fixed)need.add(f*countArms+arm);
          if(!targets[f+1][arm].fixed)need.add((f+1)*countArms+arm);
        }
      };
      reports[f]=check(actors,gap,at(f),at(f+1),correct?adjust:undefined);
    }
    if(passes===1)initial=summarize(reports,gap).conflicts;
    if(!need.size||passes>=10)break;
    // Accumulate all constraints before changing any targets. This keeps
    // simultaneous responses independent of the order of broad-phase pairs.
    let changed=false;
    const update=new Set<number>(),before=weights.slice();
    for(const j of need){
      const f=Math.floor(j/countArms),arm=j%countArms;
      const required=Math.min(1,before[j]+(passes>=6?1:.16));
      for(let k=Math.max(0,f-span);k<=Math.min(last,f+span);k++){
        if(targets[k][arm].fixed)continue;
        const u=span?1-Math.abs(f-k)/span:1;
        const w=required*u*u*(3-2*u),index=k*countArms+arm;
        if(w>weights[index]+1e-6){weights[index]=w;update.add(index);}
      }
    }
    for(const index of update){
      const f=Math.floor(index/countArms),arm=index%countArms,id=arm>>1;
      const actor=frames[f][id],side=arm%2===0?-1:1;
      actor[side===1?"right":"left"]=armAt(actor.root,actor.h,side,targets[f][arm],weights[index]);
      touched.add(id);changed=true;
      if(f>0)dirty[f-1]=1;
      if(f<last)dirty[f]=1;
    }
    if(!changed)break;
  }
  const summary=summarize(reports,gap);
  if(strict&&!summary.safe)throw Error(summary.witness!.detail+". Widen root spacing, relax fixed cues, increase fps or lower the arm earlier");
  let peakHandSpeed=0;
  for(let f=0;f<last;f++)for(let i=0;i<count;i++){
    const a=frames[f][i],b=frames[f+1][i];
    peakHandSpeed=Math.max(peakHandSpeed,Math.max(dist(a.left.hand,b.left.hand),dist(a.right.hand,b.right.hand))/(at(f+1)-at(f)));
  }
  const report:EnsembleReport={...summary,initial,adjusted:touched.size,passes,peakHandSpeed};
  return ensemblePlayback({fps,duration,frames,report,reports});
}

export type EnsembleCache=EnsembleBake & {report:EnsembleReport;reports:SweepReport[]};
/** Reload saved joint paths without solving again. arm() interpolates the
 * same world-space line segments used in the capsule clearance test. */
export function ensemblePlayback(bake:EnsembleCache){
  const {fps,duration,frames,reports,report}=bake;
  const n=frames[0]?.length,last=frames.length-1;
  if(!n||!last||frames.some(row=>row.length!==n)||reports.length!==last)throw Error("Invalid ensemble cache topology");
  function index(t:number){
    if(!(t>=0&&t<=duration+1e-8))throw Error("Time outside ensemble");
    return Math.min(last-1,Math.floor(t*fps));
  }
  function arm(id:number,side:Side,t:number):SolvedArm{
    if(!Number.isInteger(id)||id<0||id>=n||Math.abs(side)!==1)throw Error("Invalid ensemble member or side");
    const f=index(t),u=clamp((t-f/fps)/(Math.min(duration,(f+1)/fps)-f/fps));
    const k=side===-1?"left":"right",a=frames[f][id][k],b=frames[f+1][id][k];
    return {shoulder:mix(a.shoulder,b.shoulder,u),elbow:mix(a.elbow,b.elbow,u),hand:mix(a.hand,b.hand,u),
      tuck:a.tuck+(b.tuck-a.tuck)*u};
  }
  /** Export the interpolated capsule geometry for independent checks
   * or custom props. The seven joint endpoints use world coordinates. */
  function members(t:number):Member[]{
    const f=index(t),u=clamp((t-f/fps)/(Math.min(duration,(f+1)/fps)-f/fps));
    const row=frames[f].map((a,i)=>({root:mix(a.root,frames[f+1][i].root,u),h:a.h,left:arm(i,-1,t),right:arm(i,1,t)}));
    return row.map((_,i)=>{
      const m=memberSweep(row,row,i);
      return {id:i,parts:m.parts.map(({a,b,name,r})=>({a,b,name,radius:r}))};
    });
  }
  return {bake,count:n,fps,duration,arm,report,members,interval:(t:number)=>reports[index(t)]};
}
export type Ensemble=ReturnType<typeof ensemblePlayback>;

/** No built-in meshes. Include as a surfaces part, then use e.g.
 * chorusArm(i, -1., t).hand in any custom patch. Also provides .shoulder,
 * .elbow, .height and .tuck. i is the original ID, even after omissions. */
export function ensembleData(clip:Ensemble,makeBuffer:typeof buffer,name="chorus"):SurfacePart{
  if(!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name))throw Error("Use a WGSL identifier as the ensemble name");
  const {fps,duration,frames}=clip.bake;
  const last=frames.length-1,rows=2*clip.count*frames.length;
  if(rows>2_796_202)throw Error("Split this clip into shorter ensemble shots for the GPU buffer");
  const code=`
struct GGJoints { shoulder:vec3f, height:f32, elbow:vec3f, tuck:f32, hand:vec3f }
var<storage,read> GGPaths:array<GGJoints>;
fn GGArm(i:u32,side:f32,t:f32)->GGJoints{
  let clock=clamp(t,0.,${duration.toExponential(10)})*${fps.toExponential(10)};
  let f=min(u32(clock),${last-1}u);
  let u=clamp((clock-f32(f))/max(.000001,min(1.,${(duration*fps).toExponential(10)}-f32(f))),0.,1.);
  let index=2u*(${clip.count}u*f+i)+select(0u,1u,side>0.);
  let a=GGPaths[index];let b=GGPaths[index+${2*clip.count}u];
  return GGJoints(mix(a.shoulder,b.shoulder,u),a.height,mix(a.elbow,b.elbow,u),mix(a.tuck,b.tuck,u),mix(a.hand,b.hand,u));
}
fn GGSleeve(u:f32,v:f32,g:GGJoints,upper:bool)->vec3f{
  let a=select(g.elbow,g.shoulder,upper);let b=select(g.hand,g.elbow,upper);
  let r=select(.031,.034,upper)*g.height;
  return swCapsule(fract(u),v,a,b,r);
}
fn GGGlove(u:f32,v:f32,g:GGJoints)->vec3f{
  let r=.038*g.height;
  return select(swBall(fract(u),v,g.hand,vec3f(r)),g.hand+vec3f(0,r,0),v==1.);
}`.replaceAll("GG",name);
  return {code,patches:{},bindings:()=>{
    const data=[];
    for(const frame of frames)for(const actor of frame){
      for(const {shoulder,elbow,hand,tuck} of [actor.left,actor.right])data.push({shoulder,height:actor.h,elbow,tuck,hand});
    }
    return {[name+"Paths"]:makeBuffer(rows,{data})};
  }};
}
export interface EnsembleStyle extends MarcherOptions {
  /** Hex or linear WGSL colour. i is the paired arm index. */
  gloves?:string;
  sleeves?:string;
}

/** Render marchers with solved upper bodies. Use in place of marchers()
 * with the original plan. GPU patches NAMEArm, NAMEForearm and NAMEHand
 * have two copies per visible person, left then right. */
export function ensemblePart(plan:FormationPlan,clip:Ensemble,makeBuffer:typeof buffer,style:EnsembleStyle={}){
  if(clip.count!==plan.count)throw Error("Use the formation that drove these gestures");
  const name=style.name??"chorus";
  const base=marchers(plan,makeBuffer,{...style,name}),data=ensembleData(clip,makeBuffer,name);
  const arms=base.patches[name+"Arm"],color=style.sleeves??arms.color;
  const lookup=name+"Arm("+name+"Id(i/2u),select(-1.,1.,i%2u==1u),t)";
  const patches:SurfacePart["patches"]={...base.patches};
  for(const upper of [true,false])patches[name+(upper?"Arm":"Forearm")]={
    ...arms,cells:[6,8],position:name+"Sleeve(u,v,"+lookup+","+upper+")",color};
  patches[name+"Hand"]={...arms,cells:[7,6],position:name+"Glove(u,v,"+lookup+")",color:style.gloves??"#fff3cf",roughness:.5};
  return {code:base.code+"\n"+data.code,patches,copy:base.copy,
    bindings:()=>({...base.bindings!(),...data.bindings!()})};
}
