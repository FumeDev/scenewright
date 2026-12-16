/** Brittle panel studies. Metres, seconds, Y up. No engine needed until surface(). */
import type {buffer} from "scenewright";
import type {SurfacePart,Patch} from "scenewright/surfaces";

type V=[number,number,number];
type P=[number,number];
type Paint=Partial<Omit<Patch,"cells"|"position"|"copies"|"mesh"|"rest"|"wrapU"|"wrapV">>;
/** Explicit counterclockwise convex tiles, in normalized panel coordinates.
 * Adjacent edges share support even when one is split across several bricks.
 * Use {...tiles([...])} in place of cells. */
export function tiles(faces:readonly (readonly P[])[]) {
  return {cells:[faces.length,1] as P,tiles:faces};
}
/** Polygonal sectors. Angles in radians, inner radius as a fraction of the
 * outer radius. The full circle fits the panel bounds. Order starts at the
 * inner ring, then counterclockwise from start. */
export function sectors(count:number,{rings=1,start=0,end=2*Math.PI,inner=0}:{
  rings?:number;start?:number;end?:number;inner?:number;
}={}) {
  need(Number.isInteger(count)&&Number.isInteger(rings)&&count>0&&rings>0&&count*rings<=12000&&
    end>start&&end-start<=2*Math.PI+1e-10&&(end-start)/count<Math.PI&&inner>=0&&inner<1,"invalid sectors");
  const faces:P[][]=[];
  const uv=(i:number,j:number):P=>{
    const a=start+(end-start)*i/count,r=.5*(inner+(1-inner)*j/rings);
    return [.5+r*Math.cos(a),.5+r*Math.sin(a)];
  };
  for(let j=0;j<rings;j++)for(let i=0;i<count;i++){
    const face=[uv(i,j),uv(i,j+1),uv(i+1,j+1)];
    if(j||inner)face.push(uv(i+1,j));
    faces.push(face);
  }
  return tiles(faces);
}
export interface Masonry {
  /** Coulomb friction coefficient. Default .58. */
  friction?:number;
  /** Simultaneous contact iterations per velocity solve, default 18. */
  iterations?:number;
}
export interface Impact {
  time:number;
  a:number;
  b:number|"floor";
  /** Unit contact normal pointing from a toward b. */
  normal:V;
  point:V;
  /** Closing speed, metres/second. */
  speed:number;
}

export interface BrittlePanel {
  name:string;
  center:V;
  /** Local width, height and thickness. Default plane is XY. */
  size:V;
  /** Face normal and preferred in-plane right direction. */
  normal?:V;
  right?:V;
  /** Columns and rows of stratified Voronoi seeds. */
  cells:P;
  /** Usually supplied by tiles() or sectors(). */
  tiles?:readonly (readonly P[])[];
  /** Shrink each tile toward its centroid by this fraction after bonding.
   * Use .02 for a thin exposed joint between blocks. */
  joint?:number;
  /** Relative bulk density for masonry impacts. */
  density?:number;
  /** 0 gives rectangles. Default .84. */
  jitter?:number;
  /** Anchors at the named local borders, or per fragment. Default all borders.
   * An empty list requires structural links to a supported panel. */
  support?:("left"|"right"|"top"|"bottom")[] | ((piece:Fragment)=>boolean);
  /** Effective normal impact speed required for failure (m/s). */
  strength?:number;
  /** Speed of a crack front in m/s. */
  wave?:number;
  /** Distance in metres for damage amplitude to fall by a factor of e. */
  decay?:number;
  /** Fraction of incoming speed transferred to released pieces, default .45. */
  transfer?:number;
  face?:Paint;
  edge?:Paint;
}
export interface Fragment {
  id:number;
  panel:string;
  center:V;
  /** Normalized panel coordinates at centroid. */
  uv:P;
  /** Counterclockwise front perimeter followed by back perimeter. */
  vertices:V[];
  neighbors:number[];
  anchored:boolean;
  /** Infinity while held. */
  release:number;
}
export interface ContactDriver {
  name:string;
  radius:number;
  /** Piecewise linear sphere centers. This is prescribed motion, not a free body. */
  path:readonly (readonly [seconds:number,center:V])[];
  /** Impact speed multiplier, default one. */
  gain?:number;
  paint?:Paint;
}
export interface FractureSpec {
  fps:number;
  duration:number;
  panels:BrittlePanel[];
  drivers:ContactDriver[];
  /** Connect nearest fragments at the two normalized panel coordinates.
   * A link transmits support and optionally damage (gain defaults to 0). */
  links?:{from:[string,number,number];to:[string,number,number];gain?:number}[];
  floor?:number;
  gravity?:number;
  restitution?:number;
  seed?:number;
  /** Rigid pose samples per frame. Default 2. */
  substeps?:number;
  /** Resolve convex solid contacts and stacks throughout the shot. Pieces
   * move on all three axes but retain their original orientation. Omit this
   * for the faster spinning, floor-only fragment solver. */
  masonry?:Masonry;
}
export interface BreakEvent {
  kind:"contact"|"crack"|"unsupported"|"bounce"|"rest";
  time:number;
  piece:number;
  point:V;
  speed:number;
  /** Driver name, or previous piece on the causal path. */
  source:string|number;
}
type Body=Fragment & {
  panelIndex:number; polygon:P[]; radius:number; coords:V[]; frames:Frame[]; times:number[]; mass:number;
};
type Frame={position:V;u:V;v:V;w:V};
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,s:number):V=>[a[0]*s,a[1]*s,a[2]*s];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=(a:V)=>Math.sqrt(dot(a,a));
const mix=(a:V,b:V,t:number)=>add(a,mul(sub(b,a),t));
const clamp=(v:number)=>Math.min(1,Math.max(0,v));
const up:V=[0,1,0];
const positive=(x:number)=>x>0 && Number.isFinite(x);
function need(ok:boolean,s:string) {if(!ok)throw Error("fracture: "+s);}
function unit(a:V) {
  const r=length(a);need(positive(r)&&r>1e-10,"invalid direction or parallel axes");
  return mul(a,1/r);
}
function rotate(v:V,axis:V,t:number) {
  const c=Math.cos(t);
  return add(add(mul(v,c),mul(cross(axis,v),Math.sin(t))),mul(axis,(1-c)*dot(axis,v)));
}
function xyz(f:Frame,[x,y,z]:V) {
  return add(f.position,add(mul(f.u,x),add(mul(f.v,y),mul(f.w,z))));
}
function local(f:Frame,p:V):V {
  const d=sub(p,f.position);
  return [dot(d,f.u),dot(d,f.v),dot(d,f.w)];
}
function interpolate(a:Frame,b:Frame,t:number):Frame {
  return {position:mix(a.position,b.position,t),u:mix(a.u,b.u,t),v:mix(a.v,b.v,t),w:mix(a.w,b.w,t)};
}
function segment(a:V,b:V,p:V) {
  const d=sub(b,a);
  return mix(a,b,clamp(dot(sub(p,a),d)/(dot(d,d)||1)));
}

