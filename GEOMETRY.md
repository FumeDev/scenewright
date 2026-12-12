# Geometry programs

A `shape` can be a polygon cage, rational patch, loft, sweep, level set, or a pipeline that transforms another shape. The same triangles drive placement, CPU inspection, export and rendering. Sizes are in meters and angles are degrees. As with a sphere, give the desired center in `position` or use `place`. The coordinates in a loft or sweep describe its shape. The final mesh is centered on its bounding box.

## Try a complete scene

Save this array as `relief.ops.json` and run the commands below it. The relief and the surface roughness share a scalar field. The second part has a convex chamfer cut into its geometry.

```json
[
  {"op":"field","name":"relief","expr":{"noise":{"mul":["position",5]}}},
  {"op":"material","name":"finish","color":"#aca498","channels":{"roughness":{"mix":[0.3,0.8,{"field":"relief"}]}}},
  {"op":"add","path":"panel","shape":{
    "kind":"geometry","source":{"kind":"plane","size":[1.2,0.9]},
    "modifiers":[
      {"op":"subdivide","levels":6,"pixelSize":4},
      {"op":"displace","field":{"field":"relief"},"amount":0.03},
      {"op":"extrude","by":[0,0.07,0],"cap":true}
    ]},"material":"finish"},
  {"op":"add","path":"block","place":{"beside":"panel","side":"right","gap":0.04},
    "shape":{"kind":"geometry","source":{"kind":"box","size":[0.3,0.3,0.9]},
      "modifiers":[{"op":"bevel","width":0.025,"minAngle":50}]}},
  {"op":"camera","name":"main","target":["panel","block"],"elevation":31,"azimuth":18,"fill":0.75}
]
```

```bash
sw new relief.scene.json
sw do relief.scene.json -f relief.ops.json
sw view relief.scene.json --looks front,right,top,persp -o relief.png
```

## Construct a surface

A loft interpolates sections in order of increasing Z. Optional `x`, `y` and `twist` in each section offset and turn the cross-section. The default profile is elliptical with 48 sides. Use `sides` (3–512) or supply a simple polygon in `profile` using local XY points in units of width and height. For example a rectangle extends from −0.5 to 0.5 along both axes. Polygon faces retain sharp edges. The default is linear interpolation with one step per interval. Cubic uses monotone Hermite interpolation through the sections and defaults to eight steps per interval. `steps` accepts 1–256. Both loft and sweep include end caps unless `caps` is false.

```json
{"kind":"loft","interpolation":"cubic","sections":[
  {"z":-1,"width":0.32,"height":0.27},
  {"z":0,"width":0.6,"height":0.42,"twist":15},
  {"z":1,"width":0.24,"height":0.24,"y":0.15,"twist":35}
]}
```

A sweep transports a closed XY polygon along a polyline using minimal rotation between tangents. `profile` is in meters. Supply up to 512 distinct vertices around the perimeter, in either winding. An optional `up` vector fixes the first section's local Y direction. Avoid doubling back and keep the width small relative to bend radii. Intersections between nonadjacent sections are not resolved.

```json
{"kind":"sweep","profile":[[-0.03,-0.01],[0.03,-0.01],[0.03,0.01],[-0.03,0.01]],
 "path":[[0,0,0],[0,0,0.3],[0.1,0.05,0.6],[0.4,0.12,0.8]],"up":[0,1,0]}
```

An isosurface samples a scalar field within a box centered at zero. `cells` sets the number of cells along each axis, from 2 to 128. Values below `level` (default 0) are inside. The mesh is open where it reaches the domain boundary. Use position-based fields here, since normals and UVs don't exist until the surface has been generated. During sampling those inputs read as zero.

```json
{"kind":"isosurface","size":[2,2,2],"cells":36,"level":0.72,
 "field":{"add":[{"length":"position"},{"mul":[0.14,{"noise":{"mul":["position",8]}}]}]}}
```

