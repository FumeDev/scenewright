/** Rotary relief carving. Metres, +Y up, base at zero. No film or GPU needed. */
import type {buffer} from "scenewright";
import type {SurfacePart, Patch} from "scenewright/surfaces";
type V3 = [number, number, number];
type Field = (u: number, angle: number) => number;
/** Fraction along the cut, unwrapped degrees from +X toward +Z,
 * normalized height, optional manual tip radius (metres from spindle).
 * Omit tip on ALL knots to follow the compensated target. */
export type RotaryKey = readonly [fraction:number, angle:number, height:number, tip?:number];
export interface RotaryPass {
  /** Seconds, including approach and retraction. Leave a gap to change bits. */
  during: readonly [number, number];
  /** Radius of a horizontal ball-end mill entering from +X. */
  bit: number;
  /** Signed turns during the helical traverse. Two extra end laps and
   * two half-turn ramps are automatic. Keep pitch well below bit diameter. */
  turns?: number;
  /** Instead of turns, scan a local angular sector in a zig-zag.
   * Unwrapped degrees, e.g. [325,390] crosses the seam. */
  sector?: readonly [number,number];
  /** Number of traversals across sector. */
  strokes?: number;
  /** Instead of turns or sector, draw a local path. Start at fraction
   * zero, end at one. Automatic radial entry/exit take 10% each.
   * Explicit tip radii bypass target protection and can gouge it. */
  trace?: readonly RotaryKey[];
  /** Normalized start and end heights. Defaults to top down. */
  band?: readonly [number, number];
  /** Extra metres left for finishing. */
  allowance?: number;
}
export interface RotaryOptions {
  height: number;
  /** Cylinder radius or a shaped blank. All fields receive normalized
   * height and radians from +X toward +Z, and return metres. */
  stock: number | Field;
  target: Field;
  /** Angular divisions (no duplicate seam), vertical intervals. */
  cells: readonly [number, number];
  passes: readonly RotaryPass[];
  /** Cutter evaluations per angular cell, default 4. */
  subdivisions?: number;
  /** Machine origin in world space, spindle direction (+Y) and preferred
   * shaft direction (+X, projected perpendicular to the spindle). */
  mount?: {origin?:V3; axis:V3; radial?:V3};
  /** Retracted ball center radius in metres, outside the entire blank. */
  park?:number;
}
export interface RotaryPose {
  /** True during pass time, including scheduled approach and retraction. */
  active:boolean;
  /** Machine space, before mount. */
  center: V3;
  yaw: number;
  bit: number;
  pass: number;
}
type Paint=Partial<Pick<Patch,"color"|"roughness"|"metal"|"sheen"|"emission"|"scatter"|"bump"|"coat">>;
export interface RotarySurface {
  fps:number;
  duration:number;
  /** WGSL identifier and main patch name. Default "turning". */
  name?:string;
  stock?:Paint;
  /** Ball and shaft finish. Set false to supply custom tool geometry. */
  tool?:Paint|false;
  shaft?:number;
}

// Buffer.bytes takes base64. Avoid hundreds of thousands of JS row objects.
function encode(values:Float32Array) {
  const bytes=new Uint8Array(values.buffer), chars="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const chunks:string[]=[];
  let out="";
  for (let i=0;i<bytes.length;i+=3) {
    const n=(bytes[i]<<16)|((bytes[i+1]??0)<<8)|(bytes[i+2]??0);
    out+=chars[n>>18]+chars[(n>>12)&63]+(i+1<bytes.length?chars[(n>>6)&63]:"=")+(i+2<bytes.length?chars[n&63]:"=");
    if (out.length>=8192) {chunks.push(out);out="";}
  }
  return chunks.join("")+out;
}

export interface Shaving {
  time: number;
  /** Actual cut point in machine space, before ballistic motion. */
  origin: V3;
  /** Unit tangent in direction of stock travel. */
  tangent: V3;
  pass: number;
  vertex: number;
}
const tau = 2*Math.PI;
function requireValue(ok: boolean, message: string) {
  if (!ok) throw Error("rotary: "+message);
}
const positive = (x:number) => Number.isFinite(x) && x>0;

