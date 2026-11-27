# Scenewright — plan (redrawn 2026-11-10)

Working name. A programmatic 3D engine that models drive: a scene document changed by operations,
drawn on the GPU. (It began as a video engine; see "Re-architecture: the scene is the core" at the
end for why and how the core was turned over on 2026-11-25. Everything before that section describes
the film layer and the GPU executor, which are still what draws.)

## Thesis

Models will get 10–100× smarter. The engine must never be the thing that limits them.
So the engine is a **programmable GPU substrate**, and everything that makes it easy today
(semantic placement, presets, auto-framing) is a **library written on top of it** — readable,
extensible and bypassable by the model.

A fixed vocabulary helps a weak model and caps a strong one. We ship the vocabulary as code, not as the format.

## What limits a much smarter model

| Limit | What the engine must provide |
|---|---|
| Expressiveness | Anything computable on a GPU is expressible: geometry, materials, simulation, light transport, post, neural inference |
| Feedback | The model can see and measure everything it made, cheaply, exactly, at any time |
| Accumulation | What it wrote yesterday is a reusable, tested package today |
| Compute | Fast preview tier; reference-quality tier; incremental recomputation |

## Architecture

```
  author code (TypeScript + WGSL kernels)          ← models write this
        │  runs once per edit, sandboxed, deterministic
        ▼
  scene/compute graph (structured, stable IDs, provenance to source lines)
        │  + override layers (what a future editor writes)
        ▼
  graph executor (Rust, wgpu) — content-addressed cache, incremental
        │
        ├─ passes: vector2d · raster · pathtrace · splat · volume · compute · infer · composite
        ├─ media: video decode in, audio graph, encode out
        └─ perception: any buffer, any frame, any region → numbers or pixels
```

### 1. Authoring: real code

- **TypeScript** for structure. Type-checked before anything renders, so most mistakes come back as
  compile errors with line numbers. Runs in an embedded sandbox: no ambient I/O, seeded randomness, no wall clock.
- **WGSL kernels** for anything per-pixel, per-vertex or per-particle. The model writes GPU code directly.
  The engine validates it, reflects its parameters, and binds them from TypeScript.
- **WebAssembly modules** for heavy CPU-side work (importers, mesh processing) in any language. Later tier.
- The script runs when the source changes, not per frame. Per-frame change is expressed as signals and kernels,
  which the native executor evaluates.

### 2. Core concepts (small, general, composable)

- **Signal** — any parameter as a function of time: constant, keyframes, expression, or kernel output.
- **Resource** — typed GPU buffers and textures, time-indexed, cacheable.
- **Kernel** — user GPU code in four shapes:
  - *image* (texture → texture: effects, generators, compositing)
  - *compute* (buffers → buffers: procedural geometry, particles, anything)
  - *surface* (material: returns physically based parameters; used by both render tiers)
  - *field* (implicit geometry and volumes: signed distance / density functions)
- **Simulation** — a step kernel plus state buffers. Deterministic fixed steps from t=0, with checkpoints so any
  frame is seekable.
- **Stage** — the 3D scene: prims with stable paths, transforms, instancing at GPU-buffer scale, meshes, curves,
  volumes, Gaussian splats, lights and cameras in physical units.
- **Pass** — a renderer invocation producing named buffers (color, depth, normal, object ID, motion, albedo…).
- **Neural node** — model inference inside the graph (denoisers, learned textures, motion models).
  Calls to external generative services are cached by content hash, so a project stays reproducible.
- **Package** — a module with typed parameters, docs and golden-frame tests.

### 3. Render tiers (one scene, three ways to draw it)

1. **Real-time** — rasterizer plus Vello for 2D vectors and text. For preview, verification and motion graphics.
2. **Reference** — GPU path tracer with denoising, physical camera (depth of field, motion blur), volumes.
   Defines the quality ceiling. Seconds per frame, not milliseconds.
3. **Neural** — optional generative passes conditioned on the engine's depth/normal/ID/motion buffers.

Color is scene-linear with a film-grade output transform from day one.

### 4. Perception API (the model's eyes)

Available from the CLI and from a long-lived server, so an agent session gets answers in milliseconds.

- `frame(t, {buffers, region, scale, quality})` — any buffer of any frame, cheaply.
- `inspect(t)` — every prim: world and screen bounds, coverage, exact occlusion from the ID buffer.
- `probe(pixel)` — what is here: prim, material, depth, **and the source line that created it**.
- `stats(region)` — exposure histogram, clipping, contrast, sharpness, noise estimate.
- `trace(prim, t0, t1)` — a prim's motion as a table.
- `diff(revA, revB)` — what changed between two versions, in pixels and in scene terms.
- `check` — lint rules over every frame. Rules are library code, so models can add their own.
- `profile` — milliseconds and memory per pass, so cost is something a model can reason about.
- `sheet` — contact sheets and multi-view layouts for vision input.

Left open, not promised: differentiable rendering, so a model can fit a scene to a reference by optimization.

### 5. Easy mode = the standard library

`std/layout` (place, stack, safe areas) · `std/motion` (enter/exit presets, easing, stagger) ·
`std/text` · `std/camera` (shot sizes, lenses, orbit/dolly/crane, focus by target) ·
`std/lighting` (named setups, sun and sky by time of day) · `std/primitives` · `std/materials` ·
`std/media` (clips, trims, audio) · `std/check` (lint rules).

This is the earlier declarative design, reborn as code a model can read and extend.

### 6. Editor readiness

The script evaluates to a structured graph with stable IDs. Editor changes are stored as override layers on top
(non-destructive, like USD). The editor's viewport is the same executor; its protocol is the same server.

## Illustrative authoring sketch

API names are not final.

```ts
import { video, text, mesh, kernel } from "scenewright";
import { orbit } from "scenewright/std/camera";

// Uncapped: the model writes the GPU code itself.
const ocean = kernel.surface(/* wgsl */ `
  fn displace(p: vec3f, t: f32) -> vec3f { /* sum of Gerstner waves */ }
  fn surface(s: SurfaceIn) -> Material   { /* water: transmission, roughness from foam */ }
`);

export default video({ size: "4k", fps: 24 }, (v) => {
  v.shot({ duration: 6 }, (s) => {
    const world = s.stage({ render: "pathtrace" });
    world.add(mesh.grid(1024).material(ocean));
    world.camera(orbit({ target: [0, 0, 0], lens: 35, aperture: 2.8, azimuth: [20, 60] }));

    // Easy mode: one library call.
    s.add(text("Open water", { size: 140 }).place("bottom-left").enter("fade-up", { by: "word" }));
  });
});
```

## Milestones — each ends with a proof

| # | Build | Proof |
|---|---|---|
| 0 ✅ | Spikes: wgpu + Vello + GPU readback → encoder; embedded TypeScript; kernel validate/reflect/hot-reload | Done: 1,347 fps render, 188–407 fps to MP4, against the 15 fps Chrome baseline |
| 1 ✅ | Substrate: script → graph → executor → MP4. Image, compute and draw kernels, signals, perception v0 (`check`, `sheet`, `frame`, `stats`, `probe`, `graph`, `profile`). Cache deferred to milestone 6 | Done: a ray-marched film and a one-million-particle simulation, both pure user code; Haiku and Sonnet each wrote a film from the guide with zero failed checks |
| 2 ✅ | 2D and media: shapes, layout library, scenes and transitions, MP4 clips, pictures, audio mix, layout checks, `inspect`, `audio` | Done: four sub-agent films on hard briefs, fixes, then a re-run in which both Haiku agents passed `sw check` on the first attempt |
| 3 ✅ | Stage + real-time tier: meshes, glTF, instancing, physical materials and cameras, surface/displace/scatter kernels, depth and object-ID buffers, 3D checks. Motion buffers moved to milestone 4 (first needed for motion blur) | Done: Haiku wrote product shots and an animated podium from the guide; a terrain-and-scatter generator and a Sonnet-written ocean are plain modules on the stage; after fixes, a second round of four fresh agents had zero failed checks |
| 4 ✅ | Reference tier: path tracer as library code on three general core additions (multi-sample kernels, keyframed tables, ray hierarchies); glass, lamps, depth of field, motion blur, fog, denoiser, motion buffer | Done: mean brightness within 0.1% of Mitsuba 3 on a Cornell-style box, closed-form tests within 1–2%; cinematic briefs written and rendered by Haiku and Sonnet in a second round, after a first round in which no render finished |
| 5 ✅ | Simulation (`simulate`, `repeat`, `derive`, saved states, `sw table`), Gaussian splats, neural nodes, packages with golden tests — on four more general core additions (kernel loops, stateless kernels, data files, nodes that run once when nothing they read changes) | Done: Sonnet wrote a particle fluid and Haiku a cloth solver with collisions and a grid smoke solver, each from the guide, as tested packages with a film; 3D objects path-traced inside a 213,556-splat capture, lit by it, hidden by it, shadowing its floor |
| 6 ✅ | Live session (`sw serve`: viewport + JSON API), override layers, rebuild on change, and the browser twice over: the engine itself compiled to WebAssembly (`crates/web`), and a separate small player for exported films (`sw web`) | Done: the viewport scrubs a simulated film at 8 ms a frame, follows the script as it is edited (about 0.1 s), and writes drags to an override layer; the engine in the browser builds and draws the same films from their scripts — cloth, splats, text, the path tracer — within 1–5 of 255 levels of the native render |

## The "uncapped" benchmark ladder

A fixed suite of target videos of rising difficulty, re-run with every new model generation:

motion graphic → product shot → procedural landscape → stylized character → photoreal interior →
water and smoke → a human.

Track pass rate, iterations and compute per rung. This is what makes the thesis measurable over time.

## Facts checked on this machine (M3 Pro, 2026-11-09/10)

- Headless Chrome 1080p capture: 15 fps (JPEG), 10 fps (PNG).
- 1080p H.264 encode through ffmpeg: 203 fps hardware (VideoToolbox), 381 fps software (x264 veryfast).
- 1080p H.264 software decode: 1,660 fps.
- Rust 1.93 installed. wgpu 30.0.1; Vello 0.11 targets wgpu 30; Parley 0.12.
- wgpu's changelog lists ray-tracing acceleration structures on the Metal backend. Not yet run here.
- GPU render time per frame: measured in milestone 0, below.

## Milestone 0 results (2026-11-10, M3 Pro, 1080p)

Code: `crates/m0-spikes`. Run with `cargo run --release --bin render_bench | kernel_bench | script_bench`.

### Spike 1 — Vello render → GPU NV12 → readback → encoder (`render_bench`)

Scene: gradient, 150 translucent circles, blurred-shadow card, two text blocks, all animated.

| Stage | ms/frame | fps | vs. 30 fps |
|---|---|---|---|
| Headless Chrome capture only (baseline) | 68 | 15 | 0.5× |
| Scene build (CPU) | 0.03 | 37,800 | — |
| GPU render | 0.74 | 1,347 | 45× |
| Render + NV12 convert + readback | 0.74 | 1,349 | 45× |
| Full pipeline to MP4, x264 veryfast | 4.7–5.3 | 188–215 | 6–7× |
| Full pipeline to MP4, VideoToolbox | 5.5 | 182 | 6× |
| Full pipeline to MP4, x264 superfast | 3.6 | 276 | 9× |
| Full pipeline to MP4, x264 ultrafast (3× file size) | 2.5 | 407 | 14× |

- The encoder is the bottleneck: rendering has about 7× headroom over it.
- Three encoders in parallel gave the same aggregate (186–200 fps), so segment-parallel encoding does not help on this machine.
- RGBA → NV12 runs as one compute dispatch that writes packed bytes; readback uses a ring of six staging buffers and adds no measurable cost.
- Startup: device 27 ms, Vello pipelines 18 ms (one anti-aliasing mode; about 3 s when all modes are compiled), system fonts + first layout 115 ms.

### Spike 2 — user-written GPU kernels (`kernel_bench`, `examples/kernels/orbs.wgsl`)

