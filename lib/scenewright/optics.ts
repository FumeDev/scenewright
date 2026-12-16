/** Geometrical optics bench. CPU path construction and camera rays share the
 * same intersections of half spaces and balls. Metres, degrees, nm, linear RGB. */
import type {buffer,image,videoInfo} from "scenewright";
import type {View} from "scenewright/cinema";
type V=[number,number,number];
type Pair=[number,number];
type Bound={point:V;normal:V;radius:number};
type Plate={kind:"plate";center:V;normal:V;size:Pair;up?:V;hole?:number};
export type OpticalShape=Plate|
  {kind:"box";center:V;size:V;front?:V;up?:V}|
  {kind:"sphere";center:V;radius:number}|
  /** Front triangle, then extrusion perpendicular to the triangle. */
  {kind:"prism";triangle:[V,V,V];depth:V}|
  /** Two equal convex spherical caps meeting at a sharp circular rim. */
  {kind:"lens";center:V;axis:V;radius:number;curvature:number};
export interface Glass {
  /** Index at 587.56 nm or a custom dispersion law n(wavelengthNm). */
  index:number|((nm:number)=>number);
  /** Abbe number. Uses a two-term Cauchy approximation. */
  abbe?:number;
  /** Beer-Lambert extinction coefficient in inverse metres. */
  absorption?:number;
}
export type OpticalItem=OpticalShape & {
  material?:"matte"|"mirror"|Glass;
  color?:V;
  /** Power reflectance of a mirror. Defaults to 1. */
  reflectance?:number;
  /** Fraction of a matte surface finished as a specular reflector. */
  polish?:number;
};
export interface Beam {
  from:V;
  toward:V;
  /** Omit for white (direction solved at 550 nm). Explicit wavelength gives spectral color. */
  nm?:number|number[];
  /** Radius of collimated bundle. One sample gives a single center ray. */
  radius?:number;
  samples?:number;
  power?:number;
}
export interface OpticalScene {
  items:Record<string,OpticalItem>;
  beams?:Record<string,Beam>;
  /** Direct point light with inverse-square falloff. Glass blocks this
   * straight path. Use beams for refracted illumination. */
  lamp?:{at:V;intensity:number;color?:V;
    /** Optional disk of equal-power point emitters for soft penumbrae. */
    disk?:{radius:number;normal:V;samples?:number}};
}
export interface TraceOptions {
  /** Max interfaces per path. */
  depth?:number;
  /** Draw escaping rays this far. */
  range?:number;
  /** Spawn Fresnel reflection branches above this absolute power. By default
   * follow transmission and total internal reflection, tally other reflections. */
  split?:number;
}
export interface LightSegment {
  from:V; to:V; direction:V; nm:number; power:number; arriving:number;
  action:"mirror"|"enter"|"exit"|"tir"|"stop"|"escape";
  item?:string;normal?:V;outgoing?:V;fresnel?:number;
  /** Signed distances from the plate center, along local right and up. */
  xy?:Pair;
  source:string;sample:number;branch:number;
  color:V;radius:number;
}
const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:V,x:number):V=>[x*a[0],x*a[1],x*a[2]];
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V):V=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const len=(p:V)=>Math.hypot(...p);
const valid=(p:number[],n=3)=>p?.length===n&&p.every(Number.isFinite);
const positive=(n:number)=>n>0&&Number.isFinite(n);
const white:V=[1,1,1],zero:V=[0,0,0];
const EPS=1e-7;
function unit(v:V){
  if(!valid(v)||!(len(v)>1e-12))throw Error("optics: use distinct points and nonparallel axes");
  return mul(v,1/len(v));
}
function axes(front:V,hint?:V){
  const n=unit(front),right=unit(cross(hint??(Math.abs(n[1])<.999?[0,1,0]:[0,0,1]),n));
  return {n,right,up:cross(n,right)};
}
const reflect=(d:V,n:V)=>sub(d,mul(n,2*dot(n,d)));

/** Front normal of a flat mirror that sends from → at → to. */
export function mirrorNormal(from:V,at:V,to:V){
  return unit(add(unit(sub(from,at)),unit(sub(to,at))));
}

export function refractiveIndex(glass:Glass,nm:number){
  if(!(nm>=380&&nm<=780))throw Error("optics: wavelength in 380..780 nm");
  let n=typeof glass.index==="function"?glass.index(nm):glass.index;
  if(glass.abbe!==undefined){
    if(!positive(glass.abbe)||typeof glass.index==="function")throw Error("optics: use a positive Abbe number with a constant reference index");
    n+=(n-1)/glass.abbe*(1/nm**2-1/587.56**2)/(1/486.13**2-1/656.27**2);
  }
  if(!(n>=1&&Number.isFinite(n)))throw Error("optics: invalid index at "+nm+" nm");
  return n;
}

