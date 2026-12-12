# Refracted sunlight and sampled wavelengths

The [optics study](examples/scenes/optics.ops.ts) places three solid lenses on brass seats. A procedural environment produces window reflections. The separate sun bends through each lens and deposits energy on a textured slab. All dimensions, materials and lighting live in the operation file.

```sh
sw new optics.scene.json
sw do optics.scene.json -f examples/scenes/optics.ops.ts
sw view optics.scene.json --looks front,right,top,persp --clay --size 960x540 -o looks.png
sw check optics.scene.json --pathtrace
sw view optics.scene.json --pathtrace --size 960x540 --samples 16 -o optics.png
```

## Choosing a light estimator

The path tracer walks the surfaces between a shading point and each sampled light. Each glass interface attenuates by Fresnel reflectance, coating tint and transmission. Each interior segment applies Beer–Lambert absorption with its length in meters. The walk consults the actual surface hook, including time and textures. The same code handles hardware and software rays, direct sunlight, directional environments, sampled emitters and light reaching a scattering event.

For a clear, closed body use a white surface and `channels.absorption` for a thickness-dependent tint. A colored surface also tints each crossing. A nonzero `translucency` on an opaque thin sheet attenuates once per intersection. Keep surfaces consistently oriented. The stack allows eight nested media. The direct visibility walk stops after 48 intersections and conservatively blocks further light. Overlapping solids with inconsistent nesting can produce incorrect indices.

Direct connections use a straight visibility segment. Refraction supplies the approximate angle for subsequent boundary reflectance. Concentrating light into the spot under a lens requires a second estimator. Enable it on a scene or supply the same `caustics` object to a traced stage.

```json
{"op":"render","engine":"pathtrace","caustics":{"radius":0.003,"photons":262144}}
```

- `radius` is the receiver grid pitch in meters. The range is 0.00001–10000. Start around two or three pixels in world space at the receiving surface.
- `photons` is the total sun beam budget per frame. The default is 262144 and the range is 1024–2097152. With many glass meshes each receives fewer samples. The budget must be at least the number of potential casters.
- Set `"caustics":null` in a render operation to clear it. Without any glass casters the renderer skips the photon buffers. Camera `--samples` changes camera paths alone. Increase the photon budget or radius if the light pool looks stippled. Halving the radius typically needs four times as many photons for the same density of samples.

The renderer stratifies each caster's projected bounding disk and the sun's solid angle. Only the first sunlit caster owns a beam. Refracted paths use surface normals, rough microfacets, angle-dependent Fresnel transmission, nested indices, extinction, and total internal reflection. On reaching an opaque surface the beam deposits incident power, weighted by projected disk area, into a sparse world-space grid. The camera integrates that grid under the diffuse response at each visible receiver. This replaces the direct glass visibility estimate there and suppresses duplicate diffuse paths to the sun. The grid is rebuilt at frame time and remains fixed over that frame's shutter interval.

This estimator covers refracted **sunlight on diffuse surfaces**. It omits reflective caustics, glossy caustic reception, caustics from finite lamps or a panorama, and non-total internal reflection branches in the photon pass. The photon pass stops at 24 interfaces. A tilted receiving surface uses a dominant-axis projection and bilinear splats. Highly curved receivers, very thin layers, grazing angles or a coarse grid can show seams or leakage. A fixed hash table uses 8 MiB, or 16 MiB above 524288 photons. Very sparse grids can exhaust the eight probes available to a cell, losing flux. The cache uses fixed-point stochastic rounding and a safety limit on individual deposits. Validate energy at the scale of the shot before relying on a very narrow focus.

## Wavelength response

A positive `channels.abbe` enables dispersion on a transmitting object. `ior` is the d-line index at 587.56 nm. A two-term Cauchy curve matches the specified F–C interval. Each path samples one wavelength from each of three overlapping triangular distributions, below in nanometers.

| Sensor channel | Minimum | Peak | Maximum |
|---|---:|---:|---:|
| Red | 540 | 610 | 695 |
| Green | 470 | 550 | 605 |
| Blue | 395 | 460 | 525 |

Camera samples stratify the distribution. A path encountering dispersive glass replays the same decisions for each channel, changing the refractive indices along the way. Other rays need only one walk. The photon pass samples the same distributions when a dispersive surface exists. `channels.filmNm` uses sampled interference phases on dielectric coats. Thin films on smooth surfaces can require additional camera samples.