- A 147-line WGSL file ray-marches a full 3D scene (reflections, soft shadows, ambient occlusion). No engine 3D code involved.
- Validate + reflect: 0.9 ms. Parameters of the kernel's `Params` struct are discovered and bound by name.
- GPU pipeline compile: 140 ms first time, 57 ms on reload. Edit → first new frame on GPU: 76 ms.
- Errors are caught before the GPU sees the code, in under 1 ms, with the user's own line and column
  (engine wrapper code is appended after the user's source so line numbers never shift).
- Unknown parameter names and wrong component counts are hard errors that list the valid parameters.
- This kernel is heavy: 19 ms/frame (53 fps). User kernels cost what they cost, so `profile` and reduced-resolution
  preview belong in milestone 1.
- A kernel pass and a Vello text layer compose in the same frame (premultiplied "over" pass).

### Spike 3 — TypeScript → graph → GPU → MP4 (`script_bench`, `examples/hello.ts`)

- Strip types 1.4 ms (oxc), start sandbox 0.6 ms (QuickJS), run script 10 ms. The script runs once; signals are
  evaluated natively per frame.
- Deterministic: two runs give an identical graph (seeded `Math.random`, frozen clock, no I/O).
- Host calls work: the script measures text with the engine's real shaper and lays out a row of words itself.
- "Easy mode" as library code works: the `fadeUp` preset is six lines of TypeScript inside the example.
- Type-checking against `types/scenewright.d.ts` caught 3 of 3 planted mistakes with line, column and a
  did-you-mean (tsgo: about 100 ms warm, 600 ms cold).
- Provenance works: each node maps back to a line in the `.ts` file through the source map.
  Rough edge: a multi-line call resolves to its last line, and helper-created nodes report the helper's line,
  not the caller's. Milestone 1 should record the full call stack.
- QuickJS ran a CPU-heavy loop about 3× slower than V8 (329 ms vs 101 ms). Acceptable for now; the script → graph
  boundary keeps the runtime swappable.
- Cold start to finished 6-second MP4: 4.0 s, almost all of it the heavy kernel.

### What this changes

1. `check` and other verification passes must skip the encoder; they can then run at render speed.
2. Zero-copy hardware encode drops in priority; a draft encode preset is the cheap win.
3. Rust here is 1.93; the newest oxc needs 1.97, so oxc is pinned to 0.126. Updating Rust removes the pin.
4. Not yet measured: complex vector scenes, 4K, video decode into the graph, scene-linear color.

## Milestone 1 results (2026-11-10, M3 Pro)

Code: `crates/scenewright` (engine), `crates/sw` (command line), `lib/` (TypeScript and WGSL libraries).
About 5,500 lines. 13 tests, 5 of them end-to-end on the GPU. The real API is in [GUIDE.md](GUIDE.md); the
sketch above predates it.

### What exists

- **Five node kinds are the whole substrate:** `buffer`, `image`, `compute`, `draw`, `vector`.
  Compositing, blur, bloom, tone mapping, trails, shadows, fades and motion presets are library code in
  `lib/scenewright/std.ts`, written with those five.
- **Kernels are plain WGSL.** No bindings, no entry points, no samplers. The engine parses the kernel, assigns
  binding slots in the parsed module, appends its own entry points after the user's code (so line numbers never
  shift), and hands the module to the GPU. Params and inputs are reflected and bound by name.
- **One kernel file can hold a simulation and its drawing.** Unreachable functions are dropped per node, and a
  `read_write` buffer becomes read-only in the draw.
- **Conventions fixed now because they are expensive to change:** scene-linear, premultiplied, 16-bit float
  textures; `sw.resolution` in video pixels regardless of preview scale; stateful nodes advance one frame at a
  time from frame 0, with rewind and replay on backward seeks.
- **Scripts:** multi-file TypeScript, sandboxed and deterministic. Every node records the call stack that
  created it, refined to the start of the right call expression; inline kernel errors point at the `.ts` line.
- **Perception:** `check`, `sheet`, `frame`, `stats`, `probe`, `graph`, `profile`, `fonts`.

### Speed at 1080p, to finished MP4

| Piece | fps | vs. 30 fps | Bound by |
|---|---|---|---|
| `first.ts` (noise background + text) | 188–207 | 6–7× | encoder |
| `first.ts`, draft quality | 468 | 16× | encoder |
| `first.ts`, half-resolution preview | 657 | 22× | — |
| `particles.ts` (1,000,000 particles, trails, bloom) | 86–89 | 3× | the additive draw (16 ms) |
| `particles.ts`, render only | 102 | 3.4× | GPU |
| `orbs.ts` (ray-marched scene + bloom) | 49–52 | 1.7× | the user's kernel |
| `orbs.ts`, half-resolution preview | 168 | 5.6× | GPU |

Script evaluation takes 2–24 ms and compiling all kernels 8–20 ms, so a cold `sw frame` returns in well under a second.

### Perception caught real bugs during the build

- `sw stats` showed linear values up to 1.256 in a composite that looked fine. Cause: Vello writes straight
  alpha, not premultiplied. Vector layers now pass through a conversion step. Milestone 0's composite had the
  same error, unnoticed.
- The histogram showed the ported ray-marched film had no dark pixels at all: its colors had been authored for
  display, not linear light.
- Rendering at half resolution crashed ffmpeg 9.0's pixel converter at exactly 960×540. Frames are now tagged
  as BT.709 on the encoder's input, which skips that converter entirely and is also faster.

### Sub-agent probe

Each agent got only the guide, the two library files and the smallest example. Both films were verified
afterwards with `sw sheet`.

| Agent | Brief | `sw check` runs | Failed | Time | Result |
|---|---|---|---|---|---|
| Haiku | Aurora title card: stars, light curtains, ridge, titles, fade to black | 2 | 0 | 1.8 min | All five items met; curtains are stripy |
| Sonnet | Fireworks: 240,000 simulated particles, 6 timed bursts, trails, bloom, skyline, title | 3 | 0 | 1.7 min | All items met; determinism confirmed by checksum; 127 fps render; bursts are filled discs |

Caveat: neither agent ever hit an error, so they did not test the error messages. Those were tested separately
with seven planted mistakes.

Fixed from their feedback:
- Guide: exact simulation timing, blend math, what `brightness` means, the ease direction, fonts, a pattern for
  passing tables to kernels.
- Library: `fade`, `trails`, `shadow`; internal nodes of `bloom`/`blur`/`shadow` get readable names.
- Engine: `loadFont` for font files, `sw fonts`, an error for uninstalled fonts.
- Tools: `sw sheet`, a blown-out warning in `sw check`, quieter `sw probe`.

Deferred to milestone 2: tables and arrays as kernel inputs, per-region probing, a cheaper single-node bloom.

### Not done

- **Cache.** No content-addressed cache; every command re-evaluates from scratch. It belongs with the
  long-lived server (milestone 6), where it pays off.
- **`diff` between revisions.**
- **Per-primitive probing.** `probe` reports per node (and per vector item by bounding box). Per-pixel
  attribution needs ID buffers, which arrive with 3D in milestone 3.
- **`profile` is coarse.** It waits for the GPU after each node rather than using GPU timestamp queries.
- **Source positions.** The script runtime reports coarse positions inside expression-bodied arrow functions;
  the engine corrects them with a "nearest call to that function" rule that can pick the wrong one of two
  identical calls.
- **Noise quality.** `fbm2` is value noise and looks blocky up close.

## Milestone 2 results (2026-11-10, M3 Pro)

About 8,100 lines in total. 18 tests, 10 of them end-to-end on the GPU.

### What exists

- **Two new core nodes, `clip` and `picture`.** A clip is a video file as a texture. Its source time is a
  signal, so trim, speed, loop, freeze and reverse are all the same mechanism. Decoding is frame-accurate in any
  order: ffmpeg streams YUV over a pipe, the GPU converts it, and seeks restart the decoder.
- **A soundtrack.** `audio()` items and clip sound are mixed by the engine's own mixer (keyframed volume,
  fades, loop, speed) and muxed into the MP4. `sw audio` reports tracks, peak, loudness per second, clipping
  and silences, because an agent cannot hear.
- **Time scopes.** Inside a scene, time 0 is the scene's start for keyframes, clips, simulations and kernel `t`,
  and nodes created inside only run during the scene. `scene`, `sequence` and eleven transitions are library
  code on top of one core primitive.
- **Richer vector items:** rect, ellipse, path, line and group, with strokes, draw-on, per-axis scale, and
  fonts from files.
- **Layout as library code:** `place`, `below`/`above`/`leftOf`/`rightOf`, `row`, `column`, `card`, `words`,
  `counter`, `arrow`, `boxOf`, `childBoxes`. Items are plain data and helpers return positioned copies.
- **Script data reaches kernels:** `buffer(count, { data })` with rows addressed by struct field name.
- **Layout checks in `sw check`:** text cut off by the frame, overlapping text, text too small, low contrast
  measured from the rendered pixels through a mask of the text's own glyphs, and text shown too briefly.
- **`sw inspect`:** every item's box, center, opacity and size at one moment.
- **One import.** `"scenewright/std"` re-exports the core.

### Speed at 1080p, to finished MP4 with sound

| Piece | fps | vs. 30 fps |
|---|---|---|
| `promo.ts`: three scenes, a 1080p clip, music, transitions | 179–189 | 6× |
| `shapes.ts`: diagram with text, shapes, arrows, counter | 413 | 14× |
| Sub-agent films (four) | 206–368 | 7–12× |

### Sub-agent round 1

Each agent got the guide, the two library files and one small example. Every film was verified afterwards with
`sw sheet`; all four meet their briefs.

| Agent | Brief | `sw check` runs | Failed | False warnings | Time |
|---|---|---|---|---|---|
| Haiku | Launch promo: three scenes, footage, lower third, logo, counter, ducked music | 2 | 1 | 0 | 2.8 min |
| Haiku | Portrait kinetic quote: four scenes, per-word entrances, progress line | 6 | 2 | 2 | 2.5 min |
| Sonnet | Bar chart computed from data, plus a picture-in-picture scene | 5 | 2 | 0 | 2.0 min |
| Sonnet | Constellation: own kernels, data buffer, custom iris transition over footage | 2 | 1 | 0 | 1.7 min |

Causes of the failures: imports from the wrong one of two modules (both Haiku agents), a duplicate node id,
two syntax slips, and a WGSL reserved word used as a field name. Every error message named the file and line.

The two false warnings were real engine faults: the overlap check flagged text in two different scenes during
the transition between them, and the agent bent its timing to silence it.

### Fixed from round 1

- One import for everything.
- Overlap check is scene-aware, and ignores the same text drawn twice as a shadow.
- `sw check` ends with `ok — no warnings` or `ok, but with N warning(s)`; `--strict` fails on warnings; it
  samples eight frames instead of five.
- `sw inspect` leaves out invisible items unless asked.
- New helpers: `card`, curved `arrow`, WGSL easing functions, buffer rows by field name, `draw` instance count
  from its buffer.
- A counter shows nothing before its start; clip sound fades briefly at cuts.
- A kernel compile error no longer triggers a second error about its buffer; the `video()` call no longer
  appears in every stack.
- Media path resolution bug (`../..`) fixed; a missing file names the closest match.
- Guide: transition timing, top-level versus scene time, reserved words, `card`, centering inside a box.

### Sub-agent round 2 (same briefs, fresh Haiku agents, fixed engine and guide)

| Brief | Round 1 | Round 2 |
|---|---|---|
| Launch promo | 2 checks, 1 failed, 2.8 min | 1 check, 0 failed, 0 warnings, 1.7 min |
| Kinetic quote | 6 checks, 2 failed, 2 false warnings, 2.5 min | 1 check, 0 failed, 0 warnings, 1.6 min |

Both passed on the first attempt. Two briefs is a small sample, and the second-round agents could have been
luckier; the fixes that mattered are the ones tied to specific round 1 failures.

Round 2 feedback was documentation only (audio fade timing, absolute versus scene time, presets on `inset`),
now in the guide.

### Not done

- **Checks beyond text.** A line or arrow crossing a label is not flagged, only text against text.
- **Text is static.** A counter is one text item per displayed value; there is no animated text content.
- **Decoding** uses an ffmpeg process per clip: reverse playback restarts it per frame, and there is no
  hardware decode. Fine for forward playback, which is the common case.
- **Audio** has no effects, no analysis for audio-reactive visuals, and no user-written audio kernels.
- **No captions, SVG import or Lottie.**
- **Transitions** run every frame even when idle (one cheap pass each).
- Still open from milestone 1: cache, `diff`, per-primitive probing, GPU timestamp profiling.

## Milestone 3 results (2026-11-10, M3 Pro)

About 11,000 lines in total. 24 tests, 16 of them end-to-end on the GPU.

### What exists

- **Core, four small additions to `draw`.** A depth buffer (`depth`), several draws into one picture (`into`),
  4× multisampling (`msaa`), face culling, depth-only draws (`color: false`), and a draw's depth bound as a
  texture in a later kernel (`depthOf`, with a comparison sampler). That is all the engine knows about 3D drawing.
- **The stage is library code** (`lib/scenewright/stage.ts`, 1,150 lines of TypeScript and WGSL): meshes pulled
  from storage buffers, an orbit camera, GGX materials, a procedural studio or sky environment, one sun with a
  2048² shadow map and 3×3 filtering, a shadow-catching or visible floor, glow, tone mapping. A model can read it,
  copy it or replace it.
- **Objects:** box (rounded), sphere, cylinder, cone, torus, sheet, custom meshes, and `.glb`/`.gltf` models
  (geometry, node transforms, material colors; one draw per material).
- **Placement by relation, not coordinates:** `on`, `onTopOf`, `beside`, `bounds3`; `fill` frames a target by the
  share of the frame its box spans, solved from the projected box.
- **Three hooks for user WGSL per object:** `surface` (per pixel), `displace` (per vertex), `scatter` (per
  instance), with `object_origin`, `camera_eye` and the view direction available. Instancing draws thousands of
  copies in one call.
- **`group3d`:** several placed shapes welded into one object that animates, hides, is labelled and is checked
  as a unit. **`visible`**, and the entrance presets `growUp` and `dropIn`.
- **2D that tracks 3D:** `follow` pins any vector item to an object's on-screen box every frame, across camera
  moves and scene clocks; `callout` adds a dot, leader line and card.
- **The engine can see the 3D scene without rendering it.** The stage registers its camera and objects; the
  engine projects them, and an object-ID pass (rendered only for inspection) measures real visibility.
  `sw inspect` prints each object's position, size, on-screen box, visible share and distance.
- **3D rules in `sw check`:** never in view, hidden behind others, tiny, cut off (always, or repeatedly during a
  camera move), sunk, floating, intersecting, camera inside an object, text sitting on an object it is not
  pinned to. Also new: sound that ends before the video.

### Speed at 1080p, to finished MP4

