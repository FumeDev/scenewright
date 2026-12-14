# SceneWright

[GitHub repository](https://github.com/FumeDev/scenewright) · [Agent guide](https://github.com/FumeDev/scenewright/blob/main/SW_AGENT_GUIDE.md) · [Report an issue](https://github.com/FumeDev/scenewright/issues)

Create editable 3D scenes and animated films with a local GPU and a coding agent. This release includes the native CLI for **Apple Silicon Macs**, the TypeScript library, and the official skill with 28 worked example files.

## Install

Use Node.js 20 or newer and an arm64 installation of Node. Install FFmpeg (including ffprobe) for video and audio. With Homebrew installed, run the following.

```sh
brew install ffmpeg
npm install -g scenewright
sw --version
```

The commands `sw` and `scenewright` are equivalent. Use the long name if another tool owns `sw`. No Rust build is required.

## Give your agent the skill

Choose one directory for your agent, or install into both.

```sh
sw skill install "${CODEX_HOME:-$HOME/.codex}/skills"
sw skill install "$HOME/.claude/skills"
```

Start a fresh session and ask “Use SceneWright to animate a bouncing ball, check its contact with the floor, and render a three-second MP4. Keep the editable scene.”

For other agents, point them at `SKILL.md` inside the directory printed by `sw skill path`. The installer copies the skill and its references. To upgrade an existing copy, move it aside first. The installer never replaces an existing folder.

## Shader studies

Search 1,000 offline animated studies and 263 reusable WGSL signatures. Run these commands to find previews, inspect functions and render a three-second sample.

```sh
sw studies brass --json
sw studies --functions noise
sw doc scenewright/studies
cp "$(sw skill path)/../../examples/study-grid.ts" ./study-grid.ts
sw render study-grid.ts -o studies.mp4
```

Use `study("example-patinated-brass")` in a film or `studyFinish({patina:0.46})` on a 3D metal material. Shader credits, license and third-party notices are in `lib/studies`.

## Make your first still

In an empty project directory, run the following.

```sh
sw new study.scene.json
sw do study.scene.json '{"op":"add","path":"block","shape":{"kind":"box","size":[1,1,1]},"color":"#3874ac"}'
sw describe study.scene.json
sw view study.scene.json --looks front,right,top,persp -o layout.png
```

See `sw ops` for edits and `sw --help` for commands. Read the full manual at `$(sw skill path)/references/SW_AGENT_GUIDE.md`. Run TypeScript films with `sw render film.ts -o film.mp4`. Review scripts and external generators before running them.

SceneWright is licensed under the [Apache License 2.0](LICENSE). See `THIRD_PARTY_NOTICES.txt` for dependencies and `lib/studies/` for shader licenses and credits.
