/** Kinematic routing, in metres. Choose the order of contacts; the solver
 * finds tangent points, bend lengths and where the free ends must go.
 * No time integration. Evaluate independently at any time, including seeks. */
type Vec = readonly number[];
type V3 = [number,number,number];
const add=(a:Vec,b:Vec,k=1):V3=>[a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k];
const sub=(a:Vec,b:Vec)=>add(a,b,-1);
const mul=(a:Vec,k:number):V3=>[a[0]*k,a[1]*k,a[2]*k];
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vec,b:Vec):V3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=(v:Vec)=>Math.hypot(...v);
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
function point(v:Vec,label:string):V3 {
  if(v?.length!==3||!v.every(Number.isFinite))throw Error(label+" needs finite XYZ");
  return mul(v,1);
}
function unit(v:Vec,label:string) {
  const d=norm(v);
  if(!(d>1e-10&&Number.isFinite(d)))throw Error(label+" needs a nonzero direction");
  return mul(v,1/d);
}
function positive(x:number,label:string) {
  if(!Number.isFinite(x)||x<=0)throw Error(label+" must be positive and finite");
  return x;
}
function count(n:number) {
  if(!Number.isSafeInteger(n)||n<1)throw Error("Expected a positive integer count");
  return n;
}

/** A round guide. View along -axis to read clockwise/counterclockwise.
 * Its two neighbours must lie in its plane. Radius excludes cord and gap. */
export interface Pulley {
  at:Vec;
  radius:number;
  turn:"cw"|"ccw";
  axis?:Vec;
  gap?:number;
}
/** Plain XYZ and {at,bend} mark virtual corners. Rounding cuts across
 * the inside. To hit an exact interior mark, place it on a straight run. */
export type RopeGuide = Vec | {at:Vec; bend:number} | Pulley | EyePoint;
interface EyePoint { at:Vec; innerRadius:number; trimLimit:number }
export interface RopeOptions {
  radius:number;
  through:readonly RopeGuide[];
  /** Default corner centreline radius, 3 cord radii. */
  bend?:number;
  /** Extra surface clearance at pulleys. Allow for polygonal chord error. */
  gap?:number;
}

/** Spread three points into through. The middle point is the exact eye
 * centre, usable with grip or marks. Supply
 * the clear inner radius and half the required straight run. Leave enough
 * room beyond each lip for adjacent fillets to finish before the opening. */
export function throughEye(center:Vec,axis:Vec,halfRun:number,innerRadius:number,halfDepth=0):RopeGuide[] {
  const dir=unit(point(axis,"Eye axis"),"Eye axis");
  positive(halfRun,"Eye half-run");
  positive(innerRadius,"Eye inner radius");
  if(!(halfDepth>=0&&halfDepth<=halfRun))throw Error("Eye half-depth must lie within half-run");
  const p=point(center,"Eye");
  return [-1,0,1].map(sign=>({at:add(p,dir,sign*halfRun),innerRadius,trimLimit:halfRun-halfDepth}));
}

type Span={s:number,length:number,p:V3,d:V3,inward?:V3,r:number};
export interface RopePose {
  radius:number;
  length:number;
  /** Upper bound on spatial speed per material metre (default 1). */
  speedBound?:number;
  /** Material coordinates at the beginning and end of each contact arc.
   * Both equal for straight guides. May lie off the material during threading. */
  contacts:[number,number][];
  at:(metres:number)=>V3;
  tangent:(metres:number)=>V3;
  points:(segments:number)=>V3[];
  /** Upper bound on centreline chord deviation from the analytic curve. */
  chordBound:(segments:number)=>number;
}

/** Solve a smooth route once per pose. fit(length,lead) puts material
 * coordinate lead at the first guide. Both ends continue straight if needed.
 * To animate a tip entering or leaving the route, use clip(length,lead). */
