/** Volume-based pouring between moving circular vessels. Metres, seconds, degrees
 * and millilitres. A plane clips the actual bore. Excess leaves the lowest lip
 * in ballistic parcels. A receiver is credited on impact, never at emission. */
import type {buffer} from "scenewright";
import type {SurfacePart,Patch} from "scenewright/surfaces";
type V=[number,number,number];
type Pair=[number,number];
type Paint=Partial<Omit<Patch,"rest"|"cells"|"copies"|"position"|"wrapU"|"wrapV"|"mesh">>;
export interface SolidPose {
  /** World center in metres. Euler degrees around X, then Y, then Z. */
  center:V;
  rotation?:V;
}
export interface WetBody {
  /** Exactly one of radius (sphere), radii (ellipsoid) or size (full box). */
  radius?:number;
  radii?:V;
  size?:V;
  /** Relative to liquid density. Default .6. Values over 1 sink. */
  relativeDensity?:number;
  /** Initial world pose. Without center, start at hydrostatic equilibrium
   * above local XZ offset, or on the bottom if there is too little fluid. */
  center?:V;
  rotation?:V;
  offset?:Pair;
  /** Initial world velocities, m/s and degrees/s. */
  velocity?:V;
  spin?:V;
  /** Supply a prescribed world path for plungers or suspended objects.
   * These still displace fluid and redirect jets, but ignore force input. */
  path?:(seconds:number)=>SolidPose;
  /** Water damping rates per second. Default 6 and 7. */
  drag?:number;
  angularDrag?:number;
  /** Preferred world direction separating two runoff streams. */
  split?:V;
  paint?:Paint;
}
export interface WetState {
  center:V;
  /** Orthonormal local directions in world coordinates. */
  x:V;y:V;z:V;
  velocity:V;
  /** World angular velocity, degrees/s. */
  spin:V;
  /** Solid and submerged volumes in ml. */
  volume:number;
  displaced:number;
  /** Centroid of the submerged region, or center when dry. */
  buoyancyCenter:V;
  /** Net delivered impulse during this sample in N s, assuming water. */
  impulse:V;
}
export interface VesselPose {
  /** Interior floor center OR hold the +X pouring edge at lip. */
  bottom?:V;
  lip?:V;
  /** Degrees toward +X. Heading rotates that direction toward +Z. */
  tilt?:number;
  heading?:number;
}
export interface Vessel {
  /** Interior radius and height to the rim, metres. */
  radius:number;
  height:number;
  pose:VesselPose|((t:number)=>VesselPose);
  /** Initial millilitres. */
  ml?:number;
  /** Acceleration response, 0 disables. Default 1. */
  slosh?:number;
  /** Damping ratio for the first slosh mode. Default .32. */
  damping?:number;
  /** A buoyant sphere guided parallel to the vessel axis. Its submerged
   * volume displaces liquid, including when resting against the floor. */
  float?:{radius:number;relativeDensity:number;offset?:Pair;color?:string};
  /** Independent rigid bodies in the bore. Alternative to float. */
  bodies?:Record<string,WetBody>;
  paint?:Paint;
  liquid?:Paint;
  /** Ceramic wall thickness, color and optional WGSL paint expression. */
  wall?:number;
  color?:string;
}
export interface LiquidOptions {
  vessels:Record<string,Vessel>;
  duration:number;
  /** Physics samples/sec, preferably a multiple of film fps. Default 180. */
  rate?:number;
  gravity?:number;
  floor?:number;
}
const PI=Math.PI,deg=PI/180;
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,k:number):V=>[k*a[0],k*a[1],k*a[2]];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const len=(a:V)=>Math.hypot(...a);
const unit=(a:V)=>mul(a,1/len(a));
const clamp=(x:number,a:number,b:number)=>Math.min(b,Math.max(a,x));
const positive=(x:number)=>Number.isFinite(x)&&x>0;
const finite=(a:number[],n:number)=>a?.length===n&&a.every(Number.isFinite);
const mix=(a:V,b:V,f:number)=>add(a,mul(sub(b,a),f));
const cap=(r:number,d:number)=>PI*d*d*(r-d/3);

function geometry(v:Vessel,t:number){
  const {bottom,lip,tilt=0,heading=0}=typeof v.pose==="function"?v.pose(t):v.pose;
  if(!!bottom===!!lip||!finite((bottom??lip)!,3)||!Number.isFinite(heading)||!(Math.abs(tilt)<=90))
    throw Error("liquid: at "+t+"s specify one finite bottom or lip, heading and tilt within ±90°");
  const a=tilt*deg,h=heading*deg,ca=Math.cos(a),sa=Math.sin(a),ch=Math.cos(h),sh=Math.sin(h);
  const axis:V=[sa*ch,ca,sa*sh],x:V=[ca*ch,-sa,ca*sh],z:V=[-sh,0,ch];
  const origin=bottom??sub(sub(lip!,mul(x,v.radius)),mul(axis,v.height));
  const rim=add(origin,mul(axis,v.height));
  return {origin,axis,x,z,rim};
}
type Geometry=ReturnType<typeof geometry>;

const zero=():V=>[0,0,0];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const turn=(p:V,a:V,angle:number)=>{
  const c=Math.cos(angle);
  return add(add(mul(p,c),mul(cross(a,p),Math.sin(angle))),mul(a,(1-c)*dot(a,p)));
};
const worldDir=(b:WetState,p:V)=>add(add(mul(b.x,p[0]),mul(b.y,p[1])),mul(b.z,p[2]));
const bodyDir=(b:WetState,p:V):V=>[dot(b.x,p),dot(b.y,p),dot(b.z,p)];
const hadamard=(a:V,b:V):V=>[a[0]*b[0],a[1]*b[1],a[2]*b[2]];
const axis=(i:number):V=>i===0?[1,0,0]:i===1?[0,1,0]:[0,0,1];
function attitude(rotation:V){
  if(!finite(rotation,3))throw Error("liquid: invalid body rotation");
  function orient(p:V){
    for(let i=0;i<3;i++)if(rotation[i])p=turn(p,axis(i),deg*rotation[i]);
    return p;
  }
  return {x:orient(axis(0)),y:orient(axis(1)),z:orient(axis(2))};
}
interface Solid {
  name:string;spec:WetBody;r:V;inv:V;box:boolean;density:number;volume:number;
  mass:number;inverseInertia:V;
}
function solids(v:Vessel):Solid[]{
  if(v.float&&Object.keys(v.bodies??{}).length)throw Error("liquid: use either float or bodies");
  return Object.entries(v.bodies??{}).map(([name,spec])=>{
    const {radius,radii,size,relativeDensity:density=.6}=spec;
    const r:V=size?mul(size,.5):radii??[radius!,radius!,radius!];
    if(!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name)||[radius,radii,size].filter(x=>x!==undefined).length!==1||
      !finite(r,3)||!r.every(positive)||!positive(density)||!finite(spec.offset??[0,0],2)||
      [spec.center,spec.rotation,spec.velocity,spec.spin,spec.split].some(p=>p!==undefined&&!finite(p,3))||
      spec.split&&len(spec.split)<1e-9||[spec.drag??6,spec.angularDrag??7].some(x=>!(x>=0&&Number.isFinite(x)))||
      spec.path&&spec.center||spec.offset&&(spec.center||spec.path))
      throw Error("liquid: check shape, initial pose and density of "+name);
    const volume=(size?8:4/3*PI)*r[0]*r[1]*r[2]*1e6,mass=density*volume*.001;
    const inv=r.map(a=>1/a) as V;
    const inverseInertia=r.map((_,i)=>(size?3:5)/(mass*(r[(i+1)%3]**2+r[(i+2)%3]**2))) as V;
    return {name,spec,r,inv,box:!!size,density,volume,mass,inverseInertia};
  });
}