| Piece | fps | vs. 30 fps |
|---|---|---|
| `product.ts`, `mug.ts`, `bars3d.ts`, `trophy.ts`: shadows, 4× MSAA, glow, labels | 205–255 | 7–8× |
| `landscape.ts`: displaced 220×220 terrain, 1,400 instanced trees | 101–126 | 3–4× |
| Sub-agent films, round 2 (four) | 118–258 | 4–9× |

### The proof

- **Small models do product shots.** Haiku wrote a product shot around the imported mug and an animated podium
  with tracked labels and counters, from the guide alone.
- **A generator as a module.** `examples/terrain/terrain.ts` is a terrain-and-scatter generator in 80 lines: one
  WGSL height function shared by the land's `displace` and `surface` and by the trees' `scatter`. The engine has
  no terrain feature. A Sonnet agent independently wrote an ocean the same way (five travelling waves, analytic
  normals, a buoy that rides the real water height, 360–400 lanterns placed on the waves on the GPU).
  It is a module, not yet a package: the package system with golden tests is milestone 5.

### Sub-agent round 1

Each agent got the guide and the library source, no examples. All four films met their briefs.

| Agent | Brief | `sw check` runs | Failed | Warned | Time |
|---|---|---|---|---|---|
| Haiku | Product shot: imported mug, accessories, glow, moving camera, two tracked labels | 4 | 0 | 2 | 1.9 min |
| Haiku | Podium: blocks grow, trophies drop and bounce, tracked names and counting scores | 10 | 2 | 6 | 3.3 min |
| Sonnet | Lantern festival at sea: own waves and water, buoy riding them, 300+ lanterns | 4 | 0 | 2 | 4.0 min |
| Sonnet | Three-scene launch film: 2D opener, 3D hero with callouts, 3D line-up, music | 4 | 0 | 2 | 1.6 min |

What they struggled with, and what changed:

- **`fill` did not mean what the guide said** (three of four agents). It was a bounding-sphere estimate; it is
  now solved from the target's projected box, and a test holds it to the stated share of the frame.
- **Emissive did not glow**: the stage tone-mapped before any bloom could see the bright values. Glow is now
  part of the stage, on by default when anything is emissive.
- **No way to make a 3D object appear at a time**, and **no way to animate several shapes as one** (Haiku's
  trophy took most of its ten runs). Added `visible`, `group3d`, `growUp`, `dropIn`.
- **A camera aimed at the un-placed copy of an object** framed the wrong spot silently. Now an error that
  explains placement helpers return copies.
- **Callouts were hand-built from a card and a path** and drifted apart; labels on a turning object wobbled.
  Added `callout`, and `follow` now uses the steady box a turn sweeps.
- **Hooks could not know where the object was** (Sonnet baked offsets into shaders by hand), and instance tint
  did not reach emissive. Added `object_origin`, `camera_eye`, `pt.view`; tint now multiplies emissive.
- **Shadows were sized by the whole scene**, so a 140 m sea ruined them. They now cover only what casts.
- Smaller: spreading an item with a raw `follow` crashed without a line number; the "tiny" warning gave no
  threshold; the contrast advice suggested `shadow()` where only a card works; `sw sheet` had no time range;
  `sw profile` did not say its total includes measuring overhead; `sw inspect` reported a stage outside its
  scene as hidden objects.

### Sub-agent round 2 (same briefs, fresh agents, fixed engine and guide)

| Agent | Brief | `sw check` runs | Failed | Warned | Time |
|---|---|---|---|---|---|
| Haiku | Product shot | 4 | 0 | 1 | 1.5 min |
| Haiku | Podium | 2 | 0 | 0 | 1.5 min |
| Sonnet | Lantern festival at sea | 5 | 0 | 1 | 2.3 min |
| Sonnet | Launch film | 2 | 0 | 1 | 1.5 min |

Zero failed checks; the podium went from ten runs to two. Glow, callouts, grouped trophies and the wave recipe
worked on first use. This round's reports were mostly about defects that `sw check` passed, which is the more
useful kind: an accessory cut off for half the shot, a title partly behind a block, a counter card past the
bottom edge, music ending 1.2 s before the picture. Each became a rule (see above), and the new rules flag
those defects in the round 2 films: the product shot now gets three warnings and the launch film one that
their authors never saw. Not re-run a third time.

### Not done

- **Motion-vector buffers** (planned here): moved to milestone 4, where motion blur first needs them.
- **Model files:** no textures, skins or animations — geometry and material colors only. No real asset was
  tested; the only model is a mug generated by `tools/make_glb.py`.
- **Light and surface:** one sun, no point or spot lights, no transparency or glass, no reflections of other
  objects, no ambient occlusion. Round 2's ocean buoy stayed under-lit for want of a fill light.
- **A 2D sky does not know the 3D camera.** Both ocean agents re-derived horizon and sun position by hand; the
  guide now gives the formula, but there is no shared camera between a stage and an image kernel.
- **Instances** cannot tilt (position, scale, yaw and tint only), and hooks cannot take parameters or textures.
- **`follow` uses the object's box**, so side anchors stand off from lopsided objects, and `fill` uses the box
  too, so round objects come out slightly smaller than asked.
- **A visible floor** shows a hard horizon line at low camera angles.
- **No 3D text.**

## Milestone 4 results (2026-11-10/11, M3 Pro)

About 13,700 lines in total. 34 tests, 25 of them end-to-end on the GPU (after the sampling work below).

### What exists

- **Three general additions to the core.** None of them knows about ray tracing.
  1. `image(kernel, { samples, shutter })`: the engine runs a kernel N times per frame and averages into a 32-bit
     float target. Each pass sees `sw.sample` / `sw.samples` and evaluates its signals at its own moment inside the
     shutter interval, so any kernel gets motion blur. Heavy passes are drawn in bands, so one long draw cannot
     stall the GPU.
  2. `buffer(count, { live })`: rows whose fields are signals, re-evaluated every frame and every sub-sample.
     This is how fifty animated transforms reach one kernel.
  3. `traceMeshes(meshes)`: bounding volume hierarchies (binned SAH, built in Rust) as two buffers a kernel can walk,
     with an optional tag per triangle.
- **The path tracer is library code** (`lib/scenewright/trace.ts`, 1,300 lines of TypeScript and WGSL), reached with
  `stage(objects, { render: "pathtrace" })`. Same objects, placement, camera, lighting presets, labels, `sw inspect`
  and 3D checks as the real-time stage.
  - Unidirectional path tracing with Russian roulette; the sun and light-giving objects are sampled directly and
    weighed against surface sampling (multiple importance sampling).
  - Materials: diffuse base with a GGX coat, metals, glass with refraction (`transmission`, `ior`), sampled by
    visible microfacet normals.
  - Thin-lens camera: `blur` / `aperture`, `focus` on an object, a distance, or a `focusPull` between objects.
  - Fog in a ball with sun in-scattering, and a user-written density function (delta tracking for scattering,
    a ten-point march for shadow rays).
  - Floor: an analytic plane, visible (optionally reflective) or an invisible shadow catcher written into alpha.
    Glass shows the 2D backdrop behind the stage through itself.
  - Every object keeps its own hierarchy and is tested after its bounding box (a merge of static objects was
    added, measured slower, and removed — see below).
  - `surface` hooks from the real-time stage work unchanged; several objects' hooks are namespaced into one kernel.
- **Denoiser**, also library code: the samples are traced as two independent halves; their difference measures the
  grain per pixel, which sets how far an edge-aware wavelet filter may smooth, guided by normal, distance and albedo
  buffers that follow mirrors and glass. Pixels where the halves disagree far beyond the local grain are specks and
  are replaced.
- **Extra pictures:** `passes(shot)` gives the normal/distance, albedo/object-index and motion buffers (the motion
  buffer deferred from milestone 3).
- **New stage tools:** `lathe` (vases, glasses, shades), `lightFor` (how bright a lamp must be for its size and
  distance), a keyframed camera target, `resolution` (trace smaller, scale up).
- **Cost made visible:** `sw check` estimates the full render time from two timed sample counts and warns above
  20 minutes; `sw render` reports progress; `--samples` and `--realtime` cap or bypass tracing for previews;
  `sw frame -o x.pfm` writes exact linear floats.

### Validation

