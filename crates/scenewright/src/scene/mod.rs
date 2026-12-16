//! The scene document: the engine's core object.
//!
//! A scene is plain data in a text file (`room.scene.json`): objects by path, materials, cameras,
//! the world's light and the render settings. Nothing about it is hidden in a session: there is no
//! selection, no active object, no mode. It is changed by operations (`ops`), each a small JSON
//! value that either applies whole or not at all, and every change answers with what is now true
//! (`report`): sizes, positions, what rests on what, what is wrong.
//!
//! Renderers, checks and exports are views of this document. A film (`video()`) is one more view:
//! a sequence of cameras over scenes, composited with 2D.
//!
//! Conventions, the same everywhere and written into every file:
//! meters · Y up · +Z toward the default camera · degrees · rotation applied as Y·X·Z ·
//! colors as sRGB "#rrggbb" · an object's origin is the center of its shape's box.

mod camera;
pub mod constraint;
pub mod deform;
pub mod dependency;
pub mod skin;
pub mod textures;
pub mod micromesh;
pub mod sequence;
pub mod verify;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) mod rehearsal;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) mod readback;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) mod cloth;
pub mod contact;
pub mod direct;
mod drivers;
pub mod eval;
pub mod field;
pub mod spectrum;
pub mod program;
pub mod instances;
pub mod export;
pub mod lighting;
pub mod material_mix;
pub mod lower;
pub mod mesh;
pub mod ops;
pub mod physics;
pub mod report;
pub mod receipt;
pub mod settle;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::diag::suggest;
use crate::graph::Signal;

pub type V3 = [f64; 3];

pub const VERSION: u32 = 1;
pub const CONVENTIONS: &str = "meters; Y up; +Z toward the default camera; degrees; rotation = Y·X·Z; colors sRGB #rrggbb; an object's origin is the center of its shape's box; paths name objects, a/b is a child of a";

/// Surface presets every scene has without declaring them.
pub const MATERIAL_PRESETS: &[&str] = &["plastic", "matte", "metal", "chrome", "rubber", "glossy", "glass"];
pub const LIGHTING_PRESETS: &[&str] = &["studio", "soft", "sunset", "night"];

/// A preset's surface: (metallic, roughness, transmission). The same table the renderers use.
pub fn preset(name: &str) -> (f64, f64, f64) {
    match name {
        "glass" => (0.0, 0.03, 1.0),
        "glossy" => (0.0, 0.12, 0.0),
        "matte" => (0.0, 0.85, 0.0),
        "rubber" => (0.0, 0.65, 0.0),
        "metal" => (1.0, 0.32, 0.0),
        "chrome" => (1.0, 0.06, 0.0),
        _ => (0.0, 0.38, 0.0),
    }
}

/// What went wrong with a document or an operation: one line an agent can act on.
#[derive(Debug, Clone, PartialEq)]
pub struct SceneError(pub String);

impl std::fmt::Display for SceneError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for SceneError {}

pub type Result<T> = std::result::Result<T, SceneError>;

pub(crate) fn err<T>(msg: impl Into<String>) -> Result<T> {
    Err(SceneError(msg.into()))
}

/// "did you mean …" for a name that is not there.
pub(crate) fn hint<'a>(name: &str, known: impl IntoIterator<Item = &'a str>) -> String {
    let known: Vec<&str> = known.into_iter().collect();
    match suggest(name, known.iter().copied()) {
        Some(s) => format!(" — did you mean \"{s}\"?"),
        None if known.is_empty() => String::new(),
        None if known.len() <= 12 => format!(" — there: {}", known.join(", ")),
        None => String::new(),
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scene {
    /// Format version.
    pub scenewright: u32,
    /// The conventions, written into the file so a reader need not guess. Ignored on load.
    #[serde(default = "conventions")]
    pub conventions: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub objects: BTreeMap<String, Object>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub definitions: BTreeMap<String, program::Definition>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub fields: BTreeMap<String, serde_json::Value>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub materials: BTreeMap<String, Material>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub cameras: BTreeMap<String, Camera>,
    #[serde(default, skip_serializing_if = "World::is_default")]
    pub world: World,
    #[serde(default, skip_serializing_if = "Render::is_default")]
    pub render: Render,
    /// Where the file is: model files are found relative to it.
    #[serde(skip)]
    pub dir: PathBuf,
}

fn conventions() -> String {
    CONVENTIONS.to_string()
}

impl Default for Scene {
    fn default() -> Self {
        Scene { definitions: BTreeMap::new(), fields: BTreeMap::new(), scenewright: VERSION, conventions: conventions(), objects: BTreeMap::new(), materials: BTreeMap::new(), cameras: BTreeMap::new(), world: World::default(), render: Render::default(), dir: PathBuf::new() }
    }
}

/// One thing in the scene. With a `shape` it is drawn; without, it is a group that its children
/// (paths below it) move with.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Object {
    /// Editable bind hierarchy, clips and kinematic controls.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rig: Option<Box<skin::rig::Rig>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rig_bind: Option<skin::rig::Binding>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub joint: Option<Box<skin::rig::Mount>>,
    #[serde(skip)]
    pub rig_sampled: bool,
    #[serde(skip)]
    pub rig_summary: Option<serde_json::Value>,
    /// Rigid bone palettes and optional corrective shape samples.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skin: Option<skin::Skin>,
    /// Fixed-topology point cache or sparse weighted shape keys.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deform: Option<deform::Deform>,
    /// XPBD dynamics for a triangulated surface.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cloth: Option<physics::Cloth>,
    /// Ordered, persistent world-space kinematic relationships.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub constraints: Vec<constraint::Constraint>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub contacts: Vec<contact::Contact>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub drivers: BTreeMap<String, serde_json::Value>,
    #[serde(skip)]
    pub driven: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub definition: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<String, serde_json::Value>,
    #[serde(skip)]
    pub generated: bool,
    #[serde(skip)]
    pub defined_shape: bool,
    #[serde(skip)]
    pub shape_source: Option<Shape>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instances: Option<instances::Instances>,
    #[serde(skip)]
    pub rows: Option<std::sync::Arc<Vec<instances::Row>>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shape: Option<Shape>,
    /// Where the origin is, in the parent's space (the world's, for a top-level object). May be keyframed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<Signal>,
    /// Or: where it goes in relation to something else. Solved at t = 0.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<Place>,
    /// Degrees about [X, Y, Z], applied as Y·X·Z about the origin.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<Signal>,
    /// A number or [sx, sy, sz].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale: Option<Signal>,
    /// A material by name (the scene's, or a preset) or written here.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub material: Option<MaterialRef>,
    /// Overrides the material's color.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<serde_json::Value>,
    /// 1 shown, 0 hidden. May be keyframed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visible: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cast_shadow: Option<bool>,
    /// Free words for finding things: `sw describe --tag seat`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    /// What this is, for whoever reads the scene next.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// `false` exempts it from the placement checks (a hanging lamp, a thing in mid-air on purpose).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub check: Option<bool>,
    /// Makes it (with everything below it) a rigid body that falls, collides and comes to rest over the scene's time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub physics: Option<Physics>,
}

/// How an object takes part in the scene's physics. Objects without it stand still and are collided with.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Physics {
    /// "dynamic" (default): moved by gravity and collisions. "fixed": stays put (for giving a still thing its own
    /// friction and bounce). "none": nothing collides with it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    /// Kilograms. Default: its box's volume at half the density of water.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mass: Option<f64>,
    /// 0 ice … 1 rubber. Default 0.5.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub friction: Option<f64>,
    /// 0 lands dead … 1 loses nothing. Default 0.2.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bounce: Option<f64>,
    /// Meters a second at the start, in the world.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub velocity: Option<V3>,
    /// Degrees a second about the world's X, Y and Z at the start.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spin: Option<V3>,
    /// Seconds it is held where it is before it is let go.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<f64>,
    /// World-space force (N) through the center of mass, and torque (N m).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub force: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub torque: Option<Signal>,
    #[serde(default, rename = "linearDamping", skip_serializing_if = "Option::is_none")]
    pub linear_damping: Option<f64>,
    #[serde(default, rename = "angularDamping", skip_serializing_if = "Option::is_none")]
    pub angular_damping: Option<f64>,
    /// Use swept tests for this body's spherical parts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ccd: Option<bool>,
    /// One of 32 layers and the bit mask of accepted layers.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layer: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mask: Option<u32>,
}