/** Construct an isosceles prism at minimum deviation. Incoming and outgoing
 * direction runs from source to entry. Outgoing direction is the vector out. The central internal path has length travel.
 * Return the actual exit point to position a subsequent mirror or screen. */
export function bendingPrism({from,entry,out,travel,depth,glass,nm=550}:{
  from:V;entry:V;out:V;travel:number;depth:number;glass:Glass;nm?:number
}){
  if(!positive(travel)||!positive(depth))throw Error("optics: prism travel and depth must be positive");
  const d=unit(sub(entry,from)),e=unit(out),axis=unit(add(d,e)),base=unit(sub(e,d));
  const half=Math.atan2(dot(e,base),dot(e,axis)),n=refractiveIndex(glass,nm);
  const angle=Math.atan2(Math.sin(half),n-Math.cos(half));
  if(angle+half>=Math.PI/2-1e-6)throw Error("optics: requested deviation exceeds prism limit. Reduce bend or increase index.");
  const exit=add(entry,mul(axis,travel)),mid=mul(add(entry,exit),.5);
  const z=mul(unit(cross(axis,base)),depth),height=travel*.5/Math.tan(angle);
  const center=sub(mid,mul(z,.5)),foot=add(center,mul(base,height));
  const item:OpticalItem={kind:"prism",triangle:[sub(center,mul(base,height)),sub(foot,mul(axis,travel)),add(foot,mul(axis,travel))],depth:z,material:glass};
  return {item,exit,apexDegrees:angle*360/Math.PI};
}

function compile(name:string,item:OpticalItem){
  const bounds:Bound[]=[],glass=typeof item.material==="object"?item.material:undefined;
  const color=item.color??(item.material==="mirror"||glass?white:[.28,.32,.36] as V);
  const reflectance=item.reflectance??1;
  if(!((item.polish??0)>=0&&(item.polish??0)<=1))throw Error("optics: polish must be in [0,1]");
  if(!valid(color)||color.some(x=>x<0)||!(reflectance>=0&&reflectance<=1)||
    (glass&&(!Number.isFinite(glass.absorption??0)||(glass.absorption??0)<0)))throw Error("optics: invalid material on "+name);
  if(glass)refractiveIndex(glass,550);
  const plane=(point:V,normal:V)=>bounds.push({point,normal:unit(normal),radius:0});
  const ball=(point:V,radius:number)=>bounds.push({point,radius,normal:zero});
  let plate:ReturnType<typeof axes>|undefined;
  if(item.kind==="sphere")ball(item.center,item.radius);
  else if(item.kind==="lens"){
    if(!(item.curvature>=item.radius&&positive(item.radius)))throw Error("optics: lens curvature radius must cover aperture");
    const d=mul(unit(item.axis),Math.sqrt(item.curvature**2-item.radius**2));
    ball(add(item.center,d),item.curvature);ball(sub(item.center,d),item.curvature);
  }else if(item.kind==="prism"){
    const [a,b,c]=item.triangle,z=unit(item.depth),n=unit(cross(sub(b,a),sub(c,a)));
    if(Math.abs(dot(z,n))<1-1e-9)throw Error("optics: prism extrusion must be perpendicular to the triangle");
    plane(a,mul(z,-1));plane(add(a,item.depth),z);
    item.triangle.forEach((p,i)=>plane(p,cross(sub(item.triangle[(i+1)%3],p),n)));
  }else{
    const isPlate=item.kind==="plate";
    if(!valid(item.size,isPlate?2:3)||!item.size.every(positive))throw Error("optics: positive size required on "+name);
    const frame=axes(isPlate?item.normal:item.front??[0,0,1],item.up);
    if(isPlate){
      if(glass)throw Error("optics: glass needs two interfaces. Give "+name+" a box thickness.");
      if(!((item.hole??0)>=0&&(item.hole??0)<Math.min(...item.size)/2))throw Error("optics: hole radius must fit "+name);
      plate=frame;
    }
    for(const [i,n] of [frame.right,frame.up,frame.n].entries())for(const sign of [-1,1]){
      const normal=mul(n,sign);
      plane(add(item.center,mul(normal,(item.size[i]??0)*.5)),normal);
    }
  }
  if(bounds.some(b=>!valid(b.point)||!Number.isFinite(b.radius)||b.radius<0||!b.radius&&!len(b.normal)))
    throw Error("optics: invalid coordinates or radius on "+name);
  return {name,item,color,glass,plate,bounds,reflectance};
}
type Body=ReturnType<typeof compile>;

