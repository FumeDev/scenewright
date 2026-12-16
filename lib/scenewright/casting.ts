/** Finite-source silhouette sculpture. All geometry in metres, +Y up. */
import type {buffer} from "scenewright";
import type {Patch,SurfacePart} from "scenewright/surfaces";
type V=[number,number,number];
type P=[number,number];
export type Stencil=(x:number,y:number)=>boolean;
export interface CastingMesh {positions:V[]; triangles:V[]}
export interface Receiver {
  /** Finite point light or perspective eye. */
  source:V;
  /** Plane center and physical dimensions. */
  center:V;
  size:P;
  /** Default perpendicular to the source-center line. */
  normal?:V;
  /** Preferred local Y axis. Projected into the plane. */
  up?:V;
}
export interface Silhouette extends Receiver {
  name:string;
  /** Normalized coordinates, [-1,1] on each axis, positive Y up. */
  target:Stencil;
}
export interface CastingSpec {
  center:V;
  /** World-axis aligned design volume. */
  size:V;
  /** Longest grid dimension or explicit XYZ intervals. Default 44. */
  cells?:number|V;
  views:Silhouette[];
  /** Rounding at cone intersections, metres. */
  fillet?:number;
  /** Mesh fairing iterations for organic shapes. Each step rounds fine
   * details. Zero preserves raw intersections. Default 3. */
  relax?:number;
  /** Expand every silhouette by this many metres in sculpture space. */
  bias?:number;
  /** Optional additional sculpting field in world metres, positive inside. */
  stock?:(x:number,y:number,z:number)=>number;
  /** Keep largest component, all components, or add connecting struts.
   * Defaults to largest. Bridges can introduce extra projected material. */
  connect?:"largest"|"all"|"bridge";
  /** Bridge radius in metres. Default 1.35 times the largest cell. */
  bridgeRadius?:number;
  /** Ignore disconnected specks smaller than this many grid samples before bridging. */
  island?:number;
  /** Raster resolution of the input stencil fields. Default 256. */
  resolution?:number;
}
type Paint=Partial<Pick<Patch,"color"|"metal"|"roughness"|"emission"|"coat"|"scatter"|"bump">>;
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,s:number):V=>[a[0]*s,a[1]*s,a[2]*s];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=(a:V)=>Math.sqrt(dot(a,a));
const mix=(a:V,b:V,t:number)=>add(a,mul(sub(b,a),t));
const positive=(x:number)=>Number.isFinite(x)&&x>0;
const clamp=(x:number)=>Math.max(0,Math.min(x,1));
function need(ok:boolean,msg:string){if(!ok)throw Error("casting: "+msg);}
function unit(a:V) {
  const l=norm(a);need(l>1e-9&&positive(l),"invalid direction or parallel axes");return mul(a,1/l);
}
export function receiverPlane(v:Receiver) {
  const rel=sub(v.source,v.center),n=unit(v.normal??rel);
  const depth=dot(rel,n), u=unit(cross(v.up??(Math.abs(n[1])>.999?[0,0,-1]:[0,1,0]),n)),w=cross(n,u);
  need(positive(depth)&&v.size.every(positive)&&v.center.every(Number.isFinite),"plane must face source and have positive size");
  const x=mul(u,2/v.size[0]),y=mul(w,2/v.size[1]);
  const dx=dot(rel,x),dy=dot(rel,y);
  const project=(p:V):V=>{
    const d=sub(p,v.source),f=-dot(n,d)/depth;
    return [dx+dot(x,d)/f,dy+dot(y,d)/f,f];
  };
  const point=(a:number,b:number)=>add(v.center,add(mul(u,a*v.size[0]/2),mul(w,b*v.size[1]/2)));
  return {project,point,u,w,n,depth,dx,dy,x,y};
}
/** Place a virtual receiver behind the object for a perspective camera.
 * Supply the same vertical FOV in degrees and image width / height ratio. */