// Exact half-space integration. An ellipsoid is an affine unit sphere.
// For a box the projected coordinates are independent uniform variables.
// Inclusion-exclusion over a clipped simplex gives volume and first moments.
function section(s:Solid,b:WetState,up:V){
  const n=bodyDir(b,up),r=s.r;
  const q=hadamard(r,n);
  const extent=s.box?Math.abs(q[0])+Math.abs(q[1])+Math.abs(q[2]):len(q);
  const axes:number[]=[],width:V=[0,0,0];
  let span=0,product=1;
  if(s.box)for(let i=0;i<3;i++){
    const w=2*Math.abs(q[i]);
    if(w>extent*2e-6){
      axes.push(i);width[i]=w;span+=w/2;product*=w*axes.length;
    }
  }
  const count=axes.length;
  function fraction(level:number,moment?:V){
    if(level<=-extent)return 0;
    if(level>=extent)return 1;
    if(!s.box){
      const t=level/extent;
      if(moment)for(let i=0;i<3;i++)moment[i]=-3/16*(1-t*t)**2*r[i]*q[i]/extent;
      return .25*(2+3*t-t*t*t);
    }
    // Reflect deep cuts to the smaller cap to avoid cancellation.
    if(count===3){
      let i=0;
      if(width[1]>width[i])i=1;
      if(width[2]>width[i])i=2;
      const w=width[i];
      if(w>=span+Math.abs(level)){
        const f=.5+level/w;
        if(moment){
          let variance=0;
          for(let j=0;j<3;j++)if(j!==i){
            variance+=(width[j]/w)**2/12;
            moment[j]=-q[j]*s.r[j]/(3*w);
          }
          moment[i]=(f*f-f+variance)*r[i]*Math.sign(q[i]);
        }
        return f;
      }
    }
    const h=span-Math.abs(level);
    let f=0;
    for(let mask=0;mask<1<<count;mask++){
      let x=h,sign=1;
      for(let j=0;j<count;j++)if(mask&(1<<j)){x-=width[axes[j]];sign=-sign;}
      if(x<=0)continue;
      const w=sign*(count===3?x*x*x:count===2?x*x:x)/product;
      f+=w;
      if(moment)for(let j=0;j<count;j++){
        const i=axes[j];
        moment[i]+=w*(x/((count+1)*width[i])+(mask&(1<<j)?.5:-.5))*2*r[i]*Math.sign(q[i]);
      }
    }
    return clamp(level>0?1-f:f,0,1);
  }
  return {extent,fraction};
}

function hydro(s:Solid,b:WetState,origin:V,axis:V,up:V,auto:boolean){
  const {extent,fraction}=section(s,b,up);
  const c=dot(up,sub(b.center,origin));
  const free=auto&&s.density<1;
  function displaced(level:number){
    const f=fraction(level-c);
    return s.volume*(free?Math.min(s.density,f):f);
  }
  function commit(level:number){
    let height=level-c;
    if(free&&fraction(height)>s.density){
      let lo=-extent,hi=extent;
      for(let k=0;k<44;k++){
        const mid=(lo+hi)*.5;
        if(fraction(mid)<s.density)lo=mid;else hi=mid;
      }
      b.center=add(b.center,mul(axis,(height-hi)/dot(axis,up)));height=hi;
    }
    const moment=zero(),f=fraction(height,moment);
    b.displaced=f*s.volume;
    b.buoyancyCenter=f>1e-9?add(b.center,worldDir(b,mul(moment,1/f))):b.center;
  }
  return {displaced,commit};
}
type BodyMap=Record<string,WetState>;
function startBodies(shapes:Solid[],g:Geometry,t:number):BodyMap{
  const bodies:BodyMap=Object.create(null);
  for(const s of shapes){
    const a=s.spec,pose=a.path?.(t);
    const center=pose?.center??a.center??g.origin;
    if(!finite(center,3)||a.path&&!pose)throw Error("liquid: invalid body pose on "+s.name);
    const b:WetState={center,...attitude(pose?.rotation??a.rotation??zero()),
      velocity:a.velocity??zero(),spin:a.spin??zero(),volume:s.volume,displaced:0,buoyancyCenter:center,impulse:zero()};
    if(!pose&&!a.center){
      const [x,z]=a.offset??[0,0];
      b.center=add(g.origin,add(mul(g.axis,section(s,b,g.axis).extent),add(mul(g.x,x),mul(g.z,z))));
    }
    bodies[s.name]=b;
  }
  return bodies;
}

/** Free surface in local radial coordinates. x points downhill. For plane
 * level c, wet column height is max(0,(c+s*x)/k). Its integral uses the
 * circular segment area and first moment, including partially dry bottoms. */
function reservoir(v:Vessel,geom:Geometry,up:V,available:number,shapes:Solid[]=[],bodies:BodyMap=Object.create(null),initial=false){
  const {origin,axis,x,z,rim}=geom,{radius:r,height:h,float:f}=v;
  const k=dot(axis,up),perp=sub(mul(axis,k),up),s=len(perp);
  const down=s<1e-10?x:unit(perp),lip=add(rim,mul(down,r));
  const b=f?.radius??0,off=f?.offset??[0,0];
  const offset=add(mul(x,off[0]),mul(z,off[1])),projection=dot(offset,down);
  if(f&&k<=1e-5)throw Error("liquid: keep guided float axis above horizontal");
  if(shapes.length&&k<=1e-5)throw Error("liquid: keep a body vessel above horizontal");
  const wet=shapes.map(a=>hydro(a,bodies[a.name],origin,axis,up,initial&&!a.spec.center&&!a.spec.path));
  let draft=0;
  if(f){
    let lo=0,hi=2*b;
    for(let i=0;i<40;i++){
      const mid=.5*(lo+hi);
      if(cap(b,mid)<f.relativeDensity*cap(b,2*b))lo=mid;else hi=mid;
    }
    draft=(lo+hi)*.5;
  }
  const floatHeight=(c:number)=>Math.max(b,(c+s*projection+b-draft)/k);
  const displaced=(c:number)=>f?cap(b,clamp(c+s*projection-k*floatHeight(c)+b,0,2*b)):0;
  function measure(c:number){
    if(k<=1e-9)return 0;
    const cut=s<1e-10?-r:clamp(-c/s,-r,r);
    const half=Math.sqrt(Math.max(0,r*r-cut*cut));
    const area=r*r*Math.acos(cut/r)-cut*half;
    let ml=1e6*((c*area+s*2/3*half**3)/k-displaced(c));
    for(const q of wet)ml-=q.displaced(c);
    return Math.max(0,ml);
  }
  const limit=k*h-s*r,capacity=measure(limit),ml=Math.min(available,capacity);
  let lo=-s*r,hi=limit;
  if(ml>0&&ml<capacity)for(let i=0;i<44;i++){
    const mid=(lo+hi)*.5;
    if(measure(mid)<ml)lo=mid;else hi=mid;
  }
  const level=ml===0?-s*r:hi;
  const floatCenter=f?add(add(origin,offset),mul(axis,floatHeight(level))):undefined;
  let displacement=displaced(level)*1e6;
  for(const q of wet)q.commit(level);
  for(const shape of shapes)displacement+=bodies[shape.name].displaced;
  return {...geom,lip,up,down,level,ml,capacity,overflow:available-ml,displaced:displacement,floatCenter,bodies};
}
type Basin=ReturnType<typeof reservoir>;

