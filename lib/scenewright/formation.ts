/** Identity-preserving choreography in the XZ plane, in metres and seconds.
 * A key is a set of available places. Lock names only where a particular
 * person must land on a particular mark. All other places are assigned. */
import type {buffer} from "scenewright";
import type {SurfacePart} from "scenewright/surfaces";

type Point=readonly number[];
type V2=[number,number];
type V3=[number,number,number];
type Layout=readonly Point[];
const clamp=(u:number)=>Math.max(0,Math.min(1,u));
const ease=(u:number)=>u*u*(3-2*u);
const inverse=(u:number)=>.5-Math.sin(Math.asin(1-2*clamp(u))/3);
const dist=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const mix=(a:Point,b:Point,u:number):V2=>[a[0]+u*(b[0]-a[0]),a[1]+u*(b[1]-a[1])];
const copy=(p:Point):V2=>{
  if(p?.length!==2||!p.every(Number.isFinite))throw Error("Expected finite [x,z] positions, in metres");
  return [p[0],p[1]];
};
function count(n:number) {
  if(!Number.isSafeInteger(n)||n<1)throw Error("Expected a positive integer formation count");
  return n;
}
function positive(x:number,label:string) {
  if(!(Number.isFinite(x)&&x>0))throw Error("Expected positive "+label);
  return x;
}
function variation(i:number,channel:number,seed:number){
  let x=Math.imul(i+1,0x9e3779b1)^Math.imul(channel+1,0xa511e9b3)^seed;
  x=Math.imul(x^(x>>>16),0x7feb352d);
  x=Math.imul(x^(x>>>15),0x846ca68b);
  return ((x^(x>>>16))>>>0)/4294967296;
}

/** Equal arclength placement along an open polyline or closed outline. */
export function alongPath(path:Layout,n:number,closed=false):V2[]{
  count(n);
  if(path.length<2)throw Error("Give alongPath at least two points");
  const p=path.map(copy);
  if(closed)p.push(p[0]);
  const s=[0];
  for(let i=1;i<p.length;i++)s.push(s[i-1]+dist(p[i-1],p[i]));
  const length=positive(s[s.length-1],"path length");
  let k=0;
  return Array.from({length:n},(_,i)=>{
    const at=length*(closed?i/n:n===1?.5:i/(n-1));
    while(k<p.length-2&&s[k+1]<=at)k++;
    return mix(p[k],p[k+1],s[k+1]===s[k]?0:(at-s[k])/(s[k+1]-s[k]));
  });
}

/** Centred pixel artwork. Spaces and dots are empty. For a smaller group,
 * select exactly n occupied pixels by deterministic farthest-point sampling.
 * Use the same count to connect different silhouettes. */
export function fromMask(rows:readonly string[],spacing:number,n?:number):V2[]{
  positive(spacing,"mask spacing");
  const width=Math.max(...rows.map(row=>row.length)),spots:V2[]=[];
  rows.forEach((row,j)=>{
    for(let i=0;i<row.length;i++)if(!/[.\s]/.test(row[i]))
      spots.push([(i-(width-1)/2)*spacing,(j-(rows.length-1)/2)*spacing]);
  });
  if(!spots.length)throw Error("Empty formation mask");
  if(n===undefined||n===spots.length)return spots;
  if(count(n)>spots.length)throw Error("Need "+n+" occupied mask pixels, found "+spots.length);
  const nearest=new Float64Array(spots.length).fill(Infinity);
  // Break equal-distance ties across the image, not in scanline order.
  const tie=spots.map((_,i)=>variation(i,0,11));
  let next=0;
  return Array.from({length:n},()=>{
    const p=spots[next];
    let best=-1;
    for(let j=0;j<spots.length;j++){
      const x=spots[j][0]-p[0],z=spots[j][1]-p[1];
      nearest[j]=Math.min(nearest[j],x*x+z*z);
      if(nearest[j]>best||(nearest[j]===best&&tie[j]>tie[next])){best=nearest[j];next=j;}
    }
    return p;
  });
}

