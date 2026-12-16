/** Offline cloth in metres. U runs across the cut, V down it. Keep the
 * manufacturing shape (rest) separate from the optional moving pose guide.
 * CPU-only until clothPart is bound, so long shots can bake in Node. */
import type {buffer} from "scenewright";
import type {SurfacePart,Patch} from "scenewright/surfaces";

// One independent projector per bake. Ordinary JS hosts run the same
// constraints below. Keep user callbacks in JS, including arbitrary fields.
declare const __sw:{clothProjector?:(config:string)=>(input:number[])=>number[]};

type Vec=readonly number[];
type V3=[number,number,number];
type Tri=[number,number,number];
type Grid=[number,number];
type Anchor=(u:number,v:number,t:number)=>Vec|null;
export interface ClothBody {
  /** Sphere at a or capsule from a to b, in world space. */
  a:Vec;
  b?:Vec;
  radius:number;
  name?:string;
}
export interface ClothWater {
  /** Height at each fabric vertex, or flat water level. */
  level:number|((x:number,z:number,t:number)=>number);
  current?:Vec|((p:Vec,t:number)=>Vec);
  /** Underwater velocity decay per second relative to the current. */
  drag?:number;
  /** Fraction of dry weight supported at full immersion. */
  buoyancy?:number;
  /** Added mass fraction when saturated. */
  weight?:number;
  /** Wetting and drying time constants, seconds. */
  soak?:number;
  dry?:number;
}
export interface ClothContact {
  /** Maximum fractional change of a warp or weft edge. Default .08. */
  strain?:number;
  /** Maximum shortfall from the skin offset, metres. Default one quarter skin. */
  tolerance?:number;
  /** Number of recursive time halvings available per input step. Default 3. */
  splits?:number;
  /** Number of extra stretch/contact projection batches. Default 2. */
  polish?:number;
  /** Test linear substep sweeps by default. Set false for a faster pose-only preview. */
  sweep?:boolean;
  /** Stop on unresolved physics. Set false to inspect the failure report. */
  strict?:boolean;
}
export interface ClothDiagnostics {
  ok:boolean;
  accepted:number;
  retries:number;
  corrections:number;
  sweeps:number;
  /** Fine edge and face probes after broad-phase culling. */
  probes:number;
  /** Peak fractional shortening between endpoints on accepted linear sweeps. */
  compression:number;
  failed:number;
  detail:string;
}
export interface ClothOptions {
  fps:number;
  duration:number;
  /** Grid cells, e.g. [16,24]. Wrapped patterns share the U seam. */
  cells:Grid;
  wrap?:boolean;
  /** Unstrained world-space pattern. Also used to initialize unless initial is supplied. */
  rest:(u:number,v:number)=>Vec;
  initial?:(u:number,v:number)=>Vec;
  /** Hard grips. Return null for free vertices, including on release. */
  pin?:Anchor;
  /** Art direction target, followed by dynamic and contact correction.
   * Hz sets the strength of the damped spring. Return null for free areas. */
  guide?:{at:Anchor;hz:number};
  /** Use stable order for moving body capsules. */
  bodies?:(t:number)=>readonly ClothBody[];
  floor?:number;
  gravity?:Vec;
  /** Wind velocity in m/s. Pressure acts along the local normal. */
  wind?:Vec|((p:Vec,t:number)=>Vec);
  water?:ClothWater;
  /** Contact offset per side, metres. */
  skin?:number;
  /** Self-contact on nonincident triangle pairs. Defaults to true. */
  self?:boolean;
  /** Fraction of tangential velocity lost per body contact. */
  friction?:number;
  /** Air drag per second. */
  damping?:number;
  /** Bending strength, 0 to 1. */
  bend?:number;
  /** At least 60 Hz by default. Use smaller time steps for fast hands. */
  substeps?:number;
  iterations?:number;
  /** Pre-roll seconds at frozen controls. */
  settle?:number;
  /** Keep the portable JS path for comparisons. Native acceleration is
   * automatic inside sw and does not alter resolution or collision settings. */
  solver?:"auto"|"portable";
  /** Opt in to local correction and rollback on risky steps. */
  contact?:boolean|ClothContact;
}
export interface ClothReport {
  time:number;
  /** Maximum absolute length change divided by rest length on warp and weft. */
  strain:number;
  /** Peak edge witness on the worst report, including integration substeps. */
  strainAt?:{time:number;a:Grid;b:Grid;rest:number;length:number};
  /** Largest remaining shortfall from skin offsets, metres. */
  body:number;
  self:number;
  wet:number;
  immersed:number;
  detail:string;
}
export interface ClothBake {
  refinement?:ClothRefinement;
  /** Rest cut in the same row-major layout as each simulated frame. */
  cut?:V3[];
  /** Solver contact offset per surface, in metres. */
  skin?:number;
  cells:Grid;
  wrap:boolean;
  fps:number;
  frames:V3[][];
  wet:number[][];
  reports:ClothReport[];
  worst:ClothReport;
  diagnostics?:ClothDiagnostics;
}

const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const delta=(a:Vec,b:Vec):V3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mix=(a:Vec,b:Vec,t:number):V3=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vec,b:Vec):V3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=(p:Vec)=>Math.sqrt(dot(p,p));
const copy=(p:Vec):V3=>[p[0],p[1],p[2]];
function xyz(p:Vec):V3{
  if(p?.length!==3||!p.every(Number.isFinite))throw Error("Expected finite XYZ in cloth");
  return copy(p);
}
function positive(x:number,label:string){
  if(!(x>0&&Number.isFinite(x)))throw Error("Expected positive "+label);
  return x;
}
function count(n:number){
  if(!(Number.isSafeInteger(n)&&n>0))throw Error("Expected a positive integer grid or solver count");
  return n;
}
function grid(cells:Grid,wrap:boolean){
  const [x,y]=cells,w=x+(wrap?0:1);
  count(x);count(y);
  if(wrap&&x<5)throw Error("Use at least five columns around a closed garment");
  const index=(i:number,j:number)=>j*w+(i%w);
  const uv=Array.from({length:w*(y+1)},(_,k)=>[(k%w)/x,Math.floor(k/w)/y] as Grid);
  const faces:Tri[]=[];
  for(let j=0;j<y;j++)for(let i=0;i<x;i++){
    const a=index(i,j),b=index(i+1,j),c=index(i,j+1),d=index(i+1,j+1);
    faces.push([a,b,d],[a,d,c]);
  }
  return {x,y,w,index,uv,faces};
}

/** Material anchor on an actual moving triangle. Use weights in the same
 * vertex order as the visible mesh. This is independent of vertex normals. */
export function seamPoint(positions:readonly Vec[],face:readonly number[],weights:Vec):V3{
  if(face.length!==3||weights.length!==3||!weights.every(w=>Number.isFinite(w)&&w>=0)
    ||Math.abs(weights[0]+weights[1]+weights[2]-1)>1e-7)throw Error("Use a triangle and three nonnegative barycentric weights summing to one");
  const [a,b,c]=face.map(i=>xyz(positions[i]));
  return [0,1,2].map(k=>a[k]*weights[0]+b[k]*weights[1]+c[k]*weights[2]) as V3;
}

// Minimum segment/triangle distance. Vertex against face interior, edge
// against edge, and explicit piercing. The solver uses the closest-point
// weights as the gradient of the constraint with respect to each vertex.
function closest(a:Vec,b:Vec,c:Vec,d:Vec,e:Vec){
  const tri=[c,d,e];
  const u=delta(d,c),v=delta(e,c),axis=delta(b,a),ab=dot(axis,axis);
  const n=cross(u,v),nn=dot(n,n);
  let best=Infinity,s=0,l=0,m=0;
  function record(r:number,h:number,i:number,j:number){
    if(r<best){best=r;s=h;l=i;m=j;}
  }
  const da=dot(n,delta(a,c)),db=dot(n,delta(b,c));
  function interior(p:Vec,h:number,height:number){
    const w=delta(p,c),i=dot(n,cross(w,v))/nn,j=dot(n,cross(u,w))/nn;
    if(i>=0&&j>=0&&i+j<=1)record(height*height/nn,h,i,j);
  }
  if(nn>1e-26){
    interior(a,0,da);
    if(ab)interior(b,1,db);
    if(da*db<0){
      const h=da/(da-db);interior(mix(a,b,h),h,0);
    }
  }
  for(let k=0;k<3;k++){
    const start=tri[k],edge=delta(tri[(k+1)%3],start),w=delta(a,start);
    const B=dot(axis,edge),C=dot(edge,edge),D=dot(axis,w),E=dot(edge,w),det=ab*C-B*B;
    let h=det>1e-14*ab*C?clamp((B*E-C*D)/det):0;
    const t=C?clamp((B*h+E)/C):0;
    h=ab?clamp((B*t-D)/ab):0;
    const x=w[0]+h*axis[0]-t*edge[0],y=w[1]+h*axis[1]-t*edge[1],z=w[2]+h*axis[2]-t*edge[2];
    record(x*x+y*y+z*z,h,k===0?t:k===1?1-t:0,k===1?t:k===2?1-t:0);
  }
  return {distance:Math.sqrt(best),s,l,m};
}

