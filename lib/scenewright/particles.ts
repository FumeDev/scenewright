/**
 * Deterministic author-time particle dynamics. Both outputs are normal, editable
 * scene operations. The GPU receives sampled transforms or one deforming mesh.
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
      for (const n of shape.cells) integer("grid cells", n, 1, 2048);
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

/** One pair per unordered neighbor combination. Hash collisions are checked
 * against the full integer coordinates. Search order is deterministic. */
class Pairs {
  readonly a: Uint32Array;
  readonly b: Uint32Array;
  readonly degree: Uint16Array;
  readonly cell: Int32Array;
  readonly next: Int32Array;
  readonly heads = new Map<number, number>();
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
  }
  build(x: Float64Array, active: number[], stats: ParticleStats): void {
    this.heads.clear();
    this.count = 0;
    this.degree.fill(0);
    stats.gridBuilds++;
    const s = this.size, s2 = s * s, c = this.cell;
    const hash = (a: number, b: number, d: number) =>
      Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(d, 83492791);
    for (const i of active) {
      const p = i * 3, ix = Math.floor(x[p] / s), iy = Math.floor(x[p + 1] / s), iz = Math.floor(x[p + 2] / s);
      if (!(Math.max(Math.abs(ix), Math.abs(iy), Math.abs(iz)) < 2e9)) {
        throw new Error("particles: invalid position or spatial hash coordinate overflow");
      }
      c[p] = ix;
      c[p + 1] = iy;
      c[p + 2] = iz;
      for (let a = ix - 1; a <= ix + 1; a++) {
        for (let b = iy - 1; b <= iy + 1; b++) {
          for (let d = iz - 1; d <= iz + 1; d++) {
            for (let j = this.heads.get(hash(a, b, d)) ?? -1; j >= 0; j = this.next[j]) {
              if (++stats.candidateTests > 8_000_000) {
                throw new Error(
                  "particles: exceeded 8 million neighbor tests. Reduce duration, count, iterations or support",
                );
              }
              const q = 3 * j;
              if (c[q] !== a || c[q + 1] !== b || c[q + 2] !== d) continue;
              const dx = x[p] - x[q], dy = x[p + 1] - x[q + 1], dz = x[p + 2] - x[q + 2];
              if (dx * dx + dy * dy + dz * dz > s2) {
                continue;
              }
              if (++this.degree[i] > this.limit || ++this.degree[j] > this.limit) {
                throw new Error(
                  "particles: neighborLimit exceeded. Spread the emitter, reduce support or explicitly raise neighborLimit",
                );
              }
              stats.peakNeighbors = Math.max(stats.peakNeighbors, this.degree[i], this.degree[j]);
              this.a[this.count] = p;
              this.b[this.count] = q;
              this.count++;
            }
          }
        }
      }
      const key = hash(ix, iy, iz);
      this.next[i] = this.heads.get(key) ?? -1;
      this.heads.set(key, i);
    }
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
  const count = options.emitters.reduce((n, e) => n + integer("emitter count", e.count, 1, 2048), 0);
  insist(count <= 2048, "at most 2048 particles per solve");
  insist(count * frames <= 300000, "more than 300000 sampled centers. Reduce duration, rate or emitter count");
  const boundaries = options.colliders ?? [];
  insist(boundaries.length <= 32, "at most 32 analytic colliders");
  const pairResponse = options.contact === false ? undefined : response(options.contact ?? {});
  const steps = (frames - 1) * substeps;
  const passes = count * steps * (iterations + 1);
  insist(
    passes <= 650000 && passes * boundaries.length <= 3000000,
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
    predicted.set(x);
    before.set(v);
    for (let it = 0; it < iterations; it++) {
      if (pairs) {
        pairs.build(x, active, stats);
        if (fluid) {
          delta.fill(0);
          fluid.project(x, pairs, active, delta, stats, true);
        }
        if (pairResponse) separate(x, pairs, diameter, stats);
      }
      for (const wall of walls) wall.visit(t + h, x, active, stats);
    }
    // Retain the collision corrections in velocity before applying restitution.
    for (const i of active) for (let p = i * 3; p < i * 3 + 3; p++) v[p] += (x[p] - predicted[p]) / h;
    if (pairs) {
      pairs.build(x, active, stats);
      if (fluid) {
        fluid.project(x, pairs, active, delta, stats, false);
        fluid.diffuse(x, v, pairs, delta, h);
      }
      if (pairResponse) separate(x, pairs, diameter, stats, pairResponse, v, before);
    }
    for (const wall of walls) wall.visit(t + h, x, active, stats, v, before);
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
      return t >= starts[i] && t < ends[i];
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