/** Clip against a common near/far interval. Tangent zero-thickness plates
 * have equal endpoints. A ray starting on a face skips the zero root. */
function intersect(body:Body,o:V,d:V){
  let near=-Infinity,far=Infinity,first=zero,last=zero;
  for(const b of body.bounds){
    const q=sub(o,b.point);
    if(b.radius){
      const k=dot(q,d),disc=k*k-dot(q,q)+b.radius*b.radius;
      if(disc<0)return;
      const h=Math.sqrt(disc),a=-k-h,c=-k+h;
      if(a>near){near=a;first=unit(add(q,mul(d,a)));}
      if(c<far){far=c;last=unit(add(q,mul(d,c)));}
    }else{
      const k=dot(d,b.normal),dist=dot(q,b.normal);
      if(Math.abs(k)<1e-12){if(dist>0)return;continue;}
      const t=-dist/k;
      if(k<0&&t>near){near=t;first=b.normal;}
      if(k>0&&t<far){far=t;last=b.normal;}
    }
    if(far<near||far<EPS)return;
  }
  const enter=near>EPS,t=enter?near:far,normal=enter?first:last;
  const point=add(o,mul(d,t));
  let xy:Pair|undefined;
  if(body.item.kind==="plate"&&body.plate){
    const q=sub(point,body.item.center);
    if(len(q)<(body.item.hole??0)||Math.abs(dot(body.plate.n,d))<1e-12)return;
    xy=[dot(q,body.plate.right),dot(q,body.plate.up)];
  }
  return {body,t,normal,point,enter,xy};
}

function nearest(items:Body[],o:V,d:V){
  let hit:ReturnType<typeof intersect>;
  for(const body of items){
    const h=intersect(body,o,d);
    if(h&&(!hit||h.t<hit.t))hit=h;
  }
  return hit;
}

/** Snell refraction and exact unpolarized Fresnel reflectance. Normal can
 * face either way. Total internal reflection returns no transmitted ray. */
export function snell(direction:V,normal:V,from:number,to:number){
  if(!positive(from)||!positive(to))throw Error("optics: positive indices required");
  const d=unit(direction),n=mul(unit(normal),dot(direction,normal)>0?-1:1),ci=-dot(d,n),eta=from/to;
  const k=1-eta*eta*(1-ci*ci),reflected=reflect(d,n);
  if(k<0)return {reflected,reflectance:1};
  const ct=Math.sqrt(k),transmitted=unit(add(mul(d,eta),mul(n,eta*ci-ct)));
  if(from===to)return {reflected,transmitted,reflectance:0};
  const rs=(from*ci-to*ct)/(from*ci+to*ct),rp=(to*ci-from*ct)/(to*ci+from*ct);
  return {reflected,transmitted,reflectance:(rs*rs+rp*rp)*.5};
}

/** Illustrative RGB primaries for plotting a spectrum. Ray directions and
 * reported powers use wavelengths directly, independent of this palette. */
