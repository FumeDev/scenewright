# The Scenewright scene language

An author can describe a shape once, instantiate it in several places, use a function of space to change its geometry and light response, and drive poses with a function of time. Keep project-specific shapes, materials, atmospheres and lighting in the scene or its operation files. The engine supplies model construction, mathematics, spatial queries, light transport and optics.

This is an experimental extension of scene format 1. Existing documents still load. Use the new binary for files containing the new fields. Keep operation files in version control. The compiled library lives inside `sw`, so rebuild the executable after changing the engine's TypeScript.

## Run a study

From this checkout, use the local executable.

```sh
export PATH="$PWD/target/release:$PATH"
sw new out/demo.scene.json
sw do out/demo.scene.json -f examples/scenes/fields.ops.json
sw check out/demo.scene.json
sw view out/demo.scene.json --looks front,right,top,persp --clay --size 960x540 -o out/looks.png
sw view out/demo.scene.json --pathtrace --size 960x540 -o out/traced.png
sw explain out/demo.scene.json --pixel 280,220
```

Use a fresh document for each example. Render path-traced jobs one at a time on this Mac.

| Operation file | What to change |
|---|---|
| [fields.ops.json](examples/scenes/fields.ops.json) | Change `grain` to affect both finishes, the relief and the distribution of the small objects. The two forms share a definition and mesh. |
| [array.ops.ts](examples/scenes/array.ops.ts) | Change one typed height parameter, or change the shared unit to update all eleven assemblies. |
| [motion.ops.ts](examples/scenes/motion.ops.ts) | A shared phase drives thirteen rotating groups and the finish of their upper weights. Render with `sw render FILE --pathtrace --fast --size 960x540 --samples 32 -o out/wave.mp4`. |
| [radiance.ops.json](examples/scenes/radiance.ops.json) | Edit the directional field, emitter, material mix or dielectric layer. |
| [optics.ops.json](examples/scenes/optics.ops.json) | Change the sensor, focal length, target paths, damping, aperture and shutter. |
| [editmesh.ops.json](examples/scenes/editmesh.ops.json) | Build an enclosure with [named, inspectable topology edits](EDITMESH.md). |
| [topology.ops.json](examples/scenes/topology.ops.json) | Model a vessel with a control cage and a ribbon with rational patches. |
| [spatial.ops.json](examples/scenes/spatial.ops.json) | Sculpt a field around a curve, conform a surface and place tiles by arc length. |
| [glasshouse.ops.ts](examples/scenes/glasshouse.ops.ts) | Turn and fill two hollow vessels and light them with a directional function. |
| [rig.ops.json](examples/scenes/rig.ops.json) | Track an articulated arm with two cameras and [verify and fit](DIRECTING.md) the framing. |
| [character.ops.ts](examples/scenes/character.ops.ts) | Compare linear skinning and dual quaternions on the same movement. |
| [walk.ops.ts](examples/scenes/walk.ops.ts) | Retain foot contact on an articulated biped as it walks. |
| [joints.ops.json](examples/scenes/joints.ops.json) | Drive a mechanical assembly with a hinge motor. |
| [drape.ops.json](examples/scenes/drape.ops.json) | Drop a woven sheet onto a curved form. |

## One authoring model

`sw do FILE -f ops.json` accepts an array of operations. A `.ts` file default-exports that same array. It runs once when applying the batch. The saved scene and undo history are data. They can be inspected, rendered and modified without the authoring module. Edits to the original TypeScript require running the changed operations again. Replaying a complete build with `add` requires a fresh scene.

```ts
import { add, cm, define, field, program, ref } from "scenewright/scene";

export default program(
  field("mask", { noise: { mul: ["position", 90] } }),
  { op: "material", name: "finish", channels: {
      roughness: { mix: [0.16, 0.58, ref("mask")] }
  } },
  define("part", {
    params: { size: "length" },
    objects: {
      core: { shape: { kind: "sphere", radius: "$size" }, material: "finish" }
    }
  }),
  add("a", { definition: "part", params: { size: cm(8) } }),
);
```

Run `sw check examples/scenes/motion.ops.ts` to type-check and compile a complete build against an empty document. For incremental edits use `sw do FILE --dry-run -f edit.ops.ts`. Run `sw check FILE` on the resulting scene for GPU and motion checks.

The [authoring helpers](lib/scenewright/scene.ts) type expressions, parameter declarations and the outer operation shapes. The Rust compiler checks concrete geometry, domains, material graphs, named dependencies and expanded references. A malformed batch leaves the previous scene intact. `--dry-run` previews the result.

### Definitions

A `define` operation accepts `name`, optional `params`, a root `shape` and/or an `objects` map of relative paths. Repeating `define` with the same name replaces the definition. Each use has its own transform, material bindings and parameter values. When a definition has only child objects, assign materials on those parts. A copy retains the shared definition. Edit the root instance parameters or the original definition to change generated objects. Inspect them by their resolved paths such as `a/core`.

