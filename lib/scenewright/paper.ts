/** Sequential rigid origami. A fold partitions one sheet, not a set of independently
 * placed props. UV is always the original rectangle, including after a turnover. */
type UV=[number,number];
type XYZ=[number,number,number];
export type PaperFold = {
  /** Seconds. Overlap only for nested motions that leave shared seams joined. */
  during:[number,number];
  /** Right-hand rotation in degrees around the directed crease. */
  degrees:number;
  /** Normalized material point on the moving side. */
  pick:UV;
  /** Follow just the connected flap containing pick, e.g. to open a top layer. */
  flap?:boolean;
  /** Additional UV seeds for disconnected leaves on this side. Implies flap. */
  also?:UV[];
  /** Map 0..1 to progress. Defaults to smoothstep. Can overshoot or reverse,
   * but must begin at 0 and finish at 1. */
  ease?:(u:number)=>number;
} & (/** Re-use an earlier stationary crease by 1-based fold number.
      * Defaults to a connected flap. For peeling use the opposite degrees. */
     {hinge:number;crease?:never;axis?:never;onto?:never}|
     {crease:[UV,UV];hinge?:never;axis?:never;onto?:never}|
     {axis:[XYZ,XYZ];hinge?:never;crease?:never;onto?:never}|
     /** Bisect pick and this coplanar material target. At +180 the pick
      * reaches it via the material front. Use -180 via the back. */
     {onto:UV;hinge?:never;axis?:never;crease?:never});

/** A rigid carrier motion in world space, applied after local folds.
 * Successive axes are world lines, translations are added after rotation. */
export interface PaperTurn {
  during:[number,number];
  axis?:[XYZ,XYZ];
  degrees?:number;
  translate?:XYZ;
  ease?:(u:number)=>number;
}
export interface PaperOptions {
  /** Width along +X, depth along +Z, metres. */
  size:UV;
  center?:XYZ;
  base?:PaperBase;
  folds?:PaperFold[];
  turns?:PaperTurn[];
}
type Panel={uv:UV[]; moves:number[]};
type Hinge={a:XYZ; dir:XYZ; side:XYZ; reuse?:number; angle:number; progress:(t:number)=>number};
const add=(a:XYZ,b:XYZ):XYZ=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:XYZ,b:XYZ):XYZ=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:XYZ,s:number):XYZ=>[a[0]*s,a[1]*s,a[2]*s];
const dot=(a:XYZ,b:XYZ)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:XYZ,b:XYZ):XYZ=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const len=(p:XYZ)=>Math.hypot(...p);
function unit(p:XYZ,label:string){
  const n=len(p);
  if(!(n>1e-12&&Number.isFinite(n)))throw Error(label);
  return mul(p,1/n);
}
function turn(p:XYZ,{a,dir}:Pick<Hinge,"a"|"dir">,r:number) {
  const q=sub(p,a), c=Math.cos(r);
  return add(a,add(mul(q,c),add(mul(cross(dir,q),Math.sin(r)),mul(dir,(1-c)*dot(dir,q)))));
}
const area=(a:UV,b:UV,p:UV)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
const inside=(v:UV[],p:UV)=>v.every((a,i)=>area(a,v[(i+1)%v.length],p)>=-1e-11);
const key=(p:UV)=>p.map(x=>Math.round(x*1e10)).join(",");
function valid(p:number[],n:number){
  return p?.length===n&&p.every(Number.isFinite);
}
function checkUV(p:UV){
  if(!valid(p,2)||!p.every(x=>x>=0&&x<=1))throw Error("paper: expected [u,v] fractions in [0,1]");
}

/** Half-plane clipping. Interpolate in the original sheet, never weld by world
 * position (separate layers often occupy exactly the same location). */
function clip(v:UV[],d:number[],side:number) {
  const result:UV[]=[];
  v.forEach((a,i)=>{
    const j=(i+1)%v.length,b=v[j];
    if(side*d[i]>=0)result.push(a);
    if(d[i]*d[j]<0){
      const f=d[i]/(d[i]-d[j]);
      result.push([a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]);
    }
  });
  return result;
}

/** Interior intersection of convex panels. Intersect the two open intervals
 * along the line common to their planes. Edge contact is allowed. */
