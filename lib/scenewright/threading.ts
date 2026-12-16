/** Author a moving open cord using tangent routes and named apertures.
 * Between solved poses, control vertices travel on straight lines. Material
 * is measured anew by current 3D arclength about a tracked mark, so
 * intermediate frames also have the requested length. Units are metres.
 */
import {ropePath,type RopePose,type RopeGuide,type Pulley} from "scenewright/rope";

type Point=readonly number[];
type V=[number,number,number];
const plus=(a:Point,b:Point,k=1):V=>[a[0]+k*b[0],a[1]+k*b[1],a[2]+k*b[2]];
const sub=(a:Point,b:Point)=>plus(a,b,-1);
const mul=(a:Point,k:number):V=>[a[0]*k,a[1]*k,a[2]*k];
const mix=(a:Point,b:Point,u:number):V=>[a[0]+u*(b[0]-a[0]),a[1]+u*(b[1]-a[1]),a[2]+u*(b[2]-a[2])];
const dot=(a:Point,b:Point)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Point,b:Point):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=(v:Point)=>Math.sqrt(dot(v,v));
const dist=(a:Point,b:Point)=>norm(sub(a,b));
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const lerp=(a:number,b:number,u:number)=>a+(b-a)*u;
function positive(x:number,label:string){
  if(!(x>0&&Number.isFinite(x)))throw Error("Expected positive "+label);
  return x;
}
function point(p:Point,label:string){
  if(p?.length!==3||!p.every(Number.isFinite))throw Error(label+" requires finite XYZ");
  return mul(p,1);
}
function unit(p:Point,label:string){
  const d=norm(p);
  if(!(d>1e-9&&Number.isFinite(d)))throw Error(label+" needs a direction. Add a key before a 180-degree reversal");
  return mul(p,1/d);
}
function side(p:Point,n:Point,label:string){
  return unit(sub(p,mul(n,dot(n,p))),label+" perpendicular to the axis");
}
export interface Aperture {
  center:Point;
  /** Positive axis is the direction of passage. */
  axis:Point;
  /** Orientation across the hole, e.g. [1,0,0]. */
  across:Point;
  /** Clear inner radius. Use wire:0 for a virtual work plane. */
  inner:number;
  wire:number;
}
type Eye={center:V;axis:V;across:V;inner:number;wire:number};
export interface Bight {
  /** Name exposed as another, virtual aperture through the U. */
  bight:string;
  eye:string;
  /** Signed distance from the eye plane to the very tip. */
  depth:number;
  /** Half the distance between the two legs, also the bend radius. */
  half:number;
  /** Start both legs this far behind the eye, before filleting joins. */
  back:number;
}
export interface Passage {
  /** Physical eye or name of a bight on this same route. */
  through:string;
  /** Reserve a straight approach and departure extending run on each side. */
  run:number;
  reverse?:boolean;
}
export interface Crossing {
  /** Use the same name twice at the same center, one over and one under. */
  cross:string;
  center:Point;
  normal:Point;
  direction:Point;
  over:boolean;
  run:number;
  /** Offset of each strand from the crossing plane. */
  lift?:number;
}
export type ThreadGuide=Point|Bight|Passage|Crossing;
export interface ThreadKey {
  time:number;
  /** Same number, order and kind of guides at all keys. */
  via:readonly ThreadGuide[];
  /** Repeat the full eye definition only for moving apertures. */
  eyes?:Readonly<Record<string,Aperture>>;
  /** Metres of material at the anchor. Decrease to feed forward.
   * Values outside [0,length] place the mark beyond a tip. */
  material:number;
}
export interface ThreadOptions {
  length:number;
  radius:number;
  /** Index in via of the material anchor. A bight anchors its tip. */
  anchor:number;
  keys:readonly ThreadKey[];
  eyes?:Readonly<Record<string,Aperture>>;
  /** Ordinary corner radius, default four cord radii. */
  bend?:number;
  /** Minimum requested skin clearance. */
  gap?:number;
  /** Minimum spatial samples per cord radius. Defaults to 3. */
  density?:number;
  /** Minimum poses per second while authoring the interpolation. */
  rate?:number;
  /** By default unsafe or unresolved sweeps throw. Disable to inspect. */
  strict?:boolean;
}
function eye(spec:Aperture,label:string):Eye{
  if(!spec)throw Error("Missing aperture "+label);
  const axis=unit(point(spec.axis,label),label);
  if(!(Number.isFinite(spec.wire)&&spec.wire>=0))throw Error(label+" needs nonnegative wire radius");
  return {center:point(spec.center,label),axis,across:side(point(spec.across,label),axis,label),
    inner:positive(spec.inner,label+" inner radius"),wire:spec.wire};
}
function moving(a:Eye,b:Eye,u:number,name:string){
  return eye({center:mix(a.center,b.center,u),axis:mix(a.axis,b.axis,u),across:mix(a.across,b.across,u),
    inner:lerp(a.inner,b.inner,u),wire:lerp(a.wire,b.wire,u)},name);
}
function kind(p:ThreadGuide){
  return Array.isArray(p)?"point":"bight" in p?"bight "+p.bight+" via "+p.eye:
    "through" in p?"through "+p.through+" "+!!p.reverse:
    "cross" in p?"cross "+p.cross+" "+p.over:"unknown";
}
function interpolate(a:ThreadGuide,b:ThreadGuide,u:number):ThreadGuide{
  if(kind(a)!==kind(b))throw Error("Keep guide order and crossing sides fixed. Move the tip through the opening to change topology");
  if("bight" in a&&"bight" in b)return {...a,depth:lerp(a.depth,b.depth,u),half:lerp(a.half,b.half,u),back:lerp(a.back,b.back,u)};
  if("through" in a&&"through" in b)return {...a,run:lerp(a.run,b.run,u)};
  if("cross" in a&&"cross" in b){
    if((a.lift===undefined)!==(b.lift===undefined))throw Error("Use consistent crossing lift at all keys");
    return {...a,center:mix(a.center,b.center,u),normal:mix(a.normal,b.normal,u),
      direction:mix(a.direction,b.direction,u),run:lerp(a.run,b.run,u),
      lift:a.lift===undefined?undefined:lerp(a.lift,b.lift!,u)};
  }
  return mix(point(a as Point,"Route"),point(b as Point,"Route"),u);
}

