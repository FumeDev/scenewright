/**
 * A rig is a hierarchy of rigid local frames, in meters and degrees. A pose is
 * a set of changes from those rest frames. All math runs in ordinary scene
 * programs. Only skinned() emits compute passes, when the document is drawn.
 */
import { buffer, compute, derive, type Buf, type Kernel } from "scenewright";
import { customMesh, simulated, type Mesh, type Object3D, type ObjectOptions } from "scenewright/stage";
import type { Operation } from "scenewright/scene";

export type Vec3 = [number, number, number];
/** Unit rotation, vector first. q and -q represent the same orientation. */
export type Quaternion = [number, number, number, number];
export type Rotation = Vec3 | Quaternion;
export interface Joint {
  name: string;
  /** A preceding joint. Omit on a root. */
  parent?: string;
  /** Rest position relative to the parent, in meters. */
  offset: Vec3;
  /** Rest Y·X·Z rotation in degrees or [x,y,z,w] quaternion. */
  rotation?: Rotation;
  /** Local tail for envelope binding. Defaults to the first child. */
  tail?: Vec3;
  radius?: number;
  /** Use false for end effectors or reference frames. */
  influence?: boolean;
  /** Restrict this joint to rotation around a local axis. Limits are in degrees. */
  hinge?: { axis: Vec3; min: number; max: number };
}
export interface Change { translation?: Vec3; rotation?: Rotation }
export type Pose = Record<string, Change>;
export interface Frame { position: Vec3; rotation: Quaternion }
export interface Rig { joints: Joint[]; bind: Record<string, Frame> }
export type Motion = (time: number) => Pose;
export type Mask = Record<string, number>;
export interface Clip { duration: number; sample: Motion }
export type PoseKey = [seconds: number, pose: Pose, easing?: "linear" | "smooth" | "step"];

