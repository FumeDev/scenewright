/**
 * Scenewright neural nodes: small networks evaluated inside kernels, and pictures made by
 * outside models kept reproducible.
 *
 * A network here is plain data — layer sizes and a file of weights — turned into a WGSL function
 * that any kernel can call. Nothing about it is built into the engine: the weights are an
 * ordinary buffer, the function an ordinary loop. That covers what fits in a shader: learned
 * textures and fields (a network that maps a position to a color, a density, a distance) and
 * learned per-pixel filters (a network that maps a pixel's neighborhood to a new pixel).
 *
 * Large generative models do not run here. generate() asks an outside program for a picture,
 * clip or sound and keeps the answer on disk under a hash of the request, so a film that uses
 * one renders the same tomorrow, offline.
 */
import { buffer, dataFile, image, picture, readText, uid, type Buf, type Kernel, type Signal, type Tex } from "scenewright";

declare const __sw: { generate(provider: string, request: string, from: string): string };

export type Activation = "linear" | "relu" | "leaky" | "tanh" | "sigmoid" | "sin" | "silu";

/** A multi-layer perceptron, as written in a network's .json file. */
export interface NetworkSpec {
  /** How many numbers go in. */
  inputs: number;
  /**
   * Fourier features: each input x also enters as sin(2ᵏπx) and cos(2ᵏπx) for k = 0 … frequencies−1.
   * Lets a small network draw fine detail. `identity: false` leaves the plain x out.
   */
  encoding?: { frequencies: number; identity?: boolean };
  /** Fully connected layers in order. The last layer's `units` is how many numbers come out. */
  layers: { units: number; activation: Activation }[];
  /**
   * File of little-endian f32 weights, relative to the .json: for each layer, its weight matrix
   * row by row (`units` rows of one number per input), then its `units` biases.
   */
  weights?: string;
}

/** A network ready to be called from kernels. */
export interface Network {
  /** The WGSL function's name: `name(x)` for up to 4 inputs and outputs, `name_run(array)` always. */
  readonly name: string;
  readonly inputs: number;
  readonly outputs: number;
  /** Paste into a kernel (before your own code): declares the weights and the functions. */
  readonly wgsl: string;
  /** Spread into the kernel's `bind`. */
  readonly bind: Record<string, Buf>;
  /** How many weights the layers need. */
  readonly size: number;
}

const ACTIVATIONS: Record<Activation, string> = {
  // `s` is a vec4f: four units at a time.
  linear: "s", relu: "max(s, vec4f(0.0))", leaky: "max(s, 0.01 * s)", tanh: "tanh(s)", sigmoid: "1.0 / (1.0 + exp(-s))", sin: "sin(s)",
  silu: "s / (1.0 + exp(-s))",
};

const vecType = (n: number) => (n === 1 ? "f32" : `vec${n}f`);

