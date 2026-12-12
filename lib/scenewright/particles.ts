/**
 * Deterministic author-time particle dynamics. Outputs are editable scene
 * operations with sampled transforms, a deforming mesh or a free-surface sequence.
 */
import { sampled } from "scenewright";
import type { Operation, V3 } from "scenewright/scene";

type Source = V3 | ((seconds: number, index: number) => V3);
export interface Emitter {
  count: number;
  /** Center or trajectory in world meters. */
  position: Source;
  velocity?: Source;
  /** Uniform spawn box, uniform solid sphere or centered regular lattice. */
  shape?: { kind: "box"; size: V3 } | { kind: "sphere"; radius: number } | { kind: "grid"; cells: V3; spacing: number };
  /** Random displacement in meters and velocity perturbation in m/s, each per axis. */
  jitter?: number;
  spread?: number;
  /** Seconds. A zero interval creates an instantaneous burst. */
  start?: number;
  interval?: number;
  lifetime?: number;
}
export interface Contact {
  /** Fraction of the incoming normal speed returned on rebound, 0–1. */
  bounce?: number;
  friction?: number;
}
export type Collider =
  & Contact
  & { velocity?: V3 }
  & (
    | { kind: "plane"; point: V3; normal: V3 }
    | { kind: "sphere"; center: V3; radius: number }
    | { kind: "box" | "container"; center: V3; size: V3 }
  );
export interface Fluid {
  /** In kg/m³. Defaults to 1000. */
  restDensity?: number;
  /** In kg. Default particle volume is the cube of the diameter. */
  mass?: number;
  /** Poly6 kernel support in meters. Defaults to 4 times particle radius. */
  support?: number;
  /** XSPH mixing rate in inverse seconds. */
  viscosity?: number;
  /** Dimensionless regularizer in the pressure multiplier. */
  relaxation?: number;
}
export interface ParticleOptions {
  duration: number;
  rate?: number;
  substeps?: number;
  iterations?: number;
  seed?: number;
  radius: number;
  emitters: Emitter[];
  gravity?: V3;
  wind?: V3 | ((seconds: number, position: V3, index: number) => V3);
  drag?: number;
  /** Additional world acceleration, in m/s². */
  acceleration?: (seconds: number, position: V3, velocity: V3, index: number) => V3;
  colliders?: Collider[];
  /** Defaults to inelastic particle contacts. Disable to allow overlap. */
  contact?: false | Contact;
  /** Optional unilateral density solve for incompressible particles. */
  fluid?: Fluid;
  /** Per-particle safety limit. The solve fails rather than dropping pairs. */
  neighborLimit?: number;
}
export interface ParticleStats {
  steps: number;
  particleCount: number;
  maxActive: number;
  maxSpeed: number;
  peakNeighbors: number;
  candidateTests: number;
  /** Accepted unordered pairs, summed over all grid builds. */
  neighborPairs: number;
  gridBuilds: number;
  boundaryCorrections: number;
  pairCorrections: number;
  /** Dimensionless positive part of density/restDensity - 1. */
  peakCompression: number;
  endCompression: number;
  /** Original volume per particle in m³ for the surface reconstruction. */
  volume: number;
}
export interface ParticleTrack {
  readonly radius: number;
  readonly count: number;
  readonly duration: number;
  readonly rate: number;
  readonly frames: number;
  /** Packed xyz in frame-major order, then particle index. */
  readonly positions: Float32Array;
  readonly starts: Float64Array;
  readonly ends: Float64Array;
  readonly stats: ParticleStats;
  /** Linearly interpolated center in world meters. */
  at(index: number, seconds: number): V3;
  active(index: number, seconds: number): boolean;
}

function insist(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error("particles: " + message);
}
function real(name: string, x: number, lo: number, hi: number): number {
  insist(Number.isFinite(x) && x >= lo && x <= hi, name + " must be finite in [" + lo + ", " + hi + "]");
  return x;
}
function integer(name: string, x: number, lo: number, hi: number): number {
  insist(Number.isInteger(x), name + " must be an integer");
  return real(name, x, lo, hi);
}
function vector(name: string, p: V3, minimum = -1e6): V3 {
  insist(
    Array.isArray(p) && p.length === 3 && p.every((x) => Number.isFinite(x) && x >= minimum && x <= 1e6),
    name + " needs three finite components in range",
  );
  return p;
}
function at(v: Float64Array, k: number): V3 {
  return [v[k], v[k + 1], v[k + 2]];
}
function norm(p: V3): number {
  return Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]);
}
const ZERO: V3 = [0, 0, 0];
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    // SplitMix32, with the result in [0,1). All arithmetic is specified by JS.
    state = (state + 0x9e3779b9) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
    x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
    return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
  };
}

function spawn(
  emitters: Emitter[],
  seed: number,
  rate: number,
  duration: number,
  x: Float64Array,
  v: Float64Array,
  starts: Float64Array,
  ends: Float64Array,
): void {
  const rand = random(seed);
  let id = 0;
  for (const e of emitters) {
    const start = real("emitter.start", e.start ?? 0, 0, duration);
    const interval = real("emitter.interval", e.interval ?? 0, 0, 3600);
    const life = e.lifetime === undefined ? duration + 1 : real("emitter.lifetime", e.lifetime, 1 / rate, 3600);
    const jitter = real("emitter.jitter", e.jitter ?? 0, 0, 1e4);
    const spread = real("emitter.spread", e.spread ?? 0, 0, 1e4);
    const shape = e.shape;
    if (shape?.kind === "box") vector("emitter box size", shape.size, 0);
    else if (shape?.kind === "sphere") real("emitter sphere radius", shape.radius, 0, 1e4);
    else if (shape?.kind === "grid") {
      vector("emitter grid cells", shape.cells, 1);
      for (const n of shape.cells) integer("grid cells", n, 1, 32_768);
      insist(shape.cells[0] * shape.cells[1] * shape.cells[2] === e.count, "grid cells must multiply to count");
      real("grid spacing", shape.spacing, 1e-7, 1e4);
    } else insist(!shape, "unknown emitter shape");
    for (let i = 0; i < e.count; i++, id++) {
      const time = Math.ceil((start + interval * i) * rate - 1e-9) / rate;
      insist(time <= duration + 1e-9, "an emitter starts after the duration once aligned to the output clock");
      starts[id] = time;
      ends[id] = time + life;
      const pos = vector("emitter position", typeof e.position === "function" ? e.position(time, i) : e.position);
      const vel = vector(
        "emitter velocity",
        typeof e.velocity === "function" ? e.velocity(time, i) : e.velocity ?? ZERO,
      );
      const offset: V3 = [0, 0, 0];
      if (shape?.kind === "grid") {
        let k = i;
        for (let d = 0; d < 3; d++) {
          offset[d] = ((k % shape.cells[d]) - (shape.cells[d] - 1) * 0.5) * shape.spacing;
          k = Math.floor(k / shape.cells[d]);
        }
      } else if (shape?.kind === "sphere") {
        const z = 2 * rand() - 1,
          phi = 2 * Math.PI * rand(),
          r = shape.radius * Math.cbrt(rand()),
          xy = r * Math.sqrt(1 - z * z);
        offset[0] = xy * Math.cos(phi);
        offset[1] = xy * Math.sin(phi);
        offset[2] = r * z;
      } else if (shape?.kind === "box") {
        for (let d = 0; d < 3; d++) offset[d] = (rand() - 0.5) * shape.size[d];
      }
      for (let d = 0; d < 3; d++) {
        x[3 * id + d] = pos[d] + offset[d] + (2 * rand() - 1) * jitter;
        v[3 * id + d] = vel[d] + (2 * rand() - 1) * spread;
      }
    }
  }
}

