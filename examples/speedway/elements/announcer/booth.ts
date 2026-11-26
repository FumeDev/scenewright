// The broadcast booth: a press box high over the track. Desk with monitors, a wide window behind
// the announcer, fabric acoustic panels, a wall of timing screens, and the invented network's
// emblem ("Velo Ring": an oval ring cut by a slanted bar, three speed stripes) lit on the desk
// front and on the wall.
//
// Booth space: the floor's middle at `at`, the announcer facing +Z (toward the open front, where
// a camera would stand), the window at his back (−Z). The front side has no wall, for cameras.
import { boxMesh, customMesh, latheMesh, lightFor, shape, type Mesh, type Object3D } from "scenewright/std";
import { add, merge, place, rot, tube, type V3 } from "./geo.ts";
import { LIB } from "./materials.ts";

/** The desk, in booth space. */
export const DESK = { top: 0.76, back: -0.25, front: 0.45, half: 1.3 };
/** The room, in booth space. */
export const ROOM = { back: -1.35, front: 2.2, half: 1.9, height: 2.6, sill: 0.95, head: 2.35 };

/** Where to put announcer() so he sits at this booth's desk: pass the booth's `at` and `facing`. */
export function seat(at: V3, facing = 0): V3 {
  return add(at, rot([0, 0, -0.55], [0, facing, 0]));
}

const k = (code: string) => ({ code });

/** A quad standing up, facing +Z, uv from (0,0) bottom-left to (1,1) top-right, centered on the origin. */
function quad(w: number, h: number): Mesh {
  return customMesh({
    positions: [[-w / 2, -h / 2, 0], [w / 2, -h / 2, 0], [w / 2, h / 2, 0], [-w / 2, h / 2, 0]],
    indices: [0, 1, 2, 0, 2, 3],
    normals: [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]],
    uvs: [[0, 0], [1, 0], [1, 1], [0, 1]],
  });
}

/** An oval ring lying in the XY plane (the emblem), `tube` thick. */
function ovalRing(rx: number, ry: number, tube: number, depth: number, n = 64): Mesh {
  const positions: V3[] = [], indices: number[] = [];
  const loops: [number, number][] = [[1, depth / 2], [1, -depth / 2], [0, -depth / 2], [0, depth / 2]];
  for (const [outer, z] of loops) for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, kx = outer ? 1 : (rx - tube) / rx, ky = outer ? 1 : (ry - tube) / ry;
    positions.push([Math.cos(a) * rx * kx, Math.sin(a) * ry * ky, z]);
  }
  for (let l = 0; l < 4; l++) for (let i = 0; i < n; i++) {
    const a = l * (n + 1) + i, b = a + 1, c = ((l + 1) % 4) * (n + 1) + i, d = c + 1;
    indices.push(a, d, b, a, c, d);
  }
  return customMesh({ positions, indices });
}

/** The emblem, facing +Z, centered on the origin, `w` wide. */
function emblem(w: number): { ring: Mesh; bars: Mesh } {
  const s = w / 0.6;
  const ring = ovalRing(0.3 * s, 0.14 * s, 0.035 * s, 0.02 * s);
  const bars = merge([
    place(boxMesh([0.08 * s, 0.4 * s, 0.024 * s], 0.004 * s), [0.02 * s, 0, 0], [0, 0, -28]),
    ...[0, 1, 2].map((i) => place(boxMesh([(0.16 - i * 0.035) * s, 0.022 * s, 0.024 * s], 0.008 * s), [-(0.39 + i * 0.02) * s + (0.16 - i * 0.035) * s * 0.5 - 0.08 * s, (0.05 - i * 0.05) * s, 0])),
  ]);
  return { ring, bars };
}

// ---------------------------------------------------------------- materials (world space: the booth does not move)