function tint(nm:number):V{
  const ramp=(a:number,b:number)=>Math.max(0,Math.min(1,(nm-a)/(b-a)));
  return [1-ramp(400,455)+ramp(515,605),ramp(443,500)*(1-ramp(565,650)),1-ramp(470,530)];
}
function trace(items:Body[],source:string,beam:Beam,{depth=12,range=4,split}:TraceOptions){
  const {from,toward,samples=1,radius=.002,power=1,nm=550}=beam;
  const wavelengths=Array.isArray(nm)?nm:[nm];
  if(!valid(from)||!valid(toward)||!positive(radius)||!(Number.isFinite(power)&&power>=0)||!wavelengths.length||
    !Number.isInteger(samples)||samples<1||samples*wavelengths.length>65536||
    wavelengths.some(n=>!(n>=380&&n<=780)))throw Error("optics: check "+source+" pose, power, radius, samples and 380..780 nm wavelengths");
  const {n,right,up}=axes(sub(toward,from));
  const segments:LightSegment[]=[];
  const tally={input:power,absorbed:0,untracedReflection:0,escaped:0,stopped:0,cutoff:0};
  const colors=wavelengths.map(w=>beam.nm===undefined?white:tint(w));
  const sum=colors.reduce(add,zero);
  let serial=0;
  for(let sample=0;sample<samples;sample++){
    const angle=sample*2.39996323,r=samples===1?0:radius*Math.sqrt((sample+.5)/samples);
    const origin=add(from,add(mul(right,r*Math.cos(angle)),mul(up,r*Math.sin(angle))));
    for(let band=0;band<wavelengths.length;band++){
      const wavelength=wavelengths[band],rgb=colors[band];
      const color=wavelengths.length===1?rgb:rgb.map((c,i)=>c*wavelengths.length/Math.max(sum[i],wavelengths.length/3)) as V;
      function walk(o:V,d:V,p:number,bounce:number,branch:number){
        for(;bounce<depth&&p>0;bounce++){
          if(segments.length>=262144)throw Error("optics: too many segments. Reduce samples, depth or reflection splitting.");
          const h=nearest(items,o,d),body=h?.body,glass=body?.glass;
          const end=h?.point??add(o,mul(d,range));
          const arriving=glass&&h&&!h.enter?p*Math.exp(-h.t*(glass.absorption??0)):p;
          tally.absorbed+=p-arriving;
          const s:LightSegment={from:o,to:end,direction:d,nm:wavelength,power:p,arriving,
            action:h?"stop":"escape",item:body?.name,normal:h?.normal,xy:h?.xy,source,sample,branch,
            color,radius:radius/Math.sqrt(samples)};
          segments.push(s);
          if(!h||!body){tally.escaped+=p;return;}
          if(glass){
            const index=refractiveIndex(glass,wavelength);
            const result=snell(d,h.normal,h.enter?1:index,h.enter?index:1);
            s.fresnel=result.reflectance;
            if(result.transmitted){
              const reflected=arriving*result.reflectance;
              if(split!==undefined&&reflected>=split)walk(end,result.reflected,reflected,bounce+1,++serial);
              else tally.untracedReflection+=reflected;
              p=arriving-reflected;
              d=result.transmitted;s.action=h.enter?"enter":"exit";
            }else{p=arriving;d=result.reflected;s.action="tir";}
          }else if(body.item.material==="mirror"){
            s.action="mirror";d=reflect(d,h.normal);
            tally.absorbed+=p*(1-body.reflectance);p*=body.reflectance;
          }else{tally.stopped+=p;return;}
          s.outgoing=d;o=end;
        }
        tally.cutoff+=p;
      }
      walk(origin,n,power/(samples*wavelengths.length),0,0);
    }
  }
  return {segments,tally};
}

/** Power-weighted point closest to a bundle of lines. Pass the downstream
 * segments only, e.g. bench.at(t).segments.filter(s=>s.action==="escape").
 * A negative forward distance means a virtual focus. beyond counts rays
 * intercepted before the focus or drawn too short. */
export function beamFocus(segments:LightSegment[]){
  const M:V[]=[[0,0,0],[0,0,0],[0,0,0]],rhs:V=[0,0,0];
  let total=0;
  for(const {from,direction:d,power} of segments){
    total+=power;
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      const a=power*((i===j?1:0)-d[i]*d[j]);
      M[i][j]+=a;rhs[i]+=a*from[j];
    }
  }
  const determinant=dot(M[0],cross(M[1],M[2]));
  if(!total||determinant<=1e-12*total**3)throw Error("optics: focus needs nonparallel rays with power");
  let center:V=[0,0,0];
  for(let i=0;i<3;i++)center=add(center,mul(cross(M[(i+1)%3],M[(i+2)%3]),rhs[i]/determinant));
  let sum=0,worst=0,forward=Infinity,beyond=0;
  for(const s of segments){
    const q=sub(center,s.from),u=dot(q,s.direction),miss=len(cross(q,s.direction));
    sum+=s.power*miss**2;worst=Math.max(worst,miss);forward=Math.min(forward,u);
    if(u>len(sub(s.to,s.from))+EPS)beyond++;
  }
  return {center,rms:Math.sqrt(sum/total),worst,forward,beyond};
}

/** Animated bench. Pass a pure function of seconds or a static description.
 * at(t) returns the actual segments, energy ledger and layout queries. */