impl Physics {
    pub fn is_body(&self) -> bool {
        matches!(self.body.as_deref(), None | Some("dynamic"))
    }
}

/// The scene's physics as a whole.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WorldPhysics {
    /// Meters a second squared. Default [0, -9.81, 0].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gravity: Option<V3>,
    /// The ground's friction and bounce.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub friction: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bounce: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub joints: Vec<physics::Joint>,
    /// Lower bound on internal steps per 1/120 s pose interval.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub substeps: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub iterations: Option<usize>,
    #[serde(default, rename = "maxTravel", skip_serializing_if = "Option::is_none")]
    pub max_travel: Option<f64>,
    #[serde(default, rename = "checkpointSeconds", skip_serializing_if = "Option::is_none")]
    pub checkpoint_seconds: Option<f64>,
}

/// What an object looks like before any transform. Sizes in meters; the origin is the center of its box.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Shape {
    /// `size` is [width (x), height (y), depth (z)]. `radius` rounds the edges; `soft` (0–1) swells the faces like a cushion.
    Box {
        size: V3,
        #[serde(default, skip_serializing_if = "is_zero")]
        radius: f64,
        #[serde(default, skip_serializing_if = "is_zero")]
        soft: f64,
    },
    Sphere { radius: f64 },
    /// Upright. `topRadius` makes it taper.
    #[serde(rename_all = "camelCase")]
    Cylinder {
        radius: f64,
        height: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        top_radius: Option<f64>,
    },
    Cone { radius: f64, height: f64 },
    /// A ring lying flat. `radius` to the middle of the tube, `tube` the tube's own radius.
    Torus { radius: f64, tube: f64 },
    /// A flat sheet in the XZ plane, facing up. `size` is [width (x), depth (z)].
    Plane { size: [f64; 2] },
    /// A profile turned about the vertical axis: [radius, height] points from bottom to top (a vase, a glass, a lamp shade).
    Lathe { profile: Vec<[f64; 2]> },
    /// A .glb/.gltf file beside the scene. `height` scales it to that many meters tall.
    Model {
        src: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        height: Option<f64>,
    },
    /// A thin surface cut to an outline and bent: a leaf, a petal, a blade, a page, a label.
    /// `outline` is [x, z] points around its edge, lying flat: z along its length (the stem end
    /// at the smallest z), x across. `fold` (degrees) makes a V along the length, `curl` (degrees)
    /// bends the length upward into an arc (negative: downward), `twist` turns it along its length.
    /// `thickness` 0 is a surface seen from both sides; above 0 it is a slab.
    Sheet {
        outline: Vec<[f64; 2]>,
        #[serde(default, skip_serializing_if = "is_zero")]
        curl: f64,
        #[serde(default, skip_serializing_if = "is_zero")]
        fold: f64,
        #[serde(default, skip_serializing_if = "is_zero")]
        twist: f64,
        #[serde(default, skip_serializing_if = "is_zero")]
        thickness: f64,
        /// Rows along the length. Default 10, or 20 when bent.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        detail: Option<u32>,
    },
    /// A round tube along a path: stems, stalks, cables, handles, wire. `path` is [x, y, z]
    /// points it passes through, curving between them (`straight: true` joins them with straight
    /// runs). `radius` is one number or one per point (tapering; 0 at an end makes a point).
    Tube {
        path: Vec<V3>,
        radius: Radius,
        #[serde(default, skip_serializing_if = "is_false")]
        straight: bool,
        /// Vertices round the tube. Default 12.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        sides: Option<u32>,
    },
    /// Your own triangles: `positions` [[x, y, z], …] and `triangles` [[a, b, c], …] (indices,
    /// counter-clockwise seen from outside). `flat: true` gives every triangle a flat face.
    Mesh {
        positions: Vec<V3>,
        triangles: Vec<[u32; 3]>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        uvs: Option<Vec<[f64; 2]>>,
        #[serde(default, skip_serializing_if = "is_false")]
        flat: bool,
    },
    /// The level set of a scalar field sampled on a centered grid. Smaller values are inside.
    Isosurface {
        field: serde_json::Value,
        size: V3,
        cells: u32,
        #[serde(default)]
        level: f64,
    },
    /// Sections normal to Z, optionally interpolated. A custom profile spans [-0.5,0.5].
    Loft {
        sections: Vec<mesh::Section>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        profile: Option<Vec<[f64; 2]>>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        sides: Option<u32>,
        #[serde(default)]
        interpolation: mesh::Interpolation,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        steps: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        caps: Option<bool>,
    },
    /// A closed XY profile in meters transported along a three-dimensional path.
    Sweep {
        path: Vec<V3>,
        profile: Vec<[f64; 2]>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        up: Option<V3>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        caps: Option<bool>,
    },
    /// Indexed polygons with a transient half-edge graph and per-corner UVs.
    Cage(Box<mesh::Cage>),
    /// Rational tensor-product spline with optional matched Bézier continuations.
    Patch(Box<mesh::Patch>),
    /// An ordered pipeline of typed operations applied to the source mesh.
    Geometry {
        source: Box<Shape>,
        modifiers: Vec<mesh::Modifier>,
    },
    /// Solids combined: `{ "op": "subtract", "from": {...}, "items": [...] }` with sphere, box,
    /// capsule, ellipsoid, union, intersect, subtract, offset, shell (`blend` rounds the joins).
    /// `cell` is the meshing grid in meters (default: 1/120 of its largest side).
    Solid {
        tree: serde_json::Value,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        cell: Option<f64>,
    },
}

/// A tube's radius: the same all along, or one per point of its path.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Radius {
    One(f64),
    Each(Vec<f64>),
}

fn is_false(v: &bool) -> bool {
    !*v
}

fn is_zero(v: &f64) -> bool {
    *v == 0.0
}

impl Shape {
    pub fn kind(&self) -> &'static str {
        match self {
            Shape::Box { .. } => "box",
            Shape::Sphere { .. } => "sphere",
            Shape::Cylinder { .. } => "cylinder",
            Shape::Cone { .. } => "cone",
            Shape::Torus { .. } => "torus",
            Shape::Plane { .. } => "plane",
            Shape::Lathe { .. } => "lathe",
            Shape::Model { .. } => "model",
            Shape::Solid { .. } => "solid",
            Shape::Sheet { .. } => "sheet",
            Shape::Mesh { .. } => "mesh",
            Shape::Tube { .. } => "tube",
            Shape::Isosurface { .. } => "isosurface",
            Shape::Loft { .. } => "loft",
            Shape::Sweep { .. } => "sweep",
            Shape::Cage(_) => "cage",
            Shape::Patch(_) => "patch",
            Shape::Geometry { .. } => "geometry",
        }
    }
}

