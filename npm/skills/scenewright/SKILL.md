---
name: scenewright
description: Use SceneWright (sw) to create, edit, inspect, debug, and render 3D scenes, TypeScript films, WGSL effects, and animation. Use when the user requests SceneWright or the project uses .scene.json, .ops.ts, or imports from scenewright.
---

# SceneWright

Work in the user's project. Keep media paths relative to their scripts and put new renders in a separate output folder. Preserve existing source, scene history, assets and override files. Review unfamiliar scripts and external generator commands before running them.

## Get oriented

- Check `sw --version` and `sw --help`. With a local npm install use `./node_modules/.bin/sw` from the install root. The npm build for this release requires an Apple Silicon Mac. Rendering needs GPU access. Check `ffmpeg -version` and `ffprobe -version` for video or audio work.
- Read the relevant sections of the [agent guide](references/SW_AGENT_GUIDE.md) relative to this skill. For a new project start with “First project”. Search for `<!-- sw-file` to locate complete examples. Copy the needed blocks into the project.
- Query the installed version with `sw ops`, `sw doc scenewright/std text`, or `sw COMMAND --help`. Execute films through sw, which provides their TypeScript runtime.

## Shader studies

- Use `sw studies <words> --json` to discover animated textures and preview links. Import `study` from `scenewright/std` and pass the exact ID. Use `sw studies --source ID` for editable WGSL.
- For lit scene materials, use `studyFinish` or `shaderFunctions` from `scenewright/studies`. Search signatures with `sw studies --functions noise`. See the agent guide’s Shader studies section and `sw doc scenewright/studies`.

## Choose the editable source

For 3D layout, modeling, cameras, physics or animation, prefer a scene document. Start an existing scene with `sw describe room.scene.json`. For a new scene, run the following in an empty directory after preparing the operation list from the guide.

```sh
sw new study.scene.json
sw do study.scene.json -f 01-study.ops.json
sw describe study.scene.json
sw view study.scene.json --looks front,right,top,persp -o layout.png
```

Apply each creation batch once. Preview risky edits with `--dry-run`. Use `sw measure` for placement and `sw verify` for timed requirements. For procedural builds, keep the generator and rebuild into a fresh document.

For typography, audio, footage, compositing or custom GPU work, default-export a video in a TypeScript film. See “Films and compositing” in the guide. Start with `intro.ts` for titles or `titled.ts` to composite a scene via `world()`. Inspect existing films with `sw graph film.ts`. Check reusable elements separately before placing them.

## Check the result

1. Run `sw check` on the changed scene or film. Resolve errors and inspect warnings. Use `sw inspect` or `sw probe` to locate the source of unexpected output.
2. For motion, render `sw sheet film.ts -o sheet.png` and inspect the image. Use `sw frame film.ts --at 1 -o frame.png` for a critical moment. Check readability, cropping, contact, shadows, cuts and the final pose. For expensive path tracing, test a short draft with `--fast` and use the render estimate to plan final quality.
3. Render the requested output with `sw render film.ts -o film.mp4` or the equivalent scene command. Verify the duration, dimensions and expected audio with ffprobe. Inspect representative rendered frames. For a still use `sw view` on a scene or `sw frame` on a film.
4. Deliver the output and editable source paths. Identify draft settings, unverified details and remaining warnings. If GPU access fails, report which checks actually ran.
