//! Operations: the only way a scene changes.
//!
//! An operation is a small JSON value, `{ "op": "add", "path": "table", "shape": { … } }`. It names
//! everything it touches — there is no selection, no active object, no mode to be in. A batch
//! applies whole or not at all: every operation is checked, the result is placed, and only then
//! does the document change. Nothing is renamed behind the author's back, and a wrong name fails
//! with the nearest right one.

use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{Map, Value};

use super::eval::{resolve, Affine, Resolved};
use super::{clean_path, err, explain_serde, hint, parent_of, within, Camera, Material, MaterialRef, Object, Render, Result, Scene, SceneError, Target, World};
use crate::graph::Signal;

/// The operations, as `sw ops` prints them. Kept beside the code that reads them.
pub const OPS_HELP: &str = r##"Operations change a scene. Each is one JSON object; a batch is a JSON array and applies whole or not at all.
`null` as a value removes that field. Paths name objects: "table/leg.1" is a child of "table" and moves with it.

Batch files use JSON or a TypeScript default export of operations (sw do FILE -f build.ops.ts).
See LANGUAGE.md for the field reference, inspection commands and end-to-end examples.

define    {"op":"define","name":"part","params":{"r":"length"},"shape":{"kind":"sphere","radius":"$r"}}
          {"op":"add","path":"example","definition":"part","params":{"r":{"mm":40}}}
          Definitions may include an objects map by relative path. Change params on the instance or redefine the source.
field     {"op":"field","name":"grain","expr":{"noise":{"mul":["position",40]}}}
          CPU geometry fields can query a target shape or path in local coordinates:
          {"op":"field","name":"distance","expr":{"surface":{"target":{"kind":"sphere","radius":1},"channel":"signedDistance"}}}
          {"op":"field","name":"falloff","expr":{"curve":{"target":[[0,0,0],[1,0,1]],"channel":"distance"}}}
          {"op":"material","name":"finish","channels":{"roughness":{"mix":[0.2,0.8,{"field":"grain"}]}}}
          {"op":"remove","field":"grain"} or {"op":"remove","definition":"part"} when unused.

