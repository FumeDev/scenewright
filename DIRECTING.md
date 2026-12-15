# Directing and checking motion

Start with the [articulated arm](examples/scenes/rig.ops.json). Change a single joint target and its two camera rigs follow the new movement.

```sh
sw new arm.scene.json
sw do arm.scene.json -f examples/scenes/rig.ops.json
sw verify arm.scene.json -f examples/scenes/rig.verify.json
sw fit arm.scene.json -f examples/scenes/rig.fit.json -o lens.ops.json
sw do arm.scene.json -f lens.ops.json --dry-run --json
sw check arm.scene.json --pathtrace
sw view arm.scene.json --pathtrace --size 960x540 -t 1.5 -o reach.png
```

## Kinematic constraints

Attach a `constraints` array to an object or group with `add` or `set`. The solver applies each rule in order after the object's authored local transform and its parent's world transform. References use absolute scene paths. Copying a hierarchy remaps internal references and preserves external ones. Moves follow renamed targets. Cycles and missing targets invalidate the batch.

Every rule accepts `weight`, a scalar signal clamped to 0–1, and `during`, an inclusive pair of times in seconds. The default is full influence throughout the scene. Positions blend linearly. Rotation uses shortest-arc quaternion interpolation. A sudden change in weight can produce a sudden change in velocity.

| kind | Required inputs | Effect |
| --- | --- | --- |
| `follow` | target | Place this origin at the target. Optional `offset` uses the target's axes and scale. |
| `copyRotation` | target | Match target orientation. Optional local Euler `offset` is in degrees. |
| `aim` | target | Point local +Z at target, with optional target-space `offset` and roll in degrees. Uses Y as the up hint with a fallback near vertical. |
| `distance` | target, meters | Set world distance along the line from target to origin. Coincident points use +X. |
| `limit`, `limitRotation` | min, max | Clamp world position or the principal Y·X·Z rotation to component-wise bounds. |
| `twoBone` | target, lengths, pole | Point +Z along the upper segment of an analytical two-link solution. Both lengths are world meters. Pole is a world-space point. Unreachable targets clamp to the reach envelope. |
| `path` | points, meters | Sample a world-space polyline by distance from its start, clamping at the ends. `orient: true` points +Z along the segment. |
| `roll` | meters, radius | Rotate about local X by travel divided by radius. `reverse: true` changes the sign. |

Here is a distance-driven pair. The child inherits steering from the parent.

```json
[
  {"op":"add","path":"cart","position":[0,0,0],"constraints":[
    {"kind":"path","orient":true,"points":[[0,0,0],[0,0,3],[2,0,5]],"meters":{"keys":[[0,0],[2,5]]}}]},
  {"op":"add","path":"cart/roller","position":[0,0.25,0],"constraints":[
    {"kind":"roll","radius":0.25,"meters":{"keys":[[0,0],[2,5]]}}]},
  {"op":"add","path":"cart/roller/drum","shape":{"kind":"cylinder","radius":0.25,"height":0.6},"rotation":[0,0,90]},
  {"op":"render","duration":2,"motionSubsteps":8}
]
```

For a two-link arm, put a child at `[0,0,upperLength]` under the constrained parent and aim it at the same goal. Its tip sits at `[0,0,lowerLength]` in the child's coordinates. Use unit scales in this chain. For multiple chains, contact locks and skinning see [Character animation](CHARACTER.md).

Keep dynamic rigid bodies out of the kinematic dependency graph. Use [physical joints and motors](PHYSICS.md) for forces and feedback. An attachment does not detect collisions. A polyline has discontinuous tangents at corners. For a smooth turn, supply finely sampled points. Set `render.motionSubsteps` high enough that successive orientation samples turn less than 180 degrees during fast motion.

## Shape animation

`deform` on an indexed `mesh` takes either a fixed-rate cache or a collection of weighted targets. Keep topology and UVs fixed. Each frame in a cache contains XYZ points in the order and coordinates of `shape.positions`. A target contains sparse pairs of vertex index and XYZ displacement in meters. Negative weights are allowed. Displacements add before the object transform. The base mesh's center remains the coordinate origin for every frame, even if all points move.

