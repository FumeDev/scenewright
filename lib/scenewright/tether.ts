/** Offline simulation of a single open, inextensible cord. Coordinates in metres,
 * +Y up. Pinned material points and capsule obstacles are kinematic. */
import type {RopePose,RopeGuard} from "scenewright/rope";
type V3=[number,number,number];
type Vec=readonly number[];
export interface TetherOptions {
  /** Use ropePath(...).fit(length) to lay out the initial loose cord. */
  initial:RopePose;
  /** One link should be slightly longer than a cord diameter plus skin. */
  segments:number;
  fps:number;
  duration:number;
  /** u is a material fraction at an exact vertex. Return null to release.
   * On regrasp, start at the current material point to avoid a jump. */
  pins?:readonly {u:number;at:(t:number)=>Vec|null}[];
  /** Moving sphere or capsule colliders, in stable order. */
  guards?:(t:number)=>readonly RopeGuard[];
  floor?:number;
  gravity?:Vec;
  /** Preferred buckling direction for a perfectly straight compressed span
   * with no lateral motion. Defaults to gravity or a transverse world axis. */
  sag?:Vec;
  /** Exponential velocity decay per second. */
  damping?:number;
  /** Angular smoothing, 0 (limp) to 1 (stiffer). */
  bend?:number;
  /** Extra contact gap, default 2% of radius. */
  skin?:number;
  /** Nominal integration steps per frame. Fast motion automatically subdivides. */
  substeps?:number;
  /** Maximum nonlinear passes per integration step. */
  iterations?:number;
  /** Target maximum local link and contact error in metres. */
  tolerance?:number;
  /** Settle under gravity before time zero, holding controls at t=0. */
  settle?:number;
  /** Stop on an unconverged substep instead of retaining the diagnostic. */
  strict?:boolean;
}
export interface TetherFrames {
  fps:number;
  radius:number;
  length:number;
  /** Includes the final boundary frame. */
  frames:V3[][];
}
const dist=(a:Vec,b:Vec)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const copy=(p:Vec):V3=>[p[0],p[1],p[2]];
function xyz(p:Vec):V3{
  if(p?.length!==3||!p.every(Number.isFinite))throw Error("Tether needs finite XYZ points");
  return copy(p);
}
function positive(x:number,label:string){
  if(!Number.isFinite(x)||x<=0)throw Error("Expected positive "+label);
  return x;
}
function count(x:number){
  if(!Number.isSafeInteger(x)||x<1)throw Error("Expected a positive integer tether count");
  return x;
}
const clamp=(s:number)=>Math.max(0,Math.min(1,s));
const sub=(a:Vec,b:Vec):V3=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const unit=(v:V3):V3=>{
  const d=positive(Math.hypot(...v),"tangent magnitude. Check for folded or collapsed links");
  return [v[0]/d,v[1]/d,v[2]/d];
};

/** Create a seekable clip from a JSON-serializable bake. pose(t) reads the
 * nearest baked frame. Use matching fps and segments in ropeTube. */
export function tetherPlayback(bake:TetherFrames) {
  const {fps,radius,length,frames}=bake;
  positive(fps,"fps");positive(radius,"radius");positive(length,"length");
  const n=count(frames[0]?.length-1);
  for(const p of frames){
    if(p.length!==n+1)throw Error("Tether topology changed");
    for(const v of p)xyz(v);
  }
  function index(t:number) {
    if(!Number.isFinite(t)||t<0||t*fps>frames.length-1+1e-7)throw Error("Time outside tether bake: "+t);
    return Math.round(t*fps);
  }
  function pose(t:number):RopePose {
    const p=frames[index(t)];
    function sample(m:number,tangent=false):V3 {
      if(!(m>=0&&m<=length))throw Error("Material coordinate outside tether");
      const f=m/length*n,i=Math.min(n-1,Math.floor(f)),u=f-i;
      const a=tangent?sub(p[i+1],p[Math.max(0,i-1)]):p[i];
      const b=tangent?sub(p[Math.min(n,i+2)],p[i]):p[i+1];
      const v:V3=[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,a[2]+(b[2]-a[2])*u];
      return tangent?unit(v):v;
    }
    const maxLink=Math.max(...p.slice(1).map((v,i)=>dist(v,p[i])));
    return {radius,length,speedBound:maxLink*n/length,contacts:[],at:m=>sample(m),tangent:m=>sample(m,true),
      points:k=>k===n?p.map(copy):Array.from({length:count(k)+1},(_,i)=>sample(length*(i/k))),
      chordBound:k=>count(k)%n===0?0:maxLink*n/(2*k)};
  }
  return {bake,segments:n,index,pose};
}

