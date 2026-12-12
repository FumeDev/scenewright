# Pixel footprints and optical materials

[The transport example](examples/scenes/transport.ops.json) puts two brushed conductors with opposing grain directions beside a solid absorbing sphere. A moving bead casts a shadow on a finely patterned slab. The scene uses no external assets.

```sh
sw new sample.scene.json
sw do sample.scene.json -f examples/scenes/transport.ops.json
sw check sample.scene.json
sw view sample.scene.json --size 960x540 -o sample.png
```

## Surface detail

The renderer builds a linear-light mip pyramid for each material image. UV and box projection automatically select two adjacent levels and integrate along the longer axis of the projected pixel with up to eight taps. Tiles stay separate down to one texel each. The existing image sheet budget is 1024 square texels per source through 16 pictures and 512 through 36. A wider source still needs an appropriate `imageSize` aspect ratio. The extra intermediate images require additional memory.

Material fields propagate the footprint through their coordinate expressions. The `noise` and `fbm` operators fade subpixel frequencies toward the expected mean. `sin` and `cos` integrate a locally linear phase over a pixel. This works inside height, layer weights and nested warps. Geometry, environment, density and time-only evaluation retain their original sampling. Hard thresholds after filtering can reintroduce aliasing.

Custom WGSL receives `pt.worldDx`, `pt.worldDy`, `pt.localDx`, `pt.localDy` (vec3f), `pt.uvDx`, `pt.uvDy` (vec2f) and `pt.footprint` (approximate major width in world meters). Rasterization supplies screen derivatives. The path tracer projects a ray cone onto the geometric surface and solves for UV derivatives from triangle edges. Its two axes span a pixel and can rotate. Glossy and diffuse bounces broaden the cone approximately.

```wgsl
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let scale = vec3f(8.0, 1200.0, 50.0);
    let width = sw_filter_width(scale * pt.localDx, scale * pt.localDy);
    let grain = filtered_fbm3(pt.local * scale, width, 6);
    s.roughness = filtered_roughness(0.2 + grain * 0.25, 0.0005);
    return s;
}
```

Use `filtered_noise2/3(q,width)` or `filtered_fbm2/3(q,width,octaves)` with width in the same units as q. `filtered_roughness(roughness,slope_variance)` adds a user-supplied normal slope variance to the roughness model. `material_image(pt)` and `material_surface(pt,base)` use the footprint. To sample shifted coordinates, call `material_image_grad(pt,local,local_normal,uv)`. The older `material_image_at(local,local_normal,uv)` has no footprint and uses the base level.

## Material channels

| Channel | Value and effect |
| --- | --- |
| `anisotropy` | Scalar between −0.99 and 0.99. Zero is isotropic. A sign change exchanges the two roughness axes. |
| `tangent` | World-space direction of the first axis, projected into the tangent plane. Defaults to the mesh U direction with a stable fallback for degenerate UVs. |
| `conductorEta`, `conductorK` | RGB vectors of real index and extinction coefficient, relative to the incident medium. Positive eta activates unpolarized complex Fresnel on the metallic fraction. Both zero preserve the color-based approximation. |
| `absorption` | Nonnegative RGB extinction per meter in a closed dielectric. One meter transmits exp(−absorption). Use white surface color to isolate the thickness effect. |

These names work as fields in `material.channels` or assignments on `Surface` in WGSL. The tracer samples and evaluates the same anisotropic GGX distribution. The raster view approximates its highlight. Absorption and nested relative refractive indices apply to path tracing. The stack supports four nested, consistently wound, closed volumes with an exterior camera. Overlapping non-nested solids, shadow caustics and spectral dispersion are outside this model. Direct shadow rays retain the cheaper per-object tint. Fast animation tracks sun visibility in the history buffer and rejects samples across moving direct shadows. Area lights and secondary bounces still rely on neighborhood clamping.

The CPU tests in `crates/scenewright/tests/transport.rs` replay the scene, validate channel shapes and compile the generated shader graphs for raster, software tracing and hardware ray queries, including temporal history and both image projections.

## Registered texture sets

A material can use a set of maps with shared UV or box coordinates. The [texture demo](examples/scenes/textures.ops.json) shows both. Its [fixture generator](examples/scenes/make-textures.mjs) synthesizes registered PNGs with Node 22's built-in libraries. Run it with an empty output folder. It leaves existing files intact.

```sh
node examples/scenes/make-textures.mjs /tmp/sw-textures
sw new /tmp/sw-textures/tiles.scene.json
sw do /tmp/sw-textures/tiles.scene.json -f examples/scenes/textures.ops.json
sw check /tmp/sw-textures/tiles.scene.json
sw view /tmp/sw-textures/tiles.scene.json --size 960x540 -o /tmp/sw-textures/tiles.png
```

```json
{
  "op": "material",
  "name": "surface",
  "color": "#fff3df",
  "imageMap": "uv",
  "imageSize": [0.25, 0.5],
  "imageBump": 0.00025,
  "textures": {
    "baseColor": "surface.png",
    "orm": "orm.png",
    "height": {"file":"orm.png", "channel":"a"},
    "normal": "normal.png",
    "normalY": "up",
    "normalScale": 0.8,
    "occlusionStrength": 0.6
  }
}
```