add       {"op":"add", "path":"table/top", "shape":{"kind":"box","size":[1.6,0.05,0.8]}, "material":"oak", "position":[0,0.725,0]}
          A new object. Fails if the path is taken. Missing parents are made as groups. Fields:
            shape      box{size,radius,soft} · sphere{radius} · cylinder{radius,height,topRadius} · cone{radius,height}
                       torus{radius,tube} · plane{size:[w,d]} · lathe{profile:[[radius,height],…]} · model{src,height}
                       solid{tree,cell}   (tree: {"op":"subtract","from":{"op":"box","center":[0,0,0],"half":[.5,.5,.5]},"items":[{"op":"sphere","center":[0,.5,0],"radius":.4}]})
                         sphere{center,radius} · box{center,half,radius} · capsule{a,b,radius} · ellipsoid{center,radii} · union{items,blend}
                         intersect{items,blend} · subtract{from,items,blend} · offset{item,by} · shell{item,thickness}
                         turn{item,rotate,about,shift}: a part turned ([x,y,z] degrees about `about`) and moved
                         cell: the meshing grid, meters (default 1/120 of the largest side); detail thinner than two cells is lost
                       sheet{outline:[[x,z],…],fold,curl,twist,thickness}: a thin surface cut to an outline and bent — leaves,
                         petals, blades, pages. z runs along its length from the stem end; fold: degrees of V along it;
                         curl: degrees the length bends up (negative: droops); thickness 0 is a surface, above 0 a slab
                       tube{path:[[x,y,z],…],radius}: a round tube curving through the points — stems, cables, handles;
                         radius one number or one per point (tapering); straight:true for straight runs
                       mesh{positions:[[x,y,z],…],triangles:[[a,b,c],…],flat,uvs}: your own triangles
                       cage{positions,faces,cornerUvs,creases,weights,flat,ops}: indexed polygons. See GEOMETRY.md
                         {"kind":"cage","positions":[[0,0,0],[1,0,0],[1,1,0],[0,1,0]],"faces":[[0,1,2,3]],"ops":[{"op":"solidify","thickness":0.04},{"op":"round","width":0.01}]}
                         catmullClark{levels,linear} · crease{edges,clear} · loopCut{edge,at} · inset{faces,width,depth}
                         bridge{from,to,steps} · deleteFaces{faces} · round{width,segments} · mirror{normal,offset,weld}
                         solidify{thickness,offset,rimCrease} · lattice{grid,moves,bounds,selection} · select{name,field}
                         selectFeatures{name,from,boundary,creases,valence,minAngle,radius} · mapPoints{field,selection}
                         offset{by,selection} · relax{iterations,amount,selection,preserveVolume}
                       patch{control,degree,weights,knotsU,knotsV,steps,chordError,continueU,flip}: rational B-spline surface
                         {"kind":"patch","control":[[[0,0,0],[1,0,0]],[[0,1,0],[1,1,0.3]]],"steps":[16,16]}
                       isosurface{field,size,cells,level}: sample a scalar on a centered grid, values below level are inside
                       loft{sections:[{z,width,height,x?,y?,twist?},…],sides,profile,interpolation,steps,caps}
                       sweep{path:[[x,y,z],…],profile:[[x,y],…],up,caps}: carry a closed profile along a curve
                       geometry{source,modifiers}: e.g. {"kind":"geometry","source":{"kind":"plane","size":[2,2]},"modifiers":[{"op":"subdivide","levels":3},{"op":"displace","field":0.01}]}
                         select{name,field} · selectEdges{name,minAngle,boundary} · translate{by,selection}
                         transform{by,rotation,scale,pivot,selection} accepts fields · branch{paths} · choose{condition,then,otherwise}
                         {"op":"repeat","count":8,"mode":"copies","body":[{"op":"transform","by":[{"mul":[0.25,{"iteration":"index"}]},0,0]}]}
                         Use mode "iterate" for feedback or "trail" for successive copies. See GEOMETRY.md.
                         subdivide{levels,smooth,pixelSize} · smooth{iterations,amount,selection} · displace{field,amount,direction,selection}
                         extrude{by,field,cap} · bevel{width,minAngle,selection} (closed convex meshes only)
                         topology{ops,pairQuads,flat} runs cage edits on another shape
                         project{target,ray,bidirectional,maxDistance,requireHit,amount,offset,selection,uv,normals,weights}
                         {"op":"project","target":{"kind":"sphere","radius":1},"offset":0.01,"normals":true}
                       No shape: a group.
            instances  [{"pos":[0,0,0],"scale":1,"yaw":30,"tint":[1,0.8,0.6]}] or
                       {"surface":{"kind":"plane","size":[10,10]},"count":1000,"seed":42,"spacing":0.1,"scale":[0.8,1.2]}
                       {"curve":{"points":[[-1,0,0],[0,0,1],[1,0,0]],"interpolation":"cubic"},"count":24,"jitter":0.1}
            contacts [{"target":"next/tile","at":0.5,"tolerance":0.00001}] sharp box impacts in seconds/metres, checked by sw verify --contacts
            constraints [{"kind":"follow","target":"handle","offset":[0,0.04,0],"weight":1,"during":[0,2]}]
                        follow · aim · copyRotation · distance · limit · limitRotation · twoBone · path · roll
            deform      {kind:"morph",targets:{smile:{weight:1,deltas:[[3,[0,0.01,0]]]}}} or {kind:"cache",rate:24,frames:[…]}
            skin        {method:"dualQuaternion",rate:30,bones:[…],frames:[…]} · use bakeSkin from scenewright/character
            rig         {joints:[{name:"root",offset:[0,0,0]}],controls:{root:{rotation:[0,30,0]}}}
                        Optional clips, layers, IK and pose. set.rig patches controls by joint name. See CHARACTER.md.
            joint       {name:"hand",offset:[0,0,0.1]} follows a parent rig · rigBind:{} skins a child to its parent
            drivers    {"rotation":[0,{"mul":["time",180]},0]} · position, rotation, scale, visible over render.duration
            position   [x,y,z] of its origin (the center of its box) in its parent's space
            place      {"on":"table"} · {"on":"ground","at":[x,z]} · {"beside":"sofa","side":"left","gap":0.3}
                       Instead of position. A top-level object with neither rests on the ground at [0,0].
            rotation   [x,y,z] degrees · scale: n or [x,y,z] · visible: 0/1 · castShadow · tags:[…] · note:"…" · check:false
            material   a name (the scene's, or plastic matte metal chrome rubber glossy glass) or {base,color,roughness,metallic,emissive,transmission,translucency,ior,image,shader}
                       image: a .png/.jpg/.webp beside the scene — wood, stone, a label · imageSize: meters per repeat ·
                         imageMap: "box" (default, seamless on any shape) | "uv" (wrapped) · imageBump: meters of relief
                       translucency 0–1: light through a thin sheet lights its far side (leaves, petals, paper, shades)
                       scatter: meters light travels inside a closed body (0.004 fruit flesh, 0.01 wax, marble) — it glows from within
                       shader: WGSL "fn surface(pt: SurfacePoint, base: Surface) -> Surface { var s = base; …; return s; }" — a pattern from pt.local (meters, the object's own space);
                       helpers: noise3 fbm3(p, octaves) hash31 bump(normal, object_turn * gradient, strength) object_origin — see GUIDE.md "Patterns"
            color      "#rrggbb" — over the material's
          position, rotation, scale, visible and material numbers may be keyframes: {"keys":[[0,[0,0,0]],[2,[0,1,0],"outCubic"]]}

editMesh  {"op":"editMesh","path":"body","steps":[{"op":"select","name":"roof","domain":"face","where":{"normal":[0,1,0]},"expect":1},{"op":"extrude","from":"roof","distance":0.1,"as":"plinth"}]}
          Append named edits to a cage or insert before a named step with "before". Guard with "expectRevision" from sw mesh. See EDITMESH.md.
          {"op":"editMesh","path":"body","patch":{"plinth":{"distance":0.14}}}  Revise a named step and replay its dependents.
set       {"op":"set", "path":"table/top", "color":"#553311", "shape":{"size":[2,0.05,0.9]}}
          Change fields of an object; the rest stay. A shape without "kind" changes the existing shape's fields.
          Setting position drops place, and the other way round.

remove    {"op":"remove", "path":"table"}        the object and everything below it
          {"op":"remove", "material":"oak"} · {"op":"remove", "camera":"side"}

move      {"op":"move", "path":"lamp", "to":"desk/lamp"}
          Rename or re-parent, with everything below it. Whatever referred to it follows. It keeps its place in the world.

copy      {"op":"copy", "path":"chair", "to":"chair.2", "position":[1,0.45,0]}
          {"op":"copy", "path":"chair", "to":"chair.#", "count":5, "around":{"center":[0,0]}}      # is 2, 3, …: five more, in a ring
          {"op":"copy", "path":"post", "to":"post.#", "count":9, "step":[0.5,0,0]}                  a row
          A copy with everything below it. Other fields are set on the copy as with "set".

fill      {"op":"fill", "path":"glass/water", "container":"glass/body", "level":0.7}
          The liquid in a vessel made with "lathe": shaped from the vessel's own inside, a hair smaller, its surface
          climbing the wall at the edge. Water by default (clear, ior 1.33); other fields are set on it as with "set"
          ("color":"#f3d9a0" and "material":{…} for tea, oil, wine). level 0–1 · gap, meniscus in meters

settle    {"op":"settle", "paths":["orange.1","orange.2","orange.3"]}        ("path" for one; "drop":0.02 lifts it first)
          Let objects fall and come to rest where their shapes meet what is under them: fruit in a bowl, a knife
          across a board, one thing leaning on another. Put each roughly where it should end up, just above; they
          settle in the order given, each onto the ones before. The result is a plain position and rotation.

physics   A field of an object, set with "add" or "set" — not an op of its own:
          {"op":"set", "path":"ball", "physics":{}}                              a rigid body: falls, collides, slides, comes to rest
          {"op":"set", "path":"ball", "physics":{"mass":0.4, "bounce":0.6, "friction":0.3, "velocity":[2,0,0], "spin":[0,0,-360], "start":0.5}}
          A body is the object with everything below it, moving as one piece from where the scene puts it at t = 0.
          Everything else with a shape is collided with as it stands; a keyframed object pushes bodies out of its way.
          mass kg (default: its box at half the density of water) · bounce 0–1 (0.2) · friction 0–1 (0.5)
          velocity m/s and spin degrees/s at the start · start: seconds it is held before it is let go
          "body":"fixed" gives a still thing its own friction and bounce · "body":"none": nothing collides with it
          {"op":"world", "physics":{"gravity":[0,-9.81,0], "friction":0.5, "bounce":0.2}}      gravity; the ground's friction and bounce
          {"op":"set", "path":"ball", "physics":{"mass":1,"force":[2,0,0],"torque":[0,1,0],"linearDamping":0.2,"angularDamping":0.1,"ccd":true}}
          {"op":"world", "physics":{"iterations":24,"substeps":6,"maxTravel":0.003,"checkpointSeconds":0.5,
            "joints":[{"kind":"hinge","a":"arm","anchor":[0,2,0],"axis":[0,0,1],"limits":[-45,45],"motor":{"speed":30,"maxEffort":12}},
                      {"kind":"spring","a":"ball","b":"arm","length":0.25,"stiffness":250,"damping":8}]}}
          Joints: ball, weld, hinge, slider, distance, rope or spring. Omit b for the world. Points and axes in the initial
          world frame. Force, torque, motor speed and servo position accept keyframes. Joint release, breakForce and
          breakTorque detach links. Use layer 0–31 and mask bits on bodies to filter collisions. See PHYSICS.md.
          It runs over render.duration and is the same every time. `sw describe` says what each body does (what it hits,
          when and where it comes to rest); `sw sheet FILE` shows it. For a fast ball crossing a thin wall use ccd.
cloth     {"op":"set","path":"fabric","cloth":{"twoWay":true,"density":0.3,"pins":[{"edge":"zMin"}],"wind":[1,-1,0],"selfCollision":true}}
          On a sheet or triangulated surface. Optional colliders, damping, pressure, stretchCompliance, bendCompliance,
          areaCompliance and volumeCompliance for closed shells. Pins follow a target or use skin:true for rigged vertices.
          Set release in seconds to detach a pin.
bake      {"op":"bake", "at":3}        ("path"/"paths" for some bodies only)
          Keep the bodies where the physics has them at that moment, as plain positions and rotations, and remove their
          `physics`: for a still of things that fell where they fell (a spilled box, a pile), or to carry on by hand.

material  {"op":"material", "name":"oak", "base":"matte", "color":"#8a5a2b", "roughness":0.6}      make or change
          channels: {"height":{"mul":[0.0002,{"noise":{"mul":["position",400]}}]}} · local relief in meters, heightStep defaults to 0.0001
          mix: {a:"name", b:"name", weight:scalar field, mode:"parameters" or "lobes"} · opaque surfaces
          textures: {baseColor:"albedo.png",normal:"normal.png",orm:"packed.png"} · see TRANSPORT.md
          use <UDIM> in filenames with imageMap:"uv". Optional maxSize and priority on textures · sw textures FILE for memory cost
          displacement: {scale:0.006,pixelSize:3,levels:6} · raises real geometry using textures.height or a local scalar field
          channels: anisotropy · tangent · conductorEta · conductorK · absorption · abbe · filmNm · filmIor
          subsurface: channels {"scattering":[800,1200,1500],"absorption":[45,90,155],"scatterAnisotropy":0.6}
          coefficients in inverse meters, homogeneous at entry on a closed dielectric · omit scalar scatter
          measured channels: {"absorption":{"spectrum":[[400,18],[570,9],[680,4]]}} · linear values by wavelength in nm
          spectra also on scattering, color, emissive, conductorEta/K, ior, coatIor, filmIor · world.sun.spectrum for illuminants
          coat: {weight, roughness, ior} · a dielectric layer with its own roughness above an opaque base
camera    {"op":"camera", "name":"main", "target":"table", "azimuth":30, "elevation":20, "fill":0.7}
          or {"op":"camera","name":"door","position":[2,1.6,3],"lookAt":"table"}
          fov: vertical degrees (35) · distance: meters · blur: background blur as a share of the frame height (0.01 subtle, 0.03 clear, 0.05 strong)
          frameFill: 0.8 · fit moving targets, with optional zoomRate limit in degrees per second
          aperture: f-number · apertureBlades · focus: path or meters (keyframes allowed)
          cuts: [1,3.5] declares frame-aligned edits in the camera signals and resets tracking and light history
          sensorMm: [36,24] · focalLengthMm: 50 (or keys, replaces fov) · shutterSeconds: 0.01 · iso: 100 (optional relative exposure)
          rollingReadoutSeconds: top-to-bottom scan delay (0) · readoutBands: temporal resolution (32)
          target or lookAt: path, list of paths, point or keyed point · damping: seconds · targetOffset: [x,y,z] · travel: translation from position
world     {"op":"world", "lighting":"soft", "sun":{"azimuth":-40,"elevation":50,"intensity":1}, "ground":{"color":"#888888"}, "background":"#101418"}
          lighting: studio soft sunset night · sun{azimuth,elevation,intensity,color,size}: where the light comes FROM (azimuth as for cameras:
          0 front, 90 right); size in degrees softens shadows (path tracer) · ambient{sky,ground,intensity}: light from everywhere else
          environment: {field or shader or image, intensity, rotation, width, backdrop} · world-space incoming radiance
          volume: {scattering, absorption, radius, center, anisotropy, field or shader} · inverse metres, path tracer
          ground: true (shadows only) | false | {color,roughness,material} (a preset or a scene material) · fog{density,color} (path tracer)
render    {"op":"render", "size":[1920,1080], "engine":"pathtrace", "samples":64, "duration":4, "fps":30, "camera":"main"}
          shots: [{"at":0,"camera":"wide"},{"at":1,"camera":"detail"}] · named rigs in scene time, replaces camera
          textureBudgetMiB: 1 to 2048 for resident material pages (default 1024)
          denoiseStrength: 0 to 4 · adaptiveThreshold: 0 to 1 · indirectClamp: nonnegative · zero disables each
          sensorResponse: {"red":[[500,0],[620,1],[725,0]],"green":[[450,0],[540,1],[640,0]],"blue":[[370,0],[460,1],[520,0]]}
          caustics: {"radius":0.005,"photons":262144} · refracted sunlight on diffuse surfaces, radius in meters
          samples: light paths per pixel (64; 256–1024 for a clean final) · bounces (6; 16 by itself when the scene has glass)
          exposure: brightness multiplier (1) · shutter: motion blur, share of a frame (0)
          motionSubsteps: 1–32 · lens also accepts distortion, dispersion and balance [r,g,b]
          lens: {"vignette":0.3,"grain":0.1,"bloom":0.2} — darker corners, sensor grain, light bleeding round bright things (each 0–1)
"##;

const OP_NAMES: &[&str] = &["define", "field", "add", "set", "editMesh", "remove", "move", "copy", "fill", "settle", "bake", "material", "camera", "world", "render"];

/// The liquid that fills a vessel made by turning a profile, up to `level` (0–1 of its inside
/// height): the vessel's own inner wall, a hair smaller, with the surface climbing the glass at
/// its edge. Returns the liquid's profile and how far its middle is above the vessel's.
fn liquid(profile: &[[f64; 2]], level: f64, gap: f64, meniscus: f64) -> std::result::Result<(Vec<[f64; 2]>, f64), String> {
    // The inside is what comes after the rim: the highest point of the profile.
    let top = profile.iter().map(|p| p[1]).fold(f64::NEG_INFINITY, f64::max);
    let rim = profile.iter().rposition(|p| (p[1] - top).abs() < 1e-12).unwrap_or(0);
    let mut inside: Vec<[f64; 2]> = profile[rim..].iter().rev().copied().collect();
    // From the middle of the floor up the wall.
    if inside.len() < 2 || inside[0][0] > 1e-9 {
        return Err("it has no inside: a vessel's profile goes up its outside, over the rim and back down the inside to the middle ([[0,0],[r,0],[r,h],[r-wall,h],[r-wall,floor],[0,floor]])".into());
    }
    let floor = inside.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min);
    if top - floor < 1e-6 {
        return Err("its inside has no depth".into());
    }
    let surface = floor + (top - floor) * level;
    let mut out: Vec<[f64; 2]> = Vec::new();
    inside.dedup();
    for w in inside.windows(2) {
        let (a, b) = (w[0], w[1]);
        out.push([(a[0] - gap).max(0.0), a[1].max(floor + gap).min(surface)]);
        if b[1] >= surface && a[1] < surface {
            // The wall crosses the surface here.
            let t = (surface - a[1]) / (b[1] - a[1]);
            let r = a[0] + (b[0] - a[0]) * t - gap;
            // The surface climbs the wall and flattens within a few millimeters of it.
            let reach = (meniscus * 3.0).min(r * 0.6);
            out.push([r, surface + meniscus]);
            if meniscus > 0.0 {
                out.push([r - reach * 0.25, surface + meniscus * 0.4]);
                out.push([r - reach * 0.6, surface + meniscus * 0.1]);
                out.push([r - reach, surface]);
            }
            out.push([0.0, surface]);
            break;
        }
    }
    if out.last().map(|p| p[0]) != Some(0.0) {
        return Err("the level is above its rim".into());
    }
    out[0] = [0.0, floor + gap];
    out.dedup();
    let mid = |ps: &[[f64; 2]]| {
        let (lo, hi) = (ps.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min), ps.iter().map(|p| p[1]).fold(f64::NEG_INFINITY, f64::max));
        (lo + hi) / 2.0
    };
    let rise = mid(&out) - mid(profile);
    Ok((out, rise))
}

