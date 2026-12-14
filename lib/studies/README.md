# Shader studies

The native `sw` command includes 1,000 animated studies and 263 reusable WGSL signatures, counting overloads separately. Rendering is offline. Preview URLs point to the upstream WebGL gallery. For local examples see [one study](../../examples/studies.ts), [a four-way composite](../../examples/study-grid.ts) and [three weathering levels](../../examples/scenes/study-finish.ops.ts).

```sh
sw studies cloud
sw studies brass --json
sw studies --source example-patinated-brass > brass.wgsl
sw studies --functions noise
sw studies --functions --source curlNoise
sw doc scenewright/studies
```

## Film textures

```ts
import { study, video } from "scenewright/std";
export default video({ size: [960, 540], fps: 24, duration: 3 }, () =>
  study("example-patinated-brass", { speed: 1, offset: 0 })
);
```

A study draws a complete picture with its own camera, lighting and display transform. The wrapper flips the pixel origin and converts display RGB to linear light. Ordinary draw blending handles alpha. Use 4:3 for most original collections and 16:9 for showcases. Set speed to 0 and offset to 1.2 for a gallery still. Some studies accept opening, camera and light presets. The library supplies time, frame and resolution. Other optional uniforms default to zero. Use `--source` to customize the kernel.

## Reusable shading

Insert `shaderFunctions(...names)` once at the top of custom WGSL. Each function includes its dependencies and has a prefix of `sk_`. Check the signature in `sw studies --functions` because overloads have numbered suffixes.

```ts
import { image, shaderFunctions, video } from "scenewright/std";
export default video({ size: [960, 540], fps: 24, duration: 3 }, () =>
  image(shaderFunctions("curlNoise") + `
fn image(uv: vec2f, t: f32) -> vec4f {
    let flow = sk_curlNoise(uv * 4.0 + vec2f(t, 0.0));
    return vec4f(0.5 + flow * 0.15, 0.4, 1.0);
}`));
```

For lit geometry, assign `studyFinish({ scale: 0.03, patina: 0.46, brushing: 0.8 })` to a metal material's `shader` in an operation script. The finish uses local coordinates in meters, filtered machining marks and procedural oxidation. It modifies color, roughness and metallic response while leaving illumination to the scene. It is a separate adaptation inspired by the brass example.

## Cost

Five-frame `sw profile` samples on the development Mac at 480 × 270, one draw node per film. These are local GPU times and exclude encoding. Run `sw profile film.ts --frames 5` at delivery size before budgeting a long shot.

| ID | ms/frame |
|---|---:|
| thermal-04 | 4.30 |
| example-patinated-brass | 6.29 |
| example-morpho | 8.05 |
| textiles-16 | 14.49 |
| example-cloudline-forest | 32.14 |
| example-alpine-valley | 632.89 |

## Source and regeneration

Derived from [Gökay Aydoğan’s GLSL Studies](https://github.com/gokayfem/glsl-studies/tree/1dd7db63d48a661fd8d94471dfb5574ec6803c52), including its bundled Shader Skills showcases. Keep the [MIT license](LICENSE), [third-party notices](THIRD_PARTY_NOTICES.md) and [credits](credit.md) with redistributed code. Paths in the upstream credits refer to that revision.

Run `bash tools/studies/rebuild.sh` with Python 3, Node, npm, curl and Rust. This fetches pinned sources, adapts standalone inputs, translates through Naga with a glslang/SPIR-V fallback, and extracts self-contained helpers. The binary contains individually zlib-compressed WGSL records addressed by catalog byte offset and length. The CLI inflates only requested shaders. Run `cargo test --release -p scenewright --lib studies::` and `cargo build --release -p sw` after changes.

The importer uses procedural fallbacks for optional textures, including interface receivers and atlas inputs. The jump-flood showcase evaluates nearby seed sites directly in one pass. GLSL translation, derivatives and GPU precision can affect visual results. Kernel validation covers all studies. Visual comparisons are sampled.