type Edge={a:number;b:number;length:number;stiffness:number};
type Box={id:number;lo:V3;hi:V3};
function box(id:number):Box{return {id,lo:[0,0,0],hi:[0,0,0]};}
function bounds(box:Box,a:Vec,b:Vec,c:Vec,margin:number){
  for(let k=0;k<3;k++){
    box.lo[k]=Math.min(a[k],b[k],c[k])-margin;
    box.hi[k]=Math.max(a[k],b[k],c[k])+margin;
  }
}
function overlap(a:Box,b:Box){
  return a.lo[0]<=b.hi[0]&&a.hi[0]>=b.lo[0]&&a.lo[1]<=b.hi[1]&&a.hi[1]>=b.lo[1]&&a.lo[2]<=b.hi[2]&&a.hi[2]>=b.lo[2];
}

export interface ClothSweep {
  safe:boolean;
  probes:number;
  /** Fraction of the interval at the first detected or unresolved conflict. */
  at?:number;
  confirmed?:boolean;
  detail:string;
}
type MovingEdge={a:Vec;b:Vec;c:Vec;d:Vec;r:number;s:number};
type MovingFace={a:Vec;b:Vec;c:Vec;d:Vec;e:Vec;f:Vec};
// Any fixed separating direction over both ends of a linear interval
// certifies the entire interval by convexity. Derive a good candidate
// from the segment/triangle closest pair at the midpoint. Subdivide on
// failure, and keep unresolved cases distinct from measured penetration.
function sweepFaces(start:readonly Vec[],end:readonly Vec[],faces:readonly (readonly number[])[],
  before:readonly ClothBody[],after:readonly ClothBody[],self:boolean,pad:number):ClothSweep{
  const out:ClothSweep={safe:true,probes:0,detail:""};
  const test=(edge:MovingEdge,face:MovingFace,label:string,lo=0,hi=1,depth=0):boolean=>{
    const t=(lo+hi)*.5,r=edge.r*(1-t)+edge.s*t+pad;
    const a=mix(edge.a,edge.c,t),b=mix(edge.b,edge.d,t);
    const c=mix(face.a,face.d,t),d=mix(face.b,face.e,t),e=mix(face.c,face.f,t);
    const {distance,s,l,m}=closest(a,b,c,d,e);
    out.probes++;
    if(distance>r){
      const n=delta(mix(a,b,s),[c[0]*(1-l-m)+d[0]*l+e[0]*m,
        c[1]*(1-l-m)+d[1]*l+e[1]*m,c[2]*(1-l-m)+d[2]*l+e[2]*m]);
      const length=norm(n);
      const clear=(q:number)=>{
        const along=(x:Vec,y:Vec)=>dot(n,x)*(1-q)+dot(n,y)*q;
        const lowest=Math.min(along(edge.a,edge.c),along(edge.b,edge.d));
        const highest=Math.max(along(face.a,face.d),along(face.b,face.e),along(face.c,face.f));
        return lowest-highest>length*(edge.r*(1-q)+edge.s*q+pad);
      };
      if(clear(lo)&&clear(hi))return true;
      if(depth<12)return test(edge,face,label,lo,t,depth+1)&&test(edge,face,label,t,hi,depth+1);
    }
    out.safe=false;out.at=t;out.confirmed=distance<=r;
    out.detail=label+(out.confirmed?" crossed margin":" unresolved within interval")+" near fraction "+t;
    return false;
  };
  const obstacles=before.map((g,i)=>{
    const q=after[i],a=g.a,b=g.b??a,c=q.a,d=q.b??c;
    const region=box(i),r=Math.max(q.radius,g.radius)+pad;
    for(let j=0;j<3;j++){
      region.lo[j]=Math.min(a[j],b[j],c[j],d[j])-r;
      region.hi[j]=Math.max(a[j],b[j],c[j],d[j])+r;
    }
    return {region,edge:{a,b,c,d,r:g.radius,s:q.radius},name:g.name??"body "+i};
  });
  const boxes=faces.map(([i,j,k],id)=>{
    const b=box(id);
    bounds(b,start[i],start[j],start[k],pad);
    for(let a=0;a<3;a++){
      b.lo[a]=Math.min(b.lo[a],Math.min(end[i][a],end[j][a],end[k][a])-pad);
      b.hi[a]=Math.max(b.hi[a],Math.max(end[i][a],end[j][a],end[k][a])+pad);
    }
    return b;
  });
  function moving(id:number):MovingFace{
    const [a,b,c]=faces[id];
    return {a:start[a],b:start[b],c:start[c],d:end[a],e:end[b],f:end[c]};
  }
  if(obstacles.length)for(const b of boxes)for(const g of obstacles){
    if(overlap(b,g.region)&&!test(g.edge,moving(b.id),"face "+b.id+" vs "+g.name))return out;
  }
  if(!self)return out;
  boxes.sort((a,b)=>a.lo[1]-b.lo[1]);
  function edges(one:number,two:number){
    const f=faces[one],tri=moving(two);
    for(let k=0;k<3;k++){
      const i=f[k],j=f[(k+1)%3];
      if(!test({a:start[i],b:start[j],c:end[i],d:end[j],r:0,s:0},tri,"edge "+i+"-"+j+" vs face "+two))return false;
    }
    return true;
  }
  // A common separating plane at both times proves the convex triangle
  // hulls cannot meet. Test the centroid direction, then in-plane edge
  // normals, which separate nearly coplanar patches in a regular weave.
  function apart(A:readonly number[],B:readonly number[]){
    const a=start[A[0]],b=start[A[1]],c=start[A[2]],d=start[B[0]],e=start[B[1]],f=start[B[2]];
    const x=d[0]+e[0]+f[0]-a[0]-b[0]-c[0],y=d[1]+e[1]+f[1]-a[1]-b[1]-c[1],z=d[2]+e[2]+f[2]-a[2]-b[2]-c[2];
    function clear(p:number,q:number,r:number){
      const h=(v:Vec)=>p*v[0]+q*v[1]+r*v[2];
      const s=Math.min(h(d),h(e),h(f))-Math.max(h(a),h(b),h(c));
      if(s<=0)return false;
      const u=Math.min(h(end[B[0]]),h(end[B[1]]),h(end[B[2]]))-Math.max(h(end[A[0]]),h(end[A[1]]),h(end[A[2]]));
      const low=Math.min(s,u);
      return low>0&&low*low>pad*pad*(p*p+q*q+r*r);
    }
    if(clear(x,y,z))return true;
    function direction(axis:V3){
      const s=axis[0]*x+axis[1]*y+axis[2]*z>0?1:-1;
      return clear(s*axis[0],s*axis[1],s*axis[2]);
    }
    function slab(a:Vec,b:Vec,c:Vec){
      const u=delta(b,a),v=delta(c,a),n=cross(u,v);
      return direction(n)||direction(cross(u,n))||direction(cross(v,n))||direction(cross(delta(c,b),n));
    }
    return slab(a,b,c)||slab(d,e,f);
  }
  for(let i=0;i<boxes.length;i++){
    const a=boxes[i],A=faces[a.id];
    for(let j=i+1;j<boxes.length;j++){
      const b=boxes[j];
      if(b.lo[1]>a.hi[1])break;
      if(!overlap(a,b))continue;
      const B=faces[b.id];
      if(A.includes(B[0])||A.includes(B[1])||A.includes(B[2])||apart(A,B))continue;
      if(!edges(a.id,b.id)||!edges(b.id,a.id))return out;
    }
  }
  return out;
}
/** Check a linear sweep of material triangles for disjoint face crossings
 * and capsule penetration. Faces sharing a vertex are intentionally omitted.
 * The optional gap is a surface margin in metres, independent of solver skin. */
