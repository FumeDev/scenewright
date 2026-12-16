# Working with Scenewright

When public assets are allowed, start with `sw assets search`, then `sw guide "Public assets"`. See [materials, lighting, imported characters and motion](SW_AGENT_GUIDE.md#public-assets-with-sw-assets). Use `sw guide wearAndReach` to connect an actor and moving fabric.

For complex 3D, choose the physical mechanism before making the set. Open the working example with `sw examples show NAME.ts` and import its library. The engine has dedicated solvers for [body and hand rigs](SW_AGENT_GUIDE.md#body-motion), [sculpting](SW_AGENT_GUIDE.md#sculpting-and-rigging), [group motion](SW_AGENT_GUIDE.md#group-motion), [cords, folding and cloth](SW_AGENT_GUIDE.md#flexible-material), [milling](SW_AGENT_GUIDE.md#cutting-stock), [liquid and fracture](SW_AGENT_GUIDE.md#transfer-and-impact), and [optics and shadow design](SW_AGENT_GUIDE.md#light-transport). Compose the working parts in one shot with [GPU surfaces](SW_AGENT_GUIDE.md#gpu-motion-and-surface-modeling).

For connected forms and poses, try `sw examples show relations.ts` and [Relationships between parts](SW_AGENT_GUIDE.md#relationships-between-parts). Use `form` and `sweep` from `scenewright/sculpt` for regional edits and persistent landmarks. Use `assembly`, `seat` and `repair` from `scenewright/relations` for pose constraints, measured plane contact and bounded clearance correction.

For motion with contact, cables, folds or cutting, start with [Film motion checks](SW_AGENT_GUIDE.md#film-motion-checks). Search by action with `sw examples search "press moving surface" --json`. Run `sw verify film.ts --json` on the film’s named checks before rendering.

For new **3D films**, start with `sw examples show author.ts` and [Native scenes inside films](SW_AGENT_GUIDE.md#native-scenes-inside-films). Use `studio()` and `material` from `scenewright/author` for shared geometry, typed animation, lighting, shadows and cameras. Use the native depth, masks, transforms and camera inside WGSL effects. For physical mechanisms, see `sw examples show mechanism.ops.ts` and [Mechanisms](SW_AGENT_GUIDE.md#mechanisms-timed-handoffs-and-collision-checks). For complex tracking or lighting try [sw direct](SW_AGENT_GUIDE.md#direct-a-native-shot). Before delivery run `sw preview FILE --budget 3s --json -o review.png`, open the sheet, then check motion with `sw critique FILE --all --json`. [Preview and recovery](SW_AGENT_GUIDE.md#adaptive-previews-and-motion-diagnostics) covers findings and resumable renders.

For deforming meshes, many moving parts and close-up material work, start with `sw examples show weave.ts` and [GPU motion and surface modeling](SW_AGENT_GUIDE.md#gpu-motion-and-surface-modeling). The `surfaces` API supplies an instanced GPU renderer with moving shadows, reflections and readback in `sw verify`. For a custom GPU pipeline use `sw examples show probe.ts`. Use `sw.physical` for actual render-target pixel dimensions in scaled previews.

Two editable formats work together.

- a **scene** — a 3D place in a text file (`room.scene.json`) that you change with operations and read
  back as facts and pictures. Start here for object editing and native simulation.
- a **film** — a TypeScript file that composites scenes, 2D text and shapes, footage and sound over
  time. Everything after "Writing films" is about that.

## Scenes

See [The scene language](LANGUAGE.md) for reusable assemblies, fields, TypeScript
operation batches, motion drivers, geometry programs, light transport, cameras and inspection.
For a local mesh change, [query and patch named steps](EDITMESH.md). For materials, see
[texture pages and displacement](TRANSPORT.md#resident-texture-pages) and [light paths](LIGHTPATH.md).
[Verify and fit](DIRECTING.md#verification-and-fitting) scene parameters from measurements or images.

- [Geometry](GEOMETRY.md) covers editable polygon cages, [loops and branching](GEOMETRY.md#iterate-and-branch), smooth joins, spatial queries and scattering along curves.
- [Optical materials](TRANSPORT.md) covers filtered procedural detail, PBR texture sets, interference, dispersion and linear EXR layers.
- [Directing motion](DIRECTING.md) covers animated constraints, named shots, shape keys, `sw verify` and `sw fit`.
- [Character animation](CHARACTER.md) covers editable rigs and clips, IK targets, joint limits, retargeting, contact locks, layered skinning and [surface grooms](CHARACTER.md#groom-a-surface).
- [Simulation](PHYSICS.md) covers joints, breakage, motors, cloth, pressure, checkpoints, particles and liquid surfaces.

A scene is a document: objects by path, materials, cameras, the world's light, render settings.
You never edit the file by hand and there is nothing to keep in your head between commands: no
selection, no active object, no modes. Every command reads the file; only `sw do` changes it.

```bash
sw new      room.scene.json                    # an empty scene
sw ops                                         # the operation reference
sw do       room.scene.json '{"op":"add",…}'   # change it (several arguments, or -f ops.json, -f build.ops.ts or -f - for stdin)
sw describe room.scene.json [path]             # every object: kind, size, center, what it rests on; cameras; issues
sw measure  room.scene.json a b                # two objects: distance, direction, clear space, overlap
sw view     room.scene.json -o v.png           # a picture from the scene's camera (under a second; a few for hundreds of objects)
sw view     room.scene.json --looks front,right,top,persp   # four captioned looks in one picture; camera names work too
sw undo     room.scene.json                    # take back the last `sw do`      (sw log lists the steps)
sw export   room.scene.json -o room.glb        # for other 3D tools
```

**Conventions, everywhere:** meters · Y up · +Z toward the default camera (so "front" is +Z, "right" is +X) ·
degrees · rotation is [x, y, z] applied as Y·X·Z, right-handed (`[0, 90, 0]` turns what faced front, +Z, to
face right, +X; `[90, 0, 0]` tips what pointed up, +Y, toward the front) ·
colors are sRGB `"#rrggbb"` · an object's origin is the **center of its shape's box**.

### The loop: do → read the answer → look

`sw do` answers with what is now true about everything it touched, and with any problem the change
made or removed. Read it before doing anything else — it replaces most looking:

```
$ sw do room.scene.json '{"op":"add","path":"ball","shape":{"kind":"sphere","radius":0.15},"position":[1.5,0.6,0]}'
ball  sphere  0.3 × 0.3 × 0.3 m  center (1.5, 0.6, 0)
new issue:
  warning  "ball" floats 45 cm above the ground, touching nothing. Rest it with {"op":"set","path":"ball","place":{"on":"ground"}}, …
```

A batch (`[op, op, …]`) applies whole or not at all: if operation 7 is wrong, nothing changed, and
the message says which one and why, with the nearest right name. `--dry-run` reports without saving.
`--json` gives the same facts as data (boxes, origins, issues).

When the facts look right, look: `sw view … --looks front,right,top,persp` shows shape and placement
from four sides at once; `--clay` gives every object a flat color of its own; `--pathtrace` draws
with real light transport. `sw inspect room.scene.json` lists where each object is **on screen** and
how much of it is visible; `sw probe room.scene.json --pixel x,y` says what is at a pixel.
Every film command (`render`, `frame`, `sheet`, `check`, `serve`, …) takes a scene file too, with
`--camera NAME`, `--look NAME`, `--pathtrace`, `--clay`, `--size WxH`.

### Objects and paths

A path names an object: `"table"`, `"table/top"`, `"table/leg.1"`. `a/b` is a child of `a` and moves,
turns and scales with it. An object with a `shape` is drawn; without one it is a group. Adding
`table/top` when `table` does not exist makes the group for you (and says so). Names are yours:
nothing is ever renamed for you, and adding a path that exists is an error.

Build a thing as a group of parts in the group's own space — the floor at y = 0, centered on
x = z = 0 — then place the group:

```json
[
  { "op": "add", "path": "table/top",   "shape": { "kind": "box", "size": [1.6, 0.05, 0.8] }, "position": [0, 0.725, 0], "material": "oak" },
  { "op": "add", "path": "table/leg.1", "shape": { "kind": "cylinder", "radius": 0.03, "height": 0.7 }, "position": [0.7, 0.35, 0.3], "material": "metal" },
  { "op": "copy", "path": "table/leg.1", "to": "table/leg.2", "position": [-0.7, 0.35, 0.3] },
  { "op": "set", "path": "table", "place": { "on": "ground", "at": [2, -1] }, "rotation": [0, 30, 0] }
]
```

Shapes (sizes in meters, origin at the center of the box around the shape):

| kind | fields |
|---|---|
| `box` | `size: [w, h, d]`, `radius` (rounded edges), `soft` 0–1 (cushion) |
| `sphere` | `radius` |
| `cylinder` | `radius`, `height`, `topRadius` (taper) — upright |
| `cone` | `radius`, `height` |
| `torus` | `radius`, `tube` — lying flat |
| `plane` | `size: [w, d]` — flat, facing up |
| `lathe` | `profile: [[radius, height], …]` bottom to top, turned about the vertical axis (64 steps round): vases, glasses, shades. Points are joined by straight lines: give a curve 8–12 points |
| `solid` | `tree`: solids combined (see below), `cell`: the meshing grid in meters |
| `sheet` | `outline: [[x, z], …]` — a thin surface cut to that outline and bent (see below); `fold`, `curl`, `twist` (degrees), `thickness` |
| `tube` | `path: [[x, y, z], …]`, `radius` (one number, or one per point) — a round tube curving through the points: stems, cables, handles, wire. `straight: true` for straight runs |
| `mesh` | `positions: [[x, y, z], …]`, `triangles: [[a, b, c], …]` (counter-clockwise from outside), `flat: true` for faceted faces, `uvs` — for shapes computed by a script |
| `model` | `src: "chair.glb"` (beside the scene file), `height` — always give `height`, files come in any unit |

**Sheets.** Anything thin: leaves, petals, a knife blade, pages, a label, a ribbon. Draw its outline
lying flat — `[x, z]` points around the edge, z along its length starting at the stem end, x across,
symmetric about x = 0 if it has a midrib — then bend it:

```json
{ "kind": "sheet", "outline": [[0,0],[0.013,0.02],[0.014,0.035],[0,0.058],[-0.014,0.035],[-0.013,0.02]], "fold": 25, "curl": -40 }
```

`fold` is the angle of a V along the length (a leaf's two halves; 15–35), `curl` how many degrees the
length bends upward into an arc (negative droops; 20–60 for a leaf, 180 for a hook), `twist` turns it
along its length. With `thickness` 0 it is a surface seen from both sides, which is right for leaves
and paper and is what `translucency` needs; with a thickness it is a slab (a blade: 0.002, with
`fold` 0). Lying flat it faces up; its origin is the middle of its box like every shape, so to attach
a leaf by its stem end put it in a group at the attachment point and offset it by half its length.
Vary `fold`, `curl`, `scale` and `rotation` from copy to copy: identical leaves read as plastic.

A `tube` or `mesh` given neither `position` nor `place` stands where its coordinates say, in its
parent's space — so a stem's path can be written in the pot's coordinates and its leaves placed at
points along the same path. (Give it a `position` and that is where the middle of its box goes, as
for every shape.)

**Solids.** Anything that should read as one molded piece: parts melted together, holes really cut.
Each solid is `{"op": NAME, …}`, in the object's own coordinates:

| op | fields |
|---|---|
| `sphere` | `center`, `radius` |
| `box` | `center`, `half` (half sizes, [x, y, z]), `radius` (rounded edges) |
| `capsule` | `a`, `b` (the two ends), `radius` |
| `ellipsoid` | `center`, `radii` ([x, y, z]) |
| `union`, `intersect` | `items: […]`, `blend` (meters: how far the join is rounded over) |
| `subtract` | `from`, `items: […]` (the cutters), `blend` |
| `offset` | `item`, `by` (meters: grow, or shrink if negative) |
| `shell` | `item`, `thickness` (a hollow skin) |
| `turn` | `item`, `rotate` ([x, y, z] degrees), `about` (the point it turns about, default the origin), `shift` (a move afterwards) |

`{"op":"subtract","from":{"op":"box","center":[0,0,0],"half":[.3,.3,.3],"radius":.04},"items":[{"op":"sphere","center":[0,.3,0],"radius":.25}]}`

Parts are axis-aligned unless wrapped in `turn`: a leaning stem, a leaf at an angle, and — subtracting
two boxes turned a few degrees — the bevel of a blade.

`cell` defaults to 1/120 of the solid's largest side. Detail thinner than about two cells vanishes: a
1 mm shell needs `cell: 0.0005`. Fine cells cost time the first time a solid is meshed (seconds for a
detailed one; the same description is not meshed twice). The solid's origin is the middle of the box
around what was actually meshed, like every shape's, so its `tree` coordinates only fix its shape.

### Where things go: say the relation, not the coordinates

- `"place": { "on": "table" }` — rests on whatever part of the table is under it, centered;
  `"at": [dx, dz]` shifts it from the center of the table's box, along the scene's X and Z (not the
  table's own, if it is turned); `"gap"` leaves air.
- `"place": { "on": "ground", "at": [x, z] }` — on the floor at that point. A top-level object given
  neither `position` nor `place` gets this at [0, 0].
- `"place": { "beside": "sofa", "side": "left", "gap": 0.3 }` — next to it on the same level
  (`left` −X, `right` +X, `front` +Z, `back` −Z); `"at": [d]` slides it along that side.
- `"position": [x, y, z]` — the origin (the center of its box) in its parent's space. Remember y is
  the **center**: a 0.7 m leg standing on the floor is at y = 0.35.

Relations are solved by the engine and re-solved whenever what they refer to changes: enlarge the
table and the mug is still on it. Setting `position` drops `place`, and the other way round.
Rows and rings: `{"op":"copy","path":"chair","to":"chair.#","count":5,"around":{"center":[0,0]}}`
(five more, turned to face the same way round) or `"step": [0.5, 0, 0]`.

### Letting things come to rest

`place` puts boxes against boxes. For anything that should lie where shapes meet — fruit in a bowl, a
knife across the edge of a board, one thing leaning on another — put each object roughly where it
should end up, a little above, and let it fall:

```json
{ "op": "settle", "paths": ["orange.1", "orange.2", "orange.3", "orange.4"] }
```

Each drops under gravity onto the real shapes under it (not their boxes), slides and turns with
friction, and stops; the next settles onto it. The answer says how far each fell, how much it turned
and what it rests on, and the scene keeps the result as a plain `position` and `rotation`. It takes
milliseconds. `"drop": 0.02` lifts each first. A thing reported as "still moving when time ran out"
is rolling or balanced: look at it. Walls thinner than 2 mm can be fallen through.

The liquid in a vessel is one operation too: `{"op":"fill","path":"glass/water","container":"glass/body","level":0.7}`
makes it from the vessel's own inside (a `lathe`), a hair smaller, with the surface climbing the wall
at the edge as water does. It is water unless you say otherwise (`"color"`, `"material"`).

### Physics: things that fall, collide and come to rest over time

`settle` is for a still. For motion, give an object `physics` and the scene a duration:

```json
[
  { "op": "add", "path": "ball", "shape": { "kind": "sphere", "radius": 0.03 }, "position": [-0.86, 0.26, 0],
    "physics": { "mass": 0.25, "bounce": 0.3 } },
  { "op": "add", "path": "domino", "shape": { "kind": "box", "size": [0.012, 0.1, 0.05] }, "position": [-0.2, 0.05, 0],
    "physics": {} },
  { "op": "copy", "path": "domino", "to": "domino.#", "count": 11, "step": [0.055, 0, 0] },
  { "op": "render", "duration": 4 }
]
```

- An object with `physics` is a **rigid body**: it and everything below it move as one piece, from
  where the scene puts it at t = 0, under gravity. `{}` is enough.
- **Everything else with a shape is collided with** as it stands: floors, ramps, bowls, walls need
  nothing. A keyframed object without physics is a pusher: bodies get out of its way.
- Fields, all optional: `mass` kg (default: its box at half the density of water) · `bounce` 0–1
  (0.2) · `friction` 0–1 (0.5) · `velocity` [x, y, z] m/s and `spin` [x, y, z] degrees/s at the start ·
  `start` seconds it is held before being let go. `"body": "fixed"` gives a still thing its own
  friction and bounce (ice, a trampoline); `"body": "none"` takes it out of the way of everything.
- `{"op":"world","physics":{"gravity":[0,-9.81,0],"friction":0.5,"bounce":0.2}}` sets gravity and how
  the ground takes a hit.
- Add `force` and `torque` vectors or curves for continuous loads. Set `ccd:true` for fast spherical
  parts. Add `world.physics.joints` to connect bodies to the world, animated targets or one another.
  The [articulated arm](examples/scenes/joints.ops.json) uses a driven hinge, a ball joint and a weld.
- A triangulated surface with `cloth` can drape, bend, catch air or retain enclosed volume.
  Try the [fabric drop](examples/scenes/drape.ops.json). See [PHYSICS.md](PHYSICS.md) for units, pin
  selectors, pressure, solver controls, inspectable diagnostics and checkpoint replay.

It is not a recording: the document holds only what the bodies are and how they start, and the same
arithmetic gives the same motion every time, on every command. **Read what happens instead of
rendering it** — every `sw do` and `sw describe` ends with a line a body:

```
physics over 4 s · 14 bodies · gravity (0, -9.81, 0)
  ball      0.25 kg · first touches ramp at 0.05 s · top speed 1.64 m/s · still moving at the end: 0.05 m/s, center (-0.172, 0.03, 0.045)
  domino.12 0.03 kg · top speed 1.06 m/s · at rest from 2.31 s on domino.11, ground, center (0.464, 0.006, 0), 7.4 cm from its start, turned 90°
```

A body that will flicker says so: `SHAKES in place for 2 s: up to 1.5 cm back and forth in half a
second (from 2 s)`, and it is a warning under issues when it lasts a second or more. That is measured
from the motion itself (steps that undo the step before, while the thing stays where it is), because
a tremble of a millimeter cannot be seen in a contact sheet and is obvious in the film. No line, no
flicker.

So "did the last domino fall?", "does the ball reach the cup?", "is four seconds enough?" are answered
by the text; change a mass, a position or the duration and read again. Then `sw sheet FILE` to see
it and `sw render FILE -o out.mp4` to keep it. A camera whose target is a body follows it.

For a **still of things where they fell** (a spilled box, a heap of coins, toppled blocks), run the
physics and keep the result: `{"op":"bake","at":3}` writes every body's position and rotation at
that moment into the document and removes their `physics` (`"paths"` for some of them only).

For collisions a box is a plain box: rounded edges (`radius`) and cushioned faces are drawn but not
felt. Discrete contacts can miss thin walls at speed. A spherical part supports swept contact with
`ccd`. Other round shapes have faceted collision geometry. For tall stacks increase the solver
iterations and inspect the measured shaking. A rigid body cannot be keyframed or sit inside another
body. Cloth receives contact from rigid bodies. Set `cloth.twoWay:true` to apply contact and
attachment reactions back to them. A rope joint limits the distance between two anchors. To give the rope a shape, connect a sequence of short visible links.

### Materials, light, cameras

- `"material"`: a preset (`plastic` `matte` `metal` `chrome` `rubber` `glossy` `glass`), a material of
  the scene (`{"op":"material","name":"oak","base":"matte","color":"#8a5a2b","roughness":0.6}` —
  change it once, every object wearing it changes), or written in place
  (`{"color":"#fff3d6","emissive":[9,7.5,5]}`: gives off light; path-traced, it lights the scene).
  `"color"` on the object goes over the material's. `roughness` 0 (mirror) to 1 (chalk), `metallic` 0 or 1,
  `transmission` 0 to 1 (clear; path tracer), `ior` (water 1.33, glass 1.5).
- **Light through thin things**: `"translucency": 0.5` on a material lets that share of the light
  falling on one side of a `sheet` light the other, colored by the surface — a leaf or petal against
  the sun (0.4–0.6), paper (0.3), a lampshade (0.5–0.8), thin cloth. Without it, a leaf seen from its
  shaded side is nearly black. It is for surfaces with no thickness; both renderers show it.
- **Glass and water**: `"material":"glass","color":"#ffffff"`. The color tints light every time it crosses a
  surface, so anything but white goes grey-green through a tumbler's walls; tint only on purpose and
  barely (`#f4fffb`). Water in a glass: use the `fill` operation. (Made by hand it is a second object
  inside the glass with `ior: 1.33`, the size of the inside or up to half a millimeter smaller, never
  larger — water that reaches into the glass wall renders as broken patches.) Glass shows what is behind and under it, bent: against a
  plain pale wall it looks milky however well it is made, so give it something with edges to bend
  (a tile joint, the board, a shadow line), let the sun cross it, and keep it near the focus distance. A scene with
  glass is traced with 16 bounces instead of 6 by itself; a dark glass means more are needed
  (`{"op":"render","bounces":24}`).
- **Pictures on surfaces**: `"image": "oak.jpg"` on a material lays a picture file (beside the scene)
  over the surface: real wood, stone, fabric, paper, a label. `"imageSize"` is how many meters one
  repeat covers (a number, or [across, up]); `"imageBump"` raises relief from its light and dark
  (0.0005 for wood grain). By default it is laid on from all sides in meters, so it fits any shape
  without stretching (`"imageMap": "box"`); `"uv"` wraps it by the shape's own coordinates, for a
  label round a can or a page (`imageSize` is then the share of the surface one repeat covers).
  The picture multiplies `color`; leave color out to show it as it is. Use pictures that repeat
  without a visible edge. Run `sw textures room.scene.json` to inspect source sizes, mip levels and
  memory. [Texture sets](TRANSPORT.md#resident-texture-pages) support rectangular maps, UDIMs,
  a per-material resolution policy and true displacement for silhouettes. In a `shader`, `material_image(pt)`
  reads the picture and `material_surface(pt, base)` is the surface wearing it, to build on.
- **Light inside things**: `"scatter": 0.01` lets light go into a closed body, wander and come out
  elsewhere, as it does in wax, marble, fruit, milk and skin: the value is how far it travels inside
  between changes of direction, in meters (0.002–0.005 fruit flesh and skin, 0.01 wax and marble,
  0.03 cloudy glass). Thin parts and edges glow when lit from behind. Path tracer only.
- **Patterns** — wood grain, speckle, glaze, peel: `"shader"` on a material is WGSL that changes the
  surface per point. Flat color is what makes a render look like a diagram; use this for every
  natural material.

  ```wgsl
  fn surface(pt: SurfacePoint, base: Surface) -> Surface {
      var s = base;                                   // color, roughness, metallic, emissive, normal
      let rings = sin(pt.local.z * 90.0 + noise3(pt.local * vec3f(3.0, 40.0, 40.0)) * 2.0);
      s.color = base.color * mix(0.75, 1.05, 0.5 + 0.5 * rings);
      s.roughness = mix(0.5, 0.35, 0.5 + 0.5 * rings);
      return s;
  }
  ```

  What `surface` is given and returns:

  ```wgsl
  struct SurfacePoint { world: vec3f, local: vec3f, normal: vec3f, uv: vec2f, time: f32, view: vec3f }
  struct Surface { color: vec3f, metallic: f32, roughness: f32, emissive: vec3f, normal: vec3f, opacity: f32, transmission: f32, ior: f32 }
  ```

  `pt.local` is meters in the object's own space, before its `scale` (the pattern turns, moves and
  stretches with the object); `pt.world` is meters in the scene; `pt.view` points from the surface to
  the camera; normals are in the scene's space; `color` is linear RGB. On a `sheet`, `pt.local` is the
  bent surface measured from the middle of its box, so use `pt.uv` for veins and bevels: `uv.x` runs
  across (0.5 is the midline when the outline spans x = 0), `uv.y` along the length from the stem end.
  The string may define other functions, constants and structs beside `surface`; they belong to that
  material alone, so two materials may each have a `height()`. Available in every shader, from
  `lib/std.wgsl`: `noise3(p)`, `fbm3(p, octaves)`, `noise2`, `fbm2`, `hash31(p)`, and
  `bump(normal, gradient, strength)`, which tilts the normal by the slope of a height field — pores,
  dents, ridges and brushed streaks without geometry:

  ```wgsl
  fn height(p: vec3f) -> f32 { return fbm3(p * 500.0, 3); }
  fn surface(pt: SurfacePoint, base: Surface) -> Surface {
      var s = base; let p = pt.local; let e = 0.0004; let h = height(p);
      let g = vec3f(height(p + vec3f(e, 0.0, 0.0)) - h, height(p + vec3f(0.0, e, 0.0)) - h, height(p + vec3f(0.0, 0.0, e)) - h) / e;
      s.normal = bump(s.normal, object_turn * g, 0.0004);            // orange peel (object_turn: the object's own turn, so the dents turn with it)
      s.color = base.color * (0.9 + 0.2 * hash31(object_origin * 91.0));   // each copy a little different
      return s;
  }
  ```

  `object_origin` (the object's place in the scene) is readable in every shader: hash it for
  variation between copies wearing one material. `object_turn` takes a direction in `pt.local` to the
  scene's space; a gradient found in `pt.local` must go through it before `bump`, or dents on a turned
  object are lit from the wrong side. Keep detail larger than a pixel at the distance it is
  seen and contrast low. In JSON the code is one string with `\n` for line ends: write the operations
  with a script when there are several.
- `{"op":"world","lighting":"soft","sun":{"azimuth":-40,"elevation":50},"ground":{"color":"#c9c4ba"},"background":"#20242b"}`
  — lighting presets `studio` `soft` `sunset` `night`. The ground at y = 0 catches shadows
  unseen unless given a color; `false` removes it. A visible ground is `{ "color", "roughness" }` or
  `{ "material": NAME }` (a preset or one of the scene's; a material's `shader` is not drawn on it —
  for a patterned floor add a `plane` or `box`).
  `sun`: `azimuth` and `elevation` say where the light comes FROM, with the camera's convention
  (0 front, 90 right, −90 left; elevation 10–25 is low morning or evening light), `intensity`, `color`
  (`"#ffd9a8"` warm), `size` in degrees (path tracer: 0.5 a crisp sun, 3–6 hazy soft shadows).
  `ambient`: `{ "sky", "ground", "intensity" }`, the light from everywhere else — lower `intensity` for
  contrast. `{"op":"render","exposure":1.3}` brightens the whole picture.
- `{"op":"camera","name":"main","target":"table","azimuth":30,"elevation":20,"fill":0.7}` — an orbit
  camera: what it looks at (a path, a list of paths, a point; default everything), from which side
  (0 front, 90 right, 180 behind), how high, and how much of the frame the target fills (or
  `distance` in meters). Or `{"position":[2,1.6,3],"lookAt":"table"}`. `fov` is the vertical angle
  in degrees (35; 25–30 for a product or still life, 50+ for a room). Depth of field (path tracer):
  `blur` is how blurred the far background is, as a share of the frame height (0.01 subtle, 0.03
  clear, 0.05 strong) — or `aperture`, an f-number, for scenes at real room scale; `focus` is an
  object's path or meters from the camera (default: the target). Everything off that distance goes
  soft, in front of it as well as behind: focus on what the picture is about, and keep `blur` at
  0.01 or below when things at several distances must all read.
  `{"op":"render","camera":"main"}` chooses the one pictures use.

### A picture that looks like a photograph

`{"op":"render","engine":"pathtrace","samples":64}`: `samples` is light paths per pixel (64 by
default: a clean draft; 256–1024 for a final). Time grows with samples, pixels and glass: a small
scene is about a second at 960×540, a furnished one 15–100 s at 1920×1080. Draft with
`sw view --pathtrace --size 960x540`, and render the final once. What makes the difference, in order:
a `shader` pattern on every natural material; one low, warm, soft `sun` with lowered `ambient`; a real
surrounding (walls, a window frame casting shadow) instead of an empty ground; a long lens
(`fov` 25–30) close to the subject with a little `blur`; rounded edges (`radius`) on every box.
`{"op":"render","lens":{"vignette":0.3,"grain":0.1,"bloom":0.2}}` adds what a camera adds: darker
corners, sensor grain, light bleeding round the brightest things. A little of each is the last
step from render to photograph; it is left off diagnostic views (`--look`, `--clay`).
`sw view` says how long a path-traced picture will take before it starts, when that is more than a
few seconds. Path-traced pictures are denoised; grain that remains needs more `samples`. `background` is only the
color behind the picture: it gives no light and is not what glass and metal reflect — that is the
lighting preset's sky, colored by `ambient`. `sun.intensity` and `ambient.intensity` multiply the
preset's own (1 leaves it as it is). Things nobody models and every photograph has: a few crumbs,
a mark on the wall, objects not quite parallel, a little wear on edges.
Plants: leaves are `sheet` shapes with `fold`, `curl` and `translucency`, each a little different,
and the sun placed so that some are seen against it.
Shadows of glass and of translucent leaves are tinted, not black. For a photographed sky or room, use an equirectangular `world.environment.image`. See [Light and materials](LIGHTING.md) for HDR lighting, height fields and volume density.

### Motion

`position`, `rotation`, `scale`, `visible` and material numbers take keyframes in place of a value:
`{"keys": [[0, [0,0,0]], [2, [0,360,0], "inOutCubic"]]}` — `[time, value, ease]`. Children follow
moving parents to any depth (a blade on a hub on a post). Set a length with
`{"op":"render","duration":4}`; then `sw render room.scene.json -o room.mp4`,
`sw sheet room.scene.json` and `sw check room.scene.json` (which watches every frame for objects
passing through each other). Relations (`place`) are solved at t = 0.
For motion that follows from gravity and collisions rather than from keyframes, see Physics above:
the two mix (a keyframed paddle hits a ball that has `physics`).

### What the checks say, and what to do

| message | meaning | fix |
|---|---|---|
| floats N above X, touching nothing | its box touches no other object and not the ground | `place: {"on": …}`, or `check: false` for a hanging lamp |
| passes N into X | the surface of one is inside the other (measured on their real shapes) | move one, or `settle` it; `check: false` for a part meant to sit inside another |
| reaches N below the ground | part of it is under y = 0 | raise it, or `{"op":"world","ground":false}` |
| is N across. Sizes are meters | built in centimeters or millimeters | divide by 100 or 1000 |
| camera C cannot see the middle of X: Y is in the way | a straight line from the camera to X hits Y | change `azimuth`/`elevation`, or move Y |
| camera C holds only N% of what it looks at | too close | raise `distance`, or use `fill` |
| keyframed but render.duration is 0 | a still shows only t = 0 | `{"op":"render","duration":4}` |

Balls, cylinders, cones, rings and lathed shapes are boxed as round things, and solids as they are
meshed, so `on` rests them properly however they are turned. The pass-through check measures real
surfaces; the "floats" check still goes by boxes, so a ball resting deep in a bowl counts as
touching it, and a thing beside a curved one may count as touching when there is a gap.

Parts of one top-level object are never checked against each other (a blade in its handle, leaves on
a stem, oranges under `bowl/`), so `check: false` is rarely needed: keep it for the few objects that
are meant to hang in the air or sit inside another top-level object (water in a glass that is its own
object, a room's walls around everything). Switching checks off wholesale throws away the report that
catches a floating or sunk object.

`--hide room/ceiling,room/wall.front` leaves objects out of one picture without changing the scene:
use it to look into a room from above or through a wall (`sw view … --looks top,front --hide room/ceiling`).

To rebuild a scene from its operations file: `sw new room.scene.json --force`, then `sw do room.scene.json -f ops.json`.
On a large batch `sw do` lists the first 40 objects it touched and then any new issue; its last line
is always `scene: no issues` or `scene: N issues open`.

### A scene inside a film

```ts
import { over, place, text, vector, video } from "scenewright/std";
import { world } from "scenewright/world";

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const room = world("./room.scene.json", { camera: "door" });   // clear where nothing is: composite it over anything
  return over(room, vector([place(text("Open plan", { size: 96, weight: 800 }), "bottom-left")]));
});
```

Scene documents support static instance sets and geometry modifiers. Film scripts add
animated `displace` kernels, custom simulations and Gaussian splats.

# Writing films

You write one TypeScript file. It builds a graph of nodes and default-exports `video(...)`.
The script runs once; the engine evaluates the graph on the GPU for every frame.

```ts
import { audio, clip, column, fadeUp, fit, over, place, shadow, text, vector, video } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 5 }, () => {
  const footage = fit(clip("./media/broll.mp4", { trim: [1, 6] }), "cover");
  audio("./media/music.m4a", { volume: 0.6, fadeOut: 1 });

  const titles = vector([
    place(column([
      text("Ship faster", { size: 130, weight: 800, ...fadeUp(0.3) }),
      text("now in beta", { size: 48, color: "#ffd9a8", ...fadeUp(0.7) }),
    ], { gap: 20 }), "center"),
  ], { id: "titles" });

  return over(footage, shadow(titles), { id: "final" });   // the returned node is the picture
});
```

**Import everything from `"scenewright/std"`.** It contains the whole API. (`"scenewright"` alone is the small core
that std is written on; you never need to import from it.)

## The loop: check → look → render

```bash
sw check   film.ts                        # types, script, kernels, sampled frames, layout rules, sound
sw sheet   film.ts -o sheet.png           # 8 evenly spaced frames in ONE captioned image (--count 12, or --times 0,1.5,3;
                                          #   --from 4 --to 6 for one scene or a transition; --tile 960 --cols 2 for bigger tiles)
sw inspect film.ts --at 2.5               # every text, shape and 3D object at that moment: box, center, opacity, size
sw frame   film.ts --at 2.5 -o f.png      # one frame as a PNG   (add --node ID to see any intermediate node;
                                          #   -o f.pfm writes the exact linear values as floats)
sw stats   film.ts --at 2.5               # the frame as numbers (--region x,y,w,h for part of it)
sw probe   film.ts --at 2.5 --pixel 960,540   # value at a pixel in every node + the source line that made each
sw audio   film.ts                        # the soundtrack as numbers: tracks, loudness per second, clipping
sw graph   film.ts                        # the nodes, what each reads, where each was created
sw profile film.ts --at 2.5               # milliseconds per node
sw table   film.ts --node ID --at 2.5     # a buffer as numbers: each field's range, mean, NaNs, and rows (simulations)
sw doc     scenewright/std [name]         # the library's functions with their documentation (also packages, .ts files)
sw test    packages/NAME                  # a package's golden-frame tests
sw serve   film.ts                        # keep the film open: a live viewport in the browser + a JSON API (see "Live session")
sw override film.ts [id key=value …]      # change something by id without editing the script (see "Live session")
sw web     film.ts -o out/web             # export a folder a browser plays by itself (WebGPU)
sw fonts   [filter]                       # font families text() can use
sw render  film.ts -o film.mp4            # the video   (--quality draft for speed, high for the cleanest dark gradients;
                                          #   --scale 0.5 for a half-size preview)
```

Run `sw check` after every edit: it is fast and its messages name the file, line and fix. Its last line is
`ok — no warnings`, `ok, but with N warning(s)`, or a failure (`--strict` makes warnings fail too).
Then look with `sw sheet` (one image shows the whole timeline) and `sw inspect` (exact boxes, no guessing).
`frame`, `sheet`, `stats` and `render` accept `--scale 0.5` while iterating; layout does not change with scale.

`sw check` warns when text is cut off by the frame, overlaps other text, is too small, has low contrast against
what is actually behind it, or is on screen too briefly to read. Treat those as bugs to fix.

## Conventions

- Time is in **seconds**. Positions are **video pixels**, origin top-left, y down.
- Nodes run in creation order and may only read nodes created before them.
- Give `id`s to nodes and items you care about; every report uses them.
- Colors: hex strings (`"#ff8a3d"`, `"#ff8a3dcc"` with alpha) for text and shapes.
  Inside kernels everything is **linear light** (see Kernels).

## Text and shapes

`vector(items, { id })` makes a transparent layer. Composite it with `over(picture, layer)`.

```ts
text("Title", { size: 96, weight: 700, color: "#ffffff", font: "Georgia", maxWidth: 900, lineHeight: 1.15,
                letterSpacing: 2, align: "center" })
rect({ size: [400, 200], radius: 24, color: "#1b2a4a", stroke: { color: "#ffffff", width: 3 } })
ellipse({ size: [120, 120], color: "#ff5a36" })
line([100, 500], [900, 500], { color: "#ffffff", width: 4 })
path("M 0 0 C 50 -80 150 -80 200 0", { stroke: { color: "#ffd9a8", width: 5 }, at: [860, 600] })
group([a, b, c], { opacity: …, offset: … })        // moves, scales and fades as one
```

Every item takes: `at: [x, y]`, `anchor` (which point of the item sits at `at`: `"top-left"` default, `"center"`,
`"bottom-right"`, …), and the animatable `offset: [dx, dy]`, `scale` (a number, or `[sx, sy]`), `rotate` (degrees),
`opacity`, `color`. Scale and rotation pivot on the anchor: a bar grows upward with
`rect({ size: [80, 300], anchor: "bottom", scale: key([0, [1, 0]], [0.8, [1, 1], "outCubic"]) })`.
Shapes also take `fill: false`, `stroke`, and `draw` (0–1: animate to draw the outline on).

### Layout: describe it, do not compute it

Items are plain data; layout helpers return positioned **copies** (keep the returned value — the original is
unchanged, and `boxOf()` of the copy is where it ended up).

```ts
place(item, "center")                 // also "top-left", "top", "bottom-right", … — inside the safe area (5% margin)
place(item, "bottom-left", { margin: 80 })
place(item, [960, 300], { anchor: "center" })      // exact position
below(ref, item, { gap: 24, align: "center" })     // also above(), rightOf(), leftOf()
column([a, b, c], { gap: 20, align: "left" })      // stacks top to bottom → one group; row() goes left to right
boxOf(item)                           // { x, y, width, height } of an item where it currently sits
childBoxes(group)                     // the boxes of a row()/column()/group()'s children, e.g. to draw arrows between them
safeArea(60)                          // the frame minus a margin, as a box:  place(item, "top", { in: safeArea(120) })
```

`row()`, `column()` and `group()` also take item options, so a whole block can enter as one:
`column([a, b], { gap: 12, ...fadeUp(0.5) })`.

Plates, buttons, lower thirds — `card(content, { padding, radius, color })` sizes a plate to its content:
```ts
const lowerThird = place(card(
  column([text("Ada Lovelace", { size: 54, weight: 700 }), text("Engineer", { size: 30 })], { gap: 8, align: "left" }),
  { color: "#0b1020d9", ...fadeUp(0.5) }), "bottom-left");
const button = card(text("Start free", { size: 44, weight: 700, color: "#0b1020" }), { color: "#7cf2c8", radius: 60, padding: [56, 28] });
const underline = line([boxOf(placedButton).x, 900], [boxOf(placedButton).x + boxOf(placedButton).width, 900], { draw: key([1, 0], [1.6, 1]) });
```
To center something inside any box: `place(item, "center", { in: boxOf(other) })`.

More item builders:
- `words(str, { size, align: "center", each: (i) => fadeUp(0.2 + i * 0.08) })` — one item per word, for staggered
  entrances and per-word colors (`each` may return `color` too). Lines are left-aligned unless you pass `align`;
  `"\n"` in the string forces a line break, `maxWidth` wraps.
- `counter(0, 98, { start: 0.5, duration: 1.5, format: (v) => Math.round(v) + "%" })` — appears at `start`, counts,
  then holds its final value.
- `arrow(from, to, { bend: 120, draw: key([1, 0], [1.8, 1]) })` — `bend` arcs it around whatever lies between.

Fonts: the default is the system sans-serif. `font: "Georgia"` picks an installed family (`sw fonts`);
`const f = loadFont("./Brand.ttf")` loads a file. `measure(str, style)` returns `{ width, height }`.

## Time

```ts
key([0, 0], [1.5, 1, "outCubic"])                 // [time, value, ease?]; holds before the first and after the last key
key([0, [0, 40]], [0.6, [0, 0], "outCubic"])      // vectors interpolate per component
loop(key([0, 0], [2, 360]), "repeat")             // or "pingpong"
```
The ease on a key shapes the segment that **arrives** at it. Eases: `linear`, `step`, `spring`, and
`in|out|inOut` + `Quad|Cubic|Quart|Quint|Sine|Expo|Circ|Back|Elastic|Bounce`, or a bezier `[x1, y1, x2, y2]`.
Anything animatable accepts a number, an array, or keyframes.

Presets to spread into an item: `...fadeUp(start)`, `...fadeIn(start)`, `...fadeInOut(start, end)`, `...pop(start)`.
They are just `{ opacity, offset, scale }` keyframes, so they also work on `group()`, `card()`, `row()` and `inset()`.

### Scenes

Inside a scene, **time 0 is the scene's start**: keyframes, presets, clip starts and kernel `t` are all local.
Everything created inside only exists for the scene's duration. Outside any scene — directly in the `video()`
build function — times are plain video time.

```ts
import { sequence, sequenceTimes, type SceneSpec } from "scenewright/std";

const scenes: SceneSpec[] = [
  { duration: 3,   build: () => over(background(), vector([place(text("One", { ...fadeUp(0.2) }), "center")])) },
  { duration: 4,   build: demoScene,  transition: "slide-left" },                     // how it REPLACES the previous scene
  { duration: 2.5, build: outroScene, transition: { type: "fade", duration: 0.8 } },
];
const total = sequenceTimes(scenes).duration;      // = sum of durations − sum of transition durations
export default video({ size: [1920, 1080], duration: total }, () => sequence(scenes));
```
Transitions: `"cut"` (default), `"fade"`, `"zoom"`, `"wipe-left|right|up|down"`, `"slide-left|right|up|down"`.
The direction is the way the picture moves: `"slide-left"` pushes the old scene off to the left.
A scene's `duration` includes the transition into it: the incoming scene starts while the previous one is still
finishing, and both are on screen for the transition's length (0.5 s unless you set it).
`sequenceTimes(scenes).starts` gives each scene's start, for timing music or captions against the cut.
To put something over every scene (a progress line, a logo), `over()` it on top of the `sequence()` result.
For one scene on its own clock: `scene(start, duration, build)`.

## Footage, pictures and sound

```ts
const info = probe("./media/interview.mp4");      // { duration, width, height, fps, hasAudio }
const c = clip("./media/interview.mp4", { trim: [12, 18], start: 0.5, speed: 1, volume: 0.8 });
c.duration; c.start; c.end;                        // where it sits on the current scene's timeline
```
- A clip is a texture at the file's own size. Put it in the frame with
  `fit(c, "cover")` (fill, cropping), `fit(c, "contain")` (letterbox), or
  `inset(c, { at: [1840, 80], anchor: "top-right", width: 480, radius: 24 })` (picture-in-picture; then `over()` it).
- `trim: [from, to]` is in source seconds; `speed: 0.5` is slow motion; `loop: true` repeats; `hold: true` keeps
  the last frame; `muted: true` drops its sound. Outside its time span a clip is transparent.
- `at:` (advanced) is the source time to show as a signal: `at: 3.2` freezes a frame, keyframes ramp or reverse.
- `picture("./logo.png")` is the same for PNG/JPEG/WebP (alpha is kept): a texture at the file's own size, stretched
  to the frame if you composite it directly. For a logo, size and place it:
  `over(base, inset(picture("./logo.png"), { at: [960, 200], anchor: "center", width: 220 }))`.
- `audio("./music.m4a", { start, trim, volume, fadeIn, fadeOut, loop, duration })`. A sound longer than the
  video simply ends with the video, and `fadeOut` always finishes where the sound actually ends — no need to pass
  `duration`. `volume` is a plain gain (0.5 ≈ −6 dB) and takes keyframes:
  duck music under speech with `volume: key([0, 0.8], [3, 0.8], [3.5, 0.25], [9, 0.25], [9.5, 0.8])`.
- A sound shorter than the video leaves silence at the end (`sw check` warns): add `loop: true`. Call `audio()`
  outside the scenes for music under the whole film; inside a scene its `start` counts from the scene's start.
- A clip's own sound joins the soundtrack automatically, for exactly the time the clip is on screen (with a short
  fade at each end). A track longer than the video is cut at the end.
  `sw audio film.ts` shows the mix; keep the peak under 0 dB.

## 3D

`stage(objects, options)` renders 3D objects to a texture, transparent where there is nothing —
so it composites like any other picture: `over(backdrop, shot)`, then titles on top.

```ts
import { beside, box, cylinder, key, onTopOf, orbit, over, place, rgb, solid, sphere, stage, text, vector, video } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const plinth  = cylinder({ id: "plinth", radius: 1.2, height: 0.2, color: "#e9e4dc", material: "matte" });
  const product = onTopOf(plinth, box({ id: "product", size: [0.9, 1.5, 0.9], radius: 0.08, color: "#ff5a36", material: "glossy",
    rotate: key([0, [0, 0, 0]], [6, [0, 180, 0], "inOutSine"]) }));          // a turntable spin
  const ball    = beside(plinth, sphere({ id: "ball", radius: 0.3, material: "chrome" }), "right", { gap: 0.2 });

  const shot = stage([plinth, product, ball], {
    id: "shot",
    camera: orbit({ target: product, azimuth: key([0, 15], [6, 40]), elevation: 14, fill: 0.5 }),
  });
  const titles = vector([place(text("Model One", { size: 96, weight: 800 }), "bottom-left")], { id: "titles" });
  return over(over(solid(rgb("#1a2030")), shot), titles, { id: "final" });
});
```

**Space.** Meters. **+Y is up**, +X is right, +Z points toward the default camera. The floor is y = 0.
Angles are degrees.

**Objects** — each rests on the floor at the origin unless you say otherwise:

| | size options |
|---|---|
| `box` | `size: [w, h, d]` or one number; `radius` rounds the edges; `soft` (0–1) swells the faces like stuffing under cloth — 0.1–0.4 for upholstery, 0.6–1 for a pillow (it still measures `size`). Anything sewn or stuffed looks carved without it |
| `sphere` | `radius` |
| `cylinder`, `cone` | `radius`, `height` |
| `torus` | `radius`, `tube` — lies flat; `rotate: [90, 0, 0]` stands it up |
| `sheet` | `size: [w, d]` flat on the floor; `cells` subdivides it for `displace` |
| `lathe` | `profile: [[radius, height], …]` turned around the vertical axis: vases, bottles, bowls, lamp shades. Go up the outside and back down the inside for a hollow vessel. Like every object it rests on the floor unless placed: profile heights are measured from its own bottom, so lift a shade with `offset: [0, 1.3, 0]` |
| `model("./media/x.glb", { height })` | a .glb/.gltf file; **always give `height`** (files come in any unit). Geometry and material colors are used; textures and animations in the file are not. `color`/`material` override the file's materials |
| `shape(customMesh({ positions, indices }), { position })` | your own triangles, counter-clockwise seen from the outside (inside out, a closed shape looks lit from the wrong side). Like every object it rests on the floor unless placed; `position` puts the middle of its box there — to keep the coordinates you built in, pass the middle of your points' box |

Options every object takes: `id`, `color`, `material` (`"plastic"` default, `"matte"`, `"glossy"`, `"rubber"`, `"metal"`,
`"chrome"`, and `"glass"`, which is clear only in the path tracer below), `roughness`, `metallic`,
`emissive: [r, g, b]`, `castShadow`, and the animatable
`offset: [dx, dy, dz]`, `rotate: [x°, y°, z°]` (y = turn about the vertical axis), `scale` (number or `[x, y, z]`).

- **Entrances:** spread a preset into the object, like `fadeUp` for text: `box({ …, ...growUp(0.5) })` rises out of
  the floor from 0.5 s; `...dropIn(2.4)` appears at 2.4 s, falls and settles with a bounce
  (`dropIn(2.4, { height: 3, duration: 0.8 })`). Both keep the object hidden until they start.
- **By hand:** 3D objects are solid, so there is no opacity — `visible: key([0, 0], [2.5, 1, "step"])` shows an object
  from 2.5 s (keyframes hold their first value before the first key, so an un-hidden object sits in its start pose).
  `pivot: "base"` makes `scale` and `rotate` act about the bottom center instead of the middle.
- **Glow:** `emissive` is linear light; values well above 1 (`[8, 5, 2]`) read as a light source and the stage adds a
  soft halo around them (`glow: false` on the stage turns it off, `glow: { strength, radius }` tunes it).
- **One thing from several shapes:** `group3d([stem, cup], { id: "trophy", … })` welds placed pieces into ONE object
  that moves, turns, hides, is labelled and is checked as a unit. Place the pieces relative to each other first;
  animate the group, not the pieces.

```ts
const stem   = cone({ radius: 0.16, height: 0.42, color: "#e8b84a", material: "metal" });
const cup    = onTopOf(stem, sphere({ radius: 0.24, color: "#e8b84a", material: "metal" }));
const trophy = onTopOf(block, group3d([stem, cup], {
  id: "trophy", ...dropIn(2),                                            // appears at 2 s and drops onto the block
  rotate: key([2.8, [0, 0, 0]], [8, [0, 360, 0]]),
}));
```

A piece of a group keeps its own `surface()` shader (wood grain on the legs, fabric on the seat); inside it,
`pt.local` is in the group's coordinates. Shape hooks (`displace`, `scatter`) cannot be kept inside a group.

### Elements: 3D things made in their own file

An element is a 3D thing — a chair, a lamp, a ball — made in its own file and placed by any film, as many
times as it likes. This is how the work of one scene is split: one person or agent per element, at the same
time, then one script places them all.

```ts
// elements/chair.ts — built in its OWN space: resting on y = 0, centered on x = 0 and z = 0, front toward +Z
import { box, element, group3d } from "scenewright/std";
export default element({ name: "chair", size: [0.46, 0.95, 0.46], about: "wooden chair; `seat` sets the seat color" },
  (o: { seat?: string }) => {
    const leg = (x: number, z: number) => box({ size: [0.05, 0.45, 0.05], position: [x, 0.225, z], color: "#7a4a24" });
    return [leg(-0.2, -0.2), leg(0.2, -0.2), leg(-0.2, 0.2), leg(0.2, 0.2),
      box({ size: [0.46, 0.05, 0.46], position: [0, 0.475, 0], color: o.seat ?? "#8b5a2b" }),
      box({ size: [0.46, 0.45, 0.05], position: [0, 0.725, -0.205], color: "#8b5a2b" })];
  });

// room.ts
import chair from "./elements/chair.ts";
const left  = chair({ id: "chair-left", on: [-0.6, 0], rotate: [0, 25, 0] });
const right = chair({ id: "chair-right", on: [0.6, 0], seat: "#2f5d8a" });
stage([left, right, beside(right, sphere({ id: "ball", radius: 0.2 }), "right")], { … });
```

- **The promise** an element makes in `element({ name, size, about })`: `size` is its real
  `[width, height, depth]` in meters (within 5% plus 5 mm, or `tolerance` in place of the 5% — so a 10 cm cup may be 1 cm off); built in its own space it rests on y = 0, is centered on x = z = 0 and its
  front faces +Z. `about` is one line for whoever places it, including what its own options do.
- **A copy** is made by calling the element: placement options (`id`, `on`, `position`, `offset`, `rotate`,
  `scale`, `visible`, `pivot`, …) place and animate it like any object; everything else is passed to the
  element's build function (`seat` above). Copies need no ids of their own (`chair1`, `chair2`), but give one to
  anything a label follows or a camera targets.
- The build returns one object or a list. The pieces are welded into one object (see `group3d`): each keeps its
  color, material and `surface()` shader; the copy moves and animates as one, so pieces must be still.
- **Check an element alone**: `sw check elements/chair.ts`. A file whose default export is an element plays as a
  4-second turntable at 30 fps, whatever the film's settings: the element turns once beside a grey reference cube (1 m, or 10 cm or 1 cm for small
  things), with its declared and built size written above. Look with
  `sw sheet elements/chair.ts --times 0,1,2,3` — front, +x side, back, −x side. Check that the front is the front:
  nothing can test that for you.
- `sw check` reports any copy that breaks the promise — wrong size (and whether it was built in centimeters),
  not resting on y = 0, not centered — on the element's file and on every film that uses it.
- An element's file must not call `video()`. Importing a file that makes a whole film into another film is
  refused, with the name of that file.

**Placement — say where, do not compute coordinates:**

- `on: [x, z]` rests it on the floor there (the bottom touches y = 0 automatically).
- `onTopOf(ref, obj)` rests it on another object (`{ at: [dx, dz] }` shifts it off-center).
- `beside(ref, obj, "right" | "left" | "front" | "back", { gap })` puts it next to another, on the same level.
- `position: [x, y, z]` places the **center** — only for things that float.
- `bounds3(obj)` → `{ min, max, center, size }` when you do need numbers.

Placement helpers return a new object: use the returned value (`const b = beside(a, box(...), "right")`) everywhere
afterwards — in the stage's list, as a camera target, in `follow`. They place by the rest pose: keyframed `offset`,
`rotate` and `scale` are ignored (a keyframed scale counts as 1), so animate freely after placing.

**Camera** — `orbit({ target, azimuth, elevation, fill })`:

- `target`: an object, an array of objects (frames them all), or a point `[x, y, z]`. Default: everything.
  A point can be keyframed so the camera pans or travels — then give `distance` too. A forward dolly:
  `target: key([0, [0, 1.4, 0]], [5, [0, 1.4, -8]]), distance: 6, azimuth: 0` (the camera stays 6 m behind the point it looks at).
- `azimuth`: 0 = from the front, 90 = from the right, 180 = from behind. `elevation`: 0 = eye level, 90 = straight down.
- `fill`: how much of the frame the target's bounding box spans — of the height for a tall target, of the width for a
  wide one (0.6 = 60%). The engine works out the distance; with a moving camera it uses the tightest moment, so the
  target never exceeds `fill`. To make the hero bigger, target the hero alone, not the hero plus its plinth.
  Or give `distance` in meters yourself (do that for landscapes and seas). `fov` defaults to 35°.
- Everything except `target` and `fill` can be keyframed: `azimuth: key([0, -20], [6, 30, "inOutSine"])`.
  A full turn is `key([0, 0], [8, 360])`. Check a wide sweep with `sw sheet`: objects line up behind each other.
- `sw inspect` prints each object's on-screen box, so framing can be tuned by numbers.

**Light and floor** — `lighting: "studio"` (default) | `"soft"` | `"sunset"` | `"night"`;
`sun: { azimuth, elevation, intensity, color }` moves the main light (the direction it comes FROM, same angles as the
camera: a sun at the camera's azimuth lights what the camera sees; one 180° away backlights it). The default floor is invisible and only catches
shadows, which is what you want over a 2D backdrop. `ground: { color }` shows a real floor that fades out with
distance; `ground: false` removes it (for a landscape, or things floating in space). `shadows: false` turns shadows off.
`ambient: { sky: "#334466", ground: "#221a10", intensity: 0.6 }` overrides the light that comes from everywhere else.
Shadows are sharpest when only real casters cast: give a huge sea, floor or backdrop `castShadow: false`.

**Labels that stick to 3D objects.** Any item placed directly in `vector([...])` can follow an object; the engine
projects it every frame, camera moves and all:

```ts
text("96", { size: 44, follow: { stage: shot, object: bar, at: "top" }, anchor: "bottom", offset: [0, -14] })
```

`at` is a point on the object's on-screen box (`"top"`, `"bottom"`, `"left"`, `"right"`, `"center"`, corners).
`anchor` says which point of the label sits there, `offset` nudges it in pixels. Works for `counter`, `card`, groups,
paths. `object` is the object (the placed copy) or its id string; it needs an `id`. The label hides while the object
is hidden. For a turning object the box is the steady one its whole turn sweeps, so labels do not wobble — but its
sides stand off from a narrow or lopsided object (a mug with a handle): prefer `"top"` or `"bottom"` there.
`to` and `offset` are pixels and can push a card out of the frame; `sw check` says so, `sw inspect` shows the boxes.
A label at `"top"` covers whatever is stacked on the object — use `"bottom"` with `anchor: "top"`, or a callout:

```ts
callout("Holds 62°C", { stage: shot, object: mug, at: "right", to: [160, -100], ...fadeIn(1) })
```

`callout` draws a dot on the object, a leader line and a card at its end (`to` = pixels right/down from the dot;
negative = left/up). The content can be a string or any item, e.g. `column([title, detail], { align: "left" })`.
Text over bright 3D surfaces needs a plate: use `card(...)` or `callout(...)`, not bare text.

**Many copies** — `instances: [{ pos: [x, y, z], scale, yaw, tint }, …]` (`scale` is one number per copy) draws thousands of one object in a single
draw (the 1,400 trees of `examples/landscape.ts` render at 100 fps). Build the rows with a loop; `Math.random()` is seeded, so it is repeatable.

**Your own surfaces and shapes** — give any object ``shader: wgsl`…` `` defining any of three functions:

```wgsl
fn surface(pt: SurfacePoint, base: Surface) -> Surface {     // per pixel
    var s = base;                                             // pt: world, local, normal, uv, time
    s.color = mix(vec3f(0.02, 0.2, 0.5), vec3f(0.6, 0.8, 1.0), noise2(pt.world.xz * 2.0 + pt.time));
    s.roughness = 0.15;                                       // also: metallic, emissive, normal, opacity
    return s;
}
fn displace(local: vec3f, normal: vec3f, uv: vec2f, t: f32) -> vec3f {   // per vertex, before rotate/scale
    return local + vec3f(0.0, sin(local.x * 3.0 + t * 2.0) * 0.1, 0.0);
}
fn scatter(pos: vec3f, t: f32) -> vec3f { return pos; }      // per instance: where each copy stands
```

Colors here are linear light. These hooks cannot take `params`; put numbers in with `${value}` in the template, and
use `t` / `pt.time` for motion. What each hook sees:

- `displace` gets the vertex in the object's **local** space (meters from the mesh origin, before scale, rotation
  and position). `scatter` gets each instance's `pos` as written in its row. `surface` gets both `pt.local` and
  `pt.world`, plus `pt.view` (unit vector toward the camera, for fresnel and haze). **Use `pt.local` for anything
  that belongs to the object** (wood grain, speckles, a label): it moves and turns with it. Inside an
  element (or any group3d), it is measured from the **center of the whole element's box**, not from its
  floor point: a number at height 0.5 m on a 1 m tall car is at `pt.local.y = 0` there. `pt.world` is for things the object moves *through* (dust, water
  lines, light from a window): with it, a pattern slides across a moving object.
- In all three, `object_origin` is where this object's origin sits in the world (its position + offset) and
  `camera_eye` is the camera position — so a world-space function is `f(local.xz + object_origin.xz)`.
- Lighting after `displace`: either `normals: "flat"` (derived from the displaced surface; faceted on coarse meshes),
  or compute the normal yourself and set `s.normal` in `surface` (smooth — best for water and terrain).
  Give a displaced `sheet` enough `cells` (100–300).
- `tint` in an instance row multiplies both the color and the `emissive` of that copy. A copy's `scale` and `yaw`
  act about the copy's own origin; `scatter` only decides where that origin goes.
- On a `group3d`, `local` is measured from the group's center and the hook moves every piece alike (a piece's own
  `surface()` is kept; its `displace` or `scatter` is not).
- `s.opacity` below 1 makes the whole stage see-through at that pixel (to what you composite behind it, not to
  objects behind) — useful to fade out the far edge of a sea.

Sharing is how things agree: put one WGSL height function in a string and splice it into several shaders.

```ts
const WAVES = `fn wave_h(p: vec2f, t: f32) -> f32 { return 0.3 * sin(p.x * 0.8 + t) + 0.15 * sin(p.y * 1.7 - t * 1.3); }`;
const sea = sheet({ id: "sea", size: [80, 80], cells: 240, castShadow: false, lint: false, shader: wgsl`${WAVES}
fn displace(local: vec3f, normal: vec3f, uv: vec2f, t: f32) -> vec3f {
    return vec3f(local.x, wave_h(local.xz + object_origin.xz, t), local.z);
}` });
const lanterns = sphere({ id: "lanterns", radius: 0.12, emissive: [6, 3, 1], lint: false, instances: rows, shader: wgsl`${WAVES}
fn scatter(pos: vec3f, t: f32) -> vec3f { return vec3f(pos.x, wave_h(pos.xz + object_origin.xz, t), pos.z); }` });
```

To make a compound object ride such a surface, build it with `group3d` and move the group in `displace`
(`return local + vec3f(0.0, wave_h(object_origin.xz, t), 0.0);`).

**Checking 3D.** `sw inspect film.ts --at 2` prints, for every object: center and size in meters, its box on screen in
pixels, how much of the frame actually shows it (after occlusion), its distance, and whether it is in view — plus
where the camera is. `sw check` warns when an object is never in view, hidden behind others, tiny, cut off by the
frame (always, or repeatedly as the camera moves), sunk into or floating above the floor, intersecting another
object, when the camera is inside something, and when text sits on top of a 3D object it is not pinned to. `lint: false` on an object exempts it (do that for a displaced sheet or anything deliberately
floating).

**In scenes.** A `stage()` built inside a scene lives on that scene's clock like everything else: its keyframes,
entrances and labels count from the scene's start, and `sw inspect` says when the stage is not on screen.

**Limits of the real-time renderer:** one sun (no point or spot lights), no glass, no reflections of other objects,
no textures from model files, no 3D text — put text in a `vector` on top and `follow` the object. A 2D sky behind
the stage does not know the 3D camera: pass it the numbers you need as `params`. The horizon of a camera at
elevation `e` sits at uv.y = 0.5 − 0.5 · tan(e) / tan(fov / 2) — above the frame once `e` exceeds half the fov
(17.5° by default). For anything else, a `draw` kernel with `depth: true` gives you the raw rasterizer (below), and
an `image` kernel can ray-march a whole scene (`examples/orbs.ts`).

### The reference renderer: `render: "pathtrace"`

One option draws the same stage by tracing light instead of approximating it. Objects, placement, camera,
lighting presets, `follow` labels, `sw inspect` and the 3D checks all stay exactly as above.

```ts
const shot = stage([plinth, mug, marble, lamp], {
  id: "shot", render: "pathtrace", samples: 48, shutter: 0.5,
  ground: { color: "#0d1016", material: "glossy" },                       // a floor that mirrors what stands on it
  camera: orbit({ target: mug, azimuth: key([0, 12], [6, 38]), elevation: 9, fill: 0.5, focus: mug, blur: 0.03 }),
});
```

What changes in the picture — all of it computed, none of it faked:

- **Soft shadows and bounced light.** A red wall tints the white floor next to it; dark corners are dark.
- **Reflections of the other objects** in metal, chrome, glossy surfaces and a glossy or metal floor.
- **Glass:** `material: "glass"` refracts what is behind it, including the 2D backdrop you composite the stage over.
  `color` tints the light at every surface it crosses, so keep it pale (`"#eef8ff"`, `"#f6e3c8"` for amber);
  a dark color turns glass black. `ior` bends it (1.33 water, 1.5 glass, 2.4 diamond), `roughness: 0.3` frosts it.
  Glass shows only what is around it: give it something bright to catch (a light panel, a pale backdrop).
  A hollow glass is a `lathe` whose profile comes back down the inside; water in it is a second, slightly
  smaller lathe or cylinder with `ior: 1.33`.
- **Objects that are lights.** `emissive` lights the scene, with soft shadows. `emissive` is brightness per unit of
  surface, so a small bulb must be far brighter than a big panel to light things equally — let `lightFor` work it out:
  `emissive: lightFor("#ffb070", { radius: 0.03, distance: 0.7 })` for a bulb of radius 0.03 whose subject is 0.7 m
  away; `lightFor("#ffffff", { area: 2, distance: 3, level: 0.5 })` for a 2 m² panel as a half-strength fill.
  `level: 1` lights the subject about like the studio key light. For a scene lit only by its lamps:
  `lighting: "night", sun: { intensity: 0 }`, plus `ambient: { intensity: 0 }` for a pitch-dark room.
  A panel shines from both of its faces, so it needs no aiming. Lamps meant to stay outside the frame trip the
  "cut off" and "never in view" checks: give them `lint: false`.
  (Any `emissive` also switches on the stage's `glow` halo; `glow: false` removes it.)
- **Depth of field:** `focus` is what is sharp — an object, meters from the camera, or a pull between objects:
  `focus: focusPull([0, ring], [1.5, ring], [4, mug])`. `blur` is how soft things far behind the focus get, as a
  share of the frame height (0.01 subtle, 0.04 strong); in a scene only a few decimeters deep nothing is far behind,
  so use 0.06–0.12 there.
- **Motion blur:** `shutter: 0.5` (the share of each frame the shutter is open). Anything keyframed blurs,
  including the camera. (A round bottle turning on its axis looks still: give it a label, a handle or an off-center
  detail if the turn should read.)
- **Fog and light shafts:** `fog: { density: 0.07, anisotropy: 0.6 }`. `density` is per meter at its thickest
  (0.02 haze, 0.3 smoke). Beams appear when a low sun shines toward the camera through gaps: with the camera at
  azimuth 0, put the sun at azimuth 160–200 and elevation 15–30. Shape the fog with a function returning 0–1
  (a share of `density`):

```ts
fog: { density: 0.1, radius: 9, shader: wgsl`
fn fog_density(p: vec3f, t: f32) -> f32 {                 // p in meters, t in seconds
    return clamp(exp(-max(p.y, 0.0) * 0.6) * (0.4 + 0.9 * fbm2(p.xz * 0.6 + vec2f(t * 0.1, 0.0), 3)), 0.0, 1.0);
}` }                                                       // ground mist that drifts
```

| Stage option | Meaning | Default |
|---|---|---|
| `samples` | the most light paths a pixel gets. Every pixel gets a quarter of them; only pixels still grainy (glass, reflections, edges, fog) get the rest | 64 |
| `adaptive` | `false` gives every pixel all the samples; `{ threshold: 0.05 }` is the grain (as a share of brightness) above which a pixel keeps sampling | true |
| `resolution` | trace at this fraction of the video size and scale up: 0.5 is four times faster, a little softer | 1 |
| `bounces` | how many times light may bounce (interiors lit by one lamp want 8–12) | 6 |
| `shutter` | motion blur, 0–1 | 0 |
| `denoise` | remove remaining grain and stray specks; `{ strength: 2 }` smooths more, `false` shows the raw samples | true |
| `fog` | `{ density, color, anisotropy, radius, center, shader }` — it fills a ball of `radius` around `center` | none |
| `sun.size` | the sun's angular radius in degrees: bigger = softer shadows | 1.5 |
| `backdrop` | show the lighting environment behind the objects (otherwise transparent, for `over()`). It is the sky of `lighting` (or `ambient: { sky, ground }`, or an `environment` panorama): set those to color it. For a designed background, leave it off and composite: `over(myBackground, shot)` | false |
| `clamp` | brightest single bounced-light sample (stops white specks); 0 = unlimited | 8 |
| `quality` | `"final"` traces every frame from nothing. `"fast"` reuses light between frames — see below | "final" |

**`quality: "fast"` — the same film, tens of times quicker.** (Or `sw render film.ts --fast`, without
touching the script.) A film's frames are nearly the same picture, and the final mode finds all the light
again in each. The fast mode does not:

- each frame takes `samples / 32` paths per pixel and keeps a running average with what the last 32 frames
  found at the same surface point;
- bounced light is remembered in the scene itself (a cache of small cells), so a path stops at its second
  surface instead of bouncing on;
- the picture is then drawn with many cheap camera rays through the real lens and shutter, each taking the
  light kept for the surface it meets — so edges, textures and depth of field stay sharp;
- light through a surface's own color and the rest (haze in front, highlights, glow) are kept apart, so a
  dark patterned surface in haze does not take on its neighbor's color.

What it gives away: light that changes quickly (a lamp switched on, a fast-moving shadow) follows about half
a second late; bounced light is a little softer and may differ by a few percent; reflections in glossy
surfaces of things that move lag; motion blur of fast objects is rougher. And a frame depends on the frames
before it: `sw frame --at 3` first plays the film up to there (still far quicker than one final frame of a
heavy scene). Use it for drafts and for films where the light is steady; render `"final"` when it is not.

One kernel can write several pictures at once — return a struct of `vec4f` and read the others with
`layerOf(node, "name")`:

```ts
const both = image(wgsl`
struct Out { light: vec4f, glow: vec4f }
fn image(uv: vec2f) -> Out { … }`, { samples: 16 });
const glow = layerOf(both, "glow");              // the node itself is its first layer, `light`
```

**Ray-tracing hardware is used when the GPU has it** (Apple silicon, recent NVIDIA/AMD/Intel): the same
picture, faster. `--software-rays` turns it off; a browser never has it.

**It is slow — know the cost before you render.** `sw check` prints an estimate
(`render    about 9 s per frame as configured — about 18 min for the whole video`) and warns above 20 minutes.
It is rough (±50%) and already counts your `samples`, `resolution` and `bounces`. Cost also follows what the rays
see: open sky and deep fog are dearer than a nearby wall.
Typical 1080p costs at 48 samples: a product shot with a lamp and a reflective floor 2–3 s per frame; an interior
with glass and several lamps 5–10 s; a forest of 150 trunks in fog 60 s or more. What makes it cheaper, most
effective first:

- `quality: "fast"` (or `--fast`) — tens of times faster when the light is steady.
- `resolution: 0.5` — four times faster. Use it for anything foggy or crowded.
- `samples: 24`–`32` — the denoiser copes; grain shows first in fog and deep shadow. Going the other way is
  cheaper than it looks: because clean pixels stop early, `samples: 256` costs well under four times `samples: 64`
  in a scene where only the glass and the reflections are hard.
- 24 fps and a 4–5 second shot instead of 30 fps and 8 seconds.
- Fog costs with its volume: keep `fog.radius` just big enough to cover what the camera sees.
- Every lamp and every bounce adds rays: 2–3 lamps and `bounces: 4` are enough for most shots.

While working you rarely pay that price:

- `sw check` and `sw sheet` trace a few samples per pixel at reduced size on their own.
- `--realtime` on any command draws the stage with the fast renderer: use it to settle layout, timing and camera
  moves (`sw render film.ts --realtime -o draft.mp4`), then look at single traced frames with `sw frame`.
- `--samples N` caps the samples of any command; `--scale 0.5` quarters the pixels.
- Render once, at the end, and let it finish: `sw render` prints `frame 37/96 · 2.6 s per frame · about 3 min left`
  every few seconds. Two renders at once share the GPU and both crawl.

**Grain or specks?** Grain everywhere: raise `samples` (halving the grain takes four times as many). Grain in fog or
deep shadow: `denoise: { strength: 2 }`. Isolated white specks: lower `clamp` to 3–4. A scene that is too dark
inside: raise `bounces`, or add a dim fill panel out of frame.

**Limits of the path tracer:** it draws meshes as they were built — objects with a `displace` or `scatter` hook are
refused (keep those stages real-time), `instances` are baked in place, and `surface` hooks work. Light focused
through glass (caustics) is correct but grainy, and so is a small, very bright lamp seen through glass, in chrome
or out of focus: make such lamps bigger and dimmer (`lightFor` keeps the light they cast the same). No textures
from model files. Without ray-tracing hardware, at most 256 traced meshes (weld pieces that belong together with
`group3d`); with it, up to 200 000 objects, so a stand of tens of thousands of `instances` traces fine. Copies alike
but for where they stand, their size and color are stored compactly (a shared motion, such as `paint({ bob })`'s, is
fine; a different keyframed motion per copy is not, and makes the film's graph huge). Meshes equal in content are
traced once however many objects use them: build a car once and paint each copy with its own shader.

`passes(shot)` returns the traced stage's other pictures for your own effects: `guide` (rgb = surface normal,
a = distance), `albedo` (rgb = base color, a = object index) and `motion` (rg = pixels moved since the previous frame).

## Modelling: solids, surface queries, shape checks (`"scenewright/solid"`)

A model assembled from separate surfaces (lofts, plates, tubes pushed into each other) has seams
where they meet, gaps a free camera sees through, and hard intersections where a real part has a
fillet. Build anything that should read as one molded piece as a **solid** instead:

```ts
import { capsule, ellipsoid, solidMesh, solidOf, subtract, surface, union, bake, checkShape } from "scenewright/std";

const body = subtract(
  union([solidOf(chassisMesh), solidOf(sidepodMesh), capsule(a, b, 0.03)], { blend: 0.035 }),   // melted together, 3.5 cm fillets
  [ellipsoid([0, 0.82, -0.2], [0.055, 0.066, 0.13]), solidOf(cockpitCutter)], { blend: 0.012 }, // real openings, rounded lips
);
const mesh = solidMesh(body, { cell: 0.0045 });   // closed, smooth, thinned where flat
```

- Shapes: `solidOf(mesh | object)` (a closed mesh as a solid), `ball`, `block(center, size, radius)`,
  `capsule`, `ellipsoid`. Operations: `union`, `intersect`, `subtract` (each with `blend`), `offset`
  (grow/shrink, rounding), `shell` (a skin of a given thickness: a hollow part).
- Meshing runs in the engine on all cores. `cell` is the grid size: the finest detail kept is about two
  cells, so leave thin parts (wings, plates thinner than ~3 cells) as their own meshes beside the solid.
  The grid mesh is then thinned where the surface is flat or gently curved: no vertex moves more than
  `tolerance` (default a tenth of a cell) and no face tilts more than 7° from the true surface, so
  silhouettes stay round. A 5 m car body at 4.5 mm: ~40 s, 120 k triangles.
- `solidOf` needs a **closed** mesh with outward normals (`sw shape` tells you if one is not).
- `surface(mesh | object)` answers where things are: `closest(p)`, `raycast(origin, dir)`, `inside(p)`,
  and `project(points, dir, lift)` — drop a grid of points onto the surface to lay a decal, a row of
  fasteners or a rim exactly on the bodywork whatever its shape (points whose ray misses stay put: keep
  decals inside the surface's outline).
- `bake(mesh, { occluders, rays, reach })` writes per-vertex shading facts into uv: `pt.uv.x` how open
  the point is (1 open, 0 enclosed: cockpits, inlets, joints — darken and dull them), `pt.uv.y` the
  curvature (1/m, convex positive: edge highlights, wear). It replaces the mesh's own uv.
- `checkShape(objects)` reports per part: open edges (holes, with where), edges shared by 3+ faces,
  normals pointing inward, faceting (smooth-shaded edges bending more than `facet` degrees, worst place),
  and parts sunk inside others.

**`sw shape element.ts`** renders, in seconds, the element's shape without its look: **clay** (proportions),
**zebra** (reflected stripes: a kink is a crease, a wobble a bump), **see-through** (magenta where you see the
back of a surface: a hole, a gap between parts, inward normals), from the front ¾, side, top and rear ¾,
and prints `checkShape` for every part. `--reference photo.png --view side` compares the model's outline with
a picture of the real thing: both scaled to the same length and set on one ground line, red where the
reference has shape the model lacks, cyan the reverse, with the overlap and the height/length ratios. The
subject must stand out from its background (a plain or gently graded studio backdrop works; a dark car on a
dark reflective floor does not). Use it after every modelling change, before any path-traced render.

**`sw export element.ts --out dir`** writes the element's parts where they stand as `model.bin` + `model.json`
(materials and surface() WGSL) for tools outside the engine — `examples/f1/viewer` is a browser viewer built on it.

## Long films: one world, many cameras

A film longer than a shot is **one continuous world filmed by several cameras**, never shots that each
place things anew. Build the world's motion first (once, for the whole video), then fit cameras to it.

```ts
import { bump, cameras, chase, onboard, oval, pass, race, skid, stage, trackSurface, trackside, video } from "scenewright/std";

const track = oval({ straight: 220, radius: 75, width: 20, banking: 14 });
const r = race(track, [
  { id: "car-14", start: { s: 200, lane: 3 },  pace: 60, rig },          // m/s, or [[t, speed], …]
  { id: "car-3",  start: { s: 200, lane: -3 }, pace: [[0, 60], [12, 62]], rig },
], [pass("car-3", "car-14", { at: 3 }), bump("car-8", "car-22", { at: 9 }), skid("car-51", { at: 15, angle: 22 })]);
const edit = cameras([
  [0,   chase(r, "car-14", { behind: 11, height: 3 })],
  [3,   trackside(r, "car-3", { when: 4.6, out: 10, fov: 28 })],   // beside the track where car-3 will be at 4.6 s
  [6.5, onboard(r, "car-3")],                                        // on its roof
]);
return stage([trackSurface(track), ...r.objects], { camera: { ...edit, fov: 40 } });
```

- `race()` simulates every car for the whole video: they hold lanes, ease off behind a slower car, pass,
  bump and skid when told, and never pass through each other. The rig (`{ body, wheelbase, wheelTrack,
  wheelRadius, rideHeight }`, the body an element with no wheels) puts each wheel on the (banked) surface,
  steers the front wheels along the curve, spins them, and leans the body on its springs. Cars are named
  `car-7`, their wheels `car-7.wheel-fl`… — parts named `<id>.<part>` belong to `<id>`.
- `cameras([[start, shot], …])` cuts between shots exactly on frames. Shots are `chase`, `trackside`,
  `onboard`, or `lookFrom(eye, target)` with points or functions of time. Each knows its subject.
- Motion as a function of time goes in `sampled(fn, { rate })`, not thousands of `key()` entries.
- `paint(spots, variants, { tints, bob, lod })` fills `stands(track)`, `area(...)` or your own spots with
  copies (tens of thousands stay cheap); `standStructure(track)` is the stepped stand under them.

**Check motion, not just stills.** `sw check` follows every object and the camera through every frame:
objects passing through each other (with the time range and depth), objects that jump, the camera inside
something, camera rushes (a fast move that follows nothing — make it a cut), cuts without `cameras()`, a
shot whose subject is out of frame or too small, and the race order or a lane changing across a cut. Then:

```bash
sw race   film.ts             # every car's place, lap, lane and speed at the start, each cut and the end
sw review film.ts             # a strip of frames around every cut and every flagged moment: watch them
sw render film.ts --shot 4    # one shot only (the script's result is cached: re-renders start at once)
```

## Faces: blend shapes, eyes, blinks, speech

```ts
const mouth = lipsync(voice("./media/line.m4a"), { start: 0.6 });   // open / wide / round / closed weights
const lips = morph(lipsMesh, {
  open:  (p) => [0, p[1] < 0 ? 0.09 * (p[1] / 0.035) : 0, 0],       // each vertex's offset, in meters
  wide:  (p) => [p[0] * 0.35, -p[1] * 0.3, 0],
  round: (p) => [-p[0] * 0.45, p[1] * 0.5, 0.025],
  closed:(p) => [0, -p[1] * 0.85, 0],
}, mouth, { position: [0, 0.5, 0.58], color: "#5a3c44" });
const eye = sphere({ radius: 0.13, position: c, rotate: gaze(c, (t) => t < 3 ? camera : side, { saccades: 1.5 }) });
const lid = morph(foldedShell, { close }, { close: blinks({ every: 3 }) }, { position: c });
```

- `morph(base, targets, weights)`: targets are meshes with the same vertices, or functions of each vertex
  (position, normal, index) giving its offset. Weights are any signals. It works in every renderer; without
  ray-tracing hardware a moving mesh traces slower (its hierarchy is padded by its largest movement).
- An offset should change smoothly across the mesh (in proportion to position, not a jump at `y = 0`), or
  the surface tears where neighbors move differently.
- Place face parts **on** the head's surface (a little out along its normal, tilted to it): a part inside
  the head is hidden, one in front of it floats.
- `lipsync()` reads loudness and brightness from the sound alone: natural-looking speech, not lip-reading.
- Weights are signals: a number, `key([0, 0], [1.2, 1, "outBack"], [2, 0])`, or a function through
  `sampled()`. Inside a `scene()`, time is the scene's own: give `lipsync(v, { start })` and `audio()` the
  start within the scene.
- `onboard()` rides on its car: the shot-subject and camera-inside checks leave that car alone.

## Compositing and effects (`"scenewright/std"`)

| Function | What it does |
|---|---|
| `over(base, layer, { opacity })` | Composite a layer over a picture |
| `add(base, layer, { strength })` | Add light to a picture |
| `solid(rgb("#101820"))` | A flat color |
| `fade(src, amount)` | Toward black: 0 = unchanged, 1 = black. `fade(pic, key([7.2, 0], [8, 1]))` fades out |
| `blur(src, { radius })` | Gaussian blur, radius in video pixels |
| `shadow(layer, { radius, opacity, offset })` | Soft drop shadow under a transparent layer — a node such as `vector([...])`, not a single `text()` item: text stays readable |
| `tonemap(src, { exposure })` | HDR → displayable. Also darkens mid-tones a little; raise `exposure` to compensate |
| `bloom(src, { threshold, radius, strength })` | Glow around light brighter than `threshold` |
| `trails(src, { keep })` | Fading copies of previous frames |
| `transition(a, b, { type, progress })` | One transition by hand; `sequence()` uses it |

They are ordinary script code in `lib/scenewright/std.ts`. Copy and modify them freely. Functions that build
several nodes name the internal ones after the result: `bloom(x, { id: "glow" })` makes `glow.bright`, … and `glow`.

## Shader studies

Run `sw studies brass --json` to search full-frame effects with animated preview links. Use
`study("example-patinated-brass")` from `scenewright/std` as a texture. To edit the source,
run `sw studies --source example-patinated-brass > brass.wgsl`. See the
[shader guide](lib/studies/README.md) for reusable functions, 3D surfaces and measured costs.

## Kernels: when the library does not have it, write it

Four core nodes run your own GPU code (WGSL). Everything in std is built from them.

- Kernels work in **linear, premultiplied RGBA**; values above 1.0 are allowed (HDR) and clip at output unless
  you `tonemap()`. Never apply gamma yourself. Hex colors are sRGB: pass `rgb("#ff8a3d")` as a param, or use
  `srgb_to_linear()` in WGSL. Linear mid-grey is 0.18, not 0.5.
- `wgsl\`…\`` for inline code, or `load("./file.wgsl")` relative to the script.
- No `@group/@binding`, no entry points, no samplers: declare plain globals and functions.
- Always available: `sw.time`, `sw.dt`, `sw.frame`, `sw.count`, `sw.resolution` (size in video pixels of the
  texture being written), `linear_sampler`, `nearest_sampler`.
- WGSL std library (`lib/std.wgsl`): `sample(tex, uv)`, `texel(tex, px)`, `rand(i, seed)`, `hash_u32`, `hash21`,
  `hash22`, `hash31`, `noise2`, `noise3`, `fbm2(p, octaves)`, `curl2`, `rot2`, `palette`, `luma`, `srgb_to_linear`,
  `linear_to_srgb`, `aces`, `sd_circle`, `sd_box`, `quad_corner(vertex)`, `px_to_clip(px)`, `PI`, `TAU`.
  Define a function with the same name to replace one.
  Timing helpers: `progress(t, start, duration)` → 0..1, and `ease_out`, `ease_in_out`, `ease_out_back`.
- WGSL is strict: `1.0` not `1` for floats, `let` for constants, `var` for mutables, no implicit casts
  (`f32(i)`), `smoothstep(lo, hi, x)` needs `lo < hi`. Index a constant table through a `var`.
  Reserved words cannot be names: `target`, `filter`, `sample`, `texture`, `ref`, `type`, `final`, `active`, `mod`.

### `image(kernel, { params, bind, id, scale, size, feedback })` → texture
Runs once per pixel.
```wgsl
struct Params { strength: f32, tint: vec3f }     // optional; set by name in `params`, every field required
var src: texture_2d<f32>;                        // optional inputs; bound by name in `bind`
fn image(uv: vec2f, t: f32, p: Params) -> vec4f { return sample(src, uv) * p.strength; }
```
`uv` is (0,0) top-left to (1,1) bottom-right. The trailing `t: f32` and `p: Params` are each optional.
`feedback: "before"` binds the global `before` to this node's own previous frame (transparent at the start).

`samples: 64` runs the kernel 64 times per frame and averages the results — the basis of anything that converges by
random sampling (soft shadows, ambient occlusion, your own ray tracer). Each pass sees `sw.sample` (0…63) and
`sw.samples`: seed your random numbers with the pixel, `sw.frame` and `sw.sample`. Add `shutter: 0.5` and the
passes are spread over half the frame's duration, each evaluating `params` and `live` buffers at its own moment:
motion blur for whatever your kernel draws. Previews lower the count (`--samples`), so never rely on a fixed number.

### `buffer(count, { data })`, `compute(kernel, { bind, params, substeps })`, `draw(kernel, { instances, bind, blend, clear })`
A buffer is GPU storage whose element struct the kernels declare. `data` fills it from the script, one row per
element: `data: points.map((p) => ({ pos: [p.x, p.y], delay: p.d }))` (by field name) — this is how tables
reach a kernel. Kernels that only read it declare `var<storage, read> points: array<Point>;` and may use
`arrayLength(&points)`. `live: rows` instead of `data` takes rows whose fields are signals
(`live: [{ pos: key([0, [0, 0]], [2, [400, 0]]), size: 12 }]`): the engine re-evaluates them every frame, so a whole
table of keyframed values reaches one kernel. `traceMeshes(meshes)` turns meshes into two buffers a kernel can walk
to intersect rays with triangles (see its doc comment, and `lib/scenewright/trace.ts` for a complete path tracer
written on these three things). `draw` and `compute` take their count from the first bound buffer unless told otherwise.

```wgsl
struct Particle { pos: vec2f, vel: vec2f }
var<storage, read_write> particles: array<Particle>;
fn init(i: u32) { particles[i].pos = vec2f(rand(i, 1u), rand(i, 2u)) * sw.resolution; }   // optional
fn step(i: u32, t: f32, p: Params) { particles[i].pos += particles[i].vel * sw.dt; }

struct V { @builtin(position) position: vec4f, @location(0) corner: vec2f }
fn vertex(instance: u32, vertex: u32, t: f32, p: Params) -> V {
    let c = quad_corner(vertex);                          // (-1..1, -1..1); 6 vertices = one quad
    return V(px_to_clip(particles[instance].pos + c * 3.0), c);
}
fn fragment(v: V, t: f32, p: Params) -> vec4f { return vec4f(vec3f(1.0 - length(v.corner)), 1.0); }
```
- Simulation timing: the first frame runs `init` only; frame N has had N × `substeps` calls of `step`;
  `sw.dt` = 1 / (fps × substeps); `t` in `step` is the time being advanced **to**. Nodes created after the
  `compute` see that frame's result. Any frame can be requested in any order and gives the same pixels.
- `fragment` returns straight (not premultiplied) RGBA. `blend: "alpha"` (default) is normal over; `"add"` sums
  light (return alpha 0, set `clear: [r, g, b, 1]`, then `tonemap()`); `"opaque"` replaces.
- One `.wgsl` file may hold `init`/`step` and `vertex`/`fragment`: pass the same kernel to `compute` and `draw`.
  All functions in a kernel share one `Params` struct, and each node sets every field.
- To hide an instance, give it zero size in `vertex`.
- Raw 3D: `draw(kernel, { depth: true, msaa: 4, cull: "back", vertices: n })` adds a depth buffer; more draws join the
  same picture with `into: firstDraw` (they share its color and depth). `depthOf(tex)` binds a draw's depth as a
  `texture_depth_2d` (sample it with `shadow_sampler` for shadow maps); `color: false` renders depth only. The whole
  `stage()` is written this way in `lib/scenewright/stage.ts` — read it before writing your own renderer.

Pipelines: particles = `buffer` → `compute` → `draw({ blend: "add" })` → `trails` → `bloom` → `tonemap`;
a custom transition or effect = an `image` kernel with the pictures bound as inputs.

## Simulation: writing a solver

A solver is a few `compute` kernels sharing buffers. Three functions say how they run:

```ts
simulate({ substeps: 12 }, () => {            // one round = every kernel inside, in order; 12 rounds per frame
  compute(move, { bind: { points }, params: { wind: key([0, 2], [1, 11]) } });
  repeat(4, () => {                            // solver iterations: these two, four times in a row, each round
    compute(relax, { bind: { src: points, dst: spare } });
    compute(relax, { bind: { src: spare, dst: points } });
  });
  compute(finish, { bind: { points, verts }, init: "step" });   // `init: "step"`: also run it on the first frame
});
```
- **`simulate`** makes its kernels alternate. Without it each `compute` does all its substeps alone, which is
  wrong for any solver whose stages depend on each other. `sw.dt` = 1 / (fps × substeps).
- **`repeat(n, …)`** loops inside a round. The kernel reads its turn in `sw.iteration` (0 … n−1). Blocks nest.
- **`derive(() => { … })`** is for kernels that are *not* a simulation: they run afresh for each rendered frame
  (`init`, then `step`) from that frame's inputs — sorting, building a grid for drawing, converting a buffer.
- The first frame runs each kernel's `init` only. State is whatever is in the buffers; a buffer without `data`
  starts as zeros.
- A kernel's `t: f32` and `p: Params` arguments are each optional (`fn step(i: u32)` is fine), and a buffer's
  element can be a plain type as well as a struct: `array<f32>`, `array<vec2f>`, `array<atomic<u32>>`.
- A kernel runs over the first bound buffer's elements unless you give `count` — for example a kernel that
  clears a 4,096-cell grid while its first buffer holds 20,000 particles needs `count: 4096`.

**Rules that keep a solver correct**
- **Never read an element another invocation writes in the same pass.** All elements run at once, so the result
  would differ from run to run. Read from one buffer and write another (`src` → `dst`, then swap the roles in the
  next `compute`, as above), or split the work into passes in which each element is touched by exactly one
  invocation (pair elements off: `examples/flag.ts` relaxes cloth links this way).
- Many elements adding into one cell (particles into a grid) need atomics:
  `var<storage, read_write> cells: array<atomic<u32>>;` with `atomicAdd(&cells[k], 1u)`, cleared by an earlier kernel.
  Counts come out the same every run, but the *order* in which elements claim slots does not: if particles take
  slots in a cell's list by `atomicAdd`, sort each cell's list (by particle index) in a following kernel, or make
  what you compute from it independent of order. Otherwise sums differ in their last digits from run to run,
  and a fluid turns that into a different film each render.
- A kernel may run over more elements than a bound buffer holds: give `count`.
- Stiffness comes from small steps: prefer more `substeps` with few iterations over the reverse.

**Seeing what a solver does** — a picture rarely tells you why it explodes; the numbers do:
```sh
sw table film.ts --node points -t 2             # every field: min, mean, max, spread, rms, how many NaN/infinite,
                                                #   and the length of each vector field (|vel| = speed)
sw table film.ts --node points -t 2 --rows 0-20 # and the rows themselves
sw table film.ts --node points -t 2 --distance-to 0,0.5,0   # how far the first vector field is from a point:
                                                #   min below a ball's radius = something is inside the ball
```
`rms` is the typical size of a field regardless of sign: the number to watch for anything that should be
near zero (the divergence left after a pressure solve, a constraint's error).
Check it at several times: positions leaving the scene, speeds growing without bound, or the first non-finite
value show exactly when and in which field things go wrong. `sw check` reports NaN or infinite values in any
buffer a kernel writes, with the time it first saw them.

**Drawing the result in 3D** — `simulated(vertexBuffer, mesh, options)` is a stage object whose vertices your
kernel writes each frame as `struct MeshVertex { pos_u: vec4f, normal_v: vec4f }` (position + u, normal + v;
world meters). The `mesh` gives the triangles: for a grid, `gridMesh([w, h], n - 1)` has n × n vertices, row by
row. It takes every object option (`color`, `material`, a `surface` shader) and casts shadows; real-time
renderer only. Give `bounds` if the motion leaves the rest shape. The camera frames that box when the object
is its target, so a generous box makes the object small: for a simulation give the camera an explicit
`target: [x, y, z]` and `distance` instead of `fill`.
For particles and 2D fields, draw the buffer yourself (`draw` with instanced quads, or an `image` kernel reading it).

`examples/flag.ts` is a complete cloth solver drawn this way, with commentary.

## Gaussian splats: captured places

```ts
const yard = loadSplats("./splats/courtyard.ply", { rotate: [180, 0, 0] });      // a trainer's .ply, or a .splat
const camera = orbit({ target: [0, 0.75, 0], distance: 6, azimuth: key([0, -40], [6, 20]) });
return inSplats(yard, [sphere({ radius: 0.5, material: "chrome" })], { camera, render: "pathtrace" });
```
- `loadSplats(file, { position, rotate, scale })` — captures come in their trainer's space, usually Y-down
  (`rotate: [180, 0, 0]`) and at an arbitrary scale. Place it so the floor is at y = 0.
- `splats(cloud, { camera })` draws it: a picture like any other. The camera must be explicit
  (`target: [x, y, z]` and `distance`); a capture has no objects to frame.
- `inSplats(cloud, objects, { camera, …stage options })` puts 3D objects into it: lit by the capture as seen from
  where they stand, mirroring it, hidden behind whatever is nearer to the camera, shadowing the floor.
  Path-trace it for the soft shadows and true reflections; the real-time renderer gives a quick look.
- `environment(splatPanorama(cloud, { at: [x, y, z] }))` is the lighting on its own, for `stage({ environment })`.
  Any 360° picture works the same way: `environment(picture("./studio.jpg"))`.
- `splatCloud(rows)` builds splats in the script (`{ at, size, turn, color, opacity }` each).
- Only each splat's base color is used; view-dependent color is ignored.

## Neural nodes

A small network is a `.json` (layers) plus a `.f32` (weights); `loadNetwork` turns it into a WGSL function.
```ts
const net = loadNetwork("./neural/courtyard.json");
neuralImage(net)                                    // a picture: every pixel asks the network for its color
neuralFilter(net, picture, { radius: 2 })           // a learned filter: neighbourhood in, new pixel out
// or call it from your own kernel:
image(wgsl`${net.wgsl}
fn image(uv: vec2f) -> vec4f { return vec4f(${net.name}(uv * 2.0), 1.0); }`, { bind: { ...net.bind } });
```
`tools/neural/` trains them with numpy alone (`fit_image.py` fits a network to a picture). A 22,000-weight
network costs about 0.15 s per 1080p frame; use `scale` or `size` for larger ones.

`generatedPicture("provider", { prompt: "…", seed: 4 })` asks an outside program for a picture and keeps the
answer under a hash of the request (in `.scenewright/generated/`), so the film renders the same next time
without the program. Providers are declared in `scenewright.json`; see `generate()` in `sw doc scenewright/neural`.

## Packages: code that stays working

Reusable code lives in `packages/<name>/` with a manifest, and is imported by name from any script in the
folder that holds `packages/` or below it: `import { banner } from "banner"`.
```
packages/banner/
  sw-package.json     { "name": "banner", "version": "0.1.0", "description": "…", "main": "index.ts",
                        "tests": [{ "name": "wave", "script": "tests/wave.ts", "at": [0, 1.5, 3] }] }
  index.ts            exported functions with /** doc comments */ and typed options
  tests/wave.ts       an ordinary script that uses the package
  golden/             the pictures the tests must keep producing
```
```sh
sw test packages/banner --update    # store what the tests render now as golden pictures (after LOOKING at them)
sw test packages/banner             # later: render again, compare; fails with the size of the difference
sw doc packages/banner              # what it exports, with its documentation
sw doc scenewright/std over         # works for the engine's own library too: one entry in full
```
A test's `at` lists times in seconds; `tolerance` (default 0.004) is the mean difference allowed; `scale`
(default 0.5) is the size they are stored at; `samples` caps path tracing. Test scripts are checked like any
film: `sw check packages/banner/tests/wave.ts`.

## Live session: `sw serve`, overrides, the web export

```sh
sw serve film.ts            # → http://127.0.0.1:7878/   (--port N; --scale 0.5 for half-size, faster pictures)
```
keeps the film compiled and answers in milliseconds. It rebuilds whenever the script, a file it imports or reads,
or its override layer changes; while a new version does not build, the last one that did stays up and the error
is reported. Two kinds of client use the same session:

- **The viewport** (open the address in a browser): scrub and play, look at any node, see every item's box,
  click a text, shape or 3D object to see its id and the line that made it, drag a text or shape to move it,
  edit its values in the side panel.
- **A model or a script**, over HTTP — no start-up cost per question:
  ```
  GET  /api/state                 revision, ok/error text, size, fps, frames, nodes, what can be overridden
  GET  /api/frame?t=1.5           the picture (JPEG; &format=png, &node=ID for any node, &frame=N instead of t)
  GET  /api/inspect?t=1.5         every text, shape and 3D object at that time (what `sw inspect --json` prints)
  GET  /api/pick?t=1.5&x=960&y=540   what is at a pixel: the item or 3D object, its source line, the value in every node
  GET  /api/table?node=ID&t=1.5   a buffer as numbers
  POST /api/override              { "id": "title", "set": { "at": [120, 300] } }   ("remove": true drops the id)
  GET  /api/events                server-sent events: one JSON line after every rebuild
  ```
  Simulations keep saved states while the session runs, so asking for an earlier time does not replay from zero.

**The override layer.** Changes made from outside the script are never written into it. They are kept, by `id`,
in a file beside it — `film.ts` → `film.overrides.json` — and applied every time the script runs (render, check,
everything; `--no-overrides` ignores it). Anything with an `id` can be overridden:

| what | keys |
|---|---|
| text and shapes | `at`, `offset`, `scale`, `rotate`, `opacity`, `color`; text also `text`, `size`, `weight`; rect `size`, `radius` |
| 3D objects | `offset`, `rotate`, `scale`, `color`, `material`, `roughness`, `metallic`, `emissive`, `visible` |
| a stage (its `id`) | `camera.azimuth`, `camera.elevation`, `camera.distance`, `camera.fov`, `camera.target`, `lighting`, `exposure`, `samples` |
| `image` / `draw` / `compute` nodes you gave an `id` | `params.NAME` |
| your own settings | whatever you pass to `overridable(id, kind, values)` |

```sh
sw override film.ts                                  # list everything that can be overridden, and what is
sw override film.ts title at=[120,300] color=#ffd166 # set (values are JSON; bare words are text)
sw override film.ts scene camera.azimuth=40          # nested keys with a dot
sw override film.ts title color=null                 # remove one key   (--remove: the whole id, --clear: the layer)
```
An entry whose id no longer exists in the script is reported as a warning, never silently dropped.

**`sw web film.ts -o out/web`** writes a folder that a browser with WebGPU plays by itself: the graph, every
kernel as WGSL, the data, and a small player. Kernels, buffers and simulations run in the browser exactly as
here; text, shapes and footage are drawn here and played back as pictures. Path-traced stages take one sample
there (export with `--realtime`), and there is no sound yet. Serve the folder over HTTP to open it.

**The engine in a browser.** `tools/build-web.sh` compiles the engine itself to WebAssembly. Its page
(`crates/web/www/index.html?script=examples/flag.ts&font=/a/font.ttf`) runs a film from its script — kernels,
simulations, text, splats, the path tracer — with the script in an editor beside the picture. It has no footage,
sound, models or checks; use the command line for those.

## When something is wrong

- **An error message** names the file and line, and usually the fix. Fix the first one first.
- **Layout looks off**: `sw inspect film.ts --at T` prints every visible item's box; do not guess from the picture.
- **One error can cause another**: fix a kernel compile error first; later messages about its buffers may vanish.
- **Black or flat frame**: `sw probe film.ts --at T --pixel x,y` shows the value at that pixel in every node,
  so you can see where the picture goes dark. `sw frame --node ID` shows any node on its own.
- **Washed out / blown out**: `sw stats` histogram and `white` percentage; lower light intensity or exposure.
- **NaN**: `sw check` names the node where NaNs first appear. Guard divisions and `sqrt`/`pow` of negatives.
- **Silent or distorted sound**: `sw audio film.ts` lists each track's span and peak.
- **Slow**: `sw profile` ranks nodes by GPU time. Lower `scale` on expensive nodes or reduce loop counts.
- **A simulation misbehaves**: `sw table film.ts --node BUFFER -t T` shows the buffer as numbers (see Simulation).
- **Not sure what a function takes**: `sw doc scenewright/std NAME` prints its documentation and every option.
