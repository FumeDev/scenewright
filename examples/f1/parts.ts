// Shape helpers for building a racing car out of smooth lofted bodywork, airfoils and tubes.
// Everything is built in meters, in the car's own space: nose toward +Z, up +Y, left +X.
import { customMesh, shape, type Mesh, type Object3D, type ObjectOptions } from "scenewright/std";

export type V3 = [number, number, number];

/**
 * One cross-section of a loft, at `z`: `x` its center across, `y` its center height, `w` half its
 * width, `top` and `bottom` how far it reaches above and below `y`, `n` its squareness (2 = an
 * ellipse, 4+ = a rounded box), `pinch` (0–1) how much its lower sides tuck in (an undercut), and
 * `slope` how far its top falls toward its +x side (a sidepod's downwash ramp), in meters.
 */
export interface Section { z: number; x?: number; y: number; w: number; top: number; bottom: number; n?: number; pinch?: number; slope?: number }

/** Catmull-Rom through values (clamped at the ends), at parameter k (0…values.length−1). */
function spline(values: number[], k: number): number {
  const n = values.length, i = Math.min(n - 2, Math.max(0, Math.floor(k))), t = k - i;
  const p0 = values[Math.max(0, i - 1)], p1 = values[i], p2 = values[i + 1], p3 = values[Math.min(n - 1, i + 2)];
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

/**
 * A smooth body swept through sections in order (any z order). Between sections every value
 * follows a spline (`sub` rings per span), so the body curves continuously instead of kinking
 * at each section; each end closes with a rounded cap (`caps: "flat"` for a cut face).
 */
export function loftMesh(sections: Section[], around = 64, o: { sub?: number; caps?: "round" | "flat" } = {}): Mesh {
  const sub = o.sub ?? 8, round = (o.caps ?? "round") === "round";
  const field = (f: (s: Section) => number) => sections.map(f);
  const F = {
    z: field((s) => s.z), x: field((s) => s.x ?? 0), y: field((s) => s.y), w: field((s) => s.w), top: field((s) => s.top),
    bottom: field((s) => s.bottom), n: field((s) => s.n ?? 2.5), pinch: field((s) => s.pinch ?? 0), slope: field((s) => s.slope ?? 0),
  };
  const at = (k: number): Section => ({
    z: spline(F.z, k), x: spline(F.x, k), y: spline(F.y, k), w: Math.max(1e-4, spline(F.w, k)), top: Math.max(1e-4, spline(F.top, k)),
    bottom: Math.max(1e-4, spline(F.bottom, k)), n: Math.max(2, spline(F.n, k)), pinch: Math.min(1, Math.max(0, spline(F.pinch, k))), slope: spline(F.slope, k),
  });
  const rings: { s: Section; scale: number }[] = [];
  const last = sections.length - 1;
  const capRings = (s: Section, dir: number, outward: boolean) => {
    // A cap: rings shrinking on a quarter circle, bulging out by a third of the end's smaller size.
    const bulge = Math.min(s.w, (s.top + s.bottom) / 2) * 0.35;
    const list: { s: Section; scale: number }[] = [];
    for (let c = 1; c <= 5; c++) {
      const phi = (c / 5) * (Math.PI / 2);
      list.push({ s: { ...s, z: s.z + dir * bulge * Math.sin(phi) }, scale: Math.max(0.0, Math.cos(phi)) });
    }
    return outward ? list : list.reverse();
  };
  const dir0 = Math.sign(sections[0].z - sections[Math.min(1, last)].z) || -1;
  const dir1 = Math.sign(sections[last].z - sections[Math.max(0, last - 1)].z) || 1;
  if (round) rings.push(...capRings(sections[0], dir0, false));
  for (let k = 0; k <= last * sub; k++) rings.push({ s: at(k / sub), scale: 1 });
  if (round) rings.push(...capRings(sections[last], dir1, true));
  const positions: V3[] = [], indices: number[] = [];
  for (const { s, scale } of rings) {
    const e = 2 / (s.n ?? 2.5);
    for (let i = 0; i < around; i++) {
      const a = (i / around) * Math.PI * 2;
      const c = Math.cos(a), sn = Math.sin(a);
      const px = Math.sign(c) * Math.pow(Math.abs(c), e);
      const py = Math.sign(sn) * Math.pow(Math.abs(sn), e);
      const below = py < 0;
      const tuck = below ? 1 - (s.pinch ?? 0) * Math.pow(-py, 0.7) : 1;
      // (A cap shrinks toward the section's middle.)
      const yc = s.y + (s.top - s.bottom) / 2 * (1 - scale);
      const fall = below ? 0 : (s.slope ?? 0) * ((px + 1) / 2) * py;
      positions.push([(s.x ?? 0) + px * s.w * tuck * scale, yc + (py * (below ? s.bottom : s.top) - fall) * scale, s.z]);
    }
  }
  // Winding so faces point outward whichever way the sections run (the ring has no seam vertex,
  // so the normals are smooth all the way round).
  const forward = sections[last].z > sections[0].z;
  for (let j = 0; j + 1 < rings.length; j++) {
    for (let i = 0; i < around; i++) {
      const a = j * around + i, b = j * around + ((i + 1) % around), c = a + around, d = b + around;
      if (forward) indices.push(a, c, d, a, d, b);
      else indices.push(a, d, c, a, b, d);
    }
  }
  // Close the ends (a point for a round cap, a fan for a flat one).
  for (const [j, flip] of [[0, forward], [rings.length - 1, !forward]] as [number, boolean][]) {
    const { s, scale } = rings[j];
    const center = positions.push([s.x ?? 0, s.y + (s.top - s.bottom) / 2, s.z]) - 1;
    if (round && scale < 1e-3) continue;
    for (let i = 0; i < around; i++) {
      const a = j * around + i, b = j * around + ((i + 1) % around);
      if (flip) indices.push(center, b, a);
      else indices.push(center, a, b);
    }
  }
  // (The faces above are listed inward; turn each round so the normals point out, as the
  // renderers and inside/outside tests expect. `sw shape` reports a part whose normals point in.)
  for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
  return customMesh({ positions, indices });
}

/** An object from a loft, placed where it was built (its origin is the car's origin). */
export function loft(sections: Section[], options: ObjectOptions = {}, around = 64, o: { sub?: number; caps?: "round" | "flat" } = {}): Object3D {
  return placed(loftMesh(sections, around, o), options);
}

/** Put a mesh built in the car's space back at its own coordinates (a shape's `position` is its box center). */
export function placed(mesh: Mesh, options: ObjectOptions = {}): Object3D {
  const [lo, hi] = mesh.bounds;
  return shape(mesh, { ...options, position: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] });
}

