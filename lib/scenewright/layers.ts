/** Finite stock for paper(). The neutral sheet defines the crease pattern.
 * Planar leaves keep their actual gauge, separate skins carry material UVs,
 * and short cylindrical strips bridge the displaced hinge axes. */
import {buffer,videoInfo} from "scenewright";
import {paper,type PaperOptions} from "scenewright/paper";
import {meshPatch,type SurfacePart,type Patch} from "scenewright/surfaces";
import {puppet} from "scenewright/puppet";

type V=[number,number,number];
type UV=[number,number];
type Stock=string|Pick<Patch,"color"|"roughness"|"metal"|"sheen"|"scatter"|"bump"|"coat"|"anisotropy"|"anisotropyAngle"|"paintCode"|"paintSetup"|"emission">;
type Sheet=ReturnType<typeof paper>;
export interface LayerOptions extends PaperOptions{
  /** Gauge in metres. The initial center is the midplane. */
  thickness:number;
  /** Separation of successive skins in a compressed stack. Defaults to 4% of gauge. */
  gap?:number;
  /** Arc resolution across each crease. */
  segments?:number;
  name?:string;
  /** Hex sRGB or a surface material with WGSL expressions in u,v. */
  front?:Stock;
  back?:Stock;
  edge?:Stock;
}
export interface PaperAnchor{
  uv:UV;
  /** 1 is the original +Y coating, -1 the reverse. */
  side?:1|-1;
  /** Select an incident panel explicitly when on a crease. */
  panel?:number;
}
const zero=():V=>[0,0,0];
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,s:number):V=>[a[0]*s,a[1]*s,a[2]*s];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const len=(p:V)=>Math.hypot(...p);
const unit=(p:V)=>{const l=len(p);if(!(l>1e-14))throw Error("layers: collapsed edge");return mul(p,1/l);};
const mean=(p:V[])=>mul(p.reduce(add),1/p.length);
const mix=(a:V,b:V,u:number)=>add(a,mul(sub(b,a),u));
const normal=(p:V[])=>unit(cross(sub(p.at(-1)!,p[0]),sub(p[1],p[0])));
const area=(a:UV,b:UV,c:UV)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const spin=(p:V,a:V,e:V,r:number)=>{
  const q=sub(p,a),c=Math.cos(r);
  return add(a,add(mul(q,c),add(mul(cross(e,q),Math.sin(r)),mul(e,dot(e,q)*(1-c)))));
};
const good=(p:V)=>p?.length===3&&p.every(Number.isFinite);
const smooth=(u:number)=>u*u*(3-2*u);
type Link={panel:number;from:number;to:number;other?:number};
function links({faces,uvs}:Sheet){
  // A flap-only split can end at the middle of an uncut neighbouring edge.
  // Split that boundary for stitching without changing panel identity.
  const map=new Map<string,Link>();
  const rings=faces.map((face,panel)=>face.flatMap((a,i)=>{
    const b=face[(i+1)%face.length],p=uvs[a],q=uvs[b];
    const k=Math.abs(q[0]-p[0])>Math.abs(q[1]-p[1])?0:1;
    const f=(v:UV)=>(v[k]-p[k])/(q[k]-p[k]);
    const row=uvs.flatMap((v,id)=>Math.abs(area(p,q,v))<1e-11&&f(v)>1e-10&&f(v)<1-1e-10?[id]:[]);
    row.sort((x,y)=>f(uvs[x])-f(uvs[y]));
    const all=[a,...row,b];
    for(let j=1;j<all.length;j++){
      const from=all[j-1],to=all[j],key=[Math.min(from,to),Math.max(from,to)].join("/");
      const l=map.get(key);
      if(!l)map.set(key,{from,to,panel});
      else if(l.other!==undefined||l.to!==from)throw Error("layers: non-manifold seam at "+key);
      else l.other=panel;
    }
    return all.slice(0,-1);
  }));
  return {rings,seams:[...map.values()]};
}

function schedule([a,b]:UV,fps:number){
  const n=Math.ceil((b-a)*fps);
  if(!(b>=a&&fps>0&&Number.isSafeInteger(n)&&n<1e6))throw Error("layers: check time range and fps");
  return Array.from({length:n+1},(_,i)=>Math.min(b,a+i/fps));
}

