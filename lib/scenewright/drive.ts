/**
 * Scenewright driving: tracks, races and cameras that film them.
 *
 * One continuous world, many cameras. A race is simulated once, from the start to the end of the
 * video, with every car in it: cars keep to their lanes, follow, pass, bump and skid as directed,
 * never pass through each other, and their order is one order for the whole film. Cameras are
 * then fitted to that world — chase, trackside, onboard — and cut between on frame boundaries.
 *
 *   const t = oval({ straight: 180, radius: 70, width: 18, banking: 14 });
 *   const r = race(t, [
 *     { id: "car-7", start: { s: 30, lane: -3 }, pace: 62, rig },
 *     { id: "car-12", start: { s: 18, lane: 3 }, pace: [[0, 60], [20, 66]], rig },
 *   ], [pass("car-12", "car-7", { at: 14, side: "left" })]);
 *   return stage([trackSurface(t), ...r.objects], {
 *     camera: cameras([[0, chase(r, "car-7")], [6, trackside(r, "car-12", { at: [40, 3, 30] })]]),
 *   });
 *
 * Everything here is library code on the stage's public objects: offsets and rotations as sampled
 * signals (see `sampled()`), and `registerActor()` so `sw race` can report the race.
 */
import { customMesh, shape, type Camera, type Object3D, type ObjectOptions, type Spot } from "scenewright/stage";
import { log, registerActor, sampled, videoInfo, type Sampled } from "scenewright";

type V3 = [number, number, number];
const DEG = 180 / Math.PI;

// ---------------------------------------------------------------- tracks

/** Where a point of a track is, given how far along it and how far across. */
export interface TrackPoint {
  /** World position on the racing surface. */
  position: V3;
  /** Unit vector along the direction of travel. */
  forward: V3;
  /** Unit vector to the left across the (banked) surface. */
  left: V3;
  /** Unit normal of the (banked) surface. */
  up: V3;
  /** Degrees about the vertical: the heading of `forward` (0 = +Z, 90 = +X). */
  heading: number;
  /** Degrees the surface is tilted about `forward` (positive raises the left side). */
  bank: number;
  /** 1 / turn radius, positive turning left. */
  curvature: number;
}

export interface Track {
  id: string;
  /** Length of one lap of the centerline, meters. */
  length: number;
  /** Width of the racing surface, meters (lanes run from −width/2 to +width/2). */
  width: number;
  /** `s` meters along (any number: laps wrap), `lane` meters left of the centerline. */
  at(s: number, lane?: number): TrackPoint;
}

let tracks = 0;

/**
 * A track from a closed centerline through points [x, z] (smoothed into a curve), `width` meters
 * wide. Turns are banked up to `banking` degrees, the outside of a turn higher, easing in and out.
 */
export function trackFrom(points: [x: number, z: number][], options: { id?: string; width?: number; banking?: number } = {}): Track {
  if (!Array.isArray(points) || points.length < 3) throw new Error("trackFrom(): give at least three [x, z] points of a closed centerline");
  // A closed Catmull-Rom curve through the points, then resampled every 0.5 m.
  const dense: [number, number][] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [points[(i - 1 + n) % n], points[i], points[(i + 1) % n], points[(i + 2) % n]];
    const steps = Math.max(8, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.25));
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      dense.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return fromPolyline(dense, options);
}

/**
 * An oval: two straights `straight` meters long joined by half circles of `radius`, run
 * counter-clockwise seen from above, centered on the origin with the straights along X.
 */
export function oval(options: { id?: string; straight?: number; radius?: number; width?: number; banking?: number } = {}): Track {
  const S = options.straight ?? 180, R = options.radius ?? 70;
  const pts: [number, number][] = [];
  const step = 0.25;
  for (let x = -S / 2; x < S / 2; x += step) pts.push([x, R]);
  for (let a = 0; a < Math.PI; a += step / R) pts.push([S / 2 + R * Math.sin(a), R * Math.cos(a)]);
  for (let x = S / 2; x > -S / 2; x -= step) pts.push([x, -R]);
  for (let a = 0; a < Math.PI; a += step / R) pts.push([-S / 2 - R * Math.sin(a), -R * Math.cos(a)]);
  // (In that order every turn is a left turn: lanes to the left are the inside.)
  return fromPolyline(pts, options);
}