/**
 * An airfoil (a wing element) spanning x0…x1, its leading edge at z = `lead` and height `y`,
 * `chord` long toward −Z, `thick` its thickness as a share of chord, `camber` its curvature
 * (negative curves down: a downforce wing), `angle` degrees its trailing edge rises. Along the span the leading edge may
 * move by `sweep` (z) and `rise` (y), from x0 to x1, and the chord taper to `taper` of itself.
 */
export function airfoil(o: { x0: number; x1: number; y: number; lead: number; chord: number; thick?: number; camber?: number; angle?: number; sweep?: number; rise?: number; taper?: number; spanSteps?: number }): Mesh {
  const thick = o.thick ?? 0.1, camber = o.camber ?? 0.05, ang = ((o.angle ?? 0) * Math.PI) / 180;
  const m = 24, steps = o.spanSteps ?? 12;
  // Chord stations, clustered at the leading edge.
  const xs = Array.from({ length: m + 1 }, (_, i) => (1 - Math.cos((i / m) * Math.PI)) / 2);
  const outline = (u: number): [number, number] => {
    // NACA-like thickness and a simple parabolic camber line; [along chord, up].
    const t = 5 * thick * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
    return [u, 4 * camber * u * (1 - u) + t];
  };
  const lower = (u: number): [number, number] => {
    const t = 5 * thick * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
    return [u, 4 * camber * u * (1 - u) - t];
  };
  // One loop around the section: upper surface tail→nose, lower nose→tail.
  const loop: [number, number][] = [...xs.slice().reverse().map(outline), ...xs.slice(1).map(lower)];
  const positions: V3[] = [], indices: number[] = [];
  for (let s = 0; s <= steps; s++) {
    const f = s / steps;
    const x = o.x0 + (o.x1 - o.x0) * f;
    const chord = o.chord * (1 + ((o.taper ?? 1) - 1) * f);
    // Rise and sweep curve in (flat inboard, turning up and back toward the tip), as wing flaps do.
    const lead = o.lead + (o.sweep ?? 0) * f * f, y0 = o.y + (o.rise ?? 0) * f * f * f;
    for (const [u, v] of loop) {
      // Section in its own plane, turned about the leading edge so the trailing edge rises by `angle`.
      const dz = -u * chord, dy = v * chord;
      const z = lead + dz * Math.cos(ang) + dy * Math.sin(ang);
      const y = y0 - dz * Math.sin(ang) + dy * Math.cos(ang);
      positions.push([x, y, z]);
    }
  }
  const n = loop.length;
  for (let s = 0; s < steps; s++) {
    for (let i = 0; i < n - 1; i++) {
      const a = s * n + i, b = a + 1, c = a + n, d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }
  // Ends closed with fans.
  for (const [s, flip] of [[0, true], [steps, false]] as [number, boolean][]) {
    const base = s * n;
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      cx += positions[base + i][0]; cy += positions[base + i][1]; cz += positions[base + i][2];
    }
    const c = positions.push([cx / n, cy / n, cz / n]) - 1;
    for (let i = 0; i < n - 1; i++) indices.push(...(flip ? [c, base + i + 1, base + i] : [c, base + i, base + i + 1]));
  }
  return customMesh({ positions, indices });
}