## Edit a polygon cage

A `cage` carries shared points and polygons until its last edit. This example models half of a panel, reflects it across X = 0, welds the seam, gives it thickness and subdivides it.

```json
{"kind":"cage","positions":[[0,0,0],[1,0,0],[1,0.6,0.2],[0,0.6,0.2]],
 "faces":[[0,1,2,3]],
 "ops":[
   {"op":"mirror","normal":[1,0,0]},
   {"op":"solidify","thickness":0.04,"rimCrease":true},
   {"op":"catmullClark","levels":3}
 ]}
```

Use zero-based point indices in winding order, with 3–512 corners per face. Adjacent faces must traverse each shared edge in opposite directions. Open boundaries are allowed. Disconnected face fans at one vertex, repeated corners, invalid edges and degenerate polygons fail validation. Put a UV pair at each face corner in `cornerUvs`, a nested array matching `faces`. UVs can disagree across a shared edge. Default UVs span a unit square per quad or a circle per other polygon. `flat:true` shades each polygon independently. Use `creases:[[a,b],…]` for hard edges. `weights` maps names to arrays of scalar weights in [0,1], one per point.

Each edit addresses the current cage. Subdivision appends face centers in face order and edge points sorted by endpoint indices, then replaces each face by one quad per corner. An inset keeps the inner face at the original index and appends its sides. A loop cut retains one side of each split at its old index and appends the others in face order. Deleted faces compact the face array. Unused points keep their indices and do not affect final bounds.

| Edit in `ops` | Behavior |
|---|---|
| `{"op":"catmullClark","levels":2}` | Smooth Catmull–Clark subdivision. Open boundaries and creases follow the cubic boundary rule. Three or more creases pin a vertex. `linear:true` splits without smoothing. Levels 1–9. |
| `{"op":"crease","edges":[[0,1],[1,2]]}` | Mark edges for sharp subdivision and shading. `clear:true` removes marks. |
| `{"op":"loopCut","edge":[3,1],"at":0.3}` | Follow opposite edges through a quad strip to a boundary or around a closed loop. The starting direction defines the fraction. |
| `{"op":"inset","faces":[4],"width":0.04,"depth":-0.02}` | Offset each polygon individually with mitered corners, then move its center face along the face normal. Set width to zero for a straight extrusion. |
| `{"op":"deleteFaces","faces":[2,5]}` | Open holes and remove crease marks on deleted edges. |
| `{"op":"bridge","from":[0,1,2,3],"to":[4,5,6,7],"steps":3}` | Join equal-length disjoint boundary loops with 1–256 quad rows. Order `from` opposite its current face winding, `to` along it, and pair corresponding corners by index. |
| `{"op":"round","width":0.01,"segments":4}` | Rebuild every edge of a closed cage as a strip with a quadratic cross section. Close corners with triangle fans. This replaces all creases. Requires valence ≥ 3 and 1–64 segments. |
| `{"op":"mirror","normal":[1,0,0],"offset":0,"weld":0.000001}` | Reflect through the plane given by a unit normal and signed distance. Snap points within the tolerance onto the plane and share them. Supply one side with the seam open. |
| `{"op":"solidify","thickness":0.02,"offset":-1,"rimCrease":true}` | Offset along area-weighted point normals, reverse the inner skin and bridge open boundaries. Offset −1 leaves the outer skin in place, 1 the inner, 0 centers the thickness. |
| `{"op":"select","name":"mask","field":{"y":"normal"}}` | Evaluate a static scalar field at each point and clamp to [0,1]. |
| `{"op":"selectFeatures","name":"rim","boundary":true,"radius":0.05}` | Combine boundary vertices, creases, exact valence, minimum dihedral angle (`minAngle` in degrees) or an existing mask (`from`). Positive radius spreads weights with linear falloff by shortest path along edges, in meters. |
| `{"op":"offset","by":[0,0.1,0],"selection":"rim"}` | Translate by a weighted vector. |
| `{"op":"mapPoints","field":{"add":["position",{"mul":["normal",0.01]}]}}` | Blend each point toward a static vector field specifying absolute local coordinates. |
| `{"op":"lattice","grid":[3,2,3],"moves":[[[1,1,1],[0,0.5,0]]]}` | Free-form deformation by a tensor product of Bernstein polynomials. Each move pairs a zero-based grid index with a displacement. Use 2–12 controls per axis. Bounds default to the active points’ box. Optional `bounds:[min,max]` clamps the field at its edges. |
| `{"op":"relax","iterations":5,"amount":0.2,"preserveVolume":true}` | Smooth toward adjacent vertices. Hold boundary and crease points. Optional rescaling restores the total signed volume on a closed, unmasked cage without creases. |