function fromPolyline(raw: [number, number][], options: { id?: string; width?: number; banking?: number }): Track {
  const id = options.id ?? `track${++tracks}`;
  const width = options.width ?? 16;
  const maxBank = ((options.banking ?? 0) * Math.PI) / 180;
  // Arc length along the raw points, then even 0.5 m samples.
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1], b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cum[raw.length];
  const N = Math.max(16, Math.round(length / 0.5));
  const xs = new Float64Array(N), zs = new Float64Array(N);
  let j = 0;
  for (let k = 0; k < N; k++) {
    const s = (k / N) * length;
    while (cum[j + 1] < s) j++;
    const a = raw[j], b = raw[(j + 1) % raw.length];
    const f = (s - cum[j]) / Math.max(cum[j + 1] - cum[j], 1e-9);
    xs[k] = a[0] + (b[0] - a[0]) * f;
    zs[k] = a[1] + (b[1] - a[1]) * f;
  }
  // Heading and curvature at every sample; curvature smoothed over ~15 m so banking eases in.
  const head = new Float64Array(N), curv = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    const p = (k - 1 + N) % N, q = (k + 1) % N;
    head[k] = Math.atan2(xs[q] - xs[p], zs[q] - zs[p]);
  }
  for (let k = 0; k < N; k++) {
    let d = head[(k + 1) % N] - head[(k - 1 + N) % N];
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    // Heading is measured from +Z toward +X, and +X is to the left of a car heading +Z (y up):
    // a left turn raises the heading, so its curvature is positive.
    curv[k] = d / (2 * (length / N));
  }
  const smooth = new Float64Array(N);
  const reach = Math.max(1, Math.round(15 / (length / N)));
  for (let k = 0; k < N; k++) {
    let sum = 0;
    for (let i = -reach; i <= reach; i++) sum += curv[(k + i + N) % N];
    smooth[k] = sum / (2 * reach + 1);
  }
  const peak = Math.max(1e-9, ...Array.from(smooth, Math.abs));
  const at = (s: number, lane = 0): TrackPoint => {
    const u = ((((s % length) + length) % length) / length) * N;
    const i = Math.floor(u) % N, i2 = (i + 1) % N, f = u - Math.floor(u);
    const x = xs[i] + (xs[i2] - xs[i]) * f, z = zs[i] + (zs[i2] - zs[i]) * f;
    let dh = head[i2] - head[i];
    if (dh > Math.PI) dh -= 2 * Math.PI;
    if (dh < -Math.PI) dh += 2 * Math.PI;
    const h = head[i] + dh * f;
    const k = smooth[i] + (smooth[i2] - smooth[i]) * f;
    // Bank: the outside of the turn higher. A left turn (k > 0) has its outside on the right,
    // so the surface tilts with its left side down: a negative bank.
    const bank = -Math.sign(k) * maxBank * Math.min(1, Math.abs(k) / peak);
    const forward: V3 = [Math.sin(h), 0, Math.cos(h)];
    const flatLeft: V3 = [forward[2], 0, -forward[0]];
    const left: V3 = [flatLeft[0] * Math.cos(bank), Math.sin(bank), flatLeft[2] * Math.cos(bank)];
    const up: V3 = [-flatLeft[0] * Math.sin(bank), Math.cos(bank), -flatLeft[2] * Math.sin(bank)];
    // The surface tilts about the centerline, lifted so the low edge of the racing surface is at
    // ground level; beyond that edge (the apron on the inside of a turn) it runs on flat, as on a
    // real oval, instead of tilting down into the ground.
    const lift = Math.abs(Math.sin(bank)) * width / 2;
    return {
      position: [x + left[0] * lane, Math.max(lift + left[1] * lane, 0), z + left[2] * lane],
      forward, left, up, heading: h * DEG, bank: bank * DEG, curvature: curv[i] + (curv[i2] - curv[i]) * f,
    };
  };
  return { id, length, width, at };
}

/**
 * The racing surface of a track as a 3D object: a ribbon `width` (plus `apron` on each side)
 * across, following the banking. Its uv runs across (u, 0…1) and along (v, in meters), so a
 * `surface()` shader can paint lane lines and asphalt: `pt.uv.x * width` is meters across.
 */
export function trackSurface(track: Track, options: ObjectOptions & { apron?: number; step?: number } = {}): Object3D {
  const { apron = 2, step = 1, ...rest } = options;
  const half = track.width / 2 + apron;
  const positions: V3[] = [], uvs: [number, number][] = [], indices: number[] = [];
  const rows = Math.ceil(track.length / step);
  const across = 8;
  for (let r = 0; r <= rows; r++) {
    const s = (r / rows) * track.length;
    for (let c = 0; c <= across; c++) {
      const lane = -half + (2 * half * c) / across;
      positions.push(track.at(s, lane).position);
      uvs.push([c / across, s]);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < across; c++) {
      const a = r * (across + 1) + c, b = a + 1, d = a + across + 1, e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }
  const mesh = customMesh({ positions, indices, uvs });
  const [lo, hi] = mesh.bounds;
  return shape(mesh, { lint: false, ...rest, position: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] });
}

/**
 * Seats in grandstands along a track: `tiers` rows rising `rise` meters each, `depth` meters
 * apart, starting `out` meters beyond the track's edge (on the outside, or in the infield for a
 * negative `out`), one seat every `spacing` meters along it, between `from` and `to` meters along
 * the track. Every seat faces the track. For paint().
 */
export function stands(track: Track, options: { out?: number; tiers?: number; rise?: number; depth?: number; spacing?: number; from?: number; to?: number } = {}): Spot[] {
  const out = options.out ?? 8, tiers = options.tiers ?? 12, rise = options.rise ?? 0.45, depth = options.depth ?? 0.85, spacing = options.spacing ?? 0.65;
  const from = options.from ?? 0, to = options.to ?? track.length;
  const side = out >= 0 ? -1 : 1; // outside is to the right (negative lanes) on a left-hand track
  const seats: Spot[] = [];
  for (let s = from; s < to; s += spacing) {
    for (let k = 0; k < tiers; k++) {
      const lane = side * (track.width / 2 + Math.abs(out) + k * depth);
      const p = track.at(s, lane);
      seats.push({ pos: [p.position[0], 0.6 + k * rise, p.position[2]], yaw: p.heading + (side < 0 ? 90 : -90) });
    }
  }
  return seats;
}