// Intersection polygon of two convex, coplanar panels. Use an interior
// witness to distinguish which leaf approached from above, even if a
// neighbouring panel's centroid is outside the actual overlap.
function witness(a:V[],b:V[]){
  const n=normal(b);
  let v=a;
  for(let i=0;i<b.length&&v.length;i++){
    const e=cross(sub(b[(i+1)%b.length],b[i]),n);
    const d=v.map(p=>dot(sub(p,b[i]),e)),out:V[]=[];
    v.forEach((p,j)=>{
      const k=(j+1)%v.length;
      if(d[j]>=0)out.push(p);
      if(d[j]*d[k]<0)out.push(mix(p,v[k],d[j]/(d[j]-d[k])));
    });
    v=out;
  }
  return v.length?mean(v):undefined;
}

// Translate, never deform, the finite plates of an analytic collapse.
// A shared hinge has a natural separating direction along the bisector
// of its two inward tangents. At corner contacts choose the cheapest
// admissible separating axis of the zero-gauge panels. Project onto the
// resulting linear inequalities. The stock audit checks the result.
function relax(panels:V[][],shifts:V[],pitch:number){
  const n=panels.map(normal),mid=panels.map(mean);
  const axes=panels.map((p,i)=>{
    const edges=p.map((a,j)=>unit(sub(p[(j+1)%p.length],a)));
    return [...edges,n[i]];
  });
  const constraints:{i:number;j:number;dir:V;gap:number}[]=[];
  for(let j=0;j<panels.length;j++)for(let i=0;i<j;i++){
    const a=panels[i],b=panels[j],delta=sub(shifts[j],shifts[i]);
    const joint=a.filter(p=>b.some(q=>len(sub(q,p))<1e-10));
    let best=Infinity,dir=zero(),gap=0;
    const candidates:{axis:V;cost:number}[]=[];
    function consider(e:V){
      if(len(e)<1e-9)return;
      e=unit(e);
      const x=a.map(p=>dot(p,e)),y=b.map(p=>dot(p,e));
      const r=.5*pitch*(Math.abs(dot(e,n[i]))+Math.abs(dot(e,n[j])));
      for(const sign of [1,-1]){
        const d=sign>0?Math.max(...x)-Math.min(...y):Math.max(...y)-Math.min(...x);
        if(d>1e-10)continue;
        const shift=d+r-dot(delta,e)*sign;
        candidates.push({axis:mul(e,sign),cost:shift});
        if(shift<best){best=shift;dir=mul(e,sign);gap=d+r;}
      }
    }
    if(joint.length===2){
      const e=unit(sub(joint[1],joint[0]));
      const inward=(p:V)=>{
        const d=sub(p,joint[0]);
        return unit(sub(d,mul(e,dot(d,e))));
      };
      consider(sub(inward(mid[j]),inward(mid[i])));
    }
    if(best===Infinity){
      consider(n[i]);consider(n[j]);
      for(const u of axes[i])for(const v of axes[j])consider(cross(u,v));
      for(const u of axes[i])consider(cross(u,n[i]));
      for(const v of axes[j])consider(cross(v,n[j]));
    }
    if(best===Infinity||best < -8*pitch)continue;
    // A cone of valid axes may share a corner. Blend near-ties so a
    // moving apex never jumps to the opposite side of that cone.
    if(candidates.length>1){
      const v=candidates.reduce((p,c)=>add(p,mul(c.axis,Math.exp((best-c.cost)*7/pitch))),zero());
      if(len(v)>1e-9){
        dir=unit(v);
        gap=Math.max(...a.map(p=>dot(p,dir)))-Math.min(...b.map(p=>dot(p,dir)))+
          .5*pitch*(Math.abs(dot(dir,n[i]))+Math.abs(dot(dir,n[j])));
      }
    }
    constraints.push({i,j,dir,gap});
  }
  for(let k=0;k<80;k++){
    let worst=0;
    for(const {i,j,dir,gap} of constraints){
      const err=gap-dot(sub(shifts[j],shifts[i]),dir);
      if(err<=0)continue;
      const d=mul(dir,err*.5);
      shifts[i]=sub(shifts[i],d);
      shifts[j]=add(shifts[j],d);
      worst=Math.max(worst,err);
    }
    if(worst<1e-10)break;
  }
  return shifts;
}

/** Relative order at a closed analytic base. Unit heights increase toward
 * the positive dominant world axis. A pair of already coincident sink
 * leaves inherits the orientation of the earlier book fold. */
