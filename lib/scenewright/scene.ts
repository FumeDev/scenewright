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
export interface Part {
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
  | { op: "world" | "render" | "remove" | "copy" | "move" | "bake" | "fill" | "settle"; [key: string]: unknown };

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