function relation(a:XYZ[],b:XYZ[],eps:number) {
  const normal=(v:XYZ[])=>unit(cross(sub(v[1],v[0]),sub(v[v.length-1],v[0])),"paper: collapsed panel");
  const n=normal(a),m=normal(b),dir=cross(n,m);
  function overlap(x:number[],y:number[]){
    return Math.min(Math.max(...x),Math.max(...y))-Math.max(Math.min(...x),Math.min(...y))>eps;
  }
  if(len(dir)<1e-9){
    if(Math.abs(dot(n,sub(b[0],a[0])))>eps)return;
    for(const v of [a,b])for(let i=0;i<v.length;i++){
      const axis=unit(cross(n,sub(v[(i+1)%v.length],v[i])),"paper: collapsed edge");
      if(!overlap(a.map(p=>dot(axis,p)),b.map(p=>dot(axis,p))))return;
    }
    return "stack";
  }
  const axis=mul(dir,1/len(dir));
  function interval(v:XYZ[],origin:XYZ,N:XYZ){
    const d=v.map(p=>dot(sub(p,origin),N));
    if(Math.min(...d)>=-eps||Math.max(...d)<=eps)return [];
    const hits:number[]=[];
    v.forEach((p,i)=>{
      const j=(i+1)%v.length;
      if(d[i]===0)hits.push(dot(p,axis));
      if(d[i]*d[j]<0)hits.push(dot(p,axis)+dot(sub(v[j],p),axis)*d[i]/(d[i]-d[j]));
    });
    return hits;
  }
  if(overlap(interval(a,b[0],m),interval(b,a[0],n)))return "pierce";
}

/** Closest point on the filled triangle, including its boundary. */
function nearest(p:XYZ,a:XYZ,b:XYZ,c:XYZ){
  const x=sub(b,a),y=sub(c,a),q=sub(p,a),n=cross(x,y);
  const u=dot(cross(q,y),n)/dot(n,n),v=dot(cross(x,q),n)/dot(n,n);
  if(u>=0&&v>=0&&u+v<=1)return add(a,add(mul(x,u),mul(y,v)));
  const edge=(a:XYZ,b:XYZ)=>{
    const d=sub(b,a);
    return add(a,mul(d,Math.max(0,Math.min(1,dot(sub(p,a),d)/dot(d,d)))));
  };
  return [edge(a,b),edge(b,c),edge(c,a)].reduce((r,s)=>len(sub(p,r))<len(sub(p,s))?r:s);
}

/** Coordinated rigid bases. A closure of 0 is open and 1 fully flattened.
 * Drive close with a normalized-time curve to partially close or reopen. */
export type PaperBase = {
  during:[number,number];
  close?:number|((u:number)=>number);
} & ({kind:"waterbomb"}|
  /** Pocket apex, half-angle in degrees from ±X and side of the pocket. */
  {kind:"reverse";pivot:UV;spread:number;side?:1|-1}|
  /** Stand the two leaves on the centreline and squash an edge pocket
   * from its apex at u=0 (side:1) or u=1 (side:-1). */
  {kind:"squash";side?:1|-1;prepare?:number}|
  /** Boundary petal. Lift the middle of a standing book through a pair
   * of reversing wings, then collapse the four panels into a folded point.
   * spread is the angle of each diagonal from the spine, 45–90 degrees. */
  {kind:"petal";spread?:number;side?:1|-1;prepare?:number}|
  /** Book fold the negative X half onto positive X (reverse with side:-1).
   * Sink a square of half-width inset*width around the centre, in both leaves.
   * prepare is the proportion of closure allotted to forming the book. */
  {kind:"sink";side?:1|-1;prepare?:number;inset?:number}|
  {kind:"miura";cells:UV;skew?:number});