/// Placement by relation. Exactly one of `on` and `beside`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Place {
    /// Rest on top of this object ("ground" for the floor at y = 0), centered on it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on: Option<String>,
    /// Stand next to this object, on the same level as its base.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub beside: Option<String>,
    /// With `beside`: "left" (−X), "right" (+X), "front" (+Z), "back" (−Z).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side: Option<String>,
    /// With `on`: shift from the center, [dx, dz] meters (on the ground: the point [x, z]).
    /// With `beside`: slide along the side, one number, as [d].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<Vec<f64>>,
    /// Meters of air between the two. Default 0.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gap: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum MaterialRef {
    Name(String),
    Inline(Material),
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Material {
    /// Actual ray-visible relief, refined before upload.
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub displacement: Option<micromesh::Displacement>,
    /// Registered color, normal and scalar maps sharing imageMap and imageSize.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub textures: Option<textures::TextureSet>,
    /// Field-driven blend of two named opaque material parameter sets.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mix: Option<material_mix::Mix>,
    /// An independent dielectric coat, over an opaque base.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coat: Option<lighting::Coat>,
    /// Include this shape when sampling emitters even when only a shader emits.
    #[serde(default, rename = "sampleEmission", skip_serializing_if = "Option::is_none")]
    pub sample_emission: Option<bool>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub channels: BTreeMap<String, serde_json::Value>,
    /// Half the separation of the two height samples, in local meters.
    #[serde(default, rename = "heightStep", skip_serializing_if = "Option::is_none")]
    pub height_step: Option<f64>,
    /// A preset to start from: plastic, matte, metal, chrome, rubber, glossy, glass.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base: Option<String>,
    /// "#rrggbb", [r, g, b] (sRGB 0–1) or keyframes of [r, g, b].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<serde_json::Value>,
    /// 0 mirror-smooth … 1 chalky.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub roughness: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metallic: Option<Signal>,
    /// Light given off, linear [r, g, b]; above 1 it glows, and path-traced it lights the scene.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub emissive: Option<Signal>,
    /// 0 … 1: how much light passes through a thin surface and lights its far side, colored by
    /// it — a leaf or petal against the sun, paper, a lampshade, thin cloth. For `sheet` shapes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub translucency: Option<Signal>,
    /// Light going into the body and out somewhere else — fruit flesh, wax, marble, skin, milk:
    /// meters it travels inside between changes of direction (0.002 dense, 0.01 waxy, 0.03 cloudy).
    /// Path tracer only; for closed shapes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scatter: Option<f64>,
    /// 0 solid … 1 clear (path tracer).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transmission: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ior: Option<f64>,
    /// A picture laid over the surface: a .png, .jpg or .webp beside the scene file — wood, stone,
    /// fabric, a label. It multiplies `color` (leave color out for the picture as it is).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    /// How large one repeat of the picture is on the surface, meters: a number or [across, up]. Default 1.
    /// (With `imageMap: "uv"`: the share of the surface one repeat covers.)
    #[serde(default, rename = "imageSize", skip_serializing_if = "Option::is_none")]
    pub image_size: Option<crate::graph::Value>,
    /// "box" (default): laid on from the six sides, in meters, seamless on any shape. "uv": wrapped by the shape's own coordinates (a label round a bottle, a page).
    #[serde(default, rename = "imageMap", skip_serializing_if = "Option::is_none")]
    pub image_map: Option<String>,
    /// Relief from the picture's light and dark, meters between black and white: 0.0005 for wood grain, 0.002 for rough stone.
    #[serde(default, rename = "imageBump", skip_serializing_if = "Option::is_none")]
    pub image_bump: Option<f64>,
    /// Your own pattern, as WGSL: `fn surface(pt: SurfacePoint, base: Surface) -> Surface` — change
    /// `base.color`, `.roughness`, `.metallic`, `.emissive`, `.normal` from `pt.local` (meters, in the
    /// object's own space, so the pattern turns and moves with it), `pt.uv`, `pt.world`, `pt.normal`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shader: Option<String>,
}

/// What a camera looks at: an object (framed with everything below it), several, or a point.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Target {
    Path(String),
    Point(V3),
    Paths(Vec<String>),
    Animated(Signal),
}

/// What a camera keeps sharp.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Focus {
    Distance(f64),
    Path(String),
    Pull(Signal),
}

/// An orbit camera: a target, two angles and a distance — or how much of the frame the target fills.
/// Or `position` + `lookAt`, for a camera standing somewhere.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Camera {
    /// Widen the lens if a tracked subject exceeds this fraction of the frame.
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub frame_fill: Option<f64>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub zoom_rate: Option<f64>,
    /// Declared discontinuities in the camera signals, in seconds.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub cuts: Vec<f64>,
    /// Default: everything.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<Target>,
    /// Degrees around the target: 0 from the front (+Z), 90 from the right (+X), 180 from behind. Default 25.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub azimuth: Option<Signal>,
    /// Degrees above eye level: 0 level, 90 straight down. Default 15.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub elevation: Option<Signal>,
    /// Meters from the target. Leave out to derive it from `fill`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub distance: Option<Signal>,
    /// How much of the frame the target spans, 0.1–1. Default 0.6.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill: Option<f64>,
    /// Vertical field of view, degrees. Default 35.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fov: Option<Signal>,
    /// Active sensor width and height in millimeters. Center cropped to output aspect.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sensor_mm: Option<[f64; 2]>,
    /// Focal length in millimeters instead of vertical fov. May zoom over time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focal_length_mm: Option<Signal>,
    /// Iris blade count. Omit for a circular aperture.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aperture_blades: Option<u32>,
    /// Exposure time, in seconds. Overrides render.shutter.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shutter_seconds: Option<f64>,
    /// Delay between the start of exposure at the sensor's top and bottom.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rolling_readout_seconds: Option<f64>,
    /// Horizontal scan groups. More groups reduce timing quantization at the cost of more ray acceleration updates.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub readout_bands: Option<u32>,
    /// Enable relative exposure from ISO, shutterSeconds and aperture.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub iso: Option<f64>,
    /// Tracking time constant in seconds.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub damping: Option<f64>,
    /// World-space framing offset in meters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_offset: Option<V3>,
    /// Translation of the camera stand over time, in meters. Used with position and lookAt.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub travel: Option<Signal>,
    /// Instead of the angles: where the camera stands…
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<V3>,
    /// …and the point (or object) it looks at.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub look_at: Option<Target>,
    /// Depth of field (path tracer): background blur as a share of the frame height.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blur: Option<f64>,
    /// Or a physical lens: the f-number.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aperture: Option<f64>,
    /// What is sharp: an object, or meters from the camera. Default: the target.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focus: Option<Focus>,
}

/// Light and surroundings.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct World {
    /// Incoming radiance over the sphere.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub environment: Option<lighting::Environment>,
    /// Spatially varying participating medium with inverse-metre coefficients.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume: Option<lighting::Volume>,
    /// studio (default), soft, sunset, night.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lighting: Option<String>,
    /// The main light: `{ azimuth, elevation, intensity, color, size }` — the direction it comes FROM, degrees.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sun: Option<Sun>,
    /// Light from everywhere else: `{ sky, ground, intensity }`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ambient: Option<Ambient>,
    /// The floor at y = 0: true (default) catches shadows only; `{ color, roughness, material }` is a visible floor; false is none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ground: Option<serde_json::Value>,
    /// What is behind everything: "#rrggbb". Default a neutral grey.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    /// Air you can see (path tracer): `{ density, color, … }`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fog: Option<serde_json::Value>,
    /// Gravity, and how the ground takes a hit: `{ gravity, friction, bounce }`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub physics: Option<WorldPhysics>,
}

impl World {
    fn is_default(&self) -> bool {
        *self == World::default()
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Sun {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub azimuth: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub elevation: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intensity: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// Relative spectral power multiplying the sunlight, keyed by wavelength in nm.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spectrum: Option<spectrum::Spectrum>,
    /// Degrees across (path tracer): larger is softer shadows.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<f64>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Ambient {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sky: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ground: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intensity: Option<f64>,
}

/// Estimate concentrated refracted sunlight on diffuse surfaces.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Caustics {
    /// Receiver lattice pitch in meters.
    pub radius: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub photons: Option<u32>,
}

/// How pictures of the scene are made by default. Commands can override each.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Render {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub shots: Vec<sequence::Shot>,
    /// Pixels. Default [1280, 720].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<[u32; 2]>,
    /// Default 30.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fps: Option<f64>,
    /// Seconds of animation. Default 0: a still.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    /// "realtime" (default, milliseconds a frame) or "pathtrace" (real light transport, seconds a frame).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub engine: Option<String>,
    /// The camera pictures are taken with. Default: the first by name, or a three-quarter view of everything.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub camera: Option<String>,
    /// Path tracer: light paths per pixel. Default 64.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub samples: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bounces: Option<u32>,
    /// Zero disables each control. Omission retains stage defaults.
    #[serde(default, rename="denoiseStrength",skip_serializing_if="Option::is_none")]
    pub denoise_strength: Option<f64>,
    #[serde(default, rename="adaptiveThreshold",skip_serializing_if="Option::is_none")]
    pub adaptive_threshold: Option<f64>,
    #[serde(default, rename="indirectClamp",skip_serializing_if="Option::is_none")]
    pub indirect_clamp: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub caustics: Option<Caustics>,
    #[serde(default, rename = "sensorResponse", skip_serializing_if = "Option::is_none")]
    pub sensor_response: Option<spectrum::SensorResponse>,
    /// Limit resident material texture storage. Never silently shrink unrelated maps.
    #[serde(default, rename="textureBudgetMiB",skip_serializing_if="Option::is_none")]
    pub texture_budget_mib: Option<u32>,
    /// Path tracer: motion blur, the share of a frame the shutter is open.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shutter: Option<f64>,
    /// Sampling intervals per video frame when flattening nested transforms.
    #[serde(default, rename = "motionSubsteps", skip_serializing_if = "Option::is_none")]
    pub motion_substeps: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exposure: Option<f64>,
    /// What a real lens and sensor add: `{ vignette, grain, bloom }`, each 0–1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lens: Option<Lens>,
}