export function optics(scene:OpticalScene|((t:number)=>OpticalScene),options:TraceOptions={}){
  const {depth=12,range=4,split}=options;
  if(!Number.isInteger(depth)||depth<1||depth>64||!positive(range)||split!==undefined&&!positive(split))
    throw Error("optics: depth 1..64, positive range and positive split threshold required");
  function at(t:number){
    if(!Number.isFinite(t))throw Error("optics: expected finite time");
    const {items,beams={},lamp}=typeof scene==="function"?scene(t):scene;
    const bodies=Object.entries(items).map(([name,v])=>compile(name,v));
    if(lamp&&(!valid(lamp.at)||!valid(lamp.color??white)||!(Number.isFinite(lamp.intensity)&&lamp.intensity>=0)))
      throw Error("optics: check lamp position, intensity and color");
    let emitters:V[]=lamp?[lamp.at]:[];
    if(lamp?.disk){
      const {radius,normal,samples=12}=lamp.disk;
      if(!positive(radius)||!Number.isInteger(samples)||samples<1||samples>256)
        throw Error("optics: expected positive lamp radius and 1..256 samples");
      const {right,up}=axes(normal);
      emitters=Array.from({length:samples},(_,i)=>{
        const angle=i*2.39996323,r=radius*Math.sqrt((i+.5)/samples);
        return add(lamp.at,add(mul(right,r*Math.cos(angle)),mul(up,r*Math.sin(angle))));
      });
    }
    const paths=Object.fromEntries(Object.entries(beams).map(([id,b])=>[id,trace(bodies,id,b,options)]));
    const segments=Object.values(paths).flatMap(p=>p.segments);
    function screen(id:string){
      const b=bodies.find(b=>b.name===id);
      if(!b||b.item.kind!=="plate"||!b.plate)throw Error("optics: "+id+" must name a plate");
      return {...b.plate,...b.item};
    }
    function point(id:string,[x,y]:Pair=[0,0]){
      const s=screen(id);
      return add(s.center,add(mul(s.right,x),mul(s.up,y)));
    }
    /** Perspective projection through a world point. Includes a finite
     * plate check and the first intervening surface on the straight ray. */
    function project(id:string,from:V,through:V){
      const s=screen(id),d=unit(sub(through,from)),k=dot(d,s.n);
      if(Math.abs(k)<1e-10)throw Error("optics: projection parallel to "+id);
      const distance=dot(sub(s.center,from),s.n)/k;
      if(distance<=0)throw Error("optics: projection points away from "+id);
      const hit=add(from,mul(d,distance)),q=sub(hit,s.center),xy:Pair=[dot(s.right,q),dot(s.up,q)];
      const margin=Math.min(s.size[0]/2-Math.abs(xy[0]),s.size[1]/2-Math.abs(xy[1]),s.hole?len(q)-s.hole:Infinity);
      const first=nearest(bodies,from,d);
      return {hit,xy,margin,blocker:first&&first.t<distance-EPS?first.body.name:undefined};
    }
    /** Direct point-lamp illumination at plate coordinates. The same
     * visibility test and cosine falloff are used by the renderer. */
    function shadow(id:string,xy:Pair=[0,0]){
      if(!lamp)throw Error("optics: supply lamp to measure a direct shadow");
      const p=point(id,xy),s=screen(id);
      const projection=project(id,lamp.at,p);
      if(projection.margin<0)throw Error("optics: shadow probe outside the receiver");
      let factor=0,visible=0;
      for(const from of emitters){
        const q=sub(from,p);
        if(!project(id,from,p).blocker){
          visible++;
          factor+=Math.abs(dot(unit(q),s.n))/dot(q,q);
        }
      }
      const irradiance=mul(lamp.color??white,lamp.intensity*factor/emitters.length);
      return {...projection,irradiance,visibility:visible/emitters.length};
    }
    /** Cut a circular hole in a parallel plate to project a circular spot
     * centered at xy (plate-local metres). fraction goes lamp→receiver.
     * Give the stop enough size to prevent light leaking around its edges. */
    function aperture(id:string,xy:Pair,radius:number,fraction:number):Plate{
      if(!lamp||!positive(radius)||!(fraction>0&&fraction<1))throw Error("optics: use a lamp, positive spot radius and 0 < fraction < 1");
      const s=screen(id),center=add(lamp.at,mul(sub(point(id,xy),lamp.at),fraction));
      if(Math.abs(dot(sub(lamp.at,s.center),s.n))<EPS)throw Error("optics: lamp lies on receiver");
      const size:Pair=[0,0];
      for(let i=0;i<2;i++)size[i]=fraction*(Math.max(2*radius,s.size[i]+2*Math.abs(xy[i]))+.001);
      return {kind:"plate",center,normal:s.n,up:s.up,size,hole:fraction*radius};
    }
    /** Aim the primary path through an existing chain. A local 2×2 Newton
     * solve over input slopes. Start with a seed reaching the intended faces. */
    function aim(id:string,beam:Beam,target:Pair=[0,0]){
      const plate=screen(id),{n,right,up}=axes(sub(beam.toward,beam.from));
      if(Array.isArray(beam.nm))throw Error("optics: aim at one wavelength");
      const evaluate=(u:number,v:number)=>{
        const toward=add(beam.from,add(n,add(mul(right,u),mul(up,v))));
        const probe=trace(bodies,"probe",{...beam,toward,samples:1,power:1},{depth,range});
        const s=probe.segments[probe.segments.length-1];
        if(s.item!==id&&s.action!=="escape")throw Error("optics: aim blocked by "+s.item+" before "+id+". Move the seed or clear the obstruction.");
        const xy=s.xy??project(id,s.from,s.to).xy;
        return {toward,hit:s.item===id,x:xy[0]-target[0],y:xy[1]-target[1],chain:probe.segments.slice(0,-1).map(s=>s.item+":"+s.action).join("/")};
      };
      if(Math.abs(target[0])>plate.size[0]/2||Math.abs(target[1])>plate.size[1]/2||Math.hypot(...target)<(plate.hole??0))
        throw Error("optics: target outside plate or in aperture");
      let u=0,v=0,chain="";
      for(let i=0;i<16;i++){
        const q=evaluate(u,v),error=Math.hypot(q.x,q.y);
        if(i&&q.chain!==chain)throw Error("optics: aim changed interface sequence. Start closer or enlarge intervening optics.");
        chain=q.chain;
        if(error<1e-8&&q.hit)return {toward:q.toward,error,iterations:i,chain};
        const h=1e-6,a=evaluate(u+h,v),b=evaluate(u,v+h);
        const xx=(a.x-q.x)/h,yx=(a.y-q.y)/h,xy=(b.x-q.x)/h,yy=(b.y-q.y)/h;
        const det=xx*yy-xy*yx;
        if(Math.abs(det)<1e-12)break;
        u-=(q.x*yy-q.y*xy)/det;v-=(q.y*xx-q.x*yx)/det;
      }
      throw Error("optics: could not aim. Check aperture clearance or move the seed direction closer.");
    }
    function footprint(id:string,source?:string){
      const plate=screen(id);
      const hits=segments.filter(s=>s.item===id&&(!source||s.source===source));
      let power=0,center=zero,margin=Infinity;
      for(const s of hits){
        const [x,y]=s.xy!,r=s.radius/Math.max(1e-9,Math.abs(dot(s.direction,plate.n)));
        margin=Math.min(margin,plate.size[0]/2-Math.abs(x)-r,plate.size[1]/2-Math.abs(y)-r,plate.hole?Math.hypot(x,y)-plate.hole-r:Infinity);
        power+=s.arriving;center=add(center,mul(s.to,s.arriving));
      }
      return {hits,power,center:power?mul(center,1/power):undefined,margin:hits.length?margin:undefined};
    }
    return {bodies,paths,segments,lamp,emitters,point,project,shadow,aperture,aim,footprint,probe:(beam:Beam)=>trace(bodies,"probe",beam,options)};
  }
  function render(runtime:OpticalRuntime,shot:OpticalShot){
    return renderBench(runtime,shot,at);
  }
  return {at,render};
}

