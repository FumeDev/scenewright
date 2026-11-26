// An open-wheel single-seater in a black-and-red livery with the number 26: raised nose on a
// four-element front wing, halo over the cockpit, airbox and shark fin, undercut sidepods, a
// two-element rear wing on a swan-neck pylon over a beam wing and diffuser, pushrod and pullrod
// suspension, wide tires. Built in its own space: resting on y = 0, centered, nose toward +Z.
// (An original car: no team, sponsor or series marks.)
import { bake, block, box, group3d, rgb, type Mesh, capsule, customMesh, element, ellipsoid, lathe, solidMesh, solidOf, sphere, subtract, surface, torus, union, wgsl, type Object3D, type Surface } from "scenewright/std";
import { airfoil, both, loft, loftMesh, loftSide, merge, mirrorX, placed, plate, rods, stack, tubeMesh, wing, type Section, type Station, type V3 } from "../parts.ts";

const RED_DEFAULT = "#8e0912", BLACK = "#0c0c0e", CARBON = "#1b1b1f", WHITE = "#f2f2ee";

// Axles and wheels.
const FRONT = 1.75, REAR = -1.65, R = 0.36;
const FX = 0.8, RX = 0.775, FW = 0.3, RW = 0.38;

// ---- the livery: black, red flashes rising toward the nose, a white pinstripe, red nose stripe ----
// Painted in the car's own coordinates: `pt.local` inside an element is measured from the center of
// the element's box, so the center is added back (CENTER is filled in once the car is built).
function livery(center: V3, baked: boolean, red: number[]) {
  return wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local + vec3f(${center[0].toFixed(4)}, ${center[1].toFixed(4)}, ${center[2].toFixed(4)});
    var c = vec3f(0.006, 0.006, 0.008);
    let red = vec3f(${red.map((v) => v.toFixed(4)).join(", ")});
    // A red flash sweeping up from the rear of the sidepods toward the nose, edged in white.
    let line = p.y - (0.40 + 0.11 * (p.z + 1.6));
    let flash = smoothstep(-0.004, 0.004, line) * (1.0 - smoothstep(0.045, 0.05, line));
    let pin = smoothstep(0.05, 0.054, line) * (1.0 - smoothstep(0.064, 0.068, line));
    // (Only on the sides: on a flat top, a stripe that follows height would cover all of it.)
    let side = 1.0 - smoothstep(0.55, 0.8, abs(normalize(pt.normal).y));
    c = mix(c, red, flash * side * step(-1.9, p.z) * step(p.z, 0.6));
    c = mix(c, vec3f(0.85), pin * side * step(-1.9, p.z) * step(p.z, 0.6));
    // The nose: red sides below a black top, a red stripe down its spine.
    let nose = step(0.9, p.z);
    c = mix(c, red, nose * (1.0 - smoothstep(0.035, 0.04, abs(p.x))) * step(0.3, p.y));
    c = mix(c, red, nose * smoothstep(0.08, 0.1, abs(p.x)) * (1.0 - smoothstep(0.36, 0.37, p.y)));
    // Engine cover: a red band along the spine, the shark fin's leading edge red.
    c = mix(c, red, step(p.z, -0.2) * step(-2.2, p.z) * (1.0 - smoothstep(0.03, 0.035, abs(p.x))) * step(0.7, p.y));
    // Panel gaps: thin dark seams where the bodywork comes apart (nose, cockpit, cover, sidepods).
    let seams = (1.0 - smoothstep(0.0015, 0.003, abs(p.z - 0.92))) + (1.0 - smoothstep(0.0015, 0.003, abs(p.z + 0.62)))
              + (1.0 - smoothstep(0.0015, 0.003, abs(p.z + 1.45))) * step(0.55, p.y);
    c = mix(c, vec3f(0.0), clamp(seams, 0.0, 1.0) * 0.85);
    // Quarter-turn fasteners in a row just behind each seam: small dull rings every 9 cm around the body.
    let around = (abs(p.x) + p.y) / 0.09;
    let off = (fract(around) - 0.5) * 0.09;
    var fast = 0.0;
    for (var k = 0; k < 3; k++) {
        let zs = select(select(-1.45, -0.62, k == 1), 0.92, k == 0) - 0.014;
        let d = length(vec2f(off, p.z - zs));
        fast = max(fast, 1.0 - smoothstep(0.0008, 0.0016, abs(d - 0.0045)));
    }
    fast *= step(0.45, p.y);
    c = mix(c, vec3f(0.035, 0.035, 0.04), fast);
    // Where the body is enclosed (baked into uv.x: the cockpit, the inlets, under the sidepods),
    // it is dark inside and unpolished.
    let open = ${baked ? "smoothstep(0.12, 0.75, pt.uv.x)" : "1.0"};
    c *= mix(0.12, 1.0, open);
    s.color = c;
    ${PEEL}
    // Clear-coated paint: the coat is near mirror-smooth, so the studio's strips draw long clean
    // lines along every curve; a faint orange-peel ripple keeps it from looking like plastic.
    // (And faint smudges where hands and cloths have been: patches a little less glossy.)
    s.roughness = 0.035 + 0.02 * noise3(p * 40.0) + 0.05 * smoothstep(0.62, 0.85, noise3(p * 3.0 + vec3f(7.0))) + 0.25 * fast + 0.45 * (1.0 - open);
    s.metallic = 0.0;
    return s;
}`;
}

/** The ripple every sprayed clear coat has ("orange peel"): a faint wave in the normal, so reflections of straight lights wobble very slightly as on a real car. */
const PEEL = `
    let pn = pt.world * 70.0;
    let wob = vec3f(noise3(pn) - 0.5, noise3(pn + vec3f(17.0)) - 0.5, noise3(pn + vec3f(31.0)) - 0.5);
    s.normal = normalize(base.normal + 0.006 * wob);`;

/** Painted parts outside the main bodywork (wings, endplates, mirrors, halo): their base color under a near-mirror clear coat. */
const COAT = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    ${PEEL}
    s.roughness = 0.03 + 0.04 * smoothstep(0.62, 0.85, noise3(pt.world * 3.0 + vec3f(7.0)));
    s.metallic = 0.0;
    return s;
}`;

