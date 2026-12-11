# Geometry programs

A `shape` can be a loft, sweep, level set, or a pipeline that transforms another shape. The same triangles drive placement, CPU inspection, export and rendering. Sizes are in meters and angles are degrees. As with a sphere, give the desired center in `position` or use `place`. The coordinates in a loft or sweep describe its shape. The final mesh is centered on its bounding box.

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

## Modify a mesh

A `geometry` shape takes a `source` (any shape except an external model) and an ordered list of `modifiers`. Named vertex selections are local to one pipeline. Corner UVs are interpolated through subdivision independently of shared point positions. Geometry fields see the current point coordinates before final centering, area-weighted vertex normals and the first incident UV at a seam. Geometry fields are static. A material field sees the final centered mesh, so a shift in geometry can change the alignment. Sample the same UVs when exact registration matters.

| Modifier | Behavior |
|---|---|
| `{"op":"select","name":"top","field":{"y":"normal"}}` | Store weights clamped to [0,1]. Subsequent subdivision interpolates these values. |
| `{"op":"selectEdges","name":"rim","boundary":true,"minAngle":45}` | Mark the endpoints of open edges or edges whose face normals differ by at least the given angle. Either condition can be omitted. |
| `{"op":"translate","selection":"top","by":[0,0.1,0]}` | Offset vertices by a weighted vector. |
| `{"op":"subdivide","levels":2,"smooth":true}` | Split each triangle into four, sharing midpoints and interpolating UVs. Smooth mode applies Loop subdivision weights and removes creases. Default one linear level, up to nine per operation. |
| `{"op":"displace","field":{"field":"relief"},"amount":0.01}` | Move along the vertex normal by `field × amount`, or give a fixed `direction`. Amount defaults to 1. |
| `{"op":"smooth","iterations":3,"amount":0.3}` | Blend towards the adjacent vertex average, holding open boundaries fixed. |
| `{"op":"extrude","field":{"y":"normal"},"by":[0,0.06,0]}` | Move triangles with a field value ≥ 0.5 at the face centroid. Join boundary edges with sidewalls. Field defaults to 1. Use `cap:true` only on a whole open sheet with an outward extrusion to retain a reversed bottom. |
| `{"op":"bevel","width":0.01,"minAngle":30}` | Cut a planar chamfer at qualifying edges of a closed convex mesh. Width is the setback along the faces. Up to 256 cuts, default angle 30°. Keep width below neighboring feature sizes. |

Translate, smooth and displace accept an optional `selection` by name. Bevel accepts a selection too and requires both endpoints to have weight ≥ 0.5. Sheet and tube sources retain their split UV seams. Prefer indexed mesh or loft for smooth subdivision across seams. A pipeline supports up to 128 modifiers, 32 selections and one million triangles.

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