export interface OpticalShot {
  camera:(seconds:number)=>View;
  /** Camera scattering gain, separate from the energy ledger. */
  haze?:number;
  /** Spot gain on diffuse receivers. */
  gain?:number;
  /** Camera reflection and refraction path length. */
  bounces?:number;
  samples?:number;
  background?:V;
}
type OpticalRuntime={buffer:typeof buffer;image:typeof image;videoInfo:typeof videoInfo};
type Row=[number,number,number,number];
const vec=(p:V,w=0):Row=>[...p,w];
const scalar=(v:number)=>v.toExponential(8);

/** Trace the camera in the same closed shapes used for the analytic paths.
 * Color is HDR. The camera uses a single index at 550 nm and a reflected
 * studio approximation for glass. Beam paths retain every requested band. */
function renderBench({buffer,image,videoInfo}:OpticalRuntime,
  {camera,haze=2,gain=24,bounces=7,samples=1,background=[.006,.009,.016]}:OpticalShot,
  at:ReturnType<typeof optics>["at"]){
  if(!valid(background)||!Number.isInteger(bounces)||bounces<1||bounces>24||
    ![haze,gain].every(x=>Number.isFinite(x)&&x>=0))throw Error("optics: check camera gains and bounces (1..24)");
  const {fps,duration,size}=videoInfo(),frames=Math.max(1,Math.round(fps*duration));
  const rows:Row[]=Array.from({length:frames},()=>[0,0,0,0]);
  for(let frame=0;frame<frames;frame++){
    const t=frame/fps,{eye,aim,fov,roll=0}=camera(t),{bodies,segments,lamp,emitters}=at(t);
    const n=unit(sub(aim,eye)),right=unit(cross(n,[0,1,0])),angle=roll*Math.PI/180;
    if(!(fov>0&&fov<179)||!Number.isFinite(roll))throw Error("optics: invalid view");
    const x=add(mul(right,Math.cos(angle)),mul(cross(right,n),Math.sin(angle)));
    const start=rows.length;
    rows.push(vec(eye,Math.tan(fov*Math.PI/360)),vec(x,size[0]/size[1]),vec(cross(x,n)),vec(n),
      vec(zero,emitters.length?(lamp?.intensity??0)/emitters.length:0),vec(lamp?.color??white,emitters.length));
    const addresses=new Map<string,number>();
    for(const b of bodies){
      addresses.set(b.name,rows.length);
      rows.push(vec(b.color,b.glass?2:b.item.material==="mirror"?1:0),
        [b.glass?refractiveIndex(b.glass,550):1,b.item.material==="mirror"?b.reflectance:(b.item.polish??0),b.glass?.absorption??0,b.bounds.length],
        b.item.kind==="plate"?vec(b.item.center,b.item.hole??0):vec(zero,-1));
      for(const bound of b.bounds)rows.push(vec(bound.point,bound.radius),vec(bound.normal));
    }
    rows[frame]=[start,bodies.length,rows.length,segments.length];
    for(const s of segments){
      rows.push(vec(s.from,s.radius),vec(s.to,s.item?addresses.get(s.item)!:0),
        vec(mul(s.color,s.power),s.power?s.arriving/s.power:0));
    }
    for(const point of emitters)rows.push(vec(point));
    if(rows.length>3_900_000)throw Error("optics: reduce wavelengths, sample count or shot length to fit control buffer");
  }
  const data=buffer(rows.length,{data:rows.map(p=>({p}))});
  return image(`
  struct OptRow {p:vec4f}
  var<storage,read> opt:array<OptRow>;
  struct Hit {id:u32,t:f32,n:vec3f,enter:bool}
  fn closest(f:vec4u,o:vec3f,d:vec3f,maxT:f32)->Hit{
    var hit=Hit(0u,maxT,vec3f(0.),false);
    var id=f.x+6u;
    for(var i=0u;i<f.y;i++){
      let count=u32(opt[id+1u].p.w);
      var lo=-1e10;var hi=1e10;
      var a=vec3f(0.);var b=vec3f(0.);
      for(var j=0u;j<count;j++){
        let address=id+3u+2u*j;
        let ball=opt[address].p;
        let q=o-ball.xyz;
        if(ball.w>0.){
          let k=dot(q,d);let disc=k*k-dot(q,q)+ball.w*ball.w;
          if(disc<0.){hi=-1.;break;}
          let delta=sqrt(disc);
          if(-k-delta>lo){lo=-k-delta;a=(q+d*lo)/ball.w;}
          if(-k+delta<hi){hi=-k+delta;b=(q+d*hi)/ball.w;}
        }else{
          let n=opt[address+1u].p.xyz;
          let k=dot(d,n);let s=dot(q,n);
          if(abs(k)<1e-7){if(s>0.){hi=-1.;break;}}
          else{
            let t=-s/k;
            if(k<0.&&t>lo){lo=t;a=n;}
            if(k>0.&&t<hi){hi=t;b=n;}
          }
        }
        if(hi<lo||hi<1e-6||lo>hit.t){break;}
      }
      let entering=lo>1e-6;
      let t=select(hi,lo,entering);
      if(hi>=lo&&t>1e-6&&t<hit.t){
        let hole=opt[id+2u].p;
        if(distance(o+d*t,hole.xyz)>=hole.w){
          hit=Hit(id,t,normalize(select(b,a,entering)),entering);
        }
      }
      id+=3u+count*2u;
    }
    return hit;
  }
  fn studio(d:vec3f)->vec3f{
    let bg=vec3f(${background.map(scalar).join(",")});
    let stripe=smoothstep(.947,.99,dot(d,normalize(vec3f(-.4,.75,-.5))));
    let edge=pow(max(0.,dot(d,normalize(vec3f(.5,.28,.9)))),60.);
    return bg*(1.+3.*max(d.y,0.))+stripe*vec3f(1.7,2.1,2.5)+edge*vec3f(2.6,1.9,1.2);
  }
  fn image(uv:vec2f,t:f32)->vec4f{
    let f=vec4u(opt[min(${frames-1}u,u32(round(t*${scalar(fps)})))].p);
    let cam=opt[f.x].p;
    let side=opt[f.x+1u].p;
    var jitter=vec2f(0.);
    if(sw.samples>1u){jitter=(vec2f(fract((f32(sw.sample)+.5)*.75487767),fract((f32(sw.sample)+.5)*.56984029))-.5)/sw.resolution;}
    let st=(uv+jitter-.5)*vec2f(2.*side.w,-2.)*cam.w;
    var d=normalize(opt[f.x+3u].p.xyz+side.xyz*st.x+opt[f.x+2u].p.xyz*st.y);
    var o=cam.xyz;var sum=vec3f(0.);var weight=vec3f(1.);
    for(var bounce=0u;bounce<${bounces}u;bounce++){
      let hit=closest(f,o,d,10000.);
      let w=o+hit.t*d;
      var fog=vec3f(0.);var spot=vec3f(0.);
      for(var i=0u;i<f.w;i++){
        let j=f.z+3u*i;
        let a=opt[j].p;let b=opt[j+1u].p;let power=opt[j+2u].p;
        let span=b.xyz-a.xyz;
        let lengthAB=max(1e-8,length(span));
        let axis=span/lengthAB;
        let r=o-a.xyz;
        let cosTheta=dot(d,axis);let det=max(.000001,1.-cosTheta*cosTheta);
        let s=clamp((dot(r,axis)-cosTheta*dot(r,d))/det,0.,lengthAB);
        let u=clamp(s*cosTheta-dot(r,d),0.,hit.t);
        let v=clamp(dot(r,axis)+u*cosTheta,0.,lengthAB);
        let delta=r+d*u-axis*v;
        let ratio=dot(delta,delta)/(a.w*a.w);
        if(ratio<8.){
          let atten=mix(1.,power.w,v/lengthAB);
          fog+=power.xyz*atten*exp(-1.8*ratio)/sqrt(.085+det);
        }
        if(hit.id!=0u&&u32(b.w)==hit.id){
          let offset=w-b.xyz;
          let q=offset-dot(offset,axis)*axis;
          spot+=power.xyz*power.w*exp(-dot(q,q)/(a.w*a.w))*abs(dot(axis,hit.n));
        }
      }
      sum+=weight*fog*${scalar(haze)};
      if(hit.id==0u){sum+=weight*studio(d);break;}
      let normal=select(-hit.n,hit.n,dot(d,hit.n)<0.);
      let mat=opt[hit.id].p;let props=opt[hit.id+1u].p;
      let reflected=reflect(d,normal);
      if(mat.w<.5){
        let light=opt[f.x+4u].p.w;
        let emitters=opt[f.x+5u].p;
        var irradiance=vec3f(.065,.078,.107)*(.75+.25*normal.y);
        for(var index=0u;index<u32(emitters.w);index++){
          let l=opt[f.z+f.w*3u+index].p.xyz-w;
          let dist=max(length(l),.0001);let dir=l/dist;
          let cosine=select(max(0.,dot(normal,dir)),abs(dot(normal,dir)),opt[hit.id+2u].p.w>=0.);
          if(light>0.&&cosine>0.&&closest(f,w+dir*2e-6,dir,dist-4e-6).id==0u){
            irradiance+=emitters.xyz*light*cosine/(dist*dist);
          }
        }
        sum+=weight*mat.xyz*(1.-props.y)*(irradiance+spot*${scalar(gain)});
        if(props.y==0.){break;}
        weight*=props.y;
        d=reflected;o=w+d*.000003;
        continue;
      }
      // A polished edge catches a thin line of studio light. This is
      // shading only, so the optical interfaces remain exactly planar.
      var edge=1.;
      for(var j=0u;j<u32(props.w);j++){
        let k=hit.id+3u+j*2u;
        let b=opt[k].p;let n=opt[k+1u].p.xyz;
        if(b.w==0.&&abs(dot(n,normal))<.999){edge=min(edge,abs(dot(w-b.xyz,n)));}
      }
      sum+=weight*spot*.25;
      if(mat.w<1.5&&edge<.007){
        sum+=weight*vec3f(.58,.37,.135)*(.44+.65*abs(normal.y)+.24*cos(1000.*edge));
      }
      if(mat.w>1.5){sum+=weight*vec3f(.45,.72,1.)*exp(-edge*510.);}
      if(mat.w<1.5){weight*=mat.xyz*props.y;d=reflected;}
      else{
        let eta=select(props.x,1./props.x,hit.enter);
        let ray=refract(d,normal,eta);
        if(!hit.enter){weight*=exp(-props.z*hit.t);}
        if(dot(ray,ray)<.01){d=reflected;}
        else{
          let ci=abs(dot(normal,d));let ct=abs(dot(normal,ray));
          let rs=(eta*ci-ct)/max(.00001,eta*ci+ct);
          let rp=(ci-eta*ct)/max(.00001,ci+eta*ct);
          let fr=.5*(rs*rs+rp*rp);
          sum+=weight*(fr*studio(reflected)+.025*mat.xyz);
          weight*=1.-fr;d=normalize(ray);
        }
      }
      o=w+d*.000003;
    }
    return vec4f(sum,1.);
  }`,{bind:{opt:data},samples});
}