**Against Mitsuba 3.9.1** (`tools/reference/cornell.py`; scalar RGB variant; installed in `.venv-ref/` with the
user's permission). A Cornell-style box, 256×256, up to 16 bounces, raw samples without denoising or clamping:

| Scene | Mean brightness vs Mitsuba | 4×4-block RMS error | Samples ours / Mitsuba |
|---|---|---|---|
| Matte walls, box light, turned block | −0.08% | 0.66% | 16,384 / 4,096 |
| The same plus a glass ball (index 1.5) and a mirror ball | −0.10% | 0.86% | 16,384 / 4,096 |

This is the final code (with direct light sampling and the static-world merge); an earlier run before those
gave −0.06% and −0.09%. The block error is dominated by sampling noise, with real differences at the spheres'
silhouettes (our spheres are meshes, Mitsuba's are exact). Only matte, clear-glass and perfect-mirror materials are
compared: Mitsuba's rough plastic and conductor models differ from ours by design, so coated and rough-metal
surfaces are covered only by the energy test below.

**Against closed-form answers** (tests in `crates/scenewright/tests/engine.rs`, all within 1–2%):

| Test | Exact answer |
|---|---|
| Furnace: grey matte ball in even light | shows exactly its albedo; coated, metal and glass balls never exceed 1 |
| Inside a closed emitting matte sphere, 10 bounces | (1 − 0.5¹¹) / (1 − 0.5) |
| Sunlit matte plane | albedo / π × light falling on it |
| Pane of glass seen straight on | (1 − R) / (1 + R) with R = 4% |
| Absorbing fog, uniform and through a density function | Beer–Lambert |
| Background blur disc of a distant light | blur × (1 − focus / distance) of the frame |
| Shutter open while an object moves | coverage conserved, middle displaced by half the travel |
| Motion buffer | projected displacement per frame |

### Speed at 1080p (alone on the GPU)

| Scene | Seconds per frame |
|---|---|
| Perfume shot: glass, three lamps, reflective floor, 48 samples | 1.4–1.7 |
| `examples/glass.ts`: lamp, glass, chrome, reflective floor, depth of field, 64 samples | 2.1 |
| `examples/shafts.ts`: fog with a density function, 48 samples | 2.1 |
| Still life: lathe glass with water, lamp, wood hook, 48 samples | 7.7 |
| Forest: 144 tall trunks, no fog, 48 samples | 21 |
| The same with drifting fog in a 50 m ball | about 95 |

The forest is slow in the hierarchy itself: a ray through tall thin trunks visits about 360 nodes. (These times
include a merge of static objects into one hierarchy that I believed helped; measured on its own later, it was
slower everywhere and was removed. See "reflections, glass and edges" below for current numbers.)

### Sub-agent round 1 — three agents at once

| Agent | Brief | `sw check` runs | Failed | Warned | Render |
|---|---|---|---|---|---|
| Haiku | Perfume hero: glass bottle, lamps, reflective floor, depth of field | 5 | 0 | 0 | 37 of 96 frames in 2 h 12 min, then killed |
| Sonnet | Still life lit by one lamp, with a focus pull | 6 | 1 | 3 | about 5 of 120 frames |
| Sonnet | Misty forest with light shafts | about 8 | 1 | 3 | 7 of 120 frames; 62–85 s per frame even alone |

All three films checked clean; none finished rendering. Causes, and what changed:

- **Three path-traced renders shared one GPU** and slowed each other to 10–70 s per frame. Running the round in
  parallel was my mistake. Passes are now banded, and the second round ran one agent at a time.
- **Nothing said how long a render would take.** The guide claimed 1–3 s per frame; the forest needed 60–85.
  `sw check` now prints an estimate and warns above 20 minutes, and the guide lists real costs and what cuts them.
- **Specks** in fog and shadow survived the denoiser. Shadow rays through fog now march instead of random-walking,
  fog light is clamped, and the two-halves outlier test removes isolated specks.
- **Glass looked black** over a dark 2D backdrop: rays leaving through glass saw the lighting environment, not the
  backdrop. They now carry transparency through.
- **Lamp brightness was guesswork** (three to six rounds each). Added `lightFor`.
- **No hollow vessel, no focus pull between objects, no travelling camera target.** Added `lathe`, `focusPull` and a
  keyframed `target`.
- Light sampling scanned every object several times per bounce; lights now sit first in the object table.

### Sub-agent round 2 — same briefs, fresh agents, one at a time

| Agent | Brief | `sw check` runs | Failed | Warned | Render |
|---|---|---|---|---|---|
| Haiku | Perfume hero | 4 | 0 | 2 | finished: 96 frames in 137 s |
| Sonnet | Still life | about 10 | 1 | about 4 (two were the render-time warning doing its job) | finished: 120 frames in 4 min 27 s, at 24 samples and 0.6 resolution |
| Sonnet | Misty forest | about 12 | 3 (its own TypeScript slips) | about 4 (the render-time warning, and foreground rocks cut off) | finished: 120 frames in 10 min 28 s, at 0.4 resolution |

- Haiku's bottle came out as opaque plastic. That was an engine bug, not the agent's: `group3d` dropped
  `transmission` and `ior` from its pieces. Fixed, with a regression test; the same film now shows real glass.
- The forest finished, with mist, trunk shadows fanning across the floor and a bright slot of sky — and with
  blocky trunks from tracing at 0.4 resolution, a lantern that reads as a white disc and lights nothing visible
  against the sun, and stray specks. Its author found that the cost follows what the rays see (moving rocks away
  from the camera tripled it) and that the estimate in `sw check` was unreliable: it rose when quality was lowered,
  and the real render took 10.5 minutes against 7 estimated. The estimate now averages three moments of the video
  and says it is rough.
- The still life is the first agent film here that reads as cinematography: a pool of lamp light on wood, soft
  long shadows, a lit wall, a focus pull. Its author's own verdict is harsher and fair: the wall glow is smeared by
  the denoiser at 24 samples, the mug is flat without textures, and the lamp shade does not glow.

### Not done

- **Any comparison of coated or rough-metal materials** against another renderer, and any scene beyond the
  Cornell-style box.
- **Speed in crowded scenes.** No spatial splits in the hierarchy; a forest in fog is still about 95 s per frame.
  Hardware ray tracing through wgpu is untried.
- **Displaced or scattered geometry cannot be traced** — the ocean and terrain of milestone 3 stay real-time.
  Instances are baked in place.
- **Caustics** (light focused through glass) are correct but grainy; there is no bidirectional or photon method.
- **Lights:** objects are sampled through their bounding ball, which wastes samples on long thin lamps. No spot
  lights, no image-based environment.
- **Materials:** no textures (so imported models look flat), no subsurface scattering, no translucent thin sheets
  (a lamp shade cannot glow), glass has no absorption by thickness.
- **The denoiser smears** low-sample fog and soft gradients; there is no temporal accumulation across frames, and
  the motion buffer is not used by anything yet.
- **`sw check` does not judge** exposure at the frame edges, a key light behind the subject, or a rotation that
  cannot be seen. Agents asked for all three.
- **Previewing fog is expensive:** `--realtime` draws no fog, so mist can only be judged on traced frames.
- **A 2D sky neither lights the scene nor tints the fog**, and the sun's disc is not drawn; a small lamp in a
  bright foggy scene has no visible effect.
- **No tree, bark or lamp helpers.** Trunks are plain cylinders; both Sonnet agents asked for a lamp with a
  glowing shade.

## After milestone 4: why the path-traced videos were grainy (2026-11-11)

The user asked why every path-traced video was grainy, and then whether accumulating across frames (my first
suggestion) would fix the cause or hide it. It would have hidden it, at the price of making every frame depend on
the frames before it. The causes were in the sampling. Measured on one frame of `examples/glass.ts` (960×540, raw
samples, against a 4,096-sample reference that both versions converge to within 0.04%):

| | Typical pixel error (median) at 64 samples |
|---|---|
| Before | 6.2% |
| After | 1.7% |

The new 16-sample picture (3.4%) is cleaner than the old 64-sample one. Final denoised frames against a 2,048-sample
reference went from 41.1 to 42.6 dB at 64 samples; render time per frame fell slightly (glass 3.1 → 2.6 s,
perfume 2.1 → 1.45 s) because fewer samples are wasted.

Three causes, in order of how much they mattered here:

1. **Samples were sent to the wrong layer of a surface.** A non-metal is a colored base under a clear coat, and the
   tracer chose between them by the coat's reflectance alone. On the dark glossy floor that fills most of the frame,
   70–80% of the samples went to a base that reflects half a percent of the light. The choice is now in proportion
   to what each layer sends on.
2. **The studio's softboxes were found only by luck.** They are small bright patches of the lighting environment;
   a bounce hit them by chance. They are now sampled directly, weighed against the bounce like the sun and lamps.
   The typical error in the brightest surfaces of the frame (the lit mug) went from 8% to 4%.
3. **Independent random numbers.** The first decisions along each path (position in the pixel, on the lens, the
   bounce direction and the point on each light, for four bounces) now draw from evenly spread point sets
   (correlated multi-jittering), shuffled per pixel and per decision.

Two bugs surfaced on the way, both found by measurement rather than by eye:

- **A division by zero became a 100,000-bright pixel.** A direction sampled a hair outside a softbox had zero
  probability; the resulting not-a-number was meant to be dropped, but the GPU compiler is allowed to assume such
  values never occur and removed the `c != c` test, and `min()` then turned it into the clamp value. The weights are
  now written without the division, the same latent fault in lamp sampling is fixed, and the guard tests the bits.
- **My first version of the stratified sampler was biased** whenever the sample count was not a full grid: one band
  of every pattern was under-filled. The Mitsuba comparison caught it (+0.35% where it had been −0.06%). Fixed with
  the any-count form of the pattern, and a new test (a wall under a half-bright sky, exact answer 0.25) fails by
  18% on the old code.

Still true afterwards: light focused through glass, reflections of small bright things in rough surfaces, and
out-of-focus highlights of very bright lamps remain the noisy parts; the denoiser's own smoothing now accounts for
much of the remaining difference from a converged frame.

## After milestone 4: the output stage (2026-11-11)

After the sampling fixes the user still saw grain. Measured by separating the pieces (a frozen copy of the scene,
so consecutive frames differ only by noise; and a lossless frame against the same frame inside the MP4), in 8-bit
levels RMS: frame-to-frame shimmer of the render 1.31 over the whole frame, error added by the video file 1.07.
They sit in different places. The render's shimmer is in reflections, highlights and edges (lamp's reflection on
the floor 3.1, mug 3.0, plain foreground floor 0.2, backdrop 0.0). The video file's error is everywhere, and in
the flat dark areas it is the only error there is (foreground floor 1.6, backdrop 0.6).

Two causes in the output stage, both fixed:

- **Two undithered roundings to 8 bits.** The display picture was rounded to 8-bit RGB, then again to
  limited-range YUV (219 luma levels). A dark gradient came out as steps (12 levels across the top 300 rows of the
  backdrop). Video frames now stay in floating point until the YUV conversion, which rounds once at a per-pixel
  threshold (interleaved gradient noise). PNG output is unchanged and exact.
- **Encoder settings.** "final" was x264 `veryfast` at CRF 18. On twelve captured frames, against exact references:

| Encoding | Mbit/s | Backdrop: banding | Floor: error | Floor: crawl |
|---|---|---|---|---|
| Before: no dither, veryfast, CRF 18 | 2.2 | 0.57 | 1.22 | 0.42 |
| Dither, veryfast, CRF 18 | 2.5 | 0.42 | 1.23 | 0.42 |
| **Dither, veryfast, CRF 14, aq-mode 3 (now "final")** | 7.0 | 0.35 | 0.95 | 0.28 |
| Dither, medium, CRF 14, aq-mode 3 | 6.8 | 0.33 | 0.94 | 0.25 |
| Dither, medium, CRF 12, aq-mode 3 (now "high") | 9.9 | 0.33 | 0.93 | 0.22 |
| Dither, hardware H.264, 12 Mbit | 5.3 | 0.53 | 0.98 | 0.34 |
| Dither, lossless | 62.5 | 0.33 | 0.73 | 0.07 |

  ("Banding" is the error left after averaging 8×8 blocks; "crawl" is how much that changes between frames. 0.33 is
  the floor of this measurement: decoding 8-bit YUV to 8-bit RGB rounds again.) The preset barely matters at this
  quality, so "final" stays on the fast one and real-time films keep their speed.

This is a modest gain, not a cure: banding in the backdrop is down about 40%, crawl in the floor about a third,
for three times the bitrate. What remains in flat areas is 8-bit H.264 itself (lossless shows a quarter of the
crawl); 10-bit output would be the next step and needs a 10-bit path from the GPU and a codec players accept.
What remains in reflections and edges is the renderer's.

## After milestone 4: reflections, glass and edges (2026-11-11)

Per-object noise on a frozen copy of `examples/glass.ts` (so consecutive frames differ only by noise), in 8-bit
levels RMS. An earlier table in the conversation used misplaced boxes and blamed the mug and the lamp's
reflection; with boxes checked against the picture, the hard parts are the glass ball, its reflection in the floor,
and the chrome ring:

| Region | Shimmer between frames: before (64 samples) | 64 now | 128 now | 256 now |
|---|---|---|---|---|
| Glass ball | 3.76 | 3.33 | 2.82 | 2.43 |
| Ball's reflection in the floor | 3.42 | 3.50 | 3.18 | 2.59 |
| Chrome ring | 2.88 | 3.00 | 2.44 | 1.91 |
| Lamp's reflection in the floor | 1.78 | 1.84 | 1.45 | 1.24 |
| Mug | 0.85 | 1.08 | 0.76 | 0.83 |
| Plain floor | 0.26 | 0.32 | 0.25 | 0.21 |
| Seconds per frame (the film itself, 1080p) | 2.6 | 1.6 | 2.9 | 5.3 |

`examples/glass.ts` now uses 128 samples.

What changed:

- **Choices along a path are spread evenly, not coin flips**: whether a sample treats a surface as metal, glass or
  coated base, and which side of glass or which layer it follows, now come from the same evenly spread point sets
  as directions do.
- **Glass highlights get their share of samples.** Glass reflects a few percent of the light, and that few percent
  is its highlights. From outside, at least a fifth of the samples now follow the reflection (weighted down to
  match). Raw noise on the glass ball at 64 samples fell from 12.4 to 7.4.
- **The far floor's fade is a weight, not a coin flip.**
- **Adaptive sampling** (library code: two more kernels and a mask). Every pixel gets a quarter of `samples`; the
  two halves' disagreement, relative to brightness, decides which pixels get the rest. On this frame 14–26% of the
  pixels keep sampling. It saves less time than that share suggests, because the pixels that keep going are the
  expensive ones: cost still grows almost in step with `samples` (1.6 s at 64, 2.9 at 128, 5.3 at 256).
- **The denoiser is guided by what a mirror shows.** Where a mirror or lens shows the lighting environment, the
  direction the ray leaves in stands in for the surface normal. A small gain on the ring (3.96 → 3.72).
- **The static-world merge is gone.** Merging objects that never move into one hierarchy, added during milestone 4
  on the strength of one confounded measurement, was slower in every scene when finally measured on its own:

| Scene (seconds per frame) | Each object on its own | Merged |
|---|---|---|
| Frozen copy of `glass.ts` (6 static objects) | 1.7 | 17.9 |
| Still life (round 2) | 0.98 | 2.16 |
| Forest (round 2, 58 trunks) | 0.70 | 1.67 |
| `shafts.ts` | 1.80 | 1.99 |

  Each object's own bounding box already rejects almost every ray. With the merge removed and adaptive sampling,
  the round 2 films now render at 0.75–1.2 s per frame (forest 5.3 → 0.75, still life 2.2 → 1.1, perfume 1.4 → 1.2).
- **Instanced copies are traced as instances.** Up to 256 copies each become a row sharing one mesh and one
  hierarchy, instead of being baked into a single big mesh (the same slow shape as the merge). The round 1 forest
  (144 trunks, fog in a 50 m ball, 48 samples) went from 79 to 46 s per frame; it is still slow because of the fog
  and because each ray is tested against all 144 copies in turn. More copies than that are still baked.

Verified on this code: the 34 tests, and Mitsuba (−0.03% and −0.02% at 4,096 / 1,024 samples).

Not fixed:

- **On glass and chrome the denoiser is the limit, not the samples.** On the ball, raw noise fell from 12.4 to 7.4
  at 64 samples while the denoised error stayed at 4.4; even at 256 samples it is 3.7. The filter knows the shape
  of the surface and now the direction a mirror looks in, but not the picture a lens forms.
- **A small, very bright lamp seen through glass, in chrome, or out of focus** is found by few samples, each very
  bright. That, and light the ball focuses onto the floor (a caustic), is what the remaining shimmer is.
- **Many objects.** There is no hierarchy over objects: a ray tests each one's box in turn. That is the fastest
  thing measured up to 58 objects and the reason for the 256 limit; scattering thousands needs a hierarchy of
  objects, done properly this time.
- **The render-time estimate in `sw check` is pessimistic with many samples** (11 s estimated against 5.5 measured
  at 256): small test frames pay a per-pass cost that I could not separate cleanly from the per-pixel cost.

## Milestone 5 results (2026-11-11, M3 Pro)

Simulation, splats, neural nodes and packages. As before, nearly all of it is library code; the core grew by
four general things, none of which knows what a cloth, a splat or a network is.

### What the core gained

| Addition | What it is | Who uses it |
|---|---|---|
| Kernel loops | `simulate({ substeps }, …)` makes several `compute` kernels alternate; `repeat(n, …)` loops some of them inside a round (`sw.iteration` says which turn). A frame's thousands of runs go to the GPU as one pass in one submit, each run with its own uniform values | every solver |
| Stateless kernels | `derive(…)`: compute kernels that run afresh for each rendered frame from that frame's inputs, and are never replayed | the splat sort |
| Data files | `buffer(n, { file })`: raw numbers or a splat capture read natively, never passing through the script | splats, network weights |
| Run once | A node that reads no clock, has constant params and reads only such nodes keeps its result. Text layers stop being redrawn when their last animation ends | panoramas, static backdrops, titles |

Also: saved simulation states (`keep_checkpoints`: going back in time restores the nearest one instead of
replaying from frame 0), `sw table` (a buffer as numbers: range, mean, spread, rms, vector lengths, distance to a
point, rows), NaN detection in simulation buffers by `sw check`, `sw doc`, `sw test`.

### Simulation

- `examples/flag.ts`: a position-based cloth solver in about 60 lines of WGSL — 4,096 points, 12 substeps of
  26 kernel runs (312 compute runs a frame) — drawn by the 3D stage through `simulated()`, with shadows.
  180 frames at 1080p render in 0.72 s (249 fps).
- A solver must not read what another invocation writes in the same pass, or results differ run to run. The
  guide says how (read one buffer and write another; or pair elements off), and says that atomics give
  repeatable counts but not a repeatable order.
- Seeking: in a live session on `examples/live.ts` (the same solver, as a package) the state is saved every
  frame (it is small); the first jump to frame 170 took 159 ms, every jump after that 8 ms, forwards or backwards.

### The proof: models write solvers from the guide

Three agents, each given GUIDE.md and `lib/` only (the cloth agent also `examples/flag.ts`, which the guide
points to), each asked for a package with a golden test and a film, with evidence from the engine's own tools.

| Agent | Solver | Size | First `sw check` | Result |
|---|---|---|---|---|
| Sonnet | Position-based fluid, 2D dam break: grid neighbour search with atomic counts, per-cell sort for determinism, XSPH viscosity; liquid drawn as a blurred field with foam | 454 lines; 21,000 particles, 100 compute runs a frame | passed | 108 fps at 1080p; mean density 1.012, 0.999, 1.008 at 2, 5 and 7.9 s; two renders byte-identical |
| Haiku | Cloth with sphere and floor collisions, nothing pinned | 192 lines; 4,096 points, 312 runs a frame | passed | 289 fps; the nearest any point comes to the ball's center is 0.506 m (radius 0.5) at 0.5, 3 and 5.9 s, the lowest is 0.10 m above the floor; links stretch to 1.25× at rest (reported by the agent, not fixed) |
| Haiku | Stable-fluids smoke on a staggered grid: advection, vorticity confinement, 120 pressure passes per substep, two inks, an obstacle | 437 lines; 768×432 cells | failed once (its own typo) | 86 fps; divergence (rms) falls 0.186 → 0.0026 at 4 s and 0.363 → 0.0038 at 7.9 s across the pressure solve |

The numbers in the last column are mine, measured afterwards with `sw table` and `cmp`; they agree with what
the agents reported. All three films are in `out/agents/`. Things worth recording:

- The fluid agent's kernels compiled and ran correctly the first time, with atomics, a spatial grid and
  double-buffered constraint passes. Its problems were physical (pacing, a column of particles stuck to a wall),
  and it found the wall one with `sw table`.
- The smoke agent's first pressure solve did not converge. It measured the divergence before and after with
  `sw table`, tried more iterations (no change), worked out that central differences on a collocated grid leave
  a checkerboard the solver cannot see, and rewrote the solver on a staggered grid. That is the feedback loop
  the thesis is about, working on a model two sizes down.
- All four packages' golden tests (these three and `banner`) still passed after every engine change made
  later in this session, including the run-once optimisation and the override layer.

Fixed from what they reported: `sw table` gained `rms`, vector lengths and `--distance-to`; `sw profile` says
which line is a whole `simulate()` block; the contrast rule now measures the picture right around the letters,
so `shadow()` counts (it did not, though the warning suggested it); the guide says buffers start as zeros, that
`Params` and `t` are optional, that plain-typed buffers work, how `count` differs from the first buffer, and how
to frame a simulated object.

### Splats

`lib/scenewright/splat.ts`, about 450 lines. `loadSplats` reads a trainer's `.ply` (or a `.splat`); a `derive`
block computes every splat's distance and sorts them with a bitonic network (171 passes for 262,144 slots,
about 3.5 ms); one instanced quad per splat draws the projected Gaussian.

