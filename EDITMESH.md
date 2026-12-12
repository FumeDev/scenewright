# Editing a mesh by feature

A control cage keeps the original polygons, corner UVs, vertex weights and creased edges. An ordered recipe edits them before triangulation. Each step inspects a validated half-edge index and records the selected elements or the new geometry under a name. Subsequent steps refer to those names. Updating a parameter replays the recipe and its guards. An invalid selection, inconsistent face winding or non-manifold fan rejects the batch.

The [compact camera study](examples/scenes/editmesh.ops.json) builds a rangefinder body from six polygons. The initial recipe names the front and twelve factory edges, rolls the edges, cuts a recess and checks that the result is closed.

```sh
sw new camera.scene.json
sw do camera.scene.json -f examples/scenes/editmesh.ops.json
sw mesh camera.scene.json range/shell --limit 0
sw mesh camera.scene.json range/shell --limit 0 --select '{"where":{"feature":"front"}}' --preview front.png
sw mesh camera.scene.json range/shell --select '{"where":{"feature":"front"},"expect":1}'
sw mesh camera.scene.json range/shell --select '{"before":"roll","recipe":true,"domain":"edge","where":{"direction":[0,0,1]}}'
sw do camera.scene.json '{"op":"editMesh","path":"range/shell","patch":{"roll":{"width":0.0055}}}' --dry-run --json
sw view camera.scene.json --looks front,right,top,persp --clay --size 960x540 -o layout.png
sw check camera.scene.json --pathtrace
sw view camera.scene.json --size 960x540 --samples 24 --pathtrace -o still.png
```

## Inspect first

`sw mesh FILE PATH` returns a JSON report. Coordinates are meters in the authored cage before centering, placement and animation. Use `revision` as the optional `expectRevision` guard on the next edit. It fingerprints the resolved cage recipe, including bound fields. Placement and material changes leave it unchanged. `editable:false` indicates a generated shape that should be changed at its definition or via parameters.

- `topology` counts live elements. `closed` means there are no boundary edges. The report does not test arbitrary geometric self-intersections.
- `features` lists every available name with its domain and live count. `steps` and `totalSteps` describe the replay cursor. `finishingOps` counts legacy modifiers that run after inspection, such as final subdivision.
- `matched` counts every match. Each item includes its ID, center, normal, boundary status, feature memberships, neighbor count and adjacent elements in the same domain. Face items include oriented vertices, edges and projected area, edge items include endpoints, incident faces, length, crease and dihedral, and vertex items include valence.
- `--limit` accepts 0–128. Pass `"offset":12` in the selector to resume at a returned `nextOffset`. Membership and adjacency lists are limited to 32 entries per element.
- Add `"recipe":true` to return the full list of named steps. Add `"before":"roll"` to query a particular step's inputs. Both options can be combined. A query with `expect` fails on a count mismatch.

Use `--preview selection.png` with a new path to inspect the entire match even with `--limit 0`. A CPU rasterizer draws the same local cage used for the query, including the `before` cursor. The four views show front, right, top and isometric projections. Orange marks visible matches and a muted dashed stroke indicates hidden selected edges. Red, green and blue axes indicate positive X, Y and Z. A selected face on the far side may be occluded. Use the JSON count for exact assertions. To keep queries responsive the preview limits the cage to 100,000 triangles and bounds the raster work separately. Larger cages remain queryable without the preview.

TypeScript authors can import `editMesh`, `MeshStep` and `MeshFilter` from `scenewright/scene` for checked step names and arguments.

```ts
import { editMesh } from "scenewright/scene";
export default [editMesh("case", [
  {op:"select", name:"lid", where:{normal:[0,1,0],angle:2}, expect:1},
  {op:"inset", from:"lid", width:0.002, as:"lip"}
])];
```

## Edit a document

On an authored `"kind":"cage"` shape, append a batch of steps with a scene operation. Here a flat top becomes a raised panel.

```json
{
  "op":"editMesh","path":"case",
  "steps":[
    {"op":"select","name":"top","where":{"normal":[0,1,0],"angle":2},"expect":1},
    {"op":"inset","from":"top","width":0.015,"as":"border"},
    {"op":"extrude","from":"border.cap","distance":0.008,"as":"panel"},
    {"op":"select","name":"rim","domain":"edge","where":{"rimOf":"top"},"expect":4},
    {"op":"bevel","from":"rim","width":0.002,"segments":4,"as":"fillet"},
    {"op":"check","from":"fillet.rails","expect":8,"closed":true,"minLength":0.00001}
  ]
}
```

Each scene operation creates or appends to a single `{"op":"editMesh","steps":[…]}` entry in the cage's `ops`. If the recipe already has an edit block followed by `catmullClark`, updates apply before subdivision. If there is no edit block, the first operation appends one after existing operations. A cage can declare the block directly, including a single initial `check` step to mark an editable stage. Geometry modifiers of type `topology` also accept this block in their local `ops`. The scene command and inspection path require a direct cage.

Use `patch` for changes to step arguments. The following edits two dimensions, preserves the operations and checks every dependent selection again.

```json
{"op":"editMesh","path":"case","patch":{"border":{"width":0.018},"panel":{"distance":0.011}}}
```

The keys are names created by `select` and `as`. A patch replaces each supplied argument as a whole, including a `where` object. Use `null` to clear an optional argument. `op`, `as` and `name` are fixed. An optional `before` inserts `steps` immediately before the specified named step. Patches run before insertions. The numeric pointer `/0/patch/panel/distance` in [a fit request](DIRECTING.md) can tune this dimension. A changed `expectRevision` rejects a stale edit before evaluation.