const zero: Vec3 = [0, 0, 0], identity: Quaternion = [0, 0, 0, 1], rad = Math.PI / 180;
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error("character: " + message);
}
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const dot = (a: Vec3 | Quaternion, b: Vec3 | Quaternion) => a.reduce((s, x, i) => s + x * b[i], 0);
const add = (a: Vec3, b: Vec3): Vec3 => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const mul = (a: Vec3, k: number): Vec3 => [a[0]*k, a[1]*k, a[2]*k];
const mix = (a: Vec3, b: Vec3, k: number) => add(a, mul(sub(b,a), k));
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const length = (v: Vec3) => Math.hypot(...v);
const unit = (v: Vec3, fallback: Vec3 = [1,0,0]) => length(v) > 1e-10 ? mul(v, 1/length(v)) : fallback;
const ortho = (v: Vec3) => unit(cross(v, Math.abs(v[1]) < 0.9 ? [0,1,0] : [0,0,1]));
const xyz = (q: Quaternion): Vec3 => [q[0], q[1], q[2]];
const qmul = (a: Quaternion, x: number): Quaternion => [a[0]*x, a[1]*x, a[2]*x, a[3]*x];
const qadd = (a: Quaternion, b: Quaternion): Quaternion => [a[0]+b[0], a[1]+b[1], a[2]+b[2], a[3]+b[3]];
const inv = (q: Quaternion): Quaternion => [-q[0], -q[1], -q[2], q[3]];
function normalize(q: Quaternion): Quaternion {
  const n = Math.hypot(...q);
  check(n > 1e-10 && Number.isFinite(n), "a rotation needs a finite, nonzero quaternion");
  return qmul(q, 1/n);
}
function product(a: Quaternion, b: Quaternion): Quaternion {
  const v = add(add(mul(xyz(a), b[3]), mul(xyz(b), a[3])), cross(xyz(a), xyz(b)));
  return [...v, a[3]*b[3] - dot(xyz(a), xyz(b))];
}
function turn(q: Quaternion, v: Vec3): Vec3 {
  const u = xyz(q);
  return add(v, mul(cross(u, add(cross(u,v), mul(v,q[3]))), 2));
}
function fromTo(a: Vec3, b: Vec3): Quaternion {
  const u = unit(a), v = unit(b);
  if (dot(u, v) < -0.99999999) return [...ortho(u), 0];
  return normalize([...cross(u, v), 1 + dot(u, v)]);
}
export function axisAngle(axis: Vec3, degrees: number): Quaternion {
  check(length(axis) > 1e-10 && Number.isFinite(degrees), "axisAngle needs a nonzero axis and finite angle");
  const a = degrees * rad * 0.5;
  return [...mul(unit(axis), Math.sin(a)), Math.cos(a)];
}
export function quaternion(r: Rotation = identity): Quaternion {
  if (r.length === 4) return normalize(r);
  return product(product(axisAngle([0,1,0],r[1]), axisAngle([1,0,0],r[0])), axisAngle([0,0,1],r[2]));
}
/** Short-arc spherical interpolation. */
export function slerp(a: Rotation, b: Rotation, t: number): Quaternion {
  const p = quaternion(a);
  let q = quaternion(b);
  let c = dot(p,q);
  if (c < 0) { c = -c; q = qmul(q,-1); }
  const angle = Math.acos(clamp(c)), s = Math.sin(angle);
  return normalize(s < 1e-5
    ? qadd(qmul(p, 1-t), qmul(q,t))
    : qadd(qmul(p, Math.sin((1-t)*angle)/s), qmul(q, Math.sin(t*angle)/s)));
}
function limited(j: Joint, q: Quaternion): Quaternion {
  if (!j.hinge) return q;
  const h = j.hinge, axis = unit(h.axis);
  const twist = Math.atan2(dot(xyz(q), axis), q[3]) * 2 / rad;
  return axisAngle(axis, clamp(((twist + 540) % 360) - 180, h.min, h.max));
}
function worldFrames(joints: Joint[], pose: Pose): Record<string, Frame> {
  const out: Record<string, Frame> = Object.create(null);
  for (const j of joints) {
    const p = j.parent ? out[j.parent] : undefined;
    const c = pose[j.name] ?? {};
    const move = add(j.offset, c.translation ?? zero);
    check(move.every(Number.isFinite), j.name + " translation is not finite");
    const q = product(quaternion(j.rotation), limited(j, quaternion(c.rotation)));
    out[j.name] = p ? {
      position: add(p.position, turn(p.rotation, move)),
      rotation: normalize(product(p.rotation, q)),
    } : { position: move, rotation: q };
  }
  for (const name of Object.keys(pose)) check(out[name], "unknown joint " + name);
  return out;
}
export function skeleton(joints: Joint[]): Rig {
  check(joints.length, "a skeleton needs at least one joint");
  const names = new Set<string>();
  for (const j of joints) {
    check(j.name && !(j.name in Object.prototype) && !j.name.includes("/") && !names.has(j.name), "invalid or repeated joint name " + j.name);
    check(j.parent === undefined || names.has(j.parent), j.name + " parent must precede its child");
    check(j.offset.length === 3 && j.offset.every(Number.isFinite) && (!j.tail || j.tail.every(Number.isFinite)), j.name + " needs finite local coordinates");
    if (j.radius !== undefined) check(Number.isFinite(j.radius) && j.radius > 0, j.name + " radius must be positive");
    if (j.hinge) check(length(j.hinge.axis) > 1e-10 && -180 <= j.hinge.min && j.hinge.min <= 0 && 0 <= j.hinge.max && j.hinge.max <= 180, j.name + " hinge needs an axis and limits containing zero, within ±180°");
    names.add(j.name);
  }
  return { joints, bind: worldFrames(joints,{}) };
}
/** Forward kinematics, expressed in the same space as the rest mesh. */
export function fk(rig: Rig, pose: Pose = {}): Record<string, Frame> {
  return worldFrames(rig.joints, pose);
}
export function transformPoint(frame: Frame, local: Vec3): Vec3 {
  return add(frame.position, turn(frame.rotation, local));
}
/** A mask defaults to zero for unlisted bones. Missing channels use the rest pose. */
export function blend(a: Pose, b: Pose, weight: number, mask?: Mask): Pose {
  const out: Pose = {};
  for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const t = clamp(weight * (mask ? mask[name] ?? 0 : 1));
    out[name] = {
      translation: mix(a[name]?.translation ?? zero, b[name]?.translation ?? zero, t),
      rotation: slerp(a[name]?.rotation ?? identity, b[name]?.rotation ?? identity, t),
    };
  }
  return out;
}
/** Apply an additive local-space change after the underlying pose. */
export function layer(a: Pose, delta: Pose, weight = 1, mask?: Mask): Pose {
  const out: Pose = { ...a };
  for (const [name, change] of Object.entries(delta)) {
    const t = weight * (mask ? mask[name] ?? 0 : 1);
    out[name] = {
      translation: add(a[name]?.translation ?? zero, mul(change.translation ?? zero,t)),
      rotation: product(quaternion(a[name]?.rotation), slerp(identity, change.rotation ?? identity,t)),
    };
  }
  return out;
}
export function clip(keys: PoseKey[], options: { loop?: boolean } = {}): Clip {
  check(keys.length && keys[0][0] === 0, "clip keys must start at zero");
  keys.forEach(([t], i) => check(Number.isFinite(t) && (!i || keys[i-1][0] < t), "clip times must increase"));
  const duration = keys[keys.length-1][0];
  return { duration, sample: (time) => {
    const t = options.loop && duration ? ((time % duration) + duration) % duration : clamp(time, 0, duration);
    let lo = 0, hi = keys.length;
    while (lo + 1 < hi) {
      const m = (lo + hi) >> 1;
      if (keys[m][0] <= t) lo = m; else hi = m;
    }
    if (hi === keys.length) return keys[lo][1];
    const u = (t - keys[lo][0]) / (keys[hi][0] - keys[lo][0]);
    const ease = keys[hi][2];
    return blend(keys[lo][1], keys[hi][1], ease === "smooth" ? u*u*(3-2*u) : ease === "step" ? 0 : u);
  }};
}
/** Map destination names to source names. Preserve the destination's rest pose
 * and segment lengths. Convert local rotations through the two bind frames. */
export function retarget(source: Rig, target: Rig, input: Pose, map: Record<string, string> = {}, scale?: number): Pose {
  const out: Pose = {};
  const sourceJoints = new Map(source.joints.map(j => [j.name,j]));
  const targetNames = new Set(target.joints.map(j => j.name));
  for (const [to, from] of Object.entries(map)) check(targetNames.has(to) && sourceJoints.has(from), "invalid joint mapping " + to + " <- " + from);
  const size = (rig: Rig) => rig.joints.reduce((n,j) => n + (j.parent ? length(j.offset) : 0), 0);
  const lengthRatio = scale ?? (size(source) && size(target) ? size(target)/size(source) : 1);
  for (const j of target.joints) {
    const name = map[j.name] ?? j.name, original = sourceJoints.get(name), c = input[name];
    if (!original || !c) continue;
    const basis = product(inv(target.bind[j.name].rotation),source.bind[name].rotation);
    const a = original.parent ? source.bind[original.parent].rotation : identity;
    const b = j.parent ? target.bind[j.parent].rotation : identity;
    out[j.name] = {
      rotation: product(product(basis,quaternion(c.rotation)),inv(basis)),
      translation: mul(turn(product(inv(b),a), c.translation ?? zero),lengthRatio),
    };
  }
  return out;
}