- Tests: one splat lands where the camera says, with the screen radius σ · focal / distance to within 0.01 of
  the exact Gaussian; a nearer splat covers a farther one; a look-around from a point shows each of six
  coloured blobs in its place.
- **The proof**: `examples/courtyard.ts`. The capture is generated by `tools/splats/courtyard.py` in the
  trainer's file format (213,556 splats, Y-down) — no download was needed, and a real capture loads the same
  way. A chrome ball, a matte block and a gold ring stand in it: the panorama seen from where they stand lights
  them (and is what the chrome reflects), a bush passes in front of them, their shadows fall on the capture's
  floor. Path traced at 96 samples: 144 frames at 1080p in 69 s (0.48 s a frame).
- Two real defects were found by looking and fixed at the cause: splats far outside a 90° view ballooned over
  the whole picture (the projection is only straight near a splat's center; its slope is now held at the
  frustum's edge, as the reference implementation does), and the shadow catcher counted every dark direction of
  a panorama as shadow (each direction now counts by its share of the light).
- `environment(panorama)` is general: any 360° picture lights a stage, in both renderers. A matte ball under an
  even panorama returns albedo × light within 2% path-traced and 12% in real time.

### Neural nodes

`lib/scenewright/neural.ts`. A network is a `.json` of layer sizes and a `.f32` of weights; `loadNetwork`
turns it into a WGSL function, four units at a time.

- `tools/neural/` trains with numpy alone. A 22,275-weight network fitted to one frame of the courtyard film in
  31 s (30.9 dB); the GPU's answer differs from numpy's by at most 4.9 × 10⁻⁴ over 82,944 pixels.
- Speed: evaluating it scalar by scalar took 34.6 ms for 384×216; in blocks of 4×4, 5.8 ms. At 1080p that is
  135 ms a frame (`examples/neural.ts`).
- `neuralFilter` feeds a pixel's neighbourhood to a network; a one-layer network holding a box blur reproduces
  the blur exactly.
- `generate(provider, request)` runs a program declared in `scenewright.json` once per distinct request and
  keeps the file under a hash of the request. Tested with a provider that paints a swatch.

### Packages

`packages/NAME/sw-package.json` + code + `tests/` + `golden/`. Imported by name from any script at or below the
folder that holds `packages/`. `sw test` renders the test scripts and compares with the stored pictures;
breaking the banner's bending stiffness fails two of three frames with "7.0% of pixels changed visibly".
`sw doc` prints any module's exports with their comments.

### Not done

- **Simulated objects in the path tracer.** `simulated()` is real-time only: a ray hierarchy over moving
  triangles would have to be rebuilt every frame.
- **Self-collision** in the cloth solvers; **3D fluids**; a surface mesh from particles.
- **A learned denoiser.** The filter node exists and is exact; no useful network was trained for it.
- **Convolutional networks** beyond one neighbourhood layer, and anything too large for a shader.
- **Splat colour that depends on the view** (only the base colour is read), splats lit by 3D objects, and a
  **real capture**: the format is the trainer's, but the only file tested was generated here.
- **The sort is a bitonic network**: fine at 200,000 splats (3.5 ms), 210 passes at a million. A radix sort
  would be the next step for multi-million captures.
- **`sw check` cannot tell a dull simulation from a good one**: the smoke agent's first version, where the
  plumes stalled, passed. Only looking caught it.
- **A text layer that is not moving still differed between two frames below 8 bits** (the float picture's hash
  changed; PNGs and MP4s did not). I did not track down why — the vector rasterizer is the likely source. Text
  layers are now simply not redrawn after their last animation ends, which removes the effect from then on
  but not during an animation.

## Milestone 6 results (2026-11-11, M3 Pro)

### The live session

`sw serve film.ts` (`crates/sw/src/serve.rs`, no new dependencies: a small HTTP server on `std::net`) keeps the
compiled graph, answers over HTTP, and rebuilds when any file the script read changes.

| Measured on `examples/live.ts` (a cloth simulation, a 3D stage, text) | |
|---|---|
| A frame at 960×540, rendered, read back, JPEG-encoded, delivered | 8 ms |
| Jumping to any other frame of the simulation, once states are saved | 8 ms |
| The first jump to frame 170 (replays the simulation) | 159 ms |
| Rebuild after the script is saved | 61–153 ms |
| Rebuild after a drag in the viewport | 74 ms |

While a newer version of the script does not build, the last one that did stays on screen and the error — file,
line, the source line, a caret — is shown over it. An integration test drives all of it over HTTP
(`crates/sw/tests/serve.rs`).

**The proof**: the viewport page (`viewport.html`, one file, no dependencies) was driven in a browser: scrub,
play, pick any node, boxes over every item, click the title → its id, box and `examples/live.ts:21`; drag it →
the picture updates, `live.overrides.json` holds `{ "title": { "at": [585, 427] } }` and `live.ts` is untouched;
edit the script on disk → the picture follows; break it → the error appears and the last good frame stays.

### Override layers

Anything with an `id` — text, shapes, 3D objects, a stage's camera and look, the params of a kernel node, and
whatever a script passes to `overridable()` — can be changed from outside. The change lives in
`film.overrides.json` and is laid over the script's values each time it runs. Entries whose id is gone are
reported, not dropped. `sw override` reads and writes the layer from the command line.

### The browser

`sw web film.ts -o dir` writes the graph, every kernel as WGSL text (the engine's own modules written back out),
the data, and a 370-line WebGPU player: a second executor for the same graph, sharing no code with the first.
Parameter values for every frame are worked out natively and shipped, so the player needs no script runtime.

| Film, played in the browser and compared with the native render at 960×540 | Mean difference (of 255) | Largest |
|---|---|---|
| `flag.ts`, frame 75: cloth simulation, 3D stage, shadows | 0.000 | 5 |
| `flag.ts`, frame 170 | 0.000 | 1 |
| `live.ts`, frame 120: the same with text layers | 0.001 | 1 |
| `particles.ts`, frame 60: a million simulated particles, trails, bloom | 0.002 | 1 |
| `courtyard.ts --realtime`, frame 100: 213,556 splats sorted in the browser | 0.000 | 1 |
| Sonnet's fluid, frame 100: 10,000 compute runs of a chaotic simulation | 0.004 | 3 |

(Against the wrong frame the same measure gives 7.1 and 240.) Two GPU stacks reaching the same fluid after a
hundred frames is the determinism rule in the guide paying off.

### The engine itself in the browser (added the same day, after the user approved two downloads)

The player above is a second executor. This is the first one: `crates/web` compiles the engine — graph, kernel
front-end, executor, Vello and Parley for text, the splat and data loaders, the TypeScript stripper — to
WebAssembly (9.5 MB), and `crates/web/www/index.html` runs a film from its script with nothing native behind it.
`tools/build-web.sh` builds it. It needed the `wasm32-unknown-unknown` Rust target and `wasm-bindgen-cli`
0.2.130 (installed in `.tools/`); nothing else was downloaded.

What had to change, all of it where a browser differs from a desktop:

| A browser… | So… |
|---|---|
| already has a JavaScript engine, and QuickJS is C (no C compiler here targets WebAssembly) | the script runs in the page's own engine: the engine strips the TypeScript and reports each module's imports, the page links the modules and hands back the graph. Call stacks still map to TypeScript lines (each module is given its name with `sourceURL`) |
| cannot block | the GPU device is opened asynchronously; error scopes and read-backs are native-only; `wait_idle` returns at once |
| has no disk | `files.rs`: reads go to bytes the page fetched and handed over (pictures, data files, splat captures, fonts) |
| has no clock in `std` | `clock.rs`: the page's clock behind the same `Instant` API |
| gives a page no system fonts | the page supplies a font file, which becomes the fallback for text without a `font` |

| Film, built from its script and drawn by the engine in the browser, against the native render at 960×540 | Mean difference (of 255) | Largest | Script + compile |
|---|---|---|---|
| `flag.ts`, frames 75 and 170 | 0.000 | 5, 1 | 26 + 57 ms |
| `live.ts`, frames 12 and 120: text mid-fade, a package import, the cloth | 0.000 | 1 | 38 + 47 ms |
| `courtyard.ts`, real-time, frame 100: the 14.5 MB capture parsed in the page | 0.000 | 1 | 207 + 110 ms |
| `courtyard.ts`, **path traced** (96 samples, denoiser), frame 100 | 0.002 | 5 | 173 + 129 ms |
| Sonnet's fluid, frame 100 | 0.000 | 3 | 53 + 66 ms |

The page has the script in an editor beside the picture: typing rebuilds the film in place (about 0.1 s). A
kernel error comes back as `examples/live.ts:10:56: no definition in scope for identifier: mixx` with the
source line; an exception in the script as `film.ts:9:14: nothingHere is not defined`; either way the last
version that built stays on screen.

One real bug on the way, found from the stack trace rather than guessed: the page first found imports with a
regular expression, which also matched `from "scenewright/std"` inside a doc comment, so a module imported
itself and recursed until the stack ran out. Imports now come from the parsed script.

### Not done

- **In the browser build**: no footage, sound or encoding (they are ffmpeg child processes natively); nothing
  that reads pixels back, so no `check`, `inspect`, `stats` or `probe` there; no glTF models, no `generate()`;
  files are fetched synchronously when a script asks for them, which blocks the page for a large capture; the
  override layer is read but the page has no handles for editing it (the viewport of `sw serve` does). Only
  Chromium's WebGPU was tried.
- **The exported player** (`sw web`) still plays text, shapes and footage as pictures and takes one sample of
  path-traced stages; it exists for handing someone a film without the 9.5 MB engine.
- **The viewport is groundwork, not an editor**: it moves and restyles things with an id. No timeline of
  keyframes, no undo, no 3D handles (3D objects are edited by number), one session per script.
- **Rebuilds are whole.** A change recompiles every kernel (0.06–0.15 s here). The per-node cache planned in
  milestone 1 was not needed at this size and was not built; a film with a hundred kernels would want it.
- **The server is for one machine and one user**: it listens on 127.0.0.1 only, with no authentication.

## After milestone 6: elements — splitting a scene across agents (2026-11-11)

The question was whether an agent can hand the parts of a video to sub-agents and compose what they make. I first
built the wrong kind of part — "shots", pieces of the timeline — and removed it when the user said they meant
things in the scene: a chair, a ball.

**Before.** An element could already be a function in its own file returning a 3D object, but two copies of
one collided (`node id "chair.1.vertices" is already used`), its file could not be checked alone (it is not a
film), and nothing said what an element promises — its size, where it stands, which way it faces.

**What was built** (all in `lib/scenewright/stage.ts`, plus a few lines in the core and `sw check`):

- `element({ name, size, about }, build)` → a function that makes copies. Placement options (`id`, `on`,
  `rotate`, `offset`, …) place and animate a copy like any object; every other option goes to the element's
  build. Copies are named `chair1`, `chair2` unless given ids. The pieces are welded into one object.
- The promise: built in its own space it rests on y = 0, is centered on x = z = 0, faces +Z, and has the
  declared size in meters. `sw check` reports every copy that breaks it — with the size it was built at, and
  "built in centimeters?" when the ratio says so — and prints declared against built size for each element.
- A file whose default export is an element plays as a turntable: the element turns once beside a reference
  cube (1 m, 10 cm or 1 cm), so `sw check` and `sw sheet` work on it alone.
- A piece of a group now keeps its own `surface()` shader (it used to be refused), so an element can have wood
  legs and a fabric seat.
- Importing a file that makes a whole film into another film is refused, naming that file.

**The proof.** One Sonnet agent got GUIDE.md and a brief for a reading corner. It wrote a plan, then spawned six
Haiku sub-agents in one go — armchair, floor lamp, side table, mug, book, plant — each with its own brief, and
they ran in parallel (25–120 s each). Every element passed its own `sw check` on the first run; none came back at
the wrong size, off the floor or facing the wrong way (the agents checked the front by looking at the turntable).
The orchestrator placed nine copies (four books in three colors; the mug and books `onTopOf` the table). Its first
composed check produced five warnings, none from the elements: the title's contrast against the wall, three books
and the mug too small on screen (it turned that rule off for them — they are small by design), and the chair cut
off by the frame (fixed by moving the camera). The final check: `ok — no warnings`.

**What the round found, fixed at the cause:**

- **The room rendered at 34 fps** where comparable 3D films run at 200–300. Its elements are welded groups whose
  parts each draw separately — 173 draws — and every draw was its own render pass, which loads, stores and (with
  anti-aliasing) resolves the whole 1080p picture. Consecutive draws into one picture now share one pass: the
  room renders at 214 fps (6.3×), `product.ts` 258 → 313, `landscape.ts` 100 → 144. Every test and all eleven
  stored golden frames of the four packages match exactly (mean difference 0.0000).
- `sw check` on an element printed no numbers when it passed — several agents could not quote their built size.
- The turntable's caption overlapped the `about` line when it wrapped (four agents saw it).
- On the way: the live server's test failed about two runs in five. An override is rebuilt at once, and the
  file watcher sometimes asked for a second rebuild of the same change. The watcher's request is now ignored
  when every file matches what the current revision was built from; eight runs in a row pass. This was a race
  in what I shipped in milestone 6.

**Not done.** An element cannot have moving parts of its own (a fan's blades, a door that opens): its pieces are
welded, and only the whole copy animates. Nothing checks that the front is the front. The "tiny on screen" rule
cannot tell a mug that is meant to be small in a room from one made too small by mistake.

## The cinematic room and what a path-traced room costs (2026-11-11)

`examples/room/` is the reading corner redone to look like footage: every surface has a material
(`materials.ts`: oak boards, plaster, linen, wood grain, stoneware, brass…), low sun through a window, dust
in the air, depth of field, a slow camera and a grade. Elements now keep their own surface shader inside
`group3d`, and parts that share color, material and shader are merged into one mesh. The size tolerance
is 5% (a lamp built 10% off passed before, see the GUIDE note on `offset` for lathes).

**Where a frame's time goes** (`sw profile --scale 0.5 --samples 32`, GPU time per frame; parts removed one
at a time, so the savings overlap): as built 25.5 s; no lamp light 13.7 s; no fog 17.7 s; 2 bounces instead
of 7 12.5 s; no material shaders 24.4 s; any other single object 0.1–0.8 s. The glass scene: 0.8 s.

**Engine fault, fixed.** Next-event estimation toward emissive objects found the nearest surface with a
full closest-hit trace of the scene — as costly as the camera ray itself. It now intersects the few light
objects first and then asks only "is anything in front?" (any-hit, stops at the first blocker):
`tr_object` / `tr_blocked` in trace.ts. Same image: all tests pass, Mitsuba Cornell still within 0.12%.
Room 25.5 → 21.2 s (−17%), −25% without fog.

**Scene choice.** The lamp's bulb sat inside an opaque shade, so almost every light ray toward it was
blocked and wasted. `floorlamp({ light: false })` drops the bulb; the shade's warm emission (now amber,
`glow: 0.9`) still reads as a lit lamp and lights the wall by bounces. Full-res frame 165 s → 130 s
(measured, one still at t = 3 s), ~5.2 h for the 6 s film on the M3 Pro. Predicted −35%, measured −20%.

**Correction.** I told the user Low Power Mode made the render 10× slower. Wrong: small `sw frame`
timings are dominated by ~3 s of start-up. Measure with `sw profile`, not wall time of tiny frames.

**"Stiff, like built out of wood" (user, same day).** Mostly shape, not texture. Engine fault:
`boxMesh` spaced its grid evenly across each face, so a 9 cm rounded edge on an 86 cm face got one
or two points and rendered as a flat bevel. Points on the curve are now spaced by angle (8 per half
edge). New `soft` on boxes swells faces like stuffing and keeps the box at `size`; normals come from
the surface itself. Room: chair pads soft 0.12–0.4, pillow 0.9; table top a rounded edge; shade
hems; the plant's leaves are arching, folded, twisted blades instead of stretched spheres (the plant
is now honestly 60 cm wide). Textures: the 2.4 mm fabric weave aliased into a dot grid (removed);
wood rings were a 2× brightness swing every 18 mm, read as painted stripes (now low contrast,
uneven). Cost: 130 → 144 s per full frame (more triangles), ~5.8 h for the film.