## Select

The three domains are `face` (default), `edge` and `vertex`. A selection needs a unique name of 1–64 ASCII letters, digits, underscores or hyphens. Names with dots are generated automatically. `expect` takes an exact count or an inclusive range, such as `[1,4]`. Named selections require at least one match by default. For a diagnostic query, zero matches are allowed by default.

All supplied `where` tests must match. Ranges take inclusive `[min,max]` pairs.

| Predicate | Meaning |
| --- | --- |
| `normal:[x,y,z]`, `angle:5` | Surface normal within the angular tolerance in degrees. The default tolerance is five degrees. Edge and vertex normals use the area-weighted incident faces. |
| `direction:[x,y,z]`, `angle:5` | Undirected edge tangent, so either orientation matches. |
| `x`, `y`, `z` | Ranges on vertex position, edge midpoint or face corner average. |
| `area`, `sides` | Projected face area range in m² and exact corner count. |
| `length`, `dihedral`, `crease` | Edge length range in meters, angle range in degrees between the two incident face normals, crease boolean. Boundary edges have no dihedral. |
| `valence`, `boundary` | Exact vertex neighbor count. Boundary is a boolean on all three domains. |
| `ids:["f3","f5"]` | Explicit live IDs. Rejects stale or unknown IDs. |
| `feature:"rim"`, `any:["a","b"]`, `without:["a"]` | Restrict to one set, a union of sets, or exclude sets of the same domain. |
| `touches:"panel"` | Any shared vertex with a named feature of any domain. |
| `adjacent:"panel"` | Immediate neighbors excluding the named set itself. Face neighbors share an edge, edge neighbors share a vertex and vertex neighbors share an edge. |
| `rimOf:"panel"` | Edges with exactly one incident face in the selected region. |
| `ring:"seed"`, `loop:"seed"` | Opposite edges across quads, or opposite edges through regular four-edge fans. A loop starting on a boundary follows that boundary. Includes the seed. |
| `nearest:[x,y,z]` | Pick the closest remaining center, with ID as the tie breaker. |
| `grow:2`, `connected:true` | Grow by a number of adjacent steps or to the entire connected component, after other tests. Excluded sets stay blocked. |

A selection is evaluated once at its position in the recipe. It follows its live descendants through the rest of that replay. Use a fresh selection to apply a predicate again after deformation.

## Change the topology

| Step | Arguments and output |
| --- | --- |
| `inset` | `from` faces, `width` and optional signed `depth`. Each face uses an individual constant-width offset. |
| `extrude` | `from` faces and a vector `by` or a signed `distance` along a common normal. Adjacent selected faces form one region with walls only on the perimeter. |
| `bevel` | `from` edges, positive `width`, 1–64 `segments`. Partial bevels support closed three-edge corners. Higher valence corners require all incident edges selected. Uses quadratic strips. `.rails` gives the two new edges per selected edge and `.caps` the corner faces. |
| `split` | `from` edges, fractional `at` strictly between 0 and 1 (default 0.5) from the lower internal endpoint. Inserts shared vertices and interpolates UVs on each side. |
| `loopCut` | `from` a single edge, optional `at` and `direction` for orienting the starting edge. Follows a non-crossing quad strip, with the new transverse edges as the output. |
| `delete` | Remove `from` faces. Named sets of deleted faces become empty. Surviving boundary edges can feed a bridge. |
| `bridge` | `from` and `to` disjoint boundary edge loops of equal lengths. Resolves winding, aligns the start to the nearest point in the other loop and applies optional signed integer `twist`. `steps` is 1–256. |
| `fill` | Cap a single closed boundary edge loop from `from` with an n-gon of up to 512 corners. |
| `dissolve` | Remove `from` interior edges between disjoint coplanar face pairs. Clear creases first. Shared corner UVs come from the surviving face. |
| `weld` | Merge selected vertices within `tolerance` meters, default 0.000001. Average positions and weights while keeping per-corner UVs. Optional `expect` checks the number merged away. Each group uses a fixed seed so chains do not drag distant points together. |
| `transform` | `from` any domain. Applies positive XYZ `scale`, XYZ `rotation` in degrees and translation `by` to the unique vertices. Default pivot is their average, override with `pivot`. |
| `mask`, `crease` | Export selected vertices to a new point weight `name`, or mark edges sharp. Set `clear:true` on a crease step to remove it. |
| `check` | `from` and `expect` test a feature count. `closed`, `minArea` and `minLength` test the whole cage. |

Steps that create elements require `as`. The name selects new faces by default, the new vertices for `split`, or the new edges for `loopCut`. The `.vertices` and `.faces` suffixes expose the new elements. Inset and extrusion preserve the cap face identities and expose `.cap` and `.rim` in addition to the new walls.

The initial cage has IDs such as `f4`, `v6` and `e(v4,v5)`. Generated elements have step-local IDs such as `panel:f2`. A split passes a named edge selection to both halves. A loop cut passes a selection on a touched face to both children. A bevel maps the selected edges to their rails. Names persist across insertion and deletion of unrelated geometry. Reordering the original faces or changing a creating step's input order can reassign local IDs. Prefer geometric predicates, count checks and revision guards for edits that cross changes to the source topology.

The block accepts 1–256 steps with a cumulative budget of 64 million element visits. The [cage geometry limits](GEOMETRY.md) apply throughout. Keep dense finishing subdivision after the block.
