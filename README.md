# SceneWright

A programmatic 3D engine for agents: a scene is a text document, changed by operations, drawn on the GPU.

No interface, no hidden state. The scene is a file (`room.scene.json`); an operation names everything it
touches and either applies whole or not at all; every change answers with what is now true — sizes,
positions, what rests on what, what is wrong — in milliseconds, without rendering. Pictures come from
the same document: a real-time rasterizer (hundreds of frames a second) and a path tracer (real light
transport), four labelled views in about a second.

- [Shader studies](lib/studies/README.md) — 1,000 offline animated shaders, reusable WGSL functions and a weathered metal finish. Search with `sw studies cloud`.
- [SW_AGENT_GUIDE.md](SW_AGENT_GUIDE.md) — standalone manual for agents using an installed `sw`, with runnable examples and a command index
- [GUIDE.md](GUIDE.md) — scene and film authoring reference with links to examples in this repository
- [Scene language](LANGUAGE.md) · [Modeling](GEOMETRY.md) · [Optics and textures](TRANSPORT.md)
- [Named mesh edits](EDITMESH.md) · [Spectra, caustics and denoising](LIGHTPATH.md)
- [Characters](CHARACTER.md) · [Physics](PHYSICS.md) · [Constraints, shots and fitting](DIRECTING.md)

## Linux x64

The [Linux bundle](tools/linux/README.md) runs on Debian 12 x64 with software Vulkan on CPU-only hosts. It includes the CLI, skill, standard library, type checker, fonts and video tools. Extract it and add `scenewright/bin` to PATH.

## Install with npm

