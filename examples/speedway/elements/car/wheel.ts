// A stock-car wheel: a racing slick (rounded shoulders, raised sidewall lettering of an invented
// tire maker) on a 15-inch steel racing rim with a vented dish, five lug nuts, a hub cap and the
// brake rotor behind. Built centered on its axle: the axle along X, the rim's face toward +X.
// Radius 0.34 m, width 0.30 m — the race rig's `wheel`.
import { group3d, type Object3D } from "scenewright/std";
import { strokeText } from "./font.ts";
import * as M from "./materials.ts";
import { empty, fixWinding, latheX, merge, norm, prism, solid, strip, tube, type MeshData, type V2, type V3 } from "./mesh.ts";

const R = 0.34, HALF = 0.149;

// The tire's cross-section on its outer half (+x): [radius, x], from the bead to the middle of the tread.
const TIRE_HALF: V2[] = [
  [0.19, 0.122], [0.198, 0.13], [0.21, 0.136], [0.23, 0.1415], [0.255, 0.146], [0.28, 0.1485], [0.30, 0.148],
  [0.315, 0.1435], [0.326, 0.135], [0.3335, 0.122], [0.3378, 0.106], [0.3395, 0.088], [0.34, 0.06], [0.34, 0.03], [0.34, 0],
];
/** Where the outer sidewall is (x) at radius r. */
function sidewallX(r: number): number {
  for (let k = 0; k + 1 < TIRE_HALF.length; k++) {
    const [r0, x0] = TIRE_HALF[k], [r1, x1] = TIRE_HALF[k + 1];
    if (r >= r0 && r <= r1) return x0 + ((x1 - x0) * (r - r0)) / Math.max(1e-9, r1 - r0);
  }
  return TIRE_HALF[0][1];
}

function tireMesh(): MeshData {
  // Inner bead → over the tread → outer bead.
  const inner = TIRE_HALF.slice().map(([r, x]) => [r, -x] as V2);
  const outer = TIRE_HALF.slice().reverse().slice(1);
  const m = latheX([...inner, ...outer], 128);
  // Normals point away from the inside of the rubber (toward larger radius on the tread).
  return orientAway(m, (p) => [0, p[1], p[2]]);
}

/** Flip normals that point toward `inward(p)` reversed, then fix the winding. */
function orientAway(m: MeshData, out: (p: V3) => V3): MeshData {
  m.normals = m.normals.map((n, k) => {
    const o = out(m.positions[k]);
    return n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0 ? ([-n[0], -n[1], -n[2]] as V3) : n;
  });
  return fixWinding(m);
}

/** Raised letters on the outer sidewall: each stroke a little capsule-shaped slab following the sidewall. */
function lettering(): MeshData {
  const m = empty();
  const lines: { text: string; cap: number; r0: number; at: number; weight: number }[] = [
    { text: "HALVERN", cap: 0.03, r0: 0.247, at: 0, weight: 0.2 },
    { text: "HALVERN", cap: 0.03, r0: 0.247, at: Math.PI, weight: 0.2 },
    { text: "SPEEDWAY SPECIAL", cap: 0.0125, r0: 0.262, at: Math.PI / 2, weight: 0.2 },
    { text: "RACING SLICK  D-27", cap: 0.0125, r0: 0.262, at: -Math.PI / 2, weight: 0.2 },
  ];
  for (const L of lines) {
    const t = strokeText(L.text, { weight: L.weight, track: 0.12 });
    const half = (L.weight * L.cap) / 2;
    for (const [ax, ay, bx, by] of t.segs) {
      // Text space (meters): u along the circle, v outward.
      const a: V2 = [(ax - t.width / 2) * L.cap, ay * L.cap], b: V2 = [(bx - t.width / 2) * L.cap, by * L.cap];
      const outline = capsule(a, b, half);
      merge(m, raised(outline, L.r0, L.at));
    }
  }
  return m;
}

function capsule(a: V2, b: V2, w: number): V2[] {
  let dx = b[0] - a[0], dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  if (l < 1e-6) { dx = 1; dy = 0; } else { dx /= l; dy /= l; }
  const nx = -dy, ny = dx;
  const pts: V2[] = [];
  const n = 5;
  for (let k = 0; k <= n; k++) {              // around b: from +n to -n through the forward side
    const t = -Math.PI / 2 + (Math.PI * k) / n;
    const c = Math.cos(t), s = Math.sin(t);
    pts.push([b[0] + (dx * c - nx * s) * w * 1 + 0 * nx, b[1] + (dy * c - ny * s) * w]);
  }
  for (let k = 0; k <= n; k++) {              // around a: from -n to +n through the back side
    const t = Math.PI / 2 + (Math.PI * k) / n;
    const c = Math.cos(t), s = Math.sin(t);
    pts.push([a[0] + (dx * c - nx * s) * w, a[1] + (dy * c - ny * s) * w]);
  }
  return pts;
}

