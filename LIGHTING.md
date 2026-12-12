# Radiance, surfaces and participating media

Run the [three-surface study](examples/scenes/radiance.ops.json) from the checkout.

```sh
sw new radiance.scene.json
sw do radiance.scene.json -f examples/scenes/radiance.ops.json
sw view radiance.scene.json --size 960x540 -o preview.png
sw view radiance.scene.json --pathtrace --size 960x540 -o traced.png
```

All three spheres share a substrate. From left to right they have no extra layer, an intact dielectric layer and patchy coverage. A directional field illuminates them. The ring emits light along part of its circumference. No external files are needed.

## Incoming light

Give `world.environment` one source.

| Source | Meaning |
|---|---|
| `"field": {"field":"reflections"}` | A vector expression or named field reference. Here `position` is a unit direction pointing out of the scene. Return linear RGB radiance. |
| `"shader": "fn radiance(d: vec3f, t: f32) -> vec3f { return vec3f(max(d.y, 0.0)); }"` | A directional function in WGSL. The second argument is time in seconds. |
| `"image": "light.hdr"` | A scene-relative equirectangular panorama. Radiance RGBE (.hdr) decodes to half-float linear RGB, preserving values above display white. PNG, JPEG and WebP decode from sRGB. OpenEXR is unsupported. |

The middle of the panorama faces +Z. The top points up. `rotation` turns the light around Y in degrees, positive towards +X. `intensity` and `ambient.intensity` multiply the entire map. The environment replaces preset lighting. An explicit `sun` is additive. Avoid adding one if a bright directional source already exists in the panorama.

Fields and shaders are sampled once per frame into a 2:1 panorama. `width` defaults to 1024, in multiples of 64 from 64 through 8192. A file retains its original dimensions unless resampling or rotating it. The real-time renderer uses blurred irradiance and environment reflections. The path tracer additionally samples incoming directions using a luminance and solid-angle distribution, combined with the surface sampler through multiple importance sampling. The distribution grid is 64 × 32 at native scale. A light smaller than a map texel may disappear. Very small bright areas can still appear noisy.

`backdrop` defaults to true for a standalone scene and false for transparent film layers. Set it false to keep the illumination and use the scene background instead. To change sources through multiple world operations, remove the old source with `null` in the same operation.

## Material layers and emitters

```json
{"op":"material","name":"coated","color":"#96543e","metallic":0.9,"roughness":0.45,
 "coat":{"ior":1.5,"roughness":0.12,"weight":0.85},
 "channels":{"coatRoughness":{"mul":[0.31,{"noise":{"mul":["position",23]}}]}}}
```

`coat` adds a second GGX reflection lobe. Its defaults are 1 for weight, 1.5 for refractive index and 0.1 for roughness. `channels.coat`, `channels.coatIor` and `channels.coatRoughness` override those values locally. WGSL hooks can write the same members of `Surface`. The first-order approximation attenuates the opaque substrate at both crossings. The path tracer supports [thin-film interference](TRANSPORT.md#coatings-and-dispersive-solids) on this coat. It omits multiple internal reflections between the coat and substrate and ray offsets within the layer. It supports one additional layer over an opaque base without subsurface scattering. The preview approximates this lobe.

Geometry with positive `emissive` or a vector `channels.emissive` field enters the direct-light sampler automatically. Set `sampleEmission: true` on a material when only a custom WGSL function emits. Set it false to exclude a weak emitter from direct sampling while retaining its visible radiance. Densely instancing emissive objects is expensive because the current sampler walks the list of emitters.

## Spatially varying medium

```json
{"op":"world","volume":{"scattering":0.03,"absorption":0.01,"anisotropy":0.25,
 "center":[0,1,0],"radius":8,"field":{"noise":{"mul":["position",2]}}}}
```

The path tracer treats the coefficients as inverse metres. The sum gives extinction. The fraction due to scattering gives single-scattering albedo, 0.75 here. Both coefficients are scalar and nonnegative. Their sum must be positive. The default phase is isotropic. The Henyey–Greenstein anisotropy parameter must be strictly between −1 and 1.

The medium occupies a sphere around `center`, by default the scene center with three times its radius. Within it, an optional scalar `field` multiplies both coefficients by a local density in [0,1]. Here `position` uses world metres. Alternatively supply a WGSL `shader` string defining `fn fog_density(p: vec3f, t: f32) -> f32`. Legacy `world.fog` accepts those same fields. A scene currently has one participating medium. Choose either `volume` or `fog` and use `null` to remove the other. Scattering events sample the sun, emissive objects and directional environment. Heterogeneous volumes use up to 128 null-collision attempts followed by bounded numerical integration. Shadow visibility uses 12–96 stratified density evaluations. See [light paths](LIGHTPATH.md) for sampling limits.

## Shared material graphs

```json
[
  {"op":"material","name":"first","color":"#585969","metallic":0.9,"roughness":0.28},
  {"op":"material","name":"second","color":"#eda33b","roughness":0.51,"channels":{"roughness":{"noise":"position"}}},
  {"op":"material","name":"third","mix":{"a":"first","b":"second","weight":{"noise":{"mul":["position",12]}}}},
  {"op":"material","name":"result","mix":{"a":"third","b":"first","weight":0.22},"coat":{"weight":1,"ior":1.5,"roughness":0.16}}
]
```

Use `"material":"result"` on an object. The two inputs to a mix name other scene materials. Later edits to either source propagate on the next evaluation. Shared inputs evaluate once per shading point in a graph. The compiler rejects cycles, unknown names, and non-scalar masks. It limits graphs to 32 levels, 128 referenced inputs, and 256 KiB of generated shading code per material.

The scalar weight selects A at 0 and B at 1. The compiler clamps the weight and interpolates the parameters in linear space, then normalizes the blended normal. Static values and an optional `coat` on the mix override the blended parameters, followed by field `channels`. A coat on the result replaces the blended coat. Use the `time` input in field expressions to animate a mask.

The default is parameter interpolation before evaluating a single surface. At intermediate weights, two roughness values produce one lobe of intermediate roughness. For distinct highlights use [stochastic lobe selection](TRANSPORT.md) with `mode: "lobes"` in the mix. Each input can use constants, field channels, an opaque preset, a coat or another mix. Images, custom shader strings, transmission, translucent sheets, volumetric scattering and keyframed input parameters require separate materials outside the mix.