- Parameter types are `length`, `angle`, `time`, `number`, `integer`, `vec3`, `color`, `material`, `bool` and `string`. Declare a default with `{"type":"length","default":{"mm":5}}`.
- Bare quantities use meters, degrees and seconds. Parameter arguments also accept `{"m":1}`, `{"cm":20}`, `{"mm":3}`, `{"rad":1}`, `{"deg":90}`, `{"ms":40}` and `{"s":2}`. Dimensions are checked at the boundary. Arithmetic after substitution uses normalized numbers.
- `"$name"` substitutes the corresponding value. `"$path"` gives the instance root. `"$path/core"` references a sibling part in this instance. Use `{"calc":{"mul":[0.5,"$size"]}}` to compute a constant after substitution.
- Parameters and literal dependency cycles are checked when defining. Concrete shapes and references are checked on expansion. There is a 32-level limit and a budget of 100,000 generated children. Use `{"op":"remove","definition":"part"}` after removing its users.

## Scalar and vector fields

```json
[
  {"op":"field","name":"n","expr":{"fbm":[{"mul":["position",120]},4]}},
  {"op":"material","name":"skin","channels":{
    "color":{"mix":[[0.06,0.08,0.09],[0.28,0.38,0.46],{"field":"n"}]},
    "roughness":{"add":[0.22,{"mul":[0.3,{"field":"n"}]}]}
  }}
]
```

A field is a number, a three-component vector, an input, a named reference or an object with one operator. Use a direct value for unary operations and an array for multiple arguments. Scalar values broadcast in component-wise arithmetic. RGB in fields is linear. Hex colors on ordinary materials are sRGB.

| Domain | Available inputs |
|---|---|
| Surface | `position` in object meters, `world`, `normal`, `uv` with a zero third component, `view` and `time` in seconds |
| Geometry and scatter | Local `position`, `normal` and `uv`. Isosurfaces have zero normals and UVs during construction. |
| Environment | `position` and `world` give the same outward unit direction. `time` is available. |
| Volume | `position` and `world` give world meters. `time` is available. |
| Motion | `time`, constants and other fields with those dependencies |

`add sub mul div min max pow` take two operands. `sin cos abs floor fract sqrt` take one. Trigonometric functions use radians. `mix clamp smoothstep` take three arguments. Vector operations are `x y z length normalize dot cross distance`. `noise` expects a vector. `fbm` takes a vector and 1–12 octaves. A vector can contain three scalar expressions.

The compiler checks types and cycles, folds constants and shares repeated subexpressions within each program. The limits are 1,024 instructions and nesting depth 64. CPU evaluation and WGSL generation use the same instruction stream. CPU and GPU floating-point noise may differ slightly. Avoid singular expressions such as division by a field that reaches zero.

Vector material channels are `color`, `normal` and `emissive`. Scalar channels are `height`, `metallic`, `roughness`, `transmission`, `ior`, `opacity`, `coat`, `coatIor` and `coatRoughness`. A custom WGSL `shader` owns the full surface hook. Choose either that hook or channel expressions on a material.

### Fine surface relief

```json
{"op":"material","name":"detail","heightStep":0.0001,
 "channels":{"height":{"mul":[0.00007,{"noise":{"mul":["position",1200]}}]}}}
```

`channels.height` is a scalar function of local position and time in meters. The example has up to 70 micrometers of relief. Both renderers sample the function in six directions, compute a central difference, rotate the gradient with the object and perturb the shading normal. Shadows, silhouettes and placement use the original mesh. For larger features use a geometry `displace` modifier.

`heightStep` is the half-spacing in local meters, default 0.0001. Keep it smaller than the features you want to resolve. The field has a 128-instruction limit per sample. Use one of `normal` and `height` per material. UV, world, view and normal inputs are unavailable in this channel. Use uniform transforms for physically consistent slopes. The fixed sample step can produce shimmer from very fine detail in distant shots.

## Time

```json
[
  {"op":"render","duration":2,"fps":24,"motionSubsteps":6},
  {"op":"field","name":"angle","expr":{"mul":[360,"time"]}},
  {"op":"add","path":"pivot","drivers":{"rotation":[0,{"field":"angle"},0]}},
  {"op":"add","path":"pivot/arm","position":[0.1,0.1,0],"shape":{"kind":"box","size":[0.2,0.02,0.02],"radius":0.002}}
]
```

`drivers` accepts vector `position` and `rotation`, positive scalar or vector `scale` and scalar `visible` in [0,1]. Assign each channel once. Remove ordinary keys or `place` where they conflict. Set `"drivers":null` to clear the expressions and return to ordinary transforms. The compiler samples these expressions at the document frame rate times `motionSubsteps`, default four, with a 16-million-component limit. The renderer interpolates the native signal at shutter times. Fine motion needs a high enough sampling rate. Drivers require positive duration. An embedding film outside the sampled interval holds the endpoint values.