/**
 * The grandstand structure under `stands()`: stepped concrete tiers as one object, following the
 * track the same way (same options).
 */
export function standStructure(track: Track, options: ObjectOptions & { out?: number; tiers?: number; rise?: number; depth?: number; from?: number; to?: number; step?: number } = {}): Object3D {
  const { out = 8, tiers = 12, rise = 0.45, depth = 0.85, from = 0, to = track.length, step = 2, ...rest } = options;
  const side = out >= 0 ? -1 : 1;
  const positions: V3[] = [], indices: number[] = [];
  // A stepped profile across, swept along the track: up the riser, across the tread, per tier.
  const profile: [number, number][] = [[0, 0]];
  for (let k = 0; k < tiers; k++) {
    profile.push([k * depth, 0.6 + k * rise - 0.1], [(k + 1) * depth, 0.6 + k * rise - 0.1]);
  }
  profile.push([tiers * depth, 0]);
  const rows = Math.max(1, Math.ceil((to - from) / step));
  for (let r = 0; r <= rows; r++) {
    const s = from + ((to - from) * r) / rows;
    for (const [across, y] of profile) {
      const p = track.at(s, side * (track.width / 2 + Math.abs(out) - 0.4 + across));
      positions.push([p.position[0], y, p.position[2]]);
    }
  }
  const n = profile.length;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < n - 1; c++) {
      const a = r * n + c, b = a + 1, d = a + n, e = d + 1;
      if (side < 0) indices.push(a, b, d, b, e, d);
      else indices.push(a, d, b, b, d, e);
    }
  }
  const mesh = customMesh({ positions, indices });
  const [lo, hi] = mesh.bounds;
  return shape(mesh, { color: "#8d8a84", material: "matte", lint: false, ...rest, position: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] });
}

// ---------------------------------------------------------------- cars

/** How a car is built: its body (an element or any object built resting on y = 0, centered) and its wheels. */
export interface Rig {
  body: Object3D;
  /** Front to rear axle, meters. */
  wheelbase: number;
  /** Left to right wheel centers, meters. */
  wheelTrack: number;
  wheelRadius: number;
  wheelWidth?: number;
  tire?: string;
  rim?: string;
  /**
   * A detailed wheel to use instead of the plain one: an object built centered on its axle, the
   * axle along X, its outer face (the rim's face) toward +X. Right-side wheels are turned around
   * so their outer face looks out too.
   */
  wheel?: Object3D;
  /** Footprint for collisions: length and width of the car, meters (default from the body's box). */
  length?: number;
  width?: number;
  /** How far the body's bottom sits above the track, meters (default: wheel radius × 0.35). */
  rideHeight?: number;
  /** Hardest braking, m/s² (default 7, a road or stock car; an open-wheel racer brakes at 40–50). */
  brake?: number;
  /** Strongest acceleration, m/s² (default 4; an open-wheel racer: 10–15 at speed). */
  power?: number;
  /** How much the body leans and dips: degrees per m/s² (default 0.5). */
  lean?: number;
}

/** A target speed (m/s): a number, or [time, speed] points eased between. */
export type Pace = number | [t: number, speed: number][];
/** Meters left of the centerline: a number, or [time, lane] points. */
export type Lane = number | [t: number, lane: number][];

export interface CarSpec {
  id: string;
  /** Where it is at the start of the video: meters along the track and across it. */
  start: { s: number; lane: number };
  pace: Pace;
  lane?: Lane;
  rig: Rig;
}

/** Something a car does at a moment: pass another, bump another, skid. */
export type RaceEvent =
  | { kind: "pass"; car: string; other: string; at: number; side: "left" | "right" }
  | { kind: "bump"; car: string; other: string; at: number; strength: number }
  | { kind: "skid"; car: string; at: number; angle: number; duration: number };

/** `car` overtakes `other`, starting at `at` seconds: it pulls out to `side`, goes by, and cuts back in ahead. */
export function pass(car: string, other: string, options: { at: number; side?: "left" | "right" }): RaceEvent {
  return { kind: "pass", car, other, at: options.at, side: options.side ?? "left" };
}
/** `car` closes on `other` from `at` seconds and taps its rear: `other` twitches and wobbles, then recovers. */
export function bump(car: string, other: string, options: { at: number; strength?: number }): RaceEvent {
  return { kind: "bump", car, other, at: options.at, strength: options.strength ?? 1 };
}
/** `car` loses grip at `at`: its tail swings out by `angle` degrees and it slides wide, then catches it. */
export function skid(car: string, options: { at: number; angle?: number; duration?: number }): RaceEvent {
  return { kind: "skid", car, at: options.at, angle: options.angle ?? 25, duration: options.duration ?? 1.6 };
}

