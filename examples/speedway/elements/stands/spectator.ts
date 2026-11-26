// Spectators for the grandstand crowd: seated, standing and cheering people with varied clothes,
// skin, hair, caps and beards, in three levels of detail so a stand of twenty thousand stays cheap.
// Built in the element's own space (resting on y = 0, centered, facing +Z). Instances are placed
// with `SEATED.shift` etc. (how far the element's middle sits ahead of the seat or the feet).
import { element, group3d, type Object3D } from "scenewright/std";
import { Mesh3, type V3 } from "./mesh.ts";

export interface PersonOptions {
  /** shirt / jacket color */
  shirt?: string;
  /** skin tone */
  skin?: string;
  /** hair color */
  hair?: string;
  hairStyle?: "short" | "long" | "bald" | "ponytail" | "curly" | "buzz";
  hat?: "none" | "cap" | "beanie" | "visor" | "brimmed";
  hatColor?: string;
  pants?: string;
  shoes?: string;
  sleeves?: "short" | "long";
  beard?: boolean;
  /** a scarf or lanyard color; none by default */
  scarf?: string;
  /** "high" for close-ups, "mid" in the middle distance, "low" far away (a few boxes) */
  detail?: "high" | "mid" | "low";
}
export type Pose = "seated" | "standing" | "cheering";

interface Built {
  parts: Map<string, { mesh: Mesh3; color: string; material: "matte" | "plastic" | "rubber" }>;
  size: V3;
  /** where the middle of the box sits relative to the design origin (hip over the seat / mid-feet): x, y, z */
  shift: V3;
}

const part = (b: Built["parts"], key: string, color: string, material: "matte" | "plastic" | "rubber" = "matte") => {
  let p = b.get(key + color);
  if (!p) { p = { mesh: new Mesh3(), color, material }; b.set(key + color, p); }
  return p.mesh;
};

