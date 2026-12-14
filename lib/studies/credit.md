# Credits

The animated editions in `sculpt/animated`, `materials/animated`, `volumes/animated` and `interfaces/animated` share the study IDs and attribution records of the corresponding `lib` files. The WebP previews are renders of the procedural shaders. Earlier reference images and benchmark results describe the revisions in which they were recorded.

The entries identify what each external contributor supplied: shader code, a published method, computed data, a photograph, a specimen or a drawing. A named natural subject identifies what was depicted. The linked commit records the repository contribution. [Project history](https://github.com/gokayfem/glsl-studies/commits/main/) · [Third-party notices](THIRD_PARTY_NOTICES.md)

The [MIT License](LICENSE) covers the project’s shader source, documentation, and project-rendered images, including gallery previews and review sheets. When redistributing a shader, include the project license and any [third-party notices](THIRD_PARTY_NOTICES.md) that apply to its code. Linked photographs, papers, and other external works retain their own terms.

[Sculpt](#sculpt-studies) · [Materials](#material-studies) · [Fur](#fur-studies) · [Fibres](#fibre-studies) · [Leaves](#leaf-studies) · [Terrain](#terrain-studies) · [Volumes](#volume-studies) · [Interfaces](#interface-studies) · [Mechanical parts](#mechanical-parts) · [Construction](#construction-joinery-and-masonry) · [Textiles](#textiles) · [Wear](#wear-deposits-and-ageing) · [Liquids](#liquid-behavior-and-water-surfaces) · [Snow and ice](#snow-and-ice-formations) · [Plants](#plant-structures) · [Animal surfaces](#animal-surface-structures) · [Minerals and crystals](#minerals-and-crystals) · [Paper, pigment, and print](#paper-pigment-and-print) · [Optical components](#optical-components) · [Local deformation](#local-deformation) · [Skin](#biological-skin-and-soft-tissue) · [Ceramics](#fired-ceramics-glazes-and-glass) · [Food](#food-and-culinary-microstructures) · [Granular](#granular-media-powders-and-soils) · [Thermal](#combustion-plasma-and-thermal-phenomena) · [Metals](#metallurgy-and-industrial-finishes) · [Foams](#foams-emulsions-and-porous-solids) · [Electronics](#electronics-microfabrication-and-displays) · [Fungi and marine](#fungi-mosses-marine-life-and-biofilms) · [Urban](#urban-paving-and-architectural-finishes) · [Consistent-palette VFX](#consistent-palette-game-vfx) · [Stylized VFX](#stylized-multi-color-game-vfx) · [Realistic VFX](#realistic-physically-based-vfx) · [Animated VFX](#choreographed-animated-game-vfx) · [Supporting GLSL files](#supporting-glsl-files)

## Code adapted from published snippets

| Function | File | Source |
|---|---|---|
| `hash11`, `hash12`, `hash13`, `hash22`, `hash32`, `hash33` | [material common layer](materials/lib/00_common.glsl) and [sculpt common layer](sculpt/lib/00_common.glsl) | David Hoskins, "Hash without Sine", [Shadertoy 4djSRW](https://www.shadertoy.com/view/4djSRW): same constants and structure |
| `voronoi2`, `voronoi3` (exact border distance) | [material common layer](materials/lib/00_common.glsl) and [sculpt common layer](sculpt/lib/00_common.glsl) | Inigo Quilez, ["Voronoi edges"](https://iquilezles.org/articles/voronoilines/) |
| `citrusVoronoi` | [`materials/lib/05_citrus.glsl`](materials/lib/05_citrus.glsl) | Inigo Quilez, [Voronoi edges](https://iquilezles.org/articles/voronoilines/) |
| `smin`, `smax` | [material common layer](materials/lib/00_common.glsl) and [sculpt common layer](sculpt/lib/00_common.glsl) | Inigo Quilez, ["Smooth minimum"](https://iquilezles.org/articles/smin/), quadratic form |
| `ropeCoil_smin`, `polish_smin`, `mudCrack_smin`, `mudCrack_smax`, `trimFacet_smax` | [`materials/lib/17_coiling.glsl`](materials/lib/17_coiling.glsl), [`sculpt/lib/02_polish.glsl`](sculpt/lib/02_polish.glsl), [`04_mudcrack.glsl`](sculpt/lib/04_mudcrack.glsl), [`14_trimfacet.glsl`](sculpt/lib/14_trimfacet.glsl) | Inigo Quilez, [Smooth minimum](https://iquilezles.org/articles/smin/) |
| `sdBox`, `sdCylinder` | [material common layer](materials/lib/00_common.glsl) and [sculpt common layer](sculpt/lib/00_common.glsl) | Inigo Quilez, ["Distance functions"](https://iquilezles.org/articles/distfunctions/) |
| `waxRunoffRoundCone` (exact round cone) | [`materials/lib/14_wax.glsl`](materials/lib/14_wax.glsl) | Inigo Quilez, [round cone](https://iquilezles.org/articles/distfunctions/) |
| Ellipsoid distance bound | [kelp](materials/lib/12_kelp.glsl) and [fur studies](#fur-studies) 01–03 and 05–10 | Inigo Quilez, [ellipsoid bound](https://iquilezles.org/articles/ellipsoids/) and [MIT notice](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid) |

Per-file entries identify additional uses of Quilez’s quadratic blends, Hoskins’s hash family, Krzysztof Narkowicz’s five-coefficient filmic curve and Stephen Hill’s matrix-based display transform. [Sources and notices](THIRD_PARTY_NOTICES.md)

[The material and sculpt refresh](https://github.com/gokayfem/glsl-studies/commit/df8a1c6a63e86f4f7a6b215e9f787c6503d19104) and [the optimisation pass](https://github.com/gokayfem/glsl-studies/commit/b0dd0b474acf0d2da860b21696abb55196cf2259) followed the first publication. The optimisation pass changed how `voronoi2` and `voronoi3` search their cells (inner shell first, pruned outer shell). The construction they compute is still the one credited above. The [notices](THIRD_PARTY_NOTICES.md) document the upstream license for each family of adapted helpers.

### Distance formulas

Inigo Quilez documents the signed distance to a box and its use in rounded boxes, capped solids and extrusion. Entries below credit the matching inside/outside distance construction as a mathematical method. The corresponding code notices apply to the implementations identified in the notices file. [2D primitives](https://iquilezles.org/articles/distfunctions2d/) · [3D primitives and extrusion](https://iquilezles.org/articles/distfunctions/) · [Code notices](THIRD_PARTY_NOTICES.md)

## Methods shared by several studies

| Method | Credit | File |
|---|---|---|
| Value noise with analytic gradients (`noised`) | The project interpolates lattice rows and differentiates each axis. Earlier versions followed Inigo Quilez’s [value noise derivatives](https://iquilezles.org/articles/morenoise/). | [material common layer](materials/lib/00_common.glsl), [sculpt common layer](sculpt/lib/00_common.glsl), and [`terrain/lib/34_snow_ridge_patch_boundary.glsl`](terrain/lib/34_snow_ridge_patch_boundary.glsl) |
| Tapered disc sweep (`taperedDiscDistance`) | The project minimizes distance to a moving disc with linearly varying radius. Earlier versions used Inigo Quilez’s [uneven capsule](https://iquilezles.org/articles/distfunctions2d/). | [shared helper](materials/lib/00_common.glsl), [citrus](materials/lib/05_citrus.glsl), [kelp](materials/lib/12_kelp.glsl), [rosette](materials/lib/16_rosette.glsl) |
| CIE 1931 colour matching | Chris Wyman, Peter-Pike Sloan, and Peter Shirley published the [Gaussian fit in Equation 4 and Table 1](https://jcgt.org/published/0002/02/01/paper.pdf#page=4). Thin film integrates the fit across 16 wavelength bands to compute its own linear RGB weights. Opal evaluates the lobes directly with widths rounded to 0.1 nm. | [thin film](materials/lib/06_thinfilm.glsl), [opal](materials/lib/10_opal.glsl) |
| `bias`, `gain` | Christophe Schlick, "Fast Alternatives to Perlin's Bias and Gain Functions", Graphics Gems IV, 1994 | [material common layer](materials/lib/00_common.glsl) and [sculpt common layer](sculpt/lib/00_common.glsl) |
| Value noise and fractal sum (`vnoise`, `fbm`) | Interpolated lattice values and octave summation. Ken Perlin’s gradient noise is historical background | [material common layer](materials/lib/00_common.glsl) and [sculpt common layer](sculpt/lib/00_common.glsl) |
| Cellular patterns | Georgy Voronoi, 1908; Steven Worley, "A Cellular Texture Basis Function", 1996 | several |
| Fibres as camera-facing ribbons over a supporting surface, never thinner than a pixel, lit at the curve's own points | Yuri Artiukh (akella), [Cocoon](https://akella.github.io/codevember-2026/20/), codevember 2026 day 20 ([notes](https://akella.github.io/codevember-2026/20/notes.html), [source](https://github.com/akella/codevember-2026/tree/main/20-cocoon)). Technique and look reference; cited in the files; no code, data or trained weights taken | [material fibre layer](materials/lib/00_fibre.glsl) and [sculpt fibre layer](sculpt/lib/00_fibre.glsl), and the fibre parts of 01 feather, 02 brocade, 10 weave, 20 wrinkle |
| Single-fibre scattering lobes R, TT, TRT | Marschner, Jensen, Cammarano, Worley, Hanrahan, "Light Scattering from Human Hair Fibers", 2003 | [material fibre layer](materials/lib/00_fibre.glsl) and [sculpt fibre layer](sculpt/lib/00_fibre.glsl) |
| Pigment absorption from a target colour | Chiang, Bitterli, Tappan, Burley, "A Practical and Controllable Hair and Fur Model for Production Path Tracing", 2016 | [material fibre layer](materials/lib/00_fibre.glsl) and [sculpt fibre layer](sculpt/lib/00_fibre.glsl) |
| Curve interpolation | Edwin Catmull and Raphael Rom, 1974 | [material fibre layer](materials/lib/00_fibre.glsl) and [sculpt fibre layer](sculpt/lib/00_fibre.glsl), `materials/lib/08_ferrofluid.glsl` |
| Tetrahedral SDF gradient (`calcNormal`) | Inigo Quilez, ["Normals for an SDF"](https://iquilezles.org/articles/normalsSDF/) | Standalone studies listed per file below |
| Interleaved Gradient Noise (IGN) | Jorge Jimenez, ["Next Generation Post Processing in Call of Duty: Advanced Warfare"](http://www.iryoku.com/next-generation-post-processing-in-call-of-duty-advanced-warfare), SIGGRAPH 2014 | 11 standalone studies across the expansion collections ([notices](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)) |
| GGX microfacet specular (Trowbridge–Reitz / Smith) | T. S. Trowbridge and K. P. Reitz, 1975; Bruce Walter, Stephen R. Marschner, Hongsong Li and Kenneth E. Torrance, "Microfacet Models for Refraction through Rough Surfaces", EGSR 2007 | Standalone PBR studies across `deformation/`, `skin/`, `ceramics/`, `food/`, `granular/`, `thermal/`, `metals/`, `foams/`, `electronics/`, `fungi_marine/`, `urban/`, and `vfx_*` |
| Oren–Nayar rough diffuse reflectance | Michael Oren and Shree K. Nayar, "Generalization of Lambert's Reflectance Model", SIGGRAPH 1994 | Matte mineral, soil, concrete, ceramic, and ballistic-debris studies (listed per file below) |
| Schlick Fresnel approximation | Christophe Schlick, "An Inexpensive BRDF Model for Physically-based Rendering", Computer Graphics Forum, 1994 | Used across dielectric, metallic, liquid, and VFX studies |
| Planck blackbody radiation chromaticity | Max Planck, 1901 (piecewise/analytic blackbody temperature ramp) | `thermal/` and `vfx_*` combustion, plasma, and incandescent studies |
| Volumetric single-scattering and Beer–Lambert transmittance | Matt Pharr, Wenzel Jakob and Greg Humphreys, *Physically Based Rendering*; L. G. Henyey and J. L. Greenstein, 1941 | `volumes/`, `thermal/`, and `vfx_*` volumetric smoke, flame, plasma, and water-spray studies |
| VFX visual look-development moodboards (non-bundled) | ByteDance Seedream v4.5 (`fal-ai/bytedance/seedream/v4.5/text-to-image` via `fal.ai`), used strictly as external visual moodboards during authoring; no generated images, textures, or weights are distributed in this repository | `vfx_palette/`, `vfx_stylized/`, `vfx_realistic/`, `vfx_animated/` |

## Material studies

The shared layers supply the hash, distance functions and fibre routines. Each entry identifies the helpers used in that shader. [Common-layer credits](#code-adapted-from-published-snippets) · [Fibre methods](#methods-shared-by-several-studies)

#### Shader `materials-lib-01-feather`

- **Study** [01 feather](materials/lib/01_feather.glsl)
- **Method or model it implements** Kajiya and Kay, "Rendering Fur with Three Dimensional Textures", 1989 (sheen); fibre layer after Cocoon (shared layer)
- **Look reference** Cocoon and [Feather](https://akella.github.io/codevember-2026/12/real.html) by Yuri Artiukh; a jay covert
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-02-brocade`

- **Study** [02 brocade](materials/lib/02_brocade.glsl)
- **Method or model it implements** Schlick's Fresnel approximation, 1994 (gilt thread); fibre layer after Cocoon (shared layer)
- **Look reference** Antique silk brocade
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-04-jelly`

- **Study** [04 jelly](materials/lib/04_jelly.glsl)
- **Method or model it implements** Beer–Lambert absorption; Fresnel reflectance; Henyey and Greenstein phase function, 1941
- **Look reference** A moulded jelly
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-05-citrus`

- **Study** [05 citrus](materials/lib/05_citrus.glsl)
- **Method or model it implements** Voronoi packing of juice sacs ([Function credits](#code-adapted-from-published-snippets))
- **Look reference** A cut grapefruit
- **Local helper or formula** [Inigo Quilez, Voronoi edges](https://iquilezles.org/articles/voronoilines/) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Project tapered disc sweep](#methods-shared-by-several-studies)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-06-thinfilm`

- **Study** [06 thinfilm](materials/lib/06_thinfilm.glsl)
- **Method or model it implements** Airy thin-film reflectance; Snell's law; Plateau's laws and the Young–Laplace relation for the bubble cluster; Wyman et al. colour fit
- **Look reference** Soap bubbles
- **Local helper or formula** [Wyman, Sloan and Shirley, CIE fit](https://jcgt.org/published/0002/02/01/) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-07-endgrain`

- **Study** [07 endgrain](materials/lib/07_endgrain.glsl)
- **Method or model it implements** Kajiya–Kay lobe for the ray-cell sheen
- **Look reference** Walnut end grain
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-08-ferrofluid`

- **Study** [08 ferrofluid](materials/lib/08_ferrofluid.glsl)
- **Method or model it implements** The normal-field instability of Cowley and Rosensweig, 1967, as a pattern law, not a simulation; Catmull–Rom tables
- **Look reference** A ferrofluid dish
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-09-frost`

- **Study** [09 frost](materials/lib/09_frost.glsl)
- **Method or model it implements** Fresnel reflectance
- **Look reference** Six-fold frost crystals
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-10-opal`

- **Study** [10 opal](materials/lib/10_opal.glsl)
- **Method or model it implements** Bragg's law, first order; Snell and Fresnel; Wyman et al. colour fit; Voronoi domains
- **Look reference** Precious opal
- **Local helper or formula** [Wyman, Sloan and Shirley, CIE fit](https://jcgt.org/published/0002/02/01/)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-11-honeycomb`

- **Study** [11 honeycomb](materials/lib/11_honeycomb.glsl)
- **Method or model it implements** Expanded paper ribbons joined along alternating glue lines
- **Look reference** Kraft-paper honeycomb
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-12-kelp`

- **Study** [12 kelp](materials/lib/12_kelp.glsl)
- **Method or model it implements** [Function credits](#code-adapted-from-published-snippets)
- **Look reference** Bladderwrack
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, ellipsoid bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid) · [Project tapered disc sweep](#methods-shared-by-several-studies)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-13-coral`

- **Study** [13 coral](materials/lib/13_coral.glsl)
- **Method or model it implements** Golden-ratio spacing of corallites
- **Look reference** Staghorn coral
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-14-wax`

- **Study** [14 wax](materials/lib/14_wax.glsl)
- **Method or model it implements** [Function credits](#code-adapted-from-published-snippets)
- **Look reference** A dipped candle
- **Local helper or formula** [Inigo Quilez, round cone](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-15-leather`

- **Study** [15 leather](materials/lib/15_leather.glsl)
- **Method or model it implements** Voronoi grain; Kajiya–Kay style sheen
- **Look reference** Saddle leather
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-16-rosette`

- **Study** [16 rosette](materials/lib/16_rosette.glsl)
- **Method or model it implements** Golden-angle phyllotaxis (Helmut Vogel, 1979)
- **Look reference** Echeveria
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas) · [Project tapered disc sweep](#methods-shared-by-several-studies)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-17-coiling`

- **Study** [17 coiling](materials/lib/17_coiling.glsl)
- **Method or model it implements** Beer–Lambert absorption; [Function credits](#code-adapted-from-published-snippets)
- **Look reference** Liquid rope coiling of syrup or honey
- **Local helper or formula** [Inigo Quilez, smooth minimum](https://iquilezles.org/articles/smin/)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-18-dew`

- **Study** [18 dew](materials/lib/18_dew.glsl)
- **Method or model it implements** Young's contact angle; Young–Laplace drop profile, approximated; Fresnel
- **Look reference** Droplets on a lotus leaf
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-19-damascus`

- **Study** [19 damascus](materials/lib/19_damascus.glsl)
- **Method or model it implements** Etched surface cut through a twisted stack of contrasting steel layers
- **Look reference** Twist Damascus steel
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-20-gills`

- **Study** [20 gills](materials/lib/20_gills.glsl)
- **Method or model it implements** Lamellae of different lengths beneath a mushroom cap
- **Look reference** An oyster mushroom cap
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

## Sculpt studies

The tool names identify the surface treatment or operation being studied. Shared shader routines are credited in the [common-layer table](#code-adapted-from-published-snippets).

#### Shader `sculpt-lib-01-terrace`

- **Study** [01 terrace](sculpt/lib/01_terrace.glsl)
- **Method or model it implements** Stepped bench heights and bunds for irrigated slopes
- **Look reference** Houdini HeightField Terrace (SideFX); rice paddies
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-02-polish`

- **Study** [02 polish](sculpt/lib/02_polish.glsl)
- **Method or model it implements** [Function credits](#code-adapted-from-published-snippets)
- **Look reference** ZBrush hPolish and Flatten (Maxon); lapping
- **Local helper or formula** [Inigo Quilez, smooth minimum](https://iquilezles.org/articles/smin/)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-03-crater`

- **Study** [03 crater](sculpt/lib/03_crater.glsl)
- **Method or model it implements** Bowl, rim and ejecta profiles that vary with crater size
- **Look reference** Impact craters
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-04-mudcrack`

- **Study** [04 mudcrack](sculpt/lib/04_mudcrack.glsl)
- **Method or model it implements** Voronoi generations; [Function credits](#code-adapted-from-published-snippets)
- **Look reference** Drying mud
- **Local helper or formula** [Inigo Quilez, smooth minimum](https://iquilezles.org/articles/smin/)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-05-hammered`

- **Study** [05 hammered](sculpt/lib/05_hammered.glsl)
- **Method or model it implements** Overlapping impressions of individual tool faces
- **Look reference** Planished sheet metal
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-06-scales`

- **Study** [06 scales](sculpt/lib/06_scales.glsl)
- **Method or model it implements** Overlapping plates with raised free edges
- **Look reference** Reptile and fish scales
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-07-knurl`

- **Study** [07 knurl](sculpt/lib/07_knurl.glsl)
- **Method or model it implements** Crossed grooves for rolled knurling
- **Look reference** Rolled knurling
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-08-panels`

- **Study** [08 panels](sculpt/lib/08_panels.glsl)
- **Method or model it implements** Panel boundaries and recessed seams
- **Look reference** Hard-surface hull plating
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-09-strata`

- **Study** [09 strata](sculpt/lib/09_strata.glsl)
- **Method or model it implements** Variable bedding, laminae, cross-sets and joints
- **Look reference** Sedimentary bedding
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-10-weave`

- **Study** [10 weave](sculpt/lib/10_weave.glsl)
- **Method or model it implements** fibre layer after Cocoon (shared layer)
- **Look reference** Raw denim
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-11-claystrips`

- **Study** [11 claystrips](sculpt/lib/11_claystrips.glsl)
- **Method or model it implements** Laid-down clay ribbons with tool marks
- **Look reference** ZBrush Clay Buildup (Maxon)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-12-facetnoise`

- **Study** [12 facetnoise](sculpt/lib/12_facetnoise.glsl)
- **Method or model it implements** Piecewise-linear noise over planar facets
- **Look reference** Crumpled foil and paper
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-13-chiseledge`

- **Study** [13 chiseledge](sculpt/lib/13_chiseledge.glsl)
- **Method or model it implements** Hertzian cone fracture (Heinrich Hertz, 1881) as the shape of a spall
- **Look reference** Tooled stone
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-14-trimfacet`

- **Study** [14 trimfacet](sculpt/lib/14_trimfacet.glsl)
- **Method or model it implements** Fibonacci sphere of cut directions; [Function credits](#code-adapted-from-published-snippets)
- **Look reference** ZBrush Trim Dynamic (Maxon)
- **Local helper or formula** [Inigo Quilez, smooth maximum by negation](https://iquilezles.org/articles/smin/)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-15-fracture`

- **Study** [15 fracture](sculpt/lib/15_fracture.glsl)
- **Method or model it implements** Voronoi cells
- **Look reference** Houdini Voronoi Fracture (SideFX)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-16-damgroove`

- **Study** [16 damgroove](sculpt/lib/16_damgroove.glsl)
- **Method or model it implements** Pressure-varying grooves along a tool path
- **Look reference** ZBrush Dam Standard (Maxon)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-17-weldbead`

- **Study** [17 weldbead](sculpt/lib/17_weldbead.glsl)
- **Method or model it implements** Overlapping frozen ripples along a fillet weld
- **Look reference** A fillet weld
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-18-peellayer`

- **Study** [18 peellayer](sculpt/lib/18_peellayer.glsl)
- **Method or model it implements** Two coats of paint lifting over a corroded substrate
- **Look reference** Paint failing over rust
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-19-gyroidinfill`

- **Study** [19 gyroidinfill](sculpt/lib/19_gyroidinfill.glsl)
- **Method or model it implements** The gyroid of Alan Schoen, 1970, in its usual trigonometric level-set approximation
- **Look reference** FDM slicer output
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-20-wrinkle`

- **Study** [20 wrinkle](sculpt/lib/20_wrinkle.glsl)
- **Method or model it implements** fibre layer after Cocoon (shared layer)
- **Look reference** Gathered satin
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-21-edge-finish`

- **Study** [21 selected-edge chamfer and fillet](sculpt/lib/21_edge_finish.glsl)
- **Method or model it implements** Two supporting planes and a tangent arc, with orthogonal three-face corner construction
- **Look reference** Brass and steel gauge blocks
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [fd147f9](https://github.com/gokayfem/glsl-studies/commit/fd147f9ae2d435a606bc7e4523c6ca61a3b302c5)

#### Shader `sculpt-lib-22-local-scrape`

- **Study** [22 local planar scrape](sculpt/lib/22_local_scrape.glsl)
- **Method or model it implements** Finite flat-ended cutter with a rounded shoulder
- **Look reference** A dressed limestone blank
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [fd147f9](https://github.com/gokayfem/glsl-studies/commit/fd147f9ae2d435a606bc7e4523c6ca61a3b302c5)

#### Shader `sculpt-lib-23-profile-engrave`

- **Study** [23 profiled engraving](sculpt/lib/23_profile_engrave.glsl)
- **Method or model it implements** V-bit, ball-nose and flat-bottom cutter sweeps along a specified path
- **Look reference** Engraved brass lettering
- **First commit** [fd147f9](https://github.com/gokayfem/glsl-studies/commit/fd147f9ae2d435a606bc7e4523c6ca61a3b302c5)

#### Shader `sculpt-lib-24-outline-stamp`

- **Study** [24 outline emboss and deboss](sculpt/lib/24_outline_stamp.glsl)
- **Method or model it implements** Drafted signed-outline extrusion and subtraction on a supporting surface
- **Look reference** A domed enamel seal · [Autodesk Fusion emboss operation](https://help.autodesk.com/cloudhelp/ENU/Fusion-Model/files/SLD-REF-EMBOSS.htm)
- **First commit** [fd147f9](https://github.com/gokayfem/glsl-studies/commit/fd147f9ae2d435a606bc7e4523c6ca61a3b302c5)

#### Shader `sculpt-lib-25-stepped-pocket`

- **Study** [25 stepped pocket and rebate](sculpt/lib/25_stepped_pocket.glsl)
- **Method or model it implements** Nested offset outlines and independently set cutting depths
- **Look reference** A milled aluminium housing
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [fd147f9](https://github.com/gokayfem/glsl-studies/commit/fd147f9ae2d435a606bc7e4523c6ca61a3b302c5)

#### Shader `sculpt-lib-26-fitted-inlay`

- **Study** [26 fitted inlay](sculpt/lib/26_fitted_inlay.glsl)
- **Method or model it implements** Matched cavity and insert with clearance, seating and material classification
- **Look reference** Walnut and brass marquetry
- **First commit** [fd147f9](https://github.com/gokayfem/glsl-studies/commit/fd147f9ae2d435a606bc7e4523c6ca61a3b302c5)

#### Shader `sculpt-lib-27-pinch-crease`

- **Study** [27 pinch and crease](sculpt/lib/27_pinch_crease.glsl)
- **Method or model it implements** Compact inverse coordinate warp with balanced transverse relief
- **Look reference** Pinched modelling wax
- **First commit** [fd147f9](https://github.com/gokayfem/glsl-studies/commit/fd147f9ae2d435a606bc7e4523c6ca61a3b302c5)

#### Shader `sculpt-lib-28-scallop-gouge`

- **Study** [28 directional scallop gouge](sculpt/lib/28_scallop_gouge.glsl)
- **Method or model it implements** Circular tool nose and independent quintic entry and lift ramps
- **Look reference** A gouged wooden tray
- **First commit** [fd147f9](https://github.com/gokayfem/glsl-studies/commit/fd147f9ae2d435a606bc7e4523c6ca61a3b302c5)

The tool-study scenes are rendered from [the GLSL example](sculpt/examples/tool_studies.glsl). The example reuses the repository’s common noise and box distance helpers and study 16’s paths. Rounded corner and cutter sections in 21, 22 and 25 use the same box/cylinder distance construction credited to Inigo Quilez above. The closed-outline emboss was informed by the operation documented in the [Autodesk Fusion emboss reference](https://help.autodesk.com/cloudhelp/ENU/Fusion-Model/files/SLD-REF-EMBOSS.htm).

## Fur studies

All 10 standalone files under `fur/lib/` use David Hoskins' "Hash without Sine" ([Shadertoy 4djSRW](https://www.shadertoy.com/view/4djSRW)) for procedural hashing, Kajiya–Kay (1989) cylindrical diffuse/volumetric density concepts, Marschner et al. (2003) single-fibre R/TT/TRT lobes, and Chiang et al. (2016) pigment absorption mapping. Full citations and DOI links are in [fur/FUR_REPORT.md](fur/FUR_REPORT.md).

#### Shader `fur-lib-01-zebra-flank`

- **Study** [01 zebra flank](fur/lib/01_zebra_flank.glsl)
- **Method or model it implements** Continuous ray-stepped volumetric shell; follicle-root back-tracing; Marschner/Chiang lobes
- **Look reference** Plains zebra (*Equus quagga*) mid-flank (Cobb & Cobb 2019; Caro 2016)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, ellipsoid bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid)
- **First commit** [175290f](https://github.com/gokayfem/glsl-studies/commit/175290f810a56b92f70728904d7ef10d8d805cbc)

#### Shader `fur-lib-02-rex-rabbit-flank`

- **Study** [02 rex rabbit flank](fur/lib/02_rex_rabbit_flank.glsl)
- **Method or model it implements** Upright plush volumetric pile; Worley/FBM micro-tuft sheen breakup
- **Look reference** Rex rabbit (*Oryctolagus cuniculus*, *LIPH* coat; Diribarne et al. 2011, 2012)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, ellipsoid bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid)
- **First commit** [175290f](https://github.com/gokayfem/glsl-studies/commit/175290f810a56b92f70728904d7ef10d8d805cbc)

#### Shader `fur-lib-03-merino-sheep-fleece`

- **Study** [03 merino sheep fleece](fur/lib/03_merino_sheep_fleece.glsl)
- **Method or model it implements** 3D Voronoi polygonal staple columns; helical crimp micro-relief
- **Look reference** Merino sheep (*Ovis aries*) mid-side fleece (Goldsworthy & Lang 1954; Chapman & Jackson 1972)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, ellipsoid bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid)
- **First commit** [175290f](https://github.com/gokayfem/glsl-studies/commit/175290f810a56b92f70728904d7ef10d8d805cbc)

#### Shader `fur-lib-04-red-fox-brush`

- **Study** [04 red fox brush](fur/lib/04_red_fox_brush.glsl)
- **Method or model it implements** Dual-layer spine-aligned volumetric underfur + guard-hair envelope
- **Look reference** Red fox (*Vulpes vulpes*) tail brush (Larivière & Pasitschniak-Arts 1996)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve)
- **First commit** [175290f](https://github.com/gokayfem/glsl-studies/commit/175290f810a56b92f70728904d7ef10d8d805cbc)

#### Shader `fur-lib-05-lion-mane`

- **Study** [05 lion mane](fur/lib/05_lion_mane.glsl)
- **Method or model it implements** Open-perimeter 3D curved tapered locks with gravity droop
- **Look reference** African lion (*Panthera leo*) mane (West & Packer 2002)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, ellipsoid bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid)
- **First commit** [175290f](https://github.com/gokayfem/glsl-studies/commit/175290f810a56b92f70728904d7ef10d8d805cbc)

#### Shader `fur-lib-06-musk-ox-skirt`

- **Study** [06 musk ox skirt](fur/lib/06_musk_ox_skirt.glsl)
- **Method or model it implements** Bimodal qiviut under-dome + vertically hanging guard-hair curtain
- **Look reference** Musk ox (*Ovibos moschatus*) flank skirt (Flood et al. 1989)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, ellipsoid bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid)
- **First commit** [175290f](https://github.com/gokayfem/glsl-studies/commit/175290f810a56b92f70728904d7ef10d8d805cbc)

#### Shader `fur-lib-07-wild-boar-shoulder`

- **Study** [07 wild boar shoulder](fur/lib/07_wild_boar_shoulder.glsl)
- **Method or model it implements** Hybrid skin SDF + analytic curved tapered bristle capsules in follicular triads
- **Look reference** Wild boar (*Sus scrofa*) shoulder coat · Mowafy and Cassens (pig skin) · [Lin et al. (Lanyu pig follicles)](https://doi.org/10.1038/s41598-026-67413-0) · John C. Hart, sphere tracing
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, ellipsoid bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid)
- **First commit** [175290f](https://github.com/gokayfem/glsl-studies/commit/175290f810a56b92f70728904d7ef10d8d805cbc)

#### Shader `fur-lib-08-sea-otter-coat`

- **Study** [08 sea otter coat](fur/lib/08_sea_otter_coat.glsl)
- **Method or model it implements** Continuous ultra-dense pelage with independent wetted clumping and surface wetness
- **Look reference** California sea otter (*Enhydra lutris*) pelage (Williams et al. 1992; Kenyon 1969)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, ellipsoid bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid)
- **First commit** [175290f](https://github.com/gokayfem/glsl-studies/commit/175290f810a56b92f70728904d7ef10d8d805cbc)

#### Shader `fur-lib-09-polar-bear-coat`

- **Study** [09 polar bear coat](fur/lib/09_polar_bear_coat.glsl)
- **Method or model it implements** Layered volumetric coat + Yan et al. (2015) medullated scattering approximation
- **Look reference** Polar bear (*Ursus maritimus*) coat (Koon 1998; Cui et al. 2018)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, ellipsoid bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid)
- **First commit** [175290f](https://github.com/gokayfem/glsl-studies/commit/175290f810a56b92f70728904d7ef10d8d805cbc)

#### Shader `fur-lib-10-porcupine-quills-fur`

- **Study** [10 porcupine quills & fur](fur/lib/10_porcupine_quills_fur.glsl)
- **Method or model it implements** Exact depth-sorted analytic tapered quill shafts + volumetric wool/guard-hair bed
- **Look reference** North American porcupine (*Erethizon dorsatum*; Woods 1973; Cho et al. 2012) · John C. Hart, sphere tracing
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, ellipsoid bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid)
- **First commit** [175290f](https://github.com/gokayfem/glsl-studies/commit/175290f810a56b92f70728904d7ef10d8d805cbc)

## Fibre studies

All 11 standalone files under `fibres/lib/` use David Hoskins' "Hash without Sine" ([Shadertoy 4djSRW](https://www.shadertoy.com/view/4djSRW)) for hashing. They implement Marschner et al. (2003) R/TT/TRT single-fibre lobes (with Chiang et al. 2016 roughness conventions) or Kajiya–Kay (1989) anisotropic highlights, plus ACES filmic tone mapping (Narkowicz fit). Two techniques come from Yuri Artiukh's [Cocoon](https://akella.github.io/codevember-2026/20/) ([notes](https://akella.github.io/codevember-2026/20/notes.html)): fibres never drawn thinner than a pixel, with opacity scaled instead, and outside and inside light kept separate until composited. Cocoon is a technique and look reference only; no code, data or trained weights were taken. Approximations, QA and limitations are in [fibres/README.md](fibres/README.md).

#### Shader `fibres-lib-01-milkweed-seed`

- **Study** [01 milkweed seed](fibres/lib/01_milkweed_seed.glsl)
- **Method or model it implements** Tapered Bézier filaments in phyllotaxis; R/TT/TRT with boosted TT for the hollow lumen
- **Look or physical reference** Milkweed (*Asclepias syriaca*) coma; Yan et al. 2015 (medullated fibre scattering); Cummins et al. 2018 (pappus flight)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [e421a96](https://github.com/gokayfem/glsl-studies/commit/e421a96597169f3ac1ab040c243eb2f1ae48dbec)

#### Shader `fibres-lib-02-spider-web-dew`

- **Study** [02 spider web dew](fibres/lib/02_spider_web_dew.glsl)
- **Method or model it implements** Catenary capture spiral; ray–ellipsoid droplets with Snell/Fresnel and an analytic caustic lobe
- **Look or physical reference** Orb-weaver web; Zheng et al. 2010; Vollrath & Porter 2006; Hecht, *Optics*
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve)
- **First commit** [e421a96](https://github.com/gokayfem/glsl-studies/commit/e421a96597169f3ac1ab040c243eb2f1ae48dbec)

#### Shader `fibres-lib-03-silk-membrane`

- **Study** [03 silk membrane](fibres/lib/03_silk_membrane.glsl)
- **Method or model it implements** Crossed strand fields with Beer–Lambert optical depth and a Henyey–Greenstein forward lobe
- **Look or physical reference** Henyey & Greenstein 1941; Aliaga et al. 2017; Khungurn et al. 2015
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve)
- **First commit** [e421a96](https://github.com/gokayfem/glsl-studies/commit/e421a96597169f3ac1ab040c243eb2f1ae48dbec)

#### Shader `fibres-lib-04-torn-paper-edge`

- **Study** [04 torn paper edge](fibres/lib/04_torn_paper_edge.glsl)
- **Method or model it implements** Two-ply torn bevel SDF; thickness-driven warm transmission; rooted cellulose fibrils
- **Look or physical reference** Kubelka & Munk 1931; Donner & Jensen 2005; Niskanen, *Paper Physics*
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve)
- **First commit** [e421a96](https://github.com/gokayfem/glsl-studies/commit/e421a96597169f3ac1ab040c243eb2f1ae48dbec)

#### Shader `fibres-lib-05-glass-fibre-bundle`

- **Study** [05 glass-fibre bundle](fibres/lib/05_glass_fibre_bundle.glsl)
- **Method or model it implements** Cubic-Bézier fibres; analytic TIR end light, curvature-scaled bend leakage, NA-shaped exit
- **Look or physical reference** Snyder & Love, *Optical Waveguide Theory* 1983; Hecht, *Optics*
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [e421a96](https://github.com/gokayfem/glsl-studies/commit/e421a96597169f3ac1ab040c243eb2f1ae48dbec)

#### Shader `fibres-lib-06-copper-wire-wool`

- **Study** [06 copper wire wool](fibres/lib/06_copper_wire_wool.glsl)
- **Method or model it implements** Rotated curled wire shells; conductor Fresnel with anisotropic GGX
- **Look or physical reference** Johnson & Christy 1972 (Cu optical constants); Gulbrandsen 2014; Walter et al. 2007
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve)
- **First commit** [e421a96](https://github.com/gokayfem/glsl-studies/commit/e421a96597169f3ac1ab040c243eb2f1ae48dbec)

#### Shader `fibres-lib-07-carbon-fibre-tow`

- **Study** [07 carbon-fibre tow](fibres/lib/07_carbon_fibre_tow.glsl)
- **Method or model it implements** Twisted, splayed sub-bundle ribbon SDF; longitudinal Gaussian sheen
- **Look or physical reference** Kajiya & Kay 1989; Aliaga et al. 2017; Palik, *Handbook of Optical Constants* (graphite)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [e421a96](https://github.com/gokayfem/glsl-studies/commit/e421a96597169f3ac1ab040c243eb2f1ae48dbec)

#### Shader `fibres-lib-08-dry-grass-awns`

- **Study** [08 dry grass awns](fibres/lib/08_dry_grass_awns.glsl)
- **Method or model it implements** Geniculate awn curves rooted in spikelet lemmas; waxy cuticle R + TT
- **Look or physical reference** Elbaum et al. 2007 (wheat awns)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve)
- **First commit** [e421a96](https://github.com/gokayfem/glsl-studies/commit/e421a96597169f3ac1ab040c243eb2f1ae48dbec)

#### Shader `fibres-lib-09-hemp-rope-end`

- **Study** [09 hemp rope end](fibres/lib/09_hemp_rope_end.glsl)
- **Method or model it implements** 3-level strand/yarn/fibre helices with C2 twist relaxation
- **Look or physical reference** Costello, *Theory of Wire Rope* 1997; Hearle, Grosberg & Backer 1969; Sadeghi et al. 2013 · [Project wind deformation](common/WIND.md)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve)
- **First commit** [e421a96](https://github.com/gokayfem/glsl-studies/commit/e421a96597169f3ac1ab040c243eb2f1ae48dbec)

#### Shader `fibres-lib-10-hyphal-mat`

- **Study** [10 hyphal mat](fibres/lib/10_hyphal_mat.glsl)
- **Method or model it implements** Smooth-min capsule network in strata; brightfield Beer–Lambert transmission
- **Look or physical reference** Fricker et al. 2017 (mycelial networks); Bartnicki-Garcia 2002 (hyphal tip); Inigo Quilez, ["Smooth minimum"](https://iquilezles.org/articles/smin/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [e421a96](https://github.com/gokayfem/glsl-studies/commit/e421a96597169f3ac1ab040c243eb2f1ae48dbec)

#### Shader `fibres-lib-11-dandelion-seed-dispersal`

- **Study** [11 dandelion seed dispersal](fibres/lib/11_dandelion_seed_dispersal.glsl)
- **Method or model it implements** Exact Bézier pappus filaments vs. 2D projected anisotropic Gaussian covariance splats (Zwicker et al. 2001 EWA Splatting; Kerbl et al. 2023 3DGS) with finite positive eigenvalue checks, minimum screen-footprint opacity compensation, and near-plane guard inspired by Michael Moroz ([`VRChatGaussianSplatting/GSMath.cginc#L74`](https://github.com/MichaelMoroz/VRChatGaussianSplatting/blob/main/Assets/GaussianSplatting/Shaders/GSMath.cginc#L74)); Marschner R/TT/TRT with hollow-lumen TT boost; seamless 3.0 s wind dispersal over dark Fresnel-reflected water
- **Look or physical reference** Dandelion (*Taraxacum officinale*) seed head and drifting diaspore; Cummins et al. 2018 (pappus vortex flight); Yan et al. 2015 (medullated fibre scattering)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF gradient](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)

## Leaf studies

The eleven previews are renders of the linked shaders, not photographs. The shaders use David Hoskins’ [Hash without Sine](https://www.shadertoy.com/view/4djSRW) for procedural variation and Krzysztof Narkowicz’s [ACES filmic fit](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/) for display. Shared lighting methods include GGX highlights, Schlick’s Fresnel approximation and Beer–Lambert attenuation through an estimated blade thickness.

#### Shader `leaves-lib-01-ginkgo`

- **Study** [Ginkgo](leaves/lib/01_ginkgo.glsl)
- **Botanical reference** *Ginkgo biloba*
- **Structure represented** Split fan with repeatedly forked veins · [Tadrist et al. and Vogel on wind response](leaves/GINKGO_WIND.md) · [Dew profile reused from material 18](materials/lib/18_dew.glsl)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [0fd1e1b](https://github.com/gokayfem/glsl-studies/commit/0fd1e1b0770d2450cbcfc5bc81260cbafc53e5c1)

#### Shader `leaves-lib-02-japanese-maple`

- **Study** [Japanese maple](leaves/lib/02_japanese_maple.glsl)
- **Botanical reference** *Acer palmatum*
- **Structure represented** Seven serrated lobes radiating from a basal hub
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [0fd1e1b](https://github.com/gokayfem/glsl-studies/commit/0fd1e1b0770d2450cbcfc5bc81260cbafc53e5c1)

#### Shader `leaves-lib-03-english-oak`

- **Study** [English oak](leaves/lib/03_english_oak.glsl)
- **Botanical reference** *Quercus robur*
- **Structure represented** Rounded lobes supplied by lateral veins
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [0fd1e1b](https://github.com/gokayfem/glsl-studies/commit/0fd1e1b0770d2450cbcfc5bc81260cbafc53e5c1)

#### Shader `leaves-lib-04-monstera`

- **Study** [Monstera](leaves/lib/04_monstera.glsl)
- **Botanical reference** *Monstera deliciosa*
- **Structure represented** Enclosed windows and open marginal splits
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [0fd1e1b](https://github.com/gokayfem/glsl-studies/commit/0fd1e1b0770d2450cbcfc5bc81260cbafc53e5c1)

#### Shader `leaves-lib-05-lotus`

- **Study** [Lotus](leaves/lib/05_lotus.glsl)
- **Botanical reference** *Nelumbo nucifera*
- **Structure represented** Waxy shield with radial ribs and a central stalk
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [0fd1e1b](https://github.com/gokayfem/glsl-studies/commit/0fd1e1b0770d2450cbcfc5bc81260cbafc53e5c1)

#### Shader `leaves-lib-06-southern-magnolia`

- **Study** [Southern magnolia](leaves/lib/06_southern_magnolia.glsl)
- **Botanical reference** *Magnolia grandiflora*
- **Structure represented** Glossy upper blade and rusty matte underside
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [0fd1e1b](https://github.com/gokayfem/glsl-studies/commit/0fd1e1b0770d2450cbcfc5bc81260cbafc53e5c1)

#### Shader `leaves-lib-07-fern-frond`

- **Study** [Fern frond](leaves/lib/07_fern_frond.glsl)
- **Botanical reference** *Polystichum* and *Dryopteris* frond forms
- **Structure represented** Staggered pinnae along a tapering rachis
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [0fd1e1b](https://github.com/gokayfem/glsl-studies/commit/0fd1e1b0770d2450cbcfc5bc81260cbafc53e5c1)

#### Shader `leaves-lib-08-olive`

- **Study** [Olive](leaves/lib/08_olive.glsl)
- **Botanical reference** *Olea europaea*
- **Structure represented** Rolled margins and a pale underside
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [0fd1e1b](https://github.com/gokayfem/glsl-studies/commit/0fd1e1b0770d2450cbcfc5bc81260cbafc53e5c1)

#### Shader `leaves-lib-09-pine-fascicle`

- **Study** [Pine fascicle](leaves/lib/09_pine_fascicle.glsl)
- **Botanical reference** Five-needle pines (*Pinus*)
- **Structure represented** Five tapered needles emerging from one sheath
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [0fd1e1b](https://github.com/gokayfem/glsl-studies/commit/0fd1e1b0770d2450cbcfc5bc81260cbafc53e5c1)

#### Shader `leaves-lib-10-grass-blade`

- **Study** [Grass blade](leaves/lib/10_grass_blade.glsl)
- **Botanical reference** Grass family (Poaceae)
- **Structure represented** Folded keel, parallel veins and a split tip
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [0fd1e1b](https://github.com/gokayfem/glsl-studies/commit/0fd1e1b0770d2450cbcfc5bc81260cbafc53e5c1)

#### Shader `leaves-lib-11-curled-leaf`

- **Study** [Curled leaf transfer](leaves/lib/11_curled_leaf.glsl) · [Paired viewer](leaves/curled_leaf_viewer.html)
- **Botanical reference** Conduplicate curled botanical leaf blade with pinnate camptodromous secondary venation and polygonal areole veinlets
- **Structure represented** Deeply folded concave leaf trough with involute rolled margins and tubular rim bead, 3-tier sculpted venation (twin-grooved midrib, pinnate secondary ridges with convex interveinal pillows, polygonal Voronoi areole micro-relief), self-shadowing curled walls, chlorophyll-green diffuse interreflection across the crease, front/back thin-leaf transmission, and real order-2 spherical-harmonics transfer reconstruction baked from a directly integrated procedural reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation & tetrahedral SDF gradient](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, Voronoi edges](THIRD_PARTY_NOTICES.md#voronoi-edges)

The ginkgo wind study draws on wind-tunnel studies by Tadrist and colleagues and broad-leaf drag measurements by Steven Vogel. The GLSL deformation and timing were developed for this study. [Research references and implementation details](leaves/GINKGO_WIND.md)

## Terrain studies

The terrain collection uses David Hoskins’s hash and Stephen Hill’s matrix-based display transform. The following records identify the field account, photograph, or procedural method used to study the landform. [Shader notices](THIRD_PARTY_NOTICES.md)

### Field references for Series I and II

#### Shader `terrain-lib-01-glacial-trough`

- **Study** [01 glacial trough](terrain/lib/01_glacial_trough.glsl)
- **Landform or feature** Separate profiles for the main trough and hanging tributary
- **Field reference** [NPS glacial-valley account](https://www.nps.gov/articles/ushapedvalleysfjordshangingvalleys.htm) · National Park Service, [Yosemite geology overview](https://www.nps.gov/yose/learn/nature/geology.htm)
- **First commit** [c9f7d4b](https://github.com/gokayfem/glsl-studies/commit/c9f7d4b8098aedd04a0a6af517bbeb09a260bb10)

#### Shader `terrain-lib-02-dune-sea`

- **Study** [02 dune sea](terrain/lib/02_dune_sea.glsl)
- **Landform or feature** Asymmetric dune cross-section
- **Field reference** [NPS geological glossary](https://www.nps.gov/subjects/geology/gri-glossary-of-geologic-terms.htm)
- **First commit** [c9f7d4b](https://github.com/gokayfem/glsl-studies/commit/c9f7d4b8098aedd04a0a6af517bbeb09a260bb10)

#### Shader `terrain-lib-03-bedded-canyon`

- **Study** [Layered sandstone canyon](terrain/lib/03_bedded_canyon.glsl)
- **Landform or feature** Differential erosion of jointed sandstone beds
- **Field reference** No specific field reference recorded
- **First commit** [c9f7d4b](https://github.com/gokayfem/glsl-studies/commit/c9f7d4b8098aedd04a0a6af517bbeb09a260bb10)

#### Shader `terrain-lib-04-clay-badlands`

- **Study** [Clay badlands](terrain/lib/04_clay_badlands.glsl)
- **Landform or feature** Branching washes and rills in bentonite clay
- **Field reference** No specific field reference recorded
- **First commit** [c9f7d4b](https://github.com/gokayfem/glsl-studies/commit/c9f7d4b8098aedd04a0a6af517bbeb09a260bb10)

#### Shader `terrain-lib-05-basalt-headland`

- **Study** [Volcanic basalt coast](terrain/lib/05_basalt_headland.glsl)
- **Landform or feature** Marine undercutting of a columnar headland and sea stack
- **Field reference** No specific field reference recorded
- **First commit** [c9f7d4b](https://github.com/gokayfem/glsl-studies/commit/c9f7d4b8098aedd04a0a6af517bbeb09a260bb10)

#### Shader `terrain-lib-06-tower-karst`

- **Study** [Tropical tower karst](terrain/lib/06_tower_karst.glsl)
- **Landform or feature** Guilin-style karst towers above a humid valley
- **Field reference** No specific field reference recorded
- **First commit** [c9f7d4b](https://github.com/gokayfem/glsl-studies/commit/c9f7d4b8098aedd04a0a6af517bbeb09a260bb10)

#### Shader `terrain-lib-07-braided-outwash`

- **Study** [Braided glacial outwash](terrain/lib/07_braided_outwash.glsl)
- **Landform or feature** Meltwater channels winding around gravel bars
- **Field reference** No specific field reference recorded
- **First commit** [c9f7d4b](https://github.com/gokayfem/glsl-studies/commit/c9f7d4b8098aedd04a0a6af517bbeb09a260bb10)

#### Shader `terrain-lib-08-tidal-marsh`

- **Study** [08 tidal marsh](terrain/lib/08_tidal_marsh.glsl)
- **Landform or feature** Vegetation zones set by flooding elevation
- **Field reference** [NOAA salt-marsh and tidal-creek guide](https://repository.library.noaa.gov/view/noaa/42007/noaa_42007_DS1.pdf)
- **First commit** [c9f7d4b](https://github.com/gokayfem/glsl-studies/commit/c9f7d4b8098aedd04a0a6af517bbeb09a260bb10)

#### Shader `terrain-lib-09-granite-tarn`

- **Study** [Deglaciated granite slab and tarn](terrain/lib/09_granite_tarn.glsl)
- **Landform or feature** Glacially scoured granite slabs around an alpine lake
- **Field reference** No specific field reference recorded
- **First commit** [c9f7d4b](https://github.com/gokayfem/glsl-studies/commit/c9f7d4b8098aedd04a0a6af517bbeb09a260bb10)

#### Shader `terrain-lib-10-polygon-tundra`

- **Study** [10 polygon tundra](terrain/lib/10_polygon_tundra.glsl)
- **Landform or feature** Raised polygon rim around a ponded centre
- **Field reference** [NSIDC low-centre polygon description](https://nsidc.org/learn/cryosphere-glossary/low-center-polygon)
- **First commit** [c9f7d4b](https://github.com/gokayfem/glsl-studies/commit/c9f7d4b8098aedd04a0a6af517bbeb09a260bb10)

#### Shader `terrain-lib-11-impact-crater`

- **Study** [Meteorite impact crater](terrain/lib/11_impact_crater.glsl)
- **Landform or feature** Slumped walls, a breccia floor and radial ejecta
- **Field reference** No specific field reference recorded
- **First commit** [2e8597d](https://github.com/gokayfem/glsl-studies/commit/2e8597db65722f3534c1c633eb4e711478a46d29)

#### Shader `terrain-lib-12-folded-hogbacks`

- **Study** [Folded sedimentary hogbacks](terrain/lib/12_folded_hogbacks.glsl)
- **Landform or feature** Tilted sandstone ribs on a plunging anticline
- **Field reference** No specific field reference recorded
- **First commit** [2e8597d](https://github.com/gokayfem/glsl-studies/commit/2e8597db65722f3534c1c633eb4e711478a46d29)

#### Shader `terrain-lib-13-scoria-breach`

- **Study** [13 scoria breach](terrain/lib/13_scoria_breach.glsl)
- **Landform or feature** Cinder-cone slope and breached rim
- **Field reference** [NPS cinder-cone description](https://www.nps.gov/articles/000/cinder-cones.htm)
- **First commit** [2e8597d](https://github.com/gokayfem/glsl-studies/commit/2e8597db65722f3534c1c633eb4e711478a46d29)

#### Shader `terrain-lib-14-reef-pass`

- **Study** [14 reef pass](terrain/lib/14_reef_pass.glsl)
- **Landform or feature** Atoll ring, lagoon and shelf
- **Field reference** NOAA, [reef types](https://oceanservice.noaa.gov/education/tutorial_corals/coral04_reefs.html)
- **First commit** [2e8597d](https://github.com/gokayfem/glsl-studies/commit/2e8597db65722f3534c1c633eb4e711478a46d29)

#### Shader `terrain-lib-15-evaporite-salar`

- **Study** [Evaporite salar](terrain/lib/15_evaporite_salar.glsl)
- **Landform or feature** Halite polygons surrounding shallow brine pans
- **Field reference** No specific field reference recorded
- **First commit** [2e8597d](https://github.com/gokayfem/glsl-studies/commit/2e8597db65722f3534c1c633eb4e711478a46d29)

#### Shader `terrain-lib-16-yardang-corridor`

- **Study** [Wind-eroded yardangs](terrain/lib/16_yardang_corridor.glsl)
- **Landform or feature** Wind-carved ridges separated by sand lanes
- **Field reference** No specific field reference recorded
- **First commit** [2e8597d](https://github.com/gokayfem/glsl-studies/commit/2e8597db65722f3534c1c633eb4e711478a46d29)

#### Shader `terrain-lib-17-sinter-steps`

- **Study** [Geothermal sinter terraces](terrain/lib/17_sinter_steps.glsl)
- **Landform or feature** Hydrothermal deposition on terraced ground
- **Field reference** National Park Service, [Yellowstone hydrothermal features](https://www.nps.gov/yell/learn/nature/hydrothermal-features.htm)
- **First commit** [2e8597d](https://github.com/gokayfem/glsl-studies/commit/2e8597db65722f3534c1c633eb4e711478a46d29)

#### Shader `terrain-lib-18-sulfide-vents`

- **Study** [18 sulfide vents](terrain/lib/18_sulfide_vents.glsl)
- **Landform or feature** Mineral chimneys and particle-bearing discharge
- **Field reference** NOAA, [hydrothermal vent overview](https://oceanservice.noaa.gov/facts/vents.html)
- **First commit** [2e8597d](https://github.com/gokayfem/glsl-studies/commit/2e8597db65722f3534c1c633eb4e711478a46d29)

#### Shader `terrain-lib-19-rift-front`

- **Study** [Faulted rift escarpment](terrain/lib/19_rift_front.glsl)
- **Landform or feature** Fault facets and coalescing alluvial fans
- **Field reference** No specific field reference recorded
- **First commit** [2e8597d](https://github.com/gokayfem/glsl-studies/commit/2e8597db65722f3534c1c633eb4e711478a46d29)

#### Shader `terrain-lib-20-avalanche-runout`

- **Study** [Rock-avalanche runout](terrain/lib/20_avalanche_runout.glsl)
- **Landform or feature** Headwall scar, chute and a tongue of blocky debris
- **Field reference** No specific field reference recorded
- **First commit** [2e8597d](https://github.com/gokayfem/glsl-studies/commit/2e8597db65722f3534c1c633eb4e711478a46d29)

### Photographic references for Series III

#### Shader `terrain-lib-21-chalk-coombes`

- **Study** [21 chalk coombes](terrain/lib/21_chalk_coombes.glsl)
- **Photographic reference** [Devil's Dyke, view towards Newtimber Hill](https://commons.wikimedia.org/wiki/File:Devil%27s_Dyke%2C_view_towards_Newtimber_Hill.jpg)
- **Credited creator or organization** AndyScott
- **First commit** [3d29df4](https://github.com/gokayfem/glsl-studies/commit/3d29df4f72b86ef29ec46a361069c11494696918)

#### Shader `terrain-lib-22-prairie-potholes`

- **Study** [22 prairie potholes](terrain/lib/22_prairie_potholes.glsl)
- **Photographic reference** [Prairie Pothole Landscape South Dakota - 53106527617](https://commons.wikimedia.org/wiki/File:Prairie_Pothole_Landscape_South_Dakota_-_53106527617.jpg)
- **Credited creator or organization** USFWS Mountain-Prairie
- **First commit** [3d29df4](https://github.com/gokayfem/glsl-studies/commit/3d29df4f72b86ef29ec46a361069c11494696918)

#### Shader `terrain-lib-23-redwood-ravine`

- **Study** [23 redwood ravine](terrain/lib/23_redwood_ravine.glsl)
- **Photographic reference** [US 199 Redwood Highway](https://commons.wikimedia.org/wiki/File:US_199_Redwood_Highway.jpg)
- **Credited creator or organization** Acroterion
- **First commit** [3d29df4](https://github.com/gokayfem/glsl-studies/commit/3d29df4f72b86ef29ec46a361069c11494696918)

#### Shader `terrain-lib-24-tepui-cloud-forest`

- **Study** [24 tepui cloud forest](terrain/lib/24_tepui_cloud_forest.glsl)
- **Photographic reference** [Roraima3 (79)](https://commons.wikimedia.org/wiki/File:Roraima3_%2879%29.JPG)
- **Credited creator or organization** Paolo Costa Baldi
- **First commit** [3d29df4](https://github.com/gokayfem/glsl-studies/commit/3d29df4f72b86ef29ec46a361069c11494696918)

#### Shader `terrain-lib-25-lateritic-savanna`

- **Study** [25 lateritic savanna](terrain/lib/25_lateritic_savanna.glsl)
- **Photographic reference** [Serengeti-Landscape-2012](https://commons.wikimedia.org/wiki/File:Serengeti-Landscape-2012.JPG)
- **Credited creator or organization** Bjørn Christian Tørrissen
- **First commit** [3d29df4](https://github.com/gokayfem/glsl-studies/commit/3d29df4f72b86ef29ec46a361069c11494696918)

#### Shader `terrain-lib-26-autumn-drumlins`

- **Study** [26 autumn drumlins](terrain/lib/26_autumn_drumlins.glsl)
- **Photographic reference** [Puerto Williams, Chili](https://commons.wikimedia.org/wiki/File:Puerto_Williams%2C_Chili.JPG)
- **Credited creator or organization** M.P. Tillema
- **First commit** [3d29df4](https://github.com/gokayfem/glsl-studies/commit/3d29df4f72b86ef29ec46a361069c11494696918)

#### Shader `terrain-lib-27-birch-peat-upland`

- **Study** [27 birch peat upland](terrain/lib/27_birch_peat_upland.glsl)
- **Photographic reference** [Peatcuttingulsta](https://commons.wikimedia.org/wiki/File:Peatcuttingulsta.jpg) · [Wind deformation](common/WIND.md)
- **Credited creator or organization** Mike Pennington
- **First commit** [3d29df4](https://github.com/gokayfem/glsl-studies/commit/3d29df4f72b86ef29ec46a361069c11494696918)

#### Shader `terrain-lib-28-corniced-ridge`

- **Study** [28 corniced ridge](terrain/lib/28_corniced_ridge.glsl)
- **Photographic reference** [Mount Windsor Cornice2](https://commons.wikimedia.org/wiki/File:Mount_Windsor_Cornice2.jpg)
- **Credited creator or organization** Tim Gage
- **First commit** [3d29df4](https://github.com/gokayfem/glsl-studies/commit/3d29df4f72b86ef29ec46a361069c11494696918)

#### Shader `terrain-lib-29-spruce-ice-lake`

- **Study** [29 spruce ice lake](terrain/lib/29_spruce_ice_lake.glsl)
- **Photographic reference** [Aebnistettenflue entlebuch 03](https://commons.wikimedia.org/wiki/File:Aebnistettenflue_entlebuch_03.JPG)
- **Credited creator or organization** Simon Koopmann
- **First commit** [3d29df4](https://github.com/gokayfem/glsl-studies/commit/3d29df4f72b86ef29ec46a361069c11494696918)

#### Shader `terrain-lib-30-pressure-ice`

- **Study** [30 pressure ice](terrain/lib/30_pressure_ice.glsl)
- **Photographic reference** [Ridge MOSAiC](https://commons.wikimedia.org/wiki/File:Ridge_MOSAiC.jpg)
- **Credited creator or organization** Evgenii Salganik
- **First commit** [3d29df4](https://github.com/gokayfem/glsl-studies/commit/3d29df4f72b86ef29ec46a361069c11494696918)

#### Shader `terrain-lib-31-tidal-breach-cutaway`

- **Study** [31 tidal breach cutaway](terrain/lib/31_tidal_breach_cutaway.glsl)
- **Method or model it implements** Canonical `inletBed(p)` tidal marsh & ashlar sluice weir cutaway; subsurface strata & phreatic saturation curve; Beer–Lambert absorption and single-scattering suspended-sediment plume; Quilez box/cylinder/torus SDFs & tetrahedral normals; Stephen Hill ACES transform; David Hoskins hash
- **Look reference** Coastal tidal marsh sluice weir and hydraulic flume geological cutaway ([NOAA salt-marsh and tidal-creek guide](https://repository.library.noaa.gov/view/noaa/42007/noaa_42007_DS1.pdf))
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Stephen Hill, ACES](THIRD_PARTY_NOTICES.md#stephen-hill--aces-fitted-transform) · [Inigo Quilez, primitives & normals](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions)

#### Shader `terrain-lib-34-snow-ridge-patch-boundary`

- **Study** [Snow ridge crossing a patch boundary](terrain/lib/34_snow_ridge_patch_boundary.glsl)
- **Method or model it implements** Quintic $C^2$ value-noise analytic gradients (`noised` / `heightD`) blended with overhanging cornice SDF; 2:1 balanced quadtree patch and edge-stitching diagnostic overlay (`uOpen`)
- **Look reference** High-alpine wind-sculpted corniced snow ridge and sastrugi divide crossing a 2:1 LOD patch boundary (inspired by Kenny Pirman's 2:1 quadtree terrain seams and SimonDev's cross-patch normal continuity problem)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Stephen Hill, ACES fitted transform](THIRD_PARTY_NOTICES.md#stephen-hill--aces-fitted-transform) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Inigo Quilez, value noise derivatives](https://iquilezles.org/articles/morenoise/)

### Salt-marsh topology fixtures (Series IV)

#### Shader `terrain-lib-35-marsh-creek-fork`

- **Study** [Salt-marsh creek fork](terrain/lib/35_marsh_creek_fork.glsl)
- **Landform or feature** Bifurcating intertidal creek fixture (`outlet` to paired `inlet` sockets and `mudbank` divider) with C² analytic cross-sections and interior-windowed breakup noise on `[-16, +16]²` m
- **Adapted helpers** David Hoskins, Hash without Sine (`hash`, MIT); Stephen Hill, ACES fitted transform (`aces`, MIT); Inigo Quilez, quadratic smooth minimum (`smin`, MIT). See [Third-party notices](THIRD_PARTY_NOTICES.md)
- **Field reference** [NOAA salt-marsh and tidal-creek guide](https://repository.library.noaa.gov/view/noaa/42007/noaa_42007_DS1.pdf) · Companion visual target [08 tidal marsh](terrain/lib/08_tidal_marsh.glsl)

#### Shader `terrain-lib-36-marsh-blocked-levee`

- **Study** [Salt-marsh blocked levee](terrain/lib/36_marsh_blocked_levee.glsl)
- **Landform or feature** Continuous raised dry earthen levee (`+1.48` m crest) across `levee` sockets blocking drainage between `outlet` and `inlet` dead-end tidal creek basins, staying strictly dry above test and flood tides
- **Adapted helpers** David Hoskins, Hash without Sine (`hash`, MIT); Stephen Hill, ACES fitted transform (`aces`, MIT). See [Third-party notices](THIRD_PARTY_NOTICES.md)
- **Field reference** [NOAA salt-marsh and tidal-creek guide](https://repository.library.noaa.gov/view/noaa/42007/noaa_42007_DS1.pdf) · Companion visual target [08 tidal marsh](terrain/lib/08_tidal_marsh.glsl)

#### Shader `terrain-lib-37-marsh-submerged-bank`

- **Study** [Salt-marsh submerged bank](terrain/lib/37_marsh_submerged_bank.glsl)
- **Landform or feature** Intertidal ebb-tidal submerged mudbank shoal (`-0.10` m) transitioning between a narrow `inlet` channel and a broad `open-water` estuary socket alongside a continuous curved deep thalweg
- **Adapted helpers** David Hoskins, Hash without Sine (`hash`, MIT); Stephen Hill, ACES fitted transform (`aces`, MIT). See [Third-party notices](THIRD_PARTY_NOTICES.md)
- **Field reference** [NOAA salt-marsh and tidal-creek guide](https://repository.library.noaa.gov/view/noaa/42007/noaa_42007_DS1.pdf) · Companion visual target [08 tidal marsh](terrain/lib/08_tidal_marsh.glsl)

The series also used  three photographs to compare tree stands and foliage.

- Markus Säynevirta, [autumn foliage in Heinola](https://commons.wikimedia.org/wiki/File:Autumn_colours_in_Heinola%2C_Finland_%28October_2018%29.jpg).
- Ximonic, Simo Räsänen, [boreal lake and snowy relief](https://commons.wikimedia.org/wiki/File:Skjomtinden_%26_Kongsbakktinden_from_Bogen%2C_2010_September.JPG).
- kallerna, [mountain birch at Saana](https://commons.wikimedia.org/wiki/File:Betula_pubescens_subsp._tortuosa_Saana.jpg).

### Series IV — Temporal and LOD reference studies

#### Shader `terrain-lib-32-backlit-tree-stand`

- **Study** [32 backlit tree stand](terrain/lib/32_backlit_tree_stand.glsl)
- **Landform or feature** Sparse stand of three wind-sculpted upland trees on a heather-and-moorgrass slope with visible sky gaps, low golden backlight, and reference silhouette/normal/part diagnostics
- **Method and reference** Inlined spring-gust deformation from [wind deformation](common/WIND.md); benchmark silhouette and shared-lighting problem framing informed by SamG-Coder ([`SmartImposter-WebGPU`](https://github.com/SamG-Coder/SmartImposter-WebGPU) and [`LawnGrass`](https://github.com/SamG-Coder/LawnGrass)), all geometry and shading written independently in GLSL ES 3.00
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Stephen Hill, ACES fitted transform](THIRD_PARTY_NOTICES.md#stephen-hill--aces-fitted-transform)

#### Shader `terrain-lib-33-wet-slate-reed-bank`

- **Study** [33 wet slate reed bank](terrain/lib/33_wet_slate_reed_bank.glsl)
- **Landform or feature** Wet dark cleaved slate bank beside reflective water showing a bright sky break, with wind-swaying reeds crossing the reflection and temporal diagnostic views
- **Method and reference** Inlined spring-gust deformation from [wind deformation](common/WIND.md); virtual reflection hit depth diagnostic (`tPrimary + reflVirtDepth`) informed by 0beqz ([`realism-effects`](https://github.com/0beqz/realism-effects), MIT), and camera shot presets (`still`, `strafe`, `wind-only`, `disocclusion`, `cut`) informed by SamG-Coder ([`SmartImposter-WebGPU`](https://github.com/SamG-Coder/SmartImposter-WebGPU)), all geometry and shading written independently in GLSL ES 3.00
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Stephen Hill, ACES fitted transform](THIRD_PARTY_NOTICES.md#stephen-hill--aces-fitted-transform)

## Volume and interface studies

### Volume studies

The first two series use the volume rendering equation described by Matt Pharr, Wenzel Jakob and Greg Humphreys. The third uses the optical model, software or observation credited in its entry. [Series I transport](volumes/README.md#transport-in-studies-0110) · [Series II transport](volumes/README.md#studies-1120) · [Experiment sources](volumes/README.md#models-source-data-and-checks)

#### Shader `volumes-lib-01-backlit-cumulus`

- **Study** [Backlit cumulus](volumes/lib/01_backlit_cumulus.glsl)
- **Physical model or feature** Optical depth through a backlit cumulus
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-lib-02-self-shadowed-plume`

- **Study** [Self shadowed plume](volumes/lib/02_self_shadowed_plume.glsl)
- **Physical model or feature** Self-shadowing in a rising smoke plume
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-lib-03-moving-oculus`

- **Study** [Moving oculus](volumes/lib/03_moving_oculus.glsl)
- **Physical model or feature** A moving circular aperture in fog
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-lib-04-valley-inversion`

- **Study** [Valley inversion](volumes/lib/04_valley_inversion.glsl)
- **Physical model or feature** Height-dependent extinction in a valley inversion
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-lib-05-vortex-ring`

- **Study** [Vortex ring](volumes/lib/05_vortex_ring.glsl)
- **Physical model or feature** Toroidal smoke density around a thin central region
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-lib-06-slatted-window`

- **Study** [Slatted window](volumes/lib/06_slatted_window.glsl)
- **Physical model or feature** Slats casting shafts of light in fog
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-lib-07-sweeping-searchlight`

- **Study** [Sweeping searchlight](volumes/lib/07_sweeping_searchlight.glsl)
- **Physical model or feature** Scattering inside a moving, finite searchlight cone
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-lib-08-dust-devil`

- **Study** [Dust devil](volumes/lib/08_dust_devil.glsl)
- **Physical model or feature** An asymmetrically lit annular dust column
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-lib-09-underwater-shimmer`

- **Study** [Underwater shimmer](volumes/lib/09_underwater_shimmer.glsl)
- **Physical model or feature** Water shafts under a prescribed surface irradiance pattern
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-lib-10-eclipse-shadow`

- **Study** [Eclipse shadow](volumes/lib/10_eclipse_shadow.glsl)
- **Physical model or feature** An opaque sphere casting an umbra into haze
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-lib-11-crossed-aerosol-beams`

- **Study** [Crossed aerosol beams](volumes/lib/11_crossed_aerosol_beams.glsl)
- **Physical model or feature** Separate attenuated paths for two coloured beams
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-lib-12-chromatic-extinction-cells`

- **Study** [Chromatic extinction cells](volumes/lib/12_chromatic_extinction_cells.glsl)
- **Physical model or feature** Colour-dependent transmittance through overlapping cells
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-lib-13-auroral-curtain`

- **Study** [Auroral curtain](volumes/lib/13_auroral_curtain.glsl)
- **Physical model or feature** Emission from a folded auroral curtain
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-lib-14-soot-flame`

- **Study** [Soot flame](volumes/lib/14_soot_flame.glsl)
- **Physical model or feature** Thermal-colour emission and absorption in a prescribed soot plume
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-lib-15-twilight-limb`

- **Study** [Twilight limb](volumes/lib/15_twilight_limb.glsl)
- **Physical model or feature** Rayleigh scattering in the limb of an illuminated atmosphere
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · Rayleigh phase function
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-lib-16-laser-sheet-billows`

- **Study** [Laser sheet billows](volumes/lib/16_laser_sheet_billows.glsl)
- **Physical model or feature** A sheet of light cutting through scattering billows
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-lib-17-embedded-lantern`

- **Study** [Embedded lantern](volumes/lib/17_embedded_lantern.glsl)
- **Physical model or feature** A finite embedded light source inside a shell
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-lib-18-mist-against-backdrop`

- **Study** [Mist against backdrop](volumes/lib/18_mist_against_backdrop.glsl)
- **Physical model or feature** Backlighting and front lighting of overlapping mist banks
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-lib-19-shock-cells`

- **Study** [Shock cells](volumes/lib/19_shock_cells.glsl)
- **Physical model or feature** Emission from a train of jet shock cells
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-lib-20-second-scatter-cloud`

- **Study** [Second scatter cloud](volumes/lib/20_second_scatter_cloud.glsl)
- **Physical model or feature** A second-scattering integral sampled in fourteen directions
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-lib-21-dust-sheet-echo`

- **Study** [Dust sheet echo](volumes/lib/21_dust_sheet_echo.glsl)
- **Physical model or feature** Excess light-travel time across an illuminated dust sheet
- **Method, data or observation** [NASA, Hubble light echoes](https://science.nasa.gov/mission/hubble/science/science-highlights/seeing-light-echoes/)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-22-two-deck-lidar`

- **Study** [Two deck lidar](volumes/lib/22_two_deck_lidar.glsl)
- **Physical model or feature** A two-way lidar return convolved with a pulse
- **Method, data or observation** [NASA airborne cloud lidar study](https://espo.nasa.gov/casie/content/Statistics_of_Cloud_Optical_Properties_from_Airborne_Lidar_Measurements)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-23-range-gated-fog`

- **Study** [Range gated fog](volumes/lib/23_range_gated_fog.glsl)
- **Physical model or feature** Range gating by round-trip time through fog
- **Method, data or observation** [Experiment model and parameters](volumes/README.md#studies-2140)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-24-pulsating-dust-cavity`

- **Study** [Pulsating dust cavity](volumes/lib/24_pulsating_dust_cavity.glsl)
- **Physical model or feature** A periodically illuminated dust shell with different path delays
- **Method, data or observation** [NASA, Hubble light echoes](https://science.nasa.gov/mission/hubble/science/science-highlights/seeing-light-echoes/)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-25-fluorescent-dye`

- **Study** [Fluorescent dye](volumes/lib/25_fluorescent_dye.glsl)
- **Physical model or feature** Attenuated excitation and re-emission in a dye volume
- **Method, data or observation** [Experiment model and parameters](volumes/README.md#studies-2140)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-26-bioluminescent-wake`

- **Study** [Bioluminescent wake](volumes/lib/26_bioluminescent_wake.glsl)
- **Physical model or feature** Spreading and fading emission in a boat wake
- **Method, data or observation** [NOAA, marine bioluminescence](https://oceanservice.noaa.gov/facts/biolum.html)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-27-diver-colour-chart`

- **Study** [Diver colour chart](volumes/lib/27_diver_colour_chart.glsl)
- **Physical model or feature** Wavelength-dependent loss of ambient light underwater
- **Method, data or observation** [NOAA, ocean colour](https://oceanservice.noaa.gov/facts/oceanblue.html)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-28-off-axis-strobe`

- **Study** [Off axis strobe](volumes/lib/28_off_axis_strobe.glsl)
- **Physical model or feature** Backscatter in the overlap of a strobe and a viewing ray
- **Method, data or observation** [Experiment model and parameters](volumes/README.md#studies-2140)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-29-cirrus-ice-halo`

- **Study** [Cirrus ice halo](volumes/lib/29_cirrus_ice_halo.glsl)
- **Physical model or feature** Minimum deviation through hexagonal ice prisms
- **Method, data or observation** [National Weather Service, ice optics](https://www.weather.gov/arx/why_halos_sundogs_pillars)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-30-plate-crystal-sundogs`

- **Study** [Plate crystal sundogs](volumes/lib/30_plate_crystal_sundogs.glsl)
- **Physical model or feature** Refraction through preferentially oriented ice plates
- **Method, data or observation** [National Weather Service, ice optics](https://www.weather.gov/arx/why_halos_sundogs_pillars)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-31-ice-plate-light-pillar`

- **Study** [Ice plate light pillar](volumes/lib/31_ice_plate_light_pillar.glsl)
- **Physical model or feature** Specular reflection from tilted ice plates
- **Method, data or observation** [National Weather Service, ice optics](https://www.weather.gov/arx/why_halos_sundogs_pillars)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-32-lunar-corona`

- **Study** [Lunar corona](volumes/lib/32_lunar_corona.glsl)
- **Physical model or feature** Circular-aperture diffraction averaged over droplet sizes
- **Method, data or observation** [Experiment model and parameters](volumes/README.md#studies-2140)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-33-aircraft-glory`

- **Study** [Aircraft glory](volumes/lib/33_aircraft_glory.glsl)
- **Physical model or feature** Backscattering from a narrow distribution of water-droplet radii
- **Method, data or observation** [Scott Prahl, miepython 3.0.2 (phase-table generator)](https://miepython.readthedocs.io/en/latest/03a_normalization.html)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-34-fogbow-to-rainbow`

- **Study** [Fogbow to rainbow](volumes/lib/34_fogbow_to_rainbow.glsl)
- **Physical model or feature** Scattering from small and large droplet populations
- **Method, data or observation** [Scott Prahl, miepython 3.0.2 (phase-table generator)](https://miepython.readthedocs.io/en/latest/03a_normalization.html)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-35-polarized-skylight`

- **Study** [Polarized skylight](volumes/lib/35_polarized_skylight.glsl)
- **Physical model or feature** Rayleigh polarization viewed through a rotating analyzer
- **Method, data or observation** [Experiment model and parameters](volumes/README.md#studies-2140)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-36-milk-pencil-beam`

- **Study** [Milk pencil beam](volumes/lib/36_milk_pencil_beam.glsl)
- **Physical model or feature** Dipole diffusion for a pencil beam incident on milk
- **Method, data or observation** [Henrik Wann Jensen, Stephen Marschner, Marc Levoy and Pat Hanrahan, dipole diffusion model](https://graphics.stanford.edu/~srm/publications/SG01-subsurf-abstract.html)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-37-marble-relief`

- **Study** [Marble relief](volumes/lib/37_marble_relief.glsl)
- **Physical model or feature** Thickness attenuation and a finite spatial filter for lateral light spread
- **Method, data or observation** [Experiment model and parameters](volumes/README.md#studies-2140)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-38-nebula-pair`

- **Study** [Nebula pair](volumes/lib/38_nebula_pair.glsl)
- **Physical model or feature** A reflection nebula and an emitting shell
- **Method, data or observation** [European Southern Observatory, reflection and emission nebulae](https://www.eso.org/public/images/potw2340a/)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-39-zodiacal-dust-disk`

- **Study** [Zodiacal dust disk](volumes/lib/39_zodiacal_dust_disk.glsl)
- **Physical model or feature** Sunlight scattered by a flattened interplanetary dust disk
- **Method, data or observation** [European Southern Observatory, zodiacal light and airglow](https://www.hq.eso.org/public/images/potw1614a/)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-40-night-limb-airglow`

- **Study** [Night limb airglow](volumes/lib/40_night_limb_airglow.glsl)
- **Physical model or feature** Line-of-sight emission from two airglow layers
- **Method, data or observation** [European Southern Observatory, zodiacal light and airglow](https://www.hq.eso.org/public/images/potw1614a/)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-lib-41-sparse-fog-sun-shaft`

- **Study** [Sparse fog sun shaft](volumes/lib/41_sparse_fog_sun_shaft.glsl)
- **Physical model or feature** Standalone analytical sparse participating medium: collimated sun shaft crossing two narrow curling fog strands separated by a strictly zero-density empty gap, with an optical-depth diagnostic view (`uOpen >= 0.5`)
- **Method, data or observation** [Pharr, Jakob and Humphreys, volume transport](https://pbr-book.org/4ed/Light_Transport_II_Volume_Rendering/The_Equation_of_Transfer) · [Henyey and Greenstein, phase function (PBRT)](https://pbr-book.org/4ed/Volume_Scattering/Phase_Functions) · [Jarzynski and Olano, `pcg3d` hash (JCGT 2020)](https://jcgt.org/published/0009/03/02/) · [Inigo Quilez, gradient noise](https://iquilezles.org/articles/gradientnoise/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Jarzynski and Olano, `pcg3d` hash](THIRD_PARTY_NOTICES.md#mark-jarzynski-and-marc-olano--pcg3d-hash)

### Interface studies

All ten scenes use a shared Snell–Fresnel dielectric renderer. Their table caustics estimate irradiance from the density of transmitted light packets, following Henrik Wann Jensen’s photon-mapping principle. [Dielectric transport](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) · [Jensen, photon mapping](https://graphics.stanford.edu/~henrik/papers/ewr7/ewr7.html) · [Implementation notes](interfaces/README.md)

#### Shader `interfaces-lib-01-half-filled-tumbler`

- **Study** [Half filled tumbler](interfaces/lib/01_half_filled_tumbler.glsl)
- **Optical feature** Air, glass and water paths across the lip and waterline
- **Methods and physical reference** [Pharr, Jakob and Humphreys, dielectric transport](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) · [John W. M. Bush, wall meniscus](https://ocw.mit.edu/courses/18-357-interfacial-phenomena-fall-2010/04759cfc15c79928ca9f72a18b3864dd_MIT18_357F10_lec_all.pdf) · [IAPWS, water index](https://iapws.org/technical-guidance/release/Rindex)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-lib-02-oil-over-water`

- **Study** [Oil over water](interfaces/lib/02_oil_over_water.glsl)
- **Optical feature** Selective absorption in an oil layer above water
- **Methods and physical reference** [Pharr, Jakob and Humphreys, dielectric transport](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) · [John W. M. Bush, wall meniscus](https://ocw.mit.edu/courses/18-357-interfacial-phenomena-fall-2010/04759cfc15c79928ca9f72a18b3864dd_MIT18_357F10_lec_all.pdf) · [IAPWS, water index](https://iapws.org/technical-guidance/release/Rindex)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-lib-03-entrained-bubbles`

- **Study** [Entrained bubbles](interfaces/lib/03_entrained_bubbles.glsl)
- **Optical feature** Reversed index transitions at submerged air bubbles
- **Methods and physical reference** [Pharr, Jakob and Humphreys, dielectric transport](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) · [John W. M. Bush, wall meniscus](https://ocw.mit.edu/courses/18-357-interfacial-phenomena-fall-2010/04759cfc15c79928ca9f72a18b3864dd_MIT18_357F10_lec_all.pdf) · [IAPWS, water index](https://iapws.org/technical-guidance/release/Rindex)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-lib-04-fluted-crystal`

- **Study** [Fluted crystal](interfaces/lib/04_fluted_crystal.glsl)
- **Optical feature** Refraction and focusing by an outer wall with fourteen flutes
- **Methods and physical reference** [Pharr, Jakob and Humphreys, dielectric transport](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) · [John W. M. Bush, wall meniscus](https://ocw.mit.edu/courses/18-357-interfacial-phenomena-fall-2010/04759cfc15c79928ca9f72a18b3864dd_MIT18_357F10_lec_all.pdf) · [IAPWS, water index](https://iapws.org/technical-guidance/release/Rindex)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-lib-05-submerged-lens`

- **Study** [Submerged lens](interfaces/lib/05_submerged_lens.glsl)
- **Optical feature** A submerged biconvex inclusion with a higher refractive index
- **Methods and physical reference** [Pharr, Jakob and Humphreys, dielectric transport](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) · [John W. M. Bush, wall meniscus](https://ocw.mit.edu/courses/18-357-interfacial-phenomena-fall-2010/04759cfc15c79928ca9f72a18b3864dd_MIT18_357F10_lec_all.pdf) · [IAPWS, water index](https://iapws.org/technical-guidance/release/Rindex)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-lib-06-inverted-air-bell`

- **Study** [Inverted air bell](interfaces/lib/06_inverted_air_bell.glsl)
- **Optical feature** A trapped air pocket and an internal waterline in a glass dome
- **Methods and physical reference** [Pharr, Jakob and Humphreys, dielectric transport](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) · [John W. M. Bush, wall meniscus](https://ocw.mit.edu/courses/18-357-interfacial-phenomena-fall-2010/04759cfc15c79928ca9f72a18b3864dd_MIT18_357F10_lec_all.pdf) · [IAPWS, water index](https://iapws.org/technical-guidance/release/Rindex)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-lib-07-dye-cuvette`

- **Study** [Dye cuvette](interfaces/lib/07_dye_cuvette.glsl)
- **Optical feature** Path-length-dependent dye absorption between parallel walls
- **Methods and physical reference** [Pharr, Jakob and Humphreys, dielectric transport](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) · [John W. M. Bush, wall meniscus](https://ocw.mit.edu/courses/18-357-interfacial-phenomena-fall-2010/04759cfc15c79928ca9f72a18b3864dd_MIT18_357F10_lec_all.pdf)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-lib-08-ripple-dish`

- **Study** [Ripple dish](interfaces/lib/08_ripple_dish.glsl)
- **Optical feature** Time-varying refraction by two interfering surface ripples
- **Methods and physical reference** [Pharr, Jakob and Humphreys, dielectric transport](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) · [John W. M. Bush, wall meniscus](https://ocw.mit.edu/courses/18-357-interfacial-phenomena-fall-2010/04759cfc15c79928ca9f72a18b3864dd_MIT18_357F10_lec_all.pdf) · [IAPWS, water index](https://iapws.org/technical-guidance/release/Rindex)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-lib-09-pendant-drop`

- **Study** [Pendant drop](interfaces/lib/09_pendant_drop.glsl)
- **Optical feature** A water neck and drop acting as a refracting surface
- **Methods and physical reference** [Pharr, Jakob and Humphreys, dielectric transport](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission) · [IAPWS, water index](https://iapws.org/technical-guidance/release/Rindex)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-lib-10-dispersive-prism`

- **Study** [Dispersive prism](interfaces/lib/10_dispersive_prism.glsl)
- **Optical feature** Three representative refractive indices splitting a transmitted beam
- **Methods and physical reference** [Pharr, Jakob and Humphreys, dielectric transport](https://pbr-book.org/4ed/Reflection_Models/Specular_Reflection_and_Transmission)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

## Study reference index

These studies follow the first 150 subjects in the project’s GLSL study union list. Gökay Aydoğan directed the collection with OpenAI Codex implementation assistance. The references identify the people, institutions and works that informed a visible feature. Each entry credits the helpers used in that shader. [First 50 studies](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b) · [Next 50 studies](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b) · [Revision of studies 1–100](https://github.com/gokayfem/glsl-studies/commit/24be72aad01280892bada92e13dae79c1c6fd744)

### Mechanical parts

#### Shader `mechanical-lib-01-mating-screw-threads`

- **Study** [Mating screw threads](mechanical/lib/01_mating_screw_threads.glsl)
- **Feature and reference** Bronze nut and steel screw proportions in the cutaway coupling. [Thomson lead screws](https://www.thomsonlinear.com/downloads/screws/Lead_Screws_cten.pdf)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `mechanical-lib-02-involute-gear-pair`

- **Study** [Involute gear pair](mechanical/lib/02_involute_gear_pair.glsl)
- **Feature and reference** Shared pitch and the tooth contact along the line of action. [KHK gear fundamentals](https://khkgears.net/wp-content/uploads/2015/10/gearabc_a1.pdf)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `mechanical-lib-03-ratchet-and-pawl`

- **Study** [Ratchet and pawl](mechanical/lib/03_ratchet_and_pawl.glsl)
- **Feature and reference** Pawl pivot and locking flank in the mechanism drawing. [Henry T. Brown, *Five Hundred and Seven Mechanical Movements*, no. 225](https://507movements.com/mm_225.html)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `mechanical-lib-04-roller-chain-links`

- **Study** [Roller-chain links](mechanical/lib/04_roller_chain_links.glsl)
- **Feature and reference** Plate, bush, roller and pin assembly order. [Tsubaki roller-chain guide](https://tsubaki.eu/assets/Installation%20and%20Maintenance%20Guide_ENG%20logo.pdf)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `mechanical-lib-05-toothed-timing-belt`

- **Study** [Toothed timing belt](mechanical/lib/05_toothed_timing_belt.glsl)
- **Feature and reference** Belt pitch, pulley engagement and tensile cord. [Gates PowerGrip drive design manual](https://www.gates.com/content/dam/documents-library/catalogs/powergrip-gt3-drive-design-manual-en.pdf)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `mechanical-lib-06-closed-end-compression-spring`

- **Study** [Closed-end compression spring](mechanical/lib/06_closed_end_compression_spring.glsl)
- **Feature and reference** Closed end turns and ground seating faces. [Lee Spring heavy-duty series](https://www.leespring.com/learn-about-heavy-duty-springs) · [Lee Spring, ground ends](https://www.leespring.com/squareness-parallelism-grinding)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `mechanical-lib-07-caged-ball-bearing`

- **Study** [Caged ball bearing](mechanical/lib/07_caged_ball_bearing.glsl)
- **Feature and reference** Raceway cross-section and riveted cage halves. [NSK deep-groove bearings](https://www.nsk.com/content/dam/nsk/am/en_us/documents/bearings-americas/Deep-Groove-Ball-Bearings.pdf) · [SKF riveted cages](https://cdn.skfmediahub.skf.com/api/public/0901d196802809de/pdf_preview_medium/0901d196802809de_pdf_preview_medium.pdf)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `mechanical-lib-08-universal-joint`

- **Study** [Universal joint](mechanical/lib/08_universal_joint.glsl)
- **Feature and reference** Outside snap rings, bearing cups and perpendicular trunnions. [Spicer U-joint identification drawings](https://spicerparts.com/resources/measuring-u-joints)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `mechanical-lib-09-telescoping-tube-with-collar`

- **Study** [Telescoping tube with collar](mechanical/lib/09_telescoping_tube_with_collar.glsl)
- **Feature and reference** Ferrule, tightening nut and split compression collet. [DragonPlate telescoping collet](https://dragonplate.com/telescoping-collet-set-connects-10-id-to-1125-id)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `mechanical-lib-10-cam-and-follower`

- **Study** [Cam and follower](mechanical/lib/10_cam_and_follower.glsl)
- **Feature and reference** Roller outer ring in contact with the cam. [THK cam followers](https://www.thk.com/us/en/products/other_rotary_guides/cam_follower/)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `mechanical-lib-11-interleaved-hinge-knuckles`

- **Study** [Interleaved hinge knuckles](mechanical/lib/11_interleaved_hinge_knuckles.glsl)
- **Feature and reference** Hinge pin passing through alternating knuckles, with countersunk leaf fasteners. [SIMONSWERK hinge fittings](https://www.simonswerk.com/en/service/technical-information/fitting-features)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

### Construction, joinery and masonry

#### Shader `construction-lib-01-dovetail-joint`

- **Study** [Dovetail joint](construction/lib/01_dovetail_joint.glsl)
- **Feature and reference** Through tails, end pins and the slope of the dovetail. [Tim Rousseau, Center for Furniture Craftsmanship](https://www.rockler.com/learn/how-to-hand-cut-through-dovetails-video-by-cfc)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-02-mortise-and-tenon`

- **Study** [Mortise and tenon](construction/lib/02_mortise_and_tenon.glsl)
- **Feature and reference** Tenon shoulders and the offset bore for the drawbored peg. [Randall Maxey, mortise and tenon](https://woodworkersinstitute.com/mortise-and-tenon-joint/) · [Vic Tesolin, drawboring](https://woodworkersinstitute.com/drawbore-mortise-and-tenons/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-03-scarf-joint`

- **Study** [Scarf joint](construction/lib/03_scarf_joint.glsl)
- **Feature and reference** Stopped bearing faces, raised table and cross wedges. [Jim Rogers, Timber Frame HQ](https://timberframehq.com/stop-splayed-tabled-scarf/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-04-tongue-and-groove-boards`

- **Study** [Tongue-and-groove boards](construction/lib/04_tongue_and_groove_boards.glsl)
- **Feature and reference** Matching tongue and groove cut into opposite board edges. [Randall Maxey, tongue-and-groove joint](https://woodworkersinstitute.com/tongue-and-groove-joint/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-05-exposed-plywood-plies`

- **Study** [Exposed plywood plies](construction/lib/05_exposed_plywood_plies.glsl)
- **Feature and reference** Bent plywood shell and alternating veneer grain in its cut edge. [Artek bent plywood](https://www.artek.fi/en/products/armchair-42) · [Douglas Coates, photographs by John Bullar](https://woodworkersinstitute.com/the-mechanics-of-joinery-part-one/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-06-lapped-corrugated-sheet`

- **Study** [Lapped corrugated sheet](construction/lib/06_lapped_corrugated_sheet.glsl)
- **Feature and reference** Side-lap width, crest fasteners and support below the sheets. [LYSAGHT, CUSTOM ORB installation guide](https://cdn.dcs.lysaght.com/download/custom-orb-and-custom-blue-orb-brochure)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-07-standing-seam-metal-fold`

- **Study** [Standing-seam metal fold](construction/lib/07_standing_seam_metal_fold.glsl)
- **Feature and reference** Double-lock fold and concealed cleat on continuous decking. [VMZINC, double lock on a nail base](https://www.vmzinc.com/en-us/standing-seam-on-a-nail-base) · [VMZINC technical drawings](https://www.vmzinc.com/en-us/technical-support/technical-drawings)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-08-flemish-brick-bond`

- **Study** [Brick bond with recessed mortar, including Flemish bond](construction/lib/08_flemish_brick_bond.glsl)
- **Feature and reference** Full-depth headers alternating with stretchers across offset courses. [Brick Industry Association, Technical Note 30](https://www.gobrick.com/media/file/30-bonds-and-patterns-in-brickwork.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-09-wedge-shaped-arch-stones`

- **Study** [Wedge-shaped arch stones](construction/lib/09_wedge_shaped_arch_stones.glsl)
- **Feature and reference** Radial bed joints between voussoirs and bearing at the spring line. [Brick Industry Association, Technical Note 31](https://www.gobrick.com/media/file/31-brick-masonry-arches.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-10-overlapping-slate-shingles`

- **Study** [Overlapping slate shingles](construction/lib/10_overlapping_slate_shingles.glsl)
- **Feature and reference** Split slate lamination, edge thickness and grey face. [CUPA PIZARRAS](https://www.cupapizarras.com/int/natural-slate-roofing/slates/cupa2/)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-11-lead-strips-joining-stained-glass`

- **Study** [Lead strips joining stained glass](construction/lib/11_lead_strips_joining_stained_glass.glsl)
- **Feature and reference** Lead came, soldered intersections and painted details in the glass. [Victoria and Albert Museum](https://www.vam.ac.uk/articles/stained-glass-an-introduction)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-12-dry-stone-wall`

- **Study** [Dry-stone wall](construction/lib/12_dry_stone_wall.glsl)
- **Feature and reference** Bearing stones, staggered joints, packing and coping. [The Stone Trust](https://thestonetrust.org/resource-information/how-to/)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-13-clay-roof-tiles`

- **Study** [Clay roof tiles](construction/lib/13_clay_roof_tiles.glsl)
- **Feature and reference** Separate pan and cover tiles at the exposed eave. [Ludowici installation manual](https://ludowici.com/wp-content/uploads/LRT-435-Ludowici-Barrel-Tile-Installation-Manual.pdf)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-14-cobblestones`

- **Study** [Cobblestones](construction/lib/14_cobblestones.glsl)
- **Feature and reference** Porphyry colour and curved sett courses. [CED Stone](https://www.cedstone.co.uk/landscape/product-range/setts-italian-porphyry)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `construction-lib-15-glass-curtain-wall`

- **Study** [Glass curtain wall](construction/lib/15_glass_curtain_wall.glsl)
- **Feature and reference** Captured mullions, gaskets and perimeter pressure plates. [Kawneer 1600 SS](https://www.kawneer.com/products/curtain-wall/1600-ss-curtain-wall-system/)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

### Textiles

#### Shader `textiles-lib-01-stockinette-knit-loops`

- **Study** [Stockinette knit loops](textiles/lib/01_stockinette_knit_loops.glsl)
- **Feature and reference** V-shaped knit face and live stitches. [Craft Yarn Council, fig. 19, diagram courtesy of Leisure Arts](https://www.craftyarncouncil.com/files/DiscoverPDFs/017_KStSt.pdf)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-02-cable-knit-crossings`

- **Study** [Cable-knit crossings](textiles/lib/02_cable_knit_crossings.glsl)
- **Feature and reference** Two-over-two cable crossing above a reverse-stockinette ground. [Knit Picks](https://blog.knitpicks.com/podcast-283-cable-couture/)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-03-crochet-chain`

- **Study** [Crochet chain](textiles/lib/03_crochet_chain.glsl)
- **Feature and reference** One loop drawn through the preceding loop. [MIT Center for Bits and Atoms](https://akaspar.pages.cba.mit.edu/textiles-recitation/background.html)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-04-bobbin-lace-junctions`

- **Study** [Bobbin-lace junctions](textiles/lib/04_bobbin_lace_junctions.glsl)
- **Feature and reference** Thread pairs, pin positions and cross–twist–cross junctions. [Gertrude Whiting, lace sampler. Elena Naomi Kanagy-Loux, The Metropolitan Museum of Art, collection essay](https://www.metmuseum.org/perspectives/gertrude-whiting-bobbin-lace-sampler)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-05-terry-cloth-loop-pile`

- **Study** [Terry-cloth loop pile](textiles/lib/05_terry_cloth_loop_pile.glsl)
- **Feature and reference** Raised pile loops above a woven ground. [CottonWorks](https://cottonworks.com/encyclopedia-item/pile-fabric/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-06-satin-stitch-embroidery-following-a-contour`

- **Study** [Satin-stitch embroidery following a contour](textiles/lib/06_satin_stitch_embroidery_following_a_contour.glsl)
- **Feature and reference** Satin stitches changing direction around a leaf. [Royal School of Needlework](https://rsnstitchbank.org/stitch/turned-satin-stitch)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-07-zipper-teeth-and-slider`

- **Study** [Zipper teeth and slider](textiles/lib/07_zipper_teeth_and_slider.glsl)
- **Feature and reference** Element rows entering the slider’s Y-shaped channel. [YKK’s construction diagrams](https://www.ykk.com/english/ykk/tech/01.html)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-08-two-thread-lockstitch-seam`

- **Study** [Two-thread lockstitch seam](textiles/lib/08_two_thread_lockstitch_seam.glsl)
- **Feature and reference** Needle and bobbin threads interlocking between the two plies. [American & Efird’s seam guide](https://www.amefird.com/wp-content/uploads/2010/01/seam_quality_defects.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-09-quilted-batting-between-stitches`

- **Study** [Quilted batting between stitches](textiles/lib/09_quilted_batting_between_stitches.glsl)
- **Feature and reference** Layer order and changes in loft near the quilting seam. [The Quilters’ Guild](https://www.quiltersguild.org.uk/pages/quilt-making-faq/layering-your-quilt)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-10-woven-selvedge`

- **Study** [Woven selvedge](textiles/lib/10_woven_selvedge.glsl)
- **Feature and reference** Weft turning around the last warp yarn. [Canadian Conservation Institute’s illustrated textile guide](https://www.canada.ca/en/conservation-institute/services/preventive-conservation-guidelines-collections/textiles-costumes.html)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-11-unraveling-knit-with-a-dropped-stitch`

- **Study** [Unraveling knit with a dropped stitch](textiles/lib/11_unraveling_knit_with_a_dropped_stitch.glsl)
- **Feature and reference** Slack ladder rungs above the dropped live loop. [Brooklyn Tweed’s dropped-stitch demonstration](https://brooklyntweed.com/pages/how-to-knit-dropped-stitch-video-tutorial)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-12-velvet`

- **Study** [Velvet](textiles/lib/12_velvet.glsl)
- **Feature and reference** Pile direction and the reversed sheen of a pressure mark. [Kvadrat’s velours handling notes](https://www.kvadrat.dk/en/products/upholstery/8076-byram)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-13-corduroy`

- **Study** [Corduroy](textiles/lib/13_corduroy.glsl)
- **Feature and reference** Cut floats and lengthwise wales. [CottonWorks](https://cottonworks.com/encyclopedia-item/corduroy/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-14-chainmail`

- **Study** [Chainmail](textiles/lib/14_chainmail.glsl)
- **Feature and reference** Four-in-one mail with alternating solid and riveted rows. [Metropolitan Museum’s Mamluk or Ottoman mail shirt](https://resources.metmuseum.org/resources/metpublications/pdf/Islamic_Arms_and_Armor_in_The_Metropolitan_Museum_of_Art.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `textiles-lib-15-sequins`

- **Study** [Sequins](textiles/lib/15_sequins.glsl)
- **Feature and reference** Central holes, cup shape and sewing order of overlapping sequins. [Royal School of Needlework](https://rsnstitchbank.org/ajax/modal_stitchbasic/spangles-held-on-with-purls-goldwork)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

### Wear, deposits and ageing

#### Shader `wear-lib-01-directional-scuff-scratches`

- **Study** [Directional scuff scratches](wear/lib/01_directional_scuff_scratches.glsl)
- **Feature and reference** Groove floor and displaced lips in single-grit scratch cross-sections. [Science of Sharp, single-grit electron micrographs and cross-sections](https://scienceofsharp.com/2019/10/02/grit-scratches-and-sub-surface-damage-part-1/)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `wear-lib-02-contact-wear-on-handled-high-spots`

- **Study** [Contact wear on handled high spots](wear/lib/02_contact_wear_on_handled_high_spots.glsl)
- **Feature and reference** Polished brass high points above recessed patina. [Canadian Conservation Institute](https://www.canada.ca/en/conservation-institute/services/conservation-preservation-publications/canadian-conservation-institute-notes/care--brass-copper.html)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `wear-lib-03-fretting-marks-around-a-joint`

- **Study** [Fretting marks around a joint](wear/lib/03_fretting_marks_around_a_joint.glsl)
- **Feature and reference** Oxide and circumferential damage at a loaded contact. [SKF bearing failure guide, pp. 71–72](https://cdn.skfmediahub.skf.com/api/public/093168a92d25cc46/pdf_preview_medium/14219_3_EN_-_Bearing_failures_LOW_pdf_preview_medium.pdf)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `wear-lib-04-pitting-corrosion`

- **Study** [Pitting corrosion](wear/lib/04_pitting_corrosion.glsl)
- **Feature and reference** Pit mouths, recessed floors and localized cavities. [AMPP’s description of localized cavities](https://www.ampp.org/technical-research/impact/corrosion-basics/group-1/eight-forms-of-corrosion)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `wear-lib-05-copper-verdigris-runoff`

- **Study** [Copper verdigris runoff](wear/lib/05_copper_verdigris_runoff.glsl)
- **Feature and reference** Runoff trails below a weathered copper outlet. [Copper Development Association](https://archive.copper.org/applications/architecture/water_runoff_overview.php)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `wear-lib-06-salt-efflorescence-on-masonry`

- **Study** [Salt efflorescence on masonry](wear/lib/06_salt_efflorescence_on_masonry.glsl)
- **Feature and reference** Crystalline salt deposited on porous masonry. [Brick Industry Association Technical Note 23A](https://www.gobrick.com/media/file/23a-tn23a.pdf)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `wear-lib-07-hard-water-rings`

- **Study** [Hard-water rings](wear/lib/07_hard_water_rings.glsl)
- **Feature and reference** Mineral rings left by evaporating tap-water drops. [X. Li, A. R. Sanderson, S. S. Allen and R. H. Lahr, tap-water deposits](https://pubs.rsc.org/en/content/articlehtml/2020/an/c9an01624d)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `wear-lib-08-greasy-fingerprint-ridges`

- **Study** [Greasy fingerprint ridges](wear/lib/08_greasy_fingerprint_ridges.glsl)
- **Feature and reference** Ridge endings and bifurcations in a deposited fingerprint. [Will Chapman et al., NIST friction-ridge guidance](https://nvlpubs.nist.gov/nistpubs/specialpublications/nist.sp.1151.pdf)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `wear-lib-09-rain-cleaned-tracks-through-dust`

- **Study** [Rain-cleaned tracks through dust](wear/lib/09_rain_cleaned_tracks_through_dust.glsl)
- **Feature and reference** Cleared paths along a rolling drop’s track through dust. [Ghassan Abdelmagid et al., rolling-drop dust removal](https://pmc.ncbi.nlm.nih.gov/articles/PMC9060284/)
- **First commit** [1fbd084](https://github.com/gokayfem/glsl-studies/commit/1fbd084161a8014f08fa13da32fdef03c774af6b)

#### Shader `wear-lib-10-soot-spreading-above-a-vent`

- **Study** [Soot spreading above a vent](wear/lib/10_soot_spreading_above_a_vent.glsl)
- **Feature and reference** Dark deposits above the vent. [Joseph W. Lstiburek, Building Science Corporation, *Up in Smoke*](https://buildingscience.com/sites/default/files/document/bsi-114_up_in_smoke_c.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `wear-lib-11-lint-trapped-along-a-seam`

- **Study** [Lint trapped along a seam](wear/lib/11_lint_trapped_along_a_seam.glsl)
- **Feature and reference** Loose fibres accumulating at a fabric seam. [CottonWorks, *Understanding and Overcoming Pilling*](https://cottonworks.com/wp-content/uploads/2021/08/Fabric-Defects-101-Understanding-Overcoming-Pilling.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `wear-lib-12-rust-spread`

- **Study** [Rust spread](wear/lib/12_rust_spread.glsl)
- **Feature and reference** Changes from intact finish to exposed, corroded metal. [Canadian Conservation Institute, *Caring for metal objects*](https://www.canada.ca/en/conservation-institute/services/preventive-conservation/guidelines/metal-objects.html)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `wear-lib-13-lichen-growth`

- **Study** [Lichen growth](wear/lib/13_lichen_growth.glsl)
- **Feature and reference** Crustose islands on exposed rock. [Melissa Hutchison, field photographs, New Zealand Plant Conservation Network species account](https://www.nzpcn.org.nz/site/assets/files/0/57/703/rhizocarpon-geographicum-subsp-geographicum.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `wear-lib-14-melting`

- **Study** [Melting](wear/lib/14_melting.glsl)
- **Feature and reference** Air bubbles visible inside melting ice. [Meagan Wengrove and colleagues, experiments reported by Steve Lundeberg at Oregon State](https://news.oregonstate.edu/news/bursting-air-bubbles-may-play-key-role-how-glacier-ice-melts-oregon-state-research-suggests)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `wear-lib-15-charring-front`

- **Study** [Charring front](wear/lib/15_charring_front.glsl)
- **Feature and reference** Retained wood anatomy and shrinkage cracks at the advancing char front. [USDA Forest Products Laboratory, chapter 5](https://www.fpl.fs.usda.gov/documnts/fplgtr/fpl_gtr299.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `wear-lib-16-water-staining`

- **Study** [Water staining](wear/lib/16_water_staining.glsl)
- **Feature and reference** Damp discoloration and drying marks on plaster. [Hillingdon’s damp fact sheet](https://www.hillingdon.gov.uk/media/11849/Mould-and-moisture-factfile/pdf/1214265_Condensation_and_damp_leaflet_WEB.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

### Liquid behavior and water surfaces

#### Shader `liquids-lib-01-impact-splash-crown`

- **Study** [Impact splash crown](liquids/lib/01_impact_splash_crown.glsl)
- **Feature and reference** Raised rim and ligaments during the opening of an impact crown. [C. R. Constante-Amores et al., *Anatomy of a Crown Splash*, APS poster](https://assets.gfm.aps.org/64ff2e12199e4c1bbe72580c/poster/original/GFM_2023.pdf) · [Author credits and poster record](https://gfm.aps.org/meetings/dfd-2023/64ff2e12199e4c1bbe72580c)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-02-expanding-capillary-wave-packet`

- **Study** [Expanding capillary-wave packet](liquids/lib/02_expanding_capillary_wave_packet.glsl)
- **Feature and reference** Radial capillary crests in a dispersing wave packet. [Bacot et al., water-bath experiment](https://blog.espci.fr/aeddi/files/2014/06/1510.01277.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-03-coalescing-droplet-neck`

- **Study** [Coalescing droplet neck](liquids/lib/03_coalescing_droplet_neck.glsl)
- **Feature and reference** Rising neck between two sessile drops. [Hernández-Sánchez et al., side-view experiments](https://ris.utwente.nl/ws/files/6663069/PRL109_2012_e184502.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-04-rivulet-splitting-around-an-obstacle`

- **Study** [Rivulet splitting around an obstacle](liquids/lib/04_rivulet_splitting_around_an_obstacle.glsl)
- **Feature and reference** Meandering rivulets on an inclined wetting surface. [Adrian Daerr, wetting experiments](https://labo.msc.u-paris.fr/~daerr/research/wetting.html)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-05-pinned-drop-slipping-down-a-surface`

- **Study** [Pinned drop slipping down a surface](liquids/lib/05_pinned_drop_slipping_down_a_surface.glsl)
- **Feature and reference** Pinned rear cusp and the footprint of a sliding drop. [Adrian Daerr, drop and leaf photographs](https://labo.msc.u-paris.fr/~daerr/research/wetting.html) · [Nolwenn Le Grand, Adrian Daerr and Laurent Limat, sliding-drop measurements](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/abs/shape-and-motion-of-drops-sliding-down-an-inclined-plane/7AEF7AF42BC3311BB42A193FE6F44FE5)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-06-capillary-bridge-between-solids`

- **Study** [Capillary bridge between solids](liquids/lib/06_capillary_bridge_between_solids.glsl)
- **Feature and reference** Liquid waist and wetting lines between two spherical solids. [Timothy P. Farmer and James C. Bird, fig. 1](https://www.bu.edu/fluidlab/files/2016/01/Asymmetric-capillary-bridges-between-contacting-spheres.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-07-kelvin-ship-wake-behind-a-moving-point`

- **Study** [Kelvin ship wake behind a moving point](liquids/lib/07_kelvin_ship_wake_behind_a_moving_point.glsl)
- **Feature and reference** Relative directions of transverse and divergent wake crests. [NUS Centre for Remote Imaging](https://crisp.nus.edu.sg/~research/shipwakes/shipwakes.htm)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-08-shoreline-swash-and-retreat`

- **Study** [Shoreline swash and retreat](liquids/lib/08_shoreline_swash_and_retreat.glsl)
- **Feature and reference** Cross-shore motion of the runup front and the retreating waterline. [USGS Sand Key CoastCam](https://www.usgs.gov/data/usgs-coastcam-sand-key-florida-timestack-imagery-and-coordinate-data)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-09-circular-hydraulic-jump`

- **Study** [Circular hydraulic jump](liquids/lib/09_circular_hydraulic_jump.glsl)
- **Feature and reference** Thin inner film and abrupt circular rise into the roller. [F. Celestini, R. Kofman and J. Rajchenbach, APS gallery experiment](https://engage.aps.org/dfd/resources/virtual-pressroom/2010-pressroom/2010-image-gallery/image-descriptions-2010)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-10-liquid-sheet-breaking-into-ligaments`

- **Study** [Liquid sheet breaking into ligaments](liquids/lib/10_liquid_sheet_breaking_into_ligaments.glsl)
- **Feature and reference** Shape of the impinging jets and breakup of their sheet into ligaments. [Neil S. Rodrigues, Jian Gao, Jun Chen and Paul E. Sojka, APS gallery images](https://engage.aps.org/dfd/resources/virtual-pressroom/2014-pressroom/2014-image-gallery/image-descriptions-2014) · [NASA impingement diagram](https://ntrs.nasa.gov/api/citations/19950017225/downloads/19950017225.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-11-draining-vortex-funnel`

- **Study** [Draining vortex funnel](liquids/lib/11_draining_vortex_funnel.glsl)
- **Feature and reference** Air-core shape and inward-turning dye in a draining vortex. [DTU vortex experiments](https://physics.dtu.dk/research/sections/fluids/research-groups/complex-motion-in-fluids/research/instabilities)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-12-deep-water-swell`

- **Study** [Deep-water swell](liquids/lib/12_deep_water_swell.glsl)
- **Feature and reference** Long swell crests and a floating object as a scale cue. [Woods Hole Oceanographic Institution](https://www.whoi.edu/ocean-learning-hub/ocean-facts/what-causes-ocean-waves/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)
- **Local refinement** Elevation bounds, cloud masking and an optional three-second swell cycle.

#### Shader `liquids-lib-13-shore-break`

- **Study** [Shore break](liquids/lib/13_shore_break.glsl)
- **Feature and reference** Overturning lip, air cavity and splash placement near impact. [Martin Erinin, Chang Liu, Xinan Liu, Wouter Mostert, Luc Deike and James Duncan, APS breaker profiles](https://gfm.aps.org/meetings/dfd-2023/6511c170199e4c13335f635a) · [M. A. Erinin et al., plunging-breaker sequence](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/plunging-breakers-part-2-droplet-generation/81DF5A0E35A738127B5F4FB7413F126C)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-14-rain-rings-on-a-pond`

- **Study** [Rain rings on a pond](liquids/lib/14_rain_rings_on_a_pond.glsl)
- **Feature and reference** Short impact disturbance and the outward propagation of rain rings. [Liu et al., figures 5–6](https://agupubs.onlinelibrary.wiley.com/doi/full/10.1002/2015JC010975)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `liquids-lib-15-river-riffle-over-cobbles`

- **Study** [River riffle over cobbles](liquids/lib/15_river_riffle_over_cobbles.glsl)
- **Feature and reference** Water depth, substrate and standing waves at a riffle. [River Habitat Survey field manual, section C](https://www.riverhabitatsurvey.org/RHSfiles/RHSmanual/SectionCRifflesPoolsPointBars.html)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)
- **Local refinement** Layer height bounds and a periodic downstream flow option.

### Snow and ice formations

#### Shader `ice-lib-01-ribbed-icicle-growth`

- **Study** [Ribbed icicle growth](ice/lib/01_ribbed_icicle_growth.glsl)
- **Feature and reference** Transverse ripples on natural and laboratory icicles. [Chen and Morris, figure 1](https://www.physics.utoronto.ca/nonlinear/preprints/CM13.pdf) · [University of Toronto Icicle Atlas](https://www.physics.utoronto.ca/Icicle_Atlas/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `ice-lib-02-windward-rime-accretion`

- **Study** [Windward rime accretion](ice/lib/02_windward_rime_accretion.glsl)
- **Feature and reference** Windward shrimp-tail feathers on Mount Zao. [Podolskiy et al., figure 1](https://doi.org/10.1029/2011JD017042)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `ice-lib-03-clear-glaze-around-a-wire`

- **Study** [Clear glaze around a wire](ice/lib/03_clear_glaze_around_a_wire.glsl)
- **Feature and reference** Clear ice and irregular projections around a conductor. [Robert J. Shaw, NASA TM-83562, fig. 8](https://ntrs.nasa.gov/api/citations/19840012422/downloads/19840012422.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `ice-lib-04-needle-ice-lifting-soil`

- **Study** [Needle ice lifting soil](ice/lib/04_needle_ice_lifting_soil.glsl)
- **Feature and reference** Needle bundles joining a freezing front to its lifted soil cap. [HopsonRoad, original field photograph](https://commons.wikimedia.org/wiki/File:Anatomy_of_a_Frost_Heave-Numbered.jpg)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `ice-lib-05-buried-ice-lenses`

- **Study** [Buried ice lenses](ice/lib/05_buried_ice_lenses.glsl)
- **Feature and reference** Bands of segregated ice in Taber’s cylindrical silt specimen. [Stephen Taber’s specimen photograph, reproduced by Rempel, Wettlaufer and Worster, fig. 2](https://pages.uoregon.edu/rempel/jfm04re.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `ice-lib-06-pancake-ice-with-raised-rims`

- **Study** [Pancake ice with raised rims](ice/lib/06_pancake_ice_with_raised_rims.glsl)
- **Feature and reference** Raised rims and a mixture of separate and joined Weddell Sea floes. [Mario Hoppmann, EGU Imaggeo](https://imaggeo.egu.eu/view/3991/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `ice-lib-07-snowmelt-sun-cups`

- **Study** [Snowmelt sun cups](ice/lib/07_snowmelt_sun_cups.glsl)
- **Feature and reference** Shallow ablation hollows and the location of surface dirt. [Betterton, figure 2 and discussion of surface dirt](https://arxiv.org/abs/physics/0007099)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)
- **Local refinement** Per-fragment reuse of basin centres and curvatures across height and normal queries.

#### Shader `ice-lib-08-penitente-spikes`

- **Study** [Penitente spikes](ice/lib/08_penitente_spikes.glsl)
- **Feature and reference** Alignment and spacing of penitentes on the Chajnantor plateau. [Babak Tafreshi, ESO](https://www.hq.eso.org/public/images/uhd_01_aec_166/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)
- **Local refinement** Convex interval rejection and first-blocker visibility tests.

#### Shader `ice-lib-09-refrozen-granular-crust`

- **Study** [Refrozen granular crust](ice/lib/09_refrozen_granular_crust.glsl)
- **Feature and reference** Refrozen rind above softer snow and partially fused grains. [Avalanche.org melt-freeze crust field examples](https://avalanche.org/avalanche-encyclopedia/snowpack/snow-metamorphism/melt-freeze-processes/melt-freeze-crust/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `ice-lib-10-compressed-footprint-with-displaced-snow`

- **Study** [Compressed footprint with displaced snow](ice/lib/10_compressed_footprint_with_displaced_snow.glsl)
- **Feature and reference** Compaction under load and displaced snow around the impression. [Floyer and Jamieson’s snow penetration experiments](https://arc.lib.montana.edu/snow-science/objects/issw-2006-555-561.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)
- **Local refinement** Separate evaluations for the compressed tread and displaced powder bank.

#### Shader `ice-lib-11-meltwater-channels-incised-into-ice`

- **Study** [Meltwater channels incised into ice](ice/lib/11_meltwater_channels_incised_into_ice.glsl)
- **Feature and reference** Bank shape and incision of a Greenland meltwater channel. [Gleason et al.’s Greenland field measurements](https://pubs.usgs.gov/publication/70170667)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

### Plant structures

#### Shader `plants-lib-01-bark-lenticels`

- **Study** [Bark lenticels](plants/lib/01_bark_lenticels.glsl)
- **Feature and reference** Elongated lenticels on black cherry. [Michael G. Andreu, Erin M. Givens and Melissa H. Friedman, UF/IFAS](https://ask.ifas.ufl.edu/publication/FR296/pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-02-overlapping-bud-scales`

- **Study** [Overlapping bud scales](plants/lib/02_overlapping_bud_scales.glsl)
- **Feature and reference** Resinous scale margins, the side bud and leaf scar on horsechestnut. [Virginia Tech horsechestnut field sheet](https://web.uri.edu/wp-content/uploads/sites/2078/Aesculus-hippocastanum.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-03-pine-cone-opening-with-scale-angle`

- **Study** [Pine cone opening with scale angle](plants/lib/03_pine_cone_opening_with_scale_angle.glsl)
- **Feature and reference** Spiral scale insertion and moisture-dependent rotation. [Eger et al., especially Figure 1](https://advanced.onlinelibrary.wiley.com/doi/10.1002/advs.202200458)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-04-tendril-coiling-around-a-support`

- **Study** [Tendril coiling around a support](plants/lib/04_tendril_coiling_around_a_support.glsl)
- **Feature and reference** Coil reversal and spring-like free segment of the cucumber tendril. [Joshua Puzey and Sharon Gerbode, tendril images, Harvard SEAS](https://seas.harvard.edu/news/uncoiling-cucumbers-enigma)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-05-buttress-root-flare`

- **Study** [Buttress-root flare](plants/lib/05_buttress_root_flare.glsl)
- **Feature and reference** Triangular lateral faces and continuity of the buttress with the trunk. [A. R. Ennos, *Development of buttresses in rainforest trees*](https://www.cambridge.org/core/books/abs/wind-and-trees/development-of-buttresses-in-rainforest-trees-the-influence-of-mechanical-stress/50E17983E112D32506417F67776CC4F1)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-06-hanging-aerial-roots`

- **Study** [Hanging aerial roots](plants/lib/06_hanging_aerial_roots.glsl)
- **Feature and reference** Attachment and downward growth of banyan roots. [K. S. Jacob (compiler), CMC Vellore banyan field sheet](https://www.cmch-vellore.edu/wp-content/uploads/sites/14/2023/11/Banyan.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-07-recurved-stem-prickles`

- **Study** [Recurved stem prickles](plants/lib/07_recurved_stem_prickles.glsl)
- **Feature and reference** Curvature, flattened sides and attachment of rose prickles. [Friederike Gallenmüller, Amélie Feus, Kathrin Fiedler and Thomas Speck, rose-prickle morphology](https://pmc.ncbi.nlm.nih.gov/articles/PMC4667892/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-08-winged-samara-seed`

- **Study** [Winged samara seed](plants/lib/08_winged_samara_seed.glsl)
- **Feature and reference** Light through maple samara membranes, paired wings and venation. [Ned Friedman, Arnold Arboretum, *Samaras in the Sun*](https://arboretum.harvard.edu/stories/samaras-in-the-sun/) · [Silver maple (*Acer saccharinum*), botanical drawing in the US Department of Energy archive](https://lmpublicsearch.lm.doe.gov/lmsites/112377.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-09-packed-pomegranate-arils`

- **Study** [Packed pomegranate arils](plants/lib/09_packed_pomegranate_arils.glsl)
- **Feature and reference** Pale margins and chambers around the arils in cross-section. [UPOV cross-section photographs, attributes 25 and 29](https://www.upov.int/edocs/mdocs/upov/en/tc_edc_jan13/tg_pgran_proj_4.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-10-seed-pod-splitting-along-a-seam`

- **Study** [Seed pod splitting along a seam](plants/lib/10_seed_pod_splitting_along_a_seam.glsl)
- **Feature and reference** A folded carpel opening along its two sutures. [Colorado State University fruit key](https://cmg.extension.colostate.edu/wp-content/uploads/sites/59/2020/01/GN-170-Identifying-Trees-and-Shrubs.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-11-sunflower-seed-head-packing`

- **Study** [Sunflower seed-head packing](plants/lib/11_sunflower_seed_head_packing.glsl)
- **Feature and reference** Disc florets and ray florets on a common receptacle. [Stephen G. Saupe, floral morphology exercises](https://faculty.csbsju.edu/SSAUPE/biol308/Lecture/flower_lab.htm)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-12-birch-bark`

- **Study** [Birch bark](plants/lib/12_birch_bark.glsl)
- **Feature and reference** Horizontal peeling and elongated lenticels on birch bark. [Kathy Wolfe and Alison Hitchcock, WSU Extension bark guide](https://s3.wp.wsu.edu/uploads/sites/2073/2020/09/Learn-to-Identify-Trees-by-Their-Bark.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-13-pine-bark-plates`

- **Study** [Pine bark plates](plants/lib/13_pine_bark_plates.glsl)
- **Feature and reference** Plates and fibrous fissures on mature ponderosa pine. [Kathy Wolfe and Alison Hitchcock, WSU Extension bark guide](https://s3.wp.wsu.edu/uploads/sites/2073/2020/09/Learn-to-Identify-Trees-by-Their-Bark.pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-14-rose-petals`

- **Study** [Rose petals](plants/lib/14_rose_petals.glsl)
- **Feature and reference** Localized petal-edge cusps and the velvet-like reflection at grazing angles. [Y. Zhang, O. Y. Cohen, M. Moshe and E. Sharon, *Geometrically frustrated rose petals*](https://pubmed.ncbi.nlm.nih.gov/40310914/) · [Y. Zhang, T. Sun, L. Xie, T. Hayashi, S. Kawabata and Y. Li, petal-surface reflectance](https://pubmed.ncbi.nlm.nih.gov/25912473/)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-15-strawberry`

- **Study** [Strawberry](plants/lib/15_strawberry.glsl)
- **Feature and reference** Receptacle, achenes, calyx and pedicel. [Cal Poly Strawberry Center specimen](https://strawberry.calpoly.edu/news/test-your-strawberry-anatomy-skills-part-2)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `plants-lib-16-sedge-tussock`

- **Study** [Sedge tussock](plants/lib/16_sedge_tussock.glsl)
- **Feature and reference** *Carex* sedge tussock with V-keeled arching blades, trigonous culms with alternate spikelets, contact-responsive ground cover, contact shadows, and critically damped spring recovery integrated with the rest-pose wind model (`common/wind.glsl`).
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF gradient](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions) · [Project wind model](common/WIND.md)

#### Shader `plants-lib-17-weathered-hollow-seed-capsule`

- **Study** [Weathered hollow seed capsule](plants/lib/17_weathered_hollow_seed_capsule.glsl)
- **Method or model it implements** Pentamerous weathered hollow seed capsule with split-shell cutaway and tapered sub-voxel thin wall; virtual uniform 3D voxel-grid trilinear SDF sampling with conservative stepping and binary bisection refinement; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert thin-wall subsurface transmittance.
- **Look reference** Dried woody dehiscent botanical seed capsules (*Hibiscus* / *Lilium* / *Papaver* pentamerous carpels, fibrous longitudinal ribs, papery endocarp, central columella, and nestled seeds).
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blends](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, capsule and ellipsoid distance bounds](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Inigo Quilez, clearance-to-travel soft shadow](https://iquilezles.org/articles/rmshadows/)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/plants/lib/17_weathered_hollow_seed_capsule.glsl)

### Animal surface structures

#### Shader `animal-lib-01-human-iris-fibres-responding-to-pupil-dilation`

- **Study** [Human iris fibres responding to pupil dilation](animal/lib/01_human_iris_fibres_responding_to_pupil_dilation.glsl)
- **Feature and reference** Iris zones, collarette, crypts and peripheral contraction furrows. [Wallace L. M. Alward and Reid A. Longmuir, AAO *Color Atlas of Gonioscopy*](https://www.aao.org/Assets/9f280c06-1725-428e-a633-8417000b112d/636451561934030000/gonioscopy-2008-01p001-114-final-pdf)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **Repository history** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `animal-lib-02-compound-eye-facets`

- **Study** [Compound-eye facets](animal/lib/02_compound_eye_facets.glsl)
- **Feature and reference** Hexagonal corneal lenses and bristles between facets. [M. Kryuchkov et al., atomic force microscopy of fruit fly eyes](https://pmc.ncbi.nlm.nih.gov/articles/PMC3141020/) · [Kai J. Jürgens, Maik Drechsler and Achim Paululat, fruit fly anatomical atlas](https://academic.oup.com/genetics/article/228/2/iyae129/7750380)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **Repository history** [c3a6f6c](https://github.com/gokayfem/glsl-studies/commit/c3a6f6c708fc2b2c2a74247e426fe0e7d000842b)

#### Shader `animal-lib-03-gecko-toe-pad-lamellae`

- **Study** [Gecko toe-pad lamellae](animal/lib/03_gecko_toe_pad_lamellae.glsl)
- **Feature and reference** Raised ivory lamellae follow three bent toes from ochre scutes to tapered claw tips. Subdigital pad boundaries, transverse plates and terminal digit anatomy. [Anthony P. Russell, Sonia M. Delannoy and Austin M. Garner, Integrative architecture and structural boundaries of the subdigital adhesive toe pads of Gekko gecko (Linnaeus, 1758) and guidelines for toe pad demarcation in other geckos](https://doi.org/10.1111/joa.70251) · The underside photograph informed the pale transverse pads, ochre scale patches and transition into lamellae. [Mark Moffett, Tokay Gecko Foot](https://animalsandearth.com/featured/tokay-gecko-foot-mark-moffett.html)
- **Local helper or formula** visibility() uses the published clearance-to-travel ratio in its finite shadow march. [Iñigo Quilez, Free penumbra shadows for raymarching distance fields — softshadow()](https://vodacek.zvb.cz/archiv/102.html) · softUnion() uses the polynomial smooth minimum to join the toe roots to the palm. [Iñigo Quilez, smooth minimum](https://iquilezles.org/articles/smin/) · [MIT notice](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/animal/lib/03_gecko_toe_pad_lamellae.glsl)

#### Shader `animal-lib-04-ridged-butterfly-wing-scales`

- **Study** [Ridged butterfly wing scales](animal/lib/04_ridged_butterfly_wing_scales.glsl)
- **Feature and reference** Overlapping blue and brown scale blades lift off the membrane, with toothed tips and angle-sensitive longitudinal ridges. Scale microscopy and scatterometry informed the overlap, longitudinal sculpture and angle-sensitive blue reflection. [M. A. Giraldo and D. G. Stavenga, Brilliant iridescence of Morpho butterfly wing scales is due to both a thin film lower lamina and a multilayered upper lamina](https://pmc.ncbi.nlm.nih.gov/articles/PMC4841846/)
- **Local helper or formula** visibility() uses the published clearance-to-travel ratio in its finite shadow march. [Iñigo Quilez, Free penumbra shadows for raymarching distance fields — softshadow()](https://vodacek.zvb.cz/archiv/102.html)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/animal/lib/04_ridged_butterfly_wing_scales.glsl)
- **Local refinement** Blade bounds, crossrib contrast and view-dependent pigment modulation.

#### Shader `animal-lib-05-radial-limpet-shell-ribs`

- **Study** [Radial limpet-shell ribs](animal/lib/05_radial_limpet_shell_ribs.glsl)
- **Feature and reference** Worn primary ribs and smaller ribs radiate from an eccentric apex and terminate at a thick fluted rim. MarLIN specimen photograph informed the cap silhouette, rock setting and radial relief. [Dr Keith Hiscock, Patella vulgata on rock](https://www.marlin.ac.uk/species/detail/1371)
- **Local helper or formula** visibility() uses the published clearance-to-travel ratio in its finite shadow march. [Iñigo Quilez, Free penumbra shadows for raymarching distance fields — softshadow()](https://vodacek.zvb.cz/archiv/102.html)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/animal/lib/05_radial_limpet_shell_ribs.glsl)

#### Shader `animal-lib-06-chambered-nautilus-spiral`

- **Study** [Chambered nautilus spiral](animal/lib/06_chambered_nautilus_spiral.glsl)
- **Feature and reference** Recessed septa spiral into the large pearly body chamber, with a pale cut lip and striped outer wall. Bisected Nautilus pompilius specimen informed the cutaway and the relative sizes of the chambers. [Smithsonian National Museum of Natural History, Q?rius collection, Chambered Nautilus, specimen 11004283](https://qrius.si.edu/browse/object/11004283) · Cutaway specimen photograph used to check the outer aperture, polished cut edges and spacing of the septa. [Chris 73, NautilusCutawayLogarithmicSpiral.jpg](https://commons.wikimedia.org/wiki/File:NautilusCutawayLogarithmicSpiral.jpg)
- **Local helper or formula** visibility() uses the published clearance-to-travel ratio in its finite shadow march. [Iñigo Quilez, Free penumbra shadows for raymarching distance fields — softshadow()](https://vodacek.zvb.cz/archiv/102.html)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/animal/lib/06_chambered_nautilus_spiral.glsl)
- **Local refinement** Whorl bounds, a shadow query across the aperture seam and nacre growth bands.

#### Shader `animal-lib-07-hinged-bivalve-shell-with-growth-lines`

- **Study** [Hinged bivalve shell with growth lines](animal/lib/07_hinged_bivalve_shell_with_growth_lines.glsl)
- **Feature and reference** A muscle scar marks the concave valve opposite the warm, ribbed exterior across a shared hinge. The illustrated specimen and hinge discussion informed the commarginal increments and shared dorsal hinge. [Warren D. Allmon and Paula M. Mikkelsen, with specimen PRI 76728 from the Paleontological Research Institution, Class Bivalvia](https://www.digitalatlasofancientlife.org/learn/mollusca/bivalvia/)
- **Local helper or formula** visibility() uses the published clearance-to-travel ratio in its finite shadow march. [Iñigo Quilez, Free penumbra shadows for raymarching distance fields — softshadow()](https://vodacek.zvb.cz/archiv/102.html)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/animal/lib/07_hinged_bivalve_shell_with_growth_lines.glsl)
- **Local refinement** Conservative valve bounds, margin growth lines and angle-dependent lining colour.

#### Shader `animal-lib-08-sea-urchin-spine-sockets`

- **Study** [Sea-urchin spine sockets](animal/lib/08_sea_urchin_spine_sockets.glsl)
- **Feature and reference** Perforated tubercles rise above granular collars between paired pore rows and plate sutures. The specimen detail informed the smooth articular bosses and smaller surrounding surface features. [Brandon Antonio Segura Torres and Priscilla Vieto Bonilla, Detalle de mamelones de erizo de mar](https://commons.wikimedia.org/wiki/File:Detalle_de_mamelones_de_erizo_de_mar.jpg) · The Toulon specimen informed the sutures and small tubercles between larger spine articulations. [Heinke Schultz, Cidaris cidaris (test, close-up)](https://www.marinespecies.org/aphia.php?p=image&pic=144452)
- **Local helper or formula** visibility() uses the published clearance-to-travel ratio in its finite shadow march. [Iñigo Quilez, Free penumbra shadows for raymarching distance fields — softshadow()](https://vodacek.zvb.cz/archiv/102.html)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/animal/lib/08_sea_urchin_spine_sockets.glsl)

#### Shader `animal-lib-09-beetle-wing-cases-opening-along-a-seam`

- **Study** [Beetle wing cases opening along a seam](animal/lib/09_beetle_wing_cases_opening_along_a_seam.glsl)
- **Feature and reference** Separating spotted elytra expose a segmented abdomen and translucent, veined hindwings. Seven-spot ladybird anatomy, paired hardened forewings and membranous hindwings. [Kazuya Saito, Shuhei Nomura, Shuhei Yamamoto, Ryuma Niiyama and Yoji Okabe; specimen photograph by Kazuya Saito, Investigation of hindwing folding in ladybird beetles by artificial elytron transplantation and microcomputed tomography](https://www.u-tokyo.ac.jp/focus/en/press/p_20170908.html)
- **Local helper or formula** visibility() uses the published clearance-to-travel ratio in its finite shadow march. [Iñigo Quilez, Free penumbra shadows for raymarching distance fields — softshadow()](https://vodacek.zvb.cz/archiv/102.html)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/animal/lib/09_beetle_wing_cases_opening_along_a_seam.glsl)

#### Shader `animal-lib-10-suction-cup-with-a-deformable-sealing-rim`

- **Study** [Suction cup with a deformable sealing rim](animal/lib/10_suction_cup_with_a_deformable_sealing_rim.glsl)
- **Feature and reference** One-sided pressure compresses a grooved sucker disc and buckles its raised sealing lip. The sucker section and morphology informed the flexible rim, grooved infundibulum and central orifice. [Francesca Tramacere, Alexander Kovalev, Thomas Kleinteich, Stanislav N. Gorb and Barbara Mazzolai, Structure and mechanical properties of Octopus vulgaris suckers](https://pmc.ncbi.nlm.nih.gov/articles/PMC3869157/)
- **Local helper or formula** visibility() uses the published clearance-to-travel ratio in its finite shadow march. [Iñigo Quilez, Free penumbra shadows for raymarching distance fields — softshadow()](https://vodacek.zvb.cz/archiv/102.html)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/animal/lib/10_suction_cup_with_a_deformable_sealing_rim.glsl)
- **Local refinement** Fixed cup frames and local-space pigment on the pressure-deformed rim.

#### Shader `animal-lib-11-jointed-insect-antenna`

- **Study** [Jointed insect antenna](animal/lib/11_jointed_insect_antenna.glsl)
- **Feature and reference** A socket, scape and pedicel support a tapering, flexing series of bristled flagellomeres. SEM observations of the flagellum informed the repeated articulations and sparse sensilla. [Kosuke Tateishi, Yukihiro Nishimura, Masayuki Sakuma, Fumio Yokohari and Hidehiro Watanabe, Sensory neurons that respond to sex and aggregation pheromones in the nymphal cockroach](https://pmc.ncbi.nlm.nih.gov/articles/PMC7005046/)
- **Local helper or formula** visibility() uses the published clearance-to-travel ratio in its finite shadow march. [Iñigo Quilez, Free penumbra shadows for raymarching distance fields — softshadow()](https://vodacek.zvb.cz/archiv/102.html)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/animal/lib/11_jointed_insect_antenna.glsl)

#### Shader `animal-lib-12-snake-scales`

- **Study** [Snake scales](animal/lib/12_snake_scales.glsl)
- **Feature and reference** Pointed, keeled scales overlap on a curved flank with a pale lateral stripe. Buff-striped keelback close-up informed the arrangement, overlap and centerline relief of individual scales. [Ashwin Baindur (AshLin), AB Keeled Scales.jpg](https://commons.wikimedia.org/wiki/File:AB_Keeled_Scales.jpg)
- **Local helper or formula** visibility() uses the published clearance-to-travel ratio in its finite shadow march. [Iñigo Quilez, Free penumbra shadows for raymarching distance fields — softshadow()](https://vodacek.zvb.cz/archiv/102.html)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/animal/lib/12_snake_scales.glsl)

#### Shader `animal-lib-13-fish-scales`

- **Study** [Fish scales](animal/lib/13_fish_scales.glsl)
- **Feature and reference** Smooth overlapping scale margins with concentric growth rings. The account of imbrication and circuli informed the layered cycloid plates. [Mark McGrouther, Australian Museum, Cycloid and Ctenoid Scales](https://australian.museum/learn/animals/fishes/cycloid-and-ctenoid-scales/) · Repository image used for the side-by-side visual benchmark in quality.md. [gokayfem/glsl-studies, sculpt/06_scales](https://github.com/gokayfem/glsl-studies/blob/main/previews/sculpt/06_scales.jpg) · Fish anatomy and olive-to-silver flank reference. [Mark McGrouther, Australian Museum; photograph by Ian Shaw, Australian Bass, Macquaria novemaculeata](https://australian.museum/learn/animals/fishes/australian-bass-macquaria-novemaculeata-steindachner-1866/)
- **Local helper or formula** randCell adapts the two xorshift/multiply mixing rounds with a 2D seed, modified constants and truncated output (Public domain). [Austin Appleby, MurmurHash3, fmix32](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/animal/lib/13_fish_scales.glsl)

### Minerals and crystals

#### Shader `minerals-lib-01-agate-slice-with-bands-growing-inward-from-a-cavity`

- **Study** [Agate slice with bands growing inward from a cavity](minerals/lib/01_agate_slice_with_bands_growing_inward_from_a_cavity.glsl)
- **Feature and reference** Fine pale bands follow the irregular cavity wall. The record and Chip Clark photograph of NMNH 136385 informed the fortification cusps, rind inclusions and smoky and iron-colored bands. [Smithsonian National Museum of Natural History, photograph by Chip Clark, Agate](https://naturalhistory.si.edu/explore/collections/geogallery/10026005) · Repository image used for the side-by-side visual benchmark in quality.md. [gokayfem/glsl-studies, materials/10_opal](https://github.com/gokayfem/glsl-studies/blob/main/previews/materials/10_opal.jpg)
- **Local helper or formula** randCell adapts the two xorshift/multiply mixing rounds with a 2D seed, modified constants and truncated output (Public domain). [Austin Appleby, MurmurHash3, fmix32](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/01_agate_slice_with_bands_growing_inward_from_a_cavity.glsl)

#### Shader `minerals-lib-02-quartz-points-lining-a-geode`

- **Study** [Quartz points lining a geode](minerals/lib/02_quartz_points_lining_a_geode.glsl)
- **Feature and reference** Six-sided violet points project inward from the pale rind. The interior view of the São Gabriel specimen informed the sparkling inner wall and recessed crystal carpet. [Stuart Humphreys, Australian Museum, Amethyst geode, D.47883](https://australian.museum/learn/minerals/mineral-factsheets/amethyst-geode/) · Repository image used for the side-by-side visual benchmark in quality.md. [gokayfem/glsl-studies, interfaces/10_dispersive_prism](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/10_dispersive_prism.jpg)
- **Local helper or formula** randCell adapts the two xorshift/multiply mixing rounds with a 2D seed, modified constants and truncated output (Public domain). [Austin Appleby, MurmurHash3, fmix32](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/02_quartz_points_lining_a_geode.glsl)

#### Shader `minerals-lib-03-splitting-mica-sheets`

- **Study** [Splitting mica sheets](minerals/lib/03_splitting_mica_sheets.glsl)
- **Feature and reference** Translucent cleavage sheets peel from one edge of a mica book. The specimen account informed the flat basal sheets, transparency and clipped corners. [Dunn-Seiler Museum, Mississippi State University, December 2023: Muscovite Mica](https://www.museums.msstate.edu/specimen-of-the-month/december-2023-muscovite-mica) · Repository image used for the side-by-side visual benchmark in quality.md. [gokayfem/glsl-studies, materials/20_gills](https://github.com/gokayfem/glsl-studies/blob/main/previews/materials/20_gills.jpg)
- **Local helper or formula** randCell adapts the two xorshift/multiply mixing rounds with a 2D seed, modified constants and truncated output (Public domain). [Austin Appleby, MurmurHash3, fmix32](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/03_splitting_mica_sheets.glsl)

#### Shader `minerals-lib-04-intergrown-pyrite-cubes`

- **Study** [Intergrown pyrite cubes](minerals/lib/04_intergrown_pyrite_cubes.glsl)
- **Feature and reference** Striations change direction across intergrown brass-colored cube faces. The collection description informed the brassy color, cubic habit and parallel striations. [University of New Brunswick, Earth Sciences Collections, Pyrite, UNB-2017-0163](https://unbgeology.lib.unb.ca/specimens/unb-2017-0163) · Repository image used for the side-by-side visual benchmark in quality.md. [gokayfem/glsl-studies, sculpt/12_facetnoise](https://github.com/gokayfem/glsl-studies/blob/main/previews/sculpt/12_facetnoise.jpg)
- **Local helper or formula** randCell adapts the two xorshift/multiply mixing rounds with a 2D seed, modified constants and truncated output (Public domain). [Austin Appleby, MurmurHash3, fmix32](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/04_intergrown_pyrite_cubes.glsl)

#### Shader `minerals-lib-05-porous-travertine`

- **Study** [Porous travertine](minerals/lib/05_porous_travertine.glsl)
- **Feature and reference** Irregular open pores concentrate along pale calcite beds. The specimen cut parallel to bedding informed the elongated cavities and porous bands. [Oxford University Museum of Natural History; Monica T. Price (website text), Sarah Beggs and Lindsay Percival (collection imaging), Corsi 14, Travertino di Tivoli](https://www.oum.ox.ac.uk/corsi/stones/view/14) · Repository image used for the side-by-side visual benchmark in quality.md. [gokayfem/glsl-studies, construction/12_dry_stone_wall](https://github.com/gokayfem/glsl-studies/blob/main/previews/construction/12_dry_stone_wall.jpg)
- **Local helper or formula** randCell adapts the two xorshift/multiply mixing rounds with a 2D seed, modified constants and truncated output (Public domain). [Austin Appleby, MurmurHash3, fmix32](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/05_porous_travertine.glsl)

#### Shader `minerals-lib-06-interlocking-granite-grains`

- **Study** [Interlocking granite grains](minerals/lib/06_interlocking_granite_grains.glsl)
- **Feature and reference** Pink feldspar interlocks with smoky quartz, milky plagioclase and dark biotite. The Baveno hand specimen description informed the visible four-mineral color distribution. [Cristian Cavozzi and Teresa Trua, Università di Parma (atlas creators), G-r granite (pink)](https://www.rocks.unipr.it/prodotti/granite-pink/) · Repository image used for the side-by-side visual benchmark in quality.md. [gokayfem/glsl-studies, sculpt/02_polish](https://github.com/gokayfem/glsl-studies/blob/main/previews/sculpt/02_polish.jpg)
- **Local helper or formula** randCell adapts the two xorshift/multiply mixing rounds with a 2D seed, modified constants and truncated output (Public domain). [Austin Appleby, MurmurHash3, fmix32](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/06_interlocking_granite_grains.glsl)

#### Shader `minerals-lib-07-garnet-crystals-embedded-in-schist`

- **Study** [Garnet crystals embedded in schist](minerals/lib/07_garnet_crystals_embedded_in_schist.glsl)
- **Feature and reference** Silver foliation bends around wine-red garnet porphyroblasts. The petrographic description of sample FZ13 informed the silver matrix, reddish garnets and enveloping schistosity. [Gabriele Cruciani, Dario Fancello, Marcello Franceschelli and Daniela Rubatto, Continuous vs. discontinuous garnet growth in mylonitic micaschists from northeastern Sardinia, Italy](https://doi.org/10.1016/j.lithos.2023.107436) · Repository image used for the side-by-side visual benchmark in quality.md. [gokayfem/glsl-studies, ice/05_buried_ice_lenses](https://github.com/gokayfem/glsl-studies/blob/main/previews/ice/05_buried_ice_lenses.jpg)
- **Local helper or formula** randCell adapts the two xorshift/multiply mixing rounds with a 2D seed, modified constants and truncated output (Public domain). [Austin Appleby, MurmurHash3, fmix32](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/07_garnet_crystals_embedded_in_schist.glsl)

#### Shader `minerals-lib-08-fossil-fragments-in-a-limestone-cut`

- **Study** [Fossil fragments in a limestone cut](minerals/lib/08_fossil_fragments_in_a_limestone_cut.glsl)
- **Feature and reference** Paired axial sections, transverse lumens and broken shell arcs in dark micrite. The polished face and close-ups of the Bucket Rocks specimen informed the dark micrite, calcite bars around axial lumens, broken ossicles and shell arcs. [The Open University, UK Virtual Microscope, Carboniferous limestone with crinoids](https://virtualmicroscope.org/content/carboniferous-limestone-crinoids) · Repository image used for the side-by-side visual benchmark in quality.md. [gokayfem/glsl-studies, sculpt/02_polish](https://github.com/gokayfem/glsl-studies/blob/main/previews/sculpt/02_polish.jpg)
- **Local helper or formula** randCell adapts the two xorshift/multiply mixing rounds with a 2D seed, modified constants and truncated output (Public domain). [Austin Appleby, MurmurHash3, fmix32](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/08_fossil_fragments_in_a_limestone_cut.glsl)

#### Shader `minerals-lib-09-crossed-metal-bands-in-an-etched-meteorite`

- **Study** [Crossed metal bands in an etched meteorite](minerals/lib/09_crossed_metal_bands_in_an_etched_meteorite.glsl)
- **Feature and reference** Intergrown etched lamellae share one polished iron-nickel face around dark sulfide. The Ahnighito image and exhibit account informed the etched orientation domains, grain scale and contrast with iron sulfide. [American Museum of Natural History, exhibit Ahnighito image by Denis Finnin, Iron Crystals](https://www.amnh.org/exhibitions/permanent/meteorites/building-planets/iron-crystals) · Repository image used for the side-by-side visual benchmark in quality.md. [gokayfem/glsl-studies, materials/19_damascus](https://github.com/gokayfem/glsl-studies/blob/main/previews/materials/19_damascus.jpg) · Reference for the irregular, dark weathered exterior adjoining the cut face. [Smithsonian Institution, published by NASA, Iron-Nickel Meteorite from Texas with Triangle-Pattern Texture](https://science.nasa.gov/photojournal/iron-nickel-meteorite-from-texas-with-triangle-pattern-texture/)
- **Local helper or formula** randCell adapts the two xorshift/multiply mixing rounds with a 2D seed, modified constants and truncated output (Public domain). [Austin Appleby, MurmurHash3, fmix32](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/09_crossed_metal_bands_in_an_etched_meteorite.glsl)

#### Shader `minerals-lib-10-branching-manganese-stains`

- **Study** [Branching manganese stains](minerals/lib/10_branching_manganese_stains.glsl)
- **Feature and reference** Fine and coarse manganese colonies share an intermittent feeder seam across a chipped, bedded limestone face. Specimen photograph guided the dark mineral deposit against the pale matrix and the branching silhouettes. [Roger Griffith (Rosser1954), Pseudofossil dendrites of manganese in limestone](https://commons.wikimedia.org/wiki/File:Pseudofossil_dendrites_of_manganese_in_limestone.jpg) · Visual benchmark for a surface-growing colony against a fractured substrate. [gokayfem/glsl-studies contributors, wear/13_lichen_growth](https://github.com/gokayfem/glsl-studies/blob/main/previews/wear/13_lichen_growth.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/10_branching_manganese_stains.glsl)

#### Shader `minerals-lib-11-oriented-inclusions-producing-a-star-sapphire`

- **Study** [Oriented inclusions producing a star sapphire](minerals/lib/11_oriented_inclusions_producing_a_star_sapphire.glsl)
- **Feature and reference** An oblique crown and low girdle enclose blue color zones. The moving six-ray silk star and the smaller surface reflection cross the dome separately. The oval blue cabochon and the three needle directions at 60 and 120 degrees informed the star and silk. [Pragati Verma (article and cabochon photograph), Meenakshi Chauhan (inclusion photomicrograph), Unusual Combination of Inclusions in Synthetic Star Sapphire](https://www.gia.edu/gems-gemology/summer-2015-gemnews-unusual-combination-inclusions-synthetic-star-sapphire) · Visual and technical benchmark for separating polished-dome reflection from refracted internal optics. [gokayfem/glsl-studies contributors, materials/10_opal](https://github.com/gokayfem/glsl-studies/blob/main/previews/materials/10_opal.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/11_oriented_inclusions_producing_a_star_sapphire.glsl)

#### Shader `minerals-lib-12-quartz-cluster`

- **Study** [Quartz cluster](minerals/lib/12_quartz_cluster.glsl)
- **Feature and reference** Refracted paths reveal neighboring prisms, healed fractures and the matrix beneath 36 differently sized crystal points. The Arkansas specimen informed the aggregation of clear crystals into a dense cluster. [James Di Loreto (Berns Quartz photograph), Smithsonian National Museum of Natural History, All Sorts of Quartz — Berns Quartz](https://naturalhistory.si.edu/education/teaching-resources/featured-collections/all-sorts-quartz) · The crystal description guided the six-sided prism, pointed termination and clear-to-milky material. [University of Minnesota, Department of Earth and Environmental Sciences, Quartz &#124; Common Minerals](https://commonminerals.esci.umn.edu/minerals-o-s/quartz) · Visual benchmark for secondary paths through transparent facets. [gokayfem/glsl-studies contributors, interfaces/04_fluted_crystal](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/04_fluted_crystal.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/12_quartz_cluster.glsl)

#### Shader `minerals-lib-13-bismuth-hopper-crystal`

- **Study** [Bismuth hopper crystal](minerals/lib/13_bismuth_hopper_crystal.glsl)
- **Feature and reference** Continuous right-angle walls join the treads. Broken corners reveal their thickness, and narrow metal lips catch the studio light. The specimen and maker description informed the right-angle hopper walls and iridescent oxide finish. [Luciteria Science, Bismuth crystals in Lucite acrylic cubes](https://www.youtube.com/watch?v=tjC38xRerwk) · Visual benchmark for metal edge highlights across connected wall sections. [gokayfem/glsl-studies contributors, construction/07_standing_seam_metal_fold](https://github.com/gokayfem/glsl-studies/blob/main/previews/construction/07_standing_seam_metal_fold.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/13_bismuth_hopper_crystal.glsl)

#### Shader `minerals-lib-14-labradorite`

- **Study** [Labradorite](minerals/lib/14_labradorite.glsl)
- **Feature and reference** A polished cleavage face sits on fractured flanks. Its elongated blue, green and amber domains flash independently as the view changes. Figure 28 and the feldspar section informed the shifting hue, dark fractures, and abrupt divisions within the flash. [Shiyun Jin, Nathan D. Renfro, Aaron C. Palke and James E. Shigley; Figure 28 photographs by Robert Weldon (A–C) and Nathan Renfro (D–E), Structures Behind the Spectacle: A Review of Optical Effects in Phenomenal Gemstones and Their Underlying Nanotextures](https://my.gia.edu/dam/migrated-assets/docs/doc1/summer-2025-phenomenal-gemstones.pdf) · Visual benchmark for internal color domains behind a polished surface. [gokayfem/glsl-studies contributors, materials/10_opal](https://github.com/gokayfem/glsl-studies/blob/main/previews/materials/10_opal.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/minerals/lib/14_labradorite.glsl)

### Paper, pigment, and print

#### Shader `print-lib-01-folded-paper-crease-with-sheet-thickness`

- **Study** [Folded paper crease with sheet thickness](print/lib/01_folded_paper_crease_with_sheet_thickness.glsl)
- **Feature and reference** A blue-coated sheet curves back around a continuous spine. The warm core follows the bend, where stretched coating reveals fibres. The far lip curls upward. The narrow hinge line and multi-ply cross section informed the rounded ridge and exposed stock thickness. [Holmen Board &amp; Paper, Creasing and folding](https://www.holmen.com/en/board-and-paper/insights/paper-academy/paperboard-creasing-and-folding/) · Visual and technical benchmark for continuity through a curved cross-section. [gokayfem/glsl-studies contributors, construction/05_exposed_plywood_plies](https://github.com/gokayfem/glsl-studies/blob/main/previews/construction/05_exposed_plywood_plies.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/print/lib/01_folded_paper_crease_with_sheet_thickness.glsl)

#### Shader `print-lib-02-corrugated-cardboard-cutaway`

- **Study** [Corrugated cardboard cutaway](print/lib/02_corrugated_cardboard_cutaway.glsl)
- **Feature and reference** The slanted tear exposes uneven flute walls and frayed liner ends. On the right, a crushed flute dents the overlying liner. Single-wall construction in Figure 2 informed the two liners and the intervening fluting medium. [European Federation of Corrugated Board Manufacturers (FEFCO), Corrugated board production](https://www.fefco.org/node/1588) · Visual and technical benchmark for thin cell walls, cut boundaries and cast shadows. [gokayfem/glsl-studies contributors, materials/11_honeycomb](https://github.com/gokayfem/glsl-studies/blob/main/previews/materials/11_honeycomb.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/print/lib/02_corrugated_cardboard_cutaway.glsl)

#### Shader `print-lib-03-translucent-watermark`

- **Study** [Translucent watermark](print/lib/03_translucent_watermark.glsl)
- **Feature and reference** A fine wire anchor, laid lines and chain lines become visible under a moving lamp. The folded lower corner shows the attenuation of two layers. The catalogued anchor-in-circle watermark informed the choice of wire motif. [Cooper Hewitt, Smithsonian Design Museum, Drawing, accession 1938-88-2812](https://collections.si.edu/search/detail/edanmdm%3Achndm_1938-88-2812) · The transmitted-light examination informed the variable contrast of the mark within the fibrous sheet. [Fulvia Zaninelli, Matthew J. Westerby and Kimberly Schenck (authors), Sarah Purnell (watermark imaging and tracing), National Gallery of Art, Baroque Twists and Turns: Material Evidence and the Network of Makers of a Seventeenth-Century Drawing of Giovanni Grosso](https://www.nga.gov/research/publications/facture-vol-7-change/baroque-twists-and-turns-material-evidence-and-network-makers-seventeenth-century-drawing-giovanni) · Visual and technical benchmark for visible paper structure and thickness-dependent transmission. [gokayfem/glsl-studies contributors, fibres/04_torn_paper_edge](https://github.com/gokayfem/glsl-studies/blob/main/previews/fibres/04_torn_paper_edge.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/print/lib/03_translucent_watermark.glsl)

#### Shader `print-lib-04-letterpress-impression-with-ink-squeeze`

- **Study** [Letterpress impression with ink squeeze](print/lib/04_letterpress_impression_with_ink_squeeze.glsl)
- **Feature and reference** An original ampersand has broad pressure flats, tapering strokes and pooled burgundy ink. Grazing light reveals the indented stock and pigment gaps. Surface microscopy of ink distribution and measured relief informed separate ink and paper-impression profiles. [Iris Bautista-Morenilla, Júlia María Olivera López, Cristina Ruiz-Recasens, Oriol Moret Viñals, Lluís Casas Duocastella and Gema Campo-Francés, Non-invasive methods for characterising letterpress prints: Surface microscopy and profilometry](https://doi.org/10.1016/j.culher.2026.01.013) · Visual and technical benchmark for cellulose relief under raking light. [gokayfem/glsl-studies contributors, fibres/04_torn_paper_edge](https://github.com/gokayfem/glsl-studies/blob/main/previews/fibres/04_torn_paper_edge.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/print/lib/04_letterpress_impression_with_ink_squeeze.glsl)

#### Shader `print-lib-05-offset-halftone-rosette`

- **Study** [Offset halftone rosette](print/lib/05_offset_halftone_rosette.glsl)
- **Feature and reference** Four independently registered screens build the shading of a botanical pear. Pigment overlaps darken, and the dot rims perturb the raking highlight. The illustrated AM rosette pattern informed variable dot area, fixed screen pitch, rotated color separations and the enlarged detail. [Image Permanence Institute, Rochester Institute of Technology, Illustrated Glossary: Dot Patterns](https://www.rit.edu/ipi/dp3/illustrated-glossary-dot-patterns) · Visual benchmark for fruit volume and detail underlying the four-color separation. [gokayfem/glsl-studies contributors, materials/05_citrus](https://github.com/gokayfem/glsl-studies/blob/main/previews/materials/05_citrus.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/print/lib/05_offset_halftone_rosette.glsl)

#### Shader `print-lib-06-misregistered-colour-separations`

- **Study** [Misregistered colour separations](print/lib/06_misregistered_colour_separations.glsl)
- **Feature and reference** Three offset ink screens print a citrus cross-section, veined leaves and registration crosses. The offset overprints in the guide informed the colored fringes and dark overlaps. [Hot Pink Press, Risograph File Set Up Guide](https://static1.squarespace.com/static/6536646de87d8241fb0f02dc/t/696fbd3e010b245ddca95ce5/1768930622700/Risograph%2BFile%2BSet%2BUp%2BGuide%2Bby%2BHot%2BPink%2BPress.pdf) · The studio’s printed overlaid ink samples informed the density of the three intersecting screens. [Helio Press, Riso Guide](https://static1.squarespace.com/static/58107f74c534a5c1440c5ebd/t/5de76d2291057c05bf57cb9b/1575447953841/helio%2Briso%2Bguide%2Bv2.pdf) · Repository render used as the visual benchmark for material response and presentation. [gokayfem/glsl-studies, fibres/04_torn_paper_edge](https://github.com/gokayfem/glsl-studies/blob/main/previews/fibres/04_torn_paper_edge.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/print/lib/06_misregistered_colour_separations.glsl)

#### Shader `print-lib-07-watercolor-pigment-gathering-at-a-drying-edge`

- **Study** [Watercolor pigment gathering at a drying edge](print/lib/07_watercolor_pigment_gathering_at_a_drying_edge.glsl)
- **Feature and reference** A blue wash leaves sediment in paper valleys and a dense sloping tide line beside an earlier dilute edge. The bead of pigment at a wet wash edge informed the concentrated outer line. [Carmen Gardner, DANIEL SMITH Artists’ Materials, Four basic watercolor washes](https://danielsmith.com/tutorials/extra-fine-watercolors/four-basic-watercolor-washes/) · The authors distinguish edge darkening from pigment granulation in paper depressions. These two effects informed the separate perimeter and paper-relief terms. [Cassidy J. Curtis, Sean E. Anderson, Joshua E. Seims, Kurt W. Fleischer, and David H. Salesin, Computer-Generated Watercolor](https://grail.cs.washington.edu/projects/watercolor/) · The granular wash example and the explanation of particles lodging in the paper valleys informed the patchy sediment term. [Jodi Steele (artist), DANIEL SMITH Artists’ Materials, Enso, illustrated in What causes granulation in watercolors?](https://danielsmith.com/product-updates/primatek-watercolor/what-causes-granulation-in-watercolors/) · Repository render used as the visual benchmark for material response and presentation. [gokayfem/glsl-studies, fibres/04_torn_paper_edge](https://github.com/gokayfem/glsl-studies/blob/main/previews/fibres/04_torn_paper_edge.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/print/lib/07_watercolor_pigment_gathering_at_a_drying_edge.glsl)

#### Shader `print-lib-08-watercolor-backrun-bloom`

- **Study** [Watercolor backrun bloom](print/lib/08_watercolor_backrun_bloom.glsl)
- **Feature and reference** An irregular pale incursion divides into branching pigment banks over two mingled washes. The description of water entering a settling wash informed the pale displaced area and irregular dark edge. [Anthony Roebuck, Watercolor Affair, Watercolor wet on wet vs wet on dry – tutorial, tips &amp; tricks](https://www.watercoloraffair.com/watercolor-wet-on-wet-vs-wet-on-dry-tutorial-tips-tricks/) · The dampened-paper detail provided a comparison for the flowing, mingled underwash. [Winslow Homer (artist), The Metropolitan Museum of Art, Flower Garden and Bungalow, Bermuda (detail), in Watercolor](https://www.metmuseum.org/perspectives/materials-and-techniques-drawing-watercolor) · Repository render used as the visual benchmark for material response and presentation. [gokayfem/glsl-studies, fibres/04_torn_paper_edge](https://github.com/gokayfem/glsl-studies/blob/main/previews/fibres/04_torn_paper_edge.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/print/lib/08_watercolor_backrun_bloom.glsl)

#### Shader `print-lib-09-graphite-catching-on-paper-tooth`

- **Study** [Graphite catching on paper tooth](print/lib/09_graphite_catching_on_paper_tooth.glsl)
- **Feature and reference** Pressure-dependent hatch passes accumulate on the raised fibres of a pencil-shaded pear. The explanation of cartridge paper tooth informed the relief-dependent pencil coverage. [Jackson’s Art, A Guide to Paper](https://www.jacksonsart.com/de-de/a-guide-to-paper) · The museum’s illustrated collection of drawing implements informed the wood-sheathed graphite point. [The Metropolitan Museum of Art, Graphite, Materials and Techniques](https://www.metmuseum.org/perspectives/materials-and-techniques-drawing-graphite) · Repository render used as the visual benchmark for material response and presentation. [gokayfem/glsl-studies, fibres/04_torn_paper_edge](https://github.com/gokayfem/glsl-studies/blob/main/previews/fibres/04_torn_paper_edge.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/print/lib/09_graphite_catching_on_paper_tooth.glsl)

#### Shader `print-lib-10-dry-brush-bristle-skips`

- **Study** [Dry-brush bristle skips](print/lib/10_dry_brush_bristle_skips.glsl)
- **Feature and reference** A loaded flat brush leaves broken indigo trails across an ochre underlayer. The dry-brush instructions informed the concentrated color and scratchy broken marks. [Winsor &amp; Newton, Creating granulation with watercolour](https://www.winsornewton.com/en-ca/blogs/guides/granulation-techniques-watercolour) · The description of a dry brush skimming the sheet informed the exposed paper and undercolor between separated hairs. [The Metropolitan Museum of Art, Watercolor, Materials and Techniques](https://www.metmuseum.org/perspectives/materials-and-techniques-drawing-watercolor) · Repository render used as the visual benchmark for material response and presentation. [gokayfem/glsl-studies, fibres/04_torn_paper_edge](https://github.com/gokayfem/glsl-studies/blob/main/previews/fibres/04_torn_paper_edge.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/print/lib/10_dry_brush_bristle_skips.glsl)

#### Shader `print-lib-11-combed-marbling-bands`

- **Study** [Combed marbling bands](print/lib/11_combed_marbling_bands.glsl)
- **Feature and reference** Combed veins wrap a bound cover beside the cloth hinge and exposed sheets. The nonpareil papers and comb direction informed the spacing and repeated displacement of the bands. [Laura Berretti, Marbled Arts, Catalogue of the Hand Decorated Papers](https://www.marbledarts.com/images/pdf/MARBLED_ARTS_Papers.pdf) · Repository render used as the visual benchmark for material response and presentation. [gokayfem/glsl-studies, materials/07_endgrain](https://github.com/gokayfem/glsl-studies/blob/main/previews/materials/07_endgrain.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/print/lib/11_combed_marbling_bands.glsl)

### Optical components

#### Shader `optics-lib-01-fresnel-lens-grooves`

- **Study** [Fresnel lens grooves](optics/lib/01_fresnel_lens_grooves.glsl)
- **Feature and reference** Individual conical ramps and risers refract a resolving target above a dark lens support. The description of individual refracting groove surfaces informed the stepped radial deflection. [Edmund Optics, Fresnel Lenses](https://www.edmundoptics.com/c/fresnel-lenses/730/) · The product record informed the transparent acrylic substrate and visible grooves. The study uses a positive optical profile. [Edmund Optics, Conical Groove Plano-Concave (PCV) Fresnel Lenses](https://www.edmundoptics.com/f/PdfExport/12508) · Repository render used as the visual benchmark for material response and presentation. [gokayfem/glsl-studies, interfaces/05_submerged_lens](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/05_submerged_lens.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/optics/lib/01_fresnel_lens_grooves.glsl)

#### Shader `optics-lib-02-lenticular-view-selector-sheet`

- **Study** [Lenticular view-selector sheet](optics/lib/02_lenticular_view_selector_sheet.glsl)
- **Feature and reference** Extruded lenslets reveal interlaced lunar and eclipse images as the camera moves. The two-image flip informed the interlaced lunar and eclipse views. [3D Products SRL, DPLenticular, Lenticular effects](https://dplenticular.com/technology/lenticular-effects/) · The extruded PETG specimen informed the finite clear backing and repeated cylindrical surface. [3D Products SRL, DPLenticular, 3D 28 LPI 37° PETG–MF lenticular sheet](https://dplenticular.com/products/3d-28-lpi-petg-mf/) · Repository render used as the visual benchmark for material response and presentation. [gokayfem/glsl-studies, interfaces/05_submerged_lens](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/05_submerged_lens.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/optics/lib/02_lenticular_view_selector_sheet.glsl)

#### Shader `optics-lib-03-ruled-diffraction-grating`

- **Study** [Ruled diffraction grating](optics/lib/03_ruled_diffraction_grating.glsl)
- **Feature and reference** A clamped ruled plate reflects the notched source slit in white and spectrally separated orders. The grating equation and plan-view groove spacing informed the angular spectrum and ruled aperture. [Christopher Palmer, Richardson Gratings / MKS Instruments, Diffraction Grating Handbook, eighth edition](https://www.newport.com/medias/sys_master/npresources/h30/h1b/9954522529822/MKS%20Diffraction%20Grating%20Handbook/MKS-Diffraction-Grating-Handbook.pdf) · The component record informed the reflective ruled face and its supporting substrate. The shader uses a visible source. [Thorlabs, Near-IR Ruled Reflective Diffraction Gratings](https://www.thorlabs.com/catalogpages/Obsolete/2022/GR50-0608.pdf) · Repository render used as the visual benchmark for material response and presentation. [gokayfem/glsl-studies, interfaces/10_dispersive_prism](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/10_dispersive_prism.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/optics/lib/03_ruled_diffraction_grating.glsl)

#### Shader `optics-lib-04-corner-cube-retroreflector`

- **Study** [Corner-cube retroreflector](optics/lib/04_corner_cube_retroreflector.glsl)
- **Feature and reference** Three orthogonal mirror faces return a ring source within the triangular aperture. The three perpendicular faces, six ray orders and reversed return direction informed the aperture and its off-axis response. [Thorlabs, Mounted Hollow Retroreflector Mirrors](https://www.thorlabs.com/catalogpages/Obsolete/2025/HRR201-M01.pdf) · Repository render used as the visual benchmark for material response and presentation. [gokayfem/glsl-studies, interfaces/10_dispersive_prism](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/10_dispersive_prism.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/optics/lib/04_corner_cube_retroreflector.glsl)
- **Local refinement** Visibility-based evaluation of the worktop, housing and finite light source.

#### Shader `optics-lib-05-frosted-transmissive-diffuser`

- **Study** [Frosted transmissive diffuser](optics/lib/05_frosted_transmissive_diffuser.glsl)
- **Feature and reference** A tilted ground-glass disk on three supports spreads printed rings across its face. The bevel and clear edge retain sharper reflections. Ground float-glass surface and even transmitted diffusion. [Edmund Optics, Ground Glass Diffusers](https://www.edmundoptics.com/f/Ground-Glass-Diffusers/12287/) · Round ground faces with distinct polished mounting edges. [Grays Australia, Thorlabs DGK01 ground glass diffuser kit, auction specimen photographs](https://www.grays.com/lot/0180-5060247/laboratory-and-bio-tech/dgk01-1-sm1-mounted-n-bk7-ground-glass-diffuser-kit) · Repository rendering benchmark for material, lighting and camera-scale review. [gokayfem/glsl-studies, Fluted Crystal](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/04_fluted_crystal.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/optics/lib/05_frosted_transmissive_diffuser.glsl)

#### Shader `optics-lib-06-stress-fringes-between-crossed-polarizers`

- **Study** [Stress fringes between crossed polarizers](optics/lib/06_stress_fringes_between_crossed_polarizers.glsl)
- **Feature and reference** A suspended analyzer reveals the loaded polymer disk between metal noses. The overlap extinguishes the field and leaves colored bands at the contacts. Stress-induced birefringence viewed between crossed polarizers. [Harvard Natural Sciences Lecture Demonstrations, Photoelasticity](https://sciencedemonstrations.fas.harvard.edu/presentations/photoelasticity) · Repository rendering benchmark for material, lighting and camera-scale review. [gokayfem/glsl-studies, Dispersive Prism](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/10_dispersive_prism.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/optics/lib/06_stress_fringes_between_crossed_polarizers.glsl)

#### Shader `optics-lib-07-calcite-double-imaging`

- **Study** [Calcite double imaging](optics/lib/07_calcite_double_imaging.glsl)
- **Feature and reference** Clipped cleavage corners and internal planes break up a rotating rhombohedron. The exposed target stays single and the target seen through the top splits. Ordinary image stays fixed while the extraordinary image rotates around it. [R. Nave, HyperPhysics, Georgia State University, Calcite](https://230nsc1.phy-astr.gsu.edu/hbase/phyopt/biref3.html) · Cleaved specimen over ruler markings and a doubled printed target. [Earth Science Australia; page text credits Roger Cicala, specimen photographer unlisted, Double Vision — Iceland Spar](https://earthsci.org/story/double_vision/double_vision.html) · Repository rendering benchmark for material, lighting and camera-scale review. [gokayfem/glsl-studies, Dispersive Prism](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/10_dispersive_prism.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/optics/lib/07_calcite_double_imaging.glsl)

#### Shader `optics-lib-08-graded-index-rod-lens`

- **Study** [Graded-index rod lens](optics/lib/08_graded_index_rod_lens.glsl)
- **Feature and reference** Five illuminated paths cross inside a cylindrical rod on saddles. Their outgoing segments meet on a separate screen, and input tilt moves the spot. Plane-ended rod with a continuous radial index gradient that bends rays internally. [GRINTECH GmbH, Gradient Index (GRIN) Lenses – An Introduction](https://www.grintech.de/wp-content/uploads/2026/01/GRINTECH-Catalog-GRIN-Rod-Lenses-01-2026.pdf) · Repository rendering benchmark for material, lighting and camera-scale review. [gokayfem/glsl-studies, Dispersive Prism](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/10_dispersive_prism.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/optics/lib/08_graded_index_rod_lens.glsl)

#### Shader `optics-lib-09-privacy-microlouver-film`

- **Study** [Privacy microlouver film](optics/lib/09_privacy_microlouver_film.glsl)
- **Feature and reference** A curved laminate lifts away from a beveled display. The true camera yaw extinguishes the covered rings while the exposed display stays visible. Embedded black microlouvers limit off-axis light transmission. [3M Display Materials &amp; Systems Division, 3M Light Control Films — Application Guide](https://multimedia.3m.com/mws/media/1839616O/3m-light-control-films-app-guide-75050141359-pdf.pdf) · Repository rendering benchmark for material, lighting and camera-scale review. [gokayfem/glsl-studies, Dispersive Prism](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/10_dispersive_prism.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/optics/lib/09_privacy_microlouver_film.glsl)

#### Shader `optics-lib-10-cylindrical-anamorphic-lens`

- **Study** [Cylindrical anamorphic lens](optics/lib/10_cylindrical_anamorphic_lens.glsl)
- **Feature and reference** A thick plano-convex cylinder rests on four slender supports above an ink chart. Refraction on both surfaces magnifies the rings along the powered meridian. Cylindrical curvature provides magnification in one axis. [Edmund Optics, What are Cylinder Lenses?](https://www.edmundoptics.com/ViewDocument/UV_Optics_Brochure_18_web.pdf) · Repository rendering benchmark for material, lighting and camera-scale review. [gokayfem/glsl-studies, Dispersive Prism](https://github.com/gokayfem/glsl-studies/blob/main/previews/interfaces/10_dispersive_prism.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/optics/lib/10_cylindrical_anamorphic_lens.glsl)

#### Shader `optics-lib-11-overlapping-blades-of-a-variable-iris`

- **Study** [Overlapping blades of a variable iris](optics/lib/11_overlapping_blades_of_a_variable_iris.glsl)
- **Feature and reference** A cutaway cover reveals raised leaf edges and brass pivots above a fixed reticle. Opening the iris admits the outer reticle ring. Pivoting spring-steel leaves within a rigid circular iris housing. [Thorlabs, Optomechanics — Zero-Aperture Iris Diaphragms](https://www.thorlabs.com/catalogpages/V21/324.PDF) · Manufacturer photograph of compact metal shutter housing and aperture leaves. [Thorlabs, Diaphragm Shutter](https://www.thorlabs.com/newgrouppage9.cfm?objectgroup_id=17251) · Repository rendering benchmark for material, lighting and camera-scale review. [gokayfem/glsl-studies, Caged Ball Bearing](https://github.com/gokayfem/glsl-studies/blob/main/previews/mechanical/07_caged_ball_bearing.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/optics/lib/11_overlapping_blades_of_a_variable_iris.glsl)

### Local deformation

#### Shader `deformation-lib-01-hose-kink-with-a-collapsing-bore`

- **Study** [Hose kink with a collapsing bore](deformation/lib/01_hose_kink_with_a_collapsing_bore.glsl)
- **Feature and reference** A section through a reinforced hose shows the liner, fabric cords, wrinkled inner radius and pinching lumen. The unloaded end stays round. Cross-section ovalization and localized buckling under bending, interpreted qualitatively in a rubber hose. [Edmundo Corona and Stelios Kyriakides, An experimental investigation of the degradation and buckling of circular tubes under cyclic bending and external pressure](https://doi.org/10.1016/0263-8231%2891%2990048-N) · Repository rendering benchmark for material, lighting and camera-scale review. [gokayfem/glsl-studies, Caged Ball Bearing](https://github.com/gokayfem/glsl-studies/blob/main/previews/mechanical/07_caged_ball_bearing.jpg)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/deformation/lib/01_hose_kink_with_a_collapsing_bore.glsl)

#### Shader `deformation-lib-02-folding-bellows`

- **Study** [Folding bellows](deformation/lib/02_folding_bellows.glsl)
- **Feature and reference** Twelve thin paired diaphragms run between bored, drilled flanges. The welded crests stay distinct as the pitch contracts. Alternating inner and outer weld radii and solid end fittings. [VACOM, Edge Welded Bellows — Design and Connectors](https://www.vacom.net/fileadmin/user_upload/1.vacom.net/5.Downloads/5.10Katalog/VACOM_Catalog_Edge_Welded_Bellows_2021.pdf) · Repository rendering benchmark for material, lighting and camera-scale review. [gokayfem/glsl-studies, Caged Ball Bearing](https://github.com/gokayfem/glsl-studies/blob/main/previews/mechanical/07_caged_ball_bearing.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/deformation/lib/02_folding_bellows.glsl)

#### Shader `deformation-lib-03-soft-contact-flattening`

- **Study** [Soft contact flattening](deformation/lib/03_soft_contact_flattening.glsl)
- **Feature and reference** A steel ram presses an amber elastomer against a marked platen. The upper shoulder flattens, the body spreads and the contact radius increases. Changing rubber sphere contact radius under loading against glass. [Yoshihiro Morishita, Hiroshi Morita, Daisaku Kaneko, and Masao Doi, Contact Dynamics in the Adhesion Process between Spherical Polydimethylsiloxane Rubber and Glass Substrate](https://doi.org/10.1021/la8024155) · Repository rendering benchmark for material, lighting and camera-scale review. [gokayfem/glsl-studies, Jelly](https://github.com/gokayfem/glsl-studies/blob/main/previews/materials/04_jelly.jpg)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas)
- **Repository history** [File history](https://github.com/gokayfem/glsl-studies/commits/main/deformation/lib/03_soft_contact_flattening.glsl)

#### Shader `deformation-lib-04-euler-buckling-thin-strip`

- **Study** [Euler buckling thin strip](deformation/lib/04_euler_buckling_thin_strip.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Physical mechanical/material deformation reference (euler buckling thin strip)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [cc20639](https://github.com/gokayfem/glsl-studies/commit/cc20639a2d746ec674c4a4c6596e9458198cb9a7)

#### Shader `deformation-lib-05-crumpled-foil-developable-ridges`

- **Study** [Crumpled foil developable ridges](deformation/lib/05_crumpled_foil_developable_ridges.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Physical mechanical/material deformation reference (crumpled foil developable ridges)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [cc20639](https://github.com/gokayfem/glsl-studies/commit/cc20639a2d746ec674c4a4c6596e9458198cb9a7)

#### Shader `deformation-lib-06-tensile-necking-and-luders-bands`

- **Study** [Tensile necking and luders bands](deformation/lib/06_tensile_necking_and_luders_bands.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Physical mechanical/material deformation reference (tensile necking and luders bands)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [cc20639](https://github.com/gokayfem/glsl-studies/commit/cc20639a2d746ec674c4a4c6596e9458198cb9a7)

#### Shader `deformation-lib-07-tearing-membrane-crack-tip`

- **Study** [Tearing membrane crack tip](deformation/lib/07_tearing_membrane_crack_tip.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Physical mechanical/material deformation reference (tearing membrane crack tip)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [cc20639](https://github.com/gokayfem/glsl-studies/commit/cc20639a2d746ec674c4a4c6596e9458198cb9a7)

#### Shader `deformation-lib-08-torsion-bar-shear-wrinkles`

- **Study** [Torsion bar shear wrinkles](deformation/lib/08_torsion_bar_shear_wrinkles.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Physical mechanical/material deformation reference (torsion bar shear wrinkles)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [cc20639](https://github.com/gokayfem/glsl-studies/commit/cc20639a2d746ec674c4a4c6596e9458198cb9a7)

#### Shader `deformation-lib-09-hertzian-indentation-rim-pileup`

- **Study** [Hertzian indentation rim pileup](deformation/lib/09_hertzian_indentation_rim_pileup.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Physical mechanical/material deformation reference (hertzian indentation rim pileup)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [cc20639](https://github.com/gokayfem/glsl-studies/commit/cc20639a2d746ec674c4a4c6596e9458198cb9a7)

#### Shader `deformation-lib-10-miura-ori-origami-tessellation`

- **Study** [Miura ori origami tessellation](deformation/lib/10_miura_ori_origami_tessellation.glsl)
- **Method or model it implements** Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Physical mechanical/material deformation reference (miura ori origami tessellation)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [cc20639](https://github.com/gokayfem/glsl-studies/commit/cc20639a2d746ec674c4a4c6596e9458198cb9a7)

### Biological skin and soft tissue

#### Shader `skin-lib-01-skin-microrelief-and-pores`

- **Study** [Skin microrelief and pores](skin/lib/01_skin_microrelief_and_pores.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Anatomical and dermatological surface microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [5710261](https://github.com/gokayfem/glsl-studies/commit/57102610a8e47c3c46b08b916371e1ba7771713f)

#### Shader `skin-lib-02-knuckle-flexion-creases`

- **Study** [Knuckle flexion creases](skin/lib/02_knuckle_flexion_creases.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Anatomical and dermatological surface microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [5710261](https://github.com/gokayfem/glsl-studies/commit/57102610a8e47c3c46b08b916371e1ba7771713f)

#### Shader `skin-lib-03-fingernail-plate-and-cuticle`

- **Study** [Fingernail plate and cuticle](skin/lib/03_fingernail_plate_and_cuticle.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Anatomical and dermatological surface microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [5710261](https://github.com/gokayfem/glsl-studies/commit/57102610a8e47c3c46b08b916371e1ba7771713f)

#### Shader `skin-lib-04-goosebumps-piloerection`

- **Study** [Goosebumps piloerection](skin/lib/04_goosebumps_piloerection.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Anatomical and dermatological surface microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [5710261](https://github.com/gokayfem/glsl-studies/commit/57102610a8e47c3c46b08b916371e1ba7771713f)

#### Shader `skin-lib-05-subdermal-veins-under-thin-skin`

- **Study** [Subdermal veins under thin skin](skin/lib/05_subdermal_veins_under_thin_skin.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Anatomical and dermatological surface microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [5710261](https://github.com/gokayfem/glsl-studies/commit/57102610a8e47c3c46b08b916371e1ba7771713f)

#### Shader `skin-lib-06-tooth-enamel-perikymata-and-dentin`

- **Study** [Tooth enamel perikymata and dentin](skin/lib/06_tooth_enamel_perikymata_and_dentin.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Anatomical and dermatological surface microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [5710261](https://github.com/gokayfem/glsl-studies/commit/57102610a8e47c3c46b08b916371e1ba7771713f)

#### Shader `skin-lib-07-trabecular-spongy-bone-cutaway`

- **Study** [Trabecular spongy bone cutaway](skin/lib/07_trabecular_spongy_bone_cutaway.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Anatomical and dermatological surface microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [5710261](https://github.com/gokayfem/glsl-studies/commit/57102610a8e47c3c46b08b916371e1ba7771713f)

#### Shader `skin-lib-08-wet-sweat-beads-on-skin`

- **Study** [Wet sweat beads on skin](skin/lib/08_wet_sweat_beads_on_skin.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Anatomical and dermatological surface microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [5710261](https://github.com/gokayfem/glsl-studies/commit/57102610a8e47c3c46b08b916371e1ba7771713f)

#### Shader `skin-lib-09-healed-scar-and-callus-transition`

- **Study** [Healed scar and callus transition](skin/lib/09_healed_scar_and_callus_transition.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Anatomical and dermatological surface microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [5710261](https://github.com/gokayfem/glsl-studies/commit/57102610a8e47c3c46b08b916371e1ba7771713f)

#### Shader `skin-lib-10-lip-vermilion-border-and-fissures`

- **Study** [Lip vermilion border and fissures](skin/lib/10_lip_vermilion_border_and_fissures.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Anatomical and dermatological surface microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [5710261](https://github.com/gokayfem/glsl-studies/commit/57102610a8e47c3c46b08b916371e1ba7771713f)

### Fired ceramics, glazes, and glass

#### Shader `ceramics-lib-01-crazed-celadon-crackle-glaze`

- **Study** [Crazed celadon crackle glaze](ceramics/lib/01_crazed_celadon_crackle_glaze.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Studio ceramic glaze, kiln-fired stoneware, and blown-glass specimen reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4750467](https://github.com/gokayfem/glsl-studies/commit/4750467ec43d4d26103e5f3b0270273ef4f0bb6e)

#### Shader `ceramics-lib-02-tenmoku-oil-spot-glaze`

- **Study** [Tenmoku oil spot glaze](ceramics/lib/02_tenmoku_oil_spot_glaze.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Studio ceramic glaze, kiln-fired stoneware, and blown-glass specimen reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4750467](https://github.com/gokayfem/glsl-studies/commit/4750467ec43d4d26103e5f3b0270273ef4f0bb6e)

#### Shader `ceramics-lib-03-kintsugi-gold-lacquer-seam`

- **Study** [Kintsugi gold lacquer seam](ceramics/lib/03_kintsugi_gold_lacquer_seam.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Studio ceramic glaze, kiln-fired stoneware, and blown-glass specimen reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4750467](https://github.com/gokayfem/glsl-studies/commit/4750467ec43d4d26103e5f3b0270273ef4f0bb6e)

#### Shader `ceramics-lib-04-translucent-bone-china-backlit`

- **Study** [Translucent bone china backlit](ceramics/lib/04_translucent_bone_china_backlit.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Studio ceramic glaze, kiln-fired stoneware, and blown-glass specimen reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4750467](https://github.com/gokayfem/glsl-studies/commit/4750467ec43d4d26103e5f3b0270273ef4f0bb6e)

#### Shader `ceramics-lib-05-unglazed-terracotta-with-grog`

- **Study** [Unglazed terracotta with grog](ceramics/lib/05_unglazed_terracotta_with_grog.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Studio ceramic glaze, kiln-fired stoneware, and blown-glass specimen reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [4750467](https://github.com/gokayfem/glsl-studies/commit/4750467ec43d4d26103e5f3b0270273ef4f0bb6e)

#### Shader `ceramics-lib-06-hand-blown-glass-seeds-and-striae`

- **Study** [Hand blown glass seeds and striae](ceramics/lib/06_hand_blown_glass_seeds_and_striae.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Studio ceramic glaze, kiln-fired stoneware, and blown-glass specimen reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4750467](https://github.com/gokayfem/glsl-studies/commit/4750467ec43d4d26103e5f3b0270273ef4f0bb6e)

#### Shader `ceramics-lib-07-laminated-safety-glass-spiderweb`

- **Study** [Laminated safety glass spiderweb](ceramics/lib/07_laminated_safety_glass_spiderweb.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Studio ceramic glaze, kiln-fired stoneware, and blown-glass specimen reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve)
- **First commit** [4750467](https://github.com/gokayfem/glsl-studies/commit/4750467ec43d4d26103e5f3b0270273ef4f0bb6e)

#### Shader `ceramics-lib-08-dichroic-kiln-fused-glass`

- **Study** [Dichroic kiln fused glass](ceramics/lib/08_dichroic_kiln_fused_glass.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Studio ceramic glaze, kiln-fired stoneware, and blown-glass specimen reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [4750467](https://github.com/gokayfem/glsl-studies/commit/4750467ec43d4d26103e5f3b0270273ef4f0bb6e)

#### Shader `ceramics-lib-09-acid-etched-frosted-glass-stencil`

- **Study** [Acid etched frosted glass stencil](ceramics/lib/09_acid_etched_frosted_glass_stencil.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Studio ceramic glaze, kiln-fired stoneware, and blown-glass specimen reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [4750467](https://github.com/gokayfem/glsl-studies/commit/4750467ec43d4d26103e5f3b0270273ef4f0bb6e)

#### Shader `ceramics-lib-10-ash-glaze-drip-over-raw-clay`

- **Study** [Ash glaze drip over raw clay](ceramics/lib/10_ash_glaze_drip_over_raw_clay.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Studio ceramic glaze, kiln-fired stoneware, and blown-glass specimen reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [4750467](https://github.com/gokayfem/glsl-studies/commit/4750467ec43d4d26103e5f3b0270273ef4f0bb6e)

### Food and culinary microstructures

#### Shader `food-lib-01-sourdough-open-crumb-alveoli`

- **Study** [Sourdough open crumb alveoli](food/lib/01_sourdough_open_crumb_alveoli.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Culinary macro-photography and food-science microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [34ee446](https://github.com/gokayfem/glsl-studies/commit/34ee446c271f87e4969b24f3c0919396a7c5cbc8)

#### Shader `food-lib-02-laminated-croissant-pastry-layers`

- **Study** [Laminated croissant pastry layers](food/lib/02_laminated_croissant_pastry_layers.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Culinary macro-photography and food-science microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [34ee446](https://github.com/gokayfem/glsl-studies/commit/34ee446c271f87e4969b24f3c0919396a7c5cbc8)

#### Shader `food-lib-03-marbled-beef-muscle-and-fat`

- **Study** [Marbled beef muscle and fat](food/lib/03_marbled_beef_muscle_and_fat.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Culinary macro-photography and food-science microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [34ee446](https://github.com/gokayfem/glsl-studies/commit/34ee446c271f87e4969b24f3c0919396a7c5cbc8)

#### Shader `food-lib-04-tempered-chocolate-snap-fracture`

- **Study** [Tempered chocolate snap fracture](food/lib/04_tempered_chocolate_snap_fracture.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Culinary macro-photography and food-science microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [34ee446](https://github.com/gokayfem/glsl-studies/commit/34ee446c271f87e4969b24f3c0919396a7c5cbc8)

#### Shader `food-lib-05-bubbling-broiled-cheese-crust`

- **Study** [Bubbling broiled cheese crust](food/lib/05_bubbling_broiled_cheese_crust.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Culinary macro-photography and food-science microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [34ee446](https://github.com/gokayfem/glsl-studies/commit/34ee446c271f87e4969b24f3c0919396a7c5cbc8)

#### Shader `food-lib-06-espresso-crema-and-latte-art`

- **Study** [Espresso crema and latte art](food/lib/06_espresso_crema_and_latte_art.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Culinary macro-photography and food-science microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [34ee446](https://github.com/gokayfem/glsl-studies/commit/34ee446c271f87e4969b24f3c0919396a7c5cbc8)

#### Shader `food-lib-07-caramelized-creme-brulee-crack`

- **Study** [Caramelized creme brulee crack](food/lib/07_caramelized_creme_brulee_crack.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Culinary macro-photography and food-science microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [34ee446](https://github.com/gokayfem/glsl-studies/commit/34ee446c271f87e4969b24f3c0919396a7c5cbc8)

#### Shader `food-lib-08-whipped-meringue-ribbon-peaks`

- **Study** [Whipped meringue ribbon peaks](food/lib/08_whipped_meringue_ribbon_peaks.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Culinary macro-photography and food-science microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [34ee446](https://github.com/gokayfem/glsl-studies/commit/34ee446c271f87e4969b24f3c0919396a7c5cbc8)

#### Shader `food-lib-09-crystallized-rock-candy-stick`

- **Study** [Crystallized rock candy stick](food/lib/09_crystallized_rock_candy_stick.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Culinary macro-photography and food-science microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [34ee446](https://github.com/gokayfem/glsl-studies/commit/34ee446c271f87e4969b24f3c0919396a7c5cbc8)

#### Shader `food-lib-10-deep-fried-blistered-batter`

- **Study** [Deep fried blistered batter](food/lib/10_deep_fried_blistered_batter.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** Culinary macro-photography and food-science microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [34ee446](https://github.com/gokayfem/glsl-studies/commit/34ee446c271f87e4969b24f3c0919396a7c5cbc8)

### Granular media, powders, and soils

#### Shader `granular-lib-01-dry-sand-avalanche-and-repose`

- **Study** [Dry sand avalanche and repose](granular/lib/01_dry_sand_avalanche_and_repose.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Sedimentology, soil science, and granular-pack macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [1c02d7a](https://github.com/gokayfem/glsl-studies/commit/1c02d7aa025c7ab1bb35491244e9820b58c94a08)

#### Shader `granular-lib-02-wet-to-dry-sand-capillary-fringe`

- **Study** [Wet to dry sand capillary fringe](granular/lib/02_wet_to_dry_sand_capillary_fringe.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Sedimentology, soil science, and granular-pack macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [1c02d7a](https://github.com/gokayfem/glsl-studies/commit/1c02d7aa025c7ab1bb35491244e9820b58c94a08)

#### Shader `granular-lib-03-sorted-shingle-and-pebble-bed`

- **Study** [Sorted shingle and pebble bed](granular/lib/03_sorted_shingle_and_pebble_bed.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Sedimentology, soil science, and granular-pack macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [1c02d7a](https://github.com/gokayfem/glsl-studies/commit/1c02d7aa025c7ab1bb35491244e9820b58c94a08)

#### Shader `granular-lib-04-impact-crater-in-flour-powder`

- **Study** [Impact crater in flour powder](granular/lib/04_impact_crater_in_flour_powder.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Sedimentology, soil science, and granular-pack macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [1c02d7a](https://github.com/gokayfem/glsl-studies/commit/1c02d7aa025c7ab1bb35491244e9820b58c94a08)

#### Shader `granular-lib-05-soil-horizon-profile-cutaway`

- **Study** [Soil horizon profile cutaway](granular/lib/05_soil_horizon_profile_cutaway.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Sedimentology, soil science, and granular-pack macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [1c02d7a](https://github.com/gokayfem/glsl-studies/commit/1c02d7aa025c7ab1bb35491244e9820b58c94a08)

#### Shader `granular-lib-06-glowing-ash-and-charcoal-bed`

- **Study** [Glowing ash and charcoal bed](granular/lib/06_glowing_ash_and_charcoal_bed.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** Sedimentology, soil science, and granular-pack macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [1c02d7a](https://github.com/gokayfem/glsl-studies/commit/1c02d7aa025c7ab1bb35491244e9820b58c94a08)

#### Shader `granular-lib-07-coarse-sea-salt-hopper-flakes`

- **Study** [Coarse sea salt hopper flakes](granular/lib/07_coarse_sea_salt_hopper_flakes.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Sedimentology, soil science, and granular-pack macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [1c02d7a](https://github.com/gokayfem/glsl-studies/commit/1c02d7aa025c7ab1bb35491244e9820b58c94a08)

#### Shader `granular-lib-08-roasted-coffee-grounds-heap`

- **Study** [Roasted coffee grounds heap](granular/lib/08_roasted_coffee_grounds_heap.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Sedimentology, soil science, and granular-pack macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [1c02d7a](https://github.com/gokayfem/glsl-studies/commit/1c02d7aa025c7ab1bb35491244e9820b58c94a08)

#### Shader `granular-lib-09-wind-sorted-ripple-crests`

- **Study** [Wind sorted ripple crests](granular/lib/09_wind_sorted_ripple_crests.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Sedimentology, soil science, and granular-pack macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [1c02d7a](https://github.com/gokayfem/glsl-studies/commit/1c02d7aa025c7ab1bb35491244e9820b58c94a08)

#### Shader `granular-lib-10-crumbling-dried-clay-clods`

- **Study** [Crumbling dried clay clods](granular/lib/10_crumbling_dried_clay_clods.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Sedimentology, soil science, and granular-pack macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [1c02d7a](https://github.com/gokayfem/glsl-studies/commit/1c02d7aa025c7ab1bb35491244e9820b58c94a08)

### Combustion, plasma, and thermal phenomena

#### Shader `thermal-lib-01-pahoehoe-lava-crust-folding`

- **Study** [Pahoehoe lava crust folding](thermal/lib/01_pahoehoe_lava_crust_folding.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** High-speed combustion, plasma discharge, and blackbody pyrometry reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [095539c](https://github.com/gokayfem/glsl-studies/commit/095539cf5621a512f129e63ddaedc38be54c6d80)

#### Shader `thermal-lib-02-steel-heat-tempering-oxide-band`

- **Study** [Steel heat tempering oxide band](thermal/lib/02_steel_heat_tempering_oxide_band.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** High-speed combustion, plasma discharge, and blackbody pyrometry reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [095539c](https://github.com/gokayfem/glsl-studies/commit/095539cf5621a512f129e63ddaedc38be54c6d80)

#### Shader `thermal-lib-03-lichtenberg-electrical-breakdown`

- **Study** [Lichtenberg electrical breakdown](thermal/lib/03_lichtenberg_electrical_breakdown.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** High-speed combustion, plasma discharge, and blackbody pyrometry reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [095539c](https://github.com/gokayfem/glsl-studies/commit/095539cf5621a512f129e63ddaedc38be54c6d80)

#### Shader `thermal-lib-04-laminar-to-turbulent-candle-flame`

- **Study** [Laminar to turbulent candle flame](thermal/lib/04_laminar_to_turbulent_candle_flame.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** High-speed combustion, plasma discharge, and blackbody pyrometry reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Jorge Jimenez, Interleaved Gradient Noise](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)
- **First commit** [095539c](https://github.com/gokayfem/glsl-studies/commit/095539cf5621a512f129e63ddaedc38be54c6d80)

#### Shader `thermal-lib-05-jacobs-ladder-plasma-arc`

- **Study** [Jacobs ladder plasma arc](thermal/lib/05_jacobs_ladder_plasma_arc.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** High-speed combustion, plasma discharge, and blackbody pyrometry reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [095539c](https://github.com/gokayfem/glsl-studies/commit/095539cf5621a512f129e63ddaedc38be54c6d80)

#### Shader `thermal-lib-06-cooling-blackbody-ember-cracks`

- **Study** [Cooling blackbody ember cracks](thermal/lib/06_cooling_blackbody_ember_cracks.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Planck blackbody radiation color approximation
- **Look reference** High-speed combustion, plasma discharge, and blackbody pyrometry reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [095539c](https://github.com/gokayfem/glsl-studies/commit/095539cf5621a512f129e63ddaedc38be54c6d80)

#### Shader `thermal-lib-07-thermal-schlieren-mirage-plume`

- **Study** [Thermal schlieren mirage plume](thermal/lib/07_thermal_schlieren_mirage_plume.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** High-speed combustion, plasma discharge, and blackbody pyrometry reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [095539c](https://github.com/gokayfem/glsl-studies/commit/095539cf5621a512f129e63ddaedc38be54c6d80)

#### Shader `thermal-lib-08-incandescent-coiled-tungsten-filament`

- **Study** [Incandescent coiled tungsten filament](thermal/lib/08_incandescent_coiled_tungsten_filament.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** High-speed combustion, plasma discharge, and blackbody pyrometry reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [095539c](https://github.com/gokayfem/glsl-studies/commit/095539cf5621a512f129e63ddaedc38be54c6d80)

#### Shader `thermal-lib-09-welding-arc-and-molten-slag-pool`

- **Study** [Welding arc and molten slag pool](thermal/lib/09_welding_arc_and_molten_slag_pool.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** High-speed combustion, plasma discharge, and blackbody pyrometry reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [095539c](https://github.com/gokayfem/glsl-studies/commit/095539cf5621a512f129e63ddaedc38be54c6d80)

#### Shader `thermal-lib-10-corona-discharge-on-high-voltage-tip`

- **Study** [Corona discharge on high voltage tip](thermal/lib/10_corona_discharge_on_high_voltage_tip.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** High-speed combustion, plasma discharge, and blackbody pyrometry reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [095539c](https://github.com/gokayfem/glsl-studies/commit/095539cf5621a512f129e63ddaedc38be54c6d80)

### Metallurgy and industrial finishes

#### Shader `metals-lib-01-radial-turned-brushed-aluminum`

- **Study** [Radial turned brushed aluminum](metals/lib/01_radial_turned_brushed_aluminum.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Metallurgical surface finish, anodizing, and industrial patina reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4778681](https://github.com/gokayfem/glsl-studies/commit/477868100fc425da311773e5b1520486f420973f)

#### Shader `metals-lib-02-galvanized-zinc-spangle`

- **Study** [Galvanized zinc spangle](metals/lib/02_galvanized_zinc_spangle.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Metallurgical surface finish, anodizing, and industrial patina reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4778681](https://github.com/gokayfem/glsl-studies/commit/477868100fc425da311773e5b1520486f420973f)

#### Shader `metals-lib-03-metallic-flake-clearcoat-car-paint`

- **Study** [Metallic flake clearcoat car paint](metals/lib/03_metallic_flake_clearcoat_car_paint.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Metallurgical surface finish, anodizing, and industrial patina reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4778681](https://github.com/gokayfem/glsl-studies/commit/477868100fc425da311773e5b1520486f420973f)

#### Shader `metals-lib-04-anodized-titanium-interference-finish`

- **Study** [Anodized titanium interference finish](metals/lib/04_anodized_titanium_interference_finish.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Metallurgical surface finish, anodizing, and industrial patina reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4778681](https://github.com/gokayfem/glsl-studies/commit/477868100fc425da311773e5b1520486f420973f)

#### Shader `metals-lib-05-sand-cast-iron-stipple-and-parting-line`

- **Study** [Sand cast iron stipple and parting line](metals/lib/05_sand_cast_iron_stipple_and_parting_line.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Metallurgical surface finish, anodizing, and industrial patina reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4778681](https://github.com/gokayfem/glsl-studies/commit/477868100fc425da311773e5b1520486f420973f)

#### Shader `metals-lib-06-powder-coat-orange-peel-texture`

- **Study** [Powder coat orange peel texture](metals/lib/06_powder_coat_orange_peel_texture.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Metallurgical surface finish, anodizing, and industrial patina reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4778681](https://github.com/gokayfem/glsl-studies/commit/477868100fc425da311773e5b1520486f420973f)

#### Shader `metals-lib-07-engine-turned-perlon-guilloche`

- **Study** [Engine turned perlon guilloche](metals/lib/07_engine_turned_perlon_guilloche.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Metallurgical surface finish, anodizing, and industrial patina reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4778681](https://github.com/gokayfem/glsl-studies/commit/477868100fc425da311773e5b1520486f420973f)

#### Shader `metals-lib-08-electroplated-chrome-blistering`

- **Study** [Electroplated chrome blistering](metals/lib/08_electroplated_chrome_blistering.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Metallurgical surface finish, anodizing, and industrial patina reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4778681](https://github.com/gokayfem/glsl-studies/commit/477868100fc425da311773e5b1520486f420973f)

#### Shader `metals-lib-09-case-hardened-color-bluing`

- **Study** [Case hardened color bluing](metals/lib/09_case_hardened_color_bluing.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Metallurgical surface finish, anodizing, and industrial patina reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4778681](https://github.com/gokayfem/glsl-studies/commit/477868100fc425da311773e5b1520486f420973f)

#### Shader `metals-lib-10-lead-free-solder-fillet-and-flux`

- **Study** [Lead free solder fillet and flux](metals/lib/10_lead_free_solder_fillet_and_flux.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Metallurgical surface finish, anodizing, and industrial patina reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [4778681](https://github.com/gokayfem/glsl-studies/commit/477868100fc425da311773e5b1520486f420973f)

### Foams, emulsions, and porous solids

#### Shader `foams-lib-01-soap-suds-plateau-borders`

- **Study** [Soap suds plateau borders](foams/lib/01_soap_suds_plateau_borders.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Cellular foam, trabecular solid, and emulsion microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [6707823](https://github.com/gokayfem/glsl-studies/commit/67078235925e24587d290e462bff5e474a95a03f)

#### Shader `foams-lib-02-breaking-sea-foam-lace-web`

- **Study** [Breaking sea foam lace web](foams/lib/02_breaking_sea_foam_lace_web.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Cellular foam, trabecular solid, and emulsion microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [6707823](https://github.com/gokayfem/glsl-studies/commit/67078235925e24587d290e462bff5e474a95a03f)

#### Shader `foams-lib-03-open-cell-polyurethane-sponge`

- **Study** [Open cell polyurethane sponge](foams/lib/03_open_cell_polyurethane_sponge.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Cellular foam, trabecular solid, and emulsion microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [6707823](https://github.com/gokayfem/glsl-studies/commit/67078235925e24587d290e462bff5e474a95a03f)

#### Shader `foams-lib-04-volcanic-pumice-vesicles`

- **Study** [Volcanic pumice vesicles](foams/lib/04_volcanic_pumice_vesicles.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Cellular foam, trabecular solid, and emulsion microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [6707823](https://github.com/gokayfem/glsl-studies/commit/67078235925e24587d290e462bff5e474a95a03f)

#### Shader `foams-lib-05-natural-cork-lenticels-and-cells`

- **Study** [Natural cork lenticels and cells](foams/lib/05_natural_cork_lenticels_and_cells.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994)
- **Look reference** Cellular foam, trabecular solid, and emulsion microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [6707823](https://github.com/gokayfem/glsl-studies/commit/67078235925e24587d290e462bff5e474a95a03f)

#### Shader `foams-lib-06-silica-aerogel-rayleigh-haze`

- **Study** [Silica aerogel rayleigh haze](foams/lib/06_silica_aerogel_rayleigh_haze.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Cellular foam, trabecular solid, and emulsion microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [6707823](https://github.com/gokayfem/glsl-studies/commit/67078235925e24587d290e462bff5e474a95a03f)

#### Shader `foams-lib-07-polystyrene-expanded-bead-foam`

- **Study** [Polystyrene expanded bead foam](foams/lib/07_polystyrene_expanded_bead_foam.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Cellular foam, trabecular solid, and emulsion microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [6707823](https://github.com/gokayfem/glsl-studies/commit/67078235925e24587d290e462bff5e474a95a03f)

#### Shader `foams-lib-08-oil-in-water-emulsion-droplets`

- **Study** [Oil in water emulsion droplets](foams/lib/08_oil_in_water_emulsion_droplets.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Cellular foam, trabecular solid, and emulsion microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [6707823](https://github.com/gokayfem/glsl-studies/commit/67078235925e24587d290e462bff5e474a95a03f)

#### Shader `foams-lib-09-acoustic-wedge-micro-foam`

- **Study** [Acoustic wedge micro foam](foams/lib/09_acoustic_wedge_micro_foam.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Cellular foam, trabecular solid, and emulsion microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [6707823](https://github.com/gokayfem/glsl-studies/commit/67078235925e24587d290e462bff5e474a95a03f)

#### Shader `foams-lib-10-cappuccino-microfoam-drainage`

- **Study** [Cappuccino microfoam drainage](foams/lib/10_cappuccino_microfoam_drainage.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Cellular foam, trabecular solid, and emulsion microstructure reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [6707823](https://github.com/gokayfem/glsl-studies/commit/67078235925e24587d290e462bff5e474a95a03f)

### Electronics, microfabrication, and displays

#### Shader `electronics-lib-01-rgb-oled-pentile-subpixel-matrix`

- **Study** [Rgb oled pentile subpixel matrix](electronics/lib/01_rgb_oled_pentile_subpixel_matrix.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Semiconductor wafer, PCB, and display subpixel macro reference
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [14ad58d](https://github.com/gokayfem/glsl-studies/commit/14ad58d3f6b17afb032a954a7170a9e018e6a625)

#### Shader `electronics-lib-02-crt-aperture-grille-phosphor-stripes`

- **Study** [Crt aperture grille phosphor stripes](electronics/lib/02_crt_aperture_grille_phosphor_stripes.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Semiconductor wafer, PCB, and display subpixel macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [14ad58d](https://github.com/gokayfem/glsl-studies/commit/14ad58d3f6b17afb032a954a7170a9e018e6a625)

#### Shader `electronics-lib-03-pcb-solder-mask-and-copper-traces`

- **Study** [Pcb solder mask and copper traces](electronics/lib/03_pcb_solder_mask_and_copper_traces.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Semiconductor wafer, PCB, and display subpixel macro reference
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [14ad58d](https://github.com/gokayfem/glsl-studies/commit/14ad58d3f6b17afb032a954a7170a9e018e6a625)

#### Shader `electronics-lib-04-silicon-wafer-die-diffraction`

- **Study** [Silicon wafer die diffraction](electronics/lib/04_silicon_wafer_die_diffraction.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Semiconductor wafer, PCB, and display subpixel macro reference
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [14ad58d](https://github.com/gokayfem/glsl-studies/commit/14ad58d3f6b17afb032a954a7170a9e018e6a625)

#### Shader `electronics-lib-05-e-ink-microcapsule-stipple`

- **Study** [E ink microcapsule stipple](electronics/lib/05_e_ink_microcapsule_stipple.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Semiconductor wafer, PCB, and display subpixel macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [14ad58d](https://github.com/gokayfem/glsl-studies/commit/14ad58d3f6b17afb032a954a7170a9e018e6a625)

#### Shader `electronics-lib-06-nixie-tube-stacked-cathode-glow`

- **Study** [Nixie tube stacked cathode glow](electronics/lib/06_nixie_tube_stacked_cathode_glow.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Semiconductor wafer, PCB, and display subpixel macro reference
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [14ad58d](https://github.com/gokayfem/glsl-studies/commit/14ad58d3f6b17afb032a954a7170a9e018e6a625)

#### Shader `electronics-lib-07-monocrystalline-solar-cell-grid`

- **Study** [Monocrystalline solar cell grid](electronics/lib/07_monocrystalline_solar_cell_grid.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** Semiconductor wafer, PCB, and display subpixel macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [14ad58d](https://github.com/gokayfem/glsl-studies/commit/14ad58d3f6b17afb032a954a7170a9e018e6a625)

#### Shader `electronics-lib-08-braided-tinned-copper-shielding`

- **Study** [Braided tinned copper shielding](electronics/lib/08_braided_tinned_copper_shielding.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Semiconductor wafer, PCB, and display subpixel macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [14ad58d](https://github.com/gokayfem/glsl-studies/commit/14ad58d3f6b17afb032a954a7170a9e018e6a625)

#### Shader `electronics-lib-09-vfd-vacuum-fluorescent-segments`

- **Study** [Vfd vacuum fluorescent segments](electronics/lib/09_vfd_vacuum_fluorescent_segments.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Semiconductor wafer, PCB, and display subpixel macro reference
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [14ad58d](https://github.com/gokayfem/glsl-studies/commit/14ad58d3f6b17afb032a954a7170a9e018e6a625)

#### Shader `electronics-lib-10-fiber-optic-faceplate-bundle`

- **Study** [Fiber optic faceplate bundle](electronics/lib/10_fiber_optic_faceplate_bundle.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Semiconductor wafer, PCB, and display subpixel macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [14ad58d](https://github.com/gokayfem/glsl-studies/commit/14ad58d3f6b17afb032a954a7170a9e018e6a625)

### Fungi, mosses, marine life, and biofilms

#### Shader `fungi_marine-lib-01-morel-mushroom-honeycomb-cap`

- **Study** [Morel mushroom honeycomb cap](fungi_marine/lib/01_morel_mushroom_honeycomb_cap.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Mycological, bryophyte, and marine invertebrate macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [c24eae6](https://github.com/gokayfem/glsl-studies/commit/c24eae67963ddb3d2a8e3b7c3b15a53784fefdfa)

#### Shader `fungi_marine-lib-02-turkey-tail-bracket-fungi`

- **Study** [Turkey tail bracket fungi](fungi_marine/lib/02_turkey_tail_bracket_fungi.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** Mycological, bryophyte, and marine invertebrate macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [c24eae6](https://github.com/gokayfem/glsl-studies/commit/c24eae67963ddb3d2a8e3b7c3b15a53784fefdfa)

#### Shader `fungi_marine-lib-03-physarum-slime-mold-vein-network`

- **Study** [Physarum slime mold vein network](fungi_marine/lib/03_physarum_slime_mold_vein_network.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Mycological, bryophyte, and marine invertebrate macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [c24eae6](https://github.com/gokayfem/glsl-studies/commit/c24eae67963ddb3d2a8e3b7c3b15a53784fefdfa)

#### Shader `fungi_marine-lib-04-sphagnum-moss-star-carpet`

- **Study** [Sphagnum moss star carpet](fungi_marine/lib/04_sphagnum_moss_star_carpet.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Mycological, bryophyte, and marine invertebrate macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [c24eae6](https://github.com/gokayfem/glsl-studies/commit/c24eae67963ddb3d2a8e3b7c3b15a53784fefdfa)

#### Shader `fungi_marine-lib-05-acorn-barnacle-cluster`

- **Study** [Acorn barnacle cluster](fungi_marine/lib/05_acorn_barnacle_cluster.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Mycological, bryophyte, and marine invertebrate macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [c24eae6](https://github.com/gokayfem/glsl-studies/commit/c24eae67963ddb3d2a8e3b7c3b15a53784fefdfa)

#### Shader `fungi_marine-lib-06-translucent-moon-jellyfish-bell`

- **Study** [Translucent moon jellyfish bell](fungi_marine/lib/06_translucent_moon_jellyfish_bell.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Mycological, bryophyte, and marine invertebrate macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [c24eae6](https://github.com/gokayfem/glsl-studies/commit/c24eae67963ddb3d2a8e3b7c3b15a53784fefdfa)

#### Shader `fungi_marine-lib-07-sea-anemone-tentacle-crown`

- **Study** [Sea anemone tentacle crown](fungi_marine/lib/07_sea_anemone_tentacle_crown.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Mycological, bryophyte, and marine invertebrate macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [c24eae6](https://github.com/gokayfem/glsl-studies/commit/c24eae67963ddb3d2a8e3b7c3b15a53784fefdfa)

#### Shader `fungi_marine-lib-08-bath-sponge-oscula-canals`

- **Study** [Bath sponge oscula canals](fungi_marine/lib/08_bath_sponge_oscula_canals.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Mycological, bryophyte, and marine invertebrate macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [c24eae6](https://github.com/gokayfem/glsl-studies/commit/c24eae67963ddb3d2a8e3b7c3b15a53784fefdfa)

#### Shader `fungi_marine-lib-09-iridescent-wet-algal-biofilm`

- **Study** [Iridescent wet algal biofilm](fungi_marine/lib/09_iridescent_wet_algal_biofilm.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Mycological, bryophyte, and marine invertebrate macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [c24eae6](https://github.com/gokayfem/glsl-studies/commit/c24eae67963ddb3d2a8e3b7c3b15a53784fefdfa)

#### Shader `fungi_marine-lib-10-bioluminescent-mycelial-rhizomorphs`

- **Study** [Bioluminescent mycelial rhizomorphs](fungi_marine/lib/10_bioluminescent_mycelial_rhizomorphs.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Mycological, bryophyte, and marine invertebrate macro reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [c24eae6](https://github.com/gokayfem/glsl-studies/commit/c24eae67963ddb3d2a8e3b7c3b15a53784fefdfa)

### Urban paving and architectural finishes

#### Shader `urban-lib-01-asphalt-aggregate-and-tar-crack`

- **Study** [Asphalt aggregate and tar crack](urban/lib/01_asphalt_aggregate_and_tar_crack.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Architectural masonry, paving, and weathered concrete surface reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [bb42233](https://github.com/gokayfem/glsl-studies/commit/bb42233096272df2cd922197c8488f508dde9090)

#### Shader `urban-lib-02-board-formed-architectural-concrete`

- **Study** [Board formed architectural concrete](urban/lib/02_board_formed_architectural_concrete.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Architectural masonry, paving, and weathered concrete surface reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [bb42233](https://github.com/gokayfem/glsl-studies/commit/bb42233096272df2cd922197c8488f508dde9090)

#### Shader `urban-lib-03-retroreflective-road-paint-beads`

- **Study** [Retroreflective road paint beads](urban/lib/03_retroreflective_road_paint_beads.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Architectural masonry, paving, and weathered concrete surface reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [bb42233](https://github.com/gokayfem/glsl-studies/commit/bb42233096272df2cd922197c8488f508dde9090)

#### Shader `urban-lib-04-wet-asphalt-puddle-and-oil-slick`

- **Study** [Wet asphalt puddle and oil slick](urban/lib/04_wet_asphalt_puddle_and_oil_slick.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Architectural masonry, paving, and weathered concrete surface reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [bb42233](https://github.com/gokayfem/glsl-studies/commit/bb42233096272df2cd922197c8488f508dde9090)

#### Shader `urban-lib-05-flaking-lime-plaster-over-lath`

- **Study** [Flaking lime plaster over lath](urban/lib/05_flaking_lime_plaster_over_lath.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007)
- **Look reference** Architectural masonry, paving, and weathered concrete surface reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [bb42233](https://github.com/gokayfem/glsl-studies/commit/bb42233096272df2cd922197c8488f508dde9090)

#### Shader `urban-lib-06-exposed-aggregate-sidewalk-slab`

- **Study** [Exposed aggregate sidewalk slab](urban/lib/06_exposed_aggregate_sidewalk_slab.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007)
- **Look reference** Architectural masonry, paving, and weathered concrete surface reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [bb42233](https://github.com/gokayfem/glsl-studies/commit/bb42233096272df2cd922197c8488f508dde9090)

#### Shader `urban-lib-07-tactile-paving-truncated-domes`

- **Study** [Tactile paving truncated domes](urban/lib/07_tactile_paving_truncated_domes.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Architectural masonry, paving, and weathered concrete surface reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [bb42233](https://github.com/gokayfem/glsl-studies/commit/bb42233096272df2cd922197c8488f508dde9090)

#### Shader `urban-lib-08-cast-iron-manhole-tread-pattern`

- **Study** [Cast iron manhole tread pattern](urban/lib/08_cast_iron_manhole_tread_pattern.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** Architectural masonry, paving, and weathered concrete surface reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [bb42233](https://github.com/gokayfem/glsl-studies/commit/bb42233096272df2cd922197c8488f508dde9090)

#### Shader `urban-lib-09-weathered-terracotta-stucco-wash`

- **Study** [Weathered terracotta stucco wash](urban/lib/09_weathered_terracotta_stucco_wash.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Architectural masonry, paving, and weathered concrete surface reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [bb42233](https://github.com/gokayfem/glsl-studies/commit/bb42233096272df2cd922197c8488f508dde9090)

#### Shader `urban-lib-10-expansion-joint-elastomeric-sealant`

- **Study** [Expansion joint elastomeric sealant](urban/lib/10_expansion_joint_elastomeric_sealant.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007)
- **Look reference** Architectural masonry, paving, and weathered concrete surface reference
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [bb42233](https://github.com/gokayfem/glsl-studies/commit/bb42233096272df2cd922197c8488f508dde9090)

### Consistent-palette game VFX

All 10 standalone shaders in this collection are 100% procedural GLSL ES 3.00 with zero external textures, meshes, or model weights. Non-bundled visual moodboard stills generated via ByteDance Seedream v4.5 (`fal.ai`) were used strictly as look-development references during authoring and are not distributed in this repository.

#### Shader `vfx_palette-lib-01-arcane-slash-arc`

- **Study** [Arcane slash arc](vfx_palette/lib/01_arcane_slash_arc.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) arcane indigo/cobalt/cyan/gold visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [913ad1c](https://github.com/gokayfem/glsl-studies/commit/913ad1cca33ddd114e77fb6083ac20e2c9250603)

#### Shader `vfx_palette-lib-02-arcane-shield-hex-barrier`

- **Study** [Arcane shield hex barrier](vfx_palette/lib/02_arcane_shield_hex_barrier.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) arcane indigo/cobalt/cyan/gold visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [913ad1c](https://github.com/gokayfem/glsl-studies/commit/913ad1cca33ddd114e77fb6083ac20e2c9250603)

#### Shader `vfx_palette-lib-03-arcane-blink-teleport-burst`

- **Study** [Arcane blink teleport burst](vfx_palette/lib/03_arcane_blink_teleport_burst.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) arcane indigo/cobalt/cyan/gold visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Jorge Jimenez, Interleaved Gradient Noise](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)
- **First commit** [913ad1c](https://github.com/gokayfem/glsl-studies/commit/913ad1cca33ddd114e77fb6083ac20e2c9250603)

#### Shader `vfx_palette-lib-04-arcane-ground-slam-sigil`

- **Study** [Arcane ground slam sigil](vfx_palette/lib/04_arcane_ground_slam_sigil.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) arcane indigo/cobalt/cyan/gold visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [913ad1c](https://github.com/gokayfem/glsl-studies/commit/913ad1cca33ddd114e77fb6083ac20e2c9250603)

#### Shader `vfx_palette-lib-05-arcane-homing-orb-trail`

- **Study** [Arcane homing orb trail](vfx_palette/lib/05_arcane_homing_orb_trail.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) arcane indigo/cobalt/cyan/gold visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [913ad1c](https://github.com/gokayfem/glsl-studies/commit/913ad1cca33ddd114e77fb6083ac20e2c9250603)

#### Shader `vfx_palette-lib-06-arcane-channeling-beam`

- **Study** [Arcane channeling beam](vfx_palette/lib/06_arcane_channeling_beam.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) arcane indigo/cobalt/cyan/gold visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [913ad1c](https://github.com/gokayfem/glsl-studies/commit/913ad1cca33ddd114e77fb6083ac20e2c9250603)

#### Shader `vfx_palette-lib-07-arcane-buff-aura-vortex`

- **Study** [Arcane buff aura vortex](vfx_palette/lib/07_arcane_buff_aura_vortex.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) arcane indigo/cobalt/cyan/gold visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [913ad1c](https://github.com/gokayfem/glsl-studies/commit/913ad1cca33ddd114e77fb6083ac20e2c9250603)

#### Shader `vfx_palette-lib-08-arcane-meteor-impact-dome`

- **Study** [Arcane meteor impact dome](vfx_palette/lib/08_arcane_meteor_impact_dome.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) arcane indigo/cobalt/cyan/gold visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [913ad1c](https://github.com/gokayfem/glsl-studies/commit/913ad1cca33ddd114e77fb6083ac20e2c9250603)

#### Shader `vfx_palette-lib-09-arcane-chain-lightning-arc`

- **Study** [Arcane chain lightning arc](vfx_palette/lib/09_arcane_chain_lightning_arc.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) arcane indigo/cobalt/cyan/gold visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [913ad1c](https://github.com/gokayfem/glsl-studies/commit/913ad1cca33ddd114e77fb6083ac20e2c9250603)

#### Shader `vfx_palette-lib-10-arcane-portal-rift-vortex`

- **Study** [Arcane portal rift vortex](vfx_palette/lib/10_arcane_portal_rift_vortex.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) arcane indigo/cobalt/cyan/gold visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [913ad1c](https://github.com/gokayfem/glsl-studies/commit/913ad1cca33ddd114e77fb6083ac20e2c9250603)

### Stylized multi-color game VFX

All 10 standalone shaders in this collection are 100% procedural GLSL ES 3.00 with zero external textures, meshes, or model weights. Non-bundled visual moodboard stills generated via ByteDance Seedream v4.5 (`fal.ai`) were used strictly as look-development references during authoring and are not distributed in this repository.

#### Shader `vfx_stylized-lib-01-crimson-oni-blade-cleave`

- **Study** [Crimson oni blade cleave](vfx_stylized/lib/01_crimson_oni_blade_cleave.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) cel-shaded ink-outlined multi-color visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f5bfb61](https://github.com/gokayfem/glsl-studies/commit/f5bfb61914e9eb20db411891d9414ac0b6b24b83)

#### Shader `vfx_stylized-lib-02-emerald-venom-acid-splash`

- **Study** [Emerald venom acid splash](vfx_stylized/lib/02_emerald_venom_acid_splash.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) cel-shaded ink-outlined multi-color visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f5bfb61](https://github.com/gokayfem/glsl-studies/commit/f5bfb61914e9eb20db411891d9414ac0b6b24b83)

#### Shader `vfx_stylized-lib-03-solar-gold-holy-smite-pillar`

- **Study** [Solar gold holy smite pillar](vfx_stylized/lib/03_solar_gold_holy_smite_pillar.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) cel-shaded ink-outlined multi-color visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f5bfb61](https://github.com/gokayfem/glsl-studies/commit/f5bfb61914e9eb20db411891d9414ac0b6b24b83)

#### Shader `vfx_stylized-lib-04-violet-void-blackhole-pull`

- **Study** [Violet void blackhole pull](vfx_stylized/lib/04_violet_void_blackhole_pull.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) cel-shaded ink-outlined multi-color visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f5bfb61](https://github.com/gokayfem/glsl-studies/commit/f5bfb61914e9eb20db411891d9414ac0b6b24b83)

#### Shader `vfx_stylized-lib-05-frost-teal-ice-nova-spikes`

- **Study** [Frost teal ice nova spikes](vfx_stylized/lib/05_frost_teal_ice_nova_spikes.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) cel-shaded ink-outlined multi-color visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine)
- **First commit** [f5bfb61](https://github.com/gokayfem/glsl-studies/commit/f5bfb61914e9eb20db411891d9414ac0b6b24b83)

#### Shader `vfx_stylized-lib-06-amber-earth-seismic-fissure`

- **Study** [Amber earth seismic fissure](vfx_stylized/lib/06_amber_earth_seismic_fissure.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) cel-shaded ink-outlined multi-color visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f5bfb61](https://github.com/gokayfem/glsl-studies/commit/f5bfb61914e9eb20db411891d9414ac0b6b24b83)

#### Shader `vfx_stylized-lib-07-sakura-pink-healing-blossom`

- **Study** [Sakura pink healing blossom](vfx_stylized/lib/07_sakura_pink_healing_blossom.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) cel-shaded ink-outlined multi-color visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f5bfb61](https://github.com/gokayfem/glsl-studies/commit/f5bfb61914e9eb20db411891d9414ac0b6b24b83)

#### Shader `vfx_stylized-lib-08-neon-magenta-plasma-grenade`

- **Study** [Neon magenta plasma grenade](vfx_stylized/lib/08_neon_magenta_plasma_grenade.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) cel-shaded ink-outlined multi-color visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [f5bfb61](https://github.com/gokayfem/glsl-studies/commit/f5bfb61914e9eb20db411891d9414ac0b6b24b83)

#### Shader `vfx_stylized-lib-09-jade-wind-tornado-ribbons`

- **Study** [Jade wind tornado ribbons](vfx_stylized/lib/09_jade_wind_tornado_ribbons.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) cel-shaded ink-outlined multi-color visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f5bfb61](https://github.com/gokayfem/glsl-studies/commit/f5bfb61914e9eb20db411891d9414ac0b6b24b83)

#### Shader `vfx_stylized-lib-10-indigo-shadow-smoke-decoy`

- **Study** [Indigo shadow smoke decoy](vfx_stylized/lib/10_indigo_shadow_smoke_decoy.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) cel-shaded ink-outlined multi-color visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [f5bfb61](https://github.com/gokayfem/glsl-studies/commit/f5bfb61914e9eb20db411891d9414ac0b6b24b83)

### Realistic physically-based VFX

The first 10 standalone shaders in this collection are 100% procedural GLSL ES 3.00 with zero external textures, meshes, or model weights; non-bundled visual moodboard stills generated via ByteDance Seedream v4.5 (`fal.ai`) were used strictly as look-development references for studies 01–10 and are not distributed in this repository. Study 11 (`11_bent_duct_smoke.glsl`) is 100% standalone procedural GLSL ES 3.00 authored directly from analytical fluid/optics principles.

#### Shader `vfx_realistic-lib-01-fuel-air-fireball-explosion`

- **Study** [Fuel air fireball explosion](vfx_realistic/lib/01_fuel_air_fireball_explosion.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) photorealistic film/AAA VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Jorge Jimenez, Interleaved Gradient Noise](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)
- **First commit** [afde0bc](https://github.com/gokayfem/glsl-studies/commit/afde0bc34706372920956266f4f5a221d6676ed6)

#### Shader `vfx_realistic-lib-02-muzzle-flash-supersonic-blast`

- **Study** [Muzzle flash supersonic blast](vfx_realistic/lib/02_muzzle_flash_supersonic_blast.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) photorealistic film/AAA VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [afde0bc](https://github.com/gokayfem/glsl-studies/commit/afde0bc34706372920956266f4f5a221d6676ed6)

#### Shader `vfx_realistic-lib-03-c4-shockwave-condensation-dome`

- **Study** [C4 shockwave condensation dome](vfx_realistic/lib/03_c4_shockwave_condensation_dome.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Henyey–Greenstein scattering phase function (1941); Planck blackbody radiation color approximation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) photorealistic film/AAA VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Jorge Jimenez, Interleaved Gradient Noise](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)
- **First commit** [afde0bc](https://github.com/gokayfem/glsl-studies/commit/afde0bc34706372920956266f4f5a221d6676ed6)

#### Shader `vfx_realistic-lib-04-napalm-ground-fire-wall`

- **Study** [Napalm ground fire wall](vfx_realistic/lib/04_napalm_ground_fire_wall.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Henyey–Greenstein scattering phase function (1941); Planck blackbody radiation color approximation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) photorealistic film/AAA VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Jorge Jimenez, Interleaved Gradient Noise](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)
- **First commit** [afde0bc](https://github.com/gokayfem/glsl-studies/commit/afde0bc34706372920956266f4f5a221d6676ed6)

#### Shader `vfx_realistic-lib-05-smoke-grenade-volumetric-plume`

- **Study** [Smoke grenade volumetric plume](vfx_realistic/lib/05_smoke_grenade_volumetric_plume.glsl)
- **Method or model it implements** Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Henyey–Greenstein scattering phase function (1941)
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) photorealistic film/AAA VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Jorge Jimenez, Interleaved Gradient Noise](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)
- **First commit** [afde0bc](https://github.com/gokayfem/glsl-studies/commit/afde0bc34706372920956266f4f5a221d6676ed6)

#### Shader `vfx_realistic-lib-06-thermite-molten-spark-shower`

- **Study** [Thermite molten spark shower](vfx_realistic/lib/06_thermite_molten_spark_shower.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Henyey–Greenstein scattering phase function (1941); Planck blackbody radiation color approximation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) photorealistic film/AAA VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [afde0bc](https://github.com/gokayfem/glsl-studies/commit/afde0bc34706372920956266f4f5a221d6676ed6)

#### Shader `vfx_realistic-lib-07-artillery-dirt-geyser-impact`

- **Study** [Artillery dirt geyser impact](vfx_realistic/lib/07_artillery_dirt_geyser_impact.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Henyey–Greenstein scattering phase function (1941)
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) photorealistic film/AAA VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Jorge Jimenez, Interleaved Gradient Noise](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)
- **First commit** [afde0bc](https://github.com/gokayfem/glsl-studies/commit/afde0bc34706372920956266f4f5a221d6676ed6)

#### Shader `vfx_realistic-lib-08-underwater-depth-charge-plume`

- **Study** [Underwater depth charge plume](vfx_realistic/lib/08_underwater_depth_charge_plume.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Henyey–Greenstein scattering phase function (1941)
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) photorealistic film/AAA VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends)
- **First commit** [afde0bc](https://github.com/gokayfem/glsl-studies/commit/afde0bc34706372920956266f4f5a221d6676ed6)

#### Shader `vfx_realistic-lib-09-jet-afterburner-mach-diamonds`

- **Study** [Jet afterburner mach diamonds](vfx_realistic/lib/09_jet_afterburner_mach_diamonds.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) photorealistic film/AAA VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [afde0bc](https://github.com/gokayfem/glsl-studies/commit/afde0bc34706372920956266f4f5a221d6676ed6)

#### Shader `vfx_realistic-lib-10-phosphorus-airburst-tendrils`

- **Study** [Phosphorus airburst tendrils](vfx_realistic/lib/10_phosphorus_airburst_tendrils.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Henyey–Greenstein scattering phase function (1941)
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) photorealistic film/AAA VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Jorge Jimenez, Interleaved Gradient Noise](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)
- **First commit** [afde0bc](https://github.com/gokayfem/glsl-studies/commit/afde0bc34706372920956266f4f5a221d6676ed6)

#### Shader `vfx_realistic-lib-11-bent-duct-smoke`

- **Study** [Bent duct smoke](vfx_realistic/lib/11_bent_duct_smoke.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Henyey–Greenstein scattering phase function (1941); analytical divergence-free streamfunction & dual-phase curl-warped advection in a 90-degree elbow duct with an interior baffle
- **Look reference** Procedural extension of [Self shadowed plume](volumes/lib/02_self_shadowed_plume.glsl) into a transparent borosilicate elbow duct rig, sharing canonical geometry with the paired staggered-grid multigrid solver study (inspired by [vassvik/vertex-grid-multigrid](https://github.com/vassvik/vertex-grid-multigrid))
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Jorge Jimenez, Interleaved Gradient Noise](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)

### Choreographed animated game VFX

All 10 standalone shaders in this collection are 100% procedural GLSL ES 3.00 with zero external textures, meshes, or model weights. Non-bundled visual moodboard stills generated via ByteDance Seedream v4.5 (`fal.ai`) were used strictly as look-development references during authoring and are not distributed in this repository.

#### Shader `vfx_animated-lib-01-charge-and-release-energy-nova`

- **Study** [Charge and release energy nova](vfx_animated/lib/01_charge_and_release_energy_nova.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) choreographed animated VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Jorge Jimenez, Interleaved Gradient Noise](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)
- **First commit** [f3d2025](https://github.com/gokayfem/glsl-studies/commit/f3d202565bdafe1d2f55f0a7d5ccaaec5251a05a)

#### Shader `vfx_animated-lib-02-orbiting-elemental-trinity-rings`

- **Study** [Orbiting elemental trinity rings](vfx_animated/lib/02_orbiting_elemental_trinity_rings.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) choreographed animated VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f3d2025](https://github.com/gokayfem/glsl-studies/commit/f3d202565bdafe1d2f55f0a7d5ccaaec5251a05a)

#### Shader `vfx_animated-lib-03-propagating-flame-wave-corridor`

- **Study** [Propagating flame wave corridor](vfx_animated/lib/03_propagating_flame_wave_corridor.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) choreographed animated VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Jorge Jimenez, Interleaved Gradient Noise](THIRD_PARTY_NOTICES.md#jorge-jimenez--interleaved-gradient-noise)
- **First commit** [f3d2025](https://github.com/gokayfem/glsl-studies/commit/f3d202565bdafe1d2f55f0a7d5ccaaec5251a05a)

#### Shader `vfx_animated-lib-04-breathing-nebula-magic-sphere`

- **Study** [Breathing nebula magic sphere](vfx_animated/lib/04_breathing_nebula_magic_sphere.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) choreographed animated VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f3d2025](https://github.com/gokayfem/glsl-studies/commit/f3d202565bdafe1d2f55f0a7d5ccaaec5251a05a)

#### Shader `vfx_animated-lib-05-rapid-combo-slash-flurry`

- **Study** [Rapid combo slash flurry](vfx_animated/lib/05_rapid_combo_slash_flurry.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) choreographed animated VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve)
- **First commit** [f3d2025](https://github.com/gokayfem/glsl-studies/commit/f3d202565bdafe1d2f55f0a7d5ccaaec5251a05a)

#### Shader `vfx_animated-lib-06-rising-phoenix-wing-flare`

- **Study** [Rising phoenix wing flare](vfx_animated/lib/06_rising_phoenix_wing_flare.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation; Planck blackbody radiation color approximation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) choreographed animated VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f3d2025](https://github.com/gokayfem/glsl-studies/commit/f3d202565bdafe1d2f55f0a7d5ccaaec5251a05a)

#### Shader `vfx_animated-lib-07-pulsing-emp-electromagnetic-grid`

- **Study** [Pulsing emp electromagnetic grid](vfx_animated/lib/07_pulsing_emp_electromagnetic_grid.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) choreographed animated VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f3d2025](https://github.com/gokayfem/glsl-studies/commit/f3d202565bdafe1d2f55f0a7d5ccaaec5251a05a)

#### Shader `vfx_animated-lib-08-spiraling-water-dragon-vortex`

- **Study** [Spiraling water dragon vortex](vfx_animated/lib/08_spiraling_water_dragon_vortex.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) choreographed animated VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, distance formulation](#distance-formulas) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f3d2025](https://github.com/gokayfem/glsl-studies/commit/f3d202565bdafe1d2f55f0a7d5ccaaec5251a05a)

#### Shader `vfx_animated-lib-09-morphing-liquid-mercury-singularity`

- **Study** [Morphing liquid mercury singularity](vfx_animated/lib/09_morphing_liquid_mercury_singularity.glsl)
- **Method or model it implements** GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) choreographed animated VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f3d2025](https://github.com/gokayfem/glsl-studies/commit/f3d202565bdafe1d2f55f0a7d5ccaaec5251a05a)

#### Shader `vfx_animated-lib-10-summoning-circle-ascension-pillar`

- **Study** [Summoning circle ascension pillar](vfx_animated/lib/10_summoning_circle_ascension_pillar.glsl)
- **Method or model it implements** Schlick Fresnel reflectance (1994); Beer–Lambert volumetric absorption/attenuation
- **Look reference** Non-bundled ByteDance Seedream v4.5 (`fal.ai`) choreographed animated VFX visual moodboard reference (zero generated assets included in repository)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [f3d2025](https://github.com/gokayfem/glsl-studies/commit/f3d202565bdafe1d2f55f0a7d5ccaaec5251a05a)

## Supporting GLSL files

Shared functions, renderer stages, examples and numerical checks have their own source records.

#### Shader `common-checks-geometry`

- **GLSL source** [common/checks/geometry.glsl](common/checks/geometry.glsl)
- **Contribution and references** Project checks for the wind coordinate transforms, engraved profiles and cylindrical coating geometry. [Wind model](common/WIND.md) · [Sculpt tools](sculpt/TOOLS.md)
- **First commit** [527923f](https://github.com/gokayfem/glsl-studies/commit/527923f599b06ff1e995d923c492f547366178b3)

#### Shader `common-examples-wind-cable`

- **GLSL source** [common/examples/wind_cable.glsl](common/examples/wind_cable.glsl)
- **Contribution and references** Project cable example using the shared wind deformation. [Wind model and assembly](common/WIND.md)
- **First commit** [c38aa85](https://github.com/gokayfem/glsl-studies/commit/c38aa85396d2ef20b89a486575debcbd091ff5ea)

#### Shader `common-wind`

- **GLSL source** [common/wind.glsl](common/wind.glsl)
- **Contribution and references** Shared damped-spring wind response and instance deformation. Leaf flutter observations by Tadrist, Julio, Saudreau and de Langre, and leaf reconfiguration measurements by Steven Vogel. [Wind model](common/WIND.md) · [Research notes](leaves/GINKGO_WIND.md)
- **First commit** [525e9b9](https://github.com/gokayfem/glsl-studies/commit/525e9b91d3439555e534dc7b478fb55ed7b3306e)

#### Shader `interfaces-checks-reflection`

- **GLSL source** [interfaces/checks/reflection.glsl](interfaces/checks/reflection.glsl)
- **Contribution and references** Project checks of reflected paths, Fresnel splitting and attenuation over a known distance. [Reflected-path check](interfaces/README.md#numerical-checks)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `interfaces-checks-tumbler`

- **GLSL source** [interfaces/checks/tumbler.glsl](interfaces/checks/tumbler.glsl)
- **Contribution and references** Project checks of Fresnel reflectance, the critical angle, medium order and surface intersections. [Tumbler check](interfaces/README.md#numerical-checks)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-examples-receiver-frag`

- **GLSL source** [interfaces/examples/receiver.frag.glsl](interfaces/examples/receiver.frag.glsl)
- **Contribution and references** Normalized flux-deposition kernel for the planar caustic map. The receiver follows Henrik Wann Jensen’s photon-density estimation principle. [Receiver method](interfaces/README.md#table-caustic-pass)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-examples-receiver-vert`

- **GLSL source** [interfaces/examples/receiver.vert.glsl](interfaces/examples/receiver.vert.glsl)
- **Contribution and references** Packet tracing and table-hit projection for the planar caustic map. Method reference: Henrik Wann Jensen, photon mapping. [Receiver method](interfaces/README.md#table-caustic-pass)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-examples-render`

- **GLSL source** [interfaces/examples/render.glsl](interfaces/examples/render.glsl)
- **Contribution and references** Project camera pass assembling dielectric paths and table illumination. [Camera setup](interfaces/README.md#camera-pass) · [Optical methods](interfaces/README.md#optical-assumptions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-examples-transport`

- **GLSL source** [interfaces/examples/transport.glsl](interfaces/examples/transport.glsl)
- **Contribution and references** Dielectric ray transport, Fresnel reflection and Beer–Lambert attenuation. Pharr, Jakob and Humphreys, *Physically Based Rendering*. [Transport assumptions](interfaces/README.md#optical-assumptions)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `interfaces-lib-00-common`

- **GLSL source** [interfaces/lib/00_common.glsl](interfaces/lib/00_common.glsl)
- **Contribution and references** Vessel and medium queries. The wall-meniscus profile uses the linearized model described by John W. M. Bush. [Interfacial phenomena and implementation notes](interfaces/README.md#optical-assumptions) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `materials-lib-00-common`

- **GLSL source** [materials/lib/00_common.glsl](materials/lib/00_common.glsl)
- **Contribution and references** Hash by David Hoskins. Voronoi border distance, smooth minimum and distance primitives after Inigo Quilez. The project computes noise gradients by differentiating lattice interpolation. Bias and gain after Christophe Schlick. [Function credits](#code-adapted-from-published-snippets) · [Methods](#methods-shared-by-several-studies)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `materials-lib-00-fibre`

- **GLSL source** [materials/lib/00_fibre.glsl](materials/lib/00_fibre.glsl)
- **Contribution and references** Ribbon and subpixel technique after Yuri Artiukh (akella), *Cocoon*. Scattering after Marschner et al., pigment absorption after Chiang et al., and curve interpolation after Catmull and Rom. [Sources by method](#methods-shared-by-several-studies)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-examples-curved-finish`

- **GLSL source** [sculpt/examples/curved_finish.glsl](sculpt/examples/curved_finish.glsl)
- **Contribution and references** Project specimens comparing engraved flat and cylindrical stock. Uses the engraving study and cylindrical coating operator. [Sculpt tools](sculpt/TOOLS.md) · [Inigo Quilez, distance formulation](#distance-formulas)
- **First commit** [527923f](https://github.com/gokayfem/glsl-studies/commit/527923f599b06ff1e995d923c492f547366178b3)

#### Shader `sculpt-examples-tool-studies`

- **GLSL source** [sculpt/examples/tool_studies.glsl](sculpt/examples/tool_studies.glsl)
- **Contribution and references** Project renderer for sculpt tools 21–28. Surface noise and box distance functions come from the sculpt common layer, and engraved paths reuse study 16. [Assembly](sculpt/TOOLS.md#reproducing-the-gallery)
- **First commit** [fd147f9](https://github.com/gokayfem/glsl-studies/commit/fd147f9ae2d435a606bc7e4523c6ca61a3b302c5)

#### Shader `sculpt-lib-00-common`

- **GLSL source** [sculpt/lib/00_common.glsl](sculpt/lib/00_common.glsl)
- **Contribution and references** Hash by David Hoskins. Voronoi border distance, smooth minimum and distance primitives after Inigo Quilez. The project computes noise gradients by differentiating lattice interpolation. Bias and gain after Christophe Schlick. [Function credits](#code-adapted-from-published-snippets) · [Methods](#methods-shared-by-several-studies)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-lib-00-fibre`

- **GLSL source** [sculpt/lib/00_fibre.glsl](sculpt/lib/00_fibre.glsl)
- **Contribution and references** Ribbon and subpixel technique after Yuri Artiukh (akella), *Cocoon*. Scattering after Marschner et al., pigment absorption after Chiang et al., and curve interpolation after Catmull and Rom. [Sources by method](#methods-shared-by-several-studies)
- **First commit** [9371b5e](https://github.com/gokayfem/glsl-studies/commit/9371b5ef93e4b686ae6bb4f07c16c1de0ab9d7b8)

#### Shader `sculpt-operators-cylinder-coating`

- **GLSL source** [sculpt/operators/cylinder_coating.glsl](sculpt/operators/cylinder_coating.glsl)
- **Contribution and references** Project cylindrical coordinate chart, engraved stroke and layered coating operator. [Curved-surface specimens](sculpt/examples/curved_finish.glsl)
- **First commit** [527923f](https://github.com/gokayfem/glsl-studies/commit/527923f599b06ff1e995d923c492f547366178b3)

#### Shader `volumes-checks-emission`

- **GLSL source** [volumes/checks/emission.glsl](volumes/checks/emission.glsl)
- **Contribution and references** Project checks of the integrated source over transparent and absorbing segments. [Emission model](volumes/README.md#studies-1120)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-checks-experiments`

- **GLSL source** [volumes/checks/experiments.glsl](volumes/checks/experiments.glsl)
- **Contribution and references** Project numerical checks for lidar, gating, dye excitation, prism deviation, diffraction, disk sampling and diffusion. [Models and checks](volumes/README.md#models-source-data-and-checks)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-checks-slab`

- **GLSL source** [volumes/checks/slab.glsl](volumes/checks/slab.glsl)
- **Contribution and references** Project homogeneous-slab checks of Beer–Lambert transport and Henyey–Greenstein phase normalization. [Numerical checks](volumes/README.md#numerical-checks)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-examples-components`

- **GLSL source** [volumes/examples/components.glsl](volumes/examples/components.glsl)
- **Contribution and references** RGB emission, direct scattering and optional second scattering. Transport after Pharr, Jakob and Humphreys, with Henyey–Greenstein and Rayleigh phase functions. [Volume transport](volumes/README.md#studies-1120)
- **First commit** [fea3a34](https://github.com/gokayfem/glsl-studies/commit/fea3a343be5523ada7aaf093e3d1f7b4159a8298)

#### Shader `volumes-examples-experiment-common`

- **GLSL source** [volumes/examples/experiment_common.glsl](volumes/examples/experiment_common.glsl)
- **Contribution and references** Project helpers for sky radiance, refraction at ice prisms, dielectric Fresnel transmission and finite-source sampling. [Optical models and references](volumes/README.md#models-source-data-and-checks)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-examples-experiment-render`

- **GLSL source** [volumes/examples/experiment_render.glsl](volumes/examples/experiment_render.glsl)
- **Contribution and references** Project fragment entry point, exposure and display transform for the optical experiments. [Experiment setup](volumes/README.md#studies-2140)
- **First commit** [59edae8](https://github.com/gokayfem/glsl-studies/commit/59edae8fe5afd2966f449296cb4ee51f249495cc)

#### Shader `volumes-examples-render`

- **GLSL source** [volumes/examples/render.glsl](volumes/examples/render.glsl)
- **Contribution and references** Single-scattering path integration using Beer–Lambert transmittance and the Henyey–Greenstein phase function. [Transport after Pharr, Jakob and Humphreys](volumes/README.md#transport-in-studies-0110)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

#### Shader `volumes-lib-00-common`

- **GLSL source** [volumes/lib/00_common.glsl](volumes/lib/00_common.glsl)
- **Contribution and references** Shared Beer–Lambert transmittance, Henyey–Greenstein phase, density noise and light helpers. [Volume transport and references](volumes/README.md#transport-in-studies-0110)
- **First commit** [fca1578](https://github.com/gokayfem/glsl-studies/commit/fca157879abeb3cb34c917a8ed733c96f5f321ac)

### Animal studies 14–18

#### Shader `animal-lib-14-brittle-star-articulated-ossicles`

- **Study** [Brittle star articulated ossicles](animal/lib/14_brittle_star_articulated_ossicles.glsl)
- **Feature and reference** An undulating ophiuroid brittle star arm built from proportionally scaled rigid articulated segments along an analytical exponential taper curve over rippled benthic calcareous silt, with a central dorsal cutaway exposing hourglass-shaped calcite vertebral ossicles sculpted with two-scale trabecular stereom porosity, smooth imperforate zygospondylous distal condyles and dorsal zygapophyses nesting into proximal fossae, and segmented fusiform intervertebral flexor muscle cushions, flanked by granular imbricating fan-shaped dorsal shields, crescent lateral plates, and combs of fluted serrated spines. Seamless 3.0s rowing undulation (`uTime`) and widened cutaway (`uOpen`).
  - Sabine Stöhr, Timothy D. O’Hara and Ben Thuy, *"Global Diversity of Brittle Stars (Echinodermata: Ophiuroidea)"*, *PLOS ONE* 7(3): e31940, 2012, [doi:10.1371/journal.pone.0031940](https://doi.org/10.1371/journal.pone.0031940) (SEM plates of zygospondylous vertebral articulations, stereom mesh, and arm shield plates).
  - Mona Goharimanesh, Fereshteh Ghassemzadeh, Barbara De Kegel, Luc Van Hoorebeke, Sabine Stöhr, Omid Mirshamsi and Dominique Adriaens, *"The evolutionary relationship between arm vertebrae shape and ecological lifestyle in brittle stars (Echinodermata: Ophiuroidea)"*, *Journal of Anatomy* 240(6): 1034–1047, 2022, [doi:10.1111/joa.13617](https://doi.org/10.1111/joa.13617) (micro-CT 3D vertebral ossicle condyle-fossa and stereom morphology).
- **Method or model it implements** Analytical exponentially spaced rigid-body segment framing (`segX` / `segIdxFromX`) with center-first 5-segment pruning; two-octave 3×3×3 Worley/Voronoi cellular nearest-site distance (`stereomCell` / `stereomTrabeculae`) for porous echinoderm stereom (Georgy Voronoi, 1908; Steven Worley, SIGGRAPH 1996); GGX microfacet specular (`D_GGX`, `G_SchlickGGX` — T. S. Trowbridge & K. P. Reitz, 1975; Bruce Walter et al., EGSR 2007); Schlick Fresnel (`F_Schlick` — Christophe Schlick, 1994); wrap + back-scatter subsurface approximation; 2-tap rotated supersampling.
- **Local helper or formula** `hash13` ([David Hoskins, Hash without Sine](https://www.shadertoy.com/view/4djSRW), MIT); `smin`, `smax`, `sdEllipsoid`, `sdCapsuleT`, `calcNormalHero` (unit-weight tetrahedral SDF gradient), and `calcSoftShadow` (clearance-to-travel penumbra) ([Inigo Quilez](https://iquilezles.org/articles/distfunctions/), MIT); `acesToneMap` ([Krzysztof Narkowicz](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/), CC0).
- **First commit** [bb8bbb6](https://github.com/gokayfem/glsl-studies/commit/bb8bbb6c83dd9cf08be033947417f8bfc67f9937)

#### Shader `animal-lib-15-feather-barbule-hooklets`

- **Study** [Feather barbule hooklets](animal/lib/15_feather_barbule_hooklets.glsl)
- **Feature and reference** Pennaceous avian feather vane interlocking lattice between two parallel fibrous iridescent primary barbs (rami): crisscrossing leaf-tapered scrolled proximal bow-barbules with cellular keratin striations and overhanging cylindrical dorsal catch rails clasped cleanly underneath by segmented cellular distal hook-barbules bearing fine dorsal cilia and exact crossing-aligned curved golden-amber J-shaped hamuli (hooklets). Seamless 3.0s aerodynamic flex/shear glide (`uTime`) and progressive right-edge vane unzipping (`uOpen`).
  - Alexander Kovalev, Alexander E. Filippov and Stanislav N. Gorb, *"Unzipping bird feathers"*, *Journal of the Royal Society Interface* 11(92): 20130988, 2014, [doi:10.1098/rsif.2013.0988](https://doi.org/10.1098/rsif.2013.0988) (hooklet-to-groove interlocking geometry and elastic zipping/unzipping mechanics).
  - Qiang Chen, Nicola M. Pugno and Zhiyong Li, *"The rotation toughening mechanism of barb–barbule joint in the barb delamination of feathers"*, *Acta Mechanica* 231: 1121–1133, 2020, [doi:10.1007/s00707-019-02566-w](https://doi.org/10.1007/s00707-019-02566-w) (barb–barbule angular crossing architecture and mechanical compliance).
- **Method or model it implements** Exact analytical intersection solver computing `(xCross, zCross)` where each distal barbule crosses each proximal scroll rail so every tapered J-shaped hamulus wraps cleanly underneath the overhanging dorsal catch lip without blade interpenetration; periodic cellular pennulum nodes and dorsal cilia modulation; view-angle cosine phase interference approximation (`keratinIridescence`); GGX microfacet specular (`D_GGX`, `G_SchlickGGX`); Schlick Fresnel (`F_Schlick`); wrap + back-scatter keratin translucency; 2-tap rotated supersampling.
- **Local helper or formula** `hash13` ([David Hoskins, Hash without Sine](https://www.shadertoy.com/view/4djSRW), MIT); `smin`, `smax`, `sdCapsuleT`, `calcNormalHero`, and `calcSoftShadow` ([Inigo Quilez](https://iquilezles.org/articles/distfunctions/), MIT); `acesToneMap` ([Krzysztof Narkowicz](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/), CC0).
- **First commit** [bb8bbb6](https://github.com/gokayfem/glsl-studies/commit/bb8bbb6c83dd9cf08be033947417f8bfc67f9937)

#### Shader `animal-lib-16-chiton-overlapping-plates`

- **Study** [Chiton overlapping plates](animal/lib/16_chiton_overlapping_plates.glsl)
- **Feature and reference** Polyplacophoran lined chiton (*Tonicella lineata*–inspired) arching over a dark wet coastal basalt cobble with coralline specks, displaying eight tightly imbricated calcareous shell valves (radially ribbed semicircular head valve, six tripartite intermediate valves with pointed posterior beaks, raised beaded triangular lateral areas, commarginal chevron growth terraces, longitudinal pleural micro-grooves, microscopic aesthete sensory pits, tapered anterior tuck margins, and pale sliding articulamentum laminae, plus mucronate tail valve) encircled 360° by a dark olive-espresso banded muscular perinotum girdle shingled with imbricated oval calcareous scales. Seamless 3.0s crawling flexion wave (`uTime`) and increased dorsal arch curl (`uOpen`).
  - Enrico Schwabe, *"Illustrated summary of chiton terminology (Mollusca, Polyplacophora)"*, *Spixiana* 33(2): 171–194, 2010 (standardized valve division into jugal, pleural, and raised triangular lateral areas, tegmentum/articulamentum layers, sutural laminae, and perinotum girdle armature).
  - J. M. Baxter and A. M. Jones, *"Valve structure and growth in the chiton Lepidochitona cinereus (Polyplacophora: Ischnochitonidae)"*, *Journal of the Marine Biological Association of the United Kingdom* 61(1): 65–78, 1981, [doi:10.1017/S0025315400045914](https://doi.org/10.1017/S0025315400045914) (multi-layered valve overlap, commarginal growth lines, aesthete pores, and articulamentum shelf structure).
- **Method or model it implements** Conformal spine-curve rigid valve articulation with pitch-tilted anterior bevel tuck ensuring seamless shingle overlap across all 8 plates; center-first 3-plate evaluation; jittered imbricated oval shingle-scale girdle displacement; domain-warped chevron zigzag tegmentum banding; GGX microfacet specular (`D_GGX`, `G_SchlickGGX`) with natural satin shell clearcoat; Schlick Fresnel (`F_Schlick`); 2-tap rotated supersampling.
- **Local helper or formula** `hash13` ([David Hoskins, Hash without Sine](https://www.shadertoy.com/view/4djSRW), MIT); `smin`, `smax`, `sdEllipsoid`, `calcNormalHero`, and `calcSoftShadow` ([Inigo Quilez](https://iquilezles.org/articles/distfunctions/), MIT); `acesToneMap` ([Krzysztof Narkowicz](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/), CC0).
- **First commit** [bb8bbb6](https://github.com/gokayfem/glsl-studies/commit/bb8bbb6c83dd9cf08be033947417f8bfc67f9937)

#### Shader `animal-lib-17-barnacle-operculum-and-cirri`

- **Study** [Barnacle operculum and cirri](animal/lib/17_barnacle_operculum_and_cirri.glsl)
- **Feature and reference** Monumental six-plate calcareous acorn barnacle (*Megabalanus* / *Balanus* mural architecture with fluted rose-violet striped paries and recessed finely-striated triangular radii wedges) anchored on dark intertidal coastal basalt, spotlighting its four-plate articulated operculum (terraced anterior scuta and sharply beaked posterior terga divided by an S-curved tergoscutal suture and lined with thin finely-ruffled wine-burgundy tergoscutal mantle flaps) hinging open at the crater rim to cast a paired fan of ten curved, segmented chestnut-amber biramous cirri fringed with delicate forward-swept translucent golden setae. Seamless 3.0s rhythmic cirral capture stroke (`uTime`) and wider opercular opening (`uOpen`).
  - Lena M. Hindenberg, Stanislav N. Gorb and Sebastian Büsse, *"Functional morphology of cirri in the barnacle Amphibalanus improvisus (Crustacea: Balanidae)"*, *Journal of Morphology* 283(11): 1439–1450, 2022, [doi:10.1002/jmor.21517](https://doi.org/10.1002/jmor.21517) (podomere segmentation, paired setal comb geometry, and cirral curling kinematics).
  - Kristian Maar, Uri Shavit, Anders Andersen and Thomas Kiørboe, *"The fluid dynamics of barnacle feeding"*, *Journal of Experimental Biology* 227(2): jeb246541, 2024, [doi:10.1242/jeb.246541](https://doi.org/10.1242/jeb.246541) (rhythmic cirral casting stroke and low-deformation capture basket mechanics).
- **Method or model it implements** 6-plate polar parietal wall SDF with height-tapered triangular radii wedges; hinged bilateral 4-plate operculum (`rot2` pivot around crater orifice hinge) with distinct scutal/tergal concentric growth laminae and S-curved tergoscutal suture; smooth trigonometric circular-spiral multi-segment cirral spline (`cirrusCurve`) with mahogany podomere ring modulation and continuous concave-frame forward-swept setae fringe; shading-space gradient micro-bump on the basalt ledge; GGX microfacet specular (`D_GGX`, `G_SchlickGGX`); Schlick Fresnel (`F_Schlick`); backlit chitinous translucency; 2-tap rotated supersampling.
- **Local helper or formula** `hash13` ([David Hoskins, Hash without Sine](https://www.shadertoy.com/view/4djSRW), MIT); `smin`, `smax`, `sdEllipsoid`, `sdCapsuleT`, `calcNormalHero`, and `calcSoftShadow` ([Inigo Quilez](https://iquilezles.org/articles/distfunctions/), MIT); `acesToneMap` ([Krzysztof Narkowicz](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/), CC0).
- **First commit** [bb8bbb6](https://github.com/gokayfem/glsl-studies/commit/bb8bbb6c83dd9cf08be033947417f8bfc67f9937)

#### Shader `animal-lib-18-manta-gill-filter-lobes`

- **Study** [Manta gill filter lobes](animal/lib/18_manta_gill_filter_lobes.glsl)
- **Feature and reference** Cutaway section of a mobulid manta ray (*Mobula birostris*) branchial filtration apparatus: two curved cartilaginous gill arches with dorsal vascular sulci and articulated lobe socket collars carrying dense Venetian-blind arrays of obliquely pitched, wing-profiled melanistic charcoal-and-pearl filter lobes (thickened leading-edge keel ribs, concave hydrodynamic vortex scoop channels, two-scale transverse vane ribs, and scalloped terminal filtering papillae), deeply recessed dark wine-crimson respiratory holobranch lamellae tucked beneath the arches, and tapered golden copepod/micro-plankton motes skimming and ricocheting in cycloidal hops above the narrow filtration slots without clogging. Seamless 3.0s branchial pumping, lobe flutter, and cross-flow plankton ricochet (`uTime`), with wider inter-arch separation (`uOpen`).
  - Raj V. Divi, James A. Strother and E. W. Misty Paig-Tran, *"Manta rays feed using ricochet separation, a novel nonclogging filtration mechanism"*, *Science Advances* 4(9): eaat9533, 2018, [doi:10.1126/sciadv.aat9533](https://doi.org/10.1126/sciadv.aat9533) (wing-profiled filter lobe spacing, oblique airfoil array geometry, vortex-driven particle ricochet above slots, and non-clogging solid–liquid separation).
- **Method or model it implements** Dual curved branchial arch curves with center-first 5-lobe-per-arch pruning; asymmetric cambered airfoil leaf-lobe SDF with concave vortex channel, leading keel capsule spine, and scalloped terminal papilla modulation; explicit trajectory evaluation of 12 seamlessly looping cycloidal ricocheting copepod motes cleared above lobe crests (zero grid-cell clipping); GGX microfacet specular (`D_GGX`, `G_SchlickGGX`); Schlick Fresnel (`F_Schlick`); rim-lit thin-vane subsurface translucency; 2-tap rotated supersampling.
- **Local helper or formula** `hash13` ([David Hoskins, Hash without Sine](https://www.shadertoy.com/view/4djSRW), MIT); `smin`, `smax`, `sdEllipsoid`, `sdCapsuleT`, `calcNormalHero`, and `calcSoftShadow` ([Inigo Quilez](https://iquilezles.org/articles/distfunctions/), MIT); `acesToneMap` ([Krzysztof Narkowicz](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/), CC0).
- **First commit** [bb8bbb6](https://github.com/gokayfem/glsl-studies/commit/bb8bbb6c83dd9cf08be033947417f8bfc67f9937)

### Ceramics studies 11–15

#### Shader `ceramics-lib-11-nerikomi-folded-colored-clay`

- **Study** [Nerikomi folded colored clay](ceramics/lib/11_nerikomi_folded_colored_clay.glsl)
- **Method or model it implements** 3D iterative domain folding & rolled *uzumaki* spiral cane lamination with pressed clay-wrapper jackets in volumetric clay space; scalloped brass-wire harp cut SDF and micro-pore relief; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); dual-lobe transparent clearcoat over satin-glazed exterior vs. matte wire-cut cross-section
- **Look reference** Studio Japanese *nerikomi* / agateware laminated stoneware & porcelain slab-cut specimen reference (pure procedural, no bundled external reference assets)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`, `hash13`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesToneMap`) · [Inigo Quilez, box and capped-cylinder distance functions](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions) (`sdRoundBox`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`)
- **First commit** [7ea481c](https://github.com/gokayfem/glsl-studies/commit/7ea481ca6b779624f6bc56d1e3cd63e1f9f3af34)

#### Shader `ceramics-lib-12-crystalline-zinc-silicate-glaze-fans`

- **Study** [Crystalline zinc silicate glaze fans](ceramics/lib/12_crystalline_zinc_silicate_glaze_fans.glsl)
- **Method or model it implements** Periodic cylindrical Voronoi/Worley crystal-impingement growth fields (Voronoi 1908; Worley 1996); radiating willemite ($\text{Zn}_2\text{SiO}_4$) acicular spherulite & twin-fan sheaves with concentric kiln thermal-hold rings and refracted subsurface crystal parallax; anisotropic GGX microfacet specular aligned to radial crystal needle tangents (Trowbridge–Reitz 1975; Walter et al. 2007; Burley 2012) plus isotropic vitreous clearcoat; Schlick Fresnel reflectance (1994); Beer–Lambert volumetric optical absorption in fluid cobalt-teal glaze
- **Look reference** Studio high-fire zinc-silicate macro-crystalline porcelain bud vase and kiln catch saucer specimen reference (pure procedural, no bundled external reference assets)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`, `hash22`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesToneMap`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`)
- **First commit** [7ea481c](https://github.com/gokayfem/glsl-studies/commit/7ea481ca6b779624f6bc56d1e3cd63e1f9f3af34)

#### Shader `ceramics-lib-13-sgraffito-slip-cross-section`

- **Study** [Sgraffito slip cross section](ceramics/lib/13_sgraffito_slip_cross_section.glsl)
- **Method or model it implements** True 3D stratified radial clay-core and white kaolin engobe/slip shell SDF with carved botanical U-gouge & V-stylus relief channels, micro-chipped slip chatter burrs, tool-flute drag striations, and a full-height beveled architectural cross-section cutaway through the wall, base slab, and trimmed foot-ring; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); clear overglaze pooling contrast
- **Look reference** Studio carved slipware / *sgraffito* iron-stoneware and kaolin engobe ceramic cross-section specimen reference (pure procedural, no bundled external reference assets)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesToneMap`) · [Inigo Quilez, 2D distance functions](https://iquilezles.org/articles/distfunctions2d/) (`sdSegment2D`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`)
- **First commit** [7ea481c](https://github.com/gokayfem/glsl-studies/commit/7ea481ca6b779624f6bc56d1e3cd63e1f9f3af34)

#### Shader `ceramics-lib-14-vitrifying-kiln-cone-bending`

- **Study** [Vitrifying kiln cone bending](ceramics/lib/14_vitrifying_kiln_cone_bending.glsl)
- **Method or model it implements** Closed-form circular-arc cantilever SDF for gravity-driven heatwork bending of tapered equilateral-triangular pyrometric witness cones (Guide 6-o'clock touchdown, active Firing, and Guard cones with embossed gauge bands) in a hand-patted grogged refractory clay plaque on a kiln-toasted cordierite shelf; matte-sintered to molten-vitreous clearcoat vitrification front with micro-blister sheen; approximate Planckian/blackbody thermal incandescence (muted cleanly in `uLightMode == 1`); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** Studio Orton pyrometric witness cone pack bending inside a firing ceramic kiln reference (pure procedural, no bundled external reference assets)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`, `hash13`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesToneMap`) · [Inigo Quilez, box and capped-cylinder distance functions](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions) (`sdRoundBox`) · [Inigo Quilez, 2D distance functions](https://iquilezles.org/articles/distfunctions2d/) (`sdEqTriangle2D`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`)
- **First commit** [7ea481c](https://github.com/gokayfem/glsl-studies/commit/7ea481ca6b779624f6bc56d1e3cd63e1f9f3af34)

#### Shader `ceramics-lib-15-wheel-thrown-porcelain-fluting`

- **Study** [Wheel thrown porcelain fluting](ceramics/lib/15_wheel_thrown_porcelain_fluting.glsl)
- **Method or model it implements** Wheel-thrown rotational Song-inspired porcelain vessel SDF with delicate everted lip, helical throwing rings preserved on the neck and ridges, and twenty gently helical shaved concave U-channel flutes with spoon-arched tool terminations on a brushed slate potter's wheelhead bat with engraved centering rings; Beer–Lambert optical glaze pooling (Qingbai glacial-aqua pockets & valleys vs. warm-ivory porcelain glaze-break along knife-edge arrises); physical wall-thickness subsurface translucency; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** Studio Song-inspired Qingbai fluted translucent white porcelain vessel on a potter's wheelhead bat reference (pure procedural, no bundled external reference assets)
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesToneMap`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`)
- **First commit** [7ea481c](https://github.com/gokayfem/glsl-studies/commit/7ea481ca6b779624f6bc56d1e3cd63e1f9f3af34)

### Food studies 11–15

#### Shader `food-lib-11-romanesco-branching-curds`

- **Study** [Romanesco branching curds](food/lib/11_romanesco_branching_curds.glsl)
- **Method or model it implements** Conformal logarithmic-spiral conical phyllotaxis with three-tier recursive Fibonacci parastichy lattices `(8, 13) -> (5, 8) -> (3, 5)` (Douady & Couder 1996; Jean 1994; Azpeitia et al. 2021, *Science* 373:192–197); signed-distance raymarching with binary-bisection surface refinement; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); epicuticular grazing wax sheen and thin-tip botanical subsurface wrap/transmission
- **Look reference** Botanical & culinary macro-photography of *Brassica oleracea* var. *botrytis* (Romanesco broccoli) meristem spires and curled basal leaves
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`, `hash13`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesFilm`) · [Inigo Quilez, round cone](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid) (`sdSpireCone`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`)
- **First commit** [c4ae4cb](https://github.com/gokayfem/glsl-studies/commit/c4ae4cb3552db9ecf39ed3ba8654240374a00f0d)

#### Shader `food-lib-12-fig-syconium-cutaway`

- **Study** [Fig syconium cutaway](food/lib/12_fig_syconium_cutaway.glsl)
- **Method or model it implements** Pyriform revolution signed-distance shell with longitudinal ribs, sunken basal ostiole, and cutaway relief; polar-warped radial drupelet filament field with pinch-free central lumen transition and 2D Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996) for fleshy pedicels and embedded golden-amber achenes; dual-lobe GGX microfacet specular + viscous nectar clearcoat (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); powdery epicuticular bloom sheen and ruby-garnet subsurface scattering
- **Look reference** Botanical & culinary macro-photography of longitudinal *Ficus carica* (Black Mission fig) syconium anatomy
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`, `hash13`, `hash22`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesFilm`) · [Inigo Quilez, distance formulation](https://iquilezles.org/articles/distfunctions/) (`sdCapsule`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`)
- **First commit** [c4ae4cb](https://github.com/gokayfem/glsl-studies/commit/c4ae4cb3552db9ecf39ed3ba8654240374a00f0d)

#### Shader `food-lib-13-blood-orange-juice-vesicles`

- **Study** [Blood orange juice vesicles](food/lib/13_blood_orange_juice_vesicles.glsl)
- **Method or model it implements** Hesperidium 10-carpel radial cross-section SDF with chevron-sheared anisotropic 2D Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996) modeling turgid spindle-shaped juice vesicles, papery radial septa, fibrous ivory albedo pith, and 3D Voronoi oil-gland flavedo dimples; variegated anthocyanin ruby-to-tangerine pigment distribution; GGX microfacet specular + wet meniscus clearcoat (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); Beer–Lambert-inspired stained-glass subsurface translucency
- **Look reference** Culinary macro-photography of Moro/Tarocco *Citrus × sinensis* (blood orange) equatorial cross-section and backlit crescent slices
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`, `hash13`, `hash22`, `hash33`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesFilm`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`)
- **First commit** [c4ae4cb](https://github.com/gokayfem/glsl-studies/commit/c4ae4cb3552db9ecf39ed3ba8654240374a00f0d)

#### Shader `food-lib-14-morel-cap-pit-topology`

- **Study** [Morel cap pit topology](food/lib/14_morel_cap_pit_topology.glsl)
- **Method or model it implements** Domain-warped vertically-elongated 3D exact Voronoi bisector-edge distance reticulum (Voronoi 1908; Worley 1996; Quilez 2013) plus secondary Voronoi sub-septa carving deep anastomosing hymenial pits (alveoli) and sinuous sterile ridges on a conical-ovoid pileus; fluted furfuraceous stipe and continuous hollow true-morel interior chamber cutaway; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); velvety hymenial grazing sheen and thin-wall subsurface scatter
- **Look reference** Mycological & culinary macro-photography of wild *Morchella esculenta* / *Morchella elata* fruiting bodies and longitudinal hollow sections
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash13`, `hash33`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesFilm`) · [Inigo Quilez, Voronoi edges](THIRD_PARTY_NOTICES.md#voronoi-edges) (`voronoi3DEdge`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`)
- **First commit** [c4ae4cb](https://github.com/gokayfem/glsl-studies/commit/c4ae4cb3552db9ecf39ed3ba8654240374a00f0d)

#### Shader `food-lib-15-red-cabbage-folded-section`

- **Study** [Red cabbage folded section](food/lib/15_red_cabbage_folded_section.glsl)
- **Method or model it implements** Seamless integer-turn phyllotactic spiral lamination field warped by two-stage nested fractal Brownian motion buckling (`fbm3`) around a tapered meristematic core stalk, carving true 3D inter-leaf air crevices and modeling triple-banded aubergine/magenta/ivory leaf cross-sections with thickened basal white petioles and cupped waxy blue-bloom outer dome leaves; GGX microfacet specular + crisp cut-sap clearcoat (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994); epicuticular slate-blue wax sheen and anthocyanin magenta subsurface scatter
- **Look reference** Culinary & botanical macro-photography of halved *Brassica oleracea* var. *capitata* f. *rubra* (red cabbage) cross-sections
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash13`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesFilm`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`)
- **First commit** [c4ae4cb](https://github.com/gokayfem/glsl-studies/commit/c4ae4cb3552db9ecf39ed3ba8654240374a00f0d)

### Granular studies 11–15

#### Shader `granular-lib-11-binary-grain-segregation-drum`

- **Study** [Binary grain segregation drum](granular/lib/11_binary_grain_segregation_drum.glsl)
- **Method or model it implements** Two-sublattice body-centered cubic (BCC) whole-sphere packing with cell-center containment; rigid-body rotation in the fixed bed paired with a down-slope advected active cascading shear layer (~33° dynamic angle of repose) and radial core-and-petal kinetic sieving / percolation segregation (Ottino & Khakhar, *"Mixing and Segregation of Granular Materials"*, *Annual Review of Fluid Mechanics* 32, 2000; Metcalfe et al., *"Avalanche Mixing of Granular Solids"*, *Nature* 374, 1995); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994)
- **Look reference** Quasi-2D rotating horizontal tumbler drum experiments with bidisperse ceramic/glass beads and dark fine mineral grains
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, box and capped-cylinder distance functions](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [9194277](https://github.com/gokayfem/glsl-studies/commit/91942772c7b0c529eeb292864aa5a64f4c9e71f7)

#### Shader `granular-lib-12-grain-arch-at-hopper-throat`

- **Study** [Grain arch at hopper throat](granular/lib/12_grain_arch_at_hopper_throat.glsl)
- **Method or model it implements** Explicit two-row 3D catenary/parabolic keystone arch spanning a converging wedge hopper throat (~5 grain diameters wide) above an open discharge void (Janssen 1895; Beverloo, Leniger & van de Velde 1961; To, Lai & Pak, *"Jamming of Granular Flow in a Two-Dimensional Hopper"*, *Physical Review Letters* 86, 2001); BCC whole-pebble ellipsoidal packing in the suspended upper column and lower discharged repose cone; parabolic gravity-accelerated falling trickle grains; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994)
- **Look reference** Front-sectioned laboratory wedge silo hopper jamming and arch-formation demonstrations
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, box and capped-cylinder distance functions](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions) · [Inigo Quilez, round cone and ellipsoid](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [9194277](https://github.com/gokayfem/glsl-studies/commit/91942772c7b0c529eeb292864aa5a64f4c9e71f7)

#### Shader `granular-lib-13-armored-bedload-imbrication`

- **Study** [Armored bedload imbrication](granular/lib/13_armored_bedload_imbrication.glsl)
- **Method or model it implements** Two-sublayer staggered overlapping oblate/bladed river cobbles dipped upstream (~28°) into a left-to-right fluvial current (Zingg 1935 clast shape classes; Johansson 1963 / Collinson & Thompson sedimentological imbrication paleocurrent indicators; Parker & Klingeman, *"On Why Gravel Bed Streams Are Paved"*, *Water Resources Research* 18, 1982); exposed cutaway of fine unsorted Voronoi/Worley sand-and-pea-gravel sub-armor matrix (Voronoi 1908; Worley 1996); shallow animated stream water clearcoat, periodic caustic interference, Beer–Lambert depth attenuation, and saltating bedload grains; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994)
- **Look reference** Fluvial armored gravel-bed longitudinal cutaway profiles and upstream-dipping imbricated river cobbles
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, box and capped-cylinder distance functions](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions) · [Inigo Quilez, round cone and ellipsoid](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [9194277](https://github.com/gokayfem/glsl-studies/commit/91942772c7b0c529eeb292864aa5a64f4c9e71f7)

#### Shader `granular-lib-14-magnetic-iron-filing-chains`

- **Study** [Magnetic iron filing chains](granular/lib/14_magnetic_iron_filing_chains.glsl)
- **Method or model it implements** Analytical 3D two-pole magnetic dipole field $\mathbf{B}(\mathbf{p}) = \mathbf{B}_+(\mathbf{p}) - \mathbf{B}_-(\mathbf{p})$ and planar dipole streamfunction $\psi$ driving three structural regimes: multi-shell open 3D dipole arch chains spanning the inter-pole gap, spherical-grid bristling radial pole crowns aligned with $\hat{\mathbf{B}}(\mathbf{p})$, and outer capsule-clustered surface filings aligned tangent to $\mathbf{B}_{xz}$ (de Gennes & Pincus, *"Pair Correlations in a Ferromagnetic Colloid"*, *Physik der kondensierten Materie* 11, 1970; classical dipolar ferromagnetic granular chaining); 3D Voronoi/Worley crystalline angular iron-shaving micro-facets with `fwidth`-filtered metallic glints (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** Laboratory bar/twin-pole magnet iron-filing field-line and dipolar chain self-assembly demonstrations
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, box and capped-cylinder distance functions](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions) · [Inigo Quilez, distance formulation (capsule)](https://iquilezles.org/articles/distfunctions/) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [9194277](https://github.com/gokayfem/glsl-studies/commit/91942772c7b0c529eeb292864aa5a64f4c9e71f7)

#### Shader `granular-lib-15-vibrated-standing-grain-heaps`

- **Study** [Vibrated standing grain heaps](granular/lib/15_vibrated_standing_grain_heaps.glsl)
- **Method or model it implements** Vertically vibrated circular shaker-dish subharmonic ($f/2$) Faraday standing-wave granular heaping using a three-wave hexagonal interference lattice with sharp repose-sloped crests separated by swept-bare lathe-turned aluminum valleys (Faraday, *"On a Peculiar Class of Acoustical Figures"*, *Philosophical Transactions of the Royal Society* 121, 1831; Evesque & Rajchenbach, *"Instability in a Sand Heap"*, *Physical Review Letters* 62, 1989; Melo, Umbanhowar & Swinney, *"Transition to Parametric Wave Patterns in a Vertically Oscillated Granular Layer"*, *Physical Review Letters* 72, 1994); BCC whole-sphere golden micro-bead packing plus discrete ballistic hopping grains arcing above active crests; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Oren–Nayar rough diffuse reflectance (1994); Schlick Fresnel reflectance (1994)
- **Look reference** Laboratory vertically oscillated circular shaker-plate Faraday granular standing-wave and oscillon experiments
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, box and capped-cylinder distance functions](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [9194277](https://github.com/gokayfem/glsl-studies/commit/91942772c7b0c529eeb292864aa5a64f4c9e71f7)

### Ice studies 12–16

#### Shader `ice-lib-12-frost-flowers-on-sea-ice`

- **Study** [Frost flowers on sea ice](ice/lib/12_frost_flowers_on_sea_ice.glsl)
- **Feature and reference** Feathery dendritic ice crystal rosettes nucleating on young dark nilas sea ice under steep ocean-to-air vapor supersaturation gradients, with capillary brine wicking coating the lower crystal stems, precipitated mirabilite/hydrohalite salt-frost micro-crusts, and expelled surface brine halos. Robert W. Style and M. Grae Worster, *"Frost flower formation on sea ice and lake ice"*, *Geophysical Research Letters*, 36(11), L11501 (2009), [DOI: 10.1029/2009GL037304](https://doi.org/10.1029/2009GL037304)
- **Method or model it implements** Four-tier radial 3D dendritic plume SDFs with knife-beveled crystalline cross-sections and 60-degree primary/secondary herringbone pinnae (`cot 60° = 0.57735`), capillary brine-wicking height gradient separating translucent glacial-teal saline basal stems from crisp dry feathered tips, precipitated salt-crust sparkle rim, domain-warped Voronoi thermal cracks on flat young nilas sea ice, GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al., EGSR 2007), Schlick Fresnel (1994), forward subsurface ice scattering, and depth-clamped Beer–Lambert drifting Arctic frost vapor. Seamless 3.0 s motion cycle (`phase = fract(uTime / 3.0)`).
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash11`, `hash21`, `hash22`, `hash31`, `hash33`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`) · [Krzysztof Narkowicz, ACES filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesFilm`)
- **First commit** [b6f1f90](https://github.com/gokayfem/glsl-studies/commit/b6f1f903ee56921809722e10ac4dcc758084f186)

#### Shader `ice-lib-13-frozen-methane-bubble-stacks`

- **Study** [Frozen methane bubble stacks](ice/lib/13_frozen_methane_bubble_stacks.glsl)
- **Feature and reference** Vertical columns of buoyancy-flattened oblate methane (`CH4`) ebullition discs trapped sequentially during downward freezing of crystal-clear black lake ice, with smaller older discs near the top, wider flattened discs with radial freeze-front crystal striations deeper down, internal thermal contraction cleavage cracks, and active benthic bubbles rising beneath the freeze front. Katey M. Walter Anthony et al., *"Estimating methane emissions from northern lakes using ice-bubble surveys"*, *Limnology and Oceanography: Methods*, 8, 592–609 (2010), [DOI: 10.4319/lom.2010.8.0592](https://doi.org/10.4319/lom.2010.8.0592); Samuel Greene et al., *"Modeling the evolution of methane bubble storage in seasonal lake ice"*, *Biogeosciences*, 11, 6791–6806 (2014), [DOI: 10.5194/bg-11-6791-2014](https://doi.org/10.5194/bg-11-6791-2014); Martin Wik et al., *"Bubbles trapped in Arctic lake ice: Potential implications for methane emissions"*, *JGR: Biogeosciences*, 116, G03044 (2011), [DOI: 10.1029/2011JG001761](https://doi.org/10.1029/2011JG001761)
- **Method or model it implements** Snell refraction (`IOR = 1.31`) at the wind-scoured black-ice top surface with exact unpolarized dielectric Fresnel (`fresnelDielectric`) and crisp ice-to-gas total internal reflection (TIR) equator meniscus halos, 16 stratified oblate ellipsoid vent columns featuring radial freeze-front ceiling striations and inter-tier stack shadowing, adaptive-stepped razor-sharp internal thermal cleavage fractures with conchoidal glints, Beer–Lambert glacial ice absorption along both camera and refracted sunlight paths, crisp wind-sculpted sastrugi frost wisps, GGX specular (Trowbridge–Reitz 1975; Walter et al. 2007), and seamless 3.0 s rising unfrozen benthic bubbles docking at the ice bottom.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash11`, `hash21`, `hash22`, `hash31`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`) · [Inigo Quilez, ellipsoid distance bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid) (`sdEllipsoid`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcBubbleNormal`) · [Krzysztof Narkowicz, ACES filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesFilm`)
- **First commit** [b6f1f90](https://github.com/gokayfem/glsl-studies/commit/b6f1f903ee56921809722e10ac4dcc758084f186)

#### Shader `ice-lib-14-hair-ice-on-decaying-wood`

- **Study** [Hair ice on decaying wood](ice/lib/14_hair_ice_on_decaying_wood.glsl)
- **Feature and reference** Silky, combed, curving locks of ultra-fine parallel ice filaments (~0.01 mm diameter) extruded by ice segregation from radial medullary ray pores on damp, bark-free decaying broadleaf wood colonized by the winter-active basidiomycete fungus *Exidiopsis effusa*, whose lignin-derived recrystallization inhibitors preserve the fine hair morphology. Diana Hofmann, Gisela Preuss, and Christian Mätzler, *"Evidence for biological shaping of hair ice"*, *Biogeosciences*, 12, 4261–4273 (2015), [DOI: 10.5194/bg-12-4261-2015](https://doi.org/10.5194/bg-12-4261-2015)
- **Method or model it implements** Curved 3D decaying broadleaf branch SDF with fibrous wet heartwood, radial medullary ray pores, drying checks, and peeling mossy bark remnants resting on a damp mossy humus and crinkled leaf-litter forest floor; continuous parted streamline flow field (`evalHairFlow`) extruding combed parallel hair-ice locks strictly from bark-free zones; high-frequency gossamer anisotropically stretched parallel filament normal & crevice occlusion fields; Kajiya–Kay anisotropic strand specular sheen (James T. Kajiya and Timothy L. Kay, *"Rendering Fur with Three Dimensional Textures"*, SIGGRAPH 1989) aligned to analytic local 3D filament tangents; translucent backlit silk edge scattering; GGX wet-wood specular; and depth-clamped drifting woodland mist.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash11`, `hash21`, `hash31`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`) · [Krzysztof Narkowicz, ACES filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesFilm`)
- **First commit** [b6f1f90](https://github.com/gokayfem/glsl-studies/commit/b6f1f903ee56921809722e10ac4dcc758084f186)

#### Shader `ice-lib-15-faceted-depth-hoar-cups`

- **Study** [Faceted depth hoar cups](ice/lib/15_faceted_depth_hoar_cups.glsl)
- **Feature and reference** Hollow, concentrically stepped, striated hexagonal hopper ("cup" and partial "scroll-cup") ice crystals formed by kinetic vapor-gradient metamorphism deep inside a cold snowpack, forming weakly bonded, high-porosity layers above a dark metamorphic granular bed. Eizi Akitaya, *"Studies on Depth Hoar"*, *Contributions from the Institute of Low Temperature Science*, Series A, No. 26 (1974); Samuel C. Colbeck, *"Growth of faceted crystals in a snow cover"*, U.S. Army CRREL Report 82-29 (1982, DTIC ADA122792)
- **Method or model it implements** Interlocking 12-crystal 3D cluster of hollow hexagonal hopper cups constructed by subtracting concentrically terraced inner hexagonal cavities from stepped outer hexagonal pyramid shells (`hopperStair` + `sdHex2D`), with optional partial scroll-cup wall notches, refracted internal optical-path thickness marching (`measureIceThickness`) coupled with Beer–Lambert glacial sapphire absorption, crystallographic micro-striations along flat hexagonal faces, Schlick Fresnel (1994), GGX sharp facet specular (Trowbridge–Reitz 1975; Walter et al. 2007), translucent thin-wall subsurface scattering, dark metamorphic sugar-snow bench with half-vector-aligned micro-facet glints, and rising supersaturated vapor motes.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash11`, `hash21`, `hash22`, `hash31`, `hash33`) · [Inigo Quilez, 2D hexagon distance](https://iquilezles.org/articles/distfunctions2d/) (`sdHex2D`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`) · [Krzysztof Narkowicz, ACES filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesFilm`)
- **First commit** [b6f1f90](https://github.com/gokayfem/glsl-studies/commit/b6f1f903ee56921809722e10ac4dcc758084f186)

#### Shader `ice-lib-16-rotten-candle-ice-columns`

- **Study** [Rotten candle ice columns](ice/lib/16_rotten_candle_ice_columns.glsl)
- **Feature and reference** Spring-thaw disintegration ("rotting") of thick columnar lake ice along vertical crystal grain boundaries under penetrating solar shortwave radiation, separating the ice sheet into tightly packed vertical polygonal prismatic rods ("candles") divided by dark liquid meltwater seams, with internal vertical melt channels and outer candles tilting and bobbing free into rippling spring meltwater. Matti Leppäranta, *Freezing of Lakes and the Evolution of Their Ice Cover*, Springer (2015), [DOI: 10.1007/978-3-642-29081-7](https://doi.org/10.1007/978-3-642-29081-7); George D. Ashton (Ed.), *River and Lake Ice Engineering*, Water Resources Publications (1986), [DOI: 10.1115/1.3231173](https://doi.org/10.1115/1.3231173); Yaodan Zhang et al., *"A field study on ice melting and breakup in a boreal lake, Pääjärvi, in Finland"*, *The Cryosphere*, 17, 2045–2058 (2023), [DOI: 10.5194/tc-17-2045-2023](https://doi.org/10.5194/tc-17-2045-2023)
- **Method or model it implements** Exact 2D Voronoi border-distance polygonal column packing (`voronoiExactEdge`) with exact neighbor-cell distance clamping for razor-clean vertical silhouettes, per-candle stepped broken heights, waterline melt waists, solar-widened vertical inter-granular melt seams, and 6 explicit detached/leaning/floating hexagonal ice candles rocking on a 3.0 s seamless meltwater ripple cycle; 24-step raymarched rippling candle reflections in the dark spring meltwater (`traceCandleReflection`); wet translucent smoky-glacial ice shading with crisp vertical internal air-needle pipes, horizontal micro-fractures, sun-rotted granular top crusts, waterline capillary darkening, GGX specular (Trowbridge–Reitz 1975; Walter et al. 2007), Schlick Fresnel (1994), and backlit glacial subsurface transmission.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash11`, `hash21`, `hash22`, `hash31`) · [Inigo Quilez, 2D hexagon distance](https://iquilezles.org/articles/distfunctions2d/) (`sdHex2D`) · [Inigo Quilez, Voronoi edges](THIRD_PARTY_NOTICES.md#voronoi-edges) (`voronoiExactEdge`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormal`) · [Krzysztof Narkowicz, ACES filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesFilm`)
- **First commit** [b6f1f90](https://github.com/gokayfem/glsl-studies/commit/b6f1f903ee56921809722e10ac4dcc758084f186)

### Metals studies 11–15

#### Shader `metals-lib-11-dendritic-solidification-front`

- **Study** [Dendritic solidification front](metals/lib/11_dendritic_solidification_front.glsl)
- **Method or model it implements** Directional solidification dendritic microstructure (Voronoi competing columnar grain colonies, Mullins–Sekerka/Ivantsov parabolic primary trunks with smooth-max capillary root fillets, orthogonal secondary dendrite arm coarsening & tertiary buds, lamellar interdendritic eutectic segregation, and convective molten liquidus plumes over a recessed thermocouple-bolted copper chill plinth); analytic Planck/blackbody thermal radiation ramp (Planck 1901, muted in neutral grayscale mode); Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** Directionally solidified Bridgman/chill-cast nickel-superalloy and Al–Cu metallographic ingot sections
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`, `hash22`, `hash13`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesToneMap`) · [Inigo Quilez, distance formulation](#distance-formulas) (`sdCylinder`, `sdOctPrism`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormalHero`)
- **First commit** [0c3bedc](https://github.com/gokayfem/glsl-studies/commit/0c3bedc4198bef1eabf1ffa8116f2b20da2af5bc)

#### Shader `metals-lib-12-peened-weld-toe-and-heat-tint`

- **Study** [Peened weld toe and heat tint](metals/lib/12_peened_weld_toe_and_heat_tint.glsl)
- **Method or model it implements** Dual-scale Worley/Voronoi overlapping hemispherical peening impact craters (Voronoi 1908; Worley 1996) along conformal fillet-weld toes with plastically upset rims; hand-fed TIG crescent weld-puddle solidification ripples with epitaxial dendritic chevron striations, silicate valley droplets, and tapered concentric stop crater; two-beam Airy thin-film chromium/iron-oxide optical interference over Rosenthal-style heat-affected zone (HAZ) oxide thickness decay; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** Ultrasonic impact treated (UIT) / needle-peened 304L stainless-steel TIG fillet-welded T-joint and HAZ temper oxide banding
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`, `hash22`, `hash13`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesToneMap`) · [Inigo Quilez, distance formulation](#distance-formulas) (`sdRoundBox`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormalHero`)
- **First commit** [0c3bedc](https://github.com/gokayfem/glsl-studies/commit/0c3bedc4198bef1eabf1ffa8116f2b20da2af5bc)

#### Shader `metals-lib-13-fatigue-fracture-beach-marks`

- **Study** [Fatigue fracture beach marks](metals/lib/13_fatigue_fracture_beach_marks.glsl)
- **Method or model it implements** Bending-fatigue fractography surface synthesis on a fine-turned flanged 4340 drive shaft stub (keyway stress-riser origin, forward-hemisphere radial stepped ratchet marks, Paris-law nonlinearly spaced velvety clamshell beach-mark arrest ridges, fretting-oxide load-pause bands, cyclic micro-striations, ridged/granular fast-fracture overload transition, Voronoi flat micro-cleavage facets, and 45° perimeter ductile shear lip); Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** ASM Metals Handbook Vol. 12 fractography of high-cycle bending fatigue failures in keyed alloy-steel drive shafts
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`, `hash22`, `hash13`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesToneMap`) · [Inigo Quilez, distance formulation](#distance-formulas) (`sdCylinder`, `sdBox`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormalHero`)
- **First commit** [0c3bedc](https://github.com/gokayfem/glsl-studies/commit/0c3bedc4198bef1eabf1ffa8116f2b20da2af5bc)

#### Shader `metals-lib-14-forged-layered-damascus-billet`

- **Study** [Forged layered damascus billet](metals/lib/14_forged_layered_damascus_billet.glsl)
- **Method or model it implements** Volumetric 3D forge-welded lamination field (alternating high-carbon 1095 and nickel-bearing 15N20 steel distorted by ladder-die waves, Worley/Voronoi staggered raindrop punch displacements, and domain-warped plastic forging flow); differential ferric-chloride acid-etch micro-step topography with projected 3D gradient shoulder normals and micro-pitted matte obsidian-charcoal 1095 valleys; smooth-max overlapping spherical ball-peen hammered brut-de-forge magnetite-scale heel; Voronoi/Worley cellular fields (Voronoi 1908; Worley 1996); GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** Pattern-welded raindrop/ladder Damascus bladesmith billets with ground primary bevel, spine fuller, and forged magnetite heel
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`, `hash22`, `hash13`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesToneMap`) · [Inigo Quilez, distance formulation](#distance-formulas) (`sdRoundBox`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormalHero`)
- **First commit** [0c3bedc](https://github.com/gokayfem/glsl-studies/commit/0c3bedc4198bef1eabf1ffa8116f2b20da2af5bc)

#### Shader `metals-lib-15-bronze-casting-shrinkage-porosity`

- **Study** [Bronze casting shrinkage porosity](metals/lib/15_bronze_casting_shrinkage_porosity.glsl)
- **Method or model it implements** Volumetric thermal hot-spot solidification shrinkage SDF (centerline macro shrinkage pipe, protruding internal cubic bronze dendrite fingers, and thresholded domain-warped ridged-fBm spongy interdendritic micro-shrinkage pores); material contrast between deep oxidized antique sand-cast outer bronze skin, satin micro-brushed fly-cutter tin-bronze cross-section, and cuprous-oxide tarnished internal dendritic cavity walls; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007); Schlick Fresnel reflectance (1994)
- **Look reference** Sectioned sand-cast CuSn10 tin-bronze valve flange/riser-neck hot-spot centerline shrinkage pipe and interdendritic sponge porosity
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) (`hash12`, `hash13`) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) (`acesToneMap`) · [Inigo Quilez, distance formulation](#distance-formulas) (`sdCylinder`) · [Inigo Quilez, quadratic distance blend](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) (`smin`, `smax`) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) (`calcNormalHero`)
- **First commit** [0c3bedc](https://github.com/gokayfem/glsl-studies/commit/0c3bedc4198bef1eabf1ffa8116f2b20da2af5bc)

### Minerals studies 15–19

#### Shader `minerals-lib-15-botryoidal-malachite-shell-cutaway`

- **Study** [Botryoidal malachite shell cutaway](minerals/lib/15_botryoidal_malachite_shell_cutaway.glsl)
- **Feature and reference** A coalesced 20-lobe mammillary malachite shell ($\text{Cu}_2\text{CO}_3(\text{OH})_2$) with secondary micro-botryoidal dome blisters growing over a brecciated dark limonite-goethite core threaded by chrysocolla and emerald malachite feeder veinlets, opened by a beveled museum wedge cutaway. Weighted-Voronoi growth-front accretion produces sharp Liesegang concentric bands and polygonal impingement cusps, while multi-scale radiating acicular crystal sprays drive anisotropic silky chatoyancy across the polished cut faces and a deep velvet grazing sheen across the uncut domes. [Mindat.org, Malachite (`min-2550`)](https://www.mindat.org/min-2550.html)
- **Method or model it implements** Weighted-Voronoi spherical growth-front competition (`evalMalachiteGrowth`); Kajiya and Kay, "Rendering Fur with Three Dimensional Textures", SIGGRAPH 1989 (anisotropic radial acicular chatoyancy); Trowbridge–Reitz / Walter–Smith GGX microfacet specular (`ggxSpec`); Oren–Nayar rough diffuse (`orenNayar`); Schlick Fresnel clearcoat ($n \approx 1.80$, $F_0 = 0.082$).
- **Local helper or formula** `hash12`, `hash13` ([David Hoskins, "Hash without Sine", Shadertoy 4djSRW](https://www.shadertoy.com/view/4djSRW)); `smin`, `smax` ([Inigo Quilez, "Smooth minimum"](https://iquilezles.org/articles/smin/)); `calcNormal` unit-sign tetrahedral SDF gradient ([Inigo Quilez, "Normals for an SDF"](https://iquilezles.org/articles/normalsSDF/)); `acesToneMap` ([Krzysztof Narkowicz, "ACES Filmic Tone Mapping Curve"](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/)).
- **First commit** [e786400](https://github.com/gokayfem/glsl-studies/commit/e7864006d7dc2a471cd39312417ed0fe840aa948)

#### Shader `minerals-lib-16-desert-rose-gypsum-blades`

- **Study** [Desert rose gypsum blades](minerals/lib/16_desert_rose_gypsum_blades.glsl)
- **Feature and reference** A multi-tiered evaporite rosette of 33 interpenetrating lenticular monoclinic gypsum ($\text{CaSO}_4 \cdot 2\text{H}_2\text{O}$) blades (main rosette plus fused satellite cluster) encrusted with multi-scale protruding sintered quartz sand grains and iron-oxide inter-grain dust over an anastomosing wind-rippled desert sand bed. Beveled monoclinic outer blade margins display terraced evaporite cleavage steps, subtle quartz micro-facet glints, and warm amber translucency under backlighting. [Mindat.org, Gypsum (`min-1784`)](https://www.mindat.org/min-1784.html)
- **Method or model it implements** Analytical beveled lenticular monoclinic blade SDF with swallowtail twinning crease and bounding-sphere pruning (`sdGypsumBlade`, `evalBlade`); dual-scale 3D cellular quartz sand-grain relief (`sandGrainField`, after Worley 1996); Oren–Nayar rough diffuse reflectance (`orenNayar`); GGX microfacet specular (`ggxSpec`); thin-edge translucent subsurface wrap transmission.
- **Local helper or formula** `hash11`, `hash12`, `hash13`, `hash33` ([David Hoskins, "Hash without Sine", Shadertoy 4djSRW](https://www.shadertoy.com/view/4djSRW)); `smin` ([Inigo Quilez, "Smooth minimum"](https://iquilezles.org/articles/smin/)); `calcNormal` unit-sign tetrahedral SDF gradient ([Inigo Quilez, "Normals for an SDF"](https://iquilezles.org/articles/normalsSDF/)); `acesToneMap` ([Krzysztof Narkowicz, "ACES Filmic Tone Mapping Curve"](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/)).
- **First commit** [e786400](https://github.com/gokayfem/glsl-studies/commit/e7864006d7dc2a471cd39312417ed0fe840aa948)

#### Shader `minerals-lib-17-oolitic-limestone-grain-coats`

- **Study** [Oolitic limestone grain coats](minerals/lib/17_oolitic_limestone_grain_coats.glsl)
- **Feature and reference** A grain-supported oolitic limestone hand specimen pairing rough "fish-roe" fractured faces (protruding 3D spherical ooid domes where centers sit inside the block, paired with concave hemispherical plucked-out sockets where ooids detached) and a beveled polished petrographic cutaway slicing through the same 3D close-packed BCC ooid lattice. Bisected grains include both multi-coat radial-fibrous ooids and superficial ooids accreted around varied nuclei (dark micrite peloids, angular detrital quartz silt, curved shell bioclasts), fringed by bright isopachous rim cement and locked in translucent blocky mosaic sparite crystals with per-crystal rhombohedral calcite cleavage twinning striae and residual intergranular pores. [The Open University, UK Virtual Microscope, Portland Stone](https://www.virtualmicroscope.org/content/portland-stone)
- **Method or model it implements** Coherent two-sublattice BCC 3D close-packed ooid lattice (`evalOoidLattice`) shared across rough fracture relief and polished section; 3D Voronoi blocky sparite crystal mosaic with rhombohedral cleavage orientation (`spariteCrystal`, after Voronoi 1908 / Worley 1996); radial-fibrous calcite cortical sheen (Kajiya–Kay tangent lobe); Oren–Nayar rough diffuse (`orenNayar`); GGX microfacet specular (`ggxSpec`) and Schlick Fresnel ($n \approx 1.58$, $F_0 = 0.051$).
- **Local helper or formula** `hash12`, `hash13`, `hash33` ([David Hoskins, "Hash without Sine", Shadertoy 4djSRW](https://www.shadertoy.com/view/4djSRW)); `smin`, `smax` ([Inigo Quilez, "Smooth minimum"](https://iquilezles.org/articles/smin/)); `calcNormal` unit-sign tetrahedral SDF gradient ([Inigo Quilez, "Normals for an SDF"](https://iquilezles.org/articles/normalsSDF/)); `acesToneMap` ([Krzysztof Narkowicz, "ACES Filmic Tone Mapping Curve"](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/)).
- **First commit** [e786400](https://github.com/gokayfem/glsl-studies/commit/e7864006d7dc2a471cd39312417ed0fe840aa948)

#### Shader `minerals-lib-18-tourmaline-watermelon-zoning`

- **Study** [Tourmaline watermelon zoning](minerals/lib/18_tourmaline_watermelon_zoning.glsl)
- **Feature and reference** A trigonal elbaite tourmaline museum display pairing a grounded, tilted polished basal watermelon slice with a vertically striated upright companion prism rooted in bladed albite/cleavelandite matrix flecked with sparkling lilac lepidolite mica. Strictly convex rounded-triangular `{10-10}` / `{11-20}` crystallographic zoning progresses from a deep manganese-rich rubellite crimson core through a clear achroite collar and thin golden-olive elbaite transition into an iron-rich verdelite bottle-emerald outer rind, with sharp trigonal phantom planes, gleaming 3D healed fracture cleavage veils (trichites), and a distance-defocused transmitted crimson-and-emerald caustic inside the slice's shadow. [Mindat.org, Elbaite (`min-1364`)](https://www.mindat.org/min-1364.html) · [Gemological Institute of America (GIA), Tourmaline](https://www.gia.edu/tourmaline)
- **Method or model it implements** Strictly convex trigonal-hexagonal prism SDF with vertical $c$-axis striations (`sdTourmalineCrossSection`); Snell's law refraction ($n = 1.63$, $F_0 = 0.057$) with rear-face exit refraction and total internal reflection; volumetric Beer–Lambert spectral transmission with crystallographic $c$-axis pleochroism (`evalWatermelonZone`, `shadeTourmalineGem`); shadow-constrained distance-defocused caustic projection; GGX microfacet specular (`ggxSpec`) and Oren–Nayar matrix diffuse (`orenNayar`).
- **Local helper or formula** `hash12`, `hash13` ([David Hoskins, "Hash without Sine", Shadertoy 4djSRW](https://www.shadertoy.com/view/4djSRW)); `smin`, `smax` ([Inigo Quilez, "Smooth minimum"](https://iquilezles.org/articles/smin/)); `calcNormal` unit-sign tetrahedral SDF gradient ([Inigo Quilez, "Normals for an SDF"](https://iquilezles.org/articles/normalsSDF/)); `acesToneMap` ([Krzysztof Narkowicz, "ACES Filmic Tone Mapping Curve"](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/)).
- **First commit** [e786400](https://github.com/gokayfem/glsl-studies/commit/e7864006d7dc2a471cd39312417ed0fe840aa948)

#### Shader `minerals-lib-19-fibrous-satin-spar-gypsum`

- **Study** [Fibrous satin spar gypsum](minerals/lib/19_fibrous_satin_spar_gypsum.glsl)
- **Feature and reference** An antitaxial vein-filling fibrous gypsum ($\text{CaSO}_4 \cdot 2\text{H}_2\text{O}$, satin spar) specimen pairing an arched silky-lustre fibrous bar, continuous `{010}` stepped cleavage ledges, and an independently fibre-indexed cleaved front splinter with a ragged layered Triassic red-shale mudstone vein wall frosted with white gypsum veinlets along the perpendicular contact. Strictly parallel 1D cross-indexed acicular crystal fibres produce satin spar's signature high-contrast luminous "cat's-eye" chatoyant pearl ribbon running perpendicular to the fibre axis and gliding across the arch as the light sweeps, while preserving individual glowing fibre bundles under backlighting. [Mindat.org, Satin Spar (`min-8574`)](https://www.mindat.org/min-8574.html)
- **Method or model it implements** 1D polar-cross parallel-fibre parameterization (`fibreLineCoord`, `fibreTangentAt`) plus independent linear cross-fibre indexing on the cleaved front splinter; Kajiya–Kay / Gaussian cylindrical-fibre chatoyancy reflection peaked at $\vec{H} \cdot \hat{T} = 0$ (Kajiya and Kay, SIGGRAPH 1989); fibre-modulated translucent warm subsurface piping; Oren–Nayar rough diffuse (`orenNayar`) for mudstone wall and fractured fibre ends; GGX microfacet specular (`ggxSpec`) and Schlick Fresnel ($n = 1.52$, $F_0 = 0.043$).
- **Local helper or formula** `hash11`, `hash12`, `hash13` ([David Hoskins, "Hash without Sine", Shadertoy 4djSRW](https://www.shadertoy.com/view/4djSRW)); `smin`, `smax` ([Inigo Quilez, "Smooth minimum"](https://iquilezles.org/articles/smin/)); `calcNormal` unit-sign tetrahedral SDF gradient ([Inigo Quilez, "Normals for an SDF"](https://iquilezles.org/articles/normalsSDF/)); `acesToneMap` ([Krzysztof Narkowicz, "ACES Filmic Tone Mapping Curve"](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/)).
- **First commit** [e786400](https://github.com/gokayfem/glsl-studies/commit/e7864006d7dc2a471cd39312417ed0fe840aa948)

### Optics studies 12–16

#### Shader `optics-lib-12-axicon-annular-focus`

- **Study**: [Axicon annular focus](optics/lib/12_axicon_annular_focus.glsl) (`previews/optics/12_axicon_annular_focus.jpg`)
- **Feature and method**: A collimated 515 nm teal-cyan beam from a finned anodized collimator snout enters a plano-conical crown/fused-silica axicon (`n = 1.52`, cone angle `α ≈ 25.9°`, exact Snell deflection `β ≈ 15.7°`) held in a diamond-knurled black-anodized optical cell with a spanner-slotted brass retaining lip on a graduated dovetail bench rail. Ray-marched glass refraction with AR-tinted Fresnel reflections, smooth internal Rayleigh scattering, and up to two internal reflections pairs with a solid-clamped 64-step volumetric beam march modeling the converging conical skirt, the razor-narrow axial $J_0^2$ Bessel line-focus needle, and the dark-cored expanding hollow annular shell projecting a crisp ring with diffraction side-lobes onto a sliding ceramic reticle card fitted with a stainless vernier scale pointer. Smooth 3.0-second axial carriage travel (`uTime`) expands and contracts the projected ring against the calibrated reticle; `uOpen` opens a top-front inspection cutaway in the retaining mount.
- **Verified sources**:
  - J. H. McLeod, *The Axicon: A New Type of Optical Element*, Journal of the Optical Society of America 44(8), 592–597 (1954): [Optica Publishing Group / DOI](https://doi.org/10.1364/JOSA.44.000592)
  - R. Paschotta, RP Photonics Encyclopedia, *Axicons*: [rp-photonics.com/axicons.html](https://www.rp-photonics.com/axicons.html)
  - Wikipedia, *Axicon*: [en.wikipedia.org/wiki/Axicon](https://en.wikipedia.org/wiki/Axicon)
- **Local helpers / adapted snippets**:
  - Inigo Quilez — box and capped-cylinder SDF primitives (`sdBox`, `sdCylinderX`, `sdCylinderY`) and 4-tap unit-sign tetrahedral gradient (`calcNormal`, `calcGlassNormal`).
  - Krzysztof Narkowicz — five-coefficient ACES filmic tonemapping fit (`acesFilm`).
- **First commit** [f893d68](https://github.com/gokayfem/glsl-studies/commit/f893d68e3314595126103251fec3a9a33c604491)

#### Shader `optics-lib-13-newton-rings-air-wedge`

- **Study**: [Newton rings air wedge](optics/lib/13_newton_rings_air_wedge.glsl) (`previews/optics/13_newton_rings_air_wedge.jpg`)
- **Feature and method**: A beveled plano-convex crown glass lens (`n = 1.517`) is clamped over a dark-backed obsidian optical flat inside an open-sided black-anodized and brushed-brass three-screw micrometer compression frame with engraved radial degree ticks, exposing the stacked glass edge and perimeter air-wedge seam. Refracted rays traverse the glass plate into the radially quadratic air wedge $t(r) = t_0 + k r^2$ and evaluate 15-wavelength dark-field spectral thin-film interference (`410–670 nm`) incorporating the $\pi$ phase shift at the air-to-glass lower boundary, yielding the iconic dark central contact spot, radially compressing ($r_m \propto \sqrt{m}$) Newton's-scale white-light fringes, subtle N-BK7 rim caustic tint, and a dual-surface oblique overhead softbox reflection sweeping across the polished planar top face. Smooth 3.0-second micrometer preload modulation (`uTime`) shifts the air gap and rotates the three knurled brass thumbscrews so the rings breathe dynamically; `uOpen` lifts the gap and blends toward high-contrast monochromatic Sodium-D (`589.3 nm`) fringes.
- **Verified sources**:
  - Boston University Physics (Andrew Duffy), *PY106: Interference* (thin-film phase shifts and Newton's rings geometry): [physics.bu.edu/~duffy/PY106/Interference.html](https://physics.bu.edu/~duffy/PY106/Interference.html)
  - Wikipedia, *Newton's rings*: [en.wikipedia.org/wiki/Newton%27s_rings](https://en.wikipedia.org/wiki/Newton%27s_rings)
  - Wikipedia, *Thin-film interference*: [en.wikipedia.org/wiki/Thin-film_interference](https://en.wikipedia.org/wiki/Thin-film_interference)
- **Local helpers / adapted snippets**:
  - Inigo Quilez — box and capped-cylinder SDF primitives (`sdBox`, `sdCylinderY`) and 4-tap unit-sign tetrahedral gradient (`calcNormal`).
  - Krzysztof Narkowicz — five-coefficient ACES filmic tonemapping fit (`acesFilm`).
- **First commit** [f893d68](https://github.com/gokayfem/glsl-studies/commit/f893d68e3314595126103251fec3a9a33c604491)

#### Shader `optics-lib-14-fiber-optic-bundle-image-relay`

- **Study**: [Fiber optic bundle image relay](optics/lib/14_fiber_optic_bundle_image_relay.glsl) (`previews/optics/14_fiber_optic_bundle_image_relay.jpg`)
- **Feature and method**: A curved, 1.28× magnifying coherent fused glass-fiber image conduit sweeps upward at 55° from a backlit laboratory resolution target stage on the optical bench to an elevated, 45°-beveled polished output endface, supported mid-span by a black-anodized clamp collar cantilevered from an external bench post. Every point on the polished output face snaps to its enclosing hexagonal fiber lattice cell (`hexFiberLattice`) and samples the input bench target at the identical normalized cross-section coordinate (`R_IN -> R_OUT`), reproducing zero-parallax coherent TIR image transfer with discrete circular high-index cores (including radial mode/ring profiles), low-index cladding rings, jet-black EMA (Extra-Mural Absorber) interstitial webbing, NA angular rolloff, occasional dead fibers, an oblique optically-flat glass softbox reflection, and silky high-gloss longitudinal micro-fiber striations with faint outer-rim guided light along the curved glass body. A rotating calibration arrow, 3-bar resolution target, and outer registration arcs (`uTime`, 3.0s loop) move in lockstep on both the exposed bench stage and the relayed output face; `uOpen` splits open the upper clamp collar cap.
- **Verified sources**:
  - N. S. Kapany, *Fiber Optics. V. Light Leakage due to Frustrated Total Reflection*, Journal of the Optical Society of America 49(8), 770–778 (1959): [Optica Publishing Group / DOI](https://doi.org/10.1364/JOSA.49.000770)
  - R. Paschotta, RP Photonics Encyclopedia, *Optical Fibers*: [rp-photonics.com/fibers.html](https://www.rp-photonics.com/fibers.html)
  - Wikipedia, *Optical fiber bundle*: [en.wikipedia.org/wiki/Optical_fiber_bundle](https://en.wikipedia.org/wiki/Optical_fiber_bundle)
- **Local helpers / adapted snippets**:
  - Inigo Quilez — box and capped-cylinder SDF primitives (`sdBox`, `sdCylinderY`) and 4-tap unit-sign tetrahedral gradient (`calcNormal`).
  - Krzysztof Narkowicz — five-coefficient ACES filmic tonemapping fit (`acesFilm`).
- **First commit** [f893d68](https://github.com/gokayfem/glsl-studies/commit/f893d68e3314595126103251fec3a9a33c604491)

#### Shader `optics-lib-15-quadrant-split-image-focusing-screen`

- **Study**: [Quadrant split image focusing screen](optics/lib/15_quadrant_split_image_focusing_screen.glsl) (`previews/optics/15_quadrant_split_image_focusing_screen.jpg`)
- **Feature and method**: An SLR precision multi-zone glass focusing screen rests in an elevated black-anodized viewfinder carriage with spring-leaf brushed-brass retaining clips, slotted brass screws, a lifting tab, and a rotating knurled brass focus micrometer drum casting grounded shadows onto a backlit calibration target card below. Three distinct concentric optical zones are modeled in 3D relief and refracted optics: (1) a central four-quadrant opposing split-image rangefinder prism (`r < 0.275`) whose four tilted glass wedges carry subtle opposing facet glazes and shear vertical dark/vermilion bars horizontally and horizontal dark/cobalt bars vertically in proportion to optical defocus; (2) a surrounding annular microprism collar (`0.275 < r < 0.415`) of four-sided pyramid micro-facets that shatter defocused edges into shimmering diamond facets; and (3) an outer frosted ground-glass field with concentric Fresnel condenser grooves catching directional bow-tie specular sheen, engraved SLR crop brackets, and analytic defocus MTF softening. A seamless 3.0-second focus sweep (`uTime`) rotates the brass micrometer drum and brings the four sheared quadrants cleanly into alignment; `uOpen` opens a front-right bezel cutaway exposing the glass slab thickness.
- **Verified sources**:
  - Wikipedia, *Focusing screen* (split-image rangefinder prisms, microprism collar, Fresnel field lens, and matte ground glass): [en.wikipedia.org/wiki/Focusing_screen](https://en.wikipedia.org/wiki/Focusing_screen)
- **Local helpers / adapted snippets**:
  - Inigo Quilez — box and capped-cylinder SDF primitives (`sdBox`, `sdCylinderX`, `sdCylinderY`) and 4-tap unit-sign tetrahedral gradient (`calcNormal`).
  - Krzysztof Narkowicz — five-coefficient ACES filmic tonemapping fit (`acesFilm`).
- **First commit** [f893d68](https://github.com/gokayfem/glsl-studies/commit/f893d68e3314595126103251fec3a9a33c604491)

#### Shader `optics-lib-16-cat-eye-bead-retroreflector`

- **Study**: [Cat eye bead retroreflector](optics/lib/16_cat_eye_bead_retroreflector.glsl) (`previews/optics/16_cat_eye_bead_retroreflector.jpg`)
- **Feature and method**: A precision optical goniometer with a graduated brass rotary vernier base and exposed right-side knurled brass tilt-angle lock knob holds an obliquely tilted test plaque (`~41°` normal elevation) featuring a plain flat aluminum mirror control strip on the left beside a hexagonal-packed bed of high-refractive-index barium-titanate glass microspheres (`n_G = 1.93`, RGB-dispersed across `n_R = 1.875`, `n_B = 1.995`) partially embedded in gleaming concave vapor-deposited silver mirror sockets, crossed by a diagonal amber-gold clearcoat stripe. Rays entering the active swatch run an exact 3×3 hexagonal-neighborhood analytical ray-sphere intersection and trace full three-bounce sphere optics (air→glass Snell entry refraction, interior chord traversal, rear concave aluminum mirror reflection, second chord traversal, and glass→air exit refraction), resolving a suspended internal cat's-eye focal pupil, chromatically dispersed spherical-aberration ring, dark crystal glass outer shell, and offset front-dome studio specular glint on every sphere. A scanning coaxial probe beam (`uTime`, 3.0s loop) sweeps across the tilted plaque: the flat reference mirror strip remains dark by reflecting light off-axis, while illuminated glass beads ignite from within; `uOpen` retracts the protective clearcoat overlay across the amber band.
- **Verified sources**:
  - R. Paschotta, RP Photonics Encyclopedia, *Retroreflectors* (cat's-eye and high-index spherical bead retroreflection): [rp-photonics.com/retroreflectors.html](https://www.rp-photonics.com/retroreflectors.html)
  - Wikipedia, *Retroreflector* (cat's-eye optical sphere retroreflectors and $n \approx 2$ focal condition): [en.wikipedia.org/wiki/Retroreflector](https://en.wikipedia.org/wiki/Retroreflector)
- **Local helpers / adapted snippets**:
  - Inigo Quilez — box and capped-cylinder SDF primitives (`sdBox`, `sdCylinderX`, `sdCylinderY`) and 4-tap unit-sign tetrahedral gradient (`calcNormal`).
  - Krzysztof Narkowicz — five-coefficient ACES filmic tonemapping fit (`acesFilm`).
- **First commit** [f893d68](https://github.com/gokayfem/glsl-studies/commit/f893d68e3314595126103251fec3a9a33c604491)

### Plants studies 18–22

#### Shader `plants-lib-18-fern-crozier-unfurling`

- **Study** [Fern crozier unfurling](plants/lib/18_fern_crozier_unfurling.glsl)
- **Method or model it implements** Circinate vernation of a rising fern fiddlehead: C1-continuous cubic Bezier stipe transitioning tangentially into an analytical logarithmic spiral (`r(theta) = r0 * exp(-b * theta)`) solved with O(1) turn lookup and 2-step Newton arc-length projection; U-shaped adaxial rachis groove; 26 bilateral paired pinnae progressing smoothly from tight 1.48-turn coiled inner sub-whorl buds through intermediate half-unrolled fronds with residual curled tips to finely divided pinnatifid lower leaflets with raised costa midribs and secondary costule venation; 2×2-neighborhood irregular overlapping ramenta chaff scales grading from broad dark copper-umber basal bracts to golden fibrillae and silvery trichome rim fuzz; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007), Schlick Fresnel reflectance (1994), and Beer–Lambert botanical subsurface scattering.
- **Look reference** Circinate vernation and graded scaly stipe anatomy of *Matteuccia struthiopteris* (ostrich fern) and *Dryopteris filix-mas* emerging croziers in mossy woodland humus.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blends](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Inigo Quilez, clearance-to-travel soft shadow](https://iquilezles.org/articles/rmshadows/)
- **First commit** [acf87a8](https://github.com/gokayfem/glsl-studies/commit/acf87a81dfd441e37d6dd50f7fb4c30efaf42f99)

#### Shader `plants-lib-19-venus-flytrap-interlocking-cilia`

- **Study** [Venus flytrap interlocking cilia](plants/lib/19_venus_flytrap_interlocking_cilia.glsl)
- **Method or model it implements** Snap-buckling bilobed trap leaf on a winged petiole and tapered midrib keel: hinged kidney/D-shaped lobes with Gaussian curvature inversion from convex-cocked (`uOpen = 1.0`) to concave cage closure; half-pitch (`+0.5`) angular phase-offset marginal cilia (15 teeth per lobe, 3-sector neighborhood search) built from 3-segment flared conical root buttresses blended into a scalloped nectar rim and interdigitating without self-intersection; six tapered mechanosensory trigger hairs on a carmine-claret digestive lamina with radiating venation and gland stippling; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007), Schlick Fresnel reflectance (1994), and Beer–Lambert subsurface translucency.
- **Look reference** *Dionaea muscipula* trap closure mechanics (elastic shell snap-buckling described by Forterre et al., *Nature*, 2005), flared interlocking marginal guard cilia, rolled allurement nectar zone, and triplet inner trigger trichomes in damp sphagnum-peat bog moss.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blends](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, capsule distance primitives](https://iquilezles.org/articles/distfunctions/) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Inigo Quilez, clearance-to-travel soft shadow](https://iquilezles.org/articles/rmshadows/)
- **First commit** [acf87a8](https://github.com/gokayfem/glsl-studies/commit/acf87a81dfd441e37d6dd50f7fb4c30efaf42f99)

#### Shader `plants-lib-20-lotus-receptacle-and-embedded-nutlets`

- **Study** [Lotus receptacle and embedded nutlets](plants/lib/20_lotus_receptacle_and_embedded_nutlets.glsl)
- **Method or model it implements** Inverted-conical spongy torus receptacle with 20 longitudinal vascular ribs, thickened 12-scalloped perimeter rim lip with undercut waist crease, and tubercle-studded curved peduncle; 19 concentric alveolar pits (`1 + 6 + 12`) with raised porous aerenchyma collars; 18 prominent recessed ovoid nutlets with pointed apical stylar beaks (mucros) and distinct annular clearance gaps inside the sockets, plus 1 empty outer pit exposing socket cavity depth; `uOpen = 1.0` longitudinal botanical half-section cutaway; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007), Schlick Fresnel (1994), and Beer–Lambert rim subsurface scattering.
- **Look reference** Dried and maturing *Nelumbo nucifera* (sacred lotus) seed head receptacle anatomy: corky scalloped rim, spongy aerenchyma septa, loose rattling indehiscent nutlets with persistent stylar beaks for hydrochory dispersal.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blends](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, ellipsoid distance bound](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Inigo Quilez, clearance-to-travel soft shadow](https://iquilezles.org/articles/rmshadows/)
- **First commit** [acf87a8](https://github.com/gokayfem/glsl-studies/commit/acf87a81dfd441e37d6dd50f7fb4c30efaf42f99)

#### Shader `plants-lib-21-horsetail-whorled-joints`

- **Study** [Horsetail whorled joints](plants/lib/21_horsetail_whorled_joints.glsl)
- **Method or model it implements** Articulated *Equisetum* shoot architecture with primary and companion culms grounded in a mossy streamside mud hummock with root-crown collar fillets and partially buried river stones: non-uniform acropetal internode spacing with 14 silica-tubercled carinae and vallecular grooves; tier-differentiated dark cylindrical nodal sheaths (ochrea) crowned with varied triangular scale teeth and buff scarious margins; unbranched weathered basal node and tiered radial whorls of 11 upward-arching 4-ribbed jointed lateral branchlets evaluated across 3 adjacent angular sectors; elastic wind-wave flexing; `uOpen = 1.0` intercalary nodal telescoping and longitudinal cutaway revealing the hollow central pith cavity, transverse nodal diaphragms, and peripheral vallecular canals; GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007), Schlick Fresnel (1994), and Beer–Lambert subsurface scattering.
- **Look reference** *Equisetum arvense* / *Equisetum* sterile vegetative shoot morphology: graduated internode rhythm, siliceous epidermal ridges, fused whorled leaf-sheath teeth, nodal branch whorls, and wet streamside bank emergence.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blends](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, capsule distance primitive](https://iquilezles.org/articles/distfunctions/) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Inigo Quilez, clearance-to-travel soft shadow](https://iquilezles.org/articles/rmshadows/)
- **First commit** [acf87a8](https://github.com/gokayfem/glsl-studies/commit/acf87a81dfd441e37d6dd50f7fb4c30efaf42f99)

#### Shader `plants-lib-22-spiral-aloe-rosette`

- **Study** [Spiral aloe rosette](plants/lib/22_spiral_aloe_rosette.glsl)
- **Method or model it implements** Pentastichous (5-ranked) logarithmic spiral phyllotaxis: 5 swirling parastichy arms × 15 ranks (75 leaves) evaluated with O(1) per-arm rank estimation; deltoid-lanceolate succulent blades with channeled adaxial face, V-keeled abaxial spine, organically scalloped margins with 2-cell continuous varied antrorse cartilaginous denticles, distal dorsal keel spines, and glossy dark-mahogany acuminate apical spines; epicuticular glaucous wax Fresnel bloom, GGX microfacet specular (Trowbridge–Reitz 1975; Walter et al. 2007), Schlick Fresnel (1994), and Beer–Lambert succulent margin subsurface translucency; angular 3-halfplane basalt scree substrate.
- **Look reference** *Aloe polyphylla* (Lesotho / Drakensberg spiral aloe) five-ranked spiral phyllotaxis, glaucous blue-green waxy epidermis, irregularly scalloped marginal denticles and dorsal keel spines, and dark alpine basalt scree habitat.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, filmic curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, quadratic distance blends](THIRD_PARTY_NOTICES.md#quadratic-distance-blends) · [Inigo Quilez, round cone distance primitive](THIRD_PARTY_NOTICES.md#round-cone-and-ellipsoid) · [Inigo Quilez, 2D triangle distance primitive](https://iquilezles.org/articles/distfunctions2d/) · [Inigo Quilez, tetrahedral SDF normal](https://iquilezles.org/articles/normalsSDF/) · [Inigo Quilez, clearance-to-travel soft shadow](https://iquilezles.org/articles/rmshadows/)
- **First commit** [acf87a8](https://github.com/gokayfem/glsl-studies/commit/acf87a81dfd441e37d6dd50f7fb4c30efaf42f99)

### Textiles studies 16–20

#### Shader `textiles-lib-16-leno-weave-twisted-warp`

- **Study** [Leno weave twisted warp](textiles/lib/16_leno_weave_twisted_warp.glsl)
- **Feature and reference** Paired ground and crossing (douping) warps twisting in an opposed figure-eight helix between spaced weft picks to lock an open gauze mesh against yarn slippage. [Leno weave (Wikipedia)](https://en.wikipedia.org/wiki/Leno_weave)
- **Method notes** Analytical 3D parametric warp-pair curves (`warpPosXZ`) evaluated via 2-step Newton tangent-plane projection with 3-ply abs-sine helical cleft displacement, multi-scale diagonal staple fibrils, Kajiya–Kay anisotropic fibre sheen, crossing-pinch contact occlusion, warp-tie lashing loops wrapping turned patinated antique-brass lease rods, continuous curved indigo selvedge weft-turn U-loops, and soft projected openwork shadows onto a dark oiled-walnut bench. Seamless 3.0 s tension-wave loop (`fract(uTime / 3.0)`); `uOpen` widens twist-throat clearance and lifts the tensioned gauze.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, ACES Filmic Tone Mapping Curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal (`normalsSDF`)](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [59bc84a](https://github.com/gokayfem/glsl-studies/commit/59bc84ac7bbbd160717104452a10789aef5ad03e)

#### Shader `textiles-lib-17-double-cloth-pocket-cutaway`

- **Study** [Double cloth pocket cutaway](textiles/lib/17_double_cloth_pocket_cutaway.glsl)
- **Feature and reference** Two independently woven plain-weave cloth systems (Prussian indigo/cream and inverted madder-burgundy/ochre) that physically interchange faces along an L-shaped stitched seam wall to enclose a hollow pocket cavity, opened by a diagonal cutaway with interior binding-tie ("stitcher") warp loops. [Double cloth (Wikipedia)](https://en.wikipedia.org/wiki/Double_cloth)
- **Method notes** Slope-corrected dual-layer 3D plain-weave tubular yarn SDF (`evalClothLayer`) with sinusoidal over/under crimp, 3-ply helical grooves, perpendicular beveled sheared yarn tips shaded with 3-ply bundled sub-ply fibre-end cross-sections along the diagonal cutaway mouth, smooth height-interchange transition with L-seam crease darkening, and three V-loop binding-tie threads bridging the deeply shadowed hollow cavity. Seamless 3.0 s flap-breathing loop; `uOpen` curls the upper pocket flap higher to expose the interior chamber.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, ACES Filmic Tone Mapping Curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal (`normalsSDF`)](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [59bc84a](https://github.com/gokayfem/glsl-studies/commit/59bc84ac7bbbd160717104452a10789aef5ad03e)

#### Shader `textiles-lib-18-tablet-woven-turning-band`

- **Study** [Tablet woven turning band](textiles/lib/18_tablet_woven_turning_band.glsl)
- **Feature and reference** Ten four-strand S/Z-threaded wool warp cords forming interlocking herringbone chevrons and a mirror-symmetry turning-point reversal, with recessed weft selvedge loops and live warp threads fanning cleanly through the four corner holes of an upright rotating pack of square birchwood weaving tablets. [Tablet weaving (Wikipedia)](https://en.wikipedia.org/wiki/Tablet_weaving) · Peter Collingwood, *The Techniques of Tablet Weaving* (Faber & Faber, 1982)
- **Method notes** Exact 4-strand helical warp-cord SDF (`evalWarpCord`) with periodic smoothed triangular twist-reversal phase (`bandTwistPhase`), explicit multi-segment live warp routing from fell line through the chamfered thread-burnished corner bores of 10 rounded-box rotating quarter-sawn birch tablets (`evalTablets`, with incised framing border grooves and corner orientation index dots) to the rear warp anchor without wood-face clipping, 2-ply spun wool texture, and cleanly capped recessed weft selvedge turns. Seamless 3.0 s tablet-turning shed oscillation; `uOpen` advances the tablet rotation angle.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, ACES Filmic Tone Mapping Curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, rounded-box SDF and tetrahedral normal](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions)
- **First commit** [59bc84a](https://github.com/gokayfem/glsl-studies/commit/59bc84ac7bbbd160717104452a10789aef5ad03e)

#### Shader `textiles-lib-19-needle-felt-barbed-entanglement`

- **Study** [Needle felt barbed entanglement](textiles/lib/19_needle_felt_barbed_entanglement.glsl)
- **Feature and reference** Triangular-section brushed-steel felting needle with staggered angled sawtooth edge barbs plunging into a lofted cinnamon merino roving pad atop a compacted oatmeal-heather wool felt mat, with a front cross-sectional cutaway exposing vertical dragged fibre-entanglement columns. [Needle felting (Wikipedia)](https://en.wikipedia.org/wiki/Needle_felting)
- **Method notes** Precision equilateral-triangle hardened tool-steel blade SDF (`sdEqTriangle2D`) transitioning to a round shank with 12 fine angled micro-barb undercuts and high-contrast studio bevel reflections, smooth-unioned compacted felt slab (`sdRoundBox`) and roving dome (ellipsoid bound) sliced cleanly at the front cutaway plane, 14 tapered quadratic-Bezier 3D wool locks hugging the punch crater and hooking into the lower/mid steel barb notches, and a multi-orientation domain-warped 3D matted non-woven fibre field (`evalMattedFibres`) with prickly keratin micro-hairs rotating vertically inside needle-punch columns. Seamless 3.0 s reciprocating plunge stroke; `uOpen` withdraws the needle higher to reveal the loaded barbs.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, ACES Filmic Tone Mapping Curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, SDF primitives, quadratic smooth min/max, ellipsoid bound, and tetrahedral normal](THIRD_PARTY_NOTICES.md#inigo-quilez--box-and-capped-cylinder-distance-functions)
- **First commit** [59bc84a](https://github.com/gokayfem/glsl-studies/commit/59bc84ac7bbbd160717104452a10789aef5ad03e)

#### Shader `textiles-lib-20-smocked-honeycomb-pleats`

- **Study** [Smocked honeycomb pleats](textiles/lib/20_smocked_honeycomb_pleats.glsl)
- **Feature and reference** Gathered celadon-sage fine linen accordion pleats pinched alternately in staggered brick pairs by antique-gold and garnet silk tie-stitches to create elastic 3D diamond honeycomb cells that release into flowing free pleats along the front hem. [Royal School of Needlework StitchBank — Honeycomb Smocking](https://rsnstitchbank.org/stitch/honeycomb-smocking) · [Smocking (Wikipedia)](https://en.wikipedia.org/wiki/Smocking)
- **Method notes** Monotonic pleat-pinch forward map `X(s, z) = s * px + A(z) * cos(PI * s)` inverted via 4-step safeguarded Newton iteration (`invertPleatPhase`) to build a slope-corrected reinforced pleated cloth SDF whose intrinsic material coordinates `(s, z)` drive a curved plain-weave linen micro-texture with radiating needle-cinch gather puckers, paired with 3D 3-ply twisted antique-gold horizontal silk wraps cinched by a vertical garnet-silk central locking whip-loop at every pinched vertex. Seamless 3.0 s elastic lateral stretch-and-recovery loop; `uOpen` extends the lateral smocking stretch.
- **Local helper or formula** [David Hoskins, hash](THIRD_PARTY_NOTICES.md#david-hoskins--hash-without-sine) · [Krzysztof Narkowicz, ACES Filmic Tone Mapping Curve](THIRD_PARTY_NOTICES.md#krzysztof-narkowicz--aces-filmic-tone-mapping-curve) · [Inigo Quilez, tetrahedral SDF normal (`normalsSDF`)](https://iquilezles.org/articles/normalsSDF/)
- **First commit** [59bc84a](https://github.com/gokayfem/glsl-studies/commit/59bc84ac7bbbd160717104452a10789aef5ad03e)

### Terrain studies 38–67

#### Shader `terrain-lib-38-spruce-fan-impostors`

- **Study** [Spruce fan impostors](terrain/lib/38_spruce_fan_impostors.glsl)
- **Rendering method and controls** [Forest stands and recruitment](terrain/README.md#forest-stands-and-recruitment)
- **Attribution** Hash functions (hash12, hash22, hash32) adapted from David Hoskins, Hash without Sine (MIT, https://www.shadertoy.com/view/4djSRW). ACES fitted tonemapping curve adapted from Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl). Polynomial smooth minimum (smin) adapted from Inigo Quilez (MIT, https://iquilezles.org/articles/smin/). Glacial alluvial fan geomorphology, broad glaciated massif ridges, 3D erratic boulders, clear-to-milky submerged cobble creek shading, explicit whorled spruce intersection, and periodic 8-azimuth impostor slice evaluation with parallax depth blending are original derivations.
- **First commit** [15a2cbd](https://github.com/gokayfem/glsl-studies/commit/15a2cbd984fb84fa55c053c1800aac50e1d7d8f4)

#### Shader `terrain-lib-39-aspen-clone-mosaic`

- **Study** [Aspen clone mosaic](terrain/lib/39_aspen_clone_mosaic.glsl)
- **Rendering method and controls** [Forest stands and recruitment](terrain/README.md#forest-stands-and-recruitment)
- **Attribution** Hash functions (hash12, hash22, hash32) adapted from David Hoskins, Hash without Sine (MIT, https://www.shadertoy.com/view/4djSRW). ACES fitted tonemapping curve adapted from Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl). Two-level domain-warped clonal Voronoi territory solver, parent-centered age-by-radius recruitment model, per-stem crown archetype variation, 3D displaced moraine erratics, chalk-barked aspen fork geometry, and explicit fluttering leaf-lamina shading are original derivations.
- **First commit** [15a2cbd](https://github.com/gokayfem/glsl-studies/commit/15a2cbd984fb84fa55c053c1800aac50e1d7d8f4)

#### Shader `terrain-lib-40-mangrove-prop-root-creek`

- **Study** [Mangrove prop root creek](terrain/lib/40_mangrove_prop_root_creek.glsl)
- **Rendering method and controls** [Forest stands and recruitment](terrain/README.md#forest-stands-and-recruitment)
- **Attribution** Hash functions (hash12, hash22, hash32) adapted from David Hoskins, Hash without Sine (MIT, https://www.shadertoy.com/view/4djSRW). ACES fitted tonemapping curve adapted from Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl). Intertidal creek bathymetry, gradually submerged rippled mud-toe topography, continuous capillary-to-submerged clear-shallows refraction and Beer-Lambert extinction, saline elevation-band recruitment zonation, terrain-grounded branching reddish-mahogany prop-root arch and pneumatophore geometry, tidal waterline staining, and bisection-refined dual-pass mirror reflection traversal are original derivations.
- **First commit** [15a2cbd](https://github.com/gokayfem/glsl-studies/commit/15a2cbd984fb84fa55c053c1800aac50e1d7d8f4)

#### Shader `terrain-lib-41-juniper-octahedral-views`

- **Study** [Juniper octahedral impostors](terrain/lib/41_juniper_octahedral_views.glsl)
- **Rendering method and controls** [Directional and layered impostors](terrain/README.md#directional-and-layered-impostors)
- **Attribution** Hash functions (hash12, hash22, hash13) adapted from David Hoskins, Hash without Sine (MIT): https://www.shadertoy.com/view/4djSRW. ACES filmic tonemapping fit by Stephen Hill, Baking Lab (MIT): https://github.com/TheRealMJP/BakingLab. Hemi-octahedral unit-vector encoding/decoding adapted from Cigolle et al. (2014), A Survey of Efficient Representations for Independent Unit Vectors, JCGT: https://jcgt.org/published/0003/02/01/. Voronoi slab edge formulation adapted from Inigo Quilez, Voronoi Edges (MIT): https://iquilezles.org/articles/voronoilines/. Procedural octahedral view synthesis, dual-chord volumetric matching, depth-coherent view-weighted blending, parallax-aware depth reprojection, karst terrain, and volumetric juniper reference are original derivations inspired by Ryan Brucks's octahedral impostor concept (2018).
- **First commit** [8bc1684](https://github.com/gokayfem/glsl-studies/commit/8bc16849955d25651bfa6e2049a232dafb43271c)

#### Shader `terrain-lib-42-snag-cross-card-burn`

- **Study** [Snag cross card burn](terrain/lib/42_snag_cross_card_burn.glsl)
- **Rendering method and controls** [Directional and layered impostors](terrain/README.md#directional-and-layered-impostors)
- **Attribution** Hash functions (hash12, hash22, hash13) adapted from David Hoskins, Hash without Sine (MIT): https://www.shadertoy.com/view/4djSRW. ACES filmic tonemapping fit by Stephen Hill, Baking Lab (MIT): https://github.com/TheRealMJP/BakingLab. Analytical world-anchored 3-plane cross-card sorting, grazing-angle handoff, 3D-consistent multi-archetype charred snag silhouette synthesis, near 3D charred stems/logs, and post-fire ash terrace landform are original derivations.
- **First commit** [8bc1684](https://github.com/gokayfem/glsl-studies/commit/8bc16849955d25651bfa6e2049a232dafb43271c)

#### Shader `terrain-lib-43-willow-layered-depth`

- **Study** [Willow layered depth](terrain/lib/43_willow_layered_depth.glsl)
- **Rendering method and controls** [Directional and layered impostors](terrain/README.md#directional-and-layered-impostors)
- **Attribution** Hash functions (hash12, hash22, hash13) adapted from David Hoskins, Hash without Sine (MIT): https://www.shadertoy.com/view/4djSRW. ACES filmic tonemapping fit by Stephen Hill, Baking Lab (MIT): https://github.com/TheRealMJP/BakingLab. Procedural multi-layer depth-slice crown compositing, trunk-slice depth interleaving, crisp non-periodic domain-warped weeping willow plume synthesis, and scalloped oxbow point-bar substrate are original derivations inspired by layered impostor / layered depth image concepts (Schaufler 1998; Shade et al. 1998).
- **First commit** [8bc1684](https://github.com/gokayfem/glsl-studies/commit/8bc16849955d25651bfa6e2049a232dafb43271c)

#### Shader `terrain-lib-44-sagebrush-blue-noise-steppe`

- **Study** [Sagebrush blue noise steppe](terrain/lib/44_sagebrush_blue_noise_steppe.glsl)
- **Rendering method and controls** [Habitat and spacing](terrain/README.md#habitat-and-spacing)
- **Attribution** Hash without Sine adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted RRT+ODT transform adapted from Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); polynomial smooth minimum and exact-edge 2D Voronoi distance adapted from Inigo Quilez (MIT, https://iquilezles.org/articles/smin/ and https://iquilezles.org/articles/voronoilines/). World-space 3x3 neighborhood priority rejection, rain-shadow basin-and-bluff geomorphology, ecological soil-collar shading, 3D isotropic Artemisia foliage breakup, and arching bunchgrass tussocks are original derivations.
- **First commit** [7281c6e](https://github.com/gokayfem/glsl-studies/commit/7281c6e2c224c224e913253b92f91b5fac62658e)

#### Shader `terrain-lib-45-beech-gap-recruitment`

- **Study** [Beech gap recruitment](terrain/lib/45_beech_gap_recruitment.glsl)
- **Rendering method and controls** [Habitat and spacing](terrain/README.md#habitat-and-spacing)
- **Attribution** Hash without Sine adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted RRT+ODT transform adapted from Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); polynomial smooth minimum and tapered capsule SDF adapted from Inigo Quilez (MIT, https://iquilezles.org/articles/distfunctions/). Concave cove geomorphology, explicit veteran crown openness field, flared/staggered beech architecture, 3D isotropic foliage sprays, gap-driven sapling age/density recruitment, and windthrow root-plate/nurse-log/polypore SDFs are original derivations.
- **First commit** [7281c6e](https://github.com/gokayfem/glsl-studies/commit/7281c6e2c224c224e913253b92f91b5fac62658e)

#### Shader `terrain-lib-46-alpine-cushion-exposure`

- **Study** [Alpine cushion exposure](terrain/lib/46_alpine_cushion_exposure.glsl)
- **Rendering method and controls** [Habitat and spacing](terrain/README.md#habitat-and-spacing)
- **Attribution** Hash without Sine adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted RRT+ODT transform adapted from Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); polynomial smooth minimum and exact-edge 2D Voronoi distance adapted from Inigo Quilez (MIT, https://iquilezles.org/articles/smin/ and https://iquilezles.org/articles/voronoilines/). Periglacial fellfield geomorphology, topographic and boulder-wake lee shelter model, snow-persistence niche filter, angular blockfield SDFs with crusty map lichen, and ellipsoid cushion hummocks with clonal flowering rings and windward scour are original derivations.
- **First commit** [7281c6e](https://github.com/gokayfem/glsl-studies/commit/7281c6e2c224c224e913253b92f91b5fac62658e)

#### Shader `terrain-lib-47-marram-dune-succession`

- **Study** [Marram dune succession](terrain/lib/47_marram_dune_succession.glsl)
- **Rendering method and controls** [Ground cover and succession](terrain/README.md#ground-cover-and-succession)
- **Attribution** Hash without Sine (hash12/hash22/hash32) adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW). ACES fitted filmic transform by Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab). 2D DDA spatial-cell traversal follows John Amanatides & Andrew Woo, A Fast Voxel Traversal Algorithm for Ray Tracing (Eurographics 1987). Oblique multi-tuft coastal dune succession, streamlined leeward nebkha sand-capture and windward scour coupling, asymmetrical dual-tier marram blade archetypes, Nyquist quartz sand grain separation, and coverage-preserving splayed-fountain proxy are original procedural derivations.
- **First commit** [d73de4c](https://github.com/gokayfem/glsl-studies/commit/d73de4cd5b0f1e82e1ee697ab38f0dc709b94315)

#### Shader `terrain-lib-48-heather-burn-age-mosaic`

- **Study** [Heather burn age mosaic](terrain/lib/48_heather_burn_age_mosaic.glsl)
- **Rendering method and controls** [Ground cover and succession](terrain/README.md#ground-cover-and-succession)
- **Attribution** Hash without Sine (hash12/hash22/hash32) adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW). Exact 2nd-closest Voronoi border distance follows Inigo Quilez, Voronoi Edges (MIT, https://iquilezles.org/articles/voronoilines/). ACES fitted filmic transform by Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab). 2D DDA grid traversal follows Amanatides & Woo (Eurographics 1987). Non-axis-aligned domain-warped 9-cell soft-Voronoi muirburn mosaic with bush-scale fire-creep tongues, Millstone Grit crag terracing, and four-stage Calluna crown/senescent-gap relief are original procedural derivations.
- **First commit** [d73de4c](https://github.com/gokayfem/glsl-studies/commit/d73de4cd5b0f1e82e1ee697ab38f0dc709b94315)

#### Shader `terrain-lib-49-saltbush-gilgai`

- **Study** [Saltbush gilgai](terrain/lib/49_saltbush_gilgai.glsl)
- **Rendering method and controls** [Ground cover and succession](terrain/README.md#ground-cover-and-succession)
- **Attribution** Hash without Sine (hash12/hash22/hash32) adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW). Exact 2nd-closest Voronoi border distance for gilgai basins and hierarchical Vertosol desiccation cracks follows Inigo Quilez, Voronoi Edges (MIT, https://iquilezles.org/articles/voronoilines/). ACES fitted filmic transform by Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab). 2D DDA grid traversal follows Amanatides & Woo (Eurographics 1987). Gilgai microrelief banding, oblique spatial-cell seasonal chenopod diversity, flared root-collar and litter-apron shelf grounding, multi-pad foliage intersection, and band-vs-instance diagnostics are original procedural derivations.
- **First commit** [d73de4c](https://github.com/gokayfem/glsl-studies/commit/d73de4cd5b0f1e82e1ee697ab38f0dc709b94315)

#### Shader `terrain-lib-50-krummholz-flag-treeline`

- **Study** [Krummholz flag treeline](terrain/lib/50_krummholz_flag_treeline.glsl)
- **Rendering method and controls** [Mountain vegetation](terrain/README.md#mountain-vegetation)
- **Attribution** Hash without Sine (`hash`, `hash2`) adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted filmic tonemap (`aces`) by Stephen Hill from Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl). Topographic wind-exposure metric, broad connected massif and tabular alpine granite geomorphology, continuous spruce-to-flag-to-prostrate krummholz morphology, DDA volumetric bough-spray proxy traversal, elevation-attenuated atmospheric scattering, and cyclic spindrift wisps are original derivations for this study.
- **First commit** [ccc78d8](https://github.com/gokayfem/glsl-studies/commit/ccc78d8ba5364318b8575cd23a14d00b8545c3a9)

#### Shader `terrain-lib-51-cloud-inversion-fir-islands`

- **Study** [Cloud inversion fir islands](terrain/lib/51_cloud_inversion_fir_islands.glsl)
- **Rendering method and controls** [Mountain vegetation](terrain/README.md#mountain-vegetation)
- **Attribution** Hash without Sine (`hash`, `hash2`, `hash3`) adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted filmic tonemap (`aces`) by Stephen Hill from Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl). Height-bounded inversion slab integration to terrain/canopy depth, soft-penumbra island shadowing on 3-octave stratocumulus billows, connected montane cordillera and drainage geomorphology, DDA fir proxy traversal with independent fractional crown-coverage accumulation, and orthogonal density/coverage diagnostics are original derivations for this study.
- **First commit** [ccc78d8](https://github.com/gokayfem/glsl-studies/commit/ccc78d8ba5364318b8575cd23a14d00b8545c3a9)

#### Shader `terrain-lib-52-avalanche-chute-succession`

- **Study** [Avalanche chute succession](terrain/lib/52_avalanche_chute_succession.glsl)
- **Rendering method and controls** [Mountain vegetation](terrain/README.md#mountain-vegetation)
- **Attribution** Hash without Sine (`hash`, `hash2`) adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted filmic tonemap (`aces`) by Stephen Hill from Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl). Broad connected cirque massif, avalanche chute, and hummocky depositional lobe geomorphology, corridor disturbance-age chronosequence model, plane-cut gneiss boulder proxy, J-curved bent-survivor geometry, elevation-attenuated atmospheric scattering, and multi-guild DDA succession traversal are original derivations for this study.
- **First commit** [ccc78d8](https://github.com/gokayfem/glsl-studies/commit/ccc78d8ba5364318b8575cd23a14d00b8545c3a9)

#### Shader `terrain-lib-53-basalt-column-amphitheater`

- **Study** [Basalt column amphitheater](terrain/lib/53_basalt_column_amphitheater.glsl)
- **Rendering method and controls** [Rock structure](terrain/README.md#rock-structure)
- **Attribution** Hash without Sine adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); exact Voronoi border distance, polynomial smin, and tetrahedral SDF normals adapted from Inigo Quilez (MIT, https://iquilezles.org/); ACES fitted RRT/ODT transform by Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab); extruded polygonal basalt amphitheater SDF, exact neighbor-prism evaluator, incised cross-joint fracture seams, angular talus clasts, and diagnostics are original derivations.
- **First commit** [6c732af](https://github.com/gokayfem/glsl-studies/commit/6c732af12bbc486c8eed7cdd456f43202ebb10ef)

#### Shader `terrain-lib-54-sandstone-fin-windows`

- **Study** [Sandstone fin windows](terrain/lib/54_sandstone_fin_windows.glsl)
- **Rendering method and controls** [Rock structure](terrain/README.md#rock-structure)
- **Attribution** Hash without Sine adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); polynomial smin/smax and tetrahedral SDF normals adapted from Inigo Quilez (MIT, https://iquilezles.org/); ACES fitted RRT/ODT transform by Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab); parallel sandstone fin maze SDF, inclined resistant bedding relief, through-going arch window CSG with open daylight valley vista, inward SDF wall-thickness probe, and dual-sided diagnostics are original derivations.
- **First commit** [6c732af](https://github.com/gokayfem/glsl-studies/commit/6c732af12bbc486c8eed7cdd456f43202ebb10ef)

#### Shader `terrain-lib-55-limestone-pavement-grikes`

- **Study** [Limestone pavement grikes](terrain/lib/55_limestone_pavement_grikes.glsl)
- **Rendering method and controls** [Rock structure](terrain/README.md#rock-structure)
- **Attribution** Hash without Sine adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); polynomial smin/smax and tetrahedral SDF normals adapted from Inigo Quilez (MIT, https://iquilezles.org/); ACES fitted RRT/ODT transform by Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab); organic diagonal conjugate joint network with en-echelon bridges, 3D stratified grike slot SDF, shoulder-concentrated rillenkarren & kamenitza relief, massive non-striped Malham-style scar cliff, and joint-connectivity diagnostics are original derivations.
- **First commit** [6c732af](https://github.com/gokayfem/glsl-studies/commit/6c732af12bbc486c8eed7cdd456f43202ebb10ef)

#### Shader `terrain-lib-56-incised-meander-neck`

- **Study** [Incised meander neck](terrain/lib/56_incised_meander_neck.glsl)
- **Rendering method and controls** [Fluvial landforms](terrain/README.md#fluvial-landforms)
- **Attribution** Hash without Sine adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted transform adapted from Stephen Hill / Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); polynomial smooth minimum, Voronoi cobble/flagstone cells, and tetrahedral SDF gradient adapted from Inigo Quilez (MIT, https://www.shadertoy.com/view/Xds3zN and https://www.shadertoy.com/view/ldl3W8); analytic gooseneck meander centerline, unified-plateau neck saddle and shoaling cobble toe shelves, Beer-Lambert submerged bed transmission, 3D outer undercut alcove, curvilinear dual-phase flow advection, and rooted canyon vegetation are original derivations.
- **First commit** [ac401a1](https://github.com/gokayfem/glsl-studies/commit/ac401a16697c591aced4f39b08be29fac1703a85)

#### Shader `terrain-lib-57-alluvial-fan-avulsion`

- **Study** [Alluvial fan avulsion](terrain/lib/57_alluvial_fan_avulsion.glsl)
- **Rendering method and controls** [Fluvial landforms](terrain/README.md#fluvial-landforms)
- **Attribution** Hash without Sine adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted transform adapted from Stephen Hill / Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); Voronoi clast cells adapted from Inigo Quilez (MIT, https://www.shadertoy.com/view/ldl3W8); radial piedmont fan cone, connected broad-shouldered fault-block massif ridging, C1-continuous avulsion distributary hierarchy, partially submerged braided wash transitions, scalloped inset terrace chronosequence, downstream clast sorting, and desert scrub placement with exact-density ground-contact AO are original derivations.
- **First commit** [ac401a1](https://github.com/gokayfem/glsl-studies/commit/ac401a16697c591aced4f39b08be29fac1703a85)

#### Shader `terrain-lib-58-waterfall-plunge-amphitheater`

- **Study** [Waterfall plunge amphitheater](terrain/lib/58_waterfall_plunge_amphitheater.glsl)
- **Rendering method and controls** [Fluvial landforms](terrain/README.md#fluvial-landforms)
- **Attribution** Hash without Sine adapted from David Hoskins (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted transform adapted from Stephen Hill / Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); polynomial smooth minimum/maximum, Voronoi polygonal column cells, and tetrahedral SDF gradient adapted from Inigo Quilez (MIT, https://www.shadertoy.com/view/Xds3zN and https://www.shadertoy.com/view/ldl3W8); Lipschitz-continuous polygonal basalt/shale plunge amphitheater SDF, refracted underwater terrain-SDF cobble transmission and partial submergence, braided ballistic waterfall curtain, terrain-bounded toroidal recirculation spray plume, and rooted alpine conifer placement are original derivations.
- **First commit** [ac401a1](https://github.com/gokayfem/glsl-studies/commit/ac401a16697c591aced4f39b08be29fac1703a85)

#### Shader `terrain-lib-59-drumlin-esker-crosscut`

- **Study** [Drumlin esker crosscut](terrain/lib/59_drumlin_esker_crosscut.glsl)
- **Rendering method and controls** [Glacial and periglacial landforms](terrain/README.md#glacial-and-periglacial-landforms)
- **Attribution** Hash helpers (hash12, hash22) adapted from David Hoskins, Hash without Sine (MIT, https://www.shadertoy.com/view/4djSRW); fitted ACES transform (aces) by Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); polynomial smooth minimum (smin) adapted from Inigo Quilez (MIT, https://iquilezles.org/articles/smin/). Drumlin-esker crosscut geomorphology, Gauss-Newton curve projection, asymmetric laterally tapering esker spine and gravel aprons, shallow littoral kettle rims, braided spill fans, and DDA-traversed rooted boreal stands with contact occlusion are original derivations.
- **First commit** [c6bc338](https://github.com/gokayfem/glsl-studies/commit/c6bc3383f18078422705cba2ac56fc91e4876c89)

#### Shader `terrain-lib-60-rock-glacier-pressure-ridges`

- **Study** [Rock glacier pressure ridges](terrain/lib/60_rock_glacier_pressure_ridges.glsl)
- **Rendering method and controls** [Glacial and periglacial landforms](terrain/README.md#glacial-and-periglacial-landforms)
- **Attribution** Hash helpers (hash12, hash22, hash32) adapted from David Hoskins, Hash without Sine (MIT, https://www.shadertoy.com/view/4djSRW); fitted ACES transform (aces) by Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); polynomial smooth minimum (smin) adapted from Inigo Quilez (MIT, https://iquilezles.org/articles/smin/). Curvilinear rock-glacier flow coordinates, parabolic compression ridges, lateral shear margins, size-sorted clast field, and DDA-traversed analytical 12-plane beveled convex rock polyhedra are original derivations.
- **First commit** [c6bc338](https://github.com/gokayfem/glsl-studies/commit/c6bc3383f18078422705cba2ac56fc91e4876c89)

#### Shader `terrain-lib-61-thermokarst-retrogressive-slump`

- **Study** [Thermokarst retrogressive slump](terrain/lib/61_thermokarst_retrogressive_slump.glsl)
- **Rendering method and controls** [Glacial and periglacial landforms](terrain/README.md#glacial-and-periglacial-landforms)
- **Attribution** Hash helpers (hash12, hash22) adapted from David Hoskins, Hash without Sine (MIT, https://www.shadertoy.com/view/4djSRW); fitted ACES transform (aces) by Stephen Hill, Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); polynomial smooth minimum (smin) adapted from Inigo Quilez (MIT, https://iquilezles.org/articles/smin/). Horseshoe retrogressive thaw slump geometry, polygon-aligned exposed ice wedges, jagged stepped rotational thaw blocks, irregular shallow deposited subaqueous mud apron with depth-based substrate mixing, swirling domain-warped lake sediment plume, and DDA-traversed rooted Arctic dwarf shrubs are original derivations.
- **First commit** [c6bc338](https://github.com/gokayfem/glsl-studies/commit/c6bc3383f18078422705cba2ac56fc91e4876c89)

#### Shader `terrain-lib-62-raised-beach-staircase`

- **Study** [Raised beach staircase](terrain/lib/62_raised_beach_staircase.glsl)
- **Rendering method and controls** [Coastal deposition and inundation](terrain/README.md#coastal-deposition-and-inundation)
- **Attribution** Hash without Sine (hash, hash2) adapted from David Hoskins (https://www.shadertoy.com/view/4djSRW, MIT); ACES fitted filmic tonemap adapted from Stephen Hill, Baking Lab (https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl, MIT); polynomial smooth minimum (smin/smax) adapted from Inigo Quilez (https://iquilezles.org/articles/smin/, MIT); isostatic raised-beach staircase, chronosequence step separation, smooth-ridge fjord massifs, shallow wet-substrate transmission, and scale-dependent surge surf are original derivations.
- **First commit** [4633b0c](https://github.com/gokayfem/glsl-studies/commit/4633b0c054cdcd30576d33d93033b677ceec82aa)

#### Shader `terrain-lib-63-ria-drowned-valleys`

- **Study** [Ria drowned valleys](terrain/lib/63_ria_drowned_valleys.glsl)
- **Rendering method and controls** [Coastal deposition and inundation](terrain/README.md#coastal-deposition-and-inundation)
- **Attribution** Hash without Sine (hash, hash2) adapted from David Hoskins (https://www.shadertoy.com/view/4djSRW, MIT); ACES fitted filmic tonemap adapted from Stephen Hill, Baking Lab (https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl, MIT); polynomial smooth minimum (smin/smax) adapted from Inigo Quilez (https://iquilezles.org/articles/smin/, MIT); hierarchical connected dendritic ria carving, broad interlocking-spur hills, zero-preserving smax0 world-space canopy heightfield, seamless estuarine shallow transmission, and dry-network flooding diagnostic are original derivations.
- **First commit** [4633b0c](https://github.com/gokayfem/glsl-studies/commit/4633b0c054cdcd30576d33d93033b677ceec82aa)

#### Shader `terrain-lib-64-tombolo-wave-shadow`

- **Study** [Tombolo wave shadow](terrain/lib/64_tombolo_wave_shadow.glsl)
- **Rendering method and controls** [Coastal deposition and inundation](terrain/README.md#coastal-deposition-and-inundation)
- **Attribution** Hash without Sine (hash) adapted from David Hoskins (https://www.shadertoy.com/view/4djSRW, MIT); ACES fitted filmic tonemap adapted from Stephen Hill, Baking Lab (https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl, MIT); polynomial smooth minimum (smin/smax) adapted from Inigo Quilez (https://iquilezles.org/articles/smin/, MIT); opposing wave-shadow diffraction energy model, linear-theory shoaling compression approximation, broad-shouldered coastal headland/reef-toe geometry, seamless shallow transmission, and bathymetric bar-exposure diagnostics are original derivations.
- **First commit** [4633b0c](https://github.com/gokayfem/glsl-studies/commit/4633b0c054cdcd30576d33d93033b677ceec82aa)

#### Shader `terrain-lib-65-star-dune-slipfaces`

- **Study** [Star dune slipfaces](terrain/lib/65_star_dune_slipfaces.glsl)
- **Rendering method and controls** [Desert landforms](terrain/README.md#desert-landforms)
- **Attribution** Original procedural star-dune geometry, wind-regime ripple blending, and saltation plume derivation; hash functions adapted from David Hoskins, Hash without Sine (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted transform by Stephen Hill in Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); polynomial smooth maximum adapted from Inigo Quilez (MIT, https://github.com/microsoft/DirectX-Graphics-Samples/blob/35f6060f2e1884c9807a965a265fa5c6b0326995/Samples/Desktop/D3D12Raytracing/src/D3D12RaytracingProceduralGeometry/SignedDistancePrimitives.hlsli).
- **First commit** [af4a01d](https://github.com/gokayfem/glsl-studies/commit/af4a01d197efd3db6e36e2f984f8c0e045a16918)

#### Shader `terrain-lib-66-inselberg-pediment`

- **Study** [Inselberg pediment](terrain/lib/66_inselberg_pediment.glsl)
- **Rendering method and controls** [Desert landforms](terrain/README.md#desert-landforms)
- **Attribution** Original procedural granite bornhardt, outward-flared bedrock ramps, exfoliation slabs, jointed corestone tors with whaleback plinths, talus outwash apron, concave sheetwash pediment, and DDA scrub derivation; hash functions adapted from David Hoskins, Hash without Sine (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted transform by Stephen Hill in Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); ellipsoid and round-box SDFs, polynomial smooth minimum, exact-border Voronoi distance, and tetrahedral SDF normals adapted from Inigo Quilez (MIT, https://www.shadertoy.com/view/Xds3zN, https://www.shadertoy.com/view/ldl3W8).
- **First commit** [af4a01d](https://github.com/gokayfem/glsl-studies/commit/af4a01d197efd3db6e36e2f984f8c0e045a16918)

#### Shader `terrain-lib-67-desert-pavement-wadi`

- **Study** [Desert pavement wadi](terrain/lib/67_desert_pavement_wadi.glsl)
- **Rendering method and controls** [Desert landforms](terrain/README.md#desert-landforms)
- **Attribution** Original procedural desert pavement, incised wadi, dual-tier near-clast vs far-aggregate relief proxy, and DDA wash-scrub derivation; hash functions adapted from David Hoskins, Hash without Sine (MIT, https://www.shadertoy.com/view/4djSRW); ACES fitted transform by Stephen Hill in Baking Lab (MIT, https://github.com/TheRealMJP/BakingLab/blob/master/BakingLab/ACES.hlsl); exact Voronoi border search adapted from Inigo Quilez (MIT, https://www.shadertoy.com/view/ldl3W8).
- **First commit** [af4a01d](https://github.com/gokayfem/glsl-studies/commit/af4a01d197efd3db6e36e2f984f8c0e045a16918)

## Further reading

These publications provide additional context for the named studies.

| Study | Subject reference |
| --- | --- |
| Involute gear pair | Brian Dengel, KHK USA. Tooth contact along the line of action and the relationship between pitch and pressure angle. [Gear Mesh and Tooth Modifications](https://khkgears.us/media/bn2liunc/gear-solutions_khk_gear-mesh-and-tooth-modifications.pdf) |
| Flemish brick bond | Brick Industry Association. Figure 1 shows how headers and stretchers alternate within a course. [Technical Notes 30, Bonds and Patterns in Brickwork](https://www.gobrick.com/media/file/30-bonds-and-patterns-in-brickwork.pdf) |
| Stockinette knit loops | Craft Yarn Council. Figure 19 shows the columns of V-shaped loops on the knit face. Diagram courtesy of Leisure Arts. [Stockinette Stitch](https://www.craftyarncouncil.com/files/DiscoverPDFs/017_KStSt.pdf) |
| Pitting corrosion and fretting marks | Association for Materials Protection and Performance. Its illustrated guide compares localized cavities with wear at contacting surfaces. [Forms of Corrosion](https://www.ampp.org/technical-research/what-is-corrosion/forms-of-corrosion) |
| Lichen growth | The U.S. National Park Service illustrates crustose, foliose and fruticose growth forms. [Lichens at Katahdin Woods and Waters](https://www.nps.gov/kaww/lichens.htm) |
| Kelvin ship wake | Marc Rabaud and Frédéric Moisy compare observed wake angles with the classical Kelvin wedge. [Ship Wakes: Kelvin or Mach Angle?](https://journals.aps.org/prl/abstract/10.1103/PhysRevLett.110.214503) |
| Windward rime and clear glaze | The World Meteorological Organization distinguishes rime, clear ice and glaze by the properties of the deposit. [International Cloud Atlas, Icing](https://cloudatlas.wmo.int/en/icing.html) |
| Pine cone opening | Étienne Reyssat and L. Mahadevan measure how a cone scale bends as it dries and wets. [Hygromorphs](https://pmc.ncbi.nlm.nih.gov/articles/PMC2838359/) |
| Compound-eye facets | Microscopy shows the packing of individual corneal lenses across the fruit fly eye. [Analysis of the corneal surface of Drosophila](https://pmc.ncbi.nlm.nih.gov/articles/PMC3141020/) |

## Studies 895–1000

These original animations use procedural geometry and shading. The subject and technique references below informed the studies. No external media are bundled in the shaders. See [third-party notices](THIRD_PARTY_NOTICES.md) for shared functions.

### Microscopic Life

- [895 · Amoeba reaching around a grain](microscopic/lib/01_amoeba_reaching_around_a_grain.glsl) — Extend two lobes around a drifting speck and close the gap behind it. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [896 · Cilia in traveling waves](microscopic/lib/02_cilia_in_traveling_waves.glsl) — Send a beat down a row of fine hairs while the return stroke folds close to the surface. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [897 · Gliding diatoms](microscopic/lib/03_gliding_diatoms.glsl) — Slide patterned glass shells past each other, shifting focus between depths. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [898 · Rotifer feeding wheel](microscopic/lib/04_rotifer_feeding_wheel.glsl) — Let suspended specks reveal the current around a rotating crown. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3. See [NIES morphology descriptions](https://www.nies.go.jp/chiiki1/protoz/morpho/rotifera/r-philod.htm), [Quekett Microscopical Club guide](https://www.quekett.org/starting/microscopic-life/bdelloid-rotifers).

- [899 · Red cells through a narrow bend](microscopic/lib/05_red_cells_through_a_narrow_bend.glsl) — Fold a flexible disc through a constriction and let it recover downstream. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [900 · One cell becomes two](microscopic/lib/06_one_cell_becomes_two.glsl) — Stretch a bright membrane, pinch it at the waist and separate the two bodies. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [901 · Pond water under the lens](microscopic/lib/07_pond_water_under_the_lens.glsl) — Refocus through three layers of drifting organisms and suspended grit. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [902 · Vorticella spring contraction](microscopic/lib/08_vorticella_spring_contraction.glsl) — Collapse a long stalk into a coil, then ease it back to full length. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [903 · A rolling Volvox sphere](microscopic/lib/09_a_rolling_volvox_sphere.glsl) — Reveal smaller green spheres turning inside a translucent outer colony. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [904 · Cytoplasmic streaming](microscopic/lib/10_cytoplasmic_streaming.glsl) — Follow bright granules circulating around the inside of a plant cell. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [905 · Tardigrade crossing moss](microscopic/lib/11_tardigrade_crossing_moss.glsl) — Coordinate eight short legs as they grip and release a curved strand. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields. See [Nirody et al. on walking in Hypsibius exemplaris](https://pmc.ncbi.nlm.nih.gov/articles/PMC8536314/), [leg musculature in H. exemplaris](https://pmc.ncbi.nlm.nih.gov/articles/PMC6837179/), [Hypsibius claw asymmetry](https://www.tandfonline.com/doi/pdf/10.1080/03014223.1978.10428316#page=26).

### Collective Intelligence

- [906 · Fireflies finding a rhythm](collective/lib/01_fireflies_finding_a_rhythm.glsl) — Start with scattered flashes and let nearby groups synchronize. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields. See [field observations](https://pmc.ncbi.nlm.nih.gov/articles/PMC8262802/), [swarm data](https://datadryad.org/dataset/doi%3A10.5061/dryad.2547d7wvn), [lantern anatomy](https://pmc.ncbi.nlm.nih.gov/articles/PMC3973271/), [Firefly Atlas key](https://www.fireflyatlas.org/wp-content/uploads/2024/05/Guide-to-Fireflies-of-the-Southwest_V1_2024.pdf).

- [907 · Ant trail around a barrier](collective/lib/02_ant_trail_around_a_barrier.glsl) — Drop an obstacle on an established trail and watch a second route emerge. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit. See [Formica rufa species description](https://antwiki.org/wiki/Formica_rufa), [Stepping patterns in ants](https://pubmed.ncbi.nlm.nih.gov/9317406/), [wood ant locomotion](https://pubmed.ncbi.nlm.nih.gov/19617436/).

- [908 · Fish school splitting around a rock](collective/lib/03_fish_school_splitting_around_a_rock.glsl) — Divide a school at the obstacle and let both halves find each other again. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3. See [Northern Ireland Environment Agency dace guide](https://invasivespeciesni.co.uk/wp-content/uploads/2024/10/NIEA-ID-Guide-Leuciscus-leuciscus-Dace-V3-Oct24.pdf), [Canal & River Trust account](https://canalrivertrust.org.uk/things-to-do/fishing/caring-for-our-fish/freshwater-fish-species/dace).

- [909 · A wave through a stadium](collective/lib/04_a_wave_through_a_stadium.glsl) — Trigger a short burst of activity that can travel through resting rows only once per pass. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [910 · Bees choosing a landing spot](collective/lib/05_bees_choosing_a_landing_spot.glsl) — Make each arrival occupy a place on a flower and redirect the next visitor. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields. See [COLOSS worker anatomy](https://www.apiservices.biz/documents/articles-en/standard_methods_for_apis_mellifera_anatomy_and_dissection.pdf), [North Dakota worker bee plate](https://www.ndda.nd.gov/sites/www/files/documents/files/AnatomyofaWorkerHoneyBee.pdf), [Evangelista and colleagues](https://pubmed.ncbi.nlm.nih.gov/20038660/).

- [911 · Reindeer crossing a bottleneck](collective/lib/06_reindeer_crossing_a_bottleneck.glsl) — Compress a herd at a narrow ford and fan it out on the far bank. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields. See [Yukon species profile](https://yukon.ca/en/barren-ground-caribou), [Alaska Department of Fish and Game](https://www.awc.adfg.alaska.gov/index.cfm?adfg=caribouidentification.main), [Reindeer forelimb kinematics](https://pmc.ncbi.nlm.nih.gov/articles/PMC7666566/).

- [912 · Midge swarm above a marker](collective/lib/07_midge_swarm_above_a_marker.glsl) — Keep a loose cloud centered on a landmark while individual paths wander. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields. See [Virginia Tech description](https://www.vt.edu/content/pubs_ext_vt_edu/en/ENTO/ENTO-438/ENTO-438.html), [Western Australia identification sheet](https://www.healthywa.health.wa.gov.au/~/media/Files/Corporate/general-documents/Mosquitoes/PDF/Mosquitoes-vs-Midges-Info-Sheet.pdf), [Marker-centered swarming in Chironomus riparius](https://pmc.ncbi.nlm.nih.gov/articles/PMC7115240/), [observed inward acceleration](https://doi.org/10.1103/PhysRevE.105.034601).

- [913 · Crab colony retreat](collective/lib/08_crab_colony_retreat.glsl) — Move a shadow across a flat and let nearby crabs disappear into burrows in sequence. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3. See [Austruca annulipes](https://www.fiddlercrab.info/photos/photo_u_annulipes01.html), [Dinesh Sharma's observation](https://www.inaturalist.org/observations/251861014), [Full and Herreid on the walking gait](https://polypedal.berkeley.edu/publications/006_Full_FiddlerCrabExercise_JExpBiol_1984.pdf), [homing in fiddlers](https://researchportalplus.anu.edu.au/en/publications/homing-in-fiddler-crabs-uca-lactea-annulipes-and-uca-vomeris-ocyp/), [escape and bracing behavior](https://www.sciencedirect.com/science/article/pii/S0960982222016219).

- [914 · Penguin huddle in wind](collective/lib/09_penguin_huddle_in_wind.glsl) — Let exposed birds shuffle inward as the wind shifts around the group. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields. See [Australian Antarctic Program](https://www.antarctica.gov.au/news/stations/mawson/2026/4-september/), [Antarctic Logistics & Expeditions crèche caption](https://antarctic-logistics.com/emperor-chick-creche/).

- [915 · Slime mold route selection](collective/lib/10_slime_mold_route_selection.glsl) — Move food markers and watch some paths thicken while unused ones fade. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [916 · Starling murmuration](collective/lib/11_starling_murmuration.glsl) — Pass a turning wave through a flock so the silhouette folds and briefly darkens. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3. See [Cornell Lab of Ornithology](https://www.allaboutbirds.org/guide/european_starling/id), [Damping of waves of agitation in starling flocks](https://doi.org/10.1007/s00265-019-2734-4).

### Living Growth

- [917 · Bean seed breaking ground](growth/lib/01_bean_seed_breaking_ground.glsl) — Split the coat, extend the root and lift the folded leaves through soil. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields.

- [918 · Root tips around stones](growth/lib/02_root_tips_around_stones.glsl) — Send growing tips around buried obstacles while preserving earlier branches. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [919 · Shoot bending toward a window](growth/lib/03_shoot_bending_toward_a_window.glsl) — Move the light and curve only the newly grown portion of the stem. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [920 · Leaf vein branching](growth/lib/04_leaf_vein_branching.glsl) — Grow a branching supply network into the widening blade. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [921 · Poppy bud opening](growth/lib/05_poppy_bud_opening.glsl) — Peel wrinkled petals out of a tight casing in staggered layers. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [922 · Tree crown filling a gap](growth/lib/06_tree_crown_filling_a_gap.glsl) — Let neighboring branches compete for open space after a gap appears. Related helpers include Krzysztof Narkowicz’s ACES fit.

- [923 · Grass returning after a cut](growth/lib/07_grass_returning_after_a_cut.glsl) — Reveal uneven regrowth across a strip with different local cutting times. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Jarzynski and Olano’s PCG hash.

- [924 · Strawberry runners taking root](growth/lib/08_strawberry_runners_taking_root.glsl) — Send out arching stems that anchor at contact and start new rosettes. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [925 · Ivy across a brick arch](growth/lib/09_ivy_across_a_brick_arch.glsl) — Grow climbing stems through mortar channels and around projecting corners. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [926 · Mushroom cap lifting leaf litter](growth/lib/10_mushroom_cap_lifting_leaf_litter.glsl) — Push a cluster through overlapping leaves and tilt the leaves at contact. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [927 · Pond lilies claiming open water](growth/lib/11_pond_lilies_claiming_open_water.glsl) — Let new pads grow into gaps and stop at neighboring rims. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

### Animal Motion

- [928 · Inchworm on a twig](locomotion/lib/01_inchworm_on_a_twig.glsl) — Alternate anchored feet as the middle of the body arches and straightens. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3. See [USA National Phenology Network winter moth profile](https://mynpn.usanpn.org/npnapps/species/Operophtera/brumata), [UMass Extension guide](https://www.umass.edu/agriculture-food-environment/landscape/publications-resources/insect-mite-guide/operophtera-brumata).

- [929 · Sidewinder on sand](locomotion/lib/02_sidewinder_on_sand.glsl) — Keep the planted portions still while the raised arcs move forward. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3. See [Tucson Herpetological Society](https://tucsonherpsociety.info/amphibians-reptiles/snakes/sidewinder/), [Reptiles of Arizona](https://reptilesofaz.org/snakes-subpages/h-c-cerastes/), [Georgia Tech CRAB Lab review](https://crablab.gatech.edu/pages/publications/pdf/2020-JEB.pdf).

- [930 · Gecko climbing glass](locomotion/lib/03_gecko_climbing_glass.glsl) — Show toes peeling away in order before each foot swings forward. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields. See [Zoo Zürich](https://zoo.ch/en/conservation/animal-and-plant-encyclopedia/madagascar-giant-day-gecko), [ReptiFiles](https://reptifiles.com/giant-day-gecko), [Dynamic self-cleaning in gecko setae via digital hyperextension](https://pmc.ncbi.nlm.nih.gov/articles/PMC3479896/).

- [931 · Dragonfly hovering](locomotion/lib/04_dragonfly_hovering.glsl) — Change the phase between front and rear wings as the body banks. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3. See [British Dragonfly Society emperor profile](https://british-dragonflies.org.uk/species/emperor-dragonfly/), [Usherwood and Lehmann on hovering flight](https://pubmed.ncbi.nlm.nih.gov/17930724/).

- [932 · Snail on a window](locomotion/lib/05_snail_on_a_window.glsl) — View muscular waves moving across the underside through the glass. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields. See [pedal wave direction and contact](https://pmc.ncbi.nlm.nih.gov/articles/PMC6514465/), [dark bands and air bubbles](https://pubmed.ncbi.nlm.nih.gov/22428315/), [Ian Gowland’s garden snail on glass](https://sciencephotogallery.com/featured/garden-snail-climbing-on-glass-ian-gowland.html), [Natural History Museum of Los Angeles County’s snail jaw study](https://nhmlac.org/stories/microscopic-look-snail-jaws).

- [933 · Spider crossing uneven threads](locomotion/lib/06_spider_crossing_uneven_threads.glsl) — Plant feet at different heights and test the next strand before transferring weight. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit. See [Animal Diversity Web, Araneus diadematus](https://animaldiversity.org/accounts/Araneus_diadematus/), [European Society of Arachnology, European spider of the year 2010](https://european-arachnology.org/esa/?page_id=433).

- [934 · Trout holding in a current](locomotion/lib/07_trout_holding_in_a_current.glsl) — Increase tail amplitude as the current rises and use fin corrections to hold position. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit. See [Michigan DNR trout identification](https://www.michigan.gov/dnr/-/media/Project/Websites/dnr/Documents/Education/Misc/ID-GL-Trout-Salmon.pdf), [Journal of Experimental Biology, 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC10984278/).

- [935 · Hummingbird braking at a flower](locomotion/lib/08_hummingbird_braking_at_a_flower.glsl) — Tilt the wing stroke and fan the tail as the bird comes to a hover. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields. See [Cornell Lab identification guide](https://www.allaboutbirds.org/guide/Broad-billed_Hummingbird/id), [Active wing-pitching mechanism in hummingbird escape maneuvers](https://pubmed.ncbi.nlm.nih.gov/37567187/).

- [936 · Octopus arm reaching for a shell](locomotion/lib/09_octopus_arm_reaching_for_a_shell.glsl) — Curl the tip around a shell while the rest of the arm shortens. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit. See [Octopus Suckers Identification Code](https://www.tandfonline.com/doi/full/10.1080/10236244.2013.856586), [Lessons for Robotics From the Control Architecture of the Octopus](https://pmc.ncbi.nlm.nih.gov/articles/PMC9339708/).

- [937 · Basilisk running on water](locomotion/lib/10_basilisk_running_on_water.glsl) — Alternate rapid foot slaps with extraction from small air cavities. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields. See [Hsieh and Lauder, Running on water](https://www.pnas.org/doi/full/10.1073/pnas.0405736101), [American Reptile Distributors](https://americanreptiles.com/products/green-basilisk-babies-basiliscus-plumifrons), [MS Reptilien](https://www.ms-reptilien.de/en/0.1-female-stirnlappenbasilisk-NZ-24-subadult-adult-Basiliscus-plumifrons-Symbolbild/elbp24s-f).

- [938 · A heron taking one step](locomotion/lib/11_a_heron_taking_one_step.glsl) — Lift a folded leg, spread the toes and settle the body weight over the new foot. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields. See [Great blue heron in the Everglades](https://commons.wikimedia.org/wiki/File:Great_blue_heron_in_the_Everglades.jpg), [coastal wader](https://www.underwaterkwaj.com/land/bird-ca/Ardea-herodias-Great-blue-heron-240503-08.jpg), [walking heron](https://images.squarespace-cdn.com/content/6358623d973f972dd03f8a96/8d991014-b74e-42bf-b7c7-4753aaf41834/IMG_2045.jpg?content-type=image%2Fjpeg&format=1500w), [Urban Hawks](https://www.urbanhawks.com/wp-content/uploads/2020/12/img_5fd82a5d1cbb0.jpg), [Ron Dudley](https://www.featheredphotography.com/blog/wp-content/uploads/2014/01/great-blule-heron-7592-ron-dudley.jpg), [Allan Hack via BirdNote](https://www.birdnote.org/sites/default/files/Great-Blue-Heron-walking-800-Allan-Hack-CC.jpg).

### Fluid Dynamics

- [939 · Ink stirred with a stylus](fluids/lib/01_ink_stirred_with_a_stylus.glsl) — Drag through a dye cloud and watch the wake keep turning after release. Related helpers include Krzysztof Narkowicz’s ACES fit.

- [940 · Vortices behind a cylinder](fluids/lib/02_vortices_behind_a_cylinder.glsl) — Grow an alternating wake downstream of an obstacle. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [941 · Two vortices merging](fluids/lib/03_two_vortices_merging.glsl) — Move two spinning cores together until they form one larger spiral. Related helpers include Krzysztof Narkowicz’s ACES fit.

- [942 · Dense dye falling through water](fluids/lib/04_dense_dye_falling_through_water.glsl) — Follow a heavy plume as the head rolls back into lobes. Related helpers include Krzysztof Narkowicz’s ACES fit.

- [943 · Shear waves between colored layers](fluids/lib/05_shear_waves_between_colored_layers.glsl) — Slide two layers past each other until the boundary curls over. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [944 · Warm plumes in a shallow tank](fluids/lib/06_warm_plumes_in_a_shallow_tank.glsl) — Move a heat source along the bottom and let rising fingers reorganize. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [945 · Viscous fingers in a narrow gap](fluids/lib/07_viscous_fingers_in_a_narrow_gap.glsl) — Inject one color into another and split the advancing front into fingers. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields.

- [946 · Pouring honey onto a plate](fluids/lib/08_pouring_honey_onto_a_plate.glsl) — Buckle a falling thread into a pile of coils that retain earlier loops. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [947 · Two wave sources in a basin](fluids/lib/09_two_wave_sources_in_a_basin.glsl) — Tap the water twice and follow overlapping ripples through wall reflections. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [948 · Flooding a miniature valley](fluids/lib/10_flooding_a_miniature_valley.glsl) — Raise the inlet level until separate pools connect over low saddles. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [949 · Breaking a tiny dam](fluids/lib/11_breaking_a_tiny_dam.glsl) — Release a wall of water that races across a dry floor and wraps around columns. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

### Everyday Phenomena

- [950 · Tea leaves settling in a cup](everyday/lib/01_tea_leaves_settling_in_a_cup.glsl) — Stop stirring and track specks gathering near the bottom center. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [951 · Toothpaste folding onto a brush](everyday/lib/02_toothpaste_folding_onto_a_brush.glsl) — Lay a striped ribbon over bristles and lift the nozzle to form a point. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [952 · A towel being wrung out](everyday/lib/03_a_towel_being_wrung_out.glsl) — Twist both ends, tighten the folds and squeeze out hanging drops. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [953 · Tape peeling from a roll](everyday/lib/04_tape_peeling_from_a_roll.glsl) — Move the release point while the free strip bends toward the hand. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [954 · A page turning in sunlight](everyday/lib/05_a_page_turning_in_sunlight.glsl) — Let the page curl across the book and cast a traveling shadow. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [955 · A zipper catching on cloth](everyday/lib/06_a_zipper_catching_on_cloth.glsl) — Catch one fold in the slider and release it with a short recoil. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [956 · Sugar cube dissolving in tea](everyday/lib/07_sugar_cube_dissolving_in_tea.glsl) — Soften corners and release grains into a descending cloudy trail. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields.

- [957 · A suction cup letting go](everyday/lib/08_a_suction_cup_letting_go.glsl) — Lift one side of the rim and let an air front run underneath it. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields.

- [958 · Soap bubble leaving a wand](everyday/lib/09_soap_bubble_leaving_a_wand.glsl) — Stretch a film through a ring, pinch the neck and let the bubble wobble away. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [959 · An ice cube cracking in warm water](everyday/lib/10_an_ice_cube_cracking_in_warm_water.glsl) — Branch a fracture through the cube and trap bright reflections along it. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields.

### Astronomical Phenomena

- [960 · Solar granulation](astronomy/lib/01_solar_granulation.glsl) — Follow bright cells as they swell, divide and fade into dark lanes. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [961 · Solar prominence at the limb](astronomy/lib/02_solar_prominence_at_the_limb.glsl) — Trace glowing strands that rise in an arch and drain back along curved paths. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [962 · A moon shepherding a ring](astronomy/lib/03_a_moon_shepherding_a_ring.glsl) — Pass a small moon near a band of particles and follow the ripples left in its wake. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [963 · Comet rounding the Sun](astronomy/lib/04_comet_rounding_the_sun.glsl) — Separate a curved dust tail from a straighter ion tail as the nucleus turns. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [964 · Cloud bands on a gas giant](astronomy/lib/05_cloud_bands_on_a_gas_giant.glsl) — Roll neighboring cloud belts into a long-lived oval storm. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [965 · A transit across a spotted star](astronomy/lib/06_a_transit_across_a_spotted_star.glsl) — Sweep a planet across the stellar disk and plot the brightness dip alongside it. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [966 · Eclipsing binary stars](astronomy/lib/07_eclipsing_binary_stars.glsl) — Track the changing silhouette and alternating brightness minima of two orbiting stars. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [967 · Pulsar beams sweeping dust](astronomy/lib/08_pulsar_beams_sweeping_dust.glsl) — Reveal a narrow rotating beam only where it crosses a dusty shell. Related helpers include Krzysztof Narkowicz’s ACES fit.

- [968 · Supernova light echo](astronomy/lib/09_supernova_light_echo.glsl) — Let a flash reveal successive slices through an uneven dust cloud. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [969 · Two galaxies passing](astronomy/lib/10_two_galaxies_passing.glsl) — Pull long tidal tails from two star disks as their centers swing past each other. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

### Sound and Resonance

- [970 · Plucked string in slow motion](resonance/lib/01_plucked_string_in_slow_motion.glsl) — Move the pluck point and inspect the changing balance of harmonics. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [971 · Ripples on a drumhead](resonance/lib/02_ripples_on_a_drumhead.glsl) — Strike the center or rim and compare the resulting nodal patterns. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [972 · Chladni plate](resonance/lib/03_chladni_plate.glsl) — Sweep the frequency and let grains settle along quiet lines. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [973 · Two tuning forks beating](resonance/lib/04_two_tuning_forks_beating.glsl) — Detune one fork slightly to reveal a slow pulse in the combined motion. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [974 · A row of sympathetic strings](resonance/lib/05_a_row_of_sympathetic_strings.glsl) — Excite one string and watch neighboring strings pick up selected frequencies. Related helpers include Krzysztof Narkowicz’s ACES fit.

- [975 · A singing wineglass](resonance/lib/06_a_singing_wineglass.glsl) — Track a rotating oval deformation using reflections in the rim. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [976 · Echoes in a curved hall](resonance/lib/07_echoes_in_a_curved_hall.glsl) — Launch a short pulse and watch reflected fronts converge at a second point. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [977 · Moving sound source](resonance/lib/08_moving_sound_source.glsl) — Move a pulsing source and compare the spacing of wavefronts ahead and behind. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [978 · Resonance in a sliding pipe](resonance/lib/09_resonance_in_a_sliding_pipe.glsl) — Move a piston until the standing wave fits the new length. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit.

- [979 · A drop on a vibrating bath](resonance/lib/10_a_drop_on_a_vibrating_bath.glsl) — Time repeated bounces against the waves left by earlier impacts. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

### Time and Memory

- [980 · A finger through fogged glass](memory/lib/01_a_finger_through_fogged_glass.glsl) — Wipe a path and watch condensation return from the edges. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [981 · Warm handprint on a cold table](memory/lib/02_warm_handprint_on_a_cold_table.glsl) — Lift a palm and watch the residual heat spread and fade. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [982 · Footsteps in deep carpet](memory/lib/03_footsteps_in_deep_carpet.glsl) — Brush the pile in different directions and reveal earlier steps under grazing light. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [983 · A cushion after someone stands up](memory/lib/04_a_cushion_after_someone_stands_up.glsl) — Leave a compressed area that recovers at different rates across the fabric. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields.

- [984 · A path worn through grass](memory/lib/05_a_path_worn_through_grass.glsl) — Repeat a walk and compare short-lived bending with lasting wear. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [985 · Sun fading a shop window poster](memory/lib/06_sun_fading_a_shop_window_poster.glsl) — Move objects in front of the poster and reveal their old outlines later. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [986 · Tree rings around an old wound](memory/lib/07_tree_rings_around_an_old_wound.glsl) — Add annual growth layers that gradually close around a scar. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [987 · A phosphor trace fading](memory/lib/08_a_phosphor_trace_fading.glsl) — Draw a moving spot and compare the decay of its different colors. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [988 · A dented metal sheet](memory/lib/09_a_dented_metal_sheet.glsl) — Apply repeated presses and keep only the deformation that exceeds the yield threshold. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [989 · River memory in an oxbow lake](memory/lib/10_river_memory_in_an_oxbow_lake.glsl) — Let a bend migrate, cut through its neck and leave the former channel behind. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

### Coupled Phenomena

- [990 · A spider web after rain](coupled/lib/01_a_spider_web_after_rain.glsl) — Merge beads on a strand until the extra weight sags the web and releases a drop. Related helpers include Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields.

- [991 · A bumblebee landing on a poppy](coupled/lib/02_a_bumblebee_landing_on_a_poppy.glsl) — Bend the stem under the visitor and shake pollen loose when it takes off. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields. See [Bumblebee Conservation Trust species guide](https://www.bumblebeeconservation.org/learn-about-bumblebees/species-guide/buff-tailed-bumblebee/), [Kew Plants of the World Online](https://powo.science.kew.org/taxon/urn%3Alsid%3Aipni.org%3Anames%3A306058-2/general-information).

- [992 · Snow sliding off a pine bough](coupled/lib/03_snow_sliding_off_a_pine_bough.glsl) — Accumulate snow until the branch dips, sheds its load and springs upward. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3, Inigo Quilez’s distance fields.

- [993 · A moth passing a candle](coupled/lib/04_a_moth_passing_a_candle.glsl) — Deflect the flame with a wingbeat and let the changing light sweep across the table. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit, Inigo Quilez’s distance fields. See [UW Extension on Hyles lineata](https://hort.extension.wisc.edu/articles/white-lined-sphinx-moth-hyles-lineata/), [Utah Outdoors](https://www.bryant.utahoutdoors.com/wildlife/insects/lepidoptera/white-lined-sphinx/index.shtml).

- [994 · A water strider turning](coupled/lib/05_a_water_strider_turning.glsl) — Press dimples into the surface, push off and leave intersecting wavelets. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3. See [UBC Entomology, Gerridae](https://www.zoology.ubc.ca/entomology/main/Hemiptera/Gerridae/), [Hu, Chan and Bush, The hydrodynamics of water strider locomotion](https://math.mit.edu/sites/bush/wp-content/uploads/2012/11/nature03.pdf).

- [995 · A burrowing crab at the tideline](coupled/lib/06_a_burrowing_crab_at_the_tideline.glsl) — Push a mound of damp sand outward and let the next wave reshape it. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3. See [University of the West Indies guide to Ocypode quadrata](https://sta.uwi.edu/fst/lifesciences/sites/default/files/lifesciences/documents/ogatt/Ocypode_quadrata%20-%20Atlantic%20Ghost%20Crab.pdf), [Texas A&M Galveston species account](https://txmarspecies.tamug.edu/invertdetails.cfm?scinameID=Ocypode+quadrata).

- [996 · A gust through a dandelion field](coupled/lib/07_a_gust_through_a_dandelion_field.glsl) — Move a gust across stems and release seeds only where the load is high enough. Related helpers include Krzysztof Narkowicz’s ACES fit.

- [997 · A flytrap sensing a visitor](coupled/lib/08_a_flytrap_sensing_a_visitor.glsl) — Bend a trigger hair when a small insect touches it and let a second contact initiate closure. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3. See [Shapeshifting in the Venus flytrap](https://pmc.ncbi.nlm.nih.gov/articles/PMC9478607/), [UF/IFAS account of Lucilia sericata](https://ask.ifas.ufl.edu/publication/in903), [Al-Mesbah's morphology plates](https://knowledge.lancashire.ac.uk/id/eprint/1763/2/Al-MesbahMSc_final_thesis.pdf#page=95), [Krzysztof Narkowicz, ACES Filmic Tone Mapping Curve](https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/), [Aranzadi account of carnivorous plants](https://www.aranzadi.eus/plantas-carnivoras-que-va), [Wikimedia closed cilia reference](https://commons.wikimedia.org/wiki/File:Dionaea_muscipula_closed_cilia.jpg).

- [998 · A shoal lighting up a night sea](coupled/lib/09_a_shoal_lighting_up_a_night_sea.glsl) — Let a turning school leave glowing trails that follow the disturbed water. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3. See [NOAA Fisheries](https://www.fisheries.noaa.gov/species/pacific-sardine).

- [999 · A sudden shower on a city street](coupled/lib/10_a_sudden_shower_on_a_city_street.glsl) — Let roof runoff fill a gutter until water spills across the pavement and breaks reflected lights. Related helpers include Krzysztof Narkowicz’s ACES fit, Austin Appleby’s MurmurHash3.

- [1000 · A Pond After Rain](coupled/lib/11_a_pond_after_rain.glsl) — A gust bends a ginkgo leaf. A bead slips from its tip and hits the pond. The ripple reaches a school of fish, which scatters and slowly regroups. Related helpers include David Hoskins’s Hash without Sine, Krzysztof Narkowicz’s ACES fit. See [Parenti, 2008](https://repository.si.edu/bitstream/handle/10088/6936/Parenti2008.pdf?isAllowed=y&sequence=1#page=59), [DSS Aquatics medaka account](https://dssaquatics.com/resources/species-profiles/oryzias-latipes/).
