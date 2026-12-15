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

/** Local-space grain size and optional XZ panel spacing in metres.
 * Color and accent are linear RGB. Seed offsets the grain on repeated pieces. */
export interface SurfaceOptions {
  aggregateSize?: number; seams?: number; weathering?: number; roughness?: number;
  color?: V3; accent?: V3; seed?: number; detail?: "adaptive";
}

export interface ProceduralFinish {
  metallic: number;
  roughness: number;
  channels: Record<string, Expression>;
  heightStep: number;
  coat?: { weight: number; roughness: number };
  transmission?: number;
  ior?: number;
  scatter?: number;
}

interface Recipe {
  grain: number; color: V3; roughness: number; relief: number;
  metallic?: number; stretch?: V3; accent?: V3; anisotropy?: number;
  coat?: [number, number]; glass?: [number, number, number]; scatter?: number;
  pattern?: "pavement" | "chips" | "veins" | "strata" | "pores" | "patina" |
    "enamel" | "rings" | "leather" | "weave" | "twill" | "flecks" | "fibers";
}

// Scalar field combinators preserve the engine's footprint filtering in both
// renderers. Only the relief graph is sampled six times for the bump gradient.
const times = (a: Scalar, b: Scalar): Scalar => ({ mul: [a, b] });
const plus = (a: Scalar, b: Scalar): Scalar => ({ add: [a, b] });
const blend = (a: Scalar, b: Scalar, t: Scalar): Scalar => ({ mix: [a, b, t] });
const threshold = (a: number, b: number, t: Scalar): Scalar => ({ smoothstep: [a, b, t] });
const unit = (s: Scalar): Scalar => ({ clamp: [s, 0, 1] });
const wave = (phase: Scalar): Scalar => ({ cos: times(2 * Math.PI, phase) });