/** All the geometry of one person, in design coordinates, then moved so it rests on y = 0 centered. */
export function personGeometry(o: PersonOptions, pose: Pose): Built {
  const shirt = o.shirt ?? "#c44a3a", skin = o.skin ?? "#c99a7a", pantsC = o.pants ?? "#2b3140", shoeC = o.shoes ?? "#1d1d20";
  const hairC = o.hair ?? "#2a1e16", detail = o.detail ?? "high";
  const hairStyle = o.hairStyle ?? "short", hat = o.hat ?? "none", hatC = o.hatColor ?? "#1f3f7a";
  const sleeves = o.sleeves ?? "short";
  const parts: Built["parts"] = new Map();
  const seated = pose === "seated";
  const hi = detail === "high", mid = detail !== "low";
  const S = hi ? [10, 7] : [8, 5];

  const P = part(parts, "pants", pantsC), T = part(parts, "shirt", shirt), K = part(parts, "skin", skin), H = part(parts, "hair", hairC);
  const SH = part(parts, "shoe", shoeC, "rubber");

  // y of the head center and the torso, per pose
  let headC: V3, hipY: number;
  if (seated) {
    hipY = 0.52;
    // legs: thighs forward, shins down, shoes
    for (const sx of [-1, 1]) {
      const x = sx * 0.1;
      P.box([x, 0.5, 0.03], [0.14, 0.14, 0.46]);
      P.box([x, 0.27, 0.26], [0.115, 0.42, 0.12]);
      SH.box([x, 0.035, 0.31], [0.11, 0.07, 0.27]);
      if (hi) SH.box([x, 0.095, 0.2], [0.1, 0.05, 0.1]);
    }
    P.box([0, 0.52, -0.1], [0.34, 0.16, 0.26]);
    // torso: a loft, wide shoulders, narrow waist; a back that touches the seat back
    const torso = (m: Mesh3, y0: number, y1: number, w0: number, w1: number, d0: number, d1: number, zc: number) => {
      const c = (y: number, w: number, d: number, k: number): V3[] => [[-w / 2, y, zc - d / 2], [w / 2, y, zc - d / 2], [w / 2, y, zc + d / 2], [-w / 2, y, zc + d / 2]].map((p) => p as V3);
      const a = c(y0, w0, d0, 0), b = c(y1, w1, d1, 1);
      m.hex([...a, ...b]);
    };
    torso(T, 0.55, 1.1, 0.34, 0.44, 0.26, 0.24, -0.14);
    if (hi) { // shoulders
      for (const sx of [-1, 1]) T.ellipsoid([sx * 0.225, 1.07, -0.12], [0.07, 0.065, 0.085], 8, 5);
    }
    headC = [0, 1.235, -0.12];
  } else {
    hipY = 0.92;
    for (const sx of [-1, 1]) {
      const x = sx * 0.095;
      P.box([x, 0.5, 0], [0.14, 0.9, 0.16]);
      SH.box([x, 0.035, 0.05], [0.11, 0.07, 0.31]);
    }
    P.box([0, 0.95, 0], [0.34, 0.2, 0.22]);
    const a: V3[] = [[-0.17, 0.93, -0.11], [0.17, 0.93, -0.11], [0.17, 0.93, 0.11], [-0.17, 0.93, 0.11]];
    const b: V3[] = [[-0.22, 1.5, -0.1], [0.22, 1.5, -0.1], [0.22, 1.5, 0.1], [-0.22, 1.5, 0.1]];
    T.hex([...a, ...b]);
    if (hi) for (const sx of [-1, 1]) T.ellipsoid([sx * 0.225, 1.47, 0], [0.07, 0.065, 0.085], 8, 5);
    headC = [0, 1.66, 0];
  }

  // neck + head
  const shoulderY = seated ? 1.1 : 1.5;
  K.cylinder([0, shoulderY + 0.03, headC[2]], 0.05, 0.05, 0.1, 6, false);
  K.ellipsoid(headC, [0.095, 0.115, 0.105], S[0], S[1]);
  if (mid) {
    K.box([0, headC[1] - 0.015, headC[2] + 0.1], [0.03, 0.04, 0.035]);                // nose
    if (hi) {
      for (const sx of [-1, 1]) K.ellipsoid([sx * 0.097, headC[1], headC[2]], [0.012, 0.028, 0.02], 6, 4); // ears
      const E = part(parts, "eye", "#14110f");
      for (const sx of [-1, 1]) E.ellipsoid([sx * 0.035, headC[1] + 0.02, headC[2] + 0.09], [0.011, 0.008, 0.008], 5, 3);
    }
  }
  if (o.beard && mid) H.box([0, headC[1] - 0.075, headC[2] + 0.06], [0.14, 0.07, 0.08]);
  // hair
  if (hairStyle !== "bald") {
    const cover = hat === "none" || hat === "visor";
    if (hairStyle === "buzz") H.ellipsoid([headC[0], headC[1] + 0.012, headC[2] - 0.005], [0.099, 0.112, 0.108], S[0], S[1], 0, 0);
    else if (cover || hat === "cap") {
      H.ellipsoid([0, headC[1] + 0.025, headC[2] - 0.012], [0.104, 0.108, 0.113], S[0], S[1]);
      if (hairStyle === "long") { H.box([0, headC[1] - 0.09, headC[2] - 0.085], [0.2, 0.26, 0.05]); if (hi) for (const sx of [-1, 1]) H.box([sx * 0.1, headC[1] - 0.06, headC[2] - 0.03], [0.03, 0.2, 0.09]); }
      if (hairStyle === "ponytail") { H.ellipsoid([0, headC[1] - 0.02, headC[2] - 0.115], [0.035, 0.08, 0.035], 6, 4, 0, 0); }
      if (hairStyle === "curly") H.ellipsoid([0, headC[1] + 0.045, headC[2] - 0.01], [0.125, 0.105, 0.125], S[0], S[1]);
    }
  }
  // hats
  if (hat === "cap" || hat === "brimmed" || hat === "visor" || hat === "beanie") {
    const Hc = part(parts, "hat", hatC);
    if (hat === "beanie") Hc.ellipsoid([0, headC[1] + 0.045, headC[2] - 0.005], [0.108, 0.1, 0.112], S[0], S[1]);
    else {
      if (hat !== "visor") Hc.ellipsoid([0, headC[1] + 0.05, headC[2] - 0.01], [0.103, 0.075, 0.11], S[0], S[1]);
      else Hc.box([0, headC[1] + 0.07, headC[2] - 0.005], [0.2, 0.02, 0.16]);
      const brim = hat === "brimmed" ? 0.19 : 0.1;
      Hc.box([0, headC[1] + 0.065, headC[2] + (hat === "brimmed" ? 0.0 : 0.1)], hat === "brimmed" ? [0.3, 0.012, 0.3] : [0.16, 0.012, brim]);
    }
  }
  // scarf / lanyard
  if (o.scarf && mid) part(parts, "scarf", o.scarf).box([0, shoulderY - 0.02, headC[2] + 0.005], [0.2, 0.07, 0.18]);

  addArms(T, K);
  function addArms(T: Mesh3, K: Mesh3) {
    const limb = (p0: V3, p1: V3, w: number, m: Mesh3) => m.beam(p0, p1, w, w);
  const armSegs = (sx: number): [V3, V3, V3] => {
    if (pose === "seated") return [[sx * 0.235, 1.05, -0.12], [sx * 0.255, 0.8, -0.1], [sx * 0.17, 0.6, 0.12]];
    if (pose === "cheering") return [[sx * 0.24, 1.07, -0.12], [sx * 0.34, 1.3, -0.04], [sx * 0.32, 1.57, 0.02]];
    return [[sx * 0.235, 1.46, 0], [sx * 0.265, 1.18, 0], [sx * 0.24, 0.93, 0.07]];
  };
  for (const sx of [-1, 1]) {
    const [sh, el, ha] = armSegs(sx);
    limb(sh, el, 0.085, T);
    // forearm: sleeve to the cuff, then skin; long sleeves cover the whole forearm
    const cuff: V3 = sleeves === "long" ? [el[0] + (ha[0] - el[0]) * 0.88, el[1] + (ha[1] - el[1]) * 0.88, el[2] + (ha[2] - el[2]) * 0.88]
      : [el[0] + (ha[0] - el[0]) * 0.18, el[1] + (ha[1] - el[1]) * 0.18, el[2] + (ha[2] - el[2]) * 0.18];
    limb(el, cuff, 0.078, T);
    if (sleeves === "short") limb(cuff, ha, 0.062, K);
    if (mid) K.ellipsoid(ha, [0.04, 0.035, 0.045], hi ? 7 : 5, hi ? 5 : 4);
    if (hi) T.ellipsoid(el, [0.048, 0.048, 0.048], 6, 4);
  }

  }

  // low detail: everything above is overridden by a handful of boxes
  let result = parts;
  if (detail === "low") {
    result = new Map();
    const lp = part(result, "pants", pantsC), lt = part(result, "shirt", shirt), lk = part(result, "skin", skin), ls = part(result, "shoe", shoeC, "rubber");
    addArms(lt, lk);
    if (seated) {
      lp.box([0, 0.38, 0.08], [0.34, 0.2, 0.62]); lp.box([0, 0.27, 0.27], [0.34, 0.42, 0.12]);
      ls.box([0, 0.035, 0.31], [0.34, 0.07, 0.27]);
      lt.box([0, 0.83, -0.14], [0.46, 0.56, 0.26]);
      lk.box([0, 1.235, -0.12], [0.18, 0.22, 0.2]);
      if (hat !== "none" && hat !== "visor") part(result, "hat", hatC).box([0, 1.3, -0.12], [0.2, 0.09, 0.22]);
      else if (hairStyle !== "bald") part(result, "hair", hairC).box([0, 1.3, -0.14], [0.2, 0.08, 0.2]);
    } else {
      lp.box([0, 0.5, 0], [0.34, 0.9, 0.18]); ls.box([0, 0.035, 0.05], [0.34, 0.07, 0.31]);
      lt.box([0, 1.22, 0], [0.46, 0.6, 0.22]);
      lk.box([0, 1.66, 0], [0.18, 0.22, 0.2]);
      if ((pose as Pose) === "cheering") { lt.box([-0.34, 1.42, 0], [0.09, 0.5, 0.09]); lt.box([0.34, 1.42, 0], [0.09, 0.5, 0.09]); }
      if (hat !== "none" && hat !== "visor") part(result, "hat", hatC).box([0, 1.74, 0], [0.2, 0.09, 0.22]);
      else if (hairStyle !== "bald") part(result, "hair", hairC).box([0, 1.74, -0.02], [0.2, 0.08, 0.2]);
    }
  }

  // The box of everything, then move it: centered on x and z, resting on y = 0.
  const lo: V3 = [Infinity, Infinity, Infinity], hi2: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of result.values()) {
    const [a, b] = p.mesh.bounds();
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], a[k]); hi2[k] = Math.max(hi2[k], b[k]); }
  }
  const shift: V3 = [(lo[0] + hi2[0]) / 2, lo[1], (lo[2] + hi2[2]) / 2];
  return { parts: result, size: [hi2[0] - lo[0], hi2[1] - lo[1], hi2[2] - lo[2]], shift };
}