/// The marks of a camera on a picture. All 0 to 1; leave one out for none of it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lens {
    /// Corners darker than the middle. 0.2 is a good lens, 0.5 a cheap one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vignette: Option<f64>,
    /// Sensor noise. 0.1 is fine grain, 0.3 a high-ISO look.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grain: Option<f64>,
    /// Light bleeding around the brightest things. 0.3 is gentle.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bloom: Option<f64>,
    /// Radial distortion coefficient in screen coordinates.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub distortion: Option<f64>,
    /// Red/blue radial shift at unit radius.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dispersion: Option<f64>,
    /// Per-channel linear sensor gains.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub balance: Option<[f64; 3]>,
}

impl Render {
    fn is_default(&self) -> bool {
        *self == Render::default()
    }
    pub fn size(&self) -> [u32; 2] {
        self.size.unwrap_or([1280, 720])
    }
    pub fn fps(&self) -> f64 {
        self.fps.unwrap_or(30.0)
    }
    pub fn duration(&self) -> f64 {
        self.duration.unwrap_or(0.0)
    }
}

/// The parent of a path: "table/top" → "table".
pub fn parent_of(path: &str) -> Option<&str> {
    path.rfind('/').map(|i| &path[..i])
}

/// The last part of a path.
pub fn leaf_of(path: &str) -> &str {
    path.rfind('/').map(|i| &path[i + 1..]).unwrap_or(path)
}

/// Is `path` the same as `root`, or below it?
pub fn within(path: &str, root: &str) -> bool {
    path == root || (path.len() > root.len() && path.starts_with(root) && path.as_bytes()[root.len()] == b'/')
}

/// Paths as people write them: "/table/top", "table/top/" → "table/top".
pub fn clean_path(path: &str) -> Result<String> {
    let p = path.trim().trim_matches('/');
    if p.is_empty() {
        return err("an object path cannot be empty: paths look like \"table\" or \"table/leg.1\"");
    }
    for part in p.split('/') {
        if part.is_empty() || !part.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | '.')) {
            return err(format!("bad object path \"{path}\": each part is letters, digits, - _ . (\"table/leg.1\")"));
        }
    }
    if p == "ground" {
        return err("\"ground\" is the floor at y = 0 and cannot be an object's name");
    }
    Ok(p.to_string())
}

impl Scene {
    /// Read a scene file. Errors name the field and what was expected.
    pub fn load(file: &Path) -> Result<Scene> {
        let text = std::fs::read_to_string(file).map_err(|e| SceneError(format!("cannot read {}: {e}", file.display())))?;
        let mut scene = Scene::parse(&text).map_err(|e| SceneError(format!("{}: {}", file.display(), e.0)))?;
        scene.dir = file.parent().map(Path::to_path_buf).unwrap_or_default();
        scene.validate()?;
        Ok(scene)
    }

    pub fn parse(text: &str) -> Result<Scene> {
        let mut scene: Scene = serde_json::from_str(text).map_err(|e| SceneError(explain_serde(&e.to_string())))?;
        if scene.scenewright != VERSION {
            return err(format!("this is scene format {} and this engine reads format {VERSION}", scene.scenewright));
        }
        program::compile(&mut scene)?;
        Ok(scene)
    }

    /// The file's text: keys sorted, one value per line, stable — so two versions diff cleanly.
    pub fn to_text(&self) -> String {
        let mut s = self.clone();
        program::source(&mut s);
        s.conventions = conventions();
        let mut text = String::new();
        write_value(&serde_json::to_value(&s).expect("a scene is always serializable"), 0, &mut text);
        text.push('\n');
        text
    }

    pub fn save(&self, file: &Path) -> Result<()> {
        // Written beside and renamed: a reader never sees half a file.
        let temp = file.with_extension(format!("tmp{}", std::process::id()));
        std::fs::write(&temp, self.to_text()).map_err(|e| SceneError(format!("cannot write {}: {e}", file.display())))?;
        std::fs::rename(&temp, file).map_err(|e| SceneError(format!("cannot write {}: {e}", file.display())))
    }

