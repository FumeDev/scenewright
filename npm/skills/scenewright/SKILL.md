---
name: scenewright
description: Use SceneWright (sw) to create, edit, inspect, debug, and render 3D scenes, TypeScript films, WGSL effects, and animation. Use when the user requests SceneWright or the project uses .scene.json, .ops.ts, or imports from scenewright.
---

# SceneWright

Work in the user's project. Keep media paths relative to their scripts and put new renders in a separate output folder. Preserve existing source, scene history, assets and override files. Review unfamiliar scripts and external generator commands before running them.

## Start with the thing you need to change

- **Physical relationships, camera cuts or moving parts** — build named objects in a scene document. Turn each important requirement into a measurement before polishing the shot. Use the runnable recipe below.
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
2. For motion, render `sw sheet film.ts -o sheet.png` and inspect the image. Use `sw frame film.ts --at 1 -o frame.png` for a critical moment. Check readability, cropping, contact, shadows, cuts and the final pose. For expensive path tracing, test a short draft with `--fast` and use the render estimate to plan final quality.
3. Render the requested output with `sw render film.ts -o film.mp4` or the equivalent scene command. Verify the duration, dimensions and expected audio with ffprobe. Inspect representative rendered frames. For a still use `sw view` on a scene or `sw frame` on a film.
4. Deliver the output and editable source paths. Identify draft settings, unverified details and remaining warnings. If GPU access fails, report which checks actually ran.