function finish(r: Recipe) {
  return (o: SurfaceOptions = {}): ProceduralFinish => {
    const { aggregateSize = r.grain, roughness = r.roughness, weathering = .24, seams = 0,
      color = r.color, accent = r.accent, seed = 0 } = o;
    for (const c of [color, accent]) {
      if (c && (c.length !== 3 || !c.every(n => Number.isFinite(n) && n >= 0 && n <= 1)))
        throw new RangeError("material color and accent must contain three linear RGB values from 0 to 1");
    }
    if (![aggregateSize, roughness, weathering, seams, seed].every(Number.isFinite) ||
        aggregateSize <= 0 || seams < 0 || roughness < 0 || roughness > 1 || weathering < 0 || weathering > 1)
      throw new RangeError("expected positive aggregateSize, nonnegative seams and [0,1] roughness/weathering");

    const at = (n: number, stretch: V3 = r.stretch ?? [1, 1, 1]): Vector => {
      const point: Vector = { mul: ["position", stretch.map(v => v / (aggregateSize * n)) as V3] };
      return seed ? { add: [point, [seed * 2.17, seed * 7.31, seed * 11.53]] } : point;
    };
    const grain: Scalar = { noise: at(1) };
    const cloud: Scalar = { fbm: [at(34), 4] };
    const tint = (k: number): V3 => color.map(v => Math.min(1, v * k)) as V3;
    const shade: Scalar = blend(grain, cloud, .56);
    let pigment: Scalar = shade, height: Scalar = grain, stain: Scalar | undefined;
    let metal: Scalar = r.metallic ?? 0;
    let rough: Scalar = blend(Math.max(0, roughness - .07), Math.min(1, roughness + .07), shade);
    switch (r.pattern) {
      case "pavement": {
        // Preserve independent variation when an establishing shot recedes
        // from millimetre aggregate to city blocks.
        const patches = blend({ noise: at(2800) }, { fbm: [at(86000), 4] }, .55);
        pigment = unit(plus(shade, times(1.4, plus(patches, -.5))));
        stain = times(threshold(.68, .86, grain), weathering);
        break;
      }
      case "chips":
        // Mineral inclusions have their own polish, independent of the matrix.
        stain = threshold(.58, .67, grain);
        rough = blend(rough, roughness * .6, stain);
        height = { noise: at(.13) };
        break;
      case "veins": {
        const band = plus({ dot: [at(1), [.9, .22, -.58]] }, times(1.35, { fbm: [at(.52), 5] }));
        stain = times(threshold(.86, .999, wave(band)), blend(.25, .98, { noise: at(.7) }));
        pigment = { fbm: [at(.85), 5] };
        height = { noise: at(.04) };
        break;
      }
      case "strata":
        pigment = blend({ fbm: [at(1), 4] }, cloud, .26);
        stain = threshold(.62, .8, pigment);
        height = threshold(.26, .78, grain);
        break;
      case "pores":
        stain = threshold(.67, .86, grain);
        height = plus(times(.22, grain), times(-1, stain));
        rough = blend(rough, .96, stain);
        break;
      case "patina":
        stain = threshold(.58 - weathering * .39, .72 - weathering * .39, blend(grain, cloud, .68));
        // Exposed oxide is a rough dielectric. Bare copper stays reflective.
        metal = blend(metal, 0, stain);
        rough = blend(rough, .81, stain);
        break;
      case "enamel":
        stain = times(threshold(.73, .93, grain), weathering);
        height = { noise: at(.24) };
        break;
      case "rings": {
        // Slice a warped cylinder running along local X, including end grain.
        const radius: Scalar = { length: [0, plus({ y: at(1) }, 13), plus({ z: at(1) }, 7)] };
        const rings = wave(plus(radius, times(.85, { noise: at(5) })));
        stain = times(threshold(.43, .98, rings), .18 + weathering * .59);
        pigment = { fbm: [at(.59), 3] };
        height = blend(grain, rings, .16);
        break;
      }
      case "leather":
        height = threshold(.08, .39, { abs: plus(grain, -.5) });
        stain = times(plus(1, times(-1, height)), weathering);
        rough = blend(rough, .82, stain);
        break;
      case "weave":
      case "twill": {
        const p = at(1);
        const x: Scalar = { x: p }, z: Scalar = { dot: [p, [0, 1, 1]] };
        // Alternate the raised thread. Diagonal repeats make a twill.
        const carrier = r.pattern === "twill" ? times(.25, plus(x, z)) : times(.5, plus(x, z));
        const above = plus(.5, times(.5, wave(carrier)));
        height = blend(wave(x), wave(z), above);
        pigment = blend(shade, plus(.5, times(.5, height)), .82);
        rough = blend(rough, Math.min(1, roughness + .18), above);
        break;
      }
      case "flecks":
        stain = threshold(.62, .82, { noise: at(6) });
        height = blend(grain, { noise: at(.24) }, .5);
        break;
      case "fibers":
        height = blend(grain, { noise: at(1.3, [1, 1, .14]) }, .38);
        pigment = blend(height, cloud, .37);
        break;
    }

    const line = (a: Scalar) => threshold(.998, 1, wave(times(a, 1 / seams)));
    const joint: Scalar = seams ? { max: [line({ x: "position" }), line({ z: "position" })] } : 0;
    let rgb: Vector = { mix: [tint(1 - weathering), tint(1 + weathering), pigment] };
    if (stain !== undefined) rgb = { mix: [rgb, accent ?? tint(.28), stain] };
    if (seams) {
      rgb = { mix: [rgb, tint(.27), joint] };
      height = plus(height, times(-3, joint));
      rough = blend(rough, .92, joint);
    }
    const channels: Record<string, Expression> = {
      color: rgb, roughness: rough, height: times(aggregateSize * r.relief, height),
    };
    if (r.anisotropy) channels.anisotropy = r.anisotropy;
    if (typeof metal !== "number") channels.metallic = metal;
    if (r.glass) channels.abbe = r.glass[2];
    return {
      metallic: r.metallic ?? 0, roughness, channels, heightStep: Math.min(.0001, aggregateSize * .12),
      ...(r.coat && { coat: { weight: r.coat[0], roughness: r.coat[1] } }),
      ...(r.glass && { transmission: r.glass[0], ior: r.glass[1] }),
      ...(r.scatter && { scatter: r.scatter }),
    };
  };
}

/** Procedural materials for native objects, in metres. Transmission, dispersion
 * and volumetric scattering need path tracing. Surface grain works in both engines. */