    /// Direct children of a path ("" for the top level), in name order.
    pub fn children<'a>(&'a self, path: &'a str) -> impl Iterator<Item = &'a str> + 'a {
        self.objects.keys().map(String::as_str).filter(move |k| parent_of(k).unwrap_or("") == path)
    }

    /// A path and everything below it.
    pub fn subtree<'a>(&'a self, root: &'a str) -> impl Iterator<Item = &'a str> + 'a {
        self.objects.keys().map(String::as_str).filter(move |k| within(k, root))
    }

    pub fn object(&self, path: &str) -> Result<&Object> {
        self.objects.get(path).ok_or_else(|| SceneError(format!("no object \"{path}\"{}", hint(path, self.objects.keys().map(String::as_str)))))
    }

    /// The material an object is drawn with: its own, the named one with the object's color on top.
    pub fn material_of(&self, obj: &Object) -> Material {
        let mut m = match &obj.material {
            None => Material::default(),
            Some(MaterialRef::Inline(m)) => m.clone(),
            Some(MaterialRef::Name(n)) => match self.materials.get(n) {
                Some(m) => m.clone(),
                None => Material { base: Some(n.clone()), ..Material::default() },
            },
        };
        if obj.color.is_some() {
            m.color = obj.color.clone();
        }
        m
    }

    /// The camera pictures are taken with, by the scene's own choice.
    pub fn active_camera(&self) -> Option<&str> {
        if let Some(first) = self.render.shots.first() { return Some(&first.camera); }
        match &self.render.camera {
            Some(c) => Some(c.as_str()),
            None => self.cameras.keys().next().map(String::as_str),
        }
    }

    /// Everything that can be known wrong without placing anything: bad names, bad numbers, references to nothing.
    pub fn validate(&self) -> Result<()> {
        for (path, obj) in &self.objects {
            if clean_path(path)? != *path {
                return err(format!("object path \"{path}\" should be written \"{}\"", clean_path(path)?));
            }
            if let Some(parent) = parent_of(path) {
                if !self.objects.contains_key(parent) {
                    return err(format!("\"{path}\" has no parent: there is no object \"{parent}\""));
                }
            }
            self.validate_object(path, obj)?;
            for c in &obj.contacts { c.validate(self, path)?; }
        }
        for (name, m) in &self.materials {
            if MATERIAL_PRESETS.contains(&name.as_str()) {
                return err(format!("material \"{name}\" has the name of a preset; give it another name and set `base: \"{name}\"`"));
            }
            validate_material(self,&format!("material \"{name}\""), m)?;
        }
        for (name, cam) in &self.cameras {
            self.validate_camera(name, cam)?;
        }
        // Pictures that materials wear must be there: said when the scene is changed, not when it is drawn.
        let inline = self.objects.iter().filter_map(|(p, o)| match &o.material {
            Some(MaterialRef::Inline(m)) => Some((format!("\"{p}\".material"), m)),
            _ => None,
        });
        for (what, m) in self.materials.iter().map(|(n, m)| (format!("material \"{n}\""), m)).chain(inline) {
            if let Some(maps) = &m.textures { maps.check_files(&self.dir, &what)?; }
            if let Some(img) = &m.image {
                if !self.dir.join(img).is_file() {
                    return err(format!("{what}.image: file not found: {} (image files are relative to the scene file)", self.dir.join(img).display()));
                }
            }
        }
        lighting::environment(self)?;
        lighting::medium(self)?;
        if let Some(l) = &self.world.lighting {
            if !LIGHTING_PRESETS.contains(&l.as_str()) {
                return err(format!("world.lighting: unknown preset \"{l}\"{}", hint(l, LIGHTING_PRESETS.iter().copied())));
            }
        }
        for (what, c) in [("world.background", &self.world.background), ("world.sun.color", &self.world.sun.as_ref().and_then(|s| s.color.clone())), ("world.ambient.sky", &self.world.ambient.as_ref().and_then(|a| a.sky.clone())), ("world.ambient.ground", &self.world.ambient.as_ref().and_then(|a| a.ground.clone()))] {
            if let Some(c) = c {
                check_hex(what, c)?;
            }
        }
        if let Some(ph) = &self.world.physics {
            physics::validate_world(self, ph)?;
            if let Some(g) = ph.gravity.filter(|g| g.iter().any(|x| !x.is_finite() || x.abs() > 1000.0)) {
                return err(format!("world.physics.gravity is [x, y, z] meters a second squared ([0, -9.81, 0] on Earth), each within ±1000, got {g:?}"));
            }
            for (field, v, hi) in [("friction", ph.friction, 2.0), ("bounce", ph.bounce, 1.0)] {
                if let Some(v) = v.filter(|v| !(0.0..=hi).contains(v)) {
                    return err(format!("world.physics.{field} (the ground's) is 0 to {hi}, got {v}"));
                }
            }
        }
        if let Some(g) = &self.world.ground {
            if !(g.is_boolean() || g.is_object()) {
                return err("world.ground is true (catches shadows), false (none) or { color, roughness, material } (a visible floor)");
            }
            if let Some(map) = g.as_object() {
                for (k, v) in map {
                    match (k.as_str(), v) {
                        ("color", serde_json::Value::String(c)) => check_hex("world.ground.color", c)?,
                        ("roughness", v) if v.as_f64().is_some_and(|r| (0.0..=1.0).contains(&r)) => {}
                        ("material", serde_json::Value::String(m)) if self.materials.contains_key(m) || MATERIAL_PRESETS.contains(&m.as_str()) => {}
                        ("material", serde_json::Value::String(m)) => {
                            let known = self.materials.keys().map(String::as_str).chain(MATERIAL_PRESETS.iter().copied());
                            return err(format!("world.ground.material: no material \"{m}\"{}", hint(m, known)));
                        }
                        ("color" | "roughness" | "material", _) => return err(format!("world.ground.{k}: color is \"#rrggbb\", roughness 0 to 1, material a name")),
                        _ => return err(format!("world.ground: unknown field \"{k}\"{}", hint(k, ["color", "roughness", "material"]))),
                    }
                }
            }
        }
        let r = &self.render;
        if let Some(e) = &r.engine {
            if !["realtime", "pathtrace"].contains(&e.as_str()) {
                return err(format!("render.engine is \"realtime\" or \"pathtrace\", got \"{e}\""));
            }
        }
        if r.texture_budget_mib.is_some_and(|n| !(1..=2048).contains(&n)) {
            return err("render.textureBudgetMiB must be in 1..2048");
        }
        if r.indirect_clamp.is_some_and(|x|x<0.) || r.denoise_strength.is_some_and(|x|!(0.0..=4.0).contains(&x)) || r.adaptive_threshold.is_some_and(|x|!(0.0..=1.0).contains(&x)) {
            return err("render.indirectClamp must be nonnegative, denoiseStrength in 0..4 and adaptiveThreshold in 0..1");
        }
        if let Some(points) = self.world.sun.as_ref().and_then(|sun| sun.spectrum.as_ref()) {
            spectrum::check("world.sun.spectrum", points, 0., 1e9, true)?;
        }
        if let Some(response) = &r.sensor_response {
            response.validate()?;
        }
        if let Some(c) = &r.caustics {
            if !(0.00001..=10000.).contains(&c.radius) {
                return err("render.caustics.radius must be 0.00001 to 10000 meters");
            }
            if c.photons.is_some_and(|v| !(1024..=2_097_152).contains(&v)) {
                return err("render.caustics.photons must be 1024 to 2097152");
            }
        }
        let [w, h] = r.size();
        if !(16..=8192).contains(&w) || !(16..=8192).contains(&h) {
            return err(format!("render.size is [width, height] in pixels, 16 to 8192 each, got [{w}, {h}]"));
        }
        if w % 4 != 0 || h % 2 != 0 {
            return err(format!("render.size: the width must be a multiple of 4 and the height even (video encoding needs it), got [{w}, {h}]"));
        }
        if !(r.fps() >= 1.0 && r.fps() <= 240.0) {
            return err(format!("render.fps must be 1 to 240, got {}", r.fps()));
        }
        if !(r.duration() >= 0.0 && r.duration() <= 3600.0) {
            return err(format!("render.duration is seconds, 0 (a still) to 3600, got {}", r.duration()));
        }
        if r.shutter.is_some_and(|v| !(0.0..=1.0).contains(&v)) {
            return err("render.shutter is the open fraction of one frame, from 0 to 1");
        }
        if r.motion_substeps.is_some_and(|v| !(1..=32).contains(&v)) {
            return err("render.motionSubsteps must be 1 to 32");
        }
        if let Some(l) = &r.lens {
            if l.distortion.is_some_and(|v| v.abs() > 0.5) || l.dispersion.is_some_and(|v| v.abs() > 0.1) {
                return err("render.lens.distortion must be within ±0.5 and dispersion within ±0.1");
            }
            if l.balance.is_some_and(|v| v.iter().any(|&x| !(0.0..=16.0).contains(&x))) {
                return err("render.lens.balance requires three gains from 0 to 16");
            }
            for (name, v) in [("vignette", l.vignette), ("grain", l.grain), ("bloom", l.bloom)] {
                if v.is_some_and(|v| !(0.0..=1.0).contains(&v)) {
                    return err(format!("render.lens.{name} is 0 to 1, got {}", v.unwrap_or(0.0)));
                }
            }
        }
        sequence::validate(self)?;
        if let Some(c) = &r.camera {
            if !self.cameras.contains_key(c) {
                return err(format!("render.camera: no camera \"{c}\"{}", hint(c, self.cameras.keys().map(String::as_str))));
            }
        }
        Ok(())
    }

    fn validate_object(&self, path: &str, obj: &Object) -> Result<()> {
        if obj.cloth.is_some() && obj.deform.is_some() {
            return err(format!("{path}: cloth cannot share a surface with a separate deform track"));
        }
        if let Some(d) = &obj.deform { d.validate(obj, path)?; }
        if let Some(c) = &obj.cloth { c.validate(self, path)?; }
        if let Some(skin) = &obj.skin { skin.validate(obj, path)?; }
        constraint::validate(self, path, obj)?;
        let what = |field: &str| format!("\"{path}\".{field}");
        if let Some(shape) = &obj.shape {
            validate_shape(path, shape)?;
        }
        if obj.position.is_some() && obj.place.is_some() {
            return err(format!("\"{path}\" has both `position` and `place`: give one (set the other to null)"));
        }
        for (field, sig, n) in [("position", &obj.position, 3), ("rotation", &obj.rotation, 3)] {
            if let Some(s) = sig {
                check_signal(&what(field), s, &[n])?;
            }
        }
        if let Some(s) = &obj.scale {
            check_signal(&what("scale"), s, &[1, 3])?;
            if !s.is_animated() && s.eval(0.0).iter().any(|v| *v == 0.0) {
                return err(format!("{} is 0: the object would have no size (hide things with `visible: 0`)", what("scale")));
            }
        }
        if let Some(s) = &obj.visible {
            check_signal(&what("visible"), s, &[1])?;
        }
        if let Some(ph) = &obj.physics {
            physics::validate_body(path, ph)?;
            if !matches!(ph.body.as_deref(), None | Some("dynamic" | "fixed" | "none")) {
                return err(format!("{}: body is \"dynamic\" (falls and collides), \"fixed\" (stays put) or \"none\" (nothing collides with it), got \"{}\"", what("physics"), ph.body.as_deref().unwrap_or("")));
            }
            for (field, v, lo, hi, unit) in [("mass", ph.mass, 1e-6, 1e9, "kilograms"), ("friction", ph.friction, 0.0, 2.0, "0 (ice) to 1 (rubber)"), ("bounce", ph.bounce, 0.0, 1.0, "0 (lands dead) to 1 (loses nothing)"), ("start", ph.start, 0.0, 3600.0, "seconds")] {
                if let Some(v) = v.filter(|v| !(lo..=hi).contains(v)) {
                    return err(format!("{}.{field} is {unit}, {lo} to {hi}, got {v}", what("physics")));
                }
            }
            for (field, v, most, unit) in [("velocity", ph.velocity, 100.0, "meters a second"), ("spin", ph.spin, 36000.0, "degrees a second")] {
                if let Some(v) = v.filter(|v| v.iter().any(|x| !x.is_finite() || x.abs() > most)) {
                    return err(format!("{}.{field} is [x, y, z] {unit}, each within ±{most}, got {v:?}", what("physics")));
                }
            }
            if ph.is_body() {
                // One rigid thing cannot also follow keyframes, or be inside another.
                for (p, o) in self.objects.iter().filter(|(p, _)| within(p, path) || within(path, p)) {
                    let keyed = [&o.position, &o.rotation, &o.scale].iter().any(|s| s.as_ref().is_some_and(|s| s.is_animated()));
                    if keyed {
                        return err(format!("\"{path}\" is a physics body, but {} is keyframed: a body is moved by the physics alone. Remove the keyframes, or the body's `physics` (a keyframed object without physics pushes bodies out of its way)", if p == path { "it".to_string() } else { format!("\"{p}\"") }));
                    }
                    if p != path && within(path, p) && o.physics.as_ref().is_some_and(|q| q.is_body()) {
                        return err(format!("\"{path}\" is a physics body inside another, \"{p}\": a body moves as one piece with everything below it. Give `physics` to one of the two, or move \"{path}\" out"));
                    }
                }
            } else if ph.mass.is_some() || ph.velocity.is_some() || ph.spin.is_some() || ph.start.is_some() {
                return err(format!("{}: mass, velocity, spin and start belong to a body that moves (body \"dynamic\"); a \"{}\" one takes only friction and bounce", what("physics"), ph.body.as_deref().unwrap_or("")));
            }
        }
        if let Some(c) = &obj.color {
            check_color(&what("color"), c)?;
        }
        match &obj.material {
            Some(MaterialRef::Name(n)) => {
                if !self.materials.contains_key(n) && !MATERIAL_PRESETS.contains(&n.as_str()) {
                    let known = self.materials.keys().map(String::as_str).chain(MATERIAL_PRESETS.iter().copied());
                    return err(format!("{}: no material \"{n}\"{}", what("material"), hint(n, known)));
                }
            }
            Some(MaterialRef::Inline(m)) => validate_material(self,&what("material"), m)?,
            None => {}
        }
        if self.material_of(obj).displacement.is_some() {
            if obj.deform.is_some() || obj.skin.is_some() || obj.cloth.is_some() || obj.rig_bind.is_some() {
                return err(format!("{path}: adaptive displacement changes topology. Use a static surface or an animated transform"));
            }
            if matches!(obj.shape,Some(Shape::Model{..})){
                return err(format!("{path}: displacement requires a native surface. Supply an indexed mesh"));
            }
        }
        if let Some(p) = &obj.place {
            let target = match (&p.on, &p.beside) {
                (Some(t), None) => t,
                (None, Some(t)) => {
                    let side = p.side.as_deref().unwrap_or("right");
                    if !["left", "right", "front", "back"].contains(&side) {
                        return err(format!("{}: side is left (−X), right (+X), front (+Z) or back (−Z), got \"{side}\"", what("place")));
                    }
                    if p.at.as_ref().is_some_and(|a| a.len() != 1) {
                        return err(format!("{}: with `beside`, `at` is one number: [meters along the side]", what("place")));
                    }
                    t
                }
                _ => return err(format!("{} needs exactly one of `on` (rest on top of something, or \"ground\") and `beside`", what("place"))),
            };
            if p.on.is_some() {
                if p.side.is_some() {
                    return err(format!("{}: `side` goes with `beside`, not `on`", what("place")));
                }
                if p.at.as_ref().is_some_and(|a| a.len() != 2) {
                    return err(format!("{}: with `on`, `at` is [dx, dz] meters from the center", what("place")));
                }
            }
            if target != "ground" {
                if !self.objects.contains_key(target) {
                    return err(format!("{}: no object \"{target}\"{}", what("place"), hint(target, self.objects.keys().map(String::as_str))));
                }
                if within(target, path) {
                    return err(format!("{}: \"{target}\" is {} — an object cannot be placed against itself", what("place"), if target == path { "the object itself" } else { "inside it" }));
                }
            } else if p.beside.is_some() {
                return err(format!("{}: nothing can stand beside the ground; use `on: \"ground\"`", what("place")));
            }
        }
        Ok(())
    }

    fn validate_camera(&self, name: &str, cam: &Camera) -> Result<()> {
        let what = |field: &str| format!("camera \"{name}\".{field}");
        let check_target = |field: &str, t: &Target| -> Result<()> {
            let paths: Vec<&String> = match t {
                Target::Path(p) => vec![p],
                Target::Paths(ps) => ps.iter().collect(),
                Target::Point(_) => vec![],
                Target::Animated(s) => {
                    check_signal(&what(field), s, &[3])?;
                    vec![]
                }
            };
            if matches!(t, Target::Paths(ps) if ps.is_empty()) {
                return err(format!("{}: an empty list; leave it out to frame everything", what(field)));
            }
            for p in paths {
                if !self.objects.contains_key(p) {
                    return err(format!("{}: no object \"{p}\"{}", what(field), hint(p, self.objects.keys().map(String::as_str))));
                }
            }
            Ok(())
        };
        camera::validate(cam, self.render.fps(), &what)?;
        if cam.cuts.last().is_some_and(|&t| t >= self.render.duration()) {
            return err(format!("{} must be inside render.duration", what("cuts")));
        }
        if let Some(t) = &cam.target {
            check_target("target", t)?;
        }
        if let Some(t) = &cam.look_at {
            check_target("lookAt", t)?;
        }
        if cam.position.is_some() != cam.look_at.is_some() {
            return err(format!("camera \"{name}\": `position` and `lookAt` go together (where it stands, what it looks at)"));
        }
        if cam.position.is_some() && (cam.target.is_some() || cam.azimuth.is_some() || cam.elevation.is_some() || cam.distance.is_some() || cam.fill.is_some()) {
            return err(format!("camera \"{name}\": either `position` + `lookAt`, or `target` with `azimuth`/`elevation`/`distance`/`fill` — not both"));
        }
        for (field, s) in [("azimuth", &cam.azimuth), ("elevation", &cam.elevation), ("distance", &cam.distance), ("fov", &cam.fov)] {
            if let Some(s) = s {
                check_signal(&what(field), s, &[1])?;
            }
        }
        if let Some(Focus::Path(p)) = &cam.focus {
            if !self.objects.contains_key(p) {
                return err(format!("{}: no object \"{p}\"{}", what("focus"), hint(p, self.objects.keys().map(String::as_str))));
            }
        }
        if let Some(Focus::Distance(d)) = &cam.focus {
            if *d <= 0.0 {
                return err(format!("{} is an object's path or meters from the camera, above 0", what("focus")));
            }
        }
        if let Some(f) = cam.fill {
            if !(f > 0.02 && f <= 2.0) {
                return err(format!("{} is the share of the frame the target spans, about 0.2 to 1, got {f}", what("fill")));
            }
        }
        if let Some(d) = cam.distance.as_ref().filter(|d| !d.is_animated()) {
            if d.scalar(0.0) <= 0.0 {
                return err(format!("{} is meters from the target, above 0", what("distance")));
            }
        }
        if let Some(f) = cam.fov.as_ref().filter(|d| !d.is_animated()) {
            if !(f.scalar(0.0) >= 1.0 && f.scalar(0.0) <= 150.0) {
                return err(format!("{} is degrees, 1 to 150 (35 is a normal lens), got {}", what("fov"), f.scalar(0.0)));
            }
        }
        Ok(())
    }
}