// Support functions are shared by the bore constraints and the clearance audit.
function support(s:Solid,b:WetState,n:V):V{
  const q=bodyDir(b,n),d=hadamard(s.r,q);
  if(s.box)return worldDir(b,[s.r[0]*Math.sign(q[0]),s.r[1]*Math.sign(q[1]),s.r[2]*Math.sign(q[2])]);
  return worldDir(b,hadamard(s.r,unit(d)));
}
const bound=(s:Solid)=>s.box?len(s.r):Math.max(...s.r);
function wall(s:Solid,b:WetState,g:Geometry,v:Vessel){
  const p=sub(b.center,g.origin);
  const radial=(p:V)=>sub(p,mul(g.axis,dot(p,g.axis)));
  const center=radial(p);
  if(len(center)+bound(s)<v.radius||dot(p,g.axis)-section(s,b,g.axis).extent>v.height)return;
  let n=g.x,depth=-Infinity;
  const trial=(dir:V)=>{
    const d=dot(dir,add(center,support(s,b,dir)))-v.radius;
    if(d>depth){depth=d;n=dir;}
  };
  if(s.box){
    for(let i=0;i<8;i++){
      const q=radial(add(p,worldDir(b,[s.r[0]*(i&1?1:-1),s.r[1]*(i&2?1:-1),s.r[2]*(i&4?1:-1)])));
      if(len(q)>1e-10)trial(unit(q));
    }
  }else if(s.r[0]===s.r[1]&&s.r[1]===s.r[2]){
    trial(len(center)>1e-10?unit(center):g.x);
  }else{
    const at=(a:number)=>add(mul(g.x,Math.cos(a)),mul(g.z,Math.sin(a)));
    for(let j=0;j<16;j++)trial(at(j*PI/8));
    for(let step=PI/16;step>1e-6;step*=.5){
      const a=Math.atan2(dot(n,g.z),dot(n,g.x));
      trial(at(a+step));trial(at(a-step));
    }
  }
  return {normal:mul(n,-1),depth};
}
function bottom(s:Solid,b:WetState,g:Geometry) {
  return dot(g.axis,sub(g.origin,b.center))+section(s,b,g.axis).extent;
}
function pairOverlap(a:Solid,x:WetState,b:Solid,y:WetState){
  const delta=sub(x.center,y.center);
  if(len(delta)>bound(a)+bound(b))return;
  let depth=Infinity,normal=axis(0);
  function tryAxis(v:V) {
    if(len(v)<1e-10)return;
    const n=mul(v,(dot(v,delta)<0?-1:1)/len(v));
    const q=dot(n,sub(add(support(a,x,n),support(b,y,n)),delta));
    if(q<depth){depth=q;normal=n;}
  }
  tryAxis(delta);
  for(const u of [x.x,x.y,x.z]){
    tryAxis(u);
    if(a.box&&b.box)for(const v of [y.x,y.y,y.z])tryAxis(cross(u,v));
  }
  for(const v of [y.x,y.y,y.z])tryAxis(v);
  if(a.box!==b.box){
    const r=a.box?a.r:b.r,t=a.box?x:y,d=bodyDir(t,delta);
    tryAxis(worldDir(t,d.map((x,i)=>x-clamp(x,-r[i],r[i])) as V));
  }
  // Smooth support for ellipsoid pairs. Search for an additional
  // separating plane to reduce conservative contacts near curved ends.
  if(!a.box&&!b.box&&depth>0){
    let step=1/(bound(a)+bound(b));
    for(let i=0;i<14;i++){
      const prior=depth;
      tryAxis(add(normal,mul(sub(delta,add(support(a,x,normal),support(b,y,normal))),step)));
      if(prior===depth)step*=.5;
    }
  }
  return {normal,depth};
}
function inverse(s:Solid,b:WetState,torque:V){
  return worldDir(b,hadamard(s.inverseInertia,bodyDir(b,torque)));
}
function impulse(s:Solid,b:WetState,arm:V,j:V){
  if(s.spec.path)return;
  b.velocity=add(b.velocity,mul(j,1/s.mass));
  b.spin=add(b.spin,mul(inverse(s,b,cross(arm,j)),1/deg));
}
function bodyVelocity(b:WetState,arm:V){
  return add(b.velocity,cross(mul(b.spin,deg),arm));
}
function heldVelocity(p:V,g:Geometry,prev:Geometry,dt:number) {
  const d=sub(p,g.origin);
  const q=add(prev.origin,add(mul(prev.x,dot(d,g.x)),add(mul(prev.axis,dot(d,g.axis)),mul(prev.z,dot(d,g.z)))));
  return mul(sub(p,q),1/dt);
}
function drift(shapes:Solid[],old:Basin,g:Geometry,t:number,dt:number,gravity:number){
  const frames:BodyMap=Object.create(null);
  for(const s of shapes){
    const key=s.name,a=old.bodies[key],spec=s.spec;
    const b:WetState={...a,impulse:zero()};
    frames[key]=b;
    if(spec.path){
      const p=spec.path(t);
      if(!p||!finite(p.center,3))throw Error("liquid: invalid body path on "+s.name);
      Object.assign(b,attitude(p.rotation??spec.rotation??zero()));
      b.center=p.center;b.velocity=mul(sub(b.center,a.center),1/dt);
      b.spin=mul(add(cross(a.x,b.x),add(cross(a.y,b.y),cross(a.z,b.z))),.5/(dt*deg));
      continue;
    }
    const submerged=b.displaced/b.volume;
    const buoyancy=mul(old.up,gravity*.001*b.displaced);
    const water=heldVelocity(a.center,g,old,dt);
    impulse(s,b,sub(a.buoyancyCenter,a.center),mul(buoyancy,dt));
    const drag=(spec.drag??6)*Math.sqrt(submerged);
    b.velocity=mix(add(b.velocity,[0,-gravity*dt,0]),water,1-Math.exp(-dt*drag));
    b.center=add(a.center,mul(b.velocity,dt));
    const spinDrag=(spec.angularDrag??7)*Math.sqrt(submerged)*(1+len(b.spin)*deg*.08);
    b.spin=mul(b.spin,Math.exp(-dt*spinDrag));
    const angle=len(b.spin)*deg*dt;
    if(angle>1e-12){
      const n=unit(b.spin);
      b.x=unit(turn(a.x,n,angle));
      b.z=unit(cross(b.x,turn(a.y,n,angle)));
      b.y=cross(b.z,b.x);
    }
  }
  return frames;
}
function constrain(shapes:Solid[],bodies:BodyMap,g:Geometry,v:Vessel,prev:Geometry,dt:number){
  for(let k=0;k<16;k++){
    let worst=0;
    for(let i=0;i<shapes.length;i++){
      const s=shapes[i],b=bodies[s.name];
      if(!s.spec.path){
        const push=(n:V,depth:number)=>{
          if(depth<=1e-10)return;
          worst=Math.max(worst,depth);
          b.center=add(b.center,mul(n,depth));
          const closest=support(s,b,mul(n,-1));
          const points:V[]=[];
          if(s.box&&n===g.axis){
            // Balance the normal reactions across a flat landing. A single
            // extreme vertex can inject a new tipping impulse every tick.
            const tolerance=Math.min(...s.r)*.009;
            for(let i=0;i<8;i++){
              const arm=worldDir(b,[s.r[0]*(i&1?1:-1),s.r[1]*(i&2?1:-1),s.r[2]*(i&4?1:-1)]);
              if(dot(n,sub(arm,closest))<tolerance)points.push(arm);
            }
          } else points.push(closest);
          const contacts=points.map(arm=>{
            const r=cross(arm,n),effective=1/s.mass+dot(r,inverse(s,b,r));
            const target=heldVelocity(add(b.center,arm),g,prev,dt);
            const speed=dot(n,sub(bodyVelocity(b,arm),target));
            return {arm,effective,target,total:0,rebound:speed<-.25?-speed*.18:0};
          });
          for(let j=0;j<(contacts.length===1?1:12);j++)for(const c of contacts){
            const speed=dot(n,sub(bodyVelocity(b,c.arm),c.target));
            const push=Math.max(-c.total,(c.rebound-speed)/c.effective);
            c.total+=push;
            impulse(s,b,c.arm,mul(n,push));
          }
        };
        push(g.axis,bottom(s,b,g));
        const rim=wall(s,b,g,v);if(rim)push(rim.normal,rim.depth);
      }
      for(let j=0;j<i;j++){
        const a=shapes[j],p=bodies[a.name],overlap=pairOverlap(s,b,a,p);
        if(!overlap||overlap.depth<=1e-10)continue;
        const {normal:n,depth}=overlap;
        const wa=s.spec.path?0:1/s.mass,wb=a.spec.path?0:1/a.mass;
        if(!wa&&!wb)continue;
        worst=Math.max(worst,depth);
        b.center=add(b.center,mul(n,depth*wa/(wa+wb)));
        p.center=sub(p.center,mul(n,depth*wb/(wa+wb)));
        const speed=dot(n,sub(b.velocity,p.velocity));
        if(speed<0){
          const j=mul(n,-speed*(speed<-.15?1.17:1)/(wa+wb));
          b.velocity=add(b.velocity,mul(j,wa));p.velocity=sub(p.velocity,mul(j,wb));
        }
      }
    }
    if(worst<1e-9)return;
  }
}
function outside(shapes:Solid[],bodies:BodyMap,g:Geometry,v:Vessel) {
  let error=0,detail="";
  for(let i=0;i<shapes.length;i++){
    const s=shapes[i],b=bodies[s.name];
    const d=Math.max(bottom(s,b,g),wall(s,b,g,v)?.depth??0);
    if(d>error){error=d;detail=s.name+" outside bore";}
    for(let j=0;j<i;j++){
      const a=shapes[j],q=pairOverlap(s,b,a,bodies[a.name]);
      if(q&&q.depth>error){error=q.depth;detail=s.name+" intersects "+a.name;}
    }
  }
  return {error,detail};
}

