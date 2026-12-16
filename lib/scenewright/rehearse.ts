/** Motion measurements for a film. CPU-only unless a check requests GPU readback. */
import { scriptStack, type Buf } from "scenewright";
import type {Mesh} from "scenewright/stage";

export type Measurement = { error: number; detail?: string };
/** Times in seconds. Error is nonnegative and in the same units as tolerance.
 * Return null if a required measurement cannot be made. Never encode missing data as zero.
 * With intervals:true, sample(t, previous) checks the sweep from previous to t. */
export interface MotionRule {
  tolerance: number;
  unit?: "m" | "px" | "count" | "deg" | "ratio" | "s";
  during?: [start: number, end: number];
  /** Instead of during, test these exact seconds in increasing order. Good for GPU readback. */
  at?: readonly number[];
  /** When a rule reads two distinct surfaces().point patches, also check those
   * meshes for strict crossings. For intentionally joined parts only, set false. */
  guardSurfaces?: boolean;
  intervals?: boolean;
  hint?: string;
  sample: (time: number, previous: number) => Measurement | number | null;
}
export interface RehearsalOptions {
  /** 1 checks output frames. 2 adds a midpoint, up to 64 subdivisions. */
  substeps?: number;
  /** For standalone studies without a default video export only. */
  fps?: number;
  duration?: number;
}

type Clock = {fps: number; duration: number; size?: [number, number]};
type Witness = { time: number; frame: number; error?: number; detail?: string; from?: number; crossings?:number };
declare const __sw: { motionClock(fps: number, duration: number, width: number, height: number): void;
  meshContact(request:string):string;
  motionRead(frame: number, request: string): string;
  motionPaths(): string[] };

type Position = [number,number,number];
/** A rectangular patch in the position buffer. Row-major. Stride defaults to cellsX+1.
 * Quad indices a,b,c,d are top left, top right, bottom left, bottom right.
 * Use flip:true for diagonal b–c. Default diagonal is a–d. */
export interface GridPatch { start?: number; cells: [number,number]; stride?: number; flip?: boolean }
export interface GpuSurface {
  buffer: string | Buf;
  /** Name of a world-space XYZ or XYZW member of the WGSL struct. */
  field: string;
  grids?: GridPatch[];
  /** Explicit row indices can be used instead of grids, or in addition. */
  faces?: readonly (readonly number[])[];
}
type GpuWitness = {faces: [Position,Position]; edge:[number,number]; point: Position};
type Observation = {count:number; error:number; candidates:number; first:GpuWitness|null;
  skippedDegenerate:number; testedTriangles:number; detail:string};

/** A sphere or a round-ended straight handle in world metres. */
export interface Guard { a:Position; b?:Position; radius:number }
export type Clearance={point:Position;axis:Position;face:Position;gap:number;error:number;detail:string};
function describeClearance(result:Clearance){
  result.detail="Gap "+(1000*result.gap).toFixed(4)+" mm at triangle "+result.face.join(", ")+
    ". Negative values mean intrusion into the guard.";
  return result;
}
function packed(m:Mesh){
  if(!m?.vertices||m.vertices.length%8!==0)throw Error("Pass a Mesh, such as binding.at(t)");
  const p=m.vertices;
  return {positions:Array.from({length:p.length/8},(_,i)=>[p[i*8],p[i*8+1],p[i*8+2]]),indices:m.indices};
}
/** Offline triangle test for sw study or sw verify. Omit other to find
 * self-piercings. Ignores coplanar, tangent and shared-vertex contact.
 * meshContact(hand.at(t)).first includes the offending edge and faces. */
export function meshContact(mesh:Mesh,other?:Mesh):Observation {
  const r:Observation=JSON.parse(__sw.meshContact(JSON.stringify({mesh:packed(mesh),other:other&&other!==mesh?packed(other):undefined})));
  r.detail=r.first?r.count+" crossings. Edge "+r.first.edge.join("–")+" pierces a face at "+r.first.point.map(x=>x.toPrecision(4)).join(", "):"No strict triangle piercing.";
  return r;
}
/** Exact closest gap from a triangle surface to a sphere/capsule in metres.
 * Negative inside. error is penetration only. Use Math.abs(gap) for contact.
 * Measures a surface, so enclosure of an entire guard is not detected. */
export function meshClearance(mesh:Mesh,guard:Guard):Clearance {
  return describeClearance(JSON.parse(__sw.meshContact(JSON.stringify({mesh:packed(mesh),guard}))));
}
let activeSample: {fps:number; frames:number; time:number; ids:Set<string>; film:boolean;
  patches:Map<string,GpuSurface>}|undefined;

/** Record the mesh associated with a measured material point. A grip rule
 * can pass a distance test even while one mesh is cutting through the other. */
export function watchSurface(name:string, part:GpuSurface){
  if (!activeSample) throw Error("Use a surface point from a motion check");
  activeSample.patches.set(name,part);
}