/** Clear-coated carbon fiber: a 2×2 twill of tows, about 6 mm, the weave catching light by its direction. */
const CARBON_SKIN = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    // Weave in the plane the surface mostly faces (so it lies flat on floors, wings and arms alike).
    let n = abs(normalize(pt.normal));
    var q = pt.local.xz;
    if (n.x > n.y && n.x > n.z) { q = pt.local.zy; } else if (n.z > n.y) { q = pt.local.xy; }
    let cell = floor(q / 0.006);
    let twill = (u32(cell.x + cell.y * 0.5 + 4096.0) / 2u) % 2u;
    let f = fract(q / 0.006);
    let tow = 0.5 + 0.5 * sin(select(f.x, f.y, twill == 1u) * 3.14159);
    s.color = vec3f(0.018, 0.018, 0.02) * (0.75 + 0.45 * tow * select(0.8, 1.2, twill == 1u));
    s.roughness = 0.05;
    s.metallic = 0.0;
    ${PEEL}
    return s;
}`;

/** Satin carbon (unlacquered: the floor and underbody), the same weave under a duller finish. */
const CARBON_SATIN = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let n = abs(normalize(pt.normal));
    var q = pt.local.xz;
    if (n.x > n.y && n.x > n.z) { q = pt.local.zy; } else if (n.z > n.y) { q = pt.local.xy; }
    let cell = floor(q / 0.006);
    let twill = (u32(cell.x + cell.y * 0.5 + 4096.0) / 2u) % 2u;
    let f = fract(q / 0.006);
    let tow = 0.5 + 0.5 * sin(select(f.x, f.y, twill == 1u) * 3.14159);
    s.color = vec3f(0.014, 0.014, 0.016) * (0.8 + 0.35 * tow * select(0.8, 1.2, twill == 1u));
    s.roughness = 0.32 + 0.08 * tow;
    s.metallic = 0.0;
    return s;
}`;

/** Tire rubber: satin, near-black, with faint streaks around the tread. `hub` is the wheel's centre in `pt.local`'s frame. */
function rubber(hub: V3) {
  return wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let q = pt.local - vec3f(${hub.map((v) => v.toFixed(4)).join(", ")});
    let r = length(q.yz);
    // The tread (the outermost centimetre) is scuffed satin; the moulded sidewalls a little glossier and darker.
    let tread = smoothstep(${(R - 0.012).toFixed(3)}, ${(R - 0.004).toFixed(3)}, r);
    let grain = noise3(vec3f(q.x * 60.0, r * 400.0, 0.0));
    s.color = mix(vec3f(0.014, 0.014, 0.015), vec3f(0.024, 0.024, 0.026) * (0.85 + 0.25 * grain), tread);
    s.roughness = mix(0.42, 0.58 + 0.08 * grain, tread);
    s.metallic = 0.0;
    return s;
}`;
}

// ---- the number: "26", white, italic, drawn in a decal's uv square ----
/** The race number drawn in a decal's uv square: two digits, white, italic (digits 1, 2, 6, 7). */
function numberShader(digits: string) {
  const glyph: Record<string, string> = { "1": "one", "2": "two", "6": "six", "7": "seven" };
  const [d0, d1] = digits.split("").map((c) => { const g = glyph[c]; if (!g) throw new Error(`f1car: number digits can be 1, 2, 6 or 7, not ${c}`); return g; });
  return wgsl`