Offset, mapPoints, lattice and relax accept an optional named `selection`. Weights interpolate linearly as points are inserted. Topology checks catch invalid connectivity, but geometry edits can still fold over or intersect elsewhere. Keep offsets below the local feature size. The cage budget is 128 edits, 32 masks, one million points and one million final triangles.

## Build a rational patch

A `patch` uses a rectangular control net with U along each row and V down the rows. This quadratic rational Bézier arc swept along Z gives a quarter-cylinder with analytic normals.

```json
{"kind":"patch","degree":[2,1],"steps":[12,1],"chordError":0.001,
 "control":[[[1,0,0],[1,1,0],[0,1,0]],[[1,0,1],[1,1,1],[0,1,1]]],
 "weights":[[1,0.7071067811865476,1],[1,0.7071067811865476,1]]}
```

Each axis takes 2–512 controls with degree 1–8, defaulting to the smaller of 3 and the control count minus one. Optional positive `weights` match the control grid. The default knot vector is clamped and uniform. For a nonuniform B-spline supply `knotsU` or `knotsV` with count + degree + 1 nondecreasing numbers. Repeat both endpoints degree + 1 times and interior knots at most degree times. Normals follow the cross product of the U and V tangents. Use `flip:true` to reverse winding and normals. Parameter coordinates supply UVs.

`steps:[24,24]` sets the initial grid, with every knot inserted. `chordError` doubles both resolutions until the measured midpoint deviations on cell edges and diagonals fall below the requested meters. This sampled tolerance is an estimate. The regular grid can over-refine straight regions and fails if it would exceed one million triangles.

To continue a non-rational single Bézier span in U, append up to 63 entries to `continueU`. Each entry sets `continuity` from 0 through 3, below the U degree. The solver shares the endpoint and matches that many derivatives between equal-length parameter spans. Give only the remaining U degree minus continuity free points per row. U steps apply per span. This cubic example adds a second span with matching first and second derivatives.

```json
{"kind":"patch","degree":[3,1],"steps":[24,4],
 "control":[[[0,0,0],[1,0,0],[2,0.1,0],[3,0.2,0]],
            [[0,0,1],[1,0,1],[2,0.1,1],[3,0.2,1]]],
 "continueU":[{"continuity":2,"control":[[[6,0,0]],[[6,0,1]]]}]}
```

[The vessel and ribbon example](examples/scenes/topology.ops.json) combines both surfaces. Run `sw analyze` on the resulting scene. For direct cages it reports polygon counts, components, boundaries, Euler characteristic, shortest edge, maximum dihedral and closed volume before triangulation. For patches it reports degrees, rational weights usage and maximum derivative residuals for each constrained join.

## Modify a mesh

A `geometry` shape takes a `source` (any shape except an external model) and an ordered list of `modifiers`. Named vertex selections are local to one pipeline. Corner UVs are interpolated through subdivision independently of shared point positions. Geometry fields see the current point coordinates before final centering, area-weighted vertex normals and the first incident UV at a seam. Geometry fields are static. A material field sees the final centered mesh, so a shift in geometry can change the alignment. Sample the same UVs when exact registration matters.