/** A text-space outline wrapped onto the sidewall and raised 1.2 mm. */
function raised(outline: V2[], r0: number, at: number): MeshData {
  const H = 0.0012;
  const place = (q: V2, lift: number): V3 => {
    const r = r0 + q[1];
    const phi = at + q[0] / r0;                 // measured from +Y toward −Z: reads left to right seen from +X
    return [sidewallX(r) + lift, r * Math.cos(phi), -r * Math.sin(phi)];
  };
  const m = empty();
  const top = outline.map((q) => place(q, H)), bot = outline.map((q) => place(q, -0.0008));
  // Top: a fan (capsules are convex).
  const c = outline.reduce((s, q) => [s[0] + q[0] / outline.length, s[1] + q[1] / outline.length] as V2, [0, 0] as V2);
  const base = m.positions.length;
  m.positions.push(place(c, H)); m.normals.push([1, 0, 0]); m.uvs.push([0, 0]);
  for (const p of top) { m.positions.push(p); m.normals.push([1, 0, 0]); m.uvs.push([0, 0]); }
  for (let k = 0; k < top.length; k++) m.indices.push(base, base + 1 + k, base + 1 + ((k + 1) % top.length));
  const ring0 = [...bot, bot[0]], ring1 = [...top, top[0]];
  const side = strip(ring0, ring1);
  // Side walls face away from the letter's middle.
  const mid = place(c, 0);
  side.normals = side.normals.map((n, k) => {
    const p = side.positions[k];
    const o: V3 = [0, p[1] - mid[1], p[2] - mid[2]];
    return n[1] * o[1] + n[2] * o[2] < 0 ? ([-n[0], -n[1], -n[2]] as V3) : n;
  });
  merge(m, fixWinding(side));
  return fixWinding(m);
}

function rimMesh(): MeshData {
  // Barrel and flanges, inner flange → outer flange; seen from inside the wheel.
  const prof: V2[] = [
    [0.204, -0.128], [0.2075, -0.134], [0.203, -0.138], [0.193, -0.134], [0.187, -0.124], [0.186, -0.10],
    [0.172, -0.085], [0.168, -0.05], [0.168, 0.02], [0.178, 0.04], [0.186, 0.06], [0.186, 0.11],
    [0.188, 0.124], [0.194, 0.133], [0.204, 0.138], [0.2085, 0.134], [0.206, 0.127],
  ];
  const m = latheX(prof, 112);
  return orientAway(m, (p) => [0, -p[1], -p[2]]);    // face the axle: that is the side we see
}

/** The rim's center: a dished disc with eight vent holes, from the barrel to the hub face. */
const discX = (r: number) => {
  // Hub face at x = 0.045 inside r = 0.10, rising to the barrel weld at r = 0.183, x = 0.075.
  if (r <= 0.1) return 0.045;
  const t = Math.min(1, (r - 0.1) / 0.083);
  return 0.045 + 0.03 * (t * t * (3 - 2 * t));
};
const dDiscX = (r: number) => (discX(r + 1e-4) - discX(r - 1e-4)) / 2e-4;
const HOLES = Array.from({ length: 8 }, (_, k) => { const a = ((k + 0.5) / 8) * Math.PI * 2; return [0.142 * Math.cos(a), 0.142 * Math.sin(a)] as V2; });
const HOLE_R = 0.019;