// Expand a moving guide list into tangent corners and preserve the identity
// of each authored mark in the expanded arclength parameterization.
function layout(via:readonly (ThreadGuide|Pulley)[],eyes:Map<string,Eye>,opt:Pick<ThreadOptions,"radius"|"anchor"|"bend"|"gap">){
  const {radius,anchor,bend=4*radius,gap=0}=opt;
  const crosses=new Map<string,Crossing>();
  for(const g of via)if("bight" in g){
    const ref=eyes.get(g.eye);
    if(!ref)throw Error("Missing host eye "+g.eye+" for bight "+g.bight);
    if(!g.bight||eyes.has(g.bight))throw Error("Name each bight uniquely");
    if(!(g.half>=2.25*radius&&g.half+radius+gap<ref.inner))
      throw Error("Bight "+g.bight+" needs half >= 2.25 radii and inner radius > half + radius + gap. Widen "+g.eye);
    if(!(g.back>0&&g.back+g.depth>g.half))throw Error("Lengthen back for bight "+g.bight+" beyond half - depth");
    const normal=cross(ref.across,ref.axis);
    eyes.set(g.bight,{center:plus(ref.center,ref.axis,g.depth-g.half),axis:normal,across:ref.across,inner:g.half-radius,wire:0});
  }
  const points:RopeGuide[]=[],marks:{i:number;tip:boolean}[]=[];
  for(const g of via){
    const start=points.length;
    if("bight" in g){
      const ref=eyes.get(g.eye)!,base=plus(ref.center,ref.axis,-g.back),tip=plus(ref.center,ref.axis,g.depth);
      const r=g.half,v=ref.across;
      points.push(plus(base,v,-r),{at:plus(tip,v,-r),bend:r},{at:plus(tip,v,r),bend:r},plus(base,v,r));
      marks.push({i:start+1,tip:true});
    }else if("through" in g||"cross" in g){
      let p:V,d:V;
      if("through" in g){
        const ref=eyes.get(g.through);
        if(!ref)throw Error("No such opening: "+g.through);
        if(ref.inner<=radius+gap)throw Error("Enlarge opening "+g.through);
        p=ref.center;d=mul(ref.axis,g.reverse?-1:1);
      }else{
        const n=unit(g.normal,g.cross),lift=g.lift??1.4*radius+gap;
        if(!(lift>radius+.5*gap))throw Error("Increase lift for crossing "+g.cross);
        d=side(g.direction,n,g.cross);
        p=plus(point(g.center,g.cross),n,g.over?lift:-lift);
        const other=crosses.get(g.cross);
        if(!other)crosses.set(g.cross,g);
        else{
          if(other.over===g.over||dist(other.center,g.center)>1e-8||dot(n,unit(other.normal,g.cross))<.99999||
            Math.abs(dot(d,side(other.direction,n,g.cross)))>.9999)
            throw Error("Crossing "+g.cross+" needs one over and one under, a shared center and normal, and distinct directions");
          crosses.delete(g.cross);
        }
      }
      const run=positive(g.run,"straight run");
      points.push(plus(p,d,-run),p,plus(p,d,run));
      marks.push({i:start+1,tip:false});
    }else{
      points.push("turn" in g?g:point(g as Point,"Via"));marks.push({i:start,tip:false});
    }
  }
  if(crosses.size)throw Error("Missing opposite side of crossing "+[...crosses.keys()].join(", "));
  const route=ropePath({radius,bend,through:points});
  const distances=marks.map(({i,tip})=>tip?route.marks[i][1]:(route.marks[i][0]+route.marks[i][1])/2);
  return {route,at:distances[anchor],distances};
}

