/** Scan solved actor motion before decorating. World metres, +Y up. This is
 * a sampled diagnostic, not a dynamics solver. Use crossings for mesh evidence. */
import type {Performance} from "scenewright/actor";
import {quaternion,transformPoint,type Vec3 as V,type Rotation} from "scenewright/character";
import type {MotionRule} from "scenewright/rehearse";
import type {Tailoring} from "scenewright/tailor";

type Interval=[number,number];
type Moving<T>=T|((time:number)=>T);

type Capsule={a:V;b?:V;radius:number};
type Box={center:V;size:V;turn?:Rotation};
/** Full box dimensions. A capsule without b is a sphere. */
export type Obstacle=Capsule|Box;
export type BodyMetric="reach"|"plant"|"ground"|"prop"|"self"|"slide"|"flight"|"balance"|"snap";
export interface MotionScan {
  /** Closed interval, including both ends. */
  during:Interval;
  /** Samples per second, default 60. */
  hz?:number;
  /** Extra event times, e.g. exact takeoffs and landings. */
  at?:number[];
  /** Horizontal floor Y, default 0. Set false over gaps. */
  floor?:number|false;
  /** Boxes also act as foot supports on their upper local Y face. */
  props?:Record<string,Moving<Obstacle>>;
  /** World marker stays fixed (default uses first position), or follows
   * a prescribed moving target. A support exempts hanging from free fall. */
  plants?:{marker:string;during:Interval;target?:Moving<V>;support?:boolean}[];
  /** Adjust proxy widths for bodysuit. Detail and custom strokes omitted. */
  fit?:Pick<Tailoring,"arms"|"legs"|"seat"|"waist"|"chest"|"ease">;
  /** Decline particular proxy pairs only, e.g. intended close grips. */
  ignore?:(part:string,other:string,time:number,kind:"self"|"prop")=>boolean;
  gravity?:number;
  /** Positive limit in metres except snap (m/s velocity change). false disables.
   * Balance and snap are advisory. Other failures are also sampled estimates. */
  limits?:Partial<Record<BodyMetric,number|false>>;
}
export interface MotionFinding {
  kind:BodyMetric;
  time:number;
  part:string;
  other:string;
  value:number;
  limit:number;
  /** Point on or near the offending part. */
  point:V;
  /** Local correction in world metres when a direction is known.
   * Re-solve the whole pose after moving a goal. */
  delta?:V;
  detail:string;
}

const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,s:number):V=>[s*a[0],s*a[1],s*a[2]];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm=(a:V)=>Math.sqrt(dot(a,a));
const clip=(x:number,lo=0,hi=1)=>Math.min(hi,Math.max(lo,x));
const along=(a:V,b:V,s:number)=>add(a,mul(b,s));
const lerp=(a:V,b:V,s:number)=>along(a,sub(b,a),s);
const zero:V=[0,0,0];
const valid=(v:V)=>v?.length===3&&v.every(Number.isFinite);
const positive=(x:number)=>x>0&&Number.isFinite(x);
const moment=<T>(x:Moving<T>,t:number)=>typeof x==="function"?(x as (t:number)=>T)(t):x;
const show=(v:V)=>"["+v.map(x=>x.toFixed(4)).join(", ")+"]";

/** Compatible with set.clearance, meshClearance and cloth capsule guards. */
export type BodyGuard={name:string;a:V;b:V;radius:number};
type Hit={depth:number;point:V;delta:V};

// Closest points between finite segments, including parallel and point cases.
function pair(a:BodyGuard,b:BodyGuard):Hit|undefined{
  const r=a.radius+b.radius;
  for(let i=0;i<3;i++)
    if(Math.max(a.a[i],a.b[i])+r<Math.min(b.a[i],b.b[i])||
       Math.max(b.a[i],b.b[i])+r<Math.min(a.a[i],a.b[i]))return;
  const d=sub(a.b,a.a),e=sub(b.b,b.a),u=sub(a.a,b.a);
  const dd=dot(d,d),de=dot(d,e),ee=dot(e,e),du=dot(d,u),eu=dot(e,u),det=dd*ee-de*de;
  let s=det>1e-20?clip((de*eu-ee*du)/det):0;
  const t=ee?clip((eu+de*s)/ee):0;
  s=dd?clip((de*t-du)/dd):0;
  const p=along(a.a,d,s),q=along(b.a,e,t),v=sub(p,q),l=norm(v);
  if(l>=r)return;
  const n=l>1e-10?mul(v,1/l):zero;
  return {depth:r-l,delta:mul(n,r-l),point:along(p,n,-a.radius)};
}