// Clip one convex cell by the perpendicular bisector of a seed pair.
function clip(poly:P[],a:P,b:P) {
  const x=b[0]-a[0],y=b[1]-a[1],d=.5*((a[0]+b[0])*x+(a[1]+b[1])*y);
  const dist=([u,v]:P)=>u*x+v*y-d;
  const out:P[]=[];
  for (let i=0;i<poly.length;i++) {
    const p=poly[i],q=poly[(i+1)%poly.length],s=dist(p),t=dist(q);
    if (s<=0) out.push(p);
    if ((s<0 && t>0)||(s>0 && t<0)) {
      const f=s/(s-t);
      out.push([p[0]+f*(q[0]-p[0]),p[1]+f*(q[1]-p[1])]);
    }
  }
  return out;
}
function nearest(poly:P[],x:number,y:number):P {
  let inside=true, best=Infinity, point:P=[x,y];
  for(let i=0;i<poly.length;i++) {
    const [a,b]=poly[i],[c,d]=poly[(i+1)%poly.length],u=c-a,v=d-b;
    if (u*(y-b)<v*(x-a)) inside=false;
    const f=clamp(((x-a)*u+(y-b)*v)/(u*u+v*v||1));
    const p=a+u*f,q=b+v*f,r=(x-p)**2+(y-q)**2;
    if(r<best){best=r;point=[p,q];}
  }
  return inside?[x,y]:point;
}
function contains(poly:P[],x:number,y:number) {
  for(let i=0;i<poly.length;i++) {
    const [a,b]=poly[i],[c,d]=poly[(i+1)%poly.length];
    if((c-a)*(y-b)-(d-b)*(x-a)<-1e-12)return false;
  }
  return true;
}
function driverCenter(driver:ContactDriver,t:number) {
  const k=driver.path;
  for(let i=1;i<k.length;i++) if(t<=k[i][0]) {
    const [a,p]=k[i-1],[b,q]=k[i];
    return mix(p,q,clamp((t-a)/(b-a)));
  }
  return k[k.length-1][1].slice() as V;
}

// SAT projection intervals are cached in rest coordinates. All bodies can
// translate along XYZ, so the relevant axes and interval widths never change.
type Block={
  piece:Body;off:V;vel:V;lo:V;hi:V;edges:V[];
  faces:{n:V;d:number}[];x0:number;x1:number;
  locked:boolean;quiet:number;
};
type Range={n:V;lo:number;hi:number};
type Pair={a:Block;b:Block;ranges:Range[]};
type Contact={
  a:Block;b?:Block;n:V;depth:number;speed:number;target:number;
  impulse:number;friction:V;key:number;
};
const zero=():V=>[0,0,0];
const down:V=[0,-1,0];
const skin=2e-7;
function block(piece:Body,frame:Frame):Block {
  const lo:V=[Infinity,Infinity,Infinity],hi:V=[-Infinity,-Infinity,-Infinity];
  for(const p of piece.vertices)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k]);}
  const edges=[frame.w],faces=[{n:frame.w,d:dot(frame.w,piece.vertices[0])},
    {n:mul(frame.w,-1),d:-dot(frame.w,piece.vertices[piece.polygon.length])}];
  for(let j=0;j<piece.polygon.length;j++){
    const p=piece.vertices[j],d=unit(sub(piece.vertices[(j+1)%piece.polygon.length],p));
    const n=cross(d,frame.w);
    faces.push({n,d:dot(n,p)});
    if(!edges.some(e=>Math.abs(dot(e,d))>1-1e-12))edges.push(d);
  }
  return {piece,off:zero(),vel:zero(),lo,hi,edges,faces,x0:0,x1:0,locked:false,quiet:0};
}
function rangePair(a:Block,b:Block):Pair {
  const ranges:Range[]=[];
  function axis(n:V) {
    if(ranges.some(r=>Math.abs(dot(n,r.n))>1-1e-12))return;
    let lo=Infinity,hi=-Infinity,min=Infinity,max=-Infinity;
    for(const p of a.piece.vertices){const v=dot(p,n);lo=Math.min(lo,v);hi=Math.max(hi,v);}
    for(const p of b.piece.vertices){const v=dot(p,n);min=Math.min(min,v);max=Math.max(max,v);}
    ranges.push({n,lo:lo-max,hi:hi-min});
  }
  for(const f of a.faces)axis(f.n);
  for(const f of b.faces)axis(f.n);
  for(const x of a.edges)for(const y of b.edges){
    const n=cross(x,y),r=length(n);
    if(r>1e-10)axis(mul(n,1/r));
  }
  return {a,b,ranges};
}
function overlap(pair:Pair,delta:V) {
  let depth=Infinity;
  for(const r of pair.ranges){
    const x=dot(r.n,delta);
    depth=Math.min(depth,r.hi-x,x-r.lo);
    if(depth<0)return depth;
  }
  return depth;
}
// First entry into the open overlap interval on every axis. Mere tangency,
// e.g. sliding across aligned tile edges, is not a side-wall collision.
function sweep(pair:Pair,h:number) {
  const {a,b}=pair,delta=sub(b.off,a.off),rel=sub(b.vel,a.vel);
  let enter=-Infinity,leave=Infinity;
  for(const r of pair.ranges){
    const x=dot(r.n,delta),s=dot(r.n,rel);
    if(Math.abs(s)<1e-10){
      if(x<=r.lo+1e-10||x>=r.hi-1e-10)return h;
    } else {
      const l=(r.lo-x)/s,u=(r.hi-x)/s;
      enter=Math.max(enter,Math.min(l,u));leave=Math.min(leave,Math.max(l,u));
      if(leave<=enter||enter>=h||leave<=0)return h;
    }
  }
  return enter>1e-10&&enter<leave-1e-10?enter:h;
}
function contact(a:Block,b:Block|undefined,n:V,depth:number,key:number):Contact {
  const speed=dot(a.vel,n)-(b?dot(b.vel,n):0);
  return {a,b,n,depth,key,speed,target:0,friction:zero(),impulse:0};
}
function touching(pair:Pair,key:number) {
  const {a,b}=pair,delta=sub(b.off,a.off),rel=sub(b.vel,a.vel);
  let depth=Infinity,normal=down,separating=-Infinity;
  for(const r of pair.ranges){
    const x=dot(r.n,delta),forward=r.hi-x<x-r.lo,d=forward?r.hi-x:x-r.lo;
    if(d< -skin)return;
    const s=dot(r.n,rel)*(forward?1:-1);
    if(d<depth-skin||d<=depth+skin&&s>separating){
      normal=forward?r.n:mul(r.n,-1);depth=d;separating=s;
    }
  }
  return contact(a,b,normal,depth,key);
}
// Compute a witness in the common contact patch, including edge-on-edge
// contacts with no vertex inside the other body. Clip each edge against
// the other prism's actual half spaces and average the clipped segments.
function witness(c:Contact,floor:number):V {
  if(!c.b){
    const low=c.a.lo[1],vertices=c.a.piece.vertices.filter(p=>p[1]<=low+1e-9);
    const q=add(c.a.off,mul(vertices.reduce(add,zero()),1/vertices.length));
    q[1]=floor;return q;
  }
  let sum=zero(),count=0;
  function clipEdges(a:Block,b:Block) {
    const v=a.piece.vertices,m=v.length/2;
    function edge(i:number,j:number) {
      const p=add(v[i],a.off),start=sub(p,b.off),d=sub(v[j],v[i]);
      let left=0,right=1;
      for(const f of b.faces){
        const x=f.d+2*skin-dot(f.n,start),s=dot(f.n,d);
        if(s>1e-12)right=Math.min(right,x/s);
        else if(s< -1e-12)left=Math.max(left,x/s);
        else if(x<0)return;
        if(right<left)return;
      }
      sum=add(sum,add(p,mul(d,(left+right)/2)));count++;
    }
    for(let i=0;i<m;i++){edge(i,(i+1)%m);edge(i+m,(i+1)%m+m);edge(i,i+m);}
  }
  clipEdges(c.a,c.b);clipEdges(c.b,c.a);
  need(count>0,"contact witness failed; check tile geometry");
  return mul(sum,1/count);
}

