/**
 * Scenewright faces: blend shapes, eyes that look, lids that blink, mouths that speak.
 *
 *   const lips = morph(lipsMesh, { open: openLips, wide: (p) => [p[0] * 0.3, 0, 0] }, lipsync(voice("./line.m4a")), { color: "#7a2e2e" });
 *   const eye = sphere({ radius: 0.12, position: [0.18, 1.1, 0.42], rotate: gaze([0.18, 1.1, 0.42], [0, 1.2, 4]) });
 *
 * `morph()` blends target shapes on the GPU every frame, in the real-time renderer and the path
 * tracer alike (with or without ray-tracing hardware). The rest is library code that turns
 * looks, blinks and a recorded voice into the signals that drive morphs and rotations.
 */
import { buffer, compute, derive, sampled, videoInfo, voiceFeatures, type Signal, type VoiceFeatures } from "scenewright";
import { customMesh, simulated, type Mesh, type Object3D, type ObjectOptions } from "scenewright/stage";

type V3 = [number, number, number];

// ---------------------------------------------------------------- blend shapes

/** A target shape: a mesh with the same vertices as the base, or a function that moves each vertex. */
export type Target = Mesh | ((position: V3, normal: V3, index: number) => V3);

let morphs = 0;

/**
 * A mesh that blends between shapes: `base`, plus each target times its weight (0 = not at
 * all, 1 = fully; any value works, so a target can be overdone or reversed). A target is either a
 * mesh with the same vertex count as the base (the shape sculpted elsewhere), or a function
 * giving each vertex its offset in meters (shapes made in code: "pull the lower lip down").
 * Weights are signals: numbers, keyframes, sampled() — what lipsync() and blinks() return.
 * Normals are blended too, so light follows the new shape.
 */