function oriented(box:Box){
  const rotation=quaternion(box.turn),half=mul(box.size,.5);
  const rotate=(local:V)=>transformPoint({position:zero,rotation},local);
  const x=rotate([1,0,0]),y=rotate([0,1,0]),z=rotate([0,0,1]);
  function local(p:V):V{
    const v=sub(p,box.center);
    return [dot(v,x),dot(v,y),dot(v,z)];
  }
  // Partition at slab boundaries. Outside, squared distance is quadratic
  // per interval. Inside, signed distance is the maximum of six affine
  // functions, minimized at an endpoint or a pairwise intersection.
  function overlap(p:BodyGuard):Hit|undefined{
    const a=local(p.a),b=local(p.b),d=sub(b,a),cuts=[0,1];
    let enter=0,exit=1;
    for(let i=0;i<3;i++){
      if(Math.min(a[i],b[i])>half[i]+p.radius||Math.max(a[i],b[i])< -half[i]-p.radius)return;
      if(d[i]===0){if(Math.abs(a[i])>half[i])exit=-1;continue;}
      const s=(-half[i]-a[i])/d[i],t=(half[i]-a[i])/d[i];
      enter=Math.max(enter,Math.min(s,t));exit=Math.min(exit,Math.max(s,t));
      if(s>0&&s<1)cuts.push(s);
      if(t>0&&t<1)cuts.push(t);
    }
    let best=p.radius,u=0,n=zero;
    function test(t:number){
      const c=along(a,d,t),v:V=[0,0,0];
      let max=-Infinity,index=0;
      for(let i=0;i<3;i++){
        v[i]=c[i]-clip(c[i],-half[i],half[i]);
        if(Math.abs(c[i])-half[i]>max){max=Math.abs(c[i])-half[i];index=i;}
      }
      const dist=max<=0?max:norm(v);
      if(dist>=best)return;
      best=dist;u=t;
      if(dist>0)n=mul(v,1/dist);
      else{n=[0,0,0];n[index]=c[index]<0?-1:1;}
    }
    if(enter<=exit){
      test(enter);test(exit);
      const lines=a.flatMap((q,i)=>[[q-half[i],d[i]],[-q-half[i],-d[i]]]);
      for(let i=0;i<6;i++)for(let j=0;j<i;j++){
        const t=(lines[i][0]-lines[j][0])/(lines[j][1]-lines[i][1]);
        if(t>enter&&t<exit)test(t);
      }
    }else{
      cuts.sort((a,b)=>a-b);
      for(let k=1;k<cuts.length;k++){
        const lo=cuts[k-1],hi=cuts[k],mid=(lo+hi)/2;
        let num=0,den=0;
        for(let i=0;i<3;i++){
          const v=a[i]+mid*d[i];
          if(Math.abs(v)>half[i]){
            num+=d[i]*(Math.sign(v)*half[i]-a[i]);den+=d[i]*d[i];
          }
        }
        test(den?clip(num/den,lo,hi):lo);
      }
    }
    if(best<p.radius){
      const axis=rotate(n);
      return {depth:p.radius-best,point:along(lerp(p.a,p.b,u),axis,-p.radius),delta:mul(axis,p.radius-best)};
    }
  }
  return {local,rotate,half,overlap};
}

const sides=["left","right"] as const;
const fingers=["Thumb","Index","Middle","Ring","Little"];
/** Pose proxies in world metres. Radius varies by station using the fitted
 * suit's bands. Finger segments follow the standard figure's capsule radii.
 * The additional flat outsole samples used by the scanner are separate. */