export function clothSweep(from:readonly Vec[],to:readonly Vec[],triangles:readonly (readonly number[])[],
  options:{bodies?:readonly [readonly ClothBody[],readonly ClothBody[]];self?:boolean;gap?:number}={}):ClothSweep{
  const {bodies:[a,b]=[[],[]],self=true,gap=0}=options;
  if(from.length!==to.length||a.length!==b.length||!triangles.length||!(gap>=0&&Number.isFinite(gap)))
    throw Error("Supply matching cloth vertices and colliders and a finite nonnegative margin");
  for(const tri of triangles)if(tri.length!==3||!tri.every(k=>Number.isInteger(k)&&k>=0&&k<from.length)||new Set(tri).size!==3)
    throw Error("Expected three distinct valid vertex indices per face");
  for(const g of [...a,...b]){xyz(g.a);xyz(g.b??g.a);positive(g.radius,"body radius");}
  return sweepFaces(from.map(xyz),to.map(xyz),triangles,a,b,self,gap+1e-10);
}

/** Simulate an open panel or closed tube. Bake once per shot. The pin
 * callback wins over all other constraints. Check .worst after baking,
 * especially for impossible placements or feet passing through the cloth. */
export function cloth(options:ClothOptions){
  const {cells,fps,duration,rest,initial=rest,wrap=false,guide,pin,bodies=()=>[],floor,wind,water,
    damping=1.8,friction=.22,skin=.005,bend=.12,self=true,substeps=Math.max(1,Math.ceil(60/fps)),iterations=7,settle=0}=options;
  positive(fps,"fps");positive(duration,"duration");count(iterations);count(substeps);positive(skin,"skin");
  const {x,y,w,index,uv,faces}=grid(cells,wrap),N=uv.length;
  const gravity=xyz(options.gravity??[0,-9.81,0]),dt=1/(fps*substeps);
  const {weight=.8,drag=14,buoyancy=.85,soak=.13,dry=6}=water??{};
  if(![weight,drag,buoyancy,damping,friction,bend,settle,guide?.hz??0].every(v=>Number.isFinite(v)&&v>=0)
    ||!Number.isFinite(floor??0)||bend>1||friction>1)throw Error("Use finite cloth settings, bend and friction in [0,1]");
  positive(soak,"soak time");positive(dry,"drying time");
  const frames:V3[][]=[],wet:number[][]=[],reports:ClothReport[]=[];
  const points=uv.map(([u,v])=>xyz(rest(u,v))),p=uv.map(([u,v])=>xyz(initial(u,v)));
  const velocity=uv.map(():V3=>[0,0,0]),mass=new Float64Array(N),saturation=new Float64Array(N);
  const touching=new Int32Array(N),fraction=new Float64Array(N);
  const normals=uv.map(():V3=>[0,0,0]);
  const warp:Edge[]=[],bias:Edge[]=[],flex:Edge[]=[];
  function edge(a:number,b:number,target:Edge[],stiffness:number){
    const length=positive(norm(delta(points[a],points[b])),"rest distance between "+a+" and "+b);
    target.push({a,b,length,stiffness});
  }
  for(let j=0;j<=y;j++)for(let i=0;i<w;i++){
    const k=index(i,j);
    if(i<x)edge(k,index(i+1,j),warp,1);
    if(j<y)edge(k,index(i,j+1),warp,1);
    if(i<x&&j<y){
      edge(k,index(i+1,j+1),bias,.52);
      edge(index(i+1,j),index(i,j+1),bias,.52);
    }
    if(bend&&(wrap||i+2<=x))edge(k,index(i+2,j),flex,bend);
    if(bend&&j+2<=y)edge(k,index(i,j+2),flex,bend);
  }
  if(self&&warp.some(e=>e.length<2*skin))throw Error("Cloth skin too large for the shortest edge. Reduce skin below half a grid spacing");
  function relax(edges:Edge[],reverse:boolean){
    for(let k=0;k<edges.length;k++){
      const {a,b,length,stiffness}=edges[reverse?edges.length-1-k:k],sum=mass[a]+mass[b];
      if(!sum)continue;
      const A=p[a],B=p[b],dx=B[0]-A[0],dy=B[1]-A[1],dz=B[2]-A[2];
      const d=Math.sqrt(dx*dx+dy*dy+dz*dz);
      if(d<1e-12)continue;
      const q=stiffness*(1-length/d)/sum,sa=q*mass[a],sb=q*mass[b];
      A[0]+=dx*sa;A[1]+=dy*sa;A[2]+=dz*sa;
      B[0]-=dx*sb;B[1]-=dy*sb;B[2]-=dz*sb;
    }
  }

  // Direct Newton correction of each hanging column. The Jacobian has
  // two nonzero blocks per row, so the multiplier solve is tridiagonal.
  const strands=Array.from({length:w},(_,i)=>Array.from({length:y},(_,j)=>norm(delta(points[index(i,j)],points[index(i,j+1)]))));
  const axis=Array.from({length:y+1},():V3=>[0,0,0]);
  const diagonal=new Float64Array(y),off=new Float64Array(y),lambda=new Float64Array(y);
  function tension(){
    for(let i=0;i<w;i++){
      for(let j=0;j<y;j++){
        const id=j*w+i,a=p[id],b=p[id+w],v=axis[j];
        v[0]=b[0]-a[0];v[1]=b[1]-a[1];v[2]=b[2]-a[2];
        const d=Math.max(norm(v),1e-10);
        v[0]/=d;v[1]/=d;v[2]/=d;
        diagonal[j]=mass[id]+mass[id+w]+1e-5;
        lambda[j]=strands[i][j]-d;
        if(j){
          off[j]=-mass[id]*dot(v,axis[j-1]);
          const m=off[j]/diagonal[j-1];
          diagonal[j]-=m*off[j];lambda[j]-=m*lambda[j-1];
        }
      }
      for(let j=y-1;j>=0;j--)lambda[j]=(lambda[j]-(j+1<y?off[j+1]*lambda[j+1]:0))/diagonal[j];
      for(let j=0;j<=y;j++){
        const id=j*w+i,a=axis[j?j-1:0],b=axis[j],l=j?lambda[j-1]:0,r=j<y?lambda[j]:0;
        const x=l*a[0]-r*b[0],dy=l*a[1]-r*b[1],z=l*a[2]-r*b[2];
        const f=Math.min(mass[id],.2*strands[i][Math.min(j,y-1)]/Math.sqrt(x*x+dy*dy+z*z));
        p[id][0]+=x*f;p[id][1]+=dy*f;p[id][2]+=z*f;
      }
    }
  }

  const boxes=faces.map((_,i)=>box(i)),primary=boxes.slice(),secondary=options.contact?boxes.slice():primary;
  let order=primary;
  let previous=p.map(copy),previousBodies:readonly ClothBody[]=[],guards:readonly ClothBody[]=[],guardBoxes:Box[]=[];
  let bodyError=0,selfError=0,witness="";
  function hit(faceId:number,body:number,i:number,j:number,apply:boolean){
    const [a,b,c]=faces[faceId],guard=guards[body];
    const x=guard?guard.a:p[i],z=guard?(guard.b??x):p[j];
    const radius=guard?skin+guard.radius:2*skin;
    const {distance,s,l,m}=closest(x,z,p[a],p[b],p[c]);
    if(distance>=radius)return;
    const gap=radius-distance,weights=[1-l-m,l,m],ids=[a,b,c];
    const rel:V3=[0,0,0],before:V3=[0,0,0];
    const prior=previousBodies[body],from=prior?prior.a:previous[i],to=prior?(prior.b??from):previous[j];
    for(let k=0;k<3;k++){
      rel[k]=p[a][k]*weights[0]+p[b][k]*l+p[c][k]*m-(1-s)*x[k]-s*z[k];
      before[k]=previous[a][k]*weights[0]+previous[b][k]*l+previous[c][k]*m-(1-s)*from[k]-s*to[k];
    }
    if(gap>Math.max(bodyError,selfError))witness="face "+faceId+" against "+(guard?(guard.name??"body "+body):"edge "+i+"-"+j);
    if(guard)bodyError=Math.max(bodyError,gap);else selfError=Math.max(selfError,gap);
    if(!apply)return;
    if(!guard){ids.push(i,j);weights.push(s-1,-s);}
    let sum=0;
    for(let k=0;k<ids.length;k++)sum+=mass[ids[k]]*weights[k]*weights[k];
    if(sum<1e-10)return;
    // Keep the contact on the previous side through grazing events.
    let axis=distance<1e-9||dot(rel,before)<0?before:rel;
    if(norm(axis)<1e-10)axis=cross(delta(p[b],p[a]),delta(p[c],p[a]));
    const size=norm(axis);
    if(size<1e-12)return;
    const scale=Math.min((radius-dot(axis,rel)/size)/sum,radius*2)/size;
    for(let k=0;k<ids.length;k++){
      const id=ids[k],amount=mass[id]*scale*weights[k],q=p[id];
      q[0]+=amount*axis[0];q[1]+=amount*axis[1];q[2]+=amount*axis[2];
      if(guard&&weights[k]>.01){
        touching[id]=body+1;fraction[id]=s;
        normals[id][0]=axis[0]/size;normals[id][1]=axis[1]/size;normals[id][2]=axis[2]/size;
      }
    }
  }
  function contacts(apply:boolean,folds:boolean){
    bodyError=selfError=0;witness="";
    if(floor!==undefined)for(let i=0;i<N;i++){
      const d=floor+skin-p[i][1];
      if(d>bodyError){bodyError=d;witness="floor at vertex "+i;}
      if(d>0&&apply&&mass[i]){p[i][1]+=d;touching[i]=-1;normals[i]=[0,1,0];}
    }
    if(!folds&&!guards.length)return;
    for(let f=0;f<faces.length;f++){
      const [a,b,c]=faces[f],boundsF=boxes[f];
      bounds(boundsF,p[a],p[b],p[c],skin);
      for(let g=0;g<guardBoxes.length;g++)if(overlap(boundsF,guardBoxes[g]))hit(f,g,-1,-1,apply);
    }
    if(!folds)return;
    order.sort((a,b)=>a.lo[1]-b.lo[1]);
    for(let k=0;k<order.length;k++){
      const A=order[k],aa=faces[A.id];
      for(let t=k+1;t<order.length;t++){
        const B=order[t];
        if(B.lo[1]>A.hi[1])break;
        if(!overlap(A,B))continue;
        const bb=faces[B.id];
        if(aa.includes(bb[0])||aa.includes(bb[1])||aa.includes(bb[2]))continue;
        // Test a cheap separating axis through the two centroids first.
        // Adjacent folds often share bounding boxes but no actual material.
        const a=p[aa[0]],b=p[aa[1]],c=p[aa[2]],d=p[bb[0]],e=p[bb[1]],f=p[bb[2]];
        const dx=d[0]+e[0]+f[0]-a[0]-b[0]-c[0],dy=d[1]+e[1]+f[1]-a[1]-b[1]-c[1],dz=d[2]+e[2]+f[2]-a[2]-b[2]-c[2];
        const low=Math.min(dx*d[0]+dy*d[1]+dz*d[2],dx*e[0]+dy*e[1]+dz*e[2],dx*f[0]+dy*f[1]+dz*f[2]);
        const high=Math.max(dx*a[0]+dy*a[1]+dz*a[2],dx*b[0]+dy*b[1]+dz*b[2],dx*c[0]+dy*c[1]+dz*c[2]);
        if(low>high&&(low-high)**2>4*skin*skin*(dx*dx+dy*dy+dz*dz))continue;
        // Nonincident faces: both directions cover all vertex/face,
        // edge/edge and edge/face contacts, including strict piercings.
        for(let r=0;r<3;r++){
          hit(A.id,-1,bb[r],bb[(r+1)%3],apply);
          hit(B.id,-1,aa[r],aa[(r+1)%3],apply);
        }
      }
    }
  }

  const empty=():ClothReport=>({time:0,strain:0,body:0,self:0,wet:0,immersed:0,detail:""});
  const worst=empty();
  if(options.solver!==undefined&&!["auto","portable"].includes(options.solver))throw Error("Use solver auto or portable");
  const policy=options.contact===true?{}:options.contact||undefined;
  const diagnostics:ClothDiagnostics={ok:true,accepted:0,retries:0,corrections:0,sweeps:0,probes:0,compression:0,failed:0,detail:""};
  const {strain:limit=.08,tolerance=.25*skin,splits=3,polish=2,sweep=true,strict=true}=policy??{};
  if(!(Number.isSafeInteger(splits)&&splits>=0&&splits<=10&&Number.isSafeInteger(polish)&&polish>=0&&polish<=64&&
    limit>=0&&limit<1&&tolerance>=0&&tolerance<skin))
    throw Error("Use contact strain in [0,1), tolerance below skin, up to 10 splits and 64 polish batches");
  const shortest=warp.reduce((m,e)=>Math.min(m,e.length),Infinity);
  const project=options.solver!=="portable"&&typeof __sw!=="undefined"&&N<=1_000_000&&iterations<=1024?
    __sw.clothProjector?.(JSON.stringify({width:w,height:y,skin,floor,iterations,folds:self,faces,warp,bias,flex,strands})):undefined;
  // A contact polish drops soft bend and shear preferences temporarily.
  // The hard pins, rest lengths, masses and collision offsets stay intact.
  const finish=policy&&project&&polish?__sw.clothProjector?.(JSON.stringify({
    width:w,height:y,skin,floor,iterations,folds:self,faces,warp,bias:[],flex:[],strands})):undefined;
  const packed:number[]=project?new Array(N*7):[];
  function native(run:(a:number[])=>number[]){
    let j=0;
    for(let i=0;i<N;i++){
      const q=p[i],a=previous[i];
      packed[j++]=q[0];packed[j++]=q[1];packed[j++]=q[2];
      packed[j++]=a[0];packed[j++]=a[1];packed[j++]=a[2];packed[j++]=mass[i];
    }
    for(let i=0;i<guards.length;i++){
      const g=guards[i],prior=previousBodies[i];
      for(const v of [g.a,g.b??g.a,prior.a,prior.b??prior.a]){
        packed[j++]=v[0];packed[j++]=v[1];packed[j++]=v[2];
      }
      packed[j++]=g.radius;
    }
    const data=run(packed);
    const [body,fold,strain,edgeId,face,id,a,b]=data;
    bodyError=body;selfError=fold;
    witness=!(body||fold)?"":id===-2?"floor at vertex "+face:
      "face "+face+" against "+(id===-1?"edge "+a+"-"+b:guards[id].name??"body "+id);
    j=8;
    for(let i=0;i<N;i++){
      const q=p[i];q[0]=data[j++];q[1]=data[j++];q[2]=data[j++];
    }
    while(j<data.length){
      const i=data[j++],q=normals[i];
      touching[i]=data[j++];fraction[i]=data[j++];q[0]=data[j++];q[1]=data[j++];q[2]=data[j++];
    }
    return {strain,edgeId};
  }
  function step(t:number,first:boolean,dt:number,colliders=bodies(t),retry=false):ClothReport|undefined{
    const moisture=retry&&water?saturation.slice():undefined;
    const inverseMass=retry&&pin?mass.slice():undefined;
    previous=p.map(copy);
    previousBodies=guards;
    guards=colliders;
    if(first)previousBodies=guards;
    if(previousBodies.length!==guards.length)throw Error("Keep cloth bodies in stable order at "+t+" s");
    if(!project)guardBoxes=guards.map(({a,b=a,radius},i)=>{
      const q=box(i);bounds(q,xyz(a),xyz(b),b,positive(radius,"body radius"));return q;
    });
    else for(const g of guards){xyz(g.a);if(g.b)xyz(g.b);positive(g.radius,"body radius");}
    touching.fill(0);
    let immersed=0,wetTotal=0;
    for(let k=0;k<N;k++){
      const [u,v]=uv[k],lock=pin?.(u,v,t);
      const a=previous[k],vel=velocity[k];
      let depth=0;
      if(water){
        const height=typeof water.level==="number"?water.level:water.level(a[0],a[2],t);
        if(!Number.isFinite(height))throw Error("Invalid water level at "+t+" s");
        depth=clamp((height-a[1]+skin)/(2*skin));
        if(!first)saturation[k]+=(1-saturation[k])*(1-Math.exp(-dt*depth/soak));
        if(!first)saturation[k]*=Math.exp(-dt*(1-depth)/dry);
      }
      wetTotal+=saturation[k];immersed+=depth;
      const inverse=1/(1+weight*saturation[k]);
      mass[k]=lock?0:inverse;
      if(lock){p[k]=xyz(lock);continue;}
      if(first)continue;
      const medium=water?.current,flow=depth&&medium?xyz(typeof medium==="function"?medium(a,t):medium):undefined;
      const dragFactor=Math.exp(-dt*depth*drag*inverse),air=Math.exp(-damping*dt*inverse);
      let nx=0,ny=0,nz=0;
      if(wind){
        const i=k%w,j=Math.floor(k/w),left=i?i-1:wrap?w-1:0;
        const du=delta(previous[index(wrap?i+1:Math.min(x,i+1),j)],previous[index(left,j)]);
        const dv=delta(previous[index(i,Math.min(y,j+1))],previous[index(i,Math.max(0,j-1))]);
        const normal=cross(du,dv),airflow=xyz(typeof wind==="function"?wind(a,t):wind);
        const size=Math.max(1e-10,norm(normal)),speed=dot(delta(airflow,vel),normal)/size;
        const f=(1-depth)*inverse*Math.min(1/dt,1.5*Math.abs(speed))*speed/size;
        nx=f*normal[0];ny=f*normal[1];nz=f*normal[2];
      }
      const pull=guide?.at(u,v,t),goal=pull?xyz(pull):null;
      const spring=goal?2*Math.PI*guide!.hz*Math.sqrt(inverse):0;
      for(let j=0;j<3;j++){
        const acceleration=gravity[j]*(1-buoyancy*depth*inverse)+(j===0?nx:j===1?ny:nz);
        let speed=air*vel[j]+acceleration*dt;
        if(flow||depth)speed=dragFactor*speed+(1-dragFactor)*(flow?.[j]??0);
        if(goal)speed=(speed+dt*spring*spring*(goal[j]-a[j]))/(1+dt*spring*(1.1+dt*spring));
        p[k][j]=a[j]+dt*speed;
      }
    }
    let strain=0,edgeId=-1;
    function projectBatch(polishing:boolean){
      const run=polishing?finish:project;
      if(run){
        ({strain,edgeId}=native(run));return;
      }
      // Stable sort ties retain the history of the individual projector.
      // Match the two independent native workspaces on portable hosts.
      order=polishing?secondary:primary;
      strain=0;edgeId=-1;
      for(let pass=0;pass<iterations;pass++){
        const reverse=!!(pass%2);
        if(!polishing){relax(flex,reverse);relax(bias,reverse);}
        relax(warp,reverse);
        if(pass===0||pass===iterations-1)tension();
        contacts(true,self&&(pass%3===2||pass===iterations-1));
      }
      contacts(false,self);
      for(let i=0;i<warp.length;i++){
        const e=warp[i],error=Math.abs(norm(delta(p[e.a],p[e.b]))/e.length-1);
        if(!Number.isFinite(error))throw Error("Unstable cloth at "+t+" s. Check inputs and increase substeps");
        if(error>strain){strain=error;edgeId=i;}
      }
    }
    projectBatch(false);
    if(policy){
      for(let batch=0;batch<polish&&(strain>limit||bodyError>tolerance||selfError>tolerance);batch++){
        if(retry&&(strain>Math.max(3*limit,.25)||selfError>=skin))break;
        projectBatch(true);diagnostics.corrections++;
      }
      let problem="";
      if(bodyError>tolerance||selfError>tolerance)
        problem=witness+", contact shortfall "+Math.max(bodyError,selfError)+" m. Separate pins from solids and unfold the initial cut";
      else if(strain>limit){
        const e=warp[edgeId];
        problem="strain "+strain+" at UV ["+uv[e.a]+"] to ["+uv[e.b]+"]. "+
          (mass[e.a]+mass[e.b]===0?"Pinned neighbours are incompatible. Add fabric or move a grip":"Ease the pull, add fabric or increase substeps");
      }
      let compression=0;
      if(!problem&&sweep&&!first){
        // Edge lengths are convex under linear motion. Test the interior
        // minimum as well as the lengths at the two accepted poses.
        for(const e of warp){
          const a=delta(previous[e.a],previous[e.b]),b=delta(p[e.a],p[e.b]),v=delta(b,a);
          const u=-dot(a,v)/(dot(v,v)||1);
          if(u>0&&u<1){
            const value=1-norm(mix(a,b,u))/e.length;
            if(value>compression)compression=value;
            if(value>limit){
              problem="swept compression "+value+" at UV ["+uv[e.a]+"] to ["+uv[e.b]+"]. Increase substeps or soften rotations";
              break;
            }
          }
        }
      }
      if(!problem&&sweep&&!first){
        const check=sweepFaces(previous,p,faces,previousBodies,guards,self,1e-10);
        diagnostics.sweeps++;diagnostics.probes+=check.probes;
        if(!check.safe)problem=check.detail+". Slow this move or increase contact splits";
      }
      if(problem&&retry){
        // Velocity is committed only below. Restore all mutable physical
        // state, including saturation, before bisecting the rejected step.
        for(let i=0;i<N;i++)p[i]=previous[i];
        guards=previousBodies;
        if(moisture)saturation.set(moisture);
        if(inverseMass)mass.set(inverseMass);
        return undefined;
      }
      diagnostics.accepted++;
      diagnostics.compression=Math.max(diagnostics.compression,compression);
      if(problem){
        diagnostics.failed++;diagnostics.ok=false;
        if(!diagnostics.detail)diagnostics.detail="Cloth at "+t+" s: "+problem;
        if(strict)throw Error(diagnostics.detail);
      }
    }
    if(!first)for(let k=0;k<N;k++){
      const body=touching[k]-1,vel=velocity[k];
      for(let j=0;j<3;j++)vel[j]=(p[k][j]-previous[k][j])/dt;
      if(touching[k]&&mass[k]&&friction){
        const current=guards[body],old=previousBodies[body];
        const relative=copy(vel),axis=normals[k],s=fraction[k];
        if(current)for(let j=0;j<3;j++)
          relative[j]-=((1-s)*(current.a[j]-old.a[j])+s*((current.b??current.a)[j]-(old.b??old.a)[j]))/dt;
        const normal=dot(relative,axis);
        for(let j=0;j<3;j++)vel[j]-=friction*(relative[j]-normal*axis[j]);
      }
    }
    const report={time:t,strain,body:bodyError,self:selfError,wet:wetTotal/N,immersed:immersed/N,
      detail:"At "+t+" s, "+(witness||"no contact shortfall")+", peak strain "+strain+" at edge "+edgeId};
    if(Math.max(bodyError,selfError)>Math.max(worst.body,worst.self)
      ||(!worst.body&&!worst.self&&strain>worst.strain)){worst.time=t;worst.detail=report.detail;}
    if(strain>worst.strain){
      const edge=warp[edgeId];
      worst.strainAt={time:t,a:uv[edge.a],b:uv[edge.b],rest:edge.length,length:norm(delta(p[edge.a],p[edge.b]))};
    }
    for(const k of ["body","self","strain","wet","immersed"] as const)worst[k]=Math.max(worst[k],report[k]);
    return report;
  }
  // Resolve fast moving obstacles even when their frame endpoints are
  // both outside a face. Limit kinematic travel per integration step.
  function advance(start:number,t:number,depth=0):ClothReport {
    const next=bodies(t);
    if(next.length!==guards.length)throw Error("Keep cloth bodies in stable order at "+t+" s");
    for(let i=0;i<next.length;i++){
      const a=guards[i],b=next[i];
      const travel=Math.max(norm(delta(a.a,b.a)),norm(delta(a.b??a.a,b.b??b.a)))+Math.abs(a.radius-b.radius);
      if(travel>.45*positive(Math.min(a.radius,b.radius),"body radius")){
        if(depth>=8)throw Error("Body "+i+" jumps near "+t+" s. Use a continuous path or increase substeps");
        const mid=(start+t)/2;
        advance(start,mid,depth+1);
        return advance(mid,t,depth+1);
      }
    }
    const retry=!!policy&&depth<splits;
    let split=false;
    if(retry&&pin){
      const travel=.65*shortest;
      for(let i=0;i<N;i++)if(!mass[i]){
        const target=pin(uv[i][0],uv[i][1],t);
        if(target&&norm(delta(target,p[i]))>travel){split=true;break;}
      }
    }
    const attempt=split?undefined:step(t,false,t-start,next,retry);
    if(attempt)return attempt;
    diagnostics.retries++;
    const mid=(start+t)/2;
    advance(start,mid,depth+1);
    return advance(mid,t,depth+1);
  }
  let report=step(0,true,dt)!;
  for(let j=0;j<Math.ceil(settle/dt);j++)report=step(0,false,dt)!;
  for(let f=0;f<=Math.max(1,Math.ceil(duration*fps-1e-9));f++){
    if(f)for(let j=1;j<=substeps;j++){
      const start=(f-1+(j-1)/substeps)/fps;
      if(start<duration)report=advance(start,Math.min(duration,(f-1+j/substeps)/fps));
    }
    reports.push(report);frames.push(p.map(copy));wet.push(Array.from(saturation));
  }
  return clothPlayback({cells,wrap,fps,frames,wet,reports,worst,cut:points,skin,...(policy?{diagnostics}:{})});
}

