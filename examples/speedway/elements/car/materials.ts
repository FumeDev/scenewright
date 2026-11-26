// Materials for the stock car: procedural surface() shaders. The paint carries the whole livery
// (numbers, sponsor names, contingency decals, stickered lamps, seams) as distance functions in
// the element's own space, so everything moves with the car. Text comes from font.ts as stroke
// segments, unrolled into WGSL at build time.
import { rgb, type ColorInput, type Kernel } from "scenewright/std";
import type { V3 } from "./mesh.ts";

export const v3 = (c: ColorInput) => {
  const [r, g, b] = rgb(c);
  return `vec3f(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
};
const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : x.toFixed(5));
const vec3 = (p: V3) => `vec3f(${f(p[0])}, ${f(p[1])}, ${f(p[2])})`;
const kernel = (code: string): Kernel => ({ code });

/** Shared helpers: hashing, value noise, segment distance, bump. */
export const LIB = /* wgsl */ `
fn c_hash(p: vec3f) -> f32 {
    let q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
    let r = q + dot(q, q.yxz + 33.33);
    return fract((r.x + r.y) * r.z);
}
fn c_noise(p: vec3f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(c_hash(i), c_hash(i + vec3f(1.0, 0.0, 0.0)), u.x),
                   mix(c_hash(i + vec3f(0.0, 1.0, 0.0)), c_hash(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y),
               mix(mix(c_hash(i + vec3f(0.0, 0.0, 1.0)), c_hash(i + vec3f(1.0, 0.0, 1.0)), u.x),
                   mix(c_hash(i + vec3f(0.0, 1.0, 1.0)), c_hash(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y), u.z);
}
fn c_fbm(p: vec3f, octaves: i32) -> f32 {
    var sum = 0.0;
    var amp = 0.5;
    var q = p;
    for (var k = 0; k < octaves; k++) {
        sum += amp * c_noise(q);
        q = q * 2.03 + vec3f(1.7, 9.2, 3.1);
        amp *= 0.5;
    }
    return sum;
}
fn c_seg(p: vec2f, a: vec2f, b: vec2f) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-9), 0.0, 1.0);
    return length(pa - ba * h);
}
fn c_rbox(p: vec2f, half: vec2f, r: f32) -> f32 {
    let q = abs(p) - half + vec2f(r);
    return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}