export function cameraReceiver({eye,aim,fov,roll=0}:{eye:V;aim:V;fov:number;roll?:number},
    aspect:number,far:number,up:V=[0,1,0]):Receiver {
  need(positive(far)&&positive(aspect)&&fov>0&&fov<179,"invalid camera");
  const n=unit(sub(eye,aim)),x=unit(cross(up,n)),y=cross(n,x),a=roll*Math.PI/180;
  const h=2*far*Math.tan(fov*Math.PI/360);
  return {source:eye,center:sub(eye,mul(n,far)),size:[h*aspect,h],normal:n,up:sub(mul(y,Math.cos(a)),mul(x,Math.sin(a)))};
}
/** Even-odd fill of one or more contours. Nested contours form holes. */
export function outline(...loops:readonly (readonly P[])[]):Stencil {
  need(loops.length>0&&loops.every(l=>l.length>=3&&l.every(p=>p.every(Number.isFinite))),"invalid outline");
  return (x,y)=>{
    let inside=false;
    for(const loop of loops)for(let i=0,j=loop.length-1;i<loop.length;j=i++) {
      const [a,b]=loop[i],[c,d]=loop[j];
      if((b>y)!==(d>y)&&x<a+(y-b)*(c-a)/(d-b))inside=!inside;
    }
    return inside;
  };
}

export interface ProjectionOptions {
  /** Move the source while keeping the original receiver fixed. */
  source?:V;
  /** Additional world-space opaque capsules (identical endpoints give spheres). */
  occluders?:{a:V;b:V;radius:number}[];
}
function blocked(a:V,b:V,p:V,q:V,r:number) {
  const u=sub(b,a),v=sub(q,p),w=sub(a,p),uu=dot(u,u),vv=dot(v,v),uv=dot(u,v);
  const uw=dot(u,w),vw=dot(v,w),det=uu*vv-uv*uv;
  let f=det>1e-16?clamp((uv*vw-vv*uw)/det):0;
  const t=vv>0?clamp((f*uv+vw)/vv):0;
  f=clamp((uv*t-uw)/uu);
  const d=sub(add(w,mul(u,f)),mul(v,t));
  return dot(d,d)<=r*r;
}

/** Independent forward projection. Clip real triangles to the open slab
 * between source and receiver, then sample projected triangles at pixel
 * centers. Rows start at the top. Pixels are 0 or 1. */
export function projectMesh(mesh:CastingMesh,view:Receiver,pixels:P=[192,192],options:ProjectionOptions={}) {
  const base=receiverPlane(view),source=options.source??view.source;
  const {project,n,depth}=options.source?receiverPlane({...view,normal:base.n,up:base.w,source}):base;
  const [width,height]=pixels;
  need(pixels.every(i=>Number.isInteger(i)&&positive(i))&&width*height<=16777216,"invalid raster size");
  const mask=new Uint8Array(width*height);
  const z=mesh.positions.map(p=>dot(n,sub(source,p))/depth);
  const xy=(p:V):P=>{const [x,y]=project(p);return [(1+x)*width/2,(1-y)*height/2];};
  const screen=mesh.positions.map(xy);
  function draw([ax,ay]:P,[bx,by]:P,[cx,cy]:P) {
    const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-.5)),x1=Math.min(width-1,Math.floor(Math.max(ax,bx,cx)-.5));
    const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy)-.5)),y1=Math.min(height-1,Math.floor(Math.max(ay,by,cy)-.5));
    const u=bx-ax,v=by-ay,s=cx-ax,t=cy-ay,det=u*t-v*s;
    if(Math.abs(det)<1e-13)return;
    for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++) {
      const x=i+.5-ax,y=j+.5-ay;
      const a=(t*x-s*y)/det,b=(u*y-v*x)/det;
      if(a>=-1e-9&&b>=-1e-9&&a+b<=1+1e-9)mask[j*width+i]=1;
    }
  }
  for(const tri of mesh.triangles) {
    const [i,j,k]=tri,lo=Math.min(z[i],z[j],z[k]),hi=Math.max(z[i],z[j],z[k]);
    if(hi<=1e-7||lo>=1)continue;
    if(lo>=1e-7&&hi<=1){draw(screen[i],screen[j],screen[k]);continue;}
    let poly=tri.map(i=>({p:mesh.positions[i],d:z[i]}));
    for(const edge of [1e-7,1]) {
      const clipped:typeof poly=[];
      for(let a=0;a<poly.length;a++) {
        const p=poly[a],q=poly[(a+1)%poly.length];
        if(edge===1?p.d<=edge:p.d>=edge)clipped.push(p);
        if((p.d-edge)*(q.d-edge)<0)clipped.push({p:mix(p.p,q.p,(edge-p.d)/(q.d-p.d)),d:edge});
      }
      poly=clipped;
    }
    for(let a=2;a<poly.length;a++)draw(xy(poly[0].p),xy(poly[a-1].p),xy(poly[a].p));
  }
  for(const o of options.occluders??[]) {
    need(o.a.every(Number.isFinite)&&o.b.every(Number.isFinite)&&positive(o.radius),"invalid occluder");
    for(let j=0;j<height;j++)for(let i=0;i<width;i++) {
      const id=j*width+i;
      if(!mask[id]&&blocked(base.point(2*(i+.5)/width-1,1-2*(j+.5)/height),source,o.a,o.b,o.radius))mask[id]=1;
    }
  }
  return mask;
}
export function silhouetteScore(mesh:CastingMesh,v:Silhouette,pixels:P=[192,192],options:ProjectionOptions={}) {
  const [w,h]=pixels,mask=projectMesh(mesh,v,pixels,options),diff=new Int8Array(w*h);
  let hit=0,miss=0,spill=0;
  for(let j=0;j<h;j++)for(let i=0;i<w;i++) {
    const id=j*w+i,want=v.target(2*(i+.5)/w-1,1-2*(j+.5)/h);
    if(want&&mask[id])hit++;
    else if(want){miss++;diff[id]=-1;}
    else if(mask[id]){spill++;diff[id]=1;}
  }
  return {name:v.name,iou:hit/(hit+miss+spill||1),recall:hit/(hit+miss||1),
    precision:hit/(hit+spill||1),hit,miss,spill,mask,diff,pixels};
}