/** Collect each unordered pair once. The hash table stores one linked list per
 * exact cell. Only its 13 forward neighbors and its own list need to be tested,
 * even when many particles share a cell. Full integer keys resolve collisions. */
class Pairs {
  readonly a: Uint32Array;
  readonly b: Uint32Array;
  readonly degree: Uint16Array;
  readonly cell: Int32Array;
  readonly next: Int32Array;
  readonly heads: Int32Array;
  readonly occupied: Uint32Array;
  count = 0;
  readonly limit: number;
  readonly size: number;
  constructor(n: number, limit: number, size: number) {
    this.limit = limit;
    this.size = size;
    const pairs = Math.floor(n * limit / 2);
    this.a = new Uint32Array(pairs);
    this.b = new Uint32Array(pairs);
    this.cell = new Int32Array(n * 3);
    this.next = new Int32Array(n);
    this.degree = new Uint16Array(n);
    this.heads = new Int32Array(2 ** Math.ceil(Math.log2(n * 2)));
    this.occupied = new Uint32Array(n);
  }
  build(x: Float64Array, active: number[], stats: ParticleStats): void {
    const { heads, occupied, degree, next, cell: c, size: s, limit, a, b } = this;
    heads.fill(-1);
    degree.fill(0);
    stats.gridBuilds++;
    const s2 = s * s, mask = heads.length - 1;
    let cells = 0, count = 0, candidates = stats.candidateTests, peak = stats.peakNeighbors;
    const locate = (u: number, v: number, w: number) => {
      const mix = Math.imul(u, 73856093) ^ Math.imul(v, 19349663) ^ Math.imul(w, 83492791);
      const key = Math.imul(mix ^ (mix >>> 16), 0x21f0aaad);
      let slot = (key ^ (key >>> 15)) & mask;
      while (heads[slot] >= 0) {
        const q = heads[slot] * 3;
        if (c[q] === u && c[q + 1] === v && c[q + 2] === w) break;
        slot = (slot + 1) & mask;
      }
      return slot;
    };
    for (const i of active) {
      const p = i * 3, ix = Math.floor(x[p] / s), iy = Math.floor(x[p + 1] / s), iz = Math.floor(x[p + 2] / s);
      if (!(Math.max(Math.abs(ix), Math.abs(iy), Math.abs(iz)) < 2e9)) {
        throw new Error("particles: invalid position or spatial hash coordinate overflow");
      }
      c[p] = ix;
      c[p + 1] = iy;
      c[p + 2] = iz;
      const slot = locate(ix, iy, iz);
      if (heads[slot] < 0) occupied[cells++] = slot;
      next[i] = heads[slot];
      heads[slot] = i;
    }
    for (let k = 0; k < cells; k++) {
      const head = heads[occupied[k]], h = 3 * head, ix = c[h], iy = c[h + 1], iz = c[h + 2];
      // Linear indices 13…26 in a 3×3×3 stencil start at the center.
      for (let t = 13; t < 27; t++) {
        const u = t % 3 - 1, v = (t / 3 | 0) % 3 - 1, w = (t / 9 | 0) - 1;
        const neighbor = t === 13 ? head : heads[locate(ix + u, iy + v, iz + w)];
        if (neighbor < 0) continue;
        const bx = (ix + (u > 0 ? 1 : 0)) * s, by = (iy + (v > 0 ? 1 : 0)) * s, bz = (iz + w) * s;
        for (let i = head; i >= 0; i = next[i]) {
          const p = 3 * i, px = x[p], py = x[p + 1], pz = x[p + 2];
          // A neighbor cell's nearest edge or corner can exclude this
          // particle without visiting its entire list. Leave room for ulps.
          if (t !== 13 && (u * u + v * v + w) > 1) {
            const dx = u ? px - bx : 0, dy = v ? py - by : 0, dz = w ? pz - bz : 0;
            if (dx * dx + dy * dy + dz * dz > s2 * 1.000002) continue;
          }
          for (let j = t === 13 ? next[i] : neighbor; j >= 0; j = next[j]) {
            if (++candidates > 160_000_000) {
              throw new Error("particles: exceeded 160 million neighbor tests. Reduce duration, count, iterations or support");
            }
            const q = 3 * j;
            const dx = px - x[q], dy = py - x[q + 1], dz = pz - x[q + 2];
            if (dx * dx + dy * dy + dz * dz > s2) continue;
            if (++degree[i] > limit || ++degree[j] > limit) {
              throw new Error(
                "particles: neighborLimit exceeded. Spread the emitter, reduce support or explicitly raise neighborLimit",
              );
            }
            if (degree[i] > peak) peak = degree[i];
            if (degree[j] > peak) peak = degree[j];
            a[count] = p;
            b[count++] = q;
          }
        }
      }
    }
    this.count = count;
    stats.candidateTests = candidates;
    stats.neighborPairs += count;
    stats.peakNeighbors = peak;
  }
}

/** Evaluate unilateral PBF density constraints with the 3D Poly6 kernel.
 * Multipliers and pair contributions are computed in separate Jacobi passes.
 * Only equal particle masses are supported. */