/** One car at one moment. */
export interface CarState {
  /** Meters driven (not wrapped) and meters left of the centerline. */
  s: number;
  lane: number;
  /** m/s along the track. */
  speed: number;
  /** World position of the body's bottom center, and its heading in degrees. */
  position: V3;
  heading: number;
}

export interface Race {
  track: Track;
  /** Every body and wheel, ready for a stage: `${id}` and `${id}.wheel-fl`, -fr, -rl, -rr. */
  objects: Object3D[];
  ids: string[];
  /** Per car: how high its roof is above the track (body height + ride height), meters. */
  heights: number[];
  /** Where a car is at time t (seconds). */
  state(id: string, t: number): CarState;
  /** Order at time t: ids from first to last. */
  order(t: number): string[];
  /** Moments two cars touched (bumps that were directed, and any unplanned contact that was resolved). */
  contacts: { t: number; a: string; b: string; planned: boolean }[];
}

function curve(x: number | [number, number][], t: number): number {
  if (typeof x === "number") return x;
  if (t <= x[0][0]) return x[0][1];
  for (let i = 1; i < x.length; i++) {
    if (t <= x[i][0]) {
      const f = (t - x[i - 1][0]) / Math.max(x[i][0] - x[i - 1][0], 1e-9);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * f);
      return x[i - 1][1] + (x[i][1] - x[i - 1][1]) * e;
    }
  }
  return x[x.length - 1][1];
}

/**
 * Simulate a race on `track` for the whole video: every car, every directed event, and the
 * contact between cars, at 120 steps a second. Returns the cars as objects for a stage (bodies
 * and wheels, moved by sampled signals) and a way to ask where any car is at any time.
 */