/** Reload a JSON-serializable bake. Queries use the nearest saved frame
 * and the actual GPU diagonal, including the wrapped seam. */
export function clothPlayback(bake:ClothBake) {
  const {cells,wrap,fps,frames,wet,reports,worst}=bake;
  const {x,y,uv,faces,index}=grid(cells,wrap);
  if(!frames.length||frames.length!==wet.length||frames.length!==reports.length||
    frames.some((points,i)=>points.length!==uv.length||wet[i].length!==uv.length))
    throw Error("Mismatched cloth cache rows or topology");
  function frame(t:number){
    if(!(t>=0&&t*fps<=frames.length-1+1e-6))throw Error("Time outside cloth bake");
    const last=frames.length-1;
    if(last&&t>=(reports[last].time+reports[last-1].time)/2)return last;
    return Math.round(t*fps);
  }
  function sample(u:number,v:number){
    if(!(u>=0&&u<=1&&v>=0&&v<=1))throw Error("Cloth material coordinates must be in [0,1]");
    const i=Math.min(x-1,Math.floor(x*u)),j=Math.min(y-1,Math.floor(y*v)),s=x*u-i,r=y*v-j;
    return {ids:[index(i,j),s>=r?index(i+1,j):index(i,j+1),index(i+1,j+1)],
      weights:[1-Math.max(s,r),Math.abs(s-r),Math.min(s,r)]};
  }
  return {bake,worst,diagnostics:bake.diagnostics,refinement:bake.refinement,frame,report:(t:number)=>reports[frame(t)],
    point:(t:number,u:number,v:number)=>{
      const a=sample(u,v);
      return seamPoint(frames[frame(t)],a.ids,a.weights);
    },
    saturation:(t:number,u:number,v:number)=>{
      const a=sample(u,v),row=wet[frame(t)];
      return a.ids.reduce((sum,k,i)=>sum+a.weights[i]*row[k],0);
    },
    /** For modelPart when wet shading is not required. */
    sheet:{positions:frames[0],triangles:faces,uvs:uv,deform:{rate:fps,frames}}
  };
}