function personObjects(o: PersonOptions, pose: Pose): Object3D[] {
  const g = personGeometry(o, pose);
  const out: Object3D[] = [];
  for (const { mesh, color, material } of g.parts.values()) {
    mesh.translate([-g.shift[0], -g.shift[1], -g.shift[2]]);
    out.push(...mesh.build({ color, material }));
  }
  return out;
}

const SEATED_REF = personGeometry({}, "seated"), STAND_REF = personGeometry({}, "standing"), CHEER_REF = personGeometry({}, "cheering");

/**
 * Where the element's middle sits, in meters AHEAD of the thing it is placed at (the seat's center
 * for seated, the standing spot for standing), and up from the floor: use for instance spots.
 */
export const SEATED = { shift: -SEATED_REF.shift[2], height: SEATED_REF.size[1] };
export const STANDING = { shift: -STAND_REF.shift[2], height: STAND_REF.size[1] };
export const CHEERING = { shift: -CHEER_REF.shift[2], height: CHEER_REF.size[1] };

const ABOUT = "`shirt`, `skin`, `hair`, `hairStyle` (short|long|bald|ponytail|curly|buzz), `hat` (none|cap|beanie|visor|brimmed), `hatColor`, `pants`, `shoes`, `sleeves`, `beard`, `scarf`, `detail` (high|mid|low)";

/** A seated spectator (the default): sits on a seat 0.45 m high; origin of a seat is 0.38 m behind the middle. */
export default element({
  name: "spectator",
  size: [SEATED_REF.size[0], SEATED_REF.size[1], SEATED_REF.size[2]],
  about: `a seated spectator, feet on the floor, knees forward; ${ABOUT}`,
}, (o: PersonOptions) => personObjects(o, "seated"));

export const spectatorStanding = element({
  name: "spectator-standing",
  size: [STAND_REF.size[0], STAND_REF.size[1], STAND_REF.size[2]],
  about: `a standing spectator, arms down; ${ABOUT}`,
}, (o: PersonOptions) => personObjects(o, "standing"));

export const spectatorCheering = element({
  name: "spectator-cheering",
  size: [CHEER_REF.size[0], CHEER_REF.size[1], CHEER_REF.size[2]],
  about: `a standing spectator with both arms raised; ${ABOUT}`,
}, (o: PersonOptions) => personObjects(o, "cheering"));
