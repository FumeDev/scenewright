# Cameras and shutter sampling

Build a two-subject pan, zoom and dolly with [optics.ops.json](examples/scenes/optics.ops.json).

```sh
sw new optics.scene.json
sw do optics.scene.json -f examples/scenes/optics.ops.json
sw check optics.scene.json
sw view optics.scene.json --at 1 --size 960x540
```

## Rig

Both orbit `target` and fixed-stand `lookAt` accept a path, a list of paths, a point or a keyframed point. When following paths, the rig aims at the center of the world bounds of their drawn descendants. The bounds are recomputed as objects move. For a point, give an explicit orbit distance. For a moving group changing size dramatically, keyframe distance or zoom to maintain framing. Automatic fill uses the initial bounds.

The rig first adds `targetOffset` in world meters. A positive `damping` adds follow lag using an exponential low-pass filter, with its time constant in seconds. An orbit camera travels with the resulting target. A camera given `position` pans from its stand. Animate the optional `travel` translation relative to the stand in world meters.

```json
{"op":"camera","name":"rail","position":[0,1.6,4],"travel":{"keys":[[0,[0,0,0]],[2,[1,0,0]]]},"lookAt":{"keys":[[0,[0,1,0]],[2,[0.7,1,0]]]},"damping":0.1}
```

## Lens and sensor

- `focalLengthMm` takes a positive number or zoom keyframes. `sensorMm` is [width, height] in millimeters, defaulting to [36, 24] for a physical lens. The output image is center cropped from the sensor. At 16:9, the active height of this gate is 20.25 mm. Vertical FOV equals twice the arctangent of active height divided by twice the focal length.
- Existing `fov` cameras retain their legacy 24 mm active height unless a sensor is given. Setting `fov` replaces a previous `focalLengthMm` and vice versa.
- `aperture` is the f-number. The thin lens defaults to a circular pupil. `apertureBlades` selects a regular polygon with 3 through 64 blades. Use `focus` for a tracked object path, a distance in meters, or a keyframed distance. If omitted the target stays sharp. The path tracer computes depth of field and shutter blur.
- `shutterSeconds` takes precedence over the scene's `render.shutter` fraction and must fit inside one frame. Exposure runs forward from the frame timestamp. In a film, `world()` uses the film's frame rate for motion sampling, shutter timing and readout. Each duration in seconds must also fit one frame at that rate.
- Setting `iso` opts into relative photographic exposure and requires both `aperture` and `shutterSeconds`. The gain is `render.exposure × (iso / 100) × shutterSeconds × 1024 / aperture²`. The reference gain is one for ISO 100, f/4, 1/64 s. Lighting units are scene-relative. Omitting ISO leaves the original exposure multiplier unchanged.
- `render.lens` adds image processing to finished scene images. `balance` is an RGB multiplier, `distortion` a radial coefficient, and `dispersion` equal and opposite red/blue offsets. The normalized radius reaches one in a frame corner. Positive distortion samples farther from the center. These operate after the stage's tone map. The pinhole projection used by inspection excludes this postprocessing.

## Temporal accuracy

The GPU executor evaluates each shutter sample at its own time. Top-level transforms without physics and with vector scale preserve their authored curves. Composed transforms, animated camera tracking and zoom use interpolated samples. With a path-traced shutter the default is four intervals per frame. `render.motionSubsteps` accepts 1 through 32. Increase this to keep the largest nested rotation comfortably below 180 degrees per interval and resolve fast changes in direction. Sample density affects memory and scene compilation time. Physics remains on its existing solver clock.

Rotations crossing ±90 degrees of pitch now choose a continuous equivalent Euler representation. The tracer checks angular signals even if the shutter's endpoint matrices coincide. Motion diagnostics use rounded support for moving spheres and a conservative cylindrical bound for moving surfaces of revolution. The cylinder contains hollow parts too, so diagnostics can still flag motion inside a hole.

The native path tracer defaults to global shutter. To simulate rolling capture, add `"rollingReadoutSeconds":0.008` to a camera. This schedules the shutter progressively later from the top to the bottom of the image. The full scan delay can be up to one frame. The exposure duration itself comes from `shutterSeconds` or the existing shutter fraction and can overlap the following frame. Set `readoutBands` to control temporal resolution. The default is 32 horizontal scan groups. Setting it to the output height times each scanline independently. Fewer groups reduce GPU work and can cause visible steps in fast motion. The fast tracer still caches lighting from the start of the frame. Use the reference tracer for rapidly changing illumination.

The corresponding TypeScript stage and image options take `rollingReadout` in frame intervals and `readoutBands` as a count. The real-time rasterizer and web player do not simulate this scan.

## Deforming geometry during an exposure

The native path tracer evaluates skinned vertices, cloth caches, shape keys and point caches at each shutter time, including each rolling scan group. It rebuilds normals or transforms them according to the deformation model, then updates the triangle data and acceleration structures. It restores the frame's nominal pose after each sampled image so a later guide or render reads the expected time. Neither the cloth solve nor the rigid-body solve runs again inside a scan. The fast renderer still uses a lighting cache.

To see the difference, apply [exposure.ops.json](examples/scenes/exposure.ops.json) to a fresh scene. Compare frame 0 with the authored full-frame shutter against the same view with `{"op":"render","shutter":0}`. Every point in the orange panel moves 1.3 m in one frame while the object transform stays fixed. The blurred panel should span the center of the view. The instantaneous view should show it at left.

In a TypeScript film, use `derive(() => { /* compute calls */ }, { shutter: true })` for a stateless group that completely overwrites its output buffers. Mark every time-dependent group in a chain, including any packing step that forwards the data. The renderer follows buffer dependencies back from a sampled image. A shader can read a simulation buffer, but a shutter-enabled group must own its output separately from frame-only writers. Ordinary `derive` and `simulate` groups remain at frame time. Cost grows with exposure samples and scan groups, including mesh and acceleration updates.

The shutter samples the available cached poses by interpolation. Fast motion between sparse authored poses needs more pose samples. The web player keeps compute at frame time. Diffraction and calibrated sensor response remain open.

## Cuts within a scene

Set `"cuts":[2,4.5]` on an animated camera to declare two discontinuities in its signals. Supply increasing times in seconds at frame boundaries inside the scene duration. At each cut, tracking damping and the fast renderer's history reset. The motion checker treats the edit as a cut. The keyframes still supply the new view. To avoid seeing a move between viewpoints, keep the old pose through its last exposure and switch to the new one on the cut frame. For example, at 24 fps with four motion substeps and a half-frame shutter, supply the last old pose at 1.989583333 seconds and the new pose at 2.0. Keep readout plus exposure short enough to finish before the transition.
