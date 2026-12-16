/** Material-indexed choreography for several cords. All lengths in metres.
 * The verification geometry is the one driving the shader, including the
 * linear motion of corresponding rings between samples. */
import {threadRoute,threadSweep,type ThreadGuide,type Aperture} from "scenewright/threading";
import {ensembleSweep,type Member} from "scenewright/ensemble";
import {ropeTube,type Pulley} from "scenewright/rope";
import type {buffer} from "scenewright";
import type {SurfacePart,Patch} from "scenewright/surfaces";

type Point=readonly number[];
type V=[number,number,number];
type Pair=readonly [number,number];
type Ring={p:V;x:V;y:V};
type Guard={a:V;b:V;radius:number};
type Opening={center:V;axis:V;inner:number;offset:number};
const add=(p:Point,q:Point,w=1):V=>[p[0]+q[0]*w,p[1]+q[1]*w,p[2]+q[2]*w];
const minus=(p:Point,q:Point)=>add(p,q,-1);
const dot=(p:Point,q:Point)=>p[0]*q[0]+p[1]*q[1]+p[2]*q[2];
const size=(p:Point)=>Math.sqrt(dot(p,p));
const distance=(p:Point,q:Point)=>size(minus(p,q));
const unit=(p:Point):V=>{const n=size(p);if(!(n>1e-10))throw Error("Collapsed tangent or opening");return [p[0]/n,p[1]/n,p[2]/n];};
const mix=(a:number,b:number,u:number)=>a+(b-a)*u;
const blend=(a:Point,b:Point,u:number):V=>[mix(a[0],b[0],u),mix(a[1],b[1],u),mix(a[2],b[2],u)];
const clamp=(u:number)=>Math.max(0,Math.min(1,u));
const ease=(u:number)=>u*u*(3-2*u);
function finite(x:number,label:string){
  if(!Number.isFinite(x))throw Error("Use finite "+label);
  return x;
}
function positive(x:number,label:string){
  if(finite(x,label)<=0)throw Error("Use positive "+label);
  return x;
}
function xyz(v:Point):V{
  if(v?.length!==3||!v.every(Number.isFinite))throw Error("Expected finite XYZ");
  return [v[0],v[1],v[2]];
}
function index(q:number,n:number){
  if(!(q>=0&&q<=n+1e-8))throw Error("Point outside baked interval");
  const i=Math.min(n-1,Math.floor(q));
  return {i,u:clamp(q-i)};
}
function at(points:V[],v:number){
  const {i,u}=index(v*(points.length-1),points.length-1);
  return blend(points[i],points[i+1],u);
}
export interface LaceGuard {a:Point;b?:Point;radius:number}
export interface LaceRoute {
  /** Use through:"blue:loop" to route through another cord's bight.
   * Around uses the middle cross section of a named capsule. */
  via:readonly (ThreadGuide|{around:string;turn:"cw"|"ccw";space?:number})[];
  /** Virtual planes. Physical obstacles belong in guards. */
  eyes?:Readonly<Record<string,Aperture>>;
  /** Guide index and metres of material there. Can clip either end. */
  feed?:Pair;
  /** Without feed, split spare length between two tangent tails.
   * Share is the fraction assigned to the start. Default .5. */
  share?:number;
}
export interface LaceCord {
  length:number;
  radius:number;
  /** Number of longitudinal segments. Aim for one per radius. */
  segments?:number;
  sides?:number;
  seam?:Point;
  bend?:number;
  route:(t:number,take:number)=>LaceRoute;
  /** Vary take inside this interval until the route fits the full length.
   * Optionally solve between two guide indices for a specified amount. */
  take?:Pair|{range:Pair;between:Pair;metres:number};
}
export interface LaceMark {
  cord:string;
  metres:number;
  /** Circumferential material fraction on the actual triangulated skin.
   * Omit to follow the ring centre. */
  u?:number;
}
export interface LaceHold {
  hand:string;
  mark:string;
  during:Pair;
  /** Ramp from/to the free trajectory outside the hold. Default .16 s. */
  ease?:number;
  /** Optional shoulder position and usable reach, metres. */
  root?:(t:number)=>Point;
  reach?:number;
}
export interface LaceOptions {
  duration:number;
  fps:number;
  substeps?:number;
  cords:Readonly<Record<string,LaceCord>>;
  guards?:(t:number)=>Readonly<Record<string,LaceGuard>>;
  marks?:Readonly<Record<string,LaceMark>>;
  holds?:readonly LaceHold[];
  gap?:number;
  /** Maximum fractional change of a drawn link, including subframes. */
  strain?:number;
  /** Optional bound for every material ring's translation, m/s. */
  speed?:number;
  strict?:boolean;
}
type Row={p:V[];windows:Record<string,Opening>;feed:number;take:number;offset:number};
type Slice={cords:Record<string,Row>;guards:Record<string,Guard>};
export interface LaceEvent {cord:string;tip:"start"|"end";through:string;time:number;direction:number;clearance:number}
export interface LaceReport {
  safe:boolean;
  intervals:number;
  /** Interval count requiring no fine distance probes after spatial culling. */
  boundsOnly:number;
  /** Narrow-phase probes only. Every adjacent span also has a slab test. */
  tests:number;
  unresolved:number;
  /** Bound for the nonlocal contacts checked, capped at requested gap. */
  lower:number;
  /** Largest relative link strain and bound on absolute total length error. */
  strain:number;
  lengthError:number;
  /** Maximum fractional radius loss between baked orientations. */
  radial:number;
  /** Largest displacement from the analytic guide curve at a sampled ring. */
  offset:number;
  speed:number;
  reachError:number;
  issues:string[];
  detail:string;
}