/** Static tilt needed to leave a target volume behind. Use slosh:0 for
 * metered pours, and verify flight time and capture separately. */
export function pourAngle({radius,height}:Pick<Vessel,"radius"|"height">,remaining:number){
  const fixed:Vessel={radius,height,pose:{bottom:[0,0,0]}};
  if(!(remaining>=0&&remaining<=fillLevel(fixed).capacity))throw Error("liquid: target ml outside empty-to-full range");
  let lo=0,hi=90;
  for(let i=0;i<52;i++){
    const tilt=(lo+hi)*.5;
    const v:Vessel={...fixed,pose:{bottom:[0,0,0],tilt}};
    if(fillLevel(v).capacity>remaining)lo=tilt;else hi=tilt;
  }
  return (lo+hi)*.5;
}
/** Inspect a stationary or posed vessel with a specified effective up vector. */
export function fillLevel(v:Vessel,t=0,up:V=[0,1,0],ml=v.ml??0){
  const f=v.float;
  if(!positive(v.radius)||!positive(v.height)||!positive(v.wall??.002)||!finite(up,3)||!positive(len(up))||
     !(ml>=0&&Number.isFinite(ml))||!((v.slosh??1)>=0&&Number.isFinite(v.slosh??1))||
     !((v.damping??.32)>=0&&(v.damping??.32)<=1))throw Error("liquid: check vessel dimensions, volume, slosh and up");
  if(f&&(!positive(f.radius)||!finite(f.offset??[0,0],2)||Math.hypot(...(f.offset??[0,0]))+f.radius>v.radius||
    f.radius*2>v.height||!(f.relativeDensity>0&&f.relativeDensity<1)))
    throw Error("liquid: float must fit inside bore with 0 < relativeDensity < 1");
  const g=geometry(v,t),shapes=solids(v);
  const cup=reservoir(v,g,unit(up),ml,shapes,startBodies(shapes,g,t),true);
  const contact=outside(shapes,cup.bodies,g,v);
  if(contact.error>1e-7)throw Error("liquid: "+contact.detail+" at "+t+" s");
  return cup;
}
interface Runoff {
  vessel:string;body:string;
  a:V;b:V;
  angle:number;
  speed:number;
}
function unscale(s:Solid,b:WetState,p:V){
  return hadamard(s.inv,bodyDir(b,sub(p,b.center)));
}
function shell(s:Solid,q:V){
  const r=s.box?Math.max(Math.abs(q[0]),Math.abs(q[1]),Math.abs(q[2])):len(q);
  return mul(q,1/Math.max(1e-12,r));
}
function face(s:Solid,q:V){
  if(!s.box)return unit(hadamard(s.inv,q));
  let i=0;
  if(Math.abs(q[1])>Math.abs(q[i]))i=1;
  if(Math.abs(q[2])>Math.abs(q[i]))i=2;
  return mul(axis(i),Math.sign(q[i]));
}
// Sweep the jet centerline between the two moving local frames. This
// includes thin objects crossed entirely between two integration ticks.
function strike(s:Solid,prior:WetState,now:WetState,p:V,end:V){
  if(len(sub(p,prior.center))>bound(s)+len(sub(end,p))+len(sub(now.center,prior.center)))return;
  const a=unscale(s,prior,p),d=sub(unscale(s,now,end),a);
  let u=0;
  if(s.box){
    let leave=1;
    for(let i=0;i<3;i++){
      if(Math.abs(d[i])<1e-12){if(Math.abs(a[i])>1)return;}
      else {
        const x=(-1-a[i])/d[i],y=(1-a[i])/d[i];
        u=Math.max(u,Math.min(x,y));leave=Math.min(leave,Math.max(x,y));
      }
    }
    if(u>leave)return;
  }else{
    const b=dot(a,d),c=dot(a,a)-1,k=dot(d,d),disc=b*b-k*c;
    if(disc<0||k<1e-20||b>=0)return;
    u=Math.max(0,(-b-Math.sqrt(disc))/k);
    if(u>1)return;
  }
  const q=shell(s,add(a,mul(d,u)));
  if(dot(face(s,q),d)>=0||len(q)<1e-10)return;
  return {u,s,q,point:mix(p,end,u)};
}
type Strike=NonNullable<ReturnType<typeof strike>>;
function routePoint(s:Solid,a:V,b:V,t:number){
  const q=shell(s,add(mul(a,Math.cos(t)),mul(b,Math.sin(t))));
  return {offset:hadamard(q,s.r),normal:face(s,q)};
}
function follow(s:Solid,b:WetState,route:Runoff,radius:number,dt:number,gravity:number){
  const {a,b:side,angle,speed}=route;
  const point=(t:number)=>routePoint(s,a,side,t);
  const start=point(angle),delta=sub(point(angle+.001).offset,start.offset);
  const travel=unit(worldDir(b,delta));
  const nextSpeed=Math.sqrt(Math.max(.005,speed*speed-2*gravity*travel[1]*speed*dt));
  const nextAngle=angle+Math.min(.3,.001*dt*(speed+nextSpeed)*.5/Math.max(1e-10,len(delta)));
  const next=point(nextAngle);
  const arm=worldDir(b,next.offset),normal=worldDir(b,next.normal);
  const tangent=unit(worldDir(b,sub(point(nextAngle+.001).offset,next.offset)));
  const release=nextAngle>1.9||nextAngle>.12&&normal[1]<.055;
  const velocity=add(bodyVelocity(b,arm),mul(tangent,nextSpeed));
  const position=add(add(b.center,arm),mul(normal,.85*radius*Math.min(1,nextAngle*4)));
  return {position,velocity:release?add(velocity,mul(normal,.21*nextSpeed)):velocity,
    route:release?undefined:{...route,angle:nextAngle,speed:nextSpeed}};
}
function split(s:Solid,b:WetState,hit:Strike,p:Parcel,inside:string|undefined,vessel:string,
  velocity:V,dt:number,gravity:number){
  const a=unit(hit.q);
  const preferred=bodyDir(b,s.spec.split??[1,0,0]);
  let side=sub(preferred,mul(a,dot(a,preferred)));
  if(len(side)<1e-5)side=cross(a,Math.abs(a[2])>.8?axis(1):axis(2));
  side=unit(side);
  const arm=worldDir(b,hadamard(s.r,hit.q)),drift=bodyVelocity(b,arm);
  const slip=sub(velocity,drift);
  const speed=clamp(len(slip)*.34,.055,Math.sqrt(6*gravity*Math.min(...s.r)));
  const ratio=.5+.35*dot(a,unit(preferred));
  const branches:Pair=[p.ml*ratio,p.ml*(1-ratio)];
  const children:Parcel[]=[];
  let j=mul(velocity,p.ml*.001);
  for(let i=0;i<2;i++){
    const route:Runoff={vessel,body:s.name,a,b:mul(side,i?-1:1),angle:0,speed};
    const ml=branches[i],radius=p.radius*Math.sqrt(ml/p.ml*Math.max(.1,len(velocity))/speed);
    const next=follow(s,b,route,radius,dt,gravity);
    children.push({...p,inside,lane:vessel+"."+s.name+"."+i,radius,ml,...next});
    j=sub(j,mul(next.velocity,ml*.001));
  }
  b.impulse=add(b.impulse,j);
  impulse(s,b,arm,j);
  return {children,branches,impulse:j};
}