fn c_bump(n: vec3f, g: vec3f, strength: f32) -> vec3f {
    let along = g - n * dot(g, n);
    return normalize(n - along * strength);
}
/// 1 inside (d < 0), 0 outside, with an edge \`w\` meters soft.
fn c_fill(d: f32, w: f32) -> f32 { return 1.0 - smoothstep(-w, w, d); }
`;

// ---------------------------------------------------------------- decals

/** A painted or stickered mark: text (stroke segments) or a WGSL shape, projected onto the body. */
export interface Decal {
  /** Where its middle is (build coordinates: y from the body's bottom), and its axes on the surface. */
  at: V3; right: V3; up: V3;
  /** Size of one unit of its 2D coordinates, meters (for text: the cap height). */
  unit: number;
  /** Only points inside this box of the body are marked (keeps a side decal off the other side). */
  lo: V3; hi: V3;
  /** Text: segments in units, already centered on (0, 0). */
  segs?: [number, number, number, number][];
  weight?: number;
  fill?: ColorInput;
  outlines?: [number, ColorInput][];           // [width in units, color], innermost first
  /** A plate behind the text: half size in units, corner radius, color. */
  plate?: { half: [number, number]; radius: number; color: ColorInput; border?: [number, ColorInput] };
  /** Instead of text: WGSL that sets `col` (vec3f) and `a` (0–1 coverage) from `q` (vec2f, units). */
  wgsl?: string;
  /** How glossy the decal's film is (the paint is about 0.06). */
  roughness?: number;
}

function decalCode(d: Decal, k: number): { fn: string; call: string } {
  const lines: string[] = [];
  const reach = d.plate ? Math.max(d.plate.half[0], d.plate.half[1]) : 0;
  let fn = "";
  if (d.segs && d.segs.length) {
    const body = d.segs.map((s) => `    d = min(d, c_seg(q, vec2f(${f(s[0])}, ${f(s[1])}), vec2f(${f(s[2])}, ${f(s[3])})));`).join("\n");
    fn = `fn c_dec${k}(q: vec2f) -> f32 {\n    var d = 1e9;\n${body}\n    return d;\n}\n`;
  }
  const xs = d.segs?.flatMap((s) => [Math.abs(s[0]), Math.abs(s[2])]) ?? [0];
  const ys = d.segs?.flatMap((s) => [Math.abs(s[1]), Math.abs(s[3])]) ?? [0];
  const pad = (d.weight ?? 0) / 2 + (d.outlines ?? []).reduce((s, o) => s + o[0], 0) + 0.02;
  const bx = Math.max(reach + 0.05, Math.max(...xs) + pad, d.wgsl ? 1e3 : 0), by = Math.max(reach + 0.05, Math.max(...ys) + pad, d.wgsl ? 1e3 : 0);
  lines.push(`    if (all(p >= ${vec3(d.lo)}) && all(p <= ${vec3(d.hi)})) {`);
  lines.push(`        let o = p - ${vec3(d.at)};`);
  lines.push(`        let q = vec2f(dot(o, ${vec3(d.right)}), dot(o, ${vec3(d.up)})) / ${f(d.unit)};`);
  lines.push(`        if (abs(q.x) < ${f(bx)} && abs(q.y) < ${f(by)}) {`);
  const edge = `${f(0.0006 / d.unit)}`;
  if (d.plate) {
    const pl = d.plate;
    lines.push(`            let dp = c_rbox(q, vec2f(${f(pl.half[0])}, ${f(pl.half[1])}), ${f(pl.radius)});`);
    if (pl.border) lines.push(`            dec_col = mix(dec_col, ${v3(pl.border[1])}, c_fill(dp, ${edge})); dec_a = max(dec_a, c_fill(dp, ${edge}));`);
    const inner = pl.border ? `dp + ${f(pl.border[0])}` : "dp";
    lines.push(`            dec_col = mix(dec_col, ${v3(pl.color)}, c_fill(${inner}, ${edge})); dec_a = max(dec_a, c_fill(dp, ${edge}));`);
  }
  if (fn) {
    lines.push(`            let dt = c_dec${k}(q) - ${f((d.weight ?? 0.16) / 2)};`);
    let w = 0;
    const rings = (d.outlines ?? []).map(([ow, oc]) => { w += ow; return [w, oc] as [number, ColorInput]; }).reverse();
    for (const [ow, oc] of rings) lines.push(`            dec_col = mix(dec_col, ${v3(oc)}, c_fill(dt - ${f(ow)}, ${edge})); dec_a = max(dec_a, c_fill(dt - ${f(ow)}, ${edge}));`);
    lines.push(`            dec_col = mix(dec_col, ${v3(d.fill ?? "#ffffff")}, c_fill(dt, ${edge})); dec_a = max(dec_a, c_fill(dt, ${edge}));`);
  }
  if (d.wgsl) {
    lines.push(`            { var col = dec_col; var a = 0.0;\n${d.wgsl}\n            dec_col = mix(dec_col, col, a); dec_a = max(dec_a, a); }`);
  }
  lines.push(`            dec_rough = mix(dec_rough, ${f(d.roughness ?? 0.1)}, dec_a);`);
  lines.push(`        }`);
  lines.push(`    }`);
  return { fn, call: lines.join("\n") };
}

// ---------------------------------------------------------------- the paint

export interface PaintSpec {
  /** Middle of the element's box in build coordinates (pt.local is measured from there). */
  center: V3;
  paint: ColorInput;
  dirt: number;
  /** WGSL returning the livery's base color at build-space point p (paint, stripes). */
  base: string;
  decals: Decal[];
  /** WGSL returning 0–1: how dark a seam is at p (panel gaps, hood pins…). */
  seams: string;
}

/**
 * Race car paint: a clear-coated base with metallic flake and a little orange peel, the livery's
 * stripes and stickers (vinyl, a touch less glossy), panel gaps, and dirt: road grime low down,
 * brake dust fanned out behind the arches, black rubber where other cars and the wall rubbed.
 */
export function carPaint(s: PaintSpec): Kernel {
  const calls = s.decals.map((d, k) => decalCode(d, k));
  return kernel(`${LIB}
