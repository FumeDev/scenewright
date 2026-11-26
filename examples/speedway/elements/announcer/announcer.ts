// Gus Gravelthroat: the race announcer — an old toad in a tweed blazer and a broadcast headset.
//
//   import { announcer } from "./elements/announcer/announcer.ts";
//   import { booth, seat } from "./elements/announcer/booth.ts";
//   const set = booth({ at: [40, 12, -30], facing: 180 });
//   const gus = announcer({ at: seat([40, 12, -30], 180), facing: 180, voice: "./elements/announcer/line1.m4a", start: 2 });
//   stage([...set, ...gus, ...], { … });
//
// He is several objects (the jaw, lids and brows are blend shapes, the eyes turn on their own),
// all moving with one head rig. Times (`start`, `look(t)`) are on the clock of wherever you call
// it: film time outside scenes, the scene's own time inside one.
import {
  audio, blinks, key, lipsync, morph, sampled, shape, sphere, videoInfo, voice,
  type Mesh, type Object3D, type Signal,
} from "scenewright/std";
import { add, arc, blob, grid, merge, mul, orient, place, positionsOf, rot, smooth, sub, tube, unit, unrot, warp, type V3 } from "./geo.ts";
import { bodySkin, browSkin, cotton, dottedSilk, eyeShader, foam, headSkin, leatherette, mouthShader, tweed } from "./materials.ts";
import { DESK } from "./booth.ts";

export interface AnnouncerOptions {
  /** Where he sits: the floor point under his seat (use `seat()` from booth.ts to put him at the booth's desk). */
  at: V3;
  /** Which way he faces, degrees about the vertical (0 = toward +Z). */
  facing?: number;
  /** The recorded line, relative to the FILM (the script that calls video()). */
  voice: string;
  /** When the line starts, seconds. */
  start: number;
  /** More lines, each `voice` (relative to the film) at `start`: he speaks them all, in order. */
  more?: { voice: string; start: number }[];
  /** What his eyes look at, a world point as a function of time. Default: ahead, after a glance at his monitor. */
  look?: (t: number) => V3;
  /** Prefix of every id he creates. Default "announcer". */
  id?: string;
  /** Play the line too (audio()). Default true; false if the film mixes the voice itself. */
  sound?: boolean;
  /** Height of the desk his forearms rest on. Default the booth's (0.76 m). */
  desk?: number;
}

// ---------------------------------------------------------------- the head's shape (head space: meters from the neck pivot)

const NECK: V3 = [0, 1.0, 0];                    // the head turns about this point (character space)
const C: V3 = [0, 0.12, 0.04];                   // middle of the skull
const R: V3 = [0.2, 0.14, 0.18];                 // its radii
const MOUTH = 12;                                // the mouth line, degrees below the front
const HINGE: V3 = [0, 0.14, -0.03];              // the jaw opens about the X axis through this point
const JAW_DEG = 18;                              // fully open
const EYE_R = 0.056;
const EYES: V3[] = [[-0.098, 0.225, 0.105], [0.098, 0.225, 0.105]];
const NU = 64, NV = 120;                         // head grid: around the X axis (pole to pole) × around the slit

/** Unit direction for grid coordinates: u from the −X pole to the +X pole, v once around starting at the mouth. */
function dirOf(u: number, v: number): V3 {
  const ph = u * Math.PI, th = ((MOUTH + v * 360) * Math.PI) / 180;
  return [-Math.cos(ph), -Math.sin(th) * Math.sin(ph), Math.cos(th) * Math.sin(ph)];
}