export const material = {
  concrete: finish({ color: [.32,.31,.29], grain: .003, roughness: .86, relief: .09, pattern: "pavement" }),
  asphalt: finish({ color: [.068,.072,.08], grain: .007, roughness: .91, relief: .16, pattern: "pavement", accent: [.23,.22,.21] }),
  brushedSteel: finish({ color: [.58,.61,.64], grain: .0004, roughness: .32, relief: .025, metallic: .98, stretch: [.025,1,1], anisotropy: .7 }),
  paintedMetal: finish({ color: [.06,.21,.32], grain: .001, roughness: .34, relief: .013, metallic: .15, pattern: "enamel", coat: [.29,.19] }),
  rubber: finish({ color: [.024,.026,.028], grain: .0007, roughness: .79, relief: .045, pattern: "pores" }),
  ceramic: finish({ color: [.81,.76,.65], grain: .001, roughness: .21, relief: .009, pattern: "enamel", accent: [.24,.13,.074], coat: [.35,.21] }),
  wood: finish({ color: [.38,.16,.055], grain: .003, roughness: .54, relief: .04, stretch: [.04,1,1], pattern: "rings" }),
  fabric: finish({ color: [.14,.22,.29], grain: .0012, roughness: .89, relief: .08, pattern: "weave" }),
  brushedBrass: finish({ color: [.83,.55,.19], grain: .00058, roughness: .29, relief: .021, metallic: .97, stretch: [.018,1,1], anisotropy: .64 }),
  gold: finish({ color: [.98,.73,.29], grain: .00023, roughness: .14, relief: .009, metallic: 1, stretch: [.21,1,1], anisotropy: .19 }),
  anodizedAluminum: finish({ color: [.23,.28,.32], grain: .00021, roughness: .39, relief: .042, metallic: .78, coat: [.22,.3] }),
  castIron: finish({ color: [.096,.1,.11], grain: .0017, roughness: .65, relief: .19, pattern: "pores", metallic: .76 }),
  patinatedCopper: finish({ color: [.85,.38,.22], grain: .004, roughness: .34, relief: .06, pattern: "patina", accent: [.04,.33,.23], metallic: .96 }),
  carbonFiber: finish({ color: [.046,.056,.069], grain: .0024, roughness: .25, relief: .018, pattern: "twill", anisotropy: .64, coat: [.73,.1] }),
  enamel: finish({ color: [.65,.07,.034], grain: .0009, roughness: .18, relief: .003, pattern: "enamel", coat: [.86,.08] }),
  marble: finish({ color: [.8,.78,.75], grain: .065, roughness: .28, relief: .00014, pattern: "veins", accent: [.09,.13,.17] }),
  granite: finish({ color: [.15,.13,.13], grain: .003, roughness: .43, relief: .004, pattern: "chips", accent: [.62,.5,.48] }),
  terrazzo: finish({ color: [.71,.57,.39], grain: .011, roughness: .32, relief: .0014, pattern: "chips", accent: [.08,.19,.21], coat: [.2,.27] }),
  slate: finish({ color: [.11,.13,.16], grain: .0028, roughness: .7, relief: .06, stretch: [.09,.7,1], pattern: "strata" }),
  cork: finish({ color: [.47,.25,.13], grain: .0017, roughness: .87, relief: .14, pattern: "flecks" }),
  paper: finish({ color: [.83,.8,.7], grain: .00037, roughness: .82, relief: .041, stretch: [.16,1,1], pattern: "fibers" }),
  leather: finish({ color: [.21,.057,.027], grain: .0017, roughness: .51, relief: .064, pattern: "leather", coat: [.24,.42] }),
  wax: finish({ color: [.86,.63,.32], grain: .004, roughness: .51, relief: .024, scatter: .008 }),
  porcelain: finish({ color: [.88,.91,.94], grain: .001, roughness: .16, relief: .005, coat: [.62,.12] }),
  frostedGlass: finish({ color: [.91,.97,1], grain: .00032, roughness: .43, relief: .048, glass: [.96,1.52,58] }),
  sapphireGlass: finish({ color: [.975,.991,1], grain: .0002, roughness: .026, relief: .0008, glass: [1,1.76,72] }),
  amberGlass: finish({ color: [.99,.61,.27], grain: .0008, roughness: .096, relief: .004, glass: [.96,1.52,55] }),
  acrylic: finish({ color: [.89,.98,.96], grain: .0003, roughness: .071, relief: .006, glass: [.98,1.49,57] }),
};