/** One span station of a wing element: where its leading edge is, how long and steep its section, and how far the section is rolled outward (90 = the element has curled down into a vertical plate). */
export interface Station { x: number; y: number; lead: number; chord: number; angle: number; roll?: number }

/** Where a station's trailing edge is, and the section's up direction there. */
function trailing(s: Station): { te: V3; up: V3 } {
  const a = (s.angle * Math.PI) / 180, r = ((s.roll ?? 0) * Math.PI) / 180;
  const lift = s.chord * Math.sin(a);
  return {
    te: [s.x + lift * Math.sin(r), s.y + lift * Math.cos(r), s.lead - s.chord * Math.cos(a)],
    up: [Math.sin(r) * Math.cos(a), Math.cos(r) * Math.cos(a), Math.sin(a)],
  };
}

/**
 * A wing element along span stations `at(f)`, f = 0…1: a smooth airfoil (`thick` share of chord,
 * `camber` negative for downforce) whose section is pitched by the station's angle and rolled by
 * its roll, so an element can twist along its span and curl down at its tip.
 */
export function wing(at: (f: number) => Station, o: { thick?: number; camber?: number; steps?: number } = {}): Mesh {
  const thick = o.thick ?? 0.07, camber = o.camber ?? -0.05, steps = o.steps ?? 40, m = 28;
  const xs = Array.from({ length: m + 1 }, (_, i) => (1 - Math.cos((i / m) * Math.PI)) / 2);
  const t = (u: number) => 5 * thick * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
  const c = (u: number) => 4 * camber * u * (1 - u);
  const loop: [number, number][] = [...xs.slice().reverse().map((u) => [u, c(u) + t(u)] as [number, number]), ...xs.slice(1).map((u) => [u, c(u) - t(u)] as [number, number])];
  const positions: V3[] = [], indices: number[] = [];
  for (let k = 0; k <= steps; k++) {
    const s = at(k / steps);
    const a = (s.angle * Math.PI) / 180, r = ((s.roll ?? 0) * Math.PI) / 180;
    for (const [u, v] of loop) {
      const dz = -u * s.chord, dy = v * s.chord;
      const z = s.lead + dz * Math.cos(a) + dy * Math.sin(a);
      const up = -dz * Math.sin(a) + dy * Math.cos(a);
      positions.push([s.x + up * Math.sin(r), s.y + up * Math.cos(r), z]);
    }
  }
  const n = loop.length;
  for (let k = 0; k < steps; k++) {
    for (let i = 0; i < n - 1; i++) {
      const a = k * n + i, b = a + 1, cc = a + n, d = cc + 1;
      indices.push(a, b, d, a, d, cc);
    }
  }
  for (const [k, flip] of [[0, true], [steps, false]] as [number, boolean][]) {
    const base = k * n;
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) { cx += positions[base + i][0]; cy += positions[base + i][1]; cz += positions[base + i][2]; }
    const ctr = positions.push([cx / n, cy / n, cz / n]) - 1;
    for (let i = 0; i < n - 1; i++) indices.push(...(flip ? [ctr, base + i + 1, base + i] : [ctr, base + i, base + i + 1]));
  }
  return customMesh({ positions, indices });
}