/** Compile a deterministic, one-way brittle failure study. Contact on a prescribed
 * driver uses swept spheres against full convex cells. Detached pieces can hit
 * other panels via swept vertex chords against their broad faces. No debris piles,
 * debris-debris collision, driver feedback or elastic bending in this default
 * mode. Set masonry:{} for constrained translation and solid contact. */
export function fracture(spec:FractureSpec) {
  const {fps,duration,drivers,panels,floor=0,gravity=9.81,restitution=.29,substeps=2}=spec;
  const rate=fps*substeps,dt=1/rate;
  need(positive(fps)&&positive(duration)&&Number.isInteger(substeps)&&substeps>=1&&rate*duration<1e6&&
    positive(gravity)&&Number.isFinite(floor)&&restitution>=0&&restitution<1,"invalid clock, floor or gravity");
  let state=(spec.seed??17)>>>0;
  function random() {state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;}
  const names=new Set<string>();
  function named(name:string) {
    need(/^[A-Za-z][A-Za-z0-9_]*$/.test(name)&&!names.has(name),"invalid or repeated name "+name);
    names.add(name);
  }
  const pieces:Body[]=[], groups:Body[][]=[], bases:Frame[]=[];
  const links=new Map<number,number>();
  const events:BreakEvent[]=[];
  function bond(a:number,b:number) {
    if(!pieces[a].neighbors.includes(b)) {pieces[a].neighbors.push(b);pieces[b].neighbors.push(a);}
  }
  panels.forEach((p,panelIndex)=>{
    named(p.name);named(p.name+"Back");named(p.name+"Edge");
    const {size:[width,height,depth],cells:[nx,ny],jitter=.84,support=["left","right","top","bottom"]}=p;
    need([width,height,depth,p.strength??.6,p.decay??.5,p.wave??5].every(positive)&&
      p.center.every(Number.isFinite)&&[nx,ny].every(n=>Number.isInteger(n)&&n>0)&&
      pieces.length+nx*ny<=12000&&jitter>=0&&jitter<1&&Number.isFinite(p.transfer??.45)&&(p.transfer??.45)>=0,
      "invalid panel "+p.name);
    need((!p.tiles||p.tiles.length===nx*ny)&&positive(p.density??1)&&(p.joint??0)>=0&&(p.joint??0)<1,
      "invalid tiles, density or joint on "+p.name);
    const w=unit(p.normal??[0,0,1]),v=unit(cross(w,p.right??(Math.abs(w[0])<.95?[1,0,0]:[0,0,1]))),u=cross(v,w);
    const base={u,v,w,position:p.center};bases.push(base);
    const group:Body[]=[];groups.push(group);
    const sx=width/nx,sy=height/ny;
    const seeds=Array.from({length:nx*ny},(_,i):P=>[
      (i%nx+.5+(random()-.5)*jitter)*sx-width/2,
      (Math.floor(i/nx)+.5+(random()-.5)*jitter)*sy-height/2]);
    const edges=new Map<string,number>();
    const key=([x,y]:P)=>Math.round(1e8*x/width)+","+Math.round(1e8*y/height);
    // Index lines by their normalized direction and offset to connect
    // partial edges (e.g. a running bond course).
    const lines=new Map<string,{lo:number;hi:number;id:number}[]>();
    seeds.forEach((a,i)=>{
      let poly:P[]=[[-width/2,-height/2],[width/2,-height/2],[width/2,height/2],[-width/2,height/2]];
      // A point in our cell is no further from its seed than the
      // diagonal of its own grid tile. More distant seeds cannot clip it.
      const reach=2*Math.hypot(sx,sy),rx=Math.ceil(reach/sx),ry=Math.ceil(reach/sy);
      const col=i%nx,row=Math.floor(i/nx);
      if(!p.tiles)for(let y=Math.max(0,row-ry);y<=Math.min(ny-1,row+ry);y++)
        for(let x=Math.max(0,col-rx);x<=Math.min(nx-1,col+rx);x++) {
          const b=seeds[y*nx+x];
          if(b!==a && (b[0]-a[0])**2+(b[1]-a[1])**2<=reach*reach)poly=clip(poly,a,b);
        }
      poly=poly.filter((q,j)=>{
        const r=poly[(j+1)%poly.length];
        return Math.hypot(q[0]-r[0],q[1]-r[1])>1e-10*Math.min(sx,sy);
      });
      if(p.tiles){
        const face=p.tiles[i];
        need(face.length>=3&&face.length<=128&&face.every(([x,y])=>x>=-1e-10&&y>=-1e-10&&x<=1+1e-10&&y<=1+1e-10),
          "invalid normalized tile "+p.name+" "+i);
        poly=face.map(([x,y])=>[(x-.5)*width,(y-.5)*height]);
        need(poly.every(([x,y],j)=>{
          const [a,b]=poly[(j+1)%poly.length];
          return Math.hypot(x-a,y-b)>1e-9&&contains(poly,x,y);
        }),"expected convex counterclockwise tile "+p.name+" "+i);
      }
      need(poly.length>=3,"degenerate Voronoi cell");
      let xx=0,yy=0,area=0;
      poly.forEach(([x,y],j)=>{
        const [a,b]=poly[(j+1)%poly.length],c=x*b-y*a;
        xx+=(x+a)*c;yy+=(y+b)*c;area+=c;
      });
      need(area>0,"zero tile area on "+p.name);
      const boundary=poly;
      xx/=3*area;yy/=3*area;
      const shrink=1-(p.joint??0);
      if(p.joint)poly=boundary.map(([x,y])=>[xx+(x-xx)*shrink,yy+(y-yy)*shrink]);
      const center=xyz(base,[xx,yy,0]);
      const coords=[depth/2,-depth/2].flatMap(z=>poly.map(([x,y]):V=>[x-xx,y-yy,z]));
      const vertices=coords.map(q=>xyz({...base,position:center},q));
      need(vertices.every(q=>q[1]>=floor-1e-8),"panel starts below floor: "+p.name);
      const body:Body={id:pieces.length,panel:p.name,panelIndex,center,vertices,coords,
        uv:[xx/width+.5,yy/height+.5],polygon:poly,radius:Math.max(...coords.map(length)),
        anchored:false,neighbors:[],frames:[],times:[],mass:area*.5*depth*shrink*shrink*(p.density??1),release:Infinity};
      body.anchored=typeof support==="function"?support(body):boundary.some(([x,y])=>
        support.includes("left")&&x<=-width/2+1e-10||support.includes("right")&&x>=width/2-1e-10||
        support.includes("bottom")&&y<=-height/2+1e-10||support.includes("top")&&y>=height/2-1e-10);
      pieces.push(body);group.push(body);
      boundary.forEach((q,j)=>{
        const next=boundary[(j+1)%boundary.length];
        if(p.tiles){
          const dx=next[0]-q[0],dy=next[1]-q[1],r=Math.hypot(dx,dy),u=dx/r,v=dy/r;
          const x=u*q[0]+v*q[1],d=v*q[0]-u*q[1],line=key([u,v])+":"+Math.round(d*1e8);
          const other=key([-u,-v])+":"+Math.round(-d*1e8);
          for(const m of lines.get(other)??[])if(Math.min(x+r,-m.lo)>Math.max(x,-m.hi)+1e-9)bond(m.id,body.id);
          if(!lines.has(line))lines.set(line,[]);
          lines.get(line)!.push({lo:x,hi:x+r,id:body.id});
          return;
        }
        const a=key(q),b=key(next),mate=edges.get(b+" "+a);
        if(mate!==undefined)bond(mate,body.id);
        edges.set(a+" "+b,body.id);
      });
    });
  });
  function lookup(name:string,u:number,v:number) {
    const k=panels.findIndex(p=>p.name===name);
    need(k>=0&&u>=0&&u<=1&&v>=0&&v<=1,"unknown panel or invalid UV");
    const [a,b]=panels[k].size;
    return groups[k].find(p=>contains(p.polygon,(u-.5)*a,(v-.5)*b));
  }
  function at(name:string,u:number,v:number) {
    const q=lookup(name,u,v);
    need(!!q,"point in empty space on "+name);
    return q!;
  }
  for(const link of spec.links??[]) {
    const a=at(...link.from).id,b=at(...link.to).id,g=link.gain??0;
    need(a!==b&&g>=0&&g<=1,"invalid link");
    bond(a,b);links.set(a*pieces.length+b,g);links.set(b*pieces.length+a,g);
  }
  function connected(t:number) {
    const seen=new Set<number>(),stack:number[]=[];
    for(const p of pieces)if(p.anchored&&p.release>t){stack.push(p.id);seen.add(p.id);}
    while(stack.length)for(const i of pieces[stack.pop()!].neighbors)
      if(!seen.has(i)&&pieces[i].release>t){stack.push(i);seen.add(i);}
    return seen;
  }
  need(connected(0).size===pieces.length,"unsupported initial component: add a support or link");

  type Pulse=BreakEvent & {direction:V};
  const queue:Pulse[]=[];
  function enqueue(e:Pulse) {
    if(e.time>duration)return;
    let i=queue.length;
    while(i>0) {
      const p=(i-1)>>1;
      if(queue[p].time<=e.time)break;
      queue[i]=queue[p];i=p;
    }
    queue[i]=e;
  }
  function next() {
    const first=queue[0],tail=queue.pop()!;
    if(queue.length) {
      let i=0;
      while(2*i+1<queue.length) {
        let child=2*i+1;
        if(child+1<queue.length&&queue[child+1].time<queue[child].time)child++;
        if(queue[child].time>=tail.time)break;
        queue[i]=queue[child];i=child;
      }
      queue[i]=tail;
    }
    return first;
  }
  function closest(body:Body,p:V) {
    const f=bases[body.panelIndex], [x,y,z]=local(f,p);
    const d=panels[body.panelIndex].size[2]/2;
    const [a,b]=nearest(body.polygon,x,y);
    return xyz(f,[a,b,Math.min(d,Math.max(-d,z))]);
  }
  for(const d of drivers) {
    named(d.name);
    need(positive(d.radius)&&d.path.length>=2&&positive(d.gain??1),"invalid driver "+d.name);
    d.path.forEach(([t,a],i)=>{
      need(a.every(Number.isFinite)&&Number.isFinite(t)&&t>=0&&(!i||t>d.path[i-1][0]),"invalid path "+d.name);
      if(!i)return;
      const [start,b]=d.path[i-1],vel=mul(sub(a,b),1/(t-start));
      if(length(vel)<1e-10)return;
      for(const p of pieces) {
        if(length(sub(segment(b,a,p.center),p.center))>p.radius+d.radius)continue;
        // Distance to a convex set is convex along a segment. Locate
        // its minimum, then bisect the first intersection on the left.
        const gap=(u:number)=>{
          const x=mix(b,a,u);
          return length(sub(x,closest(p,x)))-d.radius;
        };
        let lo=0,hi=1;
        const initial=gap(0);
        if(initial< -1e-8) {
          need(i>1,d.name+" starts inside "+p.panel);
          continue;
        }
        if(initial>1e-10) {
          for(let k=0;k<50;k++) {
            const u=(2*lo+hi)/3,v=(lo+2*hi)/3;
            if(gap(u)<gap(v))hi=v;else lo=u;
          }
          hi=gap(1)<=1e-10?1:(lo+hi)/2;
          if(gap(hi)>1e-10)continue;
          lo=0;
          for(let k=0;k<48;k++) {
            const mid=(lo+hi)/2;
            if(gap(mid)>0)lo=mid;else hi=mid;
          }
        } else hi=0;
        const c=mix(b,a,hi),point=closest(p,c),direction=unit(sub(point,c));
        const speed=dot(vel,direction)*(d.gain??1);
        if(speed>1e-7)enqueue({kind:"contact",time:start+(t-start)*hi,piece:p.id,point,speed,source:d.name,direction});
      }
    });
  }
  const restFrame=(b:Body):Frame=>({...bases[b.panelIndex],position:b.center});
  function pose(id:number,t:number):Frame {
    const b=pieces[id];
    need(!!b&&Number.isFinite(t)&&t>=0&&t<=duration+1e-8,"invalid piece or sample time");
    if(t<b.release||!b.frames.length)return restFrame(b);
    if(b.times.length){
      let lo=0,hi=b.times.length-1;
      if(t>=b.times[hi])return b.frames[hi];
      while(hi>lo+1){
        const k=(lo+hi)>>1;
        if(b.times[k]<=t)lo=k;else hi=k;
      }
      return interpolate(b.frames[lo],b.frames[hi],(t-b.times[lo])/(b.times[hi]-b.times[lo]));
    }
    const f=Math.min((t-b.release)*rate,b.frames.length-1),i=Math.floor(f);
    return interpolate(b.frames[i],b.frames[Math.min(i+1,b.frames.length-1)],f-i);
  }
  function point(id:number,vertex:number,t:number) {
    return xyz(pose(id,t),pieces[id].coords[vertex]);
  }

  // A moving corner must actually enter the solid face of another
  // intact tile. Skip panels that cannot overlap the swept bounding ball.
  function secondary(b:Body,a:Frame,z:Frame,time:number,hits:Set<number>) {
    for(let j=0;j<panels.length;j++) {
      if(j===b.panelIndex)continue;
      const panel=panels[j],frame=bases[j],half=panel.size[2]/2;
      const ca=local(frame,a.position),cz=local(frame,z.position);
      if(ca.some((v,k)=>Math.min(v,cz[k])>panel.size[k]/2+b.radius||
        Math.max(v,cz[k])< -panel.size[k]/2-b.radius))continue;
      const entered=new Map<number,Pulse>();
      for(const r of b.coords) {
        const start=xyz(a,r),end=xyz(z,r),p=local(frame,start),q=local(frame,end);
        const side=p[2]>=0?1:-1,ds=(p[2]-q[2])*side;
        if(ds<=1e-9||p[2]*side<half||q[2]*side>half)continue;
        const f=(p[2]*side-half)/ds, t=time+f*dt, [x,y]=mix(p,q,f);
        const [width,height]=panel.size;
        if(Math.abs(x)>width/2||Math.abs(y)>height/2)continue;
        const tile=lookup(panel.name,x/width+.5,y/height+.5);
        if(!tile||hits.has(tile.id)||tile.release<=t)continue;
        if(t<(entered.get(tile.id)?.time??Infinity))entered.set(tile.id,
          {kind:"contact",time:t,piece:tile.id,source:b.id,point:mix(start,end,f),
           speed:ds*rate,direction:mul(frame.w,-side)});
      }
      for(const e of entered.values()){hits.add(e.piece);enqueue(e);}
    }
  }

  let samples=0;
  function release(b:Body,e:Pulse,unsupported=false) {
    b.release=e.time;
    const panel=panels[b.panelIndex],initial=restFrame(b),hits=new Set<number>();
    if(spec.masonry){
      // A direct body impact receives its impulse through the solver once
      // the bond breaks. Unsupported islands are initially in free fall.
      if(!unsupported&&!(e.kind==="contact"&&typeof e.source==="number"))
        blocks[b.id].vel=mul(e.direction,e.speed*(panel.transfer??.45));
      return;
    }
    const normal=initial.w;
    const target=normal[1]<0?mul(up,-1):up;
    const axis=length(cross(normal,target))<1e-9?initial.u:unit(cross(normal,target));
    const flat=Math.acos(clamp(dot(normal,target)));
    const speed=e.speed*(panel.transfer??.45)*(unsupported ? .12 : .76+.24*random());
    const radial=sub(b.center,e.point);
    const radialDir=length(radial)>1e-7?unit(radial):initial.u;
    let vel=mul(add(e.direction,add(mul(radialDir,.23),mul(initial.u,(random()-.5)*.35))),speed);
    let spin=(random()-.5)*Math.min(24,4+speed*7),yaw=0;
    let tumble=(random()-.5)*Math.min(23,3+speed*9),tilt=0;
    let settle=false,impacts=0,goal=flat;
    b.frames.push(initial);
    // Semi-analytic ballistic flight. Resolve floor contact against
    // the lowest actual corner, damp velocity and align a broad face.
    for(let k=0;e.time+k*dt<duration;k++) {
      need(++samples<2000000,"too many body samples; reduce substeps or cells");
      const prev=b.frames[k],time=e.time+(k+1)*dt;
      yaw+=spin*dt;
      tilt=settle?goal+(tilt-goal)*Math.exp(-19*dt):tilt+tumble*dt;
      if(settle&&Math.abs(tilt-goal)<.001)tilt=goal;
      const turn=(v:V)=>rotate(rotate(v,axis,tilt),up,yaw);
      const f:Frame={position:add(prev.position,mul(vel,dt)),u:turn(initial.u),v:turn(initial.v),w:turn(initial.w)};
      f.position[1]-=.5*gravity*dt*dt;
      vel[1]-=gravity*dt;
      let low=Infinity,corner=0;
      for(let i=0;i<b.coords.length;i++) {
        const [x,y,z]=b.coords[i],v=x*f.u[1]+y*f.v[1]+z*f.w[1];
        if(v<low){low=v;corner=i;}
      }
      let done=false;
      if(f.position[1]+low<=floor||settle) {
        f.position[1]=floor-low;
        if(!settle) {
          const impact=Math.max(0,-vel[1]);
          if(impact>.06&&time<=duration)events.push({kind:"bounce",piece:b.id,time,
            point:xyz(f,b.coords[corner]),source:b.id,speed:impact});
          vel=mul(vel,.62);vel[1]=impact*restitution;
          spin*=.65;tumble*=-.44;
          if(vel[1]<.32||++impacts>=4) {
            settle=true;
            goal=flat+Math.round((tilt-flat)/Math.PI)*Math.PI;
          }
        }
        if(settle) {
          vel[1]=0;vel=mul(vel,Math.exp(-10*dt));spin*=Math.exp(-9*dt);
          done=tilt===goal&&length(vel)<.009&&Math.abs(spin)<.05;
          if(done&&time<=duration)events.push({kind:"rest",time,piece:b.id,
            point:xyz(f,b.coords[corner]),source:b.id,speed:0});
        }
      }
      if(panels.length>1)secondary(b,prev,f,time-dt,hits);
      b.frames.push(f);
      if(done)break;
    }
  }

  const impacts:Impact[]=[];
  const blocks=spec.masonry?pieces.map(b=>block(b,bases[b.panelIndex])):[];
  const cache=new Map<number,Pair>();
  const order=blocks.slice();
  const key=(a:Block,b:Block)=>a.piece.id*blocks.length+b.piece.id;
  function pair(a:Block,b:Block){
    const id=key(a,b);
    let q=cache.get(id);
    if(!q){
      if(cache.size>=65536)cache.clear();
      q=rangePair(a,b);cache.set(id,q);
    }
    return q;
  }
  function candidates(h:number,visit:(a:Block,b:Block)=>void,all=false) {
    for(const a of order){
      const dx=h*a.vel[0];
      a.x0=a.lo[0]+a.off[0]+Math.min(0,dx);
      a.x1=a.hi[0]+a.off[0]+Math.max(0,dx);
    }
    order.sort((a,b)=>a.x0-b.x0);
    for(let i=0;i<order.length;i++){
      const a=order[i];
      next:for(let j=i+1;j<order.length;j++){
        const b=order[j];
        if(b.x0>a.x1+skin)break;
        if(!all&&a.piece.release===Infinity&&b.piece.release===Infinity)continue;
        for(let k=1;k<=2;k++){
          const d=b.off[k]-a.off[k],r=h*(b.vel[k]-a.vel[k]);
          if(d+Math.min(r,0)>a.hi[k]-b.lo[k]+skin||d+Math.max(r,0)<a.lo[k]-b.hi[k]-skin)continue next;
        }
        if(a.piece.id<b.piece.id)visit(a,b);else visit(b,a);
      }
    }
  }
  function save(a:Block,time:number) {
    const b=a.piece,times=b.times,frames=b.frames,i=times.length-1;
    if(i>=0&&time-times[i]<1e-10)return;
    const f=restFrame(b);f.position=add(b.center,a.off);
    // A long stationary hold only needs the two endpoints.
    if(i>=1&&length(sub(frames[i].position,f.position))<1e-12&&
      length(sub(frames[i-1].position,f.position))<1e-12){times[i]=time;return;}
    if(i>=0)need(++samples<1000000,"too many masonry poses");
    times.push(time);frames.push(f);
  }
  function simulate(options:Masonry){
    const {friction=.58,iterations=18}=options;
    need(friction>=0&&Number.isFinite(friction)&&Number.isInteger(iterations)&&iterations>=1&&iterations<=128,
      "invalid friction or iteration count");
    candidates(0,(a,b)=>{
      need(overlap(pair(a,b),zero())<skin,"initial overlap "+a.piece.panel+"["+a.piece.id+"] and "+b.piece.panel+"["+b.piece.id+"]");
    },true);
    let time=0;
    const active:Block[]=[];
    function sync(){
      const n=active.length;
      if(!queue.length||queue[0].time>time)return false;
      process(time);
      for(const a of blocks)if(a.piece.release!==Infinity&&!a.piece.times.length){
        active.push(a);save(a,a.piece.release);
      }
      return active.length!==n;
    }
    function gather(){
      const contacts:Contact[]=[];
      for(const a of active){
        const depth=floor-a.lo[1]-a.off[1];
        if(depth>=-skin)contacts.push(contact(a,undefined,down,depth,-1-a.piece.id));
      }
      candidates(0,(a,b)=>{
        const k=key(a,b),c=touching(pair(a,b),k);
        if(c)contacts.push(a.piece.release===Infinity?contact(b,a,mul(c.n,-1),c.depth,k):c);
      });
      return contacts;
    }
    function held(contacts:Contact[]){
      const support=new Set<Block>();
      for(let i=0;i<=active.length;i++){
        const before=support.size;
        for(const {a,b,n} of contacts){
          if(n[1]<-.04&&(!b||b.piece.release===Infinity||support.has(b)))support.add(a);
          if(n[1]>.04&&b&&support.has(a))support.add(b);
        }
        if(before===support.size)break;
      }
      return support;
    }
    const wake=(a:Block)=>{a.locked=false;a.quiet=0;};
    const mass=(a?:Block)=>!a||a.piece.release===Infinity||a.locked?0:1/a.piece.mass;
    function solve(contacts:Contact[]){
      const stable=held(contacts);
      for(const a of active)if(a.locked&&!stable.has(a))wake(a);
      const constraints=contacts.map(c=>{
        const ia=mass(c.a),ib=mass(c.b),inv=1/(ia+ib||1);
        c.target=Math.max(c.speed>Math.max(.28,1.1*gravity*dt)?c.speed*restitution:0,Math.max(0,c.depth-skin)*.5/dt);
        return {c,ia,ib,inv};
      }).filter(c=>c.ia+c.ib>0);
      // Accumulated impulses with a 2D Coulomb disk at each contact.
      for(let k=0;k<iterations;k++){
        let max=0;
        for(let j=0;j<constraints.length;j++){
          const {c,ia,ib,inv}=constraints[k%2?constraints.length-1-j:j];
          const x=c.a.vel,y=c.b?.vel,n=c.n;
          const dx=x[0]-(y?.[0]??0),dy=x[1]-(y?.[1]??0),dz=x[2]-(y?.[2]??0);
          const speed=dx*n[0]+dy*n[1]+dz*n[2];
          const impulse=Math.max(-c.impulse,(speed+c.target)*inv);
          c.impulse+=impulse;
          const f=c.friction,limit=friction*c.impulse;
          const fx=f[0]+(dx-speed*n[0])*inv,fy=f[1]+(dy-speed*n[1])*inv,fz=f[2]+(dz-speed*n[2])*inv;
          const scale=Math.min(1,limit/(Math.sqrt(fx*fx+fy*fy+fz*fz)||1));
          const ax=n[0]*impulse+fx*scale-f[0],ay=n[1]*impulse+fy*scale-f[1],az=n[2]*impulse+fz*scale-f[2];
          f[0]=fx*scale;f[1]=fy*scale;f[2]=fz*scale;
          x[0]-=ax*ia;x[1]-=ay*ia;x[2]-=az*ia;
          if(y){y[0]+=ax*ib;y[1]+=ay*ib;y[2]+=az*ib;}
          max=Math.max(max,(Math.abs(ax)+Math.abs(ay)+Math.abs(az))*(ia+ib));
        }
        if(max<1e-8)break;
      }
      // A finite friction solve can leave closing velocities, especially
      // in deep stacks. Project just those residuals, propagating support
      // from the floor upward without sending it back down the stack.
      for(let i=0;i<64;i++){
        let residual=0;
        for(const {c,ia,ib} of constraints){
          const {a,b,n}=c,va=a.vel,vb=b?.vel;
          const close=dot(va,n)-(vb?dot(vb,n):0)+Math.max(0,c.depth-skin)/dt;
          if(close<1e-6)continue;
          residual=Math.max(close,residual);
          const q=ia&&n[1]<-.9999&&b&&stable.has(b)?1:
            ib&&n[1]>.9999&&stable.has(a)?0:ia/(ia+ib);
          const x=close*q,y=close-x;
          va[0]-=x*n[0];va[1]-=x*n[1];va[2]-=x*n[2];
          if(vb){vb[0]+=y*n[0];vb[1]+=y*n[1];vb[2]+=y*n[2];}
        }
        if(residual<1e-6)break;
      }
      for(const a of active){
        if(a.lo[1]+a.off[1]<=floor+skin)a.vel[1]=Math.max(0,a.vel[1]);
        if(friction>0&&stable.has(a)&&length(a.vel)<.003)a.vel=zero();
      }
      return stable;
    }
    const last=new Set<number>();
    let steps=0;
    while(time<duration-1e-10){
      if(!active.length&&!queue.length)break;
      if(!active.length)time=queue[0].time;
      sync();
      if(!active.length)continue;
      const until=Math.min(duration,time+dt,queue[0]?.time??Infinity);
      const half=.5*gravity*(until-time);
      for(const a of active)if(!a.locked)a.vel[1]-=half;
      let sub=0;
      while(time<until-1e-11){
        need(++sub<=256&&++steps<2000000,"excessive contact subdivision; inspect geometry or reduce speed");
        let contacts=gather();
        const seen=new Set<number>();
        for(const c of contacts){
          const {a,b,n,speed}=c;
          seen.add(c.key);
          if(speed<=1e-6||last.has(c.key))continue;
          const point=witness(c,floor);
          if(speed>Math.max(.03,1.05*dt*gravity)){
            impacts.push({time,a:a.piece.id,b:b?.piece.id??"floor",point,normal:n,speed});
            wake(a);if(b)wake(b);
          }
          if(!b){
            if(speed>Math.max(.06,1.05*dt*gravity))events.push({kind:"bounce",piece:a.piece.id,time,point,source:a.piece.id,speed});
          } else if(b.piece.release===Infinity){
            enqueue({kind:"contact",time,piece:b.piece.id,source:a.piece.id,point,speed,direction:n});
          }
        }
        last.clear();for(const i of seen)last.add(i);
        if(sync())contacts=gather();
        const stable=solve(contacts);
        let h=Math.min(until,queue[0]?.time??Infinity)-time;
        for(const a of active)if(a.vel[1]<-1e-9){
          const d=a.lo[1]+a.off[1]-floor;
          if(d>skin)h=Math.min(h,d/-a.vel[1]);
        }
        candidates(h,(a,b)=>{
          if(!seen.has(key(a,b)))h=sweep(pair(a,b),h);
        });
        need(h>0,"nonpositive collision interval");
        for(const a of active)if(!a.locked){
          save(a,time);
          a.off=add(a.off,mul(a.vel,h));
        }
        for(const a of active)if(!a.locked){
          a.quiet=stable.has(a)&&length(a.vel)<.024?a.quiet+h:
            length(a.vel)>.23?0:Math.max(0,a.quiet-h);
          if(a.quiet>=.18&&stable.has(a)&&length(a.vel)<.024){
            const c=contacts.find(c=>c.a===a&&c.n[1]<-.04||c.b===a&&c.n[1]>.04);
            if(c&&(c.b?touching(pair(c.a,c.b),c.key):a.lo[1]+a.off[1]<=floor+skin)){
              a.locked=true;a.vel=zero();
              save(a,time+h);
              events.push({kind:"rest",time:time+h,piece:a.piece.id,source:a.piece.id,point:witness(c,floor),speed:0});
            }
          }
        }
        time+=h;
      }
      time=until;
      for(const a of active)if(!a.locked)a.vel[1]-=half;
      if(active.every(a=>a.locked)){
        if(!queue.length)break;
        time=queue[0].time;
      }
    }
    if(time<=duration)sync();
    for(const a of active)save(a,Math.min(time,duration));
  }

  function process(limit:number) {
    while(queue.length&&queue[0].time<=limit) {
      const e=next(),b=pieces[e.piece],p=panels[b.panelIndex];
      if(b.release<=e.time)continue;
      if(e.kind==="contact")events.push({...e});
      if(e.speed<(p.strength??.6))continue;
      events.push({...e,kind:"crack"});
      release(b,e);
      for(const id of b.neighbors) {
        const q=pieces[id];
        if(q.release<=e.time)continue;
        const dist=length(sub(q.center,b.center));
        const speed=e.speed*Math.exp(-dist/(p.decay??.5))*(links.get(b.id*pieces.length+id)??1);
        if(speed<(panels[q.panelIndex].strength??.6))continue;
        enqueue({kind:"crack",piece:id,source:b.id,point:closest(q,b.center),
          speed,time:e.time+dist/(p.wave??5),direction:e.direction});
      }
      // Every disconnected island contains a former neighbor of b.
      // Search until we find a live path to an anchor.
      for(const id of b.neighbors) {
        if(pieces[id].release<=e.time)continue;
        const pending=[id],seen=new Set([id]);
        let held=false;
        while(pending.length) {
          const q=pieces[pending.pop()!];
          if(q.anchored){held=true;break;}
          for(const i of q.neighbors)if(pieces[i].release>e.time&&!seen.has(i)) {
            pending.push(i);seen.add(i);
          }
        }
        if(!held)for(const i of seen) {
          const drop:Pulse={...e,kind:"unsupported",piece:i,source:b.id,point:pieces[i].center};
          events.push(drop);release(pieces[i],drop,true);
        }
      }
    }
  }
  if(spec.masonry)simulate(spec.masonry);else process(duration);
  events.sort((a,b)=>a.time-b.time);

  function driver(name:string,t:number) {
    const d=drivers.find(d=>d.name===name);
    need(!!d,"unknown driver "+name);
    return driverCenter(d!,t);
  }
  /** Count attached, released and anchored fragments at t. */
  function status(t:number,panel?:string) {
    const group=panel===undefined?pieces:groups[panels.findIndex(p=>p.name===panel)];
    need(!!group,"unknown panel");
    const attached=group.filter(p=>p.release>t);
    return {attached:attached.length,released:group.length-attached.length,
      anchors:attached.filter(p=>p.anchored).length};
  }
  /** Timed particle seeds from measured contact or actual crack locations.
   * The velocity is illustrative. Integrate it with your own gravity and drag. */
  function emissions({kind="contact",count=1,minimum=0}:{kind?:"contact"|"crack"|"bounce";count?:number;minimum?:number}={}) {
    need(Number.isInteger(count)&&count>=0&&count<=1000,"invalid emission count");
    return events.filter(e=>e.kind===kind&&e.speed>=minimum).flatMap((e,k)=>
      Array.from({length:count},(_,i)=>{
        const a=2.399963*(i+count*k),s=Math.min(4,e.speed)*(.18+.22*Math.abs(Math.cos(a*6.3)));
        const velocity:V=[s*Math.cos(a),s*(.5+.5*Math.sin(11*a)),s*Math.sin(a)];
        return {time:e.time,origin:e.point.slice() as V,velocity,piece:e.piece};
      }));
  }
  /** Worst driver penetration into still-attached material at this time.
   * Driver motion is prescribed. Adjust it if a weak hit should rebound. */
  function clearance(t:number) {
    let error=0,detail="";
    for(const d of drivers) {
      const center=driverCenter(d,t);
      for(const b of pieces) {
        if(b.release<=t||length(sub(center,b.center))>d.radius+b.radius)continue;
        const depth=d.radius-length(sub(center,closest(b,center)));
        if(depth>error){error=depth;detail=d.name+" inside attached piece "+b.id;}
      }
    }
    return {error,detail};
  }
  /** Worst geometry, chronology or support error, in metres. Event-time
   * discrepancies are converted to distance using wave speed. Supply a
   * measured vertex to include independent rendering or cache readback. */
  function audit(t:number,measure?:(id:number,vertex:number)=>V) {
    let error=0,detail="";
    function check(value:number,label:string) {
      need(Number.isFinite(value),"non-finite audit");
      if(value>error){error=value;detail=label;}
    }
    const held=connected(t);
    for(const b of pieces) {
      if(b.release>t&&!held.has(b.id))check(b.radius,"unsupported piece "+b.id);
      const f=pose(b.id,t);
      for(let i=0;i<b.coords.length;i++) {
        const expected=xyz(f,b.coords[i]),observed=measure?measure(b.id,i):expected;
        check(floor-observed[1],"below floor "+b.id);
        check(length(sub(observed,expected)),"unexpected vertex "+b.id+"/"+i);
      }
    }
    for(const e of events) {
      if(e.time>t)break;
      const q=pieces[e.piece];
      if(e.kind==="contact") {
        check(length(sub(closest(q,e.point),e.point)),"contact misses "+q.id);
        if(typeof e.source==="string") {
          const d=drivers.find(d=>d.name===e.source)!;
          check(Math.abs(length(sub(driverCenter(d,e.time),e.point))-d.radius),"driver gap "+d.name);
        } else {
          const b=pieces[e.source],f=pose(b.id,e.time);
          if(spec.masonry){
            const q=sub(e.point,sub(f.position,b.center));
            check(length(sub(closest(b,q),q)),"secondary gap "+b.id);
          } else check(Math.min(...b.coords.map(c=>length(sub(xyz(f,c),e.point)))),"secondary gap "+b.id);
        }
      } else if(e.kind==="crack"||e.kind==="unsupported") {
        const wave=panels[q.panelIndex].wave??5;
        check(Math.abs(e.time-q.release)*wave,"mistimed release "+q.id);
        if(typeof e.source==="number")check(Math.max(0,pieces[e.source].release-e.time)*wave,"early failure "+q.id);
      } else if(!spec.masonry||e.kind==="bounce")check(Math.abs(e.point[1]-floor),"floor gap "+q.id);
    }
    for(const hit of impacts){
      if(hit.time>t)break;
      for(const id of [hit.a,hit.b]){
        if(id==="floor"){check(Math.abs(hit.point[1]-floor),"floor impact");continue;}
        const b=pieces[id],q=sub(hit.point,sub(pose(id,hit.time).position,b.center));
        check(length(sub(q,closest(b,q))),"impact misses "+id);
      }
    }
    return {error,detail};
  }

  /** Maximum excursion during the final window ending at t, in metres.
   * Includes every simulation key in the interval, not just the endpoints. */
  function settling(t:number,window=.25) {
    need(positive(window)&&Number.isFinite(t)&&t>=0&&t<=duration+1e-8,"invalid settling interval");
    let error=0,detail="";
    for(const b of pieces){
      if(b.release>=t)continue;
      const end=pose(b.id,t),start=Math.max(b.release,t-window);
      function compare(f:Frame){
        const d=spec.masonry?length(sub(f.position,end.position)):
          Math.max(...b.coords.map(v=>length(sub(xyz(f,v),xyz(end,v)))));
        if(d>error){error=d;detail="moving piece "+b.id+" on "+b.panel;}
      }
      compare(pose(b.id,start));
      for(let i=b.frames.length-1;i>=0;i--){
        const at=b.times[i]??b.release+i/rate;
        if(at<=start)break;
        if(at<t)compare(b.frames[i]);
      }
    }
    return {error,detail};
  }

  /** One batched SurfacePart. Patch names are each panel's name,
   * name+"Back", name+"Edge" and each driver's name. Each panel copy
   * is one perimeter edge and its triangular fan. Paint with rest-world
   * p and the global fragment number NAME_PANELId(i), e.g. shard_sunId(i). */
  function surface(make:typeof buffer,name="shard"):SurfacePart {
    need(/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name),"invalid WGSL prefix");
    const patches:Record<string,Patch>={};
    let panelFns="";
    const edges=pieces.reduce((n,b)=>n+b.polygon.length,0);
    const tag=name+"Data";
    const stride=spec.masonry?4:3;
    const rows=edges+stride*(pieces.length+samples);
    need(rows>0&&rows<=4194304,"pose buffer exceeds 64 MiB; reduce cells or substeps");
    const table=new Float32Array(rows*4);
    let edge=0,cursor=edges;
    function frame(f:Frame,t=0) {
      table.set([...f.u,f.position[0],...f.v,f.position[1],...f.w,f.position[2]],cursor*4);cursor+=3;
      if(spec.masonry)table[cursor++*4]=t;
    }
    panels.forEach((p,index)=>{
      const front:V[]=[],back:V[]=[],side:V[]=[];
      const base=edge;
      panelFns+="\nfn "+name+"_"+p.name+"Id(i:u32)->u32{return "+name+"Id(i+"+base+"u);}";

      for(const b of groups[index]) {
        const count=b.polygon.length,rest=restFrame(b);
        const start=cursor,seq=b.frames.length?b.frames:[rest];
        frame(rest,b.times[0]);
        for(let i=1;i<seq.length;i++)frame(seq[i],b.times[i]);
        const mid=xyz(rest,[0,0,b.coords[0][2]]),far=xyz(rest,[0,0,-b.coords[0][2]]);
        for(let k=0;k<count;k++) {
          const a=b.vertices[k],z=b.vertices[(k+1)%count],c=b.vertices[k+count],d=b.vertices[count+(k+1)%count];
          front.push(a,z,mid,mid);back.push(d,c,far,far);side.push(c,d,a,z);
          table.set([b.id,start,seq.length-1,Math.min(duration+1,b.release)],4*edge++);
        }
      }
      const patch={cells:[1,1] as P,copies:edge-base,position:name+"Point(p,i+"+base+"u,t)"};
      patches[p.name]={...patch,rest:front,color:"#8dbece",...p.face};
      patches[p.name+"Back"]={...patch,rest:back,color:"#8dbece",...p.face};
      patches[p.name+"Edge"]={...patch,rest:side,color:"#dcebf2",...p.edge};
    });
    const f=(x:number)=>x.toExponential(9),vec=(p:V)=>"vec3f("+p.map(f).join(",")+")";
    let code=`
      struct ${name}Row { values:vec4f }
      var<storage,read> ${tag}:array<${name}Row>;
      fn ${name}Id(i:u32)->u32 {return u32(${tag}[i].values.x);}
      fn ${name}Point(p:vec3f,i:u32,t:f32)->vec3f {
        let h=${tag}[i].values;
        if(t<=h.w){return p;}
        let j=u32(h.y);
        let a=${tag}[j].values;let b=${tag}[j+1u].values;let c=${tag}[j+2u].values;
        let q=p-vec3f(a.w,b.w,c.w);
        let x=vec3f(dot(a.xyz,q),dot(b.xyz,q),dot(c.xyz,q));
        ${spec.masonry?`
        var lo=0u;var hi=u32(h.z);
        while(hi>lo+1u){
          let k=(lo+hi)/2u;
          if(${tag}[j+4u*k+3u].values.x<=t){lo=k;}else{hi=k;}
        }
        let r=j+4u*lo;let k=j+4u*hi;
        let start=${tag}[r+3u].values.x;
        let s=clamp((t-start)/max(1e-9,${tag}[k+3u].values.x-start),0.,1.);`:`
        let s=clamp((t-h.w)*${f(rate)},0.,h.z);
        let r=j+3u*u32(s);let k=j+3u*min(u32(s)+1u,u32(h.z));`}
        let u=mix(${tag}[r].values,${tag}[k].values,${spec.masonry?"s":"fract(s)"});
        let v=mix(${tag}[r+1u].values,${tag}[k+1u].values,${spec.masonry?"s":"fract(s)"});
        let w=mix(${tag}[r+2u].values,${tag}[k+2u].values,${spec.masonry?"s":"fract(s)"});
        return vec3f(u.w,v.w,w.w)+x.x*u.xyz+x.y*v.xyz+x.z*w.xyz;
      }`;
    drivers.forEach((d,i)=>{
      const fn=name+"Driver"+i,keys=d.path;
      code+="\nfn "+fn+"(t:f32)->vec3f{\n";
      for(let k=1;k<keys.length;k++) {
        const [a,x]=keys[k-1],[b,y]=keys[k];
        code+=`if(t<=${f(b)}){return mix(${vec(x)},${vec(y)},clamp((t-${f(a)})/${f(b-a)},0.,1.));}\n`;
      }
      code+="return "+vec(keys[keys.length-1][1])+";}\n";
      patches[d.name]={cells:[48,24],wrapU:true,position:`swBall(u,v,${fn}(t),vec3f(${f(d.radius)}))`,
        color:"#d49c5b",metal:.82,roughness:.26,...d.paint};
    });
    return {patches,code:code+panelFns,bindings:()=>({[tag]:make(rows,{id:tag,bytes:encode(table)})})};
  }
  /** Read back the first front vertex of every rendered piece in one batch.
   * Supply the surfaces scene and gpuAt(t) inside a rehearse rule. */
  function gpuAudit(t:number,scene:{row:(panel:string,u:number,v:number,i:number)=>number;id:string},
      gpu:{rows:(buffer:string,field:string,indices:number[])=>number[][]}) {
    const offsets=new Map<string,number>();
    const rows=pieces.map(b=>{
      const index=offsets.get(b.panel)??0;
      offsets.set(b.panel,index+b.polygon.length);
      return scene.row(b.panel,0,0,index);
    });
    const read=gpu.rows(scene.id,"p",rows);
    let error=0,detail="";
    need(read.length===pieces.length,"GPU readback size");
    read.forEach(([x,y,z],id)=>{
      const [a,b,c]=point(id,0,t),d=Math.hypot(x-a,y-b,z-c);
      need(Number.isFinite(d),"invalid GPU vertex");
      if(d>error){error=d;detail="GPU corner of piece "+id;}
    });
    return {error,detail};
  }
  /** True SAT overlap in metres at a sampled time, including debris.
   * The default spinning solver is not supported by this diagnostic. */
  function penetration(t:number) {
    need(!!spec.masonry,"penetration requires masonry mode");
    let error=0,detail="";
    const offsets=blocks.map(a=>sub(pose(a.piece.id,t).position,a.piece.center));
    for(let i=0;i<blocks.length;i++){
      const a=blocks[i],low=a.lo[1]+offsets[i][1];
      if(floor-low>error){error=floor-low;detail="floor and "+i;}
      for(let j=i+1;j<blocks.length;j++){
        const b=blocks[j],d=sub(offsets[j],offsets[i]);
        if(d.some((x,k)=>x>=a.hi[k]-b.lo[k]||x<=a.lo[k]-b.hi[k]))continue;
        const q=overlap(pair(a,b),d);
        if(q>error){error=q;detail="pieces "+i+" and "+j;}
      }
    }
    return {error,detail};
  }
  return {pieces:pieces as Fragment[],events,impacts,penetration,settling,at,pose,point,driver,status,audit,gpuAudit,clearance,emissions,surface};
}

// Encode a packed GPU array without constructing a JS object per pose.
function encode(values:Float32Array) {
  const bytes=new Uint8Array(values.buffer), chars="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const chunks:string[]=[];
  let out="";
  for(let i=0;i<bytes.length;i+=3){
    const n=(bytes[i]<<16)|((bytes[i+1]??0)<<8)|(bytes[i+2]??0);
    out+=chars[n>>18]+chars[(n>>12)&63]+(i+1<bytes.length?chars[(n>>6)&63]:"=")+(i+2<bytes.length?chars[n&63]:"=");
    if(out.length>=8192){chunks.push(out);out="";}
  }
  return chunks.join("")+out;
}