// Newton projection on the material edges of the actual tube. Both tips
// stay fixed. The gradients only couple consecutive links, so the solve
// costs O(n) even when a shallow arc has hundreds of nearly taut edges.
function project(p:V[],h:number){
  const n=p.length-1,axis=p.slice(1),diag=new Float64Array(n),off=new Float64Array(n),rhs=new Float64Array(n);
  for(let pass=0;pass<7;pass++){
    let error=0;
    for(let i=0;i<n;i++){
      const edge=minus(p[i+1],p[i]),d=size(edge);
      axis[i]=unit(edge);rhs[i]=h-d;error=Math.max(error,Math.abs(rhs[i]));
      diag[i]=(i===0||i===n-1?1:2)+1e-11;
      if(i){
        off[i]=-dot(axis[i],axis[i-1]);
        const f=off[i]/diag[i-1];
        diag[i]-=f*off[i];rhs[i]-=f*rhs[i-1];
      }
    }
    if(error<1e-10)return;
    for(let i=n-1;i>=0;i--)rhs[i]=(rhs[i]-(i===n-1?0:off[i+1]*rhs[i+1]))/diag[i];
    for(let i=1;i<n;i++){
      const d=minus(add([0,0,0],axis[i-1],rhs[i-1]),add([0,0,0],axis[i],rhs[i]));
      p[i]=add(p[i],d,Math.min(1,.25*h/(size(d)||1)));
    }
  }
}
function id(name:string){
  if(!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name)||name in Object.prototype)
    throw Error("Use a simple name like redCord, got "+name);
  return name;
}
function keys(a:object){return Object.keys(a).sort().join("|");}
function slice(options:LaceOptions,t:number,gap:number,counts:Record<string,number>):Slice{
  const guards:Record<string,Guard>={},cords:Record<string,Row>={},stack=new Set<string>();
  for(const [name,g] of Object.entries(options.guards?.(t)??{})){
    if(Object.hasOwn(options.cords,name))throw Error("Duplicate guard and cord name "+name);
    guards[id(name)]={a:xyz(g.a),b:xyz(g.b??g.a),radius:positive(g.radius,"guard radius")};
  }
  function solve(name:string):Row{
    if(cords[id(name)])return cords[name];
    const spec=options.cords[name];
    if(!spec||stack.has(name))throw Error("Missing or circular bight dependency "+name);
    stack.add(name);
    const {length,radius,take,bend}=spec;
    const section=take&&"between" in take?take:undefined;
    function route(q:number){
      const {via,eyes={},feed,share=.5}=spec.route(t,q);
      const planes:Record<string,Aperture>={...eyes};
      for(const [label,e] of Object.entries(planes)){
        id(label);
        if(e.wire!==0)throw Error("Use virtual eyes with wire:0. Represent physical obstacles as guards");
      }
      const guides=via.map((v):ThreadGuide|Pulley=>{
        if("around" in v){
          const g=guards[id(v.around)];
          if(!g)throw Error("Missing guard "+v.around);
          return {at:blend(g.a,g.b,.5),axis:unit(minus(g.b,g.a)),radius:g.radius,turn:v.turn,
            gap:v.space??gap+.25*radius};
        }
        if("bight" in v)id(v.bight);
        if("through" in v&&v.through.includes(":")){
          const [host,loop]=v.through.split(":"),window=solve(host).windows[id(loop)];
          if(!window)throw Error("Missing bight "+v.through);
          const {axis,center,inner}=window;
          planes[v.through]={axis,center,inner,wire:0,across:Math.abs(axis[0])<.8?[1,0,0]:[0,1,0]};
        }
        return v;
      });
      const result=threadRoute({radius,via:guides,bend,gap,eyes:planes}),marks=result.distances;
      const span=section?finite(marks[section.between[1]]-marks[section.between[0]],"take guide span"):result.route.length;
      return {...result,via,feed,share,span};
    }
    let q=0;
    if(take){
      const range="range" in take?take.range:take,target=section?positive(section.metres,"span metres"):length;
      let [a,b]=range;
      if(!(a<b&&Number.isFinite(a)&&Number.isFinite(b)))throw Error("Take requires an increasing finite range");
      const lo=route(a).span,hi=route(b).span;
      if((lo-target)*(hi-target)>1e-18)
        throw Error(name+" needs "+target+" m between grips, bracket gives "+lo+" and "+hi+" m. Change length, widen take or release a grip");
      for(let i=0;i<36;i++){
        q=(a+b)/2;
        const value=route(q).span;
        if(Math.abs(value-target)<1e-10)break;
        if((value<target)===(lo<hi))a=q;else b=q;
      }
    }
    const shape=route(q),{via,feed,share,distances}=shape;
    if(take&&Math.abs(shape.span-(section?.metres??length))>1e-8)throw Error("Discontinuous take for "+name);
    const spare=length-shape.route.length;
    if(!feed&&spare< -1e-8)throw Error(name+" needs "+(-spare)+" m more. Use feed to clip a tip, or shorten the route");
    if(!(share>=0&&share<=1))throw Error("Use share in [0,1]");
    const lead=feed?finite(feed[1]-distances[feed[0]],"feed material and guide index"):spare*share;
    const raw=shape.route.clip(length,lead),n=counts[name];
    const original=raw.points(n),p=original.slice();
    project(p,length/n);
    let offset=0;
    for(let i=0;i<=n;i++)offset=Math.max(offset,distance(p[i],original[i]));
    const windows:Record<string,Opening>={};
    via.forEach((v,j)=>{
      if(!("bight" in v))return;
      const e=shape.eyes.get(v.bight)!,m=distances[j]+lead,h=Math.PI*v.half*.5;
      if(m<h||m+h>length)return;
      const left=at(p,(m-h)/length),right=at(p,(m+h)/length);
      const err=Math.max(distance(left,add(e.center,e.across,-v.half)),distance(right,add(e.center,e.across,v.half)));
      windows[v.bight]={center:blend(left,right,.5),axis:e.axis,inner:e.inner-err,offset:err};
    });
    stack.delete(name);
    return cords[name]={p,windows,feed:lead,take:q,offset};
  }
  for(const name of Object.keys(options.cords)){
    try{solve(name);}
    catch(e){throw Error("Routing "+[...stack].join(" through ")+". "+String(e));}
  }
  return {guards,cords};
}

