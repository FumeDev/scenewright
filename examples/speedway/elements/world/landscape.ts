// The land around the speedway: ground, parking lots and their cars, a treeline ring, hills on
// the horizon, an invented town far off, utility poles — and the light haze between them.
// Everything is instanced or a single mesh: path-traceable and cheap (see the counts in world.ts).
import { cylinder, box, cone, customMesh, group3d, oval, paint, random, shape, sphere, wgsl, type Object3D, type Spot, type Track } from "scenewright/std";
import { SUN_AZIMUTH, SUN_ELEVATION } from "./sky.ts";

type V3 = [number, number, number];
export interface LandscapeOptions {
  /** The track the land surrounds (for the embankment under banked turns, and the ground markings). Default: the film's oval. */
  track?: Track;
  /** Shape of the oval the markings follow: straight length, turn radius, width. Defaults match the film's track. */
  oval?: { straight: number; radius: number; width: number };
  /** The `intensity` of `environment(sky(), …)`: haze light is emitted in the sky's units. Default 1. */
  intensity?: number;
  /** Trees in the ring 300–600 m out. Default 2600. */
  trees?: number;
  /** Share of parking stalls with a car, 0–1. Default 0.6. */
  parked?: number;
  /** Leave parts out (for fast looks): any of "cars", "trees", "town", "poles", "hills". */
  without?: ("cars" | "trees" | "town" | "poles" | "hills")[];
  seed?: number;
}

const GROUND_Y = -0.02;
const GROUND_R = 1550;

// ---------------------------------------------------------------------------------------------
// Small helpers
const hash2 = (x: number, z: number): number => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
const smooth = (t: number): number => t * t * (3 - 2 * t);
function vnoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = smooth(x - ix), fz = smooth(z - iz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
const fbm = (x: number, z: number, o = 4): number => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * vnoise(x, z); x = x * 2.02 + 13.7; z = z * 2.02 + 7.1; a *= 0.5; } return s / (1 - Math.pow(0.5, o)); };
const sstep = (a: number, b: number, x: number): number => smooth(Math.max(0, Math.min(1, (x - a) / (b - a))));