| Map | Interpretation |
| --- | --- |
| `baseColor` | sRGB color, multiplied by the material's linearized `color` tint. Tint defaults to white. |
| `emissive` | sRGB color times linear `emissive` intensity, which defaults to [1,1,1] when mapped. |
| `roughness`, `metallic` | Raw linear scalar times the matching material value. The multiplier defaults to 1. |
| `occlusion` | Raw scalar, 1 for fully exposed. Controls diffuse indirect lighting and ambient environment response. Keep `occlusionStrength` low when geometry already resolves the cavities. |
| `orm` | Raw RGB for occlusion, roughness and metallic, respectively. Mutually exclusive with those separate maps. |
| `normal` | Raw tangent-space RGB encoded from −1…1 to 0…1. Green defaults to positive Y. Set `normalY:"down"` to flip it. `normalScale` defaults to 1. UV mode follows mirrored tangent frames. Box mode blends projected slopes. Unresolved normal variation broadens highlights. |
| `height` | Raw scalar. Central differences over one projected pixel change the shading normal. `imageBump` is the height range in meters, default 0.001. It leaves the silhouette unchanged. |

For any scalar slot, a filename reads red. Use `{"file":"masks.png","channel":"g"}` for a chosen r, g, b or a component. Independent masks in a single file share a tile and a filtered lookup. A PNG can store data in RGB even when its alpha is zero. Data maps bypass sRGB conversion and premultiplication before any resampling. The native uploader uses linear half floats, preserving more precision from 16-bit PNGs. Film scripts can request this behavior with `picture(path,{data:true})`.

All paths are relative to the scene. The files may be PNG, JPEG or WebP. Prefer lossless files for masks. `imageSize` is the area of one repeat in meters with the default `imageMap:"box"`, or UV fractions with `imageMap:"uv"`. The set shares the 36-tile budget with single images. The same source used as both color and data requires two tiles. Move an old `image` value into `textures.baseColor` to add more channels. A set cannot be used inside a material mix. Material fields run after map evaluation. In a custom shader call `material_surface(pt,base)` to get the mapped surface or `material_image(pt)` for the base picture alone.

## Coatings and dispersive solids

The [glasshouse example](examples/scenes/glasshouse.ops.ts) builds hollow glass, two liquids, ribbed caps, a field-driven wood surface and a directional lighting function. All physical parameters are authored on the scene's materials.

- Set `channels.abbe` to a positive Abbe number on a transmissive surface. The scene's `ior` gives the d-line index. The native path tracer fits a two-term Cauchy curve and reruns a ray that hits dispersive material at 610, 550 and 460 nm with shared random decisions. The three walks supply the red, green and blue values. This approximates wavelength-dependent refraction with three bands. RGB sources, sensor response and shadow transmission remain approximations.
- Set `channels.filmNm` on a coated opaque surface to express a thin-film thickness in nanometers. `channels.filmIor` defaults to 1.38. An Airy reflectance calculation averages the two polarizations for air, a transparent film and the coat. The model excludes absorption inside the film, multiple base-to-coat bounces and thin-film interference on transmission. Use smooth thickness fields because fast spatial changes in interference can alias.
- A material `mix` accepts `mode:"parameters"` (default) or `mode:"lobes"`. The latter selects one entire opaque input per path event using the mask probability. Direct lighting and continuation share the selected lobe. With enough samples this retains the distinct highlight widths. It costs variance, especially near 50% weights. Raster and diagnostic buffers use parameter interpolation.

```json
{"op":"material","name":"finish","base":"metal","color":"#393e48",
 "coat":{"weight":0.8,"roughness":0.14,"ior":1.52},
 "channels":{"filmNm":335,"filmIor":1.74}}
```

## Sampling and scene-linear output

`render.indirectClamp` limits bright secondary path contributions. Positive values reduce noise at a cost in energy. `render.denoiseStrength` accepts 0–4. `render.adaptiveThreshold` accepts 0–1 and measures noise relative to brightness. Each control turns off at zero. Defaults follow the renderer. For a reference integration use the final tracer, switch all three controls off and increase samples.

```sh
sw new glass.scene.json
sw do glass.scene.json -f examples/scenes/glasshouse.ops.ts
sw check glass.scene.json
sw view glass.scene.json --pathtrace --size 960x540 --samples 16 -o preview.png
sw view glass.scene.json --size 1920x1080 -o layers.exr
```

For a scene, `sw view -o layers.exr` selects the native tracer and writes a single uncompressed scanline OpenEXR with 19 float channels. Color is premultiplied scene-linear RGB with sRGB primaries, before display exposure, tone mapping, a flat background color and lens post-processing. Optical depth of field, motion sampling and the configured denoiser affect the beauty pass. The GPU source textures are half-float. Writing 32-bit floats preserves those values without adding precision.

| Channels | Meaning |
| --- | --- |
| R G B A | Scene-linear radiance and coverage |
| N.X N.Y N.Z | World shading normal at the primary pinhole hit |
| Z | Distance along the primary ray in meters, capped at 65504, zero on miss |
| albedo.R G B | Linear first-hit surface color before illumination |
| material.roughness, material.metallic, material.transmission, material.ior | Evaluated first-hit material properties |
| motion.X Y valid | Screen motion in pixels since the previous frame, with a valid-surface flag. Cuts reset displacement. Only rigid transforms and the camera contribute to this vector. |
| objectID | Numeric renderer object index, 0 on miss and 60000 for the implicit floor. Half-float cannot represent all integers above 2048. |

Auxiliary passes use a single pinhole sample at the nominal frame time. For transparent objects these describe the first interface. A film script or an explicitly selected texture node written by `sw frame -o file.exr` exports that texture's RGBA. That texture may already include its author's display transform.