/// What a batch did.
#[derive(Debug)]
pub struct Applied {
    pub scene: Scene,
    pub resolved: Resolved,
    /// Object paths that were made or changed, in order.
    pub touched: Vec<String>,
    /// Things done that were not asked for in so many words ("made group \"table\"").
    pub notes: Vec<String>,
    /// Paths that no longer exist.
    pub removed: Vec<String>,
}

fn take_str(map: &mut Map<String, Value>, key: &str, what: &str) -> Result<String> {
    match map.remove(key) {
        Some(Value::String(s)) => Ok(s),
        Some(other) => err(format!("{what}: `{key}` must be text, got {other}")),
        None => err(format!("{what}: needs `{key}`")),
    }
}

/// A value of type T with some of its fields replaced (`null` removes one).
fn patched<T: Serialize + DeserializeOwned>(old: &T, patch: Map<String, Value>) -> Result<T> {
    let mut value = serde_json::to_value(old).expect("serializable");
    let map = value.as_object_mut().expect("a struct");
    for (k, v) in patch {
        if v.is_null() {
            map.remove(&k);
        } else {
            map.insert(k, v);
        }
    }
    serde_json::from_value(value).map_err(|e| SceneError(explain_serde(&e.to_string())))
}

fn patch_object(old: &Object, mut patch: Map<String, Value>) -> Result<Object> {
    let mut original;
    let old=if old.driven || old.rig_sampled || old.shape_source.is_some() || old.definition.is_some() {
        original=old.clone();
        original.clear_samples();
        if let Some(s)=original.shape_source.take(){original.shape=Some(s);}
        if original.defined_shape{original.shape=None;}
        &original
    }else{old};
    if let (Some(rig), Some(Value::Object(update))) = (&old.rig, patch.get_mut("rig")) {
        super::skin::rig::patch(rig, update);
    }
    // A shape given without its kind changes the shape that is there.
    if let Some(Value::Object(new_shape)) = patch.get("shape") {
        if !new_shape.contains_key("kind") {
            let Some(shape) = &old.shape else {
                return err("`shape` needs a \"kind\" (box, sphere, cylinder, cone, torus, plane, lathe, model, solid): this object has no shape to change");
            };
            let mut merged = serde_json::to_value(shape).expect("serializable");
            for (k, v) in new_shape.clone() {
                if v.is_null() {
                    merged.as_object_mut().expect("a shape").remove(&k);
                } else {
                    merged[k] = v;
                }
            }
            patch.insert("shape".into(), merged);
        }
    }
    // One way of saying where it is at a time.
    let gives = |k: &str| patch.get(k).is_some_and(|v| !v.is_null());
    if gives("position") && !gives("place") {
        patch.insert("place".into(), Value::Null);
    } else if gives("place") && !gives("position") {
        patch.insert("position".into(), Value::Null);
    }
    patched(old, patch)
}