class Density {
  readonly rho: Float64Array;
  readonly grad: Float64Array;
  readonly diagonal: Float64Array;
  readonly lambda: Float64Array;
  readonly support: number;
  readonly kernel: number;
  readonly viscosity: number;
  readonly regularizer: number;
  readonly volume: number;
  constructor(n: number, r: number, f: Fluid) {
    this.rho = new Float64Array(n);
    this.grad = new Float64Array(n * 3);
    this.diagonal = new Float64Array(n);
    this.lambda = new Float64Array(n);
    const density = real("restDensity", f.restDensity ?? 1000, 1e-8, 1e9);
    this.volume = real("mass", f.mass ?? density * (2 * r) ** 3, 1e-22, 1e18) / density;
    this.support = real("support", f.support ?? 4 * r, 2 * r, 32 * r);
    this.kernel = 315 * this.volume / (64 * Math.PI * this.support ** 3);
    insist(this.kernel < 1, "mass divided by restDensity is too large for this support radius");
    this.regularizer = real("relaxation", f.relaxation ?? 0.005, 1e-8, 1e4) / (this.support ** 2);
    this.viscosity = real("viscosity", f.viscosity ?? 2, 0, 1e5);
  }
  project(
    x: Float64Array,
    pairs: Pairs,
    active: number[],
    delta: Float64Array,
    stats: ParticleStats,
    solve: boolean,
  ): void {
    const h2 = this.support ** 2, kernel = this.kernel, coeff = -6 * kernel / h2;
    this.rho.fill(kernel);
    this.grad.fill(0);
    this.diagonal.fill(this.regularizer);
    for (let k = 0; k < pairs.count; k++) {
      const p = pairs.a[k], q = pairs.b[k], i = p / 3, j = q / 3;
      const dx = x[p] - x[q], dy = x[p + 1] - x[q + 1], dz = x[p + 2] - x[q + 2];
      const r2 = dx * dx + dy * dy + dz * dz, f = 1 - r2 / h2;
      if (f <= 0) continue;
      const w = kernel * f * f * f;
      this.rho[i] += w;
      this.rho[j] += w;
      if (!solve) continue;
      const g = coeff * f * f;
      this.diagonal[i] += r2 * g * g;
      this.diagonal[j] += r2 * g * g;
      this.grad[p] += dx * g;
      this.grad[p + 1] += dy * g;
      this.grad[p + 2] += dz * g;
      this.grad[q] -= dx * g;
      this.grad[q + 1] -= dy * g;
      this.grad[q + 2] -= dz * g;
    }
    let max = 0;
    for (const i of active) {
      const c = Math.max(0, this.rho[i] - 1);
      max = Math.max(max, c);
      if (solve) {
        const p = i * 3;
        const gx = this.grad[p], gy = this.grad[p + 1], gz = this.grad[p + 2];
        this.lambda[i] = -c / (gx * gx + gy * gy + gz * gz + this.diagonal[i]);
      }
    }
    stats.peakCompression = Math.max(stats.peakCompression, max);
    stats.endCompression = max;
    if (!solve || !max) return;
    for (let k = 0; k < pairs.count; k++) {
      const p = pairs.a[k], q = pairs.b[k];
      const dx = x[p] - x[q], dy = x[p + 1] - x[q + 1], dz = x[p + 2] - x[q + 2];
      const f = 1 - (dx * dx + dy * dy + dz * dz) / h2;
      if (f <= 0) continue;
      const a = coeff * f * f * (this.lambda[p / 3] + this.lambda[q / 3]);
      delta[p] += dx * a;
      delta[p + 1] += dy * a;
      delta[p + 2] += dz * a;
      delta[q] -= dx * a;
      delta[q + 1] -= dy * a;
      delta[q + 2] -= dz * a;
    }
    // Limit the entire simultaneous correction, preserving pair symmetry.
    let largest = 0;
    for (const i of active) {
      const p = 3 * i;
      largest = Math.max(largest, delta[p] ** 2 + delta[p + 1] ** 2 + delta[p + 2] ** 2);
    }
    const gain = Math.min(1, 0.1 * this.support / Math.sqrt(largest || 1e-30));
    for (const i of active) for (let p = i * 3; p < i * 3 + 3; p++) x[p] += gain * delta[p];
  }
  diffuse(x: Float64Array, v: Float64Array, pairs: Pairs, delta: Float64Array, step: number): void {
    if (this.viscosity === 0) return;
    delta.fill(0);
    const gain = 1 - Math.exp(-this.viscosity * step), h2 = this.support ** 2;
    for (let k = 0; k < pairs.count; k++) {
      const p = pairs.a[k], q = pairs.b[k];
      const f = 1 - ((x[p] - x[q]) ** 2 + (x[p + 1] - x[q + 1]) ** 2 + (x[p + 2] - x[q + 2]) ** 2) / h2;
      if (f <= 0) continue;
      // The same weight in both directions conserves linear momentum.
      const w = gain * this.kernel * f * f * f / Math.max(this.rho[p / 3], this.rho[q / 3]);
      for (let d = 0; d < 3; d++) {
        const change = (v[q + d] - v[p + d]) * w;
        delta[p + d] += change;
        delta[q + d] -= change;
      }
    }
    for (let p = 0; p < v.length; p++) v[p] += delta[p];
  }
}

interface Response {
  bounce: number;
  friction: number;
}
function response(c: Contact): Response {
  return { bounce: real("bounce", c.bounce ?? 0, 0, 1), friction: real("friction", c.friction ?? 0.15, 0, 2) };
}

/** Normal impulse with capped Coulomb tangential response. A negative q
 * indicates a boundary of infinite mass traveling at wall velocity. */
function respond(
  v: Float64Array,
  before: Float64Array,
  p: number,
  q: number,
  wall: V3,
  nx: number,
  ny: number,
  nz: number,
  c: Response,
): void {
  const inbound = (before[p] - (q < 0 ? wall[0] : before[q])) * nx +
    (before[p + 1] - (q < 0 ? wall[1] : before[q + 1])) * ny + (before[p + 2] - (q < 0 ? wall[2] : before[q + 2])) * nz;
  const a = v[p] - (q < 0 ? wall[0] : v[q]),
    b = v[p + 1] - (q < 0 ? wall[1] : v[q + 1]),
    d = v[p + 2] - (q < 0 ? wall[2] : v[q + 2]);
  const normal = a * nx + b * ny + d * nz;
  const impulse = Math.max(0, -Math.min(0, inbound) * c.bounce - normal);
  const tx = a - nx * normal, ty = b - ny * normal, tz = d - nz * normal;
  const drag = Math.min(
    1,
    c.friction * Math.max(impulse, normal + impulse - inbound) /
      Math.max(1e-12, Math.sqrt(tx * tx + ty * ty + tz * tz)),
  );
  const share = q < 0 ? 1 : 0.5;
  const dx = (nx * impulse - tx * drag) * share,
    dy = (ny * impulse - ty * drag) * share,
    dz = (nz * impulse - tz * drag) * share;
  v[p] += dx;
  v[p + 1] += dy;
  v[p + 2] += dz;
  if (q >= 0) {
    v[q] -= dx;
    v[q + 1] -= dy;
    v[q + 2] -= dz;
  }
}

