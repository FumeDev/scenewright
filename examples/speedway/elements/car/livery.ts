// The livery: where every number, name and sticker sits on the body, in build coordinates
// (y from the body's bottom, nose toward +Z, driver's side +X). All brands here are invented.
import { strokeText } from "./font.ts";
import type { Decal } from "./materials.ts";
import { v3 } from "./materials.ts";
import type { V3 } from "./mesh.ts";

type Seg = [number, number, number, number];
const centered = (t: { segs: Seg[]; width: number }): Seg[] => t.segs.map(([a, b, c, d]) => [a - t.width / 2, b - 0.5, c - t.width / 2, d - 0.5]);
const text = (s: string, o: Parameters<typeof strokeText>[1] = {}) => { const t = strokeText(s, o); return { segs: centered(t), width: t.width }; };

const SIDE_R: V3 = [0, 0, -1], SIDE_L: V3 = [0, 0, 1], UP: V3 = [0, 1, 0];
const BIG = 9;

export interface LiveryOptions { paint: string; accent: string; number: number; sponsor: string; dirt: number }

const INK = "#0b0c0e", WHITE = "#f4f3ee";

/** Base colors: paint, the accent blade along each side, a pinstripe, the dark lower edge. */
export function baseWgsl(o: LiveryOptions): string {
  return `
    var c = ${v3(o.paint)};
    let side = smoothstep(0.78, 0.86, abs(p.x));
    // The blade: thin at the front fender, sweeping up and widening over the rear quarter.
    let t = smoothstep(2.1, -2.45, p.z);
    let ctr = 0.25 + 0.34 * t;
    let hw = 0.018 + 0.16 * t * t;
    let d = abs(p.y - ctr) - hw;
    let on = side * smoothstep(2.42, 2.3, p.z);
    c = mix(c, ${v3(WHITE)}, on * (1.0 - smoothstep(0.0, 0.0012, abs(d - 0.016) - 0.006)));
    c = mix(c, ${v3(o.accent)}, on * (1.0 - smoothstep(-0.0006, 0.0006, d)));
    // The same accent down the middle of the hood and roof and over the deck, as two thin stripes.
    let top = smoothstep(0.55, 0.62, p.y) * (1.0 - side);
    let sx = abs(abs(p.x) - 0.09);
    c = mix(c, ${v3(o.accent)}, top * (1.0 - smoothstep(0.016, 0.0172, sx)) * step(p.z, 2.3) * step(-2.44, p.z));
    // Dark lower edge (rocker, bumpers).
    let low = 0.115 + 0.11 * smoothstep(-1.85, -2.45, p.z);
    c = mix(c, ${v3(INK)}, 1.0 - smoothstep(low - 0.0008, low + 0.0008, p.y));
    return c;`;
}