export function morph(base: Mesh, targets: Record<string, Target>, weights: Record<string, Signal>, options: ObjectOptions = {}): Object3D {
  const names = Object.keys(targets);
  if (names.length === 0) throw new Error("morph(): give at least one target shape");
  for (const n of Object.keys(weights)) if (!names.includes(n)) throw new Error(`morph(): weight "${n}" has no target (targets: ${names.join(", ")})`);
  const count = base.vertices.length / 8;
  const id = options.id ?? `morph${++morphs}`;
  // Each target as offsets from the base: position and normal, 8 numbers per vertex like a mesh.
  let reach = 0;
  const lo: V3 = [...base.bounds[0]] as V3, hi: V3 = [...base.bounds[1]] as V3;
  const deltas: number[] = [];
  for (const name of names) {
    const t = targets[name];
    let moved: number[];
    if (typeof t === "function") {
      const positions: V3[] = [];
      for (let i = 0; i < count; i++) {
        const o = i * 8;
        const p: V3 = [base.vertices[o], base.vertices[o + 1], base.vertices[o + 2]];
        const d = t(p, [base.vertices[o + 4], base.vertices[o + 5], base.vertices[o + 6]], i);
        positions.push([p[0] + d[0], p[1] + d[1], p[2] + d[2]]);
      }
      // (Normals of the moved shape, from its own triangles.)
      moved = customMesh({ positions, indices: base.indices, uvs: positions.map((_, i) => [base.vertices[i * 8 + 3], base.vertices[i * 8 + 7]]) }).vertices;
    } else {
      if (t.vertices.length !== base.vertices.length) throw new Error(`morph(): target "${name}" has ${t.vertices.length / 8} vertices, the base ${count}; a target mesh must match the base vertex for vertex`);
      moved = t.vertices;
    }
    for (let i = 0; i < count; i++) {
      const o = i * 8;
      const d = [0, 1, 2].map((k) => moved[o + k] - base.vertices[o + k]);
      reach = Math.max(reach, Math.hypot(d[0], d[1], d[2]));
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], moved[o + k]);
        hi[k] = Math.max(hi[k], moved[o + k]);
      }
      deltas.push(d[0], d[1], d[2], 0, moved[o + 4] - base.vertices[o + 4], moved[o + 5] - base.vertices[o + 5], moved[o + 6] - base.vertices[o + 6], 0);
    }
  }
  const rest = buffer(count, { id: `${id}.base`, data: base.vertices });
  const offsets = buffer(count * names.length, { id: `${id}.targets`, data: deltas });
  const verts = buffer(count, { id: `${id}.vertices` });
  const fields = names.map((_, k) => `w${k}: f32`).join(", ");
  const sum = names.map((_, k) => `    pos += p.w${k} * targets[${k}u * ${count}u + i].pos_u.xyz;\n    nrm += p.w${k} * targets[${k}u * ${count}u + i].normal_v.xyz;`).join("\n");
  const kernel = `
struct MeshVertex { pos_u: vec4f, normal_v: vec4f }
struct Params { ${fields} }
var<storage, read> base: array<MeshVertex>;
var<storage, read> targets: array<MeshVertex>;
var<storage, read_write> verts: array<MeshVertex>;
fn step(i: u32, t: f32, p: Params) {
    var pos = base[i].pos_u.xyz;
    var nrm = base[i].normal_v.xyz;
${sum}
    verts[i] = MeshVertex(vec4f(pos, base[i].pos_u.w), vec4f(normalize(nrm + vec3f(0.0, 0.0, 1e-9)), base[i].normal_v.w));
}`;
  const params: Record<string, Signal> = {};
  names.forEach((n, k) => (params[`w${k}`] = weights[n] ?? 0));
  derive(() => compute({ code: kernel } as never, { id: `${id}.blend`, bind: { base: rest, targets: offsets, verts }, count, params }));
  // The weights can go past 1: allow for twice the reach. The mesh's origin goes to `position`
  // (or `on`, resting on the floor), as for any object built around its origin.
  const { position, on, ...others } = options;
  const obj = simulated(verts, { ...base, bounds: [lo, hi] }, { ...others, id, reach: reach * 2, lint: options.lint ?? true });
  const at: V3 = position ?? (on ? [on[0], -base.bounds[0][1], on[1]] : [0, 0, 0]);
  return { ...obj, position: at };
}

// ---------------------------------------------------------------- eyes

/**
 * Rotation for an eye at `center` (world meters) so its front (+Z) looks at `target`: a point,
 * or a function of time (a moving thing), sampled. Turns are limited to `limit` degrees, as an eye
 * in a head is. Add `saccades` for the small quick jumps real eyes make while holding a look.
 */
export function gaze(center: V3, target: V3 | ((t: number) => V3), options: { limit?: number; saccades?: number; seed?: number } = {}): Signal {
  const limit = options.limit ?? 35;
  const jitter = options.saccades ?? 0;
  let seed = options.seed ?? 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Saccades: every 0.3–0.9 s the look jumps by up to `saccades` degrees, held until the next.
  const jumps: [number, number, number][] = [];
  if (jitter > 0) for (let t = 0; t < videoInfo().duration; t += 0.3 + 0.6 * rnd()) jumps.push([t, (rnd() - 0.5) * 2 * jitter, (rnd() - 0.5) * 2 * jitter]);
  const at = (t: number) => {
    let k = jumps.length - 1;
    while (k > 0 && jumps[k][0] > t) k--;
    return k >= 0 ? jumps[k] : [0, 0, 0];
  };
  return sampled((t) => {
    const g = typeof target === "function" ? target(t) : target;
    const d = [g[0] - center[0], g[1] - center[1], g[2] - center[2]];
    const yaw = (Math.atan2(d[0], d[2]) * 180) / Math.PI;
    const pitch = (-Math.atan2(d[1], Math.hypot(d[0], d[2])) * 180) / Math.PI;
    const [, dy, dp] = at(t);
    const clamp = (v: number) => Math.max(-limit, Math.min(limit, v));
    return [clamp(pitch + dp), clamp(yaw + dy), 0];
  }, { rate: Math.max(60, videoInfo().fps * 2) });
}