// Prove neighbouring spans lie on opposite sides of the material ring
// between them. The normal of its moving plane is quadratic in time.
// For every nearby ring the depth, and both transverse projections,
// are cubic. Test their four Bernstein coefficients against the convex
// cone of positive depth > transverse support of the entire ellipse.
// This covers adjacent spans, not two faces within the SAME span.
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function slabs(data:Ring[],n:number,count:number,reach:number){
  for(let f=0;f<count;f++)for(let i=0;i<=n;i++){
    const a=data[f*(n+1)+i],b=data[(f+1)*(n+1)+i];
    const N=cross(a.x,a.y),M=add(cross(a.x,b.y),cross(b.x,a.y)),P=cross(b.x,b.y);
    for(let j=Math.max(0,i-reach);j<=Math.min(n,i+reach);j++)if(j!==i){
      const c=data[f*(n+1)+j],d=data[(f+1)*(n+1)+j],sign=j<i?-1:1;
      const x=minus(c.p,a.p),y=minus(d.p,b.p);
      const clears=(h:number,u:number,v:number)=>sign*h>0&&h*h>u*u+v*v;
      if(!clears(dot(N,x),dot(N,c.x),dot(N,c.y))||
         !clears(dot(M,x)+dot(N,y),dot(M,c.x)+dot(N,d.x),dot(M,c.y)+dot(N,d.y))||
         !clears(dot(P,x)+dot(M,y),dot(P,c.x)+dot(M,d.x),dot(P,c.y)+dot(M,d.y))||
         !clears(dot(P,y),dot(P,d.x),dot(P,d.y)))return {f,i,j};
    }
  }
}