| Modifier | Behavior |
|---|---|
| `{"op":"topology","pairQuads":true,"ops":[{"op":"catmullClark"}]}` | Promote a triangle source for polygon edits. Optional `pairQuads` joins consecutive triangles with consistent winding and matching diagonal UVs. |
| `{"op":"select","name":"top","field":{"y":"normal"}}` | Store weights clamped to [0,1]. Subsequent subdivision interpolates these values. |
| `{"op":"selectEdges","name":"rim","boundary":true,"minAngle":45}` | Mark the endpoints of open edges or edges whose face normals differ by at least the given angle. Either condition can be omitted. |
| `{"op":"translate","selection":"top","by":[0,0.1,0]}` | Offset vertices by a weighted vector. |
| `{"op":"transform","rotation":[0,45,0],"scale":[1,2,1],"pivot":[0,0.5,0]}` | Apply positive scale, Y·X·Z rotation in degrees and a translation `by`. Fields can vary by vertex or iteration. |
| `{"op":"subdivide","levels":2,"smooth":true}` | Split each triangle into four, sharing midpoints and interpolating UVs. Smooth mode applies Loop subdivision weights and removes creases. Default one linear level, up to nine per operation. |
| `{"op":"displace","field":{"field":"relief"},"amount":0.01}` | Move along the vertex normal by `field × amount`, or give a fixed `direction`. Amount defaults to 1. |
| `{"op":"smooth","iterations":3,"amount":0.3}` | Blend towards the adjacent vertex average, holding open boundaries fixed. |
| `{"op":"extrude","field":{"y":"normal"},"by":[0,0.06,0]}` | Move triangles with a field value ≥ 0.5 at the face centroid. Join boundary edges with sidewalls. Field defaults to 1. Use `cap:true` only on a whole open sheet with an outward extrusion to retain a reversed bottom. |
| `{"op":"bevel","width":0.01,"minAngle":30}` | Cut a planar chamfer at qualifying edges of a closed convex mesh. Width is the setback along the faces. Up to 256 cuts, default angle 30°. Keep width below neighboring feature sizes. |

Triangle edits that change positions or connectivity regenerate shading normals. Finish shape changes in cage edits to keep crease normals. Translate, smooth and displace accept an optional `selection` by name. Bevel accepts a selection too and requires both endpoints to have weight ≥ 0.5. Sheet and tube sources retain their split UV seams. Prefer indexed mesh or loft for smooth subdivision across seams. A pipeline supports up to 128 modifiers, 32 selections and one million triangles.

## Iterate and branch

The [spiral light](examples/scenes/spiral-light.ops.json) turns one beveled loft into 80 cherry slats. A repeat generates 40 tiers. Two branches within each tier place a pair on opposite sides of the diffuser. The program survives save and reload. Change its radius by redefining the named field.

```sh
sw new light.scene.json
sw do light.scene.json -f examples/scenes/spiral-light.ops.json
sw do light.scene.json '{"op":"field","name":"radialGap","expr":0.113}'
sw view light.scene.json --looks front,right,top,persp -o light.png
```

For a simpler example, arrange 18 slats in a ring. The following shape first shifts its source away from the origin, then rotates copies around that origin and raises them in a wave. The final bounding box determines the center of the whole object.

```json
{"kind":"geometry","source":{"kind":"box","size":[0.035,0.17,0.02],"radius":0.002},
 "modifiers":[
   {"op":"translate","by":[0,0,0.18]},
   {"op":"repeat","mode":"copies","count":18,"body":[
     {"op":"transform",
      "by":[0,{"mul":[0.045,{"sin":{"mul":[12.566371,{"iteration":"phase"}]}}]},0],
      "rotation":[0,{"mul":[360,{"iteration":"phase"}]},0]}
   ]}
 ]}
```