/** Within a rehearse sample, read a live buffer at the nearest output frame. The first call
 * compiles the film and advances its simulation. Sample a short window or use at:[...].
 * point reads XYZ. rows returns all components. intersections(a,b) counts strict triangle
 * piercings. Omit b to check a single surface for self-piercing. Supply the same triangulation
 * and world coordinates you draw. Coplanar contact, shared indices, tangency, containment,
 * vertex shader modifications and unsampled motion are outside this test. */
export function gpuAt(time: number) {
  const current=activeSample;
  if (!current?.film || current.time!==time) throw Error("Call gpuAt(t) inside sample:t=>... on a film, using the current sample time.");
  const frame=Math.min(current.frames-1, Math.round(time*current.fps));
  const idOf=(buf: string|Buf) => {
    const id=typeof buf==="string"?buf:buf.id;
    if (!id) throw Error("Use a buffer handle or its node id");
    current.ids.add(id);
    return id;
  };
  function request<T>(r:object):T {
    if (current!==activeSample) throw Error("Do not reuse GPU snapshots between sample calls");
    return JSON.parse(__sw.motionRead(frame,JSON.stringify(r)));
  }
  function rows(buffer:string|Buf,field:string,indices:readonly number[]):number[][] {
    return request({kind:"read",id:idOf(buffer),field,rows:indices});
  }
  function point(buffer:string|Buf,field:string,index:number):Position {
    const xyz=rows(buffer,field,[index])[0];
    if (xyz.length<3) throw Error("point() needs a vec3 or vec4 field");
    return [xyz[0],xyz[1],xyz[2]];
  }
  function source(s: GpuSurface) {
    return {id:idOf(s.buffer),field:s.field,grids:s.grids,faces:s.faces};
  }
  function intersections(a:GpuSurface,b?:GpuSurface):Observation {
    const r=request<Observation>({kind:"intersections",a:source(a),b:b&&source(b)});
    const hit=r.first;
    const detail=hit ? "Edge "+hit.edge.join("–")+" pierces a face at "+hit.point.map(v=>v.toPrecision(5)).join(", ")+". Test clearance around the anchor." : "No strict piercing.";
    r.detail=detail+" "+r.count+" pairs in "+r.testedTriangles+" triangles, "+r.skippedDegenerate+" degenerate skipped. Frame "+frame+".";
    return r;
  }
  /** Unsigned distance to the nearest triangle, including interiors and edges. */
  function nearest(p:Position,s:GpuSurface):{error:number;point:Position;face:Position}{
    return request({kind:"nearest",point:p,surface:source(s)});
  }
  function clearance(s:GpuSurface,guard:Guard):Clearance{
    return describeClearance(request({kind:"clearance",surface:source(s),guard}));
  }
  return {frame,time:frame/current.fps,rows,point,intersections,nearest,clearance};
}

/** Export as `export const checks = rehearse({ "sole planted": { tolerance: .001,
 * sample: t => contactError(sole(t), floorMark(t)) } })`. Run sw verify film.ts --json.
 * Evaluates only when verifying. Uses the video clock and actual frame grid, plus exact
 * window boundaries. Sampling cannot rule out between-sample events or verify rendered pixels. */