## Geometry, light and cameras

- [Geometry programs](GEOMETRY.md) cover sweeps, lofts, isosurfaces, selections, subdivision, extrusion, displacement, smoothing, bevels, projected detail, surface queries and GLB export.
- [Light and materials](LIGHTING.md) cover light from a radiance function or HDR image, emissive surfaces, material graphs, a dielectric coat and a density field.
- [Camera and shutter](CAMERA.md) covers multi-object tracking, focus, damping, sensor dimensions, exposure, projection, rolling capture and optical effects.

### Repetition at scale

For a large population put `instances` on one object with a shape. Choose explicit rows like `[{"pos":[0,0,0],"yaw":30,"scale":1.2,"tint":[0.6,1,1]}]` or a seeded distribution.

```json
{"op":"add","path":"points","shape":{"kind":"sphere","radius":0.005},
 "instances":{"surface":{"kind":"plane","size":[2,1]},"count":6000,"seed":42,
   "spacing":0.014,"offset":0.005,"scale":[0.7,1.3],"yaw":[0,360],
   "density":{"smoothstep":[-0.9,0.7,{"x":"position"}]},
   "tint":{"mix":[[0.4,0.65,0.9],[1,1,1],{"noise":{"mul":["position",7]}}]}}}
```

`count` is the number of area-weighted candidates, up to 200,000. Density is an acceptance probability and spacing rejects close pairs in three dimensions. Offset follows the sampled normal. Each surviving row has a position, yaw, uniform scale and linear tint. The engine requires at least one survivor. A set is a static, upright, non-model shape with equal X and Z scale. Use defined assemblies for articulated motion, individual addressing or separate collision bodies.

## Inspection

```sh
sw analyze out/demo.scene.json one
sw sample out/demo.scene.json one/shell --points 4 --seed 7
sw query out/demo.scene.json one --at 0.1,0.2,0.4
sw evaluate out/demo.scene.json ridges --at 0.2,0.1,0.3 --normal 0,1,0 --uv 0,0 --time 0
sw view out/demo.scene.json --pass roughness -o out/rough.png
sw explain out/demo.scene.json --pixel 280,220
```

`analyze` lists field instructions and dependencies, resolved object sizes, directly bound channels and unique compiled mesh bytes. Its byte count covers CPU mesh payloads, excluding analytic primitives and GPU structures. `sample` uses local surface area. `query` uses world geometry at rest. `evaluate` has no camera or object transform and uses the input point for world position and +Z for view.

`--pass` supports `albedo normals roughness metallic depth uv curvature emission`. These are unlit raster views. Curvature here measures on-screen normal variation. Use `query` for geometric curvature in inverse meters. `explain` reports an integer pixel in the document resolution from the upper left before lens effects. It reports the visible object's ID, bindings, measured properties, approximate footprint and reuse counts. A pixel seen through glass or smeared by shutter motion may differ from the final photograph.

## Implementation boundaries

1. [program.rs](crates/scenewright/src/scene/program.rs) expands definitions, binds named fields and prepares sampled signals and scatter rows for the existing placement solver. Saving strips generated content. Undo, reload and an operation batch recompile from source.
2. [field.rs](crates/scenewright/src/scene/field.rs) implements the typed expression graph. [lower.rs](crates/scenewright/src/scene/lower.rs) selects geometry and camera samples for a view and sends each keyed mesh payload once. The native scene-to-script bridge still uses JSON and encoded buffers.
3. [world.ts](lib/scenewright/world.ts) maps the resolved view to the two renderers. [exec.rs](crates/scenewright/src/exec.rs) reuses reflected shader information and eligible immutable uploads inside one device. The upload pool holds at most 128 MiB and 4,096 entries. New CLI processes start with a fresh GPU cache. Changing one field still recompiles dependent scene data as part of a full document pass.

### Current limits

The field graph is typed. The complete renderer graph still uses the pre-existing film and stage interfaces. Surface queries operate on built geometry and are not callable from per-hit shader expressions. Surface mixes interpolate parameters and allow one dielectric layer. Lighting uses RGB and one bounded medium. Camera exposure is relative. The renderer does not model diffraction or arbitrary spectral scattering. Subdivision refinement is conservative for motion. There is no automatic conversion of distant geometry into filtered normal and roughness detail. The pixel inspector does not decompose individual light paths.

## Build and test

```sh
cargo build --release -p sw
node_modules/.bin/tsgo -p tsconfig.scene.json
cargo test --release -p scenewright -p sw -- --test-threads=1
```

The integration suite uses the Mac GPU. Run it on its own while other path-traced jobs are idle. The scoped TypeScript configuration checks the library and scene examples. The repository-wide configuration includes older standalone films with unresolved modules and earlier API signatures.