```json
{"op":"set","path":"fold","deform":{"kind":"morph","targets":{
  "crease":{"weight":{"keys":[[0,0],[1,1],[2,0]]},"deltas":[[1,[0,0.2,0]],[4,[0,0.2,0]]]}
}}}
```

The [fold](examples/scenes/morph.ops.json) illustrates flat faces that share source points. The [shutter example](examples/scenes/exposure.ops.json) uses `{"kind":"cache","rate":24,"frames":[…]}`. The GPU interpolates adjacent samples and reconstructs area-weighted normals at playback. Each position track has a 64 MiB limit before encoding. A mesh can apply `deform` before skinning or use [skin-driven cloth pins](CHARACTER.md#layer-shapes-joints-and-fabric). Keep `deform` off the simulated cloth. Instances share geometry and cannot have individual deformations.

## Live camera cuts

```json
{"op":"render","duration":2,"fps":24,"shots":[{"at":0,"camera":"wide"},{"at":1,"camera":"detail"}]}
```

The first shot starts at zero. Later cuts increase on frame boundaries. Each named rig runs on the scene clock. Switching cameras retains each rig's tracking, travel, focus, lens and exposure. A cut resets temporal lighting history. Use the same shutter and readout for the whole sequence with their total duration at most one frame. Use one cut system per sequence. A command-line `--camera` override bypasses the shot list. Setting `render.camera` clears the list and setting `render.shots` clears the single camera.

A camera with an object or group target can set `frameFill` from 0.01 through 1. The compiler widens the vertical field of view as needed to keep the projected subject bounds within that fraction of the picture's width and height. It respects the original angle as a lower bound. Optional `zoomRate` in degrees per second limits zoom speed in both directions. A backward pass opens the lens in advance of fast movement. A subject behind the eye cannot be fixed by zooming. Check positive depth separately.

## Verification and fitting

A [spec](examples/scenes/rig.verify.json) contains `rules`, `references` or both. Rules require `path`, `metric` and at least one of `min` or `max`. Optional `during` gives a closed interval, including a single instant such as `[1.5,1.5]`. The default samples the full scene including the endpoint. `samplesPerFrame` sets the sampling density from 1 to 64. The report gives each range, residual and time of the worst violation. `sw verify` exits nonzero for unmet ranges.

| Metric | Measurement |
| --- | --- |
| x, y, z | Object origin in world meters |
| distance | Origin-to-origin distance to `target` |
| contactGap | Signed separating projection against `target` for two oriented sharp boxes, in metres. Bound both sides of zero to test contact. For scheduled impacts use [sw verify --contacts](SW_AGENT_GUIDE.md#falling-tiles-impacts-and-moving-shadows). |
| clearance | Signed separation of the two subtree world axis-aligned boxes. Negative means overlapping proxy boxes. |
| speed, acceleration | Finite differences of world position in m/s or m/s². Near an endpoint the stencil shifts inward. |
| screenX, screenY | Projected center of bounds or the empty group's origin. The edges are −1 and +1 with Y up. |
| depth, focusError | Signed axial depth and absolute axial focus error in meters |
| fov | Vertical lens angle in degrees |
| inFrame | Fraction of eight bounding-box corners and center within the frustum |
| frameExtent | Largest absolute screen coordinate of any box corner. At most 1 fits the whole box. |
| visibleFraction | Fraction of the subject's sampled, in-frame silhouette unobscured by other objects. Zero if no ray reaches the subject. |
| projectedPixels | Estimated in-frame pixel area of the subject before occlusion |
| visiblePixels | Estimated in-frame pixel area after occlusion |

For example, check that a mount never hides more than a quarter of a moving elbow at the sampled times.

```json
{"rules":[{"metric":"visibleFraction","path":"arm/elbow","camera":"wide","during":[0,0.5],"grid":[160,90],"blockers":["mount"],"min":0.75}]}
```

Visibility casts CPU pinhole rays through the centers of a regular grid and scales the counts to the render resolution. It uses the subject subtree and all other visible objects by default. Set `blockers` to restrict occlusion to named subtrees or use `[]` to ignore occluders. At `worstAt` (the first sample if all pass), `visibility` reports both area estimates, ray counts, nearest blocker counts by object path in `blockerRays`, and diagnostics. Small subjects or gaps can fall between samples. Increase `grid` from its default of `[96,54]` for finer tests. The limit is 2,097,152 cells per sample and 128 million per rule.

The test uses analytic spheres and triangle surfaces with animated transforms, instances, mesh deformation, skinning and simulated cloth before smoothing. It treats all geometry as opaque. It ignores material effects, implicit ground, aperture blur, shutter integration and lens post-processing. Use an image reference below to test the rendered appearance.

Screen metrics follow the cut list unless a rule supplies `camera`. Measurements use the camera projection before lens post-processing. Sampling can miss a violation between evaluation times. Bounding-box rules measure framing and clearance only. An object can fit the frame yet be hidden by a foreground object.

A [fit request](examples/scenes/rig.fit.json) adds an `ops` array, `variables` and optional `iterations`. Each variable gives a JSON Pointer into that array and finite `min` and `max` bounds. It must name an existing numeric value in the proposed operations. Each candidate starts from the same original scene. The default search (16 iterations) tries both directions per coordinate, halves unsuccessful steps, skips invalid edits and stops early if all goals pass. For parameters that have to move together, use `"method":"simplex"` for a bounded Nelder–Mead search (64 iterations by default). Set `maxEvaluations` to cap the number of proposals including the starting point and rejected edits. Each valid candidate can cost one render per reference. The loss sums weighted mean squared range violations. Scale the optional positive `weight` per rule to balance unlike units. The result is local and can miss coupled changes. Inspect `report.passed` even when the command succeeded. `-o` writes the best ordinary operation batch to a new file and leaves the scene untouched. `verify` evaluates the current scene and ignores proposed operations.

An optional image objective compares the rendered display RGB to a PNG, JPEG or WebP relative to the spec. The dimensions must have matching aspect ratios. The reference is resized to the requested resolution. Each objective evaluation runs one native path-traced view per image in sequence. Scratch scenes are created beside the original for relative assets and removed on exit. Use small images when searching.

```json
{
  "references":[{"image":"reference.png","size":[320,180],"at":0,"samples":3,"maxRmse":0.01}],
  "ops":[{"op":"camera","name":"wide","frameFill":0.58}],
  "variables":[{"pointer":"/0/frameFill","min":0.1,"max":0.9}],
  "iterations":6
}
```

By default image error is RGB root mean square difference in the 0–1 display range. Alpha is ignored. These optional per-reference settings let the optimizer concentrate on a local change.

- `region:[left,top,width,height]` selects normalized coordinates from the top left. A `mask` path relative to the spec supplies grayscale weights, black to exclude and white for full weight. The two selections intersect.
- `pyramidLevels` from 1 to 8 adds successively halved resolutions. The selected pixels contribute proportionally to their weights at every scale.
- `edgeWeight` from 0 to 1 blends RGB error with differences in spatial gradients. Use a value below 1 when matching color too.
- `linear:true` undoes the sRGB transfer curve on both images. Exposure and tone mapping remain baked in.

Try the [image-fit example](examples/scenes/rig.image-fit.json) after creating `arm.scene.json` above. Use a fresh directory for the reference and spec. The target comes from the original scene and the fit starts with an intentionally different lens.

```sh
mkdir arm-study
sw view arm.scene.json --at 0 --pathtrace --size 960x540 --samples 3 -o arm-study/rig.png
cp examples/scenes/rig.image-fit.json arm-study/
sw fit arm.scene.json -f arm-study/rig.image-fit.json -o arm-study/recovered.ops.json
```

Monte Carlo noise limits useful tolerance. This optimization requires the author to choose the scene, parameters and search bounds.

## Inspecting an edit

`sw analyze SCENE [PATH]` includes upstream dependencies such as geometry fields, assignments, placements, group bounds and camera subjects. `sw do SCENE -f OPS --dry-run --json` returns changed resources and a downstream impact summary. Camera ranges use half-open frame intervals. Up to 64 affected paths are returned with a total count. This graph describes authored dependencies. Reflections, indirect illumination, implicit collision partners and other interactions can affect additional pixels. Identical compiled instance distributions are reused across transactions in the same process. Existing render and geometry caches still manage their own lifetimes.