function separate(
  x: Float64Array,
  pairs: Pairs,
  diameter: number,
  stats: ParticleStats,
  resp?: Response,
  v?: Float64Array,
  before?: Float64Array,
): void {
  for (let k = 0; k < pairs.count; k++) {
    const p = pairs.a[k], q = pairs.b[k];
    const dx = x[p] - x[q],
      dy = x[p + 1] - x[q + 1],
      dz = x[p + 2] - x[q + 2],
      distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (distance > diameter * (1 + 1e-6)) continue;
    let nx = 1, ny = 0, nz = 0;
    if (distance > 1e-12) {
      nx = dx / distance;
      ny = dy / distance;
      nz = dz / distance;
    } else {
      const axis = ((p + q) / 3) % 3;
      nx = axis === 0 ? 1 : 0;
      ny = axis === 1 ? 1 : 0;
      nz = axis === 2 ? 1 : 0;
    }
    if (resp && v && before) {
      respond(v, before, p, q, ZERO, nx, ny, nz, resp);
    } else if (distance < diameter) {
      const d = (diameter - distance) * 0.5;
      x[p] += nx * d;
      x[p + 1] += ny * d;
      x[p + 2] += nz * d;
      x[q] -= nx * d;
      x[q + 1] -= ny * d;
      x[q + 2] -= nz * d;
      stats.pairCorrections++;
    }
  }
}

/** Project the radius-offset boundary and resolve the velocity separately.
 * Solids use the nearest surface normal, including rounded Minkowski corners. */
class Boundary {
  readonly shape: Collider;
  readonly response: Response;
  readonly normal: V3 = [0, 1, 0];
  readonly vel: V3;
  readonly base: V3;
  readonly radius: number;
  constructor(c: Collider, r: number) {
    this.shape = c;
    this.radius = r;
    this.response = response(c);
    this.vel = vector("collider velocity", c.velocity ?? ZERO);
    this.base = vector("collider origin", c.kind === "plane" ? c.point : c.center);
    if (c.kind === "plane") {
      const l = norm(vector("plane normal", c.normal));
      insist(l > 1e-12, "a plane normal cannot be zero");
      this.normal = [c.normal[0] / l, c.normal[1] / l, c.normal[2] / l];
    } else if (c.kind === "sphere") real("collider radius", c.radius, 1e-7, 1e6);
    else {
      insist(c.kind === "container" || c.kind === "box", "unknown collider kind");
      vector("collider size", c.size, 1e-7);
      if (c.kind === "container") {
        insist(c.size.every((a) => a > 2 * r), "container is smaller than the particle diameter");
      }
    }
  }
  visit(
    t: number,
    x: Float64Array,
    active: number[],
    stats: ParticleStats,
    v?: Float64Array,
    before?: Float64Array,
  ): void {
    const r = this.radius, c = this.shape;
    const a = this.base[0] + this.vel[0] * t, b = this.base[1] + this.vel[1] * t, d = this.base[2] + this.vel[2] * t;
    const touch = (p: number, nx: number, ny: number, nz: number, depth: number) => {
      if (v && before) {
        if (depth >= -r * 1e-5) respond(v, before, p, -1, this.vel, nx, ny, nz, this.response);
      } else if (depth > 0) {
        x[p] += nx * depth;
        x[p + 1] += ny * depth;
        x[p + 2] += nz * depth;
        stats.boundaryCorrections++;
      }
    };
    for (const i of active) {
      const p = 3 * i;
      const u = x[p] - a, w = x[p + 1] - b, z = x[p + 2] - d;
      if (c.kind === "plane") {
        const n = this.normal;
        touch(p, n[0], n[1], n[2], r - u * n[0] - w * n[1] - z * n[2]);
      } else if (c.kind === "sphere") {
        const length = Math.sqrt(u * u + w * w + z * z);
        if (length > 1e-12) touch(p, u / length, w / length, z / length, c.radius + r - length);
        else touch(p, 0, 1, 0, c.radius + r);
      } else {
        const hx = c.size[0] / 2, hy = c.size[1] / 2, hz = c.size[2] / 2;
        if (c.kind === "container") {
          touch(p, u > 0 ? -1 : 1, 0, 0, Math.abs(u) + r - hx);
          touch(p, 0, w > 0 ? -1 : 1, 0, Math.abs(w) + r - hy);
          touch(p, 0, 0, z > 0 ? -1 : 1, Math.abs(z) + r - hz);
        } else {
          const dx = Math.abs(u) - hx, dy = Math.abs(w) - hy, dz = Math.abs(z) - hz;
          const sx = u >= 0 ? 1 : -1, sy = w >= 0 ? 1 : -1, sz = z >= 0 ? 1 : -1;
          if (Math.max(dx, dy, dz) <= 0) {
            if (dx >= dy && dx >= dz) touch(p, sx, 0, 0, r - dx);
            else if (dy >= dz) touch(p, 0, sy, 0, r - dy);
            else touch(p, 0, 0, sz, r - dz);
          } else {
            const px = Math.max(0, dx) * sx, py = Math.max(0, dy) * sy, pz = Math.max(0, dz) * sz;
            const l = Math.sqrt(px * px + py * py + pz * pz);
            touch(p, px / l, py / l, pz / l, r - l);
          }
        }
      }
    }
  }
}

