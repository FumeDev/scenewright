# Pixel footprints and optical materials

[The transport example](examples/scenes/transport.ops.json) puts two brushed conductors with opposing grain directions beside a solid absorbing sphere. A moving bead casts a shadow on a finely patterned slab. The scene uses no external assets.

```sh
sw new sample.scene.json
sw do sample.scene.json -f examples/scenes/transport.ops.json
sw check sample.scene.json
sw view sample.scene.json --size 960x540 -o sample.png
```

## Surface detail

The renderer builds a linear-light mip pyramid for each material image. UV and box projection automatically select two adjacent levels and integrate along the longer axis of the projected pixel with up to eight taps. Tiles stay separate down to one texel each. Each source keeps its aspect ratio and native dimensions by default. Set the physical scale with `imageSize` independently of resolution.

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

These names work as fields in `material.channels` or assignments on `Surface` in WGSL. The tracer samples and evaluates the same anisotropic GGX distribution. The raster view approximates its highlight. Absorption and nested relative refractive indices apply to path tracing. The stack supports eight nested, consistently wound, closed volumes with an exterior camera. Overlapping non-nested solids remain unsupported. Shadow rays use segment lengths, absorption and interface angles. See [light paths](LIGHTPATH.md) for refracted sunlight and wavelength sampling. For homogeneous subsurface scattering, set [scattering, absorption and scatterAnisotropy](LIGHTPATH.md#subsurface-transport-in-closed-solids) in the material channels. Fast animation tracks sun visibility in the history buffer and rejects samples across moving direct shadows. Area lights and secondary bounces still rely on neighborhood clamping.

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

All paths are relative to the scene. The files may be PNG, JPEG or WebP. Prefer lossless files for masks. `imageSize` is the area of one repeat in meters with the default `imageMap:"box"`, or UV fractions with `imageMap:"uv"`. Single images and sets share a byte budget. The same file used as color and data needs two filtered copies. Move an old `image` value into `textures.baseColor` to add more channels. A set cannot be used inside a material mix. Material fields run after map evaluation. In a custom shader call `material_surface(pt,base)` to get the mapped surface or `material_image(pt)` for the base picture alone.

## Resident texture pages

Run `sw textures scene.scene.json` to inspect each source and resident resolution, mip count, page count and total physical bytes. The command reads image headers without drawing a frame. Pass `--limit 8192` to plan for web export or `--budget-mib 256` to preview another allocation. These flags leave the scene unchanged.

Each map uses a virtual address space with 126 × 126 texel interiors, one-texel borders, a small mip tail packed with other images, and an address table. Adjacent pages sample the same texels across their common edge. The renderer builds all selected levels before the first frame. They stay resident for the shot. There is no camera-driven disk streaming or feedback eviction.

- Set `render.textureBudgetMiB` from 1 through 2048. The default is 1024 MiB per sheet. Source maps are pinned by default. An over-budget set reports an error.
- Set `textures.maxSize` to select the first mip whose longest edge fits a known cap. For example, use `{"baseColor":"wall.png","maxSize":2048}`.
- Give a set `textures.priority` from 0.0625 through 16 to let it shrink when the sheet would overflow. The planner finds a common resolution ceiling, multiplies it by each set's priority, then chooses whole mip levels. A priority of 2 targets twice the longest edge of a priority of 1. Omit the property on maps whose detail must survive.
- A sheet supports up to 32,768 input records before memory constraints. Per image, decoding is limited to 134,217,728 pixels and 65,535 per edge. The physical sheet must fit the device limit, up to 16,384 per edge on native and 8192 for web export. A plan's byte count excludes source decoding, upload buffers, geometry and other render targets. Decoding one 8192 × 8192 image can temporarily require over 1 GiB of host memory even at a lower resident resolution.

Use `"imageMap":"uv"` with a pattern such as `"textures":{"baseColor":"stone.<UDIM>.png","normal":"normal.<UDIM>.png"}`. Each file name substitutes one number from 1001 through 1999. For a UV cell with integer origin (u,v) that number is 1001 + u + 10v, with u between 0 and 9 and v increasing upward. Sparse sets and different dimensions per tile work. Lookups clamp at each tile's edge. Leave padding for filtering. An absent tile returns a magenta diagnostic sample in shading or an error when needed for physical height.

The [generator](examples/scenes/make-udim.mjs) makes 40 tiles. Pass an optional second argument `8192` for a larger first tile. Use a fresh directory and Node 22 or newer.

```sh
node examples/scenes/make-udim.mjs /tmp/inlay
sw new /tmp/inlay/tiles.scene.json
sw do /tmp/inlay/tiles.scene.json -f examples/scenes/udim.ops.json
sw textures /tmp/inlay/tiles.scene.json
sw view /tmp/inlay/tiles.scene.json --looks front,right,top,persp --clay --size 960x540 -o /tmp/inlay/looks.png
sw check /tmp/inlay/tiles.scene.json --pathtrace
sw view /tmp/inlay/tiles.scene.json --size 960x540 --pathtrace --samples 12 -o /tmp/inlay/tiles.png
```

## Physical displacement

Use the [relief study](examples/scenes/relief.ops.ts) for a procedural example. To use a measured surface, apply a material such as

```json
{"op":"material","name":"cast","imageMap":"uv",
 "textures":{"baseColor":"color.png","height":{"file":"depth.png","channel":"g"}},
 "displacement":{"scale":0.008,"midlevel":0.5,"pixelSize":3,"levels":7,"maxTriangles":500000}}
```

The surface moves by `scale × (value − midlevel)` meters along its normal. Supply a local scalar `displacement.field` to replace the height lookup. Otherwise the compiler reads the original height source, limited to 67,108,864 pixels per surface. Physical height disables the default shading bump on that map. Specify a positive `imageBump` to layer a normal perturbation as well.

The compiler splits long edges until the projected length reaches `pixelSize` (default 4), up to `levels` passes (default 6, maximum 12). Shared edges split together and coincident positions share averaged displacement. The default triangle budget is 524,288, with a hard ceiling of one million. Moving shots and instancing use fixed detail to keep topology stable. Large displacements can cause folds. Keep UV islands consistent at shared positions.

The generated triangles affect silhouettes, shadows and reflections in the rendered scene. Placement, collision proxies and geometric verification measure the base geometry. Use a reference image for checking changed outlines. Skinning, cloth and animated vertex deformations on the same surface are unsupported.

## Coatings and dispersive solids

The [glasshouse example](examples/scenes/glasshouse.ops.ts) builds hollow glass, two liquids, ribbed caps, a field-driven wood surface and a directional lighting function. All physical parameters are authored on the scene's materials.

- Set `channels.abbe` to a positive Abbe number on a transmissive surface. The scene's `ior` gives the d-line index. The native path tracer fits a two-term Cauchy curve. For each dispersive camera sample it evaluates three walks with wavelengths drawn from overlapping continuous distributions and shares their random decisions. Thin-film interference uses the same sampled wavelengths. For measured spectral indices, extinction, illumination or sensor sensitivity, see [tabulated optical measurements](LIGHTPATH.md#tabulated-optical-measurements). Straight shadow connections remain approximate.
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