/** The skull's surface: a flattened top, jowls, a blunt snout, a bead along the lips. `k` shrinks it (the mouth bag inside). */
function skull(u: number, v: number, k = 1, bead = true): V3 {
  const d = dirOf(u, v);
  const dy = d[1] - 0.22 * Math.max(d[1], 0) ** 2;
  const jowl = 1 + 0.13 * smooth(-0.1, -0.7, d[1]) * (1 - Math.max(d[2], 0) ** 2);
  const dz = d[2] - 0.1 * Math.max(d[2], 0) ** 4 - 0.12 * Math.max(-d[2], 0) ** 2;
  // Eye mounds: the skin rises around each eye.
  let mound = 0;
  for (const e of EYES) {
    const p0: V3 = [C[0] + d[0] * R[0], C[1] + dy * R[1], C[2] + dz * R[2]];
    const dd = Math.hypot(p0[0] - e[0], (p0[1] - e[1]) * 1.1, p0[2] - (e[2] - 0.03));
    mound = Math.max(mound, 0.042 * Math.exp(-((dd / 0.068) ** 2)));
  }
  const q = Math.min(v, 1 - v) * Math.PI * 2;
  const lip = bead ? 0.0032 * Math.exp(-((q / 0.07) ** 2)) * Math.sqrt(Math.sin(u * Math.PI)) : 0;
  const m = bead ? mound : 0;
  // The lips roll inward at the slit, toward the mouth bag: an open mouth shows wet lip, not the inside of the skin.
  const kk = bead ? k * (1 - 0.11 * Math.exp(-((q / 0.03) ** 2)) * Math.sqrt(Math.sin(u * Math.PI))) : k;
  return add(C, [d[0] * jowl * R[0] * kk + d[0] * (lip + m), dy * R[1] * kk + d[1] * (lip + m), dz * R[2] * kk + d[2] * (lip + m)]);
}

/** How much of the jaw a point on the slit grid belongs to (1 = all of it), from its v. */
function jawOf(u: number, v: number, closed: boolean): number {
  const deg = v * 360;
  let w: number;
  if (closed) {
    // The mouth bag has no slit: its front stretches across the opening.
    const a = deg > 180 ? deg - 360 : deg;
    w = a < 100 ? smooth(-28, 14, a) : 1 - smooth(100, 175, a);
  } else w = deg < 100 ? 1 : 1 - smooth(100, 175, deg);
  return w * smooth(0, 0.4, Math.sin(u * Math.PI));     // the corners stay put
}

const nearLips = (v: number) => Math.exp(-(((Math.min(v, 1 - v) * Math.PI * 2) / 0.45) ** 2));

/** The four mouth shapes for a mesh built on the slit grid. */
function mouthTargets(rest: V3[], w: number[], uv: [number, number][]) {
  const hinge = (p: V3, deg: number): V3 => {
    const q = sub(p, HINGE), a = (deg * Math.PI) / 180;
    return add(HINGE, [q[0], q[1] * Math.cos(a) - q[2] * Math.sin(a), q[1] * Math.sin(a) + q[2] * Math.cos(a)]);
  };
  const front = (i: number) => Math.max(dirOf(uv[i][0], uv[i][1])[2], 0);
  return {
    open: (_p: V3, _n: V3, i: number): V3 => sub(add(hinge(rest[i], JAW_DEG * w[i]), [0, -0.006 * w[i], 0]), rest[i]),
    wide: (_p: V3, _n: V3, i: number): V3 => {
      const m = nearLips(uv[i][1]), x = (rest[i][0] - C[0]) / R[0];
      return [x * 0.016 * m, 0.007 * m * Math.abs(x) - 0.002 * m * w[i], -0.006 * m * Math.abs(x)];
    },
    round: (_p: V3, _n: V3, i: number): V3 => {
      const m = nearLips(uv[i][1]) * front(i) ** 2;
      return [-(rest[i][0] - C[0]) * 0.32 * m, 0, 0.016 * m];
    },
    closed: (_p: V3, _n: V3, i: number): V3 => {
      const m = nearLips(uv[i][1]) * front(i);
      return add(sub(hinge(rest[i], -2.5 * w[i]), rest[i]), [0, 0, 0.003 * m]);
    },
  };
}

/** The head (with its slit mouth) or the mouth bag, as a grid mesh with what morph() needs. */
function slitMesh(k: number, closed: boolean) {
  const m = orient(grid(NU, NV, (u, v) => skull(u, v, k, !closed)), C);
  const rest = positionsOf(m);
  const uv: [number, number][] = rest.map((_, i) => [(i % (NU + 1)) / NU, Math.floor(i / (NU + 1)) / NV]);
  const w = uv.map(([u, v]) => jawOf(u, v, closed));
  return { mesh: m, targets: mouthTargets(rest, w, uv) };
}