export interface ClothRefine {
  /** Linear subdivision count. 3 makes nine triangles per source triangle. */
  divisions?:number;
  /** Interpolatory cubic smoothing in [0,1]. */
  smooth?:number;
  /** Compression-driven fine folds. Zero disables them. Default .8. */
  wrinkles?:number;
  /** Maximum fractional expansion in ANY material direction, default .12. */
  stretch?:number;
  /** Maximum departure from the original piecewise linear skin, metres.
   * Default .7 times the contact offset. */
  maxOffset?:number;
  /** Preserve additional subcell UV positions, e.g. an accessory. */
  locks?:readonly (readonly [number,number])[];
  seed?:number;
}
export interface ClothRefinement {
  divisions:number;
  /** Peak fractional expansion of the original and subdivided triangles. */
  source:number;
  stretch:number;
  offset:number;
  /** Number of correction applications to individual faces. */
  limited:number;
}
type Metric={x:number;y:number;z:number;det:number};
function gram(a:Vec,b:Vec,c:Vec):Metric{
  const u=delta(b,a),v=delta(c,a),x=dot(u,u),y=dot(v,v),z=dot(u,v);
  return {x,y,z,det:x*y-z*z};
}
// Largest generalized eigenvalue of the deformed and rest Gram matrices.
// Its square root bounds stretch in every direction of this triangle.
function principal(s:Metric,a:Vec,b:Vec,c:Vec){
  const q=gram(a,b,c),tr=(s.x*q.y+s.y*q.x-2*s.z*q.z)/s.det;
  return Math.sqrt(Math.max(0,.5*(tr+Math.sqrt(Math.max(0,tr*tr-4*q.det/s.det)))));
}
type Stencil={a:number;b:number;c:number;l:number;m:number;n:number;fixed:boolean;h:number};
function interpolate3(p:readonly Vec[],s:Stencil):V3{
  const {a,b,c,l,m,n}=s,A=p[a],B=p[b],C=p[c];
  return [l*A[0]+m*B[0]+n*C[0],l*A[1]+m*B[1]+n*C[1],l*A[2]+m*B[2]+n*C[2]];
}
// Interpolating cubic through material points. Use one-sided tangents
// on open boundaries and periodic ones at the closing seam.
function cubic(u:number,count:number,wrap:boolean,point:(i:number)=>Vec):V3{
  const i=Math.min(count-1,Math.floor(u)),t=u-i;
  const a=point(i),b=point(wrap?(i+1)%count:i+1);
  const before=i?point(i-1):wrap?point(count-1):null;
  const after=wrap?point((i+2)%count):i+2<=count?point(i+2):null;
  const p:V3=[0,0,0];
  for(let j=0;j<3;j++){
    const delta=b[j]-a[j],s=before ? .5*(b[j]-before[j]):delta,e=after ? .5*(after[j]-a[j]):delta;
    p[j]=a[j]+t*(delta+(1-t)*((1-t)*(s-delta)-t*(e-delta)));
  }
  return p;
}
// Sparse pinched ridges with finite, tapered ends. Generate them once on
// the material chart. Stress drives their depth independently per pose.
function creases(x:number,y:number,n:number,wrap:boolean,seed:number){
  const w=n*x+(wrap?0:1);
  const out=Array.from({length:4},()=>new Float64Array(w*(y*n+1)));
  let state=seed|0;
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)|0;return state/4294967296+.5;};
  for(let k=0;k<4;k++)for(let j=-1;j<=y;j++)for(let i=wrap?0:-1;i<(wrap?x:x+1);i++){
    const u=i+random(),v=j+random(),angle=[0,Math.PI/2,Math.PI/4,-Math.PI/4][k]+(random()-.5)*.41;
    const length=1.1+random()*1.6,width=.33+.24*random(),curl=.29*(random()-.5);
    const height=(random()>.5?1:-1)*(.4+.6*random()),cs=Math.cos(angle),sn=Math.sin(angle);
    for(let b=Math.max(0,Math.floor((v-3)*n));b<=Math.min(y*n,(v+3)*n);b++)
      for(let a=Math.max(wrap?-3*n:0,Math.floor((u-3)*n));a<=Math.min(wrap?w+3*n:w-1,(u+3)*n);a++){
        const dx=a/n-u,dy=b/n-v,t=(cs*dy-sn*dx)/length;
        const r=(cs*dx+sn*dy+curl*t*t)/width,q=1-t*t-r*r;
        if(q>0)out[k][b*w+((a%w+w)%w)]+=height*q*q*q;
      }
  }
  return out;
}

