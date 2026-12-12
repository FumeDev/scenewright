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
/** Inverse meters per wavelength or RGB channel. The phase cosine is dimensionless. */
export interface SubsurfaceChannels {
  scattering: Vector | { spectrum: Spectrum };
  absorption?: Vector | { spectrum: Spectrum };
  scatterAnisotropy?: Scalar;
  [channel: string]: unknown;
}
export type Parameter = "length" | "angle" | "time" | "number" | "integer" | "color" | "material" | "string" | "bool" | "vec3";
export type Shape = { kind: string; [key: string]: unknown };
export type V3 = [number, number, number];
/** Measured linear quantities at increasing wavelengths in nanometers. */
export type Spectrum = [number, number][];
export interface SensorResponse { red: Spectrum; green: Spectrum; blue: Spectrum }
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
/** Channel values are linear. A string in a scalar slot reads red. */
export type ScalarMap = string | {file: string; channel: "r"|"g"|"b"|"a"};
export interface TextureSet {
  baseColor?: string; emissive?: string; normal?: string; orm?: string;
  roughness?: ScalarMap; metallic?: ScalarMap; occlusion?: ScalarMap; height?: ScalarMap;
  normalScale?: number; normalY?: "up"|"down"; occlusionStrength?: number;
  /** Pin to the first mip that fits. Add priority for budget-based downsampling. */
  maxSize?: number; priority?: number;
}
export interface Displacement {
  scale: number; midlevel?: number; field?: Scalar;
  levels?: number; pixelSize?: number; maxTriangles?: number;
}
type Bounds = [number, number];
export interface MeshFilter {
  feature?: string; ids?: string[]; any?: string[]; without?: string[];
  adjacent?: string; touches?: string; rimOf?: string; ring?: string; loop?: string;
  normal?: V3; direction?: V3; angle?: number;
  x?: Bounds; y?: Bounds; z?: Bounds; area?: Bounds; sides?: number;
  length?: Bounds; dihedral?: Bounds; crease?: boolean;
  valence?: number; boundary?: boolean; grow?: number; connected?: boolean; nearest?: V3;
}
export interface MeshSelection {
  domain?: "vertex" | "edge" | "face"; where?: MeshFilter; expect?: number | Bounds;
}
export type MeshStep =
  | ({op:"select"; name:string} & MeshSelection)
  | ({op:"extrude"; from:string; as:string} & ({by:V3; distance?: never} | {distance:number; by?: never}))
  | {op:"inset"; from:string; as:string; width:number; depth?:number}
  | {op:"bevel"; from:string; as:string; width:number; segments?:number}
  | {op:"delete"|"dissolve"; from:string}
  | {op:"transform"; from:string; by?:V3; rotation?:V3; scale?:V3; pivot?:V3}
  | {op:"crease"; from:string; clear?:boolean}
  | {op:"mask"; from:string; name:string}
  | {op:"split"; from:string; as:string; at?:number}
  | {op:"loopCut"; from:string; as:string; at?:number; direction?:V3}
  | {op:"weld"; from:string; tolerance?:number; expect?:number | Bounds}
  | {op:"bridge"; from:string; to:string; as:string; steps?:number; twist?:number}
  | {op:"fill"; from:string; as:string}
  | {op:"check"; from?:string; expect?:number | Bounds; closed?:boolean; minLength?:number; minArea?:number};
export type MeshEdit = {op:"editMesh";path:string;steps?:MeshStep[];patch?:Record<string,Record<string,unknown>>;
  expectRevision?:string; before?:string};
/** A named, replayable edit. Use the revision from sw mesh for optimistic concurrency. */
export const editMesh = (path:string, steps:MeshStep[], options:Pick<MeshEdit,"before"|"expectRevision"> = {}):MeshEdit =>
  ({op:"editMesh",path,steps,...options});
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
export type ClothPin = {target?: string; skin?: boolean; release?: number} & (
  | {vertices: number[]}
  | {edge: "xMin" | "xMax" | "yMin" | "yMax" | "zMin" | "zMax"; width?: number}
);
export interface Cloth {
  density?: number; thickness?: number; friction?: number; damping?: number;
  stretchCompliance?: number; bendCompliance?: number; areaCompliance?: number; volumeCompliance?: number;
  pressure?: Track<number>; wind?: Track<V3>; drag?: number;
  pins?: ClothPin[]; colliders?: string[]; selfCollision?: boolean; twoWay?:boolean; iterations?: number; substeps?: number; subdivision?: 0 | 1 | 2;
}
export type Deform =
  | {kind:"cache"; rate: number; frames: V3[][]}
  | {kind:"morph"; targets: Record<string,{weight: Track<number>; deltas:[number, V3][]}>};
export interface Part {
  rig?: import("scenewright/character").EditableRig | import("scenewright/character").RigEdit | null;
  rigBind?: import("scenewright/character").Binding | null;
  joint?: import("scenewright/character").JointMount | null;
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
  | { op: "render"; textureBudgetMiB?: number; shots?: Shot[]; sensorResponse?: SensorResponse | null; caustics?: { radius: number; photons?: number } | null; [key: string]: unknown }
  | { op: "world"; physics?: WorldPhysics | null; [key: string]: unknown }
  | MeshEdit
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