// A linearly moving tip and origin against an interpolated plane normal
// give a quadratic, so even a double passage in one interval is observable.
function crossings(p:V,q:V,a:Opening,b:Opening){
  const v=minus(p,a.center),d=minus(minus(q,b.center),v),n=minus(b.axis,a.axis);
  const A=dot(d,n),B=dot(v,n)+dot(d,a.axis),C=dot(v,a.axis);
  const det=B*B-4*A*C;
  if(det<=0)return [];
  const k=-.5*(B+(B<0?-1:1)*Math.sqrt(det));
  return (A?[k/A,C/k]:[-C/B]).filter(u=>u>0&&u<=1)
    .map(u=>({u,direction:Math.sign(2*A*u+B),radial:size(add(v,d,u))}));
}
type Track={length:number;radius:number;sides:number;segments:number;data:Ring[]};
type Hold=Omit<LaceHold,"root">;
export interface LaceBake {
  duration:number;rate:number;tracks:Record<string,Track>;
  guards:Record<string,Guard>[];marks:Record<string,LaceMark>;holds:Hold[];
  travel:Record<string,{feed:number;take:number;windows:Record<string,Opening>}[]>;
  report:LaceReport;events:LaceEvent[];
}
export function lacing(options:LaceOptions){
  const {duration,fps,substeps=2,cords,gap=.0005,strain=.02,speed=Infinity,marks={},holds=[],strict=true}=options;
  const count=Math.ceil(positive(duration,"duration")*positive(fps,"fps")*positive(substeps,"substeps")-1e-9);
  if(!count||!Number.isSafeInteger(substeps)||!(finite(gap,"gap")>=0&&finite(strain,"strain")>=0&&speed>0))
    throw Error("Use integer substeps, nonnegative gap and strain, positive speed");
  const rate=count/duration,counts:Record<string,number>={},names=Object.keys(cords);
  if(!names.length)throw Error("Supply a named cord");
  for(const name of names){
    const {length,radius,segments=Math.ceil(positive(length,"length")/positive(radius,"radius"))}=cords[name];
    positive(length,"length");positive(radius,"radius");
    if(!Number.isSafeInteger(segments)||segments<3)throw Error("Give at least three segments");
    counts[id(name)]=segments;
  }
  for(const [key,m] of Object.entries(marks)){
    id(key);
    if(!cords[id(m.cord)]||m.u!==undefined&&!(m.u>=0&&m.u<=1)||!(m.metres>=0&&m.metres<=cords[m.cord].length))throw Error("Invalid material mark "+key);
  }
  const ordered=[...holds].sort((a,b)=>a.during[0]-b.during[0]);
  ordered.forEach(({mark,hand,during:[a,b],root,reach,ease=.16},i)=>{
    if(!marks[id(mark)]||!hand||!(a>=0&&a<=b&&b<=duration&&ease>=0&&Number.isFinite(ease)))throw Error("Check grip interval and mark "+mark);
    if(!!root!==(reach!==undefined))throw Error("Supply both root and reach");
    if(reach!==undefined)positive(reach,"reach");
    for(const earlier of ordered.slice(0,i))
      if(earlier.hand===hand&&earlier.mark!==mark&&earlier.during[1]>=a)
        throw Error(hand+" cannot hold both "+earlier.mark+" and "+mark+" at "+a+" s. Allow time for transfer");
  });
  const report:LaceReport={safe:true,intervals:count,boundsOnly:0,tests:0,unresolved:0,lower:gap,strain:0,lengthError:0,radial:0,offset:0,speed:0,
    reachError:0,issues:[],detail:""};
  const events:LaceEvent[]=[],rows:Slice[]=[];
  function issue(detail:string){
    report.safe=false;
    if(strict)throw Error(detail);
    if(report.issues.length<12)report.issues.push(detail);
  }
  const stamp=(i:number)=>Math.min(i/rate,duration);
  const member=(frame:Slice):Member[]=>[
    ...names.map(name=>{
      const {p}=frame.cords[name];
      return {id:name,parts:p.slice(1).map((b,i)=>({a:p[i],b,radius:cords[name].radius,name:"link "+i}))};
    }),
    ...Object.entries(frame.guards).map(([name,g])=>({id:name,parts:[{name:"body",...g}]}))
  ];
  let previous:Member[]=[];
  for(let f=0;f<=count;f++){
    const t=stamp(f);
    let frame:Slice;
    try{frame=slice(options,t,gap,counts);}
    catch(e){throw Error("Lacing at "+t+" s. "+String(e));}
    rows.push(frame);
    const current=member(frame);
    for(const name of names)report.offset=Math.max(report.offset,frame.cords[name].offset);
    if(!f){previous=current;continue;}
    const before=rows[f-1],from=stamp(f-1),tested=report.tests;
    if(keys(before.guards)!==keys(frame.guards))throw Error("Keep guard names fixed");
    if(current.length>1){
      const sweep=ensembleSweep(previous,current,{gap,from,to:t});
      report.tests+=sweep.probes;report.lower=Math.min(report.lower,sweep.lower);
      report.unresolved+=sweep.unresolved;
      if(!sweep.safe)issue(sweep.witness!.detail+". Separate routes or increase wrap space");
    }
    previous=current;
    for(const name of names){
      const {length,radius}=cords[name],n=counts[name],h=length/n;
      const a=before.cords[name],b=frame.cords[name];
      if(keys(a.windows)!==keys(b.windows))throw Error("Keep both shoulders of "+name+" bights throughout the shot. Slide the other cord through");
      // Local ring planes are checked separately, after parallel transport.
      const local=Math.max(2,Math.ceil(Math.PI*radius/h)+1);
      const result=threadSweep(a.p,b.p,radius,gap,local);
      report.tests+=result.tests;report.unresolved+=result.unresolved;report.lower=Math.min(report.lower,result.lower);
      if(!result.safe){
        const bad=result.witness!;
        issue(name+" self sweep at "+mix(from,t,bad.time)+" s, material "+bad.segments.map(i=>i*h).join(" / ")+" m. Increase crossing lift or change routing");
      }
      let low=0,high=0,peak=0,fastest=0;
      for(let i=0;i<=n;i++){
        fastest=Math.max(fastest,distance(a.p[i],b.p[i])*rate);
        if(!i)continue;
        const x=minus(a.p[i],a.p[i-1]),y=minus(b.p[i],b.p[i-1]),d=minus(y,x);
        const min=size(add(x,d,clamp(-dot(x,d)/(dot(d,d)||1)))),max=Math.max(size(x),size(y));
        low+=min;high+=max;peak=Math.max(peak,1-min/h,max/h-1);
      }
      report.strain=Math.max(report.strain,peak);report.lengthError=Math.max(report.lengthError,length-low,high-length);
      report.speed=Math.max(report.speed,fastest);
      if(peak>strain+1e-9)issue(name+" link strain "+peak+" by "+t+" s. Increase substeps or soften bends");
      if(fastest>speed)issue(name+" speed "+fastest+" m/s by "+t+" s. Slow the pull or check the wrap branch");
      if(a.offset>radius*.25||b.offset>radius*.25)issue(name+" drifts over a quarter radius from its route. Increase segments");
      for(const host of names)for(const [loop,A] of Object.entries(before.cords[host].windows)){
        const B=frame.cords[host].windows[loop];
        if(!B)continue;
        if(dot(A.axis,B.axis)<.5)throw Error("Increase substeps for rotating bight "+loop);
        for(const i of [0,n])for(const hit of crossings(a.p[i],b.p[i],A,B)){
          const clearance=mix(A.inner,B.inner,hit.u)-hit.radial-radius;
          if(clearance>=gap)events.push({cord:name,tip:i?"end":"start",through:host+":"+loop,
            time:mix(from,t,hit.u),direction:hit.direction,clearance});
        }
      }
    }
    if(report.tests===tested)report.boundsOnly++;
  }
  // Reject grazing contacts at sample boundaries. A touch at the end
  // of the shot has no opposite-side observation and is not a passage.
  for(let i=events.length-1;i>=0;i--){
    const hit=events[i],sample=hit.time*rate;
    if(Math.abs(sample-Math.round(sample))>1e-7)continue;
    const [host,loop]=hit.through.split(":");
    const signed=(q:number)=>{
      const {i,u}=index(q,count),a=rows[i],b=rows[i+1];
      const A=a.cords[host].windows[loop],B=b.cords[host].windows[loop];
      const j=hit.tip==="start"?0:counts[hit.cord];
      const p=blend(a.cords[hit.cord].p[j],b.cords[hit.cord].p[j],u);
      return dot(minus(p,blend(A.center,B.center,u)),blend(A.axis,B.axis,u));
    };
    const k=Math.round(sample);
    if(!k||k===count||signed(k-.0001)*signed(k+.0001)>=0)events.splice(i,1);
  }
  events.sort((a,b)=>a.time-b.time);
  const tracks:Record<string,Track>={},travel:LaceBake["travel"]={};
  for(const name of names){
    const {length,radius,sides=12,seam}=cords[name],segments=counts[name];
    travel[name]=rows.map(frame=>{
      const {take,feed,windows}=frame.cords[name];return {take,feed,windows};
    });
    // Reuse ropeTube's rotation-minimising frames on the projected polygon.
    const tube=ropeTube({name,fps:rate,duration:(count+1)/rate,segments,sides,seam,pose:t=>{
      const {p}=rows[Math.round(t*rate)].cords[name];
      const ring=(m:number)=>Math.round(m*segments/length);
      return {radius,length,contacts:[],points:()=>p,chordBound:()=>0,at:m=>p[ring(m)],
        tangent:m=>unit(minus(p[Math.min(segments,ring(m)+1)],p[Math.max(0,ring(m)-1)]))};
    }});
    // X and Y are orthogonal at a key, so the worst shrink of any
    // transverse direction occurs halfway to the next orientation.
    // The largest eigenvalue of the 2x2 Gram matrix gives its magnitude.
    let loss=0;
    for(let j=segments+1;j<tube.data.length;j++){
      const a=tube.data[j-segments-1],b=tube.data[j];
      const x=minus(a.x,b.x),y=minus(a.y,b.y),xx=dot(x,x),yy=dot(y,y);
      const max=(xx+yy+Math.hypot(xx-yy,2*dot(x,y)))*.5;
      loss=Math.max(loss,1-Math.sqrt(Math.max(0,1-max/(4*radius*radius))));
    }
    report.radial=Math.max(report.radial,loss);
    if(loss>strain+1e-9)issue(name+" radial collapse "+loss+". Increase substeps or smooth the moving bend");
    const skip=Math.max(2,Math.ceil(Math.PI*radius*segments/length)+1);
    const failure=slabs(tube.data,segments,count,Math.ceil(skip/2));
    if(failure)issue(name+" cannot separate nearby rings "+failure.i+" and "+failure.j+
      " near "+stamp(failure.f)+" s. Use smaller steps, more segments or a larger bend");
    tracks[name]={length,radius,segments,sides,data:tube.data};
  }
  const playback=lacingPlayback({duration,rate,tracks,guards:rows.map(r=>r.guards),marks,
    holds:ordered.map(({root,...h})=>h),travel,report,events});
  for(const hold of ordered)if(hold.root){
    const [a,b]=hold.during;
    for(let j=0;j<=Math.ceil((b-a)*rate);j++){
      const t=Math.min(b,a+j/rate),miss=distance(playback.mark(hold.mark,t),xyz(hold.root(t)))-hold.reach!;
      if(miss>report.reachError){
        report.reachError=miss;
        issue(hold.hand+" cannot reach "+hold.mark+" by "+miss+" m at "+t+" s. Move shoulder or handoff");
      }
    }
  }
  report.detail=report.issues[0]??"Nonlocal capsule sweeps and link bounds passed. Check local skin folds and attachments separately";
  return playback;
}