export interface FormationKey {
  points:Layout;
  /** Arrival time. Omit for automatic timing at the requested speed. */
  time?:number;
  /** Remain on these marks for this many seconds before departure. */
  hold?:number;
  /** Name -> slot index in this layout. Introduce names in the first key. */
  marks?:Readonly<Record<string,number>>;
  /** Preserve point correspondence from the previous key instead of matching. */
  ordered?:boolean;
}
export interface FormationOptions {
  keys:readonly FormationKey[];
  /** Horizontal exclusion radius per performer. */
  radius:number;
  /** Additional distance between performers' exclusion discs. */
  gap?:number;
  /** Peak speed in metres/sec. Automatic timing defaults to 1.8. When
   * explicitly set, impossible arrival deadlines throw. */
  speed?:number;
  seed?:number;
  /** Number of route segments when a detour is required, default adaptive. */
  sections?:number;
}
type Closest={distance:number,pair:[number,number],progress:number};
type Leg={start:number,end:number,rows:V2[][],slots:number[],peak:number,fastest:number,
  closest:Closest,paths:number[][],directions:number[][]};
const empty=():Closest=>({distance:Infinity,pair:[-1,-1],progress:0});

// Spatial median matching is O(n log² n). A swap decreases squared travel
// exactly when the old and new relative displacements have negative dot.
// Removing these inversions prevents crossing through another walker.
function assign(a:V2[],b:V2[],locks:Map<number,number>){
  const ids=a.map((_,i)=>i),slots=ids.map(()=>-1),taken=new Set(locks.values());
  for(const [i,j] of locks)slots[i]=j;
  const free=ids.filter(i=>!locks.has(i));
  function match(left:number[],right:number[],axis:number){
    if(left.length<=1){if(left.length)slots[left[0]]=right[0];return;}
    left.sort((i,j)=>a[i][axis]-a[j][axis]||a[i][1-axis]-a[j][1-axis]);
    right.sort((i,j)=>b[i][axis]-b[j][axis]||b[i][1-axis]-b[j][1-axis]);
    const m=left.length>>1;
    match(left.slice(0,m),right.slice(0,m),1-axis);
    match(left.slice(m),right.slice(m),1-axis);
  }
  match(free,ids.filter(j=>!taken.has(j)),0);
  for(let pass=0;pass<12;pass++){
    let changed=false;
    for(let k=0;k<free.length;k++){
      const i=free[k],x=a[i][0],z=a[i][1];
      let p=b[slots[i]];
      for(let l=k+1;l<free.length;l++){
        const j=free[l],q=b[slots[j]];
        if((x-a[j][0])*(p[0]-q[0])+(z-a[j][1])*(p[1]-q[1])< -1e-10){
          const t=slots[i];slots[i]=slots[j];slots[j]=t;p=q;changed=true;
        }
      }
    }
    if(!changed)break;
  }
  return slots;
}

// Each section uses one common easing clock for all walkers. Relative motion
// is linear in that clock, so the minimizer is an exact clamped projection.
// Sweep and prune the swept boxes, maintaining an upper bound on the minimum.
function sweep(rows:V2[][],avoid=0,adjust?:(k:number,i:number,j:number,u:number,x:number,z:number,d:number)=>void){
  const hit=empty(),n=rows[0].length,m=rows.length-1;
  const order=rows[0].map((_,i)=>i);
  const left=new Float64Array(n),right=new Float64Array(n),back=new Float64Array(n),front=new Float64Array(n);
  for(let k=0;k<m;k++){
    const a=rows[k],b=rows[k+1];
    for(let i=0;i<n;i++){
      left[i]=Math.min(a[i][0],b[i][0]);right[i]=Math.max(a[i][0],b[i][0]);
      back[i]=Math.min(a[i][1],b[i][1]);front[i]=Math.max(a[i][1],b[i][1]);
    }
    order.sort((i,j)=>left[i]-left[j]||i-j);
    for(let s=0;s<n;s++){
      const i=order[s];
      for(let l=s+1;l<n;l++){
        const j=order[l],limit=Math.max(avoid,hit.distance);
        if(left[j]>right[i]+limit)break;
        if(back[j]>front[i]+limit||front[j]<back[i]-limit)continue;
        const x=a[i][0]-a[j][0],z=a[i][1]-a[j][1];
        const dx=b[i][0]-b[j][0]-x,dz=b[i][1]-b[j][1]-z,h=dx*dx+dz*dz;
        const u=h?clamp(-(x*dx+z*dz)/h):0;
        const px=x+dx*u,pz=z+dz*u,d=Math.sqrt(px*px+pz*pz);
        if(d<hit.distance){hit.distance=d;hit.pair=[i,j];hit.progress=(k+u)/m;}
        if(d<avoid&&adjust)adjust(k,i,j,u,px,pz,d);
      }
    }
  }
  return hit;
}

