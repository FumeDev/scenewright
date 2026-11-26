/**
 * fluid — a 2D particle liquid on the GPU (position-based fluids, Macklin & Müller 2013).
 *
 *   const sim = fluid2d({ tank: { width: 480, height: 250 }, block: { x: 8, y: 40, width: 100, height: 210 } });
 *   const water = liquid(sim, { at: [48, 100], scale: 3.8 });      // a transparent picture of the water
 *
 * Units: every length is in PARTICLE SPACINGS (the distance between neighbouring particles at rest),
 * every time in seconds, gravity in spacings per second squared. Screen pixels only appear in `liquid`.
 * Coordinates inside the tank: origin top-left, y down (like the screen).
 *
 * One simulation substep does: predict → build a uniform grid (counting by atomics, then every cell's
 * list is sorted by particle index, which makes every sum run in the same order each time, so renders
 * are bit-identical) → `iterations` Jacobi density-constraint solves → velocity update + XSPH viscosity.
 * Neighbour search looks only at the 3×3 grid cells around a particle: cost is linear in particle count.
 */
import {
  buffer, compute, draw, image, repeat, simulate, wgsl, blur,
  type Buf, type Signal, type Tex,
} from "scenewright/std";

/** A WGSL float literal. */
function f(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`fluid: expected a finite number, got ${n}`);
  const s = String(n);
  return /[.eE]/.test(s) ? s : s + ".0";
}

export interface FluidOptions {
  /** Inside size of the tank, in particle spacings. Default 480 × 250. */
  tank?: { width: number; height: number };
  /**
   * The block of water at the start: its top-left corner `x`, `y` and its `width` × `height`, in
   * particle spacings (both whole numbers: one particle per spacing). Default a 100 × 210 block
   * (21,000 particles) against the left wall, resting on the floor.
   */
  block?: { x: number; y: number; width: number; height: number };
  /** Gravity in spacings per second². Sets the time scale of the whole flow. Default 60. */
  gravity?: number;
  /** Simulation rounds per video frame. More = stiffer and more stable. Default 8. */
  substeps?: number;
  /** Density-constraint iterations per round; rounded up to an even number. Default 4. */
  iterations?: number;
  /** XSPH viscosity 0–1 (smooths velocity between neighbours; calms the splash). Default 0.06. */
  viscosity?: number;
  /**
   * Extra velocity damping per second (0 = none); a number or keyframes over time, so a film can let the
   * sloshing die out late: `key([0, 0], [4, 0], [7, 1.5])`. Default 0.
   */
  damping?: Signal;
  /** Kernel radius in particle spacings. Default 2.2. */
  radius?: number;
  /** Fastest a particle may go, in spacings per second. Default 320. */
  maxSpeed?: number;
  /** Name prefix of the buffers (`NAME.state`, `NAME.rho`, …) in `sw table`. Default "fluid". */
  id?: string;
}

/** What `fluid2d` returns: the buffers and numbers a script needs to draw or inspect the liquid. */
export interface Fluid {
  /** Number of particles. */
  count: number;
  /** Tank inside size in particle spacings. */
  tank: { width: number; height: number };
  /** Gravity as given (spacings/s²). */
  gravity: number;
  /** Kernel radius in spacings. */
  radius: number;
  /**
   * Particle buffer: `struct Particle { pos: vec2f, vel: vec2f }`, positions in spacings from the tank's
   * top-left corner, velocities in spacings per second. Declare `var<storage, read> state: array<Particle>;`.
   */
  state: Buf;
  /** Per-particle density relative to rest (1.0 = at rest density): `var<storage, read> rho: array<f32>;`. */
  rho: Buf;
  /** WGSL text declaring `struct Particle`, to paste at the top of your kernels. */
  particleWgsl: string;
  /** Rest density as the kernel sums it (for reference). */
  restDensity: number;
}

const PARTICLE_WGSL = "struct Particle { pos: vec2f, vel: vec2f }\n";

/**
 * Set up a dam-break style particle liquid: allocates the buffers and builds the whole solver
 * (inside `simulate`). Call it once in the video's build function, before any node that reads the
 * result; the particles move by themselves as the film's time advances.
 */