export interface Reach {
  /** Consecutive joint names, fixed root first, end effector last. */
  chain: string[];
  target: Vec3;
  /** Point toward which the chain bends. */
  pole?: Vec3;
  weight?: number;
  iterations?: number;
  tolerance?: number;
}
export interface IKResult { pose: Pose; residual: number; reached: boolean }
/** Solve a two-segment chain analytically, or a longer chain by FABRIK.
 * Report the measured residual after limits and blending, even if unreachable. */
export function solveIK(rig: Rig, input: Pose, reach: Reach): IKResult {
  const {chain, target, pole} = reach, last = chain.length - 1;
  const tolerance = reach.tolerance ?? 1e-5, iterations = reach.iterations ?? 24;
  check(last >= 1 && target.every(Number.isFinite) && (!pole || pole.every(Number.isFinite)), "IK needs a connected chain and a finite target");
  check(tolerance > 0 && Number.isInteger(iterations) && iterations >= 1 && iterations <= 1024, "bad IK tolerance or iteration count");
  const joints = chain.map((name,i) => {
    const j = rig.joints.find(x => x.name === name);
    check(j && (!i || j.parent === chain[i-1]), "IK chain is disconnected at " + name);
    return j;
  });
  const start = fk(rig,input);
  const p = chain.map(name => start[name].position);
  const lengths = p.slice(1).map((x,i) => length(sub(x,p[i])));
  check(lengths.every(d => d > 1e-9), "IK chain contains a zero-length segment");
  const root = p[0], reachMax = lengths.reduce((a,b) => a+b,0);
  const distance = length(sub(target, root)), axis = unit(sub(target, root), unit(sub(p[1], root)));
  const side = (point: Vec3) => {
    const v = sub(point, root);
    return unit(sub(v, mul(axis, dot(v,axis))), ortho(axis));
  };
  if (distance >= reachMax || last === 1) {
    for (let i=1; i<=last; i++) p[i] = add(p[i-1],mul(axis,lengths[i-1]));
  } else if (last === 2) {
    const [a,b] = lengths, d = Math.max(Math.abs(a-b),distance,1e-10);
    const x = (a*a - b*b + d*d) / (2*d), y = Math.sqrt(Math.max(0, a*a-x*x));
    p[1] = add(add(root, mul(axis,x)), mul(side(pole ?? p[1]), y));
    p[2] = add(root,mul(axis,d));
  } else {
    // Give a perfectly straight chain a deterministic bend direction.
    const direction = side(pole ?? p[1]);
    for (let i=1; i<last; i++) {
      if (pole || length(cross(axis, sub(p[i],root))) < 1e-8) {
        p[i] = add(p[i],mul(direction,0.125*reachMax*Math.sin(i*Math.PI/last)));
      }
    }
    for (let k=0; k<iterations; k++) {
      p[last] = target;
      for (let i=last-1; i>=0; i--) p[i] = add(p[i+1],mul(unit(sub(p[i],p[i+1]),mul(axis,-1)),lengths[i]));
      p[0] = root;
      for (let i=1; i<=last; i++) p[i] = add(p[i-1],mul(unit(sub(p[i],p[i-1]),axis),lengths[i-1]));
      if (length(sub(target,p[last])) <= tolerance) break;
    }
  }
  const solution: Pose = { ...input };
  let parentRotation = joints[0].parent ? start[joints[0].parent].rotation : identity;
  for (let i=0; i<last; i++) {
    const j = joints[i];
    const before = product(parentRotation,quaternion(j.rotation));
    const local = limited(j, quaternion(input[j.name]?.rotation));
    const original = product(before, local);
    const bone = add(joints[i+1].offset,input[chain[i+1]]?.translation ?? zero);
    const correction = fromTo(turn(original,bone), sub(p[i+1],p[i]));
    const delta = limited(j, normalize(product(inv(before),product(correction,original))));
    solution[j.name] = { ...input[j.name], rotation: delta };
    parentRotation = product(before, delta);
  }
  const pose = blend(input,solution,reach.weight ?? 1);
  const residual = length(sub(fk(rig, pose)[chain[last]].position, target));
  return { pose, residual, reached: residual <= tolerance };
}

export interface Sampling { duration: number; rate?: number }
function frames(settings: Sampling, motion: Motion) {
  const {duration} = settings, rate = settings.rate ?? 60;
  check(Number.isFinite(duration) && duration >= 0 && rate > 0 && rate <= 1000 && duration*rate <= 1e6,
    "duration must be finite and nonnegative, rate 0–1000, at most a million pose intervals");
  const intervals = Math.ceil(duration * rate);
  const samples = Array.from({length: intervals + 1}, (_,i) => {
    const time = intervals ? i/intervals * duration : 0;
    return { time, pose: motion(time) };
  });
  return { samples, rate: duration > 0 ? intervals / duration : rate };
}
function euler(q: Quaternion, previous?: Vec3): Vec3 {
  const x = turn(q,[1,0,0]), y = turn(q,[0,1,0]), z = turn(q,[0,0,1]);
  const pitch = Math.asin(clamp(-z[1],-1,1)) / rad;
  const singular = Math.abs(z[1]) > 1-1e-9;
  const roll = singular ? (previous?.[2] ?? 0) : Math.atan2(x[1],y[1])/rad;
  const yaw = singular ? Math.atan2(-x[2], x[0])/rad + Math.sign(pitch)*roll : Math.atan2(z[0],z[2])/rad;
  const primary: Vec3 = [pitch, yaw, roll];
  if (!previous) return primary;
  const unwrap = (r: Vec3) => r.map((a,k) => a + 360*Math.round((previous[k]-a)/360)) as Vec3;
  const a = unwrap(primary), b = unwrap([180-pitch, yaw+180, roll+180]);
  return length(sub(a,previous)) < length(sub(b,previous)) ? a : b;
}
/** Emit a regular hierarchy of scene groups. Attach rigid parts as children. */
export function jointOperations(root: string, rig: Rig, motion: Motion, settings: Sampling): Operation[] {
  const { samples } = frames(settings,motion);
  const paths = new Map<string,string>();
  const signal = (values: Vec3[]) => values.every(v => length(sub(v,values[0])) < 1e-10)
    ? values[0] : { keys: values.map((v,i) => [samples[i].time, v]) };
  for (const {pose} of samples) fk(rig,pose);
  return rig.joints.map(j => {
    const path = (j.parent ? paths.get(j.parent)! : root) + "/" + j.name;
    paths.set(j.name,path);
    let previous: Vec3 | undefined;
    const rotation = signal(samples.map(({pose}) => previous = euler(
      product(quaternion(j.rotation), limited(j, quaternion(pose[j.name]?.rotation))), previous)));
    const position = signal(samples.map(({pose}) => add(j.offset,pose[j.name]?.translation ?? zero)));
    return {op:"add", path, position, rotation};
  });
}