**Rendering 100× cheaper (same day).** Three things, each measured on the room:

- *Ray-tracing hardware.* `buffer({ live, rays })` keeps a buffer of objects in the GPU's own
  acceleration structure (wgpu ray queries, experimental; Metal on the M3 Pro, Vulkan/DX12 on NVIDIA),
  rebuilt only when an object moves. trace.ts asks it the same five questions its WGSL walk answered.
  Same picture (test: 0.00% difference), 1.7× faster (half size, 32 samples: 15.7 → 9.1 s). The top
  level must be built after the meshes finish, or every ray missed (measured). Off in the browser and
  with `--software-rays`.
- *`quality: "fast"` / `--fast`.* Each frame traces 8 paths per pixel (for `samples: 256`) from the
  pixel's own surface only; a running average over up to 32 frames follows each surface point back
  along the motion picture (rejected where the previous frame's surface differs). Light is kept in
  two layers from one pass — through the surface's own color (divided by it) and the rest (haze in
  front, highlights, glow, sky) — because dividing haze by a near-black red and multiplying it back
  by the teal beside it made the rug's pattern glow like neon (user, measured: up to 50×). The engine
  now lets one image kernel write up to 8 layers (`fn image(...) -> Out { a: vec4f, b: vec4f }`,
  `layerOf(node, "b")`). A final pass shoots cheap camera rays through the real lens and shutter and
  takes the kept light of whatever they meet, so edges and textures stay sharp.
- *Light cache.* A hash table of small cells (1/50 of the scene) holds the light that has bounced
  onto a white surface there; paths stop at their second surface and read it, after adding the sun
  and lamps there exactly. A compute kernel fills it every frame.

Room, 1080p, M3 Pro: final 144 s/frame (~5.8 h for 6 s); fast 1.6–2.2 s/frame (3 min 54 s for the
film before the light layers; re-timing). Similarity to final at 3 s: 0.955. Courtyard 0.987, glass
0.943, shafts 0.961.

What fast gives away: light that changes quickly lags (up to 32 frames of history); a frame depends
on the frames before it; glossy reflections of moving things lag; thin window bars still show a few
dotted pixels at their edges.

**Correction found on the way: the final mode's firefly clamp (8) takes real light away in haze.**
With no clamp anywhere, final is 16% brighter, and shadows in the hazy room are 10–15% brighter
than the clamped final. Fast mode's shadows are within ~5% of the unclamped picture — fast is not
too bright there, final is too dark. Raising or removing the clamp is a look decision for the user.

**Engine bug fixed:** stepping to a frame ran stateful nodes and everything they bind, but not the
compute kernels that fill a buffer they bind. A splat capture's panorama was drawn before its sort
ever ran, and as a picture that never changes it was not drawn again: black objects in the
courtyard in fast mode.

**Camera footage (same day).** What made the room read as a render, and what changed (all in
examples/room/film.ts except the last):
- *The camera:* keyframes eased perfectly. Now the planned move is sampled every half frame with a
  slow uneven sway on top (six sines of unrelated frequencies, amplitude ∝ 1/√f: ~2 mm, ~0.05°).
- *The window:* exposed for the room, a real camera burns the sky out. The sky was as dim as the room.
  Sky light ×2.2 (`ambient.intensity` 0.9 → 2.0) and exposure 1.3 → 0.9: the window glows near white,
  the room gets the sky fill a real one has.
- *The image:* the stage now returns scene light (`tonemap: false`); the film adds its own bloom, ACES
  curve, grade, vignette and grain (≈1.6 video px, every frame, strongest in mid-tones, ±1.2%).