export function fluid2d(options: FluidOptions = {}): Fluid {
  const W = options.tank?.width ?? 480;
  const HT = options.tank?.height ?? 250;
  const block = options.block ?? { x: 8, y: HT - 210, width: 100, height: 210 };
  const G = options.gravity ?? 60;
  const substeps = options.substeps ?? 8;
  const iterations = Math.max(2, Math.ceil((options.iterations ?? 4) / 2) * 2);
  const visc = options.viscosity ?? 0.06;
  const H = options.radius ?? 2.2;
  const vmax = options.maxSpeed ?? 320;
  const damping = options.damping ?? 0;
  const id = options.id ?? "fluid";
  if (!(W > 0 && HT > 0)) throw new Error("fluid2d: tank width and height must be positive");
  if (block.x < 0 || block.y < 0 || block.x + block.width > W || block.y + block.height > HT)
    throw new Error(`fluid2d: the water block [${block.x},${block.y} ${block.width}x${block.height}] does not fit in the ${W}x${HT} tank`);
  const bw = Math.floor(block.width), bh = Math.floor(block.height);
  const count = bw * bh;

  // Rest density: kernel sum over a square lattice of spacing 1 (this is what `rho` is measured against).
  const poly6 = 4 / (Math.PI * Math.pow(H, 8));
  let rest = 0;
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
    const r2 = i * i + j * j;
    if (r2 < H * H) rest += poly6 * Math.pow(H * H - r2, 3);
  }

  const CELL = H, NX = Math.ceil(W / CELL) + 1, NY = Math.ceil(HT / CELL) + 1, K = 24;
  const cells = NX * NY;

  // Particles on a lattice with a tiny reproducible jitter (so the lattice does not lock into a pattern).
  const rows: { pos: number[]; vel: number[] }[] = [];
  for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
    const n = j * bw + i;
    const jx = ((Math.sin(n * 12.9898) * 43758.5453) % 1 + 1) % 1 - 0.5;
    const jy = ((Math.sin(n * 78.233) * 24634.6345) % 1 + 1) % 1 - 0.5;
    rows.push({ pos: [block.x + i + 0.5 + jx * 0.04, block.y + j + 0.5 + jy * 0.04], vel: [0, 0] });
  }

  const state = buffer(count, { id: `${id}.state`, data: rows });
  const predA = buffer(count, { id: `${id}.predA` });
  const predB = buffer(count, { id: `${id}.predB` });
  const lambda = buffer(count, { id: `${id}.lambda` });
  const rho = buffer(count, { id: `${id}.rho`, data: rows.map(() => 1) });
  const vel2 = buffer(count, { id: `${id}.vel2` });
  const cellCount = buffer(cells, { id: `${id}.cellCount` });
  const cellList = buffer(cells * K, { id: `${id}.cellList` });

  const common = `
${PARTICLE_WGSL}
const W: f32 = ${f(W)};
const HT: f32 = ${f(HT)};
const H: f32 = ${f(H)};
const H2: f32 = ${f(H * H)};
const NX: i32 = ${NX};
const NY: i32 = ${NY};
const K: u32 = ${K}u;
const CELL: f32 = ${f(CELL)};
const MARGIN: f32 = 0.5;
const GRAV: f32 = ${f(G)};
const RHO0: f32 = ${f(rest)};
const POLY6: f32 = ${f(poly6)};
const SPIKY: f32 = ${f(-30 / (Math.PI * Math.pow(H, 5)))};
const VMAX: f32 = ${f(vmax)};
const VISC: f32 = ${f(visc)};
const EPS: f32 = 0.6;
const OMEGA: f32 = 0.9;
fn cell_of(p: vec2f) -> vec2i {
    return clamp(vec2i(floor(p / CELL)), vec2i(0), vec2i(NX - 1, NY - 1));
}
// Each particle keeps its own small stand-off from the walls (0.5 to 0.8 spacings). With one shared value
// a thin film of particles at a wall lines up in a perfectly straight column that pressure can never
// push sideways, and it stays standing in mid-air.
fn in_tank(p: vec2f, i: u32) -> vec2f {
    let m = MARGIN + 0.3 * rand(i, 7u);
    return clamp(p, vec2f(m), vec2f(W - m, HT - m));
}
`;

  const predict = wgsl`${common}
var<storage, read_write> state: array<Particle>;
var<storage, read_write> pred: array<vec2f>;
fn step(i: u32) {
    let p = state[i];
    let v = p.vel + vec2f(0.0, GRAV) * sw.dt;
    pred[i] = in_tank(p.pos + v * sw.dt, i);
}`;

  const gridClear = wgsl`${common}
var<storage, read_write> cellCount: array<atomic<u32>>;
fn step(c: u32) { atomicStore(&cellCount[c], 0u); }`;

  const gridInsert = wgsl`${common}
var<storage, read_write> pred: array<vec2f>;
var<storage, read_write> cellCount: array<atomic<u32>>;
var<storage, read_write> cellList: array<u32>;
fn step(i: u32) {
    let c = cell_of(pred[i]);
    let id = u32(c.y * NX + c.x);
    let k = atomicAdd(&cellCount[id], 1u);
    if (k < K) { cellList[id * K + k] = i; }
}`;

  // Slots are claimed in a random order; sorting each cell's list by particle index makes it the same every run.
  const gridSort = wgsl`${common}
var<storage, read_write> cellCount: array<u32>;
var<storage, read_write> cellList: array<u32>;
fn step(c: u32) {
    let n = min(cellCount[c], K);
    let base = c * K;
    for (var a = 1u; a < n; a++) {
        let v = cellList[base + a];
        var b = a;
        loop {
            if (b == 0u) { break; }
            let u = cellList[base + b - 1u];
            if (u <= v) { break; }
            cellList[base + b] = u;
            b -= 1u;
        }
        cellList[base + b] = v;
    }
}`;

  const solveLambda = wgsl`${common}
var<storage, read_write> src: array<vec2f>;
var<storage, read_write> lambda: array<f32>;
var<storage, read_write> rho: array<f32>;
var<storage, read_write> cellCount: array<u32>;
var<storage, read_write> cellList: array<u32>;
fn step(i: u32) {
    let pi = src[i];
    let c = cell_of(pi);
    var dens = POLY6 * H2 * H2 * H2;
    var gsum = vec2f(0.0);
    var g2 = 0.0;
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let cx = c.x + dx;
            let cy = c.y + dy;
            if (cx < 0 || cy < 0 || cx >= NX || cy >= NY) { continue; }
            let cid = u32(cy * NX + cx);
            let n = min(cellCount[cid], K);
            for (var k = 0u; k < n; k++) {
                let j = cellList[cid * K + k];
                if (j == i) { continue; }
                let d = pi - src[j];
                let r2 = dot(d, d);
                if (r2 < H2) {
                    let w = H2 - r2;
                    dens += POLY6 * w * w * w;
                    let r = sqrt(max(r2, 1e-8));
                    let g = SPIKY * (H - r) * (H - r) / r / RHO0 * d;
                    gsum += g;
                    g2 += dot(g, g);
                }
            }
        }
    }
    let C = dens / RHO0 - 1.0;
    rho[i] = dens / RHO0;
    lambda[i] = select(0.0, -C / (g2 + dot(gsum, gsum) + EPS), C > 0.0);
}`;

  const solveDelta = wgsl`${common}
var<storage, read_write> src: array<vec2f>;
var<storage, read_write> dst: array<vec2f>;
var<storage, read_write> lambda: array<f32>;
var<storage, read_write> cellCount: array<u32>;
var<storage, read_write> cellList: array<u32>;
fn step(i: u32) {
    let pi = src[i];
    let li = lambda[i];
    let c = cell_of(pi);
    var dp = vec2f(0.0);
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let cx = c.x + dx;
            let cy = c.y + dy;
            if (cx < 0 || cy < 0 || cx >= NX || cy >= NY) { continue; }
            let cid = u32(cy * NX + cx);
            let n = min(cellCount[cid], K);
            for (var k = 0u; k < n; k++) {
                let j = cellList[cid * K + k];
                if (j == i) { continue; }
                let d = pi - src[j];
                let r2 = dot(d, d);
                if (r2 < H2) {
                    let r = sqrt(max(r2, 1e-8));
                    dp += (li + lambda[j]) * SPIKY * (H - r) * (H - r) / r / RHO0 * d;
                }
            }
        }
    }
    let m = length(dp);
    if (m > 0.5) { dp = dp * (0.5 / m); }
    dst[i] = in_tank(pi + dp * OMEGA, i);
}`;

  const velocity = wgsl`${common}
var<storage, read_write> state: array<Particle>;
var<storage, read_write> pred: array<vec2f>;
var<storage, read_write> vel2: array<vec2f>;
fn step(i: u32) {
    var v = (pred[i] - state[i].pos) / sw.dt;
    let s = length(v);
    if (s > VMAX) { v = v * (VMAX / s); }
    vel2[i] = v;
}`;

  const finish = wgsl`${common}
struct Params { damp: f32 }
var<storage, read_write> state: array<Particle>;
var<storage, read_write> pred: array<vec2f>;
var<storage, read_write> vel2: array<vec2f>;
var<storage, read_write> cellCount: array<u32>;
var<storage, read_write> cellList: array<u32>;
fn step(i: u32, t: f32, p: Params) {
    let pi = pred[i];
    let vi = vel2[i];
    let c = cell_of(pi);
    var dv = vec2f(0.0);
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let cx = c.x + dx;
            let cy = c.y + dy;
            if (cx < 0 || cy < 0 || cx >= NX || cy >= NY) { continue; }
            let cid = u32(cy * NX + cx);
            let n = min(cellCount[cid], K);
            for (var k = 0u; k < n; k++) {
                let j = cellList[cid * K + k];
                if (j == i) { continue; }
                let d = pi - pred[j];
                let r2 = dot(d, d);
                if (r2 < H2) {
                    let w = H2 - r2;
                    dv += (vel2[j] - vi) * (POLY6 * w * w * w);
                }
            }
        }
    }
    state[i] = Particle(pi, (vi + VISC * dv) * max(1.0 - p.damp * sw.dt, 0.0));
}`;

  simulate({ substeps }, () => {
    compute(predict, { id: `${id}.predict`, bind: { state, pred: predA } });
    compute(gridClear, { id: `${id}.gridClear`, bind: { cellCount }, count: cells });
    compute(gridInsert, { id: `${id}.gridInsert`, bind: { pred: predA, cellCount, cellList }, count });
    compute(gridSort, { id: `${id}.gridSort`, bind: { cellCount, cellList }, count: cells });
    repeat(iterations / 2, () => {
      compute(solveLambda, { bind: { src: predA, lambda, rho, cellCount, cellList }, count });
      compute(solveDelta, { bind: { src: predA, dst: predB, lambda, cellCount, cellList }, count });
      compute(solveLambda, { bind: { src: predB, lambda, rho, cellCount, cellList }, count });
      compute(solveDelta, { bind: { src: predB, dst: predA, lambda, cellCount, cellList }, count });
    });
    compute(velocity, { id: `${id}.velocity`, bind: { state, pred: predA, vel2 }, count });
    compute(finish, { id: `${id}.finish`, bind: { state, pred: predA, vel2, cellCount, cellList }, count, params: { damp: damping } });
  });

  return { count, tank: { width: W, height: HT }, gravity: G, radius: H, state, rho, particleWgsl: PARTICLE_WGSL, restDensity: rest };
}