export type Weights = Record<string,number>;
export interface Bone { name: string; head: Vec3; tail: Vec3; radius: number }
/** Bind-space translation, then quaternion. Apply the rotation first. */
export type BindTransform = [number,number,number,number,number,number,number];
export type CorrectiveTarget =
  | { offsets: Vec3[] }
  | { center: Vec3; radius: number; delta: Vec3 };
export type Corrective = CorrectiveTarget & {
  weight: (pose: Pose, time: number) => number;
};
export type ShapeSample = CorrectiveTarget & { weights: number[] };
export interface Skin {
  method: "linear" | "dualQuaternion";
  rate: number;
  bones: Bone[];
  frames: BindTransform[][];
  weights?: Weights[];
  correctives?: ShapeSample[];
}
export interface SkinOptions extends Sampling {
  method?: Skin["method"];
  weights?: Weights[];
  correctives?: Corrective[];
}
export function envelopes(rig: Rig): Bone[] {
  const bones = rig.joints.filter(j => j.influence !== false).map(j => {
    const bind = rig.bind[j.name], child = rig.joints.find(c => c.parent === j.name);
    const head = bind.position, tail = transformPoint(bind, j.tail ?? child?.offset ?? zero);
    return {name:j.name, head, tail, radius: j.radius ?? Math.max(0.001, 0.18*length(sub(tail,head)))};
  });
  check(bones.length, "a skin needs at least one influencing joint");
  return bones;
}
function normalized(weights: Weights, names?: Set<string>): Weights {
  const entries = Object.entries(weights);
  for (const [name,w] of entries) {
    check(!names || names.has(name), "unknown influencing bone " + name);
    check(Number.isFinite(w) && w >= 0, "weights must be finite and nonnegative");
  }
  const best = entries.filter(([,w]) => w > 0).sort((a,b) => b[1]-a[1]).slice(0,4);
  const sum = best.reduce((a,b) => a+b[1],0);
  check(sum > 0 && Number.isFinite(sum), "each vertex needs a positive total weight");
  return Object.fromEntries(best.map(([k,v]) => [k,v/sum]));
}
const vertex = (mesh: Mesh, i: number): Vec3 => [mesh.vertices[i*8],mesh.vertices[i*8+1],mesh.vertices[i*8+2]];
/** Select and normalize the strongest four envelope weights per vertex. */
export function bindWeights(mesh: Mesh, bones: Bone[]): Weights[] {
  return Array.from({length: mesh.vertices.length/8}, (_, i) => {
    const p = vertex(mesh, i), w: Weights = Object.create(null);
    for (const b of bones) {
      const axis = sub(b.tail,b.head), v = sub(p,b.head);
      const nearest = mul(axis, clamp(dot(v,axis)/Math.max(1e-12,dot(axis,axis))));
      const distance = length(sub(v,nearest))/b.radius;
      w[b.name] = 1/((1 + distance*distance)**2);
    }
    return normalized(w);
  });
}
/** Laplacian smoothing on the mesh adjacency graph with renormalization. */
export function smoothWeights(mesh: Mesh, rows: Weights[], iterations = 1, strength = 0.5): Weights[] {
  check(rows.length === mesh.vertices.length/8 && Number.isInteger(iterations) && iterations >= 0
    && iterations <= 512 && strength >= 0 && strength <= 1, "invalid weight count or smoothing settings");
  const edges = rows.map(() => new Set<number>());
  for (let i=0; i<mesh.indices.length; i+=3) {
    for (let j=0; j<3; j++) {
      const a=mesh.indices[i+j], b=mesh.indices[i+(j+1)%3];
      edges[a].add(b); edges[b].add(a);
    }
  }
  let result = rows.map(w => normalized(w));
  for (let k=0; k<iterations; k++) {
    result = result.map((w,i) => {
      if (!edges[i].size) return w;
      const next: Weights = Object.create(null);
      for (const [n,v] of Object.entries(w)) next[n] = (1-strength)*v;
      for (const j of edges[i]) for (const [n,v] of Object.entries(result[j])) {
        next[n] = (next[n] ?? 0) + strength*v/edges[i].size;
      }
      return normalized(next);
    });
  }
  return result;
}
/** Bake pose palettes only. Rendering work scales with mesh size, while the
 * saved animation data grows with joint count and duration. */
export function bakeSkin(rig: Rig, motion: Motion, options: SkinOptions): Skin {
  const result = frames(options,motion), bones = envelopes(rig);
  const transforms = result.samples.map(({pose}) => {
    const current = fk(rig,pose);
    return bones.map(({name}) => {
      const q = normalize(product(current[name].rotation, inv(rig.bind[name].rotation)));
      const t = sub(current[name].position, turn(q, rig.bind[name].position));
      return [...t,...q] as BindTransform;
    });
  });
  const names = new Set(bones.map(j => j.name));
  const correctives = options.correctives?.map(({weight,...shape}) => ({
    ...shape, weights: result.samples.map(({pose,time}) => {
      const w = weight(pose,time);
      check(Number.isFinite(w), "corrective weight must be finite");
      return w;
    }),
  }));
  return { method:options.method ?? "dualQuaternion", rate:result.rate, bones, frames:transforms,
    weights:options.weights?.map(w => normalized(w,names)), correctives };
}