export function ropePath({radius,through,bend=3*radius,gap=0}:RopeOptions) {
  positive(radius,"Cord radius");
  if(through.length<2)throw Error("Give the rope at least two guides");
  const last=through.length-1;
  const nodes=through.map((g,i)=>{
    const label="Guide "+i;
    const guide=Array.isArray(g)?undefined:g as Pulley|EyePoint|{at:Vec;bend:number};
    const at=point(guide?guide.at:g as Vec,label);
    if(guide && "innerRadius" in guide){
      if(guide.innerRadius<=radius)throw Error(label+" eye too narrow for cord radius "+radius);
      return {at,r:0,axis:undefined,bend,eye:guide};
    }
    if(guide && "turn" in guide){
      if(i===0||i===last)throw Error(label+" pulley needs an approach and a departure point");
      const gapHere=guide.gap??gap;
      if(!(gapHere>=0&&Number.isFinite(gapHere)))throw Error(label+" needs a nonnegative gap");
      if(!["cw","ccw"].includes(guide.turn))throw Error(label+" turn must be cw or ccw");
      const axis=unit(point(guide.axis??[0,0,1],label),label);
      return {at,r:positive(guide.radius,label+" radius")+radius+gapHere,
        axis:mul(axis,guide.turn==="cw"?-1:1),bend};
    }
    return {at,r:0,axis:undefined,bend:guide?.bend??bend};
  });
  // A directed normal n gives radial offset d × n times radius for tangent d.
  // Equate endpoint offsets perpendicular to d to get the tangent angle.
  const lines=nodes.slice(1).map((b,i)=>{
    const a=nodes[i],v=sub(b.at,a.at),label="Guides "+i+" and "+(i+1);
    const e=unit(v,label),n=a.axis??b.axis;
    if(!n)return {p:a.at,q:b.at,d:e};
    if(Math.abs(dot(e,n))>1e-8 || (b.axis&&norm(cross(b.axis,n))>1e-8))
      throw Error(label+" must share a pulley plane. Add straight tangent waypoints before leaving it");
    const sine=(a.r-b.r*(b.axis?dot(n,b.axis):0))/norm(v);
    if(Math.abs(sine)>=1)throw Error(label+" have no tangent. Increase spacing or reduce radii");
    const d=add(mul(e,Math.sqrt(1-sine*sine)),cross(n,e),sine);
    return {p:a.axis?add(a.at,cross(d,a.axis),a.r):a.at,
      q:b.axis?add(b.at,cross(d,b.axis),b.r):b.at,d};
  });
  const bends=nodes.map((node,i)=>{
    if(i===0||i===last)return;
    const a=lines[i-1],b=lines[i],x=cross(a.d,b.d),cos=dot(a.d,b.d);
    let angle=Math.atan2(norm(x),cos),r=node.r,n=node.axis;
    if(n){
      if(angle<1e-10)return;
      if(dot(x,n)<0)angle=2*Math.PI-angle;
    }else{
      if(angle<1e-10)return;
      if(Math.PI-angle<1e-8)throw Error("Guide "+i+" reverses direction. Use a pulley for a U-turn");
      n=unit(x,"Corner "+i);
      r=positive(node.bend,"Guide "+i+" bend");
      if(r<=radius)throw Error("Guide "+i+" bend must exceed the cord radius");
      const trim=r*Math.tan(angle/2);
      if(node.eye&&trim>node.eye.trimLimit+1e-10)
        throw Error("Guide "+i+" bend enters the eye. Increase half-run or reduce bend");
      a.q=add(a.q,a.d,-trim);
      b.p=add(b.p,b.d,trim);
    }
    return {inward:cross(n,a.d),length:r*angle,r};
  });
  const spans:Span[]=[],marks:[number,number][]=[[0,0]];
  let length=0,minRadius=Infinity;
  lines.forEach(({p,q,d},i)=>{
    const run=dot(sub(q,p),d);
    if(run< -1e-10)throw Error("Bends between guides "+i+" and "+(i+1)+" overlap by "+(-run)+" m. Reduce bend or separate guides");
    if(run>0){spans.push({s:length,p,d,length:run,r:Infinity});length+=run;}
    const start=length,arc=bends[i+1];
    if(arc){
      spans.push({s:length,p:q,d,...arc});
      minRadius=Math.min(minRadius,arc.r);
      length+=arc.length;
    }
    marks.push([start,length]);
  });
  positive(length,"Route length");
  function clip(total:number,lead=0):RopePose {
    positive(total,"Material length");
    if(!Number.isFinite(lead))throw Error("Lead must be finite");
    function sample(m:number,tangent:boolean){
      if(!(m>=0&&m<=total))throw Error("Material coordinate "+m+" outside 0.."+total+" m");
      const s=m-lead;
      if(s<=0)return tangent?mul(lines[0].d,1):add(nodes[0].at,lines[0].d,s);
      if(s>=length)return tangent?mul(lines[last-1].d,1):add(nodes[last].at,lines[last-1].d,s-length);
      let lo=0,hi=spans.length;
      while(hi-lo>1){const k=(lo+hi)>>1;if(spans[k].s>s)hi=k;else lo=k;}
      const a=spans[lo],u=s-a.s;
      if(!a.inward)return tangent?mul(a.d,1):add(a.p,a.d,u);
      const theta=u/a.r,sin=Math.sin(theta),cos=Math.cos(theta);
      return tangent?add(mul(a.d,cos),a.inward,sin):add(add(a.p,a.d,a.r*sin),a.inward,a.r*(1-cos));
    }
    return {radius,length:total,contacts:marks.map(([a,b])=>[a+lead,b+lead]),
      at:m=>sample(m,false),tangent:m=>sample(m,true),
      points:n=>Array.from({length:count(n)+1},(_,i)=>sample(total*(i/n),false)),
      chordBound:n=>(total/count(n))**2/(8*minRadius)};
  }
  function fit(total:number,lead=0){
    if(lead<0||total<length+lead-1e-10)
      throw Error("Need "+length+" m of route plus nonnegative lead "+lead+" m, available "+total+" m. Shorten the path or use clip for partial threading");
    return clip(total,lead);
  }
  /** Put one material coordinate at a chosen contact. Use fraction .5
   * for the middle of a bend, 0 for entry and 1 for exit. */
  function grip(total:number,material:number,guide:number,fraction=.5) {
    if(!(material>=0&&material<=total&&Number.isInteger(guide)&&marks[guide]&&fraction>=0&&fraction<=1))
      throw Error("Grip needs a valid material coordinate, guide index and fraction in [0,1]");
    const [a,b]=marks[guide];
    return clip(total,material-(a+(b-a)*fraction));
  }
  return {length,marks,clip,fit,grip};
}

