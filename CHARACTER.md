# Character motion

Import `scenewright/character` from a TypeScript operations file. The [working example](examples/scenes/character.ops.ts) animates two flexible lamp stems and rigid attachments with the same rig. It puts linear skinning on the left and dual quaternions on the right. Regenerate the motion by applying the program to an empty document.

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

A skin contains `method`, `rate`, `bones` and `frames`. Each bone has `name`, `head`, `tail` and `radius`. Each frame has one [tx,ty,tz,qx,qy,qz,qw] row per bone. Apply the rotation about the mesh origin, then translation. These are bind-to-pose transforms. The editable rig, IK controls and clips remain in the operations program. Changing them requires regenerating the palettes. The serialized document alone can replay the motion.

The scene validator rejects combined skin, cloth, deformation cache or instance rows on one object. External model parts are unsupported. Animated camera targeting evaluates all skinned points on engine-built triangle meshes and estimates primitive bounds with samples. Scene placement uses the undeformed rest bounds. The solver does not detect contact, handle muscle volume or simulate cloth. Skinning transports corrected vertex normals and can show creases under extreme bending. The GPU trace path uses conservative padding around a moving mesh.

The CPU tests in `crates/scenewright/tests/character.rs` cover rig math, clip wraparound, reach residuals, twist preservation, correction timing, document replay and GPU kernel compilation.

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
