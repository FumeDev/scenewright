/**
 * Fixed-topology sampled surfaces. Their persistent GPU buffers contain
 * topology, UVs, one point index per vertex and the xyz samples once each.
 * A stateless pass evaluates the requested time, including random seeks,
 * and computes area-weighted normals using each render vertex's one-ring.
 */
import { buffer, compute, derive, type Kernel } from "scenewright";
import { simulated, type Mesh, type Object3D, type ObjectOptions } from "scenewright/stage";

type V3 = [number, number, number];
export interface Deformation {
  positions: string;
  map: string;
  vertices: number;
  frames: number;
  points: number;
  rate: number;
  bounds: [V3, V3];
  refine?: { vertices: number; total: number; starts: string; weights: string };
}

// Smooth the sampled physical surface with the precompiled Loop stencils.
// Uploading these once keeps track size independent of subdivision depth.
const REFINE = `
struct Weight { index: u32, amount: f32 }
struct Params { frameRate: f32, lastFrame: f32, pointCount: f32 }
var<storage, read> samples_xyz: array<f32>;
var<storage, read> offsets: array<u32>;
var<storage, read> weights: array<Weight>;
var<storage, read_write> refined_xyz: array<f32>;

fn point_at(index: u32, frame: u32, count: u32) -> vec3f {
    let k = (frame * count + index) * 3u;
    return vec3f(samples_xyz[k], samples_xyz[k+1u], samples_xyz[k+2u]);
}
fn step(i: u32, t: f32, p: Params) {
    let f = clamp(t * p.frameRate, 0.0, p.lastFrame);
    let count = u32(p.pointCount);
    var pos = vec3f(0.0);
    for (var k = offsets[i]; k < offsets[i+1u]; k++) {
        let w = weights[k];
        let a = point_at(w.index, u32(f), count);
        let b = point_at(w.index, min(u32(f)+1u, u32(p.lastFrame)), count);
        pos += mix(a, b, fract(f)) * w.amount;
    }
    refined_xyz[i*3u] = pos.x;
    refined_xyz[i*3u+1u] = pos.y;
    refined_xyz[i*3u+2u] = pos.z;
}`;

const SURFACE = `
struct Vertex { pos_u: vec4f, normal_v: vec4f }
struct Params { frameRate: f32, lastFrame: f32, pointCount: f32, row0: vec4f, row1: vec4f, row2: vec4f }
var<storage, read> samples_xyz: array<f32>;
var<storage, read> point_ids: array<u32>;
var<storage, read> starts: array<u32>;
var<storage, read> neighbors: array<u32>;
var<storage, read> rest: array<Vertex>;
var<storage, read_write> deformed: array<Vertex>;

fn point_at(vertex_index: u32, frame: u32, count: u32) -> vec3f {
    let k = (frame * count + point_ids[vertex_index]) * 3u;
    return vec3f(samples_xyz[k], samples_xyz[k+1u], samples_xyz[k+2u]);
}

fn transformed(vi: u32, time: f32, p: Params) -> vec3f {
    let f = clamp(time * p.frameRate, 0.0, p.lastFrame);
    let count = u32(p.pointCount);
    let a = point_at(vi, u32(f), count);
    let b = point_at(vi, min(u32(f)+1u, u32(p.lastFrame)), count);
    let q = vec4f(mix(a, b, fract(f)), 1.0);
    return vec3f(dot(p.row0, q), dot(p.row1, q), dot(p.row2, q));
}

fn step(i: u32, t: f32, p: Params) {
    let origin = transformed(i, t, p);
    var n = vec3f(0.0);
    for (var k = starts[i]; k < starts[i+1u]; k += 2u) {
        let a = transformed(neighbors[k], t, p);
        let b = transformed(neighbors[k+1u], t, p);
        n += cross(a-origin, b-origin);
    }
    let square = dot(n,n);
    let normal = select(rest[i].normal_v.xyz, n * inverseSqrt(max(square, 1e-30)), square > 1e-24);
    deformed[i] = Vertex(vec4f(origin, rest[i].pos_u.w), vec4f(normal, rest[i].normal_v.w));
}`;

/** Transform the whole animation envelope, including corners not on the diagonal. */
function transformedBounds(bounds: [V3, V3], m: number[]): [V3, V3] {
  const lo: V3 = [m[3], m[7], m[11]], hi: V3 = [...lo];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const a = m[4*i+j]*bounds[0][j], b = m[4*i+j]*bounds[1][j];
      lo[i] += Math.min(a,b);
      hi[i] += Math.max(a,b);
    }
  }
  return [lo, hi];
}

export function deformed(mesh: Mesh, d: Deformation, options: ObjectOptions, position: V3, matrix?: number[]): Object3D {
  const count = mesh.vertices.length / 8;
  if (count !== (d.refine?.vertices ?? d.vertices) || !count || !mesh.indices.length) {
    throw new Error("deform: vertex map and rendered mesh have different topology");
  }
  const transform = matrix ?? [1,0,0,0, 0,1,0,0, 0,0,1,0];
  const starts = new Array<number>(count+1).fill(0);
  for (const i of mesh.indices) starts[i+1] += 2;
  for (let i = 1; i <= count; i++) starts[i] += starts[i-1];
  const cursor = starts.slice();
  const neighbors = new Array<number>(starts[count]);
  for (let k = 0; k < mesh.indices.length; k += 3) {
    for (let j = 0; j < 3; j++) {
      const i = mesh.indices[k+j];
      neighbors[cursor[i]++] = mesh.indices[k+(j+1)%3];
      neighbors[cursor[i]++] = mesh.indices[k+(j+2)%3];
    }
  }
  const output = buffer(count);
  const samples = buffer(3 * d.points * d.frames, { bytes: d.positions });
  const refined = d.refine && buffer(3 * count);
  const params = { frameRate: d.rate, lastFrame: d.frames - 1, pointCount: d.points };
  const surface = refined ? SURFACE
    .replace("var<storage, read> point_ids: array<u32>;", "")
    .replace("point_ids[vertex_index]", "vertex_index") : SURFACE;
  const bind = {
    deformed: output,
    samples_xyz: refined ?? samples,
    ...(refined ? {} : { point_ids: buffer(count, { bytes: d.map }) }),
    rest: buffer(count, { data: mesh.vertices }),
    starts: buffer(starts.length, { data: starts }),
    neighbors: buffer(neighbors.length, { data: neighbors }),
  };
  derive(() => {
    if (d.refine && refined) {
      compute({ code: REFINE } as Kernel, {
        count, params,
        bind: {
          samples_xyz: samples, refined_xyz: refined,
          offsets: buffer(count + 1, { bytes: d.refine.starts }),
          weights: buffer(d.refine.total, { bytes: d.refine.weights }),
        },
      });
    }
    compute({ code: surface } as Kernel, {
      count, bind,
      params: { ...(refined ? { frameRate: 0, lastFrame: 0, pointCount: count } : params),
        row0: transform.slice(0,4), row1: transform.slice(4,8), row2: transform.slice(8,12) },
    });
  }, { shutter: true });
  const bounds = transformedBounds(d.bounds, transform);
  return { ...simulated(output, mesh, { ...options, bounds }), position };
}
