/**
 * smoke: a 2D incompressible fluid (ink in water) on a grid, solved on the GPU.
 *
 * Method: "stable fluids" (Stam 1999) on a staggered (MAC) grid, one round per substep:
 *   1. forces    buoyancy and drift forces on the ink (the ink rises, and pushes the water)
 *   2. sources   emit ink in the source disks; ink inside the obstacle is removed
 *   3. curl      vorticity of the velocity (cell centers)
 *   4. confine   vorticity confinement: pushes swirls back up, so eddies do not smear out
 *   5. advect    semi-Lagrangian: each face and cell traces back along the velocity and samples the old value
 *   6. divergence of the advected velocity
 *   7. project   Jacobi relaxation of the pressure equation (pairs of passes, ping-pong buffers),
 *                then subtract the pressure gradient from every face, so the velocity is divergence-free
 *   8. ink       advect the ink along the projected velocity
 *
 * Storage: velocity is a vec2 per cell. x is the u component on the cell's LEFT face (between x-1 and x),
 * y is the v component on its TOP face (between y-1 and y). The grid is GW x GH cells with cell (x, y) at
 * integer coordinates and y pointing down. Left, right and bottom are no-slip walls; the top is open
 * (pressure 0 above it, so the fluid can leave). The obstacle is a disc: faces touching it are zero, and
 * its cells have a solid (zero-flux) boundary.
 *
 * Every invocation writes only its own element. Where a pass reads a field, that field is not written in
 * the same pass, so the result is the same on every run.
 */
import {
  buffer, compute, image, repeat, rgb, simulate, wgsl, type Buf, type Tex,
} from "scenewright/std";

/** One ink source: a disc that emits ink of its own color, and a force that carries that ink. */
export interface SmokeSource {
  /** Center as fractions of the grid: [0, 0] top-left, [1, 1] bottom-right. */
  at: [number, number];
  /** Radius as a fraction of the grid height (e.g. 0.035). */
  radius: number;
  /** The ink's color (sRGB hex). Inks mix like real inks: their colors multiply where they overlap. */
  color: string;
  /** Ink emitted per second at the center of the disc (1 is a strong color). Default 1.2. */
  strength?: number;
  /** Horizontal and vertical acceleration of this ink, in grid cells per second squared: [right, down].
   *  Carries the ink and the water around it. Default [0, 0]. */
  drift?: [number, number];
}

export interface SmokeOptions {
  /** Node id; buffers are named from it (`<id>_vel`, `<id>_dye`, `<id>_pres`, `<id>_div`, `<id>_divAfter`). Default "smoke". */
  id?: string;
  /** Output picture size in pixels. Default [1920, 1080]. */
  size?: [number, number];
  /** Simulation grid in cells, at least 256 x 144. Default [512, 288]. */
  grid?: [number, number];
  /** Between 1 and 4 ink sources. Each one gets its own ink channel. */
  sources: SmokeSource[];
  /** A solid disc the fluid flows around. Default: none. */
  obstacle?: { center: [number, number]; radius: number };
  /** Solver rounds per video frame (time step = 1 / (fps * substeps)). Default 2. */
  substeps?: number;
  /** Jacobi pressure iterations per round (even). More means less divergence left. Default 120. */
  pressureIterations?: number;
  /** Upward acceleration per unit of ink, in cells per second squared. Default 30. */
  buoyancy?: number;
  /** Vorticity confinement strength (0 = off). Default 2. */
  vorticity?: number;
  /** Velocity kept per round (1 = no loss). Default 0.998. */
  velocityKeep?: number;
  /** Ink kept per round (1 = no loss). Default 0.9995. */
  inkKeep?: number;
  /** The paper the ink is seen against (sRGB hex). Default "#f2f1ec". */
  paper?: string;
}

/** The simulation's buffers, returned so other nodes (`sw table`) can read them. */
export interface SmokeBuffers {
  vel: Buf;
  dye: Buf;
  pres: Buf;
  div: Buf;
  divAfter: Buf;
  curl: Buf;
}

const MAX_SOURCES = 4;
const CHANNEL = ["x", "y", "z", "w"] as const;

/** A number as a WGSL float literal. */
function f(n: number): string {
  return Number.isInteger(n) ? `${n}.0` : n.toFixed(5);
}

/** Absorption per ink channel from its linear color: -ln(c). A white ink absorbs nothing. */
function absorption(hex: string): number[] {
  return rgb(hex).slice(0, 3).map((v) => -Math.log(Math.max(v, 1e-3)));
}