/** Compile a single route with named bight windows and optional pulleys.
 * This measures geometry only. Use threading or lacing to audit motion. */
export function threadRoute(options:{
  radius:number;bend?:number;gap?:number;
  via:readonly (ThreadGuide|Pulley)[];
  eyes?:Readonly<Record<string,Aperture>>;
}){
  const eyes=new Map(Object.entries(options.eyes??{}).map(([name,spec])=>[name,eye(spec,name)]));
  const {route,distances}=layout(options.via,eyes,{...options,anchor:0});
  return {route,distances,eyes};
}

type Frame={time:number;material:number;points:V[];eyes:Map<string,Eye>;marks:number[]};
export interface ThreadWitness {
  time:number;
  /** Source segment(s) in the extended control lattice. */
  segments:number[];
  /** Material coordinates at the first endpoint of each segment in a
   * threading plan. May extend beyond the crop on reserve tail segments. */
  material?:number[];
  /** Raw sampled surface separation, metres. */
  clearance:number;
  /** Conservative lower bound on the tested region. */
  lower:number;
  detail:string;
}
export interface ThreadReport {
  safe:boolean;
  /** Regions on which the clearance test could not finish. */
  unresolved:number;
  tests:number;
  /** If safe: certified lower bound capped at requested clearance. Otherwise the failing interval bound. */
  lower:number;
  witness?:ThreadWitness;
}
function report(gap:number):ThreadReport{return {safe:true,tests:0,lower:gap,unresolved:0};}

