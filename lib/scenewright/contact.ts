/**
 * Contact for procedural motion. Use the same pose to place the visible
 * geometry and to measure its contact point. All positions are in metres.
 */
export type V3 = [number, number, number];

/** A sampled world pose. Use degrees [x,y,z] in Y·X·Z order or an [x,y,z,w] quaternion from fk(). */
export interface RigidPose {
  position: V3;
  rotation?: V3 | [number, number, number, number];
}

const add = (a: V3, b: V3): V3 => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const sub = (a: V3, b: V3): V3 => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const mul = (a: V3, k: number): V3 => [a[0]*k, a[1]*k, a[2]*k];
const dot = (a: V3, b: V3) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0],
];
const norm = (v: V3) => Math.hypot(...v);
function vec(v: V3, name: string) {
  if (v?.length !== 3 || !Number.isFinite(v[0]) || !Number.isFinite(v[1]) || !Number.isFinite(v[2])) {
    throw new Error(name + " needs three finite coordinates");
  }
  return v;
}

function rotated(v: V3, rotation: RigidPose["rotation"]): V3 {
  if (rotation === undefined) return v;
  if (rotation.length === 4) {
    const length = Math.hypot(...rotation);
    if (!rotation.every(Number.isFinite) || !Number.isFinite(length) || length === 0) {
      throw new Error("rotation needs a finite nonzero quaternion");
    }
    const q: V3 = [rotation[0]/length, rotation[1]/length, rotation[2]/length];
    const t = mul(cross(q, v), 2);
    return add(v, add(mul(t, rotation[3]/length), cross(q, t)));
  }
  const [x,y,z] = vec(rotation, "rotation").map(a => a * (Math.PI/180));
  const x1 = Math.cos(z)*v[0] - Math.sin(z)*v[1];
  const y1 = Math.sin(z)*v[0] + Math.cos(z)*v[1];
  const y2 = Math.cos(x)*y1 - Math.sin(x)*v[2];
  const z2 = Math.sin(x)*y1 + Math.cos(x)*v[2];
  return [Math.cos(y)*x1 + Math.sin(y)*z2, y2, -Math.sin(y)*x1 + Math.cos(y)*z2];
}

/** Transform a local pad, sole or receiver offset to world space. Include any scale in the offset. */
export function pointAt(pose: RigidPose, local: V3): V3 {
  return add(vec(pose.position, "position"), rotated(vec(local, "local"), pose.rotation));
}

/** Translate a pose so a rotating local point follows an animated world target.
 * The hold includes both endpoints in seconds. Smooth blending takes place
 * outside that interval (default 0.08 s on each side). Sample the target at
 * the current time even during blending. Pass blend: 0 for a hard switch.
 * pinPoint({time:t, hold:[1,2], pose:foot(t), local:[0,-.04,.1], target:step(t)}).
 */
export function pinPoint<T extends RigidPose>(options: { time: number; hold: [number, number]; blend?: number; pose: T; local: V3; target: V3 }): Omit<T, "position"> & { position: V3 } {
  const {time, hold, blend = .08, pose, local, target} = options;
  if (hold?.length !== 2 || ![time, ...hold, blend].every(Number.isFinite) || hold[0] > hold[1] || blend < 0) {
    throw new Error("pinPoint needs finite time, ordered hold [start,end] and nonnegative blend in seconds");
  }
  const position = vec(pose.position, "position");
  const pinned = sub(vec(target, "target"), rotated(vec(local, "local"), pose.rotation));
  const outside = Math.max(hold[0]-time, time-hold[1], 0);
  const u = outside === 0 ? 1 : blend === 0 ? 0 : Math.max(0, 1-outside/blend);
  const weight = u*u*(3-2*u);
  return {...pose, position: add(mul(position, 1-weight), mul(pinned, weight))};
}

/** World-space contact error in metres. Compare the actual transformed pad
 * with the same material point on the receiver at this sample. Its outward
 * normal separates a gap from penetration. Slip is tangential displacement
 * from that point. Only this point and its local tangent plane are tested.
 */
export function contactError(actual: V3, target: V3, normal: V3 = [0,1,0]): { error: number; gap: number; penetration: number; slip: number; detail: string } {
  const offset = sub(vec(actual, "actual"), vec(target, "target"));
  const length = norm(vec(normal, "normal"));
  if (!Number.isFinite(length) || length === 0) throw new Error("normal must be nonzero and finite");
  const n: V3 = [normal[0]/length, normal[1]/length, normal[2]/length];
  const distance = dot(offset, n);
  const gap = Math.max(0, distance), penetration = Math.max(0, -distance);
  const slip = norm(sub(offset, mul(n, distance)));
  return {error: norm(offset), gap, penetration, slip,
    detail: `gap ${gap.toPrecision(4)} m, penetration ${penetration.toPrecision(4)} m, slip ${slip.toPrecision(4)} m`};
}

/** Two rigid links from a fixed root. Pass the position returned by pinPoint
 * as target. Draw the links through elbow and end, and put the pad at end.
 * Pole is a world point toward which the elbow bends (default +Z from root).
 * Coincident or collinear inputs use a deterministic fallback. Unreachable
 * targets clamp to the nearest reach limit and return residual error in
 * metres. Use character.solveIK for rigs with joint limits.
 */
export function reach(options: { root: V3; target: V3; lengths: [number, number]; pole?: V3 }): { elbow: V3; end: V3; error: number; detail: string } {
  const {root, target, lengths, pole} = options;
  if (lengths?.length !== 2 || !lengths.every(n => Number.isFinite(n) && n > 0)) {
    throw new Error("reach needs two positive finite link lengths");
  }
  const [a,b] = lengths, near = Math.abs(a-b), far = a+b;
  const delta = sub(vec(target, "target"), vec(root, "root")), distance = norm(delta);
  const toward: V3 = pole === undefined ? [0,0,1] : sub(vec(pole, "pole"), root);
  if (!Number.isFinite(far + distance + norm(toward))) throw new Error("reach exceeds numeric range");
  const d = Math.max(near, Math.min(far, distance));
  let elbow: V3, end: V3;
  if (distance === 0) {
    // Fold toward the pole. With unequal links the longer one determines which side the end lies on.
    const bend: V3 = norm(toward) ? mul(toward, 1/norm(toward)) : [0,0,1];
    elbow = add(root, mul(bend, a));
    end = add(root, mul(bend, a-b));
  } else {
    const axis = mul(delta, 1/distance);
    end = d === distance ? [...target] : add(root, mul(axis, d));
    // Project the pole into the plane perpendicular to the reach direction.
    let perpendicular = cross(cross(axis, toward), axis);
    if (norm(perpendicular) <= norm(toward)*1e-10) {
      const fallback: V3 = Math.abs(axis[1]) < .9 ? [0,1,0] : [1,0,0];
      perpendicular = cross(cross(axis, fallback), axis);
    }
    const along = d === far ? a : d === near ? Math.sign(a-b)*a : .5*(d + (a-b)/d*far);
    const height = Math.sqrt(Math.max(0, (a-along)*(a+along)));
    elbow = add(add(root, mul(axis, along)), mul(perpendicular, height/norm(perpendicular)));
  }
  const error = norm(sub(target, end));
  const state = distance > far ? "too far" : distance < near ? "too close" : "reachable";
  return {elbow, end, error, detail: `${state}, requested ${distance.toPrecision(5)} m, range ${near.toPrecision(5)}–${far.toPrecision(5)} m`};
}