${calls.map((c) => c.fn).join("")}
fn c_base(p: vec3f) -> vec3f {
${s.base}
}
fn c_seams(p: vec3f) -> f32 {
${s.seams}
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local + ${vec3(s.center)};
    // The inside of a panel (seen through a window): bare grey composite.
    if (dot(pt.normal, pt.view) < 0.0) {
        s.color = vec3f(0.06, 0.062, 0.065) * (0.8 + 0.4 * c_fbm(p * 30.0, 2));
        s.roughness = 0.75;
        return s;
    }
    var c = c_base(p);
    // Livery stickers on top.
    var dec_col = c;
    var dec_a = 0.0;
    var dec_rough = 0.06;
${calls.map((c) => c.call).join("\n")}
    c = mix(c, dec_col, dec_a);
    var rough = mix(0.055, dec_rough, dec_a);
    // Metallic flake in the paint (not in the vinyl): grains a millimeter and a half across that
    // each tilt the reflection a little and catch the light now and then.
    let cell = floor(p * 650.0);
    let fh = c_hash(cell);
    let flake = (1.0 - dec_a) * 0.55;
    c *= 1.0 + flake * (fh - 0.5) * 0.18;
    // Orange peel: a soft ripple a few millimeters across in the clear coat.
    let e = 0.0009;
    let q = p * 260.0;
    let h0 = c_noise(q);
    let g = vec3f(c_noise(q + vec3f(e * 260.0, 0.0, 0.0)) - h0, c_noise(q + vec3f(0.0, e * 260.0, 0.0)) - h0, c_noise(q + vec3f(0.0, 0.0, e * 260.0)) - h0) / e;
    var n = c_bump(s.normal, g, 0.000035);
    let tilt = vec3f(c_hash(cell + vec3f(3.1, 0.0, 0.0)), c_hash(cell + vec3f(0.0, 5.7, 0.0)), c_hash(cell + vec3f(0.0, 0.0, 7.3))) - vec3f(0.5);
    n = normalize(n + tilt * flake * 0.12);
    // Seams and gaps: dark, rough grooves.
    let seam = c_seams(p);
    c = mix(c, c * 0.12, seam);
    rough = mix(rough, 0.6, seam);
    // Dirt.
    let dirt = ${f(s.dirt)};
    if (dirt > 0.0) {
        // Road grime: a grey-brown film thickest at the bottom and on the nose.
        let film = c_fbm(p * vec3f(3.0, 9.0, 3.0), 4);
        var grime = smoothstep(0.42, 0.04, p.y) * (0.55 + 0.6 * film);
        grime = max(grime, smoothstep(2.30, 2.48, p.z) * smoothstep(0.55, 0.1, p.y) * 0.8 * film);
        grime = max(grime, smoothstep(-2.30, -2.47, p.z) * 0.55 * film);
        grime = clamp(grime * dirt, 0.0, 0.85);
        c = mix(c, vec3f(0.115, 0.1, 0.085), grime * 0.75);
        rough = mix(rough, 0.55, grime);
        // Brake dust: dark brown, fanned backward from each wheel opening.
        for (var k = 0; k < 2; k++) {
            let az = select(-1.37, 1.37, k == 0);
            let r = length(vec2f(p.z - az, p.y - 0.22));
            let behind = smoothstep(0.25, -0.35, p.z - az);
            let ring = exp(-max(r - 0.42, 0.0) / 0.16) * step(0.40, r) * smoothstep(0.7, 0.85, abs(p.x) / 0.975);
            let dust = clamp(ring * (0.35 + 0.65 * behind) * (0.5 + 0.8 * c_fbm(p * vec3f(14.0, 14.0, 4.0), 3)) * dirt, 0.0, 0.9);
            c = mix(c, vec3f(0.045, 0.032, 0.022), dust * 0.8);
            rough = mix(rough, 0.6, dust);
        }
        // Rubber: black marks where tires and the wall rubbed — long scuffs along the doors, the
        // arcs a spinning tire leaves, and a fine spatter of rubber bits on the nose.
        let side = smoothstep(0.80, 0.92, abs(p.x) / 0.975);
        let streak = smoothstep(0.62, 0.78, c_fbm(vec3f(p.z * 1.2, p.y * 34.0, sign(p.x) * 3.0), 4)) * smoothstep(0.18, 0.3, p.y) * smoothstep(0.75, 0.55, p.y);
        var arcs = 0.0;
        for (var k = 0; k < 3; k++) {
            let ctr = vec2f(-0.75 + f32(k) * 0.62 + sign(p.x) * 0.2, 0.30 + 0.06 * f32(k));
            let rr = length(vec2f(p.z, p.y) - ctr);
            arcs = max(arcs, (1.0 - smoothstep(0.0, 0.035, abs(rr - 0.30))) * smoothstep(0.35, 0.65, c_fbm(vec3f(atan2(p.y - ctr.y, p.z - ctr.x) * 3.0, f32(k) * 7.0, sign(p.x)), 3)));
        }
        let right_side = select(0.45, 1.0, p.x < 0.0);
        let rubber = clamp((streak * 0.8 + arcs * 0.9) * side * right_side * dirt, 0.0, 1.0);
        let spatter = step(0.86, c_noise(p * 260.0)) * smoothstep(2.28, 2.45, p.z) * dirt * 0.9;
        let mark = max(rubber, spatter);
        c = mix(c, vec3f(0.012, 0.012, 0.013), mark);
        rough = mix(rough, 0.75, mark);
    }
    // A painted surface looks a little brighter seen square on than at a grazing angle (flop).
    let ndv = clamp(dot(normalize(n), normalize(pt.view)), 0.0, 1.0);
    c *= mix(0.86, 1.04, sqrt(ndv)) * (1.0 - dec_a) + dec_a;
    s.color = clamp(c, vec3f(0.0), vec3f(1.0));
    s.roughness = rough;
    s.metallic = 0.0;
    s.normal = n;
    return s;
}`);
}

// ---------------------------------------------------------------- glass

/**
 * Tinted polycarbonate with a black ceramic border and a sun strip across the top of the
 * windshield (accent color, with the series name).
 */
export function tintedGlass(o: { center: V3; tint: ColorInput; strip: ColorInput; decals: Decal[]; dirt: number }): Kernel {
  const calls = o.decals.map((d, k) => decalCode(d, k));
  return kernel(`${LIB}