interface Parcel {
  entered?:string;
  lane?:string;
  route?:Runoff;
  from:string;
  id:number;
  inside?:string;
  ml:number;
  position:V;
  velocity:V;
  radius:number;
}
type EventKind="impact"|"emit"|"enter"|"deposit"|"wall"|"floor";
interface LiquidEvent {
  kind:EventKind;time:number;from:string;to?:string;ml:number;position:V;
  /** At a solid contact, outgoing child volumes and net body impulse. */
  body?:string;
  branches?:Pair;
  impulse?:V;
  /** Signed margin at rim, after subtracting estimated jet radius. */
  margin?:number;
}
interface LiquidState {
  time:number;
  cups:Record<string,Basin>;
  flight:Parcel[];
  pools:Record<string,{ml:number;center:V}>;
  airborne:number;
  spilled:number;
  blocked:number;
  error:number;
}
const local=(g:Geometry,p:V)=>{
  const q=sub(p,g.origin);
  return {y:dot(q,g.axis),radius:Math.hypot(dot(q,g.x),dot(q,g.z))};
};

/** The slosh vector follows the first circular-tank gravity mode. Quasi-static
 * outflow is instantaneous above the lowest rim. The inverted weir scaling
 * estimates launch speed from measured volume flow, plus material lip speed. */