// Closest point of one closed line segment to another, including parallel
// segments and endpoints. Clamp once on each side of the common normal.
function apart(a:V,b:V,c:V,d:V){
  const u=sub(b,a),v=sub(d,c),w=sub(a,c);
  const A=dot(u,u),B=dot(u,v),C=dot(v,v),D=dot(u,w),E=dot(v,w);
  const n=cross(u,v),det=dot(n,n);
  let s=det?clamp(dot(cross(v,w),n)/det):0;
  const t=C?clamp((E+B*s)/C):0;
  s=A?clamp((B*t-D)/A):0;
  return norm(plus(plus(w,u,s),v,-t));
}
function interval(a:Frame,b:Frame,first:number,last:number,r:number,gap:number,result:ThreadReport,local=2){
  const p=a.points,q=b.points,t0=a.time,t1=b.time,velocity=p.map((x,i)=>sub(q[i],x));
  const lo:V=[Infinity,Infinity,Infinity],hi:V=[-Infinity,-Infinity,-Infinity];
  let longest=0;
  const boxes=[];
  for(let i=first;i<last;i++){
    const left:V=[0,0,0],right:V=[0,0,0];
    longest=Math.max(longest,dist(p[i],p[i+1]),dist(q[i],q[i+1]));
    for(let j=0;j<3;j++){
      left[j]=Math.min(p[i][j],p[i+1][j],q[i][j],q[i+1][j]);
      right[j]=Math.max(p[i][j],p[i+1][j],q[i][j],q[i+1][j]);
      lo[j]=Math.min(lo[j],left[j]);hi[j]=Math.max(hi[j],right[j]);
    }
    boxes.push({left,right,i});
  }
  const size=sub(hi,lo),axis=size.indexOf(Math.max(...size));
  boxes.sort((a,b)=>a.left[axis]-b.left[axis]);
  function reject(time:number,segments:number[],clearance:number,lower:number,label:string){
    const at=lerp(t0,t1,time),collision=clearance<gap;
    result.safe=false;
    result.lower=Math.min(result.lower,lower);
    if(!collision)result.unresolved++;
    if(!result.witness||clearance<result.witness.clearance)
      result.witness={time:at,segments,clearance,lower,detail:label+" at "+at+" s: "+
        (collision?clearance+" m clearance, need "+gap+" m. ":"could not certify clearance. ")};
  }
  const at=(i:number,s:number)=>mix(p[i],q[i],s);
  // Skip only the local neighbourhood. Convexity bounds each moving
  // edge length by its longer endpoint value. Never skip disjoint links
  // when the caller supplied coarsely sampled geometry.
  const skip=local===2?Math.max(2,Math.ceil(Math.PI*r/longest)-1):local,width=2*r+gap;
  for(let k=0;k<boxes.length;k++){
    const A=boxes[k],i=A.i;
    for(let l=k+1;l<boxes.length;l++){
      const B=boxes[l],j=B.i;
      if(B.left[axis]>A.right[axis]+width)break;
      if(Math.abs(i-j)<skip)continue;
      if(A.left[0]>B.right[0]+width||B.left[0]>A.right[0]+width||
        A.left[1]>B.right[1]+width||B.left[1]>A.right[1]+width||
        A.left[2]>B.right[2]+width||B.left[2]>A.right[2]+width)continue;
      const change=Math.max(dist(velocity[i],velocity[j]),dist(velocity[i],velocity[j+1]),
        dist(velocity[i+1],velocity[j]),dist(velocity[i+1],velocity[j+1]));
      const test=(s:number,h:number,depth:number):boolean=>{
        result.tests++;
        const clear=apart(at(i,s),at(i+1,s),at(j,s),at(j+1,s))-2*r;
        const lower=clear-h*change;
        if(lower>=gap)return true;
        if(clear<gap||depth>=16){
          reject(s,[i,j],clear,lower,"Self contact between segments "+i+" and "+j);
          return clear>=gap&&result.unresolved<96;
        }
        return test(s-h/2,h/2,depth+1)&&test(s+h/2,h/2,depth+1);
      };
      if(!test(.5,.5,0))return;
    }
  }
  for(const [name,A] of a.eyes){
    const B=b.eyes.get(name)!;
    if(!A.wire&&!B.wire)continue;
    const R=A.inner+A.wire,S=B.inner+B.wire;
    const normalSpeed=dist(A.axis,B.axis)/Math.max(1e-10,.5*norm(plus(A.axis,B.axis)));
    const centerVelocity=sub(B.center,A.center);
    // Rotating a circle changes its nearest-point distance no faster
    // than radius times angular speed. A normalized linear normal interpolant
    // has norm denominator at least the norm of its midpoint.
    const ringChange=Math.max(R,S)*normalSpeed+Math.abs(R-S)+Math.abs(A.wire-B.wire);
    const reach=Math.max(R+A.wire,S+B.wire)+r+gap;
    for(const {i,left,right} of boxes){
      if(left.some((v,k)=>v>Math.max(A.center[k],B.center[k])+reach||right[k]<Math.min(A.center[k],B.center[k])-reach))continue;
      const change=Math.max(dist(velocity[i],centerVelocity),dist(velocity[i+1],centerVelocity))+ringChange;
      const edge=Math.max(dist(p[i],p[i+1]),dist(q[i],q[i+1]));
      const test=(s:number,h:number,u:number,w:number,depth:number):boolean=>{
        result.tests++;
        const delta=sub(mix(at(i,s),at(i+1,s),u),mix(A.center,B.center,s));
        const axis=unit(mix(A.axis,B.axis,s),name),height=dot(axis,delta);
        const clear=Math.hypot(norm(plus(delta,axis,-height))-lerp(R,S,s),height)-lerp(A.wire,B.wire,s)-r;
        const lower=clear-h*change-w*edge;
        if(lower>=gap)return true;
        if(clear<gap||depth>=22){
          reject(s,[i],clear,lower,"Aperture "+name+" vs segment "+i);
          return clear>=gap&&result.unresolved<96;
        }
        if(h*change>w*edge)return test(s-h/2,h/2,u,w,depth+1)&&test(s+h/2,h/2,u,w,depth+1);
        return test(s,h,u-w/2,w/2,depth+1)&&test(s,h,u+w/2,w/2,depth+1);
      };
      if(!test(.5,.5,.5,.5,0))return;
    }
  }
}

/** Audit one interval of linear polyline motion with finite thickness.
 * Excludes incident pairs and pairs local within pi times the
 * radius along the cord. Returns safe=false for unresolved close calls.
 * Supply a small positive gap when even touching must fail. A caller
 * independently testing adjacent rings can additionally exclude links
 * with index distance below local. The default preserves the original test. */