fn validate_shape(path: &str, shape: &Shape) -> Result<()> {
    let bad = |msg: String| err(format!("\"{path}\".shape ({}): {msg}", shape.kind()));
    let positive = |name: &str, v: f64| -> Result<()> {
        if !(v > 0.0 && v.is_finite()) {
            return err(format!("\"{path}\".shape ({}): `{name}` is meters, above 0, got {v}", shape.kind()));
        }
        Ok(())
    };
    match shape {
        Shape::Box { size, radius, soft } => {
            for (k, v) in size.iter().enumerate() {
                positive(["size[0] (width)", "size[1] (height)", "size[2] (depth)"][k], *v)?;
            }
            let least = size.iter().cloned().fold(f64::INFINITY, f64::min);
            if *radius < 0.0 || *radius > least / 2.0 + 1e-9 {
                return bad(format!("`radius` rounds the edges: 0 to half the smallest side ({}), got {radius}", least / 2.0));
            }
            if !(0.0..=1.0).contains(soft) {
                return bad(format!("`soft` is 0 to 1, got {soft}"));
            }
        }
        Shape::Sphere { radius } => positive("radius", *radius)?,
        Shape::Cylinder { radius, height, top_radius } => {
            positive("radius", *radius)?;
            positive("height", *height)?;
            if let Some(t) = top_radius {
                if *t < 0.0 {
                    return bad(format!("`topRadius` cannot be negative, got {t}"));
                }
            }
        }
        Shape::Cone { radius, height } => {
            positive("radius", *radius)?;
            positive("height", *height)?;
        }
        Shape::Torus { radius, tube } => {
            positive("radius", *radius)?;
            positive("tube", *tube)?;
            if tube >= radius {
                return bad(format!("`tube` ({tube}) must be smaller than `radius` ({radius}), or the ring has no hole"));
            }
        }
        Shape::Plane { size } => {
            positive("size[0] (width)", size[0])?;
            positive("size[1] (depth)", size[1])?;
        }
        Shape::Lathe { profile } => {
            if profile.len() < 2 {
                return bad("`profile` needs at least two [radius, height] points".into());
            }
            if profile.iter().any(|p| p[0] < 0.0 || !p[0].is_finite() || !p[1].is_finite()) {
                return bad("`profile` points are [radius, height] with radius 0 or more".into());
            }
            if !profile.iter().any(|p| p[0] > 0.0) {
                return bad("every `profile` radius is 0: the shape has no width".into());
            }
        }
        Shape::Model { src, height } => {
            let lower = src.to_lowercase();
            if !(lower.ends_with(".glb") || lower.ends_with(".gltf")) {
                return bad(format!("`src` must be a .glb or .gltf file, got \"{src}\""));
            }
            if let Some(h) = height {
                positive("height", *h)?;
            }
        }
        Shape::Sheet { .. } | Shape::Mesh { .. } | Shape::Tube { .. } | Shape::Isosurface { .. } | Shape::Loft { .. } | Shape::Cage(_) | Shape::Patch(_) | Shape::Sweep { .. } | Shape::Geometry { .. } => {
            mesh::build(shape).map_err(|e| SceneError(format!("\"{path}\".shape ({}): {e}", shape.kind())))?;
        }
        Shape::Solid { tree, cell } => {
            crate::solid::solid_bounds(&tree.to_string()).map_err(|e| SceneError(format!("\"{path}\".shape (solid): {e}")))?;
            if let Some(c) = cell {
                positive("cell", *c)?;
            }
        }
    }
    Ok(())
}