impl Scene {
    /// Inspect the editable cage in authored local coordinates before finishing operations.
    pub fn inspect_mesh(&self,path:&str,selector:Option<&Value>,limit:usize)->Result<Value>{
        self.inspect_mesh_preview(path, selector, limit, false).map(|q| q.0)
    }
    /// Optionally draw the same validated selection, unaffected by pagination.
    pub fn inspect_mesh_preview(&self,path:&str,selector:Option<&Value>,limit:usize,draw:bool)
        ->Result<(Value,Option<image::RgbImage>)>{
        let path=clean_path(path)?;
        let obj=self.object(&path)?;
        let Some(super::Shape::Cage(cage))=&obj.shape else {return err(format!("{path}: sw mesh needs a cage shape"))};
        let (mut info,preview)=cage.inspect_with_preview(selector,limit,draw).map_err(|e|SceneError(format!("{path}: {e}")))?;
        info["path"]=Value::String(path);
        info["editable"]=Value::Bool(!obj.generated&&!obj.defined_shape);
        Ok((info,preview))
    }
}

struct Batch {
    scene: Scene,
    touched: Vec<String>,
    notes: Vec<String>,
    removed: Vec<String>,
}

impl Batch {
    fn touch(&mut self, path: &str) {
        if !self.touched.iter().any(|p| p == path) {
            self.touched.push(path.to_string());
        }
    }

    /// Make the groups a new path needs above it.
    fn ensure_parents(&mut self, path: &str) {
        let mut missing = Vec::new();
        let mut at = parent_of(path);
        while let Some(p) = at {
            if self.scene.objects.contains_key(p) {
                break;
            }
            missing.push(p.to_string());
            at = parent_of(p);
        }
        for p in missing.into_iter().rev() {
            self.notes.push(format!("made group \"{p}\" (it did not exist)"));
            // A group made in passing sits at its parent's origin, not "on the ground": its children say where they are.
            self.scene.objects.insert(p.clone(), Object { position: Some(Signal::Const(crate::graph::Value::Vec(vec![0.0, 0.0, 0.0]))), ..Object::default() });
            self.touch(&p);
        }
    }

    fn free(&self, path: &str, verb: &str) -> Result<()> {
        if self.scene.objects.contains_key(path) {
            return err(format!("\"{path}\" already exists. Use \"set\" to change it, or {verb} under another name (nothing is renamed for you)"));
        }
        Ok(())
    }

    /// Every reference to `from` (or below it) now points at `to`.
    fn repoint(&mut self, from: &str, to: &str) {
        let fix = |name: &mut String| {
            if within(name, from) {
                *name = format!("{to}{}", &name[from.len()..]);
            }
        };
        for obj in self.scene.objects.values_mut() {
            for c in &mut obj.constraints { c.rewrite(&fix); }
            for c in &mut obj.contacts { fix(&mut c.target); }
            if let Some(c) = &mut obj.cloth { c.rewrite(&fix); }
            if let Some(p) = &mut obj.place {
                p.on.iter_mut().for_each(&fix);
                p.beside.iter_mut().for_each(&fix);
            }
        }
        if let Some(p) = &mut self.scene.world.physics {
            for joint in &mut p.joints {
                fix(&mut joint.a);
                joint.b.iter_mut().for_each(&fix);
            }
        }
        for cam in self.scene.cameras.values_mut() {
            if let Some(super::Focus::Path(path)) = &mut cam.focus { fix(path); }
            for t in [&mut cam.target, &mut cam.look_at].into_iter().flatten() {
                match t {
                    Target::Path(p) => fix(p),
                    Target::Paths(ps) => ps.iter_mut().for_each(&fix),
                    Target::Point(_) | Target::Animated(_) => {}
                }
            }
        }
    }

    fn detach_joints(&mut self, paths: &[String]) {
        if let Some(p) = &mut self.scene.world.physics {
            let before = p.joints.len();
            p.joints.retain(|j| !paths.contains(&j.a) && j.b.as_ref().is_none_or(|b| !paths.contains(b)));
            let count = before - p.joints.len();
            if count > 0 {
                self.notes.push(format!("removed {count} attached physics joint{}", if count==1 {""} else {"s"}));
            }
        }
    }