/**
 * A stack of slotted wing elements, each one's leading edge tucked just above and ahead of the
 * previous one's trailing edge (`overlap` forward, `gap` up), so the slots stay open along the
 * whole span however the elements twist. `first` places the first element; `rest` gives each
 * later element's chord, angle and roll at f.
 */
export function stack(first: (f: number) => Station, rest: ((f: number) => { chord: number; angle: number; roll?: number })[], o: { overlap?: number; gap?: number } = {}): ((f: number) => Station)[] {
  const overlap = o.overlap ?? 0.03, gap = o.gap ?? 0.012;
  const out: ((f: number) => Station)[] = [first];
  for (const next of rest) {
    const prev = out[out.length - 1];
    out.push((f) => {
      const { te, up } = trailing(prev(f));
      const n = next(f);
      return { x: te[0] + up[0] * gap, y: te[1] + up[1] * gap, lead: te[2] + overlap, chord: n.chord, angle: n.angle, roll: n.roll };
    });
  }
  return out;
}

/** A thin sheet over a grid of (u, v) mapped to 3D by `at` (a decal that follows a curved surface), with uv 0…1 across it. */
export function sheet(u: [number, number], v: [number, number], at: (u: number, v: number) => V3, nu = 24, nv = 12): Mesh {
  const positions: V3[] = [], uvs: [number, number][] = [], indices: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    positions.push(at(u[0] + ((u[1] - u[0]) * i) / nu, v[0] + ((v[1] - v[0]) * j) / nv));
    uvs.push([i / nu, j / nv]);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    indices.push(a, b, d, a, d, c);
  }
  return customMesh({ positions, indices, uvs });
}

/** A loft's section at z, interpolated with the same spline loftMesh() sweeps through (so things laid on the surface sit on it exactly). */
export function sectionAt(sections: Section[], z: number): Section {
  const zs = sections.map((s) => s.z), last = sections.length - 1;
  const rising = zs[last] > zs[0];
  // z along the spline is monotonic for these bodies: find k by bisection.
  let lo = 0, hi = last;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2, zm = spline(zs, mid);
    if ((zm < z) === rising) lo = mid; else hi = mid;
  }
  const k = (lo + hi) / 2;
  const f = (g: (s: Section) => number) => spline(sections.map(g), k);
  return {
    z, x: f((s) => s.x ?? 0), y: f((s) => s.y), w: f((s) => s.w), top: f((s) => s.top), bottom: f((s) => s.bottom),
    n: Math.max(2, f((s) => s.n ?? 2.5)), pinch: Math.min(1, Math.max(0, f((s) => s.pinch ?? 0))), slope: f((s) => s.slope ?? 0),
  };
}

/** Where a loft's surface is: on its +x side at height y and position z (null above or below it). */
export function loftSide(sections: Section[], z: number, y: number): number | null {
  const s = sectionAt(sections, z);
  const py = y >= s.y ? (y - s.y) / s.top : (y - s.y) / s.bottom;
  if (Math.abs(py) >= 1) return null;
  // The loft's points are (sign·|cos|^(2/n), sign·|sin|^(2/n)): so |px|^n + |py|^n = 1.
  const px = Math.pow(1 - Math.pow(Math.abs(py), s.n!), 1 / s.n!);
  const tuck = py < 0 ? 1 - s.pinch! * Math.pow(-py, 0.7) : 1;
  return (s.x ?? 0) + px * s.w * tuck;
}

/** The height of a loft's top surface at (x, z) (its centre height where x is past its side). */
export function loftTop(sections: Section[], z: number, x: number): number {
  const s = sectionAt(sections, z);
  const px = Math.min(1, Math.abs(x - (s.x ?? 0)) / s.w);
  return s.y + s.top * Math.pow(1 - Math.pow(px, s.n!), 1 / s.n!);
}