/** Smooth radius profile through [normalized height, radius] knots.
 * Shape-preserving cubic interpolation, constant outside the given range. */
export function turningProfile(knots: readonly (readonly [number,number])[]) {
  const k = knots.map(([u,r],i) => {
    requireValue(u>=0 && u<=1 && positive(r) && (!i || u>knots[i-1][0]),
      "profile needs increasing heights in [0,1] and positive radii");
    return {u,r};
  });
  requireValue(k.length>=2,"give at least two profile knots");
  const slope = (i:number) => (k[i+1].r-k[i].r)/(k[i+1].u-k[i].u);
  const m = k.map((_,i)=>{
    if (!i || i===k.length-1) return 0;
    const a=slope(i-1), b=slope(i);
    return a*b<=0 ? 0 : 2*a*b/(a+b);
  });
  return (u:number)=>{
    if (u<=k[0].u) return k[0].r;
    for (let i=1;i<k.length;i++) {
      const a=k[i-1], b=k[i];
      if (u>b.u) continue;
      const d=b.u-a.u, t=(u-a.u)/d;
      return a.r+(b.r-a.r)*t*t*(3-2*t)+d*t*(1-t)*((1-t)*m[i-1]-t*m[i]);
    }
    return k[k.length-1].r;
  };
}

/** Use as stock for a centered rectangular billet. Choose n divisible
 * by 8 for exact corners on square stock. */
export function billet(width:number,depth:number):Field {
  requireValue(positive(width) && positive(depth),"invalid billet dimensions");
  return (_,a)=>Math.min(width/Math.abs(Math.cos(a)),depth/Math.abs(Math.sin(a)))/2;
}

/** Compile compensated helical passes. Sweep a ball along continuous
 * straight segments in stock space. Everything outward of first contact
 * on each radial ray is discarded. No holes, undercuts or fixture model.
 * Use pose(t).yaw as the stock's Y rotation and center for the tool group.
 * The mesh and audit use unrotated local coordinates. */