/** Bake once outside video(). Project all link lengths together with a
 * tridiagonal Newton step, alternating with unilateral segment contacts.
 * No friction or torsion. Inspect worst after baking and check rendered meshes. */
export function tether(options:TetherOptions) {
  const {initial,segments:n,fps,duration,pins=[],floor,guards=()=>[],damping=2,bend=.2,
    iterations=24,settle=0,strict=false}=options;
  const {length,radius}=initial;
  count(n);positive(length,"length");positive(radius,"radius");positive(fps,"fps");positive(duration,"duration");
  const {skin=.02*radius,tolerance=.001*radius,substeps=Math.max(1,Math.ceil(120/fps))}=options;
  const g=xyz(options.gravity??[0,-9.81,0]),h=length/n,width=2*radius+skin;
  const steps=count(substeps),dt=1/(steps*fps);
  positive(tolerance,"solver tolerance");count(iterations);
  if(![skin,damping,bend,settle,floor??0].every(Number.isFinite)||skin<0||damping<0||settle<0||bend<0||bend>1)
    throw Error("Invalid tether settings. Use nonnegative skin, damping, settle and bend in [0,1]");
  if(h<width)throw Error("Use at most "+Math.floor(length/width)+" links so adjacent runs can clear a diameter plus skin");
  const p=initial.points(n).map(xyz);
  if(p.length!==n+1)throw Error("Expected segments + 1 initial points");
  const zero=():V3=>[0,0,0];
  const velocity=p.map(zero),directions=p.map(zero);
  const w=new Float64Array(n+1),diag=new Float64Array(n),off=new Float64Array(n),lambda=new Float64Array(n);
  const grips=pins.map(({u,at})=>{
    const i=Math.round(n*u);
    if(!(u>=0&&u<=1&&Math.abs(u*n-i)<1e-8))throw Error("Pin u="+u+" must lie on a link boundary. Try "+i+"/"+n);
    return {i,at};
  }).sort((a,b)=>a.i-b.i);
  const frames:V3[][]=[];
  let obstacles:readonly RopeGuard[]=[],time=0;
  function controls(t:number){
    time=t;
    w.fill(1);
    let prev=-1;
    for(const {i,at} of grips){
      const v=at(t);
      if(v===null)continue;
      if(prev===i)throw Error("Two active pins on vertex "+i);
      p[i]=xyz(v);w[i]=0;
      if(prev>=0){
        const excess=dist(p[prev],p[i])-(i-prev)*h;
        if(excess>1e-9||((i-prev===1)&&excess< -1e-9))
          throw Error("At "+t+" s pins "+prev+" and "+i+" disagree with available length by "+excess+" m. Move or release a grip");
      }
      prev=i;
    }
    obstacles=guards(t);
    for(const {a,b,radius:r} of obstacles){xyz(a);if(b)xyz(b);positive(r,"guard radius");}
  }

  // An exactly straight, axially compressed run is singular: the
  // linearized constraints cannot move it off axis. Seed a regular polygon
  // arc in a chosen plane, solving its turn angle from the chord length.
  const sag=options.sag?xyz(options.sag):g;
  function buckle(){
    let start=-1;
    for(let end=0;end<=n;end++)if(!w[end]){
      const begin=start;
      start=end;
      if(begin<0||end-begin<2)continue;
      const links=end-begin,d=dist(p[begin],p[end]);
      if(d<1e-10||links*h-d<1e-10)continue;
      let run=0;
      for(let i=begin;i<end;i++)run+=dist(p[i],p[i+1]);
      if(run-d>1e-10)continue;
      const axis=unit(sub(p[end],p[begin]));
      const transverse=(v:Vec):V3=>{
        const dot=axis[0]*v[0]+axis[1]*v[1]+axis[2]*v[2];
        return [v[0]-axis[0]*dot,v[1]-axis[1]*dot,v[2]-axis[2]*dot];
      };
      let side=transverse(sag);
      if(Math.hypot(...side)<1e-9)side=transverse(Math.abs(axis[1])<.95?[0,-1,0]:[1,0,0]);
      side=unit(side);
      let lo=0,hi=Math.PI;
      for(let k=0;k<40;k++){
        const m=(lo+hi)/2;
        if(h*Math.sin(m)>d*Math.sin(m/links))lo=m;else hi=m;
      }
      const angle=(lo+hi)/2,r=h/(2*Math.sin(angle/links));
      for(let j=1;j<links;j++){
        const a=angle*(2*j/links-1),x=d/2+r*Math.sin(a),y=r*(Math.cos(a)-Math.cos(angle));
        for(let k=0;k<3;k++)p[begin+j][k]=p[begin][k]+axis[k]*x+side[k]*y;
      }
    }
  }

  // Solve (J W Jᵀ + ε I) λ = rest − measured distance, then apply W Jᵀ λ.
  // W=0 at pins. Clamp large updates near singular straight runs.
  function lengths() {
    for(let i=0;i<n;i++){
      const a=p[i],b=p[i+1],v=directions[i];
      const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],d=Math.sqrt(x*x+y*y+z*z);
      if(!(d>1e-12))throw Error("Collapsed link "+i+" at "+time+" s. Check initial pose and grip jumps");
      v[0]=x/d;v[1]=y/d;v[2]=z/d;
      diag[i]=w[i]+w[i+1]+1e-8;lambda[i]=h-d;
      if(i){
        const u=directions[i-1];
        off[i]=-w[i]*(u[0]*v[0]+u[1]*v[1]+u[2]*v[2]);
        const k=off[i]/diag[i-1];
        diag[i]-=k*off[i];lambda[i]-=k*lambda[i-1];
      }
    }
    for(let i=n-1;i>=0;i--)lambda[i]=(lambda[i]-(i+1<n?off[i+1]*lambda[i+1]:0))/diag[i];
    for(let i=0;i<=n;i++)if(w[i]){
      const a=directions[i?i-1:0],b=directions[i],l=i?lambda[i-1]:0,r=i<n?lambda[i]:0;
      const x=l*a[0]-r*b[0],y=l*a[1]-r*b[1],z=l*a[2]-r*b[2];
      const k=Math.min(1,.5*h/Math.sqrt(x*x+y*y+z*z));
      p[i][0]+=x*k;p[i][1]+=y*k;p[i][2]+=z*k;
    }
  }

  let violation=0,issue="";
  function flag(error:number,message:string){
    if(error>violation){violation=error;issue=message;}
  }
  // Project the closest material pair, distributing displacement using the
  // same barycentric weights as the distance gradient. j < 0 is a fixed guard.
  function pair(i:number,j:number,c:Vec,d:Vec,width:number,apply:boolean){
    const a=p[i],b=p[i+1];
    for(let k=0;k<3;k++){
      if(Math.max(a[k],b[k])+width<Math.min(c[k],d[k])||Math.min(a[k],b[k])-width>Math.max(c[k],d[k]))return;
    }
    const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=d[0]-c[0],vy=d[1]-c[1],vz=d[2]-c[2];
    const x=a[0]-c[0],y=a[1]-c[1],z=a[2]-c[2];
    const A=ux*ux+uy*uy+uz*uz,B=ux*vx+uy*vy+uz*vz,C=vx*vx+vy*vy+vz*vz;
    const D=ux*x+uy*y+uz*z,E=vx*x+vy*y+vz*z,det=A*C-B*B;
    let s=det>1e-14*A*C?clamp((B*E-C*D)/det):0;
    const t=C?clamp((B*s+E)/C):0;
    s=A?clamp((B*t-D)/A):0;
    const dx=x+s*ux-t*vx,dy=y+s*uy-t*vy,dz=z+s*uz-t*vz;
    const separation=Math.sqrt(dx*dx+dy*dy+dz*dz),gap=width-separation;
    if(gap<=0)return;
    if(gap>violation)flag(gap,"link "+i+" touches "+(j<0?(obstacles[-1-j].name??"guard "+(-1-j)):"link "+j));
    if(!apply||separation<1e-12)return;
    const wa=w[i]*(1-s),wb=w[i+1]*s,wc=j<0?0:w[j]*(1-t),wd=j<0?0:w[j+1]*t;
    const sum=wa*(1-s)+wb*s+wc*(1-t)+wd*t;
    if(sum<1e-12)return;
    const scale=Math.min(1.65*gap/sum,h)/separation;
    for(let k=0;k<3;k++){
      const q=(k===0?dx:k===1?dy:dz)*scale;
      a[k]+=wa*q;b[k]+=wb*q;
      if(j>=0){p[j][k]-=wc*q;p[j+1][k]-=wd*q;}
    }
  }
  // Cache pairs with a half-diameter buffer. Once a vertex moves by
  // a quarter diameter, rebuild before testing for convergence.
  const nearby:number[][]=p.map(()=>[]),reference=p.map(copy);
  let rebuild=true;
  function candidates(){
    const r=width*.25;
    for(let i=0;i<=n&&!rebuild;i++){
      const a=reference[i],b=p[i],x=a[0]-b[0],y=a[1]-b[1],z=a[2]-b[2];
      if(x*x+y*y+z*z>=r*r)rebuild=true;
    }
    if(!rebuild)return;
    rebuild=false;
    for(let i=0;i<=n;i++){
      const a=p[i];
      reference[i][0]=a[0];reference[i][1]=a[1];reference[i][2]=a[2];
      if(i===n)break;
      const b=p[i+1],list=nearby[i];
      list.length=0;
      const pad=width*1.5;
      const l=Math.min(a[0],b[0])-pad,r=Math.max(a[0],b[0])+pad;
      const bottom=Math.min(a[1],b[1])-pad,top=Math.max(a[1],b[1])+pad;
      const back=Math.min(a[2],b[2])-pad,front=Math.max(a[2],b[2])+pad;
      for(let j=i+2;j<n;j++){
        const c=p[j],d=p[j+1];
        if((c[0]<l&&d[0]<l)||(c[0]>r&&d[0]>r)||(c[1]<bottom&&d[1]<bottom)||(c[1]>top&&d[1]>top)
          ||(c[2]<back&&d[2]<back)||(c[2]>front&&d[2]>front))continue;
        list.push(j);
      }
    }
  }
  function contacts(apply:boolean){
    candidates();
    violation=0;issue="";
    for(let i=0;i<=n;i++){
      if(floor!==undefined){
        const dy=floor+radius+skin-p[i][1];
        if(dy>violation)flag(dy,"floor at vertex "+i);
        if(dy>0&&apply&&w[i])p[i][1]+=dy;
      }
      if(i===n)continue;
      // Avoid hairpins where successive rings could fold through each other.
      if(i+2<=n){
        const a=p[i],b=p[i+2],x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2];
        const d=Math.sqrt(x*x+y*y+z*z),gap=Math.SQRT2*h-d;
        if(gap>violation)flag(gap,"bend over 90 degrees at "+(i+1));
        if(gap>0&&apply&&d>0&&w[i]+w[i+2]){
          const q=1.5*gap/d/(w[i]+w[i+2]);
          for(let k=0;k<3;k++){
            const v=q*(b[k]-a[k]);
            a[k]-=w[i]*v;b[k]+=w[i+2]*v;
          }
        }
      }
      for(let j=0;j<obstacles.length;j++){
        const g=obstacles[j];
        pair(i,-1-j,g.a,g.b??g.a,radius+skin+g.radius,apply);
      }
      for(const j of nearby[i])pair(i,j,p[j],p[j+1],width,apply);
    }
  }
  function measure(){
    let total=0,link=0;
    for(let i=0;i<n;i++){
      const l=dist(p[i],p[i+1]),error=Math.abs(l-h);
      if(error>violation)flag(error,"length at link "+i);
      total+=l;link=Math.max(link,error);
    }
    return {total:Math.abs(total-length),link};
  }
  function project(){
    buckle();
    for(let pass=0;pass<iterations;pass++){
      lengths();contacts(true);
      if(violation<=tolerance){
        measure();
        if(violation<=tolerance)break;
      }
    }
    contacts(false);
    const penetration=violation,{total,link}=measure();
    if(!Number.isFinite(total))throw Error("Unstable tether at "+time+" s");
    return {time,error:violation,penetration,link,total,detail:issue+" at "+time+" s, residual "+violation+" m. Check grips, clearance or increase iterations"};
  }
  controls(0);
  let worst=project(),previous=worst,stepsTaken=0;
  const maxima={link:worst.link,total:worst.total,penetration:worst.penetration};
  const reports:typeof worst[]=[];
  if(worst.penetration>=radius)throw Error("Invalid initial tether. "+worst.detail);
  if(strict&&worst.error>tolerance)throw Error(worst.detail);
  function advance(start:number,end:number,depth=0){
    const delta=end-start,k=Math.exp(-damping*delta),old=p.map(copy),before=obstacles;
    controls(Math.min(duration,Math.max(0,end)));
    if(before.length!==obstacles.length)throw Error("Keep tether guards in stable order, move inactive ones away");
    // Fourth spatial difference smooths local kinks without pulling a
    // straight cord taut. Integrate only in prediction, before projection.
    const stiffness=bend*Math.min(.04,480*delta*delta);
    for(let i=0;i<=n;i++)if(w[i]){
      for(let axis=0;axis<3;axis++){
        const curvature=(j:number)=>j<=0||j>=n?0:old[j-1][axis]+old[j+1][axis]-2*old[j][axis];
        const smooth=2*curvature(i)-curvature(i-1)-curvature(i+1);
        p[i][axis]=old[i][axis]+k*velocity[i][axis]*delta+g[axis]*delta*delta+stiffness*smooth;
      }
    }
    let step=0;
    for(let i=0;i<before.length;i++){
      const a=before[i],b=obstacles[i];
      step=Math.max(step,dist(a.a,b.a),dist(a.b??a.a,b.b??b.a),Math.abs(a.radius-b.radius));
    }
    for(let i=0;i<=n;i++)step=Math.max(step,dist(old[i],p[i]));
    const limit=.55*radius;
    const result=step>limit?null:project();
    if(result)for(let i=0;i<=n;i++)step=Math.max(step,dist(old[i],p[i]));
    // Bound endpoint travel on accepted substeps. If the projected step
    // was too large, restore the previous state and bisect time.
    if(!result||step>limit||result.penetration>=.4*radius){
      if(depth>=10)throw Error("Cannot resolve tether near "+end+" s. Check sudden pin/guard motion or trapped cord. "+(result?.detail??"Step "+step+" m"));
      for(let i=0;i<=n;i++)p[i]=old[i];
      obstacles=before;
      const mid=(start+end)/2;
      advance(start,mid,depth+1);advance(mid,end,depth+1);return;
    }
    stepsTaken++;
    if(strict&&result.error>tolerance)throw Error(result.detail);
    maxima.link=Math.max(maxima.link,result.link);
    maxima.total=Math.max(maxima.total,result.total);
    maxima.penetration=Math.max(maxima.penetration,result.penetration);
    if(result.error>worst.error)worst=result;
    if(result.error>previous.error)previous=result;
    for(let i=0;i<=n;i++)for(let axis=0;axis<3;axis++)velocity[i][axis]=(p[i][axis]-old[i][axis])/delta;
  }
  for(let k=Math.ceil(settle/dt);k>0;k--)advance(-k*dt,(1-k)*dt);
  const last=Math.ceil(duration*fps);
  for(let f=0;f<=last;f++){
    if(f>0){
      previous={...worst,error:-1};
      for(let j=0;j<steps;j++)advance((f-1+j/steps)/fps,(f-1+(j+1)/steps)/fps);
    }
    frames.push(p.map(copy));reports.push(previous);
  }
  const clip=tetherPlayback({fps,length,radius,frames});
  return {...clip,worst,maxima,stepsTaken,residual:(t:number)=>reports[clip.index(t)]};
}