/** Exact closest approach during simultaneous linear interpolation of two
 * identity-ordered layouts. A shared monotone easing preserves the distance. */
export function formationSweep(a:Layout,b:Layout){
  if(a.length!==b.length||a.length<2)throw Error("Compare matching groups of at least two people");
  return sweep([a.map(copy),b.map(copy)]);
}

function route(a:V2[],b:V2[],width:number,sections?:number){
  const direct=sweep([a,b]);
  if(direct.distance>=width-1e-9)return {rows:[a,b],closest:direct};
  const travel=Math.max(...a.map((p,i)=>dist(p,b[i])));
  const m=sections??Math.max(8,Math.min(80,Math.ceil(1.6*travel/width)));
  // Fit one common planar turn before local avoidance. An ordered
  // half-turn would otherwise send an entire block through its centroid.
  const center=(points:V2[])=>points.reduce<V2>((c,p)=>[c[0]+p[0]/a.length,c[1]+p[1]/a.length],[0,0]);
  const start=center(a),end=center(b);
  let dot=0,cross=0;
  for(let i=0;i<a.length;i++){
    const x=a[i][0]-start[0],z=a[i][1]-start[1],u=b[i][0]-end[0],v=b[i][1]-end[1];
    dot+=x*u+z*v;cross+=x*v-z*u;
  }
  const angle=Math.atan2(cross,dot);
  function rotate(p:V2,c:V2,t:number):V2{
    const x=p[0]-c[0],z=p[1]-c[1],s=Math.sin(t),q=Math.cos(t);
    return [x*q-z*s,x*s+z*q];
  }
  const rows=Array.from({length:m+1},(_,k)=>{
    const u=k/m,c=mix(start,end,u);
    return a.map((p,i):V2=>{
      if(Math.abs(angle)<.5)return mix(p,b[i],u);
      const q=mix(rotate(p,start,angle*u),rotate(b[i],end,angle*(u-1)),u);
      const gain=1+2*(1-Math.cos(angle/m));
      return [c[0]+gain*q[0],c[1]+gain*q[1]];
    });
  });
  rows[0]=a;rows[m]=b;
  const rotated=sweep(rows);
  if(rotated.distance>=width-1e-9)return {rows,closest:rotated};
  // Project shortfalls onto the neighbouring waypoints. Spread each
  // correction in time to avoid abrupt turns and isolated speed spikes.
  for(let pass=0;pass<96;pass++){
    const goal=width*(pass<48?1.008:1.00002);
    sweep(rows,goal,(k,i,j,u,x,z,d)=>{
      const s=k+u;
      if(s<=1e-10||s>=m-1e-10)return;
      let nx=x/d,nz=z/d;
      if(d<1e-7){
        const vx=b[i][0]-a[i][0]-b[j][0]+a[j][0],vz=b[i][1]-a[i][1]-b[j][1]+a[j][1];
        const h=Math.hypot(vx,vz);
        nx=h?-vz/h:1;nz=h?vx/h:0;
      }
      const scale=Math.min(width,.52*(goal-d)/Math.min(1,s,m-s));
      const spread=pass<40?Math.max(3,Math.min(8,m/4)):1.5;
      for(let l=Math.max(1,Math.ceil(s-spread));l<=Math.min(m-1,s+spread);l++){
        const shift=scale*ease(1-Math.abs(l-s)/spread),p=rows[l][i],q=rows[l][j];
        p[0]+=nx*shift;p[1]+=nz*shift;q[0]-=nx*shift;q[1]-=nz*shift;
      }
    });
    if(pass<48)for(let k=1;k<m;k++){
      const row=rows[k],left=rows[k-1],right=rows[k+1];
      const strength=pass<12?.19:.05;
      for(let i=0;i<row.length;i++)for(let axis=0;axis<2;axis++)
        row[i][axis]+=strength*(left[i][axis]+right[i][axis]-2*row[i][axis]);
    }
    if(pass<4||pass%3!==2)continue;
    const closest=sweep(rows);
    if(closest.distance>=width-1e-9)return {rows,closest};
  }
  const hit=sweep(rows);
  throw Error("Cannot separate walkers "+hit.pair.join(" and ")+" at progress "+hit.progress+" ("+hit.distance+" m). Add an intermediate layout, spread marks or release names");
}