/** Panel gaps, hood pins, the roof flaps' outlines. Returns 0–1. */
export function seamsWgsl(): string {
  return `
    var s = 0.0;
    let line = 0.0011;
    let side = step(0.84, abs(p.x));
    // Door seams (the doors are part of the body, but their outlines are pressed in).
    for (var k = 0; k < 2; k++) {
        let zz = select(-0.93, 0.93, k == 0);
        s = max(s, side * (1.0 - smoothstep(line * 0.6, line * 1.6, abs(p.z - zz))) * step(0.12, p.y) * step(p.y, 0.86));
    }
    s = max(s, side * (1.0 - smoothstep(line * 0.6, line * 1.6, abs(p.y - 0.12))) * step(abs(p.z), 0.93));
    // Bumper covers meet the fenders.
    s = max(s, side * (1.0 - smoothstep(line * 0.6, line * 1.6, abs(p.z - 2.06))) * step(p.y, 0.6));
    s = max(s, side * (1.0 - smoothstep(line * 0.6, line * 1.6, abs(p.z + 2.12))) * step(p.y, 0.86));
    // Hood: its edges along the fenders, across the nose, and the cowl.
    let top = step(0.55, p.y) * (1.0 - side);
    s = max(s, top * (1.0 - smoothstep(line * 0.6, line * 1.6, abs(abs(p.x) - 0.715))) * step(0.93, p.z) * step(p.z, 2.33));
    s = max(s, top * (1.0 - smoothstep(line * 0.6, line * 1.6, abs(p.z - 2.33))) * step(abs(p.x), 0.715));
    s = max(s, top * (1.0 - smoothstep(line * 0.6, line * 1.6, abs(p.z - 0.93))) * step(abs(p.x), 0.74));
    // Deck lid.
    s = max(s, top * (1.0 - smoothstep(line * 0.6, line * 1.6, abs(abs(p.x) - 0.74))) * step(p.z, -1.79) * step(-2.43, p.z));
    s = max(s, top * (1.0 - smoothstep(line * 0.6, line * 1.6, abs(p.z + 1.79))) * step(abs(p.x), 0.74));
    // Roof flaps: two panels near the back of the roof, splayed.
    if (p.y > 1.15) {
        for (var k = 0; k < 2; k++) {
            let sg = select(-1.0, 1.0, k == 0);
            let q0 = vec2f(p.x - sg * 0.24, p.z + 0.74);
            let a = sg * 0.14;
            let q = vec2f(q0.x * cos(a) - q0.y * sin(a), q0.x * sin(a) + q0.y * cos(a));
            let d = abs(c_rbox(q, vec2f(0.15, 0.13), 0.01));
            s = max(s, 1.0 - smoothstep(line * 0.6, line * 1.6, d));
            // The hinge line at the flap's front is a darker groove.
            s = max(s, 0.6 * (1.0 - smoothstep(0.0, 0.004, abs(q.y - 0.13))) * step(abs(q.x), 0.15));
        }
    }
    // Hood pins: a steel pin in a ring.
    for (var k = 0; k < 2; k++) {
        let sg = select(-1.0, 1.0, k == 0);
        let r = length(vec2f(p.x - sg * 0.48, p.z - 2.2));
        s = max(s, top * (1.0 - smoothstep(0.0, 0.0015, abs(r - 0.016))));
    }
    // Fuel filler (driver's side, rear quarter).
    if (p.x > 0.8) {
        let r = length(vec2f(p.z + 1.92, p.y - 0.80));
        s = max(s, 1.0 - smoothstep(0.0, 0.0018, abs(r - 0.052)));
    }
    return s;`;
}