/** Solve for one free control (sag, moving guide, pull distance...) so the
 * length between two grips is exact. Use a continuous bracket without wrap changes. */
export function takeUp(target:number,range:readonly [number,number],route:(value:number)=>ReturnType<typeof ropePath>){
  positive(target,"Target length");
  let [a,b]=range;
  if(!Number.isFinite(a)||!Number.isFinite(b)||a>=b)throw Error("Expected increasing finite take-up range");
  const fa=route(a).length-target,fb=route(b).length-target;
  if(!fa)return a;
  if(!fb)return b;
  if(Math.sign(fa)===Math.sign(fb))throw Error("Target "+target+" m not bracketed by "+(fa+target)+" and "+(fb+target)+" m. Widen range or release a grip");
  for(let i=0;i<60;i++){
    const m=(a+b)/2,f=route(m).length-target;
    if(Math.abs(f)<1e-11)return m;
    if(Math.sign(f)===Math.sign(fa))a=m;else b=m;
  }
  throw Error("Discontinuous take-up path. Check pulley turn directions");
}

/** Distance between closed segments, including parallel runs and point guards. */
function separation(a:Vec,b:Vec,c:Vec,d:Vec){
  const u=sub(b,a),v=sub(d,c),w=sub(a,c);
  const A=dot(u,u),B=dot(u,v),C=dot(v,v),D=dot(u,w),E=dot(v,w);
  const n=cross(u,v),det=dot(n,n);
  let s=det?clamp(dot(cross(v,w),n)/det):0;
  const t=C?clamp((E+B*s)/C):0;
  s=A?clamp((B*t-D)/A):0;
  return norm(add(add(w,u,s),v,-t));
}
export interface RopeGuard { a:Vec; b?:Vec; radius:number; name?:string }
/** Check the polygonal centreline against sphere/capsule obstacles and
 * itself. Local neighbours closer than pi radii along the material are
 * excluded from self tests. Increase segments until chordBound is below
 * your clearance budget. Does not test the swept interval between poses. */
