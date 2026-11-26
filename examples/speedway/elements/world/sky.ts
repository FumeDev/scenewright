// The sky of the speedway: an equirectangular, scene-linear panorama (longitude across, latitude
// down, +Z in the middle — the layout environment() takes).
//
//  * Atmosphere: single scattering through a spherical Rayleigh + Mie atmosphere, integrated per
//    pixel. Blue overhead, the long path at the horizon turns the light orange, a Mie aureole
//    around the sun.
//  * Clouds: a cumulus slab (1.8–3.5 km) ray-marched with fbm density and a light march toward
//    the low sun (forward-scattering phase for bright rims, powder + multiple-scatter fudge for
//    the dark, blue-lit undersides), and a thin high altostratus sheet streaked toward the sun.
//
// Units: the sun the stage draws gets `sunLook()` (color + intensity 1 = the sun this panorama
// was integrated for). Scale `environment(sky(), { intensity })` and `sun.intensity` together.
import { image, wgsl, type Tex } from "scenewright/std";

/** The sun of this film, as the stage's `sun` option. Azimuth -55 degrees, elevation 14. */
export const SUN_AZIMUTH = -55;
export const SUN_ELEVATION = 14;
/** Extraterrestrial sun irradiance the panorama is integrated with (white). */
const E0 = 3.95;

// Rayleigh/Mie coefficients (per meter), scale heights.
// (A touch denser than Earth's air, 1.35x: bluer overhead, a redder sun at 14 degrees.)
const BR: [number, number, number] = [5.8e-6 * 1.35, 13.5e-6 * 1.35, 33.1e-6 * 1.35];
const BM = 21e-6, HR = 8000, HM = 1200;
const RE = 6360e3, RA = 6420e3;

/** Transmittance of the atmosphere for a ray from the ground toward the sun (analytic, same integral as the kernel). */
function sunTransmittance(elevationDeg: number, haze: number): [number, number, number] {
  const el = (elevationDeg * Math.PI) / 180;
  const sd = [Math.cos(el), Math.sin(el)];
  const o = [0, RE + 2];
  const b = o[0] * sd[0] + o[1] * sd[1], c = o[0] * o[0] + o[1] * o[1] - RA * RA;
  const t1 = -b + Math.sqrt(b * b - c);
  const N = 200;
  let odR = 0, odM = 0;
  for (let i = 0; i < N; i++) {
    const t = ((i + 0.5) / N) * t1;
    const h = Math.hypot(o[0] + sd[0] * t, o[1] + sd[1] * t) - RE;
    odR += Math.exp(-h / HR) * (t1 / N);
    odM += Math.exp(-h / HM) * (t1 / N);
  }
  return BR.map((br) => Math.exp(-(br * odR + 1.11 * BM * haze * odM))) as [number, number, number];
}

const toSrgbHex = (lin: number[]): string => {
  const m = Math.max(...lin);
  return "#" + lin.map((v) => {
    const x = v / m;
    const s = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(1, s)) * 255).toString(16).padStart(2, "0");
  }).join("");
};

/**
 * The stage `sun` option that matches `sky()`: `sun: sunLook()`, `environment: environment(sky(), { intensity: k })`.
 * `intensity` multiplies the sun (the stage multiplies by 3); give the environment the same factor.
 */
export function sunLook(intensity = 1, haze = 2.0): { azimuth: number; elevation: number; intensity: number; color: string } {
  const t = sunTransmittance(SUN_ELEVATION, haze);
  const peak = Math.max(...t);
  // The stage's sun color is 3 x color x intensity; the panorama's sun at the ground is E0 x t.
  return { azimuth: SUN_AZIMUTH, elevation: SUN_ELEVATION, intensity: intensity * (E0 * peak) / 3, color: toSrgbHex(t) };
}

export interface SkyOptions {
  /** Panorama size. Default [4096, 2048] (a full-frame sky at 1080p needs it); [2048, 1024] is 4x cheaper for drafts. */
  size?: [number, number];
  /** Mie haze multiplier (1 = clear, 2 default, 3 = dusty). */
  haze?: number;
  /** 0–1: how much of the sky the cumulus fill. Default 0.38. */
  cover?: number;
  /** Paint a sun disk into the panorama. Leave false when the stage has a `sun` (it draws its own disk and would double the light). */
  disk?: boolean;
  /** Changes the cloud pattern. */
  seed?: number;
  id?: string;
}

