# Scene dynamics

The solver reads scene paths, geometry, transforms and signal curves. The document stores the
inputs. Rigid poses and cloth samples are derived data. Both renderers consume the same motion.

## Try two complete scenes

From the Scenewright checkout run

```sh
sw new arm.scene.json
sw do arm.scene.json -f examples/scenes/joints.ops.json
sw describe arm.scene.json --json
sw check arm.scene.json
sw new drape.scene.json
sw do drape.scene.json -f examples/scenes/drape.ops.json
sw describe drape.scene.json --json
sw check drape.scene.json
```

[The arm](examples/scenes/joints.ops.json) drives a hinge with a speed curve, pulls a suspended
link through a ball joint and carries a welded weight. [The drape](examples/scenes/drape.ops.json)
drops fabric over a curved form under a gust of wind. Both examples are ordinary batches for
`sw do`. The TypeScript authoring module `scenewright/scene` exports `Physics`, `WorldPhysics`,
`Joint`, `Cloth` and `ClothPin` for the same inputs.

## Bodies and drives

Give a rigid object or group `physics: {}`. The entire subtree moves together. Mass is in kg.
Without a mass the solver estimates it from the parts' bounding boxes. The mass center and
principal moments use a box approximation. Put a body at its initial pose, then use world-space
forces to animate it. A nonphysical animated shape pushes bodies. Set `physics.body` to
`"none"` to exclude a shape or subtree from collision.

```json
{"op":"set","path":"cart","physics":{
  "mass":2.5,"velocity":[1,0,0],"spin":[0,0,0],
  "force":{"keys":[[0,[5,0,0]],[1,[5,0,0]],[1.1,[0,0,0]]]},
  "torque":[0,0.2,0],"linearDamping":0.04,"angularDamping":0.2
}}
```

- `velocity` in m/s and `spin` in degrees/s are initial conditions applied at `start` seconds.
- `force` in N acts on the center of mass. `torque` in N·m changes angular velocity. Both
  accept one vector or an animated vector signal. Damping coefficients are nonnegative inverse
  seconds. Explicit zero disables that damping.
- `ccd: true` requests continuous collision detection on uniformly scaled sphere parts. The
  solver advances by distance to the next surface along relative linearized motion and splits
  the interval at the hit. It tests the ground, fixed shapes, moving shapes and other bodies.
  Up to 16 splits per substep keep work bounded. This approximation can miss grazing hits,
  rapidly rotating targets or strong nonlinear acceleration. Other parts use discrete contact.
- `layer` assigns a rigid or fixed shape to one of 32 collision groups, numbered 0–31.
  `mask` is an unsigned 32-bit bitset of accepted groups. Both sides must accept the other.
  For example `{"layer":3,"mask":5}` accepts layers 0 and 2. The defaults are layer 0 and
  all bits enabled. The ground is on layer 0. A mask of zero disables every contact. The
  same test applies to swept contacts. Cloth has its own path-based filter.
- `world.physics` controls gravity and ground contact. `substeps` sets the minimum steps per
  1/120 s pose interval (default 4), `iterations` the joint and contact sweeps per step
  (default 16). Each accepts 1 through 256. The adaptive solver targets 4 mm travel with
  up to 64 steps by default. Explicit `maxTravel` in meters allows up to 256 steps. This
  bounds work, so the target can be exceeded at high speed.

## Joints

```json
{"op":"world","physics":{"gravity":[0,-9.81,0],"iterations":24,"joints":[
  {"kind":"hinge","a":"arm","anchor":[0,1.6,0],"axis":[0,0,1],"limits":[-35,45],
   "motor":{"speed":{"keys":[[0,60],[1,0],[2,-60]]},"maxEffort":25}},
  {"kind":"spring","a":"weight","b":"arm","anchorB":[0.9,1.6,0],
   "length":0.5,"stiffness":160,"damping":6}
]}}
```

`a` names the dynamic body root. `b` can name another body root or a static or animated object.
Omit `b` to connect to the fixed world. `anchor`, `anchorB` and `axis` are expressed in the
**initial world frame**. The solver carries anchors with their objects. `anchor` defaults to
the center of A. Contact between the joined bodies is disabled unless `collide` is true.