fn validate_material(scene:&Scene, what: &str, m: &Material) -> Result<()> {
    if m.height_step.is_some() && !m.channels.contains_key("height") {
        return err(format!("{what}.heightStep needs channels.height"));
    }
    if let Some(coat) = &m.coat {
        coat.validate(what)?;
        if m.channels.contains_key("transmission") || m.transmission.as_ref().map(|s| s.is_animated() || s.scalar(0.0) > 0.).unwrap_or(m.base.as_deref() == Some("glass")) || m.scatter.unwrap_or_default() > 0. {
            return err(format!("{what}.coat requires an opaque base without volume scattering"));
        }
    }
    if let Some(b) = &m.base {
        if !MATERIAL_PRESETS.contains(&b.as_str()) {
            return err(format!("{what}.base: unknown preset \"{b}\"{}", hint(b, MATERIAL_PRESETS.iter().copied())));
        }
    }
    if let Some(c) = &m.color {
        check_color(&format!("{what}.color"), c)?;
    }
    for (field, s, n, range) in [("roughness", &m.roughness, 1, Some((0.0, 1.0))), ("metallic", &m.metallic, 1, Some((0.0, 1.0))), ("transmission", &m.transmission, 1, Some((0.0, 1.0))), ("translucency", &m.translucency, 1, Some((0.0, 1.0))), ("emissive", &m.emissive, 3, None)] {
        if let Some(s) = s {
            check_signal(&format!("{what}.{field}"), s, &[n])?;
            if let (Some((lo, hi)), false) = (range, s.is_animated()) {
                let v = s.scalar(0.0);
                if !(v >= lo && v <= hi) {
                    return err(format!("{what}.{field} is {lo} to {hi}, got {v}"));
                }
            }
        }
    }
    if let Some(img) = &m.image {
        let lower = img.to_lowercase();
        if ![".png", ".jpg", ".jpeg", ".webp"].iter().any(|e| lower.ends_with(e)) {
            return err(format!("{what}.image must be a .png, .jpg or .webp file, got \"{img}\""));
        }
    }
    if let Some(v) = &m.image_size {
        if !(1..=2).contains(&v.len()) || v.to_vec().iter().any(|x| !(*x > 0.0)) {
            return err(format!("{what}.imageSize is meters per repeat, above 0: a number or [across, up]"));
        }
    }
    if let Some(map) = &m.image_map {
        if !["box", "uv"].contains(&map.as_str()) {
            return err(format!("{what}.imageMap is \"box\" or \"uv\", got \"{map}\""));
        }
    }
    if m.image_bump.is_some_and(|b| !(0.0..=0.05).contains(&b)) {
        return err(format!("{what}.imageBump is meters of relief, 0 to 0.05"));
    }
    if let Some(maps) = &m.textures { maps.validate(m, what)?; }
    if let Some(d) = &m.displacement { d.validate(scene,m,what)?; }
    if m.image.is_none() && m.textures.is_none() && (m.image_size.is_some() || m.image_map.is_some() || m.image_bump.is_some()) {
        return err(format!("{what}: imageSize, imageMap and imageBump go with `image` or `textures`"));
    }
    if let Some(code) = &m.shader {
        if !code.contains("fn surface") {
            return err(format!("{what}.shader must define `fn surface(pt: SurfacePoint, base: Surface) -> Surface {{ var s = base; …; return s; }}`"));
        }
        if code.contains("fn displace") || code.contains("fn scatter") {
            return err(format!("{what}.shader: only `surface` can be given to a scene object; `displace` and `scatter` need a film script"));
        }
    }
    if m.scatter.is_some_and(|d| !(0.0..=1.0).contains(&d)) {
        return err(format!("{what}.scatter is meters light travels inside the body, 0 to 1 (0.002 fruit, 0.01 wax)"));
    }
    if let Some(i) = m.ior {
        if !(1.0..=4.0).contains(&i) {
            return err(format!("{what}.ior is 1 to 4 (water 1.33, glass 1.5), got {i}"));
        }
    }
    Ok(())
}

