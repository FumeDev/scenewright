/** Top-down stock removal in metres, +Y up. No GPU or active film required. */
type V3 = [number, number, number];
type CenterKey = readonly [seconds: number, center: readonly [number, number, number]];
type Sample = ArrayLike<number> | ReadonlyArray<readonly [number, number, number]>;

export interface CarveOptions {
  /** Width, height and depth. The block is centered in XZ, with its base at Y=0. */
  size: readonly [number, number, number];
  /** X and Z cell counts. Resolve the cutter with several vertices across its diameter. */
  cells: readonly [number, number];
  /** Radius of the vertical ball-end cutter, including its straight sides. */
  radius: number;
  /** Increasing times in seconds and sphere centers in stock coordinates. Linear travel. */
  path: readonly CenterKey[];
}

export interface CutAudit {
  error: number;
  detail?: string;
  kind?: "regrowth" | "unsupported removal";
  vertex?: number;
}

export interface Carving {
  /** Cutter center at time t, clamped to endpoint poses. Cutting is active only inside the path. */
  center(t: number): V3;
  /** Fresh array of the surviving top heights. Index = z * (cellsX + 1) + x, starting at -X,-Z. */
  heights(t: number): number[];
  /** Closed mesh in stock coordinates. Pass directly to studio().mesh without a position override. */
  mesh(t: number): {positions: V3[]; triangles: V3[]};
  /** Animated mesh for studio().mesh. Use the film fps to match the sweeps at frame times.
   * Between cache samples SceneWright interpolates vertices. Keep the grid and duration small. */
  bake(options: {fps: number; duration: number}): {
    positions: V3[]; triangles: V3[]; deform: {kind: "cache"; rate: number; frames: V3[][]};
  };
  /** Check two height arrays or baked XYZ frames against the actual path over [from,to].
   * Error is the worst regrowth or unsupported loss in metres, measured at top grid vertices.
   * This checks where cuts are allowed. It does not require cutting every reachable point. */
  audit(change: {from: number; to: number; before: Sample; after: Sample}): CutAudit;
}

const finite = Number.isFinite;
function seconds(t: number) {
  if (!finite(t) || t < 0) throw Error("carve: expected nonnegative finite seconds");
  return t;
}

/**
 * Cut a height field with a vertical ball-end tool. Every grid vertex takes the lowest
 * tool surface reached along the continuous path, including travel between film frames.
 * The spherical nose has equal-radius vertical cutting sides above its center. This model
 * cannot represent undercuts, holes through the base, tilted tools or fixture collisions.
 * The mesh linearly connects neighboring samples. Narrow grooves can fall between samples.
 *
 * const job = carve({size:[.4,.08,.2], cells:[40,20], radius:.025,
 *   path:[[0,[-.2,.09,0]], [1,[.2,.09,0]]]});
 * const stock = job.bake({fps:24,duration:1});
 * s.mesh("block", stock);
 * const [before,after] = stock.deform.frames;
 * job.audit({from:0,to:1/24,before,after});
 */