/** Helpers that read a velocity buffer `b`: uat (zero outside the grid), bil (bilinear), fieldv (velocity at a point). */
function velocityHelpers(b: string): string {
  return `
fn uat(x: i32, y: i32) -> vec2f {
    if (!inside(x, y)) { return vec2f(0.0); }
    return ${b}[cell(x, y)];
}
fn bil(q0: vec2f) -> vec2f {
    let q = clamp(q0, vec2f(0.0), vec2f(f32(GW) - 1.001, f32(GH) - 1.001));
    let i0 = vec2i(floor(q));
    let t = q - vec2f(i0);
    let a = ${b}[cell(i0.x, i0.y)];
    let c = ${b}[cell(i0.x + 1, i0.y)];
    let d = ${b}[cell(i0.x, i0.y + 1)];
    let e = ${b}[cell(i0.x + 1, i0.y + 1)];
    return mix(mix(a, c, t.x), mix(d, e, t.x), t.y);
}
fn fieldv(P: vec2f) -> vec2f {
    return vec2f(bil(P + vec2f(0.5, 0.0)).x, bil(P + vec2f(0.0, 0.5)).y);
}`;
}

/**
 * Simulate ink plumes in a 2D fluid and return a picture of them.
 *
 * The result is the picture of the ink on paper, the size of `size` (default 1920 x 1080). Build it inside
 * `video(…, build)`. Each video frame is a step of the same simulation, so any frame can be requested in any
 * order and gives the same pixels.
 *
 * @example
 * ```ts
 * const plume = smokeFluid({
 *   sources: [
 *     { at: [0.3, 0.97], radius: 0.035, color: "#ff7a2b", drift: [40, 0] },
 *     { at: [0.7, 0.97], radius: 0.035, color: "#2bd4ff", drift: [-40, 0] },
 *   ],
 *   obstacle: { center: [0.5, 0.55], radius: 0.11 },
 * });
 * ```
 */
export function smokeFluid(options: SmokeOptions): Tex {
  return smokeFluidWithBuffers(options).picture;
}