// Blend toward a new heading during the first stride, even on a long run.
function turn(f:number,k:number,d:number){return k===0?clamp(f*Math.max(1,d/.62)):f;}
const unwrap=(a:number,b:number)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a));
/** Prepare a reusable plan once outside video(). Spatial paths are piecewise
 * linear in a smoothstep clock. Every transition starts and ends at rest.
 * report tests the entire swept disc motion, not samples at the output fps. */
export function formation(options:FormationOptions){
  const {keys,radius,gap=0,speed=1.8,seed=0,sections}=options;
  if(!keys.length)throw Error("Give at least one formation key");
  if(!Number.isFinite(gap)||gap<0||!Number.isInteger(seed))throw Error("Use nonnegative gap and integer seed");
  const width=2*positive(radius,"radius")+gap;
  positive(speed,"speed");
  if(sections!==undefined&&count(sections)<2)throw Error("Use at least two sections for detours");
  const n=count(keys[0].points.length);
  const names=new Map<string,number>(),legs:Leg[]=[],arrivals:number[]=[];
  let points=keys[0].points.map(copy),end=0,peak=0,fastest=0,closest=empty(),when=0;
  let slots=points.map((_,i)=>i);
  const first=points;
  const yaw=points.map(()=>0);
  for(let k=0;k<keys.length;k++){
    const key=keys[k],hold=key.hold??0;
    if(key.points.length!==n)throw Error("Key "+k+" needs exactly "+n+" marks. Identity count must stay fixed");
    if(!(hold>=0&&Number.isFinite(hold))||key.time!==undefined&&(!(key.time>=0)||!Number.isFinite(key.time)))throw Error("Invalid key time or hold at "+k);
    const marks=key.points.map(copy),layout=sweep([marks,marks]);
    if(layout.distance<width-1e-9)throw Error("Key "+k+" places slots "+layout.pair.join(" and ")+" only "+layout.distance+" m apart. Need "+width+" m");
    if(!k){closest=layout;when=key.time??0;}
    const locks=new Map<number,number>(),used=new Set<number>();
    for(const [name,index] of Object.entries(key.marks??{})){
      if(!name||!Number.isInteger(index)||index<0||index>=n||used.has(index))throw Error("Invalid or duplicate mark "+name+" at key "+k);
      if(!k)names.set(name,index);
      const i=names.get(name);
      if(i===undefined)throw Error("Name "+name+" must be declared on the first key");
      locks.set(i,index);used.add(index);
      if(key.ordered&&slots[i]!==index)throw Error("Ordered layout conflicts with mark "+name);
    }
    if(k){
      if(!key.ordered)slots=assign(points,marks,locks);
      const next=slots.map(i=>marks[i]);
      const result=route(points,next,width,sections);
      const rows=result.rows,m=rows.length-1;
      const paths:number[][]=[],directions:number[][]=[];
      let max=0,walker=0;
      for(let i=0;i<n;i++){
        const s=[0],angles:number[]=[];
        for(let j=0;j<m;j++){
          const a=rows[j][i],b=rows[j+1][i],length=dist(a,b);
          const t=inverse(Math.max(j/m,Math.min(.5,(j+1)/m)));
          const v=length*m*6*t*(1-t);
          if(v>max){max=v;walker=i;}
          s.push(s[j]+length);
          const angle=length>1e-8?Math.atan2(b[0]-a[0],b[1]-a[1]):yaw[i];
          angles.push(unwrap(j?angles[j-1]:yaw[i],angle));
        }
        paths.push(s);
        const d=[k===1?angles[0]:yaw[i]];
        for(let j=1;j<m;j++)d.push((angles[j-1]+angles[j])/2);
        d.push(angles[m-1]);yaw[i]=angles[m-1];
        directions.push(d);
      }
      const arrival=key.time??end+Math.max(.1,max/speed),duration=arrival-end;
      if(!(duration>0))throw Error("Key "+k+" must arrive after "+end+" s, including holds");
      if(options.speed!==undefined&&max/duration>speed+1e-8)
        throw Error("Walker "+walker+" needs "+max/duration+" m/s at key "+k+". Arrive at or after "+(end+max/speed)+" s or omit time");
      if(result.closest.distance<closest.distance){
        closest=result.closest;when=end+duration*inverse(closest.progress);
      }
      if(max/duration>peak){peak=max/duration;fastest=walker;}
      legs.push({start:end,end:arrival,rows,slots,peak:max/duration,fastest:walker,closest:result.closest,paths,directions});
      end=arrival;points=next;
    }else end=key.time??0;
    arrivals.push(end);end+=hold;
  }
  return formationPlayback({radius,gap,seed,first,legs,arrivals,duration:end,named:[...names],peak,fastest,closest,when});
}