| Kind | What is constrained | Additional inputs |
| --- | --- | --- |
| `ball` | One common pivot. Both ends rotate freely | `anchor` |
| `weld` | Initial relative translation and orientation | `anchor` |
| `hinge` | Pivot with one free angular axis | `axis`, optional `limits` and `motor` |
| `slider` | Relative translation along one axis with orientation locked | `axis`, optional `limits` and `motor` |
| `distance` | Separation of two anchors | `anchorB`, optional `length` and compliance |
| `rope` | Maximum separation. Slack creates no push | Same inputs as `distance` |
| `spring` | Compliant separation with optional damping | Positive `stiffness` or `compliance` |

Distance, rope and spring use the initial separation by default. `anchorB` defaults to the center
of B and is required for a world endpoint. Set either stiffness in N/m or its reciprocal,
compliance in m/N. Damping in N·s/m requires positive compliance. Compliant constraints use
the velocity form of extended position-based dynamics (XPBD). Contact, friction and joint
impulses are updated together each iteration.

`limits` are [minimum, maximum] relative to the starting pose and must include zero. Hinge
angles are signed degrees, unwrapped over multiple turns. Slider coordinates are meters.
`motor.speed` accepts a scalar or curve in degrees/s or m/s. `motor.maxEffort` limits torque
in N·m or force in N. A sufficiently heavy load can stall the motor.

For positional control use `"motor":{"position":70,"maxSpeed":100,"gain":12,"maxEffort":25}`.
`position` accepts an angle in degrees, a slide in meters or a corresponding signal.
`gain` in inverse seconds controls the exponential convergence rate (default 16).
`maxSpeed` defaults to 720°/s for hinges and 10 m/s for sliders. Set one mode per motor.

A joint may detach at `release` seconds, or when its resultant force exceeds `breakForce` in N.
Welds, hinges and sliders also support `breakTorque` in N·m. Loads are measured from the
impulse across one step. At a sharp impact the peak depends on substep size. Broken links
release after the step that exceeded the load. Their former partners can then collide if
their masks and remaining links permit it. Inspect `detachedAt` and `detachedBy` in the
joint facts. Replay reconstructs active links and collision exclusions from these records.

Moving a subtree rewrites joint references. Copying a group carries its internal and world
joints with transformed anchors and axes. Explicit physical lengths and drive settings stay
unchanged. A link to an external body is left on the original. Removing or baking an endpoint
detaches its joints. The `bake` operation writes a rigid pose for a still.

## Triangle surfaces

Add `cloth` to an object whose shape supplies triangles, including a sheet, mesh, cage, patch
or geometry. Give it a render duration. Use a sheet with zero geometric thickness for a single
fabric layer. A closed, consistently wound mesh can act as a pressurized shell.

```json
{"op":"add","path":"panel","position":[0,1.3,0],"rotation":[90,0,0],
 "shape":{"kind":"sheet","detail":24,"outline":[[-0.6,-0.8],[0.6,-0.8],[0.6,0.8],[-0.6,0.8]]},
 "cloth":{"density":0.3,"pins":[{"edge":"zMin","release":1.4}],"wind":[0,0,2],
          "selfCollision":true,"subdivision":1,"iterations":10}}
```

- Mass comes from rest triangle area times `density` in kg/m² (default 0.25), shared between
  the corners. Exact coincident positions are welded for simulation. UVs and hard normal seams
  remain separate in the rendered mesh. Disconnected layers should start at distinct positions.
- `stretchCompliance` resists edge extension (default 1e-7 m/N). `bendCompliance` controls
  the signed angle between adjacent triangles (default 500 radians per N·m).
  `areaCompliance` adds a per-face area constraint. `volumeCompliance` preserves enclosed
  volume on a closed surface. Zero compliance is a hard constraint. Higher values soften it.
  The numerical behavior depends on element size and triangle distribution.
- `pins` select zero-based render vertex indices with `vertices`, or a rest-space boundary with
  `edge` set to `xMin`, `xMax`, `yMin`, `yMax`, `zMin` or `zMax`. An optional `width` includes
  a strip in local meters. Pins follow the owning object or a named `target` from the initial
  pose. `release` in seconds makes them free. Pin sets must be disjoint after welding.