function offsetAt(target: CorrectiveTarget, p: Vec3, i: number): Vec3 {
  if ("offsets" in target) return target.offsets[i];
  const r = clamp(1 - length(sub(p,target.center))/target.radius);
  return mul(target.delta, r*r*(3-2*r));
}

function prepare(mesh: Mesh, skin: Skin) {
  const count = mesh.vertices.length/8;
  check(count > 0 && Number.isInteger(count) && mesh.indices.length > 0, "skinning needs a triangle mesh");
  check(skin.frames.length > 0 && skin.rate > 0 && Number.isFinite(skin.rate)
    && skin.frames.every(frame => frame.length === skin.bones.length), "invalid skin palette");
  check(skin.method === "dualQuaternion" || skin.method === "linear", "unknown skinning method");
  const names = new Map(skin.bones.map((b,i) => [b.name,i]));
  check(names.size > 0 && names.size === skin.bones.length, "skin bones need unique names");
  const known = new Set(names.keys());
  const weights = skin.weights?.map(w => normalized(w,known)) ?? bindWeights(mesh,skin.bones);
  check(weights.length === count, "provide one weight map per mesh vertex");
  const influences = weights.map(w => Object.entries(w).map(([name,weight]) => [names.get(name)!,weight]));
  let reach = 0, translation = 0;
  for (const frame of skin.frames) for (const row of frame) {
    check(row.length === 7 && row.every(Number.isFinite) && Math.hypot(...row.slice(3)) > 1e-8,
      "bind transforms require translation and a nonzero quaternion");
    translation = Math.max(translation,Math.hypot(...row.slice(0,3)));
  }
  // Hemisphere alignment to the largest of at most four weights bounds
  // the norm of the blended real part below by 1/4, even at a 180° twist.
  reach += translation * (skin.method === "linear" ? 1 : 4);
  const corrections = (skin.correctives ?? []).map(c => {
    check(c.weights.length === skin.frames.length && c.weights.every(Number.isFinite), "one weight per corrective per frame");
    check("offsets" in c ? c.offsets.length === count : c.radius > 0, "invalid corrective target");
    let radius = 0;
    const positions = weights.map((_,i) => {
      const p = vertex(mesh,i), delta = offsetAt(c,p,i);
      radius = Math.max(radius,length(delta));
      return add(p,delta);
    });
    reach += radius * c.weights.reduce((a,b) => Math.max(a,Math.abs(b)),0);
    const moved = customMesh({ positions, indices:mesh.indices });
    const deltas = mesh.vertices.map((v,k) => k%4 === 3 ? 0 : moved.vertices[k]-v);
    return {weights:c.weights, deltas};
  });
  reach += 2*Math.hypot(...mesh.bounds[0].map((v,k) => Math.max(Math.abs(v), Math.abs(mesh.bounds[1][k]))));
  return { count, influences, corrections, reach };
}

/** CPU evaluation for testing, attachments, baking stills and geometry export. */
export function poseMesh(mesh: Mesh, skin: Skin, time: number): Mesh {
  const {influences,corrections} = prepare(mesh,skin);
  const t = clamp(time*skin.rate,0,skin.frames.length-1), a = Math.floor(t), b = Math.ceil(t), f = t-a;
  const rows = skin.frames[a].map((r,i) => {
    const s = skin.frames[b][i], q = quaternion(r.slice(3) as Quaternion), end = quaternion(s.slice(3) as Quaternion);
    const rotation = normalize(qadd(qmul(q,1-f),qmul(end, dot(q,end)<0 ? -f : f)));
    return {rotation, position:mix(r.slice(0,3) as Vec3,s.slice(0,3) as Vec3,f)};
  });
  const vertices = mesh.vertices.slice();
  const lo: Vec3 = [Infinity,Infinity,Infinity], hi: Vec3 = [-Infinity,-Infinity,-Infinity];
  influences.forEach((weights,i) => {
    const k = i*8;
    for (const c of corrections) {
      const w = c.weights[a]*(1-f) + c.weights[b]*f;
      for (let j=0;j<8;j++) vertices[k+j] += c.deltas[k+j]*w;
    }
    const p = vertices.slice(k,k+3) as Vec3, n = vertices.slice(k+4,k+7) as Vec3;
    let position = zero, normal = zero;
    let real: Quaternion = [0,0,0,0], dual: Quaternion = [0,0,0,0];
    const ref = rows[weights[0][0]].rotation;
    for (const [bone,w] of weights) {
      const row = rows[bone];
      if (skin.method === "linear") {
        position = add(position,mul(transformPoint(row,p),w));
        normal = add(normal,mul(turn(row.rotation,n),w));
      } else {
        const q = qmul(row.rotation,dot(ref,row.rotation) < 0 ? -w : w);
        real = qadd(real,q);
        dual = qadd(dual,qmul(product([...row.position,0],q),0.5));
      }
    }
    if (skin.method === "dualQuaternion") {
      const scale = 1/Math.hypot(...real), q = qmul(real,scale);
      const shift = mul(xyz(product(dual,inv(q))),2*scale);
      position = add(turn(q,p),shift);
      normal = turn(q,n);
    }
    normal = unit(normal,unit(n));
    for (let axis=0;axis<3;axis++) {
      lo[axis] = Math.min(lo[axis],position[axis]); hi[axis] = Math.max(hi[axis],position[axis]);
      vertices[k+axis] = position[axis]; vertices[k+axis+4] = normal[axis];
    }
  });
  return { vertices, indices:mesh.indices, bounds:[lo,hi] };
}

