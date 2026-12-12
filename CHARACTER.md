# Character motion

## Put an editable rig on an object

The [kinetic butterfly](examples/scenes/butterfly.ops.json) uses two named clips, hinged wings, a masked head gesture and rigid fittings. All motion controls survive in the scene document. Copy the group for independent edits.

```sh
sw new butterfly.scene.json
sw do butterfly.scene.json -f examples/scenes/butterfly.ops.json
sw do butterfly.scene.json '{"op":"set","path":"display/moth","rig":{"controls":{"left":{"rotation":[0,0,-8]}}}}'
sw describe butterfly.scene.json --json
```

A flexible part can use the same chain as a rigid attachment. Here the sleeve spans two meters along the local Y axis. The tip reaches between two points in the arm's space.

```json
[
  {"op":"add","path":"arm","position":[0,0,0],"rig":{
    "joints":[
      {"name":"base","offset":[0,0,0]},
      {"name":"elbow","parent":"base","offset":[0,1,0]},
      {"name":"tip","parent":"elbow","offset":[0,1,0],"influence":false}
    ],
    "ik":{"reach":{"chain":["base","elbow","tip"],
      "target":{"keys":[[0,[1,1,0]],[2,[-1,1,0]]]},"pole":[0,0,1]}}
  }},
  {"op":"add","path":"arm/sleeve","position":[0,1,0],"rigBind":{},
    "shape":{"kind":"tube","path":[[0,-1,0],[0,0,0],[0,1,0]],"straight":true,"radius":0.07}},
  {"op":"add","path":"arm/tool","joint":{"name":"tip"},"shape":{"kind":"sphere","radius":0.06}},
  {"op":"render","duration":2,"fps":24}
]
```

Move a goal with one operation. `rig` merges named `pose`, `controls`, `clips`, `ik` and `correctives` entries, preserving sibling channels. Use `null` to delete a named entry or optional channel. Arrays, tracks and individual clips replace as a whole. The TypeScript equivalent is `editRig("arm", {ik:{reach:{target:[0.7,1,0]}}})` from `scenewright/character`.

```json
{"op":"set","path":"arm","rig":{"ik":{"reach":{"target":[0.7,1,0]}}}}
```