export function rotary(options: RotaryOptions) {
  const {height,stock,target,cells:[n,h],subdivisions=4} = options;
  const count=n*(h+1), dy=height/h, maxVertices=Math.floor(16777216/3);
  requireValue(positive(height) && Number.isSafeInteger(n) && n>=4 &&
    Number.isSafeInteger(h) && h>=1 && count+2<=maxVertices,"invalid height or cells");
  requireValue(options.passes.length>0 && Number.isSafeInteger(subdivisions) &&
    subdivisions>0,"supply passes and positive integer subdivisions");
  const blank:number[]=[], goal:number[]=[], cos:number[]=[], sin:number[]=[];
  let outer=0;
  for (let i=0;i<n;i++) {
    cos.push(Math.cos(tau*i/n)); sin.push(Math.sin(tau*i/n));
  }
  for (let j=0;j<=h;j++) for (let i=0;i<n;i++) {
    const a=tau*i/n, r=typeof stock==="number"?stock:stock(j/h,a), g=target(j/h,a);
    requireValue(positive(r) && positive(g) && g<=r,
      "target must be positive and inside stock at row "+j+" column "+i);
    blank.push(r); goal.push(g); outer=Math.max(outer,r);
  }

  type Knot = {time:number; x:number; y:number; yaw:number; bit:number; pass:number};
  const path:Knot[]=[];
  const maxBit=options.passes.reduce((v,p)=>Math.max(v,p.bit),0);
  const park=options.park??outer+2*maxBit;
  requireValue(positive(park) && park>outer+maxBit,"park must clear the blank with the largest bit");
  const cross=([a,b,c]:V3,[d,e,f]:V3):V3=>[b*f-c*e,c*d-a*f,a*e-b*d];
  function unit(a:V3):V3 {
    const len=Math.hypot(...a);
    requireValue(positive(len) && len>1e-10,"invalid or parallel mount directions");
    return [a[0]/len,a[1]/len,a[2]/len];
  }
  const origin:V3=options.mount?.origin??[0,0,0], Y=unit(options.mount?.axis??[0,1,0]);
  requireValue(origin.every(Number.isFinite),"invalid mount origin");
  const Z=unit(cross(options.mount?.radial??(Math.abs(Y[0])>.99?[0,0,1]:[1,0,0]),Y));
  const X=cross(Y,Z);
  function world([x,y,z]:V3):V3 {
    return origin.map((p,i)=>p+x*X[i]+y*Y[i]+z*Z[i]) as V3;
  }
  options.passes.forEach(({during:[start,end],bit,turns,sector,strokes,trace,band=[1,0],allowance=0},pass)=>{
    const previous=path[path.length-1];
    requireValue(Number.isFinite(start) && start>=0 && positive(end-start) &&
      (!pass || start>=previous.time) && positive(bit) && band.every(v=>v>=0 && v<=1) &&
      Number.isFinite(allowance) && allowance>=0,"invalid pass "+pass);
    requireValue([turns,sector,trace].filter(v=>v!==undefined).length===1,
      "choose one of turns, sector or trace in pass "+pass);
    const first=path.length, initial=previous?.yaw??0;
    function append(f:number,yaw:number,u:number,tip?:number) {
      requireValue(path.length<1e6,"too many cutter samples");
      const time=f===1?end:start+f*(end-start), y=u*height;
      requireValue(Number.isFinite(yaw) && (path.length===first || time>path[path.length-1].time),
        "invalid or indistinguishable path knots");
      const knot={time,x:tip===undefined?0:bit+tip,y,yaw,bit,pass};
      path.push(knot);
      if (path.length===first+1) return;
      const a=path[path.length-2], mid=(a.yaw+yaw)*tau/720;
      const half=Math.abs(a.yaw-yaw)*tau/720, ch=Math.cos(half), sh=Math.sin(half);
      if (tip!==undefined) {
        requireValue(Math.min(a.x,knot.x)*ch>bit,"manual pass could pierce the spindle");
        return;
      }
      const ca=Math.cos(mid), sa=Math.sin(mid);
      const low=Math.min(a.y,y), high=Math.max(a.y,y);
      const j0=Math.max(0,Math.ceil((low-bit)/dy)), j1=Math.min(h,Math.floor((high+bit)/dy));
      // Bound the entire segment by its angular and vertical ranges.
      // At the nearest azimuth and height, find the smallest safe tool
      // radius for each target ray. Allow for chord sag between knots.
      let x=bit;
      // Start on the nearest ray. Once x is known, rays whose infinite
      // lines miss the ball at x cannot increase the bound.
      const nearest=((Math.round(mid*n/tau)%n)+n)%n;
      for (let offset=0;offset<n;offset++) {
        const i=(nearest+offset)%n;
        const dot=cos[i]*ca+sin[i]*sa;
        const c=dot>=ch ? 1 : dot*ch+Math.abs(sin[i]*ca-cos[i]*sa)*sh;
        if (c<=0) continue;
        const s2=Math.max(0,1-c*c);
        if (s2*x*x>=bit*bit) continue;
        for (let j=j0;j<=j1;j++) {
          const w2=bit*bit-Math.max(low-j*dy,0,j*dy-high)**2;
          if (w2<=0) continue;
          const v=j*n+i,r=Math.min(blank[v],goal[v]+allowance);
          // Maximize p*c + sqrt(w² - p²*s²) over 0..r.
          const clear=r*r*s2>=w2*c*c ? Math.sqrt(w2/s2) : r*c+Math.sqrt(Math.max(0,w2-r*r*s2));
          x=Math.max(x,clear);
        }
      }
      a.x=Math.max(a.x,x/ch);
      knot.x=x/ch;
    }
    if (turns!==undefined) {
      requireValue(positive(Math.abs(turns)),"invalid turns");
      const travel=Math.abs(turns), laps=travel+3, steps=Math.ceil(laps*n*subdivisions);
      requireValue(steps+first<=1e6,"too many cutter samples");
      for (let k=0;k<=steps;k++) {
        const f=k/steps, lap=f*laps, u=Math.max(0,Math.min(1,(lap-1.5)/travel));
        append(f,initial+Math.sign(turns)*lap*360,band[0]+u*(band[1]-band[0]));
      }
      for (let k=0;k<=steps;k++) {
        const point=path[first+k], engage=Math.min(1,2*laps*Math.min(k,steps-k)/steps);
        point.x+=Math.max(0,park-point.x)*(1-engage);
      }
    } else {
      let keys:readonly RotaryKey[]=trace??[];
      if (sector) {
        const m=strokes??0;
        requireValue(Number.isInteger(m) && m>=1 && m<=100000 && positive(Math.abs(sector[1]-sector[0])),
          "give sector two different angles and a positive integer strokes");
        keys=Array.from({length:m+1},(_,i)=>[i/m,sector[i%2],band[0]+(band[1]-band[0])*i/m]);
      }
      requireValue(keys.length>=2 && keys[0][0]===0 && keys[keys.length-1][0]===1,"trace must run from 0 to 1");
      const manual=keys[0][3]!==undefined, offset=360*Math.round((initial-keys[0][1])/360);
      keys.forEach(([f,a,u,r],k)=>{
        requireValue(Number.isFinite(a) && u>=0 && u<=1 && (manual?r!==undefined &&
          positive(r) && r+bit<=park && allowance===0:r===undefined) &&
          (!k || f>keys[k-1][0]),"invalid trace key "+k);
        if (!k) {
          append(0,a+offset,u,r);
          append(.1,a+offset,u,r);
          return;
        }
        const [f0,a0,u0,r0]=keys[k-1];
        const steps=Math.max(1,Math.ceil(Math.max(Math.abs(a-a0)*n/360,Math.abs(u-u0)*h)*subdivisions));
        requireValue(steps+path.length<=1e6,"too many cutter samples");
        for (let j=1;j<=steps;j++) {
          const v=j/steps;
          append(.1+.8*(f0+(f-f0)*v),a0+(a-a0)*v+offset,u0+(u-u0)*v,
            r!==undefined && r0!==undefined?r0+(r-r0)*v:undefined);
        }
      });
      const final=path[path.length-1];
      path.push({...final,time:end,x:park});
      path[first].x=park;
    }
    const begin=path[first];
    if (previous && previous.time===start) requireValue(previous.bit===bit &&
      Math.abs(previous.y-begin.y)<1e-9 && Math.abs(previous.yaw-begin.yaw)<1e-9,
      "leave a gap for repositioning or changing bits");
  });
  const last=path.length-1;
  function index(t:number) {
    requireValue(Number.isFinite(t) && t>=0,"expected finite nonnegative time");
    let lo=0,hi=path.length;
    while (lo<hi) {
      const mid=(lo+hi)>>1;
      if (path[mid].time<=t) lo=mid+1;
      else hi=mid;
    }
    return lo-1;
  }
  const local=path.map(({x,y,yaw}):V3=>[x*Math.cos(yaw*tau/360),y,x*Math.sin(yaw*tau/360)]);
  function pose(t:number):RotaryPose {
    const i=Math.max(0,index(t)), a=path[i], b=path[Math.min(last,i+1)];
    const f=t<=a.time || i===last ? 0 : (t-a.time)/(b.time-a.time);
    if (a.pass!==b.pass) {
      // Index the stock only after withdrawing. Exchange bits at mid-gap.
      const selected=f<.5?a:b;
      return {active:t===a.time,center:[park,a.y+f*(b.y-a.y),0],
        yaw:a.yaw+f*(b.yaw-a.yaw),bit:selected.bit,pass:selected.pass};
    }
    const [x,y,z]=local[i], [u,v,w]=local[Math.min(last,i+1)];
    const p=x+f*(u-x), q=z+f*(w-z);
    const angle=Math.atan2(q,p)*360/tau;
    return {active:t>=path[0].time && t<=path[last].time,center:[Math.hypot(p,q),y+f*(v-y),0],
      yaw:angle+360*Math.round((a.yaw-angle)/360),bit:a.bit,pass:a.pass};
  }

  /** Mount any spindle-local point, including fixtures or detail anchors. */
  function worldStock(t:number,[x,y,z]:V3):V3 {
    const a=pose(t).yaw*tau/360, c=Math.cos(a), s=Math.sin(a);
    return world([x*c+z*s,y,z*c-x*s]);
  }
  /** Point relative to the moving ball center. Shaft extends along +X. */
  function worldTool(t:number,[x,y,z]:V3=[0,0,0]):V3 {
    const p=pose(t).center;
    return world([x+p[0],y+p[1],z+p[2]]);
  }
  function cut(r:number[],from:number,to:number,emit?:(chip:Shaving,volume:number)=>void,changed?:(index:number)=>void) {
    requireValue(Number.isFinite(to) && to>=from,"invalid end time");
    for (let k=Math.max(0,index(from));k<last && path[k].time<to;k++) {
      const a=path[k], b=path[k+1], {bit,pass}=a;
      if (pass!==b.pass) continue;
      const dt=b.time-a.time, lo=Math.max(0,(from-a.time)/dt), hi=Math.min(1,(to-a.time)/dt);
      const [x,y,z]=local[k], [u,v,w]=local[k+1], dx=u-x, dz=w-z, dh=v-y;
      const j0=Math.max(0,Math.ceil((Math.min(v,y)-bit)/dy));
      const j1=Math.min(h,Math.floor((Math.max(v,y)+bit)/dy));
      const length=Math.sqrt(dx*dx+dz*dz+dh*dh);
      for (let i=0;i<n;i++) {
        // Transform into ray coordinates: along, across, height.
        const along=x*cos[i]+z*sin[i], da=dx*cos[i]+dz*sin[i];
        if (Math.max(along,along+da)<=0) continue;
        const across=z*cos[i]-x*sin[i], ds=dz*cos[i]-dx*sin[i];
        if (Math.abs(across)>bit+Math.abs(ds)) continue;
        const span=Math.sqrt(ds*ds+dh*dh);
        for (let j=j0;j<=j1;j++) {
          const gy=j*dy-y;
          let f=da<0?hi:lo;
          if (span>0) {
            // Intersect the swept sphere with the plane containing
            // the ray and parallel to travel. Minimize the near root.
            const off=(across*dh+gy*ds)/span, slice=bit*bit-off*off;
            if (slice<=0) continue;
            const projected=(gy*dh-across*ds)/span;
            f=Math.max(lo,Math.min(hi,(projected-da*Math.sqrt(slice)/length)/span));
          }
          const d=bit*bit-(gy-dh*f)**2-(across+ds*f)**2;
          if (d<=bit*bit*1e-13) continue;
          const q=along+da*f-Math.sqrt(d), idx=j*n+i, old=r[idx];
          if (q>=old) continue;
          r[idx]=q;
          changed?.(idx);
          if (emit && old-q>1e-12*outer) {
            const time=a.time+dt*f, dir=Math.sign(b.yaw-a.yaw);
            const angle=tau*i/n-Math.atan2(z+dz*f,x+dx*f), c=Math.cos(angle), s=Math.sin(angle);
            emit({time,pass,vertex:idx,origin:[q*c,j*dy,q*s],tangent:[dir*s,0,-dir*c]},
              (old*old-q*q)*(j===0 || j===h ? .5 : 1));
          }
        }
      }
    }
    return r;
  }
  const radii=(t:number)=>cut(blank.slice(),0,t);
  function positions(r:number[]):V3[] {
    const p=r.map((v,i):V3=>[v*cos[i%n],Math.floor(i/n)*dy,v*sin[i%n]]);
    p.push([0,0,0],[0,height,0]);
    return p;
  }
  function triangles() {
    const faces:V3[]=[];
    for (let i=0;i<n;i++) {
      const b=(i+1)%n;
      faces.push([count,i,b],[count+1,h*n+b,h*n+i]);
      for (let j=0;j<h;j++) {
        const a=j*n+i,z=j*n+b;
        faces.push([a,a+n,z],[z,a+n,z+n]);
      }
    }
    return faces;
  }
  function bake({fps,duration}:{fps:number;duration:number}) {
    const steps=Math.ceil(fps*duration);
    requireValue(positive(fps) && positive(duration) && (steps+1)*(count+2)<=maxVertices,
      "invalid timing or cache above 64 MiB, reduce cells or duration");
    let prev=0;
    const frames:V3[][]=[],r=blank.slice();
    for (let i=0;i<=steps;i++) {
      const until=i/fps;
      frames.push(positions(cut(r,prev,until)));
      prev=until;
    }
    return {positions:frames[0],triangles:triangles(),deform:{kind:"cache" as const,rate:fps,frames}};
  }

  // Private replay state, never shared with the editable bake.
  let cursor=0, reference=blank.slice();
  /** Replay the planned path against both baked frames. Detect missed
   * cuts, unsupported loss, regrowth and off-grid movement in metres. */
  function audit({from,to,before,after}:{from:number;to:number;before:V3[];after:V3[]}) {
    requireValue(from<=to && before.length===count+2 && after.length===count+2,"invalid interval or frames");
    if (from<cursor) {cursor=0;reference=blank.slice();}
    const start=positions(cut(reference,cursor,from));
    const expected=positions(cut(reference,from,to));
    cursor=to;
    let error=0,detail="";
    expected.forEach(([x,y,z],i)=>{
      const [u,v,w]=before[i], [p,q,s]=start[i];
      const initial=Math.hypot(u-p,v-q,w-s);
      requireValue(Number.isFinite(initial),"invalid frame");
      if (initial>error) { error=initial; detail="incorrect starting stock at vertex "+i; }
      const [a,b,c]=after[i], e=Math.hypot(a-x,b-y,c-z);
      requireValue(Number.isFinite(e),"invalid frame");
      if (e>error) {
        error=e;
        const actual=Math.hypot(a,c);
        detail=(actual>Math.hypot(before[i][0],before[i][2])?"regrowth":
          actual<reference[i]?"unsupported removal":"missed cut or displaced point")+" at vertex "+i;
      }
    });
    return {error,detail};
  }
  /** Deterministic volume-weighted selection with replacement. A dry
   * pass emits nothing. Filter by zero-based pass for fine shavings. */
  function chips(amount:number,onlyPass?:number) {
    requireValue(Number.isSafeInteger(amount) && amount>=0 && amount<=1e6,"invalid chip count");
    const out:Shaving[]=[];
    let total=0,sum=0;
    cut(blank.slice(),0,path[last].time,(chip,v)=>{if (onlyPass===undefined || chip.pass===onlyPass) total+=v;});
    if (total>0) cut(blank.slice(),0,path[last].time,(chip,v)=>{
      if (onlyPass!==undefined && chip.pass!==onlyPass) return;
      sum+=v;
      while (out.length<amount && (out.length+.5)*total/amount<=sum) out.push(chip);
    });
    return out.sort((a,b)=>a.time-b.time);
  }
  /** Residual stock thickness at grid vertices. Reduce pitch or bit size
   * to reach fine features. The output is never snapped to the goal. */
  function finish(t=path[last].time) {
    const r=radii(t);
    let max=0,sum=0,vertex=0,gouge=0;
    r.forEach((v,i)=>{
      const d=v-goal[i];
      if (d>max) { max=d; vertex=i; }
      sum+=Math.max(0,d); gouge=Math.max(gouge,-d);
    });
    return {max,mean:sum/count,vertex,gouge};
  }
  /** A sparse SurfacePart for surfaces({parts:[job.surface(buffer,options)]}).
   * Pass buffer from "scenewright". Only changed radii are stored per frame.
   * WGSL helpers NAMEStock(p,t), NAMETool(p,t), NAMEWorld(p) match the
   * CPU transforms. NAMEPose(t) returns radians, center X/Y, bit radius. */
  function surface(make:typeof buffer,{fps,duration,name="turning",stock:paint,tool,shaft=outer*2}:RotarySurface):
      SurfacePart & {bytes:number; changes:number} {
    const frames=Math.round(fps*duration);
    requireValue(positive(fps) && positive(duration) && frames>0 && frames<1e6 &&
      positive(shaft) && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(name),"invalid surface name, duration, fps or shaft");
    // Layout: two vec2 rows per pose, one [start,end) header per vertex,
    // then [frame, radius] rows sorted by vertex and time.
    const histories=blank.map(v=>[0,v]), r=blank.slice();
    let changes=0;
    const heads=2*frames;
    const record=(i:number)=>{
      const track=histories[i];
      if (track[track.length-2]===frame) track[track.length-1]=r[i];
      else {
        track.push(frame,r[i]);
        if (++changes+heads+2*count>8388608) throw Error("rotary: sparse history exceeds 64 MiB");
      }
    };
    let frame=1;
    for (;frame<frames;frame++) cut(r,(frame-1)/fps,frame/fps,undefined,record);
    const rows=heads+2*count+changes;
    requireValue(rows<=8388608,"sparse history exceeds 64 MiB");
    const data=new Float32Array(2*rows);
    for (let i=0;i<frames;i++) {
      const {center:[x,y],yaw,bit}=pose(i/fps);
      data.set([(yaw%360)*tau/360,x,y,bit],4*i);
    }
    let start=heads+count;
    histories.forEach((track,i)=>{
      data.set(track,2*start);
      const end=start+track.length/2;
      data.set([start,end],2*(heads+i));
      start=end;
    });
    const tag=name+"Cuts", float=(v:number)=>v.toExponential(9);
    const vec=(v:V3)=>"vec3f("+v.map(float).join(",")+")";
    const patches:Record<string,Patch>={};
    const side={color:"#b46e37",...paint};
    patches[name]={...side,cells:[n,h],wrapU:true,position:`${name}Side(u,v,1.,t)`};
    patches[name+"Top"]={...side,cells:[n,1],wrapU:true,position:`${name}Side(u,1.,v,t)`};
    patches[name+"Bottom"]={...side,cells:[n,1],wrapU:true,position:`${name}Side(u,0.,v,t)`};
    if (tool!==false) {
      const steel={color:"#a7afbd",metal:.92,roughness:.27,...tool};
      patches[name+"Ball"]={...steel,cells:[32,16],wrapU:true,
        position:`swBall(u,v,${name}Tool(vec3f(0.),t),vec3f(${name}Pose(t).w))`};
      patches[name+"Shaft"]={...steel,cells:[32,1],wrapU:true,
        position:`swRod(u,v,${name}Tool(vec3f(0.),t),${name}Tool(vec3f(${float(shaft)},0.,0.),t),${name}Pose(t).w)`};
    }
    return {patches,bytes:data.byteLength,changes,bindings:()=>({
      [tag]:make(rows,{id:tag,bytes:encode(data)})
    }),code:`
      struct ${name}Row { pair:vec2f }
      var<storage,read> ${tag}:array<${name}Row>;
      fn ${name}Frame(t:f32)->u32 { return min(${frames-1}u,u32(t*${float(fps)}+.5)); }
      fn ${name}Pose(t:f32)->vec4f {
        let j=2u*${name}Frame(t);
        return vec4f(${tag}[j].pair,${tag}[j+1u].pair);
      }
      fn ${name}World(p:vec3f)->vec3f {
        return ${vec(origin)}+${vec(X)}*p.x+${vec(Y)}*p.y+${vec(Z)}*p.z;
      }
      fn ${name}Stock(p:vec3f,t:f32)->vec3f {
        let a=${name}Pose(t).x;
        let c=cos(a);let s=sin(a);
        return ${name}World(vec3f(c*p.x+s*p.z,p.y,c*p.z-s*p.x));
      }
      fn ${name}Tool(p:vec3f,t:f32)->vec3f {
        return ${name}World(p+vec3f(${name}Pose(t).yz,0.));
      }
      fn ${name}Side(u:f32,v:f32,k:f32,t:f32)->vec3f {
        let i=u32(round(u*${n}.))%${n}u;
        let j=u32(round(v*${h}.));
        let range=vec2u(${tag}[${heads}u+j*${n}u+i].pair);
        let f=f32(${name}Frame(t));
        var lo=range.x;var hi=range.y;
        while(lo+1u<hi){
          let mid=(lo+hi)/2u;
          if(${tag}[mid].pair.x<=f){lo=mid;}else{hi=mid;}
        }
        let a=TAU*f32(i)/${n}.;
        let r=k*${tag}[lo].pair.y;
        return ${name}Stock(vec3f(r*cos(a),v*${float(height)},r*sin(a)),t);
      }`};
  }
  return {pose,surface,world,worldTool,worldStock,radii,mesh:(t:number)=>({positions:positions(radii(t)),triangles:triangles()}),
    bake,audit,chips,finish};
}