const carpet = k(`${LIB(0)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world;
    s.color = vec3f(0.030, 0.034, 0.042) * (0.8 + 0.4 * m_noise(p * 900.0) + 0.2 * m_fbm(p * 6.0, 3));
    s.roughness = 0.95;
    return s;
}`);
const paint = k(`${LIB(0)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    s.color = base.color * (0.96 + 0.06 * m_fbm(pt.world * 9.0, 3));
    s.roughness = 0.8;
    return s;
}`);
const fabric = (shade: number) => k(`${LIB(0)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world;
    let weave = 0.5 + 0.5 * sin(p.y * 2600.0) * sin((p.x + p.z) * 2600.0);
    s.color = base.color * ${shade.toFixed(3)} * (0.86 + 0.1 * weave + 0.12 * m_noise(p * 160.0));
    let g = pow(1.0 - clamp(abs(dot(pt.normal, pt.view)), 0.0, 1.0), 3.0);
    s.color += vec3f(0.03) * g;
    s.roughness = 0.97;
    return s;
}`);
const ceilingTile = k(`${LIB(0)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world;
    let g = fract(p.xz / 0.6);
    let seam = 1.0 - (1.0 - smoothstep(0.0, 0.012, min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y)))) * 0.5;
    s.color = base.color * seam * (0.85 + 0.3 * m_noise(p * 400.0));
    s.roughness = 0.95;
    return s;
}`);
const deskWood = k(`${LIB(0)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.world;
    let grain = m_fbm(vec3f(p.x * 4.0, p.y * 40.0, p.z * 90.0), 4);
    let ring = 0.5 + 0.5 * sin((p.z + grain * 0.04) * 260.0);
    s.color = mix(vec3f(0.11, 0.05, 0.022), vec3f(0.17, 0.085, 0.04), ring * 0.4 + grain * 0.6);
    s.roughness = 0.42 + 0.12 * m_noise(p * 30.0);
    return s;
}`);
// Screens: the picture is emissive, under a dark glossy glass.
const screen = (picture: string, level: number) => k(`${LIB(0)}
fn sdf_box(p: vec2f, c: vec2f, h: vec2f) -> f32 { let d = abs(p - c) - h; return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0); }
${picture}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let uv = pt.uv;
    var c = picture(uv, pt.time);
    // Pixels: a faint grid of subpixels, only up close.
    c *= 0.92 + 0.08 * sin(uv.x * 2400.0) * sin(uv.y * 1350.0);
    s.color = vec3f(0.004);
    s.emissive = c * ${level.toFixed(3)};
    s.roughness = 0.08;
    return s;
}`);
const TIMING = /* wgsl */ `
fn picture(uv: vec2f, t: f32) -> vec3f {
    var c = mix(vec3f(0.006, 0.012, 0.035), vec3f(0.01, 0.03, 0.07), uv.y);
    // A header strip and twelve rows: position chip, name bar, gap number.
    if (uv.y > 0.9) { c = vec3f(0.02, 0.25, 0.30); }
    let row = floor((0.9 - uv.y) / 0.072);
    let ry = fract((0.9 - uv.y) / 0.072);
    if (uv.y < 0.9 && row < 12.0 && ry > 0.12 && ry < 0.88) {
        let hi = step(abs(row - floor(fract(t * 0.25) * 12.0)), 0.5);
        if (uv.x > 0.04 && uv.x < 0.11) { c = mix(vec3f(0.85), vec3f(0.1, 0.8, 0.9), step(row, 2.5)); }
        let nameLen = 0.32 + 0.18 * fract(sin(row * 12.9898) * 43758.5453);
        if (uv.x > 0.15 && uv.x < 0.15 + nameLen) { c = vec3f(0.75, 0.78, 0.82); }
        if (uv.x > 0.72 && uv.x < 0.92) { c = vec3f(0.95, 0.85, 0.2) * (0.6 + 0.4 * step(0.5, fract(row * 0.37 + t * 0.5))); }
        c = mix(c, c + vec3f(0.08, 0.2, 0.25), hi * 0.5);
    }
    return c;
}`;
const MAP = /* wgsl */ `
fn picture(uv: vec2f, t: f32) -> vec3f {
    var c = vec3f(0.008, 0.02, 0.016);
    let p = (uv - vec2f(0.5)) * vec2f(1.8, 1.0);
    // The oval: two straights and two bends.
    let q = vec2f(max(abs(p.x) - 0.35, 0.0), p.y);
    let d = abs(length(q) - 0.3);
    c = mix(c, vec3f(0.6, 0.65, 0.7), 1.0 - smoothstep(0.012, 0.02, d));
    // Cars going round.
    for (var i = 0; i < 5; i++) {
        let s = fract(t * 0.07 + f32(i) * 0.031) * 6.2831853;
        let per = 2.0 * 0.7 + 6.2831853 * 0.3;
        let x = fract(t * 0.07 - f32(i) * 0.021) * per;
        var pos = vec2f(0.0);
        if (x < 0.7) { pos = vec2f(-0.35 + x, -0.3); }
        else if (x < 0.7 + 3.14159 * 0.3) { let a = (x - 0.7) / 0.3 - 1.5708; pos = vec2f(0.35 + cos(a) * 0.3, sin(a) * 0.3); }
        else if (x < 1.4 + 3.14159 * 0.3) { pos = vec2f(0.35 - (x - 0.7 - 3.14159 * 0.3), 0.3); }
        else { let a = (x - 1.4 - 3.14159 * 0.3) / 0.3 + 1.5708; pos = vec2f(-0.35 + cos(a) * 0.3, sin(a) * 0.3); }
        let col = select(vec3f(0.9, 0.9, 0.95), vec3f(0.1, 0.9, 1.0), i == 0);
        c = mix(c, col * 1.4, 1.0 - smoothstep(0.018, 0.03, length(p - pos)));
        let _u = s;
    }
    return c;
}`;
const FEED = /* wgsl */ `
fn picture(uv: vec2f, t: f32) -> vec3f {
    // A broadcast camera picture: sky, stands, the track, a car crossing; a lower-third strip.
    var c = mix(vec3f(0.35, 0.55, 0.85), vec3f(0.75, 0.85, 0.95), smoothstep(1.0, 0.6, uv.y));
    if (uv.y < 0.62) { c = vec3f(0.22, 0.24, 0.28) * (0.8 + 0.4 * fract(sin(floor(uv.x * 160.0) * 7.1 + floor(uv.y * 90.0) * 3.3) * 4375.85)); }
    if (uv.y < 0.42) { c = vec3f(0.12, 0.30, 0.10); }
    if (uv.y < 0.34 && uv.y > 0.12) { c = vec3f(0.16, 0.16, 0.17); }
    let cx = fract(t * 0.18) * 1.6 - 0.3;
    if (sdf_box(uv, vec2f(cx, 0.22), vec2f(0.07, 0.03)) < 0.0) { c = vec3f(0.85, 0.1, 0.12); }
    if (uv.y < 0.1 && uv.x > 0.05 && uv.x < 0.7) { c = vec3f(0.02, 0.2, 0.25); }
    return c;
}`;