// ---------------------------------------------------------------- the voice

/** A path given relative to the film, made relative to this file (which is how voice() and audio() read paths). */
function fromFilm(path: string): string {
  if (path.startsWith("/")) return path;
  const files = [...(new Error().stack ?? "").matchAll(/\(?([^\s()]+?\.[jt]s):\d+:\d+\)?/g)].map((m) => m[1]).filter((f) => !f.startsWith("scenewright"));
  const mine = files[0], film = files[files.length - 1];
  const parts = (p: string) => {
    const out: string[] = [];
    for (const s of p.split("/")) {
      if (s === "" || s === ".") continue;
      if (s === ".." && out.length && out[out.length - 1] !== "..") out.pop();
      else out.push(s);
    }
    return out;
  };
  const dir = (f: string) => parts(f).slice(0, -1);
  const target = parts([...dir(film), ...parts(path)].join("/"));
  const from = dir(mine);
  let k = 0;
  while (k < from.length && k < target.length && from[k] === target[k]) k++;
  return [...from.slice(k).map(() => ".."), ...target.slice(k)].join("/") || ".";
}

/** Moments of emphasis in a line: where loudness jumps, strongest first. */
function emphasis(loud: number[], rate: number): { t: number; s: number }[] {
  const env: number[] = [];
  let e = 0;
  for (const l of loud) env.push((e += (l - e) * (l > e ? 0.5 : 0.12)));
  const rise = env.map((x, i) => x - (env[Math.max(0, i - 8)] ?? 0));
  const hits: { t: number; s: number }[] = [];
  for (let i = 8; i < rise.length - 8; i++) {
    let peak = rise[i] > 0.22;
    for (let j = i - 10; j <= i + 10 && peak; j++) if (rise[j] > rise[i]) peak = false;
    if (peak) hits.push({ t: (i - 6) / rate, s: rise[i] });
  }
  return hits.sort((a, b) => b.s - a.s);
}

// ---------------------------------------------------------------- the character