    fn apply(&mut self, op: &Value) -> Result<()> {
        let Some(map) = op.as_object() else {
            return err(format!("an operation is a JSON object like {{\"op\":\"add\",\"path\":\"table\",…}}, got {op}"));
        };
        let mut map = map.clone();
        let name = match map.remove("op") {
            Some(Value::String(s)) => s,
            _ => return err(format!("the operation has no \"op\": one of {}", OP_NAMES.join(", "))),
        };
        // Some operations resolve the intermediate scene. A freshly added or patched
        // instance set needs its generated rows even if there are no named definitions.
        if matches!(name.as_str(), "move" | "copy" | "remove" | "settle" | "bake" | "fill")
            && (!self.scene.definitions.is_empty() || !self.scene.fields.is_empty()
                || self.scene.objects.values().any(|o| o.rig.is_some() || !o.drivers.is_empty() || (o.instances.is_some() && o.rows.is_none())))
        {
            super::program::compile(&mut self.scene)?;
        }
        if matches!(name.as_str(),"set"|"editMesh"|"remove"|"move"|"settle"|"bake"|"copy"){
            for key in map.get("path").into_iter().chain(map.get("paths").and_then(|v|v.as_array()).into_iter().flatten()){
                if let Some(p)=key.as_str().and_then(|v|clean_path(v).ok()) {
                    if self.scene.objects.get(&p).is_some_and(|o|o.generated){
                        return err(format!("{p} is generated. Change the definition or its instance parameters"));
                    }
                }
            }
        }
        match name.as_str() {
            "define" | "field" => {
                let key=take_str(&mut map, "name", &name)?;
                if key.trim().is_empty(){return err("a name cannot be blank");}
                if name=="field" {
                    let expr=map.remove("expr").ok_or_else(||SceneError("field needs expr".into()))?;
                    if !map.is_empty(){return err("field expects name and expr");}
                    self.scene.fields.insert(key.clone(),expr);
                } else {
                    let def=serde_json::from_value(Value::Object(map)).map_err(|e|SceneError(format!("definition {key}: {e}")))?;
                    self.scene.definitions.insert(key.clone(),def);
                }
                self.notes.push(format!("{name} {key}"));
            }
            "add" => {
                let path = clean_path(&take_str(&mut map, "path", "add")?)?;
                self.free(&path, "add it")?;
                self.ensure_parents(&path);
                let obj = patch_object(&Object::default(), map).map_err(|e| SceneError(format!("add \"{path}\": {}", e.0)))?;
                self.scene.objects.insert(path.clone(), obj);
                self.touch(&path);
            }
            "editMesh" => {
                let path=clean_path(&take_str(&mut map,"path","editMesh")?)?;
                let before=map.contains_key("before").then(||take_str(&mut map,"before","editMesh")).transpose()?;
                let expected=map.contains_key("expectRevision").then(||take_str(&mut map,"expectRevision","editMesh")).transpose()?;
                let patch=map.remove("patch");
                let steps=match map.remove("steps"){
                    Some(Value::Array(v)) if !v.is_empty()=>v,
                    None if patch.is_some() && before.is_none()=>Vec::new(),
                    _=>return err("editMesh needs a nonempty steps array or a feature patch")
                };
                if !map.is_empty(){return err("editMesh takes path, steps or patch and optional before and expectRevision")}
                let old=self.scene.object(&path)?;
                if old.defined_shape {return err(format!("{path} uses a definition. Edit its source cage or parameters"))}
                let Some(super::Shape::Cage(source))=old.shape_source.as_ref().or(old.shape.as_ref()) else {
                    return err(format!("{path}: editMesh needs a cage shape"));
                };
                let mut updated=source.clone();
                let mut compiled=super::Shape::Cage(source.clone());
                super::program::bind(&mut compiled,&self.scene.fields)?;
                let super::Shape::Cage(current)=compiled else {unreachable!()};
                let revision=current.mesh_revision();
                if let Some(expected)=expected {
                    if expected!=revision{return err(format!("{path}: stale mesh revision {expected:?}, current {revision:?}. Inspect with sw mesh and retry"));}
                }
                let n=steps.len()+patch.as_ref().and_then(Value::as_object).map_or(0,Map::len);
                if let Some(changes)=patch{updated.patch_steps(changes).map_err(SceneError)?;}
                if !steps.is_empty(){updated.append_steps(steps,before.as_deref()).map_err(SceneError)?;}
                let mut bound=super::Shape::Cage(updated.clone());
                super::program::bind(&mut bound,&self.scene.fields)?;
                let super::Shape::Cage(cage)=bound else {unreachable!()};
                // Fail at the named edit, even if a later batch operation removes this object.
                let info=cage.inspect_mesh(None,0).map_err(|e| SceneError(format!("{path}: {e}")))?;
                self.notes.push(format!("{path}: {n} mesh step(s), {} vertices, {} faces, revision {}", info["topology"]["vertices"],info["topology"]["faces"],cage.mesh_revision()));
                let obj=self.scene.objects.get_mut(&path).unwrap();
                obj.shape_source=None;
                obj.shape=Some(super::Shape::Cage(updated));
                self.touch(&path);
            }
            "set" => {
                let path = clean_path(&take_str(&mut map, "path", "set")?)?;
                let old = self.scene.object(&path).map_err(|e| SceneError(format!("set: {}", e.0)))?.clone();
                if map.is_empty() {
                    return err(format!("set \"{path}\": nothing to set; give fields, e.g. {{\"op\":\"set\",\"path\":\"{path}\",\"color\":\"#335577\"}}"));
                }
                let had_place = old.place.is_some();
                let obj = patch_object(&old, map).map_err(|e| SceneError(format!("set \"{path}\": {}", e.0)))?;
                if had_place && obj.place.is_none() && obj.position.is_some() {
                    self.notes.push(format!("\"{path}\" now has a position; its `place` was dropped"));
                }
                self.scene.objects.insert(path.clone(), obj);
                self.touch(&path);
            }
            "remove" => {
                for key in ["definition","field"]{
                    if let Some(v)=map.get(key).and_then(Value::as_str){
                        if map.len()!=1{return err("remove one thing at a time");}
                        let gone=if key=="definition"{self.scene.definitions.remove(v).is_some()}else{self.scene.fields.remove(v).is_some()};
                        if !gone{return err(format!("no {key} named {v:?}"));}
                        return Ok(());
                    }
                }
                if let Some(Value::String(m)) = map.get("material") {
                    if self.scene.materials.remove(m).is_none() {
                        return err(format!("remove: no material \"{m}\"{}", hint(m, self.scene.materials.keys().map(String::as_str))));
                    }
                    let users: Vec<&str> = self.scene.objects.iter().filter(|(_, o)| matches!(&o.material, Some(MaterialRef::Name(n)) if n == m)).map(|(p, _)| p.as_str()).collect();
                    if !users.is_empty() {
                        return err(format!("remove: material \"{m}\" is used by {}. Give them another material first", list(&users)));
                    }
                    return Ok(());
                }
                if let Some(Value::String(c)) = map.get("camera") {
                    if self.scene.cameras.remove(c).is_none() {
                        return err(format!("remove: no camera \"{c}\"{}", hint(c, self.scene.cameras.keys().map(String::as_str))));
                    }
                    if self.scene.render.camera.as_deref() == Some(c) {
                        self.scene.render.camera = None;
                        self.notes.push(format!("render.camera was \"{c}\"; it is now unset"));
                    }
                    return Ok(());
                }
                let path = clean_path(&take_str(&mut map, "path", "remove")?)?;
                self.scene.object(&path).map_err(|e| SceneError(format!("remove: {}", e.0)))?;
                // What leaned on it stays where it is.
                let resolved = resolve(&self.scene)?;
                let leaning: Vec<String> = self
                    .scene
                    .objects
                    .iter()
                    .filter(|(p, o)| !within(p, &path) && o.place.as_ref().is_some_and(|pl| pl.on.as_deref().or(pl.beside.as_deref()).is_some_and(|t| within(t, &path))))
                    .map(|(p, _)| p.clone())
                    .collect();
                for p in leaning {
                    let at = resolved.nodes[&p].position;
                    let obj = self.scene.objects.get_mut(&p).expect("listed");
                    obj.place = None;
                    obj.position = Some(Signal::Const(crate::graph::Value::Vec(at.to_vec())));
                    self.notes.push(format!("\"{p}\" was placed against \"{path}\"; it keeps its position {} and now stands on nothing", fmt3(at)));
                    self.touch(&p);
                }
                for cam in self.scene.cameras.values_mut() {
                    if matches!(&cam.focus, Some(super::Focus::Path(p)) if within(p, &path)) { cam.focus = None; }
                    for t in [&mut cam.target, &mut cam.look_at].into_iter().flatten() {
                        let gone = match t {
                            Target::Path(p) => within(p, &path),
                            Target::Paths(ps) => {
                                ps.retain(|p| !within(p, &path));
                                ps.is_empty()
                            }
                            Target::Point(_) | Target::Animated(_) => false,
                        };
                        if gone {
                            let c = resolved.nodes.get(&path).and_then(|n| n.tree).map(|b| b.center()).unwrap_or([0.0; 3]);
                            *t = Target::Point(c);
                        }
                    }
                }
                let gone: Vec<String> = self.scene.subtree(&path).map(str::to_string).collect();
                self.detach_joints(&gone);
                for p in &gone {
                    self.scene.objects.remove(p);
                    self.touched.retain(|t| t != p);
                }
                self.removed.extend(gone);
            }
            "move" => {
                let path = clean_path(&take_str(&mut map, "path", "move")?)?;
                let to = clean_path(&take_str(&mut map, "to", "move")?)?;
                self.scene.object(&path).map_err(|e| SceneError(format!("move: {}", e.0)))?;
                if within(&to, &path) {
                    return err(format!("move: \"{to}\" is {} \"{path}\"", if to == path { "the same as" } else { "inside" }));
                }
                self.free(&to, "move it")?;
                // It keeps its place in the world: its position is re-expressed in the new parent's space.
                let before = resolve(&self.scene)?;
                let world = before.nodes[&path].world;
                self.ensure_parents(&to);
                let moved: Vec<(String, Object)> = self.scene.subtree(&path).map(str::to_string).collect::<Vec<_>>().into_iter().map(|p| (format!("{to}{}", &p[path.len()..]), self.scene.objects.remove(&p).expect("listed"))).collect();
                for (p, o) in moved {
                    self.scene.objects.insert(p, o);
                }
                self.repoint(&path, &to);
                if parent_of(&path) != parent_of(&to) {
                    let parent_world = match parent_of(&to) {
                        Some(p) => resolve_partial(&self.scene, p)?,
                        None => Affine::IDENTITY,
                    };
                    let local = parent_world.inverse().ok_or_else(|| SceneError(format!("move: the new parent of \"{to}\" has a scale of 0")))?.then(&world);
                    let (rot, scale, exact) = local.decompose();
                    let obj = self.scene.objects.get_mut(&to).expect("just moved");
                    if [&obj.position, &obj.rotation, &obj.scale].iter().any(|s| s.as_ref().is_some_and(|s| s.is_animated())) {
                        self.notes.push(format!("\"{to}\" is keyframed: its keys are now read in its new parent's space, so it may have moved"));
                    } else {
                        let v = |a: [f64; 3]| Some(Signal::Const(crate::graph::Value::Vec(a.iter().map(|x| round(*x)).collect())));
                        obj.place = None;
                        obj.position = v(local.t);
                        obj.rotation = if rot.iter().all(|a| a.abs() < 1e-9) { None } else { v(rot) };
                        obj.scale = if scale.iter().all(|s| (s - 1.0).abs() < 1e-9) { None } else { v(scale) };
                        if !exact {
                            self.notes.push(format!("\"{to}\" could not keep its exact shape under its new parent (the parent is scaled unevenly and turned); check it"));
                        }
                    }
                }
                self.removed.extend(std::iter::once(path.clone()));
                self.touch(&to);
            }
            "copy" => {
                let path = clean_path(&take_str(&mut map, "path", "copy")?)?;
                let to = take_str(&mut map, "to", "copy")?;
                self.scene.object(&path).map_err(|e| SceneError(format!("copy: {}", e.0)))?;
                let count = match map.remove("count") {
                    None => 1,
                    Some(v) => v.as_u64().filter(|n| (1..=10_000).contains(n)).ok_or_else(|| SceneError(format!("copy: `count` is how many copies to make, 1 to 10000, got {v}")))? as usize,
                };
                let step: Option<[f64; 3]> = match map.remove("step") {
                    None => None,
                    Some(v) => Some(serde_json::from_value(v).map_err(|_| SceneError("copy: `step` is [dx, dy, dz] meters between one copy and the next".into()))?),
                };
                let around = match map.remove("around") {
                    None => None,
                    Some(v) => {
                        #[derive(serde::Deserialize)]
                        #[serde(deny_unknown_fields)]
                        struct Around {
                            center: [f64; 2],
                            step: Option<f64>,
                        }
                        let a: Around = serde_json::from_value(v).map_err(|e| SceneError(format!("copy: `around` is {{\"center\":[x,z]}} with an optional \"step\" in degrees ({})", explain_serde(&e.to_string()))))?;
                        Some((a.center, a.step.unwrap_or(360.0 / (count as f64 + 1.0))))
                    }
                };
                if step.is_some() && around.is_some() {
                    return err("copy: give `step` (a row) or `around` (a ring), not both");
                }
                if count > 1 && !to.contains('#') {
                    return err(format!("copy: with `count`, put # in `to` where the number goes: \"{to}.#\" makes {to}.2, {to}.3, …"));
                }
                let spread = step.is_some() || around.is_some();
                let joints: Vec<_> = self.scene.world.physics.iter().flat_map(|p| &p.joints)
                    .filter(|j| within(&j.a, &path) && j.b.as_ref().is_none_or(|b| within(b, &path)))
                    .cloned().collect();
                let undo = if joints.is_empty() { None } else { Some(resolve_partial(&self.scene, &path)?.inverse()
                    .ok_or_else(|| SceneError(format!("copy: cannot transform joints on the zero-scale group {path}")))?) };
                let resolved = if spread { Some(resolve(&self.scene)?) } else { None };
                let source: Vec<(String, Object)> = self.scene.subtree(&path).map(|p| (p.to_string(), self.scene.objects[p].clone())).collect();
                for i in 1..=count {
                    let name = clean_path(&to.replace('#', &(i + 1).to_string()))?;
                    if within(&name, &path) {
                        return err(format!("copy: \"{name}\" is inside \"{path}\"; copy it to a path of its own"));
                    }
                    self.free(&name, "copy it")?;
                    self.ensure_parents(&name);
                    for (p, o) in &source {
                        let mut copy = o.clone();
                        if let Some(c) = &mut copy.cloth {
                            c.rewrite(|p| if within(p, &path) { *p = format!("{name}{}", &p[path.len()..]); });
                        }
                        for c in &mut copy.contacts {
                            if within(&c.target, &path) { c.target = format!("{name}{}", &c.target[path.len()..]); }
                        }
                        for c in &mut copy.constraints {
                            c.rewrite(|target| {
                                if within(target, &path) {
                                    *target = format!("{name}{}", &target[path.len()..]);
                                }
                            });
                        }
                        self.scene.objects.insert(format!("{name}{}", &p[path.len()..]), copy);
                    }
                    let mut root = self.scene.objects[&name].clone();
                    if let Some(resolved) = &resolved {
                        if parent_of(&name) != parent_of(&path) {
                            return err(format!("copy: with `step` or `around`, copies stay beside the original (under \"{}\")", parent_of(&path).unwrap_or("the top level")));
                        }
                        if [&root.position, &root.rotation].iter().any(|s| s.as_ref().is_some_and(|s| s.is_animated())) {
                            return err(format!("copy: \"{path}\" is keyframed; `step` and `around` need a still object"));
                        }
                        let at = resolved.nodes[&path].position;
                        let mut rot = root.rotation.as_ref().map(|s| s.eval(0.0)).unwrap_or(vec![0.0; 3]);
                        let pos = match (step, around) {
                            (Some(s), _) => [at[0] + s[0] * i as f64, at[1] + s[1] * i as f64, at[2] + s[2] * i as f64],
                            (_, Some((c, deg))) => {
                                // Around the vertical line through `center`, turning the copy with it.
                                let a = (deg * i as f64).to_radians();
                                let (dx, dz) = (at[0] - c[0], at[2] - c[1]);
                                rot[1] += deg * i as f64;
                                [c[0] + dx * a.cos() + dz * a.sin(), at[1], c[1] - dx * a.sin() + dz * a.cos()]
                            }
                            _ => at,
                        };
                        root.place = None;
                        root.position = Some(Signal::Const(crate::graph::Value::Vec(pos.iter().map(|x| round(*x)).collect())));
                        if rot.iter().any(|r| r.abs() > 1e-9) {
                            root.rotation = Some(Signal::Const(crate::graph::Value::Vec(rot.iter().map(|x| round(*x)).collect())));
                        }
                    }
                    if !map.is_empty() {
                        root = patch_object(&root, map.clone()).map_err(|e| SceneError(format!("copy \"{name}\": {}", e.0)))?;
                    }
                    self.scene.objects.insert(name.clone(), root);
                    if let Some(undo) = &undo {
                        let transform = resolve_partial(&self.scene, &name)?.then(undo);
                        let remap = |p: &str| format!("{name}{}", &p[path.len()..]);
                        for mut j in joints.iter().cloned() {
                            j.a = remap(&j.a);
                            j.b = j.b.as_deref().map(remap);
                            j.anchor = j.anchor.map(|p| transform.apply(p));
                            j.anchor_b = j.anchor_b.map(|p| transform.apply(p));
                            j.axis = j.axis.map(|a| super::settle::mv(&transform.m,a));
                            self.scene.world.physics.as_mut().expect("copied joints").joints.push(j);
                        }
                    }
                    self.touch(&name);
                }
            }
            "settle" => {
                if let Some((p,_)) = self.scene.objects.iter().find(|(_,o)| o.rows.is_some()
                    && !o.visible.as_ref().is_some_and(|v| v.scalar(0.) <= 0.)) {
                    return err(format!("settle cannot use instance set {p} as a collider. Use explicit copies or settle before adding the set"));
                }
                let mut paths: Vec<String> = match (map.remove("path"), map.remove("paths")) {
                    (Some(Value::String(p)), None) => vec![p],
                    (None, Some(Value::Array(a))) if !a.is_empty() && a.iter().all(|v| v.is_string()) => a.iter().map(|v| v.as_str().unwrap_or_default().to_string()).collect(),
                    _ => return err("settle: give `path` (one object) or `paths` (several, settled in that order)"),
                };
                let lift = match map.remove("drop") {
                    None => 0.0,
                    Some(v) => v.as_f64().filter(|d| (0.0..=10.0).contains(d)).ok_or_else(|| SceneError(format!("settle: `drop` is meters to lift it before letting go, 0 to 10, got {v}")))?,
                };
                if let Some(k) = map.keys().next() {
                    return err(format!("settle: unknown field \"{k}\"{}", hint(k, ["path", "paths", "drop"])));
                }
                for p in paths.iter_mut() {
                    *p = clean_path(p)?;
                    self.scene.object(p).map_err(|e| SceneError(format!("settle: {}", e.0)))?;
                }
                for path in paths {
                    if [&self.scene.objects[&path].position, &self.scene.objects[&path].rotation].iter().any(|s| s.as_ref().is_some_and(|s| s.is_animated())) {
                        return err(format!("settle: \"{path}\" is keyframed; only a still object can be settled"));
                    }
                    let mut resolved = resolve(&self.scene)?;
                    if lift > 0.0 {
                        // Lifted in the world, whatever its parent's turn.
                        let up = Affine { m: Affine::IDENTITY.m, t: [0.0, lift, 0.0] };
                        for (name, node) in resolved.nodes.iter_mut().filter(|(n, _)| within(n, &path)) {
                            node.world = up.then(&node.world);
                            node.own = node.own.map(|b| b.moved([0.0, lift, 0.0]));
                            node.tree = node.tree.map(|b| b.moved([0.0, lift, 0.0]));
                            let _ = name;
                        }
                    }
                    let done = super::settle::settle(&self.scene, &resolved, &path)?;
                    let parent = match parent_of(&path) {
                        Some(p) => resolved.nodes[p].world,
                        None => Affine::IDENTITY,
                    };
                    let local = parent.inverse().ok_or_else(|| SceneError(format!("settle: the parent of \"{path}\" has a scale of 0")))?.then(&done.world);
                    let (rot, _, _) = local.decompose();
                    let v = |a: [f64; 3]| Some(Signal::Const(crate::graph::Value::Vec(a.iter().map(|x| (x * 1e5).round() / 1e5 + 0.0).collect())));
                    let obj = self.scene.objects.get_mut(&path).expect("checked");
                    obj.place = None;
                    obj.position = v(local.t);
                    obj.rotation = if rot.iter().all(|a| a.abs() < 1e-6) { None } else { v(rot) };
                    let on = if done.rests_on.is_empty() { "nothing".to_string() } else { done.rests_on.iter().map(|n| format!("\"{n}\"")).collect::<Vec<_>>().join(", ") };
                    self.notes.push(format!(
                        "\"{path}\" settled: fell {}, turned {:.0}°, rests on {on}{}",
                        super::report::length(done.fell - lift),
                        done.turned,
                        if done.still { "" } else { " — still moving when time ran out (8 s): it may be rolling or balanced on an edge; look at it" }
                    ));
                    self.touch(&path);
                }
            }
            "bake" => {
                let at = match map.remove("at") {
                    None if self.scene.render.duration() > 0.0 => self.scene.render.duration(),
                    None => return err("bake: give `at`, the moment (seconds) at which the bodies are kept as they stand"),
                    Some(v) => v.as_f64().filter(|t| (0.0..=600.0).contains(t)).ok_or_else(|| SceneError(format!("bake: `at` is seconds, 0 to 600, got {v}")))?,
                };
                let only: Option<Vec<String>> = match (map.remove("path"), map.remove("paths")) {
                    (None, None) => None,
                    (Some(Value::String(p)), None) => Some(vec![clean_path(&p)?]),
                    (None, Some(Value::Array(a))) if !a.is_empty() && a.iter().all(|v| v.is_string()) => Some(a.iter().map(|v| clean_path(v.as_str().unwrap_or_default())).collect::<Result<_>>()?),
                    _ => return err("bake: `path` is one body, `paths` several; leave both out for every body"),
                };
                if let Some(k) = map.keys().next() {
                    return err(format!("bake: unknown field \"{k}\"{}", hint(k, ["at", "path", "paths"])));
                }
                let resolved = resolve(&self.scene)?;
                let bodies: Vec<String> = self.scene.objects.iter().filter(|(_, o)| o.physics.as_ref().is_some_and(|p| p.is_body())).map(|(p, _)| p.clone()).collect();
                if let Some(missing) = only.iter().flatten().find(|p| !bodies.contains(p)) {
                    self.scene.object(missing).map_err(|e| SceneError(format!("bake: {}", e.0)))?;
                    return err(format!("bake: \"{missing}\" is not a physics body (it has no `physics`, or is fixed)"));
                }
                if bodies.is_empty() {
                    return err("bake: the scene has no physics bodies. Give an object `\"physics\":{}` first");
                }
                let done = super::physics::baked(&self.scene, &resolved, at).ok_or_else(|| SceneError("bake: the physics could not be run".into()))?;
                let mut kept = 0;
                let mut detached = Vec::new();
                for path in bodies.iter().filter(|p| only.as_ref().map(|o| o.contains(p)).unwrap_or(true)) {
                    let Some(about) = done.about(path, at) else { continue };
                    let parent = match parent_of(path) {
                        Some(p) => resolved.nodes[p].world,
                        None => Affine::IDENTITY,
                    };
                    let local = parent.inverse().ok_or_else(|| SceneError(format!("bake: the parent of \"{path}\" has a scale of 0")))?.then(&about.then(&resolved.nodes[path].world));
                    let (rot, _, _) = local.decompose();
                    let v = |a: [f64; 3]| Some(Signal::Const(crate::graph::Value::Vec(a.iter().map(|x| (x * 1e5).round() / 1e5 + 0.0).collect())));
                    let obj = self.scene.objects.get_mut(path).expect("listed");
                    obj.place = None;
                    obj.position = v(local.t);
                    obj.rotation = if rot.iter().all(|a| a.abs() < 1e-6) { None } else { v(rot) };
                    obj.physics = None;
                    detached.push(path.clone());
                    kept += 1;
                    self.touch(path);
                }
                self.detach_joints(&detached);
                let moving: Vec<&str> = done.facts.iter().filter(|f| f.rest_at.is_none_or(|t| t > at) && only.as_ref().map(|o| o.contains(&f.path)).unwrap_or(true)).map(|f| f.path.as_str()).collect();
                self.notes.push(format!(
                    "{kept} bod{} kept as {} at {at} s; {} `physics` is removed, so {} still now{}",
                    if kept == 1 { "y" } else { "ies" },
                    if kept == 1 { "it stands" } else { "they stand" },
                    if kept == 1 { "its" } else { "their" },
                    if kept == 1 { "it is" } else { "they are" },
                    if moving.is_empty() { String::new() } else { format!(" — {} had not come to rest by then: a later `at` may look more settled", moving.iter().map(|m| format!("\"{m}\"")).collect::<Vec<_>>().join(", ")) }
                ));
            }
            "fill" => {
                let path = clean_path(&take_str(&mut map, "path", "fill")?)?;
                let vessel = clean_path(&take_str(&mut map, "container", "fill")?)?;
                let number = |map: &mut Map<String, Value>, key: &str, default: f64, lo: f64, hi: f64, what: &str| -> Result<f64> {
                    match map.remove(key) {
                        None => Ok(default),
                        Some(v) => v.as_f64().filter(|x| *x >= lo && *x <= hi).ok_or_else(|| SceneError(format!("fill: `{key}` is {what}, got {v}"))),
                    }
                };
                let level = number(&mut map, "level", 0.7, 0.02, 1.0, "how full, 0.02 to 1 of the inside height")?;
                let gap = number(&mut map, "gap", 0.0003, 0.0, 0.01, "meters between the liquid and the vessel, 0 to 0.01")?;
                let meniscus = number(&mut map, "meniscus", 0.0012, 0.0, 0.01, "meters the surface climbs the wall, 0 to 0.01")?;
                let held = self.scene.object(&vessel).map_err(|e| SceneError(format!("fill: {}", e.0)))?.clone();
                let Some(super::Shape::Lathe { profile }) = &held.shape else {
                    return err(format!("fill: \"{vessel}\" is not a lathe. A vessel that can be filled is made by turning a profile (shape kind \"lathe\")"));
                };
                if parent_of(&path) != parent_of(&vessel) {
                    return err(format!("fill: put the liquid beside its vessel (under \"{}\"), so the two move together", parent_of(&vessel).unwrap_or("the top level")));
                }
                if held.rotation.as_ref().is_some_and(|r| r.is_animated() || r.eval(0.0).iter().enumerate().any(|(k, a)| k != 1 && a.abs() > 1e-9)) {
                    return err(format!("fill: \"{vessel}\" is tipped; a liquid's surface is level. Fill it upright (turn the group both are in, if the whole thing leans)"));
                }
                let (shape, rise) = liquid(profile, level, gap, meniscus).map_err(|e| SceneError(format!("fill: \"{vessel}\": {e}")))?;
                self.free(&path, "fill")?;
                let at = resolve(&self.scene)?.nodes[&vessel].position;
                let tall = held.scale.as_ref().map(|s| s.eval(0.0)).map(|v| if v.len() == 3 { v[1] } else { v[0] }).unwrap_or(1.0);
                let mut obj = Object {
                    shape: Some(super::Shape::Lathe { profile: shape.iter().map(|p| [round(p[0]), round(p[1])]).collect() }),
                    position: Some(Signal::Const(crate::graph::Value::Vec(vec![round(at[0]), round(at[1] + rise * tall), round(at[2])]))),
                    scale: held.scale.clone(),
                    material: Some(MaterialRef::Inline(Material { base: Some("glass".into()), color: Some(Value::String("#ffffff".into())), ior: Some(1.33), ..Material::default() })),
                    ..Object::default()
                };
                if !map.is_empty() {
                    obj = patch_object(&obj, map).map_err(|e| SceneError(format!("fill \"{path}\": {}", e.0)))?;
                }
                self.scene.objects.insert(path.clone(), obj);
                self.touch(&path);
            }
            "material" => {
                let name = take_str(&mut map, "name", "material")?;
                let old = self.scene.materials.get(&name).cloned().unwrap_or_default();
                let m: Material = patched(&old, map).map_err(|e| SceneError(format!("material \"{name}\": {}", e.0)))?;
                self.scene.materials.insert(name.clone(), m);
                let users: Vec<String> = self.scene.objects.iter().filter(|(_, o)| matches!(&o.material, Some(MaterialRef::Name(n)) if *n == name)).map(|(p, _)| p.clone()).collect();
                if !users.is_empty() {
                    self.notes.push(format!("material \"{name}\" is on {}", list(&users.iter().map(String::as_str).collect::<Vec<_>>())));
                }
            }
            "camera" => {
                let name = take_str(&mut map, "name", "camera")?;
                let old = self.scene.cameras.get(&name).cloned().unwrap_or_default();
                // One way of saying where it is: switching form drops the other form's fields.
                let gives = |k: &str| map.get(k).is_some_and(|v| !v.is_null());
                if gives("position") || gives("lookAt") {
                    for k in ["target", "azimuth", "elevation", "distance", "fill"] {
                        map.entry(k).or_insert(Value::Null);
                    }
                } else if ["target", "azimuth", "elevation", "distance", "fill"].iter().any(|k| gives(k)) {
                    for k in ["position", "lookAt", "travel"] {
                        map.entry(k).or_insert(Value::Null);
                    }
                }
                if map.get("fov").is_some_and(|v| !v.is_null()) { map.entry("focalLengthMm").or_insert(Value::Null); }
                if map.get("focalLengthMm").is_some_and(|v| !v.is_null()) { map.entry("fov").or_insert(Value::Null); }
                let cam: Camera = patched(&old, map).map_err(|e| SceneError(format!("camera \"{name}\": {}", e.0)))?;
                self.scene.cameras.insert(name, cam);
            }
            "world" => {
                let w: World = patched(&self.scene.world, map).map_err(|e| SceneError(format!("world: {}", e.0)))?;
                self.scene.world = w;
            }
            "render" => {
                if map.get("camera").is_some_and(|v| !v.is_null()) { map.entry("shots").or_insert(serde_json::json!([])); }
                if map.get("shots").and_then(Value::as_array).is_some_and(|a| !a.is_empty()) { map.entry("camera").or_insert(Value::Null); }
                let r: Render = patched(&self.scene.render, map).map_err(|e| SceneError(format!("render: {}", e.0)))?;
                self.scene.render = r;
            }
            other => return err(format!("unknown op \"{other}\"{} (`sw ops` lists them)", hint(other, OP_NAMES.iter().copied()))),
        }
        Ok(())
    }
}