export interface FormationBake {
  radius:number;
  gap:number;
  seed:number;
  first:V2[];
  legs:Leg[];
  arrivals:number[];
  duration:number;
  named:[string,number][];
  peak:number;
  fastest:number;
  closest:Closest;
  when:number;
}
/** Reload a previously computed plan.bake. Use JSON.stringify in Node
 * and JSON.parse(readText("./plan.json")) in a film. Keeps identity,
 * route knots and the planner's report. Replan after editing any mark. */
export function formationPlayback(bake:FormationBake){
  const {radius,gap,seed,first,legs,arrivals,duration,named,peak,fastest,closest,when}=bake;
  const names=new Map(named),n=count(first.length);
  for(const l of legs)if(l.rows.length<2||l.rows.some(row=>row.length!==n)||!(l.end>l.start))
    throw Error("Missing or inconsistent paths in formation bake");
  function id(who:number|string){
    const i=typeof who==="string"?names.get(who):who;
    if(i===undefined||!Number.isInteger(i)||i<0||i>=n)throw Error("Unknown walker "+who);
    return i;
  }
  function person(who:number|string){
    const i=id(who);
    return {id:i,height:1.59+.31*variation(i,0,seed),tone:variation(i,1,seed),
      uniform:variation(i,2,seed),stride:.88+.19*variation(i,3,seed)};
  }
  function sample(who:number|string,t:number){
    if(!Number.isFinite(t))throw Error("Expected finite formation time");
    const i=id(who);
    let p=first[i],angle=0,speed=0,distance=0;
    for(let l=0;l<legs.length;l++){
      const leg=legs[l],duration=leg.end-leg.start,m=leg.rows.length-1;
      if(t>leg.end&&l+1<legs.length){distance+=leg.paths[i][m];continue;}
      const u=clamp((t-leg.start)/duration),s=ease(u)*m,k=Math.min(m-1,Math.floor(s)),f=s-k;
      const a=leg.rows[k][i],b=leg.rows[k+1][i],angles=leg.directions[i];
      p=mix(a,b,f);angle=angles[k]+(angles[k+1]-angles[k])*turn(f,k,leg.paths[i][k+1]);
      speed=dist(a,b)*m*6*u*(1-u)/duration;
      const path=leg.paths[i];distance+=path[k]+f*(path[k+1]-path[k]);break;
    }
    return {id:i,position:[p[0],0,p[1]] as V3,direction:[Math.sin(angle),0,Math.cos(angle)] as V3,yaw:angle,speed,distance};
  }
  const minimum=n===1?Infinity:closest.distance;
  const report={peak,fastest,minimum,clearance:minimum-2*radius,pair:closest.pair,time:when};
  return {count:n,radius,gap,first,legs,id,person,sample,report,arrivals,duration,bake};
}

export type FormationPlan=ReturnType<typeof formation>;
function gaitLeg(plan:FormationPlan,t:number){
  if(!plan.legs.length)throw Error("Add a second key for walking, repeating the first layout to stand still");
  return plan.legs.find(l=>t<=l.end)??plan.legs[plan.legs.length-1];
}
/** World-space sole centre and toe direction. Each stance locks to a
 * location on the walker's own path, including through turns. */