function pattern(base:PaperBase,[width,depth]:UV,center:XYZ){
  const {during,close=1}=base;
  if(!valid(during,2)||during[0]<0||during[1]<=during[0])throw Error("paper base: expected increasing times");
  const angle=(t:number)=>{
    const u=Math.min(1,Math.max(0,(t-during[0])/(during[1]-during[0])));
    const c=typeof close==="function"?close(u):close*u*u*(3-2*u);
    if(!(c>=0&&c<=1))throw Error("paper base: closure must stay in [0,1]");
    return c*Math.PI/2;
  };
  const panels:Panel[]=[];
  if(base.kind==="waterbomb"||base.kind==="reverse"){
    const both=base.kind==="waterbomb";
    if(both&&width!==depth)throw Error("paper: waterbomb base needs a square sheet");
    const pivot:UV=both?[.5,.5]:base.pivot, spread=both?45:base.spread;
    checkUV(pivot);
    if(!pivot.every(x=>x>0&&x<1)||!(spread>0&&spread<90))
      throw Error("paper: reverse fold needs an interior pivot and a spread strictly between 0 and 90 degrees");
    const side=both?1:(base.side??1), slope=both?1:Math.tan(spread*Math.PI/180);
    const dx=(u:number)=>(u-pivot[0])*width,dz=(v:number)=>(v-pivot[1])*depth;
    for(const [lo,hi] of [[0,pivot[1]],[pivot[1],1]]){
      let main:UV[]=[[0,lo],[1,lo],[1,hi],[0,hi]];
      for(const sign of both?[1,-1]:[side]){
        const d=main.map(([u,v])=>sign*dx(u)*slope-Math.abs(dz(v))).map(x=>Math.abs(x)<1e-12?0:x);
        panels.push({uv:clip(main,d,1),moves:[]});
        main=clip(main,d,-1);
      }
      panels.push({uv:main,moves:[]});
    }
    // Rotate both halves toward each other. A unit ray (x,-y,0) pointing
    // into the pocket must satisfy x + y*tan(spread)*sin(a) = 1 to keep
    // its angle with both diagonals. Choose the inward branch. Two such
    // pockets back to back give a waterbomb base. Tilt onto the table.
    const rim:UV[]=[[0,0],[1,0],[1,1],[0,1],[0,pivot[1]],[1,pivot[1]]];
    function point([u,v]:UV,t:number){
      const a=angle(t),s=Math.sin(a),c=Math.cos(a),k=slope*s;
      const x=dx(u),z=dz(v);
      const outer=(x:number,z:number)=>Math.max(0,(both?Math.abs(x):side*x)-Math.abs(z)/slope);
      const drop=(x:number,z:number)=>s*Math.abs(z)+outer(x,z)*2*k/(1+k*k);
      const lift=Math.max(...rim.map(([u,v])=>drop(dx(u),dz(v))+s*dz(v)));
      const y=-drop(x,z);
      return add(center,[
        (u-.5)*width-Math.sign(x)*outer(x,z)*2*k*k/(1+k*k),
        c*(y-z*s+lift),
        (pivot[1]-.5)*depth+s*y+z*c*c
      ]);
    }
    return {panels,point};
  }
  if(base.kind==="squash"||base.kind==="sink"||base.kind==="petal"){
    // A square sink inverts the central patch of both leaves. The
    // squash and petal instead open a standing book at the boundary.
    const sink=base.kind==="sink",petal=base.kind==="petal";
    const spread=petal?(base.spread??60):45;
    if(petal&&!(spread>45&&spread<90))throw Error("paper petal: use a spread strictly between 45 and 90 degrees");
    const beta=spread*Math.PI/180,slope=petal?Math.tan(beta):1;
    const side=base.side??1;
    const split=base.prepare??.4;
    const r=sink?(base.inset??.2)*width:0;
    if(!(split>0&&split<1&&Math.abs(side)===1))throw Error("paper: prepare must be between 0 and 1 and side must be ±1");
    if(sink&&(width!==depth||!(r>0&&r<width/2)))throw Error("paper sink: use square stock and inset between 0 and .5 of the width");
    const local=([u,v]:UV):UV=>[(u-(sink ? .5 : side>0 ? 0 : 1))*width*side,(v-.5)*depth];
    for(const h of sink?[1,-1]:[1])for(const k of [1,-1]){
      const [u,v]=[sink&&side*h>0 ? .5 : 0,k>0 ? .5 : 0];
      const w=sink ? .5 : 1;
      const cell:UV[]=[[u,v],[u+w,v],[u+w,v+.5],[u,v+.5]];
      const trim=(poly:UV[],distance:(x:number,z:number)=>number)=>{
        const ds=poly.map(p=>distance(...local(p))).map(d=>Math.abs(d)<1e-12?0:d);
        return ds.some(d=>d>0)?clip(poly,ds,1):[];
      };
      for(const sign of [-1,1]){
        const sector=trim(cell,(x,z)=>sign*(x*h*slope-z*k));
        for(const ring of sink?[-1,1]:[1]){
          const uv=sink?trim(sector,(x,z)=>ring*(Math.max(h*x,k*z)-r)):sector;
          if(uv.length)panels.push({uv,moves:[]});
        }
      }
    }
    function point(p:UV,t:number){
      const [x,z]=local(p),h=Math.abs(x),k=Math.abs(z),f=angle(t)*2/Math.PI;
      // Ease both sides of the singular book pose to a stop.
      const ease=(u:number)=>u*u*(3-2*u);
      if(f<=split){
        const a=ease(f/split)*Math.PI*(sink?1:.5);
        return add(center,sink?[side*(x<0?x*Math.cos(a):x),Math.max(0,-x)*Math.sin(a),z]:
          [side*(x-width*.5),k*Math.sin(a),z*Math.cos(a)]);
      }
      const a=ease((f-split)/(1-split))*Math.PI*.5,c=Math.cos(a),s=Math.sin(a),den=1+c*c;
      if(petal){
        // The two boundary rays stay together at +Y. The spine Q
        // rotates up. Each unit diagonal D obeys D·Y=sin(beta) and
        // D·Q=cos(beta). The two solutions open and meet on the far side.
        const lift=a*(Math.PI-2*beta)*2/Math.PI;
        const qx=Math.cos(lift),qy=Math.sin(lift),db=Math.sin(beta),cb=Math.cos(beta);
        const dx=(cb-db*qy)/qx;
        const dz=f>=1?0:Math.sqrt(Math.max(0,cb*cb-dx*dx));
        const d=Math.min(x/cb,k/db);
        return add(center,[side*((x-d*cb)*qx+d*dx-width*.5),
          (x-d*cb)*qy+k,Math.sign(z)*d*dz]);
      }
      if(!sink){
        // Two isometric wedges along X and the unit vector (0,c,±s).
        // The outside wings meet along a ray (q,b,0), q+b*c=1.
        const flank=Math.max(0,k-x);
        return add(center,[side*(x+flank*(1-c*c)/den-width*.5),
          (k-flank)*c+flank*2*c/den,Math.sign(z)*(k-flank)*s]);
      }
      // Match orthogonal frames across |x|=|z|. The entire square
      // max(|x|,|z|)=r has constant Y, so reflecting the inside through
      // that plane preserves lengths even on the four corner diagonals.
      const flank=Math.max(0,k-h),d=Math.max(h,k);
      return add(center,[side*(c*d-flank*2*c/den),
        s*(Math.max(r,width*.5-r)-Math.abs(d-r)),Math.sign(z)*(k-flank*(1-c*c)/den)]);
    }
    return {panels,point};
  }
  const {cells,skew=.35}=base;
  if(!valid(cells,2)||!cells.every(i=>Number.isSafeInteger(i)&&i>0)||cells[0]*(1+cells[1])>4096||
     !(skew>0&&skew<1))throw Error("paper: Miura needs positive integer cells (up to 4096 panels) and 0 < skew < 1");
  const [nx,nz]=cells;
  // Clip the parallelogram tessellation to the full rectangular stock.
  for(let i=0;i<nx;i++)for(let j=-1;j<nz;j++){
    const uv=(x:number,z:number):UV=>[x/nx,(z+(x%2)*skew)/nz];
    let v=[uv(i,j),uv(i+1,j),uv(i+1,j+1),uv(i,j+1)];
    v=clip(v,v.map(p=>p[1]),1);
    v=clip(v,v.map(p=>1-p[1]),1);
    panels.push({uv:v,moves:[]});
  }
  // Alternating row vectors (0,±h*sin(b),h*cos(b)) and column vectors
  // (w*cos(a),0,±d/cos(b)) preserve lengths and mutual dot products if
  // d*tan(b)=w*sin(a). Every vertex therefore closes its entire loop.
  const w=width/nx,h=depth/nz,d=skew*h;
  const zig=(x:number)=>Math.abs(x-2*Math.floor((x+1)/2));
  function point([u,v]:UV,t:number){
    const a=angle(t),b=Math.atan(w*Math.sin(a)/d),c=Math.cos(b);
    const shift=zig(u*nx)*skew,row=v*nz-shift;
    return add(center,[(u-.5)*width*Math.cos(a),
      zig(row)*h*Math.sin(b),
      ((row-nz*.5)*c+shift/c)*h]);
  }
  return {panels,point};
}