/// The world space of one object in a scene that may not be fully valid yet.
fn resolve_partial(scene: &Scene, path: &str) -> Result<Affine> {
    Ok(resolve(scene)?.nodes[path].world)
}

fn round(x: f64) -> f64 {
    let r = (x * 1e6).round() / 1e6;
    if r == 0.0 { 0.0 } else { r }
}

fn fmt3(v: [f64; 3]) -> String {
    format!("[{}, {}, {}]", round(v[0]), round(v[1]), round(v[2]))
}

fn list(names: &[&str]) -> String {
    let shown: Vec<String> = names.iter().take(6).map(|n| format!("\"{n}\"")).collect();
    match names.len() {
        n if n > 6 => format!("{} and {} more", shown.join(", "), n - 6),
        _ => shown.join(", "),
    }
}

/// Apply operations to a scene. All of them, or none: the scene passed in is never changed.
pub fn apply(scene: &Scene, ops: &[Value]) -> Result<Applied> {
    let mut batch = Batch { scene: scene.clone(), touched: Vec::new(), notes: Vec::new(), removed: Vec::new() };
    for (i, op) in ops.iter().enumerate() {
        batch.apply(op).map_err(|e| if ops.len() > 1 { SceneError(format!("operation {} of {}: {} — nothing was changed", i + 1, ops.len(), e.0)) } else { e })?;
    }
    super::program::compile_after(&mut batch.scene,Some(scene))?;
    // References are paths like any other: "/table/top" and "table/top" are the same object.
    let tidy = |name: &mut String| {
        if name != "ground" {
            if let Ok(clean) = clean_path(name) {
                *name = clean;
            }
        }
    };
    for obj in batch.scene.objects.values_mut() {
        for c in &mut obj.constraints { c.rewrite(tidy); }
        for c in &mut obj.contacts { tidy(&mut c.target); }
        if let Some(c) = &mut obj.cloth { c.rewrite(tidy); }
        if let Some(p) = &mut obj.place {
            p.on.iter_mut().for_each(tidy);
            p.beside.iter_mut().for_each(tidy);
        }
    }
    if let Some(p) = &mut batch.scene.world.physics {
        for j in &mut p.joints {
            tidy(&mut j.a);
            j.b.iter_mut().for_each(tidy);
        }
    }
    for cam in batch.scene.cameras.values_mut() {
        if let Some(super::Focus::Path(path)) = &mut cam.focus { tidy(path); }
        for t in [&mut cam.target, &mut cam.look_at].into_iter().flatten() {
            match t {
                Target::Path(p) => tidy(p),
                Target::Paths(ps) => ps.iter_mut().for_each(tidy),
                Target::Point(_) | Target::Animated(_) => {}
            }
        }
    }
    let whole = |e: SceneError| if ops.len() > 1 { SceneError(format!("{} — nothing was changed", e.0)) } else { e };
    batch.scene.validate().map_err(whole)?;
    let resolved = resolve(&batch.scene).map_err(whole)?;
    batch.touched.retain(|p| batch.scene.objects.contains_key(p));
    Ok(Applied { scene: batch.scene, resolved, touched: batch.touched, notes: batch.notes, removed: batch.removed })
}