/** Build a network from a spec and a weights buffer (see loadNetwork() for the usual way). */
export function network(spec: NetworkSpec, weights: Buf, options: { name?: string } = {}): Network {
  const name = options.name ?? uid("net");
  if (!/^[A-Za-z_]\w*$/.test(name)) throw new Error(`network(): "${name}" cannot be a WGSL function name; use letters, digits and _`);
  if (!(spec.inputs >= 1) || !Array.isArray(spec.layers) || spec.layers.length === 0) throw new Error("network(): the spec needs `inputs` and at least one layer");
  const freq = spec.encoding?.frequencies ?? 0, identity = spec.encoding ? spec.encoding.identity !== false : true;
  const encoded = spec.inputs * ((identity ? 1 : 0) + 2 * freq);
  const widths = [encoded, ...spec.layers.map((l) => l.units)];
  const widest = Math.max(...widths);
  const outputs = widths[widths.length - 1];
  let size = 0;
  for (let k = 0; k < spec.layers.length; k++) size += widths[k] * widths[k + 1] + widths[k + 1];
  if (weights.count !== size) {
    throw new Error(`network(): the layers need ${size} weights (${widths.join(" → ")}), but the weights hold ${weights.count}`);
  }

  // The layers work four numbers at a time: activations are held as vec4s (padded with zeros),
  // and each pass of the inner loop does a 4×4 block of the weight matrix.
  const w = `${name}_weights`;
  const quads = (n: number) => Math.ceil(n / 4);
  const mask = (n: number) => `vec4f(${[0, 1, 2, 3].map((c) => (n % 4 === 0 || c < n % 4 ? "1.0" : "0.0")).join(", ")})`;
  const widestQuads = quads(widest);
  let code = `var<storage, read> ${w}: array<f32>;\n`;
  code += `/// The network "${name}": ${spec.inputs} numbers in, ${outputs} out (layers ${widths.join(" → ")}).\n`;
  code += `fn ${name}_run(x: array<f32, ${spec.inputs}>) -> array<f32, ${outputs}> {\n`;
  code += `    var e: array<f32, ${quads(encoded) * 4}>;\n    var a: array<vec4f, ${widestQuads}>;\n    var b: array<vec4f, ${widestQuads}>;\n`;
  // Encoding: for each input, itself, then sines and cosines of rising frequency.
  const per = (identity ? 1 : 0) + 2 * freq;
  code += `    for (var j = 0u; j < ${spec.inputs}u; j++) {\n`;
  if (identity) code += `        e[j * ${per}u] = x[j];\n`;
  if (freq > 0) {
    code += `        var f = 3.14159265;\n        for (var k = 0u; k < ${freq}u; k++) {\n`;
    code += `            e[j * ${per}u + ${identity ? 1 : 0}u + 2u * k] = sin(f * x[j]);\n            e[j * ${per}u + ${identity ? 2 : 1}u + 2u * k] = cos(f * x[j]);\n            f *= 2.0;\n        }\n`;
  }
  code += `    }\n    for (var q = 0u; q < ${quads(encoded)}u; q++) { a[q] = vec4f(e[4u * q], e[4u * q + 1u], e[4u * q + 2u], e[4u * q + 3u]); }\n`;
  let at = 0;
  const load = (k: string) => `vec4f(${w}[${k}], ${w}[${k} + 1u], ${w}[${k} + 2u], ${w}[${k} + 3u])`;
  spec.layers.forEach((layer, k) => {
    const act = ACTIVATIONS[layer.activation];
    if (!act) throw new Error(`network(): unknown activation "${layer.activation}". Activations: ${Object.keys(ACTIVATIONS).join(", ")}`);
    const [src, dst] = k % 2 === 0 ? ["a", "b"] : ["b", "a"];
    const nin = widths[k], nout = widths[k + 1];
    code += `    for (var q = 0u; q < ${quads(nout)}u; q++) {\n`;
    code += `        var r0 = vec4f(0.0); var r1 = vec4f(0.0); var r2 = vec4f(0.0); var r3 = vec4f(0.0);\n`;
    code += `        let row = ${at}u + q * ${4 * nin}u;\n`;
    code += `        for (var i = 0u; i < ${quads(nin)}u; i++) {\n            let v = ${src}[i];\n            let k = row + 4u * i;\n`;
    code += `            r0 += ${load("k")} * v;\n            r1 += ${load(`k + ${nin}u`)} * v;\n            r2 += ${load(`k + ${2 * nin}u`)} * v;\n            r3 += ${load(`k + ${3 * nin}u`)} * v;\n        }\n`;
    code += `        let one = vec4f(1.0);\n`;
    code += `        let s = vec4f(dot(r0, one), dot(r1, one), dot(r2, one), dot(r3, one)) + ${load(`${at + nin * nout}u + 4u * q`)};\n`;
    code += `        ${dst}[q] = ${act};\n    }\n`;
    // Rows past the layer's last output read whatever follows in the buffer: discard them.
    if (nout % 4 !== 0) code += `    ${dst}[${quads(nout) - 1}u] *= ${mask(nout)};\n`;
    at += nin * nout + nout;
  });
  const last = spec.layers.length % 2 === 1 ? "b" : "a";
  code += `    var out: array<f32, ${outputs}>;\n    for (var o = 0u; o < ${outputs}u; o++) { out[o] = ${last}[o / 4u][o % 4u]; }\n    return out;\n}\n`;
  if (spec.inputs <= 4 && outputs <= 4) {
    const comps = ["x", "y", "z", "w"];
    const args = spec.inputs === 1 ? "x" : comps.slice(0, spec.inputs).map((c) => `x.${c}`).join(", ");
    const outs = outputs === 1 ? "r[0]" : `${vecType(outputs)}(${Array.from({ length: outputs }, (_, i) => `r[${i}]`).join(", ")})`;
    code += `fn ${name}(x: ${vecType(spec.inputs)}) -> ${vecType(outputs)} {\n    let r = ${name}_run(array<f32, ${spec.inputs}>(${args}));\n    return ${outs};\n}\n`;
  }
  return { name, inputs: spec.inputs, outputs, wgsl: code, bind: { [w]: weights }, size };
}