function baseOrder(sheet:Sheet,opts:LayerOptions,pitch:number):(t:number)=>V[]{
  const {base}=opts,{faces,uvs}=sheet;
  const empty=()=>faces.map(zero);
  if(!base)return empty;
  if(opts.folds?.length){
    // Child subdivisions inherit one common offset until the new hinge
    // turns. Do not let future creases split a leaf during the collapse.
    const bare={...opts,folds:[],turns:[]};
    const prior=paper(bare),parent=baseOrder(prior,bare,pitch);
    const indices=faces.map(f=>{
      const p=[0,1].map(k=>f.reduce((s,j)=>s+uvs[j][k],0)/f.length) as UV;
      const index=prior.faces.findIndex(g=>g.every((j,k)=>area(prior.uvs[j],prior.uvs[g[(k+1)%g.length]],p)>=-1e-10));
      if(index<0)throw Error("layers: lost base panel at "+p);
      return index;
    });
    return t=>{
      const offsets=parent(t);
      return indices.map(j=>offsets[j]);
    };
  }
  const sample=(close:number)=>{
    const source=paper({size:opts.size,center:opts.center,base:{...base,close}}).plan.source;
    return faces.map(f=>f.map(i=>source(uvs[i],base.during[1])));
  };
  const end=sample(1),near=sample(.98);
  const n=normal(end[0]);
  const largest=n.reduce((a,b)=>Math.abs(a)>Math.abs(b)?a:b);
  const ref=mul(n,Math.sign(largest));
  const coplanar=end.every(poly=>poly.every(p=>Math.abs(dot(ref,sub(p,end[0][0])))<1e-8));
  if(!coplanar)throw Error("layers: this base has no single flat stack. Use paper() for neutral geometry");
  const high=faces.map(()=>new Set<number>());
  const place=(v:V[],q:V)=>{
    const a=normal(v);
    return dot(a,sub(v[0],q))/dot(a,ref);
  };
  for(let j=0;j<faces.length;j++)for(let i=0;i<j;i++){
    const q=witness(end[i],end[j]);
    if(!q)continue;
    // Exclude point and line contacts, which impose no stack order.
    const onEdge=(p:V[])=>p.some((a,k)=>len(cross(sub(a,q),unit(sub(p[(k+1)%p.length],a))))<1e-10);
    if(onEdge(end[i])||onEdge(end[j]))continue;
    let d=place(near[i],q)-place(near[j],q);
    if(Math.abs(d)<1e-9&&base.kind==="sink")d=-dot(normal(end[i]),ref);
    if(Math.abs(d)<1e-9)throw Error("layers: no unique closure order for base panels "+i+" and "+j);
    high[d>0?i:j].add(d>0?j:i);
  }
  const ranks=faces.map(()=>-1),busy=new Set<number>();
  function level(i:number):number{
    if(ranks[i]>=0)return ranks[i];
    if(busy.has(i))throw Error("layers: cyclic layer order at base panel "+i);
    busy.add(i);
    ranks[i]=Math.max(0,...[...high[i]].map(j=>level(j)+1));
    busy.delete(i);
    return ranks[i];
  }
  faces.forEach((_,i)=>level(i));
  const close=base.close??1;
  return (t:number)=>{
    const u=Math.min(1,Math.max(0,(t-base.during[0])/(base.during[1]-base.during[0])));
    const k=typeof close==="function"?close(u):close*smooth(u);
    if(k===0)return empty();
    if(k===1)return ranks.map(r=>mul(ref,pitch*r));
    const pose=faces.map(f=>f.map(i=>sheet.plan.source(uvs[i],t)));
    const split=(base.kind==="squash"||base.kind==="petal"||base.kind==="sink")?(base.prepare??.4):0;
    const v=smooth(Math.max(0,(k-split)/(1-split)));
    const offsets=ranks.map((r,i)=>{
      const seed=mean(faces[i].map(j=>[uvs[j][0]-.5,0,uvs[j][1]-.5] as V));
      let prior=zero();
      if(base.kind==="sink"&&seed[0]*(base.side??1)<0){
        const a=Math.PI*smooth(Math.min(1,k/split));
        prior=k<=split?[-(base.side??1)*pitch*.5*Math.sin(a),pitch*.5*(1-Math.cos(a)),0]:
          mul(normal(pose[i]),-pitch);
      }
      if(base.kind==="squash"||base.kind==="petal"){
        prior=[0,0,Math.sign(seed[2])*.5*pitch*Math.sin(.5*Math.PI*smooth(Math.min(1,k/split)))];
      }
      return mix(prior,mul(ref,pitch*r),v);
    });
    return relax(pose,offsets,pitch);
  };
}