const SKIN = /* wgsl */ `
struct SkinVertex { pos_u: vec4f, normal_v: vec4f }
struct Influences { joints: vec4f, weights: vec4f }
struct Rigid { translation: vec4f, quaternion: vec4f }
struct Params {
    frame_rate: f32, last_frame: f32, joints: f32, use_dual: f32,
    vertex_count: f32, shape_count: f32,
}
var<storage,read> rest: array<SkinVertex>;
var<storage,read> weights: array<Influences>;
var<storage,read> bone_palette: array<Rigid>;
var<storage,read> corrections: array<SkinVertex>;
var<storage,read> shape_weights: array<f32>;
var<storage,read_write> deformed: array<SkinVertex>;

fn rotate_q(q: vec4f, v: vec3f) -> vec3f {
    return v + 2.0 * cross(q.xyz, cross(q.xyz,v) + q.w*v);
}
fn q_product(a: vec4f, b: vec4f) -> vec4f {
    return vec4f(a.w*b.xyz + b.w*a.xyz + cross(a.xyz,b.xyz), a.w*b.w-dot(a.xyz,b.xyz));
}
fn step(i: u32, t: f32, p: Params) {
    let frame = clamp(t*p.frame_rate, 0.0, p.last_frame);
    let a = u32(frame);
    let b = min(a+1u, u32(p.last_frame));
    let f = fract(frame);
    var point = rest[i].pos_u.xyz;
    var normal = rest[i].normal_v.xyz;
    for (var k=0u; k<u32(p.shape_count); k++) {
        let at = k * (u32(p.last_frame)+1u);
        let amount = mix(shape_weights[at+a], shape_weights[at+b], f);
        let delta = corrections[k*u32(p.vertex_count) + i];
        point += amount * delta.pos_u.xyz;
        normal += amount * delta.normal_v.xyz;
    }
    let influence = weights[i];
    var reference = vec4f(0.0);
    var real_part = vec4f(0.0);
    var dual_part = vec4f(0.0);
    var position = vec3f(0.0);
    var direction = vec3f(0.0);
    for (var j=0; j<4; j++) {
        let weight = influence.weights[j];
        if (weight <= 0.0) { continue; }
        let index = u32(influence.joints[j]);
        let r0 = bone_palette[a*u32(p.joints) + index];
        let r1 = bone_palette[b*u32(p.joints) + index];
        let t1 = mix(r0.translation.xyz,r1.translation.xyz,f);
        let same = dot(r0.quaternion, r1.quaternion) >= 0.0;
        let q = normalize(mix(r0.quaternion,select(-r1.quaternion, r1.quaternion, same),f));
        if (p.use_dual > 0.5) {
            if (j == 0) { reference = q; }
            let wq = q * select(-weight, weight, dot(reference,q) >= 0.0);
            real_part += wq;
            dual_part += 0.5*q_product(vec4f(t1,0.0),wq);
        } else {
            position += weight*(rotate_q(q,point) + t1);
            direction += weight*rotate_q(q,normal);
        }
    }
    if (p.use_dual > 0.5) {
        let magnitude = inverseSqrt(max(dot(real_part,real_part),1e-12));
        let q = real_part*magnitude;
        let offset = 2.0*magnitude*q_product(dual_part,vec4f(-q.xyz,q.w)).xyz;
        position = rotate_q(q,point) + offset;
        direction = rotate_q(q,normal);
    }
    if (dot(direction,direction) < 1e-12) { direction = rest[i].normal_v.xyz; }
    deformed[i] = SkinVertex(vec4f(position,rest[i].pos_u.w),vec4f(normalize(direction),rest[i].normal_v.w));
}`;

/** Live skinned vertices. The same buffer feeds raster draws and ray triangles. */
export function skinned(mesh: Mesh, skin: Skin, options: ObjectOptions = {}): Object3D {
  const {count, influences, corrections, reach} = prepare(mesh,skin);
  const palette = skin.frames.flatMap(frame => frame.flatMap(row =>
    [row[0],row[1],row[2],0,...quaternion(row.slice(3) as Quaternion)]));
  const packed = influences.flatMap(influence => {
    const row = new Array<number>(8).fill(0);
    influence.forEach(([joint,w],i) => { row[i] = joint; row[i+4] = w; });
    return row;
  });
  const deformed = buffer(count);
  const bind: Record<string,Buf> = {
    rest:buffer(count,{data:mesh.vertices}), weights:buffer(count,{data:packed}), deformed,
    bone_palette:buffer(skin.frames.length*skin.bones.length,{data:palette}),
    corrections:buffer(Math.max(1,corrections.length*count),{data:corrections.length ? corrections.flatMap(c=>c.deltas) : new Array(8).fill(0)}),
    shape_weights:buffer(Math.max(1,corrections.length*skin.frames.length),{data:corrections.length ? corrections.flatMap(c=>c.weights) : [0]}),
  };
  derive(() => compute({code:SKIN} as Kernel, {count,bind,params:{
    frame_rate:skin.rate, last_frame:skin.frames.length-1, joints:skin.bones.length,
    use_dual:skin.method === "dualQuaternion" ? 1 : 0, vertex_count:count, shape_count:corrections.length,
  }}), { shutter: true });
  const {position,on,...other} = options;
  const at: Vec3 = position ?? (on ? [on[0],-mesh.bounds[0][1],on[1]] : zero);
  return {...simulated(deformed,mesh,{...other,reach}), position:at};
}


// ---------------------------------------------------------------- motion editing