// Signed chamfer distance to a sampled stencil. Add a border to close
// contours at the edge of the receiver. Positive within the silhouette.
function cone(view:Silhouette,res:number) {
  const {n,depth,x,y,dx,dy}=receiverPlane(view),w=res+2;
  const inside=new Uint8Array(w*w),d=new Float64Array(w*w).fill(Infinity);
  const sx=view.size[0]/res,sy=view.size[1]/res,diag=Math.hypot(sx,sy);
  for(let j=1;j<=res;j++)for(let i=1;i<=res;i++)
    if(view.target((2*i-1)/res-1,(2*j-1)/res-1))inside[j*w+i]=1;
  need(inside.some(Boolean),"empty stencil "+view.name);
  for(let i=0;i<w*w;i++) {
    if(i%w&&inside[i]!==inside[i-1]){d[i]=Math.min(d[i],sx/2);d[i-1]=Math.min(d[i-1],sx/2);}
    if(i>=w&&inside[i]!==inside[i-w]){d[i]=Math.min(d[i],sy/2);d[i-w]=Math.min(d[i-w],sy/2);}
  }
  for(let k=0;k<2;k++) for(let s=0;s<w*w;s++) {
    const i=k?w*w-1-s:s,a=k?1:-1,b=k?w:-w;
    const col=i%w;
    if(col+a>=0&&col+a<w)d[i]=Math.min(d[i],d[i+a]+sx);
    if(i+b>=0&&i+b<d.length) {
      d[i]=Math.min(d[i],d[i+b]+sy);
      if(col>0)d[i]=Math.min(d[i],d[i+b-1]+diag);
      if(col+1<w)d[i]=Math.min(d[i],d[i+b+1]+diag);
    }
  }
  for(let i=0;i<d.length;i++)if(!inside[i])d[i]*=-1;
  const [px,py,pz]=view.source;
  return (a:number,b:number,c:number)=>{
    a-=px;b-=py;c-=pz;
    const z=-(a*n[0]+b*n[1]+c*n[2])/depth;
    if(z<=0||z>=1)return -Math.abs(depth*(z<=0?z:1-z))-.001;
    const u=.5+res*.5*(1+dx+(a*x[0]+b*x[1]+c*x[2])/z);
    const v=.5+res*.5*(1+dy+(a*y[0]+b*y[1]+c*y[2])/z);
    const i=Math.max(0,Math.min(w-2,Math.floor(u))),j=Math.max(0,Math.min(w-2,Math.floor(v)));
    const s=clamp(u-i),t=clamp(v-j),q=j*w+i;
    const dist=(1-t)*((1-s)*d[q]+s*d[q+1])+t*((1-s)*d[q+w]+s*d[q+w+1]);
    return z*(dist-sx*Math.abs(u-i-s)-sy*Math.abs(v-j-t));
  };
}