/** Subdivide a solved cloth cache with fixed coarse vertices and bounded
 * additional detail. Original solver reports stay attached. Use .refinement
 * and check the resulting skin separately for new contacts. */
export function refineCloth(motion:ReturnType<typeof clothPlayback>,options:ClothRefine|number={}){
  const {cells,frames,wrap,cut,skin=.005,wet}=motion.bake;
  if(!cut||cut.length!==frames[0].length)throw Error("Rebake cloth with the original rest cut before refinement");
  if(motion.bake.refinement)throw Error("Refine the original simulation only once");
  const {divisions:n=3,smooth=.9,wrinkles=.8,stretch=.12,maxOffset=.7*skin,locks=[],seed=32}=
    typeof options==="number"?{divisions:options}:options;
  if(!(Number.isSafeInteger(n)&&n>=2&&n<=12&&Number.isInteger(seed)&&smooth>=0&&smooth<=1&&
    [stretch,maxOffset,wrinkles].every(v=>v>=0&&Number.isFinite(v))))
    throw Error("Use 2–12 cloth divisions, integer seed, smoothing in [0,1] and finite nonnegative limits");
  const coarse=grid(cells,wrap),{x,y,index}=coarse;
  const high:Grid=[x*n,y*n],W=x*n+(wrap?0:1),N=W*(y*n+1);
  if(N*frames.length>8388608)throw Error("Refined cloth exceeds 128 MiB. Use fewer divisions or shorter shots");
  const fine=grid(high,wrap),stats:ClothRefinement={divisions:n,source:0,stretch:0,offset:0,limited:0};
  const stencils:Stencil[]=Array.from({length:N},(_,k)=>{
    const i=k%W,j=Math.floor(k/W),a=Math.min(x-1,Math.floor(i/n)),b=Math.min(y-1,Math.floor(j/n));
    const s=i/n-a,r=j/n-b;
    return {a:index(a,b),b:s>=r?index(a+1,b):index(a,b+1),c:index(a+1,b+1),
      l:1-Math.max(s,r),m:Math.abs(s-r),n:Math.min(s,r),fixed:!j||i%n===0&&j%n===0,h:0};
  });
  for(const [u,v] of locks){
    if(!(u>=0&&u<=1&&v>=0&&v<=1))throw Error("Lock material coordinates in [0,1]");
    const i=Math.min(x*n-1,Math.floor(x*n*u)),j=Math.min(y*n-1,Math.floor(y*n*v));
    for(const f of [0,1])for(const k of fine.faces[2*(j*x*n+i)+f])stencils[k].fixed=true;
  }
  const rest=stencils.map(s=>interpolate3(cut,s));
  const metric=coarse.faces.map(([a,b,c],i)=>{
    const q=gram(cut[a],cut[b],cut[c]);
    if(!(q.det>q.x*q.y*1e-12))throw Error("Degenerate rest triangle "+i+". Spread the cut before refining");
    return q;
  });
  const refs=fine.faces.map(([a,b,c])=>gram(rest[a],rest[b],rest[c]));
  const pressure=new Float64Array(cut.length*4),history=pressure.slice(),count=pressure.slice();
  const seams:{a:number;b:number;k:number;length:number}[]=[];
  function edge(a:number,b:number,k:number){
    seams.push({a,b,k,length:positive(norm(delta(cut![a],cut![b])),"rest edge")});
    count[4*a+k]++;count[4*b+k]++;
  }
  for(let j=0;j<=y;j++)for(let i=0;i<coarse.w;i++){
    const a=index(i,j);
    if(i<x)edge(a,index(i+1,j),0);
    if(j<y)edge(a,index(i,j+1),1);
    if(i<x&&j<y){edge(a,index(i+1,j+1),2);edge(index(i+1,j),index(i,j+1),3);}
  }
  const ridges=wrinkles?creases(x,y,n,wrap,seed):[];
  const heights=cut.map((_,i)=>{
    const u=i%coarse.w,v=Math.floor(i/coarse.w);
    return Math.min(norm(delta(cut[i],cut[index(u<x?u+1:u-1,v)])),
      norm(delta(cut[i],cut[index(u,v<y?v+1:v-1)])));
  });
  stencils.forEach((s,k)=>{
    s.h=s.l*heights[s.a]+s.m*heights[s.b]+s.n*heights[s.c];
    for(const ridge of ridges){
      const coarseValue=(id:number)=>ridge[Math.floor(id/coarse.w)*n*W+id%coarse.w*n];
      if(!s.fixed)ridge[k]-=s.l*coarseValue(s.a)+s.m*coarseValue(s.b)+s.n*coarseValue(s.c);
    }
  });
  const dense:V3[][]=[],moisture:number[][]=[];
  frames.forEach((row,f)=>{
    const normals=cut.map((_,i)=>{
      const u=i%coarse.w,v=Math.floor(i/coarse.w);
      const a=index(u?u-1:wrap?x-1:0,v),b=index(Math.min(x,u+1),v);
      const d=index(u,Math.max(0,v-1)),e=index(u,Math.min(y,v+1));
      const q=cross(delta(row[b],row[a]),delta(row[e],row[d])),size=Math.max(1e-12,norm(q));
      return [q[0]/size,q[1]/size,q[2]/size];
    });
    coarse.faces.forEach(([a,b,c],i)=>{
      const value=principal(metric[i],row[a],row[b],row[c])-1;
      if(value>stretch+1e-7)throw Error("Cloth source triangle "+i+" at "+motion.bake.reports[f].time+
        " s expands by "+value+" before refinement. Improve the simulation or allow a larger stretch");
      stats.source=Math.max(stats.source,value);
    });
    pressure.fill(0);
    for(const e of seams){
      const q=Math.max(0,1-norm(delta(row[e.a],row[e.b]))/e.length);
      pressure[4*e.a+e.k]+=q;pressure[4*e.b+e.k]+=q;
    }
    for(let k=0;k<pressure.length;k++){
      const q=pressure[k]/(count[k]||1);
      history[k]=f ? .7*q+.3*history[k]:q;
      pressure[k]=Math.min(q,history[k]);
    }
    const horizontal=smooth?Array.from({length:y+1},(_,v)=>Array.from({length:W},(_,i)=>
      cubic(i/n,x,wrap,k=>row[index(k,v)]))):[];
    const base=stencils.map(s=>interpolate3(row,s));
    const p=stencils.map((s,k)=>{
      const a=base[k];
      if(s.fixed)return a;
      const d:V3=[0,0,0];
      if(smooth){
        const q=cubic(Math.floor(k/W)/n,y,false,j=>horizontal[j][k%W]);
        for(let j=0;j<3;j++)d[j]=smooth*(q[j]-a[j]);
      }
      let total=0,offset=0;
      for(let j=0;j<ridges.length;j++){
        const q=s.l*pressure[4*s.a+j]+s.m*pressure[4*s.b+j]+s.n*pressure[4*s.c+j];
        total+=q;offset+=q*ridges[j][k];
      }
      if(total>1e-9){
        const shift=.58*wrinkles*s.h*offset/Math.sqrt(total),normal=interpolate3(normals,s);
        for(let j=0;j<3;j++)d[j]+=shift*normal[j];
      }
      // Softly taper toward the displacement cap to avoid flattened
      // highlights and sharp shoulders where the cap first binds.
      const w=maxOffset/Math.sqrt(Math.max(1e-24,maxOffset*maxOffset+dot(d,d)));
      return [a[0]+w*d[0],a[1]+w*d[1],a[2]+w*d[2]] as V3;
    });
    // Reduce only displacements that violate a triangle's deformation
    // budget. At the original affine subdivision all triangles are valid.
    // On persistent violations lock the affected vertices to this baseline.
    // Each fallback fixes at least one new vertex, so the process terminates.
    const max=1+stretch+1e-7;
    let peak=0;
    for(let pass=0;;pass++){
      let changed=false;
      peak=0;
      for(let i=0;i<fine.faces.length;i++){
        const [a,b,c]=fine.faces[i],m=refs[i];
        const value=principal(m,p[a],p[b],p[c]);
        const u=cross(delta(base[b],base[a]),delta(base[c],base[a]));
        const normal=cross(delta(p[b],p[a]),delta(p[c],p[a]));
        if(value<=max&&dot(u,normal)>.08*dot(u,u)){
          peak=Math.max(peak,value-1);continue;
        }
        if(p[a]===base[a]&&p[b]===base[b]&&p[c]===base[c])
          throw Error("Cloth source degenerate or over budget at frame "+f+", face "+i);
        let low=0,high=1;
        if(pass<3)for(let j=0;j<6;j++){
          const k=(low+high)/2,A=mix(base[a],p[a],k),B=mix(base[b],p[b],k),C=mix(base[c],p[c],k);
          if(principal(m,A,B,C)<=max&&dot(u,cross(delta(B,A),delta(C,A)))>.08*dot(u,u))low=k;
          else high=k;
        }
        for(const j of [a,b,c])if(p[j]!==base[j])p[j]=low?mix(base[j],p[j],low*.97):base[j];
        stats.limited++;changed=true;
      }
      if(!changed)break;
    }
    stats.stretch=Math.max(stats.stretch,peak);
    for(let i=0;i<p.length;i++)stats.offset=Math.max(stats.offset,norm(delta(p[i],base[i])));
    dense.push(p);
    moisture.push(stencils.map(({a,b,c,l,m,n})=>wet[f][a]*l+wet[f][b]*m+wet[f][c]*n));
  });
  return clothPlayback({...motion.bake,cells:high,frames:dense,wet:moisture,cut:rest,refinement:stats});
}

