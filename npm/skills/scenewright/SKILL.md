---
name: scenewright
description: Use SceneWright (sw) to create, edit, inspect, debug, and render 3D scenes, TypeScript films, WGSL effects, and animation. Use when the user requests SceneWright or the project uses .scene.json, .ops.ts, or imports from scenewright.
---

# SceneWright

Work in the user's project. Keep media paths relative to their scripts and put new renders in a separate output folder. Preserve existing source, scene history, assets and override files. Review unfamiliar scripts and external generator commands before running them.

## Connect shapes before adding details

For attached parts, start with `sw examples show relations.ts` and `sw guide "Named sites and constraints"`. Sketch named sites in metres. Use `assembly` from `scenewright/relations` for links, reach, contact, support, aim, travel and winding. Render solved joints with `puppet` or `volumeRig`. Read every failed residual. Verify the final skin or hardware against its actual support. For detailed hands use `handRig` with all five digits and test each intended pad. Check neck, shoulders and wrist attachments in profile. Run `sw guide "Seat and repair visible geometry"` for plane contact and bounded corrections. Inspect strain and crossings afterwards.

For regional reshaping, see `sw guide "Sculpt by region"` and use `form(mesh)` from `scenewright/sculpt`. Mark attachments before editing. `sweep` builds a continuous capped tube along a path. For code-only briefs keep reference images out of film inputs and generate relief from rest coordinates.

## Start with real assets when allowed

If public assets are allowed and realism matters, run `sw assets search` and `sw guide "Public assets"` before choosing the cast or set. Respect procedural-only briefs. Select strong candidates with `sw assets preview --top 12 -o picks.jpg`. Import into the editable source tree with `sw assets import PROVIDER:ID -o assets/name`. Search numbers change after each query. The local library works offline. For live sources and licenses see `sw guide "Asset providers"`.

- Import `{assets}` from `scenewright/assets`. `assets.model(dir,"prop",{height:.45})` and `assets.character(dir,"lead",{clip:0,loop:true})` go in `surfaces({parts:[...]})`. For a static rig omit clip. Inspect `.groups`, `.clips` and `.rig.bones` with `sw study`. Change material groups via `materials:{"Name":{...}}`. Use `sw assets rig mesh.glb --auto` only on an unskinned upright humanoid. Use `sw assets retarget` or `sw guide actorPose` to pose it.
- Spread `assets.material(dir,{repeat:[2,3]})` on a patch or use it as a cloth style. For woven material try `woven:true,dye:"#663851"`. Add `environment:assets.environment(dir,{rotation:40,strength:.6})` to render for real reflected light. Inspect texture scale, seams, joints and movement. Save the imported packages and credits and run `sw assets verify assets --licenses`.
- **When a person picks up something they wear**, start with `sw guide wearAndReach`, `sw guide "Imported hands"` and `sw examples show hem.ts`. For a real skinned rig in metres, size the actor using `actor(actorDimensions(assets.motion(dir)))`. Use `wearAndReach` with `tips:"skin"`, then `const person=shot.imported(dir,"lead")`. Render `person` and `shot.garment.part(...)` together. Run `rehearse(person.verify(scene,clothName))` on the visible fingers and mesh. A single fingertip marker can pass inside the material. Check stretch, self-crossing, release speed and both pad distances. Keep the grip feasible by allowing enough loose material and reducing guide stiffness.
- **Custom skeletons and cloth solvers** also need a rendered grip test. Use the `importedPads` example in `sw guide "Imported hands"` before rendering. A pin-to-bone check can pass every frame while both fingertips penetrate the cloth. Compare the held point’s displacement for three frames on each side of attachment and release. Move the hand to the freely moving surface before binding. Preserve cloth velocity on release.
- For a hero textile, preview a real woven material and a procedural alternative on the **same moving fold** under grazing light. Keep the embroidery in material coordinates. Check the weave scale and the width and direction of moving highlights before deciding.

## Choose the mechanism before building the set

Use `sw guide METHOD` for one compact, offline guide section, `sw guide WORD --list` to search and `sw doc MODULE` for full signatures. For example, try `sw guide liftCloth`.

When an effect has a physical cause, give it one source of motion. Read the matching row and run `sw examples show NAME.ts`. Start with the library mechanism in the film and verify an interaction before decorating the shot. Change the shape, placement, motion and materials for the brief. When the solver covers only part of the action, use it for that part and extend it. Check the example's limits and replace any component that cannot deliver the requested result. Avoid spending the first pass writing a solver the engine already supplies.