/** A round rod between two points (suspension arms, struts), `r` thick. Flattened to `flat` of its depth for an aero tube. */
export function rodMesh(a: V3, b: V3, r: number, flat = 1, sides = 20): Mesh {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(d[0], d[1], d[2]);
  const u: V3 = [d[0] / len, d[1] / len, d[2] / len];
  // Two directions across the rod: one as horizontal as possible (its flat side faces up/down).
  let p: V3 = [u[2], 0, -u[0]];
  const pl = Math.hypot(p[0], p[2]);
  p = pl < 1e-6 ? [1, 0, 0] : [p[0] / pl, 0, p[2] / pl];
  const q: V3 = [u[1] * p[2] - u[2] * p[1], u[2] * p[0] - u[0] * p[2], u[0] * p[1] - u[1] * p[0]];
  const positions: V3[] = [], indices: number[] = [];
  for (const end of [a, b]) {
    for (let i = 0; i <= sides; i++) {
      const t = (i / sides) * Math.PI * 2, c = Math.cos(t) * r, s = Math.sin(t) * r * flat;
      positions.push([end[0] + p[0] * c + q[0] * s, end[1] + p[1] * c + q[1] * s, end[2] + p[2] * c + q[2] * s]);
    }
  }
  const ring = sides + 1;
  for (let i = 0; i < sides; i++) indices.push(i, i + 1, ring + i + 1, i, ring + i + 1, ring + i);
  return customMesh({ positions, indices });
}

/** Several rods welded into one mesh. */
export function rods(list: [V3, V3, number, number?][]): Mesh {
  return merge(list.map(([a, b, r, f]) => rodMesh(a, b, r, f ?? 1)));
}

/** A tube swept along a path of points (the halo), `r` thick, with a squashed cross-section `flat`. */
export function tubeMesh(path: V3[], r: number, flat = 1, sides = 28): Mesh {
  const positions: V3[] = [], indices: number[] = [];
  for (let k = 0; k < path.length; k++) {
    const prev = path[Math.max(0, k - 1)], next = path[Math.min(path.length - 1, k + 1)];
    const t: V3 = [next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]];
    const tl = Math.hypot(...t);
    const u: V3 = [t[0] / tl, t[1] / tl, t[2] / tl];
    let p: V3 = [u[2], 0, -u[0]];
    const pl = Math.hypot(p[0], p[2]);
    p = pl < 1e-6 ? [1, 0, 0] : [p[0] / pl, 0, p[2] / pl];
    const q: V3 = [u[1] * p[2] - u[2] * p[1], u[2] * p[0] - u[0] * p[2], u[0] * p[1] - u[1] * p[0]];
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r * flat;
      positions.push([path[k][0] + p[0] * c + q[0] * s, path[k][1] + p[1] * c + q[1] * s, path[k][2] + p[2] * c + q[2] * s]);
    }
  }
  const ring = sides + 1;
  for (let k = 0; k + 1 < path.length; k++) {
    for (let i = 0; i < sides; i++) {
      const a = k * ring + i;
      indices.push(a, a + 1, a + ring + 1, a, a + ring + 1, a + ring);
    }
  }
  return customMesh({ positions, indices });
}

/**
 * A plate given by an outline in a plane: points [u, v] mapped to 3D by `at(u, v)`, `thick` deep
 * along `normal`. Its rim is a half-round (a machined, rounded edge that catches a thin highlight
 * as real parts do), not a square wall. The outline must be star-shaped from its first point.
 */
