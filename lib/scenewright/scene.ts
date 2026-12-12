/**
 * Typed scene authoring. Run with sw do thing.scene.json -f build.ts.
 * Values are plain data. TypeScript builds the very same operations as JSON.
 */
export type Scalar = number | "time" | Ref
  | { noise: Vector } | { fbm: [Vector, number] } | { x: Vector } | { y: Vector } | { z: Vector }
  | { length: Vector } | { dot: [Vector, Vector] } | { distance: [Vector, Vector] }
  | { sin: Scalar } | { cos: Scalar } | { abs: Scalar } | { fract: Scalar } | { sqrt: Scalar } | { floor: Scalar }
  | { add: [Scalar, Scalar] } | { sub: [Scalar, Scalar] } | { mul: [Scalar, Scalar] } | { div: [Scalar, Scalar] } | { min: [Scalar, Scalar] } | { max: [Scalar, Scalar] } | { pow: [Scalar, Scalar] }
  | { mix: [Scalar, Scalar, Scalar] } | { smoothstep: [Scalar, Scalar, Scalar] } | { clamp: [Scalar, Scalar, Scalar] };
export interface Ref { field: string }
export type Vector = [Scalar, Scalar, Scalar] | Ref | "position" | "world" | "uv" | "normal" | "view"
  | { normalize: Vector } | { cross: [Vector, Vector] }
  | { sin: Vector | Scalar } | { cos: Vector | Scalar } | { abs: Vector | Scalar } | { fract: Vector | Scalar } | { sqrt: Vector | Scalar } | { floor: Vector | Scalar }
  | { add: [Vector | Scalar, Vector | Scalar] } | { sub: [Vector | Scalar, Vector | Scalar] } | { mul: [Vector | Scalar, Vector | Scalar] } | { div: [Vector | Scalar, Vector | Scalar] } | { min: [Vector | Scalar, Vector | Scalar] } | { max: [Vector | Scalar, Vector | Scalar] } | { pow: [Vector | Scalar, Vector | Scalar] }
  | { mix: [Vector | Scalar, Vector | Scalar, Vector | Scalar] } | { smoothstep: [Vector | Scalar, Vector | Scalar, Vector | Scalar] } | { clamp: [Vector | Scalar, Vector | Scalar, Vector | Scalar] };
export type Expression = Scalar | Vector;
export type Parameter = "length" | "angle" | "time" | "number" | "integer" | "color" | "material" | "string" | "bool" | "vec3";
export type Shape = { kind: string; [key: string]: unknown };
export type V3 = [number, number, number];
export type Track<T> = T | {keys: [number, T, string?][]; loop?: "repeat" | "pingpong"};
export type Constraint = {weight?: Track<number>; during?: [number, number]} & (
  | {kind: "follow" | "copyRotation"; target: string; offset?: V3}
  | {kind: "aim"; target: string; offset?: V3; roll?: number}
  | {kind: "distance"; target: string; meters: Track<number>}
  | {kind: "limit" | "limitRotation"; min: V3; max: V3}
  | {kind: "twoBone"; target: string; pole: V3; lengths: [number, number]}
  | {kind: "path"; points: V3[]; meters: Track<number>; orient?: boolean}
  | {kind: "roll"; radius: number; meters: Track<number>; reverse?: boolean}
);
export interface Shot {at: number; camera: string}
export type Physics = {layer?: number; mask?: number} & (
  | {body: "fixed" | "none"; friction?: number; bounce?: number}
  | {body?: "dynamic"; mass?: number; friction?: number; bounce?: number; velocity?: V3; spin?: V3; start?: number;
      force?: Track<V3>; torque?: Track<V3>; linearDamping?: number; angularDamping?: number; ccd?: boolean}
);
export type Motor = {maxEffort: number} & (
  | {speed: Track<number>}
  | {position: Track<number>; gain?: number; maxSpeed?: number}
);
/** Anchors and axes in the initial world frame. Omit b to attach to the world. */
export type Joint = {a: string; b?: string; anchor?: V3; collide?: boolean; release?: number; breakForce?: number; breakTorque?: number} & (
  | {kind: "ball" | "weld"}
  | {kind: "distance" | "rope" | "spring"; anchorB?: V3; length?: number; stiffness?: number; compliance?: number; damping?: number}
  | {kind: "hinge" | "slider"; axis: V3; limits?: [number, number]; motor?: Motor}
);
export interface WorldPhysics {
  gravity?: V3; friction?: number; bounce?: number; joints?: Joint[];
  iterations?: number; substeps?: number; maxTravel?: number; checkpointSeconds?: number;
}
export type ClothPin = {target?: string; release?: number} & (
  | {vertices: number[]}
  | {edge: "xMin" | "xMax" | "yMin" | "yMax" | "zMin" | "zMax"; width?: number}
);
export interface Cloth {
  density?: number; thickness?: number; friction?: number; damping?: number;
  stretchCompliance?: number; bendCompliance?: number; areaCompliance?: number; volumeCompliance?: number;
  pressure?: Track<number>; wind?: Track<V3>; drag?: number;
  pins?: ClothPin[]; colliders?: string[]; selfCollision?: boolean; iterations?: number; substeps?: number; subdivision?: 0 | 1 | 2;
}
export type Deform =
  | {kind:"cache"; rate: number; frames: V3[][]}
  | {kind:"morph"; targets: Record<string,{weight: Track<number>; deltas:[number, V3][]}>};
export interface Part {
  deform?: Deform | null;
  physics?: Physics | null;
  cloth?: Cloth | null;
  skin?: import("scenewright/character").Skin;
  constraints?: Constraint[];
  drivers?: {position?: Vector; rotation?: Vector; scale?: Expression; visible?: Scalar};
  definition?: string; params?: Record<string, unknown>; shape?: Shape;
  [key: string]: unknown;
}
export interface Definition {
  params?: Record<string, Parameter | { type: Parameter; default: unknown }>;
  objects?: Record<string, Part>;
  shape?: Shape;
}
export type Operation =
  | ({ op: "add" | "set"; path: string } & Part)
  | ({ op: "define"; name: string } & Definition)
  | { op: "field"; name: string; expr: Expression }
  | { op: "camera" | "material"; name: string; [key: string]: unknown }
  | { op: "render"; shots?: Shot[]; [key: string]: unknown }
  | { op: "world"; physics?: WorldPhysics | null; [key: string]: unknown }
  | { op: "remove" | "copy" | "move" | "bake" | "fill" | "settle"; [key: string]: unknown };

export const ref = (field: string): Ref => ({ field });
export const field = (name: string, expr: Expression): Operation => ({ op: "field", name, expr });
export const define = (name: string, body: Definition): Operation => ({ op: "define", name, ...body });
export const add = (path: string, body: Part): Operation => ({ op: "add", path, ...body });
export const instance = (path: string, definition: string, params: Record<string, unknown>, pose: Part = {}): Operation =>
  add(path, { ...pose, definition, params });
export const mm = (value: number) => ({ mm: value });
export const cm = (value: number) => ({ cm: value });
export const calc = (expression: unknown) => ({ calc: expression });
/** Validate before JSON conversion can silently change a non-finite number into null. */
export function program(...ops: (Operation | Operation[])[]): Operation[] {
  const result = ops.flat();
  JSON.stringify(result, (key, v) => {
    if (typeof v === "number" && !Number.isFinite(v)) throw new Error("Non-finite scene value at " + key);
    return v;
  });
  return result;
}