/** Simulate a finite batch once and reuse it to author multiple scene parts. */
export function simulateParticles(options: ParticleOptions): ParticleTrack {
  const duration = real("duration", options.duration, 1e-5, 600);
  const rate = real("rate", options.rate ?? 30, 1, 240);
  const radius = real("radius", options.radius, 1e-6, 1e4);
  const substeps = integer("substeps", options.substeps ?? Math.ceil(120 / rate), 1, 64);
  const iterations = integer("iterations", options.iterations ?? (options.fluid ? 3 : 2), 1, 16);
  const limit = integer("neighborLimit", options.neighborLimit ?? 64, 1, 128);
  const seed = integer("seed", options.seed ?? 1, 0, 4294967295);
  const gravity = vector("gravity", options.gravity ?? [0, -9.81, 0]);
  const wind = options.wind ?? ZERO;
  if (typeof wind !== "function") vector("wind", wind);
  const h = 1 / (rate * substeps), drag = real("drag", options.drag ?? 0, 0, 1e5);
  const decay = Math.exp(-drag * h), integrate = drag > 1e-8 ? -Math.expm1(-drag * h) / drag : h;
  const accelPosition = drag * h > 1e-6 ? (h - integrate) / drag : h * h * 0.5;
  const frames = Math.ceil(duration * rate) + 1;
  insist(
    Array.isArray(options.emitters) && options.emitters.length > 0 && options.emitters.length <= 2048,
    "need 1–2048 emitters",
  );
  const count = options.emitters.reduce((n, e) => n + integer("emitter count", e.count, 1, 32_768), 0);
  insist(count <= 32_768, "at most 32768 particles per solve");
  insist(count * frames <= 2_000_000, "more than 2 million sampled centers. Reduce duration, rate or emitter count");
  const boundaries = options.colliders ?? [];
  insist(boundaries.length <= 32, "at most 32 analytic colliders");
  const pairResponse = options.contact === false ? undefined : response(options.contact ?? {});
  const steps = (frames - 1) * substeps;
  const passes = count * steps * (iterations + 1);
  insist(
    passes <= 9_000_000 && passes * boundaries.length <= 30_000_000,
    "step budget exceeded. Reduce particle count, substeps, duration, iterations or collider count",
  );
  const walls = boundaries.map((c) => new Boundary(c, radius));
  const fluid = options.fluid ? new Density(count, radius, options.fluid) : undefined;
  const diameter = fluid ? radius : 2 * radius;
  const pairs = (fluid || pairResponse) && count > 1
    ? new Pairs(count, limit, (fluid?.support ?? diameter) * (1 + 1e-6))
    : undefined;
  const stats: ParticleStats = {
    steps,
    particleCount: count,
    maxActive: 0,
    maxSpeed: 0,
    peakNeighbors: 0,
    candidateTests: 0,
    neighborPairs: 0,
    gridBuilds: 0,
    boundaryCorrections: 0,
    pairCorrections: 0,
    peakCompression: 0,
    endCompression: 0,
    volume: fluid?.volume ?? (4 / 3) * Math.PI * radius ** 3,
  };
  const x = new Float64Array(count * 3), v = new Float64Array(count * 3);
  const starts = new Float64Array(count), ends = new Float64Array(count);
  spawn(options.emitters, seed, rate, duration, x, v, starts, ends);
  const positions = new Float32Array(frames * count * 3);
  positions.set(x);
  const predicted = new Float64Array(count * 3),
    before = new Float64Array(count * 3),
    delta = new Float64Array(count * 3);
  const active: number[] = [];
  for (let step = 0; step < steps; step++) {
    const t = step * h;
    active.length = 0;
    for (let i = 0; i < count; i++) {
      if (starts[i] > t + 1e-9 || ends[i] <= t + 1e-9) continue;
      active.push(i);
      const p = i * 3;
      const flow = typeof wind === "function" ? vector("wind", wind(t, at(x, p), i)) : wind;
      const force = options.acceleration
        ? vector("acceleration", options.acceleration(t, at(x, p), at(v, p), i))
        : ZERO;
      for (let a = 0; a < 3; a++) {
        const k = p + a, dv = v[k] - flow[a], g = gravity[a] + force[a];
        // Exact ballistic/linear-drag integration for a constant external load.
        x[k] += flow[a] * h + dv * integrate + g * accelPosition;
        v[k] = flow[a] + dv * decay + g * integrate;
      }
    }
    stats.maxActive = Math.max(stats.maxActive, active.length);
    if (pairs || walls.length) {
      predicted.set(x);
      before.set(v);
      // A pass that moves no centers leaves the hash, pairs and densities
      // exact for velocity response. Otherwise rebuild after every projection.
      let settled = false;
      for (let it = 0; it < iterations; it++) {
        const previous = stats.pairCorrections + stats.boundaryCorrections;
        if (pairs) {
          pairs.build(x, active, stats);
          if (fluid) {
            delta.fill(0);
            fluid.project(x, pairs, active, delta, stats, true);
          }
          if (pairResponse) separate(x, pairs, diameter, stats);
        }
        for (const wall of walls) wall.visit(t + h, x, active, stats);
        if (stats.endCompression === 0 && previous === stats.pairCorrections + stats.boundaryCorrections) {
          settled = true;
          break;
        }
      }
      // Retain the collision corrections in velocity before applying restitution.
      for (const i of active) for (let p = i * 3; p < i * 3 + 3; p++) v[p] += (x[p] - predicted[p]) / h;
      if (pairs) {
        if (!settled) {
          pairs.build(x, active, stats);
          if (fluid) fluid.project(x, pairs, active, delta, stats, false);
        }
        if (fluid) {
          fluid.diffuse(x, v, pairs, delta, h);
        }
        if (pairResponse) separate(x, pairs, diameter, stats, pairResponse, v, before);
      }
      for (const wall of walls) wall.visit(t + h, x, active, stats, v, before);
    }
    for (const i of active) {
      const p = i * 3;
      const speed = Math.sqrt(v[p] ** 2 + v[p + 1] ** 2 + v[p + 2] ** 2);
      if (!(speed < 1e6 && Math.max(Math.abs(x[p]), Math.abs(x[p + 1]), Math.abs(x[p + 2])) < 1e8)) {
        throw new Error(
          "particles: unstable motion at step " + step + ". Check emitter overlap, forces, mass and substeps",
        );
      }
      stats.maxSpeed = Math.max(stats.maxSpeed, speed);
    }
    if ((step + 1) % substeps === 0) positions.set(x, ((step + 1) / substeps) * count * 3);
  }
  const check = (i: number, t: number) => {
    integer("particle index", i, 0, count - 1);
    insist(Number.isFinite(t), "time must be finite");
  };
  return {
    count,
    radius,
    rate,
    duration,
    frames,
    positions,
    starts,
    ends,
    stats,
    active(i, t) {
      check(i, t);
      return t + 1e-9 >= starts[i] && t + 1e-9 < ends[i];
    },
    at(i, t) {
      check(i, t);
      const f = Math.max(0, Math.min(frames - 1, t * rate)), k = Math.floor(f), frac = f - k;
      const p = (k * count + i) * 3, q = (Math.min(k + 1, frames - 1) * count + i) * 3;
      return [
        positions[p] * (1 - frac) + positions[q] * frac,
        positions[p + 1] * (1 - frac) + positions[q + 1] * frac,
        positions[p + 2] * (1 - frac) + positions[q + 2] * frac,
      ];
    },
  };
}

export interface ParticleLook {
  material?: unknown;
  color?: string | ((index: number) => string);
  /** Diameter multiplier for display only. */
  scale?: number;
}

/** Editable sphere per particle. Tracks are sampled binary f32 signals.
 * Particle objects never become colliders for the separate rigid solver. */
export function particleOperations(path: string, track: ParticleTrack, look: ParticleLook = {}): Operation[] {
  insist(
    track.count <= 256,
    "particleOperations accepts at most 256 spheres. Use a surface cache for larger fluid batches",
  );
  const radius = track.radius * real("display scale", look.scale ?? 1, 1e-4, 1e4);
  const operations: Operation[] = [];
  for (let i = 0; i < track.count; i++) {
    const start = track.starts[i], end = track.ends[i];
    const keys: [number, number, string?][] = [[0, start === 0 ? 1 : 0]];
    if (start > 0) keys.push([start, 1, "step"]);
    if (end <= track.duration) keys.push([end, 0, "step"]);
    operations.push({
      op: "add",
      path: path + "/particle." + (i + 1),
      shape: { kind: "sphere", radius },
      position: sampled((t) => track.at(i, t), { rate: track.rate, to: track.duration }),
      ...(keys.length > 1 ? { visible: { keys } } : {}),
      physics: { body: "none" },
      check: false,
      material: look.material,
      color: typeof look.color === "function" ? look.color(i) : look.color,
    });
  }
  return operations;
}