The [scenewright npm package](https://www.npmjs.com/package/scenewright) includes the native CLI,
TypeScript library and official agent skill for **Apple Silicon Macs**. Use an arm64 build of
Node.js 20 or newer. For other platforms, see [Build from source](#build-from-source).

Install FFmpeg for video and audio. With Homebrew, run the following in Terminal.

```sh
brew install ffmpeg
npm install -g scenewright
sw --version
```

If another tool uses the name `sw`, use `scenewright` instead. You can now
[create your first scene](#a-scene-in-six-commands) in an empty directory.

### Install the agent skill

Run the command for your agent, then start a new session.

```sh
# Codex
sw skill install "${CODEX_HOME:-$HOME/.codex}/skills"

# Claude Code
sw skill install "$HOME/.claude/skills"
```

For other agents, run `sw skill path` and point the agent at `SKILL.md` in that directory.
The installer preserves existing skills. To update a copy, move its `scenewright` folder
aside and run the install command again.

## A scene in six commands

```bash
sw new room.scene.json
```

```bash
sw do room.scene.json '{"op":"add","path":"plinth","shape":{"kind":"box","size":[0.6,0.75,0.6]},"place":{"on":"ground"},"color":"#8a5a2b"}'
```

```bash
sw do room.scene.json '{"op":"add","path":"mug","shape":{"kind":"cylinder","radius":0.04,"height":0.1},"place":{"on":"plinth","at":[0.1,0.1]}}'
```

```bash
sw describe room.scene.json
```

```bash
sw view room.scene.json --looks front,right,top,persp -o out/room.png
```

```bash
sw export room.scene.json -o out/room.glb
```

`sw ops` lists the operations with an example of each. `sw measure`, `sw undo`, `sw log`,
`--dry-run` and `--json` are there for the rest. `examples/scenes/desk.ops.json` builds a furnished
desk in one batch.

**Physics** is part of the document: give an object `"physics": {}` and it is a rigid body that falls,
collides, slides and comes to rest over the scene's duration, against everything else in the scene.
Nothing is recorded; the same scene gives the same motion every time, and `sw describe` says what each
body does (what it hits, when and where it stops) without rendering a frame.
`examples/scenes/dominoes.ops.json` is a ball down a ramp into a row of dominoes.

## Build a small study

Each file below is an operation batch. Run it once on an empty document. TypeScript batches
generate the same editable operations as JSON, including any baked motion. Change a generator
and rerun it on a fresh document to change the bake.

```sh
sw new glass.scene.json
sw do glass.scene.json -f examples/scenes/glasshouse.ops.ts
sw view glass.scene.json --looks front,right,top,persp --clay --size 960x540 -o layout.png
sw check glass.scene.json --pathtrace
sw view glass.scene.json --pathtrace --size 1920x1080 --samples 48 -o still.png
```

| Study | What to change |
| --- | --- |
| [Growing dominoes](examples/scenes/chain.ops.ts) | Change the spacing or growth, then [verify impacts and inspect consecutive frames](SW_AGENT_GUIDE.md#falling-tiles-impacts-and-moving-shadows). |
| [Surface samples](examples/scenes/surfaces.ops.ts) | Adjust physical grain size, panel spacing and roughness across eight finishes. |
| [Polygon cage](examples/scenes/topology.ops.json) | Edit the control geometry and inspect the subdivided result. |
| [Spatial queries](examples/scenes/spatial.ops.json) | Move a source and inspect the surfaces that sample it. |
| [Glass](examples/scenes/glasshouse.ops.ts) | Change the absorption of a liquid or the thickness of the coating. Compare highlights in a scene-linear EXR. |
| [Walking mannequin](examples/scenes/walk.ops.ts) | Adjust the stride and inspect foot placement during support. |
| [Skinned joints](examples/scenes/character.ops.ts) | Compare linear and dual-quaternion skinning on the two articulated lamps. |
| [Fabric](examples/scenes/drape.ops.json) · [Rigid joints](examples/scenes/joints.ops.json) | Vary the wind or drive and inspect the motion. |
| [Beads](examples/scenes/particles.ops.ts) · [Wave tank](examples/scenes/fluid.ops.ts) | Edit the emitter or acceleration and regenerate the samples. |
| [Tracked reach](examples/scenes/rig.ops.json) | Edit the target, then [verify contact and fit the framing](DIRECTING.md) across the shot. |

For motion use `sw view` with `--at` in seconds for one frame or `sw render` with `-o clip.mp4`
for the whole sequence. See [the guide](GUIDE.md) for units and authoring conventions.

## Status

- **Scenes**: objects by path with hierarchy, shapes as descriptions (box, sphere, cylinder, cone, torus,
  plane, lathe, solids combined with rounded joins, .glb models), named materials, cameras, light,
  keyframes on any transform; placement by relation (`on`, `beside`); checks on the document alone
  (mid-air, pass-through, wrong units, blocked or badly framed cameras); undo; GLB export.
- **Drawing**: the same scene by a real-time renderer and a path tracer (glass, lamps, depth of field,
  motion blur, fog; checked against Mitsuba 3), with depth and object-id buffers behind `inspect` and `probe`.
- **Films**: a TypeScript script composites scenes (`world("room.scene.json", { camera })`), 2D text and
  shapes, footage and sound over time; simulation, Gaussian splats, neural nodes and user-written GPU
  kernels live at this layer.
- **Live**: `sw serve` keeps a scene or film open with a viewport in the browser and a JSON API; a scene
  redraws when `sw do` changes it.
- **In the browser**: the engine compiles to WebAssembly (`crates/web`); `sw web` exports a film a browser plays.

## Build from source

Use Rust 1.93 or newer and put `ffmpeg` and `ffprobe` on your PATH. The optional
`npm install` step in the checkout adds TypeScript checking to `sw check`.

```bash
git clone https://github.com/FumeDev/scenewright.git
cd scenewright
cargo build --release -p sw
npm install
export PATH="$PWD/target/release:$PATH"
```

```bash
./target/release/sw view examples/scenes/desk.scene.json --pathtrace -o out/desk.png
```

```bash
./target/release/sw check examples/promo.ts
```

```bash
./target/release/sw render examples/promo.ts -o out/promo.mp4
```

```bash
./target/release/sw sheet examples/promo.ts --count 12 -o out/promo-sheet.png
```

```bash
./target/release/sw serve examples/live.ts
```

Other commands: `inspect`, `frame`, `stats`, `probe`, `table`, `audio`, `graph`, `profile`, `fonts`, `doc`,
`test`, `override`, `web` (`sw --help`).

The browser build (optional) needs two more tools; the script says which:

```bash
./tools/build-web.sh
```

Then serve the project folder over HTTP and open
`/crates/web/www/index.html?script=examples/flag.ts&font=/path/to/a/font.ttf` (text needs a font file: a page
cannot see the system's).

## Layout

| Path | What |
|---|---|
| `crates/scenewright/src/scene` | The core: `mod` (the document and its validation), `ops` (operations, history), `eval` (hierarchy, relations, boxes, cameras), `report` (describe, measure, issues), `lower` (the scene as a draw list with sampled motion), `export` (GLB) |
| `lib/scenewright/world.ts` | Scenes as pictures: meshes from shape descriptions, `world()` for films, the looks sheet, the export |
| `crates/scenewright` | The GPU executor and everything under the scene: `graph` (data model), `wgsl` (kernel front-end), `exec` (GPU executor), `script` (TypeScript runtime), `vector` (text and shapes), `media` (clips, pictures, audio mix), `sink` (encode), `perceive` (frames as numbers), `lint` (layout checks), `stage3d` (where 3D objects are on screen, 3D checks), `model` (glTF import), `bvh` (ray hierarchies for kernels), `clock` and `files` (the two things a browser lacks), `assets` (data files and splat captures), `generate` (files from outside programs, kept by hash), `package` (packages and their documentation) |
| `crates/sw` | The command line; `scene_cmd.rs` (new, do, describe, measure, undo, log, view, export); `serve.rs` (the live session), `viewport.html` (its page), `web_player.html` (the WebGPU player `sw web` exports) |
| `crates/web` | The engine for the browser: a WebAssembly build with a canvas, and the page that runs scripts in the browser's own JavaScript engine (`www/index.html`) |
| `lib/scenewright/index.ts` | The core authoring API: seven node kinds, time scopes, vector items |
| `lib/scenewright/std.ts` | Standard library written on the core: compositing, layout, scenes and transitions, blur, bloom, presets |
| `lib/scenewright/stage.ts` | The 3D stage, also library code: meshes, camera, materials, lighting, shadows, glow, hooks, placement |
| `lib/scenewright/trace.ts` | The path tracer and its denoiser, also library code, on multi-sample kernels, keyframed tables and ray hierarchies |
| `lib/scenewright/splat.ts` | Gaussian splats, also library code: sorting, drawing, panoramas, objects inside a capture |
| `lib/scenewright/neural.ts` | Networks as WGSL functions, learned pictures and filters, generated files |
| `packages/` | `banner` (a waving flag), and the solvers sub-agents wrote: `drape` (cloth with collisions), `fluid` (particle fluid), `smoke` (grid fluid) — each with golden tests |
| `tools/splats/courtyard.py` | Writes the splat scene `examples/courtyard.ts` uses, in a trainer's file format |
| `tools/neural/` | Trains small networks with numpy alone (`fit_image.py`) |
| `tools/reference/cornell.py` | The comparison against Mitsuba 3 (needs `.venv-ref/` with `mitsuba` and `numpy`) |
| `lib/std.wgsl` | Helper functions available in every kernel |
| `examples/scenes` | `desk.ops.json` (a desk, chair, monitor and lamp as one batch of operations) and the scene it makes |
| `examples/` | Films: `promo.ts` (three scenes, footage, music), `shapes.ts` (layout and diagram), `particles.ts` (a million simulated particles), `orbs.ts` (a ray-marched scene in one kernel), `product.ts`, `trophy.ts`, `bars3d.ts`, `mug.ts` (3D stage), `glass.ts`, `shafts.ts` (path traced), `landscape.ts` + `terrain/` (a terrain generator as a module), `flag.ts` (a cloth solver with commentary), `courtyard.ts` (objects inside a splat capture), `neural.ts` (a picture held in a network), `live.ts` (for the viewport), `agents/` (films written by sub-agents from the guide alone) |
| `examples/media` | Sample clip, music and logo used by the examples and tests |
| `crates/m0-spikes` | Milestone 0 benchmarks, kept for reference |
| `reference/js-prototype` | Tables from the dropped browser prototype |

## Tests

```bash
cargo test --release --workspace -- --test-threads=1
node_modules/.bin/tsgo -p tsconfig.json --noEmit
node_modules/.bin/tsgo -p tsconfig.scene.json --noEmit
```

`tests/scene.rs` covers the document (placement, operations, undo, checks, the file's stability) and, on
the GPU, that an object is drawn where the document's arithmetic says it is. The other end-to-end tests run on the real GPU: clean frames, provenance, bit-identical seeking of a simulation,
frame-accurate clips in any order, scene-local clocks, script data reaching kernels, layout checks, projected 3D
boxes against rendered pixels, shadows, 3D checks, model import, tracked labels and grouped objects, the path
tracer against closed-form answers (furnace, light in a closed sphere, a sunlit plane, glass, fog, lens and
shutter blur), solver stages in their declared order, saved states, splat projection and ordering, panoramas and
panorama lighting, objects inside a capture, a network against the same network on the CPU, the generation
cache, the override layer, package imports, and the live session over HTTP. Each package also has its own:

```bash
./target/release/sw test packages/banner
```

## License

SceneWright is licensed under the [Apache License 2.0](LICENSE).

Bundled third-party materials retain their own licenses. See the shader studies’
[MIT license](lib/studies/LICENSE), [credits](lib/studies/credit.md), and
[third-party notices](lib/studies/THIRD_PARTY_NOTICES.md).