`transform` accepts vector fields for `by`, `rotation`, `pivot` and `scale`. The default pivot is the local origin. A scalar scale applies uniformly. Supply `selection` to blend each point toward the result according to the named weights. All inputs see the same incoming points, normals and UVs. For example, `"rotation":[0,{"mul":[120,{"y":"position"}]},0]` twists a finely subdivided object 120 degrees per meter. A uniform transform preserves analytic shading normals using the inverse transpose. Spatially varying or masked transforms recompute normals from triangles.

| Repeat mode | Input on each pass | Result |
|---|---|---|
| `"iterate"` (default) | Previous result | Final mesh |
| `"copies"` | Original mesh | All independently modified copies |
| `"trail"` | Previous result | Every successive mesh |

Set `"keepSource":true` to include the original as an extra component. For example, `{"op":"repeat","mode":"trail","count":8,"keepSource":true,"body":[{"op":"transform","by":[0,0.1,0],"rotation":[0,13,0],"scale":0.87}]}` stacks the original with eight successively smaller, rotated copies.

The scalar field input `{"iteration":"index"}` starts at zero. Use `count` for the total, `fraction` for index divided by count minus one (zero for a single pass), and `phase` for index divided by count. A full rotation uses `phase` to avoid duplicating the endpoint. A nested repeat can read `{"iteration":"tier.index"}` from a surrounding repeat named `"tier"`. Loop names must be distinct in scope and cannot contain dots. Compose these inputs with ordinary fields inside transform, select, extrude, displace, projection rays and topology's select and mapPoints edits. Only field inputs accept iteration values. Counts, topology indices and names remain static. Named scene fields have their own scope, so combine them with iteration values inside the body.

Use `branch` to run multiple paths on the same input. Each path is a list of modifiers. An empty path keeps an unchanged copy. Use `choose` to execute only one list based on a scalar constant for the pass. Values at least 0.5 take `then`. Otherwise the optional `otherwise` list runs. This example adds a second copy on alternate steps.

```json
{"kind":"geometry","source":{"kind":"box","size":[0.18,0.18,0.18],"radius":0.01},
 "modifiers":[
   {"op":"repeat","count":10,"mode":"copies","body":[
     {"op":"transform","by":[{"mul":[0.3,{"iteration":"index"}]},0,0]},
     {"op":"choose","condition":{"fract":{"mul":[0.5,{"iteration":"index"}]}},
      "then":[{"op":"branch","paths":[[],[{"op":"translate","by":[0,0.2,0]}]]}]}
   ]}
 ]}
```

Joined components stay disconnected even where their vertices coincide. UVs, shading groups and selections travel with each component. A selection made on only one path gets weight zero elsewhere. A local selection declared in a repeat body can be recreated on the next pass. Selections inherited from the input keep their names. The last pass's local selections remain available after an iterative loop. Copies and trails retain the individual selections from each pass.

All branches share one material and one final mesh. Use instances for a large population of identical objects. Nested subdivision uses its authored levels during view simplification. The limits are 1–4,096 passes per repeat, 2–128 paths per branch, 128 modifiers per list and eight nested levels. Each pipeline allows 65,536 control-flow steps and 128 million point and triangle visits across nested operations. Joining components allows one million points, one million triangles and 32 selection names. Errors include the modifier index and iteration or branch path.

## Query another surface inside a field

Static CPU fields can measure or sample another shape. A field program builds one triangle BVH per distinct target and reuses it across channels and samples. Supply `target` as a self-contained shape or wrap it in `{"shape":…,"position":[x,y,z],"rotation":[x,y,z],"scale":[x,y,z]}` to place it in the input coordinate system. Transform order is positive scale, rotation in degrees, translation. Target coordinates are those of the geometry pipeline before final bounding-box centering. Choose `at` as a vector field or let it default to `"position"`.

For example, remesh a nonuniformly scaled round box with a 2 cm offset.