/** Make a closed mesh face outward (flip all triangles if its signed volume is negative). */
function closed(positions: V3[], indices: number[]): { positions: V3[]; indices: number[] } {
  let vol = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = positions[indices[i]], b = positions[indices[i + 1]], c = positions[indices[i + 2]];
    vol += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  if (vol < 0) for (let i = 0; i < indices.length; i += 3) { const t = indices[i + 1]; indices[i + 1] = indices[i + 2]; indices[i + 2] = t; }
  return { positions, indices };
}
/** Flip triangles of an open surface so they face up. */
function faceUp(positions: V3[], indices: number[]): void {
  for (let i = 0; i < indices.length; i += 3) {
    const a = positions[indices[i]], b = positions[indices[i + 1]], c = positions[indices[i + 2]];
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    if (ny > 0) { const t = indices[i + 1]; indices[i + 1] = indices[i + 2]; indices[i + 2] = t; }
  }
}
function boundsCenter(positions: V3[]): V3 {
  const lo: V3 = [1e30, 1e30, 1e30], hi: V3 = [-1e30, -1e30, -1e30];
  for (const p of positions) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
}
/** A prism: a convex profile in (z, y) extruded across x from -hw to +hw (width tapering to `top` fraction at the profile's highest point is not needed: boxy is fine at distance). */
function prism(profile: [number, number][], hw: number, hwTop = hw): { positions: V3[]; indices: number[] } {
  const n = profile.length, positions: V3[] = [], indices: number[] = [];
  const ymax = Math.max(...profile.map((p) => p[1])), ymin = Math.min(...profile.map((p) => p[1]));
  for (const side of [-1, 1]) for (const [z, y] of profile) positions.push([side * (hw + (hwTop - hw) * ((y - ymin) / Math.max(ymax - ymin, 1e-6))), y, z]);
  for (let i = 1; i < n - 1; i++) { indices.push(0, i, i + 1); indices.push(n, n + i + 1, n + i); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; indices.push(i, j, n + j, i, n + j, n + i); }
  return closed(positions, indices);
}
function icosphere(sub: number): { v: V3[]; f: number[] } {
  const t = (1 + Math.sqrt(5)) / 2;
  let v: V3[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let f = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  const norm = (p: V3): V3 => { const l = Math.hypot(...p); return [p[0] / l, p[1] / l, p[2] / l]; };
  v = v.map(norm);
  for (let s = 0; s < sub; s++) {
    const cache = new Map<string, number>(), nf: number[] = [];
    const mid = (a: number, b: number): number => {
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      let m = cache.get(k);
      if (m === undefined) { m = v.length; v.push(norm([(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2])); cache.set(k, m); }
      return m;
    };
    for (let i = 0; i < f.length; i += 3) {
      const [a, b, c] = [f[i], f[i + 1], f[i + 2]], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      nf.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
    }
    f = nf;
  }
  return { v, f };
}

// ---------------------------------------------------------------------------------------------
// Light haze, shared by everything far away: distance blends a surface toward the horizon's own
// light (warm toward the sun, blue-grey away from it), in the sky's units.
function hazeWgsl(intensity: number, length: number): string {
  const az = (SUN_AZIMUTH * Math.PI) / 180;
  return `
const HZ_SUN: vec2f = vec2f(${Math.sin(az).toFixed(5)}, ${Math.cos(az).toFixed(5)});
fn haze_rad(dir: vec3f) -> vec3f {
    let h = normalize(vec2f(dir.x, dir.z) + vec2f(1e-5, 0.0));
    let t = pow(max(dot(h, HZ_SUN), 0.0), 6.0);
    return mix(vec3f(0.14, 0.17, 0.205), vec3f(1.0, 0.72, 0.38), t) * ${intensity.toFixed(4)};
}
fn hazed(s: Surface, world: vec3f, length_scale: f32) -> Surface {
    var o = s;
    let v = world - camera_eye;
    let d = length(v);
    let f = 1.0 - exp(-d / (${length.toFixed(1)} * length_scale));
    o.color = s.color * (1.0 - f);
    o.emissive = s.emissive * (1.0 - f) + haze_rad(v / max(d, 1e-3)) * f * 0.85;
    return o;
}`;
}

// ---------------------------------------------------------------------------------------------
// Layout: parking lots, roads
interface Lot { x0: number; x1: number; z0: number; z1: number; fill: number }
const LOTS: Lot[] = [
  { x0: -205, x1: 215, z0: 236, z1: 356, fill: 0.95 },   // behind the main stands
  { x0: -440, x1: -318, z0: -95, z1: 150, fill: 0.8 },    // west
  { x0: 318, x1: 440, z0: -100, z1: 160, fill: 0.8 },     // east
  { x0: -190, x1: 200, z0: -330, z1: -200, fill: 0.55 },  // south
];
const ROADS: [number, number, number, number, number][] = [   // x0, z0, x1, z1, half-width
  [-900, 420, 900, 420, 5], [-480, -900, -480, 420, 5], [520, -900, 520, 420, 5],
  [-300, 150, -300, 420, 4], [300, 160, 300, 420, 4], [-200, -200, -200, -450, 4], [0, 356, 0, 420, 4],
];
const P = 18.5, STALL = 2.7;   // stall layout: two back-to-back rows of 5.5 m and a 7.5 m aisle

function lotWgsl(): string {
  const lots = LOTS.map((l) => `vec4f(${(l.x0 + l.x1) / 2}, ${(l.z0 + l.z1) / 2}, ${(l.x1 - l.x0) / 2}, ${(l.z1 - l.z0) / 2})`).join(", ");
  const origin = LOTS.map((l) => `vec2f(${l.x0}, ${l.z0})`).join(", ");
  const roads = ROADS.map((r) => `vec4f(${r[0]}, ${r[1]}, ${r[2]}, ${r[3]})`).join(", ");
  const rw = ROADS.map((r) => `${r[4]}.0`).join(", ");
  return `
const LOTS: array<vec4f, ${LOTS.length}> = array<vec4f, ${LOTS.length}>(${lots});
const LOT_O: array<vec2f, ${LOTS.length}> = array<vec2f, ${LOTS.length}>(${origin});
const ROADS: array<vec4f, ${ROADS.length}> = array<vec4f, ${ROADS.length}>(${roads});
const ROADW: array<f32, ${ROADS.length}> = array<f32, ${ROADS.length}>(${rw});
fn seg_d(p: vec2f, a: vec2f, b: vec2f) -> f32 {
    let pa = p - a; let ba = b - a;
    let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
}`;
}

// ---------------------------------------------------------------------------------------------
function groundShader(o: { straight: number; radius: number; width: number }, intensity: number) {
  const half = o.straight / 2;
  return wgsl`${hazeWgsl(intensity, 4200)}${lotWgsl()}
const HALF: f32 = ${half.toFixed(2)};
const RAD: f32 = ${o.radius.toFixed(2)};
const WID: f32 = ${o.width.toFixed(2)};
fn oval_d(p: vec2f) -> f32 { return length(vec2f(max(abs(p.x) - HALF, 0.0), p.y)); }

fn field_color(w: vec2f, dcam: f32, dv: f32) -> vec3f {
    // Patchwork of fields far from the venue; plain trimmed grass near it.
    let c = cos(0.37); let sn = sin(0.37);
    let q = vec2f(w.x * c - w.y * sn, w.x * sn + w.y * c) / vec2f(230.0, 330.0);
    let id = floor(q);
    let f = fract(q);
    let h = hash21(id + 5.0);
    var col = vec3f(0.095, 0.17, 0.04);
    if (h < 0.28) { col = vec3f(0.10, 0.175, 0.04); }
    else if (h < 0.48) { col = vec3f(0.30, 0.235, 0.085); }                       // hay / ripe wheat
    else if (h < 0.66) { col = vec3f(0.14, 0.20, 0.05); }                          // meadow
    else if (h < 0.80) { col = mix(vec3f(0.17, 0.105, 0.055), vec3f(0.12, 0.075, 0.04), 0.5 + 0.5 * sin(q.y * 330.0 / 3.2 * 6.2832)) ; }  // plowed rows
    else { col = vec3f(0.055, 0.125, 0.035); }                                    // dark crop
    col *= 0.85 + 0.3 * hash21(id + 11.0);
    let edge = min(min(f.x * 230.0, (1.0 - f.x) * 230.0), min(f.y * 330.0, (1.0 - f.y) * 330.0));
    col = mix(vec3f(0.035, 0.065, 0.025), col, smoothstep(2.0, 7.0, edge));       // hedgerows
    return col;
}

fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let w = pt.world.xz;
    let dcam = distance(pt.world, camera_eye);
    let d = oval_d(w);
    let fine = 1.0 - smoothstep(25.0, 160.0, dcam);
    let mid = 1.0 - smoothstep(120.0, 900.0, dcam);
    let n1 = noise2(w * 0.07);
    let n2 = noise2(w * 0.9 + 3.0);
    let n3 = noise2(w * 7.0);
    let tex = 1.0 + (n2 - 0.5) * 0.35 * mid + (n3 - 0.5) * 0.45 * fine;
    var col: vec3f;
    var rough = 0.95;

    // Beyond the venue: fields. Near it: trimmed grass, a little dry in patches.
    let near = 1.0 - smoothstep(260.0, 700.0, d);
    let lawn = mix(vec3f(0.085, 0.165, 0.036), vec3f(0.16, 0.19, 0.05), smoothstep(0.45, 0.75, n1)) * (0.9 + 0.2 * noise2(w * 0.02));
    col = mix(field_color(w, dcam, d), lawn, near);
    col *= tex;

    // The infield: mown in alternate bands.
    let infield = 1.0 - smoothstep(RAD - WID / 2 - 3.0, RAD - WID / 2 - 1.0, d);
    let band = step(0.5, fract(w.y / 12.0));
    let mown = mix(vec3f(0.072, 0.165, 0.034), vec3f(0.095, 0.20, 0.042), band) * (0.93 + 0.14 * n2 * mid + 0.1 * (n3 - 0.5) * fine);
    col = mix(col, mown, infield);

    // Grass shoulder and a strip of sand and gravel along the outside of the apron.
    let gr = smoothstep(RAD + WID / 2 + 2.0, RAD + WID / 2 + 3.0, d) * (1.0 - smoothstep(RAD + WID / 2 + 5.5, RAD + WID / 2 + 6.5, d));
    col = mix(col, vec3f(0.19, 0.155, 0.10) * (0.8 + 0.4 * n3), gr * 0.9);
    let trim = smoothstep(RAD + WID / 2 + 6.0, RAD + WID / 2 + 8.0, d) * (1.0 - smoothstep(RAD + WID / 2 + 22.0, RAD + WID / 2 + 40.0, d));
    col = mix(col, mown * vec3f(0.95, 1.0, 0.9), trim * (1.0 - near * 0.3) * 0.7);

    // Dirt: worn tracks and bare patches.
    let worn = smoothstep(0.66, 0.8, noise2(w * 0.035 + 17.0)) * near * (1.0 - infield);
    col = mix(col, vec3f(0.19, 0.135, 0.08) * (0.8 + 0.4 * n2), worn * 0.8);

    // Asphalt: roads.
    let asphalt = vec3f(0.078, 0.078, 0.082) * (0.8 + 0.4 * noise2(w * 0.8) + 0.2 * (n3 - 0.5) * fine);
    for (var i = 0; i < ${ROADS.length}; i++) {
        let r = ROADS[i];
        let rd = seg_d(w, r.xy, r.zw);
        let inside = 1.0 - smoothstep(ROADW[i] - 0.4, ROADW[i], rd);
        var rc = asphalt;
        let line = (1.0 - smoothstep(0.1, 0.2, rd)) * step(0.5, fract(dot(w, normalize(r.zw - r.xy)) / 9.0));
        rc = mix(rc, vec3f(0.5, 0.38, 0.08), line * (1.0 - smoothstep(60.0, 400.0, dcam)));
        let kerb = (1.0 - smoothstep(0.0, 0.5, abs(rd - ROADW[i] + 0.25) - 0.25)) * 0.0;
        col = mix(col, rc, inside);
        rough = mix(rough, 0.78, inside);
    }
    // Parking lots: asphalt, bay lines, a pale kerb all round.
    for (var i = 0; i < ${LOTS.length}; i++) {
        let l = LOTS[i];
        let q = abs(w - l.xy) - l.zw;
        let ins = 1.0 - smoothstep(-0.3, 0.0, max(q.x, q.y));
        if (ins > 0.0) {
            let rel = w - LOT_O[i];
            let m = rel.y - floor(rel.y / ${P}) * ${P};
            var lc = asphalt * (0.9 + 0.2 * noise2(rel * 0.3));
            let stalls = 1.0 - smoothstep(0.0, 0.25, abs(fract(rel.x / ${STALL} + 0.5) - 0.5) * ${STALL} - 0.06);
            let inrow = step(0.0, m) * step(m, 11.0);
            let line = stalls * inrow * (1.0 - smoothstep(60.0, 260.0, dcam)) * 0.7;
            let ends = (1.0 - smoothstep(0.05, 0.15, abs(m - 0.0))) + (1.0 - smoothstep(0.05, 0.15, abs(m - 11.0)));
            lc = mix(lc, vec3f(0.5, 0.5, 0.46), clamp(line + ends * 0.5 * (1.0 - smoothstep(60.0, 260.0, dcam)), 0.0, 1.0));
            // oil stains in the bays
            lc *= 1.0 - 0.25 * smoothstep(0.6, 0.9, noise2(rel * 0.5 + 9.0)) * inrow;
            col = mix(col, lc, ins);
            rough = mix(rough, 0.8, ins);
        }
        let kerb = (1.0 - smoothstep(0.0, 0.6, abs(max(q.x, q.y) - 0.3))) * 0.5;
        col = mix(col, vec3f(0.3, 0.3, 0.28), kerb);
    }
    s.color = col;
    s.roughness = rough;
    return hazed(s, pt.world, 1.0);
}`;
}

// ---------------------------------------------------------------------------------------------
function discMesh(radius: number, rings: number[], segs: number): { positions: V3[]; indices: number[] } {
  const positions: V3[] = [[0, 0, 0]], indices: number[] = [];
  for (const r of rings) for (let k = 0; k < segs; k++) { const a = (k / segs) * Math.PI * 2; positions.push([Math.sin(a) * r, 0, Math.cos(a) * r]); }
  for (let k = 0; k < segs; k++) indices.push(0, 1 + k, 1 + ((k + 1) % segs));
  for (let r = 0; r + 1 < rings.length; r++) for (let k = 0; k < segs; k++) {
    const a = 1 + r * segs + k, b = 1 + r * segs + ((k + 1) % segs), c = a + segs, d = b + segs;
    indices.push(a, c, b, b, c, d);
  }
  faceUp(positions, indices);
  return { positions, indices };
}

function hillsMesh(): { positions: V3[]; indices: number[] } {
  const rings = [1480, 1550, 1650, 1800, 2000, 2200, 2400, 2650, 2900, 3200, 3550, 3950, 4450, 5100, 6000];
  const segs = 420, positions: V3[] = [], indices: number[] = [];
  const height = (x: number, z: number, r: number): number => {
    const near = sstep(1550, 2150, r) * (1 - sstep(2500, 3200, r));
    const far = sstep(2900, 3700, r) * (1 - sstep(4400, 5700, r));
    const a = fbm(x / 700 + 20, z / 700, 4), b = fbm(x / 1100 - 9, z / 1100 + 31, 4);
    return near * (6 + 46 * Math.pow(a, 1.4)) + far * (30 + 150 * Math.pow(b, 1.3));
  };
  for (const r of rings) for (let k = 0; k < segs; k++) {
    const a = (k / segs) * Math.PI * 2, x = Math.sin(a) * r, z = Math.cos(a) * r;
    const base = r < 1550 ? -0.3 + (r - 1480) / 70 * 0.28 : GROUND_Y;
    positions.push([x, base + height(x, z, r), z]);
  }
  for (let r = 0; r + 1 < rings.length; r++) for (let k = 0; k < segs; k++) {
    const a = r * segs + k, b = r * segs + ((k + 1) % segs), c = a + segs, d = b + segs;
    indices.push(a, c, b, b, c, d);
  }
  faceUp(positions, indices);
  return { positions, indices };
}

function embankment(track: Track, oc: { straight: number; radius: number; width: number }): Object3D | null {
  const half = track.width / 2 + 2;   // trackSurface's default apron
  const positions: V3[] = [], indices: number[] = [];
  const rows = Math.ceil(track.length / 2);
  for (const side of [-1, 1]) {
    let prev = -1;
    for (let r = 0; r <= rows; r++) {
      const s = (r / rows) * track.length;
      const e = track.at(s, side * half).position, c = track.at(s, 0).position;
      const h = e[1] - GROUND_Y;
      if (h < 0.04) { prev = -1; continue; }
      let ox = e[0] - c[0], oz = e[2] - c[2];
      const l = Math.hypot(ox, oz); ox /= l; oz /= l;
      const run = Math.max(h * 2.4, 1.0);
      const i = positions.length;
      positions.push([e[0], e[1] + 0.005, e[2]], [e[0] + ox * run, GROUND_Y + 0.003, e[2] + oz * run]);
      if (prev >= 0) indices.push(prev, prev + 1, i, i, prev + 1, i + 1);
      prev = i;
    }
  }
  if (indices.length === 0) return null;
  faceUp(positions, indices);
  const c = boundsCenter(positions);
  return shape(customMesh({ positions, indices }), {
    id: "embankment", position: c, color: "#223a12", material: "matte", lint: false, castShadow: true,
    shader: wgsl`fn surface(pt: SurfacePoint, base: Surface) -> Surface { var s = base; let w = pt.world.xz;
      let inside = length(vec2f(max(abs(w.x) - ${(oc.straight / 2).toFixed(1)}, 0.0), w.y)) < ${oc.radius.toFixed(1)};
      let band = step(0.5, fract(w.y / 12.0));
      let mown = mix(vec3f(0.072, 0.165, 0.034), vec3f(0.095, 0.20, 0.042), band);
      let lawn = mix(vec3f(0.085, 0.165, 0.036), vec3f(0.16, 0.19, 0.05), smoothstep(0.45, 0.75, noise2(w * 0.07)));
      s.color = select(lawn, mown, inside) * (0.92 + 0.16 * noise2(w * 0.8)); s.roughness = 0.95; return s; }`,
  });
}

// ---------------------------------------------------------------------------------------------
// Cars
function carVariant(L: number, W: number, bodyTop: number, cabTop: number, cabFront: number, cabRear: number, bedLow = 0): Object3D {
  const z0 = -L / 2, z1 = L / 2, hb = 0.3;
  // Side profile (z, y), nose toward +z: a low hood, the cabin, a trunk.
  const body: [number, number][] = [[z0, hb], [z0, bodyTop - 0.1 - bedLow], [z0 + 0.25, bodyTop - bedLow], [z1 - 0.9, bodyTop], [z1 - 0.2, bodyTop - 0.12], [z1, bodyTop - 0.28], [z1, hb]];
  const cab: [number, number][] = [[cabRear, bodyTop - 0.05], [cabRear + 0.55, cabTop], [cabFront - 0.45, cabTop], [cabFront, bodyTop - 0.05]];
  const b = prism(body, W / 2, W / 2 * 0.96), c = prism(cab, W / 2 * 0.9, W / 2 * 0.78);
  const under = prism([[z0 + 0.55, 0], [z0 + 0.55, 0.5], [z1 - 0.55, 0.5], [z1 - 0.55, 0]], W / 2 - 0.1);
  const mk = (m: { positions: V3[]; indices: number[] }, opts: object) => shape(customMesh({ positions: m.positions, indices: m.indices }), { lint: false, position: boundsCenter(m.positions), ...opts });
  const carShader = wgsl`fn surface(pt: SurfacePoint, base: Surface) -> Surface { var s = base; s.roughness = 0.35; s.metallic = 0.0; return s; }`;
  return group3d([
    mk(under, { color: "#0b0b0c", material: "matte" }),
    mk(b, { color: "#ffffff", material: "glossy", shader: carShader }),
    mk(c, { color: "#161b21", material: "glossy" }),
  ], { lint: false });
}

function parkedCars(parked: number, seed: number): Object3D[] {
  const rand = random(seed + 101);
  const spots: Spot[] = [];
  for (const lot of LOTS) {
    const periods = Math.floor((lot.z1 - lot.z0) / P);
    const nx = Math.floor((lot.x1 - lot.x0 - 2) / STALL);
    for (let k = 0; k < periods; k++) for (const row of [0, 1]) for (let i = 0; i < nx; i++) {
      if (rand() > parked * lot.fill * (0.7 + 0.6 * hash2(i * 0.31 + k, row + lot.x0))) continue;
      const x = lot.x0 + 1 + (i + 0.5) * STALL + (rand() - 0.5) * 0.3;
      const z = lot.z0 + k * P + (row === 0 ? 2.75 : 8.25) + (rand() - 0.5) * 0.4;
      spots.push({ pos: [x, GROUND_Y, z], yaw: (row === 0 ? 180 : 0) + (rand() - 0.5) * 3 });
    }
  }
  const variants = [
    { object: carVariant(4.6, 1.82, 0.92, 1.42, 1.15, -1.45), weight: 4 },     // sedan
    { object: carVariant(4.8, 1.95, 1.08, 1.75, 1.7, -2.2), weight: 3 },       // SUV
    { object: carVariant(4.05, 1.74, 0.9, 1.45, 1.35, -1.9), weight: 2 },      // hatchback
    { object: carVariant(5.4, 2.0, 1.12, 1.8, 0.9, -0.55, 0.0), weight: 1.5 }, // pickup
  ];
  const tints = ["#f2f2f0", "#f2f2f0", "#d9dadb", "#b8bbbf", "#8e9297", "#2a2c30", "#111214", "#1f3a68", "#8a1f22", "#c9c4b6", "#3a5a40", "#6a6e74"];
  return paint(spots, variants, { id: "parked", seed: seed + 5, tints, yawJitter: 0, scaleJitter: 0.02 });
}

function lotLamps(): Object3D[] {
  const spots: Spot[] = [];
  for (const lot of LOTS) {
    const periods = Math.floor((lot.z1 - lot.z0) / P);
    for (let k = 0; k <= periods; k++) for (let x = lot.x0 + 18; x < lot.x1 - 6; x += 36) {
      spots.push({ pos: [x, GROUND_Y, lot.z0 + k * P - 3.75 + (k === 0 ? 3.75 : 0)], yaw: 0 });
    }
  }
  const lamp = group3d([
    cylinder({ radius: 0.11, height: 11, position: [0, 5.5, 0], color: "#4b4f55", material: "metal", lint: false }),
    box({ size: [2.6, 0.18, 0.4], position: [0, 11.1, 0], color: "#3c4046", material: "metal", lint: false }),
    box({ size: [0.6, 0.16, 0.34], position: [-1.2, 10.95, 0], color: "#d8d8d0", material: "matte", lint: false }),
    box({ size: [0.6, 0.16, 0.34], position: [1.2, 10.95, 0], color: "#d8d8d0", material: "matte", lint: false }),
  ], { lint: false });
  return paint(spots, [lamp], { id: "lot-lamps", yawJitter: 0 });
}

// ---------------------------------------------------------------------------------------------
// Trees
function treeShader(intensity: number, heightGuess: number) {
  return wgsl`${hazeWgsl(intensity, 4200)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let clump = noise3(pt.local * 0.9);
    let leaf = noise3(pt.local * 3.1 + 7.0);
    let y = clamp(pt.local.y / ${heightGuess.toFixed(1)} + 0.5, 0.0, 1.0);
    let shade = mix(0.45, 1.15, y) * (0.62 + 0.55 * clump) * (0.9 + 0.2 * leaf);
    s.color = base.color * shade;
    s.roughness = 0.92;
    return hazed(s, pt.world, 1.0);
}`;
}
function roundCrown(rx: number, ry: number, base: number, seed: number, shader: ReturnType<typeof wgsl>): Object3D {
  const { v, f } = icosphere(1);
  const rand = random(seed);
  const positions = v.map((p): V3 => { const k = 0.82 + 0.34 * rand(); return [p[0] * rx * k, base + ry + p[1] * ry * k, p[2] * rx * k]; });
  return shape(customMesh({ positions, indices: f }), { lint: false, position: boundsCenter(positions), color: "#3f6a28", material: "matte", shader });
}
function conifer(r: number, h: number, base: number, shader: ReturnType<typeof wgsl>): Object3D {
  const positions: V3[] = [], indices: number[] = [];
  const tiers = 4, sides = 7;
  for (let t = 0; t < tiers; t++) {
    const y0 = base + (h - base) * (t / (tiers + 0.6)), y1 = y0 + (h - base) * 0.5, rr = r * (1 - t * 0.2);
    const i = positions.length;
    for (let k = 0; k < sides; k++) { const a = (k / sides) * Math.PI * 2 + t * 0.4; positions.push([Math.sin(a) * rr, y0, Math.cos(a) * rr]); }
    positions.push([0, Math.min(y1, h), 0]);
    for (let k = 0; k < sides; k++) indices.push(i + k, i + sides, i + (k + 1) % sides);
    // underside, so the tiers have a lit-from-below shadowed face
    const c = positions.length; positions.push([0, y0 + 0.2, 0]);
    for (let k = 0; k < sides; k++) indices.push(i + (k + 1) % sides, c, i + k);
  }
  return shape(customMesh({ positions, indices }), { lint: false, position: boundsCenter(positions), color: "#1f4a26", material: "matte", shader });
}
function tree(kind: "round" | "round2" | "conifer" | "poplar", intensity: number): Object3D {
  const trunk = (h: number, r: number) => cylinder({ radius: r, height: h, position: [0, h / 2, 0], color: "#4a3a2a", material: "matte", lint: false });
  const sh = (hg: number) => treeShader(intensity, hg);
  if (kind === "round") { return group3d([trunk(4.5, 0.3), roundCrown(4.6, 4.2, 3.2, 3, sh(12))], { lint: false }); }
  if (kind === "round2") { return group3d([trunk(3.8, 0.25), roundCrown(3.6, 3.6, 2.6, 8, sh(10))], { lint: false }); }
  if (kind === "poplar") { return group3d([trunk(2.6, 0.2), roundCrown(1.7, 7.2, 1.6, 5, sh(15))], { lint: false }); }
  return group3d([trunk(2.0, 0.2), conifer(3.0, 12, 1.6, sh(12))], { lint: false });
}

function treeline(count: number, seed: number, intensity: number): Object3D[] {
  const rand = random(seed + 7);
  const out: Record<string, Spot[]> = { round: [], round2: [], conifer: [], poplar: [] };
  const blocked = (x: number, z: number): boolean => {
    for (const l of LOTS) if (x > l.x0 - 14 && x < l.x1 + 14 && z > l.z0 - 14 && z < l.z1 + 14) return true;
    for (const [ax, az, bx, bz, w] of ROADS) {
      const pax = x - ax, paz = z - az, bax = bx - ax, baz = bz - az;
      const h = Math.max(0, Math.min(1, (pax * bax + paz * baz) / (bax * bax + baz * baz)));
      if (Math.hypot(pax - bax * h, paz - baz * h) < w + 7) return true;
    }
    return false;
  };
  let n = 0, guard = 0;
  while (n < count && guard++ < count * 40) {
    const a = rand() * Math.PI * 2, r = 300 + 300 * Math.pow(rand(), 0.85);
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    const dens = fbm(x / 90 + 3, z / 90 - 5, 3) * 0.7 + fbm(x / 400, z / 400, 2) * 0.5;
    if (dens < 0.5 + 0.25 * rand() || blocked(x, z)) continue;
    // conifers in clusters, poplars at the edge rows, the rest broadleaf
    const k = fbm(x / 160 + 40, z / 160, 2);
    const kind = k > 0.62 ? "conifer" : (r > 540 && rand() < 0.3) ? "poplar" : rand() < 0.55 ? "round" : "round2";
    out[kind].push({ pos: [x, GROUND_Y, z], yaw: rand() * 360 }); n++;
  }
  const tints = ["#ffffff", "#e9f0d8", "#c8d9a8", "#f4f0c8", "#a9c28a", "#d8e0b8", "#8fae78", "#ffe2a0"];
  return (["round", "round2", "conifer", "poplar"] as const).filter((k) => out[k].length).flatMap((k) =>
    paint(out[k], [tree(k, intensity)], { id: `trees-${k}`, seed: seed + 3, tints, scaleJitter: 0.28 }));
}

// ---------------------------------------------------------------------------------------------
// The town
function townShader(intensity: number) {
  return wgsl`${hazeWgsl(intensity, 4200)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let nrm = pt.normal;
    var c = base.color;
    if (abs(nrm.y) < 0.6) {
        let u = select(pt.local.x, pt.local.z, abs(nrm.x) > abs(nrm.z));
        let cell = vec2f(u / 3.2, pt.local.y / 3.4);
        let f = fract(cell);
        let win = smoothstep(0.18, 0.24, f.x) * (1.0 - smoothstep(0.62, 0.68, f.x)) * smoothstep(0.28, 0.34, f.y) * (1.0 - smoothstep(0.7, 0.76, f.y));
        let fade = 1.0 - smoothstep(300.0, 900.0, distance(pt.world, camera_eye));
        c = mix(c, vec3f(0.05, 0.07, 0.1) * (0.6 + 0.8 * hash21(floor(cell))), win * fade * 0.8);
    }
    s.color = c * (0.9 + 0.2 * noise2(pt.world.xz * 0.2));
    s.roughness = 0.85;
    return hazed(s, pt.world, 1.0);
}`;
}
function town(intensity: number, seed: number): Object3D[] {
  const rand = random(seed + 31);
  const sh = townShader(intensity);
  const house = (w: number, d: number, h: number, wall: string, roof: string) => {
    const walls = box({ size: [w, h, d], position: [0, h / 2, 0], color: wall, material: "matte", lint: false, shader: sh });
    const rf = shape(customMesh(closed(...(() => { const p: V3[] = [[-w / 2 - 0.4, h, -d / 2 - 0.4], [w / 2 + 0.4, h, -d / 2 - 0.4], [w / 2 + 0.4, h, d / 2 + 0.4], [-w / 2 - 0.4, h, d / 2 + 0.4], [0, h + w * 0.3, -d / 2 - 0.4], [0, h + w * 0.3, d / 2 + 0.4]]; return [p, [0, 1, 4, 1, 5, 4, 1, 2, 5, 2, 3, 5, 3, 0, 4, 3, 4, 5, 0, 3, 2, 0, 2, 1]] as [V3[], number[]]; })())),
      { lint: false, position: [0, h + w * 0.1, 0], color: roof, material: "matte", shader: sh });
    return group3d([walls, rf], { lint: false });
  };
  const flat = (w: number, d: number, h: number, wall: string) => group3d([box({ size: [w, h, d], position: [0, h / 2, 0], color: wall, material: "matte", lint: false, shader: sh })], { lint: false });
  const silos = (x: number, z: number): Object3D => group3d([0, 1, 2].map((i) => cylinder({ radius: 4.2, height: 26 - i * 2, position: [i * 8.6 - 8.6, (26 - i * 2) / 2, 0], color: "#cfcbc0", material: "matte", lint: false })).concat([box({ size: [10, 34, 8], position: [0, 17, 9], color: "#a7a094", material: "matte", lint: false })]), { id: "grain", lint: false, on: [x, z], shader: sh });
  const kinds: { object: Object3D; weight: number }[] = [
    { object: house(10, 8, 5, "#d8cdb8", "#5a3a30"), weight: 6 },
    { object: house(8, 11, 4.6, "#b9c2c4", "#3d3f46"), weight: 5 },
    { object: house(12, 9, 5.5, "#d9c7a0", "#6a4036"), weight: 3 },
    { object: flat(15, 11, 7, "#b8b0a0"), weight: 2 },
    { object: flat(44, 22, 9, "#c7c9c8"), weight: 1 },
    { object: flat(18, 18, 24, "#a69b8c"), weight: 0.35 },
  ];
  const spots: Spot[] = [];
  const clusters: [number, number, number, number][] = [[980, 1020, 420, 300], [-720, -1350, 380, 280], [1500, -400, 260, 200], [-1250, 700, 300, 220]];
  for (const [cx, cz, hx, hz] of clusters) {
    for (let x = -hx; x < hx; x += 26) for (let z = -hz; z < hz; z += 30) {
      const fall = 1 - Math.hypot(x / hx, z / hz);
      if (fall < 0.05 || rand() > 0.35 + fall * 0.7) continue;
      if (vnoise((x + cx) / 120, (z + cz) / 120) < 0.28) continue;   // gaps: parks and fields
      spots.push({ pos: [cx + x + (rand() - 0.5) * 8, GROUND_Y, cz + z + (rand() - 0.5) * 8], yaw: Math.round(rand() * 2) * 90 + (rand() - 0.5) * 6 });
    }
  }
  const objs = paint(spots, kinds, { id: "town", seed: seed + 9, tints: ["#ffffff", "#f0e8dc", "#e0e4e8", "#f4e0d0", "#e8ecd8"], scaleJitter: 0.18 });
  // Landmarks, one of each.
  const water = (id: string, x: number, z: number): Object3D => {
    const legs = [[-4, -4], [4, -4], [-4, 4], [4, 4]].map(([lx, lz]) => cylinder({ radius: 0.35, height: 24, position: [lx, 12, lz], color: "#8a8f94", material: "metal", lint: false }));
    return group3d([...legs,
      cylinder({ radius: 7.2, height: 9, position: [0, 28.5, 0], color: "#b9c4cc", material: "glossy", lint: false }),
      cone({ radius: 7.6, height: 4, position: [0, 35, 0], color: "#9fa9b0", material: "glossy", lint: false }),
      cylinder({ radius: 0.12, height: 6, position: [0, 39, 0], color: "#7a7f84", material: "metal", lint: false })], { id, lint: false, on: [x, z], shader: sh });
  };
  const church = (x: number, z: number): Object3D => group3d([
    box({ size: [12, 11, 26], position: [0, 5.5, 0], color: "#d8d0c0", material: "matte", lint: false }),
    box({ size: [6, 18, 6], position: [0, 9, 14], color: "#d8d0c0", material: "matte", lint: false }),
    cone({ radius: 4.6, height: 14, position: [0, 25, 14], color: "#4a4e56", material: "matte", lint: false })], { id: "church", lint: false, on: [x, z], rotate: [0, 20, 0], shader: sh });
  const mast = (x: number, z: number): Object3D => cylinder({ id: "mast", radius: 0.45, height: 120, color: "#b24a3a", material: "matte", lint: false, on: [x, z] });
  return [...objs, water("water-tower-a", 1010, 1090), water("water-tower-b", -760, -1380), church(940, 940), silos(1580, -360), mast(-1050, 1180)];
}

// ---------------------------------------------------------------------------------------------
// Utility poles with wires
function poleSpan(span: number): Object3D {
  const pole = cylinder({ radius: 0.15, height: 10.8, position: [0, 5.4, 0], color: "#4a3a2c", material: "matte", lint: false });
  const arm = box({ size: [0.14, 0.14, 2.5], position: [0, 10.2, 0], color: "#4a3a2c", material: "matte", lint: false });
  const wires: V3[] = [], idx: number[] = [];
  const seg = 8;
  for (const wz of [-0.95, 0, 0.95]) {
    const base = wires.length;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, x = t * span, y = 10.35 - 1.1 * 4 * t * (1 - t);
      wires.push([x, y + 0.02, wz], [x, y - 0.02, wz], [x + 0, y, wz - 0.02], [x, y, wz + 0.02]);
    }
    for (let i = 0; i < seg; i++) {
      const a = base + i * 4, b = a + 4;
      idx.push(a, b, a + 2, a + 2, b, b + 2, a + 2, b + 2, a + 1, a + 1, b + 2, b + 1, a, a + 3, b, b, a + 3, b + 3, a + 3, a + 1, b + 3, b + 3, a + 1, b + 1);
    }
  }
  const wire = shape(customMesh({ positions: wires, indices: idx }), { lint: false, position: boundsCenter(wires), color: "#17181a", material: "matte", castShadow: false });
  return group3d([pole, arm, wire], { lint: false });
}
function poles(): Object3D[] {
  const spots: Spot[] = [];
  for (let x = -900; x < 900; x += 45) spots.push({ pos: [x, GROUND_Y, 432], yaw: 0 });
  // Along the west and east roads, running in +Z.
  for (let z = -900; z < 420; z += 45) { spots.push({ pos: [-492, GROUND_Y, z], yaw: -90 }); spots.push({ pos: [532, GROUND_Y, z], yaw: -90 }); }
  return paint(spots, [poleSpan(45)], { id: "poles", yawJitter: 0 });
}

// ---------------------------------------------------------------------------------------------
/**
 * The land: ground (a 3.1 km disc with fields far out, mown infield, roads and parking lots
 * painted on it), parked cars, lot lamps, an embankment under banked turns, a treeline ring
 * 300–600 m out, hills on the horizon, an invented town with water towers, and utility poles.
 */
export function landscape(options: LandscapeOptions = {}): Object3D[] {
  const o = options.oval ?? { straight: 260, radius: 90, width: 20 };
  const track = options.track ?? oval({ id: "speedway-embankment", ...o, banking: 16 });
  const k = options.intensity ?? 1, seed = options.seed ?? 1;
  const g = discMesh(GROUND_R, [60, 140, 260, 420, 640, 900, 1200, GROUND_R], 160);
  const ground = shape(customMesh({ positions: g.positions, indices: g.indices }), {
    id: "ground", position: [0, GROUND_Y, 0], color: "#2a4a18", material: "matte", castShadow: false, lint: false, shader: groundShader(o, k),
  });
  const h = hillsMesh();
  const hills = shape(customMesh({ positions: h.positions, indices: h.indices }), {
    id: "hills", position: boundsCenter(h.positions), color: "#2d4a22", material: "matte", castShadow: false, lint: false,
    shader: wgsl`${hazeWgsl(k, 3300)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let w = pt.world.xz;
    let forest = smoothstep(0.42, 0.62, noise2(w / 260.0 + 4.0));
    let field = mix(vec3f(0.12, 0.17, 0.05), vec3f(0.22, 0.2, 0.08), noise2(w / 140.0));
    var c = mix(field, vec3f(0.04, 0.085, 0.03), forest) * (0.85 + 0.3 * noise2(w / 35.0));
    c = mix(c, vec3f(0.15, 0.13, 0.09), smoothstep(0.78, 0.55, pt.normal.y));   // steep: bare
    s.color = c;
    s.roughness = 0.95;
    return hazed(s, pt.world, 1.0);
}` });
  const bank = embankment(track, o);
  const no = new Set(options.without ?? []);
  return [ground, ...(bank ? [bank] : []), ...(no.has("hills") ? [] : [hills]),
    ...(no.has("cars") ? [] : [...parkedCars(options.parked ?? 0.6, seed), ...lotLamps()]),
    ...(no.has("trees") ? [] : treeline(options.trees ?? 2600, seed, k)), ...(no.has("town") ? [] : town(k, seed)), ...(no.has("poles") ? [] : poles())];
}

/** Stage `fog` for gentle aerial perspective: a thin haze that thins with height and catches the low sun. */
export function atmosphere(options: { density?: number } = {}): { density: number; color: [number, number, number]; anisotropy: number; radius: number; center: [number, number, number]; shader: ReturnType<typeof wgsl> } {
  return {
    density: options.density ?? 0.00007, color: [0.86, 0.9, 1.0], anisotropy: 0.55, radius: 3200, center: [0, 0, 0],
    shader: wgsl`fn fog_density(p: vec3f, t: f32) -> f32 { return exp(-max(p.y, 0.0) / 220.0); }`,
  };
}
// rev