export function liquid({duration,rate=180,gravity=9.81,floor=0,vessels}:LiquidOptions){
  const names=Object.keys(vessels),steps=Math.ceil(rate*duration),dt=1/rate;
  if(!names.length||!positive(duration)||!positive(gravity)||!positive(rate)||!Number.isFinite(floor)||steps>100000)
    throw Error("liquid: use named vessels, positive gravity, rate and duration, up to 100000 steps");
  const events:LiquidEvent[]=[],frames:LiquidState[]=[];
  const contents:Record<string,Solid[]>=Object.create(null);
  const stock:Record<string,number>=Object.create(null);
  const swing:Record<string,{s:V;v:V}>=Object.create(null);
  let total=0,spilled=0,blocked=0;
  for(const name of names){
    const v=vessels[name];
    fillLevel(v);
    contents[name]=solids(v);
    stock[name]=v.ml??0;total+=stock[name];
    swing[name]={s:[0,0,0],v:[0,0,0]};
    if(Math.sqrt(1.841*gravity/v.radius)*dt>.55)
      throw Error("liquid: increase rate for "+name+" to at least "+Math.ceil(Math.sqrt(1.841*gravity/v.radius)/.55));
  }
  const pools:LiquidState["pools"]=Object.create(null);
  for(let step=0;step<=steps;step++){
    const time=step*dt,last=frames[step-1],before=frames[step-2];
    const cups:Record<string,Basin>=Object.create(null);
    const incoming:Record<string,number>=Object.create(null);
    const flight:Parcel[]=[];
    for(const name of names){
      const v=vessels[name],geom=geometry(v,time),osc=swing[name];
      if(before){
        const acceleration=mul(add(sub(geom.origin,mul(last.cups[name].origin,2)),before.cups[name].origin),rate*rate);
        const depth=stock[name]*1e-6/(PI*v.radius*v.radius);
        const k=1.841/v.radius,omega=Math.sqrt(gravity*k*Math.tanh(k*depth));
        let target=mul(acceleration,(v.slosh??1)/gravity);
        target[1]=0;
        if(len(target)>.7)target=mul(unit(target),.7);
        osc.v=mul(add(osc.v,mul(sub(target,osc.s),dt*omega*omega)),1/(1+2*(v.damping??.32)*omega*dt));
        osc.s=add(osc.s,mul(osc.v,dt));
        if(!depth){osc.s=[0,0,0];osc.v=[0,0,0];}
      }
      const solids=contents[name];
      const bodies=last?drift(solids,last.cups[name],geom,time,dt,gravity):startBodies(solids,geom,time);
      if(last&&solids.length){
        constrain(solids,bodies,geom,v,last.cups[name],dt);
        const q=outside(solids,bodies,geom,v);
        if(q.error>2e-5)throw Error("liquid: "+name+" "+q.detail+" at "+time+" s. Check fit or increase rate.");
      }
      cups[name]=reservoir(v,geom,unit(add([0,1,0],osc.s)),stock[name],solids,bodies,!last);
      incoming[name]=0;
    }
    for(const p of last?.flight??[]){
      const route=p.route;
      const spec=route?contents[route.vessel].find(s=>s.name===route.body):undefined;
      const slide=route&&spec?follow(spec,cups[route.vessel].bodies[route.body],route,p.radius,dt,gravity):undefined;
      const velocity=slide?.velocity??add(p.velocity,[0,-gravity*dt,0]);
      const position=slide?.position??add(p.position,mul(add(p.velocity,velocity),dt*.5));
      const radius=p.radius*Math.sqrt(Math.max(.01,len(p.velocity))/Math.max(.01,len(velocity)));
      const next:Parcel={...p,velocity,position,radius,route:slide?.route};
      const record=(kind:EventKind,point:V,to?:string,margin?:number,u=1)=>{
        events.push({kind,time:time-(1-u)*dt,from:p.from,to,ml:p.ml,position:point,margin});
      };
      let stop=false;
      for(const name of names){
        if(name===p.from||next.inside&&next.inside!==name)continue;
        const g=cups[name],v=vessels[name],h=v.height,r=v.radius;
        const a=local(last.cups[name],p.position),b=local(g,position);
        let solidHit:Strike|undefined;
        if(!p.lane)for(const s of contents[name]){
          const result=strike(s,last.cups[name].bodies[s.name],g.bodies[s.name],p.position,position);
          if(result&&(!solidHit||result.u<solidHit.u))solidHit=result;
        }
        function strikeBody(hit:Strike){
          const {s,u,point}=hit;
          const {children,branches,impulse}=split(s,g.bodies[s.name],hit,{...p,entered:next.entered},next.inside,name,
            mix(p.velocity,velocity,u),(1-u)*dt,gravity);
          for(const child of children){
            if(!child.inside&&local(g,child.position).y<h&&local(g,child.position).radius<r){
              child.inside=name;
              if(child.entered!==name)events.push({kind:"enter",time,from:p.from,to:name,ml:child.ml,
                position:child.position,margin:r-local(g,child.position).radius-child.radius});
              child.entered=name;
            }
            flight.push(child);
          }
          events.push({kind:"impact",from:p.from,to:name,time:time-(1-u)*dt,position:point,body:s.name,
            ml:p.ml,branches,impulse});
          stop=true;
        }
        if(!next.inside){
          if(solidHit&&a.y+(b.y-a.y)*solidHit.u>=h){
            strikeBody(solidHit);break;
          }
          if(a.y>=h&&b.y<h){
            const u=(a.y-h)/(a.y-b.y),hit=mix(p.position,position,u);
            const atRim=local(geometry(v,time-(1-u)*dt),hit);
            // Oblique crossings have a larger footprint. Use the major
            // radius of the local jet ellipse in the moving rim plane.
            const prior=last.cups[name],q=sub(hit,g.origin);
            const held=add(prior.origin,add(mul(prior.x,dot(q,g.x)),add(mul(prior.axis,dot(q,g.axis)),mul(prior.z,dot(q,g.z)))));
            const relative=sub(mix(p.velocity,velocity,u),mul(sub(hit,held),rate));
            const width=(p.radius+(radius-p.radius)*u)*Math.max(1,len(relative)/Math.max(1e-9,(a.y-b.y)*rate));
            const margin=r-atRim.radius-width;
            if(margin>=0){
              next.inside=name;
              if(next.entered!==name)record("enter",hit,name,margin,u);
              next.entered=name;
            }else if(atRim.radius<=r+(v.wall??.002)+width){
              blocked+=p.ml;record("wall",hit,name,margin,u);stop=true;break;
            }
          }
          if(!next.inside&&b.y>=0&&b.y<h&&b.radius<r+(v.wall??.002)+radius){
            blocked+=p.ml;record("wall",position,name,r-b.radius-radius);stop=true;break;
          }
        }
        if(next.inside===name){
          const prev=last.cups[name];
          const level=dot(g.up,sub(position,g.origin))-g.level;
          const was=dot(prev.up,sub(p.position,prev.origin))-prev.level;
          const crossing=(before:number,after:number)=>after>0?Infinity:before<=0?0:before/(before-after);
          const u=Math.min(crossing(a.y,b.y),crossing(r-a.radius,r-b.radius),crossing(was,level));
          if(solidHit&&solidHit.u<=u){
            strikeBody(solidHit);break;
          }
          if(u<=1){
            incoming[name]+=p.ml;
            record("deposit",mix(p.position,position,u),name,undefined,u);stop=true;
          }else if(b.y>h)next.inside=undefined;
          break;
        }
      }
      if(stop)continue;
      if(position[1]<=floor){
        const hit=mix(p.position,position,clamp((p.position[1]-floor)/(p.position[1]-position[1]),0,1));
        hit[1]=floor;
        const pool=pools[p.from]??{ml:0,center:hit};
        pools[p.from]={ml:pool.ml+p.ml,center:mix(pool.center,hit,p.ml/(pool.ml+p.ml))};
        spilled+=p.ml;record("floor",hit);
      }else flight.push(next);
    }
    for(const name of names){
      const v=vessels[name];
      if(incoming[name])cups[name]=reservoir(v,cups[name],cups[name].up,stock[name]+incoming[name],contents[name],cups[name].bodies);
      const g=cups[name],q=g.overflow;
      stock[name]=g.ml;
      if(q<=0)continue;
      const flux=q*1e-6*rate;
      const speed=Math.cbrt(2*gravity*flux/(.8*v.radius));
      const outward:V=[g.down[0],0,g.down[2]];
      const radial=len(outward)>1e-6?unit(outward):unit([g.axis[0],0,g.axis[2]]);
      const prior=last?.cups[name];
      const prevLip=prior?add(prior.rim,mul(add(mul(prior.x,dot(g.down,g.x)),mul(prior.z,dot(g.down,g.z))),v.radius)):g.lip;
      const velocity=add(mul(sub(g.lip,prevLip),rate),mul(radial,speed));
      const radius=Math.sqrt(flux/(PI*speed));
      flight.push({id:step,from:name,position:g.lip,velocity,ml:q,radius});
      events.push({kind:"emit",time,from:name,position:g.lip,ml:q});
    }
    const airborne=flight.reduce((a,p)=>a+p.ml,0);
    const error=Math.abs(total-(airborne+spilled+blocked+names.reduce((a,n)=>a+stock[n],0)));
    frames.push({time,cups,flight,pools:{...pools},airborne,spilled,blocked,error});
  }
  function at(t:number){
    if(!Number.isFinite(t)||t<0||t>duration+1e-8)throw Error("liquid: sample within duration");
    return frames[Math.round(t*rate)];
  }
  function transfer(from:string,to:string){
    if(!names.includes(from)||!names.includes(to))throw Error("liquid: unknown vessel. Use "+names.join(", "));
    const sum=(kind:EventKind)=>events.filter(e=>e.from===from&&e.kind===kind&&(e.to===to||!e.to)).reduce((a,e)=>a+e.ml,0);
    const entered=events.filter(e=>e.kind==="enter"&&e.from===from&&e.to===to);
    const firstProblem=events.find(e=>e.from===from&&(e.kind==="wall"||e.kind==="floor"));
    return {emitted:sum("emit"),impacted:sum("impact"),entered:sum("enter"),deposited:sum("deposit"),blocked:sum("wall"),spilled:sum("floor"),
      minimumMargin:entered.length?Math.min(...entered.map(e=>e.margin!)):undefined,firstProblem};
  }
  /** Predict a stationary horizontal catch disk before placing the receiver.
   * Enclose every emitted jet cross section on the descending branch, with
   * no intervening collisions. Radius is a conservative bound, not a fit. */
  function catchment(from:string,rimY:number){
    if(!names.includes(from)||!Number.isFinite(rimY))throw Error("liquid: check source and rim height");
    const hits:{position:V;radius:number;time:number}[]=[];
    let unreachable=0;
    for(const frame of frames){
      if(!frame.cups[from].overflow)continue;
      const jet=frame.flight.find(p=>p.from===from&&p.position===frame.cups[from].lip)!;
      const {position,velocity}=jet;
      const root=velocity[1]**2+2*gravity*(position[1]-rimY);
      const elapsed=(velocity[1]+Math.sqrt(root))/gravity;
      if(!(root>0&&elapsed>=0)){unreachable+=jet.ml;continue;}
      const speed=Math.hypot(velocity[0],Math.sqrt(root),velocity[2]);
      const radius=jet.radius*Math.sqrt(Math.max(.01,len(velocity))/Math.max(.01,speed))*speed/Math.sqrt(root);
      hits.push({time:frame.time+elapsed,radius,
        position:[position[0]+velocity[0]*elapsed,rimY,position[2]+velocity[2]*elapsed]});
    }
    if(!hits.length)throw Error("liquid: no descending jet at this height. Tilt farther or lower the receiver.");
    const mid=(i:number)=>(Math.min(...hits.map(p=>p.position[i]-p.radius))+Math.max(...hits.map(p=>p.position[i]+p.radius)))/2;
    const center:V=[mid(0),rimY,mid(2)];
    return {center,radius:Math.max(...hits.map(p=>len(sub(p.position,center))+p.radius)),
      first:Math.min(...hits.map(p=>p.time)),last:Math.max(...hits.map(p=>p.time)),unreachable};
  }
  /** Report conservation and limit violations over every physics sample,
   * including times between rendered frames. */
  function audit(){
    let maxError=0,peakAirborne=0,lowest=Infinity,lowVessel="",lowTime=0;
    for(const s of frames){
      maxError=Math.max(maxError,s.error);
      peakAirborne=Math.max(peakAirborne,s.airborne);
      for(const name of names){
        const g=s.cups[name],v=vessels[name],wall=v.wall??.002;
        const base=g.origin[1]-(v.radius+wall)*Math.hypot(g.x[1],g.z[1])-wall*g.axis[1]-floor;
        if(base<lowest){lowest=base;lowVessel=name;lowTime=s.time;}
      }
    }
    return {maxError,peakAirborne,spilled,blocked,remainingAirborne:frames[steps].airborne,
      floorClearance:lowest,lowVessel,lowTime,firstProblem:events.find(e=>e.kind==="wall"||e.kind==="floor")};
  }
  function part(makeBuffer:typeof buffer,look:LiquidLook){
    return liquidPart(makeBuffer,{duration,rate,vessels,frames,events},look);
  }
  return {at,transfer,catchment,audit,events,total,rate,duration,part};
}

export interface LiquidLook {
  /** Match the film. Use a physics rate divisible by fps. */
  fps:number;
  /** Opaque glossy liquid, sRGB hex or a WGSL paint expression. */
  color?:string;
  /** Default coating on liquid, pools and jets. Per-vessel liquid overrides it. */
  liquid?:Paint;
  /** Draw submerged walls and base. Automatic with solid optical glass. */
  sides?:boolean;
  /** WGSL identifier prefix when combining multiple flows. */
  id?:string;
  /** Suppress ceramic patches to supply your own matching vessels. */
  shell?:boolean;
}
type Row=[number,number,number,number];
const vec=(p:V,w:number):Row=>[...p,w];
const num=(x:number)=>x.toExponential(8);