/** Plan the offset axis through each packet before evaluating motion. */
function hingePlan(sheet:Sheet,seams:Link[],base:(t:number)=>V[],pitch:number,eps:number){
  const {plan,faces,uvs}=sheet;
  const panels=faces.map(f=>f.map(i=>plan.source(uvs[i],plan.ready)));
  const shifts=base(plan.ready);
  const history:V[]=[];
  const axes=plan.hinges.map((h,i)=>{
    const moving=plan.paths.map(path=>path.includes(i));
    const n=mul(unit(cross(h.dir,h.side)),Math.sign(h.angle)||1);
    const near=(p:V)=>len(cross(h.dir,sub(p,h.a)))<eps;
    const touching=panels.flatMap((poly,j)=>poly.some(near)?[j]:[]);
    const levels=shifts.map(q=>dot(q,n));
    const joined=seams.filter(({panel,other})=>other!==undefined&&moving[panel]!==moving[other]);
    const pairs=joined.map(({panel,other})=>moving[panel]?[panel,other!]:[other!,panel]);
    const peeling=pairs.filter(([,j])=>dot(sub(mean(panels[j]),h.a),h.side)>eps);
    let height=peeling.length?
      peeling.reduce((s,[m,f])=>s+.5*(levels[m]+levels[f]),0)/peeling.length:
      Math.max(...touching.map(j=>levels[j]))+.5*pitch;
    // A distant stationary stack can be higher than the leaves at the
    // hinge. At 180°, y_moving' = 2*height - y_moving along n. Choose
    // the smallest elevation clearing all overlapping landing footprints.
    if(!peeling.length&&Math.abs(Math.abs(h.angle)-Math.PI)<1e-8){
      for(let m=0;m<panels.length;m++)if(moving[m]){
        const land=panels[m].map(p=>spin(p,h.a,h.dir,h.angle));
        if(Math.abs(dot(normal(land),n))<.999999)continue;
        for(let f=0;f<panels.length;f++)if(!moving[f]){
          if(!panels[f].every(p=>Math.abs(dot(sub(p,h.a),n))<eps))continue;
          const required=.5*(levels[f]+levels[m]+pitch);
          if(required>height&&penetration(land,n,panels[f],n,pitch)>eps)height=required;
        }
      }
    }
    const shift=h.reuse===undefined?mul(n,height):history[h.reuse-1];
    history.push(shift);
    panels.forEach((p,j)=>{
      if(!moving[j])return;
      shifts[j]=spin(shifts[j],shift,h.dir,h.angle);
      panels[j]=p.map(q=>spin(q,h.a,h.dir,h.angle));
    });
    return {shift,axis:add(h.a,shift),dir:h.dir,moving,pairs};
  });
  return {axes,at:(t:number)=>{
    if(t<plan.ready)return base(t);
    const residual=plan.hinges.map(h=>h.angle*(h.progress(t)-1));
    return shifts.map((p,j)=>{
      let q=p;
      const path=plan.paths[j];
      for(let k=path.length-1;k>=0;k--){
        const i=path[k],a=axes[i];
        if(residual[i])q=spin(q,a.shift,a.dir,residual[i]);
      }
      return q;
    });
  }};
}