export function race(track: Track, cars: CarSpec[], events: RaceEvent[] = []): Race {
  const duration = videoInfo().duration;
  const fps = videoInfo().fps;
  const dt = 1 / 120;
  const steps = Math.ceil(duration / dt) + 1;
  const ids = cars.map((c) => c.id);
  const told: Set<RaceEvent> = new Set();
  for (const e of events) {
    for (const who of [e.car, "other" in e ? e.other : e.car]) {
      if (!ids.includes(who)) throw new Error(`race(): an event names car "${who}", which is not in the race (cars: ${ids.join(", ")})`);
    }
  }
  const L = track.length;
  const foot = cars.map((c) => {
    const b = c.rig.body.mesh.bounds;
    return { length: c.rig.length ?? b[1][2] - b[0][2], width: c.rig.width ?? b[1][0] - b[0][0] };
  });
  // State per car.
  const st = cars.map((c) => ({
    s: c.start.s, v: curve(c.pace, 0), lane: c.start.lane, laneV: 0, slip: 0, slipV: 0,
    pitch: 0, pitchV: 0, roll: 0, rollV: 0, mode: null as null | { e: RaceEvent; phase: number; until: number },
  }));
  // Recorded every step: s, lane, speed, slip, pitch, roll.
  const rec = cars.map(() => new Float64Array(steps * 6));
  const contacts: Race["contacts"] = [];
  const gap = (a: number, b: number) => ((((st[a].s - st[b].s) % L) + L * 1.5) % L) - L / 2; // a ahead of b by this much (−L/2…L/2)
  for (let step = 0; step < steps; step++) {
    const t = step * dt;
    // What each car wants: its pace and lane, changed by any event under way.
    const want = cars.map((c, i) => ({ v: curve(c.pace, t), lane: c.lane === undefined ? c.start.lane : curve(c.lane, t), slip: 0, contact: -1 }));
    for (const e of events) {
      const i = ids.indexOf(e.car);
      if (t < e.at) continue;
      if (e.kind === "skid") {
        const u = (t - e.at) / e.duration;
        if (u < 1) {
          want[i].slip = e.angle * Math.sin(Math.PI * Math.min(1, u * 1.6)) * (u < 0.62 ? 1 : Math.max(0, 1 - (u - 0.62) / 0.38));
          want[i].v *= 0.82;
          want[i].lane += -Math.sign(track.at(st[i].s).curvature || 1) * 2.5 * Math.sin(Math.PI * u);
        }
        continue;
      }
      const j = ids.indexOf(e.other);
      const ahead = gap(j, i);
      const len = (foot[i].length + foot[j].length) / 2;
      if (e.kind === "pass") {
        // A pass of a car already behind does nothing: say so (judged once, when the pass is asked for).
        if (!told.has(e)) told.add(e);
        if (told.has(e) && t - e.at < dt * 0.5 && ahead < -len) {
          log(`race(): pass("${e.car}", "${e.other}", { at: ${e.at} }) does nothing — ${e.car} is already ${(-ahead).toFixed(0)} m ahead of ${e.other} then (see \`sw race\`)`);
        }
        // Pull out, go by with a few m/s in hand, then cut in once clear by a car length.
        if (ahead > -len - 4 && t < e.at + 30) {
          // A car cannot pass through the one it overtakes: until it is clear ahead, it goes by
          // on the side it is already on, whatever side was asked for.
          let side = e.side === "left" ? 1 : -1;
          const onSide = Math.sign(st[i].lane - st[j].lane) || side;
          if (onSide !== side && ahead > -len - 1) side = onSide;
          want[i].lane = st[j].lane + side * ((foot[i].width + foot[j].width) / 2 + 1.0);
          want[i].v = Math.max(want[i].v, st[j].v + 4);
        }
      } else if (e.kind === "bump" && t < e.at + 12 && !st[i].mode) {
        // Line up behind it and close in until the noses touch.
        if (ahead > 0) {
          want[i].lane = st[j].lane + 0.3;
          want[i].v = st[j].v + 3 * e.strength;
          want[i].contact = j;
        }
      }
    }
    // Racing in traffic: closing on a car ahead in the same lane, ease off to hold a gap of about
    // a meter (closer when directed to bump it). Without this, cars only stop at contact.
    for (let i = 0; i < cars.length; i++) {
      for (let j = 0; j < cars.length; j++) {
        if (i === j || want[i].contact === j) continue;
        const ahead = gap(j, i);
        const len = (foot[i].length + foot[j].length) / 2, wid = (foot[i].width + foot[j].width) / 2;
        if (ahead <= 0 || ahead > len + 25 || Math.abs(st[i].lane - st[j].lane) > wid + 0.4) continue;
        const room = ahead - len - 1.2;
        want[i].v = Math.min(want[i].v, st[j].v + Math.max(-6, Math.min(4, room * 0.6)));
      }
    }
    // Move every car toward what it wants.
    for (let i = 0; i < cars.length; i++) {
      const c = st[i];
      const rg = cars[i].rig;
      const accel = Math.max(-(rg.brake ?? 7), Math.min(rg.power ?? 4, (want[i].v - c.v) * (rg.brake ?? 7) / 5));
      c.v = Math.max(0, c.v + accel * dt);
      c.s += c.v * dt;
      // Across the track: a critically damped spring toward the wanted lane, limited to the surface.
      const w = 1.4;
      const laneA = w * w * (want[i].lane - c.lane) - 2 * w * c.laneV;
      c.laneV += laneA * dt;
      c.lane += c.laneV * dt;
      const edge = track.width / 2 - foot[i].width / 2 - 0.2;
      if (Math.abs(c.lane) > edge) {
        c.lane = Math.sign(c.lane) * edge;
        c.laneV = 0;
      }
      // Tail out: the slip angle follows the wanted one; a bump adds a kick (below).
      const ws = 6;
      c.slipV += (ws * ws * (want[i].slip - c.slip) - 2 * 0.45 * ws * c.slipV) * dt;
      c.slip += c.slipV * dt;
      // The body on its springs: dips under braking, squats under power, leans out of turns.
      const lean = cars[i].rig.lean ?? 0.5;
      const lateral = c.v * c.v * track.at(c.s, c.lane).curvature + laneA;
      const wp = 9, wr = 7;
      c.pitchV += (wp * wp * (accel * lean * 0.8 - c.pitch) - 2 * 0.35 * wp * c.pitchV) * dt;
      c.pitch += c.pitchV * dt;
      // (Leaning out of a turn: a left turn raises the left side.)
      c.rollV += (wr * wr * (lateral * lean * 0.12 - c.roll) - 2 * 0.3 * wr * c.rollV) * dt;
      c.roll += c.rollV * dt;
    }
    // Contact: no two cars overlap. A directed bump is allowed to touch once, and pushes.
    for (let i = 0; i < cars.length; i++) {
      for (let j = 0; j < cars.length; j++) {
        if (i === j) continue;
        const ahead = gap(j, i);
        // A car sliding at an angle takes up more of the road: its corners swing out.
        const reach = (k: number) => Math.abs(Math.sin((st[k].slip * Math.PI) / 180)) * foot[k].length / 2;
        const len = (foot[i].length + foot[j].length) / 2, wid = (foot[i].width + foot[j].width) / 2 + reach(i) + reach(j);
        // (Nose to tail, no closer than 60 cm: about as close as a drafting car runs, and room
        // for the corners of a car that is turned a little.)
        const close = len + 0.6 + reach(i) + reach(j);
        if (ahead <= 0 || ahead >= close || Math.abs(st[i].lane - st[j].lane) >= wid + 0.35) continue;
        const planned = want[i].contact === j;
        if (planned) {
          // The tap: the car ahead twitches (tail out and back, a step sideways) and gains a little.
          st[j].slipV += 55 * Math.sign(st[i].lane - st[j].lane || 1);
          st[j].laneV += 1.2 * Math.sign(st[j].lane - st[i].lane || 1);
          st[j].v += 1.0;
          st[i].v = st[j].v - 1.5;
          contacts.push({ t, a: cars[i].id, b: cars[j].id, planned: true });
          // (Done: this bump is spent.)
          for (const e of events) if (e.kind === "bump" && e.car === cars[i].id && e.other === cars[j].id && t >= e.at) e.at = Infinity;
        } else if (Math.abs(st[i].lane - st[j].lane) > wid * 0.6) {
          // Alongside: push apart sideways, to a third of a meter between them (a car mid lane
          // change is turned, and its corners reach further than its width).
          const push = (wid + 0.35 - Math.abs(st[i].lane - st[j].lane)) / 2;
          const sgn = Math.sign(st[i].lane - st[j].lane) || 1;
          st[i].lane += sgn * push;
          st[j].lane -= sgn * push;
          st[i].laneV = st[j].laneV = 0;
        } else {
          // Behind: hold station a little back.
          st[i].s -= close - ahead;
          st[i].v = Math.min(st[i].v, st[j].v);
        }
        if (!planned && (contacts.length === 0 || contacts[contacts.length - 1].t < t - 0.5)) contacts.push({ t, a: cars[i].id, b: cars[j].id, planned: false });
      }
    }
    for (let i = 0; i < cars.length; i++) {
      const r = rec[i], c = st[i], o = step * 6;
      r[o] = c.s; r[o + 1] = c.lane; r[o + 2] = c.v; r[o + 3] = c.slip; r[o + 4] = c.pitch; r[o + 5] = c.roll;
    }
  }
  const sample = (i: number, t: number, k: number) => {
    const x = Math.max(0, Math.min(steps - 1, t / dt));
    const a = Math.floor(x), b = Math.min(steps - 1, a + 1), f = x - a;
    return rec[i][a * 6 + k] * (1 - f) + rec[i][b * 6 + k] * f;
  };

  // Poses: the body's bottom center rides the surface; it heads along the track, turned by its
  // sideways motion and its slip, banked with the surface and leaning on its springs.
  const pose = (i: number, t: number) => {
    const s = sample(i, t, 0), lane = sample(i, t, 1), v = sample(i, t, 2);
    const p = track.at(s, lane);
    const laneV = (sample(i, t + 0.01, 1) - sample(i, t - 0.01, 1)) / 0.02;
    const heading = p.heading - Math.atan2(laneV, Math.max(v, 1)) * DEG + sample(i, t, 3);
    return { p, s, lane, v, heading, pitch: sample(i, t, 4), roll: sample(i, t, 5) };
  };
  const objects: Object3D[] = [];
  const rate = Math.max(60, fps * 2);
  cars.forEach((car, i) => {
    const rig = car.rig;
    const ride = rig.rideHeight ?? rig.wheelRadius * 0.35;
    const body: Object3D = {
      ...rig.body,
      options: {
        ...rig.body.options, id: car.id,
        offset: sampled((t) => {
          const q = pose(i, t);
          return [q.p.position[0] + q.p.up[0] * ride, q.p.position[1] + q.p.up[1] * ride, q.p.position[2] + q.p.up[2] * ride];
        }, { rate }),
        rotate: sampled((t) => {
          const q = pose(i, t);
          return [-q.pitch, q.heading, q.p.bank + q.roll];
        }, { rate }),
      },
    };
    objects.push(body);
    const wheel = rig.wheel ?? wheelObject(rig);
    const corners: [string, number, number, boolean][] = [
      ["fl", rig.wheelbase / 2, rig.wheelTrack / 2, true], ["fr", rig.wheelbase / 2, -rig.wheelTrack / 2, true],
      ["rl", -rig.wheelbase / 2, rig.wheelTrack / 2, false], ["rr", -rig.wheelbase / 2, -rig.wheelTrack / 2, false],
    ];
    for (const [name, along, across, front] of corners) {
      objects.push({
        ...wheel,
        options: {
          ...wheel.options, id: `${car.id}.wheel-${name}`, lint: true,
          offset: sampled((t) => {
            const q = pose(i, t);
            const h = (q.heading * Math.PI) / 180;
            const fwd: V3 = [Math.sin(h), 0, Math.cos(h)], lft: V3 = [Math.cos(h), 0, -Math.sin(h)];
            // Each wheel sits on the surface under its own corner (the track tilts under a banked car).
            const wx = q.p.position[0] + fwd[0] * along + lft[0] * across, wz = q.p.position[2] + fwd[2] * along + lft[2] * across;
            const under = track.at(q.s + along, q.lane + across);
            return [wx + under.up[0] * rig.wheelRadius, under.position[1] + under.up[1] * rig.wheelRadius, wz + under.up[2] * rig.wheelRadius];
          }, { rate }),
          rotate: sampled((t) => {
            const q = pose(i, t);
            // Rolling: one turn per circumference driven. Steering: the angle that follows the
            // path's curve over the wheelbase, against any slip.
            const spin = ((q.s / rig.wheelRadius) * DEG) % 360;
            const steer = front ? Math.atan(rig.wheelbase * q.p.curvature) * DEG - sample(i, t, 3) * 0.8 : 0;
            // A right-side wheel is turned around (its face out), so it rolls the other way about its axle.
            return across < 0 ? [-spin, q.heading + steer + 180, 0] : [spin, q.heading + steer, 0];
          }, { rate }),
        },
      });
    }
    registerActor({
      id: car.id, track: track.id, length: L,
      s: sampled((t) => sample(i, t, 0), { rate: fps }), lane: sampled((t) => sample(i, t, 1), { rate: fps }),
    });
  });
  const state = (id: string, t: number): CarState => {
    const i = ids.indexOf(id);
    if (i < 0) throw new Error(`race: no car "${id}" (cars: ${ids.join(", ")})`);
    const q = pose(i, t);
    return { s: q.s, lane: q.lane, speed: q.v, position: q.p.position, heading: q.heading };
  };
  const order = (t: number) => ids.slice().sort((a, b) => state(b, t).s - state(a, t).s);
  const heights = cars.map((c) => (c.rig.body.mesh.bounds[1][1] - c.rig.body.mesh.bounds[0][1]) + (c.rig.rideHeight ?? c.rig.wheelRadius * 0.35));
  return { track, objects, ids, heights, state, order, contacts };
}