${calls.map((c) => c.fn).join("")}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local + ${vec3(o.center)};
    s.color = ${v3(o.tint)};
    s.roughness = 0.015;
    s.transmission = 1.0;
    s.ior = 1.58;
    // Black frit along the windshield's top and bottom, and the rear glass's.
    var frit = 0.0;
    frit = max(frit, smoothstep(0.80, 0.83, p.z) * step(p.z, 0.95));
    frit = max(frit, step(-1.80, p.z) * smoothstep(-1.66, -1.69, p.z));
    frit = max(frit, smoothstep(-1.06, -1.03, p.z) * step(p.z, -0.9));
    var dec_col = vec3f(0.01, 0.01, 0.012);
    var dec_a = frit;
    var dec_rough = 0.25;
    // Sun strip on the windshield.
    let strip = step(0.1, p.z) * smoothstep(0.30, 0.295, p.z) * step(0.95, p.y);
    dec_col = mix(dec_col, ${v3(o.strip)}, strip);
    dec_a = max(dec_a, strip);
${calls.map((c) => c.call).join("\n")}
    if (dec_a > 0.5) {
        s.color = dec_col;
        s.transmission = 0.0;
        s.roughness = dec_rough;
    }
    // A film of dust low on the glass when dirty.
    let dirt = ${f(o.dirt)} * smoothstep(0.75, 0.5, p.z) * step(0.0, p.z) * c_fbm(p * 8.0, 3);
    s.roughness = max(s.roughness, dirt * 0.35);
    return s;
}`);
}

// ---------------------------------------------------------------- the rest

/** Rubber-like black parts: tub liners, floor, splitter edges (satin, a little dusty). */
export function satinBlack(o: { center: V3; color?: ColorInput; rough?: number; dust?: number }): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local + ${vec3(o.center)};
    let v = c_fbm(p * 18.0, 3);
    s.color = ${v3(o.color ?? "#141516")} * (0.85 + 0.3 * v) + vec3f(0.03, 0.026, 0.02) * ${f(o.dust ?? 0)} * v;
    s.roughness = ${f(o.rough ?? 0.6)} + 0.1 * v;
    s.metallic = 0.0;
    return s;
}`);
}