/// Operations as text: one JSON object, an array of them, or one object per line.
pub fn parse_ops(text: &str) -> Result<Vec<Value>> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return err("no operations given");
    }
    match serde_json::from_str::<Value>(trimmed) {
        Ok(Value::Array(a)) => Ok(a),
        Ok(v @ Value::Object(_)) => Ok(vec![v]),
        Ok(other) => err(format!("operations are JSON objects, got {other}")),
        Err(first) => {
            let lines: std::result::Result<Vec<Value>, _> = trimmed.lines().filter(|l| !l.trim().is_empty()).map(|l| serde_json::from_str::<Value>(l.trim())).collect();
            match lines {
                Ok(v) if v.len() > 1 => Ok(v),
                _ => err(format!("the operations are not valid JSON: {first}")),
            }
        }
    }
}

// ---------------------------------------------------------------- history

/// Where a scene's history is kept: `room.scene.json` → `room.scene.history.json`, beside it.
pub fn history_file(scene: &Path) -> PathBuf {
    let name = scene.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    scene.with_file_name(format!("{}.history.json", name.strip_suffix(".json").unwrap_or(&name)))
}

#[derive(serde::Serialize, serde::Deserialize)]
struct Step {
    ops: Vec<Value>,
    /// The whole document before the step: scenes are descriptions, not vertex data, so this is small.
    before: Value,
}