export interface SurfaceOptions {
  /** World [minX, bottomY, minZ] and horizontal extents in meters. */
  origin: V3;
  size: [number, number];
  /** Number of cells along X and Z. */
  cells: [number, number];
  /** Horizontal kernel support. Defaults to the fluid smoothing scale. */
  support?: number;
  /** Thin layer at the bottom of empty columns, for a closed mesh. */
  film?: number;
  material?: unknown;
}

/** Volume-conserving 2.5D surface. Deposit each particle's full volume
 * into the XZ grid using a compact normalized kernel. Each grid vertex
 * carries the area of its incident triangles divided by three. This keeps
 * the integrated volume exact even at edges and corners. A single-valued
 * height cannot represent spray, folds or disconnected vertical layers. */
export function fluidSurface(path: string, track: ParticleTrack, options: SurfaceOptions): Operation {
  const [x0, y0, z0] = vector("surface origin", options.origin);
  const nx = integer("surface cells X", options.cells[0], 2, 180);
  const nz = integer("surface cells Z", options.cells[1], 2, 180);
  const width = real("surface width", options.size[0], 1e-5, 1e5);
  const depth = real("surface depth", options.size[1], 1e-5, 1e5);
  const dx = width / nx, dz = depth / nz;
  const film = real("surface film", options.film ?? 0.001, 1e-7, 1e3);
  const h = real(
    "surface support",
    options.support ?? Math.max(4 * track.radius, 1.1 * Math.max(dx, dz)),
    Math.sqrt(dx * dx + dz * dz) * 0.51,
    1e5,
  );
  const stride = nx + 1, topCount = stride * (nz + 1), rimCount = 2 * (nx + nz);
  const vertices = topCount + 2 * rimCount + 1;
  insist(
    vertices * track.frames <= 160000,
    "surface exceeds 160000 point samples. Reduce grid cells, output rate or duration",
  );
  const taps = Math.min(nx + 1, 2 * Math.ceil(h / dx) + 1) * Math.min(nz + 1, 2 * Math.ceil(h / dz) + 1);
  insist(
    track.count * track.frames * taps <= 8_000_000,
    "surface projection exceeds 8 million kernel taps. Reduce support, count, duration or grid cells",
  );
  const triangles: V3[] = [], uvs: [number, number][] = [];
  const areas = new Float64Array(topCount);
  for (let z = 0; z <= nz; z++) {
    for (let x = 0; x <= nx; x++) {
      uvs.push([x / nx, z / nz]);
      if (z === nz || x === nx) continue;
      const a = z * stride + x, b = a + 1, c = a + stride, d = c + 1;
      triangles.push([a, c, b], [b, c, d]);
      const area = dx * dz / 6;
      areas[a] += area;
      areas[b] += 2 * area;
      areas[c] += 2 * area;
      areas[d] += area;
    }
  }
  const rim: number[] = [];
  for (let i = 0; i < nx; i++) rim.push(i);
  for (let i = 0; i < nz; i++) rim.push(i * stride + nx);
  for (let i = nx; i > 0; i--) rim.push(nz * stride + i);
  for (let i = nz; i > 0; i--) rim.push(i * stride);
  const bottom = vertices - 1;
  for (let i = 0; i < rim.length; i++) {
    const a = topCount + 2 * i, b = topCount + 2 * ((i + 1) % rim.length);
    triangles.push([a, b, b + 1], [a, b + 1, a + 1], [bottom, a + 1, b + 1]);
    uvs.push([i / rimCount, 1], [i / rimCount, 0]);
  }
  uvs.push([0.5, 0]);
  const frames: V3[][] = [], height = new Float64Array(topCount);
  const indices = new Uint32Array(taps), weights = new Float64Array(taps);
  for (let frame = 0; frame < track.frames; frame++) {
    height.fill(film);
    const time = frame / track.rate;
    for (let id = 0; id < track.count; id++) {
      if (!track.active(id, time)) continue;
      const p = (frame * track.count + id) * 3, px = track.positions[p] - x0, pz = track.positions[p + 2] - z0;
      insist(
        px >= -1e-6 && px <= width + 1e-6 && pz >= -1e-6 && pz <= depth + 1e-6,
        "a particle left the surface footprint. Match the collider and grid extents",
      );
      const left = Math.max(0, Math.ceil((px - h) / dx)), right = Math.min(nx, Math.floor((px + h) / dx));
      const near = Math.max(0, Math.ceil((pz - h) / dz)), far = Math.min(nz, Math.floor((pz + h) / dz));
      let n = 0, total = 0;
      for (let z = near; z <= far; z++) {
        for (let x = left; x <= right; x++) {
          const f = 1 - ((x * dx - px) ** 2 + (z * dz - pz) ** 2) / (h * h);
          if (f <= 0) continue;
          const w = f * f * f, k = z * stride + x;
          indices[n] = k;
          weights[n++] = w;
          total += w * areas[k];
        }
      }
      insist(total > 0, "surface support failed to reach a grid vertex");
      const factor = track.stats.volume / total;
      for (let i = 0; i < n; i++) height[indices[i]] += factor * weights[i];
    }
    const points: V3[] = [];
    for (let z = 0; z <= nz; z++) {
      for (let x = 0; x <= nx; x++) {
        points.push([x0 + x * dx, y0 + height[z * stride + x], z0 + z * dz]);
      }
    }
    for (const k of rim) {
      const p = points[k];
      points.push(p, [p[0], y0, p[2]]);
    }
    points.push([x0 + width / 2, y0, z0 + depth / 2]);
    frames.push(points);
  }
  let top = y0;
  for (const p of frames[0]) top = Math.max(top, p[1]);
  // Scene meshes are centered on their initial bounding box.
  return {
    op: "add",
    path,
    position: [x0 + width / 2, (y0 + top) / 2, z0 + depth / 2],
    check: false,
    physics: { body: "none" },
    shape: { kind: "mesh", positions: frames[0], triangles, uvs },
    material: options.material,
    deform: { kind: "cache", frames, rate: track.rate },
  };
}