/** Inspect an indexed mesh independently of the design grid. */
export function castingAudit(mesh:CastingMesh) {
  const {positions,triangles}=mesh,n=positions.length;
  const parent=Int32Array.from({length:n},(_,i)=>i);
  function root(i:number) {
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}
    return i;
  }
  const edges=new Map<number,number>();
  let volume=0,area=0,degenerate=0;
  for(const face of triangles) {
    need(face.length===3&&face.every(i=>Number.isInteger(i)&&i>=0&&i<n),"invalid triangle");
    const [a,b,c]=face.map(i=>positions[i]),normal=cross(sub(b,a),sub(c,a));
    const size=norm(normal);
    if(!positive(size))degenerate++;
    area+=size/2;volume+=dot(a,normal)/6;
    for(let j=0;j<3;j++) {
      const x=face[j],y=face[(j+1)%3],id=Math.min(x,y)*n+Math.max(x,y);
      parent[root(x)]=root(y);
      edges.set(id,(edges.get(id)??0)+(x<y?1:65536));
    }
  }
  let boundary=0,nonmanifold=0,reversed=0;
  for(const c of edges.values()) {
    const a=c%65536,b=Math.floor(c/65536);
    if(a+b===1)boundary++;
    else if(a+b!==2)nonmanifold++;
    else if(a!==b)reversed++;
  }
  let shells=0;
  for(let i=0;i<n;i++)if(parent[i]===i)shells++;
  return {shells,boundary,nonmanifold,reversed,degenerate,volume,area,
    closed:triangles.length>0&&!boundary&&!nonmanifold&&!reversed&&!degenerate};
}

/** Intersect perspective cones and extract their rounded visual hull.
 * Cells are split into six consistently oriented tetrahedra; all incident
 * triangles share crossings. Use report() to measure the finished mesh. */
