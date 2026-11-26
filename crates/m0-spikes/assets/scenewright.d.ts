// Type surface of the milestone-0 authoring API. Scripts are checked against this before they run.
declare module "scenewright" {
  export type Ease = "linear" | "outCubic" | "inOutCubic";
  export type Value = number | number[];
  export type Keyframes = { keys: [number, Value, Ease][] };
  /** A parameter over time: a constant, or keyframes. */
  export type Signal = Value | Keyframes;

  export type Layer = { type: "kernel" | "text" };

  /** Keyframes: key([time, value], [time, value, ease], …). Times are seconds. */
  export function key(...keys: [time: number, value: Value, ease?: Ease][]): Keyframes;

  /** A user-written WGSL image kernel. `params` are bound to the kernel's `Params` struct by name. */
  export function kernel(src: string, params?: Record<string, Signal>): Layer;

  export interface TextStyle {
    /** Font size in px. */
    size?: number;
    /** Font weight 100–900. */
    weight?: number;
  }
  export interface TextOptions extends TextStyle {
    /** Top-left position in px. */
    at?: [x: number, y: number];
    color?: [r: number, g: number, b: number, a: number];
    opacity?: Signal;
    /** Vertical offset in px from `at`. */
    y?: Signal;
  }
  export function text(str: string, options?: TextOptions): Layer;

  /** Measure text with the engine's real shaper. Available while the script runs. */
  export function measure(str: string, style?: TextStyle): { width: number; height: number };

  export function video(
    options: { size: [width: number, height: number]; fps: number; duration: number },
    layers: Layer[],
  ): unknown;
}