export function plate(outline: [number, number][], at: (u: number, v: number) => V3, normal: V3, thick: number): Mesh {
  const positions: V3[] = [], indices: number[] = [], uvs: [number, number][] = [];
  const n = outline.length, r = thick / 2, m = 8;
  const [u0, u1] = [Math.min(...outline.map((p) => p[0])), Math.max(...outline.map((p) => p[0]))];
  const [v0, v1] = [Math.min(...outline.map((p) => p[1])), Math.max(...outline.map((p) => p[1]))];
  const uv = (u: number, v: number): [number, number] => [(u - u0) / (u1 - u0 || 1), (v - v0) / (v1 - v0 || 1)];
  const nl = Math.hypot(...normal), N: V3 = [normal[0] / nl, normal[1] / nl, normal[2] / nl];
  // Which way the outline turns, so "outward" is known at each point.
  let area = 0;
  for (let i = 0; i < n; i++) { const p = outline[i], q = outline[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const turn = Math.sign(area) || 1;
  const outward = (i: number): V3 => {
    const p = outline[(i - 1 + n) % n], q = outline[(i + 1) % n];
    const t = [q[0] - p[0], q[1] - p[1]], tl = Math.hypot(t[0], t[1]) || 1;
    const o2 = [(t[1] / tl) * turn, (-t[0] / tl) * turn];
    const e = 1e-3, base = at(outline[i][0], outline[i][1]), moved = at(outline[i][0] + o2[0] * e, outline[i][1] + o2[1] * e);
    let d: V3 = [moved[0] - base[0], moved[1] - base[1], moved[2] - base[2]];
    const k = d[0] * N[0] + d[1] * N[1] + d[2] * N[2];
    d = [d[0] - k * N[0], d[1] - k * N[1], d[2] - k * N[2]];
    const dl = Math.hypot(...d) || 1;
    return [d[0] / dl, d[1] / dl, d[2] / dl];
  };
  // The rim: for each outline point, a half circle from the top face round the edge to the bottom
  // face. Its first and last rings are the faces' own boundaries.
  for (let i = 0; i < n; i++) {
    const p = at(outline[i][0], outline[i][1]), o = outward(i);
    for (let k = 0; k <= m; k++) {
      const a = Math.PI / 2 - (k / m) * Math.PI; // +90° (top) … −90° (bottom)
      const up = Math.sin(a) * r, out = Math.cos(a) * r * 0.9;
      positions.push([p[0] + N[0] * up + o[0] * out, p[1] + N[1] * up + o[1] * out, p[2] + N[2] * up + o[2] * out]);
      uvs.push(uv(outline[i][0], outline[i][1]));
    }
  }
  const ring = m + 1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    for (let k = 0; k < m; k++) {
      const a = i * ring + k, b = a + 1, c = j * ring + k, d = c + 1;
      if (turn > 0) indices.push(a, b, d, a, d, c); else indices.push(a, d, b, a, c, d);
    }
  }
  // The faces: their own vertices (flat), fanned from the first point.
  for (const side of [1, -1]) {
    const base = positions.length;
    for (const [u, v] of outline) {
      const p = at(u, v);
      positions.push([p[0] + N[0] * r * side, p[1] + N[1] * r * side, p[2] + N[2] * r * side]);
      uvs.push(uv(u, v));
    }
    for (let i = 1; i + 1 < n; i++) {
      if (side * turn > 0) indices.push(base, base + i, base + i + 1); else indices.push(base, base + i + 1, base + i);
    }
  }
  // Faces wound so the normals point out of the plate. (Which way the list above runs depends on
  // whether `at` mirrors the outline, so measure: the enclosed volume must come out positive.)
  let vol = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [positions[indices[t]], positions[indices[t + 1]], positions[indices[t + 2]]];
    vol += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  if (vol < 0) for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]];
  return customMesh({ positions, indices, uvs });
}

/** Weld meshes into one (they keep their own vertices and normals). */
export function merge(meshes: Mesh[]): Mesh {
  const positions: V3[] = [], normals: V3[] = [], uvs: [number, number][] = [], indices: number[] = [];
  for (const m of meshes) {
    const base = positions.length;
    for (let i = 0; i < m.vertices.length; i += 8) {
      positions.push([m.vertices[i], m.vertices[i + 1], m.vertices[i + 2]]);
      uvs.push([m.vertices[i + 3], m.vertices[i + 7]]);
      normals.push([m.vertices[i + 4], m.vertices[i + 5], m.vertices[i + 6]]);
    }
    for (const k of m.indices) indices.push(base + k);
  }
  return customMesh({ positions, indices, normals, uvs });
}

/** Mirror a mesh across x = 0 (the car's other side), keeping faces outward. */
export function mirrorX(m: Mesh): Mesh {
  const positions: V3[] = [], normals: V3[] = [], uvs: [number, number][] = [], indices: number[] = [];
  for (let i = 0; i < m.vertices.length; i += 8) {
    positions.push([-m.vertices[i], m.vertices[i + 1], m.vertices[i + 2]]);
    uvs.push([m.vertices[i + 3], m.vertices[i + 7]]);
    normals.push([-m.vertices[i + 4], m.vertices[i + 5], m.vertices[i + 6]]);
  }
  for (let i = 0; i < m.indices.length; i += 3) indices.push(m.indices[i], m.indices[i + 2], m.indices[i + 1]);
  return customMesh({ positions, indices, normals, uvs });
}

/** A mesh and its mirror image, as one. */
export function both(m: Mesh): Mesh {
  return merge([m, mirrorX(m)]);
}