/** Split disconnected flights rather than stretching a tube between pours.
 * Resample each free jet by parcel age and close its detached end caps. */
function ribbons(state:LiquidState,name:string,count:number,rate:number){
  const runs:Parcel[][]=[];
  const lanes=new Map<string,Parcel[]>();
  for(const p of state.flight)if(p.from===name){
    const key=p.lane??"";
    const a=lanes.get(key);
    const prior=a?.[a.length-1];
    // Abruptly rising flow can overtake the first dribble. Break where
    // even a full step of travel plus both radii cannot bridge the gap.
    const span=prior?p.radius+prior.radius+Math.max(len(prior.velocity),len(p.velocity))/rate:0;
    if(a&&prior&&prior.id===p.id-1&&len(sub(p.position,prior.position))<=span)a.push(p);
    else {const run=[p];runs.push(run);lanes.set(key,run);}
  }
  return runs.map(a=>{
    const last=a[a.length-1],connected=state.cups[name].overflow>0&&last.position===state.cups[name].lip;
    const tangent=(p:Parcel):V=>len(p.velocity)>1e-8?unit(p.velocity):[0,-1,0];
    const b=a[0];
    if(a.length===1){
      const radius=Math.cbrt(b.ml*1e-6*3/(4*PI));
      return Array.from({length:count+1},(_,i)=>{
        const angle=i*PI/count;
        return vec(add(b.position,mul(tangent(b),radius*Math.cos(angle))),radius*Math.sin(angle));
      });
    }
    // Cover the unsampled distance from the leading parcel to impact
    // only when the receiving free surface lies within one timestep.
    let first=b.position;
    if(b.inside){
      const cup=state.cups[b.inside],gap=dot(cup.up,sub(first,cup.origin))-cup.level;
      const speed=-dot(cup.up,b.velocity);
      if(speed>0&&gap>0&&gap<=speed/rate)first=add(first,mul(b.velocity,gap/speed));
    }
    const head=add(first,mul(tangent(b),b.radius));
    const tail=connected?last.position:sub(last.position,mul(tangent(last),last.radius));
    const rows=[vec(head,0)];
    for(let i=1;i<count;i++){
      const q=(i-1)*(a.length-1)/(count-2);
      const j=Math.floor(q),p=a[j],r=a[Math.min(j+1,a.length-1)];
      rows.push(vec(mix(j===0?first:p.position,r.position,q-j),p.radius+(r.radius-p.radius)*(q-j)));
    }
    rows.push(vec(tail,0));
    return rows;
  });
}

/** Compact per-frame controls. All positions, shadows and checks use
 * surfaces()'s shared GPU vertex buffer. */