```json
{"kind":"isosurface","size":[1.6,1.4,1.4],"cells":36,"level":0.02,
 "field":{"surface":{"channel":"signedDistance",
   "target":{"shape":{"kind":"box","size":[1,1,1],"radius":0.12},"scale":[1.2,1,1]}}}}
```

| `surface.channel` | Result |
|---|---|
| `"distance"`, `"signedDistance"` | Meters to the hit. Signed distance is negative inside and requires a closed manifold, nearest-point mode and no distance limit. |
| `"position"`, `"normal"`, `"faceNormal"` | Hit position, interpolated shading normal or geometric triangle normal. |
| `"uv"`, `"barycentric"` | UV padded with zero or the three interpolation coefficients. |
| `{"weight":"ridge"}` | Interpolated value of the target’s named vertex mask. |
| `"hit"` | 1 for a hit, 0 for a miss. |

The default is the nearest point. Supply a vector field as `ray` for first-hit projection in that direction. Set `bidirectional:true` to take the closer of both directions. Rays ignore intersections within one micrometer of their origin. Optional `maxDistance` in meters excludes hits at or beyond the limit. On a miss, position stays at the input, limited distance gives the limit and other channels return zero. Use `hit` to distinguish misses.

## Conform a mesh and transfer attributes

A `project` modifier uses the same target, ray and distance controls. Here the upper surface of a sphere bends a square grid with a 5 mm clearance. Projection changes point positions by default. Set `amount:0` for attribute transfer alone.

```json
{"kind":"geometry","source":{"kind":"plane","size":[0.9,0.9]},"modifiers":[
  {"op":"subdivide","levels":4},
  {"op":"project","target":{"kind":"sphere","radius":0.8},"ray":"normal",
   "offset":0.005,"normals":true,"requireHit":true}
]}
```

- `amount` blends the position toward the projected point in [0,1]. `offset` is signed distance along the target shading normal. `selection` weights movement and transfers.
- `uv:true` or `normals:true` copies the corresponding target attributes. `weights:{"newMask":"ridge"}` samples the target’s `ridge` mask into `newMask` on the source for later edits. A point has one hit, including at seams. Split the source points when different corners need different UV islands.
- Missed points keep their positions, UVs and normals. New weights default to zero there. `requireHit:true` makes a missed active point an error.
- Projection works on finite tessellations. The BVH welds coincident geometry on a 10 µm grid. Dense source sampling helps capture detail, but hits can still overlap or invert triangles. A later position edit recomputes normals.

## Use a path as a field or an instance source

Use an array of local 3D points for a polyline. For a spline, use `{"points":[…],"interpolation":"cubic","steps":24,"closed":false}`. Cubic paths use Catmull–Rom interpolation with 1–256 samples per span. For closed paths, leave out the repeated endpoint. Both queries and distributions use arc length along that sampled path.

A `curve` field returns the nearest `position`, unit `tangent`, `distance` in meters, `along` distance from the start or normalized `fraction`. Pass a vector `at` to change the query point. Alternatively supply a scalar `fraction` expression to sample at a chosen parameter, clamped on open paths or wrapped on closed ones. The `distance` channel needs a point query. Compose with `smoothstep` for a band or falloff.

```json
[
  {"op":"field","name":"distance","expr":{"curve":{
    "target":[[-1,0,0.25],[0,0,-0.15],[1,0,0]],"channel":"distance"}}},
  {"op":"add","path":"ridge","shape":{"kind":"geometry","source":{"kind":"plane","size":[2,1]},
    "modifiers":[{"op":"subdivide","levels":5},
      {"op":"displace","field":{"sub":[1,{"smoothstep":[0,0.2,{"field":"distance"}]}]},"amount":0.15}]}}
]
```

For repeated geometry along a path give the object an `instances` value such as `{"curve":[[0,0,0],[1,0,0],[1,0,2]],"count":16,"seed":17,"jitter":0.1}`. Samples include both endpoints of an open curve and omit the repeated endpoint of a closed curve. A single open-path sample goes at the midpoint.