### Tabulated optical measurements

[The filter study](examples/scenes/spectral.ops.ts) uses illustrative curves for
three dyes, clear glass, a sun and a sensor. Replace those arrays with your own
measurements. All samples use increasing wavelength in nanometers and a linear
value. Tables can have different nonuniform spacing. A table can hold 2–512
pairs from 250 to 2500 nm. Duplicate wavelengths at f32 precision are rejected.

```json
[
  {"op":"material","name":"filter","base":"glass","color":"#ffffff","roughness":0.01,
   "channels":{
     "ior":{"spectrum":[[400,1.563],[515,1.542],[650,1.533],[720,1.530]]},
     "absorption":{"spectrum":[[400,3.1],[510,8.4],[575,16.9],[630,80.1],[720,121.4]]}}},
  {"op":"world","sun":{"color":"#ffffff","intensity":1,
    "spectrum":[[380,0.55],[460,1.04],[540,1],[680,0.92],[740,0.85]]}},
  {"op":"render","engine":"pathtrace","sensorResponse":{
    "red":[[480,0],[540,0.13],[620,1],[725,0]],
    "green":[[420,0],[510,0.75],[540,1],[640,0]],
    "blue":[[370,0],[460,1],[520,0]]}}
]
```

| Input | Linear ordinate |
|---|---|
| `channels.color.spectrum` | Reflectance or surface tint from 0 to 1 |
| `channels.emissive.spectrum` | Emission in the same linear units as `emissive` |
| `channels.absorption.spectrum` | Beer–Lambert absorption coefficient in inverse meters |
| `channels.ior.spectrum`, `coatIor` or `filmIor` | Real refractive index, 1–16 |
| `channels.conductorEta.spectrum`, `conductorK` | Real and imaginary parts of the conductor index, 0–1000 |
| `world.sun.spectrum` | Power relative to the configured sun color and intensity |
| `render.sensorResponse` | Relative sensitivity of each channel as `red`, `green` and `blue` |

Use either a tabulated refractive index or `channels.abbe`. A spectral channel
replaces that channel's field expression. A measured transmission fraction
`T` through thickness `d` in meters corresponds to `-ln(T) / d` for the interior
absorption coefficient after removing surface reflection losses.

Material and sun tables interpolate linearly and hold their endpoint values
outside the tabulated interval. Add zero-power endpoints for a narrow emitter.
Each sensor response is zero outside its interval. The tracer normalizes its
integral to one and inverts the piecewise quadratic cumulative distribution.
This preserves equal-energy white independent of the three absolute gains.
A material's spectrum, the sunlight and all other spectral terms on the same
walk share wavelengths. The estimator averages their product. With a scalar
index that changes ray direction, the tracer repeats the walk per channel.

A custom WGSL `surface` can use `sw_wavelengths()` for the current `vec3f` packet
in nm and `sw_wavelength()` for a scalar that needs separate walks. Raster
previews read fixed wavelengths of 610, 550 and 460 nm, and 587.56 nm for a
scalar. Spectral sunlight and sensor response apply to the path tracer.
Set `sensorResponse` to `null` to restore the default curves.

Ordinary RGB fields, image maps, environment panoramas and volume fog retain
their three-channel interpretation. The indirect light cache and receiver
photon map average into RGB before the receiving path, so the correlation between
a narrow spectral light pool and a selective receiver is lost. Prefer uncached
camera paths and test with caustics disabled when comparing absorption numerically.
Sensor output feeds the existing RGB display transform. Sensor color calibration,
absolute radiometry, polarization and fluorescence are outside this model.
Narrow lines can need many camera samples even with the correct response.


## Subsurface transport in closed solids

[The subsurface study](examples/scenes/subsurface.ops.ts) lights three shapes from
behind. The two spheres use RGB coefficients and a position-dependent absorption
field. The hollow lathed shape uses synthetic wavelength tables and has a thinner
rim. All three shapes have closed walls. Use the path tracer to see light travel
through them.