function liquidPart(makeBuffer:typeof buffer,
  {duration,rate,vessels,frames,events}:{duration:number;rate:number;vessels:Record<string,Vessel>;frames:LiquidState[];events:LiquidEvent[]},
  {fps,color="#e38c31",id="pour",shell=true,liquid={},sides}:LiquidLook){
  if(!positive(fps)||!(/^[A-Za-z][A-Za-z0-9_]*$/).test(id))throw Error("liquid part: expected fps and a WGSL identifier");
  const names=Object.keys(vessels),count=Math.ceil(duration*fps)+1,n=40;
  const slots:Record<string,string>=Object.create(null);
  const rows:Row[]=[],patches:SurfacePart["patches"]=Object.create(null);
  const states=Array.from({length:count},(_,i)=>frames[Math.min(frames.length-1,Math.round(i*rate/fps))]);
  const bodySlots:Record<string,Record<string,string>>=Object.create(null);
  const probes:{key:string;name:string;body?:string;u:number;v:number;copy:number;local?:V}[]=[];
  const coating={color,roughness:.145,coat:.88,scatter:.12};
  for(const name of names){
    const v=vessels[name],r=num(v.radius),h=num(v.height),w=num(v.wall??.002);
    const runs=states.map(s=>ribbons(s,name,n,rate));
    const copies=runs.reduce((m,a)=>Math.max(m,a.length),0),stride=8+copies*(n+1);
    const base=id+"Frame(t,"+rows.length+"u,"+stride+"u)";
    slots[name]=base;
    const impacts=events.filter(e=>e.kind==="deposit"&&e.to===name);
    let next=0,hit:LiquidEvent|undefined;
    for(const [i,s] of states.entries()){
      const g=s.cups[name],pool=s.pools[name];
      while(next<impacts.length&&impacts[next].time<=s.time)hit=impacts[next++];
      const gain=hit?Math.exp(-6*(s.time-hit.time))*Math.min(1,hit.ml*rate/70):0;
      rows.push(vec(g.origin,g.level),vec(g.axis,dot(g.axis,g.up)),vec(g.down,len(sub(g.up,mul(g.axis,dot(g.axis,g.up))))),
        vec(g.floatCenter??g.origin,g.ml),vec(pool?.center??g.origin,pool?Math.sqrt(pool.ml*1e-6/(PI*.001)):0),
        vec(hit?.position??g.origin,gain),vec(g.x,0),vec(g.z,0));
      for(let j=0;j<copies;j++){
        const tube=runs[i][j];
        if(tube)rows.push(...tube);
        else for(let k=0;k<=n;k++)rows.push(vec(g.lip,0));
      }
    }
    const key=id+"_"+name;
    const wet={...coating,...liquid,...v.liquid};
    const glass=wet.optical?.kind==="glass"&&!wet.optical.wall;
    const fluid=glass?{...wet,optical:{...wet.optical!,medium:wet.optical!.kind==="glass"?wet.optical!.medium??key+"Medium":undefined}}:wet;
    if(shell)patches[key]={cells:[112,40],wrapU:true,
      position:id+"Cup("+base+",u,v,"+r+","+h+","+w+")",
      color:v.color??"#ece0ca",roughness:.26,coat:.62,
      bump:"vec2f(0.,.012*sin(v*890.))",...v.paint};
    patches[key+"_surface"]={cells:[112,20],bump:id+"Ripple("+base+",w,t)",...fluid,
      position:id+"Surface("+base+",u,v,"+r+")"};
    if(sides??glass){
      patches[key+"_base"]={cells:[112,2],...fluid,position:id+"Under("+base+",u,v,"+r+",true)"};
      patches[key+"_sides"]={cells:[224,1],...fluid,wrapU:true,position:id+"Under("+base+",u,v,"+r+",false)"};
    }
    for(const u of [0,.25,.5,.75,1])probes.push({name,key:key+"_surface",u,v:.5,copy:0});
    bodySlots[name]=Object.create(null);
    for(const shape of solids(v)){
      const label=key+"_body_"+shape.name;
      const slot=id+"Frame(t,"+rows.length+"u,4u)";
      bodySlots[name][shape.name]=slot;
      for(const state of states){
        const b=state.cups[name].bodies[shape.name];
        rows.push(vec(b.center,b.displaced),vec(b.x,0),vec(b.y,0),vec(b.z,0));
      }
      const rest:V[]=[],paint={color:"#eb7136",roughness:.36,...shape.spec.paint};
      const position=id+"Body("+slot+",p)";
      const sample=(u:number,w:number,i:number,local:V)=>probes.push({name,key:label,body:shape.name,u,v:w,copy:i,local});
      if(shape.box){
        for(let i=0;i<6;i++)for(const y of [0,1])for(const x of [0,1]){
          const p=zero(),d=i%3;
          p[d]=i<3?1:-1;p[(d+1)%3]=2*x-1;p[(d+2)%3]=(2*y-1)*p[d];
          const q=hadamard(shape.r,p);
          rest.push(q);sample(x,y,i,q);
        }
        patches[label]={cells:[1,1],rest,copies:6,position,...paint};
        if(patches[label].optical?.kind==="glass"&&!patches[label].optical.wall){
          const glass=patches[label].optical;
          patches[label].optical={...glass,medium:glass.medium??label};
        }
      }else{
        for(let j=0;j<=32;j++)for(let i=0;i<=64;i++){
          const a=2*PI*i/64,b=PI*j/32;
          const q=hadamard(shape.r,[Math.sin(b)*Math.cos(a),-Math.cos(b),Math.sin(b)*Math.sin(a)]);
          rest.push(q);
          if((j===16&&i%16===0)||(i===0&&(j===0||j===32)))sample(i/64,j/32,0,q);
        }
        patches[label]={cells:[64,32],wrapU:true,rest,position,...paint};
      }
    }
    if(v.float)patches[key+"_float"]={cells:[44,22],wrapU:true,
      position:"swBall(u,v,"+id+"Data["+base+"+3u].p.xyz,vec3f("+num(v.float.radius)+"))",
      color:v.float.color??"#d3662c",roughness:.48};
    if(copies)patches[key+"_jet"]={cells:[20,n],copies,wrapU:true,...wet,
      position:id+"Jet("+base+"+8u+i*"+(n+1)+"u,u,v)"};
    if(states.some(s=>s.pools[name]))patches[key+"_pool"]={cells:[80,6],wrapU:true,...wet,
      position:id+"Pool("+base+",u,v)"};
  }
  const code=`
  struct ${id}Control { p:vec4f }
  var<storage,read> ${id}Data:array<${id}Control>;
  fn ${id}Frame(t:f32,first:u32,stride:u32)->u32{
    return first+min(${count-1}u,u32(round(t*${num(fps)})))*stride;
  }
  fn ${id}World(j:u32,p:vec3f)->vec3f{
    return ${id}Data[j].p.xyz+p.x*${id}Data[j+6u].p.xyz+p.y*${id}Data[j+1u].p.xyz+p.z*${id}Data[j+7u].p.xyz;
  }
  fn ${id}Body(j:u32,p:vec3f)->vec3f{
    return ${id}Data[j].p.xyz+p.x*${id}Data[j+1u].p.xyz+p.y*${id}Data[j+2u].p.xyz+p.z*${id}Data[j+3u].p.xyz;
  }
  fn ${id}Cup(j:u32,u:f32,v:f32,r:f32,h:f32,d:f32)->vec3f{
    let org=${id}Data[j].p.xyz;
    let axis=${id}Data[j+1u].p.xyz;
    let a=v*40.;
    var x=r; var y=0.;
    if(a<1.){x=r*a;}
    else if(a<=15.){y=(a-1.)/14.*(h-.5*d);}
    else if(a<=23.){
      let b=(a-15.)*PI/8.;
      x=r+d*.5*(1.-cos(b)); y=h+.5*d*(sin(b)-1.);
    }else if(a<=35.){
      x=r+d;y=(h-.5*d)*(35.-a)/12.;
    }else if(a<=39.){
      let b=(a-35.)*PI/8.;
      x=r+d*cos(b); y=-d*sin(b);
    }else{x=r*(40.-a);y=-d;}
    return ${id}World(j,vec3f(cos(TAU*u)*x,y,sin(TAU*u)*x));
  }
  fn ${id}Surface(j:u32,u:f32,v:f32,r:f32)->vec3f{
    let a=${id}Data[j].p; let b=${id}Data[j+1u].p; let c=${id}Data[j+2u].p;
    if(${id}Data[j+3u].p.w<.000001){return a.xyz;}
    let end=select(PI,acos(clamp(-a.w/max(c.w*r,1e-12),-1.,1.)),c.w>1e-7);
    let x=r*cos(u*end); let z=r*sin(u*end)*(2.*v-1.);
    let y=max(0.,(a.w+c.w*x)/max(b.w,1e-8));
    return a.xyz+b.xyz*y+c.xyz*x+cross(c.xyz,b.xyz)*z;
  }
  fn ${id}Under(j:u32,u:f32,v:f32,r:f32,bottom:bool)->vec3f{
    let a=${id}Data[j].p;let axis=${id}Data[j+1u].p.xyz;
    let x=select(1.-abs(2.*u-1.),u,bottom);
    let y=select(select(0.,1.,u<.5),v,bottom);
    let p=${id}Surface(j,x,y,r);
    return p-axis*dot(p-a.xyz,axis)*select(1.-v,1.,bottom);
  }
  fn ${id}Ripple(j:u32,w:vec3f,t:f32)->vec2f{
    let impact=${id}Data[j+5u].p;
    let d=w-impact.xyz;
    return .11*impact.w*cos(length(d)*390.-t*45.)*d.xz/max(.01,length(d))*exp(-23.*length(d));
  }
  fn ${id}Pool(j:u32,u:f32,v:f32)->vec3f{
    let a=${id}Data[j+4u].p;
    return a.xyz+vec3f(cos(TAU*u)*a.w*v,.001*(1.-pow(v,12.)),sin(TAU*u)*a.w*v);
  }
  fn ${id}Jet(j:u32,u:f32,v:f32)->vec3f{
    let k=u32(round(v*${n}.));
    let p=${id}Data[j+k].p;
    let d=swSafe(${id}Data[j+min(k+1u,${n}u)].p.xyz-${id}Data[j+max(1u,k)-1u].p.xyz);
    let ax=swSafe(cross(d,select(vec3f(0,0,1),vec3f(1,0,0),abs(d.z)>.94)));
    // At the source a thin sheet rolls over the lip before rounding.
    let end=${id}Data[j+${n}u].p.xyz;
    let attached=distance(end,${id}Data[j+${n-1}u].p.xyz)<1e-7;
    let f=select(1.,smoothstep(0.,max(.0001,p.w*2.4),distance(end,p.xyz)),attached);
    let across=swSafe(cross(d,vec3f(0.,1.,0.)));
    let normal=swSafe(cross(across,d));
    let ring=ax*cos(TAU*u)+cross(d,ax)*sin(TAU*u);
    let squash=dot(ring,normal);
    return p.xyz+p.w*(ring-(1.-f)*squash*normal);
  }`;
  function world(name:string,local:V|string){
    if(!slots[name])throw Error("liquid: unknown vessel "+name);
    const expr=typeof local==="string"?local:"vec3f("+local.map(num).join(",")+")";
    return id+"World("+slots[name]+","+expr+")";
  }
  /** WGSL position attached to a moving body, in body-local metres. */
  function body(name:string,solid:string,local:V|string){
    const slot=bodySlots[name]?.[solid];
    if(!slot)throw Error("liquid: unknown body "+name+"."+solid);
    return id+"Body("+slot+","+(typeof local==="string"?local:"vec3f("+local.map(num).join(",")+")")+")";
  }
  /** Compare real surface vertices against the sampled hydrostatic plane
   * and six body axes (all corners for boxes). Errors are in metres. */
  function gpuAudit(t:number,scene:{id:string;row:(name:string,u:number,v:number,copy:number)=>number},
      gpu:{rows:(buffer:string,field:string,indices:number[])=>number[][]}){
    const state=states[Math.round(t*fps)];
    if(!state)throw Error("liquid: sample within duration");
    const read=gpu.rows(scene.id,"p",probes.map(q=>scene.row(q.key,q.u,q.v,q.copy)));
    if(read.length!==probes.length)throw Error("liquid: incomplete GPU readback");
    let error=0,detail="";
    probes.forEach((probe,i)=>{
      const g=state.cups[probe.name],w=read[i] as V;
      if(!finite(w,3))throw Error("liquid: invalid GPU readback");
      let d:number;
      if(probe.body){
        const b=g.bodies[probe.body];
        d=len(sub(w,add(b.center,worldDir(b,probe.local!))));
      }else d=g.ml<1e-6?len(sub(w,g.origin)):Math.abs(dot(g.up,sub(w,g.origin))-g.level);
      if(d>error){error=d;detail=probe.key+" GPU surface";}
    });
    return {error,detail};
  }
  const part:SurfacePart={patches,code,bindings:()=>({[id+"Data"]:makeBuffer(rows.length,{id:id+".controls",data:rows.map(p=>({p}))})})};
  return {...part,body,world,gpuAudit};
}