// Join the two ends of each offset edge by a circular arc with signed
// dihedral angle a. The chord form stays well conditioned near a flat sheet.
function arc(p:V,q:V,axis:V,a:number,u:number){
  if(Math.abs(a)<1e-7)return mix(p,q,u);
  const h=Math.sin(a/2),d=sub(q,p),f=(u-.5)*a;
  return add(mix(p,q,.5+.5*Math.sin(f)/h),mul(cross(axis,d),.5*(Math.cos(a/2)-Math.cos(f))/h));
}
type Pair=[number,number];
type Group="Front"|"Back"|"Edge";
function shell(sheet:Sheet,rings:number[][],seams:Link[],segments:number,gauge:number){
  const uv:UV[]=[],tris:Record<Group,V[]>={Front:[],Back:[],Edge:[]};
  const edges:Pair[][][]=sheet.uvs.map(()=>[]);
  const jobs:((points:V[],centers:V[][],normals:V[])=>void)[]=[];
  function vertex(p:UV){return uv.push(p)-1;}
  function pair(p:UV):Pair{return [vertex(p),vertex(p)];}
  function wall(a:Pair,b:Pair){
    tris.Edge.push([a[0],b[0],b[1]],[a[0],b[1],a[1]]);
  }
  const corners=rings.map((ring,i)=>{
    const map=new Map<number,Pair>();
    const p=ring.map(id=>sheet.uvs[id]);
    const mid:UV=[p.reduce((s,a)=>s+a[0],0)/p.length,p.reduce((s,a)=>s+a[1],0)/p.length];
    const center=pair(mid);
    for(const k of ring)map.set(k,pair(sheet.uvs[k]));
    for(let j=0;j<ring.length;j++){
      const a=map.get(ring[j])!,b=map.get(ring[(j+1)%ring.length])!;
      tris.Front.push([center[0],b[0],a[0]]);
      tris.Back.push([center[1],a[1],b[1]]);
    }
    jobs.push((points,centers,normals)=>{
      const d=mul(normals[i],.5*gauge);
      function skin(k:Pair,p:V){points[k[0]]=add(p,d);points[k[1]]=sub(p,d);}
      skin(center,mean(centers[i]));
      ring.forEach((id,j)=>skin(map.get(id)!,centers[i][j]));
    });
    return map;
  });
  for(const {panel:i,other:j,from,to} of seams){
    if(j===undefined){wall(corners[i].get(from)!,corners[i].get(to)!);continue;}
    const bridge=(id:number)=>{
      const p=corners[i].get(id)!,q=corners[j].get(id)!;
      return [p,...Array.from({length:segments-1},()=>pair(sheet.uvs[id])),q];
    };
    const a=bridge(from),b=bridge(to);
    edges[from].push(a);edges[to].push(b.slice().reverse());
    for(let k=1;k<=segments;k++){
      const p=a[k-1],q=b[k-1],r=a[k],s=b[k];
      tris.Front.push([p[0],q[0],s[0]],[p[0],s[0],r[0]]);
      tris.Back.push([p[1],s[1],q[1]],[p[1],r[1],s[1]]);
    }
    jobs.push((points,_,normals)=>{
      const e=unit(sub(points[b[0][0]],points[a[0][0]])),n=normals[i],m=normals[j];
      const angle=Math.atan2(dot(e,cross(n,m)),dot(n,m));
      const delta=sub(mean(a[segments].map(id=>points[id])),mean(a[0].map(id=>points[id])));
      const sweep=Math.abs(Math.abs(angle)-Math.PI)<1e-8?Math.PI*(Math.sign(dot(delta,n))||1):angle;
      for(let k=1;k<segments;k++)for(const row of [a,b])for(const s of [0,1]){
        points[row[k][s]]=arc(points[row[0][s]],points[row[segments][s]],e,sweep,k/segments);
      }
    });
  }
  // Around a multi-crease vertex the short strips leave a small polygon.
  // Cap it on each side. At a cut edge close each end of the strip instead.
  edges.forEach((paths,id)=>{
    if(!paths.length)return;
    if(sheet.uvs[id].some(x=>x<1e-10||x>1-1e-10)){
      for(const path of paths)for(let i=1;i<path.length;i++)wall(path[i-1],path[i]);
      return;
    }
    const chain=paths.pop()!;
    while(paths.length){
      const i=paths.findIndex(p=>p[0]===chain.at(-1));
      if(i<0)throw Error("layers: disconnected material vertex "+id);
      chain.push(...paths.splice(i,1)[0].slice(1));
    }
    if(chain.pop()!==chain[0])throw Error("layers: open internal seam at vertex "+id);
    const center=pair(sheet.uvs[id]);
    for(let i=0;i<chain.length;i++){
      const a=chain[i],b=chain[(i+1)%chain.length];
      tris.Front.push([center[0],a[0],b[0]]);
      tris.Back.push([center[1],b[1],a[1]]);
    }
    jobs.push(points=>{
      for(const s of [0,1])points[center[s]]=mean(chain.map(p=>points[p[s]]));
    });
  });
  function points(centers:V[][],normals:V[]){
    const out:V[]=[];
    for(const job of jobs)job(out,centers,normals);
    return out;
  }
  return {uv,tris,points,corners};
}