/** A wheel: a tire (a fat torus-like lathe) and a rim, centered on its axle, the axle along X. */
function wheelObject(rig: Rig): Object3D {
  const r = rig.wheelRadius, w = rig.wheelWidth ?? r * 0.75;
  const positions: V3[] = [], indices: number[] = [];
  // A lathe about X: profile (radius, x) from the inside of the rim out over the tire and back.
  const profile: [number, number][] = [
    [0, -w * 0.32], [r * 0.62, -w * 0.32], [r * 0.66, -w * 0.5], [r * 0.9, -w * 0.5], [r * 0.99, -w * 0.38],
    [r, 0], [r * 0.99, w * 0.38], [r * 0.9, w * 0.5], [r * 0.66, w * 0.5], [r * 0.62, w * 0.32], [0, w * 0.32],
  ];
  const seg = 32;
  for (const [pr, px] of profile) {
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      positions.push([px, pr * Math.cos(a), pr * Math.sin(a)]);
    }
  }
  for (let p = 0; p + 1 < profile.length; p++) {
    for (let k = 0; k < seg; k++) {
      const a = p * (seg + 1) + k, b = a + 1, c = a + seg + 1, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  return shape(customMesh({ positions, indices }), { position: [0, 0, 0], color: rig.tire ?? "#1b1b1d", material: "rubber" });
}

// ---------------------------------------------------------------- cameras

/**
 * One camera: where it looks (`target`), and from where (`azimuth`, `elevation`, `distance`, as in
 * orbit()), each a number, a point, or a function of the video's time t in seconds.
 */
export interface Shot {
  target: V3 | ((t: number) => V3);
  azimuth: number | ((t: number) => number);
  elevation: number | ((t: number) => number);
  distance: number | ((t: number) => number);
  fov?: number | ((t: number) => number);
  /** The id of what this shot is about (chase, trackside and onboard set it): checked to be in frame. */
  subject?: string;
  /** The camera rides on the subject (onboard): it is not expected in frame, nor the camera outside it. */
  rides?: boolean;
}

const val = <T>(x: T | ((t: number) => T), t: number): T => (typeof x === "function" ? (x as (t: number) => T)(t) : x);

/** A camera at `eye` looking at `target` (both points or functions of time), as a Shot. */
export function lookFrom(eye: V3 | ((t: number) => V3), target: V3 | ((t: number) => V3), fov?: number | ((t: number) => number)): Shot {
  const parts = (t: number) => {
    const e = val(eye, t), g = val(target, t);
    const d = [e[0] - g[0], e[1] - g[1], e[2] - g[2]];
    const dist = Math.max(1e-3, Math.hypot(d[0], d[1], d[2]));
    return { dist, az: Math.atan2(d[0], d[2]) * DEG, el: Math.asin(Math.max(-1, Math.min(1, d[1] / dist))) * DEG };
  };
  return { target, azimuth: (t) => parts(t).az, elevation: (t) => parts(t).el, distance: (t) => parts(t).dist, fov };
}

/** Behind (and above) a car, looking a little ahead of it. */
export function chase(r: Race, id: string, options: { behind?: number; height?: number; side?: number; lead?: number; fov?: number } = {}): Shot {
  const behind = options.behind ?? 9, height = options.height ?? 2.6, side = options.side ?? 0, lead = options.lead ?? 6;
  const look = (t: number): V3 => {
    const c = r.state(id, t), p = r.track.at(c.s + lead, c.lane);
    return [p.position[0], p.position[1] + 1, p.position[2]];
  };
  const eye = (t: number): V3 => {
    const c = r.state(id, t), p = r.track.at(c.s - behind, c.lane + side);
    return [p.position[0], p.position[1] + height, p.position[2]];
  };
  return { ...lookFrom(eye, look, options.fov ?? 40), subject: id };
}

/**
 * A fixed camera beside the track, following a car with its gaze (a long lens by default).
 * Either `at` a point, or placed where the car will be at time `when`: `out` meters off the
 * track's edge (positive outside, negative in the infield), `height` meters up, `ahead` meters
 * further along the track than the car is then (so it comes toward the camera).
 */
export function trackside(r: Race, id: string, options: { at?: V3; when?: number; out?: number; height?: number; ahead?: number; fov?: number; aim?: number }): Shot {
  let at = options.at;
  if (!at) {
    if (options.when === undefined) throw new Error("trackside(): give `at: [x, y, z]`, or `when` (seconds) to place the camera where the car will be then");
    const c = r.state(id, options.when);
    const edge = r.track.width / 2 + (options.out ?? 12);
    // Outside a turn is on the right of a left-hand track: lanes are measured to the left.
    const p = r.track.at(c.s + (options.ahead ?? 25), (options.out ?? 12) >= 0 ? -edge : edge);
    at = [p.position[0], p.position[1] + (options.height ?? 2.5), p.position[2]];
  }
  const eye = at;
  return { ...lookFrom(eye, (t) => {
    const c = r.state(id, t);
    return [c.position[0], c.position[1] + (options.aim ?? 0.8), c.position[2]];
  }, options.fov ?? 22), subject: id };
}

/**
 * Mounted on a car: `offset` meters [right, up, forward] from its bottom center, looking ahead.
 * Default: on the roof, just above the body (its height + ride height + 25 cm), a little back.
 */
export function onboard(r: Race, id: string, options: { offset?: V3; look?: number; fov?: number } = {}): Shot {
  const tall = r.heights[r.ids.indexOf(id)] ?? 1.2;
  // Default: a little above the roof and forward of its middle, looking level down the track, so
  // the road fills the frame and the roof only its bottom edge.
  const [x, y, z] = options.offset ?? [0, tall + 0.3, 0.4];
  const frame = (t: number) => {
    const c = r.state(id, t), h = (c.heading * Math.PI) / 180;
    const fwd: V3 = [Math.sin(h), 0, Math.cos(h)], lft: V3 = [Math.cos(h), 0, -Math.sin(h)];
    return { c, fwd, lft };
  };
  return { ...lookFrom(
    (t) => { const { c, fwd, lft } = frame(t); return [c.position[0] - lft[0] * x + fwd[0] * z, c.position[1] + y, c.position[2] - lft[2] * x + fwd[2] * z]; },
    (t) => { const { c, fwd } = frame(t); const d = options.look ?? 30; return [c.position[0] + fwd[0] * d, c.position[1] + y, c.position[2] + fwd[2] * d]; },
    options.fov ?? 60,
  ), subject: id, rides: true };
}

/**
 * An edit: [startTime, shot] pairs in order. The picture cuts from one shot to the next exactly on
 * the frame at each start time — no in-between move — and the cut times go to the engine, so the
 * motion checks, `sw review` and the fast renderer's history all know where the cuts are.
 * Use the result as a stage's `camera` (add `aperture`, `focus` as usual).
 */
export function cameras(edit: [start: number, shot: Shot][]): Camera & { cuts: number[]; shots: { start: number; subject: string | null; rides: boolean }[]; eyeAt: (t: number) => V3 } {
  if (!Array.isArray(edit) || edit.length === 0) throw new Error("cameras(): give [startTime, shot] pairs, e.g. cameras([[0, chase(r, \"car-7\")], [4, trackside(r, \"car-7\", { at: [30, 3, 20] })]])");
  const { fps } = videoInfo();
  const starts = edit.map(([s]) => Math.round(s * fps) / fps);
  for (let i = 1; i < starts.length; i++) if (!(starts[i] > starts[i - 1])) throw new Error(`cameras(): start times must increase (${starts[i - 1]} then ${starts[i]})`);
  // Each frame (and each half frame, for the shutter) belongs to the shot that started at or
  // before it; sampled at twice the frame rate, so between two samples the camera never blends
  // two shots except across a cut — and a cut falls exactly on a frame.
  const which = (t: number) => {
    let k = 0;
    while (k + 1 < starts.length && t >= starts[k + 1] - 1e-6) k++;
    return edit[k][1];
  };
  const rate = fps * 2;
  const fov = edit.some(([, s]) => s.fov !== undefined);
  // Sampling straddles a cut by at most half a frame: to keep that half frame from blending two
  // shots, the samples right before a cut take the old shot and the first sample at the cut the
  // new one, and the engine reads cut frames exactly at the frame time.
  return {
    target: sampled((t) => val(which(t).target, t), { rate }),
    azimuth: sampled((t) => unwrap(val(which(t).azimuth, t)), { rate }) as unknown as number,
    elevation: sampled((t) => val(which(t).elevation, t), { rate }) as unknown as number,
    distance: sampled((t) => val(which(t).distance, t), { rate }) as unknown as number,
    ...(fov ? { fov: sampled((t) => val(which(t).fov ?? 40, t), { rate }) as unknown as number } : {}),
    cuts: starts.slice(1),
    shots: edit.map(([, shot], k) => ({ start: starts[k], subject: shot.subject ?? null, rides: shot.rides ?? false })),
    // Where the camera is at time t (for paint()'s level of detail; not part of the graph).
    eyeAt: (t: number): V3 => {
      const sh = which(t);
      const g = val(sh.target, t), az = (val(sh.azimuth, t) * Math.PI) / 180, el = (val(sh.elevation, t) * Math.PI) / 180, d = val(sh.distance, t);
      return [g[0] + d * Math.sin(az) * Math.cos(el), g[1] + d * Math.sin(el), g[2] + d * Math.cos(az) * Math.cos(el)];
    },
  };
}

let lastAz = 0;
/** Keep an angle continuous with the one before (no 359° → 1° spin in between). */
function unwrap(a: number): number {
  while (a - lastAz > 180) a -= 360;
  while (a - lastAz < -180) a += 360;
  lastAz = a;
  return a;
}

export type { Sampled };