/** Output seconds mapped to source seconds. Holds and reverse segments are valid. */
export type TimeMap = [number, number][];
export function retime(source: Motion, times: TimeMap): Motion {
  check(times.length >= 2 && times.every(([t,u],i) => Number.isFinite(t) && Number.isFinite(u)
    && (i === 0 || t > times[i-1][0])), "retime requires increasing, finite output times");
  return t => {
    let k = 1;
    while (k+1 < times.length && times[k][0] < t) k++;
    const [a,x] = times[k-1], [b,y] = times[k];
    return source(x + (y-x)*clamp((t-a)/(b-a)));
  };
}
export function remapMotion(source: Rig, target: Rig, motion: Motion,
    options: { names?: Record<string,string>; scale?: number; times?: TimeMap } = {}): Motion {
  const sample = options.times ? retime(motion,options.times) : motion;
  return t => retarget(source,target,sample(t),options.names,options.scale);
}

/** Compact radial pose driver. Center and radius refer to rotation changes
 * from rest. Quaternion sign cannot change the weight. */
export function poseWeight(pose: Pose, center: Pose, radiusDegrees: number): number {
  check(Object.keys(center).length > 0 && radiusDegrees > 0 && Number.isFinite(radiusDegrees),
    "poseWeight needs a center and a positive angular radius");
  let error = 0;
  for (const [name,c] of Object.entries(center)) {
    const d = Math.abs(dot(quaternion(pose[name]?.rotation),quaternion(c.rotation)));
    error += (2*Math.acos(clamp(d))/rad)**2;
  }
  const u = clamp(1 - Math.sqrt(error)/radiusDegrees);
  return u*u*(3-2*u);
}

type Track<T> = T | ((t:number) => T);
const atTime = <T>(track:Track<T>, t:number):T =>
  typeof track === "function" ? (track as (t:number)=>T)(t) : track;
export interface Probe {
  /** The last joint carries the contact point. */
  chain: string[];
  /** Local sole, palm or fingertip offset from the last joint. */
  offset?: Vec3;
  pole?: Track<Vec3>;
}
export interface Contact extends Probe {
  start: number;
  end: number;
  anchor: Track<Vec3>;
  /** Hold the end joint in this world orientation. By default keep the input orientation. */
  orientation?: Track<Rotation>;
  /** Seconds to ease in before contact and out after release. */
  fade?: number;
}
export interface Detection extends Sampling {
  /** Ground Y, or dot(normalized normal, point) = offset. False detects stationary holds in air. */
  ground?: number | {normal: Vec3; offset: number} | false;
  height?: number;
  speed?: number;
  minimum?: number;
  fade?: number;
}
function validateProbe(rig: Rig, probe: Probe) {
  const {chain} = probe;
  check(chain.length >= 2 && chain.every((name,k) => {
    const joint = rig.joints.find(j => j.name === name);
    return joint && (!k || joint.parent === chain[k-1]);
  }), "contact needs a connected chain");
}
const tip = (c: Probe) => c.chain[c.chain.length-1];
/** Find stationary segments, project the average anchor onto the ground
 * plane, and freeze the midpoint orientation. The output stays editable. */
export function detectContacts(rig: Rig, motion: Motion, probes: Probe[], options: Detection): Contact[] {
  const {samples} = frames(options,motion);
  const poses = samples.map(({pose}) => fk(rig,pose));
  const contacts: Contact[] = [];
  const floor = options.ground ?? 0;
  const normal: Vec3 = typeof floor === "object" ? unit(floor.normal) : [0,1,0];
  const offset = typeof floor === "object" ? floor.offset : (floor || 0);
  const height = options.height ?? 0.035, speed = options.speed ?? 0.22, minimum = options.minimum ?? 0.08;
  check(height >= 0 && speed >= 0 && minimum >= 0 && Number.isFinite(offset)
    && (typeof floor !== "object" || length(floor.normal) > 1e-10), "invalid detection limits or contact plane");
  for (const probe of probes) {
    validateProbe(rig,probe);
    const name = tip(probe);
    const positions = poses.map(p => transformPoint(p[name],probe.offset ?? zero));
    let start = -1;
    for (let i=0; i<=positions.length; i++) {
      let stationary = false;
      if (i < positions.length) {
        const at = positions[i];
        const a = Math.max(0,i-1), b = Math.min(positions.length-1,i+1);
        const v = length(sub(positions[b],positions[a])) / Math.max(1e-9,samples[b].time-samples[a].time);
        stationary = (floor === false || Math.abs(dot(normal,at)-offset) <= height) && v <= speed;
      }
      if (stationary && start < 0) start = i;
      if (stationary || start < 0) continue;
      const first = samples[start].time, last = samples[i-1].time;
      if (last-first >= minimum) {
        let anchor = mul(positions.slice(start,i).reduce(add,zero),1/(i-start));
        if (floor !== false) anchor = add(anchor,mul(normal,offset-dot(normal,anchor)));
        const orientation = poses[Math.floor((start+i-1)/2)][name].rotation;
        contacts.push({...probe,start:first,end:last,anchor,orientation,fade:options.fade});
      }
      start = -1;
    }
  }
  return contacts.sort((a,b) => a.start - b.start);
}
function confidence(c: Contact, t: number): number {
  const distance = Math.max(c.start-t,t-c.end,0), fade = c.fade ?? 0.08;
  const u = distance === 0 ? 1 : fade > 0 ? clamp(1-distance/fade) : 0;
  return u*u*(3-2*u);
}
export interface LockOptions extends Sampling {
  /** Root joint that may translate. Defaults to the first joint. */
  root?: string;
  /** Fraction of coherent drift to send to the root before projecting reachability. */
  follow?: number;
  /** Limit root movement in meters. Zero keeps the root in place. */
  maxCorrection?: number;
  /** Half width of the triangular time filter in seconds. */
  smoothing?: number;
}
export interface LockedClip extends Clip {
  /** World-space root adjustment in meters, after reach correction. */
  correction(time:number):Vec3;
  /** Error in meters for each active contact, after all solves and limits. */
  errors(time:number): {joint:string; distance:number; weight:number}[];
}