/**
 * The booth set. `at` is the middle of its floor; `facing` turns it (0: the announcer faces +Z).
 * Lit from inside by two ceiling softboxes and the screens; daylight comes in by the window.
 */
export function booth(options: { at: V3; facing?: number; id?: string }): Object3D[] {
  const id = options.id ?? "booth";
  const facing = options.facing ?? 0;
  const turn: V3 = [0, facing, 0];
  const out: Object3D[] = [];
  const W = (m: Mesh) => place(m, options.at, turn);
  const add3 = (name: string, meshes: Mesh[], o: Record<string, unknown>) => {
    const m = W(merge(meshes));
    const [lo, hi] = m.bounds;
    out.push(shape(m, { id: `${id}.${name}`, ...o, position: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] }));
  };
  const bx = (size: V3, at: V3, r = 0, turnB: V3 = [0, 0, 0], soft = 0) => place(boxMesh(size, r, soft), at, turnB);
  const { back, front, half, height, sill, head } = ROOM;
  const t = 0.12;          // wall thickness

  // Shell: floor, ceiling, back wall around the window, side walls.
  add3("floor", [bx([2 * half + 2 * t, 0.04, front - back + t], [0, -0.02, (front + back) / 2 - t / 2])], { color: "#2a2e36", shader: carpet, lint: false });
  add3("ceiling", [bx([2 * half + 2 * t, 0.06, front - back + t], [0, height + 0.03, (front + back) / 2 - t / 2])], { color: "#d9d6cf", shader: ceilingTile, lint: false });
  const win = { x: 1.6 };
  add3("walls", [
    bx([2 * half + 2 * t, sill, t], [0, sill / 2, back - t / 2]),
    bx([2 * half + 2 * t, height - head, t], [0, (height + head) / 2, back - t / 2]),
    bx([half - win.x + t, head - sill, t], [-(win.x + half + t) / 2, (sill + head) / 2, back - t / 2]),
    bx([half - win.x + t, head - sill, t], [(win.x + half + t) / 2, (sill + head) / 2, back - t / 2]),
    bx([t, height, front - back], [-half - t / 2, height / 2, (front + back) / 2]),
    bx([t, height, front - back], [half + t / 2, height / 2, (front + back) / 2]),
  ], { color: "#3b4250", shader: paint, lint: false });
  // Window: a slim dark frame, two mullions, a sill ledge.
  add3("window", [
    bx([2 * win.x + 0.06, 0.05, 0.08], [0, sill + 0.025, back - 0.02]),
    bx([2 * win.x + 0.06, 0.05, 0.08], [0, head - 0.025, back - 0.02]),
    ...[-1, 1].map((s) => bx([0.05, head - sill, 0.08], [s * (win.x + 0.005), (sill + head) / 2, back - 0.02])),
    ...[-1, 1].map((s) => bx([0.04, head - sill, 0.06], [s * win.x / 3, (sill + head) / 2, back - 0.02])),
  ], { color: "#15171b", material: "metal", roughness: 0.4, lint: false });
  add3("sill", [bx([2 * win.x + 0.1, 0.03, 0.22], [0, sill - 0.015, back + 0.08], 0.01)], { color: "#b9b3a6", roughness: 0.5, lint: false });

  // Acoustic panels: fabric-wrapped, slightly padded, on both side walls and under the window.
  const panelsA: Mesh[] = [], panelsB: Mesh[] = [];
  for (const s of [-1, 1]) for (let row = 0; row < 2; row++) for (let col = 0; col < 4; col++) {
    if (s < 0 && row === 1 && col < 3) continue;     // (the left wall carries the screens up there)
    const z = back + 0.45 + col * 0.82, y = 0.55 + row * 0.95;
    const m = bx([0.06, 0.86, 0.76], [s * (half - 0.03), y + 0.3, z], 0.015, [0, 0, 0], 0.25);
    ((row + col) % 2 === 0 ? panelsA : panelsB).push(m);
  }
  for (let col = 0; col < 4; col++) (col % 2 ? panelsA : panelsB).push(bx([0.78, 0.62, 0.05], [-1.2 + col * 0.8, 0.36, back + 0.025], 0.015, [0, 0, 0], 0.25));
  add3("panels-a", panelsA, { color: "#3e4a5c", shader: fabric(1.0), lint: false });
  add3("panels-b", panelsB, { color: "#23272e", shader: fabric(1.0), lint: false });

  // Ceiling softboxes over the front of the desk: the key light on the announcer's face.
  const glow = lightFor("#fff3e6", { area: 0.6, distance: 1.6, level: 1.2 });
  add3("softboxes", [bx([1.1, 0.03, 0.55], [0, height - 0.02, 0.55]), bx([0.9, 0.03, 0.45], [0, height - 0.02, -0.75])], { color: "#ffffff", emissive: glow, lint: false });
  add3("softbox-frames", [bx([1.18, 0.05, 0.63], [0, height - 0.035, 0.55], 0.005), bx([0.98, 0.05, 0.53], [0, height - 0.035, -0.75], 0.005)].map((m) => m), { color: "#1b1c1f", material: "metal", roughness: 0.5, lint: false });

  // A talent light: a soft LED panel on a ceiling arm, front left of the desk, aimed at the seat.
  const talentAt: V3 = [-0.75, 1.85, 0.75];
  const aim: V3 = [Math.atan2(1.85 - 1.15, Math.hypot(0.75, 0.75 + 0.55)) * 180 / Math.PI, Math.atan2(0.75, -1.3) * 180 / Math.PI, 0];
  add3("talent-light", [place(quad(0.5, 0.32), talentAt, aim)], { color: "#ffffff", emissive: lightFor("#fff6ec", { area: 0.16, distance: 1.55, level: 1.1 }), lint: false, castShadow: false });
  add3("talent-light-body", [
    place(boxMesh([0.56, 0.38, 0.05], 0.01), add(talentAt, rot([0, 0, -0.03], aim)), aim),
    bx([0.03, height - 2.06, 0.03], [talentAt[0], (height + 2.06) / 2, talentAt[2]]),
  ], { color: "#202226", material: "metal", roughness: 0.5, lint: false });

  // The desk: a wooden top, a dark front panel with the lit emblem, the announcer's chair behind it.
  add3("desk-top", [bx([2 * DESK.half, 0.04, DESK.front - DESK.back], [0, DESK.top - 0.02, (DESK.front + DESK.back) / 2], 0.012)], { color: "#3a2416", shader: deskWood });
  add3("desk-body", [
    bx([2 * DESK.half - 0.04, DESK.top - 0.06, 0.04], [0, (DESK.top - 0.04) / 2 + 0.01, DESK.front - 0.04]),
    ...[-1, 1].map((s) => bx([0.04, DESK.top - 0.06, DESK.front - DESK.back - 0.06], [s * (DESK.half - 0.04), (DESK.top - 0.04) / 2 + 0.01, (DESK.front + DESK.back) / 2])),
  ], { color: "#16191f", roughness: 0.45 });
  const logoFront = emblem(0.5);
  const logoAt: V3 = [0, 0.42, DESK.front - 0.005];
  add3("logo-desk", [place(logoFront.ring, logoAt), place(logoFront.bars, add(logoAt, [0, 0, 0.004]))], { color: "#f2f6f8", emissive: [2.4, 3.2, 3.4], lint: false });
  add3("logo-plate", [bx([0.7, 0.36, 0.012], add(logoAt, [0, 0, -0.008]), 0.02)], { color: "#0b0d10", roughness: 0.3, lint: false });

  // The chair: a padded high back and seat on a column.
  const chairZ = -0.55;
  add3("chair", [
    bx([0.56, 0.1, 0.52], [0, 0.47, chairZ], 0.04, [0, 0, 0], 0.4),
    bx([0.54, 0.72, 0.1], [0, 0.98, chairZ - 0.3], 0.05, [-8, 0, 0], 0.45),
  ], { color: "#181a1e", roughness: 0.6, lint: false });
  add3("chair-base", [bx([0.06, 0.38, 0.06], [0, 0.23, chairZ], 0.02), ...[0, 72, 144, 216, 288].map((a) => bx([0.04, 0.03, 0.34], add([0, 0.04, chairZ], rot([0, 0, 0.17], [0, a, 0])), 0.01, [0, a, 0]))], { color: "#6c7078", material: "metal", lint: false });

  // Desk monitors facing the announcer (their glow lights his face), with a picture each.
  const deskScreens: [string, V3, number][] = [["feed", [-0.72, 0, 0.08], 1], ["map", [0.72, 0, 0.08], 1]];
  const bodies: Mesh[] = [];
  for (const [name, p] of deskScreens) {
    const c = add(p, [0, DESK.top + 0.31, 0]);
    // A screen's front faces the seat: turn the quad from +Z toward the seat.
    const towards: V3 = [-6, Math.atan2(-p[0], chairZ - p[2]) * 180 / Math.PI, 0];
    bodies.push(place(boxMesh([0.62, 0.38, 0.035], 0.008), add(c, rot([0, 0, -0.02], towards)), towards));
    bodies.push(bx([0.04, 0.26, 0.04], add(p, [0, DESK.top + 0.13, 0]), 0.01));
    bodies.push(bx([0.24, 0.015, 0.18], add(p, [0, DESK.top + 0.008, 0]), 0.006));
    const pic = name === "feed" ? FEED : MAP;
    add3(`screen-${name}`, [place(quad(0.58, 0.34), add(c, rot([0, 0, 0.0005], towards)), towards)], { color: "#050505", shader: screen(pic, 2.2), lint: false, castShadow: false });
  }
  // A wall of screens on the left: the timing tower and the race picture.
  const wallScreens: [string, V3, string][] = [["tower", [-half + 0.06, 1.62, -0.75], TIMING], ["wall-feed", [-half + 0.06, 1.62, 0.25], FEED], ["wall-map", [-half + 0.06, 1.62, 1.25], MAP]];
  for (const [name, c, pic] of wallScreens) {
    const towards: V3 = [0, 90, 0];
    bodies.push(place(boxMesh([0.9, 0.54, 0.05], 0.01), add(c, [-0.03, 0, 0]), towards));
    add3(`screen-${name}`, [place(quad(0.86, 0.5), add(c, [0.0, 0, 0]), towards)], { color: "#050505", shader: screen(pic, 1.8), lint: false, castShadow: false });
  }
  add3("monitors", bodies, { color: "#0e0f12", roughness: 0.35, lint: false });

  // The emblem again, as a lightbox on the right wall.
  const big = emblem(0.9);
  const wallAt: V3 = [half - 0.07, 1.95, 0.6];
  add3("logo-wall", [place(big.ring, wallAt, [0, -90, 0]), place(big.bars, add(wallAt, [-0.004, 0, 0]), [0, -90, 0])], { color: "#f2f6f8", emissive: [2.2, 3.0, 3.2], lint: false });

  // Props on the desk: a mug and a stack of race notes.
  add3("notes", [bx([0.21, 0.012, 0.297], [-0.32, DESK.top + 0.006, 0.12], 0.002, [0, 12, 0]), bx([0.21, 0.004, 0.297], [-0.3, DESK.top + 0.014, 0.13], 0.001, [0, 4, 0])], { color: "#ece8de", roughness: 0.85, lint: false });
  const mugAt: V3 = [0.42, DESK.top, 0.2];
  add3("mug", [
    place(latheMesh([[0, 0], [0.04, 0], [0.042, 0.004], [0.042, 0.1], [0.036, 0.1], [0.036, 0.008], [0, 0.008]], 40), mugAt),
    tube([add(mugAt, [0.04, 0.078, 0]), add(mugAt, [0.068, 0.07, 0]), add(mugAt, [0.068, 0.03, 0]), add(mugAt, [0.04, 0.022, 0])], 0.006, { sides: 10 }),
  ], { color: "#1f6f78", material: "glossy", lint: false });
  return out;
}
