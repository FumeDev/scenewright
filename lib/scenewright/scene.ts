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
  contacts?: {target:string; at:number; tolerance?:number}[];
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

export interface DominoOptions {
  count: number; initialHeight: number; duration: number;
  growth?: number; thicknessRatio?: number; widthRatio?: number; gapRatio?: number;
  prefix?: string; start?: number; material?: string | object;
  pivot?: "bottom-leading-edge"; motion?: "contact-constrained";
}

/** Metres, seconds. Kinematic +X cascade. Regenerate after changing dimensions. */
export function dominoChain(options: DominoOptions): Operation[] {
  const { count, initialHeight, duration, growth = 1, thicknessRatio = .12, widthRatio = .45,
    gapRatio = .54, prefix = "domino", start = 0, material = "plastic",
    pivot = "bottom-leading-edge", motion = "contact-constrained" } = options;
  if (!Number.isInteger(count) || count < 2 || count > 128 || pivot !== "bottom-leading-edge" ||
      motion !== "contact-constrained" || ![initialHeight,duration,growth,thicknessRatio,widthRatio,gapRatio,start].every(Number.isFinite) ||
      !(initialHeight > 0 && duration > 0 && start >= 0 && growth >= 1 && thicknessRatio * growth < 1 &&
        thicknessRatio > 0 && widthRatio > 0 && gapRatio > 0 && gapRatio < 1))
    throw new RangeError("dominoChain needs 2–128 reachable tiles, growth >= 1, 0 < gapRatio < 1 and positive dimensions");
  const time = (i:number) => start + duration * i / count;
  const name = (i:number) => prefix + "/" + (i + 1);
  let x = 0;
  const tiles = Array.from({length:count}, (_,i) => {
    const h = initialHeight * growth ** i, thickness = h * thicknessRatio;
    if (i) x += h / growth * gapRatio + thickness;
    return { x, h, thickness, keys: [] as [number,V3][] };
  });
  // Project the leading tip onto the next tile's rear face. Once struck, that
  // face moves too, so solve backwards from the currently falling tile.
  for (let i=0; i<count; ++i) {
    const a = tiles[i], b = tiles[i+1];
    const strike = b ? Math.asin((b.x-a.x-b.thickness)/a.h) : Math.PI/2;
    function pose(u:number) {
      const angles:number[] = [];
      angles[i] = strike * u * (.68 + .32*u);
      for (let j=i-1; j>=0; --j) {
        const tile = tiles[j], next = tiles[j+1], angle = angles[j+1];
        const d = next.x-tile.x, t = next.thickness;
        const offset = d*Math.cos(angle)-t;
        // At parallel faces the support changes from the falling tip to
        // the receiver's lower rear corner against the previous front face.
        const cornerX = d-t*Math.cos(angle), cornerY = t*Math.sin(angle);
        if (Math.hypot(cornerX,cornerY)>tile.h) {
          // Wide gaps can let the tip clear the bottom corner. Finish falling.
          const release = Math.acos(Math.min(1,(d*d+t*t-tile.h*tile.h)/(2*d*t)));
          const from = Math.atan2(d-t*Math.cos(release),t*Math.sin(release));
          angles[j] = from + (Math.PI/2-from)*(angle-release)/(Math.PI/2-release);
        } else {
          angles[j] = offset>=0 ? angle + Math.asin(offset/tile.h) : Math.atan2(cornerX,cornerY);
        }
      }
      return angles;
    }
    // Refine near changes of support. Linear interpolation must not produce a
    // visible gap or penetration between exact poses, including at subframes.
    function interval(lo:number, left:number[], hi:number, right:number[], depth:number) {
      const mid = (lo+hi)/2, center = pose(mid);
      if (depth<16 && (depth<4 || center.some((v,j)=>Math.abs(v-(left[j]+right[j])/2)>2e-5))) {
        interval(lo,left,mid,center,depth+1);
        interval(mid,center,hi,right,depth+1);
      } else {
        right.forEach((angle,j)=>tiles[j].keys.push([time(i+hi),[0,0,-angle*180/Math.PI]]));
      }
    }
    a.keys.push([time(i),[0,0,0]]);
    interval(0,pose(0),1,pose(1),0);
  }
  return tiles.flatMap(({x,h,thickness,keys}, i) => [
    add(name(i), { position:[x,0,0], rotation:{keys}, check:false }),
    add(name(i)+"/tile", { position:[-thickness/2,h/2,0], material,
      shape:{kind:"box",size:[thickness,h,widthRatio*h]},
      contacts: i+1<count ? [{target:name(i+1)+"/tile",at:time(i+1),tolerance:h*.0001}] : [] }),
  ]);
}

export interface SurfaceOptions {
  /** Metres per grain, and optional XZ panel spacing in metres. */
  aggregateSize?: number; seams?: number; weathering?: number; roughness?: number;
  color?: V3; detail?: "adaptive";
}

// Local-space, footprint-filtered fields. Coarse variation remains visible when
// the aggregate, bump and directional grain become smaller than a pixel.
function finish(color:V3, grain:number, rough:number, metal:number, relief:number, stretch:V3=[1,1,1], ground=false) {
  return (o:SurfaceOptions={}) => {
    const {aggregateSize=grain, roughness=rough, weathering=.24, seams=0, color:base=color} = o;
    if (!(aggregateSize>0 && seams>=0 && roughness>=0 && roughness<=1 && weathering>=0 && weathering<=1))
      throw new RangeError("expected positive aggregateSize, nonnegative seams and [0,1] roughness/weathering");
    const scale = (n:number):Vector => ({mul:["position",stretch.map(v=>v/(aggregateSize*n)) as V3]});
    const fine:Scalar = {noise:scale(1)};
    const mottling:Scalar = {fbm:[scale(90),5]};
    // Wide concrete and asphalt shots need independent variation beyond the
    // aggregate. Keep the extra octaves off small manufactured finishes.
    const patches:Scalar = {mix:[{noise:scale(2800)},{fbm:[scale(86000),4]},.55]};
    const local:Scalar = {mix:[fine,mottling,.62]};
    const tone:Scalar = ground ? {clamp:[{add:[local,{mul:[1.4,{sub:[patches,.5]}]}]},0,1]} : local;
    const line = (axis:Scalar):Scalar => ({smoothstep:[.998,1,{cos:{mul:[axis,2*Math.PI/seams]}}]});
    const joint:Scalar = seams ? {max:[line({x:"position"}),line({z:"position"})]} : 0;
    const tint = (k:number) => base.map(v=>v*k) as V3;
    return { metallic:metal, channels:{
      color:{mix:[{mix:[tint(1-weathering),tint(1+weathering),tone]},tint(.35),joint]},
      roughness:{mix:[Math.max(0,roughness-.09),Math.min(1,roughness+.09),tone]},
      height:{mul:[aggregateSize*relief,{sub:[fine,{mul:[joint,3]}]}]},
    }};
  };
}
export const material = {
  concrete:finish([.32,.31,.29],.003,.86,0,.09,[1,1,1],true),
  asphalt:finish([.068,.072,.08],.007,.91,0,.16,[1,1,1],true),
  brushedSteel:finish([.58,.61,.64],.0004,.32,.98,.025,[.025,1,1]),
  paintedMetal:finish([.06,.21,.32],.001,.34,.15,.013),
  rubber:finish([.024,.026,.028],.0007,.79,0,.045),
  ceramic:finish([.81,.76,.65],.001,.21,0,.009),
  wood:finish([.38,.16,.055],.003,.54,0,.04,[.04,1,1]),
  fabric:finish([.14,.22,.29],.0012,.89,0,.18,[1,.35,1]),
};