/** A seekable contact solve. Smooth coherent drift first, then project the
 * allowed root displacement into all active chains' reach spheres. Finally
 * solve each chain and set its end orientation in the corrected parent frame. */
export function lockContacts(rig: Rig, source: Motion, contacts: Contact[], options: LockOptions): LockedClip {
  const root = options.root ?? rig.joints[0].name;
  const byName = new Map(rig.joints.map(j => [j.name,j]));
  const max = options.maxCorrection ?? 0.2, follow = options.follow ?? 0.4;
  const smoothing = options.smoothing ?? 0.075;
  check(byName.has(root) && !byName.get(root)!.parent, "contact root must be a skeleton root");
  check(max >= 0 && follow >= 0 && follow <= 1 && Number.isFinite(smoothing) && smoothing >= 0, "invalid root correction settings");
  for (const c of contacts) {
    validateProbe(rig,c);
    check(Number.isFinite(c.start) && Number.isFinite(c.end) && c.start <= c.end && (c.fade ?? 0.08) >= 0,
      "contact intervals and fade must be valid");
    let first = byName.get(c.chain[0])!;
    while (first.parent) first = byName.get(first.parent)!;
    check(first.name === root, "the contact chain must descend from the chosen root");
  }
  const limit = (v:Vec3) => length(v) > max ? mul(unit(v),max) : v;
  const active = (time:number, input:Pose) => {
    const pose = fk(rig,input);
    // If two fade windows overlap on the same joint, honor the stronger lock.
    const chosen = new Map<string,Contact>();
    for (const c of contacts) {
      const previous = chosen.get(tip(c));
      if (confidence(c,time) > (previous ? confidence(previous,time) : 0)) chosen.set(tip(c),c);
    }
    return Array.from(chosen.values(),c => {
      const joint = tip(c), weight = confidence(c,time);
      const orientation = c.orientation ? quaternion(atTime(c.orientation,time)) : pose[joint].rotation;
      const anchor = atTime(c.anchor,time);
      const target = sub(anchor,turn(orientation,c.offset ?? zero));
      const base = pose[c.chain[0]].position;
      const lengths = c.chain.slice(1).map((name,i) => length(sub(pose[name].position,pose[c.chain[i]].position)));
      const outer = lengths.reduce((a,b) => a+b,0), inner = Math.max(0,2*Math.max(...lengths)-outer);
      return {c,joint,anchor,orientation,weight,target,base,inner,outer,drift:sub(target,pose[joint].position)};
    });
  };
  const {samples,rate} = frames(options,source);
  const shifts = samples.map(({pose,time}) => {
    let total = 0, delta = zero;
    for (const {drift,weight} of active(time,pose)) {
      total += weight;
      delta = add(delta,mul(drift,weight));
    }
    return limit(mul(delta,follow/Math.max(1,total)));
  });
  const extent = Math.min(samples.length-1,Math.round(smoothing*rate));
  const filtered = shifts.map((_,k) => {
    let total=0, sum=zero;
    for (let i=Math.max(0,k-extent);i<=Math.min(k+extent,samples.length-1);i++) {
      const w = extent+1-Math.abs(i-k);
      total += w;
      sum = add(sum,mul(shifts[i],w));
    }
    return mul(sum,1/total);
  });
  const solve = (t:number) => {
    const time = clamp(t,0,options.duration), input=source(time);
    const held=active(time,input);
    const x = clamp(time*rate,0,filtered.length-1);
    let delta = mix(filtered[Math.floor(x)], filtered[Math.ceil(x)], x%1);
    for (let pass=0;pass<4;pass++) {
      for (const lock of held) {
        const {target,base,inner,outer,weight}=lock;
        const v = sub(sub(target,base),delta), d = length(v);
        const error = d - clamp(d,inner,outer);
        if (Math.abs(error) > 1e-8) delta = limit(add(delta,mul(unit(v),error*weight)));
      }
    }
    let pose: Pose = {...input,[root]:{...input[root],translation:add(input[root]?.translation ?? zero,delta)}};
    for (const {c,joint,target,weight,orientation} of held) {
      const before = fk(rig,pose)[joint].rotation;
      pose = solveIK(rig,pose,{ chain:c.chain,target,weight,pole:c.pole ? atTime(c.pole,time) : undefined }).pose;
      const end = byName.get(joint)!;
      const basis = product(fk(rig,pose)[end.parent!].rotation, quaternion(end.rotation));
      const local = product(inv(basis),slerp(before,orientation,weight));
      pose[joint] = {...pose[joint],rotation:limited(end,local)};
    }
    return {pose,held,delta};
  };
  return { duration:options.duration,
    sample:t=>solve(t).pose,
    correction:t=>solve(t).delta,
    errors:t=>{
      const {pose,held} = solve(t), now = fk(rig,pose);
      return held.map(({c,joint,weight,anchor}) => ({
        joint,weight,distance:length(sub(transformPoint(now[joint],c.offset ?? zero),anchor)),
      }));
    },
  };
}


/** Give an endpoint a world orientation after solving its ancestors. */
export function orientJoint(rig: Rig, pose: Pose, joint: string, orientation: Rotation): Pose {
  const end = rig.joints.find(j => j.name === joint);
  check(end, "unknown orientation joint " + joint);
  const parent = end.parent ? fk(rig,pose)[end.parent].rotation : identity;
  const basis = product(parent,quaternion(end.rotation));
  const local = product(inv(basis),quaternion(orientation));
  return {...pose,[joint]:{...pose[joint],rotation:limited(end,local)}};
}