function discMesh(): MeshData {
  const nr = 36, na = 288, r0 = 0.034, r1 = 0.184;
  const pts: V2[][] = [];
  for (let i = 0; i <= nr; i++) {
    const row: V2[] = [];
    const r = r0 + ((r1 - r0) * i) / nr;
    for (let j = 0; j < na; j++) {
      const a = (j / na) * Math.PI * 2;
      let p: V2 = [r * Math.cos(a), r * Math.sin(a)];
      // A point inside a hole moves out onto its edge, so the holes come out round.
      for (const h of HOLES) {
        const dx = p[0] - h[0], dy = p[1] - h[1], d = Math.hypot(dx, dy);
        if (d < HOLE_R) {
          const ux = d > 1e-6 ? dx / d : 1, uy = d > 1e-6 ? dy / d : 0;
          p = [h[0] + ux * HOLE_R, h[1] + uy * HOLE_R];
        }
      }
      row.push(p);
    }
    pts.push(row);
  }
  const m = empty();
  const to3 = (p: V2): V3 => [discX(Math.hypot(p[0], p[1])), p[0], p[1]];
  const nrm = (p: V2): V3 => { const r = Math.hypot(p[0], p[1]) || 1, g = dDiscX(r); return norm([1, -g * p[0] / r, -g * p[1] / r]); };
  for (const row of pts) for (const p of row) { m.positions.push(to3(p)); m.normals.push(nrm(p)); m.uvs.push([0, 0]); }
  const id = (i: number, j: number) => i * na + (j % na);
  const inHole = (p: V2) => HOLES.some((h) => Math.hypot(p[0] - h[0], p[1] - h[1]) < HOLE_R * 0.995);
  for (let i = 0; i < nr; i++) {
    for (let j = 0; j < na; j++) {
      for (const tri of [[id(i, j), id(i + 1, j), id(i + 1, j + 1)], [id(i, j), id(i + 1, j + 1), id(i, j + 1)]]) {
        const c = tri.map((k) => [m.positions[k][1], m.positions[k][2]] as V2).reduce((s, q) => [s[0] + q[0] / 3, s[1] + q[1] / 3] as V2, [0, 0] as V2);
        if (!inHole(c)) m.indices.push(...tri);
      }
    }
  }
  // The holes' walls: the disc is 4 mm steel.
  for (const h of HOLES) {
    const ring: V3[] = [], back: V3[] = [];
    for (let k = 0; k <= 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      const p: V2 = [h[0] + HOLE_R * Math.cos(a), h[1] + HOLE_R * Math.sin(a)];
      const q = to3(p);
      ring.push(q);
      back.push([q[0] - 0.004, q[1], q[2]]);
    }
    const w = strip(ring, back);
    w.normals = w.normals.map((n, k) => {
      const p = w.positions[k];
      const o: V3 = [0, h[0] - p[1], h[1] - p[2]];     // toward the hole's middle
      return n[1] * o[1] + n[2] * o[2] < 0 ? ([-n[0], -n[1], -n[2]] as V3) : n;
    });
    merge(m, fixWinding(w));
  }
  return fixWinding(m);
}

function lugNuts(): MeshData {
  const m = empty();
  const hex: V2[] = Array.from({ length: 6 }, (_, k) => { const a = (k / 6) * Math.PI * 2 + Math.PI / 6; return [0.0115 * Math.cos(a), 0.0115 * Math.sin(a)] as V2; });
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + Math.PI / 2;
    const cy = 0.0635 * Math.cos(a), cz = 0.0635 * Math.sin(a);
    // u = +Y, v = +Z, axis = +X (right-handed).
    merge(m, prism(hex, [0.045, cy, cz], [0, 1, 0], [0, 0, 1], [1, 0, 0], 0.019, 0.002));
    // The stud's end and a washer face.
    merge(m, tube([0.064, cy, cz], [0.071, cy, cz], 0.0055, 10));
    merge(m, tube([0.0445, cy, cz], [0.048, cy, cz], 0.0135, 14));
  }
  return m;
}

export function wheel(options?: { tire?: string; rim?: string }): Object3D {
  const tireColor = options?.tire ?? "#1b1b1c", rimColor = options?.rim ?? "#8c8f93";
  const pieces: Object3D[] = [
    solid(tireMesh(), { color: tireColor, material: "rubber", shader: M.slickRubber({ color: tireColor }) }),
    solid(lettering(), { color: "#efece2", material: "rubber", shader: M.tireLetters({ color: "#efece2" }) }),
    solid(rimMesh(), { color: rimColor, material: "plastic", shader: M.rimSteel({ color: rimColor }) }),
    solid(discMesh(), { color: rimColor, material: "plastic", shader: M.rimSteel({ color: rimColor }) }),
    solid(lugNuts(), { color: "#c9ccd0", material: "metal", roughness: 0.25 }),
    // Hub cap over the bearing.
    solid(tube([0.04, 0, 0], [0.074, 0, 0], 0.031, 24), { color: "#b8bbbf", material: "metal", roughness: 0.3 }),
    // Brake rotor and its hat, inboard of the hub.
    solid(tube([-0.072, 0, 0], [-0.04, 0, 0], 0.158, 48), { color: "#4a4744", material: "metal", roughness: 0.55 }),
    solid(tube([-0.04, 0, 0], [0.042, 0, 0], 0.085, 32), { color: "#3a3836", material: "metal", roughness: 0.5 }),
  ];
  // Origin at the axle: the parts are symmetric about it except in x, and nothing reaches past the tire.
  return group3d(pieces, { position: [0, 0, 0] });
}

void HALF; void R;