export function announcer(options: AnnouncerOptions): Object3D[] {
  const id = options.id ?? "announcer";
  const facing = options.facing ?? 0;
  const at = options.at;
  const start = options.start;
  const deskTop = options.desk ?? DESK.top;
  const turnF: V3 = [0, facing, 0];
  const toWorld = (p: V3): V3 => add(at, rot(p, turnF));        // character space → world
  const neckW = toWorld(NECK);
  const rate = 60, D = videoInfo().duration;

  // The line: lipsync, loudness and emphasis.
  const said = [{ voice: options.voice, start }, ...(options.more ?? [])].sort((a, b) => a.start - b.start);
  const heard = said.map((l, k) => {
    const src = fromFilm(l.voice);
    if (options.sound ?? true) audio(src, { start: l.start, label: `${id} voice${k ? ` ${k + 1}` : ""}` });
    return { at: l.start, v: voice(src) };
  });
  // (Several lines are one voice on one timeline from the first, silent between them.)
  const v = heard.length === 1 ? heard[0].v : (() => {
    const r = heard[0].v.rate, first = heard[0].at;
    const len = Math.max(...heard.map((h) => Math.round((h.at - first) * r) + h.v.loud.length));
    const loud = new Array<number>(len).fill(0), bright = new Array<number>(len).fill(0);
    for (const h of heard) {
      if (h.v.rate !== r) throw new Error(`${id}: every line must have the same voice rate`);
      const o = Math.round((h.at - first) * r);
      h.v.loud.forEach((x, i) => { loud[o + i] = x; bright[o + i] = h.v.bright[i]; });
    }
    return { ...heard[0].v, loud, bright };
  })();
  const mouth = lipsync(v, { start, gain: 1.15 });
  const lineEnd = start + v.loud.length / v.rate;
  const loudAt = (t: number) => {
    const x = (t - start) * v.rate;
    if (x < 0 || x >= v.loud.length - 1) return 0;
    const i = Math.floor(x), f = x - i;
    return v.loud[i] * (1 - f) + v.loud[i + 1] * f;
  };
  const hits = emphasis(v.loud, v.rate).slice(0, 4).map((h) => ({ t: h.t + start, s: Math.min(1, h.s * 1.6) })).sort((a, b) => a.t - b.t);

  // Where he looks: by default a glance down at his monitor, then up and out, ahead of him.
  const ahead = toWorld([0, 1.2, 2.6]);
  const monitor = toWorld([0.55, 0.95, 0.55]);
  const look = options.look ?? ((t: number): V3 => (t < start - 0.55 ? monitor : ahead));

  // ---- head motion, worked out 60 times a second for the whole film: [tilt X, turn Y, roll Z], degrees.
  const n = Math.ceil(D * rate) + 2;
  const head: V3[] = [];
  let slow = 0, fast = 0, yawS = 0, pitchS = 0, roll = 0, rollV = 0;
  let side = 1;
  for (let k = 0; k < n; k++) {
    const t = k / rate;
    const l = loudAt(t);
    fast += (l - fast) * (l > fast ? 0.35 : 0.1);
    slow += (l - slow) * 0.03;
    // Follow the look with the head, partly and late (the eyes do the rest).
    const d = unrot(sub(look(t), add(neckW, [0, 0.2, 0])), turnF);
    const yawL = Math.max(-40, Math.min(40, (Math.atan2(d[0], d[2]) * 180) / Math.PI));
    const pitchL = Math.max(-30, Math.min(30, (-Math.atan2(d[1], Math.hypot(d[0], d[2])) * 180) / Math.PI));
    yawS += (0.35 * yawL - yawS) * 0.07;
    pitchS += (0.3 * pitchL - pitchS) * 0.07;
    // Nods on the stressed words: down quickly, back with a little overshoot.
    let nod = 0, tilt = 0;
    for (const h of hits) {
      const x = t - h.t + 0.05;
      if (x > 0 && x < 1.2) nod += 5 * h.s * Math.sin(Math.min(x / 0.32, 1.6) * Math.PI) * Math.exp(-x / 0.35);
    }
    // Each stressed word tips the head to the other side; a spring carries it there.
    for (const h of hits) if (Math.abs(t - h.t) < 0.5 / rate) side = -side;
    const tiltTarget = (t > start - 0.3 && t < lineEnd + 0.4 ? side * 3 * (0.5 + slow) : 0) + 1.6 * Math.sin(t * 1.3 + 0.7);
    rollV += ((tiltTarget - roll) * 40 - rollV * 9) / rate;
    roll += rollV / rate;
    tilt = roll;
    // Breath: a slow rise before the line, a lean into it while loud.
    const breath = 0.6 * Math.sin(t * 1.4) - (t > start - 0.5 && t < start ? 2 * smooth(start - 0.5, start - 0.1, t) : 0);
    head.push([pitchS + nod + 2.2 * fast + breath, yawS + 2.5 * Math.sin(t * 0.37 + 1.1), tilt]);
  }
  const headAt = (t: number): V3 => {
    const x = Math.max(0, Math.min(n - 1.001, t * rate)), i = Math.floor(x), f = x - i;
    return [0, 1, 2].map((c) => head[i][c] * (1 - f) + head[i + 1][c] * f) as V3;
  };
  // The head's rotation in the world: facing, then the head's own turn about the neck.
  const headTurn = (t: number): V3 => {
    const h = headAt(t);
    return [h[0], facing + h[1], h[2]];
  };
  const headRot: Signal = sampled((t) => headTurn(Math.max(0, t)), { rate });
  /** A rigid piece of the head (built in head space): one object turning about the neck. */
  const rigid = (mesh: Mesh, o: Record<string, unknown>): Object3D => {
    const [lo, hi] = mesh.bounds;
    const mid: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    return shape(mesh, { lint: false, ...o, position: add(neckW, mid), rotate: headRot });
  };
  /** A still piece of the body (built in character space). */
  const still = (mesh: Mesh, o: Record<string, unknown>): Object3D => {
    const [lo, hi] = mesh.bounds;
    const mid: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    return shape(mesh, { ...o, position: add(at, mid), rotate: turnF });
  };
  const ln = (s: string) => `${id}.${s}`;
  const out: Object3D[] = [];

  // ---- the head: skin with a slit mouth; the bag inside shows when it opens.
  const headM = slitMesh(1, false);
  out.push(morph(headM.mesh, headM.targets, mouth, {
    id: ln("head"), position: neckW, rotate: headRot, color: "#5f5f3b", shader: headSkin(facing, { c: C, r: R, mouth: MOUTH }), lint: false,
  }));
  const bag = slitMesh(0.87, true);
  out.push(morph(bag.mesh, bag.targets, mouth, {
    id: ln("mouth"), position: neckW, rotate: headRot, color: "#3a1015", shader: mouthShader(), lint: false, castShadow: false,
  }));

  // ---- eyes: turned by their own gaze, carried by the head.
  const eyeAt = (e: V3, t: number): V3 => add(neckW, rot(e, headTurn(t)));
  const blink = blinks({ every: 3.1, seed: 7, at: [start - 0.18, lineEnd + 0.25] });
  EYES.forEach((e, k) => {
    const name = k === 0 ? "r" : "l";                 // (his right is −X)
    let seed = 17 + k * 0;                            // both eyes jump together
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const jumps: [number, number, number][] = [];
    for (let t = 0; t < D + 1; t += 0.28 + 0.55 * rnd()) jumps.push([t, (rnd() - 0.5) * 3, (rnd() - 0.5) * 2]);
    const jumpAt = (t: number) => {
      let j = jumps.length - 1;
      while (j > 0 && jumps[j][0] > t) j--;
      return jumps[j];
    };
    const gazeAt = (t: number): V3 => {
      const c = eyeAt(e, t), turn = headTurn(t);
      // The look in the head's own frame, limited as eyes in sockets are, then back to the world.
      const dl = unit(unrot(sub(look(t), c), turn));
      const [, jy, jp] = jumpAt(t);
      const yaw = Math.max(-30, Math.min(30, (Math.atan2(dl[0], dl[2]) * 180) / Math.PI + jy));
      const pitch = Math.max(-25, Math.min(25, (-Math.atan2(dl[1], Math.hypot(dl[0], dl[2])) * 180) / Math.PI + jp));
      const dw = rot(rot([0, 0, 1], [pitch, yaw, 0]), turn);
      return [(-Math.atan2(dw[1], Math.hypot(dw[0], dw[2])) * 180) / Math.PI, (Math.atan2(dw[0], dw[2]) * 180) / Math.PI, 0];
    };
    out.push(sphere({
      id: ln(`eye-${name}`), radius: EYE_R, position: toWorld(add(NECK, e)), color: "#c08a2a", shader: eyeShader(), lint: false,
      offset: sampled((t) => sub(eyeAt(e, Math.max(0, t)), toWorld(add(NECK, e))), { rate }),
      rotate: sampled((t) => gazeAt(Math.max(0, t)), { rate }),
    }));
  });

  // ---- brows and lids: keyed accents on the stressed words, raised for the excitement of the call.
  const raiseKeys: [number, number, string?][] = [[0, 0.1], [start - 1.0, 0.1], [start - 0.55, 0, "inOutSine"], [start - 0.15, 0.6, "outBack"]];
  const knitKeys: [number, number, string?][] = [[0, 0], [start - 1.0, 0], [start - 0.6, 0.7, "inOutSine"], [start - 0.2, 0, "inOutSine"]];
  for (const h of hits) {
    const last = raiseKeys[raiseKeys.length - 1][0];
    if (h.t - 0.1 <= last + 0.05) continue;
    raiseKeys.push([h.t - 0.1, 0.5, "inOutSine"], [h.t + 0.1, 0.65 + 0.4 * h.s, "outBack"]);
  }
  const lastR = raiseKeys[raiseKeys.length - 1][0];
  raiseKeys.push([Math.max(lastR + 0.3, lineEnd + 0.1), 0.55, "inOutSine"], [Math.max(lastR + 1.1, lineEnd + 1.0), 0.15, "inOutSine"]);
  const raise = keys(raiseKeys);
  const knit = keys(knitKeys);
  const widen = keys(raiseKeys.map(([t, x, ease]) => [t, Math.min(1, x * 0.8), ease]));

  const lidSkin = bodySkin(facing, { tone: 0.92 });
  EYES.forEach((e, k) => {
    const name = k === 0 ? "r" : "l";
    const r = 0.0595;
    const shell = blob([r, r, r], 40, 26);
    const fold = (edge: number) => warp(shell, (p) => [p[0], p[1] < edge ? edge + (edge - p[1]) * 0.12 : p[1], p[2]]);
    const tilt: V3 = [0, 0, (k === 0 ? 1 : -1) * 8];        // lid line lower toward the outside: heavy, old lids
    const open = place(fold(0.012), e, tilt), wide = place(fold(0.03), e, tilt), shut = place(shell, e, tilt);
    out.push(morph(open, { close: shut, widen: wide }, { close: blink, widen }, {
      id: ln(`lid-${name}`), position: neckW, rotate: headRot, color: "#5a5a36", shader: lidSkin, lint: false,
    }));
    // Brow ridge: a fleshy arch over the lid.
    const side = e[0] < 0 ? -1 : 1;
    const bm = warp(blob([0.05, 0.013, 0.022], 32, 14), (p) => [p[0], p[1] - 0.014 * (p[0] / 0.05) ** 2, p[2] - 0.016 * (p[0] / 0.05) ** 2]);
    const bAt = add(e, [side * 0.004, 0.052, 0.018]);
    const brow = place(bm, bAt, [-30, 0, side * 7]);
    const inner = (p: V3) => Math.min(1, Math.max(0, (1 - side * (p[0] - bAt[0]) / 0.046) / 2));
    out.push(morph(brow, {
      raise: (p) => [0, 0.013 + 0.007 * inner(p), 0.004],
      knit: (p) => [-side * 0.004 * inner(p), -0.011 * inner(p) + 0.002, 0.002],
    }, { raise, knit }, { id: ln(`brow-${name}`), position: neckW, rotate: headRot, color: "#3e3c22", shader: browSkin(facing), lint: false }));
  });

  // ---- rigid pieces of the head: lower lids, nostrils, the headset.
  const lower = merge(EYES.map((e, k) => {
    const r = 0.0615;
    const cap = warp(blob([r, r, r], 40, 26), (p) => [p[0], p[1] > -0.02 ? -0.02 - (p[1] + 0.02) * 0.12 : p[1], p[2]]);
    return place(cap, e, [8, 0, (k === 0 ? -1 : 1) * 6]);
  }));
  out.push(rigid(lower, { id: ln("lower-lids"), color: "#5f5f3b", shader: lidSkin }));
  const nostrils = merge([-1, 1].map((s) => place(blob([0.0065, 0.004, 0.004], 16, 10), [s * 0.028, 0.152, 0.205], [0, s * 25, 0])));
  out.push(rigid(nostrils, { id: ln("nostrils"), color: "#120c06", roughness: 0.6 }));

  // Headset: padded band over the crown, two leatherette cups on the ear discs, a boom to a foam mic.
  const band = tube(arc([0, 0.15, -0.025], 0.222, 0.118, -78, 78, 24, "xy"), (s) => 0.0075 + 0.004 * Math.exp(-(((s - 0.5) / 0.18) ** 2)), { sides: 14, flat: 0.55, up: [0, 0, 1] });
  out.push(rigid(band, { id: ln("headset.band"), color: "#1c1d20", roughness: 0.55 }));
  const sliders = merge([-1, 1].map((s) => tube([[s * 0.214, 0.205, -0.025], [s * 0.219, 0.175, -0.025]], 0.0035, { sides: 10 })));
  out.push(rigid(sliders, { id: ln("headset.sliders"), color: "#a7abb2", material: "metal", roughness: 0.25 }));
  const cupMesh = (s: number) => {
    const shellC = tube([[s * 0.198, 0.14, -0.022], [s * 0.226, 0.14, -0.022]], (u) => 0.047 - 0.006 * u, { sides: 32, steps: 6 });
    return shellC;
  };
  const pads = merge([-1, 1].map((s) => place(blob([0.012, 0.05, 0.05], 32, 18), [s * 0.196, 0.14, -0.022])));
  out.push(rigid(merge([cupMesh(-1), cupMesh(1)]), { id: ln("headset.cups"), color: "#202124", roughness: 0.35 }));
  out.push(rigid(pads, { id: ln("headset.pads"), color: "#0b0b0c", shader: leatherette(facing) }));
  const hubs = merge([-1, 1].map((s) => tube([[s * 0.226, 0.14, -0.022], [s * 0.232, 0.14, -0.022]], 0.024, { sides: 24, steps: 3 })));
  out.push(rigid(hubs, { id: ln("headset.hubs"), color: "#3a3d44", material: "metal", roughness: 0.4 }));
  const boomPath: V3[] = [[0.233, 0.128, -0.012], [0.242, 0.112, 0.06], [0.212, 0.094, 0.15], [0.15, 0.082, 0.218], [0.085, 0.076, 0.245], [0.06, 0.076, 0.248]];
  out.push(rigid(tube(boomPath, 0.0032, { sides: 10, steps: 40 }), { id: ln("headset.boom"), color: "#151517", roughness: 0.45 }));
  out.push(rigid(place(blob([0.019, 0.016, 0.016], 28, 18), [0.05, 0.076, 0.249], [0, 15, 0]), { id: ln("headset.mic"), color: "#09090a", shader: foam(facing) }));
  out.push(rigid(place(blob([0.0035, 0.0035, 0.0035], 12, 8), [0.231, 0.165, 0.008]), { id: ln("headset.tally"), color: "#ff2020", emissive: [9, 0.4, 0.3] }));

  // ---- the body (character space): blazer with a shirt in its V, bow tie, sleeves to the desk, hands.
  const torso = place(orient(grid(48, 28, (u, vv) => {
    const prof: [number, number][] = [[0.02, 0.44], [0.22, 0.455], [0.27, 0.58], [0.285, 0.7], [0.275, 0.82], [0.25, 0.92], [0.205, 0.99], [0.15, 1.04], [0.03, 1.07]];
    const x = vv * (prof.length - 1), k = Math.min(prof.length - 2, Math.floor(x)), f = x - k;
    const r = prof[k][0] + (prof[k + 1][0] - prof[k][0]) * f, y = prof[k][1] + (prof[k + 1][1] - prof[k][1]) * f;
    const a = u * Math.PI * 2;
    return [Math.sin(a) * r, y, Math.cos(a) * r * 0.8];
  }), [0, 0.75, 0]), [0, 0, 0.0]);
  const shoulder = (s: number): V3 => [s * 0.235, 0.9, -0.01];
  const elbow = (s: number): V3 => [s * 0.33, 0.82, 0.17];
  const wrist = (s: number): V3 => [s * 0.2, deskTop + 0.054, 0.46];
  const sleeves = [-1, 1].map((s) => tube([shoulder(s), lerpMid(shoulder(s), elbow(s), [s * 0.03, -0.01, 0]), elbow(s), wrist(s)], (u) => 0.062 - 0.012 * u, { sides: 24, steps: 40 }));
  out.push(still(torso, { id: ln("blazer"), color: "#2c3446", shader: jacket(facing) }));
  // (The sleeves rest on the desk: the box-overlap check would flag them against it.)
  out.push(still(merge(sleeves), { id: ln("sleeves"), color: "#2c3446", shader: jacket(facing), lint: false }));
  const cuffs = merge([-1, 1].map((s) => {
    const d = unit(sub(wrist(s), elbow(s)));
    return tube([add(wrist(s), mul(d, -0.004)), add(wrist(s), mul(d, 0.022))], 0.046, { sides: 20, steps: 3 });
  }));
  out.push(still(cuffs, { id: ln("cuffs"), color: "#d8d1c1", shader: cotton(facing), lint: false }));
  const tie = merge([
    place(blob([0.034, 0.02, 0.012], 20, 12), [-0.032, 0.0, 0], [0, 0, -12]),
    place(blob([0.034, 0.02, 0.012], 20, 12), [0.032, 0.0, 0], [0, 0, 12]),
    blob([0.012, 0.014, 0.012], 14, 10),
  ]);
  out.push(still(place(tie, [0, 0.962, 0.185], [-25, 0, 0]), { id: ln("bowtie"), color: "#1d2a52", shader: dottedSilk(facing, "#1d2a52", "#e8e2d0") }));
  // Hands: a soft palm and four splayed fingers with round pads, resting on the desk.
  const hands = merge([-1, 1].map((s) => {
    const w = wrist(s), dir = unit(sub(w, elbow(s)));
    const palmC = add(add(w, mul(dir, 0.055)), [0, -0.022, 0]);
    const yaw = (Math.atan2(dir[0], dir[2]) * 180) / Math.PI;
    const parts: Mesh[] = [place(blob([0.04, 0.019, 0.05], 28, 16), palmC, [0, yaw, 0])];
    for (let f = 0; f < 4; f++) {
      const a = ((f - 1.5) * 22 * Math.PI) / 180 + Math.atan2(dir[0], dir[2]);
      const base = add(palmC, [Math.sin(a) * 0.035, 0.002, Math.cos(a) * 0.035]);
      const lenF = 0.055 - Math.abs(f - 1.5) * 0.008;
      const tip: V3 = [base[0] + Math.sin(a) * lenF, deskTop + 0.009, base[2] + Math.cos(a) * lenF];
      const mid = add(lerpMid(base, tip, [0, 0.008, 0]), [0, 0, 0]);
      parts.push(tube([base, mid, tip], (u) => 0.0095 - 0.002 * u, { sides: 12, steps: 10 }));
      parts.push(place(blob([0.0115, 0.0085, 0.0115], 16, 10), add(tip, [Math.sin(a) * 0.003, 0, Math.cos(a) * 0.003])));
    }
    return merge(parts);
  }));
  out.push(still(hands, { id: ln("hands"), color: "#5f5f3b", shader: bodySkin(facing, { belly: 0.15 }), lint: false }));
  return out;
}