export function threadSweep(from:readonly Point[],to:readonly Point[],radius:number,gap=0,local=2){
  if(!Number.isInteger(local)||local<2)throw Error("Local link threshold should be an integer >=2");
  positive(radius,"radius");
  if(from.length<4||from.length!==to.length||!(gap>=0&&Number.isFinite(gap)))
    throw Error("Use matching open polylines with at least four points and nonnegative gap");
  const make=(points:readonly Point[],time:number):Frame=>({time,material:0,marks:[],points:points.map(v=>point(v,"Sweep")),eyes:new Map()});
  const result=report(gap);
  interval(make(from,0),make(to,1),0,from.length-1,radius,gap,result,local);
  return result;
}

type Shape={points:V[];material:number[];pose:RopePose};
function shape(F:Frame,start:number,length:number,radius:number):Shape{
  const p=F.points,m=Array<number>(p.length);
  m[start]=F.material;
  for(let i=start;i>0;i--)m[i-1]=m[i]-dist(p[i],p[i-1]);
  for(let i=start;i+1<p.length;i++)m[i+1]=m[i]+dist(p[i],p[i+1]);
  if(m[0]>0||m[m.length-1]<length)throw Error("Insufficient tail reserve. Add timing keys or reduce rotation per key");
  function sample(x:number,tangent=false){
    if(!(x>=0&&x<=length))throw Error("Material coordinate "+x+" outside 0.."+length+" m");
    let i=0,j=m.length-1;
    while(j-i>1){const k=(i+j)>>1;if(m[k]>x)j=k;else i=k;}
    const f=(x-m[i])/(m[j]-m[i]);
    if(!tangent)return mix(p[i],p[j],f);
    const a=sub(p[j],p[Math.max(i-1,0)]),b=sub(p[Math.min(j+1,p.length-1)],p[i]);
    return unit(mix(a,b,f),"Cord tangent");
  }
  const count=(n:number)=>{
    if(!Number.isSafeInteger(n)||n<1)throw Error("Use positive integer tube segments");
    return n;
  };
  const pose:RopePose={radius,length,at:x=>sample(x),tangent:x=>sample(x,true),contacts:[[F.material,F.material]],
    points:n=>Array.from({length:count(n)+1},(_,i)=>sample(length*(i/n))),
    chordBound:n=>{
      count(n);
      let max=0;
      // On the union of both partitions the deviation is a norm of a
      // linear function, so its maximum occurs at a knot of either curve.
      for(let i=0;i<m.length;i++)if(m[i]>0&&m[i]<length){
        const s=m[i]/length*n,k=Math.min(n-1,Math.floor(s));
        max=Math.max(max,dist(p[i],mix(sample(length*(k/n)),sample(length*((k+1)/n)),s-k)));
      }
      return max;
    }};
  return {pose,material:m,points:p};
}
export interface PassageEvent {
  time:number;
  eye:string;
  /** Tracked anchor, a named fold, first tip or last tip. */
  mark:"anchor"|"start"|"end"|"bight";
  bight?:string;
  material:number;
  direction:1|-1;
  position:V;
}
export interface PlaneHit {
  material:number;
  position:V;
  /** Relative to increasing material coordinate along the cord. */
  direction:1|-1;
  clearance:number;
}
function plane(p:V,e:Eye){return dot(sub(p,e.center),e.axis);}
function aperture(eyes:Map<string,Eye>,name:string){
  const e=eyes.get(name);
  if(!e)throw Error("Unknown aperture "+name+". Available: "+[...eyes.keys()].join(", "));
  return e;
}
function blend(a:Frame,b:Frame,u:number):Frame{
  const eyes=new Map<string,Eye>();
  for(const [name,e] of a.eyes)eyes.set(name,moving(e,aperture(b.eyes,name),u,name));
  return {time:lerp(a.time,b.time,u),material:lerp(a.material,b.material,u),eyes,
    marks:a.marks.map((x,i)=>lerp(x,b.marks[i],u)),points:a.points.map((v,i)=>mix(v,b.points[i],u))};
}
function passage(shape:Shape,e:Eye){
  const {material:m,points:p,pose}=shape;
  const out:PlaneHit[]=[];
  for(let i=0;i+1<p.length;i++){
    if(m[i+1]<0||m[i]>pose.length)continue;
    const a=plane(p[i],e),b=plane(p[i+1],e);
    if((a>0)===(b>0))continue;
    const u=clamp(a/(a-b)),position=mix(p[i],p[i+1],u);
    const material=lerp(m[i],m[i+1],u),clearance=e.inner-dist(position,e.center)-pose.radius;
    if(material<0||material>pose.length||clearance<0)continue;
    const previous=out[out.length-1];
    if(previous&&Math.abs(previous.material-material)<1e-9){out.pop();continue;}
    out.push({material,position,clearance,direction:a<b?1:-1});
  }
  return out;
}