- *Dust:* 2500 specks drawn as sprites, lit only where the sun reaches them through the window opening
  (bars included), hidden behind the first surface (the tracer's guide distance), sized by the thin-lens
  blur, brightness with a long tail (rand³) and a forward-scattering phase.
- *Engine:* fast mode's first frame had no history and was mixed with an empty one: the film started dark
  (0.06 brightness against 0.42) and brightened over a second. The first frame now takes 16 frames' worth
  of paths and stands alone; brightness from frame 0 to 3 s: 0.419 → 0.427.

## Long films (2026-11-11): what another agent's 4-minute race film needed

Its feedback, with what was built (all tested on an original race, examples/race, and an original
character, examples/face — not on that film):

1. **Motion checks on every frame** (`stage3d::motion_findings`, in `sw check`): objects passing through
   each other (oriented boxes, a time range and a depth; a thing that *holds* another — a room, a track —
   is not a collision; parts named `id.part` belong to `id`), jumps, the camera inside an object, camera
   rushes (a fast move that keeps nothing in frame near its target or its eye), undeclared cuts (one-frame
   jumps), a shot's subject out of frame or too small, the race order or a lane changing across a cut.
   On one chapter of that film: 13 findings (5 real rushes of 159–329° in 1.3–3.7 s, 8 undeclared cuts).
   On examples/product.ts it found a real overlap the sampled check had missed for months: the turning
   box's corner swept through the chrome ball (fixed: ball moved out). `sw review` renders a strip around
   every cut and finding.
2. **One world, many cameras** (lib/scenewright/drive.ts): `oval`/`trackFrom` tracks with banking,
   `race()` simulating every car for the whole video at 120 Hz (lanes, following at a meter, pass, bump,
   skid, no overlap), a rig (wheels on the banked surface, steering from curvature, spin, sprung body),
   `cameras()` with cuts on frames and `chase`/`trackside(when)`/`onboard`/`lookFrom` shots that know
   their subject. Cut times reach the engine; fast mode starts its history fresh at a cut. `sw race`.
   Long motion is `sampled()` (a new signal type: f32 samples, base64): a 4-minute, 60-object film as
   keyframes ran the script out of memory (1 GB); sampled, it builds in 6.7 s.
3. **Big films**: script memory up to half the machine (2–16 GB), 64 MB stack, 300 s, each limit named
   in its error. Script results cached on disk by the files they read (6.7 s → 0.35 s on a re-run).
   `sw render --shot N`.
4. **Filling space**: `paint(spots, variants, { tints, bob, lod })`, `area()`, `stands()`,
   `standStructure()`; with ray-tracing hardware the path tracer's 256-object limit is 200 000 and
   instanced copies may move. The level-of-detail pass first called the camera per seat (26 s script);
   sampling the camera path once made it 6 s.
5. **Faces** (lib/scenewright/face.ts): `morph()` blend shapes in every renderer (a compute blends the
   targets; the tracer rewrites the moving mesh's triangles each frame and, with hardware, rebuilds its
   structure right after; without hardware it refits the hierarchy's boxes, children before parents),
   `gaze()`, `blinks()`, `voice()` + `lipsync()` (loudness and brightness → open, wide, round, closed).
   **A mistake that crashed the machine twice:** the first version padded the moving mesh's hierarchy by
   its largest movement instead of refitting it. Every ray then tested nearly every triangle of every
   moving part, and fast mode's first-frame warm-up put that into one long GPU job. Refitting is exact;
   the same frame now renders in 5.7 s and matches the hardware render. Without hardware the first
   frame's warm-up is also smaller (4 frames' worth, not 16).

**Agent test** (Sonnet, from the skill alone, an original 30 s race with an original announcer): 9 cars,
11 shots, consistent order at every cut, rendered in 186 s. It found: onboard shots flagged as "subject
out of frame" and "camera inside" (fixed: shots that ride their subject are exempt), an onboard default
that filled the frame with roof (now level, forward of the roof's middle), `sw race` showing every car
slowing at the last frame (speed was measured past the end; fixed), scripted passes that did nothing
with no word (now logged), the guide wrong about `pt.local` inside an element (it is measured from the
element box's center) and showing no way to key morph weights (key() works; the example used a cast).
Left: the stands' end faces read as a wall across the track, the skid is subtle at a distance, a 2D sky
does not move with the camera.

Not done: no deformation of *imported* models (blend shapes come from meshes built here or targets in
code); lipsync recognizes no words; vehicles are boxes on a rig, without real tire physics; an
intermittent ~3-minute stall at process exit was seen twice and not reproduced.

**Still the cost:** fog (~30%: every shadow ray marches the medium 10 times) and bounces in a closed room
(real light). Not used yet: the GPU's ray-tracing hardware (wgpu ray queries), which would cut the
BVH traversal that dominates.

## Decisions I'd proceed with unless told otherwise

1. TypeScript + WGSL as the authoring languages.
2. macOS/Metal first; Linux/NVIDIA after milestone 4.
3. Drop the headless-Chrome prototype. The files under `src/core` are reference material for `std/*`.

## Risks

- **Scope.** This is a multi-session build. Milestones are ordered so each one is useful alone.
- **Speculation.** Fix only what is expensive to reverse: programmable core, physical units, the graph, determinism.
- **Pre-1.0 dependencies.** Vello and wgpu's ray tracing are young; versions get pinned.
- **Kernel ergonomics.** Raw WGSL is verbose. A typed kernel layer in TypeScript may be needed after milestone 3.

## Modelling tools (2026-11-12)

Asked: "what in sw would make it 10x easier to sculpt hyper-realistic models?", then "add these".

- **Solids** (`lib/scenewright/solid.ts`, `crates/scenewright/src/solid.rs`): signed-distance shapes
  (closed meshes as solids, ball, block, capsule, ellipsoid), union/intersect/subtract with smooth
  blends, offset, shell. Meshed by surface nets on a sparse grid (blocks farther than their
  half-diagonal skipped), all cores, then thinned by quadric edge collapse checked against the true
  field (≤ tolerance, faces ≤ 7° off the field normal). Car body at 4.5 mm: grid 7 s, simplify
  23 s, 1.5 M → 121 k triangles, closed. (Before the simplifier, the 1.5 M-triangle body made scripts
  exceed QuickJS's string length; big meshes now cross the host boundary as base64.)
- **Surface queries**: `surface(mesh).closest / raycast / inside / project` (BVH in Rust).
- **Checks**: `checkShape` — open edges with locations, non-manifold edges, inward normals (volume
  by the normals' own orientation), faceting, parts sunk in others.
- **Bake**: per-vertex openness (AO) and curvature into uv.
- **`sw shape element.ts`**: clay / zebra / see-through sheet in ~5 s + checks; `--reference img
  --view side` compares outlines (flood-fill background from the border on a 5×5-smoothed picture;
  needs a subject that contrasts with its background).
- **`sw export element.ts`**: model.bin + model.json via a new `emit()` host channel; the F1 browser
  viewer (examples/f1/viewer) now loads that.
- Found by the new checks and fixed: loft and plate helpers were wound inward (renderers hid it by
  flipping normals toward the camera), lathe profiles written clockwise came out inside-out (latheMesh
  now orients closed profiles), decal rows that missed the surface, and the script cache had no size
  limit (38 entries, 7 GB, filled the disk) — now capped at 2 GB, least recently used first.
- Not done: layered car paint (base + flake under a separate clear coat), automatic fitting of
  shape parameters to a reference outline.

## F1 battle (2026-11-12)

`examples/f1/battle.ts`: 15 s broadcast-style battle, red #26 passes blue #17 down a straight into
Turn 1; five cameras, timing tower that swaps at the real moment of the pass, onboard telemetry
from the race's own speeds, overtake banner. Original series and names; no sound.

- Car: `accent`, `number` (digits 1/2/6/7), `wheels: false`, and `f1Wheel()` for race rigs; the
  solid body is meshed once per run and shared by every copy.
- Bug: the rig wheel was built with its axle 36 cm up, and the rig lifts wheels by their radius
  again — wheels floated a radius high. `f1Wheel` now builds on its own axle.
- drive.ts: `Rig.brake` / `Rig.power` (m/s²; default 7 / 4 as before). Was hard-coded for stock
  cars, so an F1 car could not brake for a corner.
- trace.ts fast mode: history is clamped to the current frame's 5×5 neighbourhood (mean ± 2.5σ)
  before blending. Reduces, but does not remove, shadow trails behind fast cars on a still road
  (one frame's grain is too coarse to bound the history tightly). For fast-moving objects with
  sharp shadows render in final quality; the battle is rendered that way.
- Motion blur removed at the user's request.

## Re-architecture: the scene is the core, a film is a view of it (2026-11-25)

The user's verdict on everything above: "it's more like Hyperframes than Blender". Correct. The root
object was `video(options, () => texture)`; a 3D world existed only as a library call (`stage([...])`)
that returned a texture, lived for one script run and could not be opened, asked about or changed.
That is a compositor with a 3D layer. A Blender alternative is the other way round: a persistent
world that tools operate on, of which a render, a film or an export is a view.

### Where Blender fails a model (and what each failure asks for)

| Blender | Why it hurts a model | Here |
|---|---|---|
| `bpy.ops` act on hidden context: active object, selection, mode, area type | The same call does different things, or fails with "context is incorrect", depending on state the model cannot see | No selection, no active object, no modes. Every operation names what it touches |
| The scene is a binary `.blend`; the only way to know it is to run more Python | The model cannot read what it made, diff it or review it | The scene is a text file, one object per line, keys in a fixed order: `git diff` is the change |
| Names are changed silently (`Cube.001`); references die on undo or mode switch | The script's idea of the scene drifts from the scene | Paths are chosen by the author and never changed; a taken name is an error; renames carry every reference |
| Operators return `{'CANCELLED'}` or half-apply | No way to know what happened | A batch applies whole or not at all, and answers with facts: sizes, positions, what rests on what, new problems |
| Thousands of operators and node sockets addressed by index, renamed across versions | Hallucinated and outdated calls | Nine operations, printed by `sw ops` with an example each; unknown names get the nearest right one |
| Z up, radians in the API but degrees in the UI, Euler orders, sRGB vs linear, sensor sizes | Silent 90° and gamma mistakes | One convention, written into every file: meters, Y up, degrees, Y·X·Z, sRGB hex, origin = center of the box |
| Placement is absolute coordinates | Models are poor at arithmetic in 3D: things float, sink and intersect | Placement by relation (`on`, `beside`), solved by the engine; `sw measure`; checks for mid-air, pass-through, wrong units |
| Seeing means rendering: seconds of start-up, kernel compile, BVH build | Feedback is slow, so models work blind | Facts without a GPU in under 10 ms; a picture in 0.65 s cold; four labelled views in 1.1 s |
| Vertex-level editing | Thousands of tokens per shape | Shapes are descriptions: primitives, lathe profiles, solids (CSG with rounded joins), model files |
| Undo is a UI stack; there is no dry run | A wrong step costs the session | `--dry-run`, `sw undo`, `sw log`: every step is recorded with the document before it |
| Per-frame evaluation in Python on the CPU | Slow animation, slow export | Hierarchy and placement solved once; motion sampled once per frame into GPU signals; 398 fps to MP4 |

### The new layering

```
  scene document (room.scene.json)        ← the thing that exists: objects by path, materials, cameras, world, render
        │  changed only by operations (sw do): atomic, validated, recorded, undoable
        ▼
  evaluation (scene::eval, CPU, µs)       ← hierarchy, relations, boxes, camera poses
        │
        ├─ words and numbers (scene::report)   describe · measure · issues     — no GPU
        ├─ lowering (scene::lower)             flat draw list + sampled motion
        │      ▼
        │   GPU executor (unchanged)           real-time rasterizer · path tracer · id/depth buffers
        │      ▼
        │   view · frame · sheet · render · inspect · probe · check · serve
        ├─ export (scene::export)              .glb
        └─ films (lib/scenewright/world.ts)    world("room.scene.json", { camera }) is a layer of a video()
```

The executor, kernels, path tracer, perception tools and film library are kept: they were never the
problem. What changed is what sits on top of them and what the user holds.

### What exists

- `crates/scenewright/src/scene/`: `mod.rs` (document, validation with did-you-mean, canonical text),
  `ops.rs` (add, set, remove, move, copy with rows and rings, material, camera, world, render; history),
  `eval.rs` (transforms, relations with cycle detection, boxes, camera framing and projection),
  `report.rs` (describe, measure, issues), `lower.rs` (still objects as one transform, moving ones
  sampled per frame through any depth of moving parents), `export.rs` (GLB).
- `lib/scenewright/world.ts`: meshes from shape descriptions, `world()`, `sceneFilm()`, `sceneSheet()`, `sceneExport()`.
- `sw new · do · describe · measure · undo · log · ops · view`; `export` writes a scene as `.glb`;
  every existing command takes a scene file (`render`, `frame`, `sheet`, `check`, `inspect`, `probe`,
  `serve`, …) with `--camera`, `--look`, `--pathtrace`, `--clay`, `--size`.
- Checks on the document alone: things in mid-air (groups of touching shapes none of which reaches
  the ground), things passing through each other (boxes tested as turned, by separating axes), sizes
  that are not meters, cameras that frame little of their target or have something in the way,
  keyframes on a still. Building `examples/scenes/desk.scene.json` they caught three real mistakes
  of mine before I looked at a picture: a chair back through the desk edge, a chair back not joined
  to its seat, a camera looking at the mug through the chair.
- 17 tests (`tests/scene.rs`), one on the GPU: the pixel where the document's arithmetic puts an
  object's middle has that object's color. The 56 earlier tests pass unchanged.
- `sw serve room.scene.json`: the viewport redraws about 0.36 s after `sw do` changes the file.

### Measured (M3 Pro, release build, cold process each time)

| | |
|---|---|
| `sw do` (apply, validate, place, report, save) | under 10 ms |
| `sw describe` | under 10 ms |
| `sw view`, 1280×720 real-time, 11 objects | 0.65 s |
| `sw view --looks front,right,top,persp` | 1.1 s |
| `sw render`, 90 frames 1280×720, moving hierarchy | 0.5 s (398 fps) |
| `sw view --pathtrace --samples 32`, 960×540 | 0.85 s |

### Not done

- Meshes are still generated in the script runtime (QuickJS), not in Rust: fine for hundreds of
  objects, the bottleneck for tens of thousands. Moving mesh generation into `scene::` also gives
  exact (not box) contact and overlap checks.
- No modifier stack (array and mirror exist only as the `copy` operation, which makes real objects),
  no instancing in the document, no per-vertex editing, no UVs or image textures, no rigs.
- Lights are the world's sun and sky plus emissive objects; no point, spot or area light objects.
- `on` and `beside` only; no "against the wall", "inside", "facing", no constraints over time.
- Kernels (`surface`, `displace`) cannot yet be attached to scene objects: procedural materials and
  simulations still need a film script.
- GLB export flattens the hierarchy and drops keyframes; import brings geometry and base materials only.
- `sw serve` shows a scene live and redraws when the file changes, but operations go through `sw do`
  (a process each, under 10 ms); the session has no `/api/do` yet, and the viewport's override
  layer does not write to scene files.
- The checks use boxes, so a ball beside a box corner, or a spoon in a mug, can be misjudged
  (`check: false` exempts an object).
- A moving child of an unevenly scaled, turned parent is drawn without the shear (the checks say so).

### First cold test of the scene core (2026-11-25)

A fresh agent, given only the skill and the guide, was asked for a hyperrealistic kitchen still life.
It built 323 objects from a 353-operation batch written by a Python script, in about 17 `sw do`
calls and 19 pictures over 13 minutes; the final 1920×1080 still took 100 s at 1024 samples
(`out/agents/skill-test-1/final.png`). Scale, light, glass and shadows were believable; it read as a
clean product render, not a photograph, because every surface was a flat color.

Fixed from its report:
- A solid was measured by the box its description allows, not by its mesh, so a thin leaf was "2 cm
  tall" and drawn away from where the document said. Solids are now measured as meshed (kept on disk).
- A ball in a turned group was boxed by its turned box, and `on` left it floating. Balls, cylinders,
  cones, rings and lathed shapes are now boxed as round.
- Flat color only: materials take a `shader` (a WGSL `surface` hook), drawn in the object's own space.
- Glass came out dark at six bounces: a scene with glass is traced with 16.
- `focus` took only meters: it takes an object's path.
- A setting that changed no object printed only "done": world, render, camera and material changes are said back.
- A counter filling the frame was "not seen" (all its corners were outside it): fixed.
- Spheres showed a zigzag at the shadow line under low sun: 96 segments.
- Undocumented: solid fields, `cell`, sun color/size/direction, ambient, exposure, bounces, samples,
  blur/aperture/focus, vertical fov, glass color. All now in `sw ops` and the guide, with a section on
  what makes a picture look like a photograph.

Its claim that unknown fields are accepted silently was wrong (they are rejected by name; its
example used real fields). Still open from its list: image textures, light through thin things,
bump detail, an environment picture, custom meshes in scenes, a render-time estimate for scenes,
and the 17 s first view of a scene with many fine solids.

### Second cold test, after the fixes (2026-11-25)

Same brief, fresh agent, fixed engine and guide: 243 objects, 11 materials with patterns, 8 `sw do`
calls, 7 pictures, under 11 minutes, and no `sw` command failed. The final 1920×1080 still took 75 s
at 640 samples (`out/agents/skill-test-2/final.png`). Wood grain, pitted peel, speckled glaze and
clear glass now read; at full size it is still a render, mostly because of the plant (thick opaque
leaves), striped procedural wood and a flat, hovering knife blade.

Fixed from its report:
- Parts of a solid could not be turned: `turn{item,rotate,about,shift}` (leaning stems, a blade's bevel).
- Every material pasted its own noise and bump code: `fbm3` and `bump` are in `lib/std.wgsl`, and
  `object_origin` is documented for variation between copies.
- `sw do` printed whole shader sources, and a large batch ended without saying how the scene stood:
  shaders are summarized, and the last line is always `scene: no issues` or `scene: N issues open`.
- Looking into a room from above showed the ceiling: `--hide PATHS` leaves objects out of a picture.
- A four-look sheet of its scene took 32 s. The cost was 200 spheres at 96 segments each, moved into
  the world four times in the script runtime: sphere detail now follows size on screen, a shape in
  the same place is moved once per run, and solid meshes are kept on disk. Cold, the sheet is 7.8 s
  and one view 2.3 s (was 19.9 s and 6.6 s after the first round's change to 96 segments).
- The guide said bumps were impossible (they are a `surface` normal away), and did not give the
  shader structs, which space `pt.local` and normals are in, the handedness of rotation, what
  `background` does under the path tracer, or that pictures are denoised. All corrected.
- It had switched checks off on 223 of 243 objects: the guide and skill now say parts of one
  top-level object are never checked against each other, and not to do that.

Still open: thin meshes and light through leaves, image textures, a meniscus and caustics, lens
effects, an environment picture, `on` resting a tilted group by its box (the hovering blade), and
meshes still passing through the script runtime.

### Thin surfaces and light through them (2026-11-25)

The plant was what most gave both test pictures away: leaves were squashed spheres, opaque.

- `sheet`: a surface cut to an `[x, z]` outline and bent by `fold`, `curl` and `twist`, with
  `thickness` 0 (a surface seen from both sides) or more (a slab). `mesh`: triangles given point by
  point. Both are built in `scene/mesh.rs` and handed to the renderers as triangles — the first
  shapes whose geometry is made by the document's own arithmetic rather than in the script runtime.
- `translucency` (0–1) on a material: that share of the light on one side of a thin surface leaves
  evenly from the other, colored by it. In the path tracer it is a second diffuse lobe on the far
  side of the surface (sampled, and counted for direct light from the sun, softboxes and lamps); the
  reflected diffuse lobe keeps the rest, so nothing is gained. The real-time renderer adds the sun
  on the far side. Tested on the GPU in both: a sheet between the camera and the sun is more than
  four times brighter with it than without.
- Shadows of translucent sheets are still fully dark (light passing through is not carried to what
  it falls on), and there is no scattering inside thick things.

### Third cold test (2026-11-25)

Same brief, fresh agent, with sheets and translucency: 314 objects, 16 patterned materials, 80 sheet
leaves, 7 `sw do` calls, 6 pictures, and checks left on for all but the room. The final still took
128 s at 768 samples (`out/agents/skill-test-3/final.png`). The plant now reads as a plant; the glass
of water is what gives the picture away first, then the graphic cut orange, the regular tiles and
the flat blade.

Fixed from its report:
- The agent did not know whether two materials may both define a helper called `height`. They may:
  the renderers already keep each pattern's names apart. I first believed they clashed, from an
  ambiguous picture, and wrote a renaming pass; a film script without it showed no clash in either
  order, so the pass was removed. A GPU test now holds both renderers to it, and the guide says so.
- `check: false` on a group exempted its children in `sw describe` but not in `sw check`: inherited now.
- `world.ground.material` took any text and failed only at render time: validated, and a scene
  material now works there.
- A batch that made hundreds of groups printed a note for each: one line.
- A long path-traced still printed nothing until done: it says what it is tracing first.
- The pass-through note spoke of cars and tracks for a still scene: reworded for scenes.
- `object_turn` is readable in patterns, so a bump found in `pt.local` can be turned into the
  scene's space; without it dents on a turned object were lit from the wrong side.
- Water in a glass: measured three ways. Half a millimeter smaller than the inside, or exactly
  touching, is clean; overlapping into the wall breaks up. In the guide, with why glass against a
  plain wall looks milky.
- Guide: `pt.uv` on sheets, world axes for `at`, lathe steps, blur softening the foreground too.

Not reproduced: that a camera's panel in a looks sheet is framed differently from the camera's own
picture (compared on its scene: the same). Still open: relations for leaning and for settling round
things in a bowl, a time estimate before a path-traced still, bent stems, and the realism limits
listed above (meniscus and caustics, image textures, scattering inside thick things, lens effects).

### The open list, worked through (2026-11-25)

- **Stems** — `tube`: a round tube curving through a path, radius per point, built in `scene/mesh.rs`.
  A tube or mesh given no position stands where its coordinates say.
- **Leaning and settling** — `settle` (`scene/settle.rs`): each named object is a rigid body sampled
  as points on its surface, everything else a distance field (exact for boxes, balls, cones, rings
  and lathed profiles; triangles for solids, sheets, meshes and models), and it falls, slides with
  friction and turns until still, at 1000 steps a second with speed capped at 1 m/s so it cannot
  cross a wall 2 mm thick or more. Six objects settle in 0.07 s. The result is written back as a
  plain position and rotation. The pass-through check now uses the same real shapes, so a ball in a
  bowl is no longer "inside" it.
- **Meniscus** — `fill`: the liquid of a lathed vessel made from its own inner profile, 0.3 mm
  smaller, with the surface climbing the wall.
- **Shadows of leaves** — shadow rays pass through translucent sheets, tinted (they already did
  through glass).
- **Lens** — `render.lens { vignette, grain, bloom }`, applied to finished pictures only.
- **Time estimate** — `sw view` times the frame at 1 and at 8 samples and extrapolates; it said
  "about 34 s or less" for a still that took 23 s. (Needed `Program::redraw`: the executor would not
  draw a frame twice.)
- **Image textures** — `image`, `imageSize`, `imageMap`, `imageBump` on materials. The scene's
  pictures are laid onto one sheet (up to 36), both renderers read it with `scene_image(rect, uv)`,
  and each material gets generated code that reads its picture from six sides (seamless on any
  shape) or by uv. No mip levels: the real-time renderer shimmers on fine pictures far away; the
  path tracer's samples average it.
- **Scattering inside bodies** — `scatter` (meters): at a surface the path either takes the skin's
  highlight or goes in, random-walks (up to 64 steps, each keeping the share of light that makes
  the whole body show its color), and carries on from where it comes out as from a matte surface
  there, so direct light is counted at the exit. Tested: a slab lit from behind is over four times
  brighter with it, and lit from the front it is no brighter than a matte white one.

Not done: **caustics**. The focused bright patterns under glass need light traced from the sun
through the glass into a store that camera paths read; that is a new pass in the path tracer with
its own kernels and a spatial table, and I did not want to bolt it on at the end of a long session
without the time to validate it against Mitsuba as the rest of the tracer was. Light does reach the
table under a glass (shadow rays pass through, tinted); it is not focused.

### Physics in the scene document (2026-11-26)

Asked for: "a physics engine where the model can embed physics into scene if it wants to".

`settle` drops one thing at a time and keeps where it lands. Physics is the same idea over time and
for many things at once, and it is declared, not run: an object with a `physics` field is a rigid
body (with everything below it), every other shape is collided with as it stands, a keyframed
object pushes, and `world.physics` holds gravity and the ground's friction and bounce. The document
stores no motion. `world_at(path, t)` asks the simulation, which is worked out once per process,
kept on disk under a hash of the objects and the world, and extended when a later moment is asked
for. So every reader of the scene — the renderers through `lower`, `describe`, the camera that
follows an object — sees the same motion without knowing physics exists.

- **The solver** (`scene/physics.rs`). Bodies are points on their surfaces and distance fields at
  once (the fields `settle` already had); a point of one inside the field of another is a contact,
  with the field's slope as its direction. A pair keeps at most four contacts (the deepest and the
  ones furthest from it). Speeds are solved by sequential impulses — no closing along the normal,
  Coulomb friction along two tangents, bounce above a threshold speed — sixteen passes from the
  lowest contact up, starting from the last step's impulses; overlap is undone by a separate
  motion that is thrown away, so pushing things apart adds no energy. Steps are 1/480 s or shorter
  (nothing moves more than 4 mm between looks). Things at rest sleep and are woken by what hits
  them or by what they rest on moving.
- **What it took to get there.** The first version resolved overlap by position alone, point by
  point (as `settle` does): single bodies were fine, a body on a body rocked for ever. One averaged
  contact per pair was no better. A ball as sampled points rolled like a polyhedron and wandered
  half a meter sideways from a straight drop: a ball is now a center and a radius. An aligned tower
  sank into itself because the points on a crate's bottom edge lie exactly on the edge of the crate
  below, where "which way is out" is a coin toss, and those were the points the four-contact rule
  picked: points far shallower than the pair's deepest are now left out.
- **Checked against arithmetic** (tests): a one-meter drop lands at 0.452 s; a box sliding at 2 m/s
  on friction 0.5 stops after 0.404 m (0.408); on a quarter of the friction after four times that;
  a box holds on a 20° slope and slides on 35° (the limit is 26.6°); the moon's gravity gives the
  moon's fall time; a tower of six stands for four seconds without moving 3 mm, and comes apart
  when a ball is thrown at it; two runs agree to the last digit.
- **Read, not watched.** `sw do` and `sw describe` print a line a body: what it first touches and
  when, its top speed, when and where it comes to rest and on what, or that it is still moving, or
  that it fell out of the world. A body in mid-air is no longer reported as floating.
- **`bake`** keeps the bodies where they are at a moment and removes their physics: a still of
  things where they fell.
- Cost: the dominoes example (14 bodies, 4 s) takes 0.2 s; a ball into a tower of six, 0.08 s.

Not done: joints, hinges, motors and springs; soft things (cloth, rope), liquids, breaking; forces
other than gravity (wind, magnets, a push at a moment other than the start); continuous collision
(walls under 4 mm); exact cylinders and capsules (they are sampled, so they roll with a little
resistance); mass from the real volume (it is the box's); physics in the .glb export (t = 0 only).
The film check's pass-through test works on boxes and is switched off for bodies. No fresh agent
has used any of this yet.

### Flicker after falling (2026-11-27)

Reported: the dominoes flicker after they have fallen. Not visible in a contact sheet (the motion
is a millimeter or so) and I am a poor judge of video, so the first step was a number.

- **The measure.** `Fact.shake`: at thirty looks a second, the distance a body's edge travels in
  steps that undo the step before, summed over half a second, counted only when at least three
  steps reverse and the body ends the half second within 5 mm of where it began. A bounce reverses
  once; a tumble goes somewhere; a flicker does neither. `sw describe` prints it on the body's line
  and raises a warning when it lasts a second. On the example it read 1.5–2 cm per half second on
  seven dominoes for two to three seconds.
- **What it was**, in the order found, each confirmed by switching it off and reading the measure
  over 26 scenes (domino rows of two spacings, lengths and masses, sharp and rounded; a tower of
  eight; a heap):
  1. A contact existed only while a point was inside the other shape, so a thing at rest was in
     contact every other step. Contacts are now made up to 2 mm before touching and held to "come
     no nearer than the gap".
  2. With that margin, the four contacts kept per pair were chosen for spread, and points hovering
     over a rounded edge crowded out the ones bearing weight: a rounded domino standing alone fell
     over. Touching points are now chosen before near ones.
  3. Carried-over friction was stored along two tangent directions whose choice flips when a
     surface is tilted near 45° — where leaning dominoes are. It is stored as a vector in the world.
  4. The deeper one: for box against box, "which way is out" was asked of the distance field point
     by point, and at an edge that lines up with an edge the answer is noise (slanted 15–40°, a
     different slant each step, and carrying real force sideways). Boxes against boxes are now
     worked out as boxes — the axis of least overlap, then one face clipped to the other — which
     gives one direction and up to four exact points. For physics a rounded box is a box.
  5. With clean contacts a tower of eight still shook: forces carried over whole build up pushes
     between a box's four corners that cancel and so are never corrected. Nine tenths of the
     pressure and half the friction are carried over.
- **Now.** Over the 26 scenes: 30 s of in-place shaking in total before, 1 s after, worst 3 mm (a
  stack rocking for half a second after being hit). The example: every domino at rest by 2.0 s, no
  shake reported. A test fails if a fallen row, a tower, standing cans or balls in a bowl shake.

Still true: more solver passes do not make it steadier (32 was worse than 16 on several scenes),
which says the iteration is not as well-behaved as it should be; I chose the settings by measuring,
not by proof. Shapes other than boxes and balls still take their contact direction from the
distance field (with a correction where a pair's points disagree); they measured clean in the
scenes tried, which were few.