export function plantedFoot(plan:FormationPlan,who:number|string,t:number,side:-1|1) {
  const leg=gaitLeg(plan,t),id=plan.id(who),person=plan.person(who);
  const path=leg.paths[id],last=path.length-1,total=path[last];
  const u=ease(clamp((t-leg.start)/(leg.end-leg.start)))*last,j=Math.min(last-1,Math.floor(u));
  const travelled=path[j]+(path[j+1]-path[j])*(u-j);
  const steps=Math.max(1,Math.round(total/person.stride)),phase=(leg.directions[id][1]<leg.directions[id][0]-.01? -side:side)<0?0:.5;
  const cycle=travelled/Math.max(1e-8,total)*steps;
  const a=Math.floor(cycle-phase)+phase;
  function anchor(k:number){
    const d=total*clamp(k/steps);
    let i=0;
    while(i<last-1&&path[i+1]<d)i++;
    const f=clamp((d-path[i])/Math.max(1e-8,path[i+1]-path[i]));
    const p=mix(leg.rows[i][id],leg.rows[i+1][id],f),angles=leg.directions[id];
    const yaw=angles[i]+(angles[i+1]-angles[i])*turn(f,i,path[i+1]);
    return {x:p[0]+side*.059*person.height*Math.cos(yaw),z:p[1]-side*.059*person.height*Math.sin(yaw),yaw};
  }
  const left=anchor(a),right=anchor(a+1),shift=ease(clamp((cycle-Math.max(0,a+.25))/(Math.min(steps,a+.75)-Math.max(0,a+.25))));
  const lift=.085*person.height*Math.min(1,total/.25)*4*shift*(1-shift);
  return {position:[left.x+(right.x-left.x)*shift,lift,left.z+(right.z-left.z)*shift] as V3,
    yaw:left.yaw+(right.yaw-left.yaw)*shift,planted:lift<1e-8};
}

export interface MarcherOptions {
  /** Unique shader prefix. Default march. */
  name?:string;
  lead?:number|string;
  /** Leave these paths in the plan but omit the corresponding background
   * figures. Useful when replacing the lead with a detailed actor. */
  omit?:readonly (number|string)[];
  /** Hex colour or linear WGSL vec3f. Use i for the person index on coats. */
  coat?:string;
  trousers?:string;
  hat?:string;
}

/** A surfaces part for medium and distant walkers. Pass the buffer factory
 * from scenewright. Storage scales with route knots rather than output frames.
 * A name prefix e.g. "march" exports marchRoot(i,t) and marchFoot(i,t,side)
 * for props or custom figures. Foot sides are -1. and 1. */