/** Every sticker on the paint. */
export function paintDecals(o: LiveryOptions): Decal[] {
  const out: Decal[] = [];
  const num = String(Math.round(o.number));
  const N = text(num, { weight: 0.26, slant: 0.2, condense: 0.95, track: 0.02 });
  const numberStyle = { segs: N.segs, weight: 0.26, fill: WHITE, outlines: [[0.06, o.accent], [0.05, INK]] as [number, string][], roughness: 0.14 };
  // Door numbers.
  for (const [sx, right] of [[1, SIDE_R], [-1, SIDE_L]] as [number, V3][]) {
    out.push({ ...numberStyle, at: [sx * 0.95, 0.47, -0.12], right, up: UP, unit: 0.42, lo: sx > 0 ? [0.7, 0.1, -0.93] : [-BIG, 0.1, -0.93], hi: sx > 0 ? [BIG, 0.86, 0.93] : [-0.7, 0.86, 0.93] });
  }
  // Roof number, read from the passenger's side.
  out.push({ ...numberStyle, at: [0.0, 1.22, -0.30], right: [0, 0, 1], up: [1, 0, 0], unit: 0.62, lo: [-0.6, 1.12, -0.95], hi: [0.6, BIG, 0.15] });
  // Hood sponsor, read from the front.
  const S = text(o.sponsor, { weight: 0.2, track: 0.06, slant: 0.12 });
  const hoodUnit = Math.min(0.22, 1.25 / S.width);
  out.push({ at: [0, 0.8, 1.62], right: [1, 0, 0], up: [0, 0, -1], unit: hoodUnit, lo: [-0.76, 0.6, 0.95], hi: [0.76, BIG, 2.3], segs: S.segs, weight: 0.2, fill: WHITE, outlines: [[0.08, o.accent], [0.05, INK]], roughness: 0.14 });
  // Rear quarter sponsor, both sides; and across the rear and on the spoiler.
  const Sq = text(o.sponsor, { weight: 0.2, track: 0.06, slant: 0.12 });
  for (const [sx, right] of [[1, SIDE_R], [-1, SIDE_L]] as [number, V3][]) {
    const u = Math.min(0.11, 0.56 / Sq.width);
    out.push({ at: [sx * 0.95, 0.70, -2.04], right, up: UP, unit: u, lo: sx > 0 ? [0.7, 0.2, -2.45] : [-BIG, 0.2, -2.45], hi: sx > 0 ? [BIG, 0.9, -1.6] : [-0.7, 0.9, -1.6], segs: Sq.segs, weight: 0.2, fill: WHITE, outlines: [[0.1, INK]], roughness: 0.14 });
  }
  const Sr = text(o.sponsor, { weight: 0.22, track: 0.08 });
  out.push({ at: [0, 0.56, -2.47], right: [-1, 0, 0], up: UP, unit: Math.min(0.1, 0.6 / Sr.width), lo: [-0.9, 0.22, -BIG], hi: [0.9, 0.95, -2.42], segs: Sr.segs, weight: 0.22, fill: WHITE, outlines: [[0.1, INK]] });
  const Sp = text("APEX CUP SERIES", { weight: 0.2, track: 0.1 });
  out.push({ at: [0, 1.035, -2.476], right: [-1, 0, 0], up: [0, 0.966, -0.259], unit: 0.06, lo: [-0.9, 0.96, -BIG], hi: [0.9, BIG, -2.44], segs: Sp.segs, weight: 0.2, fill: INK, roughness: 0.2 });
  // Driver's name over each door, under the window.
  const D = text("J. HALVERSEN", { weight: 0.18, track: 0.08 });
  for (const [sx, right] of [[1, SIDE_R], [-1, SIDE_L]] as [number, V3][]) {
    out.push({ at: [sx * 0.95, 0.80, -0.15], right, up: UP, unit: 0.04, lo: sx > 0 ? [0.7, 0.7, -0.9] : [-BIG, 0.7, -0.9], hi: sx > 0 ? [BIG, 0.9, 0.9] : [-0.7, 0.9, 0.9], segs: D.segs, weight: 0.18, fill: WHITE, outlines: [[0.12, INK]] });
  }
  // Contingency decals: two columns of small stickers behind each front wheel.
  const brands: [string, string, string][] = [
    ["KORVEX", "#d7261e", WHITE], ["BRAKEMAX", "#101114", "#f2c230"], ["TRUSPARK", WHITE, "#1d4fa8"], ["OILTEK", "#1c6b3a", WHITE],
    ["HALDEN", "#f2c230", INK], ["GRIPLINE", INK, WHITE], ["VANTA FUEL", "#2a2f8f", WHITE], ["NORTHCO", WHITE, "#c8202a"],
  ];
  brands.forEach(([name, plate, ink], n) => {
    const col = n % 2, row = Math.floor(n / 2);
    const T = text(name, { weight: 0.2, track: 0.05 });
    const unit = Math.min(0.03, 0.2 / T.width);
    const hx = 0.125 / unit, hy = 0.025 / unit;
    for (const [sx, right] of [[1, SIDE_R], [-1, SIDE_L]] as [number, V3][]) {
      // Order along the car so the first column is nearest the wheel on both sides.
      const z = 0.79 - col * 0.265, y = 0.385 - row * 0.062;
      out.push({ at: [sx * 0.95, y, z], right, up: UP, unit, lo: sx > 0 ? [0.7, 0.1, 0.3] : [-BIG, 0.1, 0.3], hi: sx > 0 ? [BIG, 0.5, 0.94] : [-0.7, 0.5, 0.94],
        segs: T.segs, weight: 0.2, fill: ink, plate: { half: [hx, hy], radius: 0.15, color: plate, border: [0.08, plate === WHITE ? "#c9c9c4" : WHITE] }, roughness: 0.18 });
    }
  });
  // Stickered headlights on the nose corners (stock cars have no lamps).
  for (const sx of [1, -1]) {
    out.push({
      at: [sx * 0.58, 0.52, 2.42], right: [1, 0, 0], up: UP, unit: 0.1, lo: [-BIG, 0.40, 2.3], hi: [BIG, 0.68, BIG], roughness: 0.08,
      wgsl: headlight(sx),
    });
  }
  // Grille opening, lower intakes and the maker's badge on the front.
  out.push({ at: [0, 0.23, 2.47], right: [1, 0, 0], up: UP, unit: 0.1, lo: [-BIG, 0.04, 2.40], hi: [BIG, 0.42, BIG], roughness: 0.3, wgsl: GRILLE });
  const B = text("STRATA", { weight: 0.18, track: 0.14 });
  out.push({ at: [0, 0.50, 2.42], right: [1, 0, 0], up: [0, 0.97, 0.24], unit: 0.03, lo: [-0.3, 0.42, 2.36], hi: [0.3, 0.6, BIG], segs: B.segs, weight: 0.18, fill: "#c8ccd0", outlines: [[0.12, INK]], roughness: 0.1 });
  // Stickered taillights.
  out.push({ at: [0, 0.78, -2.47], right: [-1, 0, 0], up: UP, unit: 0.1, lo: [-BIG, 0.6, -BIG], hi: [BIG, 0.95, -2.44], roughness: 0.08, wgsl: TAILS });
  // Hood louvers.
  out.push({ at: [0, 0.82, 1.2], right: [1, 0, 0], up: [0, 0, -1], unit: 0.1, lo: [-0.7, 0.6, 1.0], hi: [0.7, BIG, 1.42], roughness: 0.4, wgsl: LOUVERS });
  // The fuel filler's cap.
  out.push({ at: [0.95, 0.80, -1.92], right: SIDE_R, up: UP, unit: 0.1, lo: [0.8, 0.7, -2.05], hi: [BIG, 0.9, -1.8], roughness: 0.25, wgsl: FUEL });
  return out;
}