const HISTORY_STEPS: usize = 200;

fn read_history(file: &Path) -> Vec<Step> {
    std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

/// Remember a step so it can be undone.
pub fn record(scene_file: &Path, before: &Scene, ops: &[Value]) -> Result<()> {
    let file = history_file(scene_file);
    let mut steps = read_history(&file);
    let mut source=before.clone();
    super::program::source(&mut source);
    steps.push(Step { ops: ops.to_vec(), before: serde_json::to_value(source).expect("serializable") });
    let excess = steps.len().saturating_sub(HISTORY_STEPS);
    steps.drain(..excess);
    std::fs::write(&file, serde_json::to_string(&steps).expect("serializable")).map_err(|e| SceneError(format!("cannot write {}: {e}", file.display())))
}

/// Take back the last step: the scene as it was before it, and the operations that are undone.
pub fn undo(scene_file: &Path) -> Result<(Scene, Vec<Value>, usize)> {
    let file = history_file(scene_file);
    let mut steps = read_history(&file);
    let Some(step) = steps.pop() else {
        return err(format!("nothing to undo: {} has no recorded steps", scene_file.display()));
    };
    let mut scene: Scene = serde_json::from_value(step.before).map_err(|e| SceneError(format!("the history file is damaged: {e}")))?;
    super::program::compile(&mut scene)?;
    scene.dir = scene_file.parent().map(Path::to_path_buf).unwrap_or_default();
    std::fs::write(&file, serde_json::to_string(&steps).expect("serializable")).map_err(|e| SceneError(format!("cannot write {}: {e}", file.display())))?;
    Ok((scene, step.ops, steps.len()))
}

/// The recorded steps, oldest first: each one's operations.
pub fn history(scene_file: &Path) -> Vec<Vec<Value>> {
    read_history(&history_file(scene_file)).into_iter().map(|s| s.ops).collect()
}