/**
 * Load a network: a .json file (see NetworkSpec) that names its weights file. Paths are relative
 * to the calling script.
 *
 *   const face = loadNetwork("./face.json");
 *   const k = wgsl`${face.wgsl}
 *   fn image(uv: vec2f) -> vec4f { return vec4f(${face.name}(uv), 1.0); }`;
 *   image(k, { bind: { ...face.bind } });
 */
export function loadNetwork(src: string, options: { name?: string; id?: string } = {}): Network {
  const spec = JSON.parse(readText(src)) as NetworkSpec;
  if (!spec.weights) throw new Error(`loadNetwork("${src}"): the file has no "weights" entry naming its weights file`);
  const folder = src.includes("/") ? src.slice(0, src.lastIndexOf("/") + 1) : "./";
  const file = dataFile(folder + spec.weights, "f32");
  const name = options.name ?? uid("net");
  return network(spec, buffer(file.count, { id: options.id ?? `${name}.weights`, file }), { name });
}

/**
 * A picture computed by a network: every pixel asks it for a color. The network takes 2 inputs
 * (the pixel's position, 0–1 across and down) or 3 (position and `time`), and gives 1 (grey),
 * 3 (RGB) or 4 (RGBA, premultiplied) outputs. Colors are taken as display colors (sRGB) unless
 * `linear: true`.
 */
export function neuralImage(net: Network, options: { id?: string; size?: [number, number]; scale?: number; time?: Signal; linear?: boolean } = {}): Tex {
  if (net.inputs !== 2 && net.inputs !== 3) throw new Error(`neuralImage(): the network takes ${net.inputs} inputs; a picture needs 2 (x, y) or 3 (x, y, time)`);
  if (![1, 3, 4].includes(net.outputs)) throw new Error(`neuralImage(): the network gives ${net.outputs} outputs; a picture needs 1, 3 or 4`);
  const input = net.inputs === 2 ? "uv" : "vec3f(uv, p.time)";
  const value = net.outputs === 1 ? `vec4f(vec3f(${net.name}(${input})), 1.0)` : net.outputs === 3 ? `vec4f(${net.name}(${input}), 1.0)` : `${net.name}(${input})`;
  const kernel = `${net.wgsl}
struct Params { time: f32, linear: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    var c = ${value};
    if (p.linear < 0.5) { c = vec4f(srgb_to_linear(clamp(c.rgb, vec3f(0.0), vec3f(1.0))), c.a); }
    return c;
}`;
  return image(kernel, { id: options.id, size: options.size, scale: options.scale, bind: { ...net.bind }, params: { time: options.time ?? 0, linear: options.linear ? 1 : 0 } });
}