Test the solver alone first. Put `export const study = (t:number) => solve(t)` in `motion.ts` and run `sw study motion.ts --at 0,.49,.5,.51,1 --json`. Return only small metrics or use `console.log`. No video, Node loader, or GPU needed. Reuse that motion in the film and verify the rendered geometry as well. [Probe a solver](references/SW_AGENT_GUIDE.md#probe-a-solver)

| For this action | Start with | Import from |
|---|---|---|
| Walk, sprint, jump, land or hold a moving pose | `stride.ts` · [Gait and flight](references/SW_AGENT_GUIDE.md#walk-jump-and-reach-with-planted-feet) | `scenewright/footwork`, `scenewright/actor` |
| Build a performer, articulated skeleton or fitted silhouette | `studio-step.ts` · [Body motion](references/SW_AGENT_GUIDE.md#body-motion) | `scenewright/actor`, `scenewright/bodies`, `scenewright/tailor` |
| Carry, grip, pinch or check fingers around a bar | `handle.ts` · [Grip](references/SW_AGENT_GUIDE.md#grip-and-check-the-actual-skin) | `scenewright/grasp`, `scenewright/anatomy` |
| Reach for a moving object or lift loose cloth | `swatch.ts` · [Pick up a moving object](references/SW_AGENT_GUIDE.md#pick-up-a-moving-object) | `scenewright/pickup`, `scenewright/grasp` |
| Lift a garment with an animated or imported actor | `hem.ts` · [Garment handling](references/SW_AGENT_GUIDE.md#pick-up-a-moving-garment) | `scenewright/dressing`, `scenewright/kinematics` |
| Move solid bodies in a transparent liquid | `buoy.ts` · `sw guide "Texture maps and HDR"` | `scenewright/liquid`, `scenewright/transport` |
| Pin a garment to an actor or let fabric react to wind, touch and water | `cape.ts`, `banner.ts` · [Garments](references/SW_AGENT_GUIDE.md#a-garment-on-actorperform) | `scenewright/wardrobe`, `scenewright/cloth` |
| Form groups, preserve IDs, plant feet and avoid limb crossings | `flock.ts`, `parade.ts` · [Group motion](references/SW_AGENT_GUIDE.md#group-motion) | `scenewright/ensemble`, `scenewright/formation` |
| Drive many levers, keys, fingers, timed presses, latches or resonators | `relay.ts` · [Linked controls](references/SW_AGENT_GUIDE.md#many-controls-fixed-length-arms-and-shared-damping) | `scenewright/drivekit` |
| Assemble machined parts with pivots, bearings, linkages and cables | `crank.ts` · [Hardware](references/SW_AGENT_GUIDE.md#manufactured-parts-and-moving-joints) | `scenewright/hardware` |
| Add detailed materials that stay attached in motion | `atelier.ts` · [Finishes](references/SW_AGENT_GUIDE.md#finishes-on-arbitrary-surfaces) | `scenewright/finishes` |
| Sculpt and skin a continuous form from joints or import a mesh | `flex.ts` · [Anatomical volumes](references/SW_AGENT_GUIDE.md#sculpt-a-continuous-articulated-volume) | `scenewright/volumes`, `scenewright/models`, `scenewright/puppet` |
| Pour liquid, place a receiver and check volume, float and spills | `decant.ts` · [Transfer and impact](references/SW_AGENT_GUIDE.md#transfer-and-impact) | `scenewright/liquid` |
| Trace impact, fracture, support failure and secondary debris | `mosaic.ts` · [Transfer and impact](references/SW_AGENT_GUIDE.md#transfer-and-impact) | `scenewright/fracture` |
| Fit solid blocks, arches or piles and simulate falls | `arcade.ts` · [Solid blocks](references/SW_AGENT_GUIDE.md#solid-masonry-arches-and-impact-chains) | `scenewright/fracture` |
| Solve light paths, mirrors, dispersion, occlusion or focus | `caustic.ts` · [Light transport](references/SW_AGENT_GUIDE.md#light-transport) | `scenewright/optics` |
| Reconstruct a solid from silhouettes, measure true projected shadows | `atrium.ts` · [Light transport](references/SW_AGENT_GUIDE.md#light-transport) | `scenewright/casting` |
| Shape regions, attach, seat, align, repair or wrap parts | `relations.ts` · [Relationships](references/SW_AGENT_GUIDE.md#relationships-between-parts) | `scenewright/relations`, `scenewright/sculpt` |
| Sculpt, rig, groom hair, animate expression or articulate fingers | `sitter.ts`, `gesture.ts` · [Sculpting and rigging](references/SW_AGENT_GUIDE.md#sculpting-and-rigging) | `scenewright/sculpt`, `scenewright/rigging`, `scenewright/portrait`, `scenewright/anatomy` |
| Hold a surface, move fabric or combine lit parts | `weave.ts`, `probe.ts` | `scenewright/surfaces`, `scenewright/cinema` |
| Pin a moving fingertip, plant a foot, check reach or framing | `hold.ts` | `scenewright/contact`, `scenewright/rehearse` |
| Route a cord tip, move a loop, tighten or release with material IDs | `thread.ts`, `cord.ts`, `cinch.ts` · [Flexible material](references/SW_AGENT_GUIDE.md#flexible-material) | `scenewright/threading`, `scenewright/rope`, `scenewright/tether`, `scenewright/strand` |
| Fold a sheet, plan a reverse fold, manipulate layers or hold an edge | `pleat.ts` · [Fold a single sheet](references/SW_AGENT_GUIDE.md#fold-a-single-sheet) | `scenewright/paper` |
| Fold a printed sheet with real thickness, edges and layer clearance | `parcel.ts` · [Fold real stock](references/SW_AGENT_GUIDE.md#fold-real-stock-with-layers) | `scenewright/layers` |
| Pass a tip or bight through a moving opening, transfer slack, reverse the route | `reeve.ts` · `sw guide lacing` | `scenewright/lacing` |
| Remove material under a cutter, exchange bits, preserve grooves and follow a detailed profile | `relief.ts` (GPU), `turning.ts` (mesh), `carve.ts` (flat) · [Rotary cutting](references/SW_AGENT_GUIDE.md#rotary-cutting-from-a-billet) | `scenewright/forge`, `scenewright/carve` |

Start with the closest complete rig. For human action, animate `actor().perform("lead",controls)` or `footwork(...).perform("lead")` and render with `figure(act,{mode:"skeleton"})` or a fitted `figure(act,{fit:{waist:.96}})`. Reuse that performance in `wardrobe(act,{kind:"skirt",...})`, hand goals and body collisions. For a group, test spacing of limbs as well as centers with `ensemble`. Use `finish` presets with rest coordinates or dimensions in UV to keep the texture on moving geometry. For moving assemblies use `puppet` to send solved joints directly to WGSL.

For complex procedural 3D, read [GPU motion and surface modeling](references/SW_AGENT_GUIDE.md#gpu-motion-and-surface-modeling). `surfaces({parts,code,patches})` combines procedural rigs, WGSL expressions and custom geometry. You get instancing, moving shadows, reflections, UV paint and actual GPU position queries. Model an organic silhouette with `sculptPatch`, then place it using `position:"pose(p,i,t)"`. Put highlights and texture on its rest coordinates. Try `softness:.17`, a `rim` light, `scatter` on skin, `coat` on lacquer and `aperture:.005` focused on the interaction. Use `cameraPath` and `keepInShot` from `scenewright/cinema`. For triangle meshes, deformed sheets and rigged models use `modelPart` from `scenewright/models`. Move a TypeScript table of named points to your shader with `puppet("rig", t=>({wrist:[x,y,z]}))` from `scenewright/puppet`. Put it in `parts` and read `rig(t).wrist` in WGSL. Use `sw.physical` for actual pixels at preview scale.

**Put checks in the film before the first preview.** Export `checks = rehearse({...})` and run `sw verify film.ts --json`. Use `s.grip({during:[a,b],cloth:["sheet",u,v],pads:[["pad",0],["pad",1]],guard:["hand"]})` for a sustained pinch. Verify the full loaded interval, nearby geometry, approach and release. A single pinned point can hide a crossing elsewhere. Pairs of `s.point` calls on distinct patches automatically check penetration. With compute buffers, read `sw examples show probe.ts`. Use `gpuAt(t).point`, `nearest` and `intersections` on the actual output. For a large simulation start with `at:[seconds,...]`, then widen around contacts. Keep failures visible, repair motion and rerun. Save the checks with the editable source and state remaining limitations.

In a fresh directory, try `sw examples show hold.ts > study.ts`, then `sw verify study.ts --json`. Adapt the action, expose `export const checks = rehearse({...})` in your film and verify before polishing. For a previously failing check, save its requirements once with `--save-contract before.json` and rerun with `--contract before.json` after edits. Read JSON even on failure. Fix the earliest cause in `firstFailure`. Run the suggested inspection command on a film and open the image.

Measure the actual interpolated state. For native animation use `s.pointAt(path,t,local)` and `s.screenAt(path,t,local)` inside a sample. For custom drawing share the final baked coordinates with the check. Test a moving grip after reach limits. Recheck end pins and crossings after interpolation. Report missing evidence explicitly. A pass covers declared samples only. Use visual review for occlusion, material quality and the effect of shaders. [Film motion checks](references/SW_AGENT_GUIDE.md#film-motion-checks) covers the API and limits.

**A hand must meet the material first.** For cloth use `liftCloth` or `wardrobe(act,{...,pickup:action})`. Start with `sw guide liftCloth`. Keep pose guides independent of the hand until touch. Drive `pinch` from the free fold, supply `actual` for an IK arm and test both distal pad regions against that one UV, then the whole hand for crossings through release. A waistband or an attachment uses `grips`. For fast drafts try `contact:{sweep:false}`. Check the final triangles with `s.intersections` and `part.readback`, including after `refine:2`. For woven cloth use `finish.silk({uv:[width,height],...})` in metres or `fiber:1` with a custom material. Show directional highlights moving over folds and the hand closing before anything lifts.

## Choose the shortest working route

Start with `sw --version`. For 3D work without a closer action example, use the typed native scene API in the film. Read the linked chapter and extract a small working example before writing custom math. Keep physical geometry, transforms, lights and the camera shared so that labels, shadows and occlusion agree.

1. **3D and effects.** Run `sw examples show author.ts` and `sw doc scenewright/author studio`. Import `studio, material` from `scenewright/author`. Build named parts, give them real dimensions and a receiving surface, use one of 28 procedural finishes, and return `s.render()`. For WGSL overlays use `s.frame().effect(...)` with native IDs, depth, geometry and camera transforms. Pin labels with `shot.follow(path)`. Use custom pixels only where needed. See [Native scenes inside films](references/SW_AGENT_GUIDE.md#native-scenes-inside-films).
2. **Moving parts.** For a timed mechanism, extract `sw examples show mechanism.ops.ts`. Use `scenewright/mechanism` for constrained tracks, rolling, ballistic launches, screw lifts, gears, gates, impulses and repeating events. Feed the resulting operations to `s.use(...)`. Call `auditMotion` with runner pairs, obstacles and required contacts. Inspect motion across the actual loop boundary. For falling tiles follow the impact workflow below. See [Mechanisms](references/SW_AGENT_GUIDE.md#mechanisms-timed-handoffs-and-collision-checks).
3. **Camera and lighting.** For a moving subject, an obstructed view or product lighting, keep a shared `build.ops.ts` with `export default s.operations()`. Run `sw new shot.scene.json`, `sw do shot.scene.json -f build.ops.ts`, then `sw direct shot.scene.json --subject PATH --lighting studio -o edits.json`. Read the before/after measurements. Try `studio().use(ops).edits("./edits.json")` and compare the actual picture. This proposes a continuous shot and replaces existing cuts when applied. See [Direct a native shot](references/SW_AGENT_GUIDE.md#direct-a-native-shot).
4. **Review early.** Run `sw preview FILE --budget 3s --json -o preview.png`. Open the sheet, read the coverage and inspect the weakest transition. Run `sw critique FILE --all --json -o motion.png` for frame-by-frame analysis, adding `--loop` for seamless work. Fix relevant findings before rendering. See [Adaptive previews](references/SW_AGENT_GUIDE.md#adaptive-previews-and-motion-diagnostics).

## Editing existing work and 2D films

- **Titles, footage, graphics or custom pixels** — use a film. Composite an editable scene with `world()` when both are needed. Use `sw doc scenewright/std fixedStep`, `spring`, `alongPath`, `linearGradient` or `pixelShader` before writing a solver or a full kernel.
- **Existing work** — inspect a scene with `sw describe FILE --json` or a film with `sw graph FILE --json`. Preserve the source and try proposed edits with `--dry-run`.

### When contact drives the action

Use native boxes, a shared ground receiver and scene lighting for falling tiles. Keep each moving part addressable so its pose drives its shadow and geometry checks. Reserve full-frame shaders for effects that need custom pixels. For free dynamics start with `sw examples show dominoes.ops.json`. For timed impacts use `dominoChain` and its tracking camera example.

```sh
sw examples search "falling domino physics"
sw examples show chain.ops.ts > chain.ops.ts
sw new chain.scene.json
sw do chain.scene.json -f chain.ops.ts
sw verify chain.scene.json --contacts
sw inspect-motion chain.scene.json --around impact --frames 7 -o strike.png
```

Open the PNG. Check consecutive frames for real touch before the next rotation, moving cast shadows and surface detail. Repeat at middle and late impacts with `--index N` (one-based). Fix the spacing or pose when verification fails. Use `contactGap` for timed oriented box checks. AABB overlap alone cannot prove contact. For scale-aware ground texture run `sw examples search "concrete material"` and inspect `surfaces.ops.ts`. See [the impact recipe](references/SW_AGENT_GUIDE.md#falling-tiles-impacts-and-moving-shadows).

### Measure a shot and fit an edit

For a new study, copy the three named files from [the agent guide](references/SW_AGENT_GUIDE.md) into an empty directory. Look for the exact markers `sw-file 01-study.ops.json`, `sw-file study.verify.json` and `sw-file shift.fit.json`. Run each creation batch once.

```sh
sw new study.scene.json
sw do study.scene.json -f 01-study.ops.json --dry-run --json
sw do study.scene.json -f 01-study.ops.json --json
sw describe study.scene.json orb --json
sw measure study.scene.json plinth orb --json
sw verify study.scene.json -f study.verify.json
sw fit study.scene.json -f shift.fit.json -o candidate.ops.json
sw do study.scene.json -f candidate.ops.json --dry-run --json
```

The first check tests contact height, framing and visibility. For a failed rule inspect `worstAt` with `sw view study.scene.json --at TIME -o frame.png`. Fit proposes a 14–16 mm X offset. Check `report.passed`, inspect the dry run, then apply the candidate and run both specs through `sw verify`. Keep the original batch for reproducibility. See the guide for metric definitions and visibility limits.

## Get oriented

- Check `sw --version` and `sw --help`. With a local npm install use `./node_modules/.bin/sw` from the install root. The npm build for this release requires an Apple Silicon Mac. The Linux x64 bundle includes a software Vulkan fallback. Check `ffmpeg -version` and `ffprobe -version` for video or audio work.
- Read the relevant sections of the [agent guide](references/SW_AGENT_GUIDE.md) relative to this skill. For a new project start with “First project”. Search for `<!-- sw-file` to locate complete examples. Copy the needed blocks into the project.
- Query the installed version with `sw ops`, `sw doc scenewright/std text`, or `sw COMMAND --help`. Execute films through sw, which provides their TypeScript runtime.

## Shader studies

- Use `sw studies <words> --json` to discover animated textures and preview links. Import `study` from `scenewright/std` and pass the exact ID. Use `sw studies --source ID` for editable WGSL.
- For lit scene materials, use `studyFinish` or `shaderFunctions` from `scenewright/studies`. Search signatures with `sw studies --functions noise`. See the agent guide’s Shader studies section and `sw doc scenewright/studies`.

## Choose the editable source

For typography, audio, footage, compositing or custom GPU work, default-export a video in a TypeScript film. See “Films and compositing” in the guide. Start with `intro.ts` for titles or `titled.ts` to composite a scene via `world()`. Inspect existing films with `sw graph film.ts`. Check reusable elements separately before placing them.

## Check the result

1. Run `sw check FILE --json` on the changed scene or film. Read each diagnostic’s phase, site, message, notes and suggestion. Add `--strict` for a warning-free gate. Use `sw serve FILE --scale 0.5` for repeated previews after edits. Inspect `/api/state` before requesting `/api/frame?t=1&revision=N`. Resolve errors and inspect warnings. Use `sw inspect` or `sw probe` to locate the source of unexpected output.
2. For motion, inspect the adaptive sheet and follow each relevant finding with `sw inspect-motion film.ts --around 1.2 -o detail.png`. Use `sw frame film.ts --at 1 -o frame.png` for a critical moment. Check readability, cropping, contact, shadows, cuts and the final pose. For expensive path tracing, test a short draft with `--fast` and use the render estimate to plan final quality.
3. Render the requested output with `sw render film.ts -o film.mp4` or the equivalent scene command. MP4 exports of five seconds or more automatically resume verified chunks when you rerun an interrupted command. Verify the duration, dimensions and expected audio with ffprobe. Inspect representative rendered frames. For a still use `sw view` on a scene or `sw frame` on a film.
4. Deliver the output and editable source paths. Identify draft settings, unverified details and remaining warnings. If GPU access fails, report which checks actually ran.
