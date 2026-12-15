# Scenewright for agents

Use this file on a computer with the current `sw` command installed. It includes a complete first project, recipes for the scene and film APIs, and a command reference. No engine checkout, global skill, example directory, npm project or Blender installation is needed. Work in a writable project folder. Commands use a POSIX shell. Adapt quoting for other shells.

For new 3D films, start with [Native scenes inside films](#native-scenes-inside-films). For a document or a first CLI session read [First project](#first-project) and [Scene editing](#scene-editing). Then jump to the chapter for the current task. For an existing project, begin with `sw describe` or `sw graph`. Keep the user's scene, source operations, media, history and overrides intact. For a compact outline in a terminal, run `grep -n '^##' SW_AGENT_GUIDE.md`.

| Task | Where to start |
|---|---|
| Combine typed native 3D with labels, WGSL and shared depth | [Native scenes inside films](#native-scenes-inside-films) |
| Frame a moving subject and compare lights | [Direct a native shot](#direct-a-native-shot) |
| Solve timed mechanisms, handoffs and loops | [Mechanisms](#mechanisms-timed-handoffs-and-collision-checks) |
| Check flicker, holds, contact, loop seams and restart exports | [Adaptive previews and motion diagnostics](#adaptive-previews-and-motion-diagnostics) |
| Locate the source for a task or save all examples | [Example map](#find-a-runnable-example) · [Extract the files](#optional-extraction-from-one-markdown-file) |
| Start empty and get a still or movie | [First project](#first-project) |
| Change an existing scene, place parts, undo or reuse a definition | [Scene editing](#scene-editing) |
| Build procedural fields and generate operations with TypeScript | [Fields and reusable assemblies](#fields-and-reusable-assemblies) |
| Choose a modeling method, edit a mesh, query faces, scatter parts | [Modeling and procedural geometry](#modeling-and-procedural-geometry) |
| Author finishes, PBR maps, UDIMs, bump and physical relief | [Materials and textures](#materials-and-textures) |
| Light with radiance, glass, spectra, caustics, subsurface and fog | [Light transport](#light-transport) |
| Frame and move a camera, set exposure, shutter and cuts | [Cameras and shots](#cameras-and-shots) |
| Key motion, attach a rig, groom, simulate or bake | [Animation and simulation](#animation-and-simulation) |
| Test framing, motion, visibility and image objectives, fit edits | [Verification and fitting](#verification-and-fitting) |
| Combine scenes with text, footage, audio, effects and GPU programs | [Films and compositing](#films-and-compositing) |
| Inspect, render, debug, export or run a live session | [Rendering and delivery](#rendering-and-delivery) · [Live editing and exports](#live-editing-and-exports) |
| Look up commands, flags and recovery steps | [Command index](#command-index) · [Troubleshooting](#troubleshooting) |

### Fast feedback for agents

- On Debian 12 x64, extract the Linux bundle and add its `scenewright/bin` directory to PATH. Keep the directory tree together. The launcher supplies the standard library, TypeScript compiler, FFmpeg, fonts and software Vulkan driver. Use `VK_DRIVER_FILES` to select a different driver.
- Run `sw check FILE --strict --json`. Parse stdout even on failure. Version 1 includes `ok`, error and warning counts, type status, sampled frames, a render estimate when available and `diagnostics`. Group findings by `phase`. Use the optional `site` for location and read the message, notes and suggested fix before editing. Strict mode fails on warnings.
- For a film, keep `sw serve film.ts --scale 0.5` running while editing. The server watches imports, reuses transpiled modules and evaluates a fresh graph. Force a refresh with `POST /api/reload`. Read `GET /api/state` for `modules.compiled`, `modules.reused`, `revision` and `builtRevision`. If the last two differ, fix the build before reviewing. Request `GET /api/frame?t=1&revision=N` with the successful revision to avoid mixing frames across edits.
- Import `fixedStep`, `spring` and `alongPath` from `scenewright/std` for sampled simulations, damped motion and constant-speed travel. Use `linearGradient` or `pixelShader` for backgrounds and per-pixel expressions. Inspect each signature with `sw doc scenewright/std NAME`. See `examples/agent-kit.ts` in the Linux bundle or checkout.
- Use `counter()` for changing numbers. For mutually exclusive text alternatives on one vector layer, set a common `readingGroup` so reading time follows the continuous label. Each visible value still gets layout checks. Give independent captions separate groups.

### Choose the authoring surface

| Deliverable | Source of truth | How to change it |
|---|---|---|
| Editable 3D scene, still or animation | `name.scene.json` plus any external assets | `sw new` once, then `sw do` in small batches. A scene can animate, simulate and cut cameras. |
| Generated 3D assembly or procedural variation | `*.ops.ts` producing ordinary operations | Default-export operations. Apply them with `sw do name.scene.json -f build.ops.ts`. The scene contains the result. |
| A composite, soundtrack, typography, animation drawn with GPU kernels or several scene documents | `film.ts` and its local imports | Default-export a video. Use `world()` to put an editable scene in it. |
| Reusable programmatic object for a film | An element `.ts` file | Default-export an element, test the shape alone and then place it in the film. |

**Use the installed command as the API reference.** Some builds report the same version number across revisions. Check for the feature you need before depending on it.

```sh
sw --version
sw --help
sw ops
sw mesh --help
sw textures --help
sw doc scenewright/scene
sw doc scenewright/scene MeshStep
sw doc scenewright/std text
sw doc scenewright/stage StageOptions
```

`sw ops` shows scene operations and examples, some in abbreviated notation. `sw COMMAND --help` gives exact flags. `sw doc MODULE NAME` searches exports by name and expands the matching declarations. Check the owning module for the import path. The broad `std` documentation can include entries defined elsewhere. Use bare module specifiers such as `"scenewright/scene"` inside SW scripts. Run them through `sw`. The installed command supplies its own TypeScript runtime and library.

### Find a runnable example

Each link goes to the explanation and source. Start the main study once. Leave it unchanged and use separate documents for the alternative builds.

| Files | What to do |
|---|---|
| `01-study.ops.json`, `study.verify.json` | Build [the study](#first-project), then [verify](#verify-a-timed-requirement) contact, framing and visibility. |
| `shift.fit.json`, `target.fit.json` | Fit [a position](#fit-an-ordinary-edit-without-changing-the-original) or [a rendered image](#fit-a-rendered-reference) on the unchanged study. Generate `target.png` first for the image test. |
| `row.ops.json`, `pegs.ops.ts` | Create a new scene for each. Compare [group copies](#placement-and-copies) with [parameterized components](#fields-and-reusable-assemblies). |
| `housing.ops.json` → `deepen.ops.json` | [Select, preview and revise a mesh](#feature-editing-with-a-polygon-cage) on one document. Check the cage revision before the second operation. |
| `screen.ops.json`, `ripple.ops.ts` | Separate scenes for [procedural repetition](#geometry-programs-and-repeat-loops) and [displacement](#choose-a-relief-method). |
| `tile.ts` → `print.ops.json` | Render both source maps, then [build the UDIM scene](#generate-and-verify-two-tiles-using-only-sw). |
| `02-optics.ops.json`, `02-cuts.ops.json` | Apply the first study batch to two fresh documents. Add [glass](#glass-and-transmitted-sunlight) to one and [a camera cut](#switch-cameras-without-a-film) to the other. |
| `roller.ops.json`, `reach.ops.json`, `fringe.ops.ts` | Start separately for [constraints](#ordered-constraints), [inverse kinematics](#editable-character-rigs) and [strands](#groom-and-animate-strands). |
| `servo.ops.json`, `catch.ops.json`, `drop.ops.ts` | Start separately for [a joint motor](#rigid-motion-and-joints), [two-way cloth](#cloth-shell-pressure-and-reaction-forces) and [liquid](#particles-and-3d-liquid-surfaces). |
| `intro.ts`, `titled.ts`, `dots.ts` | Run a [motion title](#the-film-contract), [a composite](#bringing-an-editable-scene-into-a-film) or [a GPU simulation](#buffers-drawing-and-simulation). Only `titled.ts` needs `study.scene.json`. |
| `elements/stand.ts` → `turn.ts` | Check [an element and its film](#direct-3d-in-films). Keep the subdirectory. |
| `packages/badge/` | Build [a reusable package](#reusable-packages) with a demo, manifest and golden tests. |

### Optional extraction from one Markdown file

Copy only the blocks you need, use the companion kit, or run this optional Python 3 snippet beside `SW_AGENT_GUIDE.md`. It writes the 28 complete source and spec files to a **new** `sw-study` directory. It never runs them. Review the files before use. Any complete example is also usable by saving the labeled code block manually.

```sh
python3 - <<'PY'
from pathlib import Path
import re

doc = Path("SW_AGENT_GUIDE.md").read_text(encoding="utf-8")
fence = chr(96) * 3
pattern = (r"^<!-- sw-file ([A-Za-z0-9_./-]+) -->\n\n" + fence
           + r"(?:json|ts)\n(.*?)\n" + fence + r"$")
files = re.findall(pattern, doc, re.M | re.S)
names = [Path(name) for name, _ in files]
if len(set(names)) != len(files) or len(files) != 28:
    raise SystemExit("Expected 28 distinct examples. Check the guide version and formatting.")
if any(p.is_absolute() or ".." in p.parts or p.suffix not in {".json", ".ts"} for p in names):
    raise SystemExit("Unsafe example path")
root = Path("sw-study")
root.mkdir()
for name, body in files:
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as output:
        output.write(body + "\n")
print("Wrote", len(files), "files to", root)
PY
```

If you extracted the files or opened the kit, enter that directory, skip `mkdir sw-study` and `cd sw-study` below, and start with `mkdir out`. The examples deliberately leave `.scene.json` files for `sw new` and `sw do` to produce.

## First project

Start in a new directory. Save each complete file with the indicated name. Later chapters use the same `study.scene.json` for independent experiments. Examples marked as fragments go inside a larger object or script. A new example with its own scene name starts empty unless directed otherwise.

```sh
mkdir sw-study
cd sw-study
mkdir out
sw new study.scene.json
```

**File `01-study.ops.json`** — This self-contained study uses a procedural material, a glazed sphere, a live support relation, a soft sun and a two-second camera move.

<!-- sw-file 01-study.ops.json -->

```json
[
  {"op":"field","name":"pores","expr":{"noise":{"mul":["position",480]}}},
  {"op":"material","name":"baseFinish","color":"#736357",
   "channels":{"roughness":{"mix":[0.36,0.61,{"field":"pores"}]},
               "height":{"mul":[0.00007,{"field":"pores"}]}}},
  {"op":"material","name":"glaze","color":"#1f8078","roughness":0.29,
   "coat":{"weight":0.7,"ior":1.48,"roughness":0.12}},
  {"op":"add","path":"plinth","shape":{"kind":"box","size":[0.34,0.032,0.20],"radius":0.006},
   "place":{"on":"ground"},"material":"baseFinish","tags":["set"]},
  {"op":"add","path":"orb","shape":{"kind":"sphere","radius":0.065},
   "place":{"on":"plinth","at":[-0.035,0]},"material":"glaze"},
  {"op":"world","ground":{"color":"#c6b5a4","roughness":0.64},"background":"#e6ded5",
   "sun":{"azimuth":-58,"elevation":32,"size":6,"intensity":2.4},
   "ambient":{"intensity":0.45}},
  {"op":"camera","name":"main","target":["plinth","orb"],"fill":0.78,
   "azimuth":{"keys":[[0,28],[2,-22,"inOutCubic"]]},"elevation":16,"fov":30},
  {"op":"render","size":[960,540],"camera":"main","duration":2,"fps":24,
   "engine":"realtime","samples":48,"lens":{"vignette":0.09,"grain":0.012}}
]
```

Run the commands below in order. Inspect each result before proceeding.

```sh
sw do study.scene.json -f 01-study.ops.json --dry-run --json
sw do study.scene.json -f 01-study.ops.json
sw describe study.scene.json
sw measure study.scene.json plinth orb
sw view study.scene.json --looks front,right,top,persp --clay --size 960x540 -o out/looks.png
sw check study.scene.json --strict --pathtrace --size 960x540
sw view study.scene.json --at 1 --size 960x540 --pathtrace --samples 8 -o out/test.png
sw sheet study.scene.json --realtime --times 0,1,1.95 --cols 3 --tile 300 -o out/times.png
sw render study.scene.json --realtime --size 960x540 -o out/draft.mp4
```

**Expected evidence.** The reply ends with `scene: no issues`. The plinth top and orb bottom meet at Y = 0.032 m. The sphere's center is (−0.035, 0.097, 0). Open the PNGs. Check for contact and framing on the clay sheet, a teal sphere and a shadow on the plinth in the traced image, and three distinct camera angles in the strip. At 24 fps the film contains 48 frames numbered 0–47. The last frame starts at 47/24 seconds. Time arguments select output frames, so a requested time can be rounded.

To finish a still, inspect the draft first, then run

```sh
sw check study.scene.json --pathtrace --size 1920x1080
sw view study.scene.json --camera main --at 1 --pathtrace --size 1920x1080 -o out/still.png
```

For a traced movie use `sw render study.scene.json --pathtrace -o out/film.mp4`. This uses the scene's 960×540 size and 48 samples. A `--samples` flag **caps** authored samples. Raise `render.samples` in the document to request more. Use the same camera, scene state and time for comparisons.

### The working loop

1. Establish the requested dimensions, duration, frame rate, presentation, available assets and output files. Inspect any existing scene with `sw describe FILE --json` and `sw log FILE --json`. Inspect an existing film with `sw graph FILE --json`. Read the actual files before choosing names.
2. Plan a small semantic change. Store operations in numbered files such as `02-support.ops.json`. Preview with `--dry-run --json`. Keep independent alternatives in fresh scenes built from the same ordered inputs.
3. Apply once. Read all reported facts, warnings and issues. Repair a bad placement or topology before adding detail. A rejected batch leaves the scene unchanged. A valid batch can save successfully and still report a visual problem.
4. After a structural change, inspect front, right, top and perspective in clay. Inspect the actual camera with materials. For animation also inspect intermediate times, extrema, contact and both sides of every cut.
5. Use measurements or a diagnostic pass to localize an error. Make one controlled change and compare the same frame. Use `sw check` after changes and before final renders. The checks cannot assess composition, art direction or photographic plausibility.
6. Keep one path-traced job active at a time on a shared GPU. Checks, sheets, review strips, image fitting and a live viewport can also render. Use a single rendering queue when multiple agents share the machine.
7. Report the delivered paths, settings, measurements, unresolved warnings and visible limitations. Distinguish what you rendered and read from what you inferred. Keep the operations and assets with the deliverable.

## Scene editing

### Files and transactions

Use `sw new` to create a document. `--force` replaces an existing file. Author operations and leave writes to the engine. Keep source media paths relative to the scene that uses them. A build batch can live in a separate folder. For films, resolve imports and asset paths relative to the referring script. A spec's image and mask paths resolve from the spec directory.

`sw do` accepts a quoted operation, several quoted operations, a JSON array, an operations file, a TypeScript batch or standard input. The following are **alternatives** on the first project.

```sh
sw do study.scene.json '{"op":"set","path":"orb","color":"#995238"}' --dry-run
printf '%s\n' '{"op":"set","path":"orb","color":"#995238"}' | sw do study.scene.json -f - --dry-run --json
sw describe study.scene.json plinth --depth 2 --json
sw describe study.scene.json --tag set
sw analyze study.scene.json orb
sw log study.scene.json --json
```

Use strict JSON with quoted keys, leading zeros on fractions and no comments or trailing commas. A file can be an array or one object per line. One invocation is one transaction. The JSON reply includes `ok`, `applied`, operation count, affected objects and resources, notes, issues and impact. Dry runs leave `applied` false. Check both the process exit code and the issues. Dependencies describe authored relationships. A moved reflector may change pixels on distant objects outside the listed impact.

`sw undo study.scene.json` reverses the most recent applied batch. Inspect `sw log` first, especially on a shared project. Keep the nearby `study.scene.history.json` for local undo and the original ordered batches for reproducibility. Edit a saved batch and replay into a **fresh** scene to change early decisions. Reapplying an initial batch to an existing scene generally fails on duplicate paths. Serialize writes to the same scene. Multiple agents can author separate operation files against agreed path prefixes, then one agent integrates them in dependency order.

### Coordinates and object identity

- All distances in 3D use meters, time uses seconds and ordinary rotations use degrees. +Y is up, +X is right and +Z faces the default camera. The scene uses right-handed rotations in Y·X·Z order. A positive 90° Y rotation turns +Z toward +X. Field trigonometry and WGSL use radians.
- Ordinary shape origins sit at the center of their bounds. A 0.6 m upright post with a flat bottom on the ground has center Y = 0.3. Tubes and explicit meshes with no pose can retain their supplied point positions. Specify a pose when the center matters.
- `a/b` is a child of `a`. Local transforms inherit the parent transform. A path with no shape is a group. Adding a missing ancestor creates a group automatically. Use an explicit group as a pivot, then offset the geometry relative to it. Give moving assemblies a local floor at Y = 0. Keep pivots meaningful even when geometry is asymmetric.
- Use `#rrggbb` for sRGB colors. Field RGB, radiance and most shader math use linear values. Pixel coordinates for images start at top left. Geometric screen measurements in `verify` use centered coordinates with Y up.
- Stable names are part of the design. Prefer `chair/seat` and `chair/leg.1` over a sequence of anonymous primitives. Use tags for subsets, `note` for intent, `visible` for visibility and `castShadow` for shadows. Keep checks enabled. Document the reason for any intentional exception.

### Operation vocabulary

| Operation | How to use it |
|---|---|
| `add` | Give a unique `path`. Supply a `shape` or `definition` to draw something. Omit both to create a group. A material can be a name or an inline object. |
| `set` | Patch fields on an existing path. A shape without `kind` patches the current shape. Specify a complete replacement when changing kind. Use `null` to clear optional fields. |
| `copy` | Duplicate the named subtree to `to`. Additional fields patch the copy. Use `count` with a `#` placeholder and `step` or `around` for repeated paths. |
| `move` | Rename or reparent a subtree. References follow the path and the command attempts to preserve world placement. Recheck constraints and animated transforms. |
| `remove` | Remove a `path` and descendants or an unused named `material`, `camera`, `field` or `definition`. Check users first. |
| `define`, `field`, `material` | Set up named reusable descriptions. Change the source to update all users. |
| `editMesh` | Select and edit a control cage by named steps. Query its revision and validate match counts before patching. |
| `fill` | Construct a liquid surface from the inside of a lathed container. |
| `settle`, `bake` | Resolve a rest pose, or freeze simulated bodies at a chosen time. These write ordinary transforms. |
| `camera`, `world`, `render` | Create or update a named camera, scene illumination and environment, or global timing, output and rendering options. |

### Placement and copies

`position` is a parent-local origin. `place` is a relation solved as dependencies change. Setting either clears the other. Top-level primitives without either normally rest at the ground origin. Use `place.on` for a live support relation and `place.beside` for layout. Supply `at:[dx,dz]` relative to a support's bounds center in world X and Z, or as absolute X and Z on `ground`. A positive `gap` separates surfaces. Sides are `left`, `right`, `front` and `back`. For `beside`, a one-component `at:[d]` slides along the side. Bounds can bridge a hollow or sloping surface. Use `settle` or exact geometry queries when actual contact matters.

**Independent batch `row.ops.json`** — Apply to a new `row.scene.json`. The four posts share the group's local coordinates. The last operation moves the whole assembly.

<!-- sw-file row.ops.json -->

```json
[
  {"op":"add","path":"rack/post.1","shape":{"kind":"cylinder","radius":0.009,"height":0.18},
   "position":[-0.12,0.09,0],"material":"metal"},
  {"op":"copy","path":"rack/post.1","to":"rack/post.#","count":3,"step":[0.08,0,0]},
  {"op":"set","path":"rack","place":{"on":"ground","at":[0.3,-0.2]},"rotation":[0,30,0]}
]
```

A ring uses `"around":{"center":[0,0]}` in place of `step`. The original needs a nonzero radius from the center. For individual editing or physics, keep separate paths. For large static populations, prefer instances. For a family that changes together, use definitions.

## Fields and reusable assemblies

Use named fields to share a calculation between geometry, density, drivers or shading. Use a definition to share a construction and supply different dimensions to each instance. A TypeScript operation batch constructs the same data as JSON. The script runs when you apply the batch. Subsequent renders read the resulting document. To retain live editability, express time dependence with keys, drivers or a rig, and keep shared design decisions in definitions or fields.

**File `pegs.ops.ts`** — Creates four lengths of the same part, a shared metal finish and a rail.

<!-- sw-file pegs.ops.ts -->

```ts
import { add, define, field, instance, mm, program, ref } from "scenewright/scene"

export default program(
  field("grain", { fbm: [{ mul: ["position", 230] }, 4] }),
  { op: "material", name: "satin", color: "#94714b", metallic: 0.65,
    channels: { roughness: { mix: [0.23, 0.49, ref("grain")] } } },
  define("peg", {
    params: { h: "length", r: { type: "length", default: mm(12) } },
    objects: {
      shaft: { shape: { kind: "cylinder", radius: "$r", height: "$h" },
        material: "satin", position: [0, { calc: { mul: [0.5, "$h"] } }, 0] }
    }
  }),
  [0, 1, 2, 3].map(i =>
    instance("peg." + i, "peg", { h: mm(48 + i * 14) },
      { place: { on: "ground", at: [0.04 * i - 0.06, 0] } })),
  add("rail", { shape: { kind: "box", size: [0.16, 0.01, 0.02], radius: 0.002 },
    place: { on: "ground", at: [0, 0.037] }, material: "satin" }),
  { op: "camera", name: "main", target: ["peg.0", "peg.3", "rail"],
    fill: 0.75, azimuth: 28, elevation: 18 },
  { op: "render", camera: "main", size: [960, 540] }
)
```

```sh
sw check pegs.ops.ts
sw new pegs.scene.json
sw do pegs.scene.json -f pegs.ops.ts
sw describe pegs.scene.json peg.1
sw evaluate pegs.scene.json grain --at 0.003,0.01,0
sw analyze pegs.scene.json peg.1/shaft
sw view pegs.scene.json --looks front,right,top,persp --clay -o out/pegs-looks.png
sw check pegs.scene.json
sw do pegs.scene.json '{"op":"set","path":"peg.1","params":{"h":{"mm":78}}}' --dry-run
```

A `*.ops.ts` check builds from an empty scene. For an incremental batch that requires existing paths, run `sw do SCENE -f edit.ops.ts --dry-run` against the intended document. TypeScript catches mismatched types where declarations are specific. Runtime validation still checks shapes, dimensions, conflicts, references and expression domains. A program can return a default-exported array directly. `program(...)` also flattens lists of operations.

### How definitions expand

- `define` takes a name, optional `params`, and a root `shape`, an `objects` map of relative paths or both. Assign materials to the drawn parts when the root is a group. Repeating `define` with the same name replaces the definition. Copies retain the link.
- Parameters accept `length`, `angle`, `time`, `number`, `integer`, `vec3`, `color`, `material`, `bool` and `string`. A declaration can be a type string or an object with `type` and `default`. Lengths accept `{"mm":5}`, `{"cm":2}` and `{"m":1}`. Angles accept `deg` or `rad`, and times accept `s` or `ms`. These wrappers are for parameter arguments. Give ordinary scene fields normalized numbers.
- `"$r"` substitutes one parameter. `"$path"` names the current instance root. `"$path/shaft"` refers to that instance's shaft. `{"calc":{"mul":[0.5,"$h"]}}` evaluates after parameter substitution. The sign and order of nested operations matter.
- Query resolved children by path. Edit the definition or the root's `params` to change generated parts. Resolve cycles and missing references at the source. Expansion is limited to 32 levels and 100,000 generated children. Remove uses before deleting a definition or field.

### Field expressions

A scalar is a number or an expression that returns one. A vector has three components. Each expression object has one operator. Unary operators take a value, other operators take an array of arguments. `{"field":"grain"}` references a named field. Scalars can broadcast over vectors in componentwise arithmetic.

| Operation | Inputs |
|---|---|
| `add sub mul div min max pow` | Two values |
| `sin cos abs floor fract sqrt` | One value. Trigonometric inputs use radians. |
| `mix clamp smoothstep` | Three arguments. For `smoothstep` supply lower edge, upper edge and value. |
| `x y z length normalize` | One vector |
| `dot cross distance` | Two vectors |
| `noise` and `fbm` | A vector, or `[vector, octaves]` for fractal noise with 1–12 octaves |
| `surface` and `curve` | CPU spatial queries on geometry, described in the modeling chapter |

| Evaluation site | Meaning of inputs |
|---|---|
| Material | `position` in local meters, `world` in world meters, `normal`, `uv` as a vector with zero Z, `view` and `time` |
| Geometry and scatter | Local `position`, `normal` and `uv`, subject to shape availability. An implicit field starts without normals or UVs. |
| Environment | `position` and `world` are outward unit directions. `time` in seconds is available. |
| Volume | `position` and `world` are world points, plus `time`. |
| Motion drivers | Constants, `time` and fields derived solely from those inputs |

For example, the field `{"fbm":[{"mul":["position",100]},4]}` varies on a base scale of roughly one centimeter. Reuse it through a reference inside `{"mix":[0.24,0.52,{"field":"grain"}]}` to limit roughness variation. Remap to the physical range of the property you drive. Guard division, square roots, powers and normalization near zero.

Use `sw evaluate study.scene.json pores --at 0.01,0.03,0 --normal 0,1,0 --uv 0,0 --time 0` to test the value numerically. Evaluation has no camera or transform. It uses the input position as world position and +Z as view. The compiler folds constants, shares subexpressions and rejects cycles. Keep a field within 1,024 instructions and 64 nested levels. CPU and GPU values can differ slightly.

## Modeling and procedural geometry

Choose a representation by the edit the next agent will need to make. A rectangular cutout that someone will deepen later belongs in an editable cage. A handle fused to a rounded body is often easier as a solid. Use a geometry program to derive many features from one shape, a field or a loop. Separate parts that have their own material, motion or identity into named child objects.

### Shape vocabulary

A `shape` is one object with a `kind`. To try a shape fragment, use it as the value of `shape` in an `add` operation on an empty scene. The table gives parameter names and meanings. Sizes are in meters.

| Kind | Parameters and orientation |
| --- | --- |
| `box` | `size:[width,height,depth]`. Give exposed edges a small `radius`. `soft` in 0–1 swells the faces for padding. |
| `sphere` | `radius`. A nonuniform object scale makes an ellipsoid. |
| `cylinder`, `cone` | `radius` at the base and `height` along Y. A cylinder accepts a different `topRadius` for taper. |
| `torus` | `radius` from the center to the tube centerline and `tube` for the tube radius. The ring lies in XZ. |
| `plane` | `size:[width,depth]`, facing +Y. Subdivide before bending it. |
| `lathe` | `profile` of `[radius,height]` pairs revolved around Y. Go up the outside, across the lip and down the inside for a hollow form. Include points on the axis where the base closes. Sample curves with several points. |
| `sheet` | `outline` of `[x,z]` pairs around a flat shape. Z runs along its length. `fold` forms a V, `curl` bends the length upward and `twist` turns it, all in degrees. `detail` controls rows. Zero `thickness` gives a two-sided surface. A positive thickness adds a rim. |
| `tube` | `path` of XYZ points and `radius` as a number or one value per point. Use `straight:true` for straight segments. `sides` controls roundness. |
| `mesh` | `positions` of XYZ points and `triangles` of zero-based indices wound counterclockwise as seen from outside. Optional `uvs` gives one pair per point. Duplicate points at UV seams. `flat:true` facets the triangles. |
| `model` | `{"kind":"model","src":"part.glb","height":0.3}`. Use .glb or .gltf relative to the scene, with any external buffers available. Give a known target height. Geometry and material colors come through. Supply textures and animation separately. |

An explicit `position` places the center of a shape's bounding box. This also applies when all its authored points lie on one side of zero. A direct `tube` or `mesh` with both `position` and `place` omitted keeps its points in the parent's coordinate system. That is useful for drawing a tube between two known sockets. For moving parts, put a group at the pivot and offset the shape inside it.

### Solids and Boolean operations

A `solid` evaluates a field describing the combined volume and extracts a mesh. This shape fragment cuts a through-hole. The cutter extends beyond both faces to avoid a coincident end cap.

```json
{"kind":"solid","cell":0.0015,
 "tree":{"op":"subtract","blend":0.002,
  "from":{"op":"box","center":[0,0,0],"half":[0.06,0.018,0.045],"radius":0.006},
  "items":[{"op":"capsule","a":[0,-0.04,0],"b":[0,0.04,0],"radius":0.012}]}}
```

Inside `tree`, each node uses `op`. For a solid box, use **half-extents** in `half`. Other leaves are `sphere` with `center,radius`, `ellipsoid` with `center,radii` and `capsule` with `a,b,radius`. Combine `items` with `union` or `intersect`. Use `subtract` with a `from` node and `items` as cutters. Optional `blend` rounds a join over that distance. Wrap a node in `{"op":"turn","item":{"op":"box","center":[0,0,0],"half":[0.1,0.02,0.04]},"rotate":[0,25,0],"about":[0,0,0],"shift":[0.1,0,0]}` to rotate around a point, then translate. `offset` takes `item,by` to grow or shrink. `shell` takes `item,thickness` for a hollow skin.

`cell` is a spacing in meters. Its default is the larger of 1 mm and 1/120 of the largest bounding-box side. Set it explicitly for small parts. Allow at least two cells across the thinnest feature, preferably more when the silhouette matters. Halving the spacing can multiply sampling work dramatically. Keep very thin applied details separate. Placement uses the bounds of the meshed result.

### Profiles, splines and implicit surfaces

For a form whose section varies along Z, use a `loft`. Sections require increasing `z` and positive `width,height`. Optional `x,y` shift the center and `twist` turns each section. Use an elliptical section with `sides` or a simple polygon `profile` in fractions of width and height, typically from −0.5 to 0.5. `interpolation` is `linear` or `cubic`. `steps` controls samples per interval. This shape fragment makes a curved taper.

```json
{"kind":"loft","interpolation":"cubic","sections":[
 {"z":-0.25,"width":0.04,"height":0.05},
 {"z":0,"width":0.13,"height":0.09,"twist":15},
 {"z":0.3,"width":0.06,"height":0.03,"y":0.05,"twist":35}
]}
```

A `sweep` carries a closed XY profile **in meters** along a 3D polyline. `up` fixes the first frame. Avoid reversing direction or making the section larger than a tight bend. Both sweeps and lofts have end caps by default. Use `caps:false` to open them. This shape fragment defines a rail.

```json
{"kind":"sweep","profile":[[-0.01,-0.02],[0.01,-0.02],[0.01,0.02],[-0.01,0.02]],
 "path":[[0,0,0],[0,0,0.3],[0.1,0.05,0.6],[0.4,0.12,0.8]],"up":[0,1,0]}
```

Use a `patch` for a smooth surface with controlled curvature. U runs along a row and V down the control net. This rational patch fragment produces a quarter cylinder.

```json
{"kind":"patch","degree":[2,1],"steps":[16,1],"chordError":0.001,
 "control":[[[0.1,0,0],[0.1,0.1,0],[0,0.1,0]],
            [[0.1,0,0.2],[0.1,0.1,0.2],[0,0.1,0.2]]],
 "weights":[[1,0.70710678,1],[1,0.70710678,1]]}
```

Positive weights match the control grid. Use degrees 1–8, less than the number of controls along that axis. For custom `knotsU` or `knotsV` give a nondecreasing array of control count + degree + 1 entries, repeating endpoints degree + 1 times. `steps` starts the grid and `chordError` refines it using sampled deviations in meters. `flip:true` reverses the normals. On a non-rational single Bézier span, `continueU` appends spans. Each entry has a `continuity` value from 0 through 3 that must be less than the U degree. Its `control` grid supplies (U degree − continuity) new points per row. `sw analyze` reports join residuals.

An `isosurface` samples a scalar field on a box centered at zero. `cells` is 2–128 per axis. Values below `level` are inside. Leave clearance at the box edge for a closed mesh. Use position-based expressions because normal and UV inputs are zero while sampling. This shape fragment grows a rounded box by 6 mm using a signed-distance query.

```json
{"kind":"isosurface","size":[0.4,0.4,0.4],"cells":36,"level":0.006,
 "field":{"surface":{"target":{"kind":"box","size":[0.2,0.2,0.2],"radius":0.03},
                   "channel":"signedDistance"}}}
```

### Feature editing with a polygon cage

A `cage` keeps indexed polygons through the edits. Faces use zero-based indices with 3–512 corners. Every shared edge must run in opposite directions in the two faces. Open boundaries are legal. Repeated vertices in a polygon, degenerate faces and disconnected face fans at one vertex fail validation. `cornerUvs` mirrors the face array with one UV pair per corner, permitting seams. `creases` holds pairs of point indices. `weights` maps names to one scalar per point in [0,1]. `flat:true` shades polygons independently.

For staged editing, define named features and operate on them with `editMesh`. Each recipe replays against its source when an argument changes. The transient half-edge index supplies adjacency without requiring an agent to maintain mutable element handles.

**Complete example — save as `housing.ops.json`.** It turns a six-face cage into a rounded housing with a recessed front panel. The negative extrusion goes inward along the selected face normal.

<!-- sw-file housing.ops.json -->

```json
[
  {"op":"add","path":"case","shape":{
    "kind":"cage",
    "positions":[[-0.1,-0.06,-0.04],[0.1,-0.06,-0.04],[0.1,0.06,-0.04],[-0.1,0.06,-0.04],
                 [-0.1,-0.06,0.04],[0.1,-0.06,0.04],[0.1,0.06,0.04],[-0.1,0.06,0.04]],
    "faces":[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[3,7,6,2],[0,4,7,3]]},
    "material":{"color":"#42585c","metallic":0.65,"roughness":0.33}},
  {"op":"editMesh","path":"case","steps":[
    {"op":"select","name":"front","where":{"normal":[0,0,1],"angle":2},"expect":1},
    {"op":"select","domain":"edge","name":"corners","where":{"dihedral":[89,91]},"expect":12},
    {"op":"bevel","from":"corners","width":0.008,"segments":5,"as":"roll"},
    {"op":"inset","from":"front","width":0.012,"as":"frame"},
    {"op":"extrude","from":"frame.cap","distance":-0.004,"as":"well"},
    {"op":"crease","from":"frame.rim"},
    {"op":"crease","from":"well.rim"},
    {"op":"check","from":"well","expect":4,"closed":true,"minLength":0.00005}
  ]},
  {"op":"camera","name":"main","target":"case","azimuth":27,"elevation":21,"fill":0.75},
  {"op":"render","camera":"main","size":[960,540]}
]
```

```sh
sw new housing.scene.json
sw do housing.scene.json -f housing.ops.json
sw mesh housing.scene.json case --limit 0
sw mesh housing.scene.json case --select '{"before":"roll","domain":"edge","where":{"direction":[0,0,1]},"expect":4}' --preview edges.png --limit 0
sw mesh housing.scene.json case --select '{"where":{"feature":"well.cap"},"expect":1}' --preview panel.png --limit 1
```

Read the receipt after each batch and inspect the PNGs. The first preview should show four edges parallel to Z on the original box. The second should highlight one panel on the finished cage. The case has 194 polygon faces and zero boundary edges. The compiled mesh can have a different vertex count because corners split at UV seams and hard normals.

- `sw mesh` works on a direct cage in its authored coordinates, before centering, placement, animation and finishing modifiers. Read `editable`. If false, edit the object's definition or its instance parameters.
- The JSON report gives `revision`, topology, named feature counts, `matched` and a page of items with IDs, centers, normals, neighbors and domain-specific measurements. `--limit` accepts 0–128. Pass the returned `nextOffset` as `offset` in the next selector. Adjacency and membership lists cap at 32 per item. `"recipe":true` includes every step. `before` moves the inspection cursor to a named step's input.
- Use a fresh PNG path for `--preview`. It shows the entire match independent of pagination, from front, right, top and isometric directions. Orange indicates visible selections and muted dashes show hidden selected edges. Occluded faces can be invisible. Trust `matched` for counts. The CPU preview caps triangulation at 100,000 triangles and bounds raster work. Omit it or move the cursor earlier for dense cages.
- Use `expectRevision` to reject edits based on an obsolete recipe. This fingerprint includes bound fields. Placement or material edits alone leave it unchanged. Reinspect if it changes.

**Incremental example — save as `deepen.ops.json`.** Copy the current `revision` from the query into `expectRevision` before running. The value below is from the example build.

<!-- sw-file deepen.ops.json -->

```json
{"op":"editMesh","path":"case","expectRevision":"cage-437f6d2511acf386",
 "patch":{"roll":{"width":0.006},"well":{"distance":-0.008}}}
```

```sh
sw do housing.scene.json --dry-run -f deepen.ops.json
sw do housing.scene.json -f deepen.ops.json
sw query housing.scene.json case --at 0,0.06,0.044
sw sample housing.scene.json case --points 2 --seed 17
sw analyze housing.scene.json case
```

After the patch the panel center should be at world Z ≈ 0.032 m and the nearest distance about 0.012 m. A query far from a recess may find its rim. Use the center of the recess and start close to the surface for this measurement.

`patch` keys are the names defined by `select` or `as`. A supplied argument replaces the entire argument, including a nested `where`. Use `null` to remove an optional argument. Keep `op`, `as` and `name` unchanged. To insert steps, give `before` and `steps` on the scene operation. Patches apply first. With neither insertion point nor existing edit block, the operation appends a block to the cage. An existing block receives edits at its end, before any subsequent finishing operations. Use a single block per cage. In TypeScript, import `editMesh`, `MeshStep` and `MeshFilter` from `scenewright/scene`. Call `editMesh(path, steps)` or supply a third argument such as `{before, expectRevision}`.

#### Select by a property or by connectivity

A `select` step has a unique `name` of 1–64 ASCII letters, digits, underscores or hyphens. Choose `domain` as `face` (default), `edge` or `vertex`. Use `expect` for an exact count or inclusive range such as `[2,4]`. A named selection requires a match by default. Diagnostic queries allow zero unless guarded. All supplied `where` filters must match.

| Filters | Meaning |
| --- | --- |
| `normal`, `direction`, `angle` | Compare a normal or undirected edge tangent to a vector within degrees, default 5°. |
| `x`, `y`, `z` | Inclusive `[min,max]` ranges on a point, midpoint or face corner average. |
| `area`, `sides`, `length`, `dihedral`, `crease`, `valence`, `boundary` | Area, length and dihedral take ranges in m², m and degrees respectively. Sides and valence are counts. Crease and boundary are booleans. |
| `feature`, `any`, `without`, `ids` | Match a named set, take a union of named sets, exclude named sets or give explicit live IDs. The last three take arrays. |
| `touches`, `adjacent`, `rimOf` | Share a vertex with a named feature, find its immediate neighbors or select the edges bounding a face region. |
| `ring`, `loop` | Follow opposite edges across quads or through regular four-edge vertex fans, starting with a named edge set. |
| `nearest`, `grow`, `connected` | Pick the closest center to an XYZ point. Expand by a number of adjacency steps with `grow` or to the whole component with `connected:true`. |

A selection follows surviving descendants. To reevaluate a condition after a deformation, add another selection there. A generated ID such as `frame:f2` can change when the creating step's input order changes. Prefer feature names plus guards.

#### Named edit steps

Supply `from` as a selection name and `as` for new geometry. The result name usually selects new faces. Inspect `features` for derived names.

| Step | Arguments and result |
| --- | --- |
| `inset`, `extrude` | Inset each face by `width` and optional signed `depth`. Extrude a region by vector `by` or normal `distance`. The result includes `.cap` and `.rim` sets. |
| `bevel` | Use positive `width` and 1–64 `segments`. Partial bevels need closed three-edge corners. At higher valence select every incident edge. Inspect `.rails` and `.caps`. |
| `split`, `loopCut` | Give `at` strictly between 0 and 1. Split selected edges at the specified fraction, returning new vertices. A loop cut follows a quad strip from a single edge, returning transverse edges. Optional `direction` orients the starting edge. |
| `delete`, `fill`, `bridge` | Remove faces, cap one closed boundary loop or connect equal-length disjoint boundary loops `from` and `to` with optional `steps` and integer `twist`. |
| `dissolve`, `weld` | Dissolve interior edges between disjoint coplanar pairs after clearing creases. Weld selected vertices within `tolerance` meters and optionally `expect` a merge count. |
| `transform` | Change `scale`, `rotation` and translation `by` on unique selected points. The default `pivot` is their average. |
| `mask`, `crease`, `check` | Export a point weight under `name`, mark or `clear` sharp edges, or assert a feature count and whole-cage `closed`, `minArea` or `minLength`. |

#### Direct cage operations

Use the cage's `ops` array for index-based operations or to finish a named block. Each operation sees the current indices. Deleting faces compacts face indices. Keep finishing subdivision last.

- `mirror` reflects about a plane with `normal,offset,weld`. Start with an open seam. `solidify` adds `thickness`, closes rims and optionally sets `rimCrease:true`. `offset:-1` preserves the outer skin.
- Use `loopCut` with `edge,at`, `inset` with `faces,width,depth`, `deleteFaces` with `faces`, or `bridge` with ordered index loops `from,to,steps`. `crease` takes `edges`. `round` applies `width,segments` to every edge of a closed cage. `catmullClark` takes 1–9 `levels` with `linear:true` to split without smoothing.
- `select` stores a scalar `field` as weights under `name`. `selectFeatures` can seed a mask from `boundary`, `creases`, `valence`, `minAngle` or `from` and spread it along edges by `radius`. Use `selection` on `offset` with vector `by`, `mapPoints` with an absolute position `field`, `relax` with `iterations,amount` or `lattice`. A lattice uses a `grid` of 2–12 controls per axis and sparse `moves` such as `[[[1,1,1],[0,0.02,0]]]`. `preserveVolume:true` on `relax` requires a closed unmasked cage without creases.

Allow at most 128 cage operations, 256 named edit steps in the block, 32 masks, one million points and one million final triangles. The connectivity checks can miss geometric self-intersections. Inspect recesses, corners and thin walls from several angles.

### Geometry programs and repeat loops

A `geometry` shape takes one `source` shape and an ordered `modifiers` array. Use a native shape for the source. Convert external models to explicit meshes before applying these edits. Fields sample each stage's incoming local points, area-weighted normals and first incident UV at a seam. The final mesh is centered again after editing. For alignment with material fields, use shared UVs or account for recentering.

| Modifier | How to use it |
| --- | --- |
| `topology` | Promote a triangulated source for cage `ops`. `pairQuads:true` can reunite consecutive compatible triangles across a shared diagonal. A nested named block works here, though `sw mesh` targets direct cages. |
| `select`, `selectEdges` | Store point weights by `name` from a scalar `field` clamped to [0,1] or edges satisfying `boundary` or `minAngle`. Reference the mask by `selection` in later modifiers. |
| `translate`, `transform` | Translate by a fixed `by` vector or pass fields to `transform` for positive `scale`, `pivot`, `rotation` and `by`. The transform pivot defaults to the local origin. Masked transforms blend per point. |
| `subdivide`, `smooth` | Split each triangle into four per level, 1–9 `levels`. `smooth:true` uses Loop weights and removes creases. A separate `smooth` pass uses `iterations,amount` while holding open boundaries. |
| `displace` | Move by scalar `field` times `amount` along the normal or a fixed `direction`. This changes authored geometry. Use a material channel for shading-only detail. |
| `extrude` | Pull triangles with a centroid `field` of at least 0.5 by vector `by`. Omit the field for all triangles. Use `cap:true` for an outward extrusion of an entire open sheet. |
| `bevel` | Cut a planar chamfer by `width` on a closed convex mesh. `minAngle` defaults to 30 degrees. Both endpoints must qualify under any selection. Use named cage beveling for curved strips. |

Top-level `subdivide` accepts `pixelSize` for reducing submitted detail on distant static shapes. Bounds and validation still compile full geometry. Moving subjects or cameras retain full detail. Later position or connectivity edits can recompute normals, so make transfers of final shading normals late in the pipeline.

**Complete example — save as `screen.ops.json`.** A single slat moves off center. Every other copy shrinks around its bottom before rotating around the origin. This keeps all thirty bases in contact with the plinth.

<!-- sw-file screen.ops.json -->

```json
[
  {"op":"field","name":"radius","expr":0.102},
  {"op":"add","path":"base","shape":{"kind":"cylinder","radius":0.125,"height":0.012},
   "material":{"color":"#51483c","metallic":0.8,"roughness":0.3}},
  {"op":"add","path":"screen","place":{"on":"base"},
   "material":{"color":"#b5804e","metallic":0.42,"roughness":0.24},
   "shape":{"kind":"geometry",
    "source":{"kind":"box","size":[0.012,0.15,0.01],"radius":0.001},
    "modifiers":[
      {"op":"transform","by":[0,0,{"field":"radius"}]},
      {"op":"repeat","mode":"copies","count":30,"body":[
        {"op":"choose","condition":{"fract":{"mul":[0.5,{"iteration":"index"}]}},
         "then":[{"op":"transform","pivot":[0,-0.075,0],"scale":[1,0.8,1]}]},
        {"op":"transform","rotation":[0,{"mul":[360,{"iteration":"phase"}]},0]}
      ]}
    ]}},
  {"op":"camera","name":"main","target":["screen","base"],"azimuth":22,"elevation":28,"fill":0.8},
  {"op":"render","camera":"main","size":[960,540]}
]
```

```sh
sw new screen.scene.json
sw do screen.scene.json -f screen.ops.json
sw analyze screen.scene.json screen
sw do screen.scene.json '{"op":"field","name":"radius","expr":0.09}' --dry-run
```

- `repeat` takes `count` and a modifier list `body`. `mode:"iterate"` feeds each result to the next pass and keeps the last one. `copies` starts every pass from the original. `trail` accumulates each successive result. `keepSource:true` adds the original as well.
- `{"iteration":"index"}` is zero-based. Use `count` for the number of passes, `fraction` for index / (count − 1) and `phase` for index / count. A single pass has fraction zero. Phase avoids duplicating the endpoint of a circular pattern. An outer loop named `tier` exposes `{"iteration":"tier.index"}` to inner fields. Iteration values belong in field expressions inside the body. Keep names, counts and topology indices static.
- `choose` evaluates a scalar `condition` constant for the current pass. At 0.5 or above it runs `then`, otherwise the optional `otherwise` list. `branch` joins all paths from one input. For example, the modifier `{"op":"branch","paths":[[],[{"op":"translate","by":[0,0.2,0]}]]}` retains the source and a translated copy.
- The result is one mesh with one material. Touching components remain disconnected. Weights propagate through subdivision and across paths, with zero for a missing mask. Keep within 128 modifiers per list, 32 masks, 4,096 passes per loop, 2–128 paths per branch, eight nested levels and one million output triangles. For many unchanged meshes prefer instances.

### Spatial fields and attribute transfer

`surface` and `curve` are static CPU field queries for geometry, distribution and `sw evaluate`. Use ordinary expressions for animated drivers and shader channels. Supply the actual target shape or curve data in the same local coordinate system as the input. A shape target may be wrapped with `shape,position,rotation,scale`. A scene path alone cannot supply that data.

A `surface` query defaults to the nearest point from `position`. Provide vector `at` to move the origin, or `ray` to seek the first hit along that vector. `bidirectional:true` tries both directions. `maxDistance` limits hits. Select `channel` from `distance`, `position`, `normal`, `faceNormal`, `uv`, `barycentric`, `hit` or `{"weight":"ridge"}`. The `hit` channel is 1 or 0 and distinguishes missing data from a genuine zero. `signedDistance` needs a closed manifold and an unrestricted nearest query. Negative means inside.

The `project` modifier uses these same target and ray controls. This shape fragment lifts a grid onto a dome, 5 mm above the surface.

```json
{"kind":"geometry","source":{"kind":"plane","size":[0.9,0.9]},
 "modifiers":[
  {"op":"subdivide","levels":4},
  {"op":"project","target":{"kind":"sphere","radius":0.8},
   "ray":"normal","offset":0.005,"normals":true,"requireHit":true}
 ]}
```

`amount` blends positions. Use zero for transfer alone. `uv:true` and `normals:true` copy attributes, and `weights:{"newMask":"ridge"}` transfers a target mask. `requireHit:true` turns any missed active point into an error. A point receives one hit. Split seam points before transferring distinct UVs. Inspect steep bends for inverted triangles.

### Scatter and instances

Attach `instances` to the object alongside `shape`. Explicit rows like `[{"pos":[0,0,0],"yaw":30,"scale":1.2,"tint":[1,0.8,0.6]}]` reuse one mesh. Tint is linear RGB. For a scatter, `count` is the number of candidates. `density` gives acceptance probability and `spacing` rejects near neighbors in 3D. Keep a fixed `seed` while adjusting the distribution. Surface samples are area-weighted and `offset` follows the normal. This batch fragment concentrates spheres near a path.

```json
[
 {"op":"field","name":"ridge","expr":{"curve":{
 "target":[[-1,0,0.2],[0,0,-0.1],[1,0,0.2]],"channel":"distance"}}},
 {"op":"add","path":"pebbles","shape":{"kind":"sphere","radius":0.006},
 "instances":{"surface":{"kind":"plane","size":[1.8,0.8]},"count":1500,
  "seed":17,"spacing":0.02,"scale":[0.7,1.3],"yaw":[0,360],
  "density":{"sub":[1,{"smoothstep":[0.03,0.13,{"field":"ridge"}]}]},
  "tint":{"mix":[[0.2,0.3,0.5],[0.8,0.85,1],{"noise":{"mul":["position",75]}}]}}}
]
```

A `curve` query can return `position`, `tangent`, `distance`, `along` in meters or normalized `fraction`. Use `at` for the nearest point, or supply a scalar `fraction` to sample by relative arc length. For a row along a spline, use this `instances` fragment.

```json
{"curve":{"points":[[-0.5,0,0],[0,0,0.25],[0.5,0,0]],"interpolation":"cubic"},
 "count":24,"trim":[0.1,0.9],"jitter":0.08,"seed":3}
```

Cubic paths have `steps` per span. Use `closed:true` without a repeated endpoint for a loop. Open curves include the ends by default. `jitter` varies spacing and `trim` selects arc fractions. Local +Z follows the horizontal tangent unless `align:false`. `offset` goes sideways. Curve fields receive `uv` as [fraction, distance along path, 0]. `scaleField` multiplies scale and `warp` computes an absolute point before offset and spacing.

Keep 1–200,000 surviving instances on one static upright native shape with equal X and Z object scales. Use explicit copies for individual animation or collision. Settle other objects before adding visible instance sets. Use `"physics":{"body":"none"}` on decorative sets in dynamic scenes. `sw analyze` reports the surviving count. Static GLB export shares geometry between rows, though distinct tints can multiply material records.

### Geometry inspection by coordinate system

| Question | Tool and interpretation |
| --- | --- |
| Which features survive at this step? | `sw mesh` uses authored cage coordinates. Inspect counts, names and adjacency before changing indices. |
| Where could I attach a part? | `sw sample` gives seeded area samples on centered local geometry. `sw query` checks a world point against a named subtree at rest, including instances. It returns the nearest triangle and its instance, interpolated and geometric normals, UV, distance and other measurements. |
| How thick is this wall? | `sw query` estimates thickness toward the next hit along the negative interpolated normal. Inspect `closed` and `inside` first. Thickness or inside can be null on unsuitable geometry. |
| How costly is this mesh? | `sw analyze` gives compiled mesh bytes and per-mesh counts. Analytic primitives and GPU buffers can add cost beyond that figure. |
| Why does the rendered edge differ? | Analytic primitives are tessellated for CPU queries. Render-time displacement can change the silhouette beyond the measured base. Compare the geometry with a camera view, a normals pass and a traced crop. |

## Materials and textures

Start with the part at the correct physical scale under a readable light. Put highlights where they describe curvature. Once the silhouette and contact look right, add variation at three scales. Shape the major breaks as geometry, give middle-scale detail a material or height field, then add fine roughness and normal variation that survives the camera footprint. Check a close-up and the actual shot. Too much noise at one scale makes unrelated materials look alike.

### Material structure

Assign `"material":"glaze"` for a reusable definition or use an inline object. Edit a shared material with `{"op":"material","name":"glaze","roughness":0.35}`. An object's top-level `color` overrides the material color. Inspect the binding with `sw analyze` if changing a material has no effect.

| Control | Interpretation |
|---|---|
| `base` | Optional starting model. Built-ins include `plastic`, `matte`, `metal`, `chrome`, `rubber`, `glossy` and `glass`. Explicit values and procedural fields give finer control. |
| `color`, `metallic`, `roughness` | sRGB base tint, metallic fraction and highlight width. Separate color variation from roughness variation. A polished dark surface needs something bright to reflect. |
| `emissive`, `sampleEmission` | Linear RGB radiance and inclusion in the direct-light sampler. Enable sampling explicitly for a custom WGSL emitter. |
| `transmission`, `ior` | Refraction through a wound, closed body with a real index of refraction. Use a white base to avoid tinting twice. |
| `translucency` | Backlighting through a thin two-sided surface such as a leaf, sheet of paper or fabric shade. |
| `scatter` | Simple random-walk distance in meters within a closed body. For measured media use the coefficient model below. |
| `coat` | One secondary dielectric highlight over an opaque substrate. Set `weight`, `roughness` and `ior`. |
| `channels` | Typed field expressions that set properties locally. They run after texture evaluation. |
| `shader` | A WGSL surface function. Choose this or `channels` on a given material. With maps, call `material_surface(pt,base)` inside the function to include them. |

Scalar field channels include `metallic`, `roughness`, `transmission`, `ior`, `opacity`, `coat`, `coatIor`, `coatRoughness`, `anisotropy`, `abbe`, `filmNm`, `filmIor` and `scatterAnisotropy`. Vector channels include `color`, `emissive`, `normal`, `tangent`, `conductorEta`, `conductorK`, `absorption` and `scattering`. `height` is a special local scalar channel in meters.

For brushed metal, choose a tangent and anisotropy from −0.99 to 0.99. Reversing the sign swaps the two roughness axes. The tangent is a world direction projected into the surface, with mesh U as the default. Positive `conductorEta` with `conductorK` uses the complex index on the metallic part of the surface. For thin films on a coat, supply `channels.filmNm` in nanometers and optionally `filmIor`. Use a smooth thickness field. A visible interference pattern often needs more samples.

**Material mix fragment** — Apply with two existing named, opaque source materials and a scalar field. Weight zero selects A and one selects B.

```json
{"op":"material","name":"worn","mix":{
  "a":"paint","b":"bare","weight":{"field":"wear"},"mode":"lobes"}}
```

`parameters` is the default mode. It interpolates property values. In `lobes` mode the path tracer samples an entire input per event, so a rough and a glossy highlight can stay distinct. Expect more variance. Raster and diagnostic views blend parameters. A mix can use compatible opaque materials with constants, fields, coats and nested mixes. Keep image maps, WGSL strings, transmitting or scattering materials and animated input parameters outside the mix. Avoid cycles.

### Choose a relief method

| Goal | Property | Consequence |
|---|---|---|
| Add fine shading to a field | `channels.height` with optional `heightStep` | Central differences change the shading normal. The default half-spacing is 0.0001 m. Use local position and a short scalar expression, up to 128 instructions. Choose either this channel or `channels.normal`. |
| Add relief from an image | `textures.height` and `imageBump` | The amplitude is in meters. For a height map the default bump is 0.001 m unless the map already drives physical displacement. Set `imageBump:0` to disable. |
| Change the outline, contact shadows or reflections | `displacement` on a material | Adaptive tessellation creates real triangles for raster and path tracing. Bounds, collision and geometric verification still use the base shape. |
| Change the physical model or bake its shape for further editing | A geometry modifier, cage operation or authored mesh | Geometry is available to downstream modeling operations. Reinspect the resulting bounds, surface and placement. |

Physical displacement moves the surface by `scale × (value − midlevel)` meters. Use a local scalar `field` or omit it to read `textures.height` from the original image. The default midlevel is 0.5. A zero-to-one height map centered on 0.5 displaces in both directions. A sine spans −1 to 1, so a midlevel of −1 lifts every crest above the base.

- `pixelSize` is the target projected edge length in pixels, default 4. Smaller values add triangles. Use `levels` to cap refinement passes, default 6, maximum 12. Set `maxTriangles` per surface, default 524,288 with an upper limit of 1,000,000.
- Shared edges split together. Coincident seam vertices share averaged displacement. Check for folds, disconnected surfaces and visible steps at UV boundaries. A displaced plane has open edges. Model a rim or use a closed base where thickness is visible.
- Moving views, moving objects and instancing use a stable refinement level. Omitted levels can be capped to fit the budget. Explicitly excessive requests fail. Split unwieldy source meshes or reduce levels. Keep deformation, skinning and cloth off the same surface.
- Physical image height reads up to 67,108,864 pixels per surface before any shading-map reduction. A geometry-only height source does not need to occupy GPU texture pages. Combining it with a positive `imageBump` reuses detail in shading, so check that it does not double the effect.

**File `ripple.ops.ts`** — Physical waves and separate shading grain. The crest height is 6 mm. The copper-colored top is intentionally an open sheet.

<!-- sw-file ripple.ops.ts -->

```ts
import { add, program } from "scenewright/scene"

const brushed = `
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
  var s = base;
  let p = pt.local * vec3f(360., 360., 2800.);
  let w = sw_filter_width(pt.localDx * vec3f(360.,360.,2800.),
                          pt.localDy * vec3f(360.,360.,2800.));
  let grain = filtered_fbm3(p,w,4);
  s.roughness = clamp(0.21 + 0.24 * grain, 0.15, 0.55);
  s.color *= 0.86 + 0.18 * grain;
  return s;
}`

export default program(
  {op:"field", name:"wave", expr:{sin:{mul:[215,{length:"position"}]}}},
  add("panel", {
    shape:{kind:"plane",size:[0.18,0.13]}, place:{on:"backing"},
    material:{color:"#bb7845",metallic:0.82,shader:brushed,
      displacement:{field:{field:"wave"},scale:0.003,midlevel:-1,
                    levels:8,pixelSize:4,maxTriangles:150000}}
  }),
  add("backing", {
    shape:{kind:"box",size:[0.18,0.012,0.13],radius:0.002},
    material:{color:"#46332b",roughness:0.43}
  }),
  {op:"world",ground:{color:"#978e82"},sun:{azimuth:-110,elevation:17,size:5,intensity:3}},
  {op:"camera",name:"main",target:"panel",azimuth:23,elevation:31,fill:0.75,fov:27},
  {op:"render",camera:"main",engine:"pathtrace",samples:16,size:[960,540]}
)
```

```sh
sw check ripple.ops.ts
sw new ripple.scene.json
sw do ripple.scene.json -f ripple.ops.ts
sw view ripple.scene.json --looks front,right,top,persp --clay --size 960x540 -o out/ripple-looks.png
sw check ripple.scene.json --pathtrace
sw view ripple.scene.json --pathtrace --size 960x540 --samples 16 -o out/ripple.png
```

### Surface hooks and pixel footprints

Use a TypeScript template string to write multiline WGSL. In a `surface(pt: SurfacePoint, base: Surface) -> Surface` function, start with `var s = base;`, change the desired properties, and return `s`. A material hook runs at each hit. Keep it bounded, use finite math and normalize modified normals.

- `pt.local` sticks to the object, `pt.world` stays aligned between objects, `pt.uv` follows the mesh. `pt.normal` and `pt.view` give shading orientation. Object-space gradients can be transformed with `object_turn` before using `bump`. Check normal orientation with `--pass normals`.
- `pt.localDx/Dy`, `pt.worldDx/Dy` and `pt.uvDx/Dy` stand for pairs of fields, e.g. `pt.localDx` and `pt.localDy`. `pt.footprint` estimates the major width in world meters. Scale the derivatives by the same frequencies as the coordinates. Use `sw_filter_width` and `filtered_noise2`, `filtered_noise3`, `filtered_fbm2` or `filtered_fbm3`. `filtered_roughness(r,variance)` adds unresolved slope variance.
- For maps call `material_image(pt)` to read the base image, `material_surface(pt,base)` to apply all channels, or `material_image_grad(pt,local,local_normal,uv)` for a shifted lookup retaining the footprint. `material_image_at(local,local_normal,uv)` lacks derivatives and reads full detail. Avoid it for distant patterns.
- Procedural fields can filter noise, fractal noise and locally linear sine/cosine phases. Sharp cutoffs after filtering can restore aliasing. Inspect a motion strip for swimming, crawling edges and shimmer.

### Images, PBR registration and UDIMs

A single `image` on a material multiplies its tint. Use a white tint for the image's own colors. Use a `textures` set instead when combining several matched maps. Move a legacy image to `textures.baseColor` before adding more channels. Paths point to local image files beside the document or in its asset subfolders.

**Asset-dependent fragment.** Supply these maps first. Each `<UDIM>` expands in a filename. For one repeating texture remove the token and use the actual single filenames.

```json
{"op":"material","name":"stone","imageMap":"uv","imageSize":[1,1],
 "textures":{
   "baseColor":"maps/color.<UDIM>.png",
   "normal":"maps/normal.<UDIM>.png","normalY":"up","normalScale":0.8,
   "orm":"maps/packed.<UDIM>.png","occlusionStrength":0.45,
   "height":{"file":"maps/packed.<UDIM>.png","channel":"a"},
   "maxSize":4096,"priority":1
 },
 "displacement":{"scale":0.003,"midlevel":0.5,"levels":6,"pixelSize":4}}
```

| Map | Data contract |
|---|---|
| `baseColor` and `emissive` | sRGB color images. Color filtering uses premultiplied linear texels. A mapped emissive material can also illuminate the scene. |
| `roughness`, `metallic`, `occlusion`, `height` | Raw scalar. A filename reads red. `{"file":"m.png","channel":"g"}` selects a named channel from `r g b a`. |
| `orm` | Occlusion, roughness and metallic in RGB. Choose packed ORM or the individual slots. A height channel can share alpha. |
| `normal` | Raw tangent-space RGB, mapping 0…1 to −1…1. Use `normalY:"down"` for a flipped green channel. `normalScale:0` disables it. Check mirrored UVs and seams. |

Use lossless PNG for scalar data and normals. The decoder also supports JPEG and WebP. Linear data bypasses premultiplication and sRGB conversion. A file used as both color and data needs two filtered versions. Registered channel swizzles can share a read. Preserve 16-bit detail where a low-amplitude height field would otherwise show banding.

`imageMap:"box"` projects from three axes and blends by surface orientation. `imageSize` is a single period or [width,height] in meters. Match the physical aspect ratio. For `"uv"` the units are UV fractions. Use UV for labels and measured atlases. UDIM requires UV mode. A unit cell starting at integer (u,v) uses `1001 + u + 10v`, with u from 0 through 9, v upward and tile numbers 1001–1999. A sparse set can mix image dimensions. Filtering clamps at tile borders. Leave padding. A missing shading tile produces a magenta sample. Missing data needed to displace geometry raises an error.

### Texture memory planning

```sh
sw textures study.scene.json
sw textures study.scene.json --budget-mib 256
sw textures study.scene.json --limit 8192
```

The first project uses fields and therefore needs no image sheets. On a mapped project, read `sheets[].maps[]` for the file, source width and height, resident size, page count, mip count and tile number. Compare `bytes` with the target memory. The flags model a different budget or physical dimension limit without modifying the document.

1. Native dimensions are retained by default. The shared physical sheet holds its directory, individually addressable pages with a one-texel border and smaller mip levels. Both renderers filter along the footprint using up to eight trilinear taps. Selected levels remain resident throughout the shot. Plan for memory at load time.
2. Set `{"op":"render","textureBudgetMiB":512}` for a fixed sheet budget. The default is 1024 MiB, range 1–2048. Keep critical maps pinned by omitting `priority`. A pinned set that exceeds the budget raises an error.
3. Set `textures.maxSize` to choose the first mip small enough to fit a known long-edge ceiling. Add `textures.priority` from 0.0625 to 16 for automatic reductions. Priority 2 targets twice the linear resolution of priority 1 under pressure. Each map still steps by whole mips.
4. The sheet accepts up to 32,768 source records, with practical capacity determined by bytes and device limits. The per-image limit is 134,217,728 pixels and 65,535 per edge. A native sheet uses at most 16,384 texels per edge, subject to the device. Web export plans for 8192. Budget extra host memory for decoding, staging, geometry and render targets. A reduced resident resolution can still require over 1 GiB of temporary memory when decoding a large source.

For a high-resolution failure, inspect the largest resident map, separate color from data uses, remove duplicate sources and unnecessary bumps, cap noncritical sets, then compare the shot at delivery size. Re-run `sw textures` and the actual render after changing the budget.

### Generate and verify two tiles using only SW

**File `tile.ts`** — Two frames of a small image kernel become two independent color sources. `sw frame` writes display PNGs suitable for this color demo. When authoring raw numeric maps, verify the stored channel values separately to avoid a display transfer curve in your data.

<!-- sw-file tile.ts -->

```ts
import { image, video, wgsl } from "scenewright/std"

export default video({size:[512,512],fps:2,duration:1}, () =>
  image(wgsl`
    fn image(uv:vec2f, t:f32) -> vec4f {
      let base = select(vec3f(0.02,0.18,0.17),vec3f(0.29,0.07,0.03),t>0.25);
      let rings = abs(fract(12.0*length(uv-0.5))-0.5);
      return vec4f(mix(base,vec3f(0.73,0.54,0.27),1.0-smoothstep(0.03,0.08,rings)),1.0);
    }`)
)
```

**File `print.ops.json`** — One flat quad spans two UV cells, including a seam through both triangles.

<!-- sw-file print.ops.json -->

```json
[
  {"op":"add","path":"print","position":[0,0.1,0],
   "shape":{"kind":"mesh","positions":[[-0.2,-0.1,0],[0.2,-0.1,0],[0.2,0.1,0],[-0.2,0.1,0]],
    "triangles":[[0,1,2],[0,2,3]],"uvs":[[0,0],[2,0],[2,1],[0,1]]},
   "material":{"imageMap":"uv","textures":{"baseColor":"tile.<UDIM>.png","priority":1}}},
  {"op":"camera","name":"main","target":"print","azimuth":12,"elevation":5,"fill":0.76},
  {"op":"render","size":[960,540],"camera":"main","textureBudgetMiB":32}
]
```

```sh
sw check tile.ts
sw frame tile.ts --frame 0 -o tile.1001.png
sw frame tile.ts --frame 1 -o tile.1002.png
sw new print.scene.json
sw do print.scene.json -f print.ops.json
sw textures print.scene.json
sw textures print.scene.json --budget-mib 4
sw view print.scene.json --looks front,right,top,persp --clay --size 960x540 -o out/print-looks.png
sw check print.scene.json
sw view print.scene.json -o out/print.png
```

Expect teal on the left, rust on the right, gold rings on both. The two 512² maps fit at source size under the authored 32 MiB budget. In the 4 MiB preview both drop to 256². Only the plan changes. To commit that budget to the scene, run `sw do print.scene.json '{"op":"render","textureBudgetMiB":4}'` and compare the same close-up. Include both PNGs if you move the scene.

## Light transport

### Build the lighting from the shot

1. Establish an environment that gives the subject something to reflect. Start with a soft directional gradient or a measured panorama. Place a bright patch where the shape needs a contour. Dark regions let polished edges separate.
2. Add the key light. `world.sun` specifies where light comes **from**. Azimuth 0 faces +Z and 90 faces +X. Elevation is degrees above the horizon. `size` is an angular diameter in degrees for traced soft shadows. Try about 0.5 for crisp sun or 3–6 for softer shadows. Use a lower elevation for grazing textures. A low sun produces long shadows, so extend the receiver beyond the framing.
3. Set `ambient.sky`, `ambient.ground` and `ambient.intensity` for broad fill, or set `environment`. Turn down fill if all surfaces read equally bright. `world.lighting` provides starting points `studio`, `soft`, `sunset` and `night`. All can be replaced by authored illumination.
4. `ground:true` catches shadows, `false` omits the implicit floor, and an object such as `{"color":"#958777","roughness":0.57}` supplies a visible floor. Use explicit geometry when the floor needs a procedural surface, joints, elevation changes, a visible edge or local modeling. Avoid coincident surfaces. `background` sets a flat background when no environment backdrop is drawn.
5. Tune broad light and exposure using unclipped highlights before applying lens effects. For thin emitters, small light pools and glass, compare at least one reference-traced crop with the actual background and receiver.

### Environment sources and emitters

Give `world.environment` exactly one source. When patching from one kind to another clear the old source with `null` in the same operation.

| Source | Meaning |
|---|---|
| `image` | Equirectangular panorama. Radiance RGBE `.hdr` retains radiance above 1. PNG, JPEG and WebP decode from sRGB. The environment loader does not read EXR. |
| `field` | Return a linear RGB vector. `position` is the unit direction. Vary it by height, dot products with light directions or time. |
| `shader` | Supply WGSL such as `fn radiance(d:vec3f,t:f32)->vec3f { return vec3f(max(d.y,0.0)); }`. |

The center looks toward +Z, the top toward +Y. Positive `rotation` turns toward +X. Environment intensity and ambient intensity multiply. An explicit sun adds energy. Check for double sunlight if the source already has a bright sun. `backdrop:false` keeps the lighting but hides the map from the camera. It defaults to true on a standalone scene, false on a transparent film layer. Directional fields and shaders sample into a 2:1 map each frame, default width 1024. Choose a multiple of 64 from 64 to 8192. Small bright sources can disappear below a texel or contribute high variance.

A material with positive `emissive` or a vector `channels.emissive` can light a traced scene. Shape an area source as actual geometry and orient it to the subject. Use `sampleEmission:true` for a shader-only lamp and `false` for weak decorative emitters that should remain visible without joining the direct sampler. Many separate emissive instances increase the sampling cost.

### Glass and transmitted sunlight

Build closed shells, keep thickness positive and check winding. Do not intersect two glass walls or leave duplicate surfaces. For a hollow vessel use a lathe profile that goes up the outside, across the rim and down the inside. Given a valid container named `cup/body`, this operation fragment constructs the matching water mesh.

```json
{"op":"fill","path":"cup/water","container":"cup/body","level":0.7}
```

`level` ranges from 0 to 1. `gap` and `meniscus` are in meters. The default liquid is clear water. Give the camera something to see through the glass, including edges behind it, a patterned base and a light reflected in the rim. The tracer supports up to eight nested closed media with an exterior camera. Simple glass shots often need 16 or more bounces.

**Independent experiment `02-optics.ops.json`** — Apply after the first batch on a separate document. This keeps the quickstart scene unchanged for the fitting and film examples. The numerical spectra in this chapter illustrate input formats. Substitute measured curves for actual material or instrument work.

<!-- sw-file 02-optics.ops.json -->

```json
[
  {"op":"material","name":"tint","base":"glass","color":"#ffffff","roughness":0.018,
   "ior":1.49,"channels":{"absorption":{"spectrum":[[390,8],[480,3],[550,2],[680,19]]}}},
  {"op":"set","path":"orb","material":"tint"},
  {"op":"world","environment":{"width":512,"backdrop":false,"intensity":1.4,
    "field":{"mix":[[0.12,0.115,0.11],[1.20,1.28,1.36],
                     {"smoothstep":[-0.2,0.7,{"y":"position"}]}]}},
   "sun":{"azimuth":-42,"elevation":45,"size":3,"intensity":2.2}},
  {"op":"camera","name":"close","position":[0.17,0.17,0.52],"lookAt":"orb",
   "sensorMm":[36,24],"focalLengthMm":60,"aperture":8,"apertureBlades":9,"focus":"orb"},
  {"op":"render","engine":"pathtrace","camera":"close","samples":32,"bounces":16,
   "caustics":{"radius":0.0015,"photons":65536},"denoiseStrength":1}
]
```

```sh
sw new glass.scene.json
sw do glass.scene.json -f 01-study.ops.json
sw do glass.scene.json -f 02-optics.ops.json
sw view glass.scene.json --looks front,right,top,persp --clay --size 960x540 -o out/glass-looks.png
sw check glass.scene.json --pathtrace
sw view glass.scene.json --at 1 --pathtrace --size 960x540 --samples 16 -o out/glass.png
```

Look for a refracted horizon, increasing tint along long paths and a concentrated patch of light on the plinth. Ordinary shadow connections account for interface loss and absorption along a straight segment. `render.caustics` adds a separate estimator for **refracted sunlight on diffuse receivers**. Reflective caustics, glossy reception and light focusing from a finite lamp or panorama remain outside this estimator.

- `radius` sets the receiver grid pitch in meters. Start around two or three projected pixels on the receiving surface. Increase it for a smoother but wider pool.
- `photons` sets the total beam count per frame, 1,024–2,097,152, default 262,144. Halving pitch can take about four times the photons for similar noise. Changing camera samples leaves this budget unchanged. Increase the correct budget when diagnosing speckles.
- The grid is fixed over the shutter interval. Very thin or curved receivers, large scenes with many separated focusing objects, or grazing angles can show lost energy or seams. Disable with `{"op":"render","caustics":null}` for a comparison.

### Tabulated spectra and sensor curves

Use `{"spectrum":[[wavelengthNm,value],…]}` as the value of a supported material channel. Supply 2–512 increasing pairs from 250–2500 nm. Values are linear. Avoid duplicate wavelengths after conversion to 32-bit float. The example curves are synthetic.

| Quantity | Input |
|---|---|
| Surface tint and emission | `channels.color` in 0–1, `channels.emissive` as radiance |
| Absorption and interior scattering | `channels.absorption` and `channels.scattering` in inverse meters |
| Dielectric indices | `channels.ior`, `coatIor` and `filmIor`. Use a measured index table or a positive `abbe` with the d-line index for a Cauchy approximation. |
| Conductors | `channels.conductorEta` and `channels.conductorK` for the real and imaginary components |
| Illumination | `world.sun.spectrum` is an array of pairs relative to the sun's color and intensity. |
| Camera | `render.sensorResponse` has three sensitivity arrays. Each channel is normalized to unit integral. |

**Optional batch fragment** for any traced setup

```json
[
  {"op":"world","sun":{"spectrum":[[360,0.55],[510,1.0],[650,0.89],[750,0.76]]}},
  {"op":"render","sensorResponse":{
    "red":[[480,0],[540,0.13],[620,1],[725,0]],
    "green":[[420,0],[510,0.75],[540,1],[640,0]],
    "blue":[[370,0],[460,1],[520,0]]}}
]
```

Material and sun curves interpolate linearly and hold endpoints. Include zero endpoints for narrow spectral sources. Sensors have zero response outside their interval. Clear the camera curves with `"sensorResponse":null`. A custom surface can read `sw_wavelengths()` for a three-component packet and `sw_wavelength()` for a scalar wavelength. Ray directions can change across dispersive paths. Raster previews use representative wavelengths. RGB maps, fog, environment, indirect cache and photon cache retain RGB approximations. Treat the result as a rendering model. It does not calibrate a physical camera, polarization or fluorescence.

### Interior scattering and atmosphere

For an absorption-only glass interior, transmittance through thickness d follows `exp(−σa × d)`. Estimate σa as `−ln(T)/d` after removing interface loss. A scattering interior also redistributes directions. This material fragment specifies the scattering and absorption coefficients in inverse meters.

```json
{"op":"material","name":"translucentSolid","color":"#eab984","ior":1.42,
 "channels":{"scattering":[330,460,690],"absorption":[7.5,37,128],
             "scatterAnisotropy":0.48}}
```

Use a single closed dielectric with a consistent outward surface. Omit scalar `scatter`, coat, metallic, transmission and translucency in this mode. Anisotropy near zero scatters uniformly, positive values favor forward travel. The tracer samples the coefficients at entry, then holds them constant. Unscattered paths preserve refracted direction. After collisions the exit location comes from the walk and the angular exit is diffuse. A 128-interaction cap can darken very dense solids. Test thickness, edge glow and shadows independently.

For atmospheric scattering choose one bounded `world.volume` or `world.fog`. Clear the previous one when switching. A volume fragment follows.

```json
{"op":"world","volume":{"center":[0,1,0],"radius":8,
 "scattering":0.03,"absorption":0.01,"anisotropy":0.25,
 "field":{"noise":{"mul":["position",2]}}}}
```

The two scalar coefficients are nonnegative, sum to extinction and must have a positive sum. The volume occupies a sphere, and the optional density field multiplies both by a value in 0–1. Alternatively supply `shader` with `fn fog_density(p:vec3f,t:f32)->f32`. The phase parameter must lie strictly between −1 and 1. Keep density features wider than the sampling scale. Shadow segments and free flights use bounded sampling, so very narrow spikes may be missed. Legacy `fog` also supports `density` and `color`. Inspect haze with direct light, a backlit silhouette and a dark background. A strong indirect clamp can remove real energy.


## Direct a native shot

Use `sw direct` before animating a native camera by hand when the subject moves, crowding threatens its silhouette, or a light setup is hard to judge. Name the object or group that must remain legible. On a still, start with a single command. For an animation, put timed goals into a brief. Keep the original until you have checked the proposal.

```sh
sw examples show rig.ops.json > rig.ops.json
sw examples show direct.json > direct.json
sw new shot.scene.json
sw do shot.scene.json -f rig.ops.json
sw direct shot.scene.json --subject arm --lighting studio -o candidate.json
sw direct shot.scene.json -f direct.json --details -o track.json > report.json
sw do shot.scene.json -f track.json --dry-run
sw do shot.scene.json -f track.json
sw view shot.scene.json -t 1 -o check.png
```

Use one proposal at a time. The command writes a JSON report to stdout and, with `-o`, saves a new array of ordinary operations. It refuses to overwrite a file. Without `-o` the report includes the operations. Use `--details` for per-time checks, sightline blockers and full operations. `--strict` exits with failure after reporting missed goals. Applying the proposal creates a new camera and selects it for the whole scene, replacing any shot list while preserving previous cameras. Save or copy the original if you need the cuts. For TypeScript, put the shared operations in an exported script, materialize them with `sw do shot.scene.json -f build.ops.ts`, then use `studio().use(ops).edits('./track.json')` in the film.

```json
{
  "subject": "arm",
  "fill": 0.72,
  "visibility": 0.9,
  "anchor": [0.4, 0.5],
  "azimuth": -25,
  "elevation": 20,
  "sweep": 65,
  "fov": 35,
  "samples": 9,
  "grid": [64, 36],
  "beats": [
    {"at": 1, "fill": 0.8, "azimuth": 0},
    {"at": 2, "azimuth": 25}
  ],
  "lighting": "studio",
  "lightFrames": 2,
  "lightSamples": 4
}
```

- `subject` names a native object or subtree. Beats inherit earlier values. Use increasing absolute seconds inside the duration. The subject changes on the beat. For a continuous move, use a common parent as the subject and change the angle or framing. A cut list remains the better fit for abrupt changes of viewpoint.
- `fill` is the preferred projected framing limit around the subject center, from 0.1 to 0.98. `anchor` sets the center on screen from top left, default [0.5, 0.5]. Fitting keeps a margin and may reduce fill near an edge. `azimuth` and `elevation` are preferred angles in degrees. `sweep` allows 0 to 180 degrees of search to either side. Zero locks azimuth. `fov` is vertical in degrees. `camera` optionally names the new camera.
- `samples` sets the search density, 2 to 128 for animation. The planner adds beats, measures the proposed camera between search times, and balances visibility against camera speed and changes of speed. It tracks a centered single subject using native motion. `grid` sets the ray grid. Increase it for small details. Visibility estimates use opaque pinhole geometry, ignoring glass, lens effects and the implicit ground.
- `lighting` defaults to `keep` for a CPU-only search. Choose `studio`, `soft` or `dramatic` to compare the existing light against camera-relative keys, ambient fill and a metered exposure adjustment in rendered previews. The scene's renderer is used. `lightFrames` sets 1 to 8 sampled times, default 2 for animation. `lightSamples` sets 1 to 256 samples for path tracing, default 4. The original lighting stays if it scores best.
- Check `passed`, `before`, `after` and `suggestions`. The pass checks subject projection, conservative frame containment, anchor error within 0.07 and `visibility` (default 0.85). The lighting loss measures subject tone, tonal span, silhouette contrast and clipping. Lower is better. A pass covers sampled geometry only. Inspect actual frames for opaque foreground objects, shadow placement, readability and whether the motion serves the story.

## Cameras and shots

Start with physical scale, a desired point of attention and a frame boundary. Decide where the viewer stands before choosing a focal length. Moving the camera changes perspective. Changing focal length at a fixed position changes the field of view. Use a low viewpoint and a distant stand for compressed trackside perspective, or a close wide view for a stronger near-to-far size difference.

### Two rig styles

| Rig | Construction | Behavior |
|---|---|---|
| Orbit | `{"op":"camera","name":"orbit","target":"orb","azimuth":25,"elevation":12,"distance":0.48,"fov":32}` | The camera travels with the target. Use `fill` for initial auto-framing of named bounds or set `distance` explicitly. A coordinate target needs a distance. |
| Fixed stand with optional dolly | `{"op":"camera","name":"stand","position":[0,0.18,0.55],"lookAt":"orb","fov":32}` | The camera pans from a stand. A `travel` vector or vector track adds world-space translation to `position`. |

A target can be an object or group path, a list of paths, a point or a keyed point. For named paths the center of the drawn descendants' bounds moves with them. `targetOffset` shifts the aim in world meters. Positive `damping` applies tracking lag in seconds. Test reversals and rapid crossings. Ordinary scene tracks accept `"inOutCubic"` or `"inOutSine"`. The `"smooth"` easing used in some character clips does not work on a camera track.

- `fill` fits initial framing. `frameFill` from 0.01 to 1 widens the vertical angle over time to keep specified subject bounds within a fraction of the frame. The authored angle is the lower bound. Optional `zoomRate` limits degrees per second. The rig can anticipate a fast approach. Check `depth` separately. Zoom cannot recover a subject behind the eye.
- `fov` is vertical in degrees. Choose it or `focalLengthMm`, which can animate. `sensorMm:[36,24]` is the physical lens default. The output crops the sensor symmetrically to its aspect. For 16:9 the active height is 20.25 mm. Vertical angle in radians is `2 × atan(activeHeight / (2 × focalLength))`. Traditional FOV cameras assume a 24 mm active height unless a sensor is supplied.
- `aperture` is the f-number. The pupil is circular unless `apertureBlades` is 3–64. `focus` takes a path, a distance in meters or a keyed distance. It defaults to the target. A larger f-number puts more depth in focus. For an artistic approximation use `blur` as a fraction of frame height. Judge optical blur in the tracer.
- `render.exposure` multiplies brightness. Setting `iso` on the camera opts into photographic relative exposure and requires `aperture` and `shutterSeconds`. Gain is `exposure × (iso/100) × shutterSeconds × 1024 / aperture²`. ISO 100, f/4 and 1/64 s give unit gain. Lighting units are relative.
- `render.shutter` is a fraction of a frame. 0.5 at 24 fps exposes 1/48 s. Camera `shutterSeconds` overrides it. Exposure starts at the frame time and runs forward. Use `motionSubsteps` from 1–32 to resolve curved motion, fast nested rotations and rapid camera motion. Keep the rotation comfortably below 180° per sampling interval. Increasing this count does not increase physics or pose-cache sampling frequency.
- `rollingReadoutSeconds` adds top-to-bottom exposure delay on the native tracer. `readoutBands` controls scan groups, default 32. Start with a global shutter. Introduce readout only when it matches the intended camera. Coarse bands can cause visible steps. Direct TypeScript stages specify `rollingReadout` in frame intervals. Raster and web playback omit the scan.
- `render.lens` supports `balance:[r,g,b]`, `distortion`, `dispersion`, `bloom`, `vignette` and `grain`. Start with a clean picture, then add subtle post-processing. Positive distortion samples farther from the center. Lens processing follows tone mapping. Pinhole measurements exclude it.

### Switch cameras without a film

**File `02-cuts.ops.json`** — Start from a fresh copy of the quickstart operations. The camera changes at frame 24. The second camera has already traveled halfway along its move at that instant.

<!-- sw-file 02-cuts.ops.json -->

```json
[
  {"op":"camera","name":"rail","position":[-0.16,0.15,0.53],
   "travel":{"keys":[[0,[0,0,0]],[2,[0.16,0,0],"inOutSine"]]},
   "lookAt":"orb","sensorMm":[36,24],"focalLengthMm":57,
   "focus":"orb","aperture":8,"apertureBlades":7},
  {"op":"render","fps":24,"duration":2,"shutter":0.5,"motionSubsteps":4,
   "shots":[{"at":0,"camera":"main"},{"at":1,"camera":"rail"}]}
]
```

```sh
sw new cuts.scene.json
sw do cuts.scene.json -f 01-study.ops.json
sw do cuts.scene.json -f 02-cuts.ops.json
sw check cuts.scene.json --pathtrace --size 960x540
sw sheet cuts.scene.json --times 0.5,0.958333,1,1.5 --realtime --cols 2 --tile 360 -o out/cuts.png
sw review cuts.scene.json --realtime --frames 5 --around 0.15 -o out/review
sw render cuts.scene.json --realtime --shot 2 -o out/second.mp4
```

`render.shots` starts at zero. Give each subsequent shot an increasing time on a frame boundary inside the scene. Rigs share the scene clock. Use consistent shutter and readout settings across shots and keep their sum at most a frame. A cut resets temporal lighting history. Setting `render.camera` clears the shot list and setting `render.shots` clears the single camera. A CLI `--camera` override bypasses the sequence. `--shot` numbers start at 1.

For discontinuities inside one camera's own signals, declare frame-aligned `cuts:[1,3]` on that camera in a sufficiently long scene. The keys must still supply the changed view. Hold the previous pose through the last exposure before the cut. Pick one cut mechanism for a sequence. Keep cuts and large physical jumps separate so motion warnings remain meaningful.

## Animation and simulation

### Mechanisms, timed handoffs and collision checks

For machines, clocks or interacting objects, run `sw examples show mechanism.ops.ts > mechanism.ops.ts`. Import from `scenewright/mechanism`. Use `program(..., course.ops, latch.ops)` or `s.use(course.ops, latch.ops)`. Units are metres, seconds, kilograms and degrees, with +Y up.

```ts
import {mechanism, screw, drive, rolling, flight, gate, auditMotion} from "scenewright/mechanism";
const course = mechanism({
  name:"mill", start:[-.24,.065,0], radius:.012, mass:.012, count:8, duration:4, loop:true,
  cues:{crest:{phase:.25}, release:{after:"crest",offset:1.2}},
  steps:[
    screw("rise",[-.24,.365,0],{center:[-.29,0],until:"crest"}),
    drive("cross",[.19,.365,0],{seconds:1}),
    rolling("drop",[.27,.305,0],{until:"release"}),
    flight("jump",[.2,.145,.06],{seconds:.2}),
    drive("return",[-.24,.065,0],{until:4}),
  ],
});
const latch = gate({name:"latch",center:[-.025,.376,0],offset:[0,.043,0],
  size:[.01,.028,.044], period:4, rise:.12, hold:.12,
  times:course.events.filter(e=>e.name==="cross").map(e=>e.at+.5)});
auditMotion(course.runners,{obstacles:[...course.obstacles,latch.obstacle],strict:true});
```

* Supply **sphere centers**, including the final return to the starting point. Staggered runners share one route. `course.at(t,runner)` gives the analytical position, velocity, acceleration and active step. Use this for cameras, indicators and labels. Events mark step entry, including the seam. `schedule(cues,period)` resolves absolute seconds, fractional phases and relative offsets, rejecting missing and cyclic references.
* `rolling` solves a homogeneous sphere on a straight incline under gravity. Omit timing to inherit entry speed or provide `speed`. Specifying `seconds` or `until` solves the required entry speed. `flight` solves ballistic launch velocity to hit a target on time. Without timing it starts with zero vertical velocity. Use `bounce(name,to,{seconds})` after a fall to solve a fixed spherical bumper’s normal and restitution. Read `segment.rebound` and reject landings that require added energy. `funnel(name,to,{center:[x,z],turns,seconds})` prescribes a narrowing downward spiral inside a conical guide. Its final angle must match `turns`. Review cone clearance separately. `drive` and `spiral(name,to,{center:[x,z],turns,seconds})` prescribe constant speed. `lift` eases a carriage between stops with an empty return. `screw` uses a vertical rise and advances one pitch per runner. Pick sufficient radius and pitch.
* Inspect `course.segments` for `entryImpulse` in N·s and peak tangential drive force `peakForce` in N. Add `maxImpulse` or `maxForce` to reject impossible handoffs. Supply visible catches, launchers and supports for nonzero impulses. These tracks implement a prescribed motion plan. For unscripted impacts, `projectile({name,start,target,seconds,release,radius,mass})` emits a native dynamic sphere with CCD. Merge `worldPhysics` into world.physics. Collisions can alter the nominal arrival. `impact(a,b,normal,restitution)` solves the frictionless normal impulse between masses with velocities.
* `gearTrain({teeth:[24,12,18],module:.005,origin:[0,.1,0],duration:4,turns:3,loop:true})` computes center distances, external tooth phase, signed ratios and integer loop closure. `bearings` bends the train in XY. Optional `masses`, `load`, `ease:true` and `maxTorque` check disk inertia and reflected drive torque. `cradle({center:[0,.2,0],radius:.014,period:1})` solves the finite-amplitude pendulum length with ideal elastic transfer. `gate` and `seesaw` use peak `times`, `period`, `rise` and optional `hold`.
* Default `mechanism` checks **runner pairs only**. Call `auditMotion` explicitly for translating boxes, rail capsules and event contacts such as `required:[{a:"mill/runner0",b:"mill/return/left/1",at:3}]`. Use `strict:true` to fail on penetration or missed contact. It solves continuous minimum clearance on linear position keys. Spheres and obstacles must share a coordinate system and time window. Default tolerance is 10 µm. Check any custom assemblies and rotating parts separately. The audit does not cover rotating screws, tooth contact, textured spin, nonlinear parent transforms, unlisted accessories or native rigid-body dynamics.


Choose what determines the motion. Make a separate scene for each file labeled **complete batch** in this section. After saving the code block to the named file, run the following, substituting the appropriate filename and time.

```sh
sw new roller.scene.json
sw do roller.scene.json -f roller.ops.json
sw describe roller.scene.json --json
sw view roller.scene.json --at 1 --size 960x540 -o roller.png
sw check roller.scene.json
sw sheet roller.scene.json --size 960x540 -o roller-sheet.png
```

| Intent | Write | Inspect |
|---|---|---|
| Hit an exact pose at an exact frame | Keys or a time driver on the part or parent | Pose at that instant and adjacent frames |
| Maintain a mechanical relationship | Ordered `constraints` | World-space distances, angles and continuity |
| Keep a hand on a handle | Editable `rig.ik`, or a scripted contact lock | End-effector error in meters |
| Change a silhouette over time | `deform` cache or morph targets | Vertex order, normals and self-intersections |
| Let a mechanism react to a load | `physics` with joints, forces and motors | Contact, joint error and actuator effort |
| Catch an object with fabric | `cloth.twoWay` plus a dynamic rigid body | Strain, transferred impulse and first contact |
| Simulate many drops or strands | A TypeScript operation batch | Generator diagnostics before storing the result |

### Keys, drivers and sampling

Set `render.duration` in seconds and `render.fps`. Frame `i` samples `i / fps`. For a two-second shot at 24 fps the last output frame starts at 47/24 s. To hold a final pose, finish the motion before the cut. `place` solves initial placement. Parent moving parts under a common path to carry their relative transforms forward.

An ordinary animation signal replaces a constant in `position`, `rotation`, `scale`, `visible`, animatable material values or supported camera properties. For example, `"rotation":{"keys":[[0,[0,0,0]],[1,[0,120,0],"outCubic"]],"loop":"pingpong"}` turns and returns. Key times must increase. Each destination key's optional easing shapes the interval arriving there. Vector components interpolate independently. Endpoints hold outside the interval unless the track repeats or reverses after its last key.

- Use `linear`, `step`, `spring`, a cubic Bézier `[x1,y1,x2,y2]`, or combine `in`, `out` or `inOut` with `Quad`, `Cubic`, `Quart`, `Quint`, `Sine`, `Expo`, `Circ`, `Back`, `Elastic` or `Bounce`. Overshoot can violate a scale or material range.
- Set `loop` to `"repeat"` or `"pingpong"`. With repeat, match the end pose and velocity to the start for a seamless cycle. For a visibility switch use `"visible":{"keys":[[0,0],[0.5,1,"step"]]}`. Use a film opacity transition for a fade.
- `drivers` accepts expressions depending only on time, constants and compatible named fields. Drive `position` and `rotation` with vectors, `scale` with positive scalars or vectors, and `visible` with a scalar in [0,1]. Give each channel one source. Clear conflicting values or keys and any `place` controlling position. Set `"drivers":null` to remove the expressions. Example operation for the roller below, making its marker pulse

```json
{"op":"set","path":"cart/axle/dot","drivers":{
  "scale":{"add":[1,{"mul":[0.25,{"sin":{"mul":[6.283185,"time"]}}]}]}
}}
```

Drivers need a positive duration. SW samples them at `fps × motionSubsteps` and interpolates between samples. Set `render.motionSubsteps` from 1 to 32, default 4. Keep adjacent orientation samples less than 180° apart. Driver storage is capped at 16 million scalar components. Physics steps, rig sampling, fluid ticks and shutter integration have separate controls.

### Ordered constraints

Constraints operate in array order after composing the authored local pose with its parent's world transform. A later rule can change an earlier result. Reference objects by absolute scene path. SW validates missing references and cycles even when a rule has zero weight. Moving a target updates references. Copying a hierarchy retargets references internal to that copy.

Every rule accepts a scalar `weight` signal clamped to [0,1] and an inclusive `during:[start,end]` in seconds. Ease the weight at handoffs. Position blends linearly and orientation takes the shortest quaternion arc.

| `kind` | Behavior and arguments |
|---|---|
| `follow` | Put this origin at `target` plus optional `offset` in the target's scaled axes. |
| `copyRotation` | Copy the target orientation, with optional local Euler `offset` in degrees. |
| `aim` | Point local +Z at `target`, with optional target-space `offset` and `roll` in degrees. Check for changes of up direction near vertical. |
| `distance` | Maintain `meters` from `target` along the current connecting line. Coincident origins use +X. |
| `limit`, `limitRotation` | Clamp world translation or principal Y·X·Z Euler rotation between component-wise `min` and `max` vectors. |
| `twoBone` | Point local +Z along the first of two links toward `target`. Give `lengths:[upper,lower]` in world meters and a world-space `pole` point to choose the bend. Unreachable goals clamp. |
| `path` | Travel along a world-space polyline `points` by the `meters` signal, stopping at either end. `orient:true` aligns +Z with the segment. Densely sample bends to smooth changes in direction. |
| `roll` | Rotate around local X by traveled `meters` divided by `radius` in radians. `reverse:true` flips the sign. |

For `twoBone`, give the upper link a child at `[0,0,upper]`, `aim` that child at the same target and put its tip at `[0,0,lower]`. Keep scales at one. For collision response or actuator forces, use rigid joints.

**Complete batch** `roller.ops.json`. Share the exact distance curve between path and roll so a painted dot stays synchronized with travel. A cylinder starts along Y. Turn the geometry under the rolling X-axis group.

<!-- sw-file roller.ops.json -->

```json
[
  {"op":"add","path":"cart","position":[0,0,0],"constraints":[
    {"kind":"path","points":[[0,0,-1],[0,0,1]],"orient":true,
     "meters":{"keys":[[0,0],[2,2,"inOutSine"]]}}
  ]},
  {"op":"add","path":"cart/axle","position":[0,0.25,0],"constraints":[
    {"kind":"roll","radius":0.25,"meters":{"keys":[[0,0],[2,2,"inOutSine"]]}}
  ]},
  {"op":"add","path":"cart/axle/drum","rotation":[0,0,90],"color":"#355a72",
   "shape":{"kind":"cylinder","radius":0.25,"height":0.5}},
  {"op":"add","path":"cart/axle/dot","position":[0.25,0.15,0],
   "shape":{"kind":"sphere","radius":0.028},"color":"#efb342"},
  {"op":"camera","name":"main","position":[3.4,1.1,1.5],"lookAt":[0,0.25,0],"fov":28},
  {"op":"render","camera":"main","duration":2,"fps":24,"motionSubsteps":4}
]
```

### Vertex animation and skinning order

Attach `deform` to a `mesh` with fixed topology and UVs. Keep vertex order and the original mesh coordinate system in every frame. SW keeps the base mesh center as origin, interpolates point samples and recalculates area-weighted normals.

- `{"kind":"cache","rate":24,"frames":[…]}` contains a complete array of XYZ positions for each sample. Include an endpoint sample when interpolation should continue to the end of the scene.
- `{"kind":"morph","targets":{"bend":{"weight":{"keys":[[0,0],[1,1],[2,0]]},"deltas":[[1,[0,0.02,0]],[4,[0,0.02,0]]]}}}` displaces vertices 1 and 4 upward by 2 cm at peak weight. Indices start at zero. Sparse displacements add, and weights can be negative.
- The order is mesh deformation, bind-space corrective shapes, bone transforms, then object transform. A position track has a 64 MiB limit before encoding. Instances share geometry. Cloth owns its own position track, so leave `deform` off simulated fabric.

### Editable character rigs

**Complete batch** `reach.ops.json`. The root drives a weighted sleeve and a rigid end fitting. The hand is suspended from a joint, so its static floor-contact warning is disabled. Verify the hand position with the rig report and rendered views.

<!-- sw-file reach.ops.json -->

```json
[
  {"op":"add","path":"arm","position":[0,0,0],"rig":{
    "joints":[
      {"name":"base","offset":[0,0,0]},
      {"name":"elbow","parent":"base","offset":[0,0.5,0]},
      {"name":"tip","parent":"elbow","offset":[0,0.5,0],"influence":false}
    ],
    "ik":{"reach":{"chain":["base","elbow","tip"],"pole":[0,0,1],
      "target":{"keys":[[0,[0.45,0.7,0]],[2,[-0.45,0.7,0],"inOutCubic"]]}}}
  }},
  {"op":"add","path":"arm/sleeve","position":[0,0.5,0],"rigBind":{},
   "shape":{"kind":"tube","path":[[0,-0.5,0],[0,-0.2,0],[0,0,0],[0,0.2,0],[0,0.5,0]],"straight":true,"radius":0.042},
   "color":"#366766"},
  {"op":"add","path":"arm/hand","check":false,"joint":{"name":"tip"},
   "shape":{"kind":"sphere","radius":0.065},"color":"#cf6733"},
  {"op":"camera","name":"main","position":[1,0.83,2.5],"lookAt":[0,0.41,0],"fov":26},
  {"op":"render","camera":"main","duration":2,"fps":24}
]
```

Inspect `objects.arm.rig.ik.reach.maxResidual` and `at` in `sw describe reach.scene.json --json`. These give the largest solved miss in meters and its time. To change the goal, try

```sh
sw do reach.scene.json '{"op":"set","path":"arm","rig":{"ik":{"reach":{"target":[0.25,0.8,0]}}}}' --dry-run
```

Remove `--dry-run` to accept. A `rig` edit merges entries under `pose`, `controls`, `clips`, `ik` and `correctives` by name. `null` deletes a named entry or optional channel. Arrays, individual clips and tracks replace as units. In TypeScript, `editRig("arm",{ik:{reach:{target:[0.25,0.8,0]}}})` produces the operation.

1. **Rest pose.** Declare parents before children with parent-relative `offset` in meters. Joint rest and pose rotations accept Euler degrees or unit quaternions `[x,y,z,w]`. Pose translation adds to the offset and rotation follows rest orientation. A hinge such as `"hinge":{"axis":[0,0,1],"min":-95,"max":10}` restricts a local joint. Keep zero within its limits.
2. **Binding.** A shaped owner deforms itself. On a group, put `rigBind` on immediate shaped children and specify only a static local position for their transforms. Rotate, scale or constrain the containing rig. For rigid attachments use `joint` with `name` and optional animated `offset` and `rotation` in the joint frame. A mount supplies the transform in place of ordinary placement.
3. **Clips.** Start with `pose` and apply `layers` in order. A named clip consists of full `[time,pose,ease?]` keys starting at zero, using `linear`, `smooth` or `step`. Missing joints use rest. Add intermediate orientations for long spins. In a layer, `mode` is `"replace"` or `"add"`. `weight` can animate. A supplied `mask` maps joint names to weights, leaving unlisted joints untouched. Set `start` and `end` in scene seconds. Clip time is `(t-start)*speed+offset`, with optional `loop:"repeat"` or `"pingpong"`.
4. **Controls and IK.** Per-joint `controls` add Euler rotation and translation tracks with optional weight. IK runs last, in alphabetical control order. Use a consecutive parent-child chain. Targets and poles are rig-local vector tracks. To follow a moving scene path, convert its positions into rig coordinates and key the result. Two links solve analytically. Longer chains use FABRIK with `iterations` from 1 to 128, default 24. Check residuals after limits, partial weights and competing reaches.
5. **Sampling.** `rig.rate` defaults to frame rate times motion substeps, capped at 240 Hz. Increase for close or rapid contacts. Limits include 2,048 joints, 1,000 Hz, a million intervals, 64 million joint steps and 4,194,304 output rows across compiled motion.

To add a bulge near the elbow, apply this operation to the reach scene. The correction fades with angular error from the specified joint rotation. Use dense `shape.offsets` for per-vertex deltas on a non-flat indexed mesh.

```json
{"op":"set","path":"arm/sleeve","rigBind":{"correctives":{
  "flex":{"shape":{"center":[0,0,0.04],"radius":0.12,"delta":[0,0,0.012]},
          "driver":{"rotations":{"elbow":[-90,0,0]},"widthDegrees":45}}
}}}
```

### Scripted characters and contact locks

Use `sw doc scenewright/character` to look up the types for TypeScript operation files. Retain the generator when baking motion. SW saves sampled motion for `skin` and preserves editable controls for `rig`.

- `skeleton(joints)` builds a hierarchy. `fk(rig,pose)` returns joint frames. `transformPoint(frame,offset)` locates a fingertip or other attachment. `solveIK(rig,pose,{chain,target,pole})` returns `pose`, `residual` and `reached`. `orientJoint` sets a joint's world rotation subject to its hinge.
- `clip(keys,{loop:true}).sample(t)` samples a full pose. `blend(a,b,w,mask)` interpolates poses and `layer(a,delta,w,mask)` applies an additive change. `retarget(from,to,pose,{skull:"head"})` maps destination names to source names, adjusts bind orientation and scales translation by relative segment lengths. `retime(motion,[[0,0],[1,1],[2,1],[3,0]])` plays forward, holds and reverses. `remapMotion(from,to,motion,{names,times,scale})` combines both.
- For scripted skinning, define the skeleton in centered mesh coordinates. Envelopes run to the first child or `tail`, with `radius` controlling falloff. `influence:false` excludes a joint from binding. SW normalizes the strongest four influences. Edit `bindWeights(mesh,envelopes(rig))` and optionally call `smoothWeights(mesh,weights,iterations,strength)`. Supply one map per vertex of a non-flat mesh. `method:"dualQuaternion"` preserves twist volume better than `"linear"` at many joints.
- `bakeSkin(rig,motion,{duration:2,rate:60,weights})` produces a serializable `skin`. Use `poseWeight` to drive a corrective callback. `jointOperations(path,rig,motion,settings)` emits keyed groups for attached props. `poseMesh(mesh,skin,t)` evaluates CPU points. `skinned(mesh,skin,options)` creates a film-stage object. External model parts and instance sets cannot be skinned directly.

Resolve contacts after time and proportion changes. This **fragment** expects `rig`, a `motion(t)` callback and corresponding joint names. Add a probe for each limb. Supply a plane or `ground:false` for stationary holds in air. Inspect inferred anchors before locking them.

```ts
import { detectContacts, lockContacts, type Probe } from "scenewright/character"
const probes: Probe[] = [
  {chain:["hip","knee","ankle"],offset:[0,-0.09,0],pole:[0,0.4,1]}
]
const timing = {duration:2,rate:60}
const holds = detectContacts(rig,motion,probes,{
  ...timing,ground:0,height:0.025,speed:0.18,minimum:0.12,fade:0.06
})
const locked = lockContacts(rig,motion,holds,{
  ...timing,root:"pelvis",maxCorrection:0.09,follow:0.45,smoothing:0.075
})
```

Use `locked.sample` as the motion callback. Check `locked.errors(t)` in meters and `locked.correction(t)` over every stance interval. Edit `anchor`, `pole` or `orientation` as functions of time for a moving support. Incompatible reaches can still slide. This solve does not simulate balance or collisions.

### Groom and animate strands

**Complete batch** `fringe.ops.ts`. This small hanging groom uses deterministic root sampling, a downward guide and time-varying wind. A numeric guard rejects a solve with excessive segment stretch before any operation is returned.

<!-- sw-file fringe.ops.ts -->

```ts
import { groom } from "scenewright/character"
import { gridMesh } from "scenewright/stage"
import { add, program } from "scenewright/scene"

const tuft = groom(gridMesh([0.25,0.016], 4), {
  count:36, segments:8, sides:4, radius:0.0018, seed:5,
  guides:[[[0,0,0],[0,-0.17,0]]], taper:0.8, variation:0.1
})
const {deform, stats} = tuft.simulate({
  duration:1, rate:24, substeps:4, iterations:10,
  wind:t=>[0,0,1.2*Math.sin(6*t)], drag:8, damping:3, bend:15
})
if (stats.maxRelativeStretch > 0.04) throw Error("Reduce strand stretch")
export default program(
  add("stand",{position:[0,0,0]}),
  add("stand/post",{position:[-0.133,0.11,0],shape:{kind:"cylinder",height:0.22,radius:0.008}}),
  add("stand/rail",{position:[0,0.22,0],shape:{kind:"box",size:[0.28,0.018,0.02],radius:0.005}}),
  add("stand/tassel",{position:[0,0.22,0]}),
  add("stand/tassel/fibers",{...tuft.part,deform,color:"#14756b"}),
  {op:"camera",name:"main",position:[0.48,0.23,0.7],lookAt:[0,0.11,0],fov:21},
  {op:"render",camera:"main",duration:1,fps:24}
)
```

`groom(surface,options)` accepts a stage mesh. It distributes `roots` by triangle area and returns a centered tube mesh plus a compensating position in `part`. Keep that position. Root records include point, normal, UV, triangle and barycentric coordinates. `density(root)` gives an acceptance probability. `length` sets growth along the normal in meters, or multiplies the length of root-first guide polylines. A strand blends its three nearest guides. Use `clump`, `curl`, `turns`, `frizz`, `taper` and `variation`, or redirect each point via `comb(root,t,center)`. To bind fur, build in rig coordinates and pass one `weights` map per source vertex. SW interpolates binding at each root and adds `rigBind` to the part.

Choose one motion source.

- For art-directed sway, replace the simulated cache with `deform:{kind:"morph",targets:{wave:tuft.sway([0.03,0,0],{keys:[[0,0],[1,1]]})}}`.
- `simulate` pins root rings, integrates strand motion, projects segment lengths and resolves contacts with explicit `colliders`. Use `{kind:"sphere",center:[0,-0.08,0.04],radius:0.025}` or `{kind:"capsule",a:[-0.15,-0.08,0.04],b:[0.15,-0.08,0.04],radius:0.01}`. Centers, endpoints, air velocity and gravity can be time callbacks. `drag` couples to wind, `damping` reduces velocity and `bend` restores rest curvature.
- Supply `frame(time,root)` returning `{position,rotation}` with a unit quaternion for moving supports. Give gravity, wind and colliders in simulation space. The solver removes that support transform from the cache. Animate the support correspondingly via a rig or scene transform and regenerate when motion changes.

Inspect `stats.maxTipOffset` and `stats.maxPenetration` in meters, `maxRelativeStretch` as a fraction and `projections` as a contact count. Contacts are sampled and one-way. Strands can cross each other. The tubes are open-ended, with U from root to tip, and use ordinary mesh shading. Budget one million triangles per groom and one million vertex samples per simulated cache. A cache supports up to 480 Hz, 32 substeps, 64 iterations, 64 proxies and 16 million constraint visits. Reduce sides, segments, rate or duration to fit.

### Rigid motion and joints

For a still, `{"op":"settle","paths":["pieceA","pieceB"],"drop":0.02}` lifts each object 2 cm and settles it in order onto actual geometry. Use `physics` on a scene object for time-dependent collisions. A dynamic root moves with its entire subtree. Start it with a fixed transform. Keep dynamic roots separate from keyed transforms, kinematic constraint dependencies and other dynamic subtrees. Static shapes already collide. Keyed shapes can push bodies. Use `"body":"fixed"` for explicit surface properties and `"body":"none"` to exclude an object or subtree.

**Complete batch** `servo.ops.json`. The motor tries to reach the target under a torque limit. Compare its achieved angle with the requested final angle. Allow settling time after the last drive key for a closer match.

<!-- sw-file servo.ops.json -->

```json
[
  {"op":"add","path":"beam","position":[0.32,0.62,0],"physics":{"mass":0.72},
   "shape":{"kind":"box","size":[0.68,0.06,0.09],"radius":0.01},"color":"#d98745"},
  {"op":"add","path":"post","position":[0,0.325,-0.085],
   "shape":{"kind":"box","size":[0.09,0.65,0.08],"radius":0.007},"color":"#394c5d"},
  {"op":"world","physics":{"iterations":24,"checkpointSeconds":0.5,
    "joints":[{"kind":"hinge","a":"beam","b":"post","anchor":[0,0.62,0],"axis":[0,0,1],
      "limits":[-32,48],"motor":{"position":{"keys":[[0,0],[1,40],[2,-25]]},
      "gain":14,"maxEffort":9,"maxSpeed":95}}]}},
  {"op":"camera","name":"main","position":[1.05,0.87,2.4],"lookAt":[0.3,0.53,0],"fov":28},
  {"op":"render","camera":"main","duration":2,"fps":24}
]
```

Body settings go on `physics` in an `add` or `set` operation.

- `mass` in kg defaults to a box-based estimate. `velocity` in m/s and `spin` in degrees/s apply on release at `start` seconds. `bounce` and `friction` default to 0.2 and 0.5. Continuous `force` in N and `torque` in N·m accept world vectors or tracks. `linearDamping` and `angularDamping` use inverse seconds.
- A `layer` from 0 to 31 identifies a collision group. `mask` is an unsigned 32-bit bitset of accepted groups. Both objects must accept each other. The ground uses layer 0. `"mask":5` accepts layers 0 and 2.
- Rounded boxes collide as plain boxes. Use `ccd:true` for fast uniformly scaled spherical parts. Swept contacts allow up to 16 splits per substep and can miss grazing or strongly accelerated hits. Other parts use discrete contacts. Check thin walls and rapidly rotating obstacles.
- `world.physics` sets gravity (default `[0,-9.81,0]`), ground friction and bounce. Motion samples at 120 Hz. `substeps` sets minimum temporal resolution per interval (default 4), `iterations` contact and joint sweeps per step (default 16). Both range from 1 to 256. The adaptive target is 4 mm of travel with up to 64 steps. Setting `maxTravel` in meters allows up to 256 steps. At high speed the solver can exceed that travel target.

Each entry in `world.physics.joints` takes a dynamic root `a`. Connect `b` to another body root, a static or animated object, or omit it for the world. Supply `anchor`, `anchorB` and `axis` in **initial world coordinates**. The solver moves anchors with their bodies. Joined partners skip mutual contact unless `collide:true`.

| Kind | Setup |
|---|---|
| `ball` or `weld` | Both use a common pivot. A ball allows rotation. A weld fixes relative orientation and translation. |
| `hinge` or `slider` | Give an axis and optional `limits:[min,max]` relative to the initial pose, containing zero. Hinges rotate in signed unwrapped degrees. Sliders translate in meters with orientation fixed. |
| `distance`, `rope` or `spring` | Give the second endpoint `anchorB` for a world attachment. Each body anchor otherwise defaults to its center. `length` defaults to initial separation. A rope pulls only when taut. A spring needs positive `stiffness` in N/m or reciprocal `compliance` in m/N. Optional `damping` in N·s/m requires positive compliance. |

For hinge or slider motors choose `speed` (degrees/s or m/s) or `position` (degrees or m). Both accept signals. Set `maxEffort` in N·m or N. Position servos support `gain` in inverse seconds and `maxSpeed`. A link can release at `release` seconds, break above `breakForce`, or for welds, hinges and sliders break above `breakTorque`. Impact peaks depend on substeps. A rope joint has no visible geometry. Model links separately when needed.

### Cloth, shell pressure and reaction forces

**Complete batch** `catch.ops.json`. The sheet holds two opposite boundaries fixed. A falling sphere pushes the sheet and receives an impulse in return.

<!-- sw-file catch.ops.json -->

```json
[
  {"op":"add","path":"stand/left","position":[-0.54,0.23,0],
   "shape":{"kind":"box","size":[0.08,0.46,0.73],"radius":0.008}},
  {"op":"copy","path":"stand/left","to":"stand/right","position":[0.54,0.23,0]},
  {"op":"add","path":"ball","position":[0,0.86,0],
   "shape":{"kind":"sphere","radius":0.12},"color":"#c26323",
   "physics":{"mass":0.21,"bounce":0.16}},
  {"op":"add","path":"sling","position":[0,0.46,0],"color":"#217270",
   "shape":{"kind":"sheet","detail":16,"outline":[[-0.5,-0.34],[0.5,-0.34],[0.5,0.34],[-0.5,0.34]]},
   "cloth":{"density":0.42,"twoWay":true,"colliders":["ball"],
    "pins":[{"edge":"xMin"},{"edge":"xMax"}],
    "stretchCompliance":0.001,"damping":3.2,"iterations":8,"subdivision":1}},
  {"op":"camera","name":"main","position":[1.2,1.08,2.5],"lookAt":[0,0.47,0],"fov":26},
  {"op":"render","camera":"main","fps":24,"duration":1.2}
]
```

Inspect `physics.bodies` in `sw describe catch.scene.json --json`. Expect `first_hit` near 0.25 s against the sling. With `twoWay:false` the sphere continues through it, hitting the ground near 0.39 s. Rebuild the alternative in a separate document to compare motion.

- Use a triangulated `sheet`, `mesh`, `cage`, `patch` or `geometry`. Use zero geometric thickness for a single layer. Coincident points weld for the solve. Separate distinct layers at rest. `density` in kg/m² defaults to 0.25. `thickness` is a contact distance, default 5 mm.
- Select pins by `vertices:[0,2]` or an `edge` such as `"xMin"`, `"yMax"` or `"zMin"` in local rest space. `width` adds a strip in meters. Sets must remain disjoint after welding. A pin follows the owner, an optional `target` path or its weighted bone pose with `skin:true`. Use `release` to detach it. For rigged cloth use a binding and at least one skin pin. Omit `target` on that pin, keep seam weights identical and use joint-mounted collider shapes.
- `stretchCompliance`, `bendCompliance`, `areaCompliance` and `volumeCompliance` control length, dihedral angle, face area and enclosed volume. Zero is hard and larger values soften the constraint. For pressure, start with a consistently wound closed shell. Positive `pressure` in Pa acts outward. Both pressure and `wind` in world m/s accept tracks. Tune `drag`, `damping` and `friction`.
- `colliders` restricts contacts to listed subtrees. An empty list leaves ground contact enabled if the ground exists. `selfCollision` separates nonadjacent particles. Other deforming meshes and instance sets do not collide with cloth. `twoWay:true` also transfers friction and attachment tension to rigid bodies. Keyframed and skinned pins keep their authored motion. Check for tunneling between particles.
- Increase `substeps` (1–32) for fast contact and `iterations` (1–64) for stretch. `subdivision` (0–2) applies Loop smoothing after the solve and can pull rendered edges slightly away from pins. Limits are 65,536 simulated points, 64 MiB per XYZ track, 250,000 refined triangles and 64 MiB of stencil weights. Trace mode can sample deformation through the shutter. Raster previews show the frame pose.

### Diagnose, replay and bake

Start with `sw describe NAME.scene.json --json`. Read `physics.bodies` for first contacts, terminal speeds, spin, penetration and energy. Watch for shaking at rest. Read `physics.joints` for coordinates, errors, loads, `peakMotorEffort`, `detachedAt` and `detachedBy`. For fabric, inspect `objects[PATH].cloth`, particularly `peakStrain`, `contactCorrections` and start/end volume. `rigidImpulseNs` is net transferred impulse. `pinImpulseNs` and `contactImpulseNs` sum absolute corrections, including opposing ones.

SW retains up to 32 rigid checkpoints at `world.physics.checkpointSeconds` intervals (0.1–600 s, default 1). Extending duration or editing a later drive can resume at `physics.resumedAt`. The next key can affect an earlier segment, and loops are compared in full. Initial pose, geometry, mass or solver changes restart motion. External model buffers bypass disk reuse. Cloth restarts from its initial surface. Coupled rigid and cloth motion recomputes jointly from zero when extending playback.

To freeze a physical moment, save the live scene separately before applying `{"op":"bake","at":1.25}`. This writes rigid poses, removes their physics and detaches affected joints. Optional `paths` restricts the affected bodies.

### Particles and 3D liquid surfaces

`scenewright/particles` runs during a TypeScript operation batch. SW serializes the generated trajectories or meshes. Keep the generator and rerun it against a fresh document when physics changes.

**Complete batch** `drop.ops.ts`. A 36-particle grid falls and spreads. The collider is slightly above the visual floor to leave room for the reconstructed surface. Use `sw view drop.scene.json --at 0.29 --pathtrace --size 960x540 --samples 12 -o drop.png` to evaluate the glass material.

<!-- sw-file drop.ops.ts -->

```ts
import { simulateParticles, fluidVolume } from "scenewright/particles"
import { program } from "scenewright/scene"

const flow = simulateParticles({
  duration: 0.5, rate: 24, radius: 0.02, seed: 9, substeps: 5,
  emitters: [{count: 36, position: [0,0.29,0], velocity: [0.15,0,0],
    shape: {kind:"grid", cells:[3,4,3], spacing:0.04}}],
  fluid: {viscosity:5},
  colliders: [{kind:"plane", normal:[0,1,0], point:[0,0.013,0]}]
})
export default program(
  {op:"world",ground:{color:"#84705b",roughness:0.54},
    sun:{azimuth:-48,elevation:27,intensity:2.4,size:5}},
  fluidVolume("drop", flow, {cell:0.02, material:"glass"}),
  {op:"camera",name:"main",position:[0.37,0.56,1.12],lookAt:[0.045,0.12,0],fov:34},
  {op:"render",camera:"main",duration:flow.duration,fps:flow.rate}
)
```

Set a fixed `seed` and use pure callbacks. Emit from a point, box, sphere or grid. Grid `cells` must multiply to `count`. Birth at `start + index × interval` rounds up to an output tick. `lifetime` is in seconds, `jitter` perturbs position in meters, and `spread` perturbs velocity in m/s. Position and velocity can depend on birth time and local index. Gravity, drag, wind and `acceleration(t,position,velocity,index)` control motion. The integration clock runs at `rate × substeps` Hz.

Supply analytic plane, sphere, axis-aligned box or `container` colliders explicitly. They accept velocity, bounce and friction. `contact:false` disables hard particle separation. Generated physics-free shapes have no feedback to scene rigid bodies. Add `fluid:{}` for a position-based solve resisting compression. Tune `restDensity` (default 1000 kg/m³), `mass`, `support` (default four radii), `viscosity` and `relaxation`. This model omits surface tension and bubble dynamics.

| Output | When to use |
|---|---|
| `particleOperations(path,flow,{color:"#408fab"})` | Visible beads or spray. Emits up to 256 spheres with position signals and step visibility. |
| `fluidSurface(path,flow,{origin,size,cells,material})` | One closed mesh with a fixed-topology point cache. Give `origin:[minX,bottomY,minZ]`, XZ dimensions and XZ grid counts. A uniform `film` defaults to 1 mm. A column surface cannot overturn. |
| `fluidMesh(flow,t,{cell})` | Inspect world-space vertices, triangles, active count and signed volume at one time. Compare volume against `active × flow.stats.volume`. |
| `fluidVolume(path,flow,options)` | Sparse 3D reconstruction with cavities and separate drops. Set `at` for one frozen mesh or `stride` for fewer snapshots. A sequence uses step visibility on `path/frame.N` meshes. Topology changes have no between-frame interpolation or velocity blur. |

Start with `cell` equal to particle radius, then halve it for fine droplets if affordable. Meshing `support` defaults to 2.7 radii, independently of pressure support. Higher `threshold` thins the surface. `smooth` accepts 0–3 smoothing pairs. These change apparent volume. Check wall penetration and flicker at neighboring frames.

Query `flow.at(i,t)`, `flow.active(i,t)` and `flow.stats` including `neighborPairs`, `peakCompression` and `endCompression`. A solve accepts 32,768 particles, 2,048 emitters, two million sampled centers and 32 colliders. Dense neighbors can exhaust work limits earlier. `neighborLimit` defaults to 64 and tops out at 128. Shorten the solve or reduce support, iterations or substeps when costs exceed the budget. The column surface allows 160,000 vertex samples. Free-surface limits total 128 snapshots, 1.2 million nonzero lattice samples and 360,000 triangles across the request. Start with a single `at` and increase `cell` or `stride` before committing to a long output.

## Verification and fitting

Make success measurable before searching for a solution. Pick a metric, time interval, coordinate system and tolerance. Use conservative bounds for quick screening, surface visibility to diagnose occlusion, and rendered references when appearance matters. Check the result visually at full output size.

### Falling tiles, impacts and moving shadows

Start with named scene geometry when the story depends on one body moving another. Use a dynamic physics scene for free motion, bounce and friction. For art-directed impact times use `dominoChain` from `scenewright/scene`. It returns ordinary add operations for sharp boxes on leading-edge pivots. Keep the floor, tiles and lights in the same 3D scene so shadows respond to the changing pose. A screen-space dark patch under the original footprint will stay there after the tile moves.

```sh
sw examples search "falling domino physics"
sw examples show chain.ops.ts > chain.ops.ts
sw new chain.scene.json
sw do chain.scene.json -f chain.ops.ts
sw verify chain.scene.json --contacts
sw inspect-motion chain.scene.json --around impact --index 1 --frames 7 -o strike.png
sw inspect-motion chain.scene.json --around impact --index 5 --frames 7 -o late.png
```

The tracking example starts at 50 mm. For the 28-tile study set `count = 28`, `initialHeight = .005`, `growth = 1.5` and `duration = 18`. Use the same duration for render and chain. The optional `start` delays the first tile. A gap is measured from the leading pivot to the rear face of the next tile as a fraction of the current height. The next pivot is another full next-tile thickness beyond that face. At impact the tip reaches the rear face at an angle of asin(gap / height) from vertical. The generator samples the moving rear faces backwards through earlier neighbors, refining the keys where the supporting corner changes. Wide gaps can allow the preceding tile to clear the bottom corner and fall flat. This is kinematic animation. Regenerate it after changing spacing or dimensions. For a ball initiating a simulated cascade see `sw examples show dominoes.ops.json`.

Declare an impact on any rigid sharp box with `contacts:[{target:"other/tile",at:0.5,tolerance:0.00001}]`. Times are seconds and tolerances are metres. Both `sw check` and `sw verify SCENE --contacts` test scheduled instants, including between frames. The latter prints JSON and fails on an empty schedule, separation or penetration outside tolerance. The angle suggestion assumes a +X fall and an upright receiver. For a sustained contact, bound `contactGap` above and below over a `during` interval in a verification spec. These tests use undeformed box geometry. They cannot establish visible contact through the camera, detect every collision between samples, or check lighting.

Inspect the PNG at full size. The top row shows successive output frames and the bottom enlarges the impact area. Check the last upright frame, the first moving frame, the tip-to-face gap and the change in shadow length and direction. Inspect early, middle and late strikes at different scales. For an unscheduled action or film, use `--around 1.25` for a center crop at that time.

For the floor, try a box with `material:material.concrete({aggregateSize:.003,weathering:.4,seams:3,roughness:.86,detail:"adaptive"})`. Import `material` from `scenewright/scene`. Grain and optional XZ panel spacing use local metres. Color is linear RGB. The fields filter fine grain by pixel footprint and vary height, roughness and tint. Match aggregate size to the surface, keep large joints visible in wide shots and inspect a close crop for shimmer. Run `sw examples show surfaces.ops.ts` for all eight finishes.

### Verify a timed requirement

**File `study.verify.json`** — Use the unchanged `study.scene.json`. Test the resting height, full framing and visibility around the middle of the move.

<!-- sw-file study.verify.json -->

```json
{
  "samplesPerFrame":2,
  "rules":[
    {"path":"orb","metric":"y","min":0.0969,"max":0.0971},
    {"path":"orb","metric":"frameExtent","camera":"main","max":0.98},
    {"path":"orb","metric":"visibleFraction","camera":"main",
     "during":[0.9,1.1],"grid":[128,72],"min":0.95}
  ]
}
```

```sh
sw verify study.scene.json -f study.verify.json
```

Look for `passed:true`, low and high measurements, `worstError` and `worstAt`. A violated range returns a nonzero status. Each rule needs `path`, `metric` and at least one of `min` or `max`. `during:[start,end]` includes both endpoints. Repeat a time to check one instant. The default covers the entire duration including its endpoint. `samplesPerFrame` accepts 1–64. Extra samples help catch fast motion. Discrete samples can miss brief violations.

| Metric | Interpretation |
|---|---|
| `x`, `y`, `z` | Origin position in world meters |
| `distance` | Origin separation to a named `target` |
| `contactGap` | Largest signed separating projection of two oriented sharp box leaves, in metres. Positive gives a lower bound on diagonal separation, zero means touch and negative means penetration. |
| `clearance` | Signed distance between subtree world axis-aligned bounds. Negative indicates overlapping proxy boxes. |
| `speed`, `acceleration` | Magnitudes from finite differences in m/s and m/s² |
| `screenX`, `screenY` | Projected bounds center or group origin. Edges are −1 and +1 with Y up. |
| `depth`, `focusError` | Signed camera-axis depth and absolute axial error from focus, in meters |
| `fov` | Vertical lens angle in degrees |
| `inFrame` | Fraction of nine points inside the frustum, the eight box corners plus center |
| `frameExtent` | Largest absolute screen coordinate of a box corner. At most 1 fits the box. |
| `visibleFraction` | Fraction of the sampled in-frame silhouette that remains unobscured |
| `projectedPixels`, `visiblePixels` | Estimated in-frame area before and after occlusion at render resolution |

A `camera` on a rule fixes the view. Otherwise screen tests follow the cut list. Check both `frameExtent` and `visibleFraction`. A cropped object can be entirely visible in the remaining part. Visibility casts CPU pinhole rays over `grid`, default [96,54]. Specify `blockers:["frame","cover"]` to isolate subtrees, `[]` to ignore blockers, or omit for all others. Read `blockerRays` in the visibility details at the worst sample. Thin gaps need denser grids. The limits are 2,097,152 cells per sample and 128 million per rule.

The visibility proxy accounts for transforms, instances, animated meshes, skin and simulated cloth before smoothing. It treats glass as opaque and ignores implicit ground, material relief, optical blur and postprocessing. A bounding box overlap alone does not establish a collision. For fine shape questions check a surface query, diagnostic pass or image.

### Fit an ordinary edit without changing the original

**File `shift.fit.json`** — Ask for the orb to be 14–16 mm to the right of the world origin. The variable is the first coordinate of the place offset in operation zero. A JSON Pointer here starts at the `ops` array.

<!-- sw-file shift.fit.json -->

```json
{
  "rules":[{"metric":"x","path":"orb","during":[0,0],"min":0.014,"max":0.016}],
  "ops":[{"op":"set","path":"orb","place":{"on":"plinth","at":[-0.035,0]}}],
  "variables":[{"pointer":"/0/place/at/0","min":-0.1,"max":0.1}],
  "iterations":12,"maxEvaluations":30
}
```

```sh
sw fit study.scene.json -f shift.fit.json -o out/shift.ops.json
sw do study.scene.json -f out/shift.ops.json --dry-run
```

The worked result places the orb at X = 0.015 m and keeps its bottom at Y = 0.032 m. Inspect `report.passed` even when the command exits successfully. `-o` needs a new path. A fit outputs the best ordinary operation batch and leaves the source alone. If accepted, apply the batch with `sw do`, inspect the receipt, then run `sw verify` against the changed scene. `verify` ignores proposed operations in a fit spec. Keep the quickstart unchanged for the next experiment.

Give each variable a unique pointer to an existing numeric value within finite bounds. Use 1–128 variables. Every candidate starts from the same original scene. Invalid proposals are rejected. The default coordinate search tries each axis in both directions and shrinks unsuccessful steps. It defaults to 16 iterations. `"method":"simplex"` uses bounded Nelder–Mead search for interacting variables, default 64 iterations. `iterations` accepts 1–512. `maxEvaluations` caps proposals including the initial and rejected ones. A positive rule `weight` balances unlike squared range errors. A local optimum can miss a better solution.

### Fit a rendered reference

**File `target.fit.json`** — Recreate a known target first. Save the spec beside `target.png`. Here the original camera fill was 0.78 and the proposed operation starts at 0.68.

<!-- sw-file target.fit.json -->

```json
{
  "method":"simplex","iterations":12,"maxEvaluations":6,
  "ops":[{"op":"camera","name":"main","fill":0.68}],
  "variables":[{"pointer":"/0/fill","min":0.45,"max":0.95}],
  "references":[{"image":"target.png","at":1,"size":[320,180],"samples":4,
    "region":[0.1,0.08,0.8,0.85],"linear":true,
    "pyramidLevels":3,"edgeWeight":0.35,"maxRmse":0.002}]
}
```

```sh
sw view study.scene.json --pathtrace --size 320x180 --at 1 --samples 4 -o target.png
sw fit study.scene.json -f target.fit.json -o out/lens.ops.json
sw do study.scene.json -f out/lens.ops.json --dry-run --json
```

This controlled example recovered 0.78 in two evaluations during testing. Same-renderer recovery is a useful setup test. A photograph adds unknown lighting, exposure, geometry, lens distortion and noise. Solve for camera and silhouettes first, then larger material differences. Guard position and size with geometric rules while tuning appearance.

- Each reference needs `image` and `maxRmse`. Optional `camera`, `at`, `size`, `samples` and `weight` control its render and contribution. Use PNG, JPEG or WebP. Match aspect ratio. The engine resizes the reference to the requested dimensions. Paths are relative to the spec.
- `region:[left,top,width,height]` uses normalized top-left coordinates. `mask:"mask.png"` adds grayscale weights. White contributes fully, black excludes. The mask and region intersect. Give the mask the same aspect ratio as the reference.
- The default error compares normalized display RGB and ignores alpha. `linear:true` removes the sRGB transfer function from both images. Tone mapping and exposure remain. `pyramidLevels` (1–8) adds successively halved scales. `edgeWeight` (0–1) blends intensity and gradient errors. Keep it below one to retain sensitivity to color.
- Each valid candidate can cost a native traced render per reference. Use small frames, few samples, one GPU job at a time and a bounded evaluation count. The scene directory needs to be writable for temporary candidates. Judge the best result at the delivery resolution and tolerate normal Monte Carlo variation.

## Native scenes inside films

Use `scenewright/author` first for 3D films with animated geometry, physical contact, visible cast shadows, camera tracking or geometry-dependent effects. The script builds ordinary native scene operations. Keep labels, graphs and custom pixels in the same film. Run `sw examples show author.ts`, `sw doc scenewright/author studio` and `sw doc scenewright/author NativeFrame` to see a working orbital model and the method signatures.

```ts
import { key, video, wgsl } from "scenewright";
import { studio, material } from "scenewright/author";

export default video({ size: [960, 540], fps: 30, duration: 4 }, () => {
  const s = studio({ world: { lighting: "studio", background: "#111926", ground: false } });
  s.plane("table", { size: [12,12], position: [0,0,0], castShadow: false, material: material.slate() });
  const dial = s.cylinder("dial", { radius: .45, height: .08, position: [0,.04,0],
    rotation: key([0,[0,0,0]], [4,[0,360,0]]), material: material.brushedBrass() });
  s.camera("main", { target: dial, fill: .68, elevation: 44, azimuth: key([0,-20], [4,20]) });
  const shot = s.frame();
  return shot.effect(wgsl`
fn image(uv: vec2f) -> vec4f {
    let picture = sw_color(uv);
    let part = ${shot.id(dial)}u;
    if (sw_id(uv) != part) { return picture; }
    let pin = sw_world(part, vec3f(.36, .04, 0.0));
    let mark = 1.0 - smoothstep(.015, .021, distance(sw_point(uv), pin));
    return picture + vec4f(mark * vec3f(1.0, .43, .12), 0.0);
}`);
});
```

- For the normal picture, simply `return s.render()`. Both `s.render(view)` and `s.frame(view)` accept `{ camera, engine, samples, transparent, hide }`. Use `{transparent:true}` when layering over another picture. For glass, scattering and true reflections use `engine:"pathtrace"`. Iterate with `sw check film.ts --realtime` then inspect actual traced frames.
- Helpers return the object's **path string**. Spaces use metres, +Y up and +Z toward the default front camera. Give a parent an explicit origin with `s.group("rotor",{position:[0,.5,0]})` and parent its parts by naming them `rotor/arm`, `rotor/pin`. Use `s.set(path, patch)` to edit, `s.add(path, {shape, ...})` for any native shape, `s.use(ops)` for generated operations and `s.settings({shots:[{at:0,camera:"wide"},{at:2,camera:"detail"}]})` for cuts on the same clock.
- Check `s.inspect().objects[path]` for native rest bounds, center, placement and motion flags. `s.inspect().issues` reports placement issues. Set render duration and fps on a standalone builder before inspecting dynamic simulations. Validate contacts and inspect neighboring frames separately.
- For labels use `text("Rotor", { follow: shot.follow(path), anchor:"bottom", offset:[0,-12] })` in `vector([...])`. Use a **shape path**, including its groups. A group itself has no pixels.
- `shot.picture` is the undistorted picture. `shot.beauty` and `shot.effect(kernel)` include the requested lens finish. `shot.mask(path)` is the visible white silhouette. `shot.ids`, `shot.depth` and `shot.pass("normals" | "albedo" | "roughness" | "metallic" | "uv" | "curvature" | "emission" | "properties")` reuse the native buffers. Normals are encoded as 0.5 + 0.5 times the world normal. These guides are center-sampled raster surfaces, including when the beauty is traced. Depth includes the automatic floor. IDs and material passes omit that floor. Use a named plane for a textured receiver.
- In `shot.effect`, call `sw_color(uv)`, `sw_id(uv)` (u32, zero background), `sw_depth(uv)` (forward metres), `sw_point(uv)` (nearest world point), `sw_eye()`, `sw_ray(uv)` (normalized), `sw_project(world)` (UV plus forward metres), `sw_size(id)` (local dimensions), `sw_center(id)` (object origin), or `sw_world(id,local)` (rigid local-to-world mapping). Only use valid nonzero IDs for lookups. Use a depth comparison for occlusion. The camera and object transforms come from the actual stage. No second geometry description is needed.
- For custom GPU passes, `shot.geometry(path)` returns the stage's original vertex and index buffers by material part, plus draw transforms, triangle count and optional instances. A vertex is two vec4f values holding position with U and normal with V. Indices are packed u32. Static meshes can already be in world coordinates. For deformations or instanced copies, `sw_point` follows the visible surface while `sw_world` follows the object transform.

### Editable native scenes and direction

A standalone `build.ops.ts` can use the same `studio()` calls and finish with `export default s.operations()`. Give this builder `s.settings({size:[960,540],fps:30,duration:4})` so the scene and film agree. Run the following commands on a new scene.

```sh
sw new build.scene.json
sw do build.scene.json -f build.ops.ts
sw direct build.scene.json --subject dial --lighting studio -o edits.json
```

In your film import `ops` from `"./build.ops.ts"` and use `const s = studio().use(ops).edits("./edits.json")`. Keep the original operations and apply the new edits once. For an existing native document, `frame("./build.scene.json")` from `scenewright/author` supplies the same passes.

### Procedural finishes

Run `sw examples show surfaces.ops.ts` to view all 28 samples. Use `material` from either `scenewright/scene` or `scenewright/author`. Settings include linear RGB `color`, `accent` for inclusions, `aggregateSize` and XZ `seams` in local metres, `roughness`, `weathering`, and `seed` to offset repeated patterns. Check close and wide frames.

| Surface | Functions |
|---|---|
| Ground and stone | concrete, asphalt, granite, terrazzo, slate, marble |
| Metal | brushedSteel, brushedBrass, paintedMetal, castIron, anodizedAluminum, patinatedCopper, gold |
| Manufactured | enamel, ceramic, porcelain, carbonFiber, rubber |
| Natural and fibre | wood, fabric, leather, cork, paper, wax |
| Transmissive | sapphireGlass, amberGlass, frostedGlass, acrylic |

For repeated objects, share one recipe with `const brass = s.material("brass", material.brushedBrass())`, then assign `material: brass`. Transmission, dispersion and volume scattering require path tracing.

## Films and compositing

Use a film when the output needs timed typography, media, sound, multiple composited views, custom GPU work or a captured environment. Keep an editable 3D scene in its document and read it with `world()`. Build a stage directly in TypeScript when a film needs procedural draw calls, scene-independent elements or custom animation hooks.

### Shader studies

Search the built-in collection with `sw studies cloud` or `sw studies brass --json`. The latter includes upstream preview URLs. Run `sw doc scenewright/studies` for options. The 1,000 full-frame studies run offline. A film can use one directly.

```ts
import { study, video } from "scenewright/std";
export default video({size:[960,540],fps:24,duration:3}, () =>
  study("example-patinated-brass", {speed:1, offset:0}));
```

Use `sw studies --source ID` for editable WGSL and `sw profile film.ts --frames 5` to measure cost. For a scene object, use a surface shader so that the scene lights it. Import `studyFinish` from `scenewright/studies` and set a metal material's `shader` to `studyFinish({patina:0.46, scale:0.03})`. For custom shading, `sw studies --functions noise` lists WGSL signatures. Prepend `shaderFunctions("curlNoise")` to the shader source and call `sk_curlNoise(p)` with a vec2f. Pass all function names together to include each once.

### The film contract

One entry file default-exports one `video({size:[width,height],fps,duration}, build)`. Width must be divisible by four, height even, duration in seconds and positive. The default frame rate is 30. For a 3-second film at 24 fps, the 72 output frames have indices 0 through 71. The last sample starts at 71/24 seconds.

The script runs once to build a graph. Construct nodes inside `build` in dependency order, then return the texture that shows the final picture. The GPU evaluates the graph for each frame. A TypeScript loop creates multiple nodes or pieces of data. Use signals, simulation steps or shader time for changes during playback. Give important nodes and visible items distinct, stable `id` values. `sw graph` shows which nodes contribute to the output. Disconnected textures can be skipped.

| Need | Where to look |
| --- | --- |
| Film nodes, 2D layout, effects and ordinary 3D helpers | Import from `scenewright/std`. Try `sw doc scenewright/std card`. |
| Core signatures such as `ImageOptions`, `ClipOptions`, `DrawOptions` | `sw doc scenewright ImageOptions`. Use the name with no parentheses. |
| A document as a texture | Import `world` from `scenewright/world`. Run `sw doc scenewright/world View`. |
| Specialized helpers | `sw doc scenewright/stage StageOptions`, `sw doc scenewright/trace passes`, `sw doc scenewright/face`, `sw doc scenewright/solid`, `sw doc scenewright/drive`, `sw doc scenewright/splat`, `sw doc scenewright/neural`. |
| Explicit scene, physics and deformation APIs | Import directly from `scenewright/scene`, `scenewright/particles`, `scenewright/character` or `scenewright/deformed`. The broad `sw doc scenewright/std` search includes modules outside the exports of `std`. |

Use relative imports with a `.ts` extension for local code. Asset paths are relative to the calling script. SW supplies the runtime. Use `readText("./data.json")` with `JSON.parse` for data and `log(value)` to print diagnostics. Don't assume Node, browser globals or npm packages are available. The runtime seeds `Math.random()` and freezes the clock for repeatable builds. Return textures or items from shared functions. A helper that calls `video()` prevents the entry file from making its own film.

**Complete file — `intro.ts`.** This title card uses a moving light field in linear RGB, then composites typeset text over it. No media is required.

<!-- sw-file intro.ts -->

```ts
import {
  column, fadeUp, image, over, place, text, vector, video, wgsl
} from "scenewright/std";

export default video({ size: [960, 540], fps: 24, duration: 3 }, () => {
  const wash = image(wgsl`
    struct Params { drift: f32 }
    fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
      let center = vec2f(0.73 + 0.12 * sin(t * p.drift), 0.32);
      let v = (uv - center) * vec2f(16.0 / 9.0, 1.0);
      let glow = exp(-4.0 * dot(v,v));
      return vec4f(vec3f(0.009,0.017,0.033) + glow * vec3f(0.01,0.13,0.16), 1.0);
    }`, { id: "wash", params: { drift: 1.2 } });

  const title = column([
    text("TIDE STUDY", { id: "series", color: "#8de6d0", size: 24, weight: 650 }),
    text("The quiet hour", { id: "title", color: "#fffaf1", size: 68, weight: 720 })
  ], { gap: 12, align: "left", ...fadeUp(0.15) });
  const ink = vector([place(title, "left", { margin: 72 })], { id: "ink" });
  return over(wash, ink, { id: "picture" });
});
```

```sh
mkdir -p out
sw check intro.ts
sw graph intro.ts
sw sheet intro.ts --times 0,0.3,1,2.95 -o out/intro-sheet.png
sw inspect intro.ts --at 1
sw frame intro.ts --node wash --at 1 -o out/under-title.png
sw render intro.ts -o out/intro.mp4
```

Look for a readable title after the entrance, consistent margins, subtle movement behind it and no clipping at its final position. If the checker reports a missing engine library for TypeScript, `SW_LIB` can point to the matching installed library folder containing `scenewright/index.ts`. The runtime embeds the library. If type checking is unavailable, `sw check intro.ts --no-types` still checks execution and rendering. Report the skipped check. A type error in the film itself should be fixed.

### Bringing an editable scene into a film

**Complete file — `titled.ts`.** Place it beside the opening example's `study.scene.json`. The shot uses the camera named `main`. Move the title to free space if the chosen view puts an object underneath it.

<!-- sw-file titled.ts -->

```ts
import { card, fadeUp, over, place, text, vector, video } from "scenewright/std";
import { world } from "scenewright/world";

export default video({ size: [960, 540], fps: 24, duration: 2 }, () => {
  const shot = world("./study.scene.json", { camera: "main", transparent: false });
  const plate = card(text("Study 01", { size: 26, color: "#ffffff" }),
    { padding: [18, 10], color: "#102132ed", radius: 8, ...fadeUp(0.1) });
  return over(shot, vector([place(plate, "top-left")]));
});
```

The enclosing film sets the output size, fps and duration. Match them to the intended action. By default `world()` leaves empty areas transparent. Use `transparent:false` to retain the scene background. To replace it, use `over(fit(picture("./sky.jpg"), "cover"), shot)` with the default transparent view. The plate contributes no lighting by itself. The 3D environment controls illumination and reflections.

For a particular view, use `{camera:"main"}` when that camera exists, or `{look:"top"}` for an inspection angle. Other view options include `engine:"pathtrace"`, `samples`, `clay`, `pass` and `hide:["room/ceiling"]`. A hidden group hides its descendants. Set film size in `video()`. The command-line `--size` and `--camera` overrides target scene inputs. A film can use `--scale 0.5` for a smaller preview without changing layout.

### Text, shapes and layout

Coordinates are video pixels from the top left, with Y down. Build items, lay them out, then turn the list into a transparent texture with `vector(items, {id:"labels"})`. Pass this texture to effects like `shadow` or `blur`. Use sRGB hex strings including optional final alpha for vector colors. To keyframe colors use `key([0,srgba("#153249")],[1,srgba("#298e89")])`.

- Inspect installed fonts with `sw fonts`. Use `font:loadFont("./Body.ttf")` for a supplied font. `text(value, {font,size,weight,color,maxWidth,lineHeight,letterSpacing,align})` wraps at `maxWidth`. Measure the actual string and style with `measure`, or use `layoutWords` for per-word boxes.
- Position an item's `anchor` at `at:[x,y]`. Named anchors include `"center"`, `"top"`, `"bottom-right"` and the other edges and corners. Animate `offset`, `scale`, `rotate` in degrees and `opacity`. Rotation and scale pivot about the anchor. To grow a bar upward use `anchor:"bottom"` and `scale:key([0,[1,0]],[0.8,[1,1],"outCubic"])`.
- Use `rect`, `ellipse`, `line` and `path` for geometry. A path takes SVG path data. Give shapes a `stroke:{color:"#ffffff",width:3}`, optionally `fill:false`, and animate `draw` from 0 to 1 to reveal an outline. Use `arrow(from,to,{bend:60})` for a curved connector.
- Layout helpers return copies. Keep the result of `place`, `below`, `above`, `leftOf` and `rightOf`. `place(item,"center",{in:boxOf(other)})` centers inside another box. The default safe margin is 5% of the shorter video dimension. Supply a margin in pixels or pass `in:safeArea(60)`.
- `row` and `column` accept `gap`, `align` and animation options. `group` moves children together. `childBoxes(group)` gives child rectangles for connectors. `card` wraps an item in a sized plate. `padding:[18,10]` is horizontal and vertical padding.
- For separate word entrances try `words("Wind over water",{size:52,each:i=>fadeUp(0.2+0.1*i)})`. For an animated number try `counter(0,98,{start:0.3,duration:1.5,format:v=>Math.round(v)+"%"})`. Ordinary text strings are fixed when the graph is built.

### Clocks, signals and edits

A `Signal` can be a constant, a numeric vector, a keyed signal or a sampled function. Use `key([0,0],[1,1,"outCubic"],[2,0,"inOutSine"])`. Easing belongs to the key at the **end** of each segment. Outside the keys, values hold. Include a zero before an entrance when the object should start hidden. Use `"step"` for a switch, `"spring"` for spring motion, a Bézier tuple for custom easing, or query `sw doc scenewright Ease`. Wrap a keyed signal in `loop(signal,"repeat")` or `loop(signal,"pingpong")`. For smooth procedurally calculated movement, `sampled(t=>[Math.cos(t),1,Math.sin(t)],{rate:60})` samples a fixed-width vector.

Spread `...fadeIn(0.2)`, `...fadeUp(0.4)`, `...pop(0.1)` or `...fadeInOut(0.2,2.8)` into item options. A later property in the same object overrides the preset's value.

A film's `scene(start,duration,build)` is a local clock. Within it, new nodes, keys, clip starts and kernel argument `t` count from zero. `timeScope` provides the lower-level scoping API. For an edit, let `sequenceTimes` calculate overlaps. Each transition belongs to the **incoming** segment. A non-cut transition defaults to half a second. `"fade"`, `"zoom"`, directional wipes and directional slides are available.

**Timing fragment.** Supply `introShot` and `detailShot` as functions returning textures. The second shot begins at 1.5 seconds and the sequence lasts 4.5 seconds. Create captions or music that cross the cut on the outer clock.

```ts
import { sequence, sequenceTimes, video, type SceneSpec } from "scenewright/std";

const parts: SceneSpec[] = [
  { duration: 2, build: introShot },
  { duration: 3, build: detailShot, transition: { type: "slide-left", duration: 0.5 } }
];
const times = sequenceTimes(parts);
export default video({ size: [960, 540], duration: times.duration }, () => sequence(parts));
```

### Footage, sound and effects

`probe("./take.mp4")` in a script returns media information, including duration, dimensions, fps and audio availability. `sw probe` in a shell traces a pixel through the graph. Use each in the appropriate context.

**Media fragment.** Within a six-second video callback, with the named assets present, trim six seconds from an interview and duck the backing track.

```ts
const take = clip("./take.mp4", { trim: [12, 18], volume: 0.85 });
const logo = inset(picture("./mark.png"), {
  at: [920, 40], anchor: "top-right", width: 110
});
audio("./music.m4a", {
  label: "music", loop: true, duration: 6, fadeOut: 0.5,
  volume: key([0, 0.32], [0.4, 0.13], [5.2, 0.13], [5.7, 0.32])
});
return over(fit(take, "cover"), logo);
```

- `clip` returns a texture with `start`, `end`, `duration` and `source`. Source `trim` is in seconds. Playback duration defaults to trimmed length divided by positive `speed`. Set `start` on the current clock. Specify a duration and `loop:true` to repeat. The default outside its window is transparent. `hold:true` keeps the final picture.
- Embedded audio plays automatically with a short `audioFade` at each edge. Use `muted:true` to supply a separate track. For freezes, ramps and reversal, keyframe `at` in source seconds and control sound separately. Explicitly mute the source when retiming the picture.
- `audio` accepts `start`, `trim`, `speed`, `duration`, `loop`, `volume`, `fadeIn`, `fadeOut` and `label`. Gain 0.5 is about −6 dB. Place speech in its local segment and continuous music at film level. Check `sw audio film.ts` for clipping, unintended gaps and overlapping sources.
- `picture` reads PNG, JPEG, WebP or linear Radiance HDR at the file's size. Use `data:true` for raw independent channels. Use `fit` with `"cover"` for cropping, `"contain"` to retain the entire picture, or `"stretch"` when distortion is intended. `inset` supports positioning, rounded corners and animation.
- `over(base,layer,{opacity})` composites alpha. `add(base,light,{strength})` adds radiance. `solid(rgb("#13202a"))` creates a background. `shadow(layer)` keeps the layer and its drop shadow. `blur(src,{radius})` uses video pixels. `fade(src,amount)` moves toward black. `transition(a,b,{type,progress})` mixes two shots by hand.
- For HDR effects, add light, optionally use `trails(src,{keep})` for persistence, then `bloom` and `tonemap`. A stage normally tone maps its output. Set `tonemap:false` on a stage when the final composite owns the display transform. Reapplying the transform can crush midtones. Composite ordinary display titles after this pass.

### Direct 3D in films

Use `stage(objects,options)` to turn a set of 3D objects into a texture. It uses meters, Y up, +Z toward the default camera and angles in degrees. Objects rest on the floor by default. `on:[x,z]` places a foot point, `position:[x,y,z]` places the bounding-box center. Set `pivot:"base"` for rotations or scaling around the bottom center. Placement helpers use rest poses. Keep the returned object for stage membership, camera targets and labels.

**Complete file — `elements/stand.ts`.** The declared dimensions refer to the entire assembled object. The element builder makes its own local geometry. A copy supplies placement and any custom properties such as `finish`.

<!-- sw-file elements/stand.ts -->

```ts
import { box, cylinder, element, onTopOf } from "scenewright/std";

export default element(
  { name: "stand", size: [0.32, 0.10, 0.24], about: "Low stand with a tinted top" },
  (o: { finish?: string }) => {
    const foot = cylinder({ radius: 0.09, height: 0.08, material: "metal" });
    const top = onTopOf(foot, box({
      size: [0.32, 0.02, 0.24], radius: 0.006, color: o.finish ?? "#265168"
    }));
    return [foot, top];
  }
);
```

**Complete file — `turn.ts`.** Place this entry one directory above `elements`. The element and the orb are separate objects. Camera movement reveals the relief of the top edge and the contact shadow.

<!-- sw-file turn.ts -->

```ts
import { key, onTopOf, orbit, sphere, stage, video } from "scenewright/std";
import stand from "./elements/stand.ts";

export default video({ size: [960, 540], fps: 24, duration: 3 }, () => {
  const base = stand({ id: "base", on: [0, 0] });
  const orb = onTopOf(base, sphere({
    id: "orb", radius: 0.083, material: "glossy", color: "#ee9855"
  }));
  return stage([base, orb], {
    id: "product", render: "pathtrace", samples: 24, shutter: 0.5,
    ground: { color: "#beb8a8", roughness: 0.58 }, backdrop: true,
    sun: { azimuth: -62, elevation: 29, size: 4, intensity: 2 },
    camera: orbit({ target: [base, orb], fill: 0.62, elevation: 15,
      azimuth: key([0, -35], [3, 27, "inOutSine"]), focus: orb, blur: 0.008 })
  });
});
```

```sh
sw check elements/stand.ts
sw sheet elements/stand.ts --times 0,1,2,3 -o out/stand.png
sw shape elements/stand.ts -o out/stand-shape.png
sw check turn.ts
sw sheet turn.ts --realtime -o out/turn-layout.png
sw frame turn.ts --at 1.5 --samples 12 -o out/turn-light.png
```

- Build an element centered horizontally at X = Z = 0, with feet at Y = 0 and its front toward +Z. The default size allowance is 5% plus 5 mm per dimension. `sw check` reports deviations. A standalone element plays as a four-second turntable. Check the front visually. Inspect the shape sheet for proportion, wavy zebra reflections and magenta backs of surfaces. `--reference side.png --view side` compares a silhouette against a high-contrast reference.
- `onTopOf(support,obj,{at:[dx,dz]})` stacks a piece. `beside(reference,obj,"right",{gap:0.02})` aligns neighbors. `bounds3(obj)` supplies minimum, maximum, size and center. `group3d` and elements weld static pieces into a unit with individual surface materials. Their child shader coordinates use the group center. Keep independently animated parts separate, or use a scene rig.
- Choose `box` with a radius and optional `soft` for rounded or stuffed shapes, `sphere`, `cylinder`, `cone`, `torus`, `sheet({size:[w,d],cells:128})` for a horizontal grid, or `lathe({profile:[[radius,height],...]})` for a turned form. Return down the inside for a hollow vessel. A film's `sheet()` builds a grid. The shell command `sw sheet` creates a contact sheet.
- `model("./object.glb",{height:0.8})` imports glTF/GLB geometry and base colors. Supply the real height in meters. Embedded texture maps and animations are ignored. Use `shape(customMesh({positions,indices}),options)` for your own triangles. Wind counterclockwise from outside and use the source bounding-box center for `position` to retain source coordinates.
- Keyframe `offset`, `rotate`, `scale` or `visible`. `growUp(t)` and `dropIn(t)` provide entrances. Use `instances:[{pos:[x,y,z],scale:1,yaw:20,tint:[1,0.9,0.8]}]` to repeat one geometry. `pos` adds to the object's position. `tint` multiplies in linear RGB. Use `paint(area(...),variants,options)` for deterministic scattering with weights, grouped movement and distance-based detail.

### Camera, lighting and stage materials

`orbit({target,fill,azimuth,elevation,fov})` frames one object or a list. Azimuth 0 faces the front, 90 looks from +X. When looking at an explicit or keyframed point, set `distance` in meters. `fov` is vertical. Focus can be an object, a distance or `focusPull([0,orb],[2,base])`. Choose `blur` as a fraction of frame height or set physical `aperture`, `sensorHeightMm` and `apertureBlades`.

Pin a label by putting a followed item directly in a `vector` and compositing it above the stage. For instance `text("A",{size:28,follow:{stage:shot,object:orb,at:"top"},anchor:"bottom",offset:[0,-12]})`. The object needs an ID. `callout("A",{stage:shot,object:orb,at:"right",to:[115,-60]})` creates a leader and plate. Check the full camera sweep for collisions or off-screen labels.

| Result | Stage controls |
| --- | --- |
| A shadow over a separate plate | Leave `ground` at its invisible shadow-catching default. `ground:false` removes it. A ground object sets visible floor properties. |
| Image-based lighting | `environment:environment(picture("./studio.hdr"))` supplies a panorama. Add a `sun` explicitly if needed. For the tracer, set `backdrop:true` to show the illumination environment. Use `ambient` for simple sky and ground fill. |
| Actual refraction, reflected geometry and bounce light | Set `render:"pathtrace"`. Use `material:"glass"`, a physical `ior` and a nearly white tint for a closed refractor. Control `samples`, `adaptive`, `bounces`, `denoise` and `clamp`. A nonzero `clamp` can reduce real highlights. Compare unclamped crops before lowering it. |
| Emitting geometry | `emissive:lightFor("#ffdfbc",{radius:0.04,distance:0.7})` computes linear emission for a sphere. For a panel use `area` in m². `glow` separately controls the image halo. |
| Atmosphere or timed rays | `fog:{density:0.04,radius:8,anisotropy:0.45}` gives bounded haze. A `fog_density(p:vec3f,t:f32) -> f32` hook scales density from 0 to 1. `shutter` and `rollingReadout` use frame intervals. The tracer also accepts `sensorResponse`, `sun.spectrum` and `caustics`. |
| Compositing passes | `stageDepth(shot)` returns view-axis depth in red in either renderer. `passes(shot)` on a traced stage exposes linear color, `guide` (normal and distance), `albedo` (base color and object index) and `motion` (pixel displacement and validity). Pass the original stage texture, before overlay effects. |

Set an object's `shader` to inline WGSL using the `wgsl` template tag or `load("./finish.wgsl")`. In `fn surface(pt: SurfacePoint, base: Surface) -> Surface`, initialize `var s = base;`, change a property such as `s.roughness` or `s.color`, then `return s;`. Use `pt.local` for patterns attached to the object, `pt.world` for environmental masks, `pt.uv` for surface coordinates and `pt.time` for animation. For a supplied stage image sheet, `scene_image(rect,uv)` samples a normalized rectangle. Hooks use shader constants and built-ins, without kernel `params`.

For real-time vertex motion define `fn displace(local:vec3f, normal:vec3f, uv:vec2f, t:f32) -> vec3f` and return the **new local position**. Provide sufficient subdivision and a corrected normal, or choose `normals:"flat"`. For animated instances, `fn scatter(pos:vec3f,t:f32) -> vec3f` returns the new position. The tracer rejects these two hooks. Use baked geometry, native scene displacement, morph targets or deformation caches when the shot must trace. Check `hardwareRays()` when budgeting large instance counts. The tracing code caps traced items at 256 in software and 200,000 with hardware ray queries.

### Joined solids and surface measurements

Use `scenewright/solid` for rounded unions, cuts and projections. Start with `block`, `ball`, `ellipsoid`, `capsule` or a closed, outward-wound `solidOf(meshOrObject)`. Combine with `union`, `subtract` and `intersect`. `blend` is a fillet distance in meters. `offset` grows or shrinks a form and `shell` gives it a wall thickness.

**Modeling fragment.** The cutter runs through the plate. Inspect the silhouette as you reduce the meshing cell size. The `solid` color node and a 3D solid have different types.

```ts
const plate = block([0, 0.03, 0], [0.32, 0.06, 0.24], 0.012);
const bore = capsule([0, -0.02, 0], [0, 0.08, 0], 0.035);
const cut = subtract(plate, [bore], { blend: 0.004 });
const mesh = solidMesh(cut, { cell: 0.002 });
const hit = surface(mesh).raycast([0.1, 0.2, 0], [0, -1, 0]);
```

Keep thin features at least a few cells wide or use separate surface meshes. `solidShape` preserves construction coordinates. `worldMesh` and `worldMeshes` capture static placed geometry. `surface(mesh)` also exposes `closest`, `inside` and `project(points,direction,lift)`. A missed projection leaves the point unchanged. `bake(mesh,{occluders,rays,reach})` replaces UVs with openness and signed curvature. Preserve original UVs separately if the part needs a decal. Use `checkShape(objects)` for open edges, winding, faceting and part penetration.

### Multi-camera action, faces and racing

Build continuous action once over the whole timeline. `cameras([[0,shotA],[2,shotB]])` makes frame-aligned cuts and marks them for motion checks. `lookFrom(eye,target,fov)` makes a shot from points or time functions. Use `sw review` at cuts, then render a particular shot with `--shot 2` (one-based).

- `scenewright/drive` supplies `oval({straight:220,radius:75,width:18,banking:8})` and `trackFrom(points,{width,banking})` for a closed XZ centerline. `track.at(s,lane)` uses meters along the route and meters left of center. `trackSurface(track)` creates its banked ribbon. `standStructure(track)` and `paint(stands(track),variants)` add trackside geometry and crowds.
- Inside `video()`, call `race(track,cars,events)` once. Each car has an `id`, `start:{s,lane}`, a `pace` in m/s or timed speed pairs, and a `rig` with `body`, `wheelbase`, `wheelTrack` and `wheelRadius`. Build a wheel-free centered body. Add an optional custom wheel with axle along X and its outer face toward +X. Inspect `sw doc scenewright/drive Rig` for dimensions, braking, power and lean. Use existing IDs in `pass`, `bump` and `skid`. Add `...r.objects` to the stage and cut between `chase(r,id)`, `trackside(r,id,{when:2})` and `onboard(r,id)`. Inspect lanes and lap order with `sw race film.ts`.
- `scenewright/face` supplies `morph(base,targets,weights,options)`. Each target is a same-vertex-order mesh or a function returning a vertex offset in meters. Keep neighboring displacements smooth. For speech, `lipsync(voice("./line.wav"),{start:0.3})` gives `open`, `wide`, `round` and `closed` weight signals. Supply the corresponding mesh targets and schedule `audio("./line.wav",{start:0.3})` separately. These estimates use loudness and brightness. They cannot recover exact phonemes. Use `blinks({every:3})` for a lid target and `gaze(eyePosition,t=>lookPoint,{saccades:1.5})` for eye rotation.

### GPU image kernels

Use `image` for one result per pixel, `buffer` to hold typed data across invocations, `compute` for parallel updates and `draw` to rasterize geometry. Start from the `wash` node in `intro.ts`. Bind every shader global and set every `Params` field by name. SW supplies the entry points, bind groups, samplers and standard functions. Leave the `@group`, `@binding`, `@compute`, `@vertex` and `@fragment` plumbing to SW.

**Filter fragment.** Given an earlier texture `src`, animate the border shading. Return linear, premultiplied RGBA. Keep alpha unchanged when multiplying RGB by this lighting factor.

```ts
const shaded = image(wgsl`
  struct Params { amount: f32 }
  var src: texture_2d<f32>;
  fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let c = sample(src, uv);
    let d = uv - vec2f(0.5);
    let gain = 1.0 - p.amount * smoothstep(0.06, 0.45, dot(d,d));
    return vec4f(c.rgb * gain, c.a);
  }`, { bind: { src }, params: { amount: key([0,0],[1,0.24]) } });
```

- `uv` runs from top left (0,0) to bottom right (1,1). Use `sample` for smooth texture reads, `texel` for individual pixels and `sw.resolution` for logical pixel dimensions. Helpers include `PI`, `TAU`, `noise2`, `noise3`, `fbm2`, `curl2`, `luma`, `progress`, `srgb_to_linear` and `aces`. Use explicit casts such as `f32(i)`. Guard zero divisors and invalid roots.
- Set `scale` or explicit `size` to control allocation, `when:[from,to]` for a half-open activity interval and `format:"rgba16f"` for HDR (default). To read the preceding frame, declare a texture such as `var before: texture_2d<f32>;` and give `feedback:"before"`. Feedback begins transparent. To write several layers, return a struct of `vec4f` fields and select a secondary result with `layerOf(node,"fieldName")`.
- `samples:N` averages multiple passes. Seed randomness from the pixel, `sw.frame` and `sw.sample`. Read `sw.samples` since a preview can cap the count. `shutter` spreads samples in time. Animated `params` and live buffers follow the sampled times. For custom ray traversal, `sw doc scenewright traceMeshes` describes the packed hierarchy, triangle buffers and mesh offsets.

### Buffers, drawing and simulation

**Complete file — `dots.ts`.** One buffer holds 96 points. Each invocation updates its own point. The draw reads the same data using six vertices per instance. A rounded dot uses straight alpha from the fragment function. SW blends the fragments into a texture.

<!-- sw-file dots.ts -->

```ts
import { buffer, compute, draw, video, wgsl } from "scenewright/std";

export default video({ size: [960, 540], fps: 24, duration: 3 }, () => {
  const points = buffer(96, { id: "points" });
  const orbiters = wgsl`
    struct Dot { pos: vec2f }
    var<storage, read_write> points: array<Dot>;

    fn init(i: u32) {
      let a = TAU * f32(i) / f32(sw.count);
      let r = 135.0 + 58.0 * cos(5.0 * a);
      points[i].pos = vec2f(480.0, 270.0) + r * vec2f(cos(a), sin(a));
    }
    fn step(i: u32) {
      let center = vec2f(480.0, 270.0);
      let q = points[i].pos - center;
      let a = sw.dt * 0.7;
      points[i].pos = center + cos(a)*q + sin(a)*vec2f(-q.y, q.x);
    }
    struct V { @builtin(position) pos: vec4f, @location(0) corner: vec2f }
    fn vertex(i: u32, j: u32) -> V {
      let c = quad_corner(j);
      return V(px_to_clip(points[i].pos + 4.0*c), c);
    }
    fn fragment(v: V) -> vec4f {
      let a = 1.0 - smoothstep(0.72, 1.0, length(v.corner));
      return vec4f(0.18, 0.85, 0.67, a);
    }`;
  compute(orbiters, { id: "move", bind: { points }, substeps: 2 });
  return draw(orbiters, {
    id: "rings", bind: { points }, clear: [0.005, 0.016, 0.028, 1]
  });
});
```

```sh
sw check dots.ts
sw table dots.ts --node points --at 0 --rows 0-3
sw table dots.ts --node points --at 2 --distance-to 480,270:pos
sw sheet dots.ts --times 0,0.5,1,1.5,2,2.5 -o out/dots.png
```

The distances from the center should stay between approximately 77 and 193 pixels. If the shape expands with time, inspect the rotation update. If the table is correct but the image is blank, inspect vertex coordinates, visibility, alpha and the final graph output.

- Buffer element layouts follow the kernel declarations. Use `data` for initial rows, such as `[{pos:[20,40]}]`, or `live` for rows of signals. Uninitialized buffers begin at zero. Give `count` to compute or `instances` to draw when the first bound buffer's element count is wrong for that pass.
- Frame zero runs `init`. At frame N a stateful compute has run N times its substep count in steps. `sw.dt` is 1 / (fps × substeps). The optional `t` argument to `step` is the time being advanced to. Set `init:"step"` if that pass must also run on the initial frame.
- For a coupled solver, put ordered compute calls inside `simulate({substeps:8},()=>{ ... })`. That runs **all** enclosed stages once per substep. Standalone compute nodes each finish their own substeps before the next node. Use `repeat(4,()=>{ ... })` for iterations and `sw.iteration` for their zero-based index. `derive(()=>{ ... })` recomputes a temporary result from current inputs each frame.
- Parallel updates must avoid reading a neighbor that another invocation is writing. Read one buffer, write a second, then swap them for the next pass. Use atomics for shared counters and sort unordered per-cell lists before order-dependent sums. Check `sw table` for non-finite values, error growth and unexpected drift.
- `draw` supports triangles, lines and points, `blend` values `"alpha"`, `"add"`, `"opaque"`, explicit vertex counts, depth testing and face culling. Use `depth:true`, `msaa:4`, `cull:"back"` for solid triangle geometry. `into:firstDraw` shares an earlier target. `depthOf(firstDraw)` exposes depth. `color:false` makes a depth-only pass.
- To draw a custom solver's changing mesh in a real-time stage, use `simulated(verts,mesh,{bounds})`. Supply one `struct MeshVertex { pos_u: vec4f, normal_v: vec4f }` per mesh vertex, in world meters with UVs packed in W. The mesh supplies connectivity. Provide bounds covering the motion. A grid from `gridMesh([2,2],63)` needs 64 × 64 rows.

### Captured environments, neural functions and external assets

- `loadSplats("./room.ply",{rotate:[180,0,0],scale:1})` loads a Gaussian splat capture. Also accepts `.splat`. Check axes and scale before assuming a 180-degree turn is needed. `splatCloud(rows)` builds a cloud in code. Use an explicit camera, for example `orbit({target:[0,1,0],distance:4,azimuth:20})`.
- `splats(cloud,{camera})` draws the capture. `inSplats(cloud,objects,{camera,render:"pathtrace"})` combines it with 3D objects, depth occlusion and captured lighting. For lighting alone, use `environment(splatPanorama(cloud,{at:[0,1,0]}))`. Captures use the base color of each splat and omit view-dependent color.
- `loadNetwork("./net.json")` turns a small fully connected network into a shader. See `sw doc scenewright/neural NetworkSpec`. The JSON describes input count, optional Fourier encoding, layer widths and activations. Its `weights` file contains little-endian float32 values in layer order, each row-major matrix followed by that layer's biases. For a custom kernel include `net.wgsl`, call its named function and spread `net.bind` into `bind`.
- `neuralImage(net)` takes UV or UV plus time and produces gray, RGB or premultiplied RGBA. Specify `linear:true` for linear outputs. `neuralFilter(net,sources,{radius:1})` takes 27 RGB component values per source at radius one and outputs three channels. `residual:true` adds its prediction to the first source.
- `generate(provider,request)` invokes a separately configured program. `generatedPicture` wraps a returned image. Inspect `sw doc scenewright/neural generate` and the project's `scenewright.json` before use. The command receives paths to request JSON and the expected output. Use an authorized provider and explicit seed for reproducibility. Preserve `.scenewright/generated/`, which caches results by provider and request. `SW_OFFLINE=1` prevents uncached requests from launching the provider.

### Reusable packages

Place reusable code in `packages/badge/index.ts` with documented exports. Put an ordinary film that uses those exports in `packages/badge/tests/demo.ts`. Import by name, for example `import { badge } from "badge"`, from the containing project or its descendants.

**File `packages/badge/index.ts`**

<!-- sw-file packages/badge/index.ts -->

```ts
import { card, fadeUp, text } from "scenewright/std";

/** A labeled plate with a timed entrance. */
export function badge(label: string, start = 0) {
  return card(text(label, { size: 36, color: "#fdf8ed" }), {
    padding: [22, 12], radius: 8, color: "#126b64", ...fadeUp(start)
  });
}
```

**File `packages/badge/tests/demo.ts`**

<!-- sw-file packages/badge/tests/demo.ts -->

```ts
import { place, vector, video } from "scenewright/std";
import { badge } from "badge";

export default video({ size: [640, 360], fps: 24, duration: 2 }, () =>
  vector([place(badge("Tide study"), "center")])
);
```

**Manifest — `packages/badge/sw-package.json`.**

<!-- sw-file packages/badge/sw-package.json -->

```json
{
  "name": "badge",
  "version": "0.1.0",
  "main": "index.ts",
  "tests": [
    {"name":"entry","script":"tests/demo.ts","at":[0,0.4,1.5],"scale":0.5,"tolerance":0.004}
  ]
}
```

For a first baseline in a fresh package, run the following steps individually. The first frame is transparent. The later frames should show one centered label. Check the sheet before writing any golden files. Rasterized text can vary by platform and available fonts.

```sh
sw doc packages/badge
sw check packages/badge/tests/demo.ts --strict
sw sheet packages/badge/tests/demo.ts --times 0,0.4,1.5 --cols 3 --tile 320 -o out/baseline.png
sw test packages/badge --update
sw test packages/badge --only entry
```

The test stores three images in `packages/badge/golden/`. Keep those pictures and run `sw test packages/badge` after changes. Inspect differences before replacing an established baseline. Set `samples` in the test entry to bound tracer costs.

## Adaptive previews and motion diagnostics

Run a fast review as soon as a shot works. Use a complete scan before delivery when a missed transition, a flash or a loop seam would spoil the result. All three commands below accept films and native scenes. The first two write machine-readable JSON with `--json`. Save reports separately from the source.

```sh
sw preview film.ts --budget 3s --frames 12 -o preview.png --json > preview.json
sw critique film.ts --all --json -o issues.png > review.json
sw inspect-motion film.ts --around 1.2 --frames 7 -o close.png
```

Open the sheets. Check whether the action is readable on a phone, then inspect a consecutive strip at each suspicious time. Correct the cause in the original scene, animation or shader. Rerun the same analysis. Confirm fixes at delivery resolution.

- `preview` writes a sheet by default. `critique` produces the same diagnostics and writes a sheet only with `-o`. Both include endpoints, sample cut and scheduled impact neighborhoods, refine intervals with large picture changes and prioritize findings for the sheet. Pass `--at 0.4,1.2` for additional events in seconds. `--probes 48` sets the default maximum sample count. `--budget 3s` is a soft sampling budget after compilation, with at least three samples if available. A single frame or replay of simulation state can exceed it.
- `--all` checks every adjacent pair and triple. For a loop add `--loop` to compare the last-to-first jump with normal motion. Render a strip across the wrap as well. The check cannot prove velocity continuity. Intentional holds, cuts, white graphics and flashes may produce review notes. Declare shot cuts so the detector can exclude those transitions. The low-resolution review caps the long edge at 384 pixels and defaults to four samples per pixel for path tracing. Give `--samples N` for a different limit.
- The `sw.critique.v1` report includes `coverage` (sampled count, total, adjacent pairs and completeness), measured `frames`, `events`, `contacts`, `cuts`, `selected` indices and `diagnostics`. Findings include a frame range, time, evidence, a proposed edit and arguments for `inspect-motion`. `passed` means no hard error among the observations. It cannot certify unobserved frames or creative quality. `--strict` fails on nonfinite pixels, failed scheduled box contacts in a native document or a requested loop discontinuity. Inspect every review note even when the process exits successfully.
- Scheduled contact checks read the native document. If a film builds the scene in code, use `sw do` on the shared operations first. Use `auditMotion` for clearance between events. Use `sw direct` for camera and lighting changes.

### Restart a long render

`sw render film.ts -o final.mp4` automatically checkpoints exports of five seconds or longer in independent chunks of about two seconds. Run the same command again after interruption. The adjacent `final.mp4.sw-resume` directory holds complete chunks and a digest of the graph, input files, executable, renderer and quality settings. Corrupt, incomplete and changed chunks are rebuilt. Stateful simulation nodes replay earlier steps as needed. The final mux adds audio once and verifies video packet count and duration with FFprobe before replacing the requested MP4. Keep FFmpeg and FFprobe on PATH.

Use `--checkpoint-frames 30` to change the interval or force checkpoints for a shorter MP4. Use `--keep-checkpoints` to retain completed chunks for subsequent identical exports. Use `--no-checkpoint` for one continuous encode. Chunk boundaries can change compression. Preview scale, sample count and delivery quality are separate choices.

## Rendering and delivery

### Choose a rendering path

| Goal | What to run | What to judge |
|---|---|---|
| Check assembly | `sw view study.scene.json --looks front,right,top,persp --clay --size 960x540 -o out/assembly.png` | Proportions, unintended intersections, symmetry and contact |
| Check the shot | `sw sheet study.scene.json --realtime --count 6 --cols 3 --tile 320 -o out/timing.png` | Framing, staging and continuity |
| Isolate a surface | `sw view study.scene.json --camera main --at 1 --pass roughness -o out/rough.png` | Spatial variation, mapping, seams and values |
| Check light transport | `sw view study.scene.json --pathtrace --at 1 --samples 12 --size 960x540 -o out/light.png` | Emission, transmission, reflections, contact shadows and the read of forms |
| Time a representative segment | `sw render study.scene.json --pathtrace --fast --from 0.5 --to 1 --no-encode` | Frame cost and any compilation or memory errors during playback |
| Deliver animation | `sw render study.scene.json --pathtrace --quality high -o out/finished.mp4` | Play the actual encoded file, including the start, end and all cuts |

Use a single path-traced job at a time. Close a live preview that competes for the same GPU. Budget for the entire frame count and inspect the estimate from `sw check`. Compilation, denoising, animated geometry, texture residency, temporal history and encoding can change the cost. Time a short range with the intended settings before committing to a long render.

For scene documents, `--realtime` is useful for structure and timing. `--pathtrace` forces the tracer. In film scripts, choose tracing in the stage or scene source. `--fast` changes how traced stages render, using history across frames. Watch for softness, lag, trails and isolated bright dots, especially around reveals. Compare a short moving range against final quality. `--quality draft`, `final`, `high` and `hardware` control MP4 encoding. Encoder availability depends on the installation. `--no-encode` produces no movie.

### Diagnose quality before adding samples

- Record frame, camera, size, renderer, override state and settings. Establish the cleanest comparison first. Fix placement, UVs and exposure before adjusting denoising.
- In the scene `render` operation, increase `samples` for variance and `bounces` for paths that have to cross several interfaces or reflect repeatedly. A larger `--samples` cap alone cannot raise the authored sample count. Use `--size` for scene output dimensions and `--scale` for proportional texture scaling. Avoid combining them while measuring.
- `denoiseStrength` (0–4) controls filtering. `adaptiveThreshold` (0–1) controls adaptive sampling. `indirectClamp` (nonnegative) limits indirect highlights. Zero disables the corresponding feature. Compare one change at a time. Denoising can erase relief. Aggressive adaptation can miss small bright paths. Clamping can bias a glass or emissive scene darker.
- Use `--software-rays` to compare the WGSL traversal with hardware acceleration when diagnosing a ray intersection discrepancy. Keep all other settings fixed.
- Read `sw stats` at the graph output and at the earliest suspect node. Inspect the same pixel with `sw probe` and show the intermediate texture. A film can have a correct simulation buffer, a valid draw pass and a final composite that hides both.

```sh
sw stats intro.ts --at 1 --region 0,0,480,540 --json
sw probe intro.ts --at 1 --pixel 160,260 --stacks
sw frame intro.ts --node ink --frame 24 -o out/title-layer.png
sw inspect intro.ts --at 1 --all --json
sw profile intro.ts --frames 8
sw check intro.ts --strict
```

Compare `sw explain study.scene.json --camera main --at 1 --pixel 400,255` with the appropriate scene pass. It reports the rasterized material at that pixel before camera post-processing. A traced ray reflected in glass, a motion-blurred highlight or a distorted pixel can come from elsewhere. For a film, `sw probe` follows texture values in the graph.

### Linear images and compositing passes

```sh
sw view study.scene.json --at 1 --camera main --size 1920x1080 -o out/layers.exr
sw frame intro.ts --node wash --at 1 -o out/wash.exr
sw frame intro.ts --node wash --at 1 -o out/wash.pfm
```

`sw view` on a scene with an `.exr` output selects the native tracer and writes an uncompressed scanline OpenEXR. Its 19 float channels are grouped below. Apply your display transform once in the compositor. A PNG includes display processing. The linear scene beauty precedes display exposure, tone mapping, flat background color and lens post-processing. It includes optical depth of field, motion sampling and configured denoising.

| Channels | Interpretation |
|---|---|
| `R G B A` | Premultiplied scene-linear radiance, sRGB primaries, and coverage |
| `N.X N.Y N.Z` and `Z` | World shading normal and ray distance in meters. Zero distance on a miss, maximum 65504. |
| `albedo.R albedo.G albedo.B` | Linear first-hit surface color |
| `material.roughness material.metallic material.transmission material.ior` | Evaluated first-hit properties |
| `motion.X motion.Y motion.valid` | Pixel displacement from the previous frame and validity. Camera and rigid transforms only. A cut resets displacement. |
| `objectID` | Renderer index, 0 on a miss, 60000 for the implicit floor. Treat as frame data. Save a separate mapping to stable scene paths when needed. |

Auxiliary channels describe one pinhole hit at the nominal frame time, including the first interface on transparent objects. Edges can differ from the beauty. The GPU sources are half-float, so integer IDs above 2048 can lose precision even in a float file. `sw frame` on a film or an explicit texture node exports that node's own image. Its RGBA may already be display transformed. Choose the correct node before exporting.

## Live editing and exports

### Use a local session for repeated questions

From the project directory run `sw serve intro.ts --port 7878`. Leave it running and open `http://127.0.0.1:7878/`. Scrub, select a node, pick an item and inspect its source. Use `--scale 0.5` for smaller previews. A session tracks source, imported files and overrides. If a rebuild fails, the last working graph can remain on screen. Check the revision and error in `/api/state` before trusting a frame.

A second terminal can query the same session. Quote URLs containing `&`. Stop the server with Ctrl-C when finished.

```sh
curl -fsS 'http://127.0.0.1:7878/api/state'
curl -fsS 'http://127.0.0.1:7878/api/frame?t=1&format=png&node=wash' -o out/live.png
curl -fsS 'http://127.0.0.1:7878/api/inspect?t=1'
curl -fsS 'http://127.0.0.1:7878/api/pick?t=1&x=120&y=270'
```

Use `frame=N` instead of `t=SECONDS` for frame selection. Default images are JPEG. On a session serving `dots.ts`, query `/api/table?node=points&t=1` for a buffer. Subscribe to `/api/events` for server-sent rebuild events. Check the node list again after a rebuild. `POST /api/override` accepts JSON such as `{"id":"title","set":{"at":[120,300]}}`. This writes a persistent change. `{"id":"title","remove":true}` removes that ID's overrides.

### Keep a reversible adjustment separate from the script

```sh
sw override intro.ts
sw override intro.ts title 'color="#ffd166"'
sw frame intro.ts --at 1 -o out/adjusted.png
sw frame intro.ts --at 1 --no-overrides -o out/source.png
sw override intro.ts title color=null
```

An explicit stable `id` exposes editable values. List them first. A layer beside `intro.ts` named `intro.overrides.json` follows the script into future checks and renders. Use JSON literals and quote the whole assignment. A nested key such as `params.drift=0.4` on `wash` changes one parameter. Text and shapes expose placement, transforms and color, plus type-specific values such as font size or rectangle radius. 3D objects expose transforms, visibility and material settings. A stage can expose camera, lighting, exposure and samples. Use `overridable` for application-specific settings. Review warnings for IDs that no longer exist.

Setting a key to `null` removes that assignment. `sw override intro.ts title --remove` clears the ID and `sw override intro.ts --clear` clears the layer. Preserve any pre-existing choices when testing someone else's project. Include the active layer with delivery or deliberately incorporate the agreed values into source and verify the resulting frame.

### Interchange formats

```sh
sw export study.scene.json -o out/study.glb
sw export elements/stand.ts -o out/stand-model
sw web intro.ts --realtime -o out/web
```

- The scene GLB is a static snapshot at the start, with meshes in place and basic material data. Keep the SW scene and operations for animation, constraints, procedural recipes, custom shading and full appearance. Reopen the GLB in the destination tool to check scale, axes and materials.
- An element export writes `model.bin` and `model.json` to a directory. Keep both.
- The browser export is a WebGPU player, graph and data. Serve the folder over HTTP on localhost or a secure host. Text, shapes and footage use rendered images. Kernels and simulations run in the browser. Use `--realtime` for predictable previews. Browser tracing has a limited sample budget. The web player has no sound. Deliver a rendered movie if sound or exact native appearance matters.

## Command index

Each row gives the command after `sw`. Capital words stand for your input. Brackets denote an optional argument. `SCENE` ends in `.scene.json`. `SOURCE` generally accepts a scene or a film. Buffer, layout, race and audio reports require corresponding content. `PATH` means an object path inside a scene. For precise defaults and supported combinations use `sw help COMMAND` or `sw COMMAND --help`.

### Author, inspect and optimize scenes

| Command | Purpose and useful options |
|---|---|
| `new SCENE` | Create an empty document. `--force` replaces one. |
| `ops` | Print available operations with examples. |
| `do SCENE [OPS...]` | Apply inline JSON or `-f FILE`. `-f -` reads standard input. `--dry-run --json` previews the transaction. |
| `describe SCENE [PATH]` | Inspect facts and issues. Filter with `--tag TAG` or `--depth N`. Supports `--json`. |
| `measure SCENE A B` | Direction, distance, clearance and bounds overlap of two paths. Supports `--json`. |
| `log SCENE` | Read the batch history. Use `--json` for the operations. |
| `undo SCENE` | Reverse the last saved batch. |
| `analyze SCENE [PATH]` | Read compiled geometry counts, materials, attributes and field dependencies. |
| `query SCENE PATH --at 0,0.1,0.2` | Closest rest surface in world meters. |
| `sample SCENE PATH --points 12 --seed 9` | Seeded local positions, normals and UVs sampled over area. |
| `evaluate SCENE FIELD --at 0,0,0` | Evaluate in local space. Supply `--uv 0,0 --normal 0,1,0 --time 0` as needed. |
| `mesh SCENE PATH` | Inspect an editable cage. `--select JSON`, `--limit N` (0–128), `--preview NEW.png`. |
| `textures SCENE` | Report source dimensions, mips and residency. Model changes with `--limit 8192 --budget-mib 256`. |
| `explain SCENE --pixel 400,255` | Rasterized inputs at a pixel. Optional `--camera main --at 1`. |
| `verify SCENE -f SPEC` | Evaluate requirements, exit nonzero on violations. |
| `fit SCENE -f SPEC -o NEW.ops.json` | Find an edit and optionally save the candidate batch for review. |

### Render and diagnose

Common rendering flags where supported include `--scale 0.5`, `--samples 8`, `--fast`, `--realtime`, `--software-rays` and `--no-overrides`. Scene-specific choices include `--size 960x540`, `--pathtrace`, `--camera NAME`, `--clay`, `--hide pathA,pathB` (including descendants) and `--look` with `front`, `back`, `left`, `right`, `top` or `persp`. Use `--pass` with `normals`, `albedo`, `roughness`, `metallic`, `depth`, `uv`, `curvature` or `emission`. Remove all diagnostic and visibility overrides before final delivery unless they are intentional.

Commands marked **frame** accept `--at SECONDS` or `--frame INDEX` and optional `--node ID`. Times and pixel lists are comma-separated without spaces. Frame indices start at 0. Shot numbers start at 1.

| Command | Purpose and useful options |
|---|---|
| `check SOURCE` | Check compilation, kernels, sample frames and applicable layout and motion diagnostics. `--strict` fails on warnings. `--no-types` skips TypeScript checking. |
| `view SCENE` | Still or grid. `--at 1 --looks front,main,top,persp -o views.png`. Single scene camera for multilayer EXR. |
| `frame SOURCE` | **frame**. Write a texture with `-o FILE.png`, `.pfm` or `.exr`. |
| `direct SCENE` | `--subject PATH --lighting studio -o edits.json` or `-f brief.json --details`. |
| `preview SOURCE` | Adaptive sheet. `--budget 3s --probes 48 --frames 12 -o preview.png --json`. |
| `critique SOURCE` | Motion diagnostics. `--all --json`, optional `--loop --strict -o review.png`. |
| `sheet SOURCE` | `--count 8 --from 0 --to 2` or `--times 0,0.5,1`. Optional `--cols 3 --tile 320 --node ID -o sheet.png`. |
| `review SOURCE` | Strips around cuts and flagged motion. `--frames 7 --around 0.4 --tile 320 --limit 10 -o DIR`. |
| `render SOURCE` | `-o FILE.mp4`, `--quality final`, `--from T --to U` or `--shot N`. Use `--no-encode` for timing only. MP4 supports `--checkpoint-frames N`, `--keep-checkpoints` and `--no-checkpoint`. |
| `graph SOURCE` | List node IDs and source locations. Use `--json` for the compiled graph. |
| `inspect SOURCE` | **frame**. Inspect items, bounds and visibility. `--all` includes transparent items. Supports `--json`. |
| `stats SOURCE` | **frame**. Check brightness, contrast, clipping, nonfinite values and occupied bounds. `--region X,Y,W,H --json`. |
| `probe SOURCE --pixel X,Y` | **frame**. Report values through the texture graph. `--stacks` includes creation stacks. |
| `table SOURCE --node ID` | **frame**. Inspect buffer values and statistics. `--rows 0-3` or `--rows all`, `--distance-to 480,270:pos`, `--json`. |
| `profile SOURCE` | **frame**. Measure GPU milliseconds per node averaged over `--frames N`. |
| `race SOURCE` | Race positions, laps, lanes and speed at boundaries or `--times 0,1,2`. Supports `--json`. |
| `audio SOURCE` | Analyze loudness, silences and clipping. `-o mix.wav` saves the mix. |
| `fonts [FILTER]` | Find installed font families. |
| `shape ELEMENT` | Inspect element silhouettes, creases and gaps. `--reference FILE --view side --facet 20 -o shape.png`. Views are `front34`, `front`, `side`, `top`, `rear34` and `rear`. `--no-check` skips per-part checks. |

### Share, test and discover

| Command | Purpose and useful options |
|---|---|
| `serve SOURCE` | Local live viewport and HTTP API. `--port 7878`. |
| `override SCRIPT [ID] [VALUES...]` | Inspect or set persistent script adjustments. `--remove` drops one ID, `--clear` clears the layer. |
| `web SOURCE -o DIR` | WebGPU export. Use `--realtime` for stage previews. |
| `export INPUT -o DEST` | Scene to GLB, or element to a directory of model data. |
| `test PACKAGE` | Compare package golden frames. `--only NAME` restricts tests. `--update` replaces expected pictures, so review changes first. |
| `doc MODULE [NAME]` | Inspect an installed library module, package directory or TS file and optionally filter exported declarations. |
| `help [COMMAND]` | Show usage. `sw --version` reports the build's version string. |

## Troubleshooting

| Symptom | Check and repair |
|---|---|
| The CLI rejects a batch | Read the first failing operation and field. Compare `sw ops` and `sw doc scenewright/scene`. Check JSON quoting and units. Run a smaller dependency-complete batch with `--dry-run --json`. |
| The CLI succeeds but the result looks wrong | Read issues in the response. Inspect the affected paths and the camera. Compare bounds, contact points and an isolated clay view. Look for duplicate surfaces, inherited pivots and stale overrides. |
| A part floats despite `place.on` | A bounds plane can span a hole. Use `sw query` at contact and `sw measure` to compare bounds. Move the support or use a contact-aware simulation. |
| A selection changes after editing a recipe | Query the same `before` step again. Check revision, count and preview. Rebuild the predicate from features and adjacency. Never accept a changed selection by silently dropping its guards. |
| Motion leaves the four fixed views | Inspect `--looks front,right,top,persp --at 0` for structure, then `--camera main --at 1` and a sheet through the actual movement. Fixed looks can crop a moving object while the shot camera frames it correctly. |
| A spinning part slows or reverses | Compare adjacent frame phases and motion substeps. Reduce rotation per sample, increase cadence or change shutter duration. Distinguish pose interpolation from temporal aliasing in the movie. |
| An animation plays with the wrong easing | Check whether the signal belongs to a clip, a scene track or a film helper. Inspect the accepted easing vocabulary for that API and sample a midpoint. |
| Physics jitters, stretches or starts explosively | Check meters, mass, initial overlap and collider dimensions. Raise solver substeps for fast motion. Inspect contacts and strain before tuning damping. Regenerate caches after changing the source. |
| An image is blurry or an allocation fails | Compare `sw textures` with the file dimensions, priorities and actual device. Check the UV pass, repeat scale, mip footprint and mapping. Budget for intermediate targets as well as maps. |
| A traced render is dark or noisy | Check normals, exposure and light geometry. Compare a diffuse surface under the same light. Isolate transmission depth, roughness, path count, environment intensity, clamping and denoising separately. |
| A title or shader vanished | Inspect the graph with `sw graph intro.ts`, run `sw inspect intro.ts --all` and check the relevant `--node` frame. Check alpha, signal time, compositing order and the active override layer. |
| A server frame never changes | Inspect `/api/state` for build errors and confirm the source and port. Compare a fresh CLI frame. A failed rebuild can leave a previous revision visible. |
| A script works here but fails on a second machine | Compare actual features with `sw ops` and `sw doc`, filenames and case, relative assets, installed fonts, codecs, GPU limits and override files. Run from a clean project copy. |
| The movie differs from a verified still | Match frame number, shot selection, active overrides, size, quality mode, sample cap, time range and color transform. Check neighboring frames for temporal accumulation. Play the encoded segment and inspect the audio mix. |

### Handoff checklist

1. Keep the scene, ordered operation files, TS sources, relative media, dependencies, specs and any intended overrides together. Record which batches are alternatives. Include history if the next agent needs undo.
2. Record the installed build, exact render commands, cameras, times, FPS, dimensions, samples and seeds. Include reproducible checks and the expected measurements.
3. Save a four-view sheet, representative camera frames and a motion strip when relevant. Read the images and inspect the delivered file. Report warnings, unsupported effects, approximations and visible artifacts plainly.
4. Give the next agent a project-relative starting command, the path to edit and the test that protects the intended result. A useful instruction is “Run `sw verify study.scene.json -f study.verify.json`, edit the `glaze` material in a new batch and compare frame 24 with the previous still.”