export function rehearse(rules: Record<string, MotionRule>, options: RehearsalOptions = {}) {
  const stack = scriptStack().slice(0, 1);
  return (film?: Clock) => {
    const fps = film?.fps ?? options.fps, duration = film?.duration ?? options.duration;
    const substeps = options.substeps ?? 1;
    if (typeof fps !== "number" || !Number.isFinite(fps) || fps <= 0 ||
        typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0)
      throw Error("Use a default video export or give rehearse(rules, {fps, duration}) for a standalone study");
    if (film && (options.fps !== undefined || options.duration !== undefined))
      throw Error("Use the film clock. Remove fps and duration from rehearse options.");
    if (!Number.isInteger(substeps) || substeps < 1 || substeps > 64)
      throw Error("substeps must be an integer from 1 to 64");
    const rate = fps * substeps, frames = Math.max(1, Math.round(duration * fps));
    if (!Number.isFinite(rate) || !Number.isSafeInteger(frames) || frames > 2_000_000)
      throw Error("Invalid clock or more than two million frames");
    const size = film?.size;
    __sw.motionClock(fps, duration, size?.[0] ?? 0, size?.[1] ?? 0);
    const names = Object.keys(rules);
    const results = names.map(id => {
      const rule = rules[id];
      const {tolerance, unit = "m", intervals = false, hint} = rule;
      const times=rule.at;
      if (times!==undefined && (!Array.isArray(times) || !times.length || times.length>2_000_000 ||
          rule.during!==undefined || intervals || times.some((t,i)=>!Number.isFinite(t) || (i>0 && t<=times[i-1]))))
        throw Error("For "+id+" use at:[increasing seconds] without during or intervals");
      const during = times ? [times[0],times[times.length-1]] : rule.during ?? [0, (frames - 1) / fps];
      const [start, end] = during;
      if (!id.trim() || typeof rule.sample !== "function" || !Number.isFinite(tolerance) || tolerance < 0 ||
          !Array.isArray(during) || during.length !== 2 || !Number.isFinite(start) || !Number.isFinite(end) ||
          start < 0 || start > end || end > duration || typeof intervals !== "boolean" ||
          !["m","px","count","deg","ratio","s"].includes(unit))
        throw Error("Invalid check " + id + ". Give a named sample function, nonnegative tolerance, unit and ordered window within the film.");
      if ((end - start) * rate > 2_000_000) throw Error("Narrow the window for " + id + " or lower substeps");
      let first: Witness | undefined, worst: Witness | undefined, unknown: Witness | undefined;
      let samples = 0, failed = 0, missing = 0, episodes = 0, inFailure = false, previous = start;
      const ids=new Set<string>(), pairs=new Set<string>();
      let collisionSamples=0;
      if(rule.guardSurfaces!==undefined && typeof rule.guardSurfaces!=="boolean") throw Error("guardSurfaces must be boolean");
      function visit(time: number) {
        const w: Witness = {time, frame: Math.min(frames-1,Math.round(time * fps!))};
        if (intervals) w.from = previous;
        try {
          activeSample={fps:fps!,frames,time,ids,film:!!film,patches:new Map()};
          const value = rule.sample(time, previous);
          const measurement = typeof value === "number" ? {error:value} : value;
          if (measurement == null || !Number.isFinite(measurement.error) || measurement.error < 0)
            throw Error(measurement == null ? "No measurement returned" : "Expected a finite, nonnegative error");
          w.error = measurement.error;
          w.detail = measurement.detail?.slice(0, 420);
          if(rule.guardSurfaces!==false && activeSample.patches.size>1) {
            const entries=[...activeSample.patches];
            if(entries.length>12)throw Error("Too many surface pairs in one check. Split it into smaller checks, or supply explicit intersections and guardSurfaces:false.");
            const gpu=gpuAt(time);
            w.crossings=0;
            for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
              const [a,aa]=entries[i],[b,bb]=entries[j];
              const label=a+" × "+b;
              pairs.add(label);
              const hit=gpu.intersections(aa,bb);
              if(hit.count && !w.crossings)w.detail=(label+" "+hit.detail+" "+(w.detail??"")).slice(0,420);
              w.crossings+=hit.count;
            }
            if(w.crossings)collisionSamples++;
          }
          samples++;
          if (!worst || (w.crossings??0)>(worst.crossings??0) ||
              ((w.crossings??0)===(worst.crossings??0) && w.error > worst.error!)) worst = w;
          const bad = w.error > tolerance || !!w.crossings;
          if (bad) {
            first ??= w;
            failed++;
            if (!inFailure) episodes++;
          }
          inFailure = bad;
        } catch (e) {
          missing++;
          unknown ??= {...w, detail: String(e).slice(0, 420)};
          inFailure = false;
        } finally { activeSample=undefined; }
        previous = time;
      }
      if (times) times.forEach(visit);
      else {
        if (!intervals) visit(start);
        // Anchor the grid at t=0 even for off-grid event boundaries.
        for (let i = Math.floor(start * rate) + 1; i / rate < end; i++) {
          const t = i / rate;
          if (t > previous) visit(t);
        }
        if (end > previous) visit(end);
      }
      const status = failed ? "failed" : !samples ? "untested" : missing ? "inconclusive" : "passed";
      return {id, status, during, unit, tolerance, intervals, samples, missing, failed, episodes,
        nativePaths: __sw.motionPaths(), at:times, gpuBuffers:ids.size?[...ids].sort():undefined,
        surfacePairs:pairs.size?[...pairs].sort():undefined, collisionSamples:pairs.size?collisionSamples:undefined,
        guardSurfaces:rule.guardSurfaces===false?false:undefined,
        first, worst, unknown, hint};
    });
    return {version: 1, film: !!film, size, stack, fps, duration, frames, substeps, results};
  };
}

/** Distance in pixels outside a safe frame. Use with s.screenAt(path,t,local).
 * Behind-camera points fail measurement. This tests framing only, not occlusion. */
export function frameError(point: [number,number,number], size: [number,number], margin = 0): Measurement {
  const [x,y,z] = point, [w,h] = size;
  if (![x,y,z,w,h,margin].every(Number.isFinite) || w<=0 || h<=0 || margin<0 || margin*2>=Math.min(w,h))
    throw Error("Expected [xPx,yPx,depth], [width,height] and a margin smaller than half the shortest edge");
  if (z<=0) return {error:Math.hypot(w,h), detail:"Point behind the camera"};
  return {error:Math.max(0,margin-x,margin-y,x+margin-w,y+margin-h), detail:`Point at (${x.toFixed(2)}, ${y.toFixed(2)}) px, margin ${margin} px`};
}