export function carve(options: CarveOptions): Carving {
  const {size, cells, radius} = options;
  const [width, height, depth] = size, [nx, nz] = cells;
  if (size.length !== 3 || ![width,height,depth,radius].every(v => finite(v) && v > 0))
    throw Error("carve: size [width,height,depth] and radius must be positive and finite");
  if (cells.length !== 2 || ![nx,nz].every(n => Number.isSafeInteger(n) && n > 0))
    throw Error("carve: cells needs positive integer X and Z counts");
  const stride = nx + 1, count = stride * (nz + 1), vertices = count + 2 * (nx + nz) + 1;
  // Native deformation budget, also guard oversized arrays before constructing the grid.
  const maxSamples = Math.floor(16_777_216 / 3);
  if (vertices > maxSamples) throw Error("carve: grid too large, reduce cells");
  if (!options.path.length) throw Error("carve: supply at least one [seconds, center] key");
  const keys = options.path.map(([t,p], i): [number,V3] => {
    seconds(t);
    if (i && t <= options.path[i-1][0]) throw Error("carve: key times must increase");
    if (p.length !== 3 || ![p[0],p[1],p[2]].every(finite)) throw Error("carve: expected finite XYZ centers");
    if (p[1] <= radius) throw Error("carve: center Y must exceed radius to leave a positive base");
    return [t,[...p]];
  });
  const last = keys.length - 1;
  const xAt = (i: number) => width * (i / nx - .5);
  const zAt = (j: number) => depth * (j / nz - .5);
  const blank = () => new Array<number>(count).fill(height);

  function keyAt(t: number) {
    let a = 0, b = keys.length;
    while (a + 1 < b) {
      const i = Math.floor((a+b)/2);
      if (keys[i][0] <= t) a = i;
      else b = i;
    }
    return a;
  }

  function center(t: number): V3 {
    const i = keyAt(seconds(t)), [time,a] = keys[i];
    if (i === last || t <= time) return [...a];
    const [end,b] = keys[i+1], u = (t-time)/(end-time);
    return [a[0]+u*(b[0]-a[0]), a[1]+u*(b[1]-a[1]), a[2]+u*(b[2]-a[2])];
  }

  function sweep(h: number[], from: number, to: number) {
    if (to < keys[0][0] || from > keys[last][0]) return h;
    const r2 = radius*radius, eps = r2 * 1e-12;
    for (let i = keyAt(from); i <= last && keys[i][0] <= to; ++i) {
      const [t,a] = keys[i], [end,b] = keys[Math.min(i+1,last)];
      const lo = end === t ? 0 : Math.max(0,(from-t)/(end-t));
      const hi = end === t ? 0 : Math.min(1,(to-t)/(end-t));
      const dx = b[0]-a[0], dy = b[1]-a[1], dz = b[2]-a[2];
      if (a[1] + Math.min(lo*dy, hi*dy) - radius >= height) continue;
      const x0 = a[0]+lo*dx, x1 = a[0]+hi*dx, z0 = a[2]+lo*dz, z1 = a[2]+hi*dz;
      const left = Math.max(0, Math.floor(nx * ((Math.min(x0,x1)-radius)/width + .5)));
      const right = Math.min(nx, Math.ceil(nx * ((Math.max(x0,x1)+radius)/width + .5)));
      const back = Math.max(0, Math.floor(nz * ((Math.min(z0,z1)-radius)/depth + .5)));
      const front = Math.min(nz, Math.ceil(nz * ((Math.max(z0,z1)+radius)/depth + .5)));
      const span = Math.hypot(dx,dz), length = Math.hypot(span,dy);
      for (let j = back; j <= front; ++j) for (let k = left; k <= right; ++k) {
        const x = xAt(k)-a[0], z = zAt(j)-a[2];
        let u = dy < 0 ? hi : lo; // A vertical plunge bottoms out at its lower endpoint.
        if (span > 0) {
          // Slice the swept sphere in the vertical plane through this grid point
          // parallel to travel. The lowest point is tangent to the inclined path,
          // or on an endpoint sphere if the tangent lies outside [lo,hi].
          const across = (x*dz-z*dx)/span;
          const slice2 = r2 - across*across;
          if (slice2 < -eps) continue;
          const along = (x*dx+z*dz)/span;
          const tangent = (along - Math.sqrt(Math.max(0,slice2))*dy/length)/span;
          u = Math.max(lo, Math.min(hi, tangent));
        }
        const bottom2 = r2 - (x-u*dx)**2 - (z-u*dz)**2;
        if (bottom2 < -eps) continue;
        const bottom = a[1]+u*dy - (bottom2 <= eps ? 0 : Math.sqrt(bottom2));
        const index = j*stride+k;
        h[index] = Math.min(h[index],bottom);
      }
      if (end >= to) break;
    }
    return h;
  }

  function heights(t: number) { return sweep(blank(),0,seconds(t)); }

  // Reuse every top boundary vertex for the side walls. Wind the top towards +Y.
  const rim: number[] = [];
  for (let j = 0; j < nz; ++j) rim.push(j*stride);
  for (let i = 0; i < nx; ++i) rim.push(nz*stride+i);
  for (let j = nz; j > 0; --j) rim.push(j*stride+nx);
  for (let i = nx; i > 0; --i) rim.push(i);
  function positions(h: number[]): V3[] {
    const points = h.map((y,i): V3 => [xAt(i%stride),y,zAt(Math.floor(i/stride))]);
    for (const i of rim) points.push([points[i][0],0,points[i][2]]);
    points.push([0,0,0]);
    return points;
  }
  function triangles(): V3[] {
    const faces: V3[] = [];
    for (let j = 0; j < nz; ++j) for (let i = 0; i < nx; ++i) {
      const k = j*stride+i;
      faces.push([k,k+stride,k+1], [k+1,k+stride,k+stride+1]);
    }
    for (let i = 0; i < rim.length; ++i) {
      const j = (i+1)%rim.length;
      const a = rim[i], b = rim[j], c = count+i, d = count+j;
      faces.push([b,a,c], [b,c,d], [vertices-1,d,c]);
    }
    return faces;
  }
  function bake({fps,duration}: {fps: number; duration: number}) {
    if (!finite(fps) || fps <= 0 || !finite(duration) || duration <= 0)
      throw Error("carve: fps and duration must be positive and finite");
    const n = Math.ceil(fps*duration);
    if ((n+1)*vertices > maxSamples)
      throw Error("carve: deformation exceeds 64 MiB, reduce cells or bake a shorter interval");
    const h = blank(), frames: V3[][] = [];
    for (let f = 0; f <= n; ++f)
      frames.push(positions(sweep(h, Math.max(0,f-1)/fps, f/fps)));
    return {positions: frames[0], triangles: triangles(), deform: {kind:"cache" as const,rate:fps,frames}};
  }

  function read(sample: Sample): number[] {
    const xyz = Array.isArray(sample[0]);
    if (sample.length !== (xyz ? vertices : count))
      throw Error(`carve: expected ${count} heights or ${vertices} baked XYZ points`);
    const h = new Array<number>(count);
    for (let i = 0; i < count; ++i) {
      const p = sample[i];
      if (typeof p === "number" && !xyz) h[i] = p;
      else if (xyz && Array.isArray(p) && p.length === 3 &&
          Math.abs(p[0]-xAt(i%stride)) <= width*1e-6 &&
          Math.abs(p[2]-zAt(Math.floor(i/stride))) <= depth*1e-6) h[i] = p[1];
      else throw Error("carve: expected top vertices in the original grid order");
      if (!finite(h[i])) throw Error("carve: non-finite height at vertex " + i);
    }
    return h;
  }
  function audit({from,to,before,after}: Parameters<Carving["audit"]>[0]): CutAudit {
    if (seconds(to) < seconds(from)) throw Error("carve: to must be at or after from");
    const start = read(before), end = read(after);
    const floor = sweep(start.slice(),from,to);
    let worst: CutAudit = {error:0};
    for (let i = 0; i < count; ++i) {
      const gain = end[i]-start[i], loss = floor[i]-end[i];
      const error = Math.max(gain,loss);
      if (error <= worst.error) continue;
      const kind = gain > 0 ? "regrowth" : "unsupported removal";
      const x = xAt(i%stride), z = zAt(Math.floor(i/stride));
      worst = {error, kind, vertex:i, detail:
        `${kind} at vertex ${i} (X ${x} m, Z ${z} m), Y ${end[i]} m outside [${floor[i]}, ${start[i]}] m over ${from}–${to} s`};
    }
    return worst;
  }
  return {center, heights, mesh: t => ({positions:positions(heights(t)),triangles:triangles()}), bake, audit};
}