export function bodyGuards(act:Performance,t:number,fit:MotionScan["fit"]={}){
  const {joints:j}=act.pose(t),{k,hips,shoulders}=act.dims,parts:BodyGuard[]=[];
  const ease=fit.ease??0;
  function addPart(name:string,a:V,b:V,r:number,scale?:number){
    parts.push({name,a,b,radius:r*k*(scale??1)+(scale===undefined?0:ease)});
  }
  const bar=(name:string,p:V,axis:V,width:number,r:number,s?:number)=>{
    const w=Math.max(0,width*k-r*k)*(s??1);
    addPart(name,along(p,axis,-w),along(p,axis,w),r,s);
  };
  bar("seat",along(j.hips,j.hipsZ,-.012*k),j.hipsX,hips/(2*k)+.078,.119,fit.seat??1);
  bar("waist",j.waist,j.hipsX,.123,.094,fit.waist??1);
  bar("trunk",lerp(j.waist,j.sternum,.33),j.chestX,.13,.096,((fit.waist??1)+(fit.chest??1))/2);
  bar("chest",along(lerp(j.waist,j.sternum,.68),j.chestZ,.016*k),j.chestX,.159,.118,fit.chest??1);
  bar("shoulders",j.sternum,j.chestX,shoulders/(2*k),.085,fit.chest??1);
  addPart("neck",j.sternum,along(j.head,j.headY,-.058*k),.05);
  const head=along(j.head,j.headY,.027*k);
  addPart("head",along(head,j.headZ,-.037*k),along(head,j.headZ,.012*k),.078);
  addPart("face",along(j.head,j.headY,-.04*k),along(along(j.head,j.headY,-.036*k),j.headZ,.036*k),.057);
  for(const s of sides){
    const stations=(name:string,a:V,b:V,knots:number[],radii:number[],factor=1)=>{
      for(let i=0;i<radii.length;i++)addPart(s+name,lerp(a,b,knots[i]),lerp(a,b,knots[i+1]),radii[i],factor);
    };
    stations("Thigh",j[s+"Hip"],j[s+"Knee"],[.08,.37,.69,.98],[.09,.076,.061],fit.legs);
    stations("Shin",j[s+"Knee"],j[s+"Ankle"],[0,.52,.75,1],[.055,.043,.032],fit.legs);
    stations("Arm",j[s+"Shoulder"],j[s+"Elbow"],[0,.39,.72,1],[.057,.047,.039],fit.arms);
    stations("Forearm",j[s+"Elbow"],j[s+"Wrist"],[0,.51,.79,.98],[.044,.033,.026],fit.arms);
    const wrist=j[s+"Wrist"],axis=j[s+"HandY"];
    addPart(s+"Hand",wrist,along(wrist,axis,.032*k),.018);
    for(const x of [-.025,0,.025]){
      const p=along(wrist,j[s+"HandX"],x*k),offset=x ? .026:.014;
      addPart(s+"Hand",along(p,axis,offset*k),along(p,axis,(.112-offset)*k),x ? .012:.015);
    }
    fingers.forEach((finger,i)=>{
      const key=s+finger;
      for(let d=0;d<3;d++)addPart(s+"Hand",j[key+d],j[key+(d===2?"Tip":d+1)],
        (.0096-.001*d)*(i===0?1.18:i===4 ? .85:1));
    });
    const ankle=j[s+"Ankle"],sole=j[s+"Sole"];
    addPart(s+"Foot",ankle,ankle,.041);
    for(const x of [-.024,0,.024]){
      const p=along(along(sole,j[s+"FootX"],x*k),j[s+"FootY"],.025*k);
      addPart(s+"Foot",along(p,j[s+"FootZ"],-.012*k),along(p,j[s+"FootZ"],.132*k),.024);
    }
  }
  return parts;
}

// Ignore anatomically joined regions. Keep distal joints, opposing limbs
// and back-folded shins against the trunk in the candidate set.
function separate(a:string,b:string){
  const side=(n:string)=>n.startsWith("left")?"left":n.startsWith("right")?"right":"";
  const l=side(a),r=side(b);
  if(l&&r&&l!==r)return true;
  if(!l&&!r)return ["head","face"].includes(a)&&["seat","waist","trunk"].includes(b);
  if(l&&r){
    const x=a.slice(l.length),y=b.slice(r.length);
    return x!==y&&![["Arm","Forearm"],["Forearm","Hand"],["Thigh","Shin"],["Shin","Foot"]]
      .some(k=>k.includes(x)&&k.includes(y));
  }
  const axis=l?b:a,limb=l?a.slice(l.length):b.slice(r.length);
  return !(limb==="Arm"&&(axis==="shoulders"||axis==="chest")||
    limb==="Thigh"&&(axis==="seat"||axis==="waist"));
}