/// A signal with the right number of components, finite, keys in order.
fn check_signal(what: &str, s: &Signal, arity: &[usize]) -> Result<()> {
    let n = s.arity();
    if !arity.contains(&n) {
        let want = match arity {
            [1] => "one number".to_string(),
            [3] => "[x, y, z]".to_string(),
            _ => "a number or [x, y, z]".to_string(),
        };
        return err(format!("{what} must be {want} (or keyframes of it: {{ \"keys\": [[time, value, \"ease\"], …] }}), got {n} number(s)"));
    }
    if let Signal::Keys { keys, .. } = s {
        if keys.is_empty() {
            return err(format!("{what}: `keys` is empty"));
        }
        for w in keys.windows(2) {
            if w[1].0 < w[0].0 {
                return err(format!("{what}: key times must not go backwards ({} after {})", w[1].0, w[0].0));
            }
            if w[1].1.len() != w[0].1.len() {
                return err(format!("{what}: every key needs the same number of components"));
            }
        }
        for k in keys {
            if let crate::ease::Ease::Named(name) = &k.2 {
                if !crate::ease::EASE_NAMES.contains(&name.as_str()) {
                    return err(format!("{what}: unknown ease \"{name}\"{}", hint(name, crate::ease::EASE_NAMES.iter().copied())));
                }
            }
        }
    }
    let times: Vec<f64> = match s {
        Signal::Keys { keys, .. } => keys.iter().map(|k| k.0).collect(),
        _ => vec![0.0],
    };
    if times.iter().any(|t| !t.is_finite()) || times.iter().any(|t| s.eval(*t).iter().any(|v| !v.is_finite())) {
        return err(format!("{what} has a value that is not a finite number"));
    }
    Ok(())
}

fn check_hex(what: &str, c: &str) -> Result<()> {
    let h = c.trim().trim_start_matches('#');
    if !c.trim().starts_with('#') || ![3, 6].contains(&h.len()) || !h.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return err(format!("{what}: cannot read the color \"{c}\"; colors are \"#rrggbb\" (color names are not understood)"));
    }
    Ok(())
}

/// "#rrggbb", [r, g, b] in 0–1, or keyframes of [r, g, b].
fn check_color(what: &str, c: &serde_json::Value) -> Result<()> {
    let triple = |v: &serde_json::Value| v.as_array().is_some_and(|a| a.len() == 3 && a.iter().all(|x| x.as_f64().is_some_and(|x| (0.0..=1.0).contains(&x))));
    match c {
        serde_json::Value::String(s) => check_hex(what, s),
        v if triple(v) => Ok(()),
        serde_json::Value::Array(a) if a.len() == 3 && a.iter().all(|x| x.is_number()) => err(format!("{what}: [r, g, b] components are 0 to 1 (sRGB), not 0 to 255")),
        serde_json::Value::Object(o) if o.get("keys").and_then(|k| k.as_array()).is_some_and(|keys| !keys.is_empty() && keys.iter().all(|k| k.as_array().is_some_and(|k| k.len() >= 2 && k[0].is_number() && triple(&k[1])))) => Ok(()),
        _ => err(format!("{what}: a color is \"#rrggbb\", [r, g, b] with 0–1 components, or {{ \"keys\": [[time, [r, g, b]], …] }}")),
    }
}

/// serde's message for a wrong field, said the way the rest of the engine speaks.
pub fn explain_serde(msg: &str) -> String {
    // "unknown field `colour`, expected one of `shape`, `position`, … at line 3 column 9"
    if let Some(rest) = msg.strip_prefix("unknown field `") {
        if let Some((name, tail)) = rest.split_once('`') {
            let options: Vec<&str> = tail.split('`').skip(1).step_by(2).collect();
            let at = tail.rfind(" at line").map(|i| &tail[i..]).unwrap_or("");
            return match suggest(name, options.iter().copied()) {
                Some(s) => format!("unknown field \"{name}\" — did you mean \"{s}\"?{at}"),
                None => format!("unknown field \"{name}\"; fields here: {}{at}", options.join(", ")),
            };
        }
    }
    if let Some(rest) = msg.strip_prefix("unknown variant `") {
        if let Some((name, tail)) = rest.split_once('`') {
            let options: Vec<&str> = tail.split('`').skip(1).step_by(2).collect();
            return match suggest(name, options.iter().copied()) {
                Some(s) => format!("unknown kind \"{name}\" — did you mean \"{s}\"?"),
                None => format!("unknown kind \"{name}\"; kinds: {}", options.join(", ")),
            };
        }
    }
    msg.replace("data did not match any variant of untagged enum Signal", "expected a number, [x, y, z], or keyframes { \"keys\": [[time, value, \"ease\"], …] }")
        .replace("data did not match any variant of untagged enum MaterialRef", "a material is a name (\"oak\", \"chrome\") or { base, color, roughness, metallic, emissive, transmission, ior }")
        .replace("data did not match any variant of untagged enum Radius", "radius is one number (meters), or a list with one per point of the path")
        .replace("data did not match any variant of untagged enum Focus", "focus is an object's path (\"mug\") or a distance in meters (may be keyframed)")
        .replace("data did not match any variant of untagged enum Target", "expected an object path (\"table\"), a list of paths, or a point [x, y, z]")
}

/// Keep enough precision to recover procedural inputs, even at sub-nanometer scales.
fn number(n: &serde_json::Number) -> String {
    if n.is_f64() {
        if let Some(f) = n.as_f64().filter(|f| f.fract() == 0.0 && f.abs() < 1e15) {
            return (f as i64).to_string();
        }
    }
    n.to_string()
}

/// Fields in the order a reader wants them: what a thing is, then where, then how it looks.
fn ordered(o: &serde_json::Map<String, serde_json::Value>) -> Vec<(&String, &serde_json::Value)> {
    const FIRST: &[&str] = &["scenewright", "conventions", "objects", "materials", "cameras", "world", "render", "kind", "base", "shape", "position", "place", "on", "beside", "side", "rotation", "scale", "material", "color", "target", "lookAt"];
    let mut all: Vec<(&String, &serde_json::Value)> = o.iter().collect();
    all.sort_by_key(|(k, _)| FIRST.iter().position(|f| f == k).unwrap_or(FIRST.len()));
    all
}

/// A value on one line, with spaces: `{ "on": "table", "at": [0.3, 0.1] }`.
fn inline(v: &serde_json::Value) -> String {
    match v {
        serde_json::Value::Number(n) => number(n),
        serde_json::Value::Array(a) => format!("[{}]", a.iter().map(inline).collect::<Vec<_>>().join(", ")),
        serde_json::Value::Object(o) if o.is_empty() => "{}".into(),
        serde_json::Value::Object(o) => format!("{{ {} }}", ordered(o).into_iter().map(|(k, v)| format!("{}: {}", serde_json::Value::String(k.clone()), inline(v))).collect::<Vec<_>>().join(", ")),
        other => other.to_string(),
    }
}

/// The file's layout: what fits on a line stays on one line — an object is usually one line, so a
/// change to it is a one-line diff — and what does not is opened up, one field per line.
fn write_value(v: &serde_json::Value, indent: usize, out: &mut String) {
    let flat = inline(v);
    let sections = indent == 0 || (indent == 1 && v.is_object());
    if !sections && flat.chars().count() + indent * 2 <= 150 {
        out.push_str(&flat);
        return;
    }
    let pad = "  ".repeat(indent + 1);
    match v {
        serde_json::Value::Object(o) if !o.is_empty() => {
            out.push_str("{\n");
            for (i, (k, val)) in ordered(o).into_iter().enumerate() {
                out.push_str(&format!("{pad}{}: ", serde_json::Value::String(k.clone())));
                write_value(val, indent + 1, out);
                out.push_str(if i + 1 < o.len() { ",\n" } else { "\n" });
            }
            out.push_str(&format!("{}}}", "  ".repeat(indent)));
        }
        serde_json::Value::Array(a) if !a.is_empty() => {
            out.push_str("[\n");
            for (i, val) in a.iter().enumerate() {
                out.push_str(&pad);
                write_value(val, indent + 1, out);
                out.push_str(if i + 1 < a.len() { ",\n" } else { "\n" });
            }
            out.push_str(&format!("{}]", "  ".repeat(indent)));
        }
        _ => out.push_str(&flat),
    }
}