// Exact separating axes for two convex, uniformly extruded panels.
function penetration(a:V[],n:V,b:V[],m:V,gauge:number){
  const directions=(p:V[])=>p.map((q,i)=>unit(sub(p[(i+1)%p.length],q)));
  const x=directions(a),y=directions(b);
  let depth=Infinity;
  function separate(d:V){
    const l=len(d);
    if(l<1e-10)return false;
    const e=mul(d,1/l);
    const u=a.map(p=>dot(p,e)),v=b.map(p=>dot(p,e));
    const h=gauge*.5*(Math.abs(dot(n,e))+Math.abs(dot(m,e)));
    depth=Math.min(depth,Math.max(...u)-Math.min(...v)+h,Math.max(...v)-Math.min(...u)+h);
    return depth<=0;
  }
  if(separate(n)||separate(m))return 0;
  for(const e of x)if(separate(cross(n,e)))return 0;
  for(const e of y)if(separate(cross(m,e)))return 0;
  for(const e of [...x,n])for(const f of [...y,m])if(separate(cross(e,f)))return 0;
  return depth;
}
function nearest(p:V,a:V,b:V,c:V){
  const x=sub(b,a),y=sub(c,a),q=sub(p,a),n=cross(x,y);
  const u=dot(cross(q,y),n)/dot(n,n),v=dot(cross(x,q),n)/dot(n,n);
  if(u>=0&&v>=0&&u+v<=1)return add(a,add(mul(x,u),mul(y,v)));
  function edge(a:V,b:V){
    const d=sub(b,a);
    return mix(a,b,Math.max(0,Math.min(1,dot(sub(p,a),d)/(dot(d,d)||1))));
  }
  return [edge(a,b),edge(b,c),edge(c,a)].reduce((r,s)=>len(sub(p,r))<len(sub(p,s))?r:s);
}

/** Give a paper plan physical gauge and material identity. Use part() in
 * surfaces, anchor() to attach a mechanism, and scan() to rehearse. */