fn seg(p: vec2f, a: vec2f, b: vec2f) -> f32 {
    let pa = p - a; let ba = b - a;
    return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
fn arc(p: vec2f, c: vec2f, r: f32, a0: f32, a1: f32) -> f32 {
    let d = p - c;
    var ang = atan2(d.y, d.x);
    if (ang < a0) { ang += 6.2831853; }
    if (ang <= a1) { return abs(length(d) - r); }
    let e0 = c + r * vec2f(cos(a0), sin(a0));
    let e1 = c + r * vec2f(cos(a1), sin(a1));
    return min(length(p - e0), length(p - e1));
}
fn two(p: vec2f) -> f32 {
    var d = arc(p, vec2f(0.5, 1.0), 0.34, -0.55, 3.3);
    d = min(d, seg(p, vec2f(0.79, 0.82), vec2f(0.12, 0.1)));
    return min(d, seg(p, vec2f(0.12, 0.1), vec2f(0.9, 0.1)));
}
fn six(p: vec2f) -> f32 {
    var d = abs(length(p - vec2f(0.5, 0.45)) - 0.34);
    return min(d, arc(p, vec2f(0.95, 0.62), 0.78, 1.6, 3.4));
}
fn one(p: vec2f) -> f32 {
    return min(seg(p, vec2f(0.6, 0.1), vec2f(0.62, 1.34)), seg(p, vec2f(0.62, 1.34), vec2f(0.36, 1.12)));
}
fn seven(p: vec2f) -> f32 {
    return min(seg(p, vec2f(0.12, 1.34), vec2f(0.9, 1.34)), seg(p, vec2f(0.9, 1.34), vec2f(0.38, 0.1)));
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    // uv: the decal's square; two digits side by side, slanted forward.
    var q = vec2f(pt.uv.x * 2.6, pt.uv.y * 1.5);
    q.x -= q.y * 0.22;
    let d = min(${d0}(q - vec2f(0.1, 0.05)), ${d1}(q - vec2f(1.25, 0.05)));
    let ink = 1.0 - smoothstep(0.075, 0.09, d);
    s.color = mix(vec3f(0.006, 0.006, 0.008), vec3f(0.9, 0.9, 0.88), ink);
    s.roughness = 0.2;
    return s;
}`;
}

/** The car body's sections, shared with the decals (to sit them on the surface). */
const CHASSIS: Section[] = [
  { z: 2.64, y: 0.19, w: 0.045, top: 0.035, bottom: 0.03, n: 2.4 },
  { z: 2.35, y: 0.24, w: 0.085, top: 0.065, bottom: 0.055, n: 2.6 },
  { z: 1.95, y: 0.32, w: 0.13, top: 0.1, bottom: 0.09, n: 2.8 },
  { z: 1.45, y: 0.41, w: 0.19, top: 0.13, bottom: 0.14, n: 3.2 },
  { z: 0.95, y: 0.44, w: 0.24, top: 0.15, bottom: 0.2, n: 3.6 },
  { z: 0.45, y: 0.43, w: 0.29, top: 0.16, bottom: 0.24, n: 4 },
  { z: -0.1, y: 0.4, w: 0.31, top: 0.15, bottom: 0.24, n: 4 },
  { z: -0.55, y: 0.44, w: 0.31, top: 0.2, bottom: 0.25, n: 4 },
  { z: -0.9, y: 0.42, w: 0.25, top: 0.16, bottom: 0.24, n: 3.6 },
];
const COVER: Section[] = [
  { z: -0.22, y: 0.8, w: 0.1, top: 0.15, bottom: 0.12, n: 3 },
  { z: -0.45, y: 0.8, w: 0.135, top: 0.17, bottom: 0.3, n: 3 },
  { z: -0.9, y: 0.68, w: 0.2, top: 0.12, bottom: 0.34, n: 3.2 },
  { z: -1.4, y: 0.54, w: 0.17, top: 0.1, bottom: 0.3, n: 3.2 },
  { z: -1.9, y: 0.42, w: 0.1, top: 0.07, bottom: 0.2, n: 3 },
  { z: -2.18, y: 0.36, w: 0.05, top: 0.04, bottom: 0.12, n: 2.6 },
];

/** Interpolate a section list at z: center height, half width, top. */
function at(sections: Section[], z: number) {
  const s = [...sections].sort((a, b) => a.z - b.z);
  for (let i = 0; i + 1 < s.length; i++) {
    if (z >= s[i].z && z <= s[i + 1].z) {
      const f = (z - s[i].z) / (s[i + 1].z - s[i].z);
      const l = (a: number, b: number) => a + (b - a) * f;
      return { y: l(s[i].y, s[i + 1].y), w: l(s[i].w, s[i + 1].w), top: l(s[i].top, s[i + 1].top) };
    }
  }
  return { y: s[0].y, w: s[0].w, top: s[0].top };
}

function wheel(x: number, z: number, width: number, band: string, outward = Math.sign(x), axle = R): Object3D[] {
  const h = width / 2;
  // A tire turned about its axle (built about Y, then laid on its side): sidewalls bulge, the tread is flat.
  const tire = lathe({
    profile: [[0.24, -h], [0.31, -h], [0.345, -h + 0.025], [R - 0.004, -h + 0.06], [R, -h + 0.09], [R, h - 0.09], [R - 0.004, h - 0.06], [0.345, h - 0.025], [0.31, h], [0.24, h], [0.24, -h]],
    position: [x, axle, z], rotate: [0, 0, 90], color: "#101012",
  });
  const side = outward;
  const rim = lathe({ profile: [[0, -h * 0.55], [0.235, -h * 0.55], [0.24, -h * 0.4], [0.24, h * 0.6], [0.2, h * 0.62], [0.06, h * 0.45], [0, h * 0.42]], position: [x, axle, z], rotate: [0, 0, side * 90], color: "#3a3a40", material: "metal", roughness: 0.3 });
  // The compound band on the outer sidewall (a plain colored ring).
  const ring = torus({ radius: 0.3, tube: 0.007, position: [x + side * (h + 0.001), axle, z], rotate: [0, 0, 90], color: band, material: "rubber" });
  // The wheel cover: a shallow carbon dish over the rim's outer face, with a centre-lock nut.
  const cover = lathe({ profile: [[0, -h * 0.5], [0.236, -h * 0.5], [0.236, -h * 0.545], [0.21, -h * 0.565], [0.06, -h * 0.585], [0, -h * 0.585]], position: [x, axle, z], rotate: [0, 0, side * 90], color: CARBON, shader: CARBON_SKIN });
  const nut = lathe({ profile: [[0, -h * 0.58], [0.04, -h * 0.58], [0.04, -h * 0.62], [0.03, -h * 0.64], [0, -h * 0.64]], position: [x, axle, z], rotate: [0, 0, side * 90], color: "#b8b8bc", material: "metal", roughness: 0.25 });
  return [tire, rim, ring, cover, nut];
}

let BODY: { mesh: Mesh; surface: Surface; baked: Mesh } | undefined;

/**
 * One wheel of the car for a race rig (drive.ts `Rig.wheel`): built on its axle (along X), its
 * outer face toward +X. Front and rear tires differ in width; a rig has one wheel, so this is
 * between the two unless `width` is given.
 */
export function f1Wheel(o: { width?: number; band?: string } = {}): Object3D {
  // (Built on its own axle at the origin: the rig lifts it by the wheel's radius itself.)
  const pieces = wheel(0, 0, o.width ?? 0.34, o.band ?? "#e9c21b", 1, 0);
  // (pt.local in a group is measured from its middle: the tire's rubber shader is centred on the hub.)
  return group3d(pieces.map((p) => (p.options.color === "#101012" ? { ...p, options: { ...p.options, shader: rubber([0, 0, 0]) } } : p)), {});
}

export default element({
  name: "f1car",
  size: [1.93, 1.06, 5.88],
  about: "an open-wheel single-seater in a black livery with an accent colour (`accent`, default red) and a race number (`number`, default \"26\"); `band` sets the tire sidewall color; `wheels: false` leaves the wheels off (for a race rig, which turns its own: see f1Wheel)",
}, (o: { band?: string; accent?: string; number?: string; wheels?: boolean }) => {
  const band = o.band ?? "#e9c21b";
  const RED = o.accent ?? RED_DEFAULT;
  const parts: Object3D[] = [];
  const add = (x: Object3D | Object3D[]) => parts.push(...(Array.isArray(x) ? x : [x]));

  // Bodywork: ONE solid. The chassis, engine cover, sidepods, halo and the floor body under them
  // are melted together with real fillets (no seams to see through), and the cockpit, the sidepod
  // inlets, the airbox and the cooling louvres are cut out of it as real openings.
  const podSections: Section[] = [
    { z: 0.4, x: 0.5, y: 0.47, w: 0.15, top: 0.085, bottom: 0.07, n: 3.4, pinch: 0.3 },
    { z: 0.28, x: 0.52, y: 0.47, w: 0.19, top: 0.11, bottom: 0.12, n: 3.6, pinch: 0.45, slope: 0.02 },
    { z: 0.0, x: 0.54, y: 0.45, w: 0.21, top: 0.13, bottom: 0.17, n: 3.8, pinch: 0.6, slope: 0.06 },
    { z: -0.45, x: 0.5, y: 0.42, w: 0.19, top: 0.12, bottom: 0.2, n: 3.4, pinch: 0.7, slope: 0.09 },
    { z: -0.9, x: 0.41, y: 0.37, w: 0.14, top: 0.09, bottom: 0.19, n: 3, pinch: 0.65, slope: 0.07 },
    { z: -1.3, x: 0.31, y: 0.32, w: 0.08, top: 0.06, bottom: 0.15, n: 2.8, pinch: 0.5, slope: 0.03 },
    { z: -1.6, x: 0.24, y: 0.28, w: 0.04, top: 0.04, bottom: 0.1, n: 2.5 },
  ];
  const hoop: V3[] = [[0.27, 0.62, -0.42], [0.29, 0.79, -0.24], [0.27, 0.85, 0.0], [0.19, 0.87, 0.22], [0.0, 0.875, 0.3], [-0.19, 0.87, 0.22], [-0.27, 0.85, 0.0], [-0.29, 0.79, -0.24], [-0.27, 0.62, -0.42]];
  const chain = (path: V3[], r: number) => { const p = smooth(path, 6); return p.slice(1).map((q, i) => capsule(p[i], q, r)); };
  const louvres = [];
  for (let k = 0; k < 6; k++) {
    const z = -1.0 - k * 0.09, y = 0.6 - k * 0.012;
    for (const sd of [1, -1]) {
      const x0 = loftSide(COVER, z, y) ?? 0.15, x1 = loftSide(COVER, z - 0.05, y + 0.07) ?? 0.15;
      louvres.push(capsule([sd * x0, y, z], [sd * x1, y + 0.07, z - 0.05], 0.0075));
    }
  }
  const bodySolid = subtract(
    union([
      solidOf(loftMesh(CHASSIS, 72)),
      solidOf(loftMesh(COVER, 64)),
      solidOf(both(loftMesh(podSections, 72))),
      // The floor body: under the chassis and sidepods, down to the floor.
      block([0, 0.16, -0.2], [0.56, 0.22, 2.3], 0.05),
      union([...chain(hoop, 0.03), ...chain([[0, 0.55, 0.66], [0, 0.72, 0.5], [0, 0.82, 0.38], [0, 0.875, 0.3]], 0.026)]),
    ], { blend: 0.035 }),
    [
      // The cockpit: its opening's outline, sunk deep into the tub.
      solidOf(loftMesh([
        { z: 0.46, y: 0.62, w: 0.11, top: 0.2, bottom: 0.15, n: 2.4 },
        { z: 0.3, y: 0.62, w: 0.19, top: 0.2, bottom: 0.15, n: 2.8 },
        { z: -0.3, y: 0.62, w: 0.205, top: 0.2, bottom: 0.15, n: 3 },
        { z: -0.47, y: 0.62, w: 0.15, top: 0.2, bottom: 0.15, n: 2.6 },
      ], 48)),
      // The sidepod inlets, 20 cm deep.
      solidOf(both(loftMesh([{ z: 0.6, x: 0.5, y: 0.47, w: 0.1, top: 0.05, bottom: 0.036, n: 3.4 }, { z: 0.22, x: 0.505, y: 0.465, w: 0.085, top: 0.04, bottom: 0.03, n: 3.2 }], 48))),
      // The airbox above the driver's head.
      ellipsoid([0, 0.82, -0.2], [0.055, 0.066, 0.13]),
      ...louvres,
    ],
    { blend: 0.012 },
  );
  // (The body's shape is the same for every copy of the car: meshed and baked once per run.)
  BODY ??= (() => { const mesh = solidMesh(bodySolid, { cell: 0.0045 }); return { mesh, surface: surface(mesh), baked: bake(mesh, { rays: 32, reach: 0.3 }) }; })();
  const bodyMesh = BODY.mesh;
  const bodySurface: Surface = BODY.surface;
  // How open each point of it is (pt.uv.x): the inside of the cockpit, the inlets and the
  // undercut come out dark and dull, as they are on the real thing.
  const body = placed(BODY.baked, { id: "body", color: BLACK, material: "glossy" });
  const fin = placed(plate([[-0.42, 0.9], [-0.55, 1.02], [-2.0, 0.6], [-2.05, 0.5], [-1.2, 0.62]], (u, v) => [0, v, u], [1, 0, 0], 0.012), { id: "fin", color: BLACK, material: "glossy" });
  add([body, fin]);

  // The seat back in the cockpit.
  add(loft([{ z: -0.36, y: 0.5, w: 0.15, top: 0.1, bottom: 0.02, n: 3 }, { z: -0.43, y: 0.52, w: 0.16, top: 0.1, bottom: 0.03, n: 3 }], { color: "#141416", material: "matte" }, 48));
  // The padded rim round the cockpit's lip (suede over foam), and the headrest wings either side
  // of the driver's helmet. The rim is laid on the lip: each point dropped onto the body.
  const rim: V3[] = [];
  for (let k = 0; k <= 48; k++) {
    const a = (k / 48) * Math.PI * 2;
    rim.push([Math.cos(a) * 0.215, 0.9, -0.005 + Math.sin(a) * 0.47]);
  }
  add(placed(tubeMesh(bodySurface.project(rim, [0, -1, 0], 0.004), 0.014, 0.75), { color: "#2a0306", roughness: 0.7 }));
  for (const sd of [1, -1]) {
    add(loft([
      { z: -0.22, x: sd * 0.17, y: 0.6, w: 0.03, top: 0.02, bottom: 0.03, n: 2.6 },
      { z: -0.33, x: sd * 0.175, y: 0.615, w: 0.055, top: 0.05, bottom: 0.04, n: 3 },
      { z: -0.46, x: sd * 0.16, y: 0.62, w: 0.06, top: 0.06, bottom: 0.05, n: 3 },
    ], { color: "#2a0306", roughness: 0.65 }, 48));
  }
  add(box({ size: [0.26, 0.12, 0.03], position: [0, 0.6, 0.36], radius: 0.03, color: CARBON }));

  // Roll hoop top and the T-camera on it.
  add(box({ size: [0.18, 0.04, 0.09], position: [0, 0.985, -0.32], radius: 0.015, color: BLACK }));
  add(box({ size: [0.08, 0.02, 0.05], position: [0, 1.015, -0.32], radius: 0.008, color: "#d8d8d8", material: "glossy" }));

  // Floor, plank, edge fences, diffuser with strakes.
  // The floor: a carbon sheet, satin on top, its outer edge rolled up into a rounded lip (the
  // edge wing) from the sidepod mouths back to the rear tires.
  add(placed(plate(roundOutline([[0, 1.15], [0.34, 1.12], [0.58, 0.78], [0.72, 0.45], [0.74, -0.8], [0.68, -1.3], [0.58, -1.46], [-0.58, -1.46], [-0.68, -1.3], [-0.74, -0.8], [-0.72, 0.45], [-0.58, 0.78], [-0.34, 1.12]], 0.05), (u, v) => [u, 0.05, v], [0, 1, 0], 0.02), { id: "floor", color: CARBON, shader: CARBON_SATIN }));
  const lip: V3[] = [];
  for (let k = 0; k <= 30; k++) {
    const z = 0.6 - (k / 30) * 1.85;
    const x = z > 0.45 ? 0.72 - (z - 0.45) * 0.9 : z > -0.8 ? 0.72 + 0.02 * (0.45 - z) / 1.25 : 0.74 - (-0.8 - z) * 0.12;
    lip.push([x + 0.005, 0.072 + 0.012 * Math.sin((k / 30) * Math.PI), z]);
  }
  add(placed(both(tubeMesh(lip, 0.024, 0.38)), { color: CARBON, shader: CARBON_SKIN }));
  add(box({ size: [0.3, 0.012, 2.2], position: [0, 0.034, -0.2], color: "#3a3226", material: "matte" }));
  add(placed(both(merge([
    plate([[0.95, 0.05], [0.95, 0.15], [0.3, 0.1], [0.25, 0.05]], (u, v) => [0.79, v, u], [1, 0, 0], 0.012),
    plate([[0.4, 0.05], [0.4, 0.12], [-0.7, 0.1], [-0.75, 0.05]], (u, v) => [0.81, v, u], [1, 0, 0], 0.01),
  ])), { color: CARBON, shader: CARBON_SKIN }));
  add(placed(plate([[-0.55, -1.45], [0.55, -1.45], [0.55, -2.12], [-0.55, -2.12]], (u, v) => [u, 0.05 + Math.max(0, -1.45 - v) * 0.42, v], [0, 1, 0], 0.012), { color: CARBON, shader: CARBON_SKIN }));
  for (const x of [-0.5, -0.25, 0, 0.25, 0.5]) {
    add(placed(plate([[-1.45, 0.05], [-2.12, 0.05], [-2.12, 0.34], [-1.45, 0.07]], (u, v) => [x, v, u], [1, 0, 0], 0.008), { color: CARBON, shader: CARBON_SKIN }));
  }

  // Front wing: a mainplane under the nose and three flaps stacked behind it, rising outboard,
  // between big endplates; the nose sits on the mainplane on two pillars.
  // Four thin elements with open slots between them: flat and low inboard under the nose, twisting
  // steeper and rising outboard, the outer ends rolling up into the endplates.
  const fw = stack(
    (f) => ({ x: 0.9 * f, y: 0.085 + 0.025 * f * f, lead: 2.95 - 0.05 * f * f, chord: 0.34 - 0.04 * f, angle: 3 + 4 * f * f }),
    [
      (f) => ({ chord: 0.2 - 0.03 * f, angle: 10 + 12 * f * f, roll: -10 * f ** 4 }),
      (f) => ({ chord: 0.165 - 0.03 * f, angle: 18 + 14 * f * f, roll: -14 * f ** 4 }),
      (f) => ({ chord: 0.135 - 0.025 * f, angle: 26 + 14 * f * f, roll: -18 * f ** 4 }),
    ],
    { overlap: 0.03, gap: 0.011 },
  );
  add(placed(both(wing(fw[0], { thick: 0.06, camber: -0.04 })), { id: "frontwing-main", color: BLACK, material: "glossy" }));
  // The flaps start just outside the nose's pillars (inboard of that the mainplane runs alone).
  const outboard = (s: (f: number) => Station, from: number) => (f: number) => s(from + (1 - from) * f);
  add(placed(both(merge(fw.slice(1).map((s) => wing(outboard(s, 0.17), { thick: 0.055, camber: -0.05 })))), { id: "frontwing", color: RED, material: "glossy" }));
  // Endplates: low at the front, rising behind to the last flap's tip, its top turned inward.
  const tip = fw.map((s) => s(1));
  const lastTE = (() => { const t = tip[3], a = (t.angle * Math.PI) / 180; return [t.lead - t.chord * Math.cos(a), t.y + t.chord * Math.sin(a)]; })();
  const fwPlate = roundOutline([
    [3.0, 0.03], [lastTE[0] - 0.03, 0.03], [lastTE[0] - 0.035, lastTE[1] - 0.04], [lastTE[0] + 0.01, lastTE[1] + 0.012],
    [tip[3].lead + 0.02, tip[3].y + 0.035], [tip[2].lead + 0.02, tip[2].y + 0.03], [tip[1].lead + 0.02, tip[1].y + 0.03], [2.98, tip[0].y + 0.035],
  ], 0.03);
  const fwTop = lastTE[1] + 0.02;
  add(placed(both(plate(fwPlate, (u, v) => [0.907 - 0.022 * Math.max(0, (v - 0.1) / (fwTop - 0.1)) ** 2 + 0.035 * ((u - 2.62) / 0.38) ** 2 - 0.012, v, u], [1, 0, 0], 0.01)), { id: "frontwing-endplates", color: RED, material: "glossy" }));
  // A small footplate turning outward along the endplate's bottom.
  add(placed(both(plate([[2.99, 0.0], [2.32, 0.0], [2.32, 0.07], [2.99, 0.07]], (u, v) => [0.9 + v, 0.03, u], [0, 1, 0], 0.008)), { color: CARBON, shader: CARBON_SKIN }));
  add(placed(rods([[[0.06, 0.15, 2.5], [0.05, 0.12, 2.75], 0.012, 0.35], [[-0.06, 0.15, 2.5], [-0.05, 0.12, 2.75], 0.012, 0.35]]), { color: BLACK }));
  // A pitot tube on the nose tip.
  add(placed(rods([[[0, 0.21, 2.66], [0, 0.22, 2.86], 0.004]]), { color: "#cfcfcf", material: "metal" }));

  // Rear wing: mainplane and a flap between tall endplates, on a swan-neck pylon; a beam wing
  // below; the crash structure and its rain light.
  // The mainplane and flap run straight across, then at their ends bend down through a quarter
  // circle into the endplates (the wing and endplate are one rounded piece, as on current cars).
  const RWX = 0.34, RWR = 0.08, RWY = 0.82;
  const curl = (f: number) => {
    // f 0…0.6: straight; 0.6…1: a quarter circle of radius RWR down to vertical.
    if (f <= 0.6) return { x: (RWX * f) / 0.6, y: RWY, roll: 0 };
    const th = ((f - 0.6) / 0.4) * (Math.PI / 2);
    return { x: RWX + RWR * Math.sin(th), y: RWY - RWR * (1 - Math.cos(th)), roll: (th * 180) / Math.PI };
  };
  const rw = stack(
    // (Through the curl both elements flatten to no angle, so at the bottom they lie one behind the other in one vertical plane.)
    (f) => { const c = curl(f); return { x: c.x, y: c.y, lead: -2.33 - 0.01 * f, chord: 0.33, angle: 9 * (1 - c.roll / 90), roll: c.roll }; },
    [(f) => ({ chord: 0.21, angle: 32 * (1 - curl(f).roll / 90) })],
    { overlap: 0.035, gap: 0.014 },
  );
  // (The flap's roll follows the mainplane's: take it from the mainplane at the same f.)
  const rwFlap = (f: number): Station => ({ ...rw[1](f), roll: rw[0](f).roll });
  add(placed(both(wing(rw[0], { thick: 0.075, camber: -0.06, steps: 48 })), { id: "rearwing", color: BLACK, material: "glossy" }));
  add(placed(both(wing(rwFlap, { thick: 0.07, camber: -0.07, steps: 48 })), { id: "rearwing-flap", color: RED, material: "glossy" }));
  // Endplates below the curl: thin, red above and black at their foot, their bottoms swept forward.
  const epX = rw[0](1).x + 0.032;
  const flapTE = (() => { const t = rwFlap(1), a = (t.angle * Math.PI) / 180; return t.lead - t.chord * Math.cos(a); })();
  add(placed(both(plate(roundOutline([[-2.32, RWY - RWR + 0.02], [-2.4, 0.5], [flapTE + 0.12, 0.47], [flapTE, 0.6], [flapTE, RWY - RWR + 0.02]], 0.06), (u, v) => [epX + 0.025 * ((u + 2.33) / 0.48) ** 2 * Math.max(0, (RWY - RWR + 0.02 - v) / 0.3), v, u], [1, 0, 0], 0.01)), { id: "endplates", color: RED, material: "glossy" }));
  // The swan-neck pylon: up from the crash structure, over the mainplane's leading edge, holding it from above.
  add(placed(plate(roundOutline([[-2.12, 0.36], [-2.26, 0.36], [-2.36, 0.8], [-2.31, 0.93], [-2.45, 0.94], [-2.47, 0.9], [-2.38, 0.89], [-2.3, 0.84]], 0.015), (u, v) => [0, v, u], [1, 0, 0], 0.026), { color: BLACK, material: "glossy" }));
  // The beam wing: two small elements low between the diffuser and the crash structure.
  const bw = stack((f) => ({ x: 0.36 * f, y: 0.36 + 0.02 * f * f, lead: -2.2, chord: 0.17, angle: 8 }), [(f) => ({ chord: 0.12, angle: 24 + 4 * f })], { overlap: 0.02, gap: 0.01 });
  add(placed(both(merge(bw.map((s) => wing(s, { thick: 0.08, camber: -0.05, steps: 16 })))), { id: "beamwing", color: BLACK, material: "glossy" }));
  // The flap's actuator pod on the mainplane's centre.
  add(loft([{ z: -2.4, y: RWY + 0.06, w: 0.02, top: 0.025, bottom: 0.02, n: 2.4 }, { z: -2.5, y: RWY + 0.07, w: 0.025, top: 0.03, bottom: 0.025, n: 2.4 }, { z: -2.6, y: RWY + 0.1, w: 0.018, top: 0.02, bottom: 0.02, n: 2.4 }], { color: BLACK, material: "glossy" }, 20));
  add(loft([{ z: -1.95, y: 0.34, w: 0.07, top: 0.06, bottom: 0.06, n: 3 }, { z: -2.32, y: 0.33, w: 0.05, top: 0.045, bottom: 0.045, n: 3 }], { color: CARBON, shader: CARBON_SKIN }));
  add(box({ size: [0.07, 0.035, 0.02], position: [0, 0.33, -2.33], radius: 0.006, color: "#ff2a2a", emissive: [6, 0.4, 0.3] }));

  // Mirrors on stalks from the sidepods.
  add(placed(rods([[[0.36, 0.56, 0.3], [0.5, 0.68, 0.33], 0.009, 0.5], [[-0.36, 0.56, 0.3], [-0.5, 0.68, 0.33], 0.009, 0.5]]), { color: BLACK }));
  // Mirror housings: teardrop pods, round in front, cut flat behind for the glass.
  for (const x of [-0.53, 0.53]) {
    add(loft([
      { z: 0.43, x, y: 0.7, w: 0.025, top: 0.012, bottom: 0.012, n: 2.2 },
      { z: 0.39, x, y: 0.7, w: 0.068, top: 0.027, bottom: 0.026, n: 2.8 },
      { z: 0.34, x, y: 0.7, w: 0.078, top: 0.031, bottom: 0.03, n: 3.6 },
      { z: 0.315, x, y: 0.7, w: 0.078, top: 0.031, bottom: 0.03, n: 3.8 },
    ], { color: RED, material: "glossy" }, 48, { caps: "flat" }));
    add(placed(loftMesh([{ z: 0.317, x, y: 0.7, w: 0.07, top: 0.024, bottom: 0.023, n: 3.8 }, { z: 0.312, x, y: 0.7, w: 0.07, top: 0.024, bottom: 0.023, n: 3.8 }], 48, { caps: "flat" }), { color: "#9aa0a8", material: "metal", roughness: 0.02 }));
  }

  // Suspension: wishbones, track rods, pushrods (front) and pullrods (rear), in carbon.
  const arms: [V3, V3, number, number][] = [];
  const pair = (a: V3, b: V3, r = 0.016, f = 0.4) => arms.push([a, b, r, f], [[-a[0], a[1], a[2]], [-b[0], b[1], b[2]], r, f]);
  pair([0.16, 0.52, 1.98], [FX - 0.14, 0.49, FRONT]); pair([0.16, 0.5, 1.5], [FX - 0.14, 0.49, FRONT]);
  pair([0.13, 0.3, 2.02], [FX - 0.12, 0.25, FRONT]); pair([0.13, 0.28, 1.45], [FX - 0.12, 0.25, FRONT]);
  pair([0.13, 0.33, 1.9], [FX - 0.13, 0.33, FRONT + 0.1], 0.012, 0.6);
  pair([FX - 0.15, 0.27, FRONT - 0.04], [0.18, 0.56, 1.62], 0.014, 0.8);
  pair([0.26, 0.5, -1.38], [RX - 0.15, 0.5, REAR]); pair([0.22, 0.48, -1.95], [RX - 0.15, 0.5, REAR]);
  pair([0.22, 0.28, -1.25], [RX - 0.13, 0.24, REAR]); pair([0.2, 0.28, -1.95], [RX - 0.13, 0.24, REAR]);
  pair([RX - 0.15, 0.48, REAR + 0.03], [0.24, 0.26, -1.5], 0.014, 0.8);
  add(placed(rods(arms), { id: "suspension", color: CARBON, shader: CARBON_SKIN }));
  // Brake ducts and uprights inside each wheel.
  for (const [x, z, w] of [[FX, FRONT, FW], [-FX, FRONT, FW], [RX, REAR, RW], [-RX, REAR, RW]] as [number, number, number][]) {
    add(box({ size: [0.09, 0.26, 0.24], position: [x - Math.sign(x) * (w / 2 + 0.05), R, z], radius: 0.03, color: BLACK }));
  }

  // Wheels.
  if (o.wheels !== false) {
    add(wheel(FX, FRONT, FW, band)); add(wheel(-FX, FRONT, FW, band));
    add(wheel(RX, REAR, RW, band)); add(wheel(-RX, REAR, RW, band));
  }

  // Small aero details, the things that make a car read as engineered rather than modelled:
  // cooling louvres on the engine cover's flanks, a winglet on the halo, camera pods on the nose,
  // a gurney strip on the rear flap, vanes under the nose, winglets on the front brake ducts.
  add(placed(airfoil({ x0: -0.16, x1: 0.16, y: 0.9, lead: 0.24, chord: 0.12, thick: 0.1, camber: 0.04, angle: -4, spanSteps: 8 }), { color: BLACK, material: "glossy" }));
  for (const sd of [1, -1]) {
    add(placed(loftMesh([{ z: 1.42, x: sd * 0.2, y: 0.47, w: 0.022, top: 0.018, bottom: 0.018, n: 2.4 }, { z: 1.25, x: sd * 0.21, y: 0.48, w: 0.025, top: 0.02, bottom: 0.02, n: 2.4 }, { z: 1.12, x: sd * 0.21, y: 0.48, w: 0.02, top: 0.016, bottom: 0.016, n: 2.4 }], 20), { color: BLACK, material: "glossy" }));
    add(placed(rods([[[sd * 0.17, 0.47, 1.3], [sd * 0.2, 0.48, 1.3], 0.006]]), { color: BLACK }));
    add(placed(plate([[2.0, 0.12], [1.55, 0.12], [1.5, 0.2], [1.95, 0.24]], (u, v) => [sd * 0.08, v, u], [1, 0, 0], 0.008), { color: CARBON, shader: CARBON_SKIN }));
    add(placed(airfoil({ x0: sd * 0.56, x1: sd * 0.64, y: 0.5, lead: FRONT + 0.16, chord: 0.12, thick: 0.1, camber: -0.06, angle: 12, spanSteps: 3 }), { color: BLACK, material: "glossy" }));
  }
  // A gurney strip along the flap's trailing edge (the straight part).
  { const t = rwFlap(0), a = (t.angle * Math.PI) / 180;
    add(box({ size: [RWX * 2, 0.02, 0.005], position: [0, t.y + t.chord * Math.sin(a) + 0.008, t.lead - t.chord * Math.cos(a) + 0.003], color: BLACK })); }

  // Number decals: on the nose top and on both sides of the engine cover, each a grid of points
  // dropped onto the body's actual surface (so they follow it exactly, whatever shape it takes).
  const decal = (start: (u: number, v: number) => V3, dir: V3, nu = 24, nv = 14) => {
    const pts: V3[] = [], uvs: [number, number][] = [], indices: number[] = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { pts.push(start(i / nu, j / nv)); uvs.push([i / nu, j / nv]); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
    return placed(customMesh({ positions: bodySurface.project(pts, dir, 0.0015), uvs, indices }), { color: BLACK, shader: numberShader(o.number ?? "26") });
  };
  add(decal((u, v) => [0.1 - 0.2 * u, 1.5, 1.15 + 0.3 * v], [0, -1, 0], 16, 16));
  for (const side of [1, -1]) {
    add(decal((u, v) => [side * 0.6, 0.47 + 0.16 * v, side > 0 ? -0.84 - 0.46 * u : -1.3 + 0.46 * u], [-side, 0, 0]));
  }
  void mirrorX; void sphere;

  // Paint the bodywork now that the car's box (and so `pt.local`'s origin) is known.
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const [a, b] = p.mesh.bounds;
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p.position[k] + a[k]);
      hi[k] = Math.max(hi[k], p.position[k] + b[k]);
    }
  }
  const center: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  parts[parts.indexOf(body)] = { ...body, options: { ...body.options, shader: livery(center, true, rgb(RED)) } };
  parts[parts.indexOf(fin)] = { ...fin, options: { ...fin.options, shader: livery(center, false, rgb(RED)) } };
  for (const p of parts) {
    if (p.options.material === "glossy" && !p.options.shader) parts[parts.indexOf(p)] = { ...p, options: { ...p.options, shader: COAT } };
  }
  for (const p of parts) {
    if (p.options.color !== "#101012") continue;
    parts[parts.indexOf(p)] = { ...p, options: { ...p.options, shader: rubber([p.position[0] - center[0], p.position[1] - center[1], p.position[2] - center[2]]) } };
  }
  return parts;
});

/** An outline with its corners rounded by about `r` (each corner replaced by a short arc). */
function roundOutline(points: [number, number][], r: number): [number, number][] {
  const out: [number, number][] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i], a = points[(i - 1 + n) % n], b = points[(i + 1) % n];
    const da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const k = Math.min(r, da / 2, db / 2);
    const p0: [number, number] = [p[0] + ((a[0] - p[0]) / da) * k, p[1] + ((a[1] - p[1]) / da) * k];
    const p1: [number, number] = [p[0] + ((b[0] - p[0]) / db) * k, p[1] + ((b[1] - p[1]) / db) * k];
    for (let s = 0; s <= 4; s++) {
      const t = s / 4;
      // A quadratic curve from p0 through the corner's pull to p1.
      out.push([(1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p[0] + t * t * p1[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p[1] + t * t * p1[1]]);
    }
  }
  return out;
}

/** A path through points, smoothed with Catmull-Rom (each segment split `k` times). */
function smooth(points: V3[], k: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
    for (let s = 0; s < k; s++) {
      const t = s / k, t2 = t * t, t3 = t2 * t;
      out.push([0, 1, 2].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)) as V3);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}