- For cloth bound to a [character rig](CHARACTER.md#layer-shapes-joints-and-fabric), give
  at least one pin `"skin":true`, for example `{"edge":"yMax","skin":true}`. Each selected
  point then follows its own weighted skin pose. Omit `target` on these pins. Give coincident
  seam vertices identical bone weights since the simulation uses one representative per weld.
- `wind` is an animated world velocity in m/s. Normal drag uses triangle area, relative air
  velocity and `drag` (default 1). `pressure` in Pa accepts a scalar or animated signal and
  acts outward for positive values. `damping` is an inverse-second coefficient (default 0.2).
- `colliders` restricts contacts to listed object subtrees. Omit it to include eligible static,
  keyframed and dynamic rigid shapes. An empty list leaves the ground active unless
  `world.ground` is false. `thickness` is the contact distance in meters (default 0.005).
  `friction` limits tangential correction (default 0.35). `selfCollision` resolves nonadjacent
  particle pairs using a spatial hash. Edges can cross between samples. Other deforming
  objects and instance sets do not collide with cloth. By default, contact acts only on cloth.
- Set `twoWay:true` on any participating cloth to transfer normal and friction impulses to live
  rigid bodies, and transmit tension through pins attached to those bodies or their children.
  The solver updates linear and angular motion. Pins on animated or skinned characters still
  follow their authored poses. Release a pin to stop transmitting its load. A live pin skips
  contact against its own attachment body. Its neighboring vertices still collide unless you
  exclude that body with `colliders`.
- `substeps` (1–32, default 1) subdivides the fixed 120 Hz simulation clock.
  `iterations` (1–64, default 8) controls XPBD sweeps. Increase substeps for fast motion or
  strong loading. Increase iterations if the surface stretches more than desired.
- `subdivision` (0–2) optionally smooths the solved surface with Loop subdivision. The GPU
  receives one set of interpolation weights and the original particle tracks. It reconstructs
  positions and area-weighted normals at playback time. Smoothing can shrink silhouettes and
  move a rendered edge slightly off a pin. Collisions and statistics use the original mesh.
- The bridge limits each track to 64 MiB of XYZ samples and 65,536 unique simulated points.
  Refined meshes allow up to 250,000 triangles and 64 MiB of stencil weights. The native path tracer resamples deforming vertices at each shutter time.
  The raster and web previews show the frame pose. See [Camera motion](CAMERA.md).

## Inspect and replay

`sw describe FILE --json` reports per-body kinetic energy in J, normal impulse in N·s,
penetration in m, terminal velocity, spin and CCD splits under `physics.bodies`. Joint facts
hold the coordinate, maximum positional and angular deviations, peak resultant constraint loads
and peak motor effort. For a spring the positional deviation includes ordinary extension.
Each simulated surface has `objects[PATH].cloth` statistics, including mass, particle count,
peak relative strain, contact corrections and any enclosed volume.

For a two-way surface the report also includes `twoWay`, `rigidImpulseNs` (the net world vector
applied to rigid bodies), `pinImpulseNs` and `contactImpulseNs` (sums of absolute scalar impulses
during the iterative solve, in N·s). These magnitudes can include opposing corrections. The
surface statistics span the shared cached solve, even for a shorter playback request.

[The sling study](examples/scenes/sling.ops.json) drops a metal ball onto suspended fabric.
Run `sw describe sling.scene.json --json` after building it. Compare the ball's final height and
velocity with a version where `cloth.twoWay` is false. In that case the ball falls through the
fabric because contact only moves the cloth.

With `twoWay:true` and rigid bodies present, both systems advance on the rigid substeps,
including extra splits for swept contacts and releases. The largest requested substep count
sets the minimum. Each surface stores 120 Hz world-space samples in memory within the same 64
MiB budget. Render frames interpolate between them. A longer request recomputes the coupled
history from time zero because the rigid checkpoints omit particle and pin state.
Contacts are discrete, between points and signed-distance surfaces. Fast or very small
objects can pass between the particles. Use more points or smaller substeps. The rigid solve
runs first on each substep, followed by the coupled surfaces in path order. Large mass ratios
and competing constraints can require more substeps.

Rigid motion stores poses at 120 Hz and retains up to 32 restart points. Use
`world.physics.checkpointSeconds` (0.1–600, default 1) to adjust the interval. Extending a
solve or editing a later force, torque or motor key resumes from the last compatible checkpoint.
The next key ending a segment affects interpolation and is part of the comparison. Loops
are compared in full. Geometry, solver, mass and initial pose changes trigger a fresh solve.
External model buffers bypass disk reuse. `physics.resumedAt` records the restart time and
`physics.checkpoints` lists stored times. Cloth runs from its initial surface each time.

Rust callers can use `scene::physics::run`, `Baked::resume` and `scene::physics::cloth_track`.
Pass the resolved scene corresponding to the current document. The CPU acceptance tests in
`crates/scenewright/tests/dynamics.rs` include resumed-versus-fresh trajectories, motor loading,
thin-wall impact, moving pin release, shell pressure and the two example scenes.

## Particle and fluid scene programs

`scenewright/particles` solves finite batches in TypeScript while `sw do` builds a document.
The resulting objects use ordinary sampled positions, step visibility or a mesh point cache.
Replaying the saved document requires no fluid simulation. Change the source program and
rebuild to change the dynamics.

```sh
sw new beads.scene.json
sw do beads.scene.json -f examples/scenes/particles.ops.ts
sw check beads.scene.json
sw new basin.scene.json
sw do basin.scene.json -f examples/scenes/fluid.ops.ts
sw check basin.scene.json
```

[Two streams of beads](examples/scenes/particles.ops.ts) illustrates individual particle
motion. [The basin](examples/scenes/fluid.ops.ts) reconstructs a liquid surface from a
position-based fluid (PBF) solve. Both examples can be rendered with the normal scene commands.

```ts
import { simulateParticles, particleOperations } from "scenewright/particles";
import { program } from "scenewright/scene";

const motion = simulateParticles({
  duration: 2, rate: 30, substeps: 4, iterations: 3, seed: 17,
  radius: 0.02,
  emitters: [{ count: 36, position: [0, 1.3, 0], velocity: [0.3, -1.6, 0],
    interval: 1 / 30, spread: 0.16 }],
  wind: [0.3, 0, -0.1], drag: 0.4,
  colliders: [{ kind: "plane", normal: [0, 1, 0], point: [0, 0, 0], bounce: 0.45 }],
});
export default program(
  particleOperations("drops", motion, { color: "#408fab" }),
  { op: "render", duration: motion.duration, fps: motion.rate },
);
```

- World positions and radii use meters. Use `gravity`, `wind` velocity, `drag` in inverse
  seconds and optionally `acceleration(t, position, velocity, index)` for external fields.
  Wind can also be a function of time, position and index. Constant acceleration with
  linear drag uses the analytic integration step. The clock runs at `rate * substeps` Hz.
- Each emitter has a fixed `count` and initial `position`. Position and velocity may be
  functions of birth time and emitter-local index. `shape` distributes births in a box,
  solid sphere or regular grid. For a grid supply `cells:[nx,ny,nz]` and `spacing`.
  The product of the three counts must equal the emitter count. `jitter` perturbs
  starting coordinates in meters and `spread` perturbs velocities in m/s.
  Birth at `start + index * interval` rounds up to an output tick. `lifetime` is in
  seconds. Use pure callbacks and a fixed seed for reproducible motion.
- Supply analytic colliders explicitly. Planes, spheres, solid axis-aligned boxes and
  enclosing boxes (`"container"`) accept constant velocity, restitution via `bounce`,
  and `friction`. Contacts are discrete. Increase substeps for fast impacts.
  `contact` controls particle-particle restitution and friction. `contact: false`
  disables hard-core separation. Generated objects carry `physics.body: "none"`.
  There is no implicit feedback to independent scene rigid bodies.
- Add `fluid: {}` to solve positive density errors with a compact 3D Poly6 kernel.
  A spatial hash tests each occupied cell against itself and 13 forward neighbors.
  The solver rebuilds it after positions change. A pass that moves no particles
  reuses its pairs and densities for the final velocity response.
  `restDensity` defaults to 1000 kg/m³, `mass` to the density times a cube one particle
  diameter across, and `support` to four radii. `viscosity` sets the symmetric velocity
  mixing rate in inverse seconds, `relaxation` regularizes the pressure solve.
  Fluid particles allow closer contact than ordinary beads. The method resists
  compression and does not model a compressible gas, bubbles or surface tension.
- `motion.at(i,t)` and `motion.active(i,t)` query a trajectory. `motion.stats` includes
  peak neighbor count, candidate tests, accepted `neighborPairs`, contact corrections, peak speed
  and initial-to-final density behavior via `peakCompression` and `endCompression`.
- `particleOperations(path,motion,look)` emits up to 256 sphere objects with packed
  f32 position signals. `fluidSurface(path,motion,{origin,size,cells,material})`
  emits one closed triangle mesh with a point cache. `origin` is [minimum X, bottom Y,
  minimum Z]. `size` and `cells` are [X,Z] dimensions. A normalized compact kernel
  deposits each active particle's volume into vertical columns over the footprint.
  The integrated volume equals the active volume plus a uniform `film` (default
  1 mm). Use a matching container. The single-valued surface cannot depict airborne
  spray, overturning waves or cavities. Use `fluidVolume` for these.

### Free surfaces and spray

[The splash](examples/scenes/splash.ops.ts) sends two airborne ribbons into one another.
At impact the sheet can turn over, tear and leave separate droplets.

```sh
sw new splash.scene.json
sw do splash.scene.json -f examples/scenes/splash.ops.ts
sw check splash.scene.json --pathtrace
```

```ts
import { fluidMesh, fluidVolume, simulateParticles } from "scenewright/particles";
import { program } from "scenewright/scene";

const motion = simulateParticles({
  duration: 0.4, rate: 30, radius: 0.014, fluid: {},
  emitters: [{ count: 128, position: [0, 0.36, 0], velocity: [0.38, -1.0, 0],
    shape: { kind: "grid", cells: [8, 4, 4], spacing: 0.028 } }],
  colliders: [{ kind: "plane", point: [0, 0, 0], normal: [0, 1, 0] }],
});
export default program(
  fluidVolume("splash", motion, { cell: 0.014, material: "glass" }),
  { op: "render", duration: motion.duration, fps: motion.rate },
);
```

`fluidMesh(motion, seconds, options)` returns world-space `positions`, indexed
`triangles`, bounding-box `center`, signed `volume` in m³, `active` particle count
and nonzero lattice `samples`. Empty samples produce empty arrays. Compare
`volume` with `active * motion.stats.volume` when tuning the reconstruction.

The extractor evaluates a sparse, world-aligned 3D field. Each active particle
adds `max(0, 1 - distance² / support²)³`. Marching tetrahedra share lattice
crossings across cells. A monotone cubic uses the field gradients to refine each
crossing. Exterior shells and cavities receive opposite winding. The same lattice
origin on every frame reduces flicker as the bounds move.

- `cell` in meters defaults to one particle radius. Try half a radius in close-ups.
  Coarse grids can miss isolated droplets and close thin gaps.
- Meshing `support` defaults to 2.7 radii. This controls how far droplets can
  bridge, independently of the fluid solver's pressure kernel.
- `threshold` defaults to 0.56 in units of one particle's peak. Raise it to thin
  the liquid. `smooth` sets 0–3 pairs of Taubin smoothing passes, default 1.
  Both affect apparent volume. The mesh has no exact volume or collision constraint
  and can extend through a nearby wall. Empty cavities have no gas dynamics.

`fluidVolume(path, motion, options)` returns scene operations. Pass `at: 0.16` to
freeze a single mesh at that time in seconds. Omit `at` for a sequence, optionally
setting `stride: 2` to sample every second output tick. The first and final times
are included. Each nonempty frame creates an editable mesh in `path/frame.N` with
step visibility. Empty frames hide the preceding surface. This accommodates changing
topology, with no interpolation or velocity motion blur between snapshots. Every
snapshot resides in the scene, so prefer `at` for detailed stills or a small stride
study before committing to a long sequence.

### Cost and diagnostics

A solve accepts up to 32,768 particles, 2,048 emitters, two million sampled centers,
32 colliders, nine million particle passes, 30 million boundary visits and 160 million
neighbor candidate tests. Each time step budgets one pass per iteration and a final
velocity pass for every particle. A dense three-dimensional fluid typically reaches
the neighbor budget first. Reduce duration, iterations or kernel support if needed.
`neighborLimit` defaults to 64 and can be set up to 128. Overflow stops the solve
with a diagnostic before it returns operations.

The column surface allows 160,000 vertex samples and eight million candidate kernel
taps. A free-surface request allows 128 snapshots, 24 million candidate kernel taps,
1.2 million nonzero samples and 360,000 triangles **in total**. Lower `maxTriangles`
to detect excessive document size sooner. Increase `cell` or `stride` to reduce cost.

[Particle tests](crates/scenewright/tests/particles.rs) cover trajectory math, budgets
and volume integration. [Free-surface tests](crates/scenewright/tests/liquid.rs)
exercise the embedded runtime with 4,096 compressed particles, compare neighbors
with exhaustive search, count oriented edges on a hollow shell and stacked droplets,
check visibility at birth and death and compile the splash shaders. For an
opt-in 32,768-particle test run
`cargo test -p scenewright --test liquid full_particle_budget -- --ignored --nocapture`.
It times a single 0.01 s step with two pressure iterations and one reconstruction,
excluding document output and rendering.