export interface FluidMeshOptions {
  /** World lattice spacing in meters. Defaults to the particle radius. */
  cell?: number;
  /** Radius of each particle's compact reconstruction kernel. Default 2.7 radii. */
  support?: number;
  /** Isovalue in units of one particle's peak. Default 0.56. */
  threshold?: number;
  /** Number of paired Taubin smoothing passes, 0–3. Default 1. */
  smooth?: number;
  /** Fail if this entire request exceeds the triangle budget. */
  maxTriangles?: number;
}
export interface FluidMesh {
  /** World positions in meters, with a shared index for each lattice crossing. */
  positions: V3[];
  triangles: V3[];
  /** Center of the world bounding box, or zero for an empty surface. */
  center: V3;
  /** Signed enclosed volume in cubic meters after reconstruction. */
  volume: number;
  /** Number of contributing particles and nonzero lattice samples. */
  active: number;
  samples: number;
}
export interface FluidVolumeOptions extends FluidMeshOptions {
  material?: unknown;
  /** Freeze at one time in seconds. Omit for a stepped sequence of meshes. */
  at?: number;
  /** Sample every Nth output tick, including both endpoints. Default 1. */
  stride?: number;
}

interface MeshBudget {
  triangles: number;
  taps: number;
  samples: number;
}
function meshBudget(o: FluidMeshOptions): MeshBudget {
  return {
    triangles: integer("maxTriangles", o.maxTriangles ?? 360_000, 1, 360_000),
    taps: 24_000_000,
    samples: 1_200_000,
  };
}

// On a closed triangulated surface each edge occurs twice. Accumulating one
// directed neighbor per face gives the full one-ring without allocating sets.
function polish(positions: V3[], triangles: V3[], passes: number): void {
  if (!positions.length || !passes) return;
  const delta = new Float64Array(3 * positions.length);
  const degree = new Uint32Array(positions.length);
  for (const tri of triangles) for (let j = 0; j < 3; j++) degree[tri[j]]++;
  for (let step = 0; step < 2 * passes; step++) {
    const gain = step % 2 ? -0.35 : 0.34;
    delta.fill(0);
    for (const tri of triangles) {
      for (let j = 0; j < 3; j++) {
        const i = tri[j], a = positions[i], b = positions[tri[(j + 1) % 3]];
        delta[3 * i] += b[0] - a[0];
        delta[3 * i + 1] += b[1] - a[1];
        delta[3 * i + 2] += b[2] - a[2];
      }
    }
    for (let i = 0; i < positions.length; i++) {
      const weight = gain / degree[i], p = positions[i];
      p[0] += weight * delta[3 * i];
      p[1] += weight * delta[3 * i + 1];
      p[2] += weight * delta[3 * i + 2];
    }
  }
}

type Sample = [number, number, number, number]; // value, analytic gradient in lattice coordinates
const EMPTY: Sample = [0, 0, 0, 0];

// Monotone cubic on a crossing edge. Normalize the endpoint values to 0
// and 1 and limit gradients so no extra crossings appear between samples.
function crossing(a: Sample, b: Sample, dx: number, dy: number, dz: number, threshold: number): number {
  const range = b[0] - a[0], iso = (threshold - a[0]) / range;
  let m = Math.max(0, (a[1] * dx + a[2] * dy + a[3] * dz) / range);
  let n = Math.max(0, (b[1] * dx + b[2] * dy + b[3] * dz) / range);
  const norm = m * m + n * n;
  if (norm > 9) {
    const scale = 3 / Math.sqrt(norm);
    m *= scale;
    n *= scale;
  }
  const c = 3 - 2 * m - n, d = m + n - 2;
  let lo = 0, hi = 1;
  for (let i = 0; i < 10; i++) {
    const t = (lo + hi) * 0.5;
    if (t * (m + t * (c + t * d)) < iso) lo = t;
    else hi = t;
  }
  // Keep distinct edges distinct when the isosurface runs through a node.
  return (lo + hi) * 0.5;
}