export interface LiquidOptions {
  /** Where the tank's top-left corner sits in the video, in pixels. */
  at: [number, number];
  /** Pixels per particle spacing. */
  scale: number;
  /** Blob radius in spacings (how far each particle's glow reaches). Default 2.3. */
  blobRadius?: number;
  /** Speed (spacings/s) at which foam starts to appear. Default 90. */
  foamSpeed?: number;
  /** Colors as hex strings. */
  shallow?: string;
  deep?: string;
  foam?: string;
  id?: string;
}

function hexLinear(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return [c[0], c[1], c[2]];
}

/**
 * Draw the fluid as one continuous body of water: every particle adds a soft blob to a field, the field
 * is thresholded into a surface with an anti-aliased edge, lit from its gradient (diffuse, specular,
 * a fresnel sky rim), tinted deeper where the body is thick, and whitened into foam where particles move
 * fast near the surface or are thin spray. Returns a transparent, premultiplied picture
 * (video size) to composite with `over`.
 */
export function liquid(sim: Fluid, options: LiquidOptions): Tex {
  const id = options.id ?? "liquid";
  const S = options.scale;
  const R = (options.blobRadius ?? 2.3) * S;
  const vref = options.foamSpeed ?? 90;
  const shallow = hexLinear(options.shallow ?? "#35b6ea");
  const deep = hexLinear(options.deep ?? "#0b4a8f");
  const foam = hexLinear(options.foam ?? "#eef9ff");
  const interior = Math.PI * Math.pow(options.blobRadius ?? 2.3, 2) / 3;
  const v3 = (c: number[]) => `vec3f(${f(c[0])}, ${f(c[1])}, ${f(c[2])})`;

  const field = draw(wgsl`${sim.particleWgsl}
var<storage, read_write> state: array<Particle>;
var<storage, read_write> rho: array<f32>;
struct V { @builtin(position) position: vec4f, @location(0) q: vec2f, @location(1) att: vec2f }
fn vertex(instance: u32, vertex: u32) -> V {
    let c = quad_corner(vertex);
    let p = state[instance];
    let px = vec2f(${f(options.at[0])}, ${f(options.at[1])}) + p.pos * ${f(S)};
    let sp = length(p.vel) / ${f(vref)};
    let air = clamp((0.85 - rho[instance]) * 3.0, 0.0, 1.0);
    return V(px_to_clip(px + c * ${f(R)}), c, vec2f(sp, air));
}
fn fragment(v: V) -> vec4f {
    let q2 = dot(v.q, v.q);
    let w = select((1.0 - q2) * (1.0 - q2), 0.0, q2 >= 1.0);
    return vec4f(w, w * v.att.x, w * v.att.y, 0.0);
}`, { id: `${id}.field`, bind: { state: sim.state, rho: sim.rho }, blend: "add", clear: [0, 0, 0, 1] });

  const smooth = blur(field, { radius: 0.9 * S, scale: 1, id: `${id}.smooth` });
  const thick = blur(field, { radius: 7 * S, scale: 0.25, id: `${id}.thick` });

  const TH = 0.9;
  return image(wgsl`
var fld: texture_2d<f32>;
var thick: texture_2d<f32>;
const TH: f32 = ${f(TH)};
const FS: f32 = ${f(interior * 0.55)};
const FIN: f32 = ${f(interior)};
fn hf(uv: vec2f) -> f32 { return min(sample(fld, uv).r, FS); }
fn image(uv: vec2f, t: f32) -> vec4f {
    let c = sample(fld, uv).rgb;
    let f = c.r;
    if (f < TH * 0.25) { return vec4f(0.0); }
    let e = vec2f(2.0) / sw.resolution;
    let gx = (hf(uv + vec2f(e.x, 0.0)) - hf(uv - vec2f(e.x, 0.0))) / 4.0;
    let gy = (hf(uv + vec2f(0.0, e.y)) - hf(uv - vec2f(0.0, e.y))) / 4.0;
    // coverage: distance (pixels) of this pixel from the f == TH contour, using the field's own slope
    let ex = (sample(fld, uv + vec2f(e.x, 0.0)).r - sample(fld, uv - vec2f(e.x, 0.0)).r) / 4.0;
    let ey = (sample(fld, uv + vec2f(0.0, e.y)).r - sample(fld, uv - vec2f(0.0, e.y)).r) / 4.0;
    let slope = max(length(vec2f(ex, ey)), 1e-3);
    let cov = clamp((f - TH) / slope + 0.5, 0.0, 1.0);
    if (cov <= 0.0) { return vec4f(0.0); }
    let n = normalize(vec3f(-gx * 5.0, -gy * 5.0, 1.0));
    let L = normalize(vec3f(-0.45, -0.65, 0.62));
    let Hv = normalize(L + vec3f(0.0, 0.0, 1.0));
    let thickness = clamp(sample(thick, uv).r / (FIN * 0.8), 0.0, 1.0);
    var col = mix(${v3(shallow)}, ${v3(deep)}, smoothstep(0.15, 0.95, thickness));
    col *= (0.62 + 0.55 * max(dot(n, L), 0.0)) * (1.25 - 0.55 * uv.y);
    let fres = pow(1.0 - n.z, 2.0);
    col += fres * vec3f(0.45, 0.62, 0.9) * 1.1;
    col += pow(max(dot(n, Hv), 0.0), 70.0) * vec3f(1.0, 1.0, 1.0) * 0.9;
    // foam: fast water near the surface, and thin spray
    let sp = c.g / max(c.r, 1e-3);
    let air = c.b / max(c.r, 1e-3);
    let band = 1.0 - smoothstep(TH * 1.5, FIN * 0.7, f);
    var fm = smoothstep(0.45, 1.1, sp) * (0.25 + 0.75 * band);
    fm = max(fm, air * 0.9);
    let nz = fbm2(uv * sw.resolution * 0.09 + vec2f(t * 0.4, 0.0), 3);
    fm = smoothstep(0.25, 0.7, fm * (0.55 + 0.9 * nz));
    col = mix(col, ${v3(foam)}, fm * 0.9);
    return vec4f(col * cov, cov);
}`, { id, bind: { fld: smooth, thick } });
}