/** Same as smokeFluid, and also returns the simulation buffers (for `sw table --node <id>_vel` and so on). */
export function smokeFluidWithBuffers(options: SmokeOptions): { picture: Tex; buffers: SmokeBuffers } {
  const id = options.id ?? "smoke";
  const size = options.size ?? [1920, 1080];
  const [GW, GH] = options.grid ?? [512, 288];
  if (GW < 256 || GH < 144) throw new Error(`smokeFluid: grid ${GW}x${GH} is smaller than 256x144`);
  const sources = options.sources;
  if (sources.length < 1 || sources.length > MAX_SOURCES) {
    throw new Error(`smokeFluid: give 1 to ${MAX_SOURCES} sources (got ${sources.length})`);
  }
  const iterations = options.pressureIterations ?? 120;
  if (iterations < 2 || iterations % 2) throw new Error("smokeFluid: pressureIterations must be an even number >= 2");
  const substeps = options.substeps ?? 2;
  const buoy = options.buoyancy ?? 30;
  const vorticity = options.vorticity ?? 2;
  const velKeep = options.velocityKeep ?? 0.998;
  const inkKeep = options.inkKeep ?? 0.9995;

  const obs = options.obstacle;
  const ox = obs ? obs.center[0] * GW : -1e4;
  const oy = obs ? obs.center[1] * GH : -1e4;
  const orad = obs ? obs.radius * GH : 0;

  // Grid constants, the obstacle, and index helpers. Shared by every kernel.
  const GEOM = `
const GW: i32 = ${GW};
const GH: i32 = ${GH};
const OBS: vec2f = vec2f(${f(ox)}, ${f(oy)});
const OBS_R: f32 = ${f(orad)};
fn inside(x: i32, y: i32) -> bool { return x >= 0 && x < GW && y >= 0 && y < GH; }
fn cell(x: i32, y: i32) -> u32 { return u32(y * GW + x); }
fn xy(i: u32) -> vec2i { return vec2i(i32(i % u32(GW)), i32(i / u32(GW))); }
fn is_solid(x: i32, y: i32) -> bool {
    let d = vec2f(f32(x), f32(y)) - OBS;
    return dot(d, d) <= OBS_R * OBS_R;
}`;

  // Sources, ink and buoyancy/drift forces.
  const sourceBlocks = sources.map((s, k) => {
    const r = s.radius * GH;
    const str = s.strength ?? 1.2;
    return `
    {
        let s = vec2f(${f(s.at[0] * GW)}, ${f(s.at[1] * GH)});
        let w = 1.0 - smoothstep(${f(r * 0.5)}, ${f(r)}, length(p - s));
        d.${CHANNEL[k]} = min(d.${CHANNEL[k]} + w * ${f(str)} * sw.dt, 3.0);
    }`;
  }).join("\n");

  const driftBlocks = sources.map((s, k) => {
    const [dx, dy] = s.drift ?? [0, 0];
    if (dx === 0 && dy === 0) return "";
    const C = CHANNEL[k];
    return `
    fu += ${f(dx)} * 0.5 * (dyeAt(x - 1, y).${C} + dyeAt(x, y).${C});
    fv += ${f(dy)} * 0.5 * (dyeAt(x, y - 1).${C} + dyeAt(x, y).${C});`;
  }).join("");

  const absorb = [0, 1, 2, 3].map((k) => (sources[k] ? absorption(sources[k].color) : [0, 0, 0]));
  const paper = rgb(options.paper ?? "#f2f1ec");

  // Buffers. Velocity, pressure and ink are double-buffered where a pass reads and writes the same field.
  const N = GW * GH;
  const vel = buffer(N, { id: `${id}_vel` });
  const velScratch = buffer(N, { id: `${id}_velScratch` });
  const curl = buffer(N, { id: `${id}_curl` });
  const dye = buffer(N, { id: `${id}_dye` });
  const dyeScratch = buffer(N, { id: `${id}_dyeScratch` });
  const pres = buffer(N, { id: `${id}_pres` });
  const presScratch = buffer(N, { id: `${id}_presScratch` });
  const div = buffer(N, { id: `${id}_div` });
  const divAfter = buffer(N, { id: `${id}_divAfter` });

  const kSources = wgsl`${GEOM}
var<storage, read_write> dye: array<vec4f>;
fn step(i: u32, t: f32) {
    let c = xy(i);
    let p = vec2f(f32(c.x), f32(c.y));
    var d = dye[i];
${sourceBlocks}
    if (is_solid(c.x, c.y)) { d = vec4f(0.0); }
    dye[i] = d;
}`;

  const kForces = wgsl`${GEOM}
var<storage, read_write> vel: array<vec2f>;
var<storage, read> dye: array<vec4f>;
fn dyeAt(x: i32, y: i32) -> vec4f {
    if (!inside(x, y)) { return vec4f(0.0); }
    return dye[cell(x, y)];
}
fn ink_sum(x: i32, y: i32) -> f32 {
    let d = dyeAt(x, y);
    return d.x + d.y + d.z + d.w;
}
fn step(i: u32, t: f32) {
    let c = xy(i);
    let x = c.x;
    let y = c.y;
    var fu = 0.0;
    var fv = -${f(buoy)} * 0.5 * (ink_sum(x, y) + ink_sum(x, y - 1));
${driftBlocks}
    vel[i] = vel[i] + vec2f(fu, fv) * sw.dt;
}`;

  const kCurl = wgsl`${GEOM}
var<storage, read_write> vel: array<vec2f>;
var<storage, read_write> curl: array<f32>;
${velocityHelpers("vel")}
fn cvel(x: i32, y: i32) -> vec2f {
    return vec2f(0.5 * (uat(x, y).x + uat(x + 1, y).x), 0.5 * (uat(x, y).y + uat(x, y + 1).y));
}
fn step(i: u32, t: f32) {
    let c = xy(i);
    let dvy_dx = cvel(c.x + 1, c.y).y - cvel(c.x - 1, c.y).y;
    let dvx_dy = cvel(c.x, c.y + 1).x - cvel(c.x, c.y - 1).x;
    curl[i] = 0.5 * (dvy_dx - dvx_dy);
}`;

  const kConfine = wgsl`${GEOM}
var<storage, read_write> src: array<vec2f>;
var<storage, read_write> curl: array<f32>;
var<storage, read_write> vel: array<vec2f>;
fn curl_at(x: i32, y: i32) -> f32 {
    if (!inside(x, y)) { return 0.0; }
    return curl[cell(x, y)];
}
fn force_at(x: i32, y: i32) -> vec2f {
    if (!inside(x, y)) { return vec2f(0.0); }
    let w = curl[cell(x, y)];
    let g = vec2f(0.5 * (abs(curl_at(x + 1, y)) - abs(curl_at(x - 1, y))),
                  0.5 * (abs(curl_at(x, y + 1)) - abs(curl_at(x, y - 1))));
    let n = g / (length(g) + 1e-4);
    return vec2f(n.y * w, -n.x * w) * ${f(vorticity)};
}
fn step(i: u32, t: f32) {
    let c = xy(i);
    let fl = force_at(c.x - 1, c.y);
    let fc = force_at(c.x, c.y);
    let ft = force_at(c.x, c.y - 1);
    let dt = sw.dt;
    let add = vec2f(0.5 * (fl.x + fc.x), 0.5 * (ft.y + fc.y)) * dt;
    vel[i] = src[i] + add;
}`;

  const kAdvectVel = wgsl`${GEOM}
var<storage, read_write> src: array<vec2f>;
var<storage, read_write> vel: array<vec2f>;
${velocityHelpers("src")}
fn step(i: u32, t: f32) {
    let c = xy(i);
    let P = vec2f(f32(c.x), f32(c.y));
    let dt = sw.dt;
    // u lives at (x - 0.5, y), v at (x, y - 0.5); trace each back along the velocity and sample the old field.
    let pu = P - vec2f(0.5, 0.0);
    let pv = P - vec2f(0.0, 0.5);
    let bu = pu - dt * fieldv(pu);
    let bv = pv - dt * fieldv(pv);
    var u = bil(bu + vec2f(0.5, 0.0)).x * ${f(velKeep)};
    var v = bil(bv + vec2f(0.0, 0.5)).y * ${f(velKeep)};
    if (c.x == 0 || is_solid(c.x, c.y) || is_solid(c.x - 1, c.y)) { u = 0.0; }
    if (is_solid(c.x, c.y) || is_solid(c.x, c.y - 1)) { v = 0.0; }
    vel[i] = vec2f(u, v);
}`;

  const kDivergence = wgsl`${GEOM}
var<storage, read_write> vel: array<vec2f>;
var<storage, read_write> dv: array<f32>;
${velocityHelpers("vel")}
fn step(i: u32, t: f32) {
    let c = xy(i);
    let here = uat(c.x, c.y);
    dv[i] = (uat(c.x + 1, c.y).x - here.x) + (uat(c.x, c.y + 1).y - here.y);
}`;

  // Pressure: 0 above the top edge (open), the cell's own value at the other walls and inside the obstacle.
  const kJacobi = wgsl`${GEOM}
var<storage, read_write> src: array<f32>;
var<storage, read_write> dst: array<f32>;
var<storage, read_write> dv: array<f32>;
fn p_at(x: i32, y: i32, c: f32) -> f32 {
    if (y < 0) { return 0.0; }
    if (!inside(x, y) || is_solid(x, y)) { return c; }
    return src[cell(x, y)];
}
fn step(i: u32, t: f32) {
    let c = xy(i);
    if (is_solid(c.x, c.y)) { dst[i] = 0.0; return; }
    let p0 = src[i];
    let s = p_at(c.x - 1, c.y, p0) + p_at(c.x + 1, c.y, p0) + p_at(c.x, c.y - 1, p0) + p_at(c.x, c.y + 1, p0);
    dst[i] = 0.25 * (s - dv[i]);
}`;

  const kSubtract = wgsl`${GEOM}
var<storage, read_write> vel: array<vec2f>;
var<storage, read_write> src: array<f32>;
fn step(i: u32, t: f32) {
    let c = xy(i);
    let x = c.x;
    let y = c.y;
    let p0 = src[i];
    var v = vel[i];
    // u on the left face: between (x-1, y) and (x, y)
    if (x == 0 || is_solid(x, y) || is_solid(x - 1, y)) {
        v.x = 0.0;
    } else {
        v.x = v.x - (p0 - src[cell(x - 1, y)]);
    }
    // v on the top face: between (x, y-1) and (x, y); above the top row the pressure is 0
    if (is_solid(x, y) || (y > 0 && is_solid(x, y - 1))) {
        v.y = 0.0;
    } else if (y == 0) {
        v.y = v.y - p0;
    } else {
        v.y = v.y - (p0 - src[cell(x, y - 1)]);
    }
    vel[i] = v;
}`;

  const kAdvectInk = wgsl`${GEOM}
var<storage, read_write> vel: array<vec2f>;
var<storage, read_write> src: array<vec4f>;
var<storage, read_write> dst: array<vec4f>;
${velocityHelpers("vel")}
fn inkbil(q0: vec2f) -> vec4f {
    let q = clamp(q0, vec2f(0.0), vec2f(f32(GW) - 1.001, f32(GH) - 1.001));
    let i0 = vec2i(floor(q));
    let t = q - vec2f(i0);
    let a = src[cell(i0.x, i0.y)];
    let c = src[cell(i0.x + 1, i0.y)];
    let d = src[cell(i0.x, i0.y + 1)];
    let e = src[cell(i0.x + 1, i0.y + 1)];
    return mix(mix(a, c, t.x), mix(d, e, t.x), t.y);
}
fn step(i: u32, t: f32) {
    let c = xy(i);
    let P = vec2f(f32(c.x), f32(c.y));
    let back = P - sw.dt * fieldv(P);
    var d = inkbil(back) * ${f(inkKeep)};
    if (is_solid(c.x, c.y)) { d = vec4f(0.0); }
    dst[i] = d;
}`;

  const kCopyInk = wgsl`
var<storage, read_write> src: array<vec4f>;
var<storage, read_write> dst: array<vec4f>;
fn step(i: u32, t: f32) { dst[i] = src[i]; }`;

  // The picture: bilinear read of the ink, Beer-Lambert absorption for each ink, then the obstacle on top.
  const absWgsl = absorb.map((a, k) => `const ABS${k}: vec3f = vec3f(${f(a[0])}, ${f(a[1])}, ${f(a[2])});`).join("\n");
  const kRender = wgsl`${GEOM}
var<storage, read> dye: array<vec4f>;
${absWgsl}
const PAPER: vec3f = vec3f(${f(paper[0])}, ${f(paper[1])}, ${f(paper[2])});
fn ink_at(x: i32, y: i32) -> vec4f {
    return dye[cell(clamp(x, 0, GW - 1), clamp(y, 0, GH - 1))];
}
fn image(uv: vec2f) -> vec4f {
    let q = clamp(uv * vec2f(f32(GW), f32(GH)) - vec2f(0.5), vec2f(0.0), vec2f(f32(GW) - 1.001, f32(GH) - 1.001));
    let i0 = vec2i(floor(q));
    let t = q - vec2f(i0);
    let c = mix(mix(ink_at(i0.x, i0.y), ink_at(i0.x + 1, i0.y), t.x),
                mix(ink_at(i0.x, i0.y + 1), ink_at(i0.x + 1, i0.y + 1), t.x), t.y);
    let opt = c.x * ABS0 + c.y * ABS1 + c.z * ABS2 + c.w * ABS3;
    var col = PAPER * exp(-opt);
    let dd = length(q - OBS);
    if (dd < OBS_R + 1.0 && OBS_R > 0.0) {
        // A dome: the disc's surface normal from its height over the grid; smooth, no seam at the center.
        let edge = smoothstep(OBS_R - 0.5, OBS_R + 0.5, dd);
        let r = clamp(dd / OBS_R, 0.0, 1.0);
        let n = normalize(vec3f((q - OBS) / OBS_R, sqrt(max(1.0 - r * r, 0.05))));
        let l = normalize(vec3f(-0.5, -0.6, 0.8));
        let diff = max(dot(n, l), 0.0);
        let h = normalize(l + vec3f(0.0, 0.0, 1.0));
        let spec = pow(max(dot(n, h), 0.0), 40.0);
        let steel = vec3f(0.07, 0.075, 0.09) + vec3f(0.22, 0.23, 0.26) * diff + vec3f(0.5) * spec;
        col = mix(steel, col, edge);
    }
    return vec4f(col, 1.0);
}`;

  simulate({ substeps }, () => {
    compute(kSources, { bind: { dye } });
    compute(kForces, { bind: { vel, dye } });
    compute(kCurl, { bind: { vel, curl } });
    compute(kConfine, { bind: { src: vel, curl, vel: velScratch } });
    compute(kAdvectVel, { bind: { src: velScratch, vel } });
    compute(kDivergence, { bind: { vel, dv: div } });
    repeat(iterations / 2, () => {
      compute(kJacobi, { bind: { src: pres, dst: presScratch, dv: div } });
      compute(kJacobi, { bind: { src: presScratch, dst: pres, dv: div } });
    });
    compute(kSubtract, { bind: { vel, src: pres } });
    compute(kDivergence, { bind: { vel, dv: divAfter } });
    compute(kAdvectInk, { bind: { vel, src: dye, dst: dyeScratch } });
    compute(kCopyInk, { bind: { src: dyeScratch, dst: dye } });
  });

  const picture = image(kRender, { id: `${id}_picture`, size, bind: { dye } });
  return { picture, buffers: { vel, dye, pres, div, divAfter, curl } };
}