export function layeredPaper(opts:LayerOptions){
  const {name="stock",thickness,gap=thickness*.04,segments=8,front="#d55f37",back="#ece0c6",edge="#c1a584"}=opts;
  if(!(thickness>0&&gap>=0&&Number.isFinite(thickness+gap))||!Number.isInteger(segments)||segments<2||segments>64)
    throw Error("layers: positive thickness, nonnegative gap and 2–64 crease segments required");
  if(!/^[A-Za-z][A-Za-z0-9]*$/.test(name))throw Error("layers: expected a unique alphanumeric name starting with a letter");
  const sheet=paper(opts),{faces,uvs,plan}=sheet;
  const pitch=thickness+gap,eps=Math.max(...opts.size)*1e-9;
  const {rings,seams:raw}=links(sheet);
  const seams=raw.map(edge=>{
    const {panel,from,to,other}=edge;
    const folds=other===undefined?[]:plan.hinges.flatMap((_,j)=>
      plan.paths[panel].includes(j)!==plan.paths[other].includes(j)?[j+1]:[]);
    return {...edge,uv:[uvs[from],uvs[to]] as [UV,UV],folds};
  });
  const base=baseOrder(sheet,opts,pitch);
  const hinges=hingePlan(sheet,seams,base,pitch,eps);
  const mesh=shell(sheet,rings,seams,segments,thickness);
  const triangles=[...mesh.tris.Front,...mesh.tris.Back,...mesh.tris.Edge];
  const centroid=faces.map(f=>[0,1].map(k=>f.reduce((s,j)=>s+uvs[j][k],0)/f.length) as UV);
  const contains=(p:UV,i:number)=>faces[i]?.every((a,j,f)=>area(uvs[a],uvs[f[(j+1)%f.length]],p)>=-1e-10);
  function solve(t:number){
    const p=plan.localAt(t),offset=hinges.at(t);
    const corners=faces.map((f,i)=>f.map(id=>plan.carry(add(p[id],offset[i]),t)));
    const normals=corners.map(normal);
    const centers=rings.map((f,i)=>f.map(id=>plan.carry(add(p[id],offset[i]),t)));
    const points=mesh.points(centers,normals);
    function anchor({uv,side=1,panel}:PaperAnchor){
      if(uv?.length!==2||!uv.every(Number.isFinite)||Math.abs(side)!==1)throw Error("layers: expected UV and side ±1");
      const i=panel??faces.findIndex((_,j)=>contains(uv,j));
      if(!contains(uv,i))throw Error("layers: UV "+uv+" outside "+(panel===undefined?"the sheet":"panel "+panel));
      const [a,b,c]=faces[i].slice(0,3).map(j=>uvs[j]);
      const x=sub(corners[i][1],corners[i][0]),y=sub(corners[i][2],corners[i][0]);
      const den=area(a,b,c),u=area(a,uv,c)/den,v=area(a,b,uv)/den;
      const tangent=unit(mul(sub(mul(x,c[1]-a[1]),mul(y,b[1]-a[1])),1/den));
      const n=mul(normals[i],side);
      const mid=add(corners[i][0],add(mul(x,u),mul(y,v)));
      const point=add(mid,mul(n,thickness/2));
      const pad=(radius:number)=>add(point,mul(n,radius));
      return {point,normal:n,tangent,mid,panel:i,pad};
    }
    /** Return all coating hits in increasing ray distance, with the UV
     * on that particular leaf. Ignores cut edges and curved crease strips. */
    function pick(origin:V,direction:V){
      if(!good(origin)||!good(direction)||len(direction)<1e-12)throw Error("layers: expected finite pick origin and nonzero direction");
      const ray=unit(direction);
      const hits:(PaperAnchor & {point:V;distance:number;panel:number;side:1|-1})[]=[];
      corners.forEach((poly,i)=>{
        const n=normals[i],d=dot(ray,n);
        if(Math.abs(d)<1e-10)return;
        const side=d<0?1:-1;
        const distance=(dot(sub(poly[0],origin),n)+side*thickness/2)/d;
        if(distance<0)return;
        const point=add(origin,mul(ray,distance));
        const a=poly[0],x=sub(poly[1],a),y=sub(poly[2],a),q=sub(point,a),l=cross(x,y);
        const u=dot(cross(q,y),l)/dot(l,l),v=dot(cross(x,q),l)/dot(l,l);
        const [A,B,C]=faces[i].slice(0,3).map(j=>uvs[j]);
        const uv=[0,1].map(k=>A[k]+(B[k]-A[k])*u+(C[k]-A[k])*v) as UV;
        if(contains(uv,i))hits.push({point,distance,panel:i,side,
          uv:uv.map(x=>Math.max(0,Math.min(1,x))) as UV});
      });
      return hits.sort((a,b)=>a.distance-b.distance);
    }
    function clearance(center:V,radius=0){
      if(!good(center)||!(radius>=0&&Number.isFinite(radius)))throw Error("layers: invalid sphere");
      let gap=Infinity,triangle=-1,point=zero();
      triangles.forEach(([a,b,c],i)=>{
        const p=nearest(center,points[a],points[b],points[c]);
        const r=len(sub(p,center))-radius;
        if(r<gap){gap=r;point=p;triangle=i;}
      });
      // The nearest boundary alone would give a positive distance to a
      // point buried inside a slab. Include its signed interior distance.
      const inside=corners.findIndex((poly,i)=>Math.abs(dot(sub(center,poly[0]),normals[i]))<thickness/2-eps&&
        poly.every((p,j)=>dot(cross(sub(poly[(j+1)%poly.length],p),normals[i]),sub(center,p))>0));
      if(inside>=0)gap=-2*radius-gap;
      return {gap,point,triangle,inside};
    }
    /** Sample both incident edges, even after a rigid turnover. */
    function seam(index:number,u=.5){
      const edge=seams[index];
      if(!edge||!(u>=0&&u<=1))throw Error("layers: expected a seam index and fraction");
      const [a,b]=edge.uv;
      const uv:UV=[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u];
      const left=anchor({uv,panel:edge.panel});
      const right=edge.other===undefined?undefined:anchor({uv,panel:edge.other});
      const tangent=unit(sub(anchor({uv:b,panel:edge.panel}).mid,anchor({uv:a,panel:edge.panel}).mid));
      const degrees=right?Math.acos(Math.min(1,Math.max(-1,dot(left.normal,right.normal))))*180/Math.PI:0;
      return {left,right,tangent,degrees,uv};
    }
    return {points,corners,normals,anchor,pick,clearance,seam};
  }
  let previous:number|undefined,row:ReturnType<typeof solve>;
  function at(t:number){
    if(previous!==t){row=solve(t);previous=t;}
    return row;
  }
  /** Exact prism overlap for convex leaves, excluding curved join strips.
   * minY includes all of the shell. neutral is the original sheet audit. */
  function audit(t:number){
    const {points,corners,normals}=at(t);
    const clashes:{panels:Pair;penetration:number}[]=[];
    for(let j=0;j<faces.length;j++)for(let i=0;i<j;i++){
      const depth=penetration(corners[i],normals[i],corners[j],normals[j],thickness);
      if(depth>eps)clashes.push({panels:[i,j],penetration:depth});
    }
    const minY=points.reduce((y,p)=>Math.min(y,p[1]),Infinity);
    return {clashes,minY,neutral:sheet.audit(t)};
  }
  function scan({during,fps,floor}:{during:UV;fps:number;floor?:number}){
    if(floor!==undefined&&!Number.isFinite(floor))throw Error("layers: invalid floor height");
    let minY=Infinity,maxStrain=0,previous:number|undefined;
    const times=schedule(during,fps);
    for(const time of times){
      const a=audit(time);
      minY=Math.min(minY,a.minY);
      maxStrain=Math.max(maxStrain,a.neutral.strain);
      if(a.clashes.length){
        const hit=a.clashes[0];
        return {ok:false as const,time,previous,hit,uv:hit.panels.map(i=>centroid[i]),
          detail:"Panels "+hit.panels.join(" and ")+" overlap by "+(1000*hit.penetration).toPrecision(4)+" mm. Check the exposed side, fold order or reduce travel."};
      }
      if(floor!==undefined&&minY<floor-eps)return {ok:false as const,time,previous,minY,
        detail:"Below floor by "+(floor-minY)+" m. Raise the center or carry the sheet."};
      previous=time;
    }
    return {ok:true as const,samples:times.length,minY,maxStrain};
  }
  /** Maximum sampled tangent sphere on the specified coating. Reserve a margin. */
  function fitPad({during,fps,maximum,...pin}:PaperAnchor&{during:UV;fps:number;maximum:number}){
    if(!(maximum>0&&Number.isFinite(maximum)))throw Error("layers: expected positive maximum pad radius");
    let radius=maximum,limit:{time:number;triangle:number}|undefined;
    for(const time of schedule(during,fps)){
      const pose=at(time),{pad}=pose.anchor(pin);
      const test=(r:number)=>pose.clearance(pad(r),r);
      if(test(radius).gap>=-eps)continue;
      let lo=0,hi=radius;
      for(let i=0;i<30;i++){
        const mid=(lo+hi)/2;
        if(test(mid).gap>=-eps)lo=mid;
        else hi=mid;
      }
      limit={time,triangle:test(hi).triangle};
      radius=lo<10*eps?0:lo;
      if(!radius)break;
    }
    return {radius,limit};
  }
  /** Expose point, pad, normal and tangent as e.g. jaw(t).pad in WGSL. */
  function mount(label:string,pin:PaperAnchor,radius=0){
    if(!(radius>=0&&Number.isFinite(radius)))throw Error("layers: expected nonnegative mount radius");
    return puppet(label,t=>{
      const {point,pad,normal,tangent}=at(t).anchor(pin);
      return {point,pad:pad(radius),normal,tangent};
    });
  }
  function part():SurfacePart{
    const data=name+"Frames",count=mesh.uv.length;
    const code=`
      struct ${name}Point {p:vec3f, rate:f32}
      var<storage,read> ${data}:array<${name}Point>;
      fn ${name}Vertex(k:u32,t:f32)->vec3f{
        let frame=min(arrayLength(&${data})/${count}u-1u,u32(max(t,0.)*${data}[0].rate+.5));
        return ${data}[frame*${count}u+k].p;
      }
    `;
    const patches:Record<string,Patch>={};
    const material={Front:front,Back:back,Edge:edge};
    for(const group of ["Front","Back","Edge"] as const){
      const stock=material[group];
      const indices=new Map<number,number>();
      const tris=mesh.tris[group].map(f=>f.map(i=>{
        if(!indices.has(i))indices.set(i,indices.size);
        return indices.get(i)!;
      }));
      const keys=[...indices.keys()];
      const positions=keys.map(k=>[mesh.uv[k][0],mesh.uv[k][1],k] as V);
      patches[name+group]={...meshPatch({positions,uvs:keys.map(k=>mesh.uv[k]),triangles:tris,flat:true}),
        position:name+"Vertex(u32(p.z),t)",roughness:.71,scatter:.12,
        ...(typeof stock==="string"?{color:stock}:stock)};
    }
    return {code,patches,bindings:()=>{
      const {fps,duration}=videoInfo();
      const frames=Math.max(1,Math.round(fps*duration));
      if(frames*count>8_388_608)throw Error("layers: reduce segments, sheet complexity or film duration to fit 128 MiB");
      const rows=Array.from({length:frames},(_,j)=>at(j/fps).points.map(p=>({p,rate:fps}))).flat();
      return {[data]:buffer(rows.length,{data:rows})};
    }};
  }
  return {sheet,at,fitPad,mount,part,audit,scan,seams,axes:hinges.axes,centroid,
    uvs:mesh.uv,triangles,groups:mesh.tris,corners:mesh.corners};
}