export function ropeClearance(pose:RopePose,segments:number,guards:readonly RopeGuard[]=[]) {
  const p=pose.points(segments),r=pose.radius,h=pose.length/segments;
  const skip=1+Math.ceil(Math.PI*r/h),reach=h*(pose.speedBound??1);
  let clearance=Infinity,detail="";
  function record(i:number,other:string,gap:number){
    if(gap>=clearance)return;
    clearance=gap;
    detail="Cord at "+(i*h).toPrecision(5)+"–"+((i+1)*h).toPrecision(5)+" m vs "+other+": "+gap+" m clearance";
  }
  guards.forEach(({a,b=a,radius,name},j)=>{
    point(a,"Guard");point(b,"Guard");positive(radius,"Guard radius");
    for(let i=0;i<segments;i++)record(i,name??"guard "+j,separation(p[i],p[i+1],a,b)-r-radius);
  });
  for(let i=0;i<segments;i++){
    const a=p[i],b=p[i+1];
    for(let j=i+skip;j<segments;j++){
      const c=p[j],d=p[j+1],margin=2*r+clearance;
      if(Math.abs(a[0]-c[0])>margin+2*reach||Math.abs(a[1]-c[1])>margin+2*reach||Math.abs(a[2]-c[2])>margin+2*reach)continue;
      if(Math.max(a[0],b[0])+margin<Math.min(c[0],d[0])||Math.max(c[0],d[0])+margin<Math.min(a[0],b[0]))continue;
      const gap=separation(a,b,c,d)-2*r;
      if(gap<clearance)record(i,"cord at "+(j*h).toPrecision(5)+" m",gap);
    }
  }
  if(!Number.isFinite(clearance))throw Error("No nonlocal segments. Add guards or increase segments");
  return {error:Math.max(0,-clearance),clearance,detail};
}

// Parallel transport a unit transverse direction by the shortest rotation.
// Keep the first ring coherent through time as well as along the cord.
function transport(from:Vec,to:Vec,x:Vec){
  const axis=cross(from,to),den=1+dot(from,to);
  if(den<1e-7)throw Error("Tangent reversed between samples. Increase segments or fps");
  const y=add(add(x,cross(axis,x)),cross(axis,cross(axis,x)),1/den);
  return unit(add(y,to,-dot(to,y)),"Ring normal");
}
export interface RopeTubeOptions {
  fps:number;
  duration:number;
  segments:number;
  sides?:number;
  /** Unique WGSL identifier. Defaults to cord. */
  name?:string;
  /** Initial seam direction. Projected perpendicular to the first tangent. */
  seam?:Vec;
  /** Reject jumps larger than this many metres per frame at any material
   * ring. Useful when a turn may switch between zero and a full wrap. */
  maxStep?:number;
  pose:(t:number)=>RopePose;
}
/** Bake parallel-transported tube rings for surfaces(). Use code, patch
 * and render(shot,{[tube.name]:buffer(tube.data.length,{data:tube.data})}).
 * U runs around the tube, V along fixed material from 0 to 1. Generated
 * WGSL functions NAMECenter(v,t) and NAMESkin(u,v,t) use nearest rings.
 * Sample at the same fps and duration as video. Tube has open ends. */