/**
 * A learned filter: for every pixel, the network reads the pixel's neighborhood in one or more
 * pictures and returns the new pixel. Its inputs are, for each source in order, the RGB of the
 * (2·radius+1)² pixels around it, row by row: 3 · sources · (2·radius+1)² numbers. Its 3 outputs
 * are the new RGB — or, with `residual`, what to add to the first source's center pixel.
 * Alpha is kept from the first source.
 */
export function neuralFilter(net: Network, sources: Tex | Tex[], options: { id?: string; radius?: number; residual?: boolean } = {}): Tex {
  const list = Array.isArray(sources) ? sources : [sources];
  const radius = options.radius ?? 1;
  const side = 2 * radius + 1;
  const need = 3 * list.length * side * side;
  if (net.inputs !== need) throw new Error(`neuralFilter(): ${list.length} source(s) with radius ${radius} feed ${need} numbers, but the network takes ${net.inputs}`);
  if (net.outputs !== 3) throw new Error(`neuralFilter(): the network must give 3 outputs (RGB), it gives ${net.outputs}`);
  const names = list.map((_, n) => `src${n}`);
  const kernel = `${net.wgsl}
${names.map((n) => `var ${n}: texture_2d<f32>;`).join("\n")}
fn image(uv: vec2f) -> vec4f {
    let size = vec2i(textureDimensions(src0));
    let at = vec2i(uv * vec2f(size));
    var x: array<f32, ${need}>;
    var n = 0u;
${names.map((name) => `    for (var dy = -${radius}; dy <= ${radius}; dy++) { for (var dx = -${radius}; dx <= ${radius}; dx++) {
        let c = textureLoad(${name}, clamp(at + vec2i(dx, dy), vec2i(0), size - 1), 0).rgb;
        x[n] = c.r; x[n + 1u] = c.g; x[n + 2u] = c.b;
        n += 3u;
    } }`).join("\n")}
    let r = ${net.name}_run(x);
    let center = textureLoad(src0, at, 0);
    let rgb = vec3f(r[0], r[1], r[2])${options.residual ? " + center.rgb" : ""};
    return vec4f(max(rgb, vec3f(0.0)), center.a);
}`;
  return image(kernel, { id: options.id, size: list[0].size, bind: { ...net.bind, ...Object.fromEntries(names.map((n, k) => [n, list[k]])) } });
}

/**
 * Ask an outside program — a generative model, a service, any tool — for a file, and keep the
 * answer. The file is stored in the project's `.scenewright/generated/` folder under a hash of
 * `provider` and `request`: the same request never runs twice, and a film that uses it renders
 * the same tomorrow without the program. Returns the file's path, for picture(), clip() or audio().
 *
 * Providers are declared in `scenewright.json` beside (or above) the script:
 *
 *   { "providers": { "paint": { "command": ["python3", "tools/paint.py"], "extension": "png" } } }
 *
 * The command is run with two extra arguments — a JSON file holding `request`, and the path it
 * must write. With SW_OFFLINE=1 nothing is run: a request that is not stored is an error.
 */
export function generate(provider: string, request: Record<string, unknown>): string {
  return __sw.generate(provider, JSON.stringify(request), siteFile());
}

/** A picture from generate(): `generatedPicture("paint", { prompt: "a red door", seed: 4 })`. */
export function generatedPicture(provider: string, request: Record<string, unknown>, options: { id?: string } = {}): Tex {
  return picture(generate(provider, request), options);
}

/** The script file that called into this library (paths and project settings are relative to it). */
function siteFile(): string {
  for (const l of (new Error().stack ?? "").split("\n")) {
    const m = l.match(/^\s*at (?:.*? \()?([^\s()]+):\d+:\d+\)?\s*$/);
    if (m && m[1] !== "scenewright" && !m[1].startsWith("scenewright/")) return m[1];
  }
  return "";
}

export type { Kernel };