```ts
import { add, type SubsurfaceChannels } from "scenewright/scene";
const channels: SubsurfaceChannels = {
  scattering: [330, 460, 690],
  absorption: [7.5, 37, 128],
  scatterAnisotropy: 0.48,
};
export default [
  add("sample", {
    position: [0,0.024,0], shape: { kind: "sphere", radius: 0.024 },
    material: { ior: 1.39, roughness: 0.265, channels },
  }),
  { op: "render", engine: "pathtrace", samples: 96, bounces: 8 },
];
```

- `channels.scattering` is the scattering coefficient σs in inverse meters.
  Supply a linear RGB vector, a vector field or a `{spectrum:[[nm,value],…]}`
  table. Use the full coefficient before reducing it for directional persistence.
  Adding this channel activates the walk. With zero scattering, only direct
  transmission, absorption and interface reflection remain.
- `channels.absorption` is σa in inverse meters, default zero. The distance to
  an interaction averages `1 / (σs + σa)` in each channel. A measured coefficient
  per millimeter must be multiplied by 1,000. Scattering is limited to one million
  and absorption to one billion per meter. Negative coefficients are invalid.
- `channels.scatterAnisotropy` is the Henyey–Greenstein mean cosine in
  −0.999…0.999. Zero gives isotropic scattering. Positive values preserve more
  of the incident direction. This is independent of surface highlight anisotropy.
  Literal values are checked at authoring time. Dynamic fields are clamped on hit.
- Use one closed dielectric without a metal layer, transmission, translucency,
  additional coat, material mix or scalar `scatter`. The scalar option remains a
  separate approximation that derives scattering color from the material color.
  With physical coefficients the bulk tint comes from absorption and scattering.
  `color` remains useful for raster previews. Custom WGSL surfaces can set
  `s.scattering`, `s.absorption` and `s.scatterAnisotropy` directly. Use
  `s.coefficientWalk = true` to keep the walk active where a custom shader
  sets all three scattering coefficients to zero.

Each walk samples a mixture of exponential free flights weighted by the surviving
channel energies. At a collision the estimator divides σs times transmittance by
the mixture density. At an interface it divides transmittance by the mixture
survival probability. This handles clear channels in a colored medium and
accounts for absorption on the last segment. The walk uses Snell refraction,
Fresnel reflection including total internal reflection, and phase sampling
between interfaces. Direct shadows follow only the unscattered beam.

The coefficients and phase are sampled **at entry** and remain homogeneous for
that walk. A ray that exits without scattering preserves its refracted direction.
After scattering the exit location comes from the walk, with a diffuse angular
approximation for lighting at that point. This can soften detail in thin,
strongly forward-scattering media. The model assumes a consistently wound,
isolated shell and an exterior camera. Intersecting geometry inside the solid
can terminate the path. The solver uses Russian roulette after four interactions
and discards any energy remaining after 128. Deep, weakly absorbing solids can
therefore look too dark. Keep mean free paths comfortably larger than the ray
offset, at least 4 micrometers near the origin. Layered tissues, spatial changes
within a flight, volume emission and internal direct-light sampling are outside
this model.


## Volumes and noise

A scattering event samples emissive geometry and bright regions of an environment map in addition to the sun. Multiple importance sampling balances the directional and phase estimates. The uniform medium uses analytic extinction on shadow segments. A varying medium uses 12–96 jittered strata based on optical thickness. If a camera path exhausts 128 null-collision trials in a sparse medium, the renderer inverts the remaining optical depth in 128 strata. Fine density spikes can evade the bounded estimates. Anisotropy is limited to ±0.999 for numerical stability.

The denoiser tests object identity, color differences and coverage independently in addition to depth and normal agreement. This preserves adjacent materials and color boundaries of similar brightness. More camera samples remain important for subpixel highlights and specular motion. Set `denoiseStrength`, `adaptiveThreshold` and `indirectClamp` to 0 for unfiltered reference integrations.

[Renderer tests](crates/scenewright/tests/lightpath.rs) compare a parallel slab against the product of two normal-incidence transmission factors and exponential absorption. A second slab test numerically integrates a tabulated illuminant, varying refractive index and wavelength-dependent absorption against three asymmetric sensors. The white-furnace test checks that two channels with different scattering rates retain uniform illumination while a third, purely absorbing channel follows Beer–Lambert attenuation. Other tests compile regular and temporal kernels, validate scene settings and exercise the examples.