/**
 * A blink weight (0 open, 1 closed): quick closes about every `every` seconds, unevenly (as
 * people blink), each taking `length` seconds, plus a blink at each time in `at`.
 */
export function blinks(options: { every?: number; length?: number; at?: number[]; seed?: number } = {}): Signal {
  const every = options.every ?? 3.5, length = options.length ?? 0.16;
  let seed = options.seed ?? 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const times = [...(options.at ?? [])];
  for (let t = 0.6 + rnd() * every; t < videoInfo().duration; t += every * (0.45 + 1.1 * rnd())) times.push(t);
  times.sort((a, b) => a - b);
  return sampled((t) => {
    let w = 0;
    for (const b of times) {
      const u = (t - b) / length;
      // Closing is quicker than opening.
      if (u >= 0 && u < 1) w = Math.max(w, u < 0.35 ? u / 0.35 : 1 - (u - 0.35) / 0.65);
    }
    return w;
  }, { rate: 120 });
}

// ---------------------------------------------------------------- speech

/** Analyze a recorded voice (relative to the calling script): loudness and brightness, 60 times a second. */
export function voice(src: string): VoiceFeatures {
  return voiceFeatures(src, 60);
}

/**
 * Mouth shapes from a recorded voice, as weights for morph(): `open` (the jaw, with loudness),
 * `wide` (bright sounds: ee, s, t — lips spread, teeth close), `round` (dark vowels: oo, oh) and
 * `closed` (lips pressed shut just before a sound starts after a pause: m, b, p).
 * Heuristic, from the sound alone — no words are recognized: good for natural-looking speech,
 * not for lip-reading. `start` is when the recording begins in the video.
 */
export function lipsync(v: VoiceFeatures, options: { start?: number; gain?: number } = {}): { open: Signal; wide: Signal; round: Signal; closed: Signal } {
  const start = options.start ?? 0, gain = options.gain ?? 1;
  const n = v.loud.length;
  // Jaw: follows loudness, opening fast and closing a little slower (as a jaw does).
  const open = new Float32Array(n), wide = new Float32Array(n), round = new Float32Array(n), closed = new Float32Array(n);
  let jaw = 0;
  for (let i = 0; i < n; i++) {
    const target = Math.min(1, Math.pow(v.loud[i], 0.7) * gain);
    jaw += (target - jaw) * (target > jaw ? 0.55 : 0.3);
    const b = v.bright[i];
    const fric = Math.min(1, Math.max(0, (b - 0.6) * 1.5));
    open[i] = jaw * (1 - 0.6 * fric);
    wide[i] = Math.min(1, Math.max(0, (b - 0.25) * 2.2)) * Math.min(1, v.loud[i] * 2.5);
    round[i] = Math.min(1, Math.max(0, (0.22 - b) * 5)) * jaw;
  }
  // Closures: a sound starting after at least 80 ms of quiet — the lips meet just before it.
  const quiet = (i: number) => v.loud[i] < 0.08;
  for (let i = 6; i < n; i++) {
    if (!quiet(i) && quiet(i - 1)) {
      let run = 0;
      while (run < 12 && i - 1 - run >= 0 && quiet(i - 1 - run)) run++;
      if (run >= 5) for (let k = Math.max(0, i - 4); k <= Math.min(n - 1, i); k++) closed[k] = Math.max(closed[k], 1 - (i - k) / 5);
    }
  }
  const signal = (a: Float32Array) => sampled((t) => {
    const x = (t - start) * v.rate;
    if (x < 0 || x >= n - 1) return 0;
    const i = Math.floor(x), f = x - i;
    return a[i] * (1 - f) + a[i + 1] * f;
  }, { rate: 60 });
  return { open: signal(open), wide: signal(wide), round: signal(round), closed: signal(closed) };
}