export function marchers(plan:FormationPlan,makeBuffer:typeof buffer,options:MarcherOptions={}):SurfacePart & {copy:(who:number|string)=>number}{
  const {name="march",lead}=options;
  if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(name))throw Error("Use a WGSL identifier for the group name");
  gaitLeg(plan,0);
  const n=plan.count,leadId=lead===undefined?n:plan.id(lead);
  const omitted=[...new Set((options.omit??[]).map(plan.id))].sort((a,b)=>a-b);
  const visible=n-omitted.length;
  if(!visible)throw Error("Omitted the whole formation. Leave at least one background marcher");
  function copy(who:number|string){
    const i=plan.id(who);
    if(omitted.includes(i))throw Error("Walker "+i+" has no background mesh");
    return i-omitted.filter(j=>j<i).length;
  }
  const people=Array.from({length:n},(_,i)=>{
    const p=plan.person(i);return {look:[p.height,p.tone,p.uniform,p.stride]};
  });
  const data:{mark:number[]}[]=[];
  const num=(x:number)=>x.toExponential(9);
  const blocks=plan.legs.map((leg,l)=>{
    const first=data.length,m=leg.rows.length-1;
    leg.rows.forEach((row,k)=>row.forEach(([x,z],i)=>data.push({mark:[x,z,leg.directions[i][k],leg.paths[i][k]]})));
    const call=`return MWLeg(${first}u+i,${m}u,smoothstep(${num(leg.start)},${num(leg.end)},t)*${m}.);`;
    return l===plan.legs.length-1?call:`if(t<=${num(leg.end)}){${call}}`;
  }).join("\n");
  const code=`
fn MWId(i:u32)->u32{
  var walker=i;
  ${omitted.map(j=>`if(walker>=${j}u){walker+=1u;}`).join("\n")}
  return walker;
}
struct MWPerson {look:vec4f}
struct MWKnot {mark:vec4f}
struct MWLeg {base:u32,count:u32,progress:f32}
struct MWBody {p:vec3f,f:vec3f,r:vec3f,h:f32,phase:f32,power:f32}
struct MWShoe {p:vec3f,f:vec3f}
var<storage,read> MWPeople:array<MWPerson>;
var<storage,read> MWRoute:array<MWKnot>;
fn MWAt(i:u32,t:f32)->MWLeg{${blocks}}
fn MWPoint(l:MWLeg,k:u32)->vec4f{return MWRoute[l.base+k*${n}u].mark;}
fn MWMix(a:vec4f,b:vec4f,k:u32,f:f32)->vec4f{
  let q=mix(a,b,f);
  let h=select(f,clamp(f*max(1.,b.w/.62),0.,1.),k==0u);
  return vec4f(q.xy,mix(a.z,b.z,h),q.w);
}
fn MWSample(l:MWLeg)->vec4f{
  let k=min(l.count-1u,u32(l.progress));
  return MWMix(MWPoint(l,k),MWPoint(l,k+1u),k,l.progress-f32(k));
}
fn MWForward(a:f32)->vec3f{return vec3f(sin(a),0,cos(a));}
fn MWRight(a:f32)->vec3f{return vec3f(cos(a),0,-sin(a));}
fn MWRoot(i:u32,t:f32)->MWBody{
  let l=MWAt(i,t);let q=MWSample(l);let look=MWPeople[i].look;
  let lengthM=MWPoint(l,l.count).w;
  let phase=q.w/max(1e-8,lengthM)*max(1.,floor(.5+lengthM/look.w))
    +select(0.,.5,MWPoint(l,1u).z<MWPoint(l,0u).z-.01);
  return MWBody(vec3f(q.x,0,q.y),MWForward(q.z),MWRight(q.z),look.x,phase,min(1.,lengthM));
}
fn MWAnchor(l:MWLeg,d:f32,offset:f32)->vec4f{
  var lo=0u;var hi=l.count;
  while(hi-lo>1u){
    let mid=(lo+hi)/2u;
    if(MWPoint(l,mid).w<d){lo=mid;}else{hi=mid;}
  }
  let a=MWPoint(l,lo);let b=MWPoint(l,hi);
  let q=MWMix(a,b,lo,clamp((d-a.w)/max(1e-8,b.w-a.w),0.,1.));
  return vec4f(vec3f(q.x,0,q.y)+offset*MWRight(q.z),q.z);
}
fn MWFoot(i:u32,t:f32,side:f32)->MWShoe{
  let l=MWAt(i,t);let look=MWPeople[i].look;
  let lengthM=MWPoint(l,l.count).w;
  let steps=max(1.,floor(.5+lengthM/look.w));
  let phase=select(.5,0.,(side<0.)!=(MWPoint(l,1u).z<MWPoint(l,0u).z-.01));
  let cycle=MWSample(l).w/max(1e-8,lengthM)*steps;
  let a=floor(cycle-phase)+phase;
  let offset=side*.059*look.x;
  let start=MWAnchor(l,lengthM*clamp(a/steps,0.,1.),offset);
  let end=MWAnchor(l,lengthM*clamp((a+1.)/steps,0.,1.),offset);
  let u=smoothstep(max(0.,a+.25),min(steps,a+.75),cycle);
  let q=mix(start,end,u);
  return MWShoe(q.xyz+vec3f(0,.34*look.x*min(1.,lengthM/.25)*u*(1.-u),0),MWForward(q.w));
}
fn MWUp(b:MWBody)->vec3f{
  return vec3f(0,1.+.009*b.power*sin(TAU*b.phase)*sin(TAU*b.phase),0);
}
fn MWCoat(u:f32,v:f32,i:u32,t:f32)->vec3f{
  let b=MWRoot(i,t);
  let a=TAU*fract(u);
  let width=.094+.035*v-.014*sin(PI*v);
  let cap=select(1.,0.,v>.99);
  return b.p+b.h*((MWUp(b)-vec3f(0,.55-.392*v,0))+
    cap*(b.r*cos(a)*width+b.f*sin(a)*.076));
}
fn MWHead(u:f32,v:f32,i:u32,t:f32)->vec3f{
  let b=MWRoot(i,t);
  return swBall(fract(u),v,b.p+b.h*(MWUp(b)-vec3f(0,.091,0)),b.h*vec3f(.057,.078,.061));
}
fn MWHat(u:f32,v:f32,i:u32,t:f32)->vec3f{
  let b=MWRoot(i,t);
  let w=select(.074,.098,v<.24)*select(1.,0.,v>.99);
  return b.p+b.h*(MWUp(b)+vec3f(0,-.058+.095*v,0)+vec3f(cos(TAU*fract(u)),0,sin(TAU*fract(u)))*w);
}
fn MWLimb(u:f32,v:f32,j:u32,t:f32,arm:bool)->vec3f{
  let i=j/2u;let s=select(-1.,1.,j%2u==1u);
  let b=MWRoot(i,t);let up=MWUp(b);
  var a:vec3f;var k:vec3f;var c:vec3f;
  if(arm){
    a=b.p+b.h*(up-vec3f(0,.209,0)+b.r*s*.117);
    let swing=-.104*b.power*sin(TAU*b.phase)*s;
    k=a+b.h*(b.f*(swing-.038)-vec3f(0,.161,0)+b.r*s*.013);
    c=k+b.h*(b.f*(.061+swing*.8)-vec3f(0,.14,0));
  }else{
    a=b.p+b.h*(up-vec3f(0,.508,0)+b.r*s*.055);
    c=MWFoot(i,t,s).p+vec3f(0,.05*b.h,0);
    let d=c-a;let axis=swSafe(d);
    let bend=swSafe(b.f-axis*dot(axis,b.f));
    k=.5*(a+c)+bend*sqrt(max(.0001,.055*b.h*b.h-.25*dot(d,d)));
  }
  let f=clamp(v*1.5-.25,0.,1.);
  let p=mix(mix(a,k,min(1.,2.*f)),c,max(0.,2.*f-1.));
  let width=select(.049-.017*v,.034-.008*v,arm);
  let axis=swSafe(c-a);
  return p+b.h*width*(swRing(fract(u),axis)*select(1.,0.,v<.01||v>.99)+axis*(v-f)*.65);
}
fn MWBoot(u:f32,v:f32,j:u32,t:f32)->vec3f{
  let i=j/2u;let s=select(-1.,1.,j%2u==1u);
  let shoe=MWFoot(i,t,s);let h=MWPeople[i].look.x;
  let side=vec3f(shoe.f.z,0,-shoe.f.x);
  let q=select(swBall(fract(u),v,vec3f(0),vec3f(.032,.030,.074)),vec3f(0,.030,0),v==1.);
  return shoe.p+h*(side*q.x+vec3f(0,.030+q.y,0)+shoe.f*(q.z+.021));
}`.replaceAll("MW",name);
  const coat=options.coat??`select(mix(vec3f(.025,.15,.22),vec3f(.02,.36,.34),${name}People[i].look.z),vec3f(.92,.125,.016),i==${leadId}u)`;
  const patches:SurfacePart["patches"]={};
  const part=(suffix:string,cells:[number,number],copies:number,color:string,extra="")=>{
    const paired=copies===2*n;
    const id=paired?("("+name+"Id(i/2u)*2u+i%2u)"):name+"Id(i)";
    const index=omitted.length?id:"i";
    patches[name+suffix]={copies:paired?2*visible:visible,cells,wrapU:true,
      color:color.startsWith("#")?color:color.replace(/\bi\b/g,index),
      position:name+(extra?"Limb":suffix)+"(u,v,"+index+",t"+extra+")"};
  };
  part("Coat",[8,6],n,coat);
  part("Head",[6,5],n,`mix(vec3f(.16,.056,.025),vec3f(.88,.57,.32),${name}People[i].look.y)`);
  part("Hat",[8,5],n,options.hat??`select(vec3f(.9,.74,.41),vec3f(.95,.12,.016),i==${leadId}u)`);
  part("Leg",[5,6],2*n,options.trousers??"#19263b",",false");
  part("Arm",[5,6],2*n,coat.startsWith("#")?coat:coat.replace(/\bi\b/g,"(i/2u)"),",true");
  part("Boot",[5,4],2*n,"#251d24");
  return {code,patches,copy,bindings:()=>({[name+"People"]:makeBuffer(n,{data:people}),[name+"Route"]:makeBuffer(data.length,{data})})};
}