- `trim:[start,end]` limits the arc-length fractions. `jitter` in [0,1] randomizes positions by up to half an interval. `spacing`, `density`, `scale`, `yaw`, `seed` and `tint` work as with surface scattering.
- The local +Z direction follows the horizontal tangent unless `align:false`. Yaw adds an angular range, default [0,0]. These instances stay upright on slopes. `offset` moves sideways along local +X of the path.
- Fields see the original curve point as `position`, the horizontal side vector as `normal` and [fraction, distance along the path, 0] as `uv`. `scaleField` multiplies the sampled scale. A vector `warp` field supplies a new point before offset and spacing, so a surface lookup can drape rows over geometry.

Surface and curve queries run in CPU geometry, instance fields and CLI field evaluation. They are unavailable in shader channels or animation drivers. See [the relief, vault and tiles example](examples/scenes/spatial.ops.json).

## Sampling and detail

The CPU helper `scene::mesh::sample_shape` samples the mesh area in centered local coordinates. Output includes position, interpolated normal and UV. A fixed seed gives a stable prefix when increasing the requested count. Analytic primitives are tessellated before sampling.

Set `pixelSize` on a top-level subdivision modifier to reduce levels for distant static objects. The compiler estimates screen diameter and halves that estimate at each level until the target pixel size, keeping at least one level and respecting the requested maximum. It retains full detail for camera or object motion and for export. Full geometry is still compiled for checks and bounds. This optimization reduces submitted triangle counts, without reducing the cost of initial validation.

## Query surfaces in world coordinates

```bash
sw query relief.scene.json panel --at 0,1,0
```

The command searches the named object's whole subtree at time zero, including instances. It reports the nearest triangle in world meters. It uses full geometry, so this is independent of camera resolution. Analytic primitives use a fixed tessellation. The BVH welds seams on a 10 µm grid. A query names the winning object and its zero-based instance index, when applicable. Distances and areas concern that one instance.

- `point`, `normal`, `faceNormal`, `uv`, `tangent` describe the geometric hit. The normal is interpolated from the triangle's vertex normals before material shading. The tangent follows increasing U and is null for degenerate UVs.
- `distance` is unsigned. `boundaryDistance` is the straight-line distance from the hit to the closest open edge. Closed meshes have no boundary.
- `inside` uses ray crossing tests on a closed surface. `thickness` measures the next intersection along the negative interpolated normal. Both can be null. A thickness estimate makes sense for consistently wound, closed surfaces.
- `triangle`, `triangleArea` and `surfaceArea` report the face index and areas in square meters. `curvature` is a local mean curvature estimate in inverse meters from the variation of interpolated normals. A flat-shaded facet gives zero even at a crease.

Rust callers can use `scene::mesh::closest(&scene, &resolved, "panel", [0., 1., 0.])`.

## Instance constraints

Scatter density and tint are static fields of local position, normal and UV. Instanced surfaces can support ordinary placement, with the support height taken from overlapping instance boxes. Physics and settling do not simulate individual rows. Use explicit copies for collision geometry, or set `"physics":{"body":"none"}` on a static set that only provides scenery. Run `settle` before adding visible instance sets, since that operation treats visible objects as colliders independently of the physics settings.

## Exporting static instances

`sw export scene.scene.json -o scene.glb` writes each instance as a glTF node with world translation, yaw and scale. Copies share vertex and index buffers. Matching tints share a single glTF mesh. Each distinct tint needs a separate material and mesh descriptor because glTF binds materials to primitives. Continuous tint fields can therefore increase the size of the JSON metadata. The exported material multiplies base color and emission by the linear RGB tint, clamping base color to the glTF range of 0 to 1. The export captures the rest pose and basic material values. Animation and programmable shaders stay in the scene document.
