# Scenewright for agents

Use `sw guide` for an offline index. Look up a method or material directly with `sw guide liftCloth` or `sw guide printed layers`. `sw guide grip --list` finds all matching sections. Use `sw doc MODULE` for types and `sw examples show NAME.ts` for a runnable film.

Use this file on a computer with the current `sw` command installed. It includes a complete first project, recipes for the scene and film APIs, and a command reference. No engine checkout, global skill, example directory, npm project or Blender installation is needed. Work in a writable project folder. Commands use a POSIX shell. Adapt quoting for other shells.

For physical action start with [Film motion checks](#film-motion-checks). For general 3D films, start with [Native scenes inside films](#native-scenes-inside-films). For a document or a first CLI session read [First project](#first-project) and [Scene editing](#scene-editing). Then jump to the chapter for the current task. For an existing project, begin with `sw describe` or `sw graph`. Keep the user's scene, source operations, media, history and overrides intact. For a compact outline in a terminal, run `grep -n '^##' SW_AGENT_GUIDE.md`.

| Task | Where to start |
|---|---|
| Model deforming surfaces, light and test GPU geometry | [GPU motion and surface modeling](#gpu-motion-and-surface-modeling) |
| Combine typed native 3D with labels, WGSL and shared depth | [Native scenes inside films](#native-scenes-inside-films) |
| Frame a moving subject and compare lights | [Direct a native shot](#direct-a-native-shot) |
| Solve timed mechanisms, handoffs and loops | [Mechanisms](#mechanisms-timed-handoffs-and-collision-checks) |
| Check flicker, holds, contact, loop seams and restart exports | [Adaptive previews and motion diagnostics](#adaptive-previews-and-motion-diagnostics) |
| Locate the source for a task or save all examples | [Example map](#find-a-runnable-example) · [Extract the files](#optional-extraction-from-one-markdown-file) |
| Start empty and get a still or movie | [First project](#first-project) |
| Change an existing scene, place parts, undo or reuse a definition | [Scene editing](#scene-editing) |
| Build procedural fields and generate operations with TypeScript | [Fields and reusable assemblies](#fields-and-reusable-assemblies) |
| Choose a modeling method, edit a mesh, query faces, scatter parts | [Modeling and procedural geometry](#modeling-and-procedural-geometry) |
| Author finishes, PBR maps, UDIMs, bump and physical relief | [Materials and textures](#materials-and-textures) |
| Light with radiance, glass, spectra, caustics, subsurface and fog | [Light transport](#light-transport) |
| Frame and move a camera, set exposure, shutter and cuts | [Cameras and shots](#cameras-and-shots) |
| Key motion, attach a rig, groom, simulate or bake | [Animation and simulation](#animation-and-simulation) |
| Test framing, motion, visibility and image objectives, fit edits | [Verification and fitting](#verification-and-fitting) |
| Combine scenes with text, footage, audio, effects and GPU programs | [Films and compositing](#films-and-compositing) |
| Inspect, render, debug, export or run a live session | [Rendering and delivery](#rendering-and-delivery) · [Live editing and exports](#live-editing-and-exports) |
| Look up commands, flags and recovery steps | [Command index](#command-index) · [Troubleshooting](#troubleshooting) |

## Public assets with sw assets

If external assets are permitted, start by looking at actual candidates. Reuse the geometry, materials, rig and motion that suit the brief. Keep the physical interaction editable. The catalog runs outside the film. Rendering and editing use only files in the project.

```sh
sw assets search
sw assets search --kind model --json
sw assets preview --top 12 -o models.jpg
sw assets import 1 -o assets/lead
sw assets search satin
sw assets import 1 -o assets/weave
sw assets search --kind environment
sw assets import 1 -o assets/light
sw assets verify assets --licenses
```

Numbers refer to the last search. Use `provider:id` for stable selection. `sw assets search` lists local packages under `SW_ASSET_LIBRARY`. You can set that variable to an unpacked library folder. Each immediate subfolder contains an asset.json, receipt.json and maps. Set `SW_ASSET_OFFLINE=1` to forbid fetching. `SW_ASSET_CACHE` changes the separate HTTP and search cache. To build a library use `sw assets import ... -o /your/library/name`. From a film project, run import again from the catalog into a fresh project-relative folder. Choose a location within the editable deliverable, and include the package with the source. Preserve attribution and any redistribution restrictions. Use Python 3.9+ for the CLI and ImageMagick 7 for the optional contact sheet.

```ts
import {video} from "scenewright";
import {assets} from "scenewright/assets";
import {surfaces} from "scenewright/surfaces";

const lead=assets.character("assets/lead","lead",{loop:true});
const weave=assets.material("assets/weave",{woven:true,dye:"#633971",repeat:[2,4]});
const set=surfaces({parts:[lead],patches:{
  panel:{cells:[80,32],position:"vec3f(2.5*u-1.25,2.5*v,-.7+.032*cos(42.*u))",...weave}
}});
export const study=(t:number)=>({groups:lead.groups,bounds:lead.bounds,
  joints:lead.rig.bones,clips:lead.clips,warnings:lead.warnings});
export default video({size:[720,980],duration:3,fps:24},()=>set.render({
  camera:t=>({eye:[.35,1.1,3.6],aim:[0,.86,0],fov:33}),
  environment:assets.environment("assets/light",{strength:.55,rotation:25})
}));
```

Run `sw study film.ts --at 0 --json` first. Use `model` for props and `character` for a figure. Both return the same editable object. Choose a unique shader-safe name. `height` rescales to metres and grounds the model. `at` translates it. Omit height and keep `origin:"source"` for a rig driven in native metres. `socket("leftHand",t)` returns a posed attachment after scale and translation, before any extra shader `place`. `groups` maps source material names to the mesh patch names used by `s.intersections`. `materials:{"Brass":{roughness:.24},"Stand":false}` edits a surface or hides a group. Replace a finish with another `assets.material`. For articulated action, see `sw guide actorPose`, `sw guide wearAndReach` and `sw guide "Imported hands"`.

### Asset providers and licenses

```sh
sw assets search "brass" --provider polyhaven --kind model
sw assets import polyhaven:antique_ceramic_vase_01 --height .33 -o assets/prop
sw assets search "marble" --provider ambientcg
sw assets import 1 --size 2k -o assets/floor
sw assets search "studio" --provider polyhaven --kind environment
sw assets import 1 -o assets/room
sw assets import character.glb --source "source URL" --author "creator" --license "SPDX ID" -o assets/lead
sw assets rig figure.glb --auto -o assets/rig
sw assets retarget dance.fbx --to assets/lead -o transfer.ts
sw study transfer.ts --at 0,.5 --json
```

- Poly Haven provides CC0 models, materials and HDRIs. ambientCG provides CC0 materials. Start at 1k and increase resolution for close views. Map availability depends on the provider and size.
- Import MakeHuman or MPFB characters as skinned GLB. Use a licensed local Mixamo FBX for animation. The CLI uses Blender in background mode for FBX, OBJ, BVH and DAE conversion when installed with the relevant importer. Check the original terms before sharing editable assets. `retarget` writes a TypeScript motion binding. Choose the correct clip in the generated source.
- `--provider sketchfab` searches downloadable models. For downloads supply your own OAuth grant via `SKETCHFAB_ACCESS_TOKEN` outside the film. `sw assets search jug --provider objaverse --license cc0 --shard 000-000` searches one metadata shard at a time. Change the shard to expand coverage. To search your own subset, set `SW_OBJAVERSE_INDEX` to a local JSON object keyed by UID with records containing name, author, license, source url and path such as `glbs/000-000/UID.glb` in the AllenAI dataset. Review the terms before using `--accept-license` for either provider. Include creator, source URL and license with the work.
- `verify --licenses` validates package hashes and checks that provenance is recorded. It cannot establish rights to use a file. Keep unknown licenses out of distributed projects. Search responses are cached for one day. Imported project packages are independent of the cache. Only import trusted content.

### Texture maps and HDR lighting on moving surfaces

Use `assets.material` with `clothPart`, wardrobe `.part` or any patch. `repeat:[across,down]` uses the original UVs. `tint` multiplies base color. `dye` preserves luminance variation under a new hue. `normal` controls normal map strength. `woven:true` enables yarn sheen with `angle` in degrees. Roughness and metal can be overridden. For procedural accents append to `paintSetup` and mix `swAssetColor` with your detail. Preserve the existing setup when using these variables. Use `maps:"color"` on distant objects or `maps:"none"` to isolate the base shape. Keep fabric attached to its UV through deformation. Surface checks must cover any added displacement.

The material atlas uses filtered mip levels. Set `textureSize` (default 1536) and `textureBudgetMiB` (default 384) in the render options. Alpha masks are clipped in the main view. Blended materials use an approximate cutout. Shadow and ray hits use the underlying triangles. Height maps stay available on disk for explicit displacement. Environment rotation is in degrees and strength multiplies linear light. The HDR image supplies filtered reflections and ambient lighting. Choose the background and the shadow-casting sun separately. For transmitted light or scene reflections, spread `glass({ior:1.5,distance:.1})` or `reflector()` from `scenewright/transport` onto a patch. Closed shells require entry and exit. For a thin open pane use `wall:.003`. Budget secondary rays with `rayDepth`. Nested glass and caustics remain approximate.

### Importing glTF and GLB

Run `sw assets import source.glb -o assets/fox` with a fresh destination. Accepts glTF 2.0 JSON with local sidecars or embedded data and binary GLB. Requires only the Python standard library. Keep dependencies beneath the source folder. The unpacker rejects URLs, absolute paths, parent traversal and escaping symlinks. It creates `asset.json` and adjacent `image_N.png`, `.jpg` or `.webp` files. Keep these together. Existing files are protected. Inspect `warnings` before rendering.

Coordinates, units and UV origins follow glTF. Node translation, XYZW quaternion and scale are local. Parent -1 denotes no parent. Traverse children from the selected scene roots. A skin's per-vertex joint numbers index `skin.joints`, which holds node indices. Bind matrices are column-major. For world-space skinning blend `jointWorld × inverseBindMatrix` per vertex without multiplying by mesh world again. An animation channel replaces one local TRS component. Use short-arc quaternion interpolation for LINEAR rotations. CUBICSPLINE stores incoming tangent, value, outgoing tangent per time in seconds. Normalize interpolated rotations. A file with nodes and animations alone can drive another rig.

Triangle primitives contain nested positions, normals, optional uv, joints, weights, colors, tangents and flat triangle indices. PBR maps use relative file names. Base color and emissive textures are sRGB. Other maps are data. Metallic is blue, roughness green, occlusion red. Shared UV transforms are baked into uv. Different per-map UV transforms use the first map and emit a warning. Normals missing from the source are area-weighted. Point and line meshes are skipped, morph targets use their base pose, and required unsupported extensions such as Draco or meshopt need uncompressed re-export. An imported manifest does not by itself establish renderer support for every channel.

### Automatic body rigging

`autorig(data)` from `tools/sw_autorig.py` edits an unpacked manifest in place and returns it. Start with a single unskinned static figure in the active scene. Use world +Y up, straight outstretched arms in a T or A, feet separated, shoes pointing forward. Remove floors, props and other characters. Existing skinning or animations are rejected. The tool infers facing direction, arm slopes, leg centres and torso height from mesh cross-sections. It appends a 22-joint skeleton with normalized weights (up to four influences), preserving mesh vertices and node transforms. Each mesh has its own bind matrices.

Inspect `data.autorig` and `warnings` for estimated height, forward, arm drop degrees and limitations. Shape-based estimation can misplace shoulders, wrists, toes and the spine, especially with oversized clothes or unusual proportions. Hands and head move as rigid groups. Test shoulder elevation, elbow flexion and a squat before committing to a long shot. Keep an artist-authored rig when one exists.

### Pose a GLB rig or transfer a clip

Use imported asset manifests. Reuse the rig and mapping for every frame.

```ts
import {rig,retarget,actorPose,actorDimensions} from "scenewright/retarget";
import {actor} from "scenewright/actor";
const src=rig(motionAsset), dst=rig(characterAsset);
const move=retarget(src,dst,{matchDirections:true});
const clipPose=(t:number)=>move(src.pose(t,{clip:0,loop:true}),{leftIndex2:[18,0,0]});
const person=actor(actorDimensions(dst));
const performancePose=(t:number)=>actorPose(dst,person.solve({
  leftHand:[.26,1.15,.25+.065*Math.sin(t)],turn:[0,14*Math.sin(t),0]
}),{anchor:"legs",reach:true});
```

- Inspect `dst.bones` and `move.matches` (target index → source index). Mixamo, common Blender/Unreal and humanoid names are recognized. Override with `rig(asset,{bones:{hips:"Body",leftUpperArm:13}})` or `retarget(src,dst,{map:{targetName:"sourceName"}})`. Exact node names also match unless `names:false`. Use numeric indices for duplicate names.
- `dst.rest` uses imported node TRS. `dst.pose(seconds)` samples clip zero, clamped by default. Choose a clip by name or index, or `clip:null` for rest. `dst.change(p,{leftHand:[0,12,0]})` adds local rotations (XYZ degrees in Y·X·Z order or XYZW). Check imported bone axes. `dst.blend(a,b,weight)` blends locals on one rig.
- By default transfer uses rest-relative world rotations and hip displacement scaled by leg length. Use `root:false` to skip displacement, `matchDirections:true` to align arm and leg segments even for different bind stances. Non-root translations and scales retain target rest values.
- Actor assumes world metres, +Y up, +Z forward, anatomical left +X. `actorDimensions` estimates proportions from limb sockets. `anchor:"legs"` places the midpoint of the thigh sockets at actor hips instead of the pelvis pivot. `reach:true` re-solves both two-link chains toward solved wrists and ankles, clamping out-of-range goals. Optional `offset` and `scale` convert actor positions to rig units. Prefer uniformly scaled armatures. Check `p.position("leftHand")` vs the wrist, then check the actual skin separately.
- `p.world[nodeIndex]` and `p.palette(skinIndex)` are column-major world matrices. The latter already includes inverse binds. For mesh-local skinning, pass the mesh node index as a second argument.

## Probe a solver

Before writing a camera or shader, try a few samples in the same VM as the film. Save this as `motion.ts`.

```ts
import {reach} from "scenewright/contact";
export function arm(t:number) {
  return reach({root:[0,0,0],lengths:[.36,.31],target:[.45+.30*t,.08,0],pole:[0,0,-1]});
}
export const study=(t:number)=>({tip:arm(t).end,miss:arm(t).error});
```

```sh
sw study motion.ts --at 0,.5,1
sw study motion.ts --at 0,.5,1 --json -o motion.json
```

The third reach misses. Bring the target closer or reposition the shoulder. Reuse `arm(t)` in the film. This is a numerical probe. A rendered fingertip can still miss, so check the visible geometry too.

`study` runs once per time in the order provided. Return synchronous finite JSON values. Typed arrays become arrays. No default export or GPU is needed. For a one-off probe you can use `console.log(name,value)` alone. Diagnostic messages go to stderr. With `--json` or `-o` the report has `samples` (each contains `time` and `value`) and `logs`. Reload with `JSON.parse(readText("./motion.json")).samples` from a film in the same folder. Rerun the probe after changing inputs. Use `sw verify` for pass/fail checks.

## GPU motion and surface modeling

| Task | Authoring tools |
|---|---|
| Plant, move and render a whole character, bind geometry to animated markers | [Body motion](#body-motion) |
| Choreograph and assign a group | [Group motion](#group-motion) |
| Pour, splash or fracture a structure | [Transfer and impact](#transfer-and-impact) |
| Trace beams and mirrors or design a solid with several projected profiles | [Light transport](#light-transport) |
| Shape skin, rig joints, groom hair, direct a gaze or check a grip | [Sculpting and rigging](#sculpting-and-rigging) |
| Thread a cord, tighten, release or fold a single sheet | [Flexible material](#flexible-material) |
| Preserve the history of a rotating sculpture as it is milled | [Cutting stock](#cutting-stock) |

For detailed procedural motion, use `sw examples show weave.ts`. Its named patches are sampled directly on the GPU. One lattice per patch drives rendering, depth, reflections, cast shadows and position measurements. A single film can use many different shapes. For an existing hand-written compute or draw kernel use `sw examples show probe.ts`. Both films are small enough to test out of the box.

```ts
import { video } from "scenewright";
import { surfaces } from "scenewright/surfaces";
import { cameraPath } from "scenewright/cinema";
import { rehearse } from "scenewright/rehearse";

const model=surfaces({patches:{
  strip:{cells:[80,24],position:"vec3f(u-.5,.25+.03*sin(8.*v+t+6.*u),v*.45-.225)",
    color:"#157981",roughness:.37,sheen:.6},
  tip:{cells:[24,16],wrapU:true,position:"swBall(u,v,vec3f(0.,.36,0.),vec3f(.045))",
    color:"#d29964",metal:.9}
}});
const move=cameraPath([
  {time:0,eye:[.25,.53,.72],aim:[0,.28,0],fov:36},
  {time:2,eye:[-.4,.71,1.42],aim:[0,.25,0],fov:42}]);
export default video({size:[540,960],duration:2,fps:30},
  ()=>model.render({camera:move.at,radius:.8}));
export const checks=rehearse({
  "clear at approach":{at:[.25,.8,1.25],tolerance:0,unit:"count",
    sample:t=>model.intersections(t,"strip","tip")}
});
```

**Write geometry once.** In `surfaces({code,patches})` put shared WGSL functions in `code`. Give each patch `cells:[across,along]` and optional `copies`. Position is a WGSL vec3f expression with `u,v` from 0 to 1, copy index `i:u32` and seconds `t:f32`. Define `fn handle(u:f32,v:f32,i:u32,t:f32)->vec3f{...}` then use `position:"handle(u,v,i,t)"`. Color is sRGB hex or a linear vec3f expression with the same variables plus world position `w` and camera-facing normal `n`. Metal, roughness, emission and sheen accept numbers or WGSL expressions. Use `wrapU:true` if the u endpoints are identical. Paint features in material UV so seams and markings move with the same points. `sw doc scenewright/surfaces` lists built-ins. Use `render(shot,{myBuffer})` and declare `var<storage,read> myBuffer:array<...>` in code to supply your own simulation, skeleton or parameter table.

**Compose for the viewer.** Set `sun` toward the key and `center` and `radius` to cover the moving shadow casters and receivers. For a moving center pass `t=>[x,y,z]`. Enable a flat reflection with `mirror:.35` on a horizontal patch at `mirrorY`. Material highlights use analytic studio lighting. Planar reflections render real geometry. Emission does not cast light. For ray transmission and recursive mirrors use [Light transport](#light-transport). For arbitrary triangles use `meshPatch`. `finish:false` returns linear HDR for further passes. `finishFilm(tex)` from `scenewright/cinema` adds highlight rolloff and grain to linear images. Use `cameraPath(keys).at` or provide `camera:t=>({eye,aim,fov})`. Choose an up vector away from the view axis. `keepInShot(view,subjects,{size,margin})` can back up to keep every sphere inside the safe frame. Review actual occlusion and the full speed move. `sw.resolution` is logical. Use `sw.physical` for render-target pixel coordinates in a preview.

**Build a contact patch.** Give both actors the same grip center and normal. Approach and close the pads, establish the grip, then begin load-bearing motion. Return the material to its free state before opening. `swGrip` spreads attachment over neighboring material and flattens the inner patch between pads. `swOutside` projects points out of a capsule. Neither simulates friction, self-contact or material response. Keep your own physics where needed. Check `model.point(t,name,u,v,copy)` against the pad at the nearest vertex and `model.intersections(t,a,b)` across the entire contact region. With one patch name intersections tests self-piercing. Use `gpuAt(t).intersections(model.surface(a,0),model.surface(a,1))` to test two copies.

**Verify the actual film.** Run `sw verify film.ts --json`. A failed check provides a world position, time, error and inspection command. For raw kernels call `gpuAt(t).point("points","pos",index)` or `gpuAt(t).rows(buffer,"field",[0,12,35])` inside a sample. Use stable ids. Readback reopens the real film with its GPU and takes post-compute data from the nearest output frame. It does not see transformations made only inside the vertex shader. Move those to a shared `derive(()=>compute(...))` buffer for measurement. For a costly simulation start with `at:[...]` on increasing seconds, then expand to `during:[a,b]`. Locked contracts include declared times and buffer names. A triangle witness counts strict edge-through-face crossings. Inspect skipped degenerate triangles. Coplanar overlap, grazing, containment and between-frame events can go undetected. A clear patch alone cannot prove a grasp. Report the witness for attachment and the evidence for clearance separately.

### Finishes on arbitrary surfaces

Spread a finish into any `Patch` or pass one to `modelPart`. Use metres for geometry and pattern dimensions.

```ts
import {finish} from "scenewright/finishes";
import {surfaces} from "scenewright/surfaces";
const scene=surfaces({patches:{
  table:{cells:[1,1],position:"swPlane(u,v,vec3f(0.),vec3f(1.,0.,0.),vec3f(0.,0.,1.))",
    ...finish.walnut({plane:"xz",angle:12})},
  strip:{cells:[80,2],position:"vec3f(.2*u,.04+.012*sin(14.*u+t),.04*v)",
    ...finish.silk({uv:[.2,.04],color:"#375a82",scale:1.3})},
}});
```

- `finish.brushed()`, `turned`, `hammered`, `copper`, `walnut`, `oak`, `marble`, `granite`, `concrete`, `leather`, `cotton`, `silk`, `braid`, `ceramic`, `enamel`, `ivory`, `skin`. All use filtered procedural grain, roughness and bump. No texture files.
- Prefer rest XYZ on curved moving meshes. `modelPart("bust",mesh,{...finish.marble(),place:"p+vec3f(t,0.,0.)"})` carries veins with the mesh. A patch without `rest` defaults to world space. Give it physical `uv:[width,height]` to carry detail with motion. Use continuous charts and hide UV seams. `edgeWidth:.001` rubs the outer millimetre of a rectangular chart.
- `plane` selects grain axes in rest space. `finish.turned({plane:"xy",origin:[.1,.2,0]})` centers circular grooves on a vertical plate. Default is XZ for turned and XY otherwise. `angle` rotates in degrees. `scale:2` doubles all feature sizes. `seed:"f32(i)"` varies copies.
- `finish.copper({age:.63,wear:"smoothstep(.08,.09,length(p.xz))",under:"#ffbc79"})` adds verdigris and exposes metal near the rim. Age and wear accept numbers in [0,1] or WGSL f32 expressions. Use `color`, `accent` (e.g. vein or oxide), `under` as hex, linear RGB or WGSL vec3f. Tune `contrast`, `relief`, `roughness`, `metal`, `sheen`, `scatter`, `coat` and `anisotropy`.
- These are shading details. Model hero ridges, bevels and loose fibres as geometry. Use `supersample:2` for moving highlights. See `examples/atelier.ts` for a moving orrery.

## Relationships between parts

Use `sw examples show relations.ts` for three working examples in one film. A skinned hand rests on a plane, a two-link mechanism tracks a moving goal and a tapered stem winds around a support. This example has no asset dependencies. Run `sw study relations.ts --at 0,.5,1 --json`, then `sw verify relations.ts --json`. Inspect views along and across the contact. Coordinates are in metres.

### Named sites and constraints

Import `assembly` and the needed fields from `scenewright/relations`. A site is a world position with an optional radius. A parent fixes the distance between sites to the rest length. A fixed site can follow a trajectory supplied through `pose` but the solver cannot move it. Other sites move in proportion to their inverse mass (`weight`, default 1).

```ts
import {assembly, plane} from "scenewright/relations"
function linkage(t:number){
  return assembly({
    root:{at:[0,.16,0], fixed:true},
    bend:{at:[.12,.16,0], parent:"root"},
    tip:{at:[.12,.04,0], parent:"bend", radius:.01}
  }).reach("tip",[.09+.03*Math.sin(t),.01,0],[.23,.24,0])
    .contact("tip",plane([0,0,0]))
}
function pose(t:number){
  const result=linkage(t).solve({tolerance:.00005})
  if(!result.passed) throw Error(result.detail)
  return result.joints
}
```

Pass `pose` to `puppet("rig",pose)`, or `t=>({joints:pose(t)})` to a compatible `volumeRig` for continuous skin. Use the same named rest positions in both. A pole is a world point that seeds the last two links of a reach. Use `armature` for rotational limits or explicit bone rotations. The positional solver has no implicit hinges, mass dynamics, friction or twist limits.

- `contact(id,field,gap)` requests equality. `support(id,field,gap)` only prevents penetration. Distance is measured from the site's outer radius. A floor does not pull an airborne object down. Choose `plane(origin,normal)`, `sphere(center,radius)`, `cylinder(rail(origin,direction),radius)` or `boundary(surface(mesh))` for a closed solid. Import `surface` from `scenewright/solid`. Cache the field outside the frame loop.
- `spacing(a,b,[0,1,0],[min,max])` bounds the signed height of b above a. Place sites on the collar and chin, connecting rod and housing, or two layers of a garment. Measure actual surface landmarks and choose limits for the intended pose.
- `link(a,b,length)` closes a loop. `separate(ids,gap)` separates all selected spheres, including adjacent ones. Exclude joints that should overlap. `lookAt(root,tip,target)` aims a segment at a point or site. Use a parent link to hold its length.
- `slide(id,rail,[lo,hi])` limits travel in metres. `coaxial(a,b,rail)` places two linked sites on the same line and preserves their spacing. `wrap(ids,rail,radius,{turns,rise,start})` prescribes a helix, with start angle in degrees and total rise in metres. Increase sampling to avoid chords cutting through the support.
- `drape(ids,field,[0,-.2,0])` relaxes linked points toward a support by a requested displacement. Pin anchors first. Use `cloth` or `tether` for dynamics.
- `inspect(pose)` reports residuals without moving anything. `solve({pose,iterations,tolerance})` projects iteratively and measures **all** rules again. Unreachable goals can fail. Inspect `residuals`, `error` and `detail`. Use `frame.verify(measure,[0,1])` inside `rehearse` to check actual positions for every site. Measurement callbacks must return all sites. Separately check visible triangles with `scene.intersections` and `scene.clearance`.

### Sculpt by region

```ts
import {form, region, near, along, sweep} from "scenewright/sculpt"
const body=form(sweep([[0,0,0],[0,.08,0],[.02,.18,0]],v=>.023-.008*v))
  .mark("socket",[0,.08,.019])
  .broaden(region("lower"),1.12)
  .taper("y",.85)
  .inflate(near([0,.08,.019],.034),.001)
  .crease(along([[0,.05,.02],[0,.1,.02]],.01),.0004)
  .smooth({preserveEdges:true,angle:45})
  .relief((p,u,v)=>.00008*Math.sin(16*Math.PI*u+v))
const socket=body.at("socket")
```

Use `form(mesh)` on a loft, imported mesh or implicit solid converted with `sculpt`. Pass `body.mesh` to `modelPart` or `bindSkin`. `body.at("socket",live.at(t))` follows a material point through skinning. The selection is fixed in the original rest coordinates. A custom region receives position, normalized XYZ and vertex index, and returns a weight from 0 to 1. Left/right mean −X/+X. Front is +Z. Taper changes the two transverse dimensions toward the high end. Use `pull(selection,offset)` for translation. `mirror("x")` returns a separate mirrored mesh with reversed winding. Rebind marks on it. `inspect()` measures edge strain. It cannot exclude intersections. Sweep uses capped transported rings. Avoid duplicate points, reversals or tighter bends than the radius.

### Seat and repair visible geometry

For a hand, start with `handRig().skin` from `scenewright/anatomy`. For any rigid piece or skinned pose, `seat(mesh,origin,normal,{clearance,maxMove,pads})` computes one translation from the lowest **actual vertex** along a plane normal. Apply the returned `offset` to the whole free part or feed the new wrist goal back into a connected arm. The returned `mesh` already includes that offset. Use `pads:{index:live.pad("index"),thumb:live.pad("thumb")}` to measure each required region. If a pad floats, adjust the pose. The solver cannot close that gap by burying another finger. Use `maxMove:0` to audit without correcting.

`repair(mesh,[field],{clearance,maxMove,movable})` projects penetrated vertices with a per-vertex displacement budget. Use `movable:(p,i)=>...` to lock seams and attachments. Inspect `before`, `error`, `worst`, `peak`, `stretch`, `collapsed` and `flipped` before accepting. A zero vertex error does not rule out a triangle cutting through a thin obstacle. Check `meshContact` for CPU meshes or `scene.intersections` for the final GPU mesh. For moving geometry verify attachment, hold and release frames as well as the approach.


## Sculpting and rigging

### Sculpt a continuous articulated volume

Start with `sw examples show flex.ts`. The module `scenewright/volumes` fuses cross sections into a rest mesh, weights the surface and derives rigid transforms from the motion of the same endpoints. Name joints in metres. At each profile band give a fraction along the bone, half width, optional front and back radii, forward offset and sideways offset. The default front points toward +Z if possible.

```ts
import {volumeRig} from "scenewright/volumes";
const move=(t:number)=>({joints:{
  root:[0,0,0] as [number,number,number], elbow:[0,.3,0] as [number,number,number],
  end:[.25*Math.sin(t),.3+.25*Math.cos(t),0] as [number,number,number]
}});
const limb=volumeRig({cell:.006,blend:.02,rest:move(0).joints,bones:{
 upper:{from:"root",to:"elbow",profile:[[0,.045],[.42,.067,.052],[1,.04]]},
 lower:{from:"elbow",to:"end",profile:[[0,.04],[.38,.05],[1,.029]]}
},correct:[{strokes:[{at:[.063,.13,0],radius:.08,push:.012}],amount:(_pose,t)=>Math.sin(t)}]});
const sleeve=limb.part("sleeve",move,{color:"#1c5c4a",sheen:.23});
export const study=(t:number)=>({topology:limb.topology,motion:limb.measure(move(t)).detail});
```

Keep `cell` smaller than a quarter of the thinnest part. Check `topology.components`, `boundary` and `nonmanifold`. This describes the bind shape. Use `meshContact(limb.at(move,t))` to look for posed self-piercings. Use `limb.anchor([x,y,z]).at(mesh)` to keep a detail attached to a rest triangle. Give `move` a `turn` map keyed by bone name for preferred twist and explicit motion near a half-turn. Bones with shared joints automatically blend weights. Use `joins:["name"]` for adjacent sections with distinct landmarks. Supply `paint(p,weights)` for an override, `strokes` for rest details or `correct` for pose-dependent sculpting. Inspect extreme joint poses after each change.

A complete performer uses this same system. `figure(act,{fit:{waist:.94,chest:1.05,cell:.008}})` cuts a fitted garment to the performer. The available dimensions are `waist`, `seat`, `chest`, `arms` and `legs` as multipliers and `ease` in metres. Use `bodysuit(act,fit)` from `scenewright/tailor` for direct control, including landmarks and sculpted creases in the A-pose. Set `fit:false` or hide a body section for segmented geometry. The fitted patch is `name+"Suit"`. For an anatomical study use `mode:"skeleton"`. Rotate the shoulder blades with `scapula:{right:[0,8,-6]}` and lift individual toes using `leftFoot:{at:[.12,0,0],toes:[18,12,8,5,4]}`. The foot plant target still refers to the shoe, so check the toes separately.

### Grip and check the actual skin

Use `sw examples show handle.ts`. Target a prop once in metres. `handleGrip` takes the center and radius of a bar. `pinch` targets the mid-plane between index and thumb for a narrow sheet. The palm faces local +Z, the bar runs along X and the pinch closes along Y.

```ts
import {handleGrip,gripTurn} from "scenewright/grasp";
import {actor} from "scenewright/actor";
const body=actor();
const grip=handleGrip("right",{radius:.018,tips:"skeleton",scale:body.dims.k});
const wrist=gripTurn([1,0,0],[0,0,1]);
const performance=body.perform("carry",t=>({
  rightHand:grip.goal([-.28,1.31,.42],wrist,Math.min(1,t*2))
}));
```

For a suited figure use `tips:"suit"`. For close-up mesh skin use `tips:"skin"` and `grip.rig.skin(t=>grip.pose(center,turn,closure),{duration,rate:fps})` or `figure(act,{hands:{duration,rate:fps}})`. A closure of one targets the grasp. The finger solver uses anatomical proxies and does not know the final mesh. Increase `margin` to back away from an overlap. Inspect multiple times including the approach and release.

Use `meshContact(mesh,other?)` and `meshClearance(mesh,{a,b,radius})` from `scenewright/rehearse` in `sw study`. Use `s.intersections(t,"hand")` and `s.clearance(t,"hand",{a,b,radius})` on rendered geometry inside `rehearse`. For a sphere omit `b`. `gap` measures the closest surface to the axis minus the radius, in metres. Negative means intrusion. Check `error` for nonpenetration **and** `Math.abs(gap)` for contact during holds. These tests cover only the supplied geometry at sampled times. A nearest point alone does not prove that every finger touches. A prop enclosed entirely inside a closed surface can escape these surface tests.

### Choose a shape that survives a close-up

Use metres. Start from an ordered silhouette. Draw character sections horizontally, +Y up with +Z forward. `sculpt` and `sculptPatch` combine smooth lofting, symmetric brush strokes, path creases and surface details. The same point can carry colour, a deformation and an attachment through the entire performance.

```ts
import {sculptPatch} from "scenewright/sculpt";
import {surfaces} from "scenewright/surfaces";
const form=sculptPatch({
  sections:[[0,0,0],[.023,.045,.055],[.11,.052,.06],[.16,.021,.04],[.18,0,0]],
  sides:96,steps:24,
  strokes:[{at:[[.017,.05,.053],[.023,.11,.048]],radius:.015,push:-.003,
    pinch:.12,mirror:true,facing:[0,0,1]}],
  detail:(p,u,v,n)=>.0007*Math.cos(u*12*Math.PI)*Math.sin(v*Math.PI)
});
const s=surfaces({patches:{
  casting:{...form,color:"mix(vec3f(.041,.018,.014),vec3f(.49,.24,.071),smoothstep(0.,.12,p.y))",metal:.81}
}});
```

Section tuples take `[height,halfWidth,front,back?,x?,z?,roundness?,twistDegrees?]`. Set both ends to zero radii for a wrapped surface patch. In `position`, `p` is the brushed rest position. In `color`, `p` stays fixed to the painted material while `w` moves. For shoulders, claws, or a branched form use `sculpt({base: solid, cell, strokes})` with a blend from `scenewright/solid`. `sculpt({base:mesh,strokes})` preserves topology. Use `landmark(mesh, nearXYZ, lift).at(posedMesh)` to keep ornaments and markers on a specific triangle. `strain(mesh,posedMesh)` reports extreme edge-length changes. Check the rendered silhouette and skin for folding. Fine strokes need several vertices across the width. For many small tapered paths use `groom({count,steps,sides,path:(i,v)=>xyz,radius:(i,v)=>r})` with a stable length fraction `v` and copy index `i`. The result supplies the patch rest grids.

### Pose a body or attach a detail

For custom skeletons, use `armature` and `bindSkin` from `scenewright/rigging`. Enter absolute rest landmarks, parent names, influence radii and optional hinge limits. Local motion is in metres and degrees. Use a pole for a consistent two-link bend.

```ts
const rig=armature({
  root:{at:[0,0,0],radius:.05},
  bend:{at:[0,.09,0],parent:"root",radius:.045},
  tip:{at:[0,.18,0],parent:"bend",influence:false}
});
const pose=(t:number)=>rig.solve({
  reach:[{from:"root",end:"tip",to:[.02*Math.cos(t),.17,.01],pole:[0,0,.2]}]
});
const live=bindSkin(mesh,rig.rig,t=>pose(t).pose,{duration:3,rate:30,blend:4});
const stud=live.attach([0,.15,.036],.0004);
```

Use `live.draw({color:"#9e6633"})` as a stage object inside `video`. `live.at(t)` poses the mesh on the CPU for inspection. `stud(t).point` follows the deformed surface. A joint origin is separate from the fleshy pad or the mounted tool. Compare `pose(t).error` and the actual contact distance. `paint:(p,i)=>"root"` pins ownership. Return a weight map for mixed influences or `undefined` to let the mesh share weight through its edges. Verify the final mesh after a large bend. Unreachable goals have residuals in metres.

Use `sw examples show gesture.ts` for an articulated hand with thumb opposition. `handRig({side:"left"})` from `scenewright/anatomy` provides `marks`, `solve({wrist,turn,curl,spread,oppose,tips})` and `skin(poseFn,{duration,rate})`. Inspect `solve(...).world.index2` for a rigid attachment, or drive the skin and attach to a triangle. Posing a grip does not guarantee clear fingers.

Use `sw examples show sitter.ts` for a lit procedural adult face. With `portrait({name:"lead",place:"headPose(p,i,t)",gaze:"vec2f(.2,0.)",blink:"blink(t)",smile:.3,detail:"medium"})` define `headPose` and `blink` in your own WGSL. Local eye line is Y=0, chin about Y=−.105 m. Supply `parts:[head]` to `surfaces` alongside your own neck, body and set. Adapt `features`, colours, hair and asymmetric strokes. Use `detail:"close"` for lashes and individual strands. Use simpler meshes for background extras.

### Combine models, lighting and contact checks

`surfaces({parts:[partA,partB],code,patches})` combines `SurfacePart` objects in a shared light and measurement pass. Keep patch names and shader functions unique. Give a new part a `bindings:()=>({table:buffer(...)})` callback to construct its bindings inside the film. The same buffer may power several patches. Use a patch's `bump` vec2f slopes for pores, `scatter:.55` for soft diffuse falloff, `coat:.6` for polished highlights and `sheen` for fibres. `swNoise(vec2f)` returns smooth material noise. For hero shots try `softness:.2`, `rim:{from:[.45,.53,-.8],color:"#ffdbbd",power:1.1}`, `aperture:.006` and `supersample:2`. Softness approximates area lighting. Aperture uses a depth-image blur around the aim distance. Focus can be a distance or a function of time. Check fine strands and focus at delivery scale.

```ts
export const checks=rehearse({
  hold:s.grip({during:[.9,2.1],cloth:["ribbon",.5,.5],
    pads:[["pads",0],["pads",1]],guard:["hand"],tolerance:.0005})
});
```

This tests each required pad's actual nearest triangle against the held material point, plus strict mesh crossings of the held patch with pads and guards over the same time window. Check approach and release separately. In your own `sample`, reading two or more distinct patches via `s.point` automatically tests strict crossings. Use `guardSurfaces:false` only when intentionally joined surfaces overlap, and give the required pairs explicit checks. `gpuAt(t).nearest(xyz,s.surface("pads",0))` returns the unsigned gap, closest point and triangle indices. A gap alone cannot detect penetration. Boundary touches, coplanar faces, containment and subframe crossings need separate tests.

### Procedural adult portraits

Use `portrait(options)` from `scenewright/portrait` as a surface part. Its local origin is between the eye centres on the head axis, +Y up, +Z forward. For a body, pass the same options in `figure(act,{face:{...}})` and let the figure supply placement and scale.

```ts
const head=portrait({
  name:"sitter",detail:"medium",skin:"#914f3f",hair:"#261611",cut:"coils",
  features:{jaw:1.08,noseLength:.92,eyeHeight:.91,lipFullness:1.12},
  maturity:.55,stubble:.43,browDensity:.76,lookAt:[.07,.04,.55],
  blink:"smoothstep(.69,.78,t)-smoothstep(.81,.95,t)",
  smile:".58*smoothstep(.91,1.7,t)",squint:".16*smoothstep(1.,1.8,t)"
});
```

- Shape each identity with small proportional changes, usually 0.9–1.1. Features include eyes (spacing), eyeWidth, eyeHeight, browHeight, forehead, cheekWidth, cheeks, bridge, nose (breadth), noseLength, chin, jaw, mouth and lipFullness. All accept 0.8–1.2. Lips derive from skin unless overridden.
- Use `cut:"swept"|"crop"|"coils"|"tied"`. A bun defaults to tied. Try `parting:-.42` to sweep the other way. Grooming is attached to the head. Individual hairs may shimmer at low sampling.
- Set `lookAt` to a world XYZ or WGSL vec3f expression in head copy i and seconds t. Use a rigid pose. Turn toward the subject first, since eyes can only track about ±29° horizontally and ±18° vertically. Each eye converges separately. Local `gaze` adds an offset. Match `catchlight` to the key light direction. See `examples/sitter.ts` for targeting a moving camera via puppet.
- Start with medium (figure default) for 120–300 px heads. Use close (portrait default) for larger shots, with geometric brows, lashes, flyaways and stubble. Use far for 40–80 px. Choose once per shot. Skin diffusion defaults to 2.75 mm close, 2.2 mm medium, zero far before scale. Set `diffusion:0` to omit its contribution. Use 2× supersampling for fine detail.
- Check a profile, a full blink and the strongest expression under final lighting. The cornea, teeth, skin diffusion and facial hair are approximations. Lip parting is suited to restrained expressions. `sw verify tools/test-portrait.ts` checks sampled geometry including closure and gaze.

## Flexible material

### Coupled cords with scenewright/lacing

Run this file with `sw study sag.ts --at 0,0.5,1`. The solver moves the middle bend as the tips separate.

```ts
import {lacing} from "scenewright/lacing";
const span=(t:number)=>.46+.08*Math.sin(Math.PI*t);
const clip=lacing({fps:24,duration:1,cords:{
  braid:{radius:.012,length:1.17,take:[.01,.65],
    route:(t,q)=>({via:[[-span(t),0,0],[0,-q,0],[span(t),0,0]]})}
},marks:{cuff:{cord:"braid",metres:.63,u:.25}},
  holds:[{hand:"left",mark:"cuff",during:[.2,.8]}]});
export const study=(t:number)=>({grip:clip.grip("cuff",t),...clip.measure("braid",t)});
```

Use `surfaces({parts:[clip.part(buffer,{braid:{color:"#046889"}})]})` in a film. The 1.17 m cord takes up slack from 37.1 cm to 22.8 cm of bend depth. A take bracket needs a continuous route with the target length between the lengths at its extremes. To constrain an interior span, use `take:{range:[.01,.65],between:[1,3],metres:.8}` and anchor one end with `feed:[1,.3]`. Interior guide marks are analytic targets. Use the drawn material for hand attachments.

**Route.** See examples/reeve.ts for two moving cuffs and a fold that tightens and releases. Supply stable names and radii in `guards(t)`. Use `{around:"west",turn:"cw"}` between two points in a capsule's middle plane. A threading bight in cord azure exposes `{through:"azure:loop",run:.245}` for another cord. Reference eyes use wire 0. Keep both shoulders of the U present. A cyclic dependency needs an independent reference plane.

**Feed.** Without feed, `share` allocates spare material to the start, default 0.5. To advance the last tip a distance d past guide i use `feed:[i,length-d]`, with d negative to withdraw. Check `clip.events` for signed tip crossings and `clip.passages("flame","azure:loop",t)` for current material inside the disk. An open fold's disk is a reference and does not prove a knot.

**Hands.** `clip.hand("left",t,freeXYZ)` gives a world target for the selected pad, easing from the free pose. Overlap holds on two hands for transfer. Use the same metres with u values half a turn apart for opposite pads. Omit u for the centre. `clip.grip("cuff",t)` gives both surface anchors and the tangent. Optional hold fields `root:t=>shoulder` and `reach` check sampled radial reach. Verify the actor's visible fingers separately.

**Audit.** Strict mode throws on clearance, strain and reach failures. For diagnosis set `strict:false` and inspect `clip.report`. Swept capsules bound nonlocal clearance on the linearly interpolated ring centres. Separating planes check neighbouring spans. Strain includes shortening between samples. Increase substeps for fast motion, segments for route drift. Check local triangles, attachments and GPU rounding with `scene.intersections` and `clip.readback(scene,gpuAt(t),"braid")` in rehearse. A higher film fps with the same solver rate tests intermediate times. The 96 fps reeve test measured at most 0.829 mm centreline error across 384 frames. Save `clip.bake` for `lacingPlayback` on long shots.

### Route a tip, fold or crossing (`scenewright/threading`)

Start with `examples/thread.ts`. One cord folds through a moving brass eye, slips its own end through that moving fold, tightens and withdraws. Use metres for distances and material coordinates. The route is directed from material 0 to length. It is a kinematic construction with straight free tails, so use tether for free dynamics.

To move a whole cord through one ring, keep the opening fixed in the route and decrease the amount of material before its centre.

```ts
import {threading} from "scenewright/threading";
const plan=threading({length:1,radius:.013,anchor:0,
  eyes:{eye:{center:[0,0,0],axis:[0,0,1],across:[1,0,0],inner:.06,wire:.01}},
  keys:[1.5,-.5].map((material,time)=>({
    time,material,via:[{through:"eye",run:.2}]
  }))
});
```

- Start at time 0 and use identical guide order and names at every key. A guide can be an XYZ virtual corner, a passage, a bight or one side of a crossing. The anchor is a zero-based index into via. Material at a rounded corner means the middle of its arc. Values outside [0,length] intentionally put the anchor beyond a tip. Decrease material to feed forward. Moving eyes go in each key's eyes record.
- Use `{bight:"loop",eye:"ring",depth:.2,half:.08,back:.4}` for a U. Depth is the signed distance of the crown along the ring axis. Half is the bend radius and half the leg spacing. Keep back greater than half minus the lowest depth, plus room for adjacent bends. Use negative depth to start behind the eye. Shrink half to cinch. The reference eye needs inner > half + radius + gap. A virtual plane with wire:0 can orient a fold without a physical ring.
- Add `{through:"loop",run:.36}` later on the route to pass the free tail through the U. Connect with explicit rear approach points. The through direction is across × axis. Use reverse:true for the other side. `plan.window("loop",t)` checks that both shoulders of the U are present, within one radius of their ideal locations. The aperture is a reference disk inside an open bend, not a closed topological loop.
- For an overpass, put `{cross:"X",center:[0,0,0],normal:[0,0,1],over:true,direction:[1,0,0],run:.25}` on one span. Repeat with over:false and direction:[0,1,0] on the other. Connect them with ordinary corners. Lift offsets each side along the normal. To change crossing order, move a tip around the obstacle with an intermediate pose.
- `plan.guide(index,t)` reports material and position, or null after cropping. Attach decorations to `plan.pose(t).at(m)` at fixed material m. `plan.polyline(t)` returns all arclength breakpoints including the exact clipped ends. Those knots slide through the material. Render with ropeTube using plan.pose and draw physical rings with threadEye(plan,"ring",fps,buffer).
- `plan.events` brackets observed plane passages of tips, anchors and bight crowns. Increase rate or add keys around fast reversals. Two passages in one interval, tangencies or incomplete folds may go unreported. `plan.passages(name,t)` lists the material crossing the disk and its direction along the cord at a particular time.
- `plan.audit` checks finite-thickness control segments throughout all generated linear intervals with conservative movement bounds. It includes a little extra tail, excludes incident pairs and the local neighbourhood within π radii, and treats unresolved margins as failures. In strict:false mode inspect audit.witness for the time, material, obstacle and clearance. Increase crossing lift, widen the eye or alter the approach. Check the triangulated tube, rims and ferrules separately with s.intersections. Choose enough tube segments that chordBound fits the clearance budget. Use threadSweep on matching point arrays to check another linear sweep.

### Cords, threading and take-up (`scenewright/rope`)

Start with `examples/cord.ts`. Run `sw verify` to measure its actual GPU band position and guide intersections. Use metres throughout. The route is a smooth sequence of lines and circular arcs. Pick the contact order, winding directions and any over/under offsets in 3D. The solver finds tangencies and arc lengths each frame. It assumes authored contacts, with no free dynamics, automatic knot tying or friction.

- Use plain XYZ for virtual corners. They round inward by `bend` (default 3 radii). Insert a collinear point to mark an exact grip. For a wheel use `{at:[x,y,z],radius:.08,turn:"cw"}` viewed from +Z. Its two neighbours must be coplanar with the wheel. Set `axis` to tilt that plane. Add straight approach points before leaving the plane.
- Keep material length L fixed across time. `path.fit(L,lead)` reserves lead metres before the first guide and places spare cord beyond the last, along the end tangents. It throws on insufficient length. `path.clip(L,lead)` lets the tips enter and leave the route. Decrease lead to slide forward. `path.grip(L,m,i)` puts material m at guide i (middle of the arc for a bend), allowing partial coverage. `pose.at(m)`, `pose.tangent(m)` and `pose.contacts[i]` use material metres.
- For two fixed grips, define a function route(h) that changes a sag control or guide offset. Compute `const h=takeUp(L,[0,.7],route)`, then `route(h).fit(L)`. The interval must bracket the target on a continuous branch. Add `maxStep` to ropeTube to catch sudden jumps such as a wrap switching by a whole turn.

Here the tip enters a moving eye at t=.5 s. The approach and departure bend in perpendicular planes. The three eye points reserve a straight section around the hole. The first point of the entire path is guide 0, so guide 2 is the eye centre.

```ts
import {ropePath,throughEye,eyeDistance,ropeDistance} from "scenewright/rope";
function thread(t:number){
  const x=.14*t,y=.02*t,c=[x,y,0],axis=[0,0,1];
  const route=ropePath({radius:.008,bend:.06,through:[
    [x-.4,y,-.2],...throughEye(c,axis,.2,.019,.025),[x,y+.3,.2]
  ]});
  const pose=route.clip(.65,.65-route.marks[2][0]-.3*(t-.5));
  const clearance=ropeDistance(pose,eyeDistance(c,axis,.019,.014),.00002);
  return {pose,clearance};
}
```

For rendering use `ropeTube({fps,duration,segments:96,pose:t=>thread(t).pose})`. Follow cord.ts to connect code, patch and buffer. Paint stripes using v (material fraction), u around the ring. The tube is open at both ends. Add caps or ferrules with `cordCenter(0.,t)` and `cordCenter(1.,t)`.

For clearance, use `ropeDistance` with a 1-Lipschitz signed distance. Its lower bound covers the entire analytic curve at that time. Choose wheel gap above `tube.chordBound` to budget for straight mesh chords. For the polygonal centreline use `ropeClearance(pose,segments,guards)` against itself and sphere/capsule obstacles. It skips local neighbours, so sample densely enough to resolve bends. Check the actual meshes with `surfaces().intersections` in a rehearsal. Use `strandCrossing` for linear sweeps between sampled polylines. Per-pose results do not certify continuous motion.

### Loose cords under moving grips (`scenewright/tether`)

For slack, release, or tightening around other parts of the same cord, start at `examples/cinch.ts`. Author only the loose starting shape with all crossings separated in depth. Hand it to `tether` once outside video(). Gravity acts along −Y. Distances, positions and errors are in metres.

```ts
import {ropePath,ropeTube} from "scenewright/rope";
import {tether} from "scenewright/tether";
const radius=.012,segments=40,fps=24,duration=3;
const path=ropePath({radius,bend:.22,through:[[-.4,.65,0],[0,.3,0],[.4,.65,0]]});
const motion=tether({
  initial:path.fit(path.length),segments,fps,duration,
  pins:[0,1].map(u=>({u,at:(t:number)=>[(2*u-1)*(.4+.097*(.5-.5*Math.cos(3*t))),.65,0]}))
});
const tube=ropeTube({fps,duration,segments,pose:motion.pose});
```

- A pin u is an exact material vertex fraction (e.g. 7/40). Return null to release with inherited velocity. To pick up again, match the current position first. Keep a little slack between grips. For a perfectly straight span use sag:[0,0,1] to choose how it buckles when compressed without lateral acceleration.
- For a table set floor:0. For moving obstacles use guards:t=>[{a:[0,t,0],b:[0,t,.4],radius:.05}] with stable order. Omit b for a ball. The solver uses edge contacts along entire links, including nonadjacent link pairs. There is no friction, torsion or collision with arbitrary render meshes. Settle for a few tenths of a second with settle:.3 if the first pose should already be hanging.
- Choose 40–80 links for typical close-ups, one link slightly longer than a diameter plus skin. Use the same segments and fps in ropeTube. Default integration is at least 120 Hz with automatic bisection for fast movement. Try iterations:48 for knots. Use 30–60 fps when a fast pull crosses itself at lower output rates. Playback uses the nearest saved frame.
- Inspect motion.worst for the largest local constraint violation, and motion.maxima for the largest absolute single-link error, total-length error and contact/bend residual over all substeps. The contact residual includes the extra skin. strict:true throws when tolerance is exceeded. In rehearse use sample:motion.residual for each saved interval and check strandClearance, lengthError, strandCrossing and the actual rendered tube with s.intersections(t,"silk"). Internal time subdivision does not certify the sweep between saved poses.
- For long shots, precompute with Node 22 using `node --experimental-strip-types bake.ts`. In bake.ts import the source files by relative path ending in .ts and save `writeFileSync("motion.json",JSON.stringify(motion.bake))` with node:fs. In the film use `import {readText} from "scenewright"` and `import {tetherPlayback} from "scenewright/tether"`, then `const motion=tetherPlayback(JSON.parse(readText("./motion.json")))`. Reuse motion.pose. Check solver residuals at bake time as only geometry and clock are serialized.

### Fold real stock with layers

Use `layeredPaper` from `scenewright/layers` with `surfaces`. See `sw examples show parcel.ts` for a printed, re-openable envelope. The same plan works with `paper` from `scenewright/paper` for the neutral, zero-thickness sheet. Dimensions, gauge and gap are metres. The initial center is the midplane, UV increases along +X,+Z, front is +Y. Print is specified in original UV on both coatings.

```ts
const card=layeredPaper({
  size:[.37,.18],center:[0,.02,0],thickness:.001,
  front:"#da6039",back:{color:"#efe5d2",roughness:.73},edge:"#bd9775",
  folds:[
    {crease:[[.46,0],[.46,1]],pick:[.93,.5],degrees:180,during:[0,1]},
    {hinge:1,pick:[.93,.5],degrees:-125,during:[1.3,2.1]}
  ]
});
const pin={uv:[.84,.55] as [number,number],side:-1 as const};
const fit=card.fitPad({...pin,maximum:.017,during:[0,2.1],fps:120});
if(fit.radius<.001)throw Error("Move the pad or shorten the hold");
const r=fit.radius*.95;
const jaw=card.mount("jaw",pin,r);
const set=surfaces({parts:[card.part(),jaw],patches:{
  roller:{cells:[48,24],wrapU:true,
    position:"swBall(u,v,jaw(t).pad,vec3f("+r+"))",color:"#ebc677",metal:.9}
}});
```

- Folds use the completed previous pose. `crease` takes two material UVs, `axis` two XYZs in the uncarried neutral frame, `onto` a coplanar UV target for a bisector. `pick` selects the moving side. `flap:true` follows just that connected leaf, `also:[[u,v],...]` adds seed leaves. To peel back a **stationary** earlier hinge, use its 1-based fold number in `hinge`, original material pick and opposite degrees. Carrier `turns:[{axis:[[0,0,0],[1,0,0]],degrees:180,translate:[0,.21,0],during:[1,2]}]` rotate then translate the entire result, in world space.
- Instead of independent hinges at a shared apex, start with an analytic `base`. Try `{kind:"squash",during:[0,1]}` for a standing book opening into a flattened edge pocket, `{kind:"petal",spread:60,during:[0,1]}` for a four-panel edge petal, or on square stock `{kind:"sink",inset:.2,during:[0,1]}` to invert a central square in both leaves after a book fold. These are specific rigid patterns. `side:-1` mirrors the action and `prepare` allocates the book phase (default .4 of closure). Existing `reverse`, `waterbomb`, `miura` also work. `close:u=>4*u*(1-u)` closes then reopens. Add hinges after the base ends.
- `card.at(t).pick(origin,direction)` returns coating hits nearest first. Save a hit and pass it to `card.at(later).anchor(hit)` to follow the same UV and side. `card.seams` lists panel IDs, UV endpoints and fold numbers. `card.at(t).seam(i,.5)` returns both incident frames where present, tangent and opening rotation. `jaw(t).point`, `.normal`, `.tangent` and `.pad` are available to WGSL. In TS use `jaw.at(t)`. Avoid hinges and edges for contacts.
- Run `card.scan({during:[0,2.1],fps:120,floor:0})` for the first overlapping plate pair or floor issue. `card.at(t).clearance(jaw.at(t).pad,r).gap` tests a sphere against the rendered shell. GPU verification can compare `set.point(t,"stockBack",.84,.55)` with `jaw.at(t).point`. Patch names use the chosen name plus Front, Back or Edge.
- Flat landings lift over earlier packets. Thickness is exact on the rigid leaves. Crease arcs add material and vertex caps stretch, especially at complex intersections. The analytic base uses a separation projection between rigid leaves. Scan tests convex panel prisms, not strip self-contact, continuous collision, friction or bend strain. Floor checks include the crease strips. Picking ignores strips. Gap defaults to 4% of gauge. Use thin stock and inspect close-ups. Geometry is cached once per output frame within a 128 MiB limit.

### Fold a single sheet

Start with `sw examples show pleat.ts` and `import { paper } from "scenewright/paper"`. A rectangle starts parallel to XZ. Material [u,v] runs from [0,0] at minimum X,Z to [1,1] at maximum X,Z. Dimensions and center are in metres. The following folds right onto left, then a diagonal through both layers. The first hinge remains closed.

```ts
const sheet=paper({size:[1,1],folds:[
  {crease:[[.5,0],[.5,1]],pick:[1,.5],degrees:180,during:[0,1]},
  {axis:[[0,0,0],[-.5,0,-.5]],pick:[.48,0],degrees:-180,during:[1,2]},
]});
const mesh=sheet.bake({fps:30,duration:2});
s.mesh("paper",{...mesh,color:"#ef834b"});
```

Each step uses the completed pose of preceding folds. Use two original UV points in `crease` or two world XYZ points in `axis`. Both give a directed infinite line. Positive degrees follow the right hand. `pick` is a UV point inside the moving flap. A plane through the hinge facing that point selects all layers toward it. Pick near the crease on the adjoining panel. For just one connected layer use `flap:true`. To reopen the first fold replace the second step with `{crease:[[.5,0],[.5,1]],pick:[1,.5],degrees:-180,during:[1,2],flap:true}`. Overlap timings for a nested pleat, or stagger if a shared edge would tear. A crease through multiple layers must be straight in space. For an automatic perpendicular bisector use `{pick:[1,0],onto:[.5,.5],degrees:180,during:[0,1]}` on a fresh sheet. Pick reaches the coplanar material target via the front. Use -180 via the back.

For a coordinated collapse, start with `paper({size:[.36,.36],base:{kind:"waterbomb",during:[0,1]},folds:[{axis:[[.09,0,-.18],[.09,0,0]],pick:[1,0],degrees:140,during:[1,2],flap:true}]})`. The square collapses to a multilayer triangle, then its upper right corner turns up. Additional hinges must start after the base finishes. Other tested base options include `{kind:"reverse",pivot:[.42,.5],spread:52,during:[0,3],close:.86}` for a four-ray pocket toward +X (side:-1 for -X), and `{kind:"miura",cells:[6,5],during:[0,3],close:.78}` for a zigzag tessellation. Closure ranges from 0 to 1. Use `close:u=>Math.sin(Math.PI*u)` to reopen. These analytic patterns preserve each panel, with no general cloth solver.

Run `sheet.scan({during:[0,2],fps:120,floor:0})` while planning. On a piercing or floor violation it reports the first bad sample, active folds (1-based), previous clear angles and affected material coordinates. Shorten the travel or change the order and scan again.

At frame time t take `p=mesh.deform.frames[Math.round(t*fps)]`. `sheet.grip(t,uv,p)` returns point, normal, tangent along U and `pads(radius)` for two tangent sphere centers. Keep UV off hinges. `sheet.fitPad({uv,side:1,maximum:.018,during:[0,2],fps:2*fps})` limits a sphere on the positive normal side against all triangles. Use -1 for the other side. Leave margin below its radius. If too small, move toward a free edge or release earlier. Check `sheet.clearance(t,center,radius,p).gap` for penetration (negative). For rehearsal check `sheet.audit(t,p)` for strain (relative), minY, piercings and coplanar stacks (panel index pairs). Sampled poses only. Check intervals separately. Cache interpolation is linear. A 180° stack has zero thickness and ambiguous visible layer order. Stop short of flat where a visible gap matters. Proper crossings exclude boundary contact.

### Pick up a moving garment

Give `wearAndReach` an existing performance. Use the returned actor for the visible figure. In a scene with the usual `buffer`, `surfaces`, `figure`, `finish` and `rehearse` imports:

```ts
import {wearAndReach} from "scenewright/dressing";
const shot=wearAndReach(base,{
  kind:"cape",duration:2.5,fps:24,cells:[9,10],length:.78,train:.1,flare:.19,iterations:9
},{hand:"right",uv:[0,.6],start:.1,during:[1,1.75],end:2.45,
   move:[-.085,.082,.02],arc:[-.09,.035,0]});
const silk=shot.garment.part("silk",buffer,finish.silk({uv:[.65,.8]}));
const scene=surfaces({parts:[figure(shot.actor,{fit:false}),silk]});
export const checks=rehearse(shot.verify(scene,"silk",{fit:false}));
```

Use a free vertex on an accessible edge. `during` endpoints must be output frames. The arm approaches the unassisted material, closes and lifts, then releases and rejoins its original pose. The other limbs, shoulder and mounts stay put. `move` takes metres or a function of progress and seconds starting at zero. It travels with the chest on capes and hips on skirts, or set `frame:"world"`. `shot.grip(t)` reports achieved position and miss. An impossible initial grasp throws. A partial lift carries the fabric to the achieved grip and fails reach verification.

The active arm is omitted from both cloth proxy passes to keep the unassisted drape independent. Always run `shot.verify` on actual triangles. It checks both pads during the hold and hand and sleeve crossings on every frame. With a fitted suit, omit `fit:false`. Check folds and remaining geometry separately. Try `flip` to swap sides, `arc`, `exitArc`, `lead` or an elbow `pole(t,pose)` for a clearer route. Sharp folds and fast releases can still intersect. For skinned fingers see `examples/hem.ts` with `tips:"skin"`, `skinHands()` and `pad`.

### Imported hands

For a skinned humanoid in metres, first use `actor(actorDimensions(motion(dir)))` to match the limb lengths. Import `motion` from `scenewright/assets` and `actorDimensions` from `scenewright/retarget`. Keep the source origin, leave pose scaling off, and plan with `tips:"skin"`.

```ts
const person=shot.imported(dir,"performer");
const silk=shot.garment.part("silk",buffer,finish.silk({uv:[.65,.8]}));
const scene=surfaces({parts:[person,silk]});
export const checks=rehearse(person.verify(scene,"silk"));
```

This uses `actorPose` with the leg anchor and wrist and ankle reach, then fits the imported thumb and index to the intended contact using the weighted skin vertices. Three directly linked joints per digit and a single mesh primitive containing both pads are required. Pass `{material:"Body"}` if the rig includes multiple hand surfaces. The default pad region requires at least 51% distal influence. `clearance` defaults to .00085 m per side. For a separate asset model, `importedPads(model.rig,"left")` from `scenewright/dressing` provides `.patch(model)` and `.pad("index")`, `.pad("thumb")` for explicit `scene.grip` checks.

For a custom animation, use the same model instance that you added to the scene. Set `begin` and `end` to the first and last held times in seconds. Use the material coordinates `u,v` of the point being picked up.

```ts
import {importedPads} from "scenewright/dressing"
const tips = importedPads(model.rig, "left", {material:"Body"})
const skin = tips.patch(model)
export const checks = rehearse({
  grasp: scene.grip({
    during:[begin,end], cloth:["cloth",u,v],
    pads:[[skin,0,tips.pad("index")],[skin,0,tips.pad("thumb")]],
    tolerance:.001
  })
})
```

Use the actual skin material name or omit the material filter. The distance test uses each pad separately. Intersection checks include the rest of the selected mesh, which can include the torso. Inspect reported crossings even if the distance passes. A solver pin can coincide exactly with a bone midpoint while the rendered skin cuts through a fold.

Also trace `scene.point(t,"cloth",u,v)` for three frames before and after each boundary. Compare adjacent displacements. A sudden jump when a pin activates means the hand may be pulling the fabric across empty space. First sample the free fabric, solve the hand to meet that point, then bind. At release preserve the current position and velocity and relax the guide gradually.

The garment follows the solved actor. Fitting the imported skin is a second pass and cannot make an unreachable grasp valid. Run `person.verify` to check both rendered pads and all imported patches against the garment. Check the garment against itself separately. Include a mount or clasp spanning the shoulder clearance.

### Pick up a moving object

`pickup` from `scenewright/pickup` directs an open grip to where a moving object will be. It closes there, carries the object and opens again. Use `liftCloth` to discover the position and normal of a real fold. See `sw examples show swatch.ts`. The solver first simulates the unassisted motion up to contact. Before that instant, the hand has no influence on the fabric. Neither the rest pattern nor a pose guide should include the future hand target.

```ts
import {liftCloth} from "scenewright/pickup";
import {pinch} from "scenewright/grasp";
const rest=(u:number,v:number)=>[u*.2,.2-v*.2,0];
const take=liftCloth({
  rest,pin:(u,v)=>v===0?rest(u,v):null,
  fps:24,duration:2,cells:[16,16],skin:.001,
  contact:{sweep:false}
},{
  uv:[0,1],from:[-.08,-.04,.1],start:0,during:[.75,1.5],end:2,
  radius:.014,move:[-.016,.009,.011]
});
const tips=pinch("right",{gap:.001});
const pose=(t:number)=>{
  const {at,closed}=take.grip(t);
  return tips.pose(at,take.turn(t),closed);
};
export const study=(t:number)=>({
  target:take.grip(t),material:take.position(t),pose:pose(t),
  heldVertices:take.heldVertices,peak:take.motion.worst
});
```

- Use a vertex `[column/columns,row/rows]`. The radius follows connected edges, so it will not grab a second layer on the other side of a fold. It represents the footprint of the contact patch. Check `heldVertices`. With a narrow pinch you may need a denser cloth grid. Use `inward:[du,dv]` to choose the direction into the fabric. The initial frame follows the free sheet. A finite patch holds that orientation unless you supply `rotate:u=>[pitch,yaw,roll]`, a relative rotation from zero. Avoid driving a wrist from the instantaneous normal of a loose corner.
- `move` describes the **displacement** under load. A vector uses a smooth ease. A callback receives progress and time. The starting displacement must be zero. Set `from`, `to`, `arc` and `exitArc` for the open approach and retreat. Contact and release fall on exact film frames.
- For an articulated body, use `tips.goal(at,take.turn(t),closed)` with `actor`. Supply `actual:(t,plan)=>...` that evaluates the achieved midpoint of the two pads from your final pose. It receives `plan.grip(t)` and `plan.turn(t)` before the loaded bake. If the center misses the free material at pickup, reposition the shoulder or choose a reachable material point. Omitting this callback assumes perfect reach. Avoid circular evaluation by keeping the body controls a pure function of time and the plan.
- Render `take.motion` using `clothPart`. Include `...take.checks` in `rehearse` to test the free and loaded paths. To verify the **drawn** grasp, add `s.grip` with `pads:[["hand",0,skin.pad("index")],["hand",0,skin.pad("thumb")]]`. Each pad check uses its own distal skin triangles. The penetration guard uses the whole mesh. Inspect the approach, hold, release and subsequent motion for crossings too. A point lock is a kinematic constraint and does not establish a frictional holding force.
- For another type of object, use `plan=pickup(t=>object.freePoint(t),controls)`. `plan.lock(t=>actualPadMidpoint(t))` returns a time sampler with no constraint while open. Verify the actual contact surfaces and restore free dynamics on release with the object's carry velocity.

### Dress and light a moving surface

`finish.silk({color:"#633c78",accent:"#974069",uv:[width,height]})` uses a two-directional yarn response. Pass the approximate unrolled dimensions in metres. A large change in roughness alone cannot create a textile. Let a broad moving highlight reveal the folds. Illuminate the inside of a thin backlit material with `scatter`. Use `fiber:1` for custom woven surfaces, `fiber:0` for nonwoven films. The cloth material API defaults to a woven response, masks out metal threads and reduces the response when wet. Keep real wetness attached to its UV. When raising detail with `refine:2` in `clothPart`, verify the subdivided triangles as well as the original simulation. A large stretch error in a source triangle calls for changing the motion, cut or constraints.

For skin and translucent solids, try `diffusion:.003` in a patch. The value is a scattering radius in metres. It enables an extra screen-space pass with depth rejection. Set zero for sharp details such as fingernails. This approximation cannot transport light from hidden surfaces.

### A garment on actor.perform

For a moving grip on a garment use `wardrobe(act,{...pattern,pickup:action})` with the `liftCloth` controls from [Pick up a moving object](#pick-up-a-moving-object). `garment.pickup!` provides the hand plan, material UV and checks. Existing `grips` remain available for attachments and supports. Keep the base performance and the garment guides independent of the target point. Render the arm with the resulting hand plan and pass `actual` to calculate the achieved grip. If incorporating it moves the torso, stabilize the base pose first. Check the real posed arm against the garment. The base body's capsules do not include any later changes to the arm.

```ts
import {buffer,video} from "scenewright";
import {actor} from "scenewright/actor";
import {figure} from "scenewright/bodies";
import {wardrobe} from "scenewright/wardrobe";
import {finish} from "scenewright/finishes";
import {surfaces} from "scenewright/surfaces";
const fps=24,duration=1;
const act=actor().perform("sol",t=>({turn:[0,23*Math.sin(3*t),0],leftHand:[.38,.95,.15],rightHand:[-.38,.95,.15]}));
const skirt=wardrobe(act,{kind:"skirt",fps,duration,length:u=>.86-.08*Math.cos(6.283*u),train:.2,pleats:[4,.022]});
const silk=skirt.part("hem",buffer,finish.silk({uv:[1.6,.86]}));
const scene=surfaces({parts:[figure(act,{suit:"#81264b",fit:{cell:.018}}),silk]});
export default video({fps,duration,size:[400,560]},()=>scene.render({
  camera:()=>({eye:[1.5,1,2.8],aim:[0,.87,0],fov:36}),center:[0,.9,0],radius:1.5,mapSize:1024
}));
```

Keep the actor and fabric at the same fps. The two wardrobe lines also work for a cape with `kind:"cape"`. The skirt wraps from front (u=0) to back (.5) and around to front (1). Length sets vertical drop in metres, train adds rearward sweep and flare adds width. `pleats:[4,.022]` means four 22 mm folds. For a custom seam return XYZ from `mount:(u,t,pose)=>...`. A `guide:(u,v,t,target,pose)=>...` can reshape spring targets or return null to free a vertex. `follow` sets spring frequency in Hz.

**Grip a material vertex.** For the default 16×10 skirt, add `grips:[{uv:[4/16,3/10],at:"leftIndexTip",during:[0,.375]}]`. Move the hand within reach first. The pin uses the solved marker even when the requested pose is impossible. Use `at:(t,pose)=>XYZ` for a custom pad or return null to release. Inspect `act.check(t)` and compare `skirt.point(t,.25,.3)` with the marker. Check visible contact separately.

**Measure the shot.** Read `skirt.limits({strain:.08,body:.001,self:.001,pin:.0001})`. Strain is the maximum fractional change of a grid edge. `skirt.worst.strainAt` carries time, UV endpoints and both lengths. Other limits are metres. Body and self record shortfalls from contact offsets through solver substeps. These are discrete capsule and triangle tests. Tune proxies via `bodies:(t,guards,pose)=>...` for custom suits or props. Check `scene.intersections(t,"hem","solSuit")` in rehearse, since hair, fingers and exact mesh outlines are outside the proxies. This example passed that check on all 24 frames.

**Wet fabric.** Supply `water:{level:.18,dry:6}` to wardrobe and spread `{...finish.silk({uv:[1.6,.86]}),darken:.68,wet:{coat:.58}}` as the style. UV dimensions in metres keep fibres attached. See examples/cape.ts.

**Bake once.** Local QuickJS study wall times including JSON output for a one-second shot at 24 fps were 0.86 s for an 8×10 cape and 1.71 s for a 16×10 skirt. Put the actor and solver in bake.ts, export `const study=()=>skirt.bake` and run `sw study bake.ts --json -o dress.json`. Replace the solver and part in the film with the following. Keep the same actor, timing and cut, and rebake when they change.

```ts
import {readText} from "scenewright";
import {clothPlayback,clothPart} from "scenewright/cloth";
const skirt=clothPlayback(JSON.parse(readText("dress.json")).samples[0].value);
const silk=clothPart("hem",skirt,buffer,finish.silk({uv:[1.6,.86]}));
```

### Preventing cloth crossings

Set `contact:true` on `cloth`, `skirt` or `wardrobe`. Try this asymmetric flag with `sw study flag.ts --json`.

```ts
import {cloth} from "scenewright/cloth";
const flag=cloth({cells:[9,16],fps:24,duration:1.5,substeps:2,iterations:5,
  contact:true,skin:.004,
  rest:(u,v)=>[(.79+.2*v)*(u-.5),1.86-v*(1.16+.49*u-.12*Math.sin(5*u)),
    -.43*Math.sin(.4)+.018*v*Math.sin(10*u)],
  pin:(u,v,t)=>v===0?[.79*(u-.5),1.86+.24*Math.sin(5*t),
    .43*Math.sin(6*t-.4)+.23*Math.sin(13*t)]:null,
  wind:(_,t)=>[.3,1,3.9+6*Math.sin(12*t)],
  bodies:t=>{
    const y=1.13+.1*Math.sin(7*t),z=.16+.12*Math.sin(8*t);
    return [{name:"spar",a:[-.66,y,z],b:[.66,y,z],radius:.079}];
  }});
export const study=()=>({limits:flag.worst,steps:flag.diagnostics});
```

- The solver first retries contact and edge projection without soft bend and shear targets. It halves risky time steps, restoring wetness and motion. Keep callbacks deterministic because a rejected step can visit earlier times.
- Defaults are `contact:{strain:.08,tolerance:.25*skin,polish:2,splits:3,sweep:true,strict:true}`. Strain is fractional warp and weft edge change. Tolerance limits the remaining contact shortfall in metres. The solver preserves hard pins. If pinned lengths disagree, move a grip or recut the panel. A buried pin needs a different mount or body proxy.
- Inspect `flag.worst.strainAt` for the two material coordinates and lengths. `flag.diagnostics` counts retries and reports compression between substeps. Use `strict:false` to inspect an unresolved bake and check `.diagnostics.ok`. For a faster pose-only preview use `contact:{sweep:false}`. Omit contact to keep the original integrator.
- Sweeps test linear motion between accepted integration states for disjoint triangle crossings and capsule penetration. They do not cover incident faces, arbitrary paths between samples or objects omitted from the colliders. `self:false` disables cloth-on-cloth tests. Test other linear triangle motions with `clothSweep(previous,next,faces,{bodies:[guards0,guards1],gap:.001})`. Unresolved cases fail.
- The renderer holds the nearest saved cloth frame. Match the bake and film rates. Use `scene.intersections(t,"flag")` and `scene.intersections(t,"flag","spar")` in rehearse on the actual meshes, including custom shapes. Increase the output sample rate for more visible poses.

On the example above, the original GPU mesh failed self-contact in 12 of 36 frames and spar contact in four. Adaptive mode passed both checks in all frames and reduced peak strain from 142.6% to 7.98%. The 1.5 s shot took about 0.75 s to bake in local QuickJS with the native projector. Save `flag.bake` via `sw study` and reuse with `clothPlayback` for longer shots.

### Smooth a baked garment

Add `refine:3` to a wardrobe part or a `clothPart` style. This turns each solved triangle into nine smaller triangles. Keep the same UVs, simulation, pins, wet finish and actor mounts.

```ts
import {buffer} from "scenewright";
import {finish} from "scenewright/finishes";
import {gpuAt,rehearse} from "scenewright/rehearse";
import {surfaces} from "scenewright/surfaces";

// Given an existing wardrobe garment named cape and its actor part suit
const silk=cape.part("veil",buffer,{
  ...finish.silk({uv:[.68,1.27]}), fiber:1, wet:{coat:.58},
  refine:{divisions:3,stretch:.12,locks:[[.48,.62]]}
});
const s=surfaces({parts:[suit,silk]}); // render s in your video
export const checks=rehearse({
  expansion:{unit:"ratio",tolerance:.12002,sample:t=>silk.readback(s,gpuAt(t)).stretch},
  folds:{unit:"count",tolerance:0,sample:t=>s.intersections(t,"veil")}
});
```

The original vertices, closed seam and entire top edge stay attached. Add `locks` for accessories at arbitrary UVs that must keep their original position. Otherwise follow the rendered skin via `silk.motion.point(t,u,v)` or WGSL `veilPoint(u,v,t)`.

- Cubic interpolation rounds the silhouette. Fixed, tapered material creases respond to local warp, weft and diagonal compression. Try `smooth:.65,wrinkles:.45` for restrained silk, or `wrinkles:0` for smoothing alone. Tight folds under grazing light can still show glints.
- `stretch` limits fractional length gain in every direction of each fine triangle relative to the rest cut at saved poses. Default .12. Detail is reduced locally until it fits. If the source itself exceeds the budget, the error gives a triangle and time. Ease fast grips or increase solver substeps and iterations. Edge strain alone can miss shear.
- `silk.motion.refinement` reports source and final peak expansion, peak offset in metres and correction count. The original physics reports still describe the coarse solve. Default `maxOffset` is 70% of skin. Leave that much clearance, then check drawn body intersections and guards too. Readback measures GPU positions including both seam copies, with drift relative to the untransformed cache. Allow float rounding. Frame checks cannot certify unsampled motion or new self-contact.
- Storage scales with divisions squared. For longer shots precompute `refineCloth(motion,3).bake` from `scenewright/cloth` in Node or `sw study`, then load with `clothPlayback` and omit the style refinement. Older caches without a rest cut need rebaking.

### Hanging fabric and clothing (`scenewright/cloth`)

Use `examples/banner.ts` for an attached textile, contact and wet shading. Run `sw verify` to check the actual grip, float, fold crossings, deformation and retained moisture. Coordinates are metres with +Y up. Bake once outside video(). A material point keeps its UV. Use U across the cut, V from waistband to hem.

For a full-length garment, supply a closed waist ring and moving capsule guards from the same pose function as your character.

```ts
import {buffer} from "scenewright";
import {skirt,clothPart} from "scenewright/cloth";
import {surfaces} from "scenewright/surfaces";
const gown=skirt({
  cells:[24,18],fps:24,duration:1.5,
  waist:(u,t)=>[.25*t+.18*Math.sin(u*2*Math.PI),1.25,.18*Math.cos(u*2*Math.PI)],
  length:1.18,flare:.15,pleats:[7,.03],follow:1.3,
  bodies:t=>[-1,1].map(s=>({
    a:[.25*t+s*.07,1.1,0],b:[.25*t+s*.1,.12,.23*s*Math.sin(5*t)],radius:.075
  })),
  water:{level:.17}
});
const fabric=clothPart("gown",gown,buffer,{color:"#165d54",sheen:.42});
const s=surfaces({parts:[fabric]});
```

- Anchor each column at u=i/24 on the moving belt. Use `seamPoint(positions,face,weights)` for barycentric anchors on real triangles. When using meshPatch, compare `s.vertex(t,"belt",i)` to `s.point(t,"gown",i/24,0)` in a rehearsal. The rendered skirt uses a single shared seam. follow:0 releases the guide below the waist. A grip callback can pin lower vertices to a hand and return null on release.
- For arbitrary panels, use `cloth({cells,fps,duration,rest,pin,guide,bodies})`. rest(u,v) supplies the unstretched pattern. initial(u,v) may supply a different pre-draped pose. pin(u,v,t) hard-locks a vertex or returns null. Test UVs at exact grid fractions. guide:{at,hz} supplies an optional damped spring target. Try 1–2 Hz, wind:[0,0,1.5], settle:.3 and bend:.12. Use wrap:true for a tube.
- The contact solver uses full cloth triangles against sphere/capsule proxies and nonincident fabric faces. Guard radii should cover the visible body and exclude pinned seam regions. Keep guard order stable. A changing water level may be a function of x,z,t. Water drives drag, current, buoyancy, uptake, drying and added mass. Draw the water separately. clothPart drives darkening, roughness, sheen and clear coat from retained moisture. For a patch named gown, WGSL helpers gownPoint(u,v,t) and gownWet(u,v,t) query the same material triangles. For dry indexed mesh rendering, modelPart also accepts gown.sheet.
- Check gown.worst.strain (maximum absolute warp/weft strain as a ratio), body and self (maximum shortfall from skin and double skin in metres) over integration steps. For a 5 mm skin, .0001 m body residual still leaves 4.9 mm clearance. Pins win even when impossible. Read gown.report(t), gown.point(t,u,v), gown.saturation(t,u,v). In rehearsal, check rendered positions and geometry with s.grip and s.intersections. Discrete steps cannot rule out all tunnelling. Increase substeps for fast motion, iterations for strain, and clearance for unmodelled folds or detailed body meshes.
- For longer shots, precompute with Node 22 and `node --experimental-strip-types bake.ts`. Import skirt or cloth by relative source path ending in .ts, then write `JSON.stringify(gown.bake)` via node:fs. In the film use `clothPlayback(JSON.parse(readText("./gown.json")))` from scenewright/cloth and readText from scenewright. Match bake and output fps, since clothPart and the CPU queries use nearest-frame playback.

## Cutting stock

### Rotary cutting from a billet

For a turning blank with changing silhouette, start with `sw examples show turning.ts`. Import `billet, turningProfile, rotary` from `scenewright/forge`.

```ts
const silhouette=turningProfile([[0,.069],[.08,.074],[.2,.048],[.51,.089],[.78,.04],[.95,.055],[1,.05]]);
const job=rotary({height:.26,stock:billet(.196,.196),cells:[64,52],
  target:(u,a)=>silhouette(u)+.007*Math.sin(Math.PI*u)*Math.cos(8*a-11*u),
  passes:[{during:[.375,4.875],turns:-18,bit:.022}]});
const body=job.bake({fps:24,duration:6});
```

Use `s.mesh` with `...body` in a group rotating by `[0,job.pose(t).yaw,0]` degrees. Put the ball centre at `job.pose(t).center` in machine space and extend its shank toward +X. Sample both at film fps and align pass boundaries with frames. The target is radius in metres by normalized height and radians (+X toward +Z). Stock can also be a radius or a field. For detail, leave `allowance` in a rough pass, then add a smaller bit and more turns or restrict `band:[.2,.6]`. Each pass adds three turns for entry, end laps and exit. Check `job.finish().max` and `.mean` for excess material. Emit from `job.chips(96)` at each returned time and machine-space origin. Use `job.audit({from,to,before,after})` on unrotated XYZ cache frames and check the native tool and spindle via `s.pointAt` as in the example.

Continuous swept ball along stock-space chords, sampled radial mesh. Each ray retains material up to first contact. No undercuts, bores, holder or fixture collisions. The cache interpolates between frame samples. Chip trajectories after emission are artistic.

For long or detailed cuts see `sw examples show relief.ts`. With `buffer` from `scenewright` and `surfaces` from `scenewright/surfaces`, use `const part=job.surface(buffer,{name:"bronze",fps,duration,stock:{color:"#be8542",metal:.75}})`, then `surfaces({parts:[part]})`. Supply film fps and duration. The sparse history stores changed radii at output frames plus a pose table. Inspect `part.bytes` and `part.changes`. The 200×140, 900-frame example uses 1,228,080 packed bytes. Use `scene.point(t,"bronze",i/200,j/140)` in a GPU rehearsal.

Each pass chooses one motion. Use `turns` for helical milling, `sector:[-32,32],band:[.36,.72],strokes:40` for local raster finishing in degrees, or `trace:[[0,-30,.08,.059],[1,330,.08,.059]]` for a lasting groove. Trace keys are [fraction, unwrapped degrees, normalized height, tip radius in metres]. Omit all tip radii for target compensation. Explicit radii bypass it, so inspect `job.finish().gouge`. Trace and sector reserve 10% at either end for entry and withdrawal. Leave a gap between passes for tool exchange at `park` radius. The bit changes halfway through the gap.

For a tilted spindle give `mount:{axis:[0,1,.16],origin:[0,.06,0]}`. Transform workpiece points with `job.worldStock(t,p)`, bit-relative points with `job.worldTool(t,p)`, and fixed machine points or chip origins with `job.world(p)`. In the GPU example the matching helpers are `bronzeStock(p,t)`, `bronzeTool(p,t)` and `bronzeWorld(p)`. Set `tool:false` on the surface to supply your own cutter. The standard ball and shank have machine +X alignment.

## Body motion

### Check an actor before lighting

```ts
import {kinematics} from "scenewright/kinematics";
import {rehearse} from "scenewright/rehearse";
// act = actor().perform(...) or footwork(...).perform(...)
const watch=kinematics(act,{during:[0,3],hz:60,props:{
  rail:{a:[1,0,0],b:[1,0,3],radius:.045},
  post:{center:[-.5,0,1],size:[.12,2,.2]}
}});
export const checks=rehearse(watch.rules());
```

Use `sw verify`. To inspect in code use `watch.scan()` once and read `issues`, `advisory`, `maxima`, `shortFlights` and `detail`. Each issue gives peak time, part, point, magnitude and often a world-space correction vector. Move the pole, goal or root, solve again, then rescan. The local correction may leave other points in collision.

The floor defaults to Y=0. Use `floor:false` and named boxes over gaps. Box size is full XYZ and turn accepts Euler degrees or XYZW. Props may be functions of time. Shoe contacts track material points in floor or box coordinates, including rolling toe and heel. Add `plants:[{marker:"leftWrist",during:[1,2],target:t=>handle(t)}]` for hanging. Omit target to pin the first position. A declared plant assumes support unless `support:false`. A target alone cannot establish a solid grip. Add event times via `at`, raise hz on fast moves.

Default rules check locked reach, explicit plants, floor, prop and nonadjacent self overlaps, shoe drift and unsupported actor mass against a gravity arc. Quiet-stance mass outside the support hull and abrupt velocity changes are advisory. Enable via `watch.rules(["balance","snap"])`. Their estimates omit external forces and rotational dynamics. Snap depends on sample rate. Tune individual `limits` in metres except snap in m/s or disable with false. Use `ignore` for narrow intentional contact exceptions.

Guard capsules approximate fitted suit bands (pass matching fit widths), shoes, hands, neck and head. They omit hair, custom clothing, soft tissue, some joined regions and between-sample events. `bodyGuards(act,t)` works with meshClearance. For selected rendered frames add a rule `watch.crossings(set,{at:[.5,1],against:["rail"]})` for the fitted suit. Supply `parts:["riderLeftFoot"]` for other named patches. Omit against for self-piercing. Strict triangle crossings omit tangency, coplanar contact and full containment.

### Walk, jump and reach with planted feet

Start from `sw examples show stride.ts`. Import `actor` from `scenewright/actor`, `footwork` from `scenewright/footwork`, `figure` from `scenewright/bodies` and `surfaces` from `scenewright/surfaces`.

```ts
const motion=footwork(actor(),{route:[
  {time:.14,at:[-2.2,0,0]},
  {time:2.44,at:[-.56,0,0]},
  {time:2.97,at:[.56,0,0],jump:true},
  {time:5.24,at:[2.2,0,0]}
],actions:[{during:[5.4,6.12],pose:{head:[17,0,0]}}],
  holds:[{side:"right",during:[5.6,6.1],fade:[.52,.5],
    goal:{anchor:"indexTip",at:[2.72,1.32,.22],turn:[90,90,0]}}]});
const runner=motion.perform("solo");
const set=surfaces({parts:[figure(runner)]});
```

Use seconds and ground points under the pelvis in metres. Optional yaw turns from +Z toward +X in degrees. The route eases in and out with continuous walking across intermediate keys. Use `stop:true` at a key to close the stance or repeat position and yaw for a pause. Vary `step` (distance between alternate landings), `width`, `lift`, `first:"right"`, `arms:"quiet"|"relaxed"|"drive"` and `swing`. Give steps enough time. Check `motion.steps` for actual lift and strike times.

`jump:true` on the landing key means the previous key is toe release. Allow .4 s before takeoff and .38 s after landing for load and recovery. Flight applies gravity to the actor's estimated mass center. It does not simulate forces, friction or balance. Keep the toe pivots on the ledges. Actions and holds have a full-weight interval and external fades (.32 s each by default). Keep those ramps outside flight. Override sparse actor controls in `actions`; use `goal:t=>({...})` to follow a moving hand target.

Use `motion.pose(t).joints`, `motion.sample(t).support` and `motion.audit` as a rehearsal sample. Before rendering run `motion.scan({fps:120,during:[0,6.8],ground:x=>Math.abs(x)<.35?null:0})`. Check maxError, maxSlip, maxSwingMiss, maxBallistic, penetration, unsupported, peakWristSpeed and worst. Shorten steps or move targets if reach fails. The scan measures markers at samples. Check visible shoe and finger meshes with `set.point` as in stride.ts. A suit shoe heel is at UV [.75,1/6] and toe at [.25,1/6]. Fingertip markers are capsule centers. The default adult index cap extends .0076 m along the last phalanx.

### Bench tests on the actual model

Use `modelPart` from `scenewright/models` to render a static `Mesh`, a `bindSkin` result or an indexed vertex cache from `sheet.bake({fps,duration})` under shared lights. For a folded sheet use `modelPart("paper",cache,{color:"#b77944",flat:true})` in `surfaces({parts:[...]})`. For your own indexed geometry pass `{...meshPatch({positions,triangles,uvs}),position:"sway(p,k,t)",color:"#639e92"}` as a patch. `k` is the current vertex index. Use `s.vertex(t,"paper",j)` in a rehearsal to measure the final vertex or `s.point(t,"paper",u,v)` on unambiguous UVs.

For any named joint motion, `const rig=puppet("crane",t=>({wrist:[0,1,t],hinge:[0,0,0]}))` from `scenewright/puppet` supplies a GPU marker table and `rig.at(t)` for checks. Include `parts:[rig]` in `surfaces`. Now write `position:"swRod(u,v,crane(t).hinge,crane(t).wrist,.015)"`. Every name must be a WGSL identifier. Keep the same fields over time. Markers are sampled once per output frame.

### Pose a performer from planted goals

Start with `sw examples show studio-step.ts`. World +Y is up and +Z is forward. Use `actor` from `scenewright/actor`, `figure` from `scenewright/bodies` and `surfaces` from `scenewright/surfaces`.

```ts
const person=actor({height:1.74});
const act=person.perform("sol",t=>({
  hips:[0,.87+.035*Math.sin(t),0],turn:[0,8*Math.cos(t),0],
  chest:[2,7,0],head:[-3,5,0],jaw:4,
  leftFoot:[.12,0,.046],rightFoot:[-.12,0,-.046],
  rightHand:{at:[-.3,1.08,.3],anchor:"palm",turn:[110,-40,0],curl:.18}
}));
const set=surfaces({parts:[figure(act,{suit:"#074145",face:{bun:true}})]});
```

Starting from a neutral rest position, give soles and wrists XYZ goals. A planted anchor can be `"heel"`, `"toe"`, `"palm"`, `"indexTip"` or a hand-local XYZ offset. Specify `turn` in world space for the planted limb. Specify `pole` as a world-space point on the bend side of the joint. Hip rotation is absolute, chest relative to hips, head relative to chest. Set `adjust:0` to preserve the authored trunk position. The default allows limited correction of the pelvis for simultaneous reach. Targets beyond reach have nonzero residuals. Set `lock:false` on a relaxed incidental movement. Use `act.check` only where at least one locked target exists.

Use `act.pose(t).joints.leftKnee` from TypeScript or `sol(t).leftKnee` in your own WGSL. Mount a head detail with `solHead(p,t)`. For a study of the bones choose `mode:"skeleton"`. For hand close-ups supply `hands:{duration,rate:fps}` on a suited figure. For custom clothing use `hide:["torso","legs"]` and replace those surfaces, leaving a visible wrist and foot where needed. Always check the rendered surface in addition to the target residuals. A foot anchor constrains one point. A curled fist still needs clearance tests. Centre of mass is approximate. This is a pose solver with joint-length constraints and bend ranges. Simulate inertial trajectories separately.

### Manufactured parts and moving joints

`hardware` builds a rigid hierarchy and the connections between moving sockets. Use the film's FPS and duration. Parts have global names. See `examples/crank.ts` for a complete assembly, a slider equation and actual rail-to-bushing clearance checks.

```ts
import {video,buffer} from "scenewright";
import {hardware,boltCircle} from "scenewright/hardware";
import {finish} from "scenewright/finishes";
import {surfaces} from "scenewright/surfaces";
import {rehearse,gpuAt} from "scenewright/rehearse";

const fps=30,duration=3;
const rig=hardware({fps,duration,units:"mm",parts:{
  wheel:{shaft:[44,12],bore:8,knurl:64,angle:t=>3*t,paint:finish.turned({plane:"xy"}),
    sockets:{crank:[26,0,14]},children:{
      bolts:{bolt:[3,3],repeat:boltCircle(8,36,7.5),paint:finish.brushed()},
      pin:{shaft:[3,10],at:[26,0,11]},
    }},
  post:{box:[22,44,18],at:[112,0,14],corner:5,paint:finish.enamel(),sockets:{lug:[-11,0,0]}},
},links:{
  cable:{kind:"cable",from:"wheel.crank",to:"post.lug",radius:1.6,length:131,paint:finish.braid()},
}});
const scene=surfaces({parts:[rig.surface(buffer)]});
export default video({fps,duration,size:[800,600]},()=>scene.render({
  camera:t=>({eye:[.12,.05,.32],aim:[.04,-.01,0],fov:31}),radius:.23,mapSize:512,
}));
export const checks=rehearse({
  lengths:{tolerance:1e-6,sample:t=>rig.audit(t)},
  sockets:{at:[0,.5,1,2],tolerance:1e-5,sample:t=>rig.gpuAudit(t,scene,gpuAt(t))},
});
```

- Model in metres or declare `units:"mm"`. Local XY is the drawing plane. +Z is the spindle. `at` positions the local `pivot` in its parent's frame. `axis` and `right` aim +Z and +X. `angle` rotates around `hinge` (default spindle) in radians. These accept seconds callbacks. Use `at:t=>drive.lever("key",t).point` with metre units. `repeat` offsets are local, `radial:true` points +X outward.
- Pick one shape per node. Use `box:[w,h,d]`, convex CCW `plate:{outline,depth}`, `shaft:[radius,length]` with optional `bore`, `groove:{z,width,depth}`, `teeth` or `knurl`, `turned:[[radius,z],…]`, `bolt:[radius,height]`, `ball:radius`, `mesh:stageMesh`, or empty parents. Children inherit paint. Use `palette:{gold:finish.turned({plane:"xy"})}` and `paint:"gold"`.
- Anchors are `"part"`, `"part.socket"`, `"part.pivot"`, `["part",x,y,z]`, world XYZ or `t=>[x,y,z]`. Links use `from,to,radius`. Choose rod, bar with `bore` and `normal`, piston with `barrel`, cable with `sag` or fixed `length`, spring with `turns,coil`. Give moving vertical axes a stable transverse reference. Use `socket:false` to supply your own fittings.
- `rig.pose(t).point(anchor)` uses author units. `rig.audit(t)` measures specified lengths, ranges, piston fit, coil bind and optional `mates:{seat:{a,b,distance}}` in metres. Drive the actual kinematics yourself. The bar follows both endpoints and reports stretch. `rig.gpuAudit` samples actual vertices at film times. For selected GPU triangle tests call `gpuAt(t).clearance(rig.surfaceOf(scene,"bushes"),rig.pose(t).guard(a,b,radius))`. Pass a unique `id` per rig. Motion storage in bytes is `rig.bytes`.

### Many controls, fixed-length arms and shared damping

Export `kit.timeline()` in seconds or `kit.timeline(30)` for the first film sample at or after each event at 30 fps. A press, finger release, fingertip clearance and mechanical rest can occupy four different frames. `rest` is null for a return interrupted by another press or for a latched control that never resets. Check the rendered mechanism when documenting the timing.

See `sw examples show relay.ts`. Import `driveKit` from `scenewright/drivekit`, `buffer` from `scenewright` and `surfaces` from `scenewright/surfaces`.

```ts
const machine=driveKit({
  levers:[{name:"one",point:[0,.16,.1],size:[.11,.04,.1],
    pivot:[0,.14,-.05],angle:18,response:"decay",frequency:2,heldDecay:1,decay:.25}],
  fingers:[{name:"one",root:[0,.34,-.126],pole:[0,.58,.15],
    lengths:[.17,.16,.082],pad:.024,radius:.012,hover:.04}],
  carriage:{position:t=>[.01*t,0,0],axis:[0,1,0],angle:t=>5*t},
  defaults:{approach:.15,down:.25,hold:.25,lift:.15},
  presses:[{at:1,lever:"one",offset:[.02,.035]}],
});
const review=machine.scan({fps:30,duration:2,substeps:4});
const scene=surfaces({parts:[machine.surface(buffer,{fps:30,duration:2})]});
```

* `point` is the rest face center. Local width follows `axis`, depth follows axis × normal. Supply `travel:.035` instead of pivot and angle for linear motion. Press `at` is first touch. Give each stroke its own `finger`, `depth`, timing or face offset. The same finger transfers between keys. Leave time between strokes on one arm.
* A carriage transforms root, pole, optional idle home and approach direction. Lever targets stay in world space. Use `machine.world(local,t)` or WGSL `driveBasePoint(local,t)` for attached housings. Inspect `machine.finger("one",t).joints` and `.error` for reach. Links never stretch.
* Travel springs back automatically. Output can follow, latch, toggle or decay. A mechanical `detent:true` holds travel until `resets:[{lever:"one",at:1.8}]`. In a bank, `masters:[{lever:"k2",targets:["k1","k3"],decay:2.6}]` slows damping while k2 is fully down. Retriggers add velocity, and changes of damping preserve resonator displacement and velocity. Use `driveControl(i,t)` for depth, output, held and signed motion in xyzw. Input order gives index i.
* Check `machine.audit(t,.001)` for 1 mm clearance and `machine.gpuAudit(t,scene,gpuAt(t))` at output frames. Include fixture capsules via `obstacles` and boxes via `keepouts`. GPU checks read pad poles, cap corners and both ends of each link. These are sampled kinematics. Unreachable or conflicting drives need new mounting or timing.

## Group motion

### Upper-body clearance with scenewright/ensemble

```ts
import {buffer,video} from "scenewright";
import {formation,fromMask} from "scenewright/formation";
import {ensemble,ensemblePart} from "scenewright/ensemble";
import {surfaces} from "scenewright/surfaces";
const fps=24,duration=2,points=fromMask(["####","####"],1.18);
const plan=formation({radius:.43,keys:[
  {points},{points:points.map(([x,z])=>[x,z+1]),time:duration,ordered:true}
]});
const clip=ensemble({plan,fps,gesture:({id,t,side})=>({
  raise:82+56*Math.sin(t*4-id*.5+side*.2)
})});
const scene=surfaces({parts:[ensemblePart(plan,clip,buffer)]});
export default video({fps,duration,size:[640,384]},()=>scene.render({
  camera:()=>({eye:[0,3.2,7],aim:[0,1,.5],fov:38}),
  radius:5,center:[0,1,.5],mapSize:512
}));
```

Use `ensemblePart` in place of `marchers`. Roots keep their routes. Each arm anticipates close neighbours by lowering the elbow and then reopens over `ease` seconds (default 0.32). Side −1 is left. In degrees, `raise` goes from hanging (0) to sideways (90) to overhead (180), `forward` turns that plane toward the front and `bend` flexes the elbow. Return `fixed:id===plan.id("lead")` for a protected named soloist.

**External paths** can replace `plan` in the solver. Use stable IDs, XYZ metres, seconds and yaw radians (+Z toward +X). For a moving disk of 1,024 people, use a filled 19-cell-radius circle on a 41×41 mask.

```ts
const points=fromMask(disk,1.16,1024);
const clip=ensemble({count:points.length,duration:2,fps:24,
  root:(i,t)=>({position:[points[i][0],0,points[i][1]+1.3*t],yaw:0,height:1.74}),
  gesture:({id,side,t})=>({raise:85+60*Math.sin(4*t+.59*(id%32)+side*.19),
    forward:17+15*Math.sin(id),bend:16})});
```

Measured locally in Node, the 44.08 m wide disk advanced 2.6 m in two seconds. The bake took 1.05 s, adjusted 994 people and cleared all 45,043 flagged part-pair intervals at the default 0.025 m gap. Peak hand speed was 5.67 m/s. For raster paths, multiply centred pixels by metres per pixel. The tested 512 px grid with 16 px steps at 0.0725 m/px spans 35.96 m between outer centres. Save `clip.bake` and reload with `ensemblePlayback` for large shots.

**Custom rigs** can read `clip.arm(id,-1,t)` or add `ensembleData(clip,buffer)` to surfaces parts and use WGSL `chorusArm(i,-1.,t).hand`, `.elbow`, `.shoulder` or `.tuck`. Audit with `correct:false` and inspect `clip.report.witness` or `clip.interval(t)`. Widen spacing or relax fixed arms if correction throws.

Sweeps cover linearly interpolated torso, head, arm and glove capsules between different people. Increase fps for fast curves. Legs, self-contact and exact mesh outlines need separate checks. For props, append stable members to each `clip.members(t)` and run `ensembleSweep(start,end,{from,to,gap})` per interval. Each member has `{id,parts:[{name,a,b,radius}]}` with XYZ endpoints. Omit b for a ball. Unresolved sweeps fail conservatively.

### Choreograph a group (`scenewright/formation`)

Start with `examples/parade.ts`. Give the planner layouts in metres on XZ, with identical headcounts. Match a named lead to specific destinations while the rest take nearby slots. The solver assigns identities, tries simultaneous eased motion, recognizes rotations and resolves conflicts with spatial detours. It rejects impossible spacing, speed deadlines and unresolved routes with witnesses.

```ts
import {buffer} from "scenewright";
import {formation,fromMask,alongPath,marchers} from "scenewright/formation";
import {surfaces} from "scenewright/surfaces";
const block=fromMask(["####","####","####"],1.45);
const outline=alongPath([[-3,-3],[3,-3],[3,3],[-3,3]],12,true);
const plan=formation({radius:.48,speed:1.8,gap:.08,keys:[
  {points:block,marks:{guide:1},hold:.4},
  {points:outline,marks:{guide:1},hold:.6}
]});
const s=surfaces({parts:[marchers(plan,buffer,{lead:"guide"})]});
```

- Use `fromMask(rows,spacing,count)` for pixel artwork. Spaces and dots are empty, smaller counts use farthest-point sampling. Use `alongPath(points,count,closed)` for arclength sampling. Close outlines without repeating the first point. Check inner bends and distances between separate strokes.
- Names map to slot indices in a layout. Declare them on the first key. Unspecified names are free to take other slots until pinned again. To preserve correspondence by slot from the preceding key, set ordered:true. Reorder only when needed. If detours fail, spread marks, release some pins or insert an intermediate layout.
- Set video duration to plan.duration. Keys may include time (arrival seconds) and hold (seconds after arrival). With automatic timing, speed limits peak travel including detours. With explicit time, omit speed to inspect the required peak or give both for a hard limit. Each key starts and ends at rest. Positions use straight sections on a shared smoothstep clock, so velocity can change direction at internal knots.
- Use plan.sample("guide",t) for position, direction, speed, cumulative distance and yaw in radians. plan.person("guide") returns stable height, tone, uniform and stride. To use your own hero, use the same plan for their motion. The background figures are instanced, stylized and intended for medium or wide shots. The default coat has a highlighted lead. Custom coat or hat expressions override their respective highlight. Pick a separate shader name per group.
- Inspect plan.report for peak speed, fastest ID, minimum centre distance, closest pair, time and clearance after subtracting two radii. The swept minimum is analytic over every time interval for horizontal discs. Clothing, limbs, props and other groups can extend outside them. Check rendered geometry separately. `plantedFoot(plan,id,t,-1)` returns the left ankle's ground anchor plus swing lift, yaw and planted state. See parade.ts for a GPU sole check and boot-intersection test.
- For large groups and expensive named crossings, precompute `JSON.stringify(plan.bake)` in Node 22 via `node --experimental-strip-types bake.ts` using the relative source import ending in .ts. Reload in a film with `formationPlayback(JSON.parse(readText("./plan.json")))`. The bake stores named IDs, trajectories and reports. Recompute it after any change. The GPU uses one route record per person per waypoint, independent of film duration.
- To substitute a detailed actor, use `const background=marchers(plan,buffer,{omit:["guide"]})`. Render this part alongside your own actor at `plan.sample("guide",t).position`. Use `background.copy(id)` for the compacted coat/head patch copy, twice that index plus 0 or 1 for a paired limb or boot. All plan IDs and shader route functions keep the original identities, including omitted figures.

## Transfer and impact

### Pour between moving vessels

Start with `sw examples show decant.ts`. Import `liquid, fillLevel, pourAngle` from `scenewright/liquid`, `buffer` from `scenewright`, and `surfaces` from `scenewright/surfaces`. Model in metres, seconds, degrees and millilitres. `bottom` is the interior floor center. Alternatively hold the pouring rim at `lip`. Tilt toward +X and rotate heading toward +Z. Use smooth poses and a physics rate divisible by film fps.

```ts
const flow=liquid({duration:4,rate:180,vessels:{
  jug:{radius:.038,height:.095,ml:320,slosh:.35,
    pose:t=>({lip:[-.02,.236,0],tilt:12+62*(ease((t-.3)/2)-ease((t-2.5)/1.2))})},
  bowl:{radius:.074,height:.052,ml:160,pose:{bottom:[.048,.003,0]},wall:.003,
    float:{radius:.013,relativeDensity:.62,offset:[-.036,-.012]}}
}});
const pour=flow.part(buffer,{fps:30,color:"#efae49"});
const scene=surfaces({parts:[pour]});
```

Here `ease` is clamped smoothstep as in decant.ts. `scene.render` supplies lighting and camera. `pour.world("jug",[0,.059,-.048])` returns a WGSL world position for a local attachment. Read `scene.point(t,"pour_jug_surface",0,.5)` during overflow to compare the GPU lip with `flow.at(t).cups.jug.lip`. Use `shell:false` to supply custom vessels matching the bores.

- For a precise dose set slosh to 0 and peak tilt to `pourAngle({radius:.038,height:.095},85)` to leave 85 ml without a float. `fillLevel(vessel,t)` gives static capacity, level along up from bottom, overflow and displaced ml.
- `flow.catchment("jug",.055)` predicts center, required radius and first/last arrival at a horizontal rim Y, ignoring obstacles. Place a receiver there with spare margin. Here 58.1 mm suffices before margin. For moving receivers recheck `flow.transfer("jug","bowl")` for minimumMargin, deposited ml and firstProblem. The example deposits about 262.49 ml and finishes at 422.49 ml.
- Inspect `flow.audit()` over all physics steps for maxError in ml, floorClearance, blocked, spilled and remainingAirborne. `flow.events` records emit, enter, deposit, wall and floor. A full receiver can overflow again. Increase rate and compare results near the rim.

This reduced model clips a plane against each cylinder and emits excess from the lowest lip. It approximates launch speed, one slosh mode, guided spherical flotation, ballistic jet width and pooled spills. The surface is glossy and opaque. Rim strikes count as blocked volume and stop there. Wall and float splashes, stream self-contact and arbitrary obstacles are unsolved. Keep the pour clear of these and use `sw verify` plus a sheet covering launch and cutoff.

### Solid masonry, arches and impact chains

Use `masonry:{}` for solid convex blocks, standing supports, cascades and piles. Pieces translate in XYZ with fixed orientation. Omit it for faster spinning fragments with floor contact only. See `examples/arcade.ts` for the linked arch and independently struck deck.

```ts
import {fracture,sectors} from "scenewright/fracture";
const fall=fracture({fps:30,duration:4,masonry:{friction:.21},restitution:.18,panels:[
  {name:"vault",center:[0,.92,0],size:[2,2,.26],...sectors(13,{inner:.66,end:Math.PI}),
   joint:.075,support:b=>b.uv[0]<.105||b.uv[0]>.895,wave:1.65,strength:.65,decay:.66,transfer:.96},
  {name:"deck",center:[0,.54,-.4],size:[1.30,.11,1.13],cells:[11,1],jitter:0,joint:.03,
   support:["left","right"],strength:1.05,decay:.26,wave:1.2,transfer:.19},
],drivers:[{name:"ram",radius:.108,path:[[0,[0,1.86,1.35]],[.5,[0,1.78,.238]],[2.5,[0,5.6,3.1]]]}]});
```

- Render `surfaces({parts:[fall.surface(buffer)]})`. Import `buffer` from `scenewright`. Add your own floor patch at `floor` (default Y=0). `face`, `edge` and driver `paint` accept procedural finishes.
- `...sectors(24,{rings:2,inner:.3})` fits an annulus in panel bounds. Angles are radians. `...tiles([[[0,0],[1,0],[0,1]],[[1,0],[1,1],[0,1]]])` makes arbitrary convex counterclockwise UV outlines. Shared edges, including partial brick joints, carry support. `joint` shrinks blocks by a fraction after bonding. `normal` and `right` orient each assembly. Use one tile for a rigid unit.
- `links:[{from:["pier",.5,.9],to:["vault",.09,.55]}]` carries support across panels. Pick UVs inside solid material. Set `support:[]` on hanging panels. Link `gain` defaults to zero, so failure crosses a gap only via lost support or a measured impact. Set positive gain for transmitted damage.
- `strength` is an effective closing speed in m/s. `density` scales mass. `wave` and `decay` control crack travel and attenuation. `fall.events` records each cause, `fall.impacts` records significant block collisions and `fall.emissions({minimum:1,count:6})` seeds chips at real contacts. Drivers follow prescribed paths and interact with attached blocks only.
- In `rehearse`, sample `fall.penetration(t)` for solid overlap, `fall.audit(t)` for contact witnesses and support, `fall.clearance(t)` for driver overlap with surviving blocks, `fall.gpuAudit(t,scene,gpuAt(t))` for rendered motion and `fall.settling(t,.3)` for maximum movement over a final hold. Start with .0001 m tolerance for masonry overlap. Increase `substeps` and `masonry.iterations` for demanding stacks. Prefer tens of active blocks and test the cost with `sw check`. This constrained solver omits toppling, rotational inertia, bending and static load limits.

### Brittle panels, connected supports and debris

Use `sw examples show mosaic.ts` for contact-driven failure with a second shelf below. Import `fracture` from `scenewright/fracture`, `buffer` from `scenewright` and `surfaces` from `scenewright/surfaces`.

```ts
const job=fracture({fps:30,duration:4,panels:[
  {name:"plate",center:[0,1,0],size:[1,.5,.04],cells:[5,1],
    jitter:0,wave:2,strength:.5,decay:2,support:["bottom"]}],
  drivers:[{name:"sphere",radius:.08,path:[[0,[0,1,1.1]],[1,[0,1,-.9]]]}]});
const scene=surfaces({parts:[job.surface(buffer)]});
```

The sphere first touches at .5 s. Cracks reach the next neighbors at .6 s. Panels are solid Voronoi prisms in local XY. Set `normal:[0,1,0]` for a shelf, `jitter:.84` for irregular facets. Give `support` border names or a predicate on fragments. A `links` entry such as `{from:["plate",.5,.5],to:["shelf",.5,.5],gain:.75}` connects two normalized panel locations and transmits support and attenuated damage. Initial islands must have a path to an anchor. `strength` is effective normal impact speed, `wave` is propagation speed in m/s, `decay` is attenuation length in metres. Try `face:{color:"glaze(p,shard_plateId(i))"}` with a WGSL function taking rest-world position and fragment id.

Use `job.events` for contact, crack, unsupported, bounce and rest times, `job.status(t,"plate")` for surviving counts, and `job.emissions({kind:"contact",count:3})` for particle seeds at measured contacts. Check `job.audit(t)`, `job.clearance(t)` and `job.gpuAudit(t,scene,gpuAt(t))` with rehearse. The GPU check reads one front corner on every piece. A prescribed driver follows its keys even on a weak hit, so key a rebound for a surviving panel. Secondary damage uses detached vertex sweeps through other intact panel faces. Floor response is sampled and damped. No fragment-to-fragment collision, stacking or two-way impulse solver.

## Light transport

### Aim light, glass, mirrors and projected shadows

Start with `sw examples show caustic.ts`. Import `optics, bendingPrism, mirrorNormal, beamFocus` from `scenewright/optics`. Supply a static scene or a function of seconds. Dimensions are metres, wavelength nm, colors linear RGB triples. The bench draws its own HDR image. Inside video use `finishFilm(bench.render({buffer,image,videoInfo},{camera:lens.at,haze:2,gain:24,samples:2}))` with the runtime functions from `scenewright` and `finishFilm, cameraPath` from `scenewright/cinema`.

```ts
const prism=bendingPrism({from:[-.7,0,0],entry:[-.12,0,0],out:[1,0,.7],
  travel:.19,depth:.25,glass:{index:1.68,abbe:20}});
const bench=optics({items:{
  wedge:prism.item,
  target:{kind:"plate",center:[.75,0,.55],size:[1,1],normal:[-1,0,0]}
},beams:{line:{from:[-.7,0,0],toward:[-.12,0,0],nm:[420,550,665]}}});
const b=bench.at(0);
const spots=b.footprint("target","line");
const adjusted=b.aim("target",{from:[-.7,0,0],toward:[-.12,0,0]},[.025,.012]);
```

- Build from the desired path. `out` is a direction. The reference 550 nm ray leaves at `prism.exit`. A mirror plate with `normal:mirrorNormal(prism.exit,pivot,target)` and `material:"mirror"` steers it through pivot to target. Put pivot on the outgoing ray. To steer through an existing setup use `adjusted.toward` as the new aim. Start close enough to cross the correct faces.
- `spots.hits` gives actual world endpoints, wavelengths, power and plate-local xy in metres from center. Check expected hit count as well as margin. Rehearse the target error over time. Inspect `b.paths.line.segments` and its sibling `tally` to find missed optics, internal reflection and cutoff. `b.probe(beam)` traces a trial. Use `samples:48,radius:.015` on a beam for a disk bundle, then `beamFocus(b.segments.filter(s=>s.action==="escape"))` on one exiting bundle to measure focus and RMS miss.
- For direct projection set `lamp:{at:[0,0,1],intensity:1}`. `b.project("screen",lamp.at,marker)` returns the world hit, xy, margin and blocker. `b.aperture("screen",[0,0],.08,.35)` creates a stop 35% from lamp to receiver. Add it to scene items to project an 8 cm radius spot. `b.shadow("screen",xy)` returns direct irradiance and visibility. Add `disk:{radius:.07,normal:[0,-1,0],samples:12}` to the lamp for a sampled penumbra.
- Use distinct, non-overlapping solids in air. Glass needs a closed box, sphere, lens or prism. `split:.002` in the second argument to optics enables optional Fresnel branches above that power. Default rays follow transmission and total internal reflection. The lamp treats glass as a straight-path blocker. Use beams for refracted illumination. The camera uses glass at 550 nm, approximate studio highlights and illustrative spectral colors. Beam thickness and haze are display controls. Sample more bundle rays to resolve partial blocking. Rendering cost grows with segments per frame.

### One sculpture, several point-light shadows or perspective profiles

See `sw examples show atrium.ts`. Import `casting` from `scenewright/casting`, `buffer` from `scenewright` and `surfaces` from `scenewright/surfaces`.

```ts
const job=casting({center:[0,0,0],size:[1.5,1.5,1.5],cells:32,views:[
  {name:"front",source:[0,0,3],center:[0,0,-1.3],size:[2,2],target:(x,y)=>x*x+y*y<.8**2},
  {name:"side",source:[3,0,0],center:[-1.3,0,0],size:[2,2],target:(x,y)=>Math.abs(x)<.59&&Math.abs(y)<.8},
]});
const report=job.report([192,192]);
const art=job.surface(buffer,{receivers:{front:{},side:{color:"#b8d6f5"}}});
const scene=surfaces({parts:[art]});
```

Each target receives normalized plane coordinates −1 to +1, +Y up. Use predicates or `outline(outer,hole,...)`. Give the plane an explicit `normal` toward the source and `up` for oblique walls. For perspective use `{name,target,...cameraReceiver(view,aspect,far)}` with the far plane behind the object. Omit camera views from `receivers`.

Inspect `report.views` for intersection-over-union, miss/spill pixel counts and sampled conflicts. `diff` is top-down, −1 missing and +1 excess. Try `job.explain(name,x,y)` for a ray's limiting view. Match the heights of orthogonal targets. Increase cells for thin regions. Use `fillet` in metres, `relax` iterations for rounded forms and an optional positive-inside `stock(x,y,z)` to sculpt the hull. `connect:"bridge"` introduces struts between islands, so measure the resulting spill. Check `report.audit.closed`, `shells` and `job.cores(insetMetres)` for thin necks. These sampled checks do not certify printability.

The CPU rasterizes `job.mesh` triangles. GPU receiver lighting independently traces finite segments against a static triangle BVH. Each receiver gets its own beam. Give a receiver `power`, WGSL `position` and optional `occluders:[{a,b,radius}]` for moving capsules. Other scene geometry does not participate automatically. `projectMesh(job.mesh,view,[w,h],{source,occluders})` moves the source while keeping the plane fixed. `shadowPart(buffer,mesh,{walls})` works on any indexed sculpture without targets. The GPU helpers `castVisibility(a,b)` and `castCapsule(a,b,p,q,r)` return 1 for clear segments.

## Film motion checks

Choose the contact, interaction or transformation most likely to fail. Keep that action in a short study with the same clock, geometry and camera as the final film. Use a full-motion check before paying for a long render. The installed CLI embeds complete examples and can verify them without a GPU.

```sh
sw examples search "grip moving surface" --json
sw examples show hold.ts > study.ts  # use a new file
sw verify study.ts --json
sw doc scenewright/rehearse MotionRule
```

If those examples are absent, use the older scene verification route below. On the current build, copy the closest study. Use `sw examples show strand.ts` for cords, `fold.ts` for sheets and `carve.ts` for stock removal. Start by deliberately breaking the sample as described at the top of each file. Confirm the failure has the expected cause. Keep the final rules in the film.

```ts
import { rehearse, frameError } from "scenewright/rehearse";
import { contactError } from "scenewright/contact";
// s is the studio used for the video. The two offsets name the real mating surfaces.
export const checks = rehearse({
  "pad stays on rail": {
    during: [.25, .75], tolerance: .001,
    sample: t => contactError(s.pointAt("pad", t, [0,-.04,0]), s.pointAt("rail", t, [0,.05,0])),
    hint: "Recompute the pad position after applying the wrist rotation."
  },
  "contact stays in frame": {
    during: [.25, .75], unit: "px", tolerance: 0,
    sample: t => frameError(s.screenAt("pad",t,[0,-.04,0]), [320,180], 12)
  }
}, { substeps: 2 });
```

Use a named `checks` export alongside the usual default video. The callback runs only for `sw verify`. A CPU-only study can omit the default export and supply `{fps:30,duration:1}` as the second argument to `rehearse`. Its output has no image to inspect. Move the checks back into the film and remove the study clock before delivery.

- A rule returns a finite nonnegative error or `{error, detail}`. A value over `tolerance` fails. Units default to metres. Use `null` for unavailable data. Missing, throwing or nonfinite measurements cannot pass. Report the affected window and the missing input.
- The default window spans output frame zero through the final output frame. Times are seconds. A `during` window includes both endpoints and intermediate points on the film grid. `substeps` from 1 to 64 increase sampling density. Use `intervals:true` for a sweep with `sample:(t,previous)=>...`. It starts at the first interval end. A zero-duration sweep has no evidence.
- Inspect `firstFailure` and `results[].worst`, `episodes`, `missing`, `unknown` and `nativePaths`. The source site points to the declaration. Times are authoritative for subframes. The frame field names the nearest frame. `untested` means no valid samples. `inconclusive` means incomplete evidence. A confirmed violation is `failed`, even if another measurement was unavailable. Only complete passing runs exit zero.
- Use `sw verify film.ts --json --save-contract required.json` once before editing. It creates a new file even on a measured violation. Use `sw verify film.ts --json --contract required.json` thereafter. This detects deleted checks and changes to the clock, size, substeps, windows, units, tolerances, interval mode or measured native paths. New checks are allowed. Review the sample code too because a contract cannot validate its semantics.
- `s.pointAt` evaluates an object frame in world metres through the native hierarchy, constraints and resolved physics. Build the studio once. It does not follow a deformed vertex, instance or shader. `s.screenAt` uses the default shot and returns top-left pixel coordinates and signed camera depth in metres before lens and compositing effects. Match the video size in `frameError`. Check occlusion visually.
- For procedural animation, evaluate the same baked samples that feed the draw call. Key poses alone miss interpolation faults. For a custom shader, report which paths remain opaque. `sw check` tests the graph and sample images. `sw critique` checks visual changes. Neither runs your motion rules. For TypeScript films, follow `motion.command` in the check report to run them separately.

### Choose a repair

| Failure | Action and limits |
|---|---|
| Sliding or hovering patch | Use `pinPoint` on a local pad or sole, including its rotation, and move the target with its support. Use `reach` for two rigid links with a bend pole. Measure `contactError` after clamping and baking. Report unreachable targets. Joint limits and body collisions need separate checks. |
| Rope shrinks between keys | Use `strandPose(a,b,u)` and bake at playback rate. For two held ends pass `{pinEnd:true}`. Infeasible pinning throws. Test `lengthError`, `strandClearance` for capsule overlap and `strandCrossing` for linear segment sweeps. The arriving interval owns a hit exactly on a sample boundary. This proves contact even if the motion then reverses. Check the initial pose separately. These tests do not solve friction, tangencies or knot stability. |
| Sheet keeps area but passes through itself | Run `sheetPiercing(vertices,faces)` on each evaluated pose. It catches proper edge-through-face intersections of disjoint indexed triangles. Coplanar folds, adjacent faces and motion between poses need other evidence. |
| Parts of a cut appear before the cutter | `carve` sweeps a vertical ball-end cutter along timed linear moves. Use `job.bake` as a small native mesh and `job.audit` on successive frames to flag regrowth or excessive removal. This height field cannot make undercuts, holes or tilted cuts. Audit does not prove all intended material was removed. Check the first pose and final silhouette separately. |

### Fast feedback for agents

- On Debian 12 x64, extract the Linux bundle and add its `scenewright/bin` directory to PATH. Keep the directory tree together. The launcher supplies the standard library, TypeScript compiler, FFmpeg, fonts and software Vulkan driver. Use `VK_DRIVER_FILES` to select a different driver.
- Run `sw check FILE --strict --json`. Parse stdout even on failure. Version 1 includes `ok`, error and warning counts, type status, sampled frames, a render estimate when available and `diagnostics`. Group findings by `phase`. Use the optional `site` for location and read the message, notes and suggested fix before editing. Strict mode fails on warnings.
- For a film, keep `sw serve film.ts --scale 0.5` running while editing. The server watches imports, reuses transpiled modules and evaluates a fresh graph. Force a refresh with `POST /api/reload`. Read `GET /api/state` for `modules.compiled`, `modules.reused`, `revision` and `builtRevision`. If the last two differ, fix the build before reviewing. Request `GET /api/frame?t=1&revision=N` with the successful revision to avoid mixing frames across edits.
- Import `fixedStep`, `spring` and `alongPath` from `scenewright/std` for sampled simulations, damped motion and constant-speed travel. Use `linearGradient` or `pixelShader` for backgrounds and per-pixel expressions. Inspect each signature with `sw doc scenewright/std NAME`. See `examples/agent-kit.ts` in the Linux bundle or checkout.
- Use `counter()` for changing numbers. For mutually exclusive text alternatives on one vector layer, set a common `readingGroup` so reading time follows the continuous label. Each visible value still gets layout checks. Give independent captions separate groups.

### Choose the authoring surface

| Deliverable | Source of truth | How to change it |
|---|---|---|
| Editable 3D scene, still or animation | `name.scene.json` plus any external assets | `sw new` once, then `sw do` in small batches. A scene can animate, simulate and cut cameras. |
| Generated 3D assembly or procedural variation | `*.ops.ts` producing ordinary operations | Default-export operations. Apply them with `sw do name.scene.json -f build.ops.ts`. The scene contains the result. |
| A composite, soundtrack, typography, animation drawn with GPU kernels or several scene documents | `film.ts` and its local imports | Default-export a video. Use `world()` to put an editable scene in it. |
| Reusable programmatic object for a film | An element `.ts` file | Default-export an element, test the shape alone and then place it in the film. |

**Use the installed command as the API reference.** Some builds report the same version number across revisions. Check for the feature you need before depending on it.

```sh
sw --version
sw --help
sw ops
sw mesh --help
sw textures --help
sw doc scenewright/scene
sw doc scenewright/scene MeshStep
sw doc scenewright/std text
sw doc scenewright/stage StageOptions
```

`sw ops` shows scene operations and examples, some in abbreviated notation. `sw COMMAND --help` gives exact flags. `sw doc MODULE NAME` searches exports by name and expands the matching declarations. Check the owning module for the import path. The broad `std` documentation can include entries defined elsewhere. Use bare module specifiers such as `"scenewright/scene"` inside SW scripts. Run them through `sw`. The installed command supplies its own TypeScript runtime and library.

### Find a runnable example

Each link goes to the explanation and source. Start the main study once. Leave it unchanged and use separate documents for the alternative builds.

| Files | What to do |
|---|---|
| `01-study.ops.json`, `study.verify.json` | Build [the study](#first-project), then [verify](#verify-a-timed-requirement) contact, framing and visibility. |
| `shift.fit.json`, `target.fit.json` | Fit [a position](#fit-an-ordinary-edit-without-changing-the-original) or [a rendered image](#fit-a-rendered-reference) on the unchanged study. Generate `target.png` first for the image test. |
| `row.ops.json`, `pegs.ops.ts` | Create a new scene for each. Compare [group copies](#placement-and-copies) with [parameterized components](#fields-and-reusable-assemblies). |
| `housing.ops.json` → `deepen.ops.json` | [Select, preview and revise a mesh](#feature-editing-with-a-polygon-cage) on one document. Check the cage revision before the second operation. |
| `screen.ops.json`, `ripple.ops.ts` | Separate scenes for [procedural repetition](#geometry-programs-and-repeat-loops) and [displacement](#choose-a-relief-method). |
| `tile.ts` → `print.ops.json` | Render both source maps, then [build the UDIM scene](#generate-and-verify-two-tiles-using-only-sw). |
| `02-optics.ops.json`, `02-cuts.ops.json` | Apply the first study batch to two fresh documents. Add [glass](#glass-and-transmitted-sunlight) to one and [a camera cut](#switch-cameras-without-a-film) to the other. |
| `roller.ops.json`, `reach.ops.json`, `fringe.ops.ts` | Start separately for [constraints](#ordered-constraints), [inverse kinematics](#editable-character-rigs) and [strands](#groom-and-animate-strands). |
| `servo.ops.json`, `catch.ops.json`, `drop.ops.ts` | Start separately for [a joint motor](#rigid-motion-and-joints), [two-way cloth](#cloth-shell-pressure-and-reaction-forces) and [liquid](#particles-and-3d-liquid-surfaces). |
| `intro.ts`, `titled.ts`, `dots.ts` | Run a [motion title](#the-film-contract), [a composite](#bringing-an-editable-scene-into-a-film) or [a GPU simulation](#buffers-drawing-and-simulation). Only `titled.ts` needs `study.scene.json`. |
| `elements/stand.ts` → `turn.ts` | Check [an element and its film](#direct-3d-in-films). Keep the subdirectory. |
| `packages/badge/` | Build [a reusable package](#reusable-packages) with a demo, manifest and golden tests. |

### Optional extraction from one Markdown file

Copy only the blocks you need, use the companion kit, or run this optional Python 3 snippet beside `SW_AGENT_GUIDE.md`. It writes the 28 complete source and spec files to a **new** `sw-study` directory. It never runs them. Review the files before use. Any complete example is also usable by saving the labeled code block manually.

```sh
python3 - <<'PY'
from pathlib import Path
import re

doc = Path("SW_AGENT_GUIDE.md").read_text(encoding="utf-8")
fence = chr(96) * 3
pattern = (r"^<!-- sw-file ([A-Za-z0-9_./-]+) -->\n\n" + fence
           + r"(?:json|ts)\n(.*?)\n" + fence + r"$")
files = re.findall(pattern, doc, re.M | re.S)
names = [Path(name) for name, _ in files]
if len(set(names)) != len(files) or len(files) != 28:
    raise SystemExit("Expected 28 distinct examples. Check the guide version and formatting.")
if any(p.is_absolute() or ".." in p.parts or p.suffix not in {".json", ".ts"} for p in names):
    raise SystemExit("Unsafe example path")
root = Path("sw-study")
root.mkdir()
for name, body in files:
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as output:
        output.write(body + "\n")
print("Wrote", len(files), "files to", root)
PY
```

If you extracted the files or opened the kit, enter that directory, skip `mkdir sw-study` and `cd sw-study` below, and start with `mkdir out`. The examples deliberately leave `.scene.json` files for `sw new` and `sw do` to produce.

## First project

Start in a new directory. Save each complete file with the indicated name. Later chapters use the same `study.scene.json` for independent experiments. Examples marked as fragments go inside a larger object or script. A new example with its own scene name starts empty unless directed otherwise.

```sh
mkdir sw-study
cd sw-study
mkdir out
sw new study.scene.json
```

**File `01-study.ops.json`** — This self-contained study uses a procedural material, a glazed sphere, a live support relation, a soft sun and a two-second camera move.

<!-- sw-file 01-study.ops.json -->

```json
[
  {"op":"field","name":"pores","expr":{"noise":{"mul":["position",480]}}},
  {"op":"material","name":"baseFinish","color":"#736357",
   "channels":{"roughness":{"mix":[0.36,0.61,{"field":"pores"}]},
               "height":{"mul":[0.00007,{"field":"pores"}]}}},
  {"op":"material","name":"glaze","color":"#1f8078","roughness":0.29,
   "coat":{"weight":0.7,"ior":1.48,"roughness":0.12}},
  {"op":"add","path":"plinth","shape":{"kind":"box","size":[0.34,0.032,0.20],"radius":0.006},
   "place":{"on":"ground"},"material":"baseFinish","tags":["set"]},
  {"op":"add","path":"orb","shape":{"kind":"sphere","radius":0.065},
   "place":{"on":"plinth","at":[-0.035,0]},"material":"glaze"},
  {"op":"world","ground":{"color":"#c6b5a4","roughness":0.64},"background":"#e6ded5",
   "sun":{"azimuth":-58,"elevation":32,"size":6,"intensity":2.4},
   "ambient":{"intensity":0.45}},
  {"op":"camera","name":"main","target":["plinth","orb"],"fill":0.78,
   "azimuth":{"keys":[[0,28],[2,-22,"inOutCubic"]]},"elevation":16,"fov":30},
  {"op":"render","size":[960,540],"camera":"main","duration":2,"fps":24,
   "engine":"realtime","samples":48,"lens":{"vignette":0.09,"grain":0.012}}
]
```

Run the commands below in order. Inspect each result before proceeding.

```sh
sw do study.scene.json -f 01-study.ops.json --dry-run --json
sw do study.scene.json -f 01-study.ops.json
sw describe study.scene.json
sw measure study.scene.json plinth orb
sw view study.scene.json --looks front,right,top,persp --clay --size 960x540 -o out/looks.png
sw check study.scene.json --strict --pathtrace --size 960x540
sw view study.scene.json --at 1 --size 960x540 --pathtrace --samples 8 -o out/test.png
sw sheet study.scene.json --realtime --times 0,1,1.95 --cols 3 --tile 300 -o out/times.png
sw render study.scene.json --realtime --size 960x540 -o out/draft.mp4
```

**Expected evidence.** The reply ends with `scene: no issues`. The plinth top and orb bottom meet at Y = 0.032 m. The sphere's center is (−0.035, 0.097, 0). Open the PNGs. Check for contact and framing on the clay sheet, a teal sphere and a shadow on the plinth in the traced image, and three distinct camera angles in the strip. At 24 fps the film contains 48 frames numbered 0–47. The last frame starts at 47/24 seconds. Time arguments select output frames, so a requested time can be rounded.

To finish a still, inspect the draft first, then run

```sh
sw check study.scene.json --pathtrace --size 1920x1080
sw view study.scene.json --camera main --at 1 --pathtrace --size 1920x1080 -o out/still.png
```

For a traced movie use `sw render study.scene.json --pathtrace -o out/film.mp4`. This uses the scene's 960×540 size and 48 samples. A `--samples` flag **caps** authored samples. Raise `render.samples` in the document to request more. Use the same camera, scene state and time for comparisons.

### The working loop

1. Establish the requested dimensions, duration, frame rate, presentation, available assets and output files. Inspect any existing scene with `sw describe FILE --json` and `sw log FILE --json`. Inspect an existing film with `sw graph FILE --json`. Read the actual files before choosing names.
2. Plan a small semantic change. Store operations in numbered files such as `02-support.ops.json`. Preview with `--dry-run --json`. Keep independent alternatives in fresh scenes built from the same ordered inputs.
3. Apply once. Read all reported facts, warnings and issues. Repair a bad placement or topology before adding detail. A rejected batch leaves the scene unchanged. A valid batch can save successfully and still report a visual problem.
4. After a structural change, inspect front, right, top and perspective in clay. Inspect the actual camera with materials. For animation also inspect intermediate times, extrema, contact and both sides of every cut.
5. Use measurements or a diagnostic pass to localize an error. Make one controlled change and compare the same frame. Use `sw check` after changes and before final renders. The checks cannot assess composition, art direction or photographic plausibility.
6. Keep one path-traced job active at a time on a shared GPU. Checks, sheets, review strips, image fitting and a live viewport can also render. Use a single rendering queue when multiple agents share the machine.
7. Report the delivered paths, settings, measurements, unresolved warnings and visible limitations. Distinguish what you rendered and read from what you inferred. Keep the operations and assets with the deliverable.

## Scene editing

### Files and transactions

Use `sw new` to create a document. `--force` replaces an existing file. Author operations and leave writes to the engine. Keep source media paths relative to the scene that uses them. A build batch can live in a separate folder. For films, resolve imports and asset paths relative to the referring script. A spec's image and mask paths resolve from the spec directory.

`sw do` accepts a quoted operation, several quoted operations, a JSON array, an operations file, a TypeScript batch or standard input. The following are **alternatives** on the first project.

```sh
sw do study.scene.json '{"op":"set","path":"orb","color":"#995238"}' --dry-run
printf '%s\n' '{"op":"set","path":"orb","color":"#995238"}' | sw do study.scene.json -f - --dry-run --json
sw describe study.scene.json plinth --depth 2 --json
sw describe study.scene.json --tag set
sw analyze study.scene.json orb
sw log study.scene.json --json
```

Use strict JSON with quoted keys, leading zeros on fractions and no comments or trailing commas. A file can be an array or one object per line. One invocation is one transaction. The JSON reply includes `ok`, `applied`, operation count, affected objects and resources, notes, issues and impact. Dry runs leave `applied` false. Check both the process exit code and the issues. Dependencies describe authored relationships. A moved reflector may change pixels on distant objects outside the listed impact.

`sw undo study.scene.json` reverses the most recent applied batch. Inspect `sw log` first, especially on a shared project. Keep the nearby `study.scene.history.json` for local undo and the original ordered batches for reproducibility. Edit a saved batch and replay into a **fresh** scene to change early decisions. Reapplying an initial batch to an existing scene generally fails on duplicate paths. Serialize writes to the same scene. Multiple agents can author separate operation files against agreed path prefixes, then one agent integrates them in dependency order.

### Coordinates and object identity

- All distances in 3D use meters, time uses seconds and ordinary rotations use degrees. +Y is up, +X is right and +Z faces the default camera. The scene uses right-handed rotations in Y·X·Z order. A positive 90° Y rotation turns +Z toward +X. Field trigonometry and WGSL use radians.
- Ordinary shape origins sit at the center of their bounds. A 0.6 m upright post with a flat bottom on the ground has center Y = 0.3. Tubes and explicit meshes with no pose can retain their supplied point positions. Specify a pose when the center matters.
- `a/b` is a child of `a`. Local transforms inherit the parent transform. A path with no shape is a group. Adding a missing ancestor creates a group automatically. Use an explicit group as a pivot, then offset the geometry relative to it. Give moving assemblies a local floor at Y = 0. Keep pivots meaningful even when geometry is asymmetric.
- Use `#rrggbb` for sRGB colors. Field RGB, radiance and most shader math use linear values. Pixel coordinates for images start at top left. Geometric screen measurements in `verify` use centered coordinates with Y up.
- Stable names are part of the design. Prefer `chair/seat` and `chair/leg.1` over a sequence of anonymous primitives. Use tags for subsets, `note` for intent, `visible` for visibility and `castShadow` for shadows. Keep checks enabled. Document the reason for any intentional exception.

### Operation vocabulary

| Operation | How to use it |
|---|---|
| `add` | Give a unique `path`. Supply a `shape` or `definition` to draw something. Omit both to create a group. A material can be a name or an inline object. |
| `set` | Patch fields on an existing path. A shape without `kind` patches the current shape. Specify a complete replacement when changing kind. Use `null` to clear optional fields. |
| `copy` | Duplicate the named subtree to `to`. Additional fields patch the copy. Use `count` with a `#` placeholder and `step` or `around` for repeated paths. |
| `move` | Rename or reparent a subtree. References follow the path and the command attempts to preserve world placement. Recheck constraints and animated transforms. |
| `remove` | Remove a `path` and descendants or an unused named `material`, `camera`, `field` or `definition`. Check users first. |
| `define`, `field`, `material` | Set up named reusable descriptions. Change the source to update all users. |
| `editMesh` | Select and edit a control cage by named steps. Query its revision and validate match counts before patching. |
| `fill` | Construct a liquid surface from the inside of a lathed container. |
| `settle`, `bake` | Resolve a rest pose, or freeze simulated bodies at a chosen time. These write ordinary transforms. |
| `camera`, `world`, `render` | Create or update a named camera, scene illumination and environment, or global timing, output and rendering options. |

### Placement and copies

`position` is a parent-local origin. `place` is a relation solved as dependencies change. Setting either clears the other. Top-level primitives without either normally rest at the ground origin. Use `place.on` for a live support relation and `place.beside` for layout. Supply `at:[dx,dz]` relative to a support's bounds center in world X and Z, or as absolute X and Z on `ground`. A positive `gap` separates surfaces. Sides are `left`, `right`, `front` and `back`. For `beside`, a one-component `at:[d]` slides along the side. Bounds can bridge a hollow or sloping surface. Use `settle` or exact geometry queries when actual contact matters.

**Independent batch `row.ops.json`** — Apply to a new `row.scene.json`. The four posts share the group's local coordinates. The last operation moves the whole assembly.

<!-- sw-file row.ops.json -->

```json
[
  {"op":"add","path":"rack/post.1","shape":{"kind":"cylinder","radius":0.009,"height":0.18},
   "position":[-0.12,0.09,0],"material":"metal"},
  {"op":"copy","path":"rack/post.1","to":"rack/post.#","count":3,"step":[0.08,0,0]},
  {"op":"set","path":"rack","place":{"on":"ground","at":[0.3,-0.2]},"rotation":[0,30,0]}
]
```

A ring uses `"around":{"center":[0,0]}` in place of `step`. The original needs a nonzero radius from the center. For individual editing or physics, keep separate paths. For large static populations, prefer instances. For a family that changes together, use definitions.

## Fields and reusable assemblies

Use named fields to share a calculation between geometry, density, drivers or shading. Use a definition to share a construction and supply different dimensions to each instance. A TypeScript operation batch constructs the same data as JSON. The script runs when you apply the batch. Subsequent renders read the resulting document. To retain live editability, express time dependence with keys, drivers or a rig, and keep shared design decisions in definitions or fields.

**File `pegs.ops.ts`** — Creates four lengths of the same part, a shared metal finish and a rail.

<!-- sw-file pegs.ops.ts -->

```ts
import { add, define, field, instance, mm, program, ref } from "scenewright/scene"

export default program(
  field("grain", { fbm: [{ mul: ["position", 230] }, 4] }),
  { op: "material", name: "satin", color: "#94714b", metallic: 0.65,
    channels: { roughness: { mix: [0.23, 0.49, ref("grain")] } } },
  define("peg", {
    params: { h: "length", r: { type: "length", default: mm(12) } },
    objects: {
      shaft: { shape: { kind: "cylinder", radius: "$r", height: "$h" },
        material: "satin", position: [0, { calc: { mul: [0.5, "$h"] } }, 0] }
    }
  }),
  [0, 1, 2, 3].map(i =>
    instance("peg." + i, "peg", { h: mm(48 + i * 14) },
      { place: { on: "ground", at: [0.04 * i - 0.06, 0] } })),
  add("rail", { shape: { kind: "box", size: [0.16, 0.01, 0.02], radius: 0.002 },
    place: { on: "ground", at: [0, 0.037] }, material: "satin" }),
  { op: "camera", name: "main", target: ["peg.0", "peg.3", "rail"],
    fill: 0.75, azimuth: 28, elevation: 18 },
  { op: "render", camera: "main", size: [960, 540] }
)
```

```sh
sw check pegs.ops.ts
sw new pegs.scene.json
sw do pegs.scene.json -f pegs.ops.ts
sw describe pegs.scene.json peg.1
sw evaluate pegs.scene.json grain --at 0.003,0.01,0
sw analyze pegs.scene.json peg.1/shaft
sw view pegs.scene.json --looks front,right,top,persp --clay -o out/pegs-looks.png
sw check pegs.scene.json
sw do pegs.scene.json '{"op":"set","path":"peg.1","params":{"h":{"mm":78}}}' --dry-run
```

A `*.ops.ts` check builds from an empty scene. For an incremental batch that requires existing paths, run `sw do SCENE -f edit.ops.ts --dry-run` against the intended document. TypeScript catches mismatched types where declarations are specific. Runtime validation still checks shapes, dimensions, conflicts, references and expression domains. A program can return a default-exported array directly. `program(...)` also flattens lists of operations.

### How definitions expand

- `define` takes a name, optional `params`, and a root `shape`, an `objects` map of relative paths or both. Assign materials to the drawn parts when the root is a group. Repeating `define` with the same name replaces the definition. Copies retain the link.
- Parameters accept `length`, `angle`, `time`, `number`, `integer`, `vec3`, `color`, `material`, `bool` and `string`. A declaration can be a type string or an object with `type` and `default`. Lengths accept `{"mm":5}`, `{"cm":2}` and `{"m":1}`. Angles accept `deg` or `rad`, and times accept `s` or `ms`. These wrappers are for parameter arguments. Give ordinary scene fields normalized numbers.
- `"$r"` substitutes one parameter. `"$path"` names the current instance root. `"$path/shaft"` refers to that instance's shaft. `{"calc":{"mul":[0.5,"$h"]}}` evaluates after parameter substitution. The sign and order of nested operations matter.
- Query resolved children by path. Edit the definition or the root's `params` to change generated parts. Resolve cycles and missing references at the source. Expansion is limited to 32 levels and 100,000 generated children. Remove uses before deleting a definition or field.

### Field expressions

A scalar is a number or an expression that returns one. A vector has three components. Each expression object has one operator. Unary operators take a value, other operators take an array of arguments. `{"field":"grain"}` references a named field. Scalars can broadcast over vectors in componentwise arithmetic.

| Operation | Inputs |
|---|---|
| `add sub mul div min max pow` | Two values |
| `sin cos abs floor fract sqrt` | One value. Trigonometric inputs use radians. |
| `mix clamp smoothstep` | Three arguments. For `smoothstep` supply lower edge, upper edge and value. |
| `x y z length normalize` | One vector |
| `dot cross distance` | Two vectors |
| `noise` and `fbm` | A vector, or `[vector, octaves]` for fractal noise with 1–12 octaves |
| `surface` and `curve` | CPU spatial queries on geometry, described in the modeling chapter |

| Evaluation site | Meaning of inputs |
|---|---|
| Material | `position` in local meters, `world` in world meters, `normal`, `uv` as a vector with zero Z, `view` and `time` |
| Geometry and scatter | Local `position`, `normal` and `uv`, subject to shape availability. An implicit field starts without normals or UVs. |
| Environment | `position` and `world` are outward unit directions. `time` in seconds is available. |
| Volume | `position` and `world` are world points, plus `time`. |
| Motion drivers | Constants, `time` and fields derived solely from those inputs |

For example, the field `{"fbm":[{"mul":["position",100]},4]}` varies on a base scale of roughly one centimeter. Reuse it through a reference inside `{"mix":[0.24,0.52,{"field":"grain"}]}` to limit roughness variation. Remap to the physical range of the property you drive. Guard division, square roots, powers and normalization near zero.

Use `sw evaluate study.scene.json pores --at 0.01,0.03,0 --normal 0,1,0 --uv 0,0 --time 0` to test the value numerically. Evaluation has no camera or transform. It uses the input position as world position and +Z as view. The compiler folds constants, shares subexpressions and rejects cycles. Keep a field within 1,024 instructions and 64 nested levels. CPU and GPU values can differ slightly.

## Modeling and procedural geometry

Choose a representation by the edit the next agent will need to make. A rectangular cutout that someone will deepen later belongs in an editable cage. A handle fused to a rounded body is often easier as a solid. Use a geometry program to derive many features from one shape, a field or a loop. Separate parts that have their own material, motion or identity into named child objects.

### Shape vocabulary

A `shape` is one object with a `kind`. To try a shape fragment, use it as the value of `shape` in an `add` operation on an empty scene. The table gives parameter names and meanings. Sizes are in meters.

| Kind | Parameters and orientation |
| --- | --- |
| `box` | `size:[width,height,depth]`. Give exposed edges a small `radius`. `soft` in 0–1 swells the faces for padding. |
| `sphere` | `radius`. A nonuniform object scale makes an ellipsoid. |
| `cylinder`, `cone` | `radius` at the base and `height` along Y. A cylinder accepts a different `topRadius` for taper. |
| `torus` | `radius` from the center to the tube centerline and `tube` for the tube radius. The ring lies in XZ. |
| `plane` | `size:[width,depth]`, facing +Y. Subdivide before bending it. |
| `lathe` | `profile` of `[radius,height]` pairs revolved around Y. Go up the outside, across the lip and down the inside for a hollow form. Include points on the axis where the base closes. Sample curves with several points. |
| `sheet` | `outline` of `[x,z]` pairs around a flat shape. Z runs along its length. `fold` forms a V, `curl` bends the length upward and `twist` turns it, all in degrees. `detail` controls rows. Zero `thickness` gives a two-sided surface. A positive thickness adds a rim. |
| `tube` | `path` of XYZ points and `radius` as a number or one value per point. Use `straight:true` for straight segments. `sides` controls roundness. |
| `mesh` | `positions` of XYZ points and `triangles` of zero-based indices wound counterclockwise as seen from outside. Optional `uvs` gives one pair per point. Duplicate points at UV seams. `flat:true` facets the triangles. |
| `model` | `{"kind":"model","src":"part.glb","height":0.3}`. Use .glb or .gltf relative to the scene, with any external buffers available. Give a known target height. Geometry and material colors come through. Supply textures and animation separately. |

An explicit `position` places the center of a shape's bounding box. This also applies when all its authored points lie on one side of zero. A direct `tube` or `mesh` with both `position` and `place` omitted keeps its points in the parent's coordinate system. That is useful for drawing a tube between two known sockets. For moving parts, put a group at the pivot and offset the shape inside it.

### Solids and Boolean operations

A `solid` evaluates a field describing the combined volume and extracts a mesh. This shape fragment cuts a through-hole. The cutter extends beyond both faces to avoid a coincident end cap.

```json
{"kind":"solid","cell":0.0015,
 "tree":{"op":"subtract","blend":0.002,
  "from":{"op":"box","center":[0,0,0],"half":[0.06,0.018,0.045],"radius":0.006},
  "items":[{"op":"capsule","a":[0,-0.04,0],"b":[0,0.04,0],"radius":0.012}]}}
```

Inside `tree`, each node uses `op`. For a solid box, use **half-extents** in `half`. Other leaves are `sphere` with `center,radius`, `ellipsoid` with `center,radii` and `capsule` with `a,b,radius`. Combine `items` with `union` or `intersect`. Use `subtract` with a `from` node and `items` as cutters. Optional `blend` rounds a join over that distance. Wrap a node in `{"op":"turn","item":{"op":"box","center":[0,0,0],"half":[0.1,0.02,0.04]},"rotate":[0,25,0],"about":[0,0,0],"shift":[0.1,0,0]}` to rotate around a point, then translate. `offset` takes `item,by` to grow or shrink. `shell` takes `item,thickness` for a hollow skin.

`cell` is a spacing in meters. Its default is the larger of 1 mm and 1/120 of the largest bounding-box side. Set it explicitly for small parts. Allow at least two cells across the thinnest feature, preferably more when the silhouette matters. Halving the spacing can multiply sampling work dramatically. Keep very thin applied details separate. Placement uses the bounds of the meshed result.

### Profiles, splines and implicit surfaces

For a form whose section varies along Z, use a `loft`. Sections require increasing `z` and positive `width,height`. Optional `x,y` shift the center and `twist` turns each section. Use an elliptical section with `sides` or a simple polygon `profile` in fractions of width and height, typically from −0.5 to 0.5. `interpolation` is `linear` or `cubic`. `steps` controls samples per interval. This shape fragment makes a curved taper.

```json
{"kind":"loft","interpolation":"cubic","sections":[
 {"z":-0.25,"width":0.04,"height":0.05},
 {"z":0,"width":0.13,"height":0.09,"twist":15},
 {"z":0.3,"width":0.06,"height":0.03,"y":0.05,"twist":35}
]}
```

A `sweep` carries a closed XY profile **in meters** along a 3D polyline. `up` fixes the first frame. Avoid reversing direction or making the section larger than a tight bend. Both sweeps and lofts have end caps by default. Use `caps:false` to open them. This shape fragment defines a rail.

```json
{"kind":"sweep","profile":[[-0.01,-0.02],[0.01,-0.02],[0.01,0.02],[-0.01,0.02]],
 "path":[[0,0,0],[0,0,0.3],[0.1,0.05,0.6],[0.4,0.12,0.8]],"up":[0,1,0]}
```

Use a `patch` for a smooth surface with controlled curvature. U runs along a row and V down the control net. This rational patch fragment produces a quarter cylinder.

```json
{"kind":"patch","degree":[2,1],"steps":[16,1],"chordError":0.001,
 "control":[[[0.1,0,0],[0.1,0.1,0],[0,0.1,0]],
            [[0.1,0,0.2],[0.1,0.1,0.2],[0,0.1,0.2]]],
 "weights":[[1,0.70710678,1],[1,0.70710678,1]]}
```

Positive weights match the control grid. Use degrees 1–8, less than the number of controls along that axis. For custom `knotsU` or `knotsV` give a nondecreasing array of control count + degree + 1 entries, repeating endpoints degree + 1 times. `steps` starts the grid and `chordError` refines it using sampled deviations in meters. `flip:true` reverses the normals. On a non-rational single Bézier span, `continueU` appends spans. Each entry has a `continuity` value from 0 through 3 that must be less than the U degree. Its `control` grid supplies (U degree − continuity) new points per row. `sw analyze` reports join residuals.

An `isosurface` samples a scalar field on a box centered at zero. `cells` is 2–128 per axis. Values below `level` are inside. Leave clearance at the box edge for a closed mesh. Use position-based expressions because normal and UV inputs are zero while sampling. This shape fragment grows a rounded box by 6 mm using a signed-distance query.

```json
{"kind":"isosurface","size":[0.4,0.4,0.4],"cells":36,"level":0.006,
 "field":{"surface":{"target":{"kind":"box","size":[0.2,0.2,0.2],"radius":0.03},
                   "channel":"signedDistance"}}}
```

### Feature editing with a polygon cage

A `cage` keeps indexed polygons through the edits. Faces use zero-based indices with 3–512 corners. Every shared edge must run in opposite directions in the two faces. Open boundaries are legal. Repeated vertices in a polygon, degenerate faces and disconnected face fans at one vertex fail validation. `cornerUvs` mirrors the face array with one UV pair per corner, permitting seams. `creases` holds pairs of point indices. `weights` maps names to one scalar per point in [0,1]. `flat:true` shades polygons independently.

For staged editing, define named features and operate on them with `editMesh`. Each recipe replays against its source when an argument changes. The transient half-edge index supplies adjacency without requiring an agent to maintain mutable element handles.

**Complete example — save as `housing.ops.json`.** It turns a six-face cage into a rounded housing with a recessed front panel. The negative extrusion goes inward along the selected face normal.

<!-- sw-file housing.ops.json -->

```json
[
  {"op":"add","path":"case","shape":{
    "kind":"cage",
    "positions":[[-0.1,-0.06,-0.04],[0.1,-0.06,-0.04],[0.1,0.06,-0.04],[-0.1,0.06,-0.04],
                 [-0.1,-0.06,0.04],[0.1,-0.06,0.04],[0.1,0.06,0.04],[-0.1,0.06,0.04]],
    "faces":[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[3,7,6,2],[0,4,7,3]]},
    "material":{"color":"#42585c","metallic":0.65,"roughness":0.33}},
  {"op":"editMesh","path":"case","steps":[
    {"op":"select","name":"front","where":{"normal":[0,0,1],"angle":2},"expect":1},
    {"op":"select","domain":"edge","name":"corners","where":{"dihedral":[89,91]},"expect":12},
    {"op":"bevel","from":"corners","width":0.008,"segments":5,"as":"roll"},
    {"op":"inset","from":"front","width":0.012,"as":"frame"},
    {"op":"extrude","from":"frame.cap","distance":-0.004,"as":"well"},
    {"op":"crease","from":"frame.rim"},
    {"op":"crease","from":"well.rim"},
    {"op":"check","from":"well","expect":4,"closed":true,"minLength":0.00005}
  ]},
  {"op":"camera","name":"main","target":"case","azimuth":27,"elevation":21,"fill":0.75},
  {"op":"render","camera":"main","size":[960,540]}
]
```

```sh
sw new housing.scene.json
sw do housing.scene.json -f housing.ops.json
sw mesh housing.scene.json case --limit 0
sw mesh housing.scene.json case --select '{"before":"roll","domain":"edge","where":{"direction":[0,0,1]},"expect":4}' --preview edges.png --limit 0
sw mesh housing.scene.json case --select '{"where":{"feature":"well.cap"},"expect":1}' --preview panel.png --limit 1
```

Read the receipt after each batch and inspect the PNGs. The first preview should show four edges parallel to Z on the original box. The second should highlight one panel on the finished cage. The case has 194 polygon faces and zero boundary edges. The compiled mesh can have a different vertex count because corners split at UV seams and hard normals.

- `sw mesh` works on a direct cage in its authored coordinates, before centering, placement, animation and finishing modifiers. Read `editable`. If false, edit the object's definition or its instance parameters.
- The JSON report gives `revision`, topology, named feature counts, `matched` and a page of items with IDs, centers, normals, neighbors and domain-specific measurements. `--limit` accepts 0–128. Pass the returned `nextOffset` as `offset` in the next selector. Adjacency and membership lists cap at 32 per item. `"recipe":true` includes every step. `before` moves the inspection cursor to a named step's input.
- Use a fresh PNG path for `--preview`. It shows the entire match independent of pagination, from front, right, top and isometric directions. Orange indicates visible selections and muted dashes show hidden selected edges. Occluded faces can be invisible. Trust `matched` for counts. The CPU preview caps triangulation at 100,000 triangles and bounds raster work. Omit it or move the cursor earlier for dense cages.
- Use `expectRevision` to reject edits based on an obsolete recipe. This fingerprint includes bound fields. Placement or material edits alone leave it unchanged. Reinspect if it changes.

**Incremental example — save as `deepen.ops.json`.** Copy the current `revision` from the query into `expectRevision` before running. The value below is from the example build.

<!-- sw-file deepen.ops.json -->

```json
{"op":"editMesh","path":"case","expectRevision":"cage-437f6d2511acf386",
 "patch":{"roll":{"width":0.006},"well":{"distance":-0.008}}}
```

```sh
sw do housing.scene.json --dry-run -f deepen.ops.json
sw do housing.scene.json -f deepen.ops.json
sw query housing.scene.json case --at 0,0.06,0.044
sw sample housing.scene.json case --points 2 --seed 17
sw analyze housing.scene.json case
```

After the patch the panel center should be at world Z ≈ 0.032 m and the nearest distance about 0.012 m. A query far from a recess may find its rim. Use the center of the recess and start close to the surface for this measurement.

`patch` keys are the names defined by `select` or `as`. A supplied argument replaces the entire argument, including a nested `where`. Use `null` to remove an optional argument. Keep `op`, `as` and `name` unchanged. To insert steps, give `before` and `steps` on the scene operation. Patches apply first. With neither insertion point nor existing edit block, the operation appends a block to the cage. An existing block receives edits at its end, before any subsequent finishing operations. Use a single block per cage. In TypeScript, import `editMesh`, `MeshStep` and `MeshFilter` from `scenewright/scene`. Call `editMesh(path, steps)` or supply a third argument such as `{before, expectRevision}`.

#### Select by a property or by connectivity

A `select` step has a unique `name` of 1–64 ASCII letters, digits, underscores or hyphens. Choose `domain` as `face` (default), `edge` or `vertex`. Use `expect` for an exact count or inclusive range such as `[2,4]`. A named selection requires a match by default. Diagnostic queries allow zero unless guarded. All supplied `where` filters must match.

| Filters | Meaning |
| --- | --- |
| `normal`, `direction`, `angle` | Compare a normal or undirected edge tangent to a vector within degrees, default 5°. |
| `x`, `y`, `z` | Inclusive `[min,max]` ranges on a point, midpoint or face corner average. |
| `area`, `sides`, `length`, `dihedral`, `crease`, `valence`, `boundary` | Area, length and dihedral take ranges in m², m and degrees respectively. Sides and valence are counts. Crease and boundary are booleans. |
| `feature`, `any`, `without`, `ids` | Match a named set, take a union of named sets, exclude named sets or give explicit live IDs. The last three take arrays. |
| `touches`, `adjacent`, `rimOf` | Share a vertex with a named feature, find its immediate neighbors or select the edges bounding a face region. |
| `ring`, `loop` | Follow opposite edges across quads or through regular four-edge vertex fans, starting with a named edge set. |
| `nearest`, `grow`, `connected` | Pick the closest center to an XYZ point. Expand by a number of adjacency steps with `grow` or to the whole component with `connected:true`. |

A selection follows surviving descendants. To reevaluate a condition after a deformation, add another selection there. A generated ID such as `frame:f2` can change when the creating step's input order changes. Prefer feature names plus guards.

#### Named edit steps

Supply `from` as a selection name and `as` for new geometry. The result name usually selects new faces. Inspect `features` for derived names.

| Step | Arguments and result |
| --- | --- |
| `inset`, `extrude` | Inset each face by `width` and optional signed `depth`. Extrude a region by vector `by` or normal `distance`. The result includes `.cap` and `.rim` sets. |
| `bevel` | Use positive `width` and 1–64 `segments`. Partial bevels need closed three-edge corners. At higher valence select every incident edge. Inspect `.rails` and `.caps`. |
| `split`, `loopCut` | Give `at` strictly between 0 and 1. Split selected edges at the specified fraction, returning new vertices. A loop cut follows a quad strip from a single edge, returning transverse edges. Optional `direction` orients the starting edge. |
| `delete`, `fill`, `bridge` | Remove faces, cap one closed boundary loop or connect equal-length disjoint boundary loops `from` and `to` with optional `steps` and integer `twist`. |
| `dissolve`, `weld` | Dissolve interior edges between disjoint coplanar pairs after clearing creases. Weld selected vertices within `tolerance` meters and optionally `expect` a merge count. |
| `transform` | Change `scale`, `rotation` and translation `by` on unique selected points. The default `pivot` is their average. |
| `mask`, `crease`, `check` | Export a point weight under `name`, mark or `clear` sharp edges, or assert a feature count and whole-cage `closed`, `minArea` or `minLength`. |

#### Direct cage operations

Use the cage's `ops` array for index-based operations or to finish a named block. Each operation sees the current indices. Deleting faces compacts face indices. Keep finishing subdivision last.

- `mirror` reflects about a plane with `normal,offset,weld`. Start with an open seam. `solidify` adds `thickness`, closes rims and optionally sets `rimCrease:true`. `offset:-1` preserves the outer skin.
- Use `loopCut` with `edge,at`, `inset` with `faces,width,depth`, `deleteFaces` with `faces`, or `bridge` with ordered index loops `from,to,steps`. `crease` takes `edges`. `round` applies `width,segments` to every edge of a closed cage. `catmullClark` takes 1–9 `levels` with `linear:true` to split without smoothing.
- `select` stores a scalar `field` as weights under `name`. `selectFeatures` can seed a mask from `boundary`, `creases`, `valence`, `minAngle` or `from` and spread it along edges by `radius`. Use `selection` on `offset` with vector `by`, `mapPoints` with an absolute position `field`, `relax` with `iterations,amount` or `lattice`. A lattice uses a `grid` of 2–12 controls per axis and sparse `moves` such as `[[[1,1,1],[0,0.02,0]]]`. `preserveVolume:true` on `relax` requires a closed unmasked cage without creases.

Allow at most 128 cage operations, 256 named edit steps in the block, 32 masks, one million points and one million final triangles. The connectivity checks can miss geometric self-intersections. Inspect recesses, corners and thin walls from several angles.

### Geometry programs and repeat loops

A `geometry` shape takes one `source` shape and an ordered `modifiers` array. Use a native shape for the source. Convert external models to explicit meshes before applying these edits. Fields sample each stage's incoming local points, area-weighted normals and first incident UV at a seam. The final mesh is centered again after editing. For alignment with material fields, use shared UVs or account for recentering.

| Modifier | How to use it |
| --- | --- |
| `topology` | Promote a triangulated source for cage `ops`. `pairQuads:true` can reunite consecutive compatible triangles across a shared diagonal. A nested named block works here, though `sw mesh` targets direct cages. |
| `select`, `selectEdges` | Store point weights by `name` from a scalar `field` clamped to [0,1] or edges satisfying `boundary` or `minAngle`. Reference the mask by `selection` in later modifiers. |
| `translate`, `transform` | Translate by a fixed `by` vector or pass fields to `transform` for positive `scale`, `pivot`, `rotation` and `by`. The transform pivot defaults to the local origin. Masked transforms blend per point. |
| `subdivide`, `smooth` | Split each triangle into four per level, 1–9 `levels`. `smooth:true` uses Loop weights and removes creases. A separate `smooth` pass uses `iterations,amount` while holding open boundaries. |
| `displace` | Move by scalar `field` times `amount` along the normal or a fixed `direction`. This changes authored geometry. Use a material channel for shading-only detail. |
| `extrude` | Pull triangles with a centroid `field` of at least 0.5 by vector `by`. Omit the field for all triangles. Use `cap:true` for an outward extrusion of an entire open sheet. |
| `bevel` | Cut a planar chamfer by `width` on a closed convex mesh. `minAngle` defaults to 30 degrees. Both endpoints must qualify under any selection. Use named cage beveling for curved strips. |

Top-level `subdivide` accepts `pixelSize` for reducing submitted detail on distant static shapes. Bounds and validation still compile full geometry. Moving subjects or cameras retain full detail. Later position or connectivity edits can recompute normals, so make transfers of final shading normals late in the pipeline.

**Complete example — save as `screen.ops.json`.** A single slat moves off center. Every other copy shrinks around its bottom before rotating around the origin. This keeps all thirty bases in contact with the plinth.

<!-- sw-file screen.ops.json -->

```json
[
  {"op":"field","name":"radius","expr":0.102},
  {"op":"add","path":"base","shape":{"kind":"cylinder","radius":0.125,"height":0.012},
   "material":{"color":"#51483c","metallic":0.8,"roughness":0.3}},
  {"op":"add","path":"screen","place":{"on":"base"},
   "material":{"color":"#b5804e","metallic":0.42,"roughness":0.24},
   "shape":{"kind":"geometry",
    "source":{"kind":"box","size":[0.012,0.15,0.01],"radius":0.001},
    "modifiers":[
      {"op":"transform","by":[0,0,{"field":"radius"}]},
      {"op":"repeat","mode":"copies","count":30,"body":[
        {"op":"choose","condition":{"fract":{"mul":[0.5,{"iteration":"index"}]}},
         "then":[{"op":"transform","pivot":[0,-0.075,0],"scale":[1,0.8,1]}]},
        {"op":"transform","rotation":[0,{"mul":[360,{"iteration":"phase"}]},0]}
      ]}
    ]}},
  {"op":"camera","name":"main","target":["screen","base"],"azimuth":22,"elevation":28,"fill":0.8},
  {"op":"render","camera":"main","size":[960,540]}
]
```

```sh
sw new screen.scene.json
sw do screen.scene.json -f screen.ops.json
sw analyze screen.scene.json screen
sw do screen.scene.json '{"op":"field","name":"radius","expr":0.09}' --dry-run
```

- `repeat` takes `count` and a modifier list `body`. `mode:"iterate"` feeds each result to the next pass and keeps the last one. `copies` starts every pass from the original. `trail` accumulates each successive result. `keepSource:true` adds the original as well.
- `{"iteration":"index"}` is zero-based. Use `count` for the number of passes, `fraction` for index / (count − 1) and `phase` for index / count. A single pass has fraction zero. Phase avoids duplicating the endpoint of a circular pattern. An outer loop named `tier` exposes `{"iteration":"tier.index"}` to inner fields. Iteration values belong in field expressions inside the body. Keep names, counts and topology indices static.
- `choose` evaluates a scalar `condition` constant for the current pass. At 0.5 or above it runs `then`, otherwise the optional `otherwise` list. `branch` joins all paths from one input. For example, the modifier `{"op":"branch","paths":[[],[{"op":"translate","by":[0,0.2,0]}]]}` retains the source and a translated copy.
- The result is one mesh with one material. Touching components remain disconnected. Weights propagate through subdivision and across paths, with zero for a missing mask. Keep within 128 modifiers per list, 32 masks, 4,096 passes per loop, 2–128 paths per branch, eight nested levels and one million output triangles. For many unchanged meshes prefer instances.

### Spatial fields and attribute transfer

`surface` and `curve` are static CPU field queries for geometry, distribution and `sw evaluate`. Use ordinary expressions for animated drivers and shader channels. Supply the actual target shape or curve data in the same local coordinate system as the input. A shape target may be wrapped with `shape,position,rotation,scale`. A scene path alone cannot supply that data.

A `surface` query defaults to the nearest point from `position`. Provide vector `at` to move the origin, or `ray` to seek the first hit along that vector. `bidirectional:true` tries both directions. `maxDistance` limits hits. Select `channel` from `distance`, `position`, `normal`, `faceNormal`, `uv`, `barycentric`, `hit` or `{"weight":"ridge"}`. The `hit` channel is 1 or 0 and distinguishes missing data from a genuine zero. `signedDistance` needs a closed manifold and an unrestricted nearest query. Negative means inside.

The `project` modifier uses these same target and ray controls. This shape fragment lifts a grid onto a dome, 5 mm above the surface.

```json
{"kind":"geometry","source":{"kind":"plane","size":[0.9,0.9]},
 "modifiers":[
  {"op":"subdivide","levels":4},
  {"op":"project","target":{"kind":"sphere","radius":0.8},
   "ray":"normal","offset":0.005,"normals":true,"requireHit":true}
 ]}
```

`amount` blends positions. Use zero for transfer alone. `uv:true` and `normals:true` copy attributes, and `weights:{"newMask":"ridge"}` transfers a target mask. `requireHit:true` turns any missed active point into an error. A point receives one hit. Split seam points before transferring distinct UVs. Inspect steep bends for inverted triangles.

### Scatter and instances

Attach `instances` to the object alongside `shape`. Explicit rows like `[{"pos":[0,0,0],"yaw":30,"scale":1.2,"tint":[1,0.8,0.6]}]` reuse one mesh. Tint is linear RGB. For a scatter, `count` is the number of candidates. `density` gives acceptance probability and `spacing` rejects near neighbors in 3D. Keep a fixed `seed` while adjusting the distribution. Surface samples are area-weighted and `offset` follows the normal. This batch fragment concentrates spheres near a path.

```json
[
 {"op":"field","name":"ridge","expr":{"curve":{
 "target":[[-1,0,0.2],[0,0,-0.1],[1,0,0.2]],"channel":"distance"}}},
 {"op":"add","path":"pebbles","shape":{"kind":"sphere","radius":0.006},
 "instances":{"surface":{"kind":"plane","size":[1.8,0.8]},"count":1500,
  "seed":17,"spacing":0.02,"scale":[0.7,1.3],"yaw":[0,360],
  "density":{"sub":[1,{"smoothstep":[0.03,0.13,{"field":"ridge"}]}]},
  "tint":{"mix":[[0.2,0.3,0.5],[0.8,0.85,1],{"noise":{"mul":["position",75]}}]}}}
]
```

A `curve` query can return `position`, `tangent`, `distance`, `along` in meters or normalized `fraction`. Use `at` for the nearest point, or supply a scalar `fraction` to sample by relative arc length. For a row along a spline, use this `instances` fragment.

```json
{"curve":{"points":[[-0.5,0,0],[0,0,0.25],[0.5,0,0]],"interpolation":"cubic"},
 "count":24,"trim":[0.1,0.9],"jitter":0.08,"seed":3}
```

Cubic paths have `steps` per span. Use `closed:true` without a repeated endpoint for a loop. Open curves include the ends by default. `jitter` varies spacing and `trim` selects arc fractions. Local +Z follows the horizontal tangent unless `align:false`. `offset` goes sideways. Curve fields receive `uv` as [fraction, distance along path, 0]. `scaleField` multiplies scale and `warp` computes an absolute point before offset and spacing.

Keep 1–200,000 surviving instances on one static upright native shape with equal X and Z object scales. Use explicit copies for individual animation or collision. Settle other objects before adding visible instance sets. Use `"physics":{"body":"none"}` on decorative sets in dynamic scenes. `sw analyze` reports the surviving count. Static GLB export shares geometry between rows, though distinct tints can multiply material records.

### Geometry inspection by coordinate system

| Question | Tool and interpretation |
| --- | --- |
| Which features survive at this step? | `sw mesh` uses authored cage coordinates. Inspect counts, names and adjacency before changing indices. |
| Where could I attach a part? | `sw sample` gives seeded area samples on centered local geometry. `sw query` checks a world point against a named subtree at rest, including instances. It returns the nearest triangle and its instance, interpolated and geometric normals, UV, distance and other measurements. |
| How thick is this wall? | `sw query` estimates thickness toward the next hit along the negative interpolated normal. Inspect `closed` and `inside` first. Thickness or inside can be null on unsuitable geometry. |
| How costly is this mesh? | `sw analyze` gives compiled mesh bytes and per-mesh counts. Analytic primitives and GPU buffers can add cost beyond that figure. |
| Why does the rendered edge differ? | Analytic primitives are tessellated for CPU queries. Render-time displacement can change the silhouette beyond the measured base. Compare the geometry with a camera view, a normals pass and a traced crop. |

## Materials and textures

Start with the part at the correct physical scale under a readable light. Put highlights where they describe curvature. Once the silhouette and contact look right, add variation at three scales. Shape the major breaks as geometry, give middle-scale detail a material or height field, then add fine roughness and normal variation that survives the camera footprint. Check a close-up and the actual shot. Too much noise at one scale makes unrelated materials look alike.

### Material structure

Assign `"material":"glaze"` for a reusable definition or use an inline object. Edit a shared material with `{"op":"material","name":"glaze","roughness":0.35}`. An object's top-level `color` overrides the material color. Inspect the binding with `sw analyze` if changing a material has no effect.

| Control | Interpretation |
|---|---|
| `base` | Optional starting model. Built-ins include `plastic`, `matte`, `metal`, `chrome`, `rubber`, `glossy` and `glass`. Explicit values and procedural fields give finer control. |
| `color`, `metallic`, `roughness` | sRGB base tint, metallic fraction and highlight width. Separate color variation from roughness variation. A polished dark surface needs something bright to reflect. |
| `emissive`, `sampleEmission` | Linear RGB radiance and inclusion in the direct-light sampler. Enable sampling explicitly for a custom WGSL emitter. |
| `transmission`, `ior` | Refraction through a wound, closed body with a real index of refraction. Use a white base to avoid tinting twice. |
| `translucency` | Backlighting through a thin two-sided surface such as a leaf, sheet of paper or fabric shade. |
| `scatter` | Simple random-walk distance in meters within a closed body. For measured media use the coefficient model below. |
| `coat` | One secondary dielectric highlight over an opaque substrate. Set `weight`, `roughness` and `ior`. |
| `channels` | Typed field expressions that set properties locally. They run after texture evaluation. |
| `shader` | A WGSL surface function. Choose this or `channels` on a given material. With maps, call `material_surface(pt,base)` inside the function to include them. |

Scalar field channels include `metallic`, `roughness`, `transmission`, `ior`, `opacity`, `coat`, `coatIor`, `coatRoughness`, `anisotropy`, `abbe`, `filmNm`, `filmIor` and `scatterAnisotropy`. Vector channels include `color`, `emissive`, `normal`, `tangent`, `conductorEta`, `conductorK`, `absorption` and `scattering`. `height` is a special local scalar channel in meters.

For brushed metal, choose a tangent and anisotropy from −0.99 to 0.99. Reversing the sign swaps the two roughness axes. The tangent is a world direction projected into the surface, with mesh U as the default. Positive `conductorEta` with `conductorK` uses the complex index on the metallic part of the surface. For thin films on a coat, supply `channels.filmNm` in nanometers and optionally `filmIor`. Use a smooth thickness field. A visible interference pattern often needs more samples.

**Material mix fragment** — Apply with two existing named, opaque source materials and a scalar field. Weight zero selects A and one selects B.

```json
{"op":"material","name":"worn","mix":{
  "a":"paint","b":"bare","weight":{"field":"wear"},"mode":"lobes"}}
```

`parameters` is the default mode. It interpolates property values. In `lobes` mode the path tracer samples an entire input per event, so a rough and a glossy highlight can stay distinct. Expect more variance. Raster and diagnostic views blend parameters. A mix can use compatible opaque materials with constants, fields, coats and nested mixes. Keep image maps, WGSL strings, transmitting or scattering materials and animated input parameters outside the mix. Avoid cycles.

### Choose a relief method

| Goal | Property | Consequence |
|---|---|---|
| Add fine shading to a field | `channels.height` with optional `heightStep` | Central differences change the shading normal. The default half-spacing is 0.0001 m. Use local position and a short scalar expression, up to 128 instructions. Choose either this channel or `channels.normal`. |
| Add relief from an image | `textures.height` and `imageBump` | The amplitude is in meters. For a height map the default bump is 0.001 m unless the map already drives physical displacement. Set `imageBump:0` to disable. |
| Change the outline, contact shadows or reflections | `displacement` on a material | Adaptive tessellation creates real triangles for raster and path tracing. Bounds, collision and geometric verification still use the base shape. |
| Change the physical model or bake its shape for further editing | A geometry modifier, cage operation or authored mesh | Geometry is available to downstream modeling operations. Reinspect the resulting bounds, surface and placement. |

Physical displacement moves the surface by `scale × (value − midlevel)` meters. Use a local scalar `field` or omit it to read `textures.height` from the original image. The default midlevel is 0.5. A zero-to-one height map centered on 0.5 displaces in both directions. A sine spans −1 to 1, so a midlevel of −1 lifts every crest above the base.

- `pixelSize` is the target projected edge length in pixels, default 4. Smaller values add triangles. Use `levels` to cap refinement passes, default 6, maximum 12. Set `maxTriangles` per surface, default 524,288 with an upper limit of 1,000,000.
- Shared edges split together. Coincident seam vertices share averaged displacement. Check for folds, disconnected surfaces and visible steps at UV boundaries. A displaced plane has open edges. Model a rim or use a closed base where thickness is visible.
- Moving views, moving objects and instancing use a stable refinement level. Omitted levels can be capped to fit the budget. Explicitly excessive requests fail. Split unwieldy source meshes or reduce levels. Keep deformation, skinning and cloth off the same surface.
- Physical image height reads up to 67,108,864 pixels per surface before any shading-map reduction. A geometry-only height source does not need to occupy GPU texture pages. Combining it with a positive `imageBump` reuses detail in shading, so check that it does not double the effect.

**File `ripple.ops.ts`** — Physical waves and separate shading grain. The crest height is 6 mm. The copper-colored top is intentionally an open sheet.

<!-- sw-file ripple.ops.ts -->

```ts
import { add, program } from "scenewright/scene"

const brushed = `
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
  var s = base;
  let p = pt.local * vec3f(360., 360., 2800.);
  let w = sw_filter_width(pt.localDx * vec3f(360.,360.,2800.),
                          pt.localDy * vec3f(360.,360.,2800.));
  let grain = filtered_fbm3(p,w,4);
  s.roughness = clamp(0.21 + 0.24 * grain, 0.15, 0.55);
  s.color *= 0.86 + 0.18 * grain;
  return s;
}`

export default program(
  {op:"field", name:"wave", expr:{sin:{mul:[215,{length:"position"}]}}},
  add("panel", {
    shape:{kind:"plane",size:[0.18,0.13]}, place:{on:"backing"},
    material:{color:"#bb7845",metallic:0.82,shader:brushed,
      displacement:{field:{field:"wave"},scale:0.003,midlevel:-1,
                    levels:8,pixelSize:4,maxTriangles:150000}}
  }),
  add("backing", {
    shape:{kind:"box",size:[0.18,0.012,0.13],radius:0.002},
    material:{color:"#46332b",roughness:0.43}
  }),
  {op:"world",ground:{color:"#978e82"},sun:{azimuth:-110,elevation:17,size:5,intensity:3}},
  {op:"camera",name:"main",target:"panel",azimuth:23,elevation:31,fill:0.75,fov:27},
  {op:"render",camera:"main",engine:"pathtrace",samples:16,size:[960,540]}
)
```

```sh
sw check ripple.ops.ts
sw new ripple.scene.json
sw do ripple.scene.json -f ripple.ops.ts
sw view ripple.scene.json --looks front,right,top,persp --clay --size 960x540 -o out/ripple-looks.png
sw check ripple.scene.json --pathtrace
sw view ripple.scene.json --pathtrace --size 960x540 --samples 16 -o out/ripple.png
```

### Surface hooks and pixel footprints

Use a TypeScript template string to write multiline WGSL. In a `surface(pt: SurfacePoint, base: Surface) -> Surface` function, start with `var s = base;`, change the desired properties, and return `s`. A material hook runs at each hit. Keep it bounded, use finite math and normalize modified normals.

- `pt.local` sticks to the object, `pt.world` stays aligned between objects, `pt.uv` follows the mesh. `pt.normal` and `pt.view` give shading orientation. Object-space gradients can be transformed with `object_turn` before using `bump`. Check normal orientation with `--pass normals`.
- `pt.localDx/Dy`, `pt.worldDx/Dy` and `pt.uvDx/Dy` stand for pairs of fields, e.g. `pt.localDx` and `pt.localDy`. `pt.footprint` estimates the major width in world meters. Scale the derivatives by the same frequencies as the coordinates. Use `sw_filter_width` and `filtered_noise2`, `filtered_noise3`, `filtered_fbm2` or `filtered_fbm3`. `filtered_roughness(r,variance)` adds unresolved slope variance.
- For maps call `material_image(pt)` to read the base image, `material_surface(pt,base)` to apply all channels, or `material_image_grad(pt,local,local_normal,uv)` for a shifted lookup retaining the footprint. `material_image_at(local,local_normal,uv)` lacks derivatives and reads full detail. Avoid it for distant patterns.
- Procedural fields can filter noise, fractal noise and locally linear sine/cosine phases. Sharp cutoffs after filtering can restore aliasing. Inspect a motion strip for swimming, crawling edges and shimmer.

### Images, PBR registration and UDIMs

A single `image` on a material multiplies its tint. Use a white tint for the image's own colors. Use a `textures` set instead when combining several matched maps. Move a legacy image to `textures.baseColor` before adding more channels. Paths point to local image files beside the document or in its asset subfolders.

**Asset-dependent fragment.** Supply these maps first. Each `<UDIM>` expands in a filename. For one repeating texture remove the token and use the actual single filenames.

```json
{"op":"material","name":"stone","imageMap":"uv","imageSize":[1,1],
 "textures":{
   "baseColor":"maps/color.<UDIM>.png",
   "normal":"maps/normal.<UDIM>.png","normalY":"up","normalScale":0.8,
   "orm":"maps/packed.<UDIM>.png","occlusionStrength":0.45,
   "height":{"file":"maps/packed.<UDIM>.png","channel":"a"},
   "maxSize":4096,"priority":1
 },
 "displacement":{"scale":0.003,"midlevel":0.5,"levels":6,"pixelSize":4}}
```

| Map | Data contract |
|---|---|
| `baseColor` and `emissive` | sRGB color images. Color filtering uses premultiplied linear texels. A mapped emissive material can also illuminate the scene. |
| `roughness`, `metallic`, `occlusion`, `height` | Raw scalar. A filename reads red. `{"file":"m.png","channel":"g"}` selects a named channel from `r g b a`. |
| `orm` | Occlusion, roughness and metallic in RGB. Choose packed ORM or the individual slots. A height channel can share alpha. |
| `normal` | Raw tangent-space RGB, mapping 0…1 to −1…1. Use `normalY:"down"` for a flipped green channel. `normalScale:0` disables it. Check mirrored UVs and seams. |

Use lossless PNG for scalar data and normals. The decoder also supports JPEG and WebP. Linear data bypasses premultiplication and sRGB conversion. A file used as both color and data needs two filtered versions. Registered channel swizzles can share a read. Preserve 16-bit detail where a low-amplitude height field would otherwise show banding.

`imageMap:"box"` projects from three axes and blends by surface orientation. `imageSize` is a single period or [width,height] in meters. Match the physical aspect ratio. For `"uv"` the units are UV fractions. Use UV for labels and measured atlases. UDIM requires UV mode. A unit cell starting at integer (u,v) uses `1001 + u + 10v`, with u from 0 through 9, v upward and tile numbers 1001–1999. A sparse set can mix image dimensions. Filtering clamps at tile borders. Leave padding. A missing shading tile produces a magenta sample. Missing data needed to displace geometry raises an error.

### Texture memory planning

```sh
sw textures study.scene.json
sw textures study.scene.json --budget-mib 256
sw textures study.scene.json --limit 8192
```

The first project uses fields and therefore needs no image sheets. On a mapped project, read `sheets[].maps[]` for the file, source width and height, resident size, page count, mip count and tile number. Compare `bytes` with the target memory. The flags model a different budget or physical dimension limit without modifying the document.

1. Native dimensions are retained by default. The shared physical sheet holds its directory, individually addressable pages with a one-texel border and smaller mip levels. Both renderers filter along the footprint using up to eight trilinear taps. Selected levels remain resident throughout the shot. Plan for memory at load time.
2. Set `{"op":"render","textureBudgetMiB":512}` for a fixed sheet budget. The default is 1024 MiB, range 1–2048. Keep critical maps pinned by omitting `priority`. A pinned set that exceeds the budget raises an error.
3. Set `textures.maxSize` to choose the first mip small enough to fit a known long-edge ceiling. Add `textures.priority` from 0.0625 to 16 for automatic reductions. Priority 2 targets twice the linear resolution of priority 1 under pressure. Each map still steps by whole mips.
4. The sheet accepts up to 32,768 source records, with practical capacity determined by bytes and device limits. The per-image limit is 134,217,728 pixels and 65,535 per edge. A native sheet uses at most 16,384 texels per edge, subject to the device. Web export plans for 8192. Budget extra host memory for decoding, staging, geometry and render targets. A reduced resident resolution can still require over 1 GiB of temporary memory when decoding a large source.

For a high-resolution failure, inspect the largest resident map, separate color from data uses, remove duplicate sources and unnecessary bumps, cap noncritical sets, then compare the shot at delivery size. Re-run `sw textures` and the actual render after changing the budget.

### Generate and verify two tiles using only SW

**File `tile.ts`** — Two frames of a small image kernel become two independent color sources. `sw frame` writes display PNGs suitable for this color demo. When authoring raw numeric maps, verify the stored channel values separately to avoid a display transfer curve in your data.

<!-- sw-file tile.ts -->

```ts
import { image, video, wgsl } from "scenewright/std"

export default video({size:[512,512],fps:2,duration:1}, () =>
  image(wgsl`
    fn image(uv:vec2f, t:f32) -> vec4f {
      let base = select(vec3f(0.02,0.18,0.17),vec3f(0.29,0.07,0.03),t>0.25);
      let rings = abs(fract(12.0*length(uv-0.5))-0.5);
      return vec4f(mix(base,vec3f(0.73,0.54,0.27),1.0-smoothstep(0.03,0.08,rings)),1.0);
    }`)
)
```

**File `print.ops.json`** — One flat quad spans two UV cells, including a seam through both triangles.

<!-- sw-file print.ops.json -->

```json
[
  {"op":"add","path":"print","position":[0,0.1,0],
   "shape":{"kind":"mesh","positions":[[-0.2,-0.1,0],[0.2,-0.1,0],[0.2,0.1,0],[-0.2,0.1,0]],
    "triangles":[[0,1,2],[0,2,3]],"uvs":[[0,0],[2,0],[2,1],[0,1]]},
   "material":{"imageMap":"uv","textures":{"baseColor":"tile.<UDIM>.png","priority":1}}},
  {"op":"camera","name":"main","target":"print","azimuth":12,"elevation":5,"fill":0.76},
  {"op":"render","size":[960,540],"camera":"main","textureBudgetMiB":32}
]
```

```sh
sw check tile.ts
sw frame tile.ts --frame 0 -o tile.1001.png
sw frame tile.ts --frame 1 -o tile.1002.png
sw new print.scene.json
sw do print.scene.json -f print.ops.json
sw textures print.scene.json
sw textures print.scene.json --budget-mib 4
sw view print.scene.json --looks front,right,top,persp --clay --size 960x540 -o out/print-looks.png
sw check print.scene.json
sw view print.scene.json -o out/print.png
```

Expect teal on the left, rust on the right, gold rings on both. The two 512² maps fit at source size under the authored 32 MiB budget. In the 4 MiB preview both drop to 256². Only the plan changes. To commit that budget to the scene, run `sw do print.scene.json '{"op":"render","textureBudgetMiB":4}'` and compare the same close-up. Include both PNGs if you move the scene.

## Light transport

### Build the lighting from the shot

1. Establish an environment that gives the subject something to reflect. Start with a soft directional gradient or a measured panorama. Place a bright patch where the shape needs a contour. Dark regions let polished edges separate.
2. Add the key light. `world.sun` specifies where light comes **from**. Azimuth 0 faces +Z and 90 faces +X. Elevation is degrees above the horizon. `size` is an angular diameter in degrees for traced soft shadows. Try about 0.5 for crisp sun or 3–6 for softer shadows. Use a lower elevation for grazing textures. A low sun produces long shadows, so extend the receiver beyond the framing.
3. Set `ambient.sky`, `ambient.ground` and `ambient.intensity` for broad fill, or set `environment`. Turn down fill if all surfaces read equally bright. `world.lighting` provides starting points `studio`, `soft`, `sunset` and `night`. All can be replaced by authored illumination.
4. `ground:true` catches shadows, `false` omits the implicit floor, and an object such as `{"color":"#958777","roughness":0.57}` supplies a visible floor. Use explicit geometry when the floor needs a procedural surface, joints, elevation changes, a visible edge or local modeling. Avoid coincident surfaces. `background` sets a flat background when no environment backdrop is drawn.
5. Tune broad light and exposure using unclipped highlights before applying lens effects. For thin emitters, small light pools and glass, compare at least one reference-traced crop with the actual background and receiver.

### Environment sources and emitters

Give `world.environment` exactly one source. When patching from one kind to another clear the old source with `null` in the same operation.

| Source | Meaning |
|---|---|
| `image` | Equirectangular panorama. Radiance RGBE `.hdr` retains radiance above 1. PNG, JPEG and WebP decode from sRGB. The environment loader does not read EXR. |
| `field` | Return a linear RGB vector. `position` is the unit direction. Vary it by height, dot products with light directions or time. |
| `shader` | Supply WGSL such as `fn radiance(d:vec3f,t:f32)->vec3f { return vec3f(max(d.y,0.0)); }`. |

The center looks toward +Z, the top toward +Y. Positive `rotation` turns toward +X. Environment intensity and ambient intensity multiply. An explicit sun adds energy. Check for double sunlight if the source already has a bright sun. `backdrop:false` keeps the lighting but hides the map from the camera. It defaults to true on a standalone scene, false on a transparent film layer. Directional fields and shaders sample into a 2:1 map each frame, default width 1024. Choose a multiple of 64 from 64 to 8192. Small bright sources can disappear below a texel or contribute high variance.

A material with positive `emissive` or a vector `channels.emissive` can light a traced scene. Shape an area source as actual geometry and orient it to the subject. Use `sampleEmission:true` for a shader-only lamp and `false` for weak decorative emitters that should remain visible without joining the direct sampler. Many separate emissive instances increase the sampling cost.

### Glass and transmitted sunlight

Build closed shells, keep thickness positive and check winding. Do not intersect two glass walls or leave duplicate surfaces. For a hollow vessel use a lathe profile that goes up the outside, across the rim and down the inside. Given a valid container named `cup/body`, this operation fragment constructs the matching water mesh.

```json
{"op":"fill","path":"cup/water","container":"cup/body","level":0.7}
```

`level` ranges from 0 to 1. `gap` and `meniscus` are in meters. The default liquid is clear water. Give the camera something to see through the glass, including edges behind it, a patterned base and a light reflected in the rim. The tracer supports up to eight nested closed media with an exterior camera. Simple glass shots often need 16 or more bounces.

**Independent experiment `02-optics.ops.json`** — Apply after the first batch on a separate document. This keeps the quickstart scene unchanged for the fitting and film examples. The numerical spectra in this chapter illustrate input formats. Substitute measured curves for actual material or instrument work.

<!-- sw-file 02-optics.ops.json -->

```json
[
  {"op":"material","name":"tint","base":"glass","color":"#ffffff","roughness":0.018,
   "ior":1.49,"channels":{"absorption":{"spectrum":[[390,8],[480,3],[550,2],[680,19]]}}},
  {"op":"set","path":"orb","material":"tint"},
  {"op":"world","environment":{"width":512,"backdrop":false,"intensity":1.4,
    "field":{"mix":[[0.12,0.115,0.11],[1.20,1.28,1.36],
                     {"smoothstep":[-0.2,0.7,{"y":"position"}]}]}},
   "sun":{"azimuth":-42,"elevation":45,"size":3,"intensity":2.2}},
  {"op":"camera","name":"close","position":[0.17,0.17,0.52],"lookAt":"orb",
   "sensorMm":[36,24],"focalLengthMm":60,"aperture":8,"apertureBlades":9,"focus":"orb"},
  {"op":"render","engine":"pathtrace","camera":"close","samples":32,"bounces":16,
   "caustics":{"radius":0.0015,"photons":65536},"denoiseStrength":1}
]
```

```sh
sw new glass.scene.json
sw do glass.scene.json -f 01-study.ops.json
sw do glass.scene.json -f 02-optics.ops.json
sw view glass.scene.json --looks front,right,top,persp --clay --size 960x540 -o out/glass-looks.png
sw check glass.scene.json --pathtrace
sw view glass.scene.json --at 1 --pathtrace --size 960x540 --samples 16 -o out/glass.png
```

Look for a refracted horizon, increasing tint along long paths and a concentrated patch of light on the plinth. Ordinary shadow connections account for interface loss and absorption along a straight segment. `render.caustics` adds a separate estimator for **refracted sunlight on diffuse receivers**. Reflective caustics, glossy reception and light focusing from a finite lamp or panorama remain outside this estimator.

- `radius` sets the receiver grid pitch in meters. Start around two or three projected pixels on the receiving surface. Increase it for a smoother but wider pool.
- `photons` sets the total beam count per frame, 1,024–2,097,152, default 262,144. Halving pitch can take about four times the photons for similar noise. Changing camera samples leaves this budget unchanged. Increase the correct budget when diagnosing speckles.
- The grid is fixed over the shutter interval. Very thin or curved receivers, large scenes with many separated focusing objects, or grazing angles can show lost energy or seams. Disable with `{"op":"render","caustics":null}` for a comparison.

### Tabulated spectra and sensor curves

Use `{"spectrum":[[wavelengthNm,value],…]}` as the value of a supported material channel. Supply 2–512 increasing pairs from 250–2500 nm. Values are linear. Avoid duplicate wavelengths after conversion to 32-bit float. The example curves are synthetic.

| Quantity | Input |
|---|---|
| Surface tint and emission | `channels.color` in 0–1, `channels.emissive` as radiance |
| Absorption and interior scattering | `channels.absorption` and `channels.scattering` in inverse meters |
| Dielectric indices | `channels.ior`, `coatIor` and `filmIor`. Use a measured index table or a positive `abbe` with the d-line index for a Cauchy approximation. |
| Conductors | `channels.conductorEta` and `channels.conductorK` for the real and imaginary components |
| Illumination | `world.sun.spectrum` is an array of pairs relative to the sun's color and intensity. |
| Camera | `render.sensorResponse` has three sensitivity arrays. Each channel is normalized to unit integral. |

**Optional batch fragment** for any traced setup

```json
[
  {"op":"world","sun":{"spectrum":[[360,0.55],[510,1.0],[650,0.89],[750,0.76]]}},
  {"op":"render","sensorResponse":{
    "red":[[480,0],[540,0.13],[620,1],[725,0]],
    "green":[[420,0],[510,0.75],[540,1],[640,0]],
    "blue":[[370,0],[460,1],[520,0]]}}
]
```

Material and sun curves interpolate linearly and hold endpoints. Include zero endpoints for narrow spectral sources. Sensors have zero response outside their interval. Clear the camera curves with `"sensorResponse":null`. A custom surface can read `sw_wavelengths()` for a three-component packet and `sw_wavelength()` for a scalar wavelength. Ray directions can change across dispersive paths. Raster previews use representative wavelengths. RGB maps, fog, environment, indirect cache and photon cache retain RGB approximations. Treat the result as a rendering model. It does not calibrate a physical camera, polarization or fluorescence.

### Interior scattering and atmosphere

For an absorption-only glass interior, transmittance through thickness d follows `exp(−σa × d)`. Estimate σa as `−ln(T)/d` after removing interface loss. A scattering interior also redistributes directions. This material fragment specifies the scattering and absorption coefficients in inverse meters.

```json
{"op":"material","name":"translucentSolid","color":"#eab984","ior":1.42,
 "channels":{"scattering":[330,460,690],"absorption":[7.5,37,128],
             "scatterAnisotropy":0.48}}
```

Use a single closed dielectric with a consistent outward surface. Omit scalar `scatter`, coat, metallic, transmission and translucency in this mode. Anisotropy near zero scatters uniformly, positive values favor forward travel. The tracer samples the coefficients at entry, then holds them constant. Unscattered paths preserve refracted direction. After collisions the exit location comes from the walk and the angular exit is diffuse. A 128-interaction cap can darken very dense solids. Test thickness, edge glow and shadows independently.

For atmospheric scattering choose one bounded `world.volume` or `world.fog`. Clear the previous one when switching. A volume fragment follows.

```json
{"op":"world","volume":{"center":[0,1,0],"radius":8,
 "scattering":0.03,"absorption":0.01,"anisotropy":0.25,
 "field":{"noise":{"mul":["position",2]}}}}
```

The two scalar coefficients are nonnegative, sum to extinction and must have a positive sum. The volume occupies a sphere, and the optional density field multiplies both by a value in 0–1. Alternatively supply `shader` with `fn fog_density(p:vec3f,t:f32)->f32`. The phase parameter must lie strictly between −1 and 1. Keep density features wider than the sampling scale. Shadow segments and free flights use bounded sampling, so very narrow spikes may be missed. Legacy `fog` also supports `density` and `color`. Inspect haze with direct light, a backlit silhouette and a dark background. A strong indirect clamp can remove real energy.


## Direct a native shot

Use `sw direct` before animating a native camera by hand when the subject moves, crowding threatens its silhouette, or a light setup is hard to judge. Name the object or group that must remain legible. On a still, start with a single command. For an animation, put timed goals into a brief. Keep the original until you have checked the proposal.

```sh
sw examples show rig.ops.json > rig.ops.json
sw examples show direct.json > direct.json
sw new shot.scene.json
sw do shot.scene.json -f rig.ops.json
sw direct shot.scene.json --subject arm --lighting studio -o candidate.json
sw direct shot.scene.json -f direct.json --details -o track.json > report.json
sw do shot.scene.json -f track.json --dry-run
sw do shot.scene.json -f track.json
sw view shot.scene.json -t 1 -o check.png
```

Use one proposal at a time. The command writes a JSON report to stdout and, with `-o`, saves a new array of ordinary operations. It refuses to overwrite a file. Without `-o` the report includes the operations. Use `--details` for per-time checks, sightline blockers and full operations. `--strict` exits with failure after reporting missed goals. Applying the proposal creates a new camera and selects it for the whole scene, replacing any shot list while preserving previous cameras. Save or copy the original if you need the cuts. For TypeScript, put the shared operations in an exported script, materialize them with `sw do shot.scene.json -f build.ops.ts`, then use `studio().use(ops).edits('./track.json')` in the film.

```json
{
  "subject": "arm",
  "fill": 0.72,
  "visibility": 0.9,
  "anchor": [0.4, 0.5],
  "azimuth": -25,
  "elevation": 20,
  "sweep": 65,
  "fov": 35,
  "samples": 9,
  "grid": [64, 36],
  "beats": [
    {"at": 1, "fill": 0.8, "azimuth": 0},
    {"at": 2, "azimuth": 25}
  ],
  "lighting": "studio",
  "lightFrames": 2,
  "lightSamples": 4
}
```

- `subject` names a native object or subtree. Beats inherit earlier values. Use increasing absolute seconds inside the duration. The subject changes on the beat. For a continuous move, use a common parent as the subject and change the angle or framing. A cut list remains the better fit for abrupt changes of viewpoint.
- `fill` is the preferred projected framing limit around the subject center, from 0.1 to 0.98. `anchor` sets the center on screen from top left, default [0.5, 0.5]. Fitting keeps a margin and may reduce fill near an edge. `azimuth` and `elevation` are preferred angles in degrees. `sweep` allows 0 to 180 degrees of search to either side. Zero locks azimuth. `fov` is vertical in degrees. `camera` optionally names the new camera.
- `samples` sets the search density, 2 to 128 for animation. The planner adds beats, measures the proposed camera between search times, and balances visibility against camera speed and changes of speed. It tracks a centered single subject using native motion. `grid` sets the ray grid. Increase it for small details. Visibility estimates use opaque pinhole geometry, ignoring glass, lens effects and the implicit ground.
- `lighting` defaults to `keep` for a CPU-only search. Choose `studio`, `soft` or `dramatic` to compare the existing light against camera-relative keys, ambient fill and a metered exposure adjustment in rendered previews. The scene's renderer is used. `lightFrames` sets 1 to 8 sampled times, default 2 for animation. `lightSamples` sets 1 to 256 samples for path tracing, default 4. The original lighting stays if it scores best.
- Check `passed`, `before`, `after` and `suggestions`. The pass checks subject projection, conservative frame containment, anchor error within 0.07 and `visibility` (default 0.85). The lighting loss measures subject tone, tonal span, silhouette contrast and clipping. Lower is better. A pass covers sampled geometry only. Inspect actual frames for opaque foreground objects, shadow placement, readability and whether the motion serves the story.

## Cameras and shots

Start with physical scale, a desired point of attention and a frame boundary. Decide where the viewer stands before choosing a focal length. Moving the camera changes perspective. Changing focal length at a fixed position changes the field of view. Use a low viewpoint and a distant stand for compressed trackside perspective, or a close wide view for a stronger near-to-far size difference.

### Two rig styles

| Rig | Construction | Behavior |
|---|---|---|
| Orbit | `{"op":"camera","name":"orbit","target":"orb","azimuth":25,"elevation":12,"distance":0.48,"fov":32}` | The camera travels with the target. Use `fill` for initial auto-framing of named bounds or set `distance` explicitly. A coordinate target needs a distance. |
| Fixed stand with optional dolly | `{"op":"camera","name":"stand","position":[0,0.18,0.55],"lookAt":"orb","fov":32}` | The camera pans from a stand. A `travel` vector or vector track adds world-space translation to `position`. |

A target can be an object or group path, a list of paths, a point or a keyed point. For named paths the center of the drawn descendants' bounds moves with them. `targetOffset` shifts the aim in world meters. Positive `damping` applies tracking lag in seconds. Test reversals and rapid crossings. Ordinary scene tracks accept `"inOutCubic"` or `"inOutSine"`. The `"smooth"` easing used in some character clips does not work on a camera track.

- `fill` fits initial framing. `frameFill` from 0.01 to 1 widens the vertical angle over time to keep specified subject bounds within a fraction of the frame. The authored angle is the lower bound. Optional `zoomRate` limits degrees per second. The rig can anticipate a fast approach. Check `depth` separately. Zoom cannot recover a subject behind the eye.
- `fov` is vertical in degrees. Choose it or `focalLengthMm`, which can animate. `sensorMm:[36,24]` is the physical lens default. The output crops the sensor symmetrically to its aspect. For 16:9 the active height is 20.25 mm. Vertical angle in radians is `2 × atan(activeHeight / (2 × focalLength))`. Traditional FOV cameras assume a 24 mm active height unless a sensor is supplied.
- `aperture` is the f-number. The pupil is circular unless `apertureBlades` is 3–64. `focus` takes a path, a distance in meters or a keyed distance. It defaults to the target. A larger f-number puts more depth in focus. For an artistic approximation use `blur` as a fraction of frame height. Judge optical blur in the tracer.
- `render.exposure` multiplies brightness. Setting `iso` on the camera opts into photographic relative exposure and requires `aperture` and `shutterSeconds`. Gain is `exposure × (iso/100) × shutterSeconds × 1024 / aperture²`. ISO 100, f/4 and 1/64 s give unit gain. Lighting units are relative.
- `render.shutter` is a fraction of a frame. 0.5 at 24 fps exposes 1/48 s. Camera `shutterSeconds` overrides it. Exposure starts at the frame time and runs forward. Use `motionSubsteps` from 1–32 to resolve curved motion, fast nested rotations and rapid camera motion. Keep the rotation comfortably below 180° per sampling interval. Increasing this count does not increase physics or pose-cache sampling frequency.
- `rollingReadoutSeconds` adds top-to-bottom exposure delay on the native tracer. `readoutBands` controls scan groups, default 32. Start with a global shutter. Introduce readout only when it matches the intended camera. Coarse bands can cause visible steps. Direct TypeScript stages specify `rollingReadout` in frame intervals. Raster and web playback omit the scan.
- `render.lens` supports `balance:[r,g,b]`, `distortion`, `dispersion`, `bloom`, `vignette` and `grain`. Start with a clean picture, then add subtle post-processing. Positive distortion samples farther from the center. Lens processing follows tone mapping. Pinhole measurements exclude it.

### Switch cameras without a film

**File `02-cuts.ops.json`** — Start from a fresh copy of the quickstart operations. The camera changes at frame 24. The second camera has already traveled halfway along its move at that instant.

<!-- sw-file 02-cuts.ops.json -->

```json
[
  {"op":"camera","name":"rail","position":[-0.16,0.15,0.53],
   "travel":{"keys":[[0,[0,0,0]],[2,[0.16,0,0],"inOutSine"]]},
   "lookAt":"orb","sensorMm":[36,24],"focalLengthMm":57,
   "focus":"orb","aperture":8,"apertureBlades":7},
  {"op":"render","fps":24,"duration":2,"shutter":0.5,"motionSubsteps":4,
   "shots":[{"at":0,"camera":"main"},{"at":1,"camera":"rail"}]}
]
```

```sh
sw new cuts.scene.json
sw do cuts.scene.json -f 01-study.ops.json
sw do cuts.scene.json -f 02-cuts.ops.json
sw check cuts.scene.json --pathtrace --size 960x540
sw sheet cuts.scene.json --times 0.5,0.958333,1,1.5 --realtime --cols 2 --tile 360 -o out/cuts.png
sw review cuts.scene.json --realtime --frames 5 --around 0.15 -o out/review
sw render cuts.scene.json --realtime --shot 2 -o out/second.mp4
```

`render.shots` starts at zero. Give each subsequent shot an increasing time on a frame boundary inside the scene. Rigs share the scene clock. Use consistent shutter and readout settings across shots and keep their sum at most a frame. A cut resets temporal lighting history. Setting `render.camera` clears the shot list and setting `render.shots` clears the single camera. A CLI `--camera` override bypasses the sequence. `--shot` numbers start at 1.

For discontinuities inside one camera's own signals, declare frame-aligned `cuts:[1,3]` on that camera in a sufficiently long scene. The keys must still supply the changed view. Hold the previous pose through the last exposure before the cut. Pick one cut mechanism for a sequence. Keep cuts and large physical jumps separate so motion warnings remain meaningful.

## Animation and simulation

### Mechanisms, timed handoffs and collision checks

For machines, clocks or interacting objects, run `sw examples show mechanism.ops.ts > mechanism.ops.ts`. Import from `scenewright/mechanism`. Use `program(..., course.ops, latch.ops)` or `s.use(course.ops, latch.ops)`. Units are metres, seconds, kilograms and degrees, with +Y up.

```ts
import {mechanism, screw, drive, rolling, flight, gate, auditMotion} from "scenewright/mechanism";
const course = mechanism({
  name:"mill", start:[-.24,.065,0], radius:.012, mass:.012, count:8, duration:4, loop:true,
  cues:{crest:{phase:.25}, release:{after:"crest",offset:1.2}},
  steps:[
    screw("rise",[-.24,.365,0],{center:[-.29,0],until:"crest"}),
    drive("cross",[.19,.365,0],{seconds:1}),
    rolling("drop",[.27,.305,0],{until:"release"}),
    flight("jump",[.2,.145,.06],{seconds:.2}),
    drive("return",[-.24,.065,0],{until:4}),
  ],
});
const latch = gate({name:"latch",center:[-.025,.376,0],offset:[0,.043,0],
  size:[.01,.028,.044], period:4, rise:.12, hold:.12,
  times:course.events.filter(e=>e.name==="cross").map(e=>e.at+.5)});
auditMotion(course.runners,{obstacles:[...course.obstacles,latch.obstacle],strict:true});
```

* Supply **sphere centers**, including the final return to the starting point. Staggered runners share one route. `course.at(t,runner)` gives the analytical position, velocity, acceleration and active step. Use this for cameras, indicators and labels. Events mark step entry, including the seam. `schedule(cues,period)` resolves absolute seconds, fractional phases and relative offsets, rejecting missing and cyclic references.
* `rolling` solves a homogeneous sphere on a straight incline under gravity. Omit timing to inherit entry speed or provide `speed`. Specifying `seconds` or `until` solves the required entry speed. `flight` solves ballistic launch velocity to hit a target on time. Without timing it starts with zero vertical velocity. Use `bounce(name,to,{seconds})` after a fall to solve a fixed spherical bumper’s normal and restitution. Read `segment.rebound` and reject landings that require added energy. `funnel(name,to,{center:[x,z],turns,seconds})` prescribes a narrowing downward spiral inside a conical guide. Its final angle must match `turns`. Review cone clearance separately. `drive` and `spiral(name,to,{center:[x,z],turns,seconds})` prescribe constant speed. `lift` eases a carriage between stops with an empty return. `screw` uses a vertical rise and advances one pitch per runner. Pick sufficient radius and pitch.
* Inspect `course.segments` for `entryImpulse` in N·s and peak tangential drive force `peakForce` in N. Add `maxImpulse` or `maxForce` to reject impossible handoffs. Supply visible catches, launchers and supports for nonzero impulses. These tracks implement a prescribed motion plan. For unscripted impacts, `projectile({name,start,target,seconds,release,radius,mass})` emits a native dynamic sphere with CCD. Merge `worldPhysics` into world.physics. Collisions can alter the nominal arrival. `impact(a,b,normal,restitution)` solves the frictionless normal impulse between masses with velocities.
* `gearTrain({teeth:[24,12,18],module:.005,origin:[0,.1,0],duration:4,turns:3,loop:true})` computes center distances, external tooth phase, signed ratios and integer loop closure. `bearings` bends the train in XY. Optional `masses`, `load`, `ease:true` and `maxTorque` check disk inertia and reflected drive torque. `cradle({center:[0,.2,0],radius:.014,period:1})` solves the finite-amplitude pendulum length with ideal elastic transfer. `gate` and `seesaw` use peak `times`, `period`, `rise` and optional `hold`.
* Default `mechanism` checks **runner pairs only**. Call `auditMotion` explicitly for translating boxes, rail capsules and event contacts such as `required:[{a:"mill/runner0",b:"mill/return/left/1",at:3}]`. Use `strict:true` to fail on penetration or missed contact. It solves continuous minimum clearance on linear position keys. Spheres and obstacles must share a coordinate system and time window. Default tolerance is 10 µm. Check any custom assemblies and rotating parts separately. The audit does not cover rotating screws, tooth contact, textured spin, nonlinear parent transforms, unlisted accessories or native rigid-body dynamics.


Choose what determines the motion. Make a separate scene for each file labeled **complete batch** in this section. After saving the code block to the named file, run the following, substituting the appropriate filename and time.

```sh
sw new roller.scene.json
sw do roller.scene.json -f roller.ops.json
sw describe roller.scene.json --json
sw view roller.scene.json --at 1 --size 960x540 -o roller.png
sw check roller.scene.json
sw sheet roller.scene.json --size 960x540 -o roller-sheet.png
```

| Intent | Write | Inspect |
|---|---|---|
| Hit an exact pose at an exact frame | Keys or a time driver on the part or parent | Pose at that instant and adjacent frames |
| Maintain a mechanical relationship | Ordered `constraints` | World-space distances, angles and continuity |
| Keep a hand on a handle | Editable `rig.ik`, or a scripted contact lock | End-effector error in meters |
| Change a silhouette over time | `deform` cache or morph targets | Vertex order, normals and self-intersections |
| Let a mechanism react to a load | `physics` with joints, forces and motors | Contact, joint error and actuator effort |
| Catch an object with fabric | `cloth.twoWay` plus a dynamic rigid body | Strain, transferred impulse and first contact |
| Simulate many drops or strands | A TypeScript operation batch | Generator diagnostics before storing the result |

### Keys, drivers and sampling

Set `render.duration` in seconds and `render.fps`. Frame `i` samples `i / fps`. For a two-second shot at 24 fps the last output frame starts at 47/24 s. To hold a final pose, finish the motion before the cut. `place` solves initial placement. Parent moving parts under a common path to carry their relative transforms forward.

An ordinary animation signal replaces a constant in `position`, `rotation`, `scale`, `visible`, animatable material values or supported camera properties. For example, `"rotation":{"keys":[[0,[0,0,0]],[1,[0,120,0],"outCubic"]],"loop":"pingpong"}` turns and returns. Key times must increase. Each destination key's optional easing shapes the interval arriving there. Vector components interpolate independently. Endpoints hold outside the interval unless the track repeats or reverses after its last key.

- Use `linear`, `step`, `spring`, a cubic Bézier `[x1,y1,x2,y2]`, or combine `in`, `out` or `inOut` with `Quad`, `Cubic`, `Quart`, `Quint`, `Sine`, `Expo`, `Circ`, `Back`, `Elastic` or `Bounce`. Overshoot can violate a scale or material range.
- Set `loop` to `"repeat"` or `"pingpong"`. With repeat, match the end pose and velocity to the start for a seamless cycle. For a visibility switch use `"visible":{"keys":[[0,0],[0.5,1,"step"]]}`. Use a film opacity transition for a fade.
- `drivers` accepts expressions depending only on time, constants and compatible named fields. Drive `position` and `rotation` with vectors, `scale` with positive scalars or vectors, and `visible` with a scalar in [0,1]. Give each channel one source. Clear conflicting values or keys and any `place` controlling position. Set `"drivers":null` to remove the expressions. Example operation for the roller below, making its marker pulse

```json
{"op":"set","path":"cart/axle/dot","drivers":{
  "scale":{"add":[1,{"mul":[0.25,{"sin":{"mul":[6.283185,"time"]}}]}]}
}}
```

Drivers need a positive duration. SW samples them at `fps × motionSubsteps` and interpolates between samples. Set `render.motionSubsteps` from 1 to 32, default 4. Keep adjacent orientation samples less than 180° apart. Driver storage is capped at 16 million scalar components. Physics steps, rig sampling, fluid ticks and shutter integration have separate controls.

### Ordered constraints

Constraints operate in array order after composing the authored local pose with its parent's world transform. A later rule can change an earlier result. Reference objects by absolute scene path. SW validates missing references and cycles even when a rule has zero weight. Moving a target updates references. Copying a hierarchy retargets references internal to that copy.

Every rule accepts a scalar `weight` signal clamped to [0,1] and an inclusive `during:[start,end]` in seconds. Ease the weight at handoffs. Position blends linearly and orientation takes the shortest quaternion arc.

| `kind` | Behavior and arguments |
|---|---|
| `follow` | Put this origin at `target` plus optional `offset` in the target's scaled axes. |
| `copyRotation` | Copy the target orientation, with optional local Euler `offset` in degrees. |
| `aim` | Point local +Z at `target`, with optional target-space `offset` and `roll` in degrees. Check for changes of up direction near vertical. |
| `distance` | Maintain `meters` from `target` along the current connecting line. Coincident origins use +X. |
| `limit`, `limitRotation` | Clamp world translation or principal Y·X·Z Euler rotation between component-wise `min` and `max` vectors. |
| `twoBone` | Point local +Z along the first of two links toward `target`. Give `lengths:[upper,lower]` in world meters and a world-space `pole` point to choose the bend. Unreachable goals clamp. |
| `path` | Travel along a world-space polyline `points` by the `meters` signal, stopping at either end. `orient:true` aligns +Z with the segment. Densely sample bends to smooth changes in direction. |
| `roll` | Rotate around local X by traveled `meters` divided by `radius` in radians. `reverse:true` flips the sign. |

For `twoBone`, give the upper link a child at `[0,0,upper]`, `aim` that child at the same target and put its tip at `[0,0,lower]`. Keep scales at one. For collision response or actuator forces, use rigid joints.

**Complete batch** `roller.ops.json`. Share the exact distance curve between path and roll so a painted dot stays synchronized with travel. A cylinder starts along Y. Turn the geometry under the rolling X-axis group.

<!-- sw-file roller.ops.json -->

```json
[
  {"op":"add","path":"cart","position":[0,0,0],"constraints":[
    {"kind":"path","points":[[0,0,-1],[0,0,1]],"orient":true,
     "meters":{"keys":[[0,0],[2,2,"inOutSine"]]}}
  ]},
  {"op":"add","path":"cart/axle","position":[0,0.25,0],"constraints":[
    {"kind":"roll","radius":0.25,"meters":{"keys":[[0,0],[2,2,"inOutSine"]]}}
  ]},
  {"op":"add","path":"cart/axle/drum","rotation":[0,0,90],"color":"#355a72",
   "shape":{"kind":"cylinder","radius":0.25,"height":0.5}},
  {"op":"add","path":"cart/axle/dot","position":[0.25,0.15,0],
   "shape":{"kind":"sphere","radius":0.028},"color":"#efb342"},
  {"op":"camera","name":"main","position":[3.4,1.1,1.5],"lookAt":[0,0.25,0],"fov":28},
  {"op":"render","camera":"main","duration":2,"fps":24,"motionSubsteps":4}
]
```

### Vertex animation and skinning order

Attach `deform` to a `mesh` with fixed topology and UVs. Keep vertex order and the original mesh coordinate system in every frame. SW keeps the base mesh center as origin, interpolates point samples and recalculates area-weighted normals.

- `{"kind":"cache","rate":24,"frames":[…]}` contains a complete array of XYZ positions for each sample. Include an endpoint sample when interpolation should continue to the end of the scene.
- `{"kind":"morph","targets":{"bend":{"weight":{"keys":[[0,0],[1,1],[2,0]]},"deltas":[[1,[0,0.02,0]],[4,[0,0.02,0]]]}}}` displaces vertices 1 and 4 upward by 2 cm at peak weight. Indices start at zero. Sparse displacements add, and weights can be negative.
- The order is mesh deformation, bind-space corrective shapes, bone transforms, then object transform. A position track has a 64 MiB limit before encoding. Instances share geometry. Cloth owns its own position track, so leave `deform` off simulated fabric.

### Editable character rigs

**Complete batch** `reach.ops.json`. The root drives a weighted sleeve and a rigid end fitting. The hand is suspended from a joint, so its static floor-contact warning is disabled. Verify the hand position with the rig report and rendered views.

<!-- sw-file reach.ops.json -->

```json
[
  {"op":"add","path":"arm","position":[0,0,0],"rig":{
    "joints":[
      {"name":"base","offset":[0,0,0]},
      {"name":"elbow","parent":"base","offset":[0,0.5,0]},
      {"name":"tip","parent":"elbow","offset":[0,0.5,0],"influence":false}
    ],
    "ik":{"reach":{"chain":["base","elbow","tip"],"pole":[0,0,1],
      "target":{"keys":[[0,[0.45,0.7,0]],[2,[-0.45,0.7,0],"inOutCubic"]]}}}
  }},
  {"op":"add","path":"arm/sleeve","position":[0,0.5,0],"rigBind":{},
   "shape":{"kind":"tube","path":[[0,-0.5,0],[0,-0.2,0],[0,0,0],[0,0.2,0],[0,0.5,0]],"straight":true,"radius":0.042},
   "color":"#366766"},
  {"op":"add","path":"arm/hand","check":false,"joint":{"name":"tip"},
   "shape":{"kind":"sphere","radius":0.065},"color":"#cf6733"},
  {"op":"camera","name":"main","position":[1,0.83,2.5],"lookAt":[0,0.41,0],"fov":26},
  {"op":"render","camera":"main","duration":2,"fps":24}
]
```

Inspect `objects.arm.rig.ik.reach.maxResidual` and `at` in `sw describe reach.scene.json --json`. These give the largest solved miss in meters and its time. To change the goal, try

```sh
sw do reach.scene.json '{"op":"set","path":"arm","rig":{"ik":{"reach":{"target":[0.25,0.8,0]}}}}' --dry-run
```

Remove `--dry-run` to accept. A `rig` edit merges entries under `pose`, `controls`, `clips`, `ik` and `correctives` by name. `null` deletes a named entry or optional channel. Arrays, individual clips and tracks replace as units. In TypeScript, `editRig("arm",{ik:{reach:{target:[0.25,0.8,0]}}})` produces the operation.

1. **Rest pose.** Declare parents before children with parent-relative `offset` in meters. Joint rest and pose rotations accept Euler degrees or unit quaternions `[x,y,z,w]`. Pose translation adds to the offset and rotation follows rest orientation. A hinge such as `"hinge":{"axis":[0,0,1],"min":-95,"max":10}` restricts a local joint. Keep zero within its limits.
2. **Binding.** A shaped owner deforms itself. On a group, put `rigBind` on immediate shaped children and specify only a static local position for their transforms. Rotate, scale or constrain the containing rig. For rigid attachments use `joint` with `name` and optional animated `offset` and `rotation` in the joint frame. A mount supplies the transform in place of ordinary placement.
3. **Clips.** Start with `pose` and apply `layers` in order. A named clip consists of full `[time,pose,ease?]` keys starting at zero, using `linear`, `smooth` or `step`. Missing joints use rest. Add intermediate orientations for long spins. In a layer, `mode` is `"replace"` or `"add"`. `weight` can animate. A supplied `mask` maps joint names to weights, leaving unlisted joints untouched. Set `start` and `end` in scene seconds. Clip time is `(t-start)*speed+offset`, with optional `loop:"repeat"` or `"pingpong"`.
4. **Controls and IK.** Per-joint `controls` add Euler rotation and translation tracks with optional weight. IK runs last, in alphabetical control order. Use a consecutive parent-child chain. Targets and poles are rig-local vector tracks. To follow a moving scene path, convert its positions into rig coordinates and key the result. Two links solve analytically. Longer chains use FABRIK with `iterations` from 1 to 128, default 24. Check residuals after limits, partial weights and competing reaches.
5. **Sampling.** `rig.rate` defaults to frame rate times motion substeps, capped at 240 Hz. Increase for close or rapid contacts. Limits include 2,048 joints, 1,000 Hz, a million intervals, 64 million joint steps and 4,194,304 output rows across compiled motion.

To add a bulge near the elbow, apply this operation to the reach scene. The correction fades with angular error from the specified joint rotation. Use dense `shape.offsets` for per-vertex deltas on a non-flat indexed mesh.

```json
{"op":"set","path":"arm/sleeve","rigBind":{"correctives":{
  "flex":{"shape":{"center":[0,0,0.04],"radius":0.12,"delta":[0,0,0.012]},
          "driver":{"rotations":{"elbow":[-90,0,0]},"widthDegrees":45}}
}}}
```

### Scripted characters and contact locks

Use `sw doc scenewright/character` to look up the types for TypeScript operation files. Retain the generator when baking motion. SW saves sampled motion for `skin` and preserves editable controls for `rig`.

- `skeleton(joints)` builds a hierarchy. `fk(rig,pose)` returns joint frames. `transformPoint(frame,offset)` locates a fingertip or other attachment. `solveIK(rig,pose,{chain,target,pole})` returns `pose`, `residual` and `reached`. `orientJoint` sets a joint's world rotation subject to its hinge.
- `clip(keys,{loop:true}).sample(t)` samples a full pose. `blend(a,b,w,mask)` interpolates poses and `layer(a,delta,w,mask)` applies an additive change. `retarget(from,to,pose,{skull:"head"})` maps destination names to source names, adjusts bind orientation and scales translation by relative segment lengths. `retime(motion,[[0,0],[1,1],[2,1],[3,0]])` plays forward, holds and reverses. `remapMotion(from,to,motion,{names,times,scale})` combines both.
- For scripted skinning, define the skeleton in centered mesh coordinates. Envelopes run to the first child or `tail`, with `radius` controlling falloff. `influence:false` excludes a joint from binding. SW normalizes the strongest four influences. Edit `bindWeights(mesh,envelopes(rig))` and optionally call `smoothWeights(mesh,weights,iterations,strength)`. Supply one map per vertex of a non-flat mesh. `method:"dualQuaternion"` preserves twist volume better than `"linear"` at many joints.
- `bakeSkin(rig,motion,{duration:2,rate:60,weights})` produces a serializable `skin`. Use `poseWeight` to drive a corrective callback. `jointOperations(path,rig,motion,settings)` emits keyed groups for attached props. `poseMesh(mesh,skin,t)` evaluates CPU points. `skinned(mesh,skin,options)` creates a film-stage object. External model parts and instance sets cannot be skinned directly.

Resolve contacts after time and proportion changes. This **fragment** expects `rig`, a `motion(t)` callback and corresponding joint names. Add a probe for each limb. Supply a plane or `ground:false` for stationary holds in air. Inspect inferred anchors before locking them.

```ts
import { detectContacts, lockContacts, type Probe } from "scenewright/character"
const probes: Probe[] = [
  {chain:["hip","knee","ankle"],offset:[0,-0.09,0],pole:[0,0.4,1]}
]
const timing = {duration:2,rate:60}
const holds = detectContacts(rig,motion,probes,{
  ...timing,ground:0,height:0.025,speed:0.18,minimum:0.12,fade:0.06
})
const locked = lockContacts(rig,motion,holds,{
  ...timing,root:"pelvis",maxCorrection:0.09,follow:0.45,smoothing:0.075
})
```

Use `locked.sample` as the motion callback. Check `locked.errors(t)` in meters and `locked.correction(t)` over every stance interval. Edit `anchor`, `pole` or `orientation` as functions of time for a moving support. Incompatible reaches can still slide. This solve does not simulate balance or collisions.

### Groom and animate strands

**Complete batch** `fringe.ops.ts`. This small hanging groom uses deterministic root sampling, a downward guide and time-varying wind. A numeric guard rejects a solve with excessive segment stretch before any operation is returned.

<!-- sw-file fringe.ops.ts -->

```ts
import { groom } from "scenewright/character"
import { gridMesh } from "scenewright/stage"
import { add, program } from "scenewright/scene"

const tuft = groom(gridMesh([0.25,0.016], 4), {
  count:36, segments:8, sides:4, radius:0.0018, seed:5,
  guides:[[[0,0,0],[0,-0.17,0]]], taper:0.8, variation:0.1
})
const {deform, stats} = tuft.simulate({
  duration:1, rate:24, substeps:4, iterations:10,
  wind:t=>[0,0,1.2*Math.sin(6*t)], drag:8, damping:3, bend:15
})
if (stats.maxRelativeStretch > 0.04) throw Error("Reduce strand stretch")
export default program(
  add("stand",{position:[0,0,0]}),
  add("stand/post",{position:[-0.133,0.11,0],shape:{kind:"cylinder",height:0.22,radius:0.008}}),
  add("stand/rail",{position:[0,0.22,0],shape:{kind:"box",size:[0.28,0.018,0.02],radius:0.005}}),
  add("stand/tassel",{position:[0,0.22,0]}),
  add("stand/tassel/fibers",{...tuft.part,deform,color:"#14756b"}),
  {op:"camera",name:"main",position:[0.48,0.23,0.7],lookAt:[0,0.11,0],fov:21},
  {op:"render",camera:"main",duration:1,fps:24}
)
```

`groom(surface,options)` accepts a stage mesh. It distributes `roots` by triangle area and returns a centered tube mesh plus a compensating position in `part`. Keep that position. Root records include point, normal, UV, triangle and barycentric coordinates. `density(root)` gives an acceptance probability. `length` sets growth along the normal in meters, or multiplies the length of root-first guide polylines. A strand blends its three nearest guides. Use `clump`, `curl`, `turns`, `frizz`, `taper` and `variation`, or redirect each point via `comb(root,t,center)`. To bind fur, build in rig coordinates and pass one `weights` map per source vertex. SW interpolates binding at each root and adds `rigBind` to the part.

Choose one motion source.

- For art-directed sway, replace the simulated cache with `deform:{kind:"morph",targets:{wave:tuft.sway([0.03,0,0],{keys:[[0,0],[1,1]]})}}`.
- `simulate` pins root rings, integrates strand motion, projects segment lengths and resolves contacts with explicit `colliders`. Use `{kind:"sphere",center:[0,-0.08,0.04],radius:0.025}` or `{kind:"capsule",a:[-0.15,-0.08,0.04],b:[0.15,-0.08,0.04],radius:0.01}`. Centers, endpoints, air velocity and gravity can be time callbacks. `drag` couples to wind, `damping` reduces velocity and `bend` restores rest curvature.
- Supply `frame(time,root)` returning `{position,rotation}` with a unit quaternion for moving supports. Give gravity, wind and colliders in simulation space. The solver removes that support transform from the cache. Animate the support correspondingly via a rig or scene transform and regenerate when motion changes.

Inspect `stats.maxTipOffset` and `stats.maxPenetration` in meters, `maxRelativeStretch` as a fraction and `projections` as a contact count. Contacts are sampled and one-way. Strands can cross each other. The tubes are open-ended, with U from root to tip, and use ordinary mesh shading. Budget one million triangles per groom and one million vertex samples per simulated cache. A cache supports up to 480 Hz, 32 substeps, 64 iterations, 64 proxies and 16 million constraint visits. Reduce sides, segments, rate or duration to fit.

### Rigid motion and joints

For a still, `{"op":"settle","paths":["pieceA","pieceB"],"drop":0.02}` lifts each object 2 cm and settles it in order onto actual geometry. Use `physics` on a scene object for time-dependent collisions. A dynamic root moves with its entire subtree. Start it with a fixed transform. Keep dynamic roots separate from keyed transforms, kinematic constraint dependencies and other dynamic subtrees. Static shapes already collide. Keyed shapes can push bodies. Use `"body":"fixed"` for explicit surface properties and `"body":"none"` to exclude an object or subtree.

**Complete batch** `servo.ops.json`. The motor tries to reach the target under a torque limit. Compare its achieved angle with the requested final angle. Allow settling time after the last drive key for a closer match.

<!-- sw-file servo.ops.json -->

```json
[
  {"op":"add","path":"beam","position":[0.32,0.62,0],"physics":{"mass":0.72},
   "shape":{"kind":"box","size":[0.68,0.06,0.09],"radius":0.01},"color":"#d98745"},
  {"op":"add","path":"post","position":[0,0.325,-0.085],
   "shape":{"kind":"box","size":[0.09,0.65,0.08],"radius":0.007},"color":"#394c5d"},
  {"op":"world","physics":{"iterations":24,"checkpointSeconds":0.5,
    "joints":[{"kind":"hinge","a":"beam","b":"post","anchor":[0,0.62,0],"axis":[0,0,1],
      "limits":[-32,48],"motor":{"position":{"keys":[[0,0],[1,40],[2,-25]]},
      "gain":14,"maxEffort":9,"maxSpeed":95}}]}},
  {"op":"camera","name":"main","position":[1.05,0.87,2.4],"lookAt":[0.3,0.53,0],"fov":28},
  {"op":"render","camera":"main","duration":2,"fps":24}
]
```

Body settings go on `physics` in an `add` or `set` operation.

- `mass` in kg defaults to a box-based estimate. `velocity` in m/s and `spin` in degrees/s apply on release at `start` seconds. `bounce` and `friction` default to 0.2 and 0.5. Continuous `force` in N and `torque` in N·m accept world vectors or tracks. `linearDamping` and `angularDamping` use inverse seconds.
- A `layer` from 0 to 31 identifies a collision group. `mask` is an unsigned 32-bit bitset of accepted groups. Both objects must accept each other. The ground uses layer 0. `"mask":5` accepts layers 0 and 2.
- Rounded boxes collide as plain boxes. Use `ccd:true` for fast uniformly scaled spherical parts. Swept contacts allow up to 16 splits per substep and can miss grazing or strongly accelerated hits. Other parts use discrete contacts. Check thin walls and rapidly rotating obstacles.
- `world.physics` sets gravity (default `[0,-9.81,0]`), ground friction and bounce. Motion samples at 120 Hz. `substeps` sets minimum temporal resolution per interval (default 4), `iterations` contact and joint sweeps per step (default 16). Both range from 1 to 256. The adaptive target is 4 mm of travel with up to 64 steps. Setting `maxTravel` in meters allows up to 256 steps. At high speed the solver can exceed that travel target.

Each entry in `world.physics.joints` takes a dynamic root `a`. Connect `b` to another body root, a static or animated object, or omit it for the world. Supply `anchor`, `anchorB` and `axis` in **initial world coordinates**. The solver moves anchors with their bodies. Joined partners skip mutual contact unless `collide:true`.

| Kind | Setup |
|---|---|
| `ball` or `weld` | Both use a common pivot. A ball allows rotation. A weld fixes relative orientation and translation. |
| `hinge` or `slider` | Give an axis and optional `limits:[min,max]` relative to the initial pose, containing zero. Hinges rotate in signed unwrapped degrees. Sliders translate in meters with orientation fixed. |
| `distance`, `rope` or `spring` | Give the second endpoint `anchorB` for a world attachment. Each body anchor otherwise defaults to its center. `length` defaults to initial separation. A rope pulls only when taut. A spring needs positive `stiffness` in N/m or reciprocal `compliance` in m/N. Optional `damping` in N·s/m requires positive compliance. |

For hinge or slider motors choose `speed` (degrees/s or m/s) or `position` (degrees or m). Both accept signals. Set `maxEffort` in N·m or N. Position servos support `gain` in inverse seconds and `maxSpeed`. A link can release at `release` seconds, break above `breakForce`, or for welds, hinges and sliders break above `breakTorque`. Impact peaks depend on substeps. A rope joint has no visible geometry. Model links separately when needed.

### Cloth, shell pressure and reaction forces

**Complete batch** `catch.ops.json`. The sheet holds two opposite boundaries fixed. A falling sphere pushes the sheet and receives an impulse in return.

<!-- sw-file catch.ops.json -->

```json
[
  {"op":"add","path":"stand/left","position":[-0.54,0.23,0],
   "shape":{"kind":"box","size":[0.08,0.46,0.73],"radius":0.008}},
  {"op":"copy","path":"stand/left","to":"stand/right","position":[0.54,0.23,0]},
  {"op":"add","path":"ball","position":[0,0.86,0],
   "shape":{"kind":"sphere","radius":0.12},"color":"#c26323",
   "physics":{"mass":0.21,"bounce":0.16}},
  {"op":"add","path":"sling","position":[0,0.46,0],"color":"#217270",
   "shape":{"kind":"sheet","detail":16,"outline":[[-0.5,-0.34],[0.5,-0.34],[0.5,0.34],[-0.5,0.34]]},
   "cloth":{"density":0.42,"twoWay":true,"colliders":["ball"],
    "pins":[{"edge":"xMin"},{"edge":"xMax"}],
    "stretchCompliance":0.001,"damping":3.2,"iterations":8,"subdivision":1}},
  {"op":"camera","name":"main","position":[1.2,1.08,2.5],"lookAt":[0,0.47,0],"fov":26},
  {"op":"render","camera":"main","fps":24,"duration":1.2}
]
```

Inspect `physics.bodies` in `sw describe catch.scene.json --json`. Expect `first_hit` near 0.25 s against the sling. With `twoWay:false` the sphere continues through it, hitting the ground near 0.39 s. Rebuild the alternative in a separate document to compare motion.

- Use a triangulated `sheet`, `mesh`, `cage`, `patch` or `geometry`. Use zero geometric thickness for a single layer. Coincident points weld for the solve. Separate distinct layers at rest. `density` in kg/m² defaults to 0.25. `thickness` is a contact distance, default 5 mm.
- Select pins by `vertices:[0,2]` or an `edge` such as `"xMin"`, `"yMax"` or `"zMin"` in local rest space. `width` adds a strip in meters. Sets must remain disjoint after welding. A pin follows the owner, an optional `target` path or its weighted bone pose with `skin:true`. Use `release` to detach it. For rigged cloth use a binding and at least one skin pin. Omit `target` on that pin, keep seam weights identical and use joint-mounted collider shapes.
- `stretchCompliance`, `bendCompliance`, `areaCompliance` and `volumeCompliance` control length, dihedral angle, face area and enclosed volume. Zero is hard and larger values soften the constraint. For pressure, start with a consistently wound closed shell. Positive `pressure` in Pa acts outward. Both pressure and `wind` in world m/s accept tracks. Tune `drag`, `damping` and `friction`.
- `colliders` restricts contacts to listed subtrees. An empty list leaves ground contact enabled if the ground exists. `selfCollision` separates nonadjacent particles. Other deforming meshes and instance sets do not collide with cloth. `twoWay:true` also transfers friction and attachment tension to rigid bodies. Keyframed and skinned pins keep their authored motion. Check for tunneling between particles.
- Increase `substeps` (1–32) for fast contact and `iterations` (1–64) for stretch. `subdivision` (0–2) applies Loop smoothing after the solve and can pull rendered edges slightly away from pins. Limits are 65,536 simulated points, 64 MiB per XYZ track, 250,000 refined triangles and 64 MiB of stencil weights. Trace mode can sample deformation through the shutter. Raster previews show the frame pose.

### Diagnose, replay and bake

Start with `sw describe NAME.scene.json --json`. Read `physics.bodies` for first contacts, terminal speeds, spin, penetration and energy. Watch for shaking at rest. Read `physics.joints` for coordinates, errors, loads, `peakMotorEffort`, `detachedAt` and `detachedBy`. For fabric, inspect `objects[PATH].cloth`, particularly `peakStrain`, `contactCorrections` and start/end volume. `rigidImpulseNs` is net transferred impulse. `pinImpulseNs` and `contactImpulseNs` sum absolute corrections, including opposing ones.

SW retains up to 32 rigid checkpoints at `world.physics.checkpointSeconds` intervals (0.1–600 s, default 1). Extending duration or editing a later drive can resume at `physics.resumedAt`. The next key can affect an earlier segment, and loops are compared in full. Initial pose, geometry, mass or solver changes restart motion. External model buffers bypass disk reuse. Cloth restarts from its initial surface. Coupled rigid and cloth motion recomputes jointly from zero when extending playback.

To freeze a physical moment, save the live scene separately before applying `{"op":"bake","at":1.25}`. This writes rigid poses, removes their physics and detaches affected joints. Optional `paths` restricts the affected bodies.

### Particles and 3D liquid surfaces

`scenewright/particles` runs during a TypeScript operation batch. SW serializes the generated trajectories or meshes. Keep the generator and rerun it against a fresh document when physics changes.

**Complete batch** `drop.ops.ts`. A 36-particle grid falls and spreads. The collider is slightly above the visual floor to leave room for the reconstructed surface. Use `sw view drop.scene.json --at 0.29 --pathtrace --size 960x540 --samples 12 -o drop.png` to evaluate the glass material.

<!-- sw-file drop.ops.ts -->

```ts
import { simulateParticles, fluidVolume } from "scenewright/particles"
import { program } from "scenewright/scene"

const flow = simulateParticles({
  duration: 0.5, rate: 24, radius: 0.02, seed: 9, substeps: 5,
  emitters: [{count: 36, position: [0,0.29,0], velocity: [0.15,0,0],
    shape: {kind:"grid", cells:[3,4,3], spacing:0.04}}],
  fluid: {viscosity:5},
  colliders: [{kind:"plane", normal:[0,1,0], point:[0,0.013,0]}]
})
export default program(
  {op:"world",ground:{color:"#84705b",roughness:0.54},
    sun:{azimuth:-48,elevation:27,intensity:2.4,size:5}},
  fluidVolume("drop", flow, {cell:0.02, material:"glass"}),
  {op:"camera",name:"main",position:[0.37,0.56,1.12],lookAt:[0.045,0.12,0],fov:34},
  {op:"render",camera:"main",duration:flow.duration,fps:flow.rate}
)
```

Set a fixed `seed` and use pure callbacks. Emit from a point, box, sphere or grid. Grid `cells` must multiply to `count`. Birth at `start + index × interval` rounds up to an output tick. `lifetime` is in seconds, `jitter` perturbs position in meters, and `spread` perturbs velocity in m/s. Position and velocity can depend on birth time and local index. Gravity, drag, wind and `acceleration(t,position,velocity,index)` control motion. The integration clock runs at `rate × substeps` Hz.

Supply analytic plane, sphere, axis-aligned box or `container` colliders explicitly. They accept velocity, bounce and friction. `contact:false` disables hard particle separation. Generated physics-free shapes have no feedback to scene rigid bodies. Add `fluid:{}` for a position-based solve resisting compression. Tune `restDensity` (default 1000 kg/m³), `mass`, `support` (default four radii), `viscosity` and `relaxation`. This model omits surface tension and bubble dynamics.

| Output | When to use |
|---|---|
| `particleOperations(path,flow,{color:"#408fab"})` | Visible beads or spray. Emits up to 256 spheres with position signals and step visibility. |
| `fluidSurface(path,flow,{origin,size,cells,material})` | One closed mesh with a fixed-topology point cache. Give `origin:[minX,bottomY,minZ]`, XZ dimensions and XZ grid counts. A uniform `film` defaults to 1 mm. A column surface cannot overturn. |
| `fluidMesh(flow,t,{cell})` | Inspect world-space vertices, triangles, active count and signed volume at one time. Compare volume against `active × flow.stats.volume`. |
| `fluidVolume(path,flow,options)` | Sparse 3D reconstruction with cavities and separate drops. Set `at` for one frozen mesh or `stride` for fewer snapshots. A sequence uses step visibility on `path/frame.N` meshes. Topology changes have no between-frame interpolation or velocity blur. |

Start with `cell` equal to particle radius, then halve it for fine droplets if affordable. Meshing `support` defaults to 2.7 radii, independently of pressure support. Higher `threshold` thins the surface. `smooth` accepts 0–3 smoothing pairs. These change apparent volume. Check wall penetration and flicker at neighboring frames.

Query `flow.at(i,t)`, `flow.active(i,t)` and `flow.stats` including `neighborPairs`, `peakCompression` and `endCompression`. A solve accepts 32,768 particles, 2,048 emitters, two million sampled centers and 32 colliders. Dense neighbors can exhaust work limits earlier. `neighborLimit` defaults to 64 and tops out at 128. Shorten the solve or reduce support, iterations or substeps when costs exceed the budget. The column surface allows 160,000 vertex samples. Free-surface limits total 128 snapshots, 1.2 million nonzero lattice samples and 360,000 triangles across the request. Start with a single `at` and increase `cell` or `stride` before committing to a long output.

## Verification and fitting

Make success measurable before searching for a solution. Pick a metric, time interval, coordinate system and tolerance. Use conservative bounds for quick screening, surface visibility to diagnose occlusion, and rendered references when appearance matters. Check the result visually at full output size.

### Falling tiles, impacts and moving shadows

Start with named scene geometry when the story depends on one body moving another. Use a dynamic physics scene for free motion, bounce and friction. For art-directed impact times use `dominoChain` from `scenewright/scene`. It returns ordinary add operations for sharp boxes on leading-edge pivots. Keep the floor, tiles and lights in the same 3D scene so shadows respond to the changing pose. A screen-space dark patch under the original footprint will stay there after the tile moves.

```sh
sw examples search "falling domino physics"
sw examples show chain.ops.ts > chain.ops.ts
sw new chain.scene.json
sw do chain.scene.json -f chain.ops.ts
sw verify chain.scene.json --contacts
sw inspect-motion chain.scene.json --around impact --index 1 --frames 7 -o strike.png
sw inspect-motion chain.scene.json --around impact --index 5 --frames 7 -o late.png
```

The tracking example starts at 50 mm. For the 28-tile study set `count = 28`, `initialHeight = .005`, `growth = 1.5` and `duration = 18`. Use the same duration for render and chain. The optional `start` delays the first tile. A gap is measured from the leading pivot to the rear face of the next tile as a fraction of the current height. The next pivot is another full next-tile thickness beyond that face. At impact the tip reaches the rear face at an angle of asin(gap / height) from vertical. The generator samples the moving rear faces backwards through earlier neighbors, refining the keys where the supporting corner changes. Wide gaps can allow the preceding tile to clear the bottom corner and fall flat. This is kinematic animation. Regenerate it after changing spacing or dimensions. For a ball initiating a simulated cascade see `sw examples show dominoes.ops.json`.

Declare an impact on any rigid sharp box with `contacts:[{target:"other/tile",at:0.5,tolerance:0.00001}]`. Times are seconds and tolerances are metres. Both `sw check` and `sw verify SCENE --contacts` test scheduled instants, including between frames. The latter prints JSON and fails on an empty schedule, separation or penetration outside tolerance. The angle suggestion assumes a +X fall and an upright receiver. For a sustained contact, bound `contactGap` above and below over a `during` interval in a verification spec. These tests use undeformed box geometry. They cannot establish visible contact through the camera, detect every collision between samples, or check lighting.

Inspect the PNG at full size. The top row shows successive output frames and the bottom enlarges the impact area. Check the last upright frame, the first moving frame, the tip-to-face gap and the change in shadow length and direction. Inspect early, middle and late strikes at different scales. For an unscheduled action or film, use `--around 1.25` for a center crop at that time.

For the floor, try a box with `material:material.concrete({aggregateSize:.003,weathering:.4,seams:3,roughness:.86,detail:"adaptive"})`. Import `material` from `scenewright/scene`. Grain and optional XZ panel spacing use local metres. Color is linear RGB. The fields filter fine grain by pixel footprint and vary height, roughness and tint. Match aggregate size to the surface, keep large joints visible in wide shots and inspect a close crop for shimmer. Run `sw examples show surfaces.ops.ts` for all eight finishes.

### Verify a timed requirement

**File `study.verify.json`** — Use the unchanged `study.scene.json`. Test the resting height, full framing and visibility around the middle of the move.

<!-- sw-file study.verify.json -->

```json
{
  "samplesPerFrame":2,
  "rules":[
    {"path":"orb","metric":"y","min":0.0969,"max":0.0971},
    {"path":"orb","metric":"frameExtent","camera":"main","max":0.98},
    {"path":"orb","metric":"visibleFraction","camera":"main",
     "during":[0.9,1.1],"grid":[128,72],"min":0.95}
  ]
}
```

```sh
sw verify study.scene.json -f study.verify.json
```

Look for `passed:true`, low and high measurements, `worstError` and `worstAt`. A violated range returns a nonzero status. Each rule needs `path`, `metric` and at least one of `min` or `max`. `during:[start,end]` includes both endpoints. Repeat a time to check one instant. The default covers the entire duration including its endpoint. `samplesPerFrame` accepts 1–64. Extra samples help catch fast motion. Discrete samples can miss brief violations.

| Metric | Interpretation |
|---|---|
| `x`, `y`, `z` | Origin position in world meters |
| `distance` | Origin separation to a named `target` |
| `contactGap` | Largest signed separating projection of two oriented sharp box leaves, in metres. Positive gives a lower bound on diagonal separation, zero means touch and negative means penetration. |
| `clearance` | Signed distance between subtree world axis-aligned bounds. Negative indicates overlapping proxy boxes. |
| `speed`, `acceleration` | Magnitudes from finite differences in m/s and m/s² |
| `screenX`, `screenY` | Projected bounds center or group origin. Edges are −1 and +1 with Y up. |
| `depth`, `focusError` | Signed camera-axis depth and absolute axial error from focus, in meters |
| `fov` | Vertical lens angle in degrees |
| `inFrame` | Fraction of nine points inside the frustum, the eight box corners plus center |
| `frameExtent` | Largest absolute screen coordinate of a box corner. At most 1 fits the box. |
| `visibleFraction` | Fraction of the sampled in-frame silhouette that remains unobscured |
| `projectedPixels`, `visiblePixels` | Estimated in-frame area before and after occlusion at render resolution |

A `camera` on a rule fixes the view. Otherwise screen tests follow the cut list. Check both `frameExtent` and `visibleFraction`. A cropped object can be entirely visible in the remaining part. Visibility casts CPU pinhole rays over `grid`, default [96,54]. Specify `blockers:["frame","cover"]` to isolate subtrees, `[]` to ignore blockers, or omit for all others. Read `blockerRays` in the visibility details at the worst sample. Thin gaps need denser grids. The limits are 2,097,152 cells per sample and 128 million per rule.

The visibility proxy accounts for transforms, instances, animated meshes, skin and simulated cloth before smoothing. It treats glass as opaque and ignores implicit ground, material relief, optical blur and postprocessing. A bounding box overlap alone does not establish a collision. For fine shape questions check a surface query, diagnostic pass or image.

### Fit an ordinary edit without changing the original

**File `shift.fit.json`** — Ask for the orb to be 14–16 mm to the right of the world origin. The variable is the first coordinate of the place offset in operation zero. A JSON Pointer here starts at the `ops` array.

<!-- sw-file shift.fit.json -->

```json
{
  "rules":[{"metric":"x","path":"orb","during":[0,0],"min":0.014,"max":0.016}],
  "ops":[{"op":"set","path":"orb","place":{"on":"plinth","at":[-0.035,0]}}],
  "variables":[{"pointer":"/0/place/at/0","min":-0.1,"max":0.1}],
  "iterations":12,"maxEvaluations":30
}
```

```sh
sw fit study.scene.json -f shift.fit.json -o out/shift.ops.json
sw do study.scene.json -f out/shift.ops.json --dry-run
```

The worked result places the orb at X = 0.015 m and keeps its bottom at Y = 0.032 m. Inspect `report.passed` even when the command exits successfully. `-o` needs a new path. A fit outputs the best ordinary operation batch and leaves the source alone. If accepted, apply the batch with `sw do`, inspect the receipt, then run `sw verify` against the changed scene. `verify` ignores proposed operations in a fit spec. Keep the quickstart unchanged for the next experiment.

Give each variable a unique pointer to an existing numeric value within finite bounds. Use 1–128 variables. Every candidate starts from the same original scene. Invalid proposals are rejected. The default coordinate search tries each axis in both directions and shrinks unsuccessful steps. It defaults to 16 iterations. `"method":"simplex"` uses bounded Nelder–Mead search for interacting variables, default 64 iterations. `iterations` accepts 1–512. `maxEvaluations` caps proposals including the initial and rejected ones. A positive rule `weight` balances unlike squared range errors. A local optimum can miss a better solution.

### Fit a rendered reference

**File `target.fit.json`** — Recreate a known target first. Save the spec beside `target.png`. Here the original camera fill was 0.78 and the proposed operation starts at 0.68.

<!-- sw-file target.fit.json -->

```json
{
  "method":"simplex","iterations":12,"maxEvaluations":6,
  "ops":[{"op":"camera","name":"main","fill":0.68}],
  "variables":[{"pointer":"/0/fill","min":0.45,"max":0.95}],
  "references":[{"image":"target.png","at":1,"size":[320,180],"samples":4,
    "region":[0.1,0.08,0.8,0.85],"linear":true,
    "pyramidLevels":3,"edgeWeight":0.35,"maxRmse":0.002}]
}
```

```sh
sw view study.scene.json --pathtrace --size 320x180 --at 1 --samples 4 -o target.png
sw fit study.scene.json -f target.fit.json -o out/lens.ops.json
sw do study.scene.json -f out/lens.ops.json --dry-run --json
```

This controlled example recovered 0.78 in two evaluations during testing. Same-renderer recovery is a useful setup test. A photograph adds unknown lighting, exposure, geometry, lens distortion and noise. Solve for camera and silhouettes first, then larger material differences. Guard position and size with geometric rules while tuning appearance.

- Each reference needs `image` and `maxRmse`. Optional `camera`, `at`, `size`, `samples` and `weight` control its render and contribution. Use PNG, JPEG or WebP. Match aspect ratio. The engine resizes the reference to the requested dimensions. Paths are relative to the spec.
- `region:[left,top,width,height]` uses normalized top-left coordinates. `mask:"mask.png"` adds grayscale weights. White contributes fully, black excludes. The mask and region intersect. Give the mask the same aspect ratio as the reference.
- The default error compares normalized display RGB and ignores alpha. `linear:true` removes the sRGB transfer function from both images. Tone mapping and exposure remain. `pyramidLevels` (1–8) adds successively halved scales. `edgeWeight` (0–1) blends intensity and gradient errors. Keep it below one to retain sensitivity to color.
- Each valid candidate can cost a native traced render per reference. Use small frames, few samples, one GPU job at a time and a bounded evaluation count. The scene directory needs to be writable for temporary candidates. Judge the best result at the delivery resolution and tolerate normal Monte Carlo variation.

## Native scenes inside films

Use `scenewright/author` first for 3D films with animated geometry, physical contact, visible cast shadows, camera tracking or geometry-dependent effects. The script builds ordinary native scene operations. Keep labels, graphs and custom pixels in the same film. Run `sw examples show author.ts`, `sw doc scenewright/author studio` and `sw doc scenewright/author NativeFrame` to see a working orbital model and the method signatures.

```ts
import { key, video, wgsl } from "scenewright";
import { studio, material } from "scenewright/author";

export default video({ size: [960, 540], fps: 30, duration: 4 }, () => {
  const s = studio({ world: { lighting: "studio", background: "#111926", ground: false } });
  s.plane("table", { size: [12,12], position: [0,0,0], castShadow: false, material: material.slate() });
  const dial = s.cylinder("dial", { radius: .45, height: .08, position: [0,.04,0],
    rotation: key([0,[0,0,0]], [4,[0,360,0]]), material: material.brushedBrass() });
  s.camera("main", { target: dial, fill: .68, elevation: 44, azimuth: key([0,-20], [4,20]) });
  const shot = s.frame();
  return shot.effect(wgsl`
fn image(uv: vec2f) -> vec4f {
    let picture = sw_color(uv);
    let part = ${shot.id(dial)}u;
    if (sw_id(uv) != part) { return picture; }
    let pin = sw_world(part, vec3f(.36, .04, 0.0));
    let mark = 1.0 - smoothstep(.015, .021, distance(sw_point(uv), pin));
    return picture + vec4f(mark * vec3f(1.0, .43, .12), 0.0);
}`);
});
```

- For the normal picture, simply `return s.render()`. Both `s.render(view)` and `s.frame(view)` accept `{ camera, engine, samples, transparent, hide }`. Use `{transparent:true}` when layering over another picture. For glass, scattering and true reflections use `engine:"pathtrace"`. Iterate with `sw check film.ts --realtime` then inspect actual traced frames.
- Helpers return the object's **path string**. Spaces use metres, +Y up and +Z toward the default front camera. Give a parent an explicit origin with `s.group("rotor",{position:[0,.5,0]})` and parent its parts by naming them `rotor/arm`, `rotor/pin`. Use `s.set(path, patch)` to edit, `s.add(path, {shape, ...})` for any native shape, `s.use(ops)` for generated operations and `s.settings({shots:[{at:0,camera:"wide"},{at:2,camera:"detail"}]})` for cuts on the same clock.
- Check `s.inspect().objects[path]` for native rest bounds, center, placement and motion flags. `s.inspect().issues` reports placement issues. Set render duration and fps on a standalone builder before inspecting dynamic simulations. Validate contacts and inspect neighboring frames separately.
- For labels use `text("Rotor", { follow: shot.follow(path), anchor:"bottom", offset:[0,-12] })` in `vector([...])`. Use a **shape path**, including its groups. A group itself has no pixels.
- `shot.picture` is the undistorted picture. `shot.beauty` and `shot.effect(kernel)` include the requested lens finish. `shot.mask(path)` is the visible white silhouette. `shot.ids`, `shot.depth` and `shot.pass("normals" | "albedo" | "roughness" | "metallic" | "uv" | "curvature" | "emission" | "properties")` reuse the native buffers. Normals are encoded as 0.5 + 0.5 times the world normal. These guides are center-sampled raster surfaces, including when the beauty is traced. Depth includes the automatic floor. IDs and material passes omit that floor. Use a named plane for a textured receiver.
- In `shot.effect`, call `sw_color(uv)`, `sw_id(uv)` (u32, zero background), `sw_depth(uv)` (forward metres), `sw_point(uv)` (nearest world point), `sw_eye()`, `sw_ray(uv)` (normalized), `sw_project(world)` (UV plus forward metres), `sw_size(id)` (local dimensions), `sw_center(id)` (object origin), or `sw_world(id,local)` (rigid local-to-world mapping). Only use valid nonzero IDs for lookups. Use a depth comparison for occlusion. The camera and object transforms come from the actual stage. No second geometry description is needed.
- For custom GPU passes, `shot.geometry(path)` returns the stage's original vertex and index buffers by material part, plus draw transforms, triangle count and optional instances. A vertex is two vec4f values holding position with U and normal with V. Indices are packed u32. Static meshes can already be in world coordinates. For deformations or instanced copies, `sw_point` follows the visible surface while `sw_world` follows the object transform.

### Editable native scenes and direction

A standalone `build.ops.ts` can use the same `studio()` calls and finish with `export default s.operations()`. Give this builder `s.settings({size:[960,540],fps:30,duration:4})` so the scene and film agree. Run the following commands on a new scene.

```sh
sw new build.scene.json
sw do build.scene.json -f build.ops.ts
sw direct build.scene.json --subject dial --lighting studio -o edits.json
```

In your film import `ops` from `"./build.ops.ts"` and use `const s = studio().use(ops).edits("./edits.json")`. Keep the original operations and apply the new edits once. For an existing native document, `frame("./build.scene.json")` from `scenewright/author` supplies the same passes.

### Procedural finishes

Run `sw examples show surfaces.ops.ts` to view all 28 samples. Use `material` from either `scenewright/scene` or `scenewright/author`. Settings include linear RGB `color`, `accent` for inclusions, `aggregateSize` and XZ `seams` in local metres, `roughness`, `weathering`, and `seed` to offset repeated patterns. Check close and wide frames.

| Surface | Functions |
|---|---|
| Ground and stone | concrete, asphalt, granite, terrazzo, slate, marble |
| Metal | brushedSteel, brushedBrass, paintedMetal, castIron, anodizedAluminum, patinatedCopper, gold |
| Manufactured | enamel, ceramic, porcelain, carbonFiber, rubber |
| Natural and fibre | wood, fabric, leather, cork, paper, wax |
| Transmissive | sapphireGlass, amberGlass, frostedGlass, acrylic |

For repeated objects, share one recipe with `const brass = s.material("brass", material.brushedBrass())`, then assign `material: brass`. Transmission, dispersion and volume scattering require path tracing.

## Films and compositing

Use a film when the output needs timed typography, media, sound, multiple composited views, custom GPU work or a captured environment. Keep an editable 3D scene in its document and read it with `world()`. Build a stage directly in TypeScript when a film needs procedural draw calls, scene-independent elements or custom animation hooks.

### Shader studies

Search the built-in collection with `sw studies cloud` or `sw studies brass --json`. The latter includes upstream preview URLs. Run `sw doc scenewright/studies` for options. The 1,000 full-frame studies run offline. A film can use one directly.

```ts
import { study, video } from "scenewright/std";
export default video({size:[960,540],fps:24,duration:3}, () =>
  study("example-patinated-brass", {speed:1, offset:0}));
```

Use `sw studies --source ID` for editable WGSL and `sw profile film.ts --frames 5` to measure cost. For a scene object, use a surface shader so that the scene lights it. Import `studyFinish` from `scenewright/studies` and set a metal material's `shader` to `studyFinish({patina:0.46, scale:0.03})`. For custom shading, `sw studies --functions noise` lists WGSL signatures. Prepend `shaderFunctions("curlNoise")` to the shader source and call `sk_curlNoise(p)` with a vec2f. Pass all function names together to include each once.

### The film contract

One entry file default-exports one `video({size:[width,height],fps,duration}, build)`. Width must be divisible by four, height even, duration in seconds and positive. The default frame rate is 30. For a 3-second film at 24 fps, the 72 output frames have indices 0 through 71. The last sample starts at 71/24 seconds.

The script runs once to build a graph. Construct nodes inside `build` in dependency order, then return the texture that shows the final picture. The GPU evaluates the graph for each frame. A TypeScript loop creates multiple nodes or pieces of data. Use signals, simulation steps or shader time for changes during playback. Give important nodes and visible items distinct, stable `id` values. `sw graph` shows which nodes contribute to the output. Disconnected textures can be skipped.

| Need | Where to look |
| --- | --- |
| Film nodes, 2D layout, effects and ordinary 3D helpers | Import from `scenewright/std`. Try `sw doc scenewright/std card`. |
| Core signatures such as `ImageOptions`, `ClipOptions`, `DrawOptions` | `sw doc scenewright ImageOptions`. Use the name with no parentheses. |
| A document as a texture | Import `world` from `scenewright/world`. Run `sw doc scenewright/world View`. |
| Specialized helpers | `sw doc scenewright/stage StageOptions`, `sw doc scenewright/trace passes`, `sw doc scenewright/face`, `sw doc scenewright/solid`, `sw doc scenewright/drive`, `sw doc scenewright/splat`, `sw doc scenewright/neural`. |
| Explicit scene, physics and deformation APIs | Import directly from `scenewright/scene`, `scenewright/particles`, `scenewright/character` or `scenewright/deformed`. The broad `sw doc scenewright/std` search includes modules outside the exports of `std`. |

Use relative imports with a `.ts` extension for local code. Asset paths are relative to the calling script. SW supplies the runtime. Use `readText("./data.json")` with `JSON.parse` for data and `log(value)` to print diagnostics. Don't assume Node, browser globals or npm packages are available. The runtime seeds `Math.random()` and freezes the clock for repeatable builds. Return textures or items from shared functions. A helper that calls `video()` prevents the entry file from making its own film.

**Complete file — `intro.ts`.** This title card uses a moving light field in linear RGB, then composites typeset text over it. No media is required.

<!-- sw-file intro.ts -->

```ts
import {
  column, fadeUp, image, over, place, text, vector, video, wgsl
} from "scenewright/std";

export default video({ size: [960, 540], fps: 24, duration: 3 }, () => {
  const wash = image(wgsl`
    struct Params { drift: f32 }
    fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
      let center = vec2f(0.73 + 0.12 * sin(t * p.drift), 0.32);
      let v = (uv - center) * vec2f(16.0 / 9.0, 1.0);
      let glow = exp(-4.0 * dot(v,v));
      return vec4f(vec3f(0.009,0.017,0.033) + glow * vec3f(0.01,0.13,0.16), 1.0);
    }`, { id: "wash", params: { drift: 1.2 } });

  const title = column([
    text("TIDE STUDY", { id: "series", color: "#8de6d0", size: 24, weight: 650 }),
    text("The quiet hour", { id: "title", color: "#fffaf1", size: 68, weight: 720 })
  ], { gap: 12, align: "left", ...fadeUp(0.15) });
  const ink = vector([place(title, "left", { margin: 72 })], { id: "ink" });
  return over(wash, ink, { id: "picture" });
});
```

```sh
mkdir -p out
sw check intro.ts
sw graph intro.ts
sw sheet intro.ts --times 0,0.3,1,2.95 -o out/intro-sheet.png
sw inspect intro.ts --at 1
sw frame intro.ts --node wash --at 1 -o out/under-title.png
sw render intro.ts -o out/intro.mp4
```

Look for a readable title after the entrance, consistent margins, subtle movement behind it and no clipping at its final position. If the checker reports a missing engine library for TypeScript, `SW_LIB` can point to the matching installed library folder containing `scenewright/index.ts`. The runtime embeds the library. If type checking is unavailable, `sw check intro.ts --no-types` still checks execution and rendering. Report the skipped check. A type error in the film itself should be fixed.

### Bringing an editable scene into a film

**Complete file — `titled.ts`.** Place it beside the opening example's `study.scene.json`. The shot uses the camera named `main`. Move the title to free space if the chosen view puts an object underneath it.

<!-- sw-file titled.ts -->

```ts
import { card, fadeUp, over, place, text, vector, video } from "scenewright/std";
import { world } from "scenewright/world";

export default video({ size: [960, 540], fps: 24, duration: 2 }, () => {
  const shot = world("./study.scene.json", { camera: "main", transparent: false });
  const plate = card(text("Study 01", { size: 26, color: "#ffffff" }),
    { padding: [18, 10], color: "#102132ed", radius: 8, ...fadeUp(0.1) });
  return over(shot, vector([place(plate, "top-left")]));
});
```

The enclosing film sets the output size, fps and duration. Match them to the intended action. By default `world()` leaves empty areas transparent. Use `transparent:false` to retain the scene background. To replace it, use `over(fit(picture("./sky.jpg"), "cover"), shot)` with the default transparent view. The plate contributes no lighting by itself. The 3D environment controls illumination and reflections.

For a particular view, use `{camera:"main"}` when that camera exists, or `{look:"top"}` for an inspection angle. Other view options include `engine:"pathtrace"`, `samples`, `clay`, `pass` and `hide:["room/ceiling"]`. A hidden group hides its descendants. Set film size in `video()`. The command-line `--size` and `--camera` overrides target scene inputs. A film can use `--scale 0.5` for a smaller preview without changing layout.

### Text, shapes and layout

Coordinates are video pixels from the top left, with Y down. Build items, lay them out, then turn the list into a transparent texture with `vector(items, {id:"labels"})`. Pass this texture to effects like `shadow` or `blur`. Use sRGB hex strings including optional final alpha for vector colors. To keyframe colors use `key([0,srgba("#153249")],[1,srgba("#298e89")])`.

- Inspect installed fonts with `sw fonts`. Use `font:loadFont("./Body.ttf")` for a supplied font. `text(value, {font,size,weight,color,maxWidth,lineHeight,letterSpacing,align})` wraps at `maxWidth`. Measure the actual string and style with `measure`, or use `layoutWords` for per-word boxes.
- Position an item's `anchor` at `at:[x,y]`. Named anchors include `"center"`, `"top"`, `"bottom-right"` and the other edges and corners. Animate `offset`, `scale`, `rotate` in degrees and `opacity`. Rotation and scale pivot about the anchor. To grow a bar upward use `anchor:"bottom"` and `scale:key([0,[1,0]],[0.8,[1,1],"outCubic"])`.
- Use `rect`, `ellipse`, `line` and `path` for geometry. A path takes SVG path data. Give shapes a `stroke:{color:"#ffffff",width:3}`, optionally `fill:false`, and animate `draw` from 0 to 1 to reveal an outline. Use `arrow(from,to,{bend:60})` for a curved connector.
- Layout helpers return copies. Keep the result of `place`, `below`, `above`, `leftOf` and `rightOf`. `place(item,"center",{in:boxOf(other)})` centers inside another box. The default safe margin is 5% of the shorter video dimension. Supply a margin in pixels or pass `in:safeArea(60)`.
- `row` and `column` accept `gap`, `align` and animation options. `group` moves children together. `childBoxes(group)` gives child rectangles for connectors. `card` wraps an item in a sized plate. `padding:[18,10]` is horizontal and vertical padding.
- For separate word entrances try `words("Wind over water",{size:52,each:i=>fadeUp(0.2+0.1*i)})`. For an animated number try `counter(0,98,{start:0.3,duration:1.5,format:v=>Math.round(v)+"%"})`. Ordinary text strings are fixed when the graph is built.

### Clocks, signals and edits

A `Signal` can be a constant, a numeric vector, a keyed signal or a sampled function. Use `key([0,0],[1,1,"outCubic"],[2,0,"inOutSine"])`. Easing belongs to the key at the **end** of each segment. Outside the keys, values hold. Include a zero before an entrance when the object should start hidden. Use `"step"` for a switch, `"spring"` for spring motion, a Bézier tuple for custom easing, or query `sw doc scenewright Ease`. Wrap a keyed signal in `loop(signal,"repeat")` or `loop(signal,"pingpong")`. For smooth procedurally calculated movement, `sampled(t=>[Math.cos(t),1,Math.sin(t)],{rate:60})` samples a fixed-width vector.

Spread `...fadeIn(0.2)`, `...fadeUp(0.4)`, `...pop(0.1)` or `...fadeInOut(0.2,2.8)` into item options. A later property in the same object overrides the preset's value.

A film's `scene(start,duration,build)` is a local clock. Within it, new nodes, keys, clip starts and kernel argument `t` count from zero. `timeScope` provides the lower-level scoping API. For an edit, let `sequenceTimes` calculate overlaps. Each transition belongs to the **incoming** segment. A non-cut transition defaults to half a second. `"fade"`, `"zoom"`, directional wipes and directional slides are available.

**Timing fragment.** Supply `introShot` and `detailShot` as functions returning textures. The second shot begins at 1.5 seconds and the sequence lasts 4.5 seconds. Create captions or music that cross the cut on the outer clock.

```ts
import { sequence, sequenceTimes, video, type SceneSpec } from "scenewright/std";

const parts: SceneSpec[] = [
  { duration: 2, build: introShot },
  { duration: 3, build: detailShot, transition: { type: "slide-left", duration: 0.5 } }
];
const times = sequenceTimes(parts);
export default video({ size: [960, 540], duration: times.duration }, () => sequence(parts));
```

### Footage, sound and effects

`probe("./take.mp4")` in a script returns media information, including duration, dimensions, fps and audio availability. `sw probe` in a shell traces a pixel through the graph. Use each in the appropriate context.

**Media fragment.** Within a six-second video callback, with the named assets present, trim six seconds from an interview and duck the backing track.

```ts
const take = clip("./take.mp4", { trim: [12, 18], volume: 0.85 });
const logo = inset(picture("./mark.png"), {
  at: [920, 40], anchor: "top-right", width: 110
});
audio("./music.m4a", {
  label: "music", loop: true, duration: 6, fadeOut: 0.5,
  volume: key([0, 0.32], [0.4, 0.13], [5.2, 0.13], [5.7, 0.32])
});
return over(fit(take, "cover"), logo);
```

- `clip` returns a texture with `start`, `end`, `duration` and `source`. Source `trim` is in seconds. Playback duration defaults to trimmed length divided by positive `speed`. Set `start` on the current clock. Specify a duration and `loop:true` to repeat. The default outside its window is transparent. `hold:true` keeps the final picture.
- Embedded audio plays automatically with a short `audioFade` at each edge. Use `muted:true` to supply a separate track. For freezes, ramps and reversal, keyframe `at` in source seconds and control sound separately. Explicitly mute the source when retiming the picture.
- `audio` accepts `start`, `trim`, `speed`, `duration`, `loop`, `volume`, `fadeIn`, `fadeOut` and `label`. Gain 0.5 is about −6 dB. Place speech in its local segment and continuous music at film level. Check `sw audio film.ts` for clipping, unintended gaps and overlapping sources.
- `picture` reads PNG, JPEG, WebP or linear Radiance HDR at the file's size. Use `data:true` for raw independent channels. Use `fit` with `"cover"` for cropping, `"contain"` to retain the entire picture, or `"stretch"` when distortion is intended. `inset` supports positioning, rounded corners and animation.
- `over(base,layer,{opacity})` composites alpha. `add(base,light,{strength})` adds radiance. `solid(rgb("#13202a"))` creates a background. `shadow(layer)` keeps the layer and its drop shadow. `blur(src,{radius})` uses video pixels. `fade(src,amount)` moves toward black. `transition(a,b,{type,progress})` mixes two shots by hand.
- For HDR effects, add light, optionally use `trails(src,{keep})` for persistence, then `bloom` and `tonemap`. A stage normally tone maps its output. Set `tonemap:false` on a stage when the final composite owns the display transform. Reapplying the transform can crush midtones. Composite ordinary display titles after this pass.

### Direct 3D in films

Use `stage(objects,options)` to turn a set of 3D objects into a texture. It uses meters, Y up, +Z toward the default camera and angles in degrees. Objects rest on the floor by default. `on:[x,z]` places a foot point, `position:[x,y,z]` places the bounding-box center. Set `pivot:"base"` for rotations or scaling around the bottom center. Placement helpers use rest poses. Keep the returned object for stage membership, camera targets and labels.

**Complete file — `elements/stand.ts`.** The declared dimensions refer to the entire assembled object. The element builder makes its own local geometry. A copy supplies placement and any custom properties such as `finish`.

<!-- sw-file elements/stand.ts -->

```ts
import { box, cylinder, element, onTopOf } from "scenewright/std";

export default element(
  { name: "stand", size: [0.32, 0.10, 0.24], about: "Low stand with a tinted top" },
  (o: { finish?: string }) => {
    const foot = cylinder({ radius: 0.09, height: 0.08, material: "metal" });
    const top = onTopOf(foot, box({
      size: [0.32, 0.02, 0.24], radius: 0.006, color: o.finish ?? "#265168"
    }));
    return [foot, top];
  }
);
```

**Complete file — `turn.ts`.** Place this entry one directory above `elements`. The element and the orb are separate objects. Camera movement reveals the relief of the top edge and the contact shadow.

<!-- sw-file turn.ts -->

```ts
import { key, onTopOf, orbit, sphere, stage, video } from "scenewright/std";
import stand from "./elements/stand.ts";

export default video({ size: [960, 540], fps: 24, duration: 3 }, () => {
  const base = stand({ id: "base", on: [0, 0] });
  const orb = onTopOf(base, sphere({
    id: "orb", radius: 0.083, material: "glossy", color: "#ee9855"
  }));
  return stage([base, orb], {
    id: "product", render: "pathtrace", samples: 24, shutter: 0.5,
    ground: { color: "#beb8a8", roughness: 0.58 }, backdrop: true,
    sun: { azimuth: -62, elevation: 29, size: 4, intensity: 2 },
    camera: orbit({ target: [base, orb], fill: 0.62, elevation: 15,
      azimuth: key([0, -35], [3, 27, "inOutSine"]), focus: orb, blur: 0.008 })
  });
});
```

```sh
sw check elements/stand.ts
sw sheet elements/stand.ts --times 0,1,2,3 -o out/stand.png
sw shape elements/stand.ts -o out/stand-shape.png
sw check turn.ts
sw sheet turn.ts --realtime -o out/turn-layout.png
sw frame turn.ts --at 1.5 --samples 12 -o out/turn-light.png
```

- Build an element centered horizontally at X = Z = 0, with feet at Y = 0 and its front toward +Z. The default size allowance is 5% plus 5 mm per dimension. `sw check` reports deviations. A standalone element plays as a four-second turntable. Check the front visually. Inspect the shape sheet for proportion, wavy zebra reflections and magenta backs of surfaces. `--reference side.png --view side` compares a silhouette against a high-contrast reference.
- `onTopOf(support,obj,{at:[dx,dz]})` stacks a piece. `beside(reference,obj,"right",{gap:0.02})` aligns neighbors. `bounds3(obj)` supplies minimum, maximum, size and center. `group3d` and elements weld static pieces into a unit with individual surface materials. Their child shader coordinates use the group center. Keep independently animated parts separate, or use a scene rig.
- Choose `box` with a radius and optional `soft` for rounded or stuffed shapes, `sphere`, `cylinder`, `cone`, `torus`, `sheet({size:[w,d],cells:128})` for a horizontal grid, or `lathe({profile:[[radius,height],...]})` for a turned form. Return down the inside for a hollow vessel. A film's `sheet()` builds a grid. The shell command `sw sheet` creates a contact sheet.
- `model("./object.glb",{height:0.8})` imports glTF/GLB geometry and base colors. Supply the real height in meters. Embedded texture maps and animations are ignored. Use `shape(customMesh({positions,indices}),options)` for your own triangles. Wind counterclockwise from outside and use the source bounding-box center for `position` to retain source coordinates.
- Keyframe `offset`, `rotate`, `scale` or `visible`. `growUp(t)` and `dropIn(t)` provide entrances. Use `instances:[{pos:[x,y,z],scale:1,yaw:20,tint:[1,0.9,0.8]}]` to repeat one geometry. `pos` adds to the object's position. `tint` multiplies in linear RGB. Use `paint(area(...),variants,options)` for deterministic scattering with weights, grouped movement and distance-based detail.

### Camera, lighting and stage materials

`orbit({target,fill,azimuth,elevation,fov})` frames one object or a list. Azimuth 0 faces the front, 90 looks from +X. When looking at an explicit or keyframed point, set `distance` in meters. `fov` is vertical. Focus can be an object, a distance or `focusPull([0,orb],[2,base])`. Choose `blur` as a fraction of frame height or set physical `aperture`, `sensorHeightMm` and `apertureBlades`.

Pin a label by putting a followed item directly in a `vector` and compositing it above the stage. For instance `text("A",{size:28,follow:{stage:shot,object:orb,at:"top"},anchor:"bottom",offset:[0,-12]})`. The object needs an ID. `callout("A",{stage:shot,object:orb,at:"right",to:[115,-60]})` creates a leader and plate. Check the full camera sweep for collisions or off-screen labels.

| Result | Stage controls |
| --- | --- |
| A shadow over a separate plate | Leave `ground` at its invisible shadow-catching default. `ground:false` removes it. A ground object sets visible floor properties. |
| Image-based lighting | `environment:environment(picture("./studio.hdr"))` supplies a panorama. Add a `sun` explicitly if needed. For the tracer, set `backdrop:true` to show the illumination environment. Use `ambient` for simple sky and ground fill. |
| Actual refraction, reflected geometry and bounce light | Set `render:"pathtrace"`. Use `material:"glass"`, a physical `ior` and a nearly white tint for a closed refractor. Control `samples`, `adaptive`, `bounces`, `denoise` and `clamp`. A nonzero `clamp` can reduce real highlights. Compare unclamped crops before lowering it. |
| Emitting geometry | `emissive:lightFor("#ffdfbc",{radius:0.04,distance:0.7})` computes linear emission for a sphere. For a panel use `area` in m². `glow` separately controls the image halo. |
| Atmosphere or timed rays | `fog:{density:0.04,radius:8,anisotropy:0.45}` gives bounded haze. A `fog_density(p:vec3f,t:f32) -> f32` hook scales density from 0 to 1. `shutter` and `rollingReadout` use frame intervals. The tracer also accepts `sensorResponse`, `sun.spectrum` and `caustics`. |
| Compositing passes | `stageDepth(shot)` returns view-axis depth in red in either renderer. `passes(shot)` on a traced stage exposes linear color, `guide` (normal and distance), `albedo` (base color and object index) and `motion` (pixel displacement and validity). Pass the original stage texture, before overlay effects. |

Set an object's `shader` to inline WGSL using the `wgsl` template tag or `load("./finish.wgsl")`. In `fn surface(pt: SurfacePoint, base: Surface) -> Surface`, initialize `var s = base;`, change a property such as `s.roughness` or `s.color`, then `return s;`. Use `pt.local` for patterns attached to the object, `pt.world` for environmental masks, `pt.uv` for surface coordinates and `pt.time` for animation. For a supplied stage image sheet, `scene_image(rect,uv)` samples a normalized rectangle. Hooks use shader constants and built-ins, without kernel `params`.

For real-time vertex motion define `fn displace(local:vec3f, normal:vec3f, uv:vec2f, t:f32) -> vec3f` and return the **new local position**. Provide sufficient subdivision and a corrected normal, or choose `normals:"flat"`. For animated instances, `fn scatter(pos:vec3f,t:f32) -> vec3f` returns the new position. The tracer rejects these two hooks. Use baked geometry, native scene displacement, morph targets or deformation caches when the shot must trace. Check `hardwareRays()` when budgeting large instance counts. The tracing code caps traced items at 256 in software and 200,000 with hardware ray queries.

### Joined solids and surface measurements

Use `scenewright/solid` for rounded unions, cuts and projections. Start with `block`, `ball`, `ellipsoid`, `capsule` or a closed, outward-wound `solidOf(meshOrObject)`. Combine with `union`, `subtract` and `intersect`. `blend` is a fillet distance in meters. `offset` grows or shrinks a form and `shell` gives it a wall thickness.

**Modeling fragment.** The cutter runs through the plate. Inspect the silhouette as you reduce the meshing cell size. The `solid` color node and a 3D solid have different types.

```ts
const plate = block([0, 0.03, 0], [0.32, 0.06, 0.24], 0.012);
const bore = capsule([0, -0.02, 0], [0, 0.08, 0], 0.035);
const cut = subtract(plate, [bore], { blend: 0.004 });
const mesh = solidMesh(cut, { cell: 0.002 });
const hit = surface(mesh).raycast([0.1, 0.2, 0], [0, -1, 0]);
```

Keep thin features at least a few cells wide or use separate surface meshes. `solidShape` preserves construction coordinates. `worldMesh` and `worldMeshes` capture static placed geometry. `surface(mesh)` also exposes `closest`, `inside` and `project(points,direction,lift)`. A missed projection leaves the point unchanged. `bake(mesh,{occluders,rays,reach})` replaces UVs with openness and signed curvature. Preserve original UVs separately if the part needs a decal. Use `checkShape(objects)` for open edges, winding, faceting and part penetration.

### Multi-camera action, faces and racing

Build continuous action once over the whole timeline. `cameras([[0,shotA],[2,shotB]])` makes frame-aligned cuts and marks them for motion checks. `lookFrom(eye,target,fov)` makes a shot from points or time functions. Use `sw review` at cuts, then render a particular shot with `--shot 2` (one-based).

- `scenewright/drive` supplies `oval({straight:220,radius:75,width:18,banking:8})` and `trackFrom(points,{width,banking})` for a closed XZ centerline. `track.at(s,lane)` uses meters along the route and meters left of center. `trackSurface(track)` creates its banked ribbon. `standStructure(track)` and `paint(stands(track),variants)` add trackside geometry and crowds.
- Inside `video()`, call `race(track,cars,events)` once. Each car has an `id`, `start:{s,lane}`, a `pace` in m/s or timed speed pairs, and a `rig` with `body`, `wheelbase`, `wheelTrack` and `wheelRadius`. Build a wheel-free centered body. Add an optional custom wheel with axle along X and its outer face toward +X. Inspect `sw doc scenewright/drive Rig` for dimensions, braking, power and lean. Use existing IDs in `pass`, `bump` and `skid`. Add `...r.objects` to the stage and cut between `chase(r,id)`, `trackside(r,id,{when:2})` and `onboard(r,id)`. Inspect lanes and lap order with `sw race film.ts`.
- `scenewright/face` supplies `morph(base,targets,weights,options)`. Each target is a same-vertex-order mesh or a function returning a vertex offset in meters. Keep neighboring displacements smooth. For speech, `lipsync(voice("./line.wav"),{start:0.3})` gives `open`, `wide`, `round` and `closed` weight signals. Supply the corresponding mesh targets and schedule `audio("./line.wav",{start:0.3})` separately. These estimates use loudness and brightness. They cannot recover exact phonemes. Use `blinks({every:3})` for a lid target and `gaze(eyePosition,t=>lookPoint,{saccades:1.5})` for eye rotation.

### GPU image kernels

Use `image` for one result per pixel, `buffer` to hold typed data across invocations, `compute` for parallel updates and `draw` to rasterize geometry. Start from the `wash` node in `intro.ts`. Bind every shader global and set every `Params` field by name. SW supplies the entry points, bind groups, samplers and standard functions. Leave the `@group`, `@binding`, `@compute`, `@vertex` and `@fragment` plumbing to SW.

**Filter fragment.** Given an earlier texture `src`, animate the border shading. Return linear, premultiplied RGBA. Keep alpha unchanged when multiplying RGB by this lighting factor.

```ts
const shaded = image(wgsl`
  struct Params { amount: f32 }
  var src: texture_2d<f32>;
  fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    let c = sample(src, uv);
    let d = uv - vec2f(0.5);
    let gain = 1.0 - p.amount * smoothstep(0.06, 0.45, dot(d,d));
    return vec4f(c.rgb * gain, c.a);
  }`, { bind: { src }, params: { amount: key([0,0],[1,0.24]) } });
```

- `uv` runs from top left (0,0) to bottom right (1,1). Use `sample` for smooth texture reads, `texel` for individual pixels and `sw.resolution` for logical pixel dimensions. Helpers include `PI`, `TAU`, `noise2`, `noise3`, `fbm2`, `curl2`, `luma`, `progress`, `srgb_to_linear` and `aces`. Use explicit casts such as `f32(i)`. Guard zero divisors and invalid roots.
- Set `scale` or explicit `size` to control allocation, `when:[from,to]` for a half-open activity interval and `format:"rgba16f"` for HDR (default). To read the preceding frame, declare a texture such as `var before: texture_2d<f32>;` and give `feedback:"before"`. Feedback begins transparent. To write several layers, return a struct of `vec4f` fields and select a secondary result with `layerOf(node,"fieldName")`.
- `samples:N` averages multiple passes. Seed randomness from the pixel, `sw.frame` and `sw.sample`. Read `sw.samples` since a preview can cap the count. `shutter` spreads samples in time. Animated `params` and live buffers follow the sampled times. For custom ray traversal, `sw doc scenewright traceMeshes` describes the packed hierarchy, triangle buffers and mesh offsets.

### Buffers, drawing and simulation

**Complete file — `dots.ts`.** One buffer holds 96 points. Each invocation updates its own point. The draw reads the same data using six vertices per instance. A rounded dot uses straight alpha from the fragment function. SW blends the fragments into a texture.

<!-- sw-file dots.ts -->

```ts
import { buffer, compute, draw, video, wgsl } from "scenewright/std";

export default video({ size: [960, 540], fps: 24, duration: 3 }, () => {
  const points = buffer(96, { id: "points" });
  const orbiters = wgsl`
    struct Dot { pos: vec2f }
    var<storage, read_write> points: array<Dot>;

    fn init(i: u32) {
      let a = TAU * f32(i) / f32(sw.count);
      let r = 135.0 + 58.0 * cos(5.0 * a);
      points[i].pos = vec2f(480.0, 270.0) + r * vec2f(cos(a), sin(a));
    }
    fn step(i: u32) {
      let center = vec2f(480.0, 270.0);
      let q = points[i].pos - center;
      let a = sw.dt * 0.7;
      points[i].pos = center + cos(a)*q + sin(a)*vec2f(-q.y, q.x);
    }
    struct V { @builtin(position) pos: vec4f, @location(0) corner: vec2f }
    fn vertex(i: u32, j: u32) -> V {
      let c = quad_corner(j);
      return V(px_to_clip(points[i].pos + 4.0*c), c);
    }
    fn fragment(v: V) -> vec4f {
      let a = 1.0 - smoothstep(0.72, 1.0, length(v.corner));
      return vec4f(0.18, 0.85, 0.67, a);
    }`;
  compute(orbiters, { id: "move", bind: { points }, substeps: 2 });
  return draw(orbiters, {
    id: "rings", bind: { points }, clear: [0.005, 0.016, 0.028, 1]
  });
});
```

```sh
sw check dots.ts
sw table dots.ts --node points --at 0 --rows 0-3
sw table dots.ts --node points --at 2 --distance-to 480,270:pos
sw sheet dots.ts --times 0,0.5,1,1.5,2,2.5 -o out/dots.png
```

The distances from the center should stay between approximately 77 and 193 pixels. If the shape expands with time, inspect the rotation update. If the table is correct but the image is blank, inspect vertex coordinates, visibility, alpha and the final graph output.

- Buffer element layouts follow the kernel declarations. Use `data` for initial rows, such as `[{pos:[20,40]}]`, or `live` for rows of signals. Uninitialized buffers begin at zero. Give `count` to compute or `instances` to draw when the first bound buffer's element count is wrong for that pass.
- Frame zero runs `init`. At frame N a stateful compute has run N times its substep count in steps. `sw.dt` is 1 / (fps × substeps). The optional `t` argument to `step` is the time being advanced to. Set `init:"step"` if that pass must also run on the initial frame.
- For a coupled solver, put ordered compute calls inside `simulate({substeps:8},()=>{ ... })`. That runs **all** enclosed stages once per substep. Standalone compute nodes each finish their own substeps before the next node. Use `repeat(4,()=>{ ... })` for iterations and `sw.iteration` for their zero-based index. `derive(()=>{ ... })` recomputes a temporary result from current inputs each frame.
- Parallel updates must avoid reading a neighbor that another invocation is writing. Read one buffer, write a second, then swap them for the next pass. Use atomics for shared counters and sort unordered per-cell lists before order-dependent sums. Check `sw table` for non-finite values, error growth and unexpected drift.
- `draw` supports triangles, lines and points, `blend` values `"alpha"`, `"add"`, `"opaque"`, explicit vertex counts, depth testing and face culling. Use `depth:true`, `msaa:4`, `cull:"back"` for solid triangle geometry. `into:firstDraw` shares an earlier target. `depthOf(firstDraw)` exposes depth. `color:false` makes a depth-only pass.
- To draw a custom solver's changing mesh in a real-time stage, use `simulated(verts,mesh,{bounds})`. Supply one `struct MeshVertex { pos_u: vec4f, normal_v: vec4f }` per mesh vertex, in world meters with UVs packed in W. The mesh supplies connectivity. Provide bounds covering the motion. A grid from `gridMesh([2,2],63)` needs 64 × 64 rows.

### Captured environments, neural functions and external assets

- `loadSplats("./room.ply",{rotate:[180,0,0],scale:1})` loads a Gaussian splat capture. Also accepts `.splat`. Check axes and scale before assuming a 180-degree turn is needed. `splatCloud(rows)` builds a cloud in code. Use an explicit camera, for example `orbit({target:[0,1,0],distance:4,azimuth:20})`.
- `splats(cloud,{camera})` draws the capture. `inSplats(cloud,objects,{camera,render:"pathtrace"})` combines it with 3D objects, depth occlusion and captured lighting. For lighting alone, use `environment(splatPanorama(cloud,{at:[0,1,0]}))`. Captures use the base color of each splat and omit view-dependent color.
- `loadNetwork("./net.json")` turns a small fully connected network into a shader. See `sw doc scenewright/neural NetworkSpec`. The JSON describes input count, optional Fourier encoding, layer widths and activations. Its `weights` file contains little-endian float32 values in layer order, each row-major matrix followed by that layer's biases. For a custom kernel include `net.wgsl`, call its named function and spread `net.bind` into `bind`.
- `neuralImage(net)` takes UV or UV plus time and produces gray, RGB or premultiplied RGBA. Specify `linear:true` for linear outputs. `neuralFilter(net,sources,{radius:1})` takes 27 RGB component values per source at radius one and outputs three channels. `residual:true` adds its prediction to the first source.
- `generate(provider,request)` invokes a separately configured program. `generatedPicture` wraps a returned image. Inspect `sw doc scenewright/neural generate` and the project's `scenewright.json` before use. The command receives paths to request JSON and the expected output. Use an authorized provider and explicit seed for reproducibility. Preserve `.scenewright/generated/`, which caches results by provider and request. `SW_OFFLINE=1` prevents uncached requests from launching the provider.

### Reusable packages

Place reusable code in `packages/badge/index.ts` with documented exports. Put an ordinary film that uses those exports in `packages/badge/tests/demo.ts`. Import by name, for example `import { badge } from "badge"`, from the containing project or its descendants.

**File `packages/badge/index.ts`**

<!-- sw-file packages/badge/index.ts -->

```ts
import { card, fadeUp, text } from "scenewright/std";

/** A labeled plate with a timed entrance. */
export function badge(label: string, start = 0) {
  return card(text(label, { size: 36, color: "#fdf8ed" }), {
    padding: [22, 12], radius: 8, color: "#126b64", ...fadeUp(start)
  });
}
```

**File `packages/badge/tests/demo.ts`**

<!-- sw-file packages/badge/tests/demo.ts -->

```ts
import { place, vector, video } from "scenewright/std";
import { badge } from "badge";

export default video({ size: [640, 360], fps: 24, duration: 2 }, () =>
  vector([place(badge("Tide study"), "center")])
);
```

**Manifest — `packages/badge/sw-package.json`.**

<!-- sw-file packages/badge/sw-package.json -->

```json
{
  "name": "badge",
  "version": "0.1.0",
  "main": "index.ts",
  "tests": [
    {"name":"entry","script":"tests/demo.ts","at":[0,0.4,1.5],"scale":0.5,"tolerance":0.004}
  ]
}
```

For a first baseline in a fresh package, run the following steps individually. The first frame is transparent. The later frames should show one centered label. Check the sheet before writing any golden files. Rasterized text can vary by platform and available fonts.

```sh
sw doc packages/badge
sw check packages/badge/tests/demo.ts --strict
sw sheet packages/badge/tests/demo.ts --times 0,0.4,1.5 --cols 3 --tile 320 -o out/baseline.png
sw test packages/badge --update
sw test packages/badge --only entry
```

The test stores three images in `packages/badge/golden/`. Keep those pictures and run `sw test packages/badge` after changes. Inspect differences before replacing an established baseline. Set `samples` in the test entry to bound tracer costs.

## Adaptive previews and motion diagnostics

Run a fast review as soon as a shot works. Use a complete scan before delivery when a missed transition, a flash or a loop seam would spoil the result. All three commands below accept films and native scenes. The first two write machine-readable JSON with `--json`. Save reports separately from the source.

```sh
sw preview film.ts --budget 3s --frames 12 -o preview.png --json > preview.json
sw critique film.ts --all --json -o issues.png > review.json
sw inspect-motion film.ts --around 1.2 --frames 7 -o close.png
```

Open the sheets. Check whether the action is readable on a phone, then inspect a consecutive strip at each suspicious time. Correct the cause in the original scene, animation or shader. Rerun the same analysis. Confirm fixes at delivery resolution.

- `preview` writes a sheet by default. `critique` produces the same diagnostics and writes a sheet only with `-o`. Both include endpoints, sample cut and scheduled impact neighborhoods, refine intervals with large picture changes and prioritize findings for the sheet. Pass `--at 0.4,1.2` for additional events in seconds. `--probes 48` sets the default maximum sample count. `--budget 3s` is a soft sampling budget after compilation, with at least three samples if available. A single frame or replay of simulation state can exceed it.
- `--all` checks every adjacent pair and triple. For a loop add `--loop` to compare the last-to-first jump with normal motion. Render a strip across the wrap as well. The check cannot prove velocity continuity. Intentional holds, cuts, white graphics and flashes may produce review notes. Declare shot cuts so the detector can exclude those transitions. The low-resolution review caps the long edge at 384 pixels and defaults to four samples per pixel for path tracing. Give `--samples N` for a different limit.
- The `sw.critique.v1` report includes `coverage` (sampled count, total, adjacent pairs and completeness), measured `frames`, `events`, `contacts`, `cuts`, `selected` indices and `diagnostics`. Findings include a frame range, time, evidence, a proposed edit and arguments for `inspect-motion`. `passed` means no hard error among the observations. It cannot certify unobserved frames or creative quality. `--strict` fails on nonfinite pixels, failed scheduled box contacts in a native document or a requested loop discontinuity. Inspect every review note even when the process exits successfully.
- Scheduled contact checks read the native document. If a film builds the scene in code, use `sw do` on the shared operations first. Use `auditMotion` for clearance between events. Use `sw direct` for camera and lighting changes.

### Restart a long render

`sw render film.ts -o final.mp4` automatically checkpoints exports of five seconds or longer in independent chunks of about two seconds. Run the same command again after interruption. The adjacent `final.mp4.sw-resume` directory holds complete chunks and a digest of the graph, input files, executable, renderer and quality settings. Corrupt, incomplete and changed chunks are rebuilt. Stateful simulation nodes replay earlier steps as needed. The final mux adds audio once and verifies video packet count and duration with FFprobe before replacing the requested MP4. Keep FFmpeg and FFprobe on PATH.

Use `--checkpoint-frames 30` to change the interval or force checkpoints for a shorter MP4. Use `--keep-checkpoints` to retain completed chunks for subsequent identical exports. Use `--no-checkpoint` for one continuous encode. Chunk boundaries can change compression. Preview scale, sample count and delivery quality are separate choices.

## Rendering and delivery

### Choose a rendering path

| Goal | What to run | What to judge |
|---|---|---|
| Check assembly | `sw view study.scene.json --looks front,right,top,persp --clay --size 960x540 -o out/assembly.png` | Proportions, unintended intersections, symmetry and contact |
| Check the shot | `sw sheet study.scene.json --realtime --count 6 --cols 3 --tile 320 -o out/timing.png` | Framing, staging and continuity |
| Isolate a surface | `sw view study.scene.json --camera main --at 1 --pass roughness -o out/rough.png` | Spatial variation, mapping, seams and values |
| Check light transport | `sw view study.scene.json --pathtrace --at 1 --samples 12 --size 960x540 -o out/light.png` | Emission, transmission, reflections, contact shadows and the read of forms |
| Time a representative segment | `sw render study.scene.json --pathtrace --fast --from 0.5 --to 1 --no-encode` | Frame cost and any compilation or memory errors during playback |
| Deliver animation | `sw render study.scene.json --pathtrace --quality high -o out/finished.mp4` | Play the actual encoded file, including the start, end and all cuts |

Use a single path-traced job at a time. Close a live preview that competes for the same GPU. Budget for the entire frame count and inspect the estimate from `sw check`. Compilation, denoising, animated geometry, texture residency, temporal history and encoding can change the cost. Time a short range with the intended settings before committing to a long render.

For scene documents, `--realtime` is useful for structure and timing. `--pathtrace` forces the tracer. In film scripts, choose tracing in the stage or scene source. `--fast` changes how traced stages render, using history across frames. Watch for softness, lag, trails and isolated bright dots, especially around reveals. Compare a short moving range against final quality. `--quality draft`, `final`, `high` and `hardware` control MP4 encoding. Encoder availability depends on the installation. `--no-encode` produces no movie.

### Diagnose quality before adding samples

- Record frame, camera, size, renderer, override state and settings. Establish the cleanest comparison first. Fix placement, UVs and exposure before adjusting denoising.
- In the scene `render` operation, increase `samples` for variance and `bounces` for paths that have to cross several interfaces or reflect repeatedly. A larger `--samples` cap alone cannot raise the authored sample count. Use `--size` for scene output dimensions and `--scale` for proportional texture scaling. Avoid combining them while measuring.
- `denoiseStrength` (0–4) controls filtering. `adaptiveThreshold` (0–1) controls adaptive sampling. `indirectClamp` (nonnegative) limits indirect highlights. Zero disables the corresponding feature. Compare one change at a time. Denoising can erase relief. Aggressive adaptation can miss small bright paths. Clamping can bias a glass or emissive scene darker.
- Use `--software-rays` to compare the WGSL traversal with hardware acceleration when diagnosing a ray intersection discrepancy. Keep all other settings fixed.
- Read `sw stats` at the graph output and at the earliest suspect node. Inspect the same pixel with `sw probe` and show the intermediate texture. A film can have a correct simulation buffer, a valid draw pass and a final composite that hides both.

```sh
sw stats intro.ts --at 1 --region 0,0,480,540 --json
sw probe intro.ts --at 1 --pixel 160,260 --stacks
sw frame intro.ts --node ink --frame 24 -o out/title-layer.png
sw inspect intro.ts --at 1 --all --json
sw profile intro.ts --frames 8
sw check intro.ts --strict
```

Compare `sw explain study.scene.json --camera main --at 1 --pixel 400,255` with the appropriate scene pass. It reports the rasterized material at that pixel before camera post-processing. A traced ray reflected in glass, a motion-blurred highlight or a distorted pixel can come from elsewhere. For a film, `sw probe` follows texture values in the graph.

### Linear images and compositing passes

```sh
sw view study.scene.json --at 1 --camera main --size 1920x1080 -o out/layers.exr
sw frame intro.ts --node wash --at 1 -o out/wash.exr
sw frame intro.ts --node wash --at 1 -o out/wash.pfm
```

`sw view` on a scene with an `.exr` output selects the native tracer and writes an uncompressed scanline OpenEXR. Its 19 float channels are grouped below. Apply your display transform once in the compositor. A PNG includes display processing. The linear scene beauty precedes display exposure, tone mapping, flat background color and lens post-processing. It includes optical depth of field, motion sampling and configured denoising.

| Channels | Interpretation |
|---|---|
| `R G B A` | Premultiplied scene-linear radiance, sRGB primaries, and coverage |
| `N.X N.Y N.Z` and `Z` | World shading normal and ray distance in meters. Zero distance on a miss, maximum 65504. |
| `albedo.R albedo.G albedo.B` | Linear first-hit surface color |
| `material.roughness material.metallic material.transmission material.ior` | Evaluated first-hit properties |
| `motion.X motion.Y motion.valid` | Pixel displacement from the previous frame and validity. Camera and rigid transforms only. A cut resets displacement. |
| `objectID` | Renderer index, 0 on a miss, 60000 for the implicit floor. Treat as frame data. Save a separate mapping to stable scene paths when needed. |

Auxiliary channels describe one pinhole hit at the nominal frame time, including the first interface on transparent objects. Edges can differ from the beauty. The GPU sources are half-float, so integer IDs above 2048 can lose precision even in a float file. `sw frame` on a film or an explicit texture node exports that node's own image. Its RGBA may already be display transformed. Choose the correct node before exporting.

## Live editing and exports

### Use a local session for repeated questions

From the project directory run `sw serve intro.ts --port 7878`. Leave it running and open `http://127.0.0.1:7878/`. Scrub, select a node, pick an item and inspect its source. Use `--scale 0.5` for smaller previews. A session tracks source, imported files and overrides. If a rebuild fails, the last working graph can remain on screen. Check the revision and error in `/api/state` before trusting a frame.

A second terminal can query the same session. Quote URLs containing `&`. Stop the server with Ctrl-C when finished.

```sh
curl -fsS 'http://127.0.0.1:7878/api/state'
curl -fsS 'http://127.0.0.1:7878/api/frame?t=1&format=png&node=wash' -o out/live.png
curl -fsS 'http://127.0.0.1:7878/api/inspect?t=1'
curl -fsS 'http://127.0.0.1:7878/api/pick?t=1&x=120&y=270'
```

Use `frame=N` instead of `t=SECONDS` for frame selection. Default images are JPEG. On a session serving `dots.ts`, query `/api/table?node=points&t=1` for a buffer. Subscribe to `/api/events` for server-sent rebuild events. Check the node list again after a rebuild. `POST /api/override` accepts JSON such as `{"id":"title","set":{"at":[120,300]}}`. This writes a persistent change. `{"id":"title","remove":true}` removes that ID's overrides.

### Keep a reversible adjustment separate from the script

```sh
sw override intro.ts
sw override intro.ts title 'color="#ffd166"'
sw frame intro.ts --at 1 -o out/adjusted.png
sw frame intro.ts --at 1 --no-overrides -o out/source.png
sw override intro.ts title color=null
```

An explicit stable `id` exposes editable values. List them first. A layer beside `intro.ts` named `intro.overrides.json` follows the script into future checks and renders. Use JSON literals and quote the whole assignment. A nested key such as `params.drift=0.4` on `wash` changes one parameter. Text and shapes expose placement, transforms and color, plus type-specific values such as font size or rectangle radius. 3D objects expose transforms, visibility and material settings. A stage can expose camera, lighting, exposure and samples. Use `overridable` for application-specific settings. Review warnings for IDs that no longer exist.

Setting a key to `null` removes that assignment. `sw override intro.ts title --remove` clears the ID and `sw override intro.ts --clear` clears the layer. Preserve any pre-existing choices when testing someone else's project. Include the active layer with delivery or deliberately incorporate the agreed values into source and verify the resulting frame.

### Interchange formats

```sh
sw export study.scene.json -o out/study.glb
sw export elements/stand.ts -o out/stand-model
sw web intro.ts --realtime -o out/web
```

- The scene GLB is a static snapshot at the start, with meshes in place and basic material data. Keep the SW scene and operations for animation, constraints, procedural recipes, custom shading and full appearance. Reopen the GLB in the destination tool to check scale, axes and materials.
- An element export writes `model.bin` and `model.json` to a directory. Keep both.
- The browser export is a WebGPU player, graph and data. Serve the folder over HTTP on localhost or a secure host. Text, shapes and footage use rendered images. Kernels and simulations run in the browser. Use `--realtime` for predictable previews. Browser tracing has a limited sample budget. The web player has no sound. Deliver a rendered movie if sound or exact native appearance matters.

## Command index

Each row gives the command after `sw`. Capital words stand for your input. Brackets denote an optional argument. `SCENE` ends in `.scene.json`. `SOURCE` generally accepts a scene or a film. Buffer, layout, race and audio reports require corresponding content. `PATH` means an object path inside a scene. For precise defaults and supported combinations use `sw help COMMAND` or `sw COMMAND --help`.

### Author, inspect and optimize scenes

| Command | Purpose and useful options |
|---|---|
| `new SCENE` | Create an empty document. `--force` replaces one. |
| `ops` | Print available operations with examples. |
| `do SCENE [OPS...]` | Apply inline JSON or `-f FILE`. `-f -` reads standard input. `--dry-run --json` previews the transaction. |
| `describe SCENE [PATH]` | Inspect facts and issues. Filter with `--tag TAG` or `--depth N`. Supports `--json`. |
| `measure SCENE A B` | Direction, distance, clearance and bounds overlap of two paths. Supports `--json`. |
| `log SCENE` | Read the batch history. Use `--json` for the operations. |
| `undo SCENE` | Reverse the last saved batch. |
| `analyze SCENE [PATH]` | Read compiled geometry counts, materials, attributes and field dependencies. |
| `query SCENE PATH --at 0,0.1,0.2` | Closest rest surface in world meters. |
| `sample SCENE PATH --points 12 --seed 9` | Seeded local positions, normals and UVs sampled over area. |
| `evaluate SCENE FIELD --at 0,0,0` | Evaluate in local space. Supply `--uv 0,0 --normal 0,1,0 --time 0` as needed. |
| `mesh SCENE PATH` | Inspect an editable cage. `--select JSON`, `--limit N` (0–128), `--preview NEW.png`. |
| `textures SCENE` | Report source dimensions, mips and residency. Model changes with `--limit 8192 --budget-mib 256`. |
| `explain SCENE --pixel 400,255` | Rasterized inputs at a pixel. Optional `--camera main --at 1`. |
| `verify SCENE -f SPEC` | Evaluate requirements, exit nonzero on violations. |
| `fit SCENE -f SPEC -o NEW.ops.json` | Find an edit and optionally save the candidate batch for review. |

### Render and diagnose

Common rendering flags where supported include `--scale 0.5`, `--samples 8`, `--fast`, `--realtime`, `--software-rays` and `--no-overrides`. Scene-specific choices include `--size 960x540`, `--pathtrace`, `--camera NAME`, `--clay`, `--hide pathA,pathB` (including descendants) and `--look` with `front`, `back`, `left`, `right`, `top` or `persp`. Use `--pass` with `normals`, `albedo`, `roughness`, `metallic`, `depth`, `uv`, `curvature` or `emission`. Remove all diagnostic and visibility overrides before final delivery unless they are intentional.

Commands marked **frame** accept `--at SECONDS` or `--frame INDEX` and optional `--node ID`. Times and pixel lists are comma-separated without spaces. Frame indices start at 0. Shot numbers start at 1.

| Command | Purpose and useful options |
|---|---|
| `check SOURCE` | Check compilation, kernels, sample frames and applicable layout and motion diagnostics. `--strict` fails on warnings. `--no-types` skips TypeScript checking. |
| `view SCENE` | Still or grid. `--at 1 --looks front,main,top,persp -o views.png`. Single scene camera for multilayer EXR. |
| `frame SOURCE` | **frame**. Write a texture with `-o FILE.png`, `.pfm` or `.exr`. |
| `direct SCENE` | `--subject PATH --lighting studio -o edits.json` or `-f brief.json --details`. |
| `preview SOURCE` | Adaptive sheet. `--budget 3s --probes 48 --frames 12 -o preview.png --json`. |
| `critique SOURCE` | Motion diagnostics. `--all --json`, optional `--loop --strict -o review.png`. |
| `sheet SOURCE` | `--count 8 --from 0 --to 2` or `--times 0,0.5,1`. Optional `--cols 3 --tile 320 --node ID -o sheet.png`. |
| `review SOURCE` | Strips around cuts and flagged motion. `--frames 7 --around 0.4 --tile 320 --limit 10 -o DIR`. |
| `render SOURCE` | `-o FILE.mp4`, `--quality final`, `--from T --to U` or `--shot N`. Use `--no-encode` for timing only. MP4 supports `--checkpoint-frames N`, `--keep-checkpoints` and `--no-checkpoint`. |
| `graph SOURCE` | List node IDs and source locations. Use `--json` for the compiled graph. |
| `inspect SOURCE` | **frame**. Inspect items, bounds and visibility. `--all` includes transparent items. Supports `--json`. |
| `stats SOURCE` | **frame**. Check brightness, contrast, clipping, nonfinite values and occupied bounds. `--region X,Y,W,H --json`. |
| `probe SOURCE --pixel X,Y` | **frame**. Report values through the texture graph. `--stacks` includes creation stacks. |
| `table SOURCE --node ID` | **frame**. Inspect buffer values and statistics. `--rows 0-3` or `--rows all`, `--distance-to 480,270:pos`, `--json`. |
| `profile SOURCE` | **frame**. Measure GPU milliseconds per node averaged over `--frames N`. |
| `race SOURCE` | Race positions, laps, lanes and speed at boundaries or `--times 0,1,2`. Supports `--json`. |
| `audio SOURCE` | Analyze loudness, silences and clipping. `-o mix.wav` saves the mix. |
| `fonts [FILTER]` | Find installed font families. |
| `shape ELEMENT` | Inspect element silhouettes, creases and gaps. `--reference FILE --view side --facet 20 -o shape.png`. Views are `front34`, `front`, `side`, `top`, `rear34` and `rear`. `--no-check` skips per-part checks. |

### Share, test and discover

| Command | Purpose and useful options |
|---|---|
| `serve SOURCE` | Local live viewport and HTTP API. `--port 7878`. |
| `override SCRIPT [ID] [VALUES...]` | Inspect or set persistent script adjustments. `--remove` drops one ID, `--clear` clears the layer. |
| `web SOURCE -o DIR` | WebGPU export. Use `--realtime` for stage previews. |
| `export INPUT -o DEST` | Scene to GLB, or element to a directory of model data. |
| `test PACKAGE` | Compare package golden frames. `--only NAME` restricts tests. `--update` replaces expected pictures, so review changes first. |
| `doc MODULE [NAME]` | Inspect an installed library module, package directory or TS file and optionally filter exported declarations. |
| `help [COMMAND]` | Show usage. `sw --version` reports the build's version string. |

## Troubleshooting

| Symptom | Check and repair |
|---|---|
| The CLI rejects a batch | Read the first failing operation and field. Compare `sw ops` and `sw doc scenewright/scene`. Check JSON quoting and units. Run a smaller dependency-complete batch with `--dry-run --json`. |
| The CLI succeeds but the result looks wrong | Read issues in the response. Inspect the affected paths and the camera. Compare bounds, contact points and an isolated clay view. Look for duplicate surfaces, inherited pivots and stale overrides. |
| A part floats despite `place.on` | A bounds plane can span a hole. Use `sw query` at contact and `sw measure` to compare bounds. Move the support or use a contact-aware simulation. |
| A selection changes after editing a recipe | Query the same `before` step again. Check revision, count and preview. Rebuild the predicate from features and adjacency. Never accept a changed selection by silently dropping its guards. |
| Motion leaves the four fixed views | Inspect `--looks front,right,top,persp --at 0` for structure, then `--camera main --at 1` and a sheet through the actual movement. Fixed looks can crop a moving object while the shot camera frames it correctly. |
| A spinning part slows or reverses | Compare adjacent frame phases and motion substeps. Reduce rotation per sample, increase cadence or change shutter duration. Distinguish pose interpolation from temporal aliasing in the movie. |
| An animation plays with the wrong easing | Check whether the signal belongs to a clip, a scene track or a film helper. Inspect the accepted easing vocabulary for that API and sample a midpoint. |
| Physics jitters, stretches or starts explosively | Check meters, mass, initial overlap and collider dimensions. Raise solver substeps for fast motion. Inspect contacts and strain before tuning damping. Regenerate caches after changing the source. |
| An image is blurry or an allocation fails | Compare `sw textures` with the file dimensions, priorities and actual device. Check the UV pass, repeat scale, mip footprint and mapping. Budget for intermediate targets as well as maps. |
| A traced render is dark or noisy | Check normals, exposure and light geometry. Compare a diffuse surface under the same light. Isolate transmission depth, roughness, path count, environment intensity, clamping and denoising separately. |
| A title or shader vanished | Inspect the graph with `sw graph intro.ts`, run `sw inspect intro.ts --all` and check the relevant `--node` frame. Check alpha, signal time, compositing order and the active override layer. |
| A server frame never changes | Inspect `/api/state` for build errors and confirm the source and port. Compare a fresh CLI frame. A failed rebuild can leave a previous revision visible. |
| A script works here but fails on a second machine | Compare actual features with `sw ops` and `sw doc`, filenames and case, relative assets, installed fonts, codecs, GPU limits and override files. Run from a clean project copy. |
| The movie differs from a verified still | Match frame number, shot selection, active overrides, size, quality mode, sample cap, time range and color transform. Check neighboring frames for temporal accumulation. Play the encoded segment and inspect the audio mix. |

### Handoff checklist

1. Keep the scene, ordered operation files, TS sources, relative media, dependencies, specs and any intended overrides together. Record which batches are alternatives. Include history if the next agent needs undo.
2. Record the installed build, exact render commands, cameras, times, FPS, dimensions, samples and seeds. Include reproducible checks and the expected measurements.
3. Save a four-view sheet, representative camera frames and a motion strip when relevant. Read the images and inspect the delivered file. Report warnings, unsupported effects, approximations and visible artifacts plainly.
4. Give the next agent a project-relative starting command, the path to edit and the test that protects the intended result. A useful instruction is “Run `sw verify study.scene.json -f study.verify.json`, edit the `glaze` material in a new batch and compare frame 24 with the previous still.”