/** Plan creases on successive completed poses. Use .bake({fps,duration}) with
 * studio().mesh, .grip(t,[u,v]) for attachments, .audit(t) for rehearsal. */
export function paper({size,center=[0,0,0],base,folds=[],turns=[]}:PaperOptions){
  if(!valid(size,2)||size.some(x=>x<=0)||!valid(center,3))throw Error("paper: expected positive size and finite center");
  const motions=turns.map(({axis,degrees=0,translate=[0,0,0],during,ease=u=>u*u*(3-2*u)},i)=>{
    const err="paper turn "+(i+1)+": expected a directed axis for rotation, optional XYZ translation and increasing times";
    if(!valid(during,2)||during[0]<0||during[1]<=during[0]||!valid(translate,3)||!Number.isFinite(degrees)||
      (degrees&&!axis)||(axis&&(axis.length!==2||!axis.every(x=>valid(x,3))))||ease(0)!==0||ease(1)!==1)throw Error(err);
    const [a,b]=axis??[[0,0,0],[0,1,0]];
    const dir=unit(sub(b,a),err);
    return (p:XYZ,t:number)=>{
      const u=ease(Math.max(0,Math.min(1,(t-during[0])/(during[1]-during[0]))));
      if(!Number.isFinite(u))throw Error(err);
      return add(turn(p,{a,dir},u*degrees*Math.PI/180),mul(translate,u));
    };
  });
  const carry=(p:XYZ,t:number)=>motions.reduce((q,m)=>m(q,t),p);
  const eps=1e-9*Math.max(...size);
  const rest=([u,v]:UV)=>add(center,[(u-.5)*size[0],0,(v-.5)*size[1]]);
  const initial=base&&pattern(base,size,center);
  const ready=base?.during[1]??0;
  let panels:Panel[]=initial?.panels??[{uv:[[0,0],[1,0],[1,1],[0,1]],moves:[]}];
  const hinges:Hinge[]=[];
  function landed(p:UV,panel:Panel){
    return panel.moves.reduce((q,i)=>turn(q,hinges[i],hinges[i].angle),initial?initial.point(p,ready):rest(p));
  }
  function locate(p:UV){
    checkUV(p);
    const panel=panels.find(f=>inside(f.uv,p));
    if(!panel)throw Error("paper: point outside material");
    return landed(p,panel);
  }

  folds.forEach(({during,degrees,pick,crease,axis,onto,hinge,flap=hinge!==undefined,also,ease=u=>u*u*(3-2*u)},i)=>{
    const label="paper fold "+(i+1)+": ";
    if(!valid(during,2)||during[0]<0||during[1]<=during[0]||!Number.isFinite(degrees))
      throw Error(label+"use increasing nonnegative times and finite degrees");
    if(during[0]<ready)throw Error(label+"start after the base finishes at "+ready+"s");
    if(ease(0)!==0||ease(1)!==1)throw Error(label+"ease must map 0 to 0 and 1 to 1");
    if([crease,axis,onto,hinge].filter(x=>x!==undefined).length!==1)throw Error(label+"use one of crease, axis, onto, hinge");
    let line=crease?crease.map(locate):axis;
    if(hinge!==undefined){
      if(!Number.isInteger(hinge)||hinge<1||hinge>i)throw Error(label+"hinge must name a previous fold starting at 1");
      const prior=hinges[hinge-1];
      line=[prior.a,add(prior.a,prior.dir)];
    }
    if(onto){
      const p=locate(pick),q=locate(onto),mid=mul(add(p,q),.5);
      const source=panels.find(f=>inside(f.uv,pick))!;
      const [a,b,c]=source.uv.map(v=>landed(v,source));
      const normal=unit(cross(sub(c,a),sub(b,a)),label+"collapsed source panel");
      if(Math.abs(dot(normal,sub(p,q)))>eps)
        throw Error(label+"onto target is outside the pick plane. Use an explicit crease.");
      const dir=unit(cross(sub(p,q),normal),label+"pick and target coincide");
      line=[mid,add(mid,dir)];
    }
    if(!line||line.length!==2||!line.every(p=>valid(p,3)))throw Error(label+"expected two crease points or world axis points");
    const [a,b]=line,dir=unit(sub(b,a),label+"crease endpoints coincide");
    const offset=sub(locate(pick),a);
    const side=unit(sub(offset,mul(dir,dot(dir,offset))),label+"pick is on the crease");
    const h={a,dir,side,reuse:hinge,angle:degrees*Math.PI/180,progress:(t:number)=>{
      const u=Math.max(0,Math.min(1,(t-during[0])/(during[1]-during[0])));
      const s=ease(u);
      if(!Number.isFinite(s))throw Error(label+"nonfinite progress");
      return s;
    }};
    const pieces:{source:Panel;face:Panel;positive:boolean;keys:Set<string>}[]=[];
    for(const f of panels){
      const d=f.uv.map(p=>dot(sub(landed(p,f),a),side)).map(x=>Math.abs(x)<eps?0:x);
      for(const sign of [1,-1]){
        if(!d.some(x=>x*sign>0)&&!(sign===-1&&d.every(x=>x===0)))continue;
        const uv=clip(f.uv,d,sign);
        const keys=new Set(uv.map(key));
        if(keys.size!==uv.length||uv.length<3)throw Error(label+"sliver panel, move crease away from a corner");
        pieces.push({source:f,face:{uv,moves:f.moves.slice()},positive:sign===1,keys});
      }
    }
    const seeds=[pick,...(also??[])];
    for(const uv of seeds){
      checkUV(uv);
      if(dot(sub(locate(uv),a),side)<=eps)throw Error(label+"seed "+uv.join(",")+" must be on the pick side");
    }
    const moving=new Set(pieces.filter(p=>p.positive&&(!(flap||also)||seeds.some(v=>inside(p.face.uv,v)))));
    if(flap||also)for(const p of moving)for(const q of pieces){
      if(!q.positive||moving.has(q))continue;
      const edge=p.face.uv.filter(uv=>q.keys.has(key(uv)));
      // Do not flood back through a closed book's spine when reopening it.
      if(edge.length>=2&&edge.some(uv=>len(cross(sub(landed(uv,p.face),a),dir))>eps))moving.add(q);
    }
    if(!moving.size||moving.size===pieces.length)throw Error(label+"crease misses sheet or does not separate a flap");
    const fixed=new Set(pieces.filter(p=>!moving.has(p)).flatMap(p=>[...p.keys]));
    const seam=new Set<string>();
    for(const p of moving){
      for(const uv of p.face.uv)if(fixed.has(key(uv))){
        seam.add(key(uv));
        if(len(cross(sub(landed(uv,p.face),a),dir))>eps)
          throw Error(label+"would tear at UV "+uv.join(",")+". Use a straight hinge through all layers, flatten first, or try flap:true");
      }
      p.face.moves.push(i);
    }
    if(seam.size<2)throw Error(label+"no shared hinge edge");
    hinges.push(h);
    // Keep untouched layers intact. A fictitious split there could mask
    // a penetration running exactly along the resulting internal edge.
    const touched=new Set([...moving].map(p=>p.source));
    panels=panels.flatMap(f=>touched.has(f)?pieces.filter(p=>p.source===f).map(p=>p.face):[f]);
  });

  const uvs:UV[]=[],triangles:XYZ[]=[],ids=new Map<string,number>();
  const faces=panels.map(f=>{
    const indices=f.uv.map(p=>{
      const k=key(p);
      if(!ids.has(k)){ids.set(k,uvs.length);uvs.push(p);}
      return ids.get(k)!;
    });
    for(let j=2;j<indices.length;j++)triangles.push([indices[0],indices[j],indices[j-1]]);
    return indices;
  });
  const final=panels.map(f=>f.uv.map(p=>landed(p,f)));
  // Undo unfinished hinges from last to first. Thus a child crease follows
  // its parent instead of revolving about a stale fixed world line.
  function localAt(t:number){
    if(!Number.isFinite(t))throw Error("paper: expected finite time");
    if(initial&&t<ready)return uvs.map(p=>initial.point(p,t));
    const residual=hinges.map(h=>h.angle*(h.progress(t)-1));
    const positions:XYZ[]=[];
    panels.forEach((f,k)=>faces[k].forEach((id,j)=>{
      let q=final[k][j];
      for(let l=f.moves.length-1;l>=0;l--){
        const i=f.moves[l];
        if(residual[i])q=turn(q,hinges[i],residual[i]);
      }
      if(positions[id]&&len(sub(positions[id],q))>eps)
        throw Error("paper: overlapping folds tear the seam at "+t+"s UV "+uvs[id].join(",")+". Stagger them or use nested hinges");
      positions[id]=[...q];
    }));
    return positions;
  }
  function at(t:number){
    const local=localAt(t);
    return motions.length?local.map(p=>carry(p,t)):local;
  }
  function grip(t:number,p:UV,positions=at(t)){
    checkUV(p);
    for(const [i,j,k] of triangles){
      const a=uvs[i],b=uvs[j],c=uvs[k],den=area(a,b,c);
      const u=area(a,p,c)/den,v=area(a,b,p)/den;
      if(u < -1e-9||v < -1e-9||u+v>1+1e-9)continue;
      const x=sub(positions[j],positions[i]), y=sub(positions[k],positions[i]);
      const point=add(positions[i],add(mul(x,u),mul(y,v)));
      const normal=unit(cross(x,y),"paper: collapsed grip triangle");
      const tangent=unit(mul(sub(mul(x,c[1]-a[1]),mul(y,b[1]-a[1])),1/den),"paper: collapsed tangent");
      return {point,normal,tangent,pads:(radius:number)=>[add(point,mul(normal,radius)),sub(point,mul(normal,radius))]};
    }
    throw Error("paper: grip outside sheet");
  }
  /** Minimum signed clearance of a sphere against every triangle in the sheet.
   * A negative gap means penetration. Also works with radius zero. */
  function clearance(t:number,center:XYZ,radius=0,positions=at(t)){
    if(!valid(center,3)||!(radius>=0&&Number.isFinite(radius)))throw Error("paper: invalid sphere");
    let gap=Infinity,triangle=-1,point:XYZ=[0,0,0];
    triangles.forEach(([i,j,k],id)=>{
      const q=nearest(center,positions[i],positions[j],positions[k]);
      const d=len(sub(q,center))-radius;
      if(d<gap){gap=d;triangle=id;point=q;}
    });
    return {gap,triangle,point};
  }
  /** Largest constant tangent sphere radius that fits at all sampled poses.
   * Each larger tangent ball contains the smaller one, so bisection is safe.
   * Use a smaller radius for margin. Zero means change UV, side or timing. */
  function fitPad({uv,side=1,maximum,during,fps}:{
    uv:UV;side?:1|-1;maximum:number;during:[number,number];fps:number
  }){
    const [start,end]=during,count=Math.ceil((end-start)*fps);
    if(!valid(during,2)||end<start||!(fps>0&&maximum>0&&Number.isFinite(maximum))||
       !Number.isSafeInteger(count)||Math.abs(side)!==1)throw Error("paper: invalid pad timing, side or maximum");
    let radius=maximum,limit:{time:number;triangle:number}|undefined;
    for(let i=0;i<=count;i++){
      const t=Math.min(end,start+i/fps),pose=at(t),{point,normal}=grip(t,uv,pose);
      const test=(r:number)=>clearance(t,add(point,mul(normal,side*r)),r,pose);
      if(test(radius).gap>=-eps)continue;
      let lo=0,hi=radius;
      for(let j=0;j<32;j++){
        const mid=(lo+hi)*.5;
        if(test(mid).gap < -eps)hi=mid;
        else lo=mid;
      }
      radius=lo<eps*10?0:lo;
      limit={time:t,triangle:test(hi).triangle};
      if(!radius)break;
    }
    return {radius,limit};
  }
  /** Relative panel strain, proper interior crossings, coplanar overlaps and
   * floor clearance. For planar convex panels at one instant, not a sweep. */
  function audit(t:number,positions=at(t)){
    if(positions.length!==uvs.length||!positions.every(p=>valid(p,3)))throw Error("paper: expected one finite XYZ per vertex");
    const piercings:number[][]=[],stacks:number[][]=[];
    let strain=0;
    const polys=faces.map(f=>f.map(i=>positions[i]));
    const bounds=polys.map(v=>[0,1,2].map(i=>[Math.min(...v.map(p=>p[i])),Math.max(...v.map(p=>p[i]))]));
    for(let i=0;i<faces.length;i++){
      const face=faces[i];
      for(let j=0;j<face.length;j++)for(let k=0;k<j;k++){
        const a=face[j],b=face[k];
        strain=Math.max(strain,Math.abs(len(sub(positions[a],positions[b]))/len(sub(rest(uvs[a]),rest(uvs[b])))-1));
      }
      for(let j=0;j<i;j++){
        if(bounds[i].some(([lo,hi],k)=>lo>bounds[j][k][1]+eps||hi<bounds[j][k][0]-eps))continue;
        const hit=relation(polys[i],polys[j],eps);
        if(hit==="pierce")piercings.push([j,i]);
        if(hit==="stack")stacks.push([j,i]);
      }
    }
    return {strain,piercings,stacks,minY:Math.min(...positions.map(p=>p[1]))};
  }
  /** Sample analytic poses including both endpoints. On a problem return
   * the last clear sample and the active angles to help shorten travel. */
  function scan({during,fps,floor}:{during:[number,number];fps:number;floor?:number}){
    const [start,end]=during,count=Math.ceil((end-start)*fps);
    if(!valid(during,2)||end<start||!(fps>0)||!Number.isSafeInteger(count)||
       (floor!==undefined&&!Number.isFinite(floor)))throw Error("paper scan: invalid timing or floor");
    let maxStrain=0,minY=Infinity,maxStacks=0,previous:number|undefined;
    for(let i=0;i<=count;i++){
      const time=Math.min(end,start+i/fps),pose=at(time),report=audit(time,pose);
      minY=Math.min(minY,report.minY);
      maxStrain=Math.max(maxStrain,report.strain);
      maxStacks=Math.max(maxStacks,report.stacks.length);
      const active=folds.flatMap(({during:[a,b],degrees},k)=>a<=time&&time<=b?[{
        fold:k+1,degrees:degrees*hinges[k].progress(time),
        previousDegrees:previous===undefined?undefined:degrees*hinges[k].progress(previous)
      }]:[]);
      const hit=report.piercings[0];
      if(hit)return {ok:false as const,time,previous,active,panels:hit.map(f=>faces[f].map(id=>uvs[id])),
        detail:"Panels "+hit.join(" and ")+" cross. Reduce travel toward the previous angle or move the obstructing flap first."};
      if(floor!==undefined&&report.minY<floor-eps){
        const uv=uvs[pose.findIndex(p=>p[1]===report.minY)];
        return {ok:false as const,time,previous,active,uv,
          detail:"UV "+uv.join(",")+" below floor by "+(floor-report.minY)+" m. Reverse the hinge direction or raise the center."};
      }
      previous=time;
    }
    return {ok:true as const,maxStrain,minY,maxStacks,samples:count+1};
  }
  function bake({fps,duration}:{fps:number;duration:number}){
    const count=Math.ceil(fps*duration)+1;
    if(!(fps>0&&duration>0&&count*uvs.length<=5592405))throw Error("paper: use positive fps and duration within the 64 MiB cache budget");
    const frames=Array.from({length:count},(_,i)=>at(i/fps));
    return {positions:frames[0],triangles,uvs,flat:true,deform:{kind:"cache" as const,rate:fps,frames}};
  }
  // Local kinematics is also used by the finite stock renderer.
  const plan={carry,localAt,hinges,ready,paths:panels.map(f=>f.moves),
    source:(p:UV,t:number)=>initial?initial.point(p,t):rest(p)};
  return {uvs,faces,triangles,at,grip,clearance,fitPad,audit,scan,bake,plan};
}