export type ClothStyle=Pick<Patch,"color"|"bump"|"metal"|"scatter"|"emission"|"paintCode"|"paintSetup"|"anisotropy"|"anisotropyAngle"|"sheen"|"coat"|"fiber"> & {
  /** Subdivide the rendered cache. true means three divisions. */
  refine?:boolean|number|ClothRefine;
  /** Fraction of linear fabric colour lost at saturation, default .55. */
  darken?:number;
  /** Dry value, or a [dry, saturated] pair. */
  roughness?:number|string|[number,number];
  /** Override the saturated finish. Dry channels accept WGSL from finish.*(). */
  wet?:Pick<Patch,"roughness"|"sheen"|"coat">;
};
function paint(s:string){
  if(!s.startsWith("#"))return "("+s+")";
  if(!/^#[0-9a-f]{6}$/i.test(s))throw Error("Use a six digit hex cloth colour or a linear WGSL expression");
  return "vec3f("+[1,3,5].map(i=>{
    const x=parseInt(s.slice(i,i+2),16)/255;
    return (x<=.04045?x/12.92:((x+.055)/1.055)**2.4).toExponential(8);
  }).join(",")+")";
}

interface ClothReadback {
  /** During rehearsal compare all GPU positions (including both copies
   * of a wrapped seam) against the bake and the original material metric.
   * World transforms applied afterwards count towards drift. */
  readback(scene:{id:string;row:(name:string,u:number,v:number)=>number},
    gpu:{time:number;rows:(id:string,field:string,indices:number[])=>number[][]}):
    {stretch:number;face:number;drift:number;seam:number};
}

/** Build a surfaces() part from one cache with interleaved position and
 * wetness. Supply the buffer factory from scenewright. WGSL helpers
 * NAMEPoint(u,v,t) and NAMEWet(u,v,t) sample actual material triangles.
 * Use NAMEPoint to position a clasp or bead, including at subcell UVs. */
export function clothPart(name:string,motion:ReturnType<typeof clothPlayback>,makeBuffer:typeof buffer,style:ClothStyle):SurfacePart & ClothReadback & {motion:ReturnType<typeof clothPlayback>}{
  if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(name))throw Error("Use a WGSL identifier for the cloth name");
  const {refine,...appearance}=style;
  if(refine!==undefined&&refine!==false)motion=refineCloth(motion,refine===true?{}:refine);
  const {cells,wrap,fps,frames,wet,reports}=motion.bake;
  const last=frames.length-1;
  const finalMid=last?(reports[last].time+reports[last-1].time)/2:0;
  const {color,darken=.55,roughness=.6,sheen=.45,coat=0,fiber=1,wet:damp,...extras}=appearance;
  const [dry,saturated]=Array.isArray(roughness)?roughness:[roughness,.24];
  const [x,y]=cells,w=x+(wrap?0:1),N=w*(y+1),water=name+"Wet(u,v,t)";
  function f(x:number|string){
    if(typeof x==="string")return "("+x+")";
    if(!(x>=0&&x<=1))throw Error("Use cloth material values from zero to one");
    return x.toExponential(8);
  }
  const blend=(a:number|string,b:number|string)=>"mix("+f(a)+","+f(b)+","+water+")";
  const code=`
struct TXSample { value:vec4f }
var<storage,read> TXCache:array<TXSample>;
fn TXRow(i:u32,j:u32,t:f32)->vec4f{
  let frame=select(u32(max(t,0.)*${fps.toExponential(8)}+.5),${last}u,t>=${finalMid.toExponential(8)});
  return TXCache[frame*${N}u+j*${w}u+i%${w}u].value;
}
fn TXSampleAt(u:f32,v:f32,t:f32)->vec4f{
  let q=clamp(vec2f(u,v),vec2f(0),vec2f(1))*vec2f(${x},${y});
  let a=min(vec2u(q),vec2u(${x-1}u,${y-1}u));let r=q-vec2f(a);
  let b=a+select(vec2u(0,1),vec2u(1,0),r.x>=r.y);
  return (1.-max(r.x,r.y))*TXRow(a.x,a.y,t)+abs(r.x-r.y)*TXRow(b.x,b.y,t)+min(r.x,r.y)*TXRow(a.x+1u,a.y+1u,t);
}
fn TXPoint(u:f32,v:f32,t:f32)->vec3f{return TXSampleAt(u,v,t).xyz;}
fn TXWet(u:f32,v:f32,t:f32)->f32{return TXSampleAt(u,v,t).w;}
`.replaceAll("TX",name);
  const readback:ClothReadback["readback"]=(scene,gpu)=>{
    const cut=motion.bake.cut;
    if(!cut)throw Error("Rebake with the original cut to check drawn stretch");
    const frame=frames[motion.frame(gpu.time)],stride=x+1,n=stride*(y+1),p:number[][]=[];
    for(let start=0;start<n;start+=1024){
      const ids=Array.from({length:Math.min(1024,n-start)},(_,k)=>
        scene.row(name,(start+k)%stride/x,Math.floor((start+k)/stride)/y));
      p.push(...gpu.rows(scene.id,"p",ids));
    }
    const index=(i:number)=>Math.floor(i/stride)*w+i%stride%w;
    let stretch=0,face=-1,drift=0,seam=0;
    function measure(a:number,b:number,c:number,i:number){
      const ratio=principal(gram(cut![index(a)],cut![index(b)],cut![index(c)]),p[a],p[b],p[c]);
      if(!Number.isFinite(ratio))throw Error("Invalid drawn cloth or degenerate rest face "+i);
      if(ratio-1>stretch){stretch=ratio-1;face=i;}
    }
    for(let a=0;a<n;a++){
      const j=Math.floor(a/stride),i=a%stride;
      drift=Math.max(drift,norm(delta(p[a],frame[index(a)])));
      if(wrap&&i===x)seam=Math.max(seam,norm(delta(p[a],p[a-x])));
      if(i===x||j===y)continue;
      const b=a+1,c=a+stride,d=c+1,f=2*(j*x+i);
      measure(a,b,d,f);measure(a,d,c,f+1);
    }
    return {stretch,face,drift,seam};
  };
  return {motion,readback,code,patches:{[name]:{...extras,cells,wrapU:wrap,position:name+"Row(k%"+(x+1)+"u,k/"+(x+1)+"u,t).xyz",
    color:paint(color)+"*(1.-"+f(darken)+"*"+water+")",
    roughness:blend(dry,damp?.roughness??saturated),
    fiber:blend(fiber,".56*"+f(fiber)),
    sheen:blend(sheen,damp?.sheen??0),coat:blend(coat,damp?.coat??.21)}},
    bindings:()=>({[name+"Cache"]:makeBuffer(N*frames.length,{
      data:frames.flatMap((row,i)=>row.map((p,k)=>({value:[...p,wet[i][k]]})))
    })})};
}