/** Carbon-fiber weave (splitter, mirror): a 2 × 2 twill under a clear coat. */
export function carbon(o: { center: V3 }): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local + ${vec3(o.center)};
    let n = abs(s.normal);
    var uv = p.xz;
    if (n.x > n.y && n.x > n.z) { uv = p.zy; } else if (n.z > n.y) { uv = p.xy; }
    let g = uv / 0.006;
    let cell = floor(g);
    let dir = (i32(cell.x + cell.y * 2.0) & 3) < 2;
    let f = fract(select(g.y, g.x, dir));
    let tow = 0.55 + 0.45 * sin(f * 3.14159);
    s.color = vec3f(0.018, 0.019, 0.021) * (0.7 + 0.6 * tow);
    s.roughness = 0.12;
    s.metallic = 0.0;
    return s;
}`);
}

/** Painted steel tube (roll cage) or any plain colored part with a light texture. */
export function plain(o: { center: V3; color: ColorInput; rough: number; metallic?: number; grain?: number }): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local + ${vec3(o.center)};
    let v = c_fbm(p * 40.0, 3);
    s.color = ${v3(o.color)} * (1.0 - ${f(o.grain ?? 0.15)} + 2.0 * ${f(o.grain ?? 0.15)} * v);
    s.roughness = ${f(o.rough)} + 0.06 * (v - 0.5);
    s.metallic = ${f(o.metallic ?? 0)};
    return s;
}`);
}

/** Nylon window-net ribbon: woven, black, faintly shiny along its threads. */
export function netRibbon(o: { center: V3 }): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local + ${vec3(o.center)};
    let w = sin(p.z * 900.0) * sin(p.y * 900.0);
    s.color = vec3f(0.018, 0.018, 0.02) * (0.85 + 0.25 * w);
    s.roughness = 0.55;
    s.metallic = 0.0;
    return s;
}`);
}

// ---------------------------------------------------------------- wheel

/**
 * Racing slick: a matte compound with a faintly worn, scuffed tread (marbles and graining at the
 * edges), and a satin sidewall. Lettering is real geometry (its own material, below).
 */
export function slickRubber(o: { color: ColorInput }): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let r = length(p.yz);
    let a = atan2(p.y, p.z);
    let tread = smoothstep(0.322, 0.332, r);
    // Tread: graining streaks across the width and a little wear shine down the middle.
    let grain = c_fbm(vec3f(a * 160.0, p.x * 90.0, 0.0), 3);
    let marbles = step(0.82, c_noise(vec3f(a * 700.0, p.x * 500.0, 1.0))) * smoothstep(0.08, 0.14, abs(p.x));
    var c = ${v3(o.color)};
    c *= mix(1.0, 0.85 + 0.3 * grain, tread);
    c = mix(c, c * 1.8 + vec3f(0.01), marbles * tread * 0.6);
    s.color = c;
    s.roughness = mix(0.62, mix(0.78, 0.55, smoothstep(0.1, 0.0, abs(p.x))), tread);
    // Sidewall: molded fine ribs near the bead.
    let rib = smoothstep(0.6, 1.0, sin(r * 1400.0)) * smoothstep(0.215, 0.205, r) * (1.0 - tread);
    s.roughness -= rib * 0.12;
    s.metallic = 0.0;
    return s;
}`);
}

/** Raised tire lettering: off-white paint on rubber, a bit worn. */
export function tireLetters(o: { color: ColorInput }): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let wear = c_fbm(p * 400.0, 2);
    s.color = mix(${v3(o.color)}, ${v3(o.color)} * 0.55, smoothstep(0.55, 0.8, wear));
    s.roughness = 0.55;
    s.metallic = 0.0;
    return s;
}`);
}

/** Steel racing rim: powder-coated, with a machined bright lip and a little brake dust inside. */
export function rimSteel(o: { color: ColorInput }): Kernel {
  return kernel(`${LIB}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let r = length(p.yz);
    let v = c_fbm(p * 60.0, 3);
    var c = ${v3(o.color)} * (0.92 + 0.16 * v);
    // Brake dust settles toward the barrel and inside the disc.
    let dust = smoothstep(0.08, -0.08, p.x) * 0.5 + smoothstep(0.12, 0.17, r) * 0.15;
    c = mix(c, vec3f(0.06, 0.05, 0.04), clamp(dust * (0.6 + 0.5 * v), 0.0, 0.7));
    s.color = c;
    s.roughness = 0.32 + 0.15 * dust;
    s.metallic = 0.0;
    return s;
}`);
}