export function ropeTube({fps,duration,segments,sides=16,name="cord",seam,maxStep,pose}:RopeTubeOptions) {
  if(!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name))throw Error("Use a WGSL identifier for the rope name");
  count(segments);count(sides);
  if(maxStep!==undefined)positive(maxStep,"Maximum step");
  if(sides<3)throw Error("Use at least three sides");
  const frames=count(Math.round(positive(fps,"FPS")*positive(duration,"Duration")));
  const data:{p:V3,x:V3,y:V3}[]=[];
  let length=0,radius=0,chordBound=0,previous:V3|undefined,first:V3|undefined;
  for(let frame=0;frame<frames;frame++){
    try{
      const path=pose(frame/fps);
      if(!frame){length=path.length;radius=path.radius;}
      if(path.length!==length||path.radius!==radius)throw Error("Material length or radius changed. Use path.fit with a fixed length");
      chordBound=Math.max(chordBound,path.chordBound(segments));
      let d=path.tangent(0);
      if(previous&&first)first=transport(previous,d,first);
      else {
        const ref=seam?point(seam,"Seam"):Math.abs(d[2])<.95?[0,0,1]:[0,1,0];
        first=unit(add(ref,d,-dot(ref,d)),"Seam perpendicular to initial tangent");
      }
      previous=d;
      let x:V3=first;
      for(let i=0;i<=segments;i++){
        const m=length*(i/segments),next=path.tangent(m);
        x=transport(d,next,x);
        d=next;
        const p=path.at(m);
        if(frame&&maxStep!==undefined){
          const jump=norm(sub(p,data[data.length-segments-1].p));
          if(jump>maxStep)throw Error("Material at "+m+" m moved "+jump+" m. Check wrap direction, timing or fps");
        }
        data.push({p,x:mul(x,radius),y:mul(cross(d,x),radius)});
      }
    }catch(e){throw Error(name+" frame "+frame+" at "+frame/fps+" s: "+String(e));}
  }
  const code=`
struct ${name}Ring { p:vec3f, x:vec3f, y:vec3f }
var<storage,read> ${name}:array<${name}Ring>;
fn ${name}Index(v:f32,t:f32)->u32{
  let f=min(u32(round(max(0.,t)*${fps.toExponential(9)})),${frames-1}u);
  return f*${segments+1}u+u32(round(clamp(v,0.,1.)*${segments}.));
}
fn ${name}Center(v:f32,t:f32)->vec3f{return ${name}[${name}Index(v,t)].p;}
fn ${name}Skin(u:f32,v:f32,t:f32)->vec3f{
  let ring=${name}[${name}Index(v,t)];
  return ring.p+cos(TAU*fract(u))*ring.x+sin(TAU*fract(u))*ring.y;
}`;
  const patch={cells:[sides,segments] as [number,number],wrapU:true,position:name+"Skin(u,v,t)",color:"#db6942"};
  return {name,data,code,patch,chordBound,length,radius};
}

/** Conservative minimum clearance of the entire analytic cord in one pose.
 * Supply a 1-Lipschitz signed distance in metres, positive outside. Returns
 * lower and witnessed upper bounds within precision of each other. The
 * lower bound may flag a near miss; decrease precision to resolve it.
 * For a triangulated centreline, reserve another pose.chordBound(n). */
export function ropeDistance(pose:RopePose,distance:(p:V3)=>number,precision=.0001){
  positive(precision,"Distance precision");
  const speed=positive(pose.speedBound??1,"Speed bound");
  let upper=Infinity,lower=Infinity,material=0,probes=0;
  function visit(a:number,b:number){
    const m=(a+b)/2,gap=distance(pose.at(m))-pose.radius;
    if(!Number.isFinite(gap))throw Error("Expected a finite signed distance at "+m+" m");
    if(++probes>1000000||a===m||b===m)throw Error("Rope distance precision too fine. Increase precision in metres");
    if(gap<upper){upper=gap;material=m;}
    // Bound the distance to any material coordinate in this interval.
    const bound=gap-speed*(b-a)/2;
    if(bound>=upper-precision)lower=Math.min(lower,bound);
    else { visit(a,m);visit(m,b); }
  }
  visit(0,pose.length);
  return {error:Math.max(0,-lower),lower,upper,material,probes,
    detail:"Clearance in ["+lower+", "+upper+"] m. Closest sample at "+material+" m of cord"};
}

/** Signed distance for a round wire eye. The clear hole radius is measured
 * to the inside of the wire. Use with ropeDistance at each pose. */
export function eyeDistance(center:Vec,axis:Vec,innerRadius:number,wireRadius:number){
  const c=point(center,"Eye"),n=unit(point(axis,"Eye axis"),"Eye axis");
  const major=positive(innerRadius,"Eye inner radius")+positive(wireRadius,"Eye wire radius");
  return (p:Vec)=>{
    const v=sub(p,c),z=dot(v,n);
    return Math.hypot(norm(add(v,n,-z))-major,z)-wireRadius;
  };
}