* A shaped rig owner deforms automatically. A group can drive any number of immediate children with `rigBind`. Each bound mesh can specify its own `method`, `weights` and `correctives`. Position it with a static local `position` in the rig's bind space. Apply any rotation, scaling or constraints to the whole rig.
* Give a rigid child `joint:{name:"tip",offset:[0,0.1,0],rotation:[0,90,0]}`. Optional offset and Euler rotation accept vector tracks relative to the bone frame. They take the place of ordinary position, placement and rotation. Additional descendants inherit the motion.
* A pose supplies local changes by joint name. Apply clip layers in array order. Each clip contains `[seconds,pose,ease?]` keys starting at zero. See [motion clips](#motion-clips-and-transfer) for timing and interpolation. A layer names its `clip`, optional `mode` (`"replace"` by default or `"add"`), a scalar `weight` track and a `mask` of joint weights in [0,1]. Omitted names in a mask receive zero. The layer plays from `start` to `end` in scene seconds. Its local time is `(t-start)*speed+offset`. It holds the endpoints unless given `loop:"repeat"` or `"pingpong"`.
* After clips, `controls` add per-joint Euler `rotation` and XYZ `translation` tracks with optional scalar `weight`. Local hinges limit rotation. IK runs last in alphabetical control order. Each chain has consecutive parent-child joints. Supply vector tracks for `target` and optional `pole` in rig-local meters, a scalar `weight` and optionally `iterations` (1–128, default 24) for long chains. A two-segment solve is analytical. Longer chains use FABRIK. These inputs do not track paths on other objects.
* Inspect `objects.arm.rig` in `sw describe --json` for joint and clip names, bindings, sample rate and `ik.reach.maxResidual` in meters with `at` in seconds. The residual compares the final tip against the target across active samples. Partial weights, limits, competing chains and unreachable goals can all cause a miss.
* The compiler rebuilds motion from source after edits. It samples both endpoints at `rate` in Hz, rounded up to a whole number of intervals. By default it uses fps times motion substeps, capped at 240 Hz. Limits are 2,048 joints per rig, 1,000 Hz, one million intervals and a shared budget of 64 million joint steps plus 4,194,304 output rows. Choose a rate high enough for fast wrist turns and contacts.

### Layer shapes, joints and fabric

For a facial expression, use an indexed mesh with `deform` morph targets or a vertex cache. The engine applies those displacements first, then bind-space corrections, then bone transforms and finally the object transform. Normals follow changes to the surface. A correction has a radial shape in centered mesh coordinates or dense XYZ `offsets` in point order. A scalar `weight` track scales it. An optional `driver` peaks at the specified local joint rotations after solving and falls smoothly to zero at the given angular error. Multiple joints combine by root-sum-square.

```json
{"op":"set","path":"arm/sleeve","rigBind":{
  "correctives":{"fold":{
    "shape":{"center":[0,0,0.06],"radius":0.15,"delta":[0,0,0.025]},
    "driver":{"rotations":{"elbow":[-90,0,0]},"widthDegrees":55}
  }}
}}
```

To animate a garment, put `cloth` and a binding on the same object and set `"skin":true` on one or more pins, e.g. `"pins":[{"edge":"yMax","skin":true,"release":0.8}]`. The cloth starts in the initial pose. These vertices follow their own weighted bone motion until release. Other vertices respond to the cloth solver. The renderer reads the solved positions once. A skin pin cannot also target an object. Use joint-mounted collider shapes for body contact. Cloth takes over the position track, so leave `deform` off that garment.

### Groom a surface

The [brush example](examples/scenes/brush.ops.ts) combines a guide groom, animated tip sway, skin weights and a rigid handle. `groom(surface, options)` takes a TypeScript mesh. It outputs a single indexed mesh centered for `add`, root records and a helper for sparse morph targets.

```ts
import { groom } from "scenewright/character";
import { add } from "scenewright/scene";

const tuft = groom(surface, {
  count: 600, seed: 51, radius: 0.00012, length: 0.017, segments: 7, sides: 4,
  taper: 0.15, curl: 0.0002, turns: 1.4, variation: 0.16,
  density: r => Math.max(0, r.normal[1]), weights: surfaceWeights,
});
const fur = add("arm/tuft", {...tuft.part,
  deform: {kind:"morph",targets:{wind:tuft.sway([0.004,0,0],{keys:[[0,0],[1,1]]})}},
});
```

Supply `surface` in rig space with one `surfaceWeights` map per source vertex. The sampler distributes roots by triangle area. Each root records `point`, `normal`, `uv`, `triangle` and `barycentric`. With weights, the strand inherits its interpolated root binding and the returned part includes `rigBind`. Omit weights for a standalone prop. The `density` callback returns an acceptance probability. Use `length` as meters along the normal, or as a multiplier on user-authored `guides` (root-first polylines). Each strand blends its three nearest guides sampled by arc length. `clump` pulls tips toward the closest guide. `comb(root,t,center)` can redirect the centerline. Set `curl` and `frizz` in meters.

Strands are tapered, open-ended tubes. U runs from root to tip and V identifies the strand and angular sample. The triangle budget is one million per groom. The generated mesh and targets persist in the document. Edit the generator to change density or guides. The renderer uses the mesh material, including optional anisotropy. There is no specialized fiber scattering.

### Simulate a groom

The [fringe example](examples/scenes/strand-motion.ops.ts) slides a support along a rail while a gust bends the hanging fibers against a brass crossbar. Its authoring script checks contact, length and motion before returning the operations.

```sh
sw new fringe.scene.json
sw do fringe.scene.json -f examples/scenes/strand-motion.ops.ts
sw check fringe.scene.json
```

```ts
const {deform, stats} = tuft.simulate({
  duration: 1, rate: 24, substeps: 5, iterations: 8,
  gravity: [0, -9.81, 0], wind: t => [0.3 * Math.sin(6*t), 0, 0],
  drag: 8, damping: 3, bend: 50,
  colliders: [{kind: "sphere", center: [0.015, 0.02, 0], radius: 0.008}],
});
const moving = add("arm/tuft", {...tuft.part, deform});
```

`simulate` bakes an ordinary vertex cache. Use it in place of the sway morph. Each generated strand has its own centerline with the root ring pinned to the surface. Fixed substeps integrate Verlet motion and the solver projects segment lengths and nearest contacts on finite segments. The proxy radius includes the larger strand radius at each segment's ends. A capsule takes endpoints `a`, `b` and a radius. Endpoints, sphere centers, gravity (m/s²) and air velocity (m/s) each accept a vector or a time callback. `drag` couples motion to the air across the strand, `damping` removes velocity, and `bend` restores the original curvature. These rates are per second.

By default the solver runs in the source mesh's coordinates. For inertia from a moving support, supply `frame(time,root)` returning a position and unit quaternion that map the source into simulation space. Supply gravity, air velocity and proxies in that same space. The solver removes this transform when writing the cache. Use matching rig motion or an object transform at playback. This keeps the roots attached when the renderer applies skinning. Rerun the authoring program after changing support motion or collider paths.

Inspect `stats.maxRelativeStretch` for the largest absolute fractional change in link length and `stats.maxPenetration` for the largest residual overlap in meters after projection. `stats.maxTipOffset` measures displacement from the moving rest tip and `stats.projections` counts contact corrections. More iterations can reduce errors. Increase substeps for fast motion and the cache rate for close-ups. Contacts are sampled and one-way. Fast proxies can tunnel, interpolation can clip, and constraints can conflict near a pin. Strands do not collide with one another.

The cache includes both endpoints, up to one million vertex samples. The requested rate is rounded up to fit a whole number of intervals. Each run accepts up to 480 Hz, 32 substeps, 64 iterations, 64 proxies and 16 million constraint visits. Use fewer segments or sides for longer shots.

## Scripted rigs and baked motion

For arbitrary callbacks, import `scenewright/character` from a TypeScript operations file. The [working example](examples/scenes/character.ops.ts) animates two flexible lamp stems and rigid attachments with the same rig. It puts linear skinning on the left and dual quaternions on the right. Regenerate the motion by applying the program to an empty document.

```sh
sw new character.scene.json
sw do character.scene.json -f examples/scenes/character.ops.ts
sw check character.scene.json
sw view character.scene.json --size 960x540 -o character.png
```

## Define and pose a hierarchy

```ts
import { skeleton, solveIK, fk, bakeSkin, jointOperations } from "scenewright/character";
import { add, program } from "scenewright/scene";

const arm = skeleton([
  { name: "shoulder", offset: [0, -0.5, 0] },
  { name: "elbow", parent: "shoulder", offset: [0, 0.5, 0] },
  { name: "tip", parent: "elbow", offset: [0, 0.5, 0], influence: false },
]);
const motion = (t: number) => solveIK(arm, {}, {
  chain: ["shoulder", "elbow", "tip"],
  target: [0.3, 0.23 + 0.11 * Math.sin(3*t), 0.1],
  pole: [-1, 0, 0],
}).pose;
const sampling = { duration: 2, rate: 60 };
export default program(
  add("arm", {position:[0,0.6,0]}),
  add("arm/sleeve", {
    shape:{kind:"tube",path:Array.from({length:41},(_,i)=>[0,i/40-0.5,0]),straight:true,radius:0.05},
    skin:bakeSkin(arm,motion,sampling),
  }),
  jointOperations("arm",arm,motion,sampling),
  add("arm/shoulder/elbow/tip/ball",{shape:{kind:"sphere",radius:0.06}}),
  {op:"render",duration:2},
);
```

Joint offsets are parent-relative meters. Put parents before children. Rest rotations and pose rotations accept scene Euler degrees in Y·X·Z order or unit quaternions in [x,y,z,w] order. Use `axisAngle(axis,degrees)` or `quaternion(rotation)` to create a quaternion. A pose contains changes from rest, such as `{elbow:{rotation:[0,0,40]}}`. Translation adds to the rest offset. Rotation follows the rest orientation. An optional `hinge:{axis:[0,0,1],min:-120,max:0}` restricts a local joint to one axis. All kinematics use rigid joint transforms. Scale the containing scene object for whole-rig sizing.

`fk(rig,pose)` returns the position and quaternion for each joint in the rig's space. `transformPoint(frame,local)` evaluates an attachment. `solveIK` uses analytical two-link reach or FABRIK for longer consecutive chains. It returns `{pose,residual,reached}`, with residual measured in meters after joint limits and optional partial `weight`. Set `tolerance` and `iterations` for long chains. A pole chooses the bend of a two-link chain or seeds the longer solve. A limited or unreachable chain may retain a residual.

## Motion clips and transfer

```ts
import { clip, blend, layer, retarget } from "scenewright/character";

const nod = clip([
  [0, {}],
  [0.25, {head:{rotation:[15,0,0]}}, "smooth"],
  [0.5, {}, "smooth"],
], {loop:true});
const at = (t: number) => layer(walk.sample(t), nod.sample(t), 0.8);
const mixed = blend(at(0.2), idle.sample(0.2), 0.6, {head:1, neck:0.5});
const transferred = retarget(sourceRig, targetRig, mixed, {skull:"head"});
```

Assume `walk`, `idle` and the rigs in this snippet are supplied by the author. Clips are lists of full poses starting at zero seconds. Missing joints use rest. Each destination key chooses linear, smooth or step timing. Rotation uses shortest-arc spherical interpolation, so add intermediate keys for spins. `blend` interpolates two poses. `layer` applies an additive local pose. A mask assigns per-joint amounts and leaves unlisted joints untouched. Retargeting uses destination-to-source names, defaults to identical names and converts rotations through the two bind orientations. Translation scale defaults to the ratio of total segment lengths. Override it with the fifth argument. Re-solve contacts after transfer to differently proportioned characters.

## Deformation and weights

`bakeSkin` makes a serializable `skin` for an ordinary scene object. The scene stores a bind-space bone palette for each sample and uses the GPU to evaluate positions and normals. Sample rate defaults to 60 Hz. Samples include both ends of the requested interval. Between them, translations interpolate linearly and rotations use normalized shortest-arc interpolation. After the final frame the last pose holds. `jointOperations` emits keyed groups for rigid attachments, with continuous Euler angles across wraparound.

* Define the skeleton in the **centered mesh's local coordinates**. Bone envelopes run from the joint to its first child or a local `tail`. The `radius` parameter controls influence falloff. End effectors can set `influence:false`.
* Default weights use the four strongest inverse-distance envelopes and normalize per vertex. For an authored mesh, `bindWeights(mesh,envelopes(rig))` returns those weight maps. Edit them, use `smoothWeights(mesh,weights,iterations,strength)` to smooth along triangle edges, then pass `weights` into `bakeSkin`. Vertex-indexed data in documents requires a non-flat `mesh` with one entry per point.
* `method:"linear"` averages rigidly transformed points. The default `"dualQuaternion"` aligns quaternion hemispheres and preserves cross sections under twist. Both use rest-space correctives before bone blending.
* Each entry of `correctives` accepts `weight:(pose,time)=>number` and either `offsets` in meters per vertex or a local `{center,radius,delta}` with smooth radial falloff. The animation stores its sampled scalar weights. Correction normals are computed from the changed triangles.
* `poseMesh(mesh,skin,time)` returns the CPU-evaluated geometry for baking or inspection. In a film `skinned(mesh,skin,options)` emits a live vertex buffer for the raster and ray paths.

## Document format and limits

A baked `skin` contains `method`, `rate`, `bones` and `frames`. Each bone has `name`, `head`, `tail` and `radius`. Each frame has one [tx,ty,tz,qx,qy,qz,qw] row per bone. Apply the rotation about the mesh origin, then translation. These are bind-to-pose transforms. The document stores that palette for `bakeSkin` output. For `rig` and `rigBind` it stores the editable source and regenerates palettes in memory.

Instances and external model parts cannot be skinned. Animated camera targeting evaluates skinned points on engine-built triangle meshes and estimates primitive bounds with samples. Scene placement uses the undeformed rest bounds. IK does not prevent penetration or conserve muscle volume. Skinning transports corrected vertex normals and can show creases under extreme bending. The GPU trace path uses conservative padding around a moving mesh.

The CPU tests in `crates/scenewright/tests/character.rs` and `rig_document.rs` cover rig math, named edits, copy, clip wraparound, reach residuals, twist preservation, correction timing, deformation order, cloth pins, grooms, document replay and GPU kernel compilation.

## Walking, contacts and motion edits

[The walking example](examples/scenes/walk.ops.ts) builds a full articulated biped. It supplies a periodic stride, heel-to-toe foot orientation, pelvis sway, spine counter-rotation, alternating arm swing and a traveling camera. The contact solver applies fixed ground anchors during stance. The authoring program measures the residual over 121 times, including double support, and rejects an active lock if the sole misses its anchor by more than 1 mm. The integration test separately checks the emitted child transforms.

```sh
sw new walk.scene.json
sw do walk.scene.json -f examples/scenes/walk.ops.ts
sw check walk.scene.json
sw render walk.scene.json -o walk.mp4
```

`retime(motion,[[outputTime,sourceTime],...])` maps time piecewise linearly. Repeating a source time holds a pose and a descending source interval plays in reverse. `remapMotion(sourceRig,targetRig,motion,{names,times,scale})` combines the time map and bind-pose retargeting. Apply the contact pass after retargeting and retiming so it works in the final skeleton's space.

```ts
import { detectContacts, lockContacts, type Probe } from "scenewright/character";

const probes: Probe[] = [
  {chain:["leftHip","leftKnee","leftAnkle"],offset:[0,-0.092,0],pole:[-0.12,0.4,1]},
  {chain:["rightHip","rightKnee","rightAnkle"],offset:[0,-0.092,0],pole:[0.12,0.4,1]},
];
const settings = {duration:3, rate:60};
const holds = detectContacts(rig, motion, probes, {
  ...settings, ground:0, height:0.025, speed:0.18, minimum:0.12, fade:0.06,
});
const clean = lockContacts(rig, motion, holds, {
  ...settings, root:"pelvis", follow:0.45, smoothing:0.075, maxCorrection:0.09,
});
const atOneSecond = clean.sample(1);
const contactErrors = clean.errors(1);
```

Detection checks the speed of each offset point in meters per second and its distance to a plane. Supply a ground height, `{normal,offset}` for an inclined surface, or `false` for stationary holds such as a hand on a rail. Each detected interval stores the mean anchor and midpoint orientation. These are estimates. Edit the list for intentional sliding, or author the intervals directly. Set `anchor`, `pole` or `orientation` to a function of time to follow a moving support. `orientJoint` sets a joint's world rotation while respecting its hinge.

`lockContacts` first smooths the shared drift over neighboring samples. It then adjusts the root within `maxCorrection` to bring targets into reach, solves the limbs, and restores the end orientations. Its result supports arbitrary time queries. Inspect `correction(t)` and `errors(t)` to find conflicts. Two mutually unreachable anchors, competing chains sharing joints or restrictive hinges can leave residual error. This kinematic pass has no balance dynamics or collision detection.

For corrective shapes, `poseWeight(pose,{elbow:{rotation:[75,0,0]}},30)` returns one at the specified pose and falls smoothly to zero at 30 degrees of angular error. Pass it as a `weight` callback to `bakeSkin`. Multiple named joint errors combine by root-sum-square.