/** The windshield's sun-strip lettering. */
export function glassDecals(): Decal[] {
  const T = text("APEX CUP SERIES", { weight: 0.2, track: 0.12 });
  return [{ at: [0, 1.15, 0.225], right: [1, 0, 0], up: [0, 0.43, -0.9], unit: 0.06, lo: [-0.6, 1.0, 0.1], hi: [0.6, BIG, 0.3], segs: T.segs, weight: 0.2, fill: WHITE }];
}

// A printed headlight: a dark lens shape with two bright projector rings and an LED brow.
const headlight = (sx: number) => `
            let hq = vec2f(q.x * ${sx.toFixed(1)}, q.y);
            // A swept wedge, taller at the outer corner.
            let t = clamp((hq.x + 1.8) / 3.6, 0.0, 1.0);
            let hh = mix(0.30, 0.56, t);
            let yc = mix(-0.08, 0.10, t);
            let q2 = vec2f(hq.x, (hq.y - yc) / hh * 0.5);
            let lens = c_rbox(q2, vec2f(1.8, 0.5), 0.22);
            // Faceted chrome reflector, darker low down.
            col = mix(vec3f(0.03, 0.032, 0.036), vec3f(0.42, 0.44, 0.47), smoothstep(-0.55, 0.5, q2.y));
            col *= 0.72 + 0.28 * abs(sin(hq.x * 7.0));
            // Three square reflector cells in a row (no round lenses: they read as eyes).
            for (var k = 0; k < 3; k++) {
                let cx = -0.55 + f32(k) * 0.62;
                let cy = mix(-0.08, 0.10, clamp((cx + 1.8) / 3.6, 0.0, 1.0)) - 0.06;
                let cell = c_rbox(hq - vec2f(cx, cy), vec2f(0.25, 0.17), 0.04);
                col = mix(col, vec3f(0.02, 0.022, 0.026), c_fill(cell, 0.006));
                col = mix(col, vec3f(0.30, 0.32, 0.35), c_fill(cell + 0.05, 0.006) * smoothstep(-0.2, 0.15, hq.y - cy));
            }
            // LED brow along the top edge, an amber marker at the inner end.
            let brow = abs(q2.y - 0.36) - 0.035;
            col = mix(col, vec3f(0.95, 0.96, 0.98), c_fill(max(brow, abs(hq.x - 0.1) - 1.5), 0.006));
            col = mix(col, vec3f(0.85, 0.42, 0.04), c_fill(c_rbox(hq - vec2f(-1.45, -0.05), vec2f(0.22, 0.18), 0.06), 0.006));
            a = c_fill(lens, 0.006);
            col = mix(vec3f(0.01, 0.01, 0.012), col, c_fill(lens + 0.05, 0.006));`;