const KERNEL = wgsl`
struct Params { sun: vec3f, e0: f32, haze: f32, cover: f32, disk: f32, seed: f32, tsun: vec3f, pad: f32 }
const PI: f32 = 3.14159265;
const RE: f32 = ${RE.toFixed(1)};
const RA: f32 = ${RA.toFixed(1)};
const HR: f32 = ${HR.toFixed(1)};
const HM: f32 = ${HM.toFixed(1)};
const BR: vec3f = vec3f(${BR[0]}, ${BR[1]}, ${BR[2]});
const BM0: f32 = ${BM};
const CB: f32 = 1800.0;     // cumulus base
const CT: f32 = 1800.0;     // cumulus thickness

fn rs(o: vec3f, d: vec3f, r: f32) -> vec2f {
    let b = dot(o, d);
    let c = dot(o, o) - r * r;
    let h = b * b - c;
    if (h < 0.0) { return vec2f(-1.0); }
    let s = sqrt(h);
    return vec2f(-b - s, -b + s);
}
fn hg(c: f32, g: f32) -> f32 {
    let g2 = g * g;
    return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5));
}
// Optical depth (rayleigh, mie) from p toward direction sd to the top of the atmosphere.
fn sun_depth(p: vec3f, sd: vec3f) -> vec2f {
    let t1 = rs(p, sd, RA).y;
    var od = vec2f(0.0);
    let dt = t1 / 8.0;
    for (var i = 0; i < 8; i++) {
        let pos = p + sd * (dt * (f32(i) + 0.5));
        let h = max(length(pos) - RE, 0.0);
        od += vec2f(exp(-h / HR), exp(-h / HM)) * dt;
    }
    return od;
}
fn trans(od: vec2f, haze: f32) -> vec3f {
    return exp(-(BR * od.x + 1.11 * BM0 * haze * od.y));
}
// Single-scattered sky radiance seen from the ground along d (d.y >= 0), sun direction sd.
fn atmo(d: vec3f, sd: vec3f, haze: f32, e0: f32) -> vec3f {
    let o = vec3f(0.0, RE + 2.0, 0.0);
    let t1 = rs(o, d, RA).y;
    let mu = dot(d, sd);
    let phR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
    let phM = mix(hg(mu, 0.76), hg(mu, 0.93), 0.25);
    let BM = BM0 * haze;
    var odv = vec2f(0.0);
    var sumR = vec3f(0.0);
    var sumM = vec3f(0.0);
    let N = 24;
    for (var i = 0; i < N; i++) {
        let u0 = f32(i) / f32(N);
        let u1 = f32(i + 1) / f32(N);
        let ta = t1 * u0 * u0;
        let tb = t1 * u1 * u1;
        let pos = o + d * (0.5 * (ta + tb));
        let dt = tb - ta;
        let h = max(length(pos) - RE, 0.0);
        let dens = vec2f(exp(-h / HR), exp(-h / HM)) * dt;
        odv += dens;
        let ld = sun_depth(pos, sd);
        let att = exp(-(BR * (odv.x + ld.x) + 1.11 * BM * (odv.y + ld.y)));
        sumR += att * dens.x;
        sumM += att * dens.y;
    }
    let ms = e0 * 0.022 * vec3f(0.55, 0.75, 1.0) * (0.45 + 1.2 * pow(1.0 - d.y, 4.0));
    return e0 * (sumR * BR * phR + sumM * BM * phM) + ms;
}

fn fbm3(p: vec3f, oct: i32) -> f32 {
    var sum = 0.0;
    var amp = 0.5;
    var q = p;
    for (var i = 0; i < oct; i++) {
        sum += amp * noise3(q);
        q = q * 2.03 + vec3f(11.3, 5.7, 17.1);
        amp *= 0.5;
    }
    return sum / (1.0 - pow(0.5, f32(oct)));
}

// Cumulus density (per meter) at p, with p.y the height above the ground.
fn cumulus(p: vec3f, oct: i32, p_cover: f32, seed: f32) -> f32 {
    let h = (p.y - CB) / CT;
    if (h < 0.0 || h > 1.0) { return 0.0; }
    let cell = fbm2(p.xz / 11000.0 + vec2f(seed * 3.1, 3.7), 3);
    let c = smoothstep(0.32, 0.68, cell + (p_cover - 0.5) * 0.9);
    let top = mix(0.3, 1.0, c * c);
    let profile = smoothstep(0.0, 0.07, h) * (1.0 - smoothstep(top * 0.55, top, h));
    let q = p / 1000.0 + vec3f(seed * 7.0, 0.0, 0.0);
    // Billows: noise squashed in the vertical, plus a coarser carving of the upper part.
    let shape = fbm3(q * vec3f(1.0, 1.5, 1.0), oct);
    let thr = mix(0.62, 0.40, c);
    let d = shape * profile - thr * profile * 0.9 - 0.02;
    return clamp(d * 5.0, 0.0, 1.0) * 0.011;
}

// Light reaching a cloud point from the sun, with a multiple-scatter fudge: three octaves of
// scattering, each with less extinction and a rounder phase.
fn cloud_light(p: vec3f, sd: vec3f, mu: f32, sun_col: vec3f, p_cover: f32, seed: f32) -> vec3f {
    var tau = 0.0;
    var s = 80.0;
    var x = 0.0;
    for (var i = 0; i < 6; i++) {
        x += s * 0.5;
        tau += cumulus(p + sd * x, 2, p_cover, seed) * s;
        x += s * 0.5;
        s *= 2.0;
    }
    var e = 0.0;
    var a = 1.0;
    var b = 1.0;
    var gg = 0.62;
    for (var o = 0; o < 3; o++) {
        let ph = mix(hg(mu, gg), hg(mu, -0.25 * gg), 0.3) * 4.0 * PI;
        e += a * ph * exp(-tau * b);
        a *= 0.5; b *= 0.4; gg *= 0.6;
    }
    return sun_col * e;
}

struct Cloud { rgb: vec3f, alpha: f32, dist: f32 }
fn clouds(d: vec3f, sd: vec3f, sun_col: vec3f, amb_up: vec3f, amb_dn: vec3f, p_cover: f32, seed: f32) -> Cloud {
    var out: Cloud;
    out.rgb = vec3f(0.0); out.alpha = 0.0; out.dist = 1e5;
    if (d.y < 0.012) { return out; }
    let t0 = CB / d.y;
    let t1 = min((CB + CT) / d.y, t0 + 14000.0);
    let N = 44;
    let dt = (t1 - t0) / f32(N);
    let mu = dot(d, sd);
    var T = 1.0;
    var acc = vec3f(0.0);
    var dsum = 0.0; var wsum = 0.0;
    let jit = fract(sin(dot(d.xz, vec2f(12.9898, 78.233))) * 43758.5);
    for (var i = 0; i < N; i++) {
        let t = t0 + (f32(i) + jit) * dt;
        let p = d * t;
        let dens = cumulus(p, select(3, 5, t < 9000.0), p_cover, seed);
        if (dens > 0.0004) {
            let h = clamp((p.y - CB) / CT, 0.0, 1.0);
            let direct = cloud_light(p, sd, mu, sun_col, p_cover, seed);
            let amb = mix(amb_dn, amb_up, smoothstep(0.0, 0.9, h)) * (0.4 + 0.6 * smoothstep(0.0, 0.7, h));
            let powder = 1.0 - 0.6 * exp(-dens * dt * 120.0);
            let L = (direct * powder + amb) ;
            let ext = dens * dt;
            let tr = exp(-ext);
            acc += T * (1.0 - tr) * L;
            dsum += T * (1.0 - tr) * t; wsum += T * (1.0 - tr);
            T *= tr;
            if (T < 0.01) { break; }
        }
    }
    out.rgb = acc;
    out.alpha = 1.0 - T;
    out.dist = select(1e5, dsum / wsum, wsum > 0.0);
    return out;
}

// Altostratus: a thin sheet at 7 km, stretched into streaks, lit from below by the low sun.
fn strato_dens(xz: vec2f, seed: f32) -> f32 {
    let q = vec2f(xz.x / 7000.0, xz.y / 2600.0) + vec2f(seed * 5.0, 1.3);
    let a = fbm2(q, 5);
    let big = fbm2(xz / 26000.0 + 9.0, 3);
    return clamp((a - 0.42 + (big - 0.5) * 0.7) * 3.2, 0.0, 1.0);
}

fn dir_of(uv: vec2f) -> vec3f {
    let lon = (uv.x - 0.5) * 2.0 * PI;
    let lat = uv.y * PI;
    return vec3f(sin(lon) * sin(lat), cos(lat), cos(lon) * sin(lat));
}

fn image(uv: vec2f, p: Params) -> vec4f {
    let dd = dir_of(uv);
    let sd = normalize(p.sun);
    let up = max(dd.y, 0.0);
    // Below the horizon the panorama is the ground, lit warm by the same sun; above, the atmosphere.
    let dh = normalize(vec3f(dd.x, max(dd.y, 0.0004), dd.z));
    let sky = atmo(dh, sd, p.haze, p.e0);
    let zen = atmo(vec3f(0.0, 1.0, 0.0), sd, p.haze, p.e0);

    // Sunlight at cloud level, and the ambient light of a cloud (sky from above, warm ground from below).
    let od_c = sun_depth(vec3f(0.0, RE + 2400.0, 0.0), sd);
    let sun_c = p.e0 * trans(od_c, p.haze);
    let amb_up = zen * 1.2 + sky * 0.10;
    let hor = atmo(normalize(vec3f(sd.x, 0.03, sd.z)), sd, p.haze, p.e0);
    let amb_dn = hor * 0.04 + zen * 0.10 + p.tsun * p.e0 * 0.006;

    var col = sky;
    if (dd.y > 0.0) {
        // High sheet.
        let ts = 7200.0 / dd.y;
        let ps = dd * ts;
        let ds = strato_dens(ps.xz, p.seed);
        let toward = normalize(vec2f(sd.x, sd.z)) * 900.0;
        let ds2 = strato_dens(ps.xz + toward, p.seed);
        let od_s = sun_depth(vec3f(0.0, RE + 7200.0, 0.0), sd);
        let sun_s = p.e0 * trans(od_s, p.haze);
        let mu = dot(dd, sd);
        let lit = clamp(1.0 + (ds - ds2) * 1.4, 0.15, 1.8);
        let tau = ds * 0.9;
        let a_s = 1.0 - exp(-tau);
        let Ls = sun_s * (0.25 + 2.2 * hg(mu, 0.7)) * lit * 0.55 + zen * 1.3 + sky * 0.18;
        let fade_s = exp(-ts / 160000.0);
        col = col * (1.0 - a_s) + mix(sky, Ls, fade_s) * a_s;

        // Cumulus.
        let c = clouds(dd, sd, sun_c, amb_up, amb_dn, p.cover, p.seed);
        let fade = exp(-c.dist / 17000.0);
        let cl = mix(sky, c.rgb / max(c.alpha, 1e-3), fade);
        col = mix(col, cl, c.alpha);
    }
    if (dd.y <= 0.0) {
        let g = p.tsun * p.e0 * vec3f(0.060, 0.062, 0.030) * (0.55 + 0.9 * pow(max(dot(normalize(vec3f(dd.x, 0.0, dd.z)), normalize(vec3f(sd.x, 0.0, sd.z))), 0.0), 2.0));
        col = mix(sky, g, smoothstep(0.0, 0.03, -dd.y));
    }
    if (p.disk > 0.5) {
        let cd = dot(dd, sd);
        let r = 0.00465;                    // 0.267 degrees
        let k = smoothstep(cos(r * 1.15), cos(r), cd);
        col += p.e0 * p.tsun / (PI * r * r) * k;
    }
    return vec4f(col, 1.0);
}
`;

/** The sky: an equirectangular scene-linear panorama, for `environment(sky(), { intensity })` with `backdrop: true`. */
export function sky(options: SkyOptions = {}): Tex {
  const haze = options.haze ?? 2.0;
  const el = (SUN_ELEVATION * Math.PI) / 180, az = (SUN_AZIMUTH * Math.PI) / 180;
  const sun = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
  return image(KERNEL, {
    id: options.id ?? "sky",
    size: options.size ?? [4096, 2048],
    params: { sun, e0: E0, haze, cover: options.cover ?? 0.38, disk: options.disk ? 1 : 0, seed: options.seed ?? 1, tsun: sunTransmittance(SUN_ELEVATION, haze), pad: 0 },
  });
}