export function casting(spec:CastingSpec) {
  const {center,size,cells=44,resolution=256,views,connect="largest",bias=0,stock}=spec;
  need(size.every(positive)&&center.every(Number.isFinite)&&views.length>0&&
    new Set(views.map(v=>v.name)).size===views.length&&Number.isInteger(resolution)&&resolution>=16&&
    resolution<=2048&&Number.isFinite(bias),"invalid bounds, resolution or view names");
  const dims=typeof cells==="number"?size.map(s=>Math.max(4,Math.round(s*cells/Math.max(...size)))):cells;
  const [nx,ny,nz]=dims.map(d=>d+2),stride=nx*ny,total=stride*nz;
  need(dims.every(d=>d>=4&&Number.isInteger(d))&&total<=4500000,"invalid grid; use 4+ cells and at most 4.5M samples");
  const [sx,sy,sz]=size.map((s,i)=>s/dims[i]),step=Math.max(sx,sy,sz);
  const min=size.map((s,i)=>center[i]-s*.5) as V;
  const [x0,y0,z0]=[min[0]-sx*.5,min[1]-sy*.5,min[2]-sz*.5];
  const pos=(i:number):V=>[x0+sx*(i%nx),y0+sy*(Math.floor(i/nx)%ny),z0+sz*Math.floor(i/stride)];
  const index=([x,y,z]:V)=>Math.round((x-x0)/sx)+nx*Math.round((y-y0)/sy)+stride*Math.round((z-z0)/sz);
  const fields=views.map(v=>cone(v,resolution)),field=new Float64Array(total);
  const fillet=spec.fillet??step*1.4,radius=spec.bridgeRadius??step*1.35;
  need(Number.isFinite(fillet)&&fillet>=0&&positive(radius),"invalid fillet or bridge size");
  // Smooth minimum only changes points within the fillet of a seam.
  const rounded=(x:number,y:number)=>{
    if(!fillet)return Math.min(x,y);
    const d=Math.max(0,fillet-Math.abs(x-y));
    return Math.min(x,y)-d*d/(4*fillet);
  };
  for(let k=0;k<nz;k++)for(let j=0;j<ny;j++)for(let i=0;i<nx;i++) {
    const x=x0+i*sx,y=y0+j*sy,z=z0+k*sz;
    let d=Math.min(sx*(Math.min(i,nx-1-i)-.5),sy*(Math.min(j,ny-1-j)-.5),sz*(Math.min(k,nz-1-k)-.5));
    for(const f of fields)d=rounded(d,f(x,y,z)+bias);
    if(stock)d=rounded(d,stock(x,y,z));
    need(Number.isFinite(d),"non-finite stock field");
    field[k*stride+j*nx+i]=d;
  }

  const incident=[1,nx,stride,nx+1,stride+1,stride+nx,stride+nx+1];
  const offsets=incident.concat(incident.map(x=>-x));
  function islands(level:number) {
    const seen=new Uint8Array(total),out:number[][]=[];
    for(let i=0;i<total;i++)if(field[i]>level&&!seen[i]) {
      const q=[i];seen[i]=1;
      for(let h=0;h<q.length;h++)for(const delta of offsets) {
        const j=q[h]+delta;
        if(!seen[j]&&field[j]>level){q.push(j);seen[j]=1;}
      }
      out.push(q);
    }
    return out.sort((a,b)=>b.length-a.length);
  }
  const groups=islands(0),initial=groups.length;
  const bridges:{a:V;b:V;radius:number}[]=[];
  if(groups.length>1&&connect!=="all") {
    const main=groups[0].slice();
    for(const group of groups.slice(1)) {
      if(connect==="largest"||group.length<(spec.island??4)) {
        for(const i of group)field[i]=-Math.max(field[i],step*.25);
        continue;
      }
      need(bridges.length<128,"too many bridges; raise island or change the silhouettes");
      // Seed a sparse search for a short strut, preferring routes near
      // existing visual cones. Refine the endpoint against full grids.
      let best=Infinity,a=pos(main[0]),b=pos(group[0]);
      function cost(p:V,q:V) {
        const length=norm(sub(p,q));
        if(length>=best)return Infinity;
        let penalty=0;
        for(let i=1;i<8;i++)penalty+=Math.max(0,-field[index(mix(p,q,i/8))]);
        return length+penalty*.6;
      }
      for(let i=0;i<main.length;i+=Math.ceil(main.length/128)) {
        const p=pos(main[i]);
        for(let j=0;j<group.length;j+=Math.ceil(group.length/96)) {
          const q=pos(group[j]),d=cost(p,q);
          if(d<best){best=d;a=p;b=q;}
        }
      }
      for(const id of main){const p=pos(id),d=cost(p,b);if(d<best){best=d;a=p;}}
      for(const id of group){const q=pos(id),d=cost(a,q);if(d<best){best=d;b=q;}}
      const delta=sub(b,a),len2=dot(delta,delta);
      bridges.push({a,b,radius});
      const grid=[sx,sy,sz],origin=[x0,y0,z0],limits=[nx,ny,nz];
      const low=a.map((p,i)=>Math.max(1,Math.floor((Math.min(p,b[i])-radius-step-origin[i])/grid[i])));
      const high=a.map((p,i)=>Math.min(limits[i]-2,Math.ceil((Math.max(p,b[i])+radius+step-origin[i])/grid[i])));
      for(let z=low[2];z<=high[2];z++)for(let y=low[1];y<=high[1];y++)for(let x=low[0];x<=high[0];x++) {
        const id=x+y*nx+z*stride,p=pos(id);
        const d=radius-norm(sub(p,mix(a,b,clamp(dot(sub(p,a),delta)/len2))));
        if(d> -step)field[id]=Math.max(field[id],d);
      }
      for(const id of group)main.push(id);
    }
  }

  const positions:V[]=[],triangles:V[]=[],edges=new Map<number,number>();
  // Keep the zero set off grid vertices so all crossed edges have a
  // nonzero length on either side, even with grid-aligned silhouettes.
  for(let i=0;i<total;i++)if(Math.abs(field[i])<step*1e-5)field[i]=field[i]>0?step*1e-5:-step*1e-5;
  function edge(a:number,b:number) {
    const id=Math.min(a,b)*total+Math.max(a,b),existing=edges.get(id);
    if(existing!==undefined)return existing;
    const t=field[a]/(field[a]-field[b]);
    edges.set(id,positions.length);
    positions.push(mix(pos(a),pos(b),t));
    return positions.length-1;
  }
  function face(a:number,b:number,c:number,dir:V) {
    const p=positions[a],q=positions[b],r=positions[c];
    triangles.push(dot(cross(sub(q,p),sub(r,p)),dir)>0?[a,b,c]:[a,c,b]);
  }
  const patterns=[[1,nx],[nx,1],[1,stride],[stride,1],[nx,stride],[stride,nx]];
  for(let z=0;z<nz-1;z++)for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++) {
    const i=x+y*nx+z*stride,positive=field[i]>0;
    let cut=false;
    for(const d of incident)if((field[i+d]>0)!==positive){cut=true;break;}
    if(!cut)continue;
    for(const [a,b] of patterns) {
      const inside:number[]=[],outside:number[]=[];
      for(const v of [i,i+a,i+a+b,i+1+nx+stride])(field[v]>0?inside:outside).push(v);
      if(!inside.length||!outside.length)continue;
      const dir=sub(pos(outside[0]),pos(inside[0]));
      if(inside.length===2) {
        const [p,q]=inside,[r,s]=outside;
        const u=edge(p,r),v=edge(q,r),w=edge(q,s),h=edge(p,s);
        face(u,v,w,dir);face(u,w,h,dir);
      } else {
        const [single,other]=inside.length===1?[inside,outside]:[outside,inside];
        face(edge(single[0],other[0]),edge(single[0],other[1]),edge(single[0],other[2]),dir);
      }
    }
  }
  // Fair the irregular tetrahedral crossings. Use simultaneous updates
  // to avoid an ordering bias. Freeze vertices on a would-be folded face.
  const relax=spec.relax??3;
  need(Number.isInteger(relax)&&relax>=0&&relax<=30,"relax must be 0..30");
  if(relax>0) {
    const fan=positions.map(():number[]=>[]);
    for(const [a,b,c] of triangles){fan[a].push(b);fan[b].push(c);fan[c].push(a);}
    for(let iter=0;iter<relax;iter++) {
      const next=positions.map((p,i)=>{
        const adj=fan[i];
        let x=0,y=0,z=0;
        for(const j of adj){const q=positions[j];x+=q[0];y+=q[1];z+=q[2];}
        return mix(p,mul([x,y,z],1/adj.length),.48);
      });
      let changed=true;
      while(changed) {
        changed=false;
        for(const [a,b,c] of triangles) {
          if(positions[a]===next[a]&&positions[b]===next[b]&&positions[c]===next[c])continue;
          const before=cross(sub(positions[b],positions[a]),sub(positions[c],positions[a]));
          const after=cross(sub(next[b],next[a]),sub(next[c],next[a]));
          if(dot(before,after)<=0){next[a]=positions[a];next[b]=positions[b];next[c]=positions[c];changed=true;}
        }
      }
      for(let i=0;i<next.length;i++)positions[i]=next[i];
    }
  }
  const mesh={positions,triangles};
  /** Forward projection of the final triangles, including bridges, and
   * sampled obstruction diagnoses for up to 32 missing pixels per view. */
  function report(pixels:P=[192,192]) {
    const scores=views.map(v=>{
      const score=silhouetteScore(mesh,v,pixels);
      let samples=0,missing=0;
      const conflicts:Record<string,number>=Object.create(null);
      let worstGap=0,witness:P|undefined;
      for(let i=0;i<score.diff.length;i++)if(score.diff[i]<0){
        if(missing++%Math.ceil(score.miss/32)!==0)continue;
        const x=2*(i%pixels[0]+.5)/pixels[0]-1,y=1-2*(Math.floor(i/pixels[0])+.5)/pixels[1];
        const {margin,blocker}=explain(v.name,x,y);
        samples++;
        if(margin<0) {
          conflicts[blocker]=(conflicts[blocker]??0)+1;
          if(-margin>worstGap){worstGap=-margin;witness=[x,y];}
        }
      }
      return {...score,samples,conflicts,worstGap,witness};
    });
    return {views:scores,worst:Math.min(...scores.map(s=>s.iou)),audit:castingAudit(mesh),
      initial,components:islands(0).length,bridges};
  }
  /** Sample a target ray through the box. Best signed clearance (m)
   * in the other cones before rounding and bridges. A negative value
   * indicates a likely conflict at this resolution, not a proof. */
  function explain(name:string,x:number,y:number,samples=256) {
    const i=views.findIndex(v=>v.name===name);
    need(i>=0&&Number.isInteger(samples)&&samples>1&&samples<=65536,"unknown view or invalid samples");
    const view=views[i],ray=sub(receiverPlane(view).point(x,y),view.source);
    let best=-Infinity,at:V|undefined,blocker="";
    for(let k=0;k<=samples;k++) {
      const p=add(view.source,mul(ray,k/samples));
      let margin=Infinity,limit="bounds";
      for(let a=0;a<3;a++)margin=Math.min(margin,p[a]-min[a],min[a]+size[a]-p[a]);
      if(stock) {
        const d=stock(...p);
        if(d<margin){margin=d;limit="stock";}
      }
      fields.forEach((fn,j)=>{
        if(i!==j) {
          const d=fn(...p)+bias;
          if(d<margin){margin=d;limit=views[j].name;}
        }
      });
      if(margin>best){best=margin;at=p;blocker=limit;}
    }
    return {target:view.target(x,y),margin:best,point:at!,blocker};
  }
  /** Number of connected grid cores remaining after a field inset.
   * Use as a thin-neck warning, not a manufacturing certificate. */
  function cores(inset:number) {
    need(inset>=0&&Number.isFinite(inset),"invalid inset");
    return islands(inset).map(g=>g.length);
  }
  function surface(make:typeof buffer,options:CastOptions={}) {
    const {receivers,...rest}=options;
    need(Object.keys(receivers??{}).every(k=>views.some(v=>v.name===k)),"unknown receiver");
    const walls=views.filter(v=>receivers?.[v.name]!==undefined).map(v=>({...v,...receivers![v.name]}));
    return shadowPart(make,mesh,{...rest,walls});
  }
  return {mesh,report,explain,cores,bridges,surface};
}