const GRILLE = `
            let box = c_rbox(q, vec2f(5.6, 1.55), 0.5);
            // Honeycomb mesh behind the opening.
            let hx = q * 2.6;
            let r = vec2f(1.0, 1.732);
            let h = r * 0.5;
            let a1 = (hx - r * floor(hx / r)) - h;
            let a2 = (hx - h - r * floor((hx - h) / r)) - h;
            let g = select(a2, a1, dot(a1, a1) < dot(a2, a2));
            let edge = 0.5 - max(abs(g.x) * 0.866 + abs(g.y) * 0.5, abs(g.y));
            col = mix(vec3f(0.004, 0.004, 0.005), vec3f(0.05, 0.05, 0.055), 1.0 - smoothstep(0.03, 0.07, edge));
            a = c_fill(box, 0.004);
            // A thin satin surround.
            col = mix(vec3f(0.12, 0.125, 0.13), col, c_fill(box + 0.1, 0.004));
            // Lower brake-duct intakes at the corners.
            for (var k = 0; k < 2; k++) {
                let sg = select(-1.0, 1.0, k == 0);
                let d2 = c_rbox(q - vec2f(sg * 7.0, -0.9), vec2f(0.9, 0.45), 0.25);
                col = mix(col, vec3f(0.004, 0.004, 0.005), c_fill(d2, 0.004));
                a = max(a, c_fill(d2, 0.004));
            }`;

const TAILS = `
            a = 0.0;
            for (var k = 0; k < 2; k++) {
                let sg = select(-1.0, 1.0, k == 0);
                let lq = vec2f((q.x - sg * 5.9) * sg, q.y);
                let sh = vec2f(lq.x - lq.y * 0.3, lq.y);
                let lamp = c_rbox(sh, vec2f(2.3, 0.62), 0.3);
                var lc = vec3f(0.30, 0.012, 0.012);
                // Printed segments: three bars and a bright inner rim.
                for (var b = 0; b < 3; b++) {
                    let bar = c_rbox(sh - vec2f(-1.3 + f32(b) * 1.3, 0.0), vec2f(0.5, 0.38), 0.12);
                    lc = mix(lc, vec3f(0.55, 0.03, 0.025), c_fill(bar, 0.004));
                    lc = mix(lc, vec3f(0.12, 0.004, 0.006), c_fill(bar + 0.22, 0.004));
                }
                lc = mix(vec3f(0.06, 0.06, 0.065), lc, c_fill(lamp + 0.07, 0.004));
                col = mix(col, lc, c_fill(lamp, 0.004));
                a = max(a, c_fill(lamp, 0.004));
            }`;

const LOUVERS = `
            a = 0.0;
            for (var k = 0; k < 2; k++) {
                let sg = select(-1.0, 1.0, k == 0);
                let lq = q - vec2f(sg * 3.6, 0.0);
                let panel = c_rbox(lq, vec2f(2.0, 1.6), 0.25);
                let slat = abs(fract(lq.y * 2.2) - 0.5);
                var lc = mix(vec3f(0.006, 0.006, 0.007), vec3f(0.05, 0.05, 0.055), smoothstep(0.18, 0.3, slat));
                lc = mix(vec3f(0.03, 0.03, 0.033), lc, c_fill(panel + 0.12, 0.004));
                col = mix(col, lc, c_fill(panel, 0.004));
                a = max(a, c_fill(panel, 0.004));
            }`;

const FUEL = `
            let r = length(q);
            col = mix(vec3f(0.62, 0.63, 0.65), vec3f(0.35, 0.36, 0.38), smoothstep(0.0, 0.45, r));
            let ring = abs(r - 0.36);
            col = mix(col, vec3f(0.08, 0.08, 0.09), 1.0 - smoothstep(0.03, 0.05, ring));
            // Hinge tab.
            let tab = c_rbox(q - vec2f(0.0, 0.42), vec2f(0.1, 0.08), 0.02);
            col = mix(col, vec3f(0.2, 0.2, 0.22), c_fill(tab, 0.01));
            a = c_fill(r - 0.48, 0.01);`;