// Project a quasi-static COM onto the convex hull of the supporting pads.
function balance(points:V[],mass:V):V{
  const sorted=points.slice().sort((a,b)=>a[0]-b[0]||a[2]-b[2]);
  const cross=(a:V,b:V,c:V)=>(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]);
  function chain(p:V[]){
    const q:V[]=[];
    for(const u of p){
      while(q.length>1&&cross(q[q.length-2],q[q.length-1],u)<=0)q.pop();
      q.push(u);
    }
    return q.slice(0,-1);
  }
  const hull=sorted.length>1?chain(sorted).concat(chain(sorted.reverse())):sorted;
  let inside=hull.length>=3,d=Infinity,v=zero;
  for(let i=0;i<hull.length;i++){
    const a=hull[i],b=hull[(i+1)%hull.length];
    if(cross(a,b,mass)<0)inside=false;
    const dir=sub(b,a),u=sub(mass,a);
    dir[1]=u[1]=0;
    const candidate=sub(mul(dir,clip(dot(u,dir)/(dot(dir,dir)||1))),u);
    if(norm(candidate)<d){d=norm(candidate);v=candidate;}
  }
  return inside?zero:v;
}

const hints:Record<BodyMetric,string>={
  reach:"Move the pelvis toward the target or shorten the reach. Inspect adjust and the end orientation.",
  plant:"Lock the material marker throughout the hold. Match rotations and offsets at the handoff.",
  ground:"Raise the low edge or pivot about the heel or toe. Check sole roll.",
  prop:"Give the full limb clearance. Move the pole or route around the object. Verify the mesh.",
  self:"Separate the named parts with a pole or wider stance. Check intentional contact on the mesh.",
  slide:"Hold a fixed shoe point in support coordinates. During a roll fix only the heel or toe.",
  flight:"Follow a gravity arc with joints.mass. Declare hand or moving supports with plants.",
  balance:"Shift weight over the supporting pads before lifting the other foot. Check external support.",
  snap:"Match velocities at the handoff. Check the bend pole, lock changes and blend duration."
};
const kinds=Object.keys(hints) as BodyMetric[];
const landmarks=["hips","head","leftWrist","rightWrist","leftToe","rightToe","leftHeel","rightHeel",
  "leftElbow","rightElbow","leftKnee","rightKnee","leftPalm","rightPalm","sternum"];
const outline=Array.from({length:40},(_,i)=>[.052*Math.cos(i*Math.PI/20),.1125*Math.sin(i*Math.PI/20)]);
type Sample={t:number;mass:V;support:V[];load:boolean;marks:V[];peaks:Partial<Record<BodyMetric,MotionFinding>>};
type MeshSet={intersections:(time:number,a:string,b?:string)=>{count:number;detail:string}};

/** const watch=kinematics(act,{during:[0,3],props:{rail:{a,b,radius:.025}}});
 * Inspect watch.scan().issues or export const checks=rehearse(watch.rules()).
 * No scan is performed until requested. Default floor Y=0, no other supports. */