/** Values in strings are WGSL expressions evaluated in the receiver
 * material (t seconds, w world position). The physical source defaults
 * to the design eye. Capsule endpoints are centers of their end spheres. */
export interface Lamp {
  color?:string;
  power?:number|string;
  position?:V|string;
  occluders?:{a:V|string;b:V|string;radius:number|string}[];
}
export interface CastOptions {
  /** WGSL prefix and sculpture patch name. Default "cast". */
  name?:string;
  material?:Paint;
  /** Add a lit plane per listed view. Each has an independent beam.
   * Omit virtual camera views. Keys must be names of design views. */
  receivers?:Record<string,Lamp>;
}

// Preorder hierarchy. Each node has a skip offset to jump over the
// full subtree on a miss. Leaves inline up to six real triangles.
function hierarchy(mesh:CastingMesh) {
  need(mesh.triangles.length>0,"no surface: check views, bounds or target overlap");
  const ids=mesh.triangles.map((_,i)=>i);
  const centers=mesh.triangles.map(([a,b,c])=>mul(add(add(mesh.positions[a],mesh.positions[b]),mesh.positions[c]),1/3));
  const data:number[]=[];
  function split(start:number,end:number) {
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(let j=start;j<end;j++)for(const i of mesh.triangles[ids[j]]) {
      const v=mesh.positions[i];
      for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],v[k]);hi[k]=Math.max(hi[k],v[k]);}
    }
    const x=data.length,leaf=end-start<=6;
    data.push(...lo,0,...hi,leaf?end-start:0);
    if(leaf) {
      for(let j=start;j<end;j++) {
        const [a,b,c]=mesh.triangles[ids[j]],p=mesh.positions[a];
        data.push(...p,0,...sub(mesh.positions[b],p),0,...sub(mesh.positions[c],p),0);
      }
    } else {
      let axis=0;
      for(let k=1;k<3;k++)if(hi[k]-lo[k]>hi[axis]-lo[axis])axis=k;
      const order=ids.slice(start,end).sort((a,b)=>centers[a][axis]-centers[b][axis]);
      for(let i=start;i<end;i++)ids[i]=order[i-start];
      const mid=(start+end)>>1;
      split(start,mid);split(mid,end);
    }
    data[x+3]=data.length/4;
  }
  split(0,ids.length);
  need(data.length<=16777216,"ray hierarchy over 64 MiB; reduce cells");
  return Float32Array.from(data);
}
const scalar=(x:number|string)=>typeof x==="string"?"("+x+")":x.toExponential(9);
const vec=(v:V|string)=>typeof v==="string"?"("+v+")":"vec3f("+v.map(scalar).join(",")+")";