type Style=Omit<Partial<Patch>,"position"|"wrapU"|"wrapV"|"cells"|"mesh"|"rest"|"copies">;
/** Restore a saved bake. Time is continuous. Material coordinates are in
 * metres on the CPU and fractions of the cord's length in the shader. */
export function lacingPlayback(bake:LaceBake){
  const {duration,rate,tracks,guards,marks,holds,report,travel,events}=bake;
  const last=guards.length-1;
  if(!(last>0&&Math.abs(duration*rate-last)<1e-6))throw Error("Invalid lacing timing");
  const when=(t:number)=>index(t*rate,last);
  function point(name:string,t:number,m:number){
    const track=tracks[id(name)];
    if(!track||!(m>=0&&m<=track.length))throw Error("Invalid cord name or material metres "+name+" "+m);
    const {i,u}=when(t),h=track.segments+1,r=index(m/track.length*track.segments,track.segments);
    const p=(f:number)=>blend(track.data[f*h+r.i].p,track.data[f*h+r.i+1].p,r.u);
    return blend(p(i),p(i+1),u);
  }
  /** Same diagonal and interpolation as surfaces.point. */
  function skin(name:string,t:number,m:number,u:number){
    const {length,sides,segments,data}=tracks[id(name)],clock=when(t);
    const a=index(u*sides,sides),b=index(m/length*segments,segments);
    function vertex(i:number,j:number){
      const theta=2*Math.PI*(i%sides)/sides;
      const at=(f:number)=>{
        const r=data[f*(segments+1)+j];
        return add(add(r.p,r.x,Math.cos(theta)),r.y,Math.sin(theta));
      };
      return blend(at(clock.i),at(clock.i+1),clock.u);
    }
    const x=vertex(a.i,b.i),z=vertex(a.i+1,b.i+1);
    const y=a.u>=b.u?vertex(a.i+1,b.i):vertex(a.i,b.i+1);
    return add(add(x,minus(y,x),Math.abs(a.u-b.u)),minus(z,x),Math.min(a.u,b.u));
  }
  function mark(key:string,t:number){
    const m=marks[id(key)];
    if(!m)throw Error("No material mark "+key);
    return m.u===undefined?point(m.cord,t,m.metres):skin(m.cord,t,m.metres,m.u);
  }
  /** Two surface anchors for an external gripper or actor rig. */
  function grip(key:string,t:number){
    const m=marks[id(key)];
    if(!m)throw Error("No material mark "+key);
    const {cord,metres,u=0}=m,track=tracks[cord],d=.5*track.length/track.segments;
    const a=skin(cord,t,metres,u),b=skin(cord,t,metres,(u+.5)%1);
    const tangent=unit(minus(point(cord,t,Math.min(track.length,metres+d)),point(cord,t,Math.max(0,metres-d))));
    return {a,b,center:point(cord,t,metres),width:distance(a,b),axis:unit(minus(a,b)),tangent};
  }
  function hand(name:string,t:number,free:Point){
    const neutral=xyz(free);
    let left:Hold|undefined,right:Hold|undefined;
    for(const h of holds)if(h.hand===name){
      if(t<h.during[0]){right=h;break;}
      if(t<=h.during[1])return mark(h.mark,t);
      left=h;
    }
    const a=left?.during[1]??-Infinity,b=right?.during[0]??Infinity;
    const approach=right?.ease??.16,release=left?.ease??.16;
    if(left&&right&&b-a<=approach+release)return blend(mark(left.mark,t),mark(right.mark,t),ease((t-a)/(b-a)));
    if(left&&t<a+release)return blend(mark(left.mark,t),neutral,ease((t-a)/release));
    if(right&&t>b-approach)return blend(neutral,mark(right.mark,t),ease(1-(b-t)/approach));
    return neutral;
  }
  function guard(name:string,t:number){
    const {i,u}=when(t),a=guards[i][id(name)],b=guards[i+1][name];
    if(!a||!b)throw Error("Unknown guard "+name);
    return {a:blend(a.a,b.a,u),b:blend(a.b,b.b,u),radius:a.radius};
  }
  function measure(name:string,t:number){
    const {i,u}=when(t),a=travel[id(name)][i],b=travel[name][i+1],{length,segments}=tracks[name];
    let drawn=0,p=point(name,t,0);
    for(let j=1;j<=segments;j++){
      const q=point(name,t,length*(j/segments));drawn+=distance(p,q);p=q;
    }
    return {take:mix(a.take,b.take,u),feed:mix(a.feed,b.feed,u),drawn,error:Math.abs(drawn-length)};
  }
  function window(name:string,t:number){
    const [host,loop]=name.split(":"),{i,u}=when(t);
    const a=travel[id(host)]?.[i].windows[id(loop)],b=travel[host]?.[i+1].windows[loop];
    if(!a||!b)throw Error("No complete bight "+name);
    return {center:blend(a.center,b.center,u),axis:unit(blend(a.axis,b.axis,u)),inner:mix(a.inner,b.inner,u)};
  }
  /** Material intersections with the virtual disk of a complete U.
   * Open folds describe a passage, not a closed knot invariant. */
  function passages(name:string,through:string,t:number){
    const {length,segments,radius}=tracks[id(name)],eye=window(through,t);
    const hits:{material:number;position:V;direction:number;clearance:number}[]=[];
    let a=point(name,t,0),h=dot(minus(a,eye.center),eye.axis);
    for(let i=1;i<=segments;i++){
      const b=point(name,t,length*(i/segments)),k=dot(minus(b,eye.center),eye.axis);
      if((h>0)!==(k>0)){
        const s=h/(h-k),position=blend(a,b,s),clearance=eye.inner-radius-distance(eye.center,position);
        if(clearance>=0)hits.push({material:length*((i-1+s)/segments),position,direction:Math.sign(k-h),clearance});
      }
      a=b;h=k;
    }
    return hits;
  }
  /** Call during rehearsal with the actual surfaces() and gpuAt(t).
   * Recover ring centres from the rendered vertices, independently of
   * the path. The error is the absolute drawn centreline length error. */
  function readback(scene:{id:string;row:(name:string,u:number,v:number)=>number},
    gpu:{time:number;rows:(id:string,field:string,indices:number[])=>number[][]},name:string){
    const {segments,sides,radius,length}=tracks[id(name)];
    let drawn=0,drift=0,radial=0,strain=0,last:V|undefined;
    for(let start=0;start<=segments;start+=128){
      const count=Math.min(128,segments+1-start);
      const ids=Array.from({length:count*sides},(_,i)=>scene.row(name,(i%sides)/sides,(start+Math.floor(i/sides))/segments));
      const rows=gpu.rows(scene.id,"p",ids);
      for(let j=0;j<count;j++){
        let p:V=[0,0,0];
        for(let i=0;i<sides;i++)p=add(p,rows[j*sides+i],1/sides);
        for(let i=0;i<sides;i++)radial=Math.max(radial,Math.abs(distance(p,rows[j*sides+i])-radius));
        drift=Math.max(drift,distance(point(name,gpu.time,length*((start+j)/segments)),p));
        if(last){
          const d=distance(p,last);
          drawn+=d;strain=Math.max(strain,Math.abs(d*segments/length-1));
        }
        last=p;
      }
    }
    return {drawn,drift,radial,strain,error:Math.abs(drawn-length),
      detail:name+" GPU centreline "+drawn+" m, maximum centre drift "+drift+" m, radial error "+radial+" m"};
  }
  function part(makeBuffer:typeof buffer,style:Record<string,Style>={},name="lace"):SurfacePart{
    id(name);
    const patches:SurfacePart["patches"]={},data:Ring[]=[];
    let code=`
struct ZZRing {p:vec3f,x:vec3f,y:vec3f}
var<storage,read> ZZData:array<ZZRing>;
fn ZZAt(j:u32,n:u32,t:f32)->ZZRing{
  let s=clamp(t*${rate.toExponential(10)},0.,${last}.);
  let f=min(u32(s),${last-1}u);
  let a=ZZData[j+n*f];let b=ZZData[j+n*(f+1u)];
  let u=s-f32(f);
  return ZZRing(mix(a.p,b.p,u),mix(a.x,b.x,u),mix(a.y,b.y,u));
}`.replaceAll("ZZ",name);
    for(const [key,track] of Object.entries(tracks)){
      const {sides,segments:n}=track,offset=data.length;
      if(track.data.length!==(n+1)*(last+1))throw Error("Invalid ring cache for "+key);
      for(const item of track.data)data.push(item);
      code+=`
fn ${key}Center(v:f32,t:f32)->vec3f{
  let q=clamp(v,0.,1.)*${n}.;
  let j=min(u32(q),${n-1}u);
  return mix(${name}At(${offset}u+j,${n+1}u,t).p,${name}At(${offset+1}u+j,${n+1}u,t).p,q-f32(j));
}
fn ${key}Skin(u:f32,v:f32,t:f32)->vec3f{
  let r=${name}At(${offset}u+u32(round(v*${n}.)),${n+1}u,t);
  return r.p+r.x*cos(TAU*fract(u))+r.y*sin(TAU*fract(u));
}`;
      patches[key]={color:"#cb4934",...style[key],cells:[sides,n],wrapU:true,position:key+"Skin(u,v,t)"};
    }
    for(const [key,g] of Object.entries(guards[0])){
      const offset=data.length;
      for(const row of guards)data.push({p:row[key].a,x:row[key].b,y:[0,0,0]});
      const p=name+"At("+offset+"u,1u,t)",r=g.radius.toExponential(9);
      const ball=guards.every(row=>distance(row[key].a,row[key].b)<1e-10);
      patches[key]={color:"#c9a365",...style[key],cells:[32,24],wrapU:true,
        position:ball?"swBall(u,v,"+p+".p,vec3f("+r+"))":"swCapsule(u,v,"+p+".p,"+p+".x,"+r+")"};
    }
    if(data.length>2796202)throw Error("Split lacing into shorter shots for the GPU");
    return {code,patches,bindings:()=>({[name+"Data"]:makeBuffer(data.length,{data})})};
  }
  return {duration,rate,bake,report,events,point,skin,mark,grip,hand,measure,window,passages,guard,readback,part};
}