/** Solve the choreography and audit all generated intervals. Use .pose(t)
 * with ropeTube. Anchor and endpoint passage events are bracketed observations,
 * not a knot invariant. Query .passages(name,t) for signed strand counts.
 * The swept check covers the control polyline including a small tail reserve.
 * It excludes adjacent material within pi cord radii and does not test
 * the rendered tube. Check GPU intersections and budget for chordBound. */
export function threading(options:ThreadOptions){
  const {keys,radius,length,anchor,gap=.03*radius,density=3,rate=12,strict=true}=options;
  positive(radius,"radius");positive(length,"length");positive(rate,"rate");
  if(!(density>=3&&Number.isFinite(density)&&gap>=0&&Number.isFinite(gap)))
    throw Error("Use density >= 3 and a finite nonnegative gap");
  if(keys.length<2||keys[0].time!==0)throw Error("Start at zero and give at least two threading keys");
  if(!Number.isInteger(anchor)||anchor<0||anchor>=keys[0].via.length)throw Error("Anchor must index a via guide");
  const specs=keys.map((k,i)=>{
    if(!Number.isFinite(k.time)||i&&k.time<=keys[i-1].time)throw Error("Thread times must increase");
    if(!Number.isFinite(k.material))throw Error("Supply finite material metres at key "+i);
    if(k.via.length!==keys[0].via.length)throw Error("Keep the same route guides. Slip an endpoint past a guide by changing material");
    const entries=Object.entries({...options.eyes,...k.eyes});
    return new Map(entries.map(([name,g])=>[name,eye(g,name)]));
  });
  const h=radius/density;
  const before=Math.ceil(Math.max(0,...keys.map(k=>k.material))/(.965*h))+2;
  const after=Math.ceil((length-Math.min(length,...keys.map(k=>k.material)))/(.965*h))+2;
  const total=before+after;
  const frames:Frame[]=[],audit=report(gap);
  const duration=keys[keys.length-1].time;
  if(total>50000)throw Error("Too many samples. Check units or reduce density");
  function evaluate(k:number,u:number):Frame{
    const a=keys[k],b=keys[k+1],time=lerp(a.time,b.time,u),s=u*u*(3-2*u);
    try{
      const eyes=new Map<string,Eye>();
      if(specs[k].size!==specs[k+1].size)throw Error("Specify the same moving eyes at each key");
      for(const [name,x] of specs[k])eyes.set(name,moving(x,aperture(specs[k+1],name),s,name));
      const via=a.via.map((g,i)=>interpolate(g,b.via[i],s));
      const shape=layout(via,eyes,options);
      const extended=shape.route.clip(total*h,before*h-shape.at);
      const points=Array.from({length:total+1},(_,i)=>extended.at(i*h));
      return {time,eyes,points,material:lerp(a.material,b.material,s),marks:shape.distances.map(x=>before+(x-shape.at)/h)};
    }catch(e){throw Error("Threading at "+time+" s: "+String(e));}
  }
  // Compare the minimum length of every interpolated link to its
  // material step. Refine rotations before they collapse a portion
  // of the route. Also reject local folds tighter than the cord.
  function append(k:number,left:number,right:number,b:Frame,depth:number){
    const a=frames[frames.length-1];
    let split=false;
    for(let i=0;i<total;i++){
      const x=sub(a.points[i+1],a.points[i]),y=sub(b.points[i+1],b.points[i]),d=sub(y,x);
      if(norm(plus(x,d,clamp(-dot(x,d)/(dot(d,d)||1))))<.97*h){split=true;break;}
      if(i&&Math.max(norm(sub(y,sub(b.points[i],b.points[i-1]))),norm(sub(x,sub(a.points[i],a.points[i-1]))))>.56*h*h/radius)
        throw Error("Bend too sharp at "+b.time+" s, near material "+(b.material+(i-before)*h)+" m. Increase bend, half or straight run");
    }
    for(const [name,e] of a.eyes){
      const other=aperture(b.eyes,name);
      if(dot(e.axis,other.axis)<.93||dot(e.across,other.across)<.93)split=true;
    }
    if(split){
      if(depth>=10)throw Error("Path collapses near "+b.time+" s. Increase bend, add an intermediate key or give the aperture a stable across direction");
      const mid=(left+right)/2;
      append(k,left,mid,evaluate(k,mid),depth+1);append(k,mid,right,b,depth+1);
      return;
    }
    // End cropping can change between keys. Include every segment
    // that could carry material using the proven 97% link lower bound.
    const first=before-Math.ceil(Math.max(0,a.material,b.material)/(.97*h));
    const last=before+Math.ceil((length-Math.min(length,a.material,b.material))/(.97*h));
    if(audit.safe){
      const trial=report(gap);
      interval(a,b,first,last,radius,gap,trial);
      // A chord of rotating controls can cut inside a safe authored
      // detour. Re-solve its midpoint before rejecting the choreography.
      audit.tests+=trial.tests;
      if(!trial.safe&&depth<4){
        const mid=(left+right)/2;
        append(k,left,mid,evaluate(k,mid),depth+1);append(k,mid,right,b,depth+1);
        return;
      }
      if(!trial.safe){
        audit.safe=false;audit.witness=trial.witness;audit.unresolved=trial.unresolved;
        audit.lower=trial.lower;
      }
    }
    if(!audit.safe&&!audit.witness!.material){
      const hit=audit.witness!,row=shape(blend(a,b,(hit.time-a.time)/(b.time-a.time)),before,length,radius);
      hit.material=hit.segments.map(i=>row.material[i]);
    }
    if(!audit.safe&&strict){
      const hit=audit.witness!,material=hit.material!.map(x=>x.toFixed(4));
      throw Error(hit.detail+"Near material "+material.join(" and ")+" m. Increase crossing lift or eye size, or insert an intermediate pose");
    }
    frames.push(b);
  }
  frames.push(evaluate(0,0));
  for(let k=0;k+1<keys.length;k++){
    const n=Math.max(2,Math.ceil((keys[k+1].time-keys[k].time)*rate));
    for(let i=1;i<=n;i++)append(k,(i-1)/n,i/n,evaluate(k,i/n),0);
  }
  let cachedTime=NaN,cachedFrame:Frame,cachedShape:Shape;
  function state(t:number){
    if(!(t>=0&&t<=duration+1e-9))throw Error("Time outside solved threading clip");
    if(t!==cachedTime){
      let i=0,j=frames.length-1;
      while(j-i>1){const k=(i+j)>>1;if(frames[k].time>t)j=k;else i=k;}
      const a=frames[i],b=frames[j];
      cachedFrame=blend(a,b,clamp((t-a.time)/(b.time-a.time)));
      cachedShape=shape(cachedFrame,before,length,radius);
      cachedTime=t;
    }
    return {frame:cachedFrame,shape:cachedShape};
  }
  function guideAt(f:Frame,index:number,profile?:Shape){
    const k=f.marks[index];
    if(!(k>=0&&k<=total))return null;
    const i=Math.min(total-1,Math.floor(k)),u=k-i;
    const row=profile??shape(f,before,length,radius);
    const material=lerp(row.material[i],row.material[i+1],u);
    if(material<0||material>length)return null;
    return {material,position:mix(f.points[i],f.points[i+1],u)};
  }
  const mouths=new Map<string,number>();
  keys[0].via.forEach((g,i)=>{if("bight" in g)mouths.set(g.bight,i);});
  // A disk through a fold only represents a usable window while both
  // shoulders of the U still belong to the finite material. The aperture
  // is a reference plane, not an extra collision object.
  function window(name:string,f:Frame,row:Shape){
    const e=aperture(f.eyes,name),index=mouths.get(name);
    if(index===undefined)return {present:true,offset:0,eye:e};
    const tip=guideAt(f,index,row),half=e.inner+radius;
    const span=half*Math.PI/2;
    if(!tip||tip.material<span||tip.material+span>length)return {present:false,offset:Infinity,eye:e};
    const offset=Math.max(...[-1,1].map(s=>dist(row.pose.at(tip.material+s*span),plus(e.center,e.across,s*half))));
    return {present:offset<radius,offset,eye:e};
  }
  const events:PassageEvent[]=[];
  const tracked:{mark:PassageEvent["mark"];index:number;bight?:string}[]=[
    {mark:"anchor",index:anchor},{mark:"start",index:-1},{mark:"end",index:-1}
  ];
  keys[0].via.forEach((g,index)=>{
    if("bight" in g){
      if(index===anchor)tracked[0].bight=g.bight;
      else tracked.push({mark:"bight",index,bight:g.bight});
    }
  });
  let previous=shape(frames[0],before,length,radius);
  for(let k=1;k<frames.length;k++){
    const a=frames[k-1],b=frames[k];
    const current=shape(b,before,length,radius);
    for(const [name,A] of a.eyes){
      const B=aperture(b.eyes,name);
      for(const {mark,index,bight} of tracked){
        if(bight===name)continue;
        const m=mark==="start"?0:length;
        const pos=(f:Frame,row:Shape)=>index>=0?guideAt(f,index,row):{position:row.pose.at(m),material:m};
        const v=pos(a,previous),w=pos(b,current);
        if(!v||!w)continue;
        const x=plane(v.position,A),y=plane(w.position,B);
        if((x>1e-9)===(y>1e-9)||Math.abs(y-x)<1e-8)continue;
        let lo=0,hi=1;
        for(let j=0;j<32;j++){
          const u=(lo+hi)/2,f=blend(a,b,u);
          const sample=pos(f,shape(f,before,length,radius));
          if(!sample)break;
          if((plane(sample.position,aperture(f.eyes,name))>0)===(x>1e-9))lo=u;else hi=u;
        }
        const f=blend(a,b,(lo+hi)/2),e=aperture(f.eyes,name),row=shape(f,before,length,radius),sample=pos(f,row);
        if(!window(name,f,row).present)continue;
        if(sample&&Math.abs(plane(sample.position,e))<1e-7&&dist(sample.position,e.center)+radius<=e.inner)
          events.push({mark,bight,eye:name,time:f.time,...sample,direction:x<y?1:-1});
      }
    }
    previous=current;
  }
  events.sort((a,b)=>a.time-b.time);
  return {duration,length,radius,audit,events,steps:frames.length-1,
    pose:(t:number)=>state(t).shape.pose,
    /** Exact clipped centreline for audit. These breakpoints move through
     * the material. Use pose.at(m) for attachments and fixed motion IDs. */
    polyline:(t:number)=>{
      const {points,material,pose}=state(t).shape;
      const out=[{material:0,position:pose.at(0)}];
      for(let i=0;i<points.length;i++)if(material[i]>1e-10&&material[i]<length-1e-10)
        out.push({material:material[i],position:mul(points[i],1)});
      out.push({material:length,position:pose.at(length)});
      return out;
    },
    guide:(index:number,t:number)=>{
      const q=state(t);
      return guideAt(q.frame,index,q.shape);
    },
    eye:(name:string,t:number)=>aperture(state(t).frame.eyes,name),
    window:(name:string,t:number)=>{const q=state(t);return window(name,q.frame,q.shape);},
    passages:(name:string,t:number)=>{
      const q=state(t),opening=window(name,q.frame,q.shape);
      return opening.present?passage(q.shape,opening.eye):[];
    }};
}