function reconstruct(track: ParticleTrack, seconds: number, o: FluidMeshOptions, budget: MeshBudget): FluidMesh {
  real("fluid mesh time", seconds, 0, track.duration);
  const cell = real("mesh cell", o.cell ?? track.radius, 0.03125 * track.radius, 32 * track.radius);
  const h = real("mesh support", o.support ?? 2.7 * track.radius, cell, track.radius * 64) / cell;
  const iso = real("mesh threshold", o.threshold ?? 0.56, 1e-6, 32768);
  const smooth = integer("smooth", o.smooth ?? 1, 0, 3);
  const positions: V3[] = [], triangles: V3[] = [], center: V3 = [0, 0, 0];
  const particles: V3[] = [];
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < track.count; i++) {
    if (!track.active(i, seconds)) continue;
    const p = track.at(i, seconds);
    for (let j = 0; j < 3; j++) {
      p[j] /= cell;
      lo[j] = Math.min(lo[j], Math.floor(p[j] - h) - 1);
      hi[j] = Math.max(hi[j], Math.ceil(p[j] + h) + 1);
    }
    particles.push(p);
  }
  const active = particles.length;
  if (!active) return { positions, triangles, center, active, samples: 0, volume: 0 };
  budget.taps -= active * (Math.floor(2 * h) + 1) ** 3;
  insist(budget.taps >= 0, "fluid mesh exceeds 24 million kernel taps. Increase cell or stride, or reduce support");
  // The sparse table stores only nonzero samples. Packing integer coordinates
  // costs no memory for empty space. Leave three bits per key for edge type.
  const nx = hi[0] - lo[0] + 1, plane = nx * (hi[1] - lo[1] + 1);
  insist(
    plane * (hi[2] - lo[2] + 1) < 2 ** 50 && lo.every((x) => Math.abs(x) < 2 ** 42),
    "fluid mesh lattice span unsafe. Increase cell spacing or split distant groups",
  );
  const field = new Map<number, Sample>();
  const inv = 1 / (h * h);
  for (const p of particles) {
    const x = p[0] - lo[0], y = p[1] - lo[1], z = p[2] - lo[2];
    for (let w = Math.ceil(z - h); w <= z + h; w++) {
      const dz = w - z;
      for (let v = Math.ceil(y - h); v <= y + h; v++) {
        const dy = v - y, yz = dz * dz + dy * dy, row = w * plane + v * nx;
        for (let u = Math.ceil(x - h); u <= x + h; u++) {
          const dx = u - x, f = 1 - (dx * dx + yz) * inv;
          if (f <= 0) continue;
          const key = row + u, g = -6 * inv * f * f;
          let s = field.get(key);
          if (!s) {
            if (--budget.samples < 0) {
              throw new Error("particles: fluid mesh exceeds 1.2 million lattice samples. Increase cell or stride");
            }
            field.set(key, s = [0, 0, 0, 0]);
          }
          s[0] += f * f * f;
          s[1] += g * dx;
          s[2] += g * dy;
          s[3] += g * dz;
        }
      }
    }
  }
  const samples = field.size;
  const offsets = [0, 1, nx, nx + 1, plane, plane + 1, plane + nx, plane + nx + 1];
  const cells = new Set<number>();
  // Every intersected cube has at least one sign-changing cardinal edge.
  // Visit the four cells incident to each such edge once from its high end.
  for (const [key, s] of field) {
    if (s[0] < iso) continue;
    for (let axis = 1; axis <= 4; axis *= 2) {
      const d = offsets[axis], a = offsets[axis === 1 ? 2 : 1], b = offsets[axis === 4 ? 2 : 4];
      for (let sign = -1; sign <= 1; sign += 2) {
        if ((field.get(key + sign * d)?.[0] ?? 0) >= iso) continue;
        const base = sign < 0 ? key - d : key;
        cells.add(base);
        cells.add(base - a);
        cells.add(base - b);
        cells.add(base - a - b);
      }
    }
    // At least one triangle per cell, so even sparse sprays fail early.
    if (cells.size > budget.triangles) {
      throw new Error("particles: fluid mesh exceeds maxTriangles. Increase cell or stride, or freeze with at");
    }
  }
  // Consistent six-tetrahedron split around each cube's 000–111 diagonal.
  // Each edge is monotone in xyz, including both face and body diagonals.
  const ring = [1, 3, 2, 6, 4, 5, 1], corners = [0, 7, 0, 0];
  const x = [0, 1, 0, 1, 0, 1, 0, 1], y = [0, 0, 1, 1, 0, 0, 1, 1], z = [0, 0, 0, 0, 1, 1, 1, 1];
  const inside: number[] = [], outside: number[] = [], values: Sample[] = [];
  const edges = new Map<number, number>();
  let base = 0, u = 0, v = 0, w = 0, ax = 0, ay = 0, az = 0;
  const edge = (j: number, k: number) => {
    const a = Math.min(j, k), b = Math.max(j, k);
    const key = (base + offsets[a]) * 8 + b - a, old = edges.get(key);
    if (old !== undefined) return old;
    const dx = x[b] - x[a], dy = y[b] - y[a], dz = z[b] - z[a];
    const t = crossing(values[a], values[b], dx, dy, dz, iso);
    const i = positions.length;
    positions.push([(u + x[a] + t * dx) * cell, (v + y[a] + t * dy) * cell, (w + z[a] + t * dz) * cell]);
    edges.set(key, i);
    return i;
  };
  const face = (i: number, j: number, k: number) => {
    if (--budget.triangles < 0) {
      throw new Error("particles: fluid mesh exceeds maxTriangles. Increase cell or stride, or freeze with at");
    }
    const a = positions[i], b = positions[j], c = positions[k];
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
    const cx = c[0] - a[0], cy = c[1] - a[1], cz = c[2] - a[2];
    // Winding follows the topological split, including inside cavities.
    const dot = (by * cz - bz * cy) * ax + (bz * cx - bx * cz) * ay + (bx * cy - by * cx) * az;
    triangles.push(dot > 0 ? [i, j, k] : [i, k, j]);
  };
  for (const key of cells) {
    base = key;
    u = lo[0] + key % nx;
    v = lo[1] + Math.floor((key % plane) / nx);
    w = lo[2] + Math.floor(key / plane);
    for (let i = 0; i < 8; i++) values[i] = field.get(base + offsets[i]) ?? EMPTY;
    for (let t = 0; t < 6; t++) {
      corners[2] = ring[t];
      corners[3] = ring[t + 1];
      inside.length = outside.length = 0;
      for (let i = 0; i < 4; i++) {
        const j = corners[i];
        (values[j][0] >= iso ? inside : outside).push(j);
      }
      if (!inside.length || !outside.length) continue;
      const i = inside[0], a = outside[0];
      ax = x[a] - x[i];
      ay = y[a] - y[i];
      az = z[a] - z[i];
      const ia = edge(i, a);
      if (inside.length === 1) face(ia, edge(i, outside[1]), edge(i, outside[2]));
      else if (outside.length === 1) face(ia, edge(inside[1], a), edge(inside[2], a));
      else {
        const j = inside[1], b = outside[1], jb = edge(j, b);
        face(ia, edge(i, b), jb);
        face(ia, jb, edge(j, a));
      }
    }
  }
  polish(positions, triangles, smooth);
  if (!positions.length) return { positions, triangles, center, active, samples, volume: 0 };
  lo.fill(Infinity);
  hi.fill(-Infinity);
  for (const p of positions) {
    for (let j = 0; j < 3; j++) {
      lo[j] = Math.min(lo[j], p[j]);
      hi[j] = Math.max(hi[j], p[j]);
    }
  }
  for (let j = 0; j < 3; j++) center[j] = (lo[j] + hi[j]) * 0.5;
  let det = 0;
  for (const [i, j, k] of triangles) {
    const a = positions[i], b = positions[j], c = positions[k];
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
    const cx = c[0] - a[0], cy = c[1] - a[1], cz = c[2] - a[2];
    det += (by * cz - bz * cy) * (a[0] - center[0]) + (bz * cx - bx * cz) * (a[1] - center[1]) +
      (bx * cy - by * cx) * (a[2] - center[2]);
  }
  return { positions, triangles, center, active, samples, volume: det / 6 };
}

/** Reconstruct a sparse free surface, including overhangs, cavities and droplets.
 * No XZ footprint or floor is assumed. Volume depends on resolution and isovalue. */
export function fluidMesh(track: ParticleTrack, seconds: number, options: FluidMeshOptions = {}): FluidMesh {
  return reconstruct(track, seconds, options, meshBudget(options));
}

/** Return ordinary, editable scene meshes. The sequence switches visibility
 * at sample times because successive surfaces can have different topology. */
export function fluidVolume(path: string, track: ParticleTrack, options: FluidVolumeOptions = {}): Operation[] {
  const budget = meshBudget(options);
  const stride = integer("stride", options.stride ?? 1, 1, 144_000);
  const single = options.at !== undefined;
  insist(!single || options.stride === undefined, "set at for a frozen mesh or stride for a sequence");
  const last = single ? 0 : Math.ceil(track.duration * track.rate / stride - 1e-10);
  insist(last < 128, "fluid volume permits at most 128 snapshots. Increase stride or freeze with at");
  const time = (i: number) => i === last ? options.at ?? track.duration : i * stride / track.rate;
  const out: Operation[] = [];
  for (let i = 0; i <= last; i++) {
    const start = time(i);
    const { positions, triangles, center } = reconstruct(track, start, options, budget);
    if (!triangles.length) continue;
    const keys: [number, number, string?][] = [[0, i === 0 ? 1 : 0]];
    if (i) keys.push([start, 1, "step"]);
    if (i < last) keys.push([time(i + 1), 0, "step"]);
    out.push({
      op: "add",
      path: single ? path : path + "/frame." + (i + 1),
      position: center,
      shape: { kind: "mesh", positions, triangles },
      material: options.material,
      ...(single ? {} : { visible: { keys } }),
      check: false,
      physics: { body: "none" },
    });
  }
  return out;
}