/** Mark a closed ring of waist anchors, in order around a body. Each
 * column gets exactly one anchor. Use vertices or seamPoint on the actual
 * clothing support. The tube widens, pleats and trails under acceleration. */
export interface SkirtOptions extends Omit<ClothOptions,"wrap"|"rest"|"pin"|"initial"|"guide">{
  /** Top boundary at material u=k/cells[0], 0<=u<1. */
  waist:(u:number,t:number)=>Vec;
  /** Vertical drop at rest. */
  length:number;
  /** Extra radius at the hem. Defaults to 18% of the length. */
  flare?:number;
  /** Number of folds and amplitude at hem, metres. */
  pleats?:[number,number];
  /** Artist guide frequency in Hz. Set 0 for free draping below the waist. */
  follow?:number;
  /** Optional hand grips below the waistband. */
  grip?:Anchor;
}
export function skirt({waist,length,flare=.18*length,pleats=[0,0],follow=1.25,grip,...options}:SkirtOptions){
  positive(length,"skirt length");
  const n=count(options.cells[0]),[folds,depth]=pleats;
  if(!Number.isInteger(folds)||folds<0||folds*3>n||![flare,depth,follow].every(x=>Number.isFinite(x)&&x>=0))
    throw Error("Use nonnegative skirt dimensions and at least three columns per pleat");
  let when=NaN,ring:V3[]=[],center:V3;
  function cut(u:number,v:number,t:number):V3{
    if(t!==when){
      ring=Array.from({length:n},(_,i)=>xyz(waist(i/n,t)));
      center=ring.reduce<V3>((c,p)=>[c[0]+p[0]/n,c[1]+p[1]/n,c[2]+p[2]/n],[0,0,0]);
      when=t;
    }
    const a=ring[Math.round(u*n)%n],x=a[0]-center[0],z=a[2]-center[2];
    const radius=positive(Math.hypot(x,z),"waist radius");
    const scale=(flare+depth*Math.cos(2*Math.PI*u*folds))*v/radius;
    return [a[0]+scale*x,a[1]-length*v,a[2]+scale*z];
  }
  return cloth({...options,wrap:true,rest:(u,v)=>cut(u,v,0),
    pin:(u,v,t)=>v===0?cut(u,0,t):grip?.(u,v,t)??null,
    guide:follow?{at:cut,hz:follow}:undefined});
}