/** Draw exactly the moving circular aperture from a threading plan with
 * surfaces(). Pass buffer from scenewright. Check the actual triangulation
 * for clearance, especially near the inner edge of a coarse ring. */
export function threadEye(plan:ReturnType<typeof threading>,name:string,fps:number,
  makeBuffer:typeof import("scenewright").buffer,color="#d69845"):import("scenewright/surfaces").SurfacePart{
  if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(name))throw Error("Use a WGSL identifier for the eye name");
  const n=Math.max(1,Math.round(positive(fps,"fps")*plan.duration));
  const data=Array.from({length:n},(_,i)=>{
    const {center,axis,across,inner,wire}=plan.eye(name,i/fps);
    if(!wire)throw Error("A virtual plane or cord bight has no solid rim");
    return {center,axis,across,radii:[inner+wire,wire]};
  });
  const code=`
struct TNFrame {center:vec3f,axis:vec3f,across:vec3f,radii:vec2f}
var<storage,read> TNData:array<TNFrame>;
fn TNRim(u:f32,v:f32,t:f32)->vec3f{
  let eye=TNData[min(u32(round(max(t,0.)*${fps.toExponential(9)})),${n-1}u)];
  let a=TAU*fract(u);let b=TAU*fract(v);
  let radial=eye.across*cos(a)+cross(eye.axis,eye.across)*sin(a);
  return eye.center+radial*(eye.radii.x+eye.radii.y*cos(b))+eye.axis*eye.radii.y*sin(b);
}`.replaceAll("TN",name);
  return {code,bindings:()=>({[name+"Data"]:makeBuffer(n,{data})}),patches:{
    [name]:{cells:[96,20],wrapU:true,wrapV:true,position:name+"Rim(u,v,t)",color,metal:.87,roughness:.23}
  }};
}