export function kinematics(act:Performance,options:MotionScan){
  const {during:[start,end],floor=0,props={},plants=[],gravity=9.81,hz=60,fit={}}=options;
  const k=act.dims.k;
  const limits:Record<BodyMetric,number|false>={
    reach:.001,plant:.002,ground:.003*k,prop:.005*k,self:.012*k,slide:.004*k,
    flight:.008*k,balance:.04*k,snap:3.5*k,...options.limits
  };
  if(!(Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end>=start&&positive(hz)&&positive(gravity))||
     (floor!==false&&!Number.isFinite(floor))||(end-start)*hz>100000)
    throw Error("kinematics: expected ordered seconds, finite floor, positive hz and gravity, at most 100000 intervals");
  for(const [id,l] of Object.entries(limits))if(!kinds.includes(id as BodyMetric)||l!==false&&!positive(l))
    throw Error("kinematics: check limit "+id+" (positive or false)");
  for(const key of ["arms","legs","seat","waist","chest"] as const)
    if(!positive(fit[key]??1))throw Error("kinematics: expected positive "+key);
  if(!(Number.isFinite(fit.ease??0)&&(fit.ease??0)>=0))throw Error("kinematics: check fit.ease");
  const events=[start,end,...(options.at??[])];
  for(const p of plants){
    const [a,b]=p.during;
    if(!p.marker||!(b>=a))throw Error("kinematics: expected a marker and ordered plant window");
    events.push(a,b);
  }
  if(events.some(t=>!(t>=start&&t<=end)))throw Error("kinematics: keep events and plant windows inside during");
  for(let i=1;i<(end-start)*hz;i++)events.push(start+i/hz);
  const times=[...new Set(events)].sort((a,b)=>a-b);
  const sampleIndex=new Map(times.map((t,i)=>[t,i]));
  const names=Object.keys(props);
  const defaults=kinds.filter(k=>k!=="balance"&&k!=="snap"&&limits[k]!==false&&
    !(k==="flight"&&times.length<3)&&!(k==="slide"&&times.length<2));
  function measure(){
    const issues=new Map<string,MotionFinding>(),rows:Sample[]=[];
    const maxima:Partial<Record<BodyMetric,MotionFinding>>={};
    const anchors:V[]=[];
    const contact=new Map<string,{last:number;point:V}>();
    const eligible=new Map<string,boolean>();
    const airborne:Interval[]=[],shortFlights:Interval[]=[];
    let balanceSamples=0,flightSamples=0;
    function note(row:Sample,kind:BodyMetric,part:string,other:string,value:number,point:V,delta?:V){
      const limit=limits[kind];
      if(limit===false)return;
      if(!(Number.isFinite(value)&&valid(point)&&(!delta||valid(delta))))throw Error("kinematics: nonfinite "+kind+" at "+row.t);
      if(value<=1e-10)return;
      const id=JSON.stringify([kind,part,other]);
      const fail=value>limit&&value>(issues.get(id)?.value??0);
      if(!fail&&value<=(row.peaks[kind]?.value??0))return;
      const amount=kind==="snap"?value.toFixed(2)+" m/s":(value*1000).toFixed(2)+" mm";
      const detail=part+" / "+other+" at "+row.t.toFixed(4)+" s: "+amount+" near "+show(point)+
        (delta&&norm(delta)>0?", correction "+show(delta):"")+". "+hints[kind];
      const hit={time:row.t,kind,part,other,value,limit,point,delta:delta&&norm(delta)>0?delta:undefined,detail};
      if(fail)issues.set(id,hit);
      if(value>(maxima[kind]?.value??0))maxima[kind]=hit;
      if(value>(row.peaks[kind]?.value??0))row.peaks[kind]=hit;
    }
    for(const t of times){
      const pose=act.pose(t),j=pose.joints;
      const marks=landmarks.map(id=>j[id]);
      marks.push(along(j.head,j.headZ,.105*k));
      if(!marks.every(valid)||!valid(j.mass))throw Error("kinematics: nonfinite actor pose at "+t);
      const row:Sample={t,mass:j.mass,support:[],load:false,marks,peaks:{}};
      const index=rows.length;rows.push(row);
      for(const c of Object.values(pose.contacts))if(c.locked)
        note(row,"reach",c.id,"target",c.error,c.actual,sub(c.desired,c.actual));
      plants.forEach(({marker,during:[a,b],target,support=true},i)=>{
        if(t<a||t>b)return;
        const p=j[marker];
        if(!valid(p))throw Error("kinematics: unknown marker "+marker+" at "+t);
        const q=target===undefined?(anchors[i]??=p):moment(target,t);
        if(!valid(q))throw Error("kinematics: bad plant target for "+marker);
        const v=sub(q,p);
        note(row,"plant",marker,"plant "+(i+1),norm(v),p,v);
        if(support){row.support.push(p);row.load=true;}
      });
      const parts=bodyGuards(act,t,fit);
      const boxes:{name:string;box:ReturnType<typeof oriented>}[]=[];
      for(const name of names){
        const prop=moment(props[name],t);
        let hit:(part:BodyGuard)=>Hit|undefined;
        if("center" in prop){
          if(!valid(prop.center)||!valid(prop.size)||!prop.size.every(positive))throw Error("kinematics: invalid box "+name+" at "+t);
          const box=oriented(prop);
          boxes.push({name,box});hit=box.overlap;
        }else{
          if(!valid(prop.a)||!valid(prop.b??prop.a)||!positive(prop.radius))throw Error("kinematics: invalid capsule "+name+" at "+t);
          const other={name,a:prop.a,b:prop.b??prop.a,radius:prop.radius};
          hit=p=>pair(p,other);
        }
        for(const p of parts){
          const r=hit(p);
          if(r&&!options.ignore?.(p.name,name,t,"prop"))note(row,"prop",p.name,name,r.depth,r.point,r.delta);
        }
      }
      if(floor!==false)for(const p of parts){
        const v=p.a[1]<p.b[1]?p.a:p.b;
        const d=floor-v[1]+p.radius;
        if(d>0)note(row,"ground",p.name,"floor",d,add(v,[0,-p.radius,0]),[0,d,0]);
      }
      if(limits.self!==false)for(let i=0;i<parts.length;i++)for(let l=0;l<i;l++){
        const a=parts[i],b=parts[l];
        if(a.name===b.name)continue;
        const r=pair(a,b);
        if(!r)continue;
        const key=a.name+" "+b.name;
        if(!eligible.has(key))eligible.set(key,separate(a.name,b.name));
        if(eligible.get(key)&&!options.ignore?.(a.name,b.name,t,"self"))
          note(row,"self",a.name,b.name,r.depth,r.point,r.delta);
      }
      for(const s of sides){
        const id=s+"Foot",sole=j[s+"Sole"],x=j[id+"X"],z=j[id+"Z"];
        function touch(label:string,i:number,p:V,q:V,box?:ReturnType<typeof oriented>){
          row.support.push(p);
          // A releasing toe can already travel sideways while just above
          // the support. Measure slide only inside a tighter contact band.
          if(Math.abs(q[1]-(box?box.half[1]:Number(floor)))>.00025*k)return;
          const key=JSON.stringify([id,label,i,!!box]);
          let a=contact.get(key);
          if(!a||a.last!==index-1)contact.set(key,a={last:index,point:q});
          else{
            a.last=index;
            const d=sub(a.point,q);
            d[1]=0;
            note(row,"slide",id,label,norm(d),p,box?box.rotate(d):d);
          }
        }
        // Exactly the 40 AxShoe sole rim vertices, plus interior probes on
        // narrow ledges. Track a material point only while it stays low.
        const epsilon=.00125*k;
        for(let i=-1;i<(boxes.length?80:40);i++){
          const [u,v]=i<0?[0,0]:outline[i%40],r=i<40?1:.5;
          const p=along(along(sole,x,k*u*r),z,k*(.0595+v*r));
          if(floor!==false){
            if(p[1]<floor)note(row,"ground",id,"floor",floor-p[1],p,[0,floor-p[1],0]);
            if(Math.abs(p[1]-floor)<=epsilon)touch("floor",i,p,p);
          }
          for(const {name,box} of boxes){
            const q=box.local(p),h=box.half;
            const d=Math.min(h[0]-Math.abs(q[0]),h[2]-Math.abs(q[2]));
            if(d< -1e-9)continue;
            if(Math.abs(q[1]-h[1])<=epsilon)touch(name,i,p,q,box);
            if(d>0&&Math.abs(q[1])<h[1]&&!options.ignore?.(id,name,t,"prop")){
              const hit=box.overlap({name:id,a:p,b:p,radius:0});
              if(hit)note(row,"prop",id,name,hit.depth,p,hit.delta);
            }
          }
        }
      }
    }
    // Fit the trajectory through the first and last unsupported samples.
    // Avoid assuming any acceleration at a collision or push-off.
    for(let i=0;i<rows.length;){
      if(rows[i].support.length){i++;continue;}
      const begin=i;
      while(i<rows.length&&!rows[i].support.length)i++;
      const a=rows[begin],b=rows[i-1];
      airborne.push([a.t,b.t]);
      if(i-begin<3)shortFlights.push([a.t,b.t]);
      for(let j=begin+1;j<i-1;j++){
        const row=rows[j],dt=row.t-a.t;
        const expected=lerp(a.mass,b.mass,dt/(b.t-a.t));
        expected[1]+=.5*gravity*dt*(b.t-row.t);
        const delta=sub(expected,row.mass);
        note(row,"flight","mass","free flight",norm(delta),row.mass,delta);
        flightSamples++;
      }
    }
    for(let i=0;i<rows.length;i++){
      const a=rows[i-1],b=rows[i],c=rows[i+1];
      const speed=(x:Sample,y:Sample)=>norm(sub(y.mass,x.mass))/Math.max(1e-9,y.t-x.t);
      if(b.support.length&&!b.load&&(!a||speed(a,b)<.13*k)&&(!c||speed(b,c)<.13*k)){
        const v=balance(b.support,b.mass);
        note(b,"balance","mass","support hull",norm(v),b.mass,v);
        balanceSamples++;
      }
      if(!a||!c||b.t-a.t<1e-7||c.t-b.t<1e-7)continue;
      b.marks.forEach((p,j)=>{
        const before=mul(sub(p,a.marks[j]),1/(b.t-a.t)),after=mul(sub(c.marks[j],p),1/(c.t-b.t));
        note(b,"snap",landmarks[j]??"face","velocity change",norm(sub(after,before)),p);
      });
    }
    const ordered=[...issues.values()].sort((a,b)=>b.value/b.limit-a.value/a.limit);
    const failures=ordered.filter(x=>defaults.includes(x.kind));
    const advisory=ordered.filter(x=>!defaults.includes(x.kind));
    const incomplete=defaults.includes("flight")&&shortFlights.length>0;
    const reason=incomplete?"Fewer than three unsupported samples at "+shortFlights[0][0].toFixed(4)+
      " s. Increase hz or declare missing supports.":undefined;
    return {rows,report:{samples:rows.length,airborne,shortFlights,flightSamples,balanceSamples,maxima,
      ok:!failures.length&&!incomplete,issues:failures,advisory,
      detail:failures[0]?.detail??reason??advisory[0]?.detail??"No sampled limit exceeded."}};
  }
  let cached:ReturnType<typeof measure>|undefined;
  function data(){return cached??=measure();}
  /** Results cached per scan. Recreate after editing motion or props. */
  const scan=()=>data().report;
  /** Defaults omit advisory metrics. In verification, snap uses the ratio
   * to its limit. Under-sampled flight intervals return missing samples. */
  function rules(select:BodyMetric[]=defaults){
    const result:Record<string,MotionRule>={};
    for(const kind of select){
      const limit=limits[kind];
      if(limit===false||!limit)throw Error("kinematics: unknown or disabled metric "+kind);
      if((kind==="ground"&&floor===false)||(kind==="plant"&&!plants.length)||(kind==="prop"&&!names.length))continue;
      result[act.name+" "+kind]={
        at:times,tolerance:kind==="snap"?1:limit,unit:kind==="snap"?"ratio":"m",hint:hints[kind],
        sample:t=>{
          const i=sampleIndex.get(t);
          if(i===undefined)return null;
          const {rows,report}=data();
          if((kind==="balance"&&!report.balanceSamples)||(kind==="snap"&&rows.length<3)||
             (kind==="slide"&&rows.length<2)||(kind==="flight"&&(rows.length<3||
             report.shortFlights.some(([a,b])=>a<=t&&t<=b))))return null;
          const hit=rows[i].peaks[kind];
          return hit?{error:kind==="snap"?hit.value/limit:hit.value,detail:hit.detail}:0;
        }
      };
    }
    return result;
  }
  /** Strict triangle piercing on the actual output-frame meshes. With
   * against, test every patch against those objects. Without it, check each
   * patch against itself. Omits tangency, containment and coplanar overlap. */
  function crossings(set:MeshSet,{at,parts=[act.name+"Suit"],against}:
    {at:number[];parts?:string[];against?:string[]}):MotionRule{
    if(!parts.length||against?.length===0)throw Error("kinematics: supply visible patch names for triangle checks");
    return {at,tolerance:0,unit:"count",sample:t=>{
      let error=0,detail="";
      for(const a of parts)for(const b of against??[undefined]){
        const r=set.intersections(t,a,b);
        if(r.count>0&&!detail)detail=a+" / "+(b??"self")+": "+r.detail;
        error+=r.count;
      }
      return {error,detail};
    }};
  }
  return {scan,rules,crossings};
}