/** key() from a list that may be out of order or repeat a time (early starts): sorted, one key per time. */
function keys(list: [number, number, string?][]): Signal {
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  const out: [number, number, string?][] = [];
  for (const k of sorted) {
    if (out.length && k[0] - out[out.length - 1][0] < 1e-3) out[out.length - 1] = k;
    else out.push(k);
  }
  return key(...(out.map(([t, x, e]) => (e ? [t, x, e] : [t, x])) as Parameters<typeof key>));
}

const lerpMid = (a: V3, b: V3, push: V3): V3 => add(mul(add(a, b), 0.5), push);

/** The blazer: tweed outside a V that shows the shirt; dark lapel edges along the V. */
function jacket(facing: number) {
  const tw = tweed(facing).code;
  const shirt = cotton(facing).code;
  // Rename the two surface() functions and choose between them by position.
  const a = tw.replace("fn surface(", "fn tweed_surface(");
  const b = shirt.slice(shirt.indexOf("fn surface(")).replace("fn surface(", "fn shirt_surface(");
  return { code: `${a}
${b}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    let p = pt.local;
    let half = 0.062 * clamp((p.y - 0.70) / 0.30, 0.0, 1.0);
    let edge = abs(p.x) - half;
    if (p.z > 0.0 && p.y > 0.70 && edge < 0.0) {
        var s = shirt_surface(pt, base);
        s.color *= 0.75 + 0.25 * smoothstep(0.0, 0.02, -edge);       // shadow under the lapels
        return s;
    }
    var s = tweed_surface(pt, base);
    if (p.z > 0.0 && p.y > 0.66) {
        let lapel = 1.0 - smoothstep(0.0, 0.006, abs(edge - 0.003));
        s.color *= 1.0 - 0.45 * lapel;
        let roll = smoothstep(0.0, 0.05, edge) * (1.0 - smoothstep(0.05, 0.09, edge));
        s.color *= 1.0 + 0.12 * roll;
    }
    return s;
}` };
}