/** Add a static indexed sculpture and physically projected shadows to
 * surfaces({parts:[...]}) without any design stencil. The WGSL function
 * NAMEVisibility(a,b) returns 1 for a clear finite segment, 0 if blocked.
 * NAMECapsule(a,b,p,q,r) returns 0 if the capsule blocks the segment.
 * The two endpoints can vary per pixel/frame. Only the mesh is static. */
export function shadowPart(make:typeof buffer,mesh:CastingMesh,
    {name="cast",material,walls=[]}:{name?:string;material?:Paint;walls?:(Receiver&Lamp&{name:string})[]}={}):SurfacePart {
  need(/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name),"invalid shader prefix");
  const tag=name+"Tree",tree=hierarchy(mesh);
  const patches:Record<string,Patch>={
    [name]:{cells:[1,1],rest:mesh.positions,mesh:{triangles:mesh.triangles},position:"p",
      color:"#b58a50",metal:.76,roughness:.3,...material}
  };
  let code=`
    struct ${name}Node { value:vec4f }
    var<storage,read> ${tag}:array<${name}Node>;
    fn ${name}Visibility(a:vec3f,b:vec3f)->f32 {
      let d=b-a;
      let inv=1./select(d,vec3f(1e-18),abs(d)<vec3f(1e-18));
      var j=0u;
      while(j<${tree.length/4}u){
        let low=${tag}[j].value;
        let high=${tag}[j+1u].value;
        let lo=(low.xyz-a-vec3f(1e-6))*inv;
        let hi=(high.xyz-a+vec3f(1e-6))*inv;
        let p=min(lo,hi);let q=max(lo,hi);
        let entry=max(0.,max(p.x,max(p.y,p.z)));
        let exitTime=min(1.,min(q.x,min(q.y,q.z)));
        if(entry>exitTime){j=u32(low.w);continue;}
        j+=2u;
        for(var i=0u;i<u32(high.w);i++){
          let offset=a-${tag}[j].value.xyz;
          let e=${tag}[j+1u].value.xyz;
          let f=${tag}[j+2u].value.xyz;
          j+=3u;
          let g=cross(d,f);
          let det=dot(e,g);
          if(abs(det)<1e-16){continue;}
          let u=dot(offset,g)/det;
          if(u<0.||u>1.){continue;}
          let h=cross(offset,e);
          let v=dot(d,h)/det;
          let t=dot(f,h)/det;
          if(v>=0.&&u+v<=1.&&t>.000001&&t<.999999){return 0.;}
        }
      }
      return 1.;
    }
    fn ${name}Capsule(a:vec3f,b:vec3f,p:vec3f,q:vec3f,r:f32)->f32{
      let u=b-a;let v=q-p;let w=a-p;
      let uu=max(dot(u,u),1e-18);let vv=max(dot(v,v),1e-18);
      let uv=dot(u,v);let uw=dot(u,w);let vw=dot(v,w);
      let det=uu*vv-uv*uv;
      var s=clamp((uv*vw-vv*uw)/max(det,1e-18),0.,1.);
      let k=clamp((uv*s+vw)/vv,0.,1.);
      s=clamp((uv*k-uw)/uu,0.,1.);
      let delta=w+s*u-k*v;
      return select(0.,1.,dot(delta,delta)>r*r);
    }`;
  walls.forEach((wall,i)=>{
    const {u,w,n,depth}=receiverPlane(wall),fn=name+"Lamp"+i;
    need(!Object.hasOwn(patches,wall.name),"duplicate patch "+wall.name);
    const extra=(wall.occluders??[]).map(o=>`*${name}Capsule(p,l,${vec(o.a)},${vec(o.b)},${scalar(o.radius)})`).join("");
    code+=`
      fn ${fn}(p:vec3f,t:f32)->f32{
        let l=${vec(wall.position??wall.source)};
        let d=l-p;
        let light=max(0.,dot(swSafe(d),${vec(n)}))*${scalar(wall.power??depth*depth)}/max(dot(d,d),1e-10);
        return light*${name}Visibility(p,l)${extra};
      }`;
    patches[wall.name]={cells:[1,1],position:`swPlane(u,v,${vec(wall.center)},${vec(mul(u,wall.size[0]))},${vec(mul(w,wall.size[1]))})`,
      color:wall.color??"#f3e5c8",roughness:.94,emission:fn+"(w,t)"};
  });
  return {patches,code,bindings:()=>({[tag]:make(tree.length/4,{id:tag,bytes:encode(tree)})})};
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
