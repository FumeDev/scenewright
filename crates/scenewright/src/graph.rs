//! The graph: what an authoring script evaluates to, and what the executor runs.
//!
//! It is plain data (JSON-serializable) with stable node ids and, on every node, the script call
//! stack that created it. Nodes run in declaration order; a node may only reference earlier nodes.
//!
//! Node kinds — the whole vocabulary of the substrate:
//!   buffer   typed GPU storage, shaped by the kernels that bind it
//!   image    a kernel run once per pixel            → texture
//!   compute  a kernel run once per element          → mutates buffers (stateful, deterministic)
//!   draw     a kernel that rasterizes instances     → texture
//!   vector   2D vector items (text, rects) by Vello → texture

use std::collections::{BTreeMap, HashMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::diag::{suggest, Diagnostic, Site};
use crate::ease::{Ease, EASE_NAMES};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Value {
    Num(f64),
    Vec(Vec<f64>),
}

impl Value {
    pub fn len(&self) -> usize {
        match self {
            Value::Num(_) => 1,
            Value::Vec(v) => v.len(),
        }
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    pub fn get(&self, i: usize) -> f64 {
        match self {
            Value::Num(n) => *n,
            Value::Vec(v) => v[i],
        }
    }
    pub fn to_vec(&self) -> Vec<f64> {
        match self {
            Value::Num(n) => vec![*n],
            Value::Vec(v) => v.clone(),
        }
    }
}

/// One keyframe: `[time_seconds, value, ease]`. The ease shapes the segment arriving at this key.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Key(pub f64, pub Value, #[serde(default)] pub Ease);

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Loop {
    #[default]
    None,
    Repeat,
    Pingpong,
}

/// A parameter over time. Evaluated natively per frame; the script is never re-run.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Signal {
    Keys {
        keys: Vec<Key>,
        #[serde(default)]
        r#loop: Loop,
    },
    /// Values sampled at a fixed rate, interpolated linearly between samples: long, smooth
    /// motion (a car around a track for minutes) in a small fraction of the size of keyframes.
    /// `sampled` is base64 of little-endian f32, `dims` numbers per sample, sample k at
    /// `start + k / rate` seconds; before the first and after the last, the end value holds.
    Sampled {
        #[serde(with = "sampled_f32")]
        sampled: Vec<f32>,
        rate: f64,
        #[serde(default)]
        start: f64,
        dims: usize,
    },
    Const(Value),
}

pub(crate) mod sampled_f32 {
    use base64::Engine as _;
    use serde::{de::Error, Deserialize, Deserializer, Serializer};
    pub fn serialize<S: Serializer>(v: &[f32], s: S) -> Result<S::Ok, S::Error> {
        let bytes: Vec<u8> = v.iter().flat_map(|x| x.to_le_bytes()).collect();
        s.serialize_str(&base64::engine::general_purpose::STANDARD.encode(bytes))
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<f32>, D::Error> {
        let text = String::deserialize(d)?;
        let bytes = base64::engine::general_purpose::STANDARD.decode(text).map_err(D::Error::custom)?;
        if bytes.len() % 4 != 0 {
            return Err(D::Error::custom("sampled signal: not a whole number of f32 values"));
        }
        Ok(bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect())
    }
}

impl Signal {
    pub fn constant(v: f64) -> Self {
        Signal::Const(Value::Num(v))
    }

    /// The time after which the value no longer changes: −∞ for a constant, the last key's time
    /// for keyframes, +∞ for keyframes that loop.
    pub fn settles_at(&self) -> f64 {
        match self {
            _ if self.is_constant() => f64::NEG_INFINITY,
            Signal::Keys { r#loop: Loop::None, keys } => keys.last().map(|k| k.0).unwrap_or(f64::NEG_INFINITY),
            Signal::Keys { .. } => f64::INFINITY,
            Signal::Sampled { sampled, rate, start, dims } => start + ((sampled.len() / (*dims).max(1)).saturating_sub(1)) as f64 / rate,
            Signal::Const(_) => f64::NEG_INFINITY,
        }
    }

    /// Does it hold one value for all time? (A constant, or keyframes that all hold the same value.)
    pub fn is_constant(&self) -> bool {
        match self {
            Signal::Const(_) => true,
            Signal::Keys { keys, .. } => keys.windows(2).all(|w| w[0].1 == w[1].1),
            Signal::Sampled { sampled, dims, .. } => sampled.chunks(*dims.max(&1)).collect::<Vec<_>>().windows(2).all(|w| w[0] == w[1]),
        }
    }

    /// Number of components (taken from the first key for keyframes).
    pub fn arity(&self) -> usize {
        match self {
            Signal::Const(v) => v.len(),
            Signal::Keys { keys, .. } => keys.first().map(|k| k.1.len()).unwrap_or(0),
            Signal::Sampled { dims, .. } => *dims,
        }
    }

    pub fn is_animated(&self) -> bool {
        match self {
            Signal::Keys { keys, .. } => keys.len() > 1,
            Signal::Sampled { sampled, dims, .. } => sampled.len() > *dims,
            Signal::Const(_) => false,
        }
    }

    pub fn eval(&self, t: f64) -> Vec<f64> {
        match self {
            Signal::Const(v) => v.to_vec(),
            Signal::Sampled { sampled, rate, start, dims } => {
                let d = (*dims).max(1);
                let n = sampled.len() / d;
                if n == 0 {
                    return vec![0.0; d];
                }
                let x = ((t - start) * rate).clamp(0.0, (n - 1) as f64);
                let i = (x.floor() as usize).min(n - 1);
                let j = (i + 1).min(n - 1);
                let f = x - i as f64;
                (0..d).map(|c| sampled[i * d + c] as f64 * (1.0 - f) + sampled[j * d + c] as f64 * f).collect()
            }
            Signal::Keys { keys, r#loop } => {
                let (Some(first), Some(last)) = (keys.first(), keys.last()) else { return vec![0.0] };
                let (t0, t1) = (first.0, last.0);
                let span = t1 - t0;
                let mut t = t;
                if span > 0.0 && t > t1 {
                    match r#loop {
                        Loop::None => {}
                        Loop::Repeat => t = t0 + (t - t0).rem_euclid(span),
                        Loop::Pingpong => {
                            let u = (t - t0).rem_euclid(2.0 * span);
                            t = t0 + if u > span { 2.0 * span - u } else { u };
                        }
                    }
                }
                if t <= t0 {
                    return first.1.to_vec();
                }
                // Camera sequences and long animation curves can have thousands of keys.
                // Signals are validated in increasing time order before evaluation.
                let i = keys.partition_point(|k| k.0 < t).saturating_sub(1);
                if let Some(w) = keys.get(i..i+2) {
                    let (a, b) = (&w[0], &w[1]);
                    if t <= b.0 {
                        let dur = b.0 - a.0;
                        let p = if dur <= 0.0 { 1.0 } else { b.2.apply((t - a.0) / dur) };
                        let n = a.1.len().min(b.1.len());
                        return (0..n).map(|i| a.1.get(i) + (b.1.get(i) - a.1.get(i)) * p).collect();
                    }
                }
                last.1.to_vec()
            }
        }
    }

    /// First component, for scalar signals.
    pub fn scalar(&self, t: f64) -> f64 {
        self.eval(t).first().copied().unwrap_or(0.0)
    }
}

/// WGSL source plus where it lives, so diagnostics can point at the right file and line.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Kernel {
    pub code: String,
    /// File the code came from (a `.wgsl` file, or the `.ts` file for inline kernels).
    #[serde(default)]
    pub file: Option<String>,
    /// 1-based line in `file` of the code's first line.
    #[serde(default = "one")]
    pub line: u32,
}

fn one() -> u32 {
    1
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    /// 16-bit float, scene-linear. The default: HDR values survive between passes.
    #[default]
    Rgba16f,
    /// 8-bit, linear values stored sRGB-encoded.
    Rgba8,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Blend {
    /// Replace.
    Opaque,
    /// Straight alpha "over".
    #[default]
    Alpha,
    /// Additive (light accumulates). Use with an HDR target.
    Add,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Topology {
    #[default]
    Triangles,
    Lines,
    Points,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Target {
    /// Explicit pixel size. Default: the video size.
    #[serde(default)]
    pub size: Option<[u32; 2]>,
    /// Size as a fraction of the video size (0.5 = half resolution).
    #[serde(default)]
    pub scale: Option<f64>,
    #[serde(default)]
    pub format: Format,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BufferNode {
    /// Number of elements. Element layout comes from the kernels that bind this buffer.
    pub count: u64,
    /// Optional initial contents, one row per element. For `struct Dot { pos: vec2f, hue: f32 }`
    /// a row is `{ "pos": [x, y], "hue": h }` (by field name) or `[x, y, h]` (in declaration
    /// order); a flat list of numbers is also accepted.
    #[serde(default)]
    pub data: Option<Vec<serde_json::Value>>,
    /// Or: one row per element whose fields are signals. The engine re-evaluates and uploads
    /// them whenever time moves (every frame, and every sub-frame sample of a multi-sample
    /// kernel), so keyframed tables — object transforms, light lists — reach kernels.
    #[serde(default)]
    pub live: Option<Vec<BTreeMap<String, Signal>>>,
    /// More live rows, many alike: each group is `count` rows that share `template` and differ
    /// only in the `rows` fields (one packed f32 array per field). A crowd of 20 000 copies is a
    /// few hundred kilobytes this way instead of hundreds of megabytes of rows. Rows of the
    /// groups follow the `live` rows, in order.
    #[serde(default)]
    pub live_groups: Option<Vec<LiveGroup>>,
    /// Or: the buffer's exact contents, base64 of little-endian bytes laid out as the element
    /// struct (for large tables the engine prepares itself, such as ray-tracing hierarchies).
    #[serde(default)]
    pub bytes: Option<String>,
    /// Or: a data file the engine reads when the graph is compiled (see `assets`).
    #[serde(default)]
    pub file: Option<DataFile>,
    /// With `live` rows that place objects: also keep those objects in the GPU's own ray-tracing
    /// structure, so a kernel can declare `var world: acceleration_structure;`, bind it to this
    /// buffer and trace rays with ray queries instead of walking a hierarchy itself.
    #[serde(default)]
    pub rays: Option<RayWorld>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LiveGroup {
    pub count: usize,
    #[serde(default)]
    pub template: BTreeMap<String, Signal>,
    #[serde(default)]
    pub rows: BTreeMap<String, PackedRows>,
}

/// One field of a live group: `dims` numbers per row, for every row of the group.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PackedRows {
    #[serde(with = "sampled_f32")]
    pub values: Vec<f32>,
    pub dims: usize,
}

/// One row of a live buffer, plain or of a group.
pub enum LiveRow<'a> {
    Plain(&'a BTreeMap<String, Signal>),
    Group(&'a LiveGroup, usize),
}

impl LiveRow<'_> {
    /// Every (field, signal) of the row.
    pub fn fields(&self) -> Vec<(String, Signal)> {
        match self {
            LiveRow::Plain(r) => r.iter().map(|(k, v)| (k.clone(), v.clone())).collect(),
            LiveRow::Group(g, k) => {
                let mut out: Vec<(String, Signal)> = g.template.iter().filter(|(n, _)| !g.rows.contains_key(*n)).map(|(n, v)| (n.clone(), v.clone())).collect();
                for (n, p) in &g.rows {
                    out.push((n.clone(), p.signal(*k)));
                }
                out
            }
        }
    }
    pub fn get(&self, name: &str) -> Option<Signal> {
        match self {
            LiveRow::Plain(r) => r.get(name).cloned(),
            LiveRow::Group(g, k) => g.rows.get(name).map(|p| p.signal(*k)).or_else(|| g.template.get(name).cloned()),
        }
    }
}

impl PackedRows {
    pub fn signal(&self, k: usize) -> Signal {
        let v: Vec<f64> = self.values[k * self.dims..(k + 1) * self.dims].iter().map(|x| *x as f64).collect();
        if v.len() == 1 { Signal::Const(Value::Num(v[0])) } else { Signal::Const(Value::Vec(v)) }
    }
}

impl BufferNode {
    /// Every live row: the plain ones, then each group's.
    pub fn live_rows(&self) -> Vec<LiveRow<'_>> {
        let mut out: Vec<LiveRow> = self.live.iter().flatten().map(LiveRow::Plain).collect();
        for g in self.live_groups.iter().flatten() {
            out.extend((0..g.count).map(|k| LiveRow::Group(g, k)));
        }
        out
    }
    pub fn has_live(&self) -> bool {
        self.live.is_some() || self.live_groups.is_some()
    }
}

/// What the GPU's ray-tracing structure of a buffer of objects is made of. Row `k` of the buffer
/// is instance `k`: its `position` + `offset`, `rotate` (degrees; Y, then X, then Z as in the
/// stage), `scale` and `visible` fields place it, re-read whenever time moves.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RayWorld {
    /// The buffer of triangles `traceMeshes()` made (`BvhTri` rows).
    pub tris: String,
    /// Per row: which triangles are its mesh, and its ray mask while it is visible.
    pub parts: Vec<RayPart>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RayPart {
    /// First triangle and triangle count in `tris`.
    pub tri: u64,
    pub tris: u64,
    /// The instance's 8-bit mask: a ray sees it if `mask & ray mask != 0`.
    pub mask: u8,
    /// A mesh that moves: the buffer GPU code writes its triangles' corners into every frame
    /// (9 f32 per triangle, in the order of `tris`). Its structure is rebuilt after that.
    #[serde(default)]
    pub dynamic: Option<String>,
}

/// A file that fills a buffer: raw numbers ("f32", "u32") or a Gaussian splat capture ("splats").
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DataFile {
    /// Absolute path.
    pub path: String,
    pub format: String,
}

/// A video file as a texture. `at` is the source time in seconds to show at each moment, so
/// trims, speed changes, freezes and reverses are all just signals.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ClipNode {
    /// Absolute path of the media file.
    pub src: String,
    pub at: Signal,
}

/// A still image file as a texture.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PictureNode {
    pub src: String,
    /// A page-backed, linear material image set. The GPU sees one physical texture.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pages: Vec<crate::pages::Source>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub budget: Option<u32>,
    /// Unassociated linear channels instead of a display-encoded color image.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub data: bool,
}

/// One sound on the soundtrack.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct AudioItem {
    /// Absolute path of the media file (audio, or a video with an audio track).
    pub src: String,
    /// When it starts on the video timeline, seconds.
    #[serde(default)]
    pub start: f64,
    /// Where in the source it starts, seconds.
    #[serde(default)]
    pub from: f64,
    /// How long it plays on the timeline. Default: to the end of the source.
    #[serde(default)]
    pub duration: Option<f64>,
    #[serde(default = "one_f")]
    pub speed: f64,
    /// Gain over (absolute) time. 1 = unchanged.
    #[serde(default = "sig_one")]
    pub volume: Signal,
    #[serde(default)]
    pub fade_in: f64,
    #[serde(default)]
    pub fade_out: f64,
    /// Repeat the source to fill `duration`.
    #[serde(default, rename = "loop")]
    pub repeat: bool,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub stack: Vec<Site>,
}

fn one_f() -> f64 {
    1.0
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ImageNode {
    pub kernel: Kernel,
    #[serde(default)]
    pub params: BTreeMap<String, Signal>,
    /// WGSL global name → node id (texture or buffer).
    #[serde(default)]
    pub bind: BTreeMap<String, String>,
    #[serde(flatten)]
    pub target: Target,
    /// Name of a `texture_2d<f32>` global that receives this node's own previous frame.
    #[serde(default)]
    pub feedback: Option<String>,
    /// Run the kernel this many times per frame and average the results (Monte Carlo
    /// rendering, temporal supersampling). The kernel sees `sw.sample` and `sw.samples`.
    #[serde(default = "one")]
    pub samples: u32,
    /// With `samples`: spread the passes over this fraction of the frame interval (0.5 = a
    /// 180° shutter). Signals and live buffers are evaluated at each pass's own time, which is
    /// what makes motion blur.
    #[serde(default)]
    pub shutter: f64,
    /// Time from top to bottom of a rolling scan in frame intervals.
    #[serde(default, rename = "rollingReadout")]
    pub rolling_readout: f64,
    #[serde(default, rename = "readoutBands")]
    pub readout_bands: Option<u32>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ComputeNode {
    pub kernel: Kernel,
    #[serde(default)]
    pub params: BTreeMap<String, Signal>,
    #[serde(default)]
    pub bind: BTreeMap<String, String>,
    /// How many elements to run the kernel over.
    pub count: u64,
    /// Function run once per element per step.
    #[serde(default = "default_step")]
    pub step: String,
    /// Optional function run once per element at frame 0.
    #[serde(default)]
    pub init: Option<String>,
    /// Steps per video frame.
    #[serde(default = "one")]
    pub substeps: u32,
    /// Kernels with the same group number step together: each substep runs all of them, in
    /// order, before the next substep starts. None: the kernel steps by itself.
    #[serde(default)]
    pub group: Option<u32>,
    /// Enclosing `repeat` blocks, outermost first: (block number, how many times it runs).
    /// Consecutive kernels of a group that share a block repeat together.
    #[serde(default)]
    pub repeats: Vec<(u32, u32)>,
    /// Not a simulation: the kernel runs for each frame that is rendered, from that frame's
    /// inputs alone (`init`, if any, then `step`), and is never replayed from frame 0.
    #[serde(default)]
    pub stateless: bool,
    /// Re-evaluate this pure group at sub-frame exposure times.
    #[serde(default)]
    pub resample: bool,
}

fn default_step() -> String {
    "step".into()
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DrawNode {
    pub kernel: Kernel,
    #[serde(default)]
    pub params: BTreeMap<String, Signal>,
    #[serde(default)]
    pub bind: BTreeMap<String, String>,
    pub instances: u64,
    /// Vertices per instance (6 = a quad as two triangles).
    #[serde(default = "six")]
    pub vertices: u32,
    #[serde(default)]
    pub topology: Topology,
    #[serde(default)]
    pub blend: Blend,
    /// Clear color (linear RGBA).
    #[serde(default)]
    pub clear: [f64; 4],
    /// Own a depth buffer: nearer fragments hide farther ones. Needed for 3D.
    #[serde(default)]
    pub depth: bool,
    /// Whether this draw writes depth (false for transparent surfaces drawn last).
    #[serde(default = "yes")]
    pub depth_write: bool,
    /// Draw into an earlier draw node's color and depth instead of a fresh target, without
    /// clearing: many meshes, one picture.
    #[serde(default)]
    pub into: Option<String>,
    /// Which triangle faces to skip.
    #[serde(default)]
    pub cull: Cull,
    /// Samples per pixel for anti-aliased edges: 1 or 4.
    #[serde(default = "one")]
    pub msaa: u32,
    /// false = depth only, no color (shadow maps).
    #[serde(default = "yes")]
    pub color: bool,
    #[serde(flatten)]
    pub target: Target,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Cull {
    #[default]
    None,
    Back,
    Front,
}

/// Split a bind target like "shadow#depth" into the node id and whether its depth is meant.
pub fn bind_target(target: &str) -> (&str, bool) {
    match target.split_once('#') {
        Some((id, part)) => (id, part == "depth"),
        None => (target, false),
    }
}

/// The named output a binding asks for: `"node#light"` → `Some("light")` (an image kernel that
/// returns a struct of `vec4f` layers has one texture per layer). `#depth` is not an output.
pub fn bind_output(target: &str) -> Option<&str> {
    target.split_once('#').map(|(_, part)| part).filter(|p| *p != "depth")
}

/// A 3D camera as the stage library describes it, so the engine can project objects for
/// inspection. Orbit convention: +Y up, azimuth 0 looks from +Z, 90 from +X.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CameraMeta {
    /// Point looked at, meters.
    pub target: Signal,
    /// Degrees around the target: 0 = from +Z (front), 90 = from +X (right).
    pub azimuth: Signal,
    /// Degrees above the horizon: 90 = straight down.
    pub elevation: Signal,
    /// Meters from the target.
    pub distance: Signal,
    /// Vertical field of view, degrees.
    pub fov: Signal,
    pub near: f64,
    pub far: f64,
    /// Times (seconds) where the picture cuts from one camera to another: motion checks do not
    /// treat the jump across a cut as a camera move.
    #[serde(default)]
    pub cuts: Vec<f64>,
    /// Each shot's start and what it is about (an object id), when known.
    #[serde(default)]
    pub shots: Vec<ShotMeta>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ShotMeta {
    pub start: f64,
    #[serde(default)]
    pub subject: Option<String>,
    /// The camera rides on the subject (an onboard camera).
    #[serde(default)]
    pub rides: bool,
}

/// Local-space support for objects with round cross-sections. A body of
/// revolution is bounded conservatively by the cylinder around its profile.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RoundBound {
    #[default]
    Box,
    Cylinder,
    Sphere,
}

/// One object of a 3D stage: enough to know where it is at any time.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ObjectMeta {
    pub id: String,
    /// Value written to the stage's id buffer for this object's pixels.
    pub index: u32,
    /// Local bounding box [min, max] in meters, before the object's transform.
    pub bounds: [[f64; 3]; 2],
    #[serde(default)]
    pub round: RoundBound,
    /// Rest position of the mesh origin, meters.
    pub position: [f64; 3],
    pub offset: Signal,
    /// Degrees about X, Y, Z (applied as Y · X · Z: tilt, then turn).
    pub rotate: Signal,
    /// One number or [sx, sy, sz].
    pub scale: Signal,
    /// 0 hides the object, 1 shows it. Absent: always shown.
    #[serde(default)]
    pub visible: Option<Signal>,
    #[serde(default = "yes")]
    pub lint: bool,
    #[serde(default)]
    pub stack: Vec<Site>,
}

/// What the stage library tells the engine about a 3D scene it built.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct StageMeta {
    /// Id of the stage's color texture node.
    pub id: String,
    /// Id of the texture the script got back from stage() (after tone mapping).
    #[serde(default)]
    pub output: Option<String>,
    pub camera: CameraMeta,
    pub objects: Vec<ObjectMeta>,
    /// Texture node whose red channel holds each pixel's object index (0 = nothing).
    #[serde(default)]
    pub id_node: Option<String>,
}

fn six() -> u32 {
    6
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Anchor {
    #[default]
    TopLeft,
    Top,
    TopRight,
    Left,
    Center,
    Right,
    BottomLeft,
    Bottom,
    BottomRight,
}

impl Anchor {
    /// Fractions (0..1) of the box where the anchor sits.
    pub fn fractions(self) -> (f64, f64) {
        use Anchor::*;
        let x = match self {
            TopLeft | Left | BottomLeft => 0.0,
            Top | Center | Bottom => 0.5,
            _ => 1.0,
        };
        let y = match self {
            TopLeft | Top | TopRight => 0.0,
            Left | Center | Right => 0.5,
            _ => 1.0,
        };
        (x, y)
    }
}

fn sig_one() -> Signal {
    Signal::constant(1.0)
}
fn sig_zero() -> Signal {
    Signal::constant(0.0)
}
fn sig_zero2() -> Signal {
    Signal::Const(Value::Vec(vec![0.0, 0.0]))
}
fn sig_white() -> Signal {
    Signal::Const(Value::Vec(vec![1.0, 1.0, 1.0, 1.0]))
}

/// Animatable placement shared by vector items.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Xform {
    /// Position in video pixels of the item's `anchor` point.
    pub at: [f64; 2],
    #[serde(default)]
    pub anchor: Anchor,
    /// Offset in pixels from `at` (animate this for motion).
    #[serde(default = "sig_zero2")]
    pub offset: Signal,
    #[serde(default = "sig_one")]
    pub scale: Signal,
    /// Degrees, clockwise.
    #[serde(default = "sig_zero")]
    pub rotate: Signal,
    #[serde(default = "sig_one")]
    pub opacity: Signal,
    /// sRGB color [r, g, b, a], each 0–1.
    #[serde(default = "sig_white")]
    pub color: Signal,
    /// Whether layout checks apply to this item (false for deliberately fleeting things).
    #[serde(default = "yes")]
    pub lint: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reading_group: Option<String>,
    /// Pin the item to a 3D object: `at` is replaced, every frame, by a point on the object's
    /// box as it appears on screen. Top-level items only.
    #[serde(default)]
    pub follow: Option<Follow>,
}

/// A 2D item tracking a 3D object (a label or callout that stays with the thing it names).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Follow {
    /// The stage's texture node id.
    pub stage: String,
    /// The object's id within that stage.
    pub object: String,
    /// Which point of the object's on-screen box to sit at. Default: its top center.
    #[serde(default = "anchor_top")]
    pub at: Anchor,
}

fn anchor_top() -> Anchor {
    Anchor::Top
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Align {
    Left,
    Center,
    Right,
}

/// Outline of a shape.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct StrokeStyle {
    /// sRGB [r, g, b, a].
    pub color: Signal,
    /// Pixels.
    pub width: Signal,
}

fn yes() -> bool {
    true
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum VectorItem {
    Text {
        text: String,
        size: f64,
        #[serde(default = "default_weight")]
        weight: f64,
        #[serde(default)]
        font: Option<String>,
        #[serde(default)]
        max_width: Option<f64>,
        #[serde(default = "default_line_height")]
        line_height: f64,
        #[serde(default)]
        letter_spacing: f64,
        /// Line alignment. Default follows the anchor.
        #[serde(default)]
        align: Option<Align>,
        #[serde(flatten)]
        xform: Xform,
        #[serde(default)]
        id: Option<String>,
        #[serde(default)]
        stack: Vec<Site>,
    },
    Rect {
        size: [f64; 2],
        #[serde(default)]
        radius: f64,
        #[serde(default = "yes")]
        fill: bool,
        #[serde(default)]
        stroke: Option<StrokeStyle>,
        /// Fraction of the outline drawn, 0–1.
        #[serde(default = "sig_one")]
        draw: Signal,
        #[serde(flatten)]
        xform: Xform,
        #[serde(default)]
        id: Option<String>,
        #[serde(default)]
        stack: Vec<Site>,
    },
    Ellipse {
        size: [f64; 2],
        #[serde(default = "yes")]
        fill: bool,
        #[serde(default)]
        stroke: Option<StrokeStyle>,
        #[serde(default = "sig_one")]
        draw: Signal,
        #[serde(flatten)]
        xform: Xform,
        #[serde(default)]
        id: Option<String>,
        #[serde(default)]
        stack: Vec<Site>,
    },
    /// An SVG path. `at`/`anchor` position its bounding box.
    Path {
        d: String,
        #[serde(default = "yes")]
        fill: bool,
        #[serde(default)]
        stroke: Option<StrokeStyle>,
        #[serde(default = "sig_one")]
        draw: Signal,
        #[serde(flatten)]
        xform: Xform,
        #[serde(default)]
        id: Option<String>,
        #[serde(default)]
        stack: Vec<Site>,
    },
    /// Children positioned in the group's own space; the group moves, scales and fades as one.
    Group {
        items: Vec<VectorItem>,
        #[serde(flatten)]
        xform: Xform,
        #[serde(default)]
        id: Option<String>,
        #[serde(default)]
        stack: Vec<Site>,
    },
}

fn default_weight() -> f64 {
    400.0
}
fn default_line_height() -> f64 {
    1.15
}

impl VectorItem {
    /// The time after which the item (and everything inside it) looks the same on every frame:
    /// when its last animation ends. +∞ if it never settles (a loop, or it follows a 3D object).
    pub fn settles_at(&self) -> f64 {
        let x = self.xform();
        if x.follow.is_some() {
            return f64::INFINITY;
        }
        let mut t = [&x.offset, &x.scale, &x.rotate, &x.opacity, &x.color].iter().map(|s| s.settles_at()).fold(f64::NEG_INFINITY, f64::max);
        let shape = |draw: &Signal, stroke: &Option<StrokeStyle>| {
            let s = stroke.as_ref().map(|s| s.color.settles_at().max(s.width.settles_at())).unwrap_or(f64::NEG_INFINITY);
            draw.settles_at().max(s)
        };
        match self {
            VectorItem::Rect { draw, stroke, .. } | VectorItem::Ellipse { draw, stroke, .. } | VectorItem::Path { draw, stroke, .. } => t = t.max(shape(draw, stroke)),
            VectorItem::Group { items, .. } => t = items.iter().map(|i| i.settles_at()).fold(t, f64::max),
            VectorItem::Text { .. } => {}
        }
        t
    }

    pub fn xform(&self) -> &Xform {
        match self {
            VectorItem::Text { xform, .. }
            | VectorItem::Rect { xform, .. }
            | VectorItem::Ellipse { xform, .. }
            | VectorItem::Path { xform, .. }
            | VectorItem::Group { xform, .. } => xform,
        }
    }
    pub fn xform_mut(&mut self) -> &mut Xform {
        match self {
            VectorItem::Text { xform, .. }
            | VectorItem::Rect { xform, .. }
            | VectorItem::Ellipse { xform, .. }
            | VectorItem::Path { xform, .. }
            | VectorItem::Group { xform, .. } => xform,
        }
    }
    pub fn stack(&self) -> &[Site] {
        match self {
            VectorItem::Text { stack, .. }
            | VectorItem::Rect { stack, .. }
            | VectorItem::Ellipse { stack, .. }
            | VectorItem::Path { stack, .. }
            | VectorItem::Group { stack, .. } => stack,
        }
    }
    pub fn id(&self) -> Option<&str> {
        match self {
            VectorItem::Text { id, .. }
            | VectorItem::Rect { id, .. }
            | VectorItem::Ellipse { id, .. }
            | VectorItem::Path { id, .. }
            | VectorItem::Group { id, .. } => id.as_deref(),
        }
    }
    pub fn stroke(&self) -> Option<&StrokeStyle> {
        match self {
            VectorItem::Rect { stroke, .. } | VectorItem::Ellipse { stroke, .. } | VectorItem::Path { stroke, .. } => stroke.as_ref(),
            _ => None,
        }
    }
    pub fn kind(&self) -> &'static str {
        match self {
            VectorItem::Text { .. } => "text",
            VectorItem::Rect { .. } => "rect",
            VectorItem::Ellipse { .. } => "ellipse",
            VectorItem::Path { .. } => "path",
            VectorItem::Group { .. } => "group",
        }
    }
    pub fn label(&self) -> String {
        let named = self.id().map(|i| format!("{i}: ")).unwrap_or_default();
        match self {
            VectorItem::Text { text, .. } => {
                let short: String = text.chars().take(40).collect();
                format!("{named}text {short:?}")
            }
            VectorItem::Rect { size, .. } => format!("{named}rect {:.0}x{:.0}", size[0], size[1]),
            VectorItem::Ellipse { size, .. } => format!("{named}ellipse {:.0}x{:.0}", size[0], size[1]),
            VectorItem::Path { .. } => format!("{named}path"),
            VectorItem::Group { items, .. } => format!("{named}group of {}", items.len()),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct VectorNode {
    pub items: Vec<VectorItem>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum NodeKind {
    Buffer(BufferNode),
    Image(ImageNode),
    Compute(ComputeNode),
    Draw(DrawNode),
    Vector(VectorNode),
    Clip(ClipNode),
    Picture(PictureNode),
}

impl NodeKind {
    pub fn name(&self) -> &'static str {
        match self {
            NodeKind::Buffer(_) => "buffer",
            NodeKind::Image(_) => "image",
            NodeKind::Compute(_) => "compute",
            NodeKind::Draw(_) => "draw",
            NodeKind::Vector(_) => "vector",
            NodeKind::Clip(_) => "clip",
            NodeKind::Picture(_) => "picture",
        }
    }
    /// Does this node produce a texture other nodes can sample?
    pub fn is_texture(&self) -> bool {
        match self {
            // A draw that renders into another node, or has no color, has no texture of its own.
            NodeKind::Draw(d) => d.into.is_none() && d.color,
            NodeKind::Image(_) | NodeKind::Vector(_) | NodeKind::Clip(_) | NodeKind::Picture(_) => true,
            _ => false,
        }
    }
    pub fn bind(&self) -> Option<&BTreeMap<String, String>> {
        match self {
            NodeKind::Image(n) => Some(&n.bind),
            NodeKind::Compute(n) => Some(&n.bind),
            NodeKind::Draw(n) => Some(&n.bind),
            _ => None,
        }
    }
    pub fn params(&self) -> Option<&BTreeMap<String, Signal>> {
        match self {
            NodeKind::Image(n) => Some(&n.params),
            NodeKind::Compute(n) => Some(&n.params),
            NodeKind::Draw(n) => Some(&n.params),
            _ => None,
        }
    }
    pub fn kernel(&self) -> Option<&Kernel> {
        match self {
            NodeKind::Image(n) => Some(&n.kernel),
            NodeKind::Compute(n) => Some(&n.kernel),
            NodeKind::Draw(n) => Some(&n.kernel),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Node {
    pub id: String,
    /// Script call stack that created this node, innermost first.
    #[serde(default)]
    pub stack: Vec<Site>,
    /// Time origin in seconds: kernels in this node see `t` = video time − t0. Simulations start
    /// (run `init`) at t0. Signals are always in absolute video time.
    #[serde(default)]
    pub t0: f64,
    /// Seconds [from, to) during which the node runs. Outside, it is skipped and its texture is
    /// transparent. Default: always.
    #[serde(default)]
    pub when: Option<[f64; 2]>,
    #[serde(flatten)]
    pub kind: NodeKind,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Graph {
    /// Frame size in pixels.
    pub size: [u32; 2],
    pub fps: f64,
    /// Seconds.
    pub duration: f64,
    pub nodes: Vec<Node>,
    /// Id of the texture node that is the final picture.
    pub output: String,
    /// The soundtrack.
    #[serde(default)]
    pub audio: Vec<AudioItem>,
    /// 3D stages, described for inspection and checks.
    #[serde(default)]
    pub stages: Vec<StageMeta>,
    /// Ids named in the override layer that nothing in the script claimed (see `script::overrides_file`).
    #[serde(default)]
    pub overrides_unused: Vec<String>,
    /// Everything with an id that an override layer can address: (id, what it is, where it was created).
    #[serde(default)]
    pub editable: Vec<Editable>,
    /// Copies of elements (3D parts made with `element()`): what each promised and what it is.
    #[serde(default)]
    pub elements: Vec<ElementMeta>,
    /// Actors moving along tracks (cars in a race): for the race report and continuity checks.
    #[serde(default)]
    pub actors: Vec<ActorMeta>,
}

/// One actor on a track: how far it has driven and where across the track it is, over time.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ActorMeta {
    pub id: String,
    pub track: String,
    /// Length of one lap, meters.
    pub length: f64,
    /// Meters driven since the start (not wrapped: the second lap continues past `length`).
    pub s: Signal,
    /// Meters from the centerline, positive to the left of the direction of travel.
    pub lane: Signal,
}

/// Something a script made that an override layer can change by id.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Editable {
    pub id: String,
    /// "text", "rect", "object", "stage", "image", …
    pub kind: String,
    /// The values the script gave for what can be overridden (before any override).
    #[serde(default)]
    pub values: serde_json::Value,
    #[serde(default)]
    pub stack: Vec<Site>,
    /// Whether an override changed it.
    #[serde(default)]
    pub overridden: bool,
}

/// One copy of an element in the film.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ElementMeta {
    /// The copy's object id ("chair-left").
    pub id: String,
    /// The element's name ("chair").
    pub name: String,
    #[serde(default)]
    pub about: Option<String>,
    /// [width, height, depth] in meters, as declared and as built.
    pub declared: [f64; 3],
    pub actual: [f64; 3],
    /// Ways the element as built breaks its own contract, in words.
    #[serde(default)]
    pub issues: Vec<String>,
    /// Where the element was defined, and where this copy was made.
    #[serde(default)]
    pub defined: Vec<Site>,
    #[serde(default)]
    pub stack: Vec<Site>,
}

impl Graph {
    pub fn frame_count(&self) -> u32 {
        (self.duration * self.fps).round().max(1.0) as u32
    }

    pub fn index(&self) -> HashMap<&str, usize> {
        self.nodes.iter().enumerate().map(|(i, n)| (n.id.as_str(), i)).collect()
    }

    pub fn node(&self, id: &str) -> Option<&Node> {
        self.nodes.iter().find(|n| n.id == id)
    }

    /// Node indices needed to produce `output`, in execution order.
    /// Includes compute nodes that write a buffer something needed reads.
    pub fn needed(&self) -> Vec<usize> {
        self.needed_from(&[])
    }

    /// Like `needed`, with extra nodes to keep alive (e.g. an id buffer nothing composites).
    pub fn needed_from(&self, extra_roots: &[String]) -> Vec<usize> {
        let index = self.index();
        let mut keep: HashSet<usize> = HashSet::new();
        let mut stack: Vec<usize> = index.get(self.output.as_str()).copied().into_iter().collect();
        stack.extend(extra_roots.iter().filter_map(|r| index.get(r.as_str()).copied()));
        while let Some(i) = stack.pop() {
            if !keep.insert(i) {
                continue;
            }
            let node = &self.nodes[i];
            if let Some(bind) = node.kind.bind() {
                for target in bind.values() {
                    if let Some(&j) = index.get(bind_target(target).0) {
                        stack.push(j);
                    }
                }
            }
            // A draw target is the sum of every draw that renders into it.
            if let NodeKind::Draw(d) = &node.kind {
                if let Some(&j) = d.into.as_deref().and_then(|t| index.get(t)) {
                    stack.push(j);
                }
                for (j, other) in self.nodes.iter().enumerate() {
                    if matches!(&other.kind, NodeKind::Draw(o) if o.into.as_deref() == Some(node.id.as_str())) {
                        stack.push(j);
                    }
                }
            }
            // A buffer of objects with a ray-tracing structure needs the triangles it is built from.
            if let NodeKind::Buffer(BufferNode { rays: Some(r), .. }) = &node.kind {
                if let Some(&j) = index.get(r.tris.as_str()) {
                    stack.push(j);
                }
                for part in &r.parts {
                    if let Some(&j) = part.dynamic.as_deref().and_then(|d| index.get(d)) {
                        stack.push(j);
                    }
                }
            }
            // A buffer is only as good as the compute nodes that fill it.
            if matches!(node.kind, NodeKind::Buffer(_)) {
                for (j, other) in self.nodes.iter().enumerate() {
                    if let NodeKind::Compute(c) = &other.kind {
                        if c.bind.values().any(|t| *t == node.id) {
                            stack.push(j);
                        }
                    }
                }
            }
        }
        let mut order: Vec<usize> = keep.into_iter().collect();
        order.sort_unstable();
        order
    }

    /// Structural validation. Kernel-level checks (params, bindings vs. WGSL) happen at compile.
    pub fn validate(&self) -> Vec<Diagnostic> {
        let mut out = Vec::new();
        if self.size[0] == 0 || self.size[1] == 0 || self.size[0] % 4 != 0 || self.size[1] % 2 != 0 {
            out.push(Diagnostic::error(format!(
                "video size {}x{} is invalid: width must be a multiple of 4 and height even (H.264 chroma subsampling)",
                self.size[0], self.size[1]
            )));
        }
        if !(self.fps > 0.0 && self.fps <= 240.0) {
            out.push(Diagnostic::error(format!("fps {} is out of range (0, 240]", self.fps)));
        }
        if !(self.duration > 0.0) {
            out.push(Diagnostic::error(format!("duration {} must be > 0 seconds", self.duration)));
        }

        let mut seen: HashMap<&str, usize> = HashMap::new();
        for (i, node) in self.nodes.iter().enumerate() {
            if let Some(prev) = seen.insert(node.id.as_str(), i) {
                out.push(
                    Diagnostic::error(format!("duplicate node id {:?}", node.id))
                        .stack(&node.stack)
                        .note(format!("first defined at {}", self.nodes[prev].stack.first().map(|s| s.to_string()).unwrap_or_default())),
                );
            }
            let ids_before: Vec<&str> = self.nodes[..i].iter().map(|n| n.id.as_str()).collect();
            if let Some(bind) = node.kind.bind() {
                for (name, target) in bind {
                    let target = &bind_target(target).0.to_string();
                    if !ids_before.contains(&target.as_str()) {
                        let mut d = Diagnostic::error(format!(
                            "node {:?} binds `{name}` to {:?}, which is not an earlier node",
                            node.id, target
                        ))
                        .stack(&node.stack);
                        if self.nodes.iter().any(|n| n.id == *target) {
                            d = d.note("nodes run in creation order and may only read nodes created before them");
                        } else if let Some(s) = suggest(target, ids_before.iter().copied()) {
                            d = d.note(format!("did you mean {s:?}?"));
                        }
                        out.push(d);
                    }
                }
            }
            if let Some(params) = node.kind.params() {
                for (name, sig) in params {
                    check_signal(&mut out, &format!("node {:?} param `{name}`", node.id), sig, &node.stack);
                }
            }
            if let Some([a, b]) = node.when {
                if !(b > a) {
                    out.push(Diagnostic::error(format!("node {:?}: `when` window [{a}, {b}] is empty", node.id)).stack(&node.stack));
                }
            }
            if let NodeKind::Clip(c) = &node.kind {
                check_signal(&mut out, &format!("clip {:?} `at`", node.id), &c.at, &node.stack);
            }
            if let NodeKind::Buffer(b @ BufferNode { rays: Some(r), .. }) = &node.kind {
                let rows = b.has_live().then(|| b.live_rows().len());
                let tris = self.nodes[..i].iter().find(|n| n.id == r.tris).and_then(|n| match &n.kind {
                    NodeKind::Buffer(t) if t.bytes.is_some() => Some(t.count),
                    _ => None,
                });
                let problem = match (tris, rows) {
                    (None, _) => Some(format!("`rays.tris` must name the triangle buffer traceMeshes() made, created before this one; {:?} is not one", r.tris)),
                    (_, None) => Some("`rays` needs `live` rows: each row's position, offset, rotate, scale and visible place one object".to_string()),
                    (Some(_), Some(rows)) if rows != r.parts.len() => Some(format!("`rays.parts` has {} entries for {rows} rows", r.parts.len())),
                    (Some(count), _) => r.parts.iter().position(|p| p.tris == 0 || p.tri + p.tris > count).map(|k| format!("`rays.parts[{k}]` is outside the {count} triangles of {:?}", r.tris)),
                };
                if let Some(msg) = problem {
                    out.push(Diagnostic::error(format!("buffer {:?}: {msg}", node.id)).stack(&node.stack));
                }
            }
            match &node.kind {
                NodeKind::Buffer(b) if b.count == 0 => {
                    out.push(Diagnostic::error(format!("buffer {:?} has count 0", node.id)).stack(&node.stack));
                }
                NodeKind::Compute(c) if c.resample && (!c.stateless || c.substeps != 1) => {
                    out.push(Diagnostic::error(format!("compute {:?}: shutter sampling requires a stateless derive group with one substep", node.id)).stack(&node.stack));
                }
                NodeKind::Compute(c) if c.count == 0 || c.substeps == 0 => {
                    out.push(Diagnostic::error(format!("compute {:?} needs count > 0 and substeps > 0", node.id)).stack(&node.stack));
                }
                NodeKind::Compute(c) if c.repeats.iter().any(|r| r.1 == 0) => {
                    out.push(Diagnostic::error(format!("compute {:?} is inside a repeat() that runs 0 times", node.id)).stack(&node.stack));
                }
                NodeKind::Compute(c) if c.substeps as u64 * c.repeats.iter().map(|r| r.1 as u64).product::<u64>() > 65536 => {
                    let runs = c.substeps as u64 * c.repeats.iter().map(|r| r.1 as u64).product::<u64>();
                    out.push(
                        Diagnostic::error(format!("compute {:?} would run {runs} times per frame (substeps × repeats); the limit is 65536", node.id))
                            .stack(&node.stack)
                            .note("lower `substeps` or the repeat counts"),
                    );
                }
                NodeKind::Draw(d) if d.instances == 0 || d.vertices == 0 => {
                    out.push(Diagnostic::error(format!("draw {:?} needs instances > 0 and vertices > 0", node.id)).stack(&node.stack));
                }
                NodeKind::Draw(d) if d.msaa != 1 && d.msaa != 4 => {
                    out.push(Diagnostic::error(format!("draw {:?}: msaa must be 1 or 4, got {}", node.id, d.msaa)).stack(&node.stack));
                }
                NodeKind::Draw(d) if d.into.is_some() => {
                    let root = d.into.as_deref().unwrap();
                    match self.nodes[..i].iter().find(|n| n.id == root).map(|n| &n.kind) {
                        Some(NodeKind::Draw(r)) if r.into.is_none() => {}
                        Some(NodeKind::Draw(_)) => out.push(
                            Diagnostic::error(format!("draw {:?}: `into: {root:?}` must name the draw that owns the target, not one that itself draws into another", node.id)).stack(&node.stack),
                        ),
                        _ => out.push(Diagnostic::error(format!("draw {:?}: `into: {root:?}` is not an earlier draw node", node.id)).stack(&node.stack)),
                    }
                }
                NodeKind::Vector(v) => {
                    for item in &v.items {
                        check_item(&mut out, item, &node.id);
                        if let Some(f) = &item.xform().follow {
                            let what = format!("{} in vector {:?}", item.label(), node.id);
                            match self.stages.iter().find(|s| s.id == f.stage || s.output.as_deref() == Some(f.stage.as_str())) {
                                None => out.push(Diagnostic::error(format!("{what}: `follow.stage` is not a 3D stage")).stack(item.stack()).note("pass the texture returned by stage()")),
                                Some(s) if !s.objects.iter().any(|o| o.id == f.object) => {
                                    let ids: Vec<&str> = s.objects.iter().map(|o| o.id.as_str()).collect();
                                    let mut d = Diagnostic::error(format!("{what}: the stage has no object {:?} to follow", f.object)).stack(item.stack());
                                    if let Some(sug) = suggest(&f.object, ids.iter().copied()) {
                                        d = d.note(format!("did you mean {sug:?}?"));
                                    }
                                    out.push(d.note(format!("objects in that stage: {}", ids.join(", "))));
                                }
                                _ => {}
                            }
                        }
                        if let VectorItem::Group { items, .. } = item {
                            fn nested(items: &[VectorItem], out: &mut Vec<Diagnostic>) {
                                for it in items {
                                    if it.xform().follow.is_some() {
                                        out.push(Diagnostic::error(format!("{}: `follow` only works on items placed directly in vector([...]), not inside a group", it.label())).stack(it.stack()).note("put `follow` on the group instead"));
                                    }
                                    if let VectorItem::Group { items, .. } = it {
                                        nested(items, out);
                                    }
                                }
                            }
                            nested(items, &mut out);
                        }
                    }
                }
                _ => {}
            }
        }

        match self.node(&self.output) {
            None => out.push(Diagnostic::error(format!("output {:?} is not a node in the graph", self.output))),
            Some(n) if !n.kind.is_texture() => out.push(
                Diagnostic::error(format!("output {:?} is a {} node; the output must be an image, draw or vector node", n.id, n.kind.name()))
                    .stack(&n.stack),
            ),
            _ => {}
        }
        out
    }
}

fn check_item(out: &mut Vec<Diagnostic>, item: &VectorItem, node_id: &str) {
    let x = item.xform();
    let what = format!("{} in vector {:?}", item.label(), node_id);
    let mut signals: Vec<(&str, &Signal, usize)> = vec![
        ("offset", &x.offset, 2),
        ("scale", &x.scale, 1),
        ("rotate", &x.rotate, 1),
        ("opacity", &x.opacity, 1),
        ("color", &x.color, 4),
    ];
    if let Some(st) = item.stroke() {
        signals.push(("stroke.color", &st.color, 4));
        signals.push(("stroke.width", &st.width, 1));
    }
    if let VectorItem::Rect { draw, .. } | VectorItem::Ellipse { draw, .. } | VectorItem::Path { draw, .. } = item {
        signals.push(("draw", draw, 1));
    }
    for (pname, sig, arity) in signals {
        check_signal(out, &format!("{what} `{pname}`"), sig, item.stack());
        if pname == "scale" && sig.arity() == 2 {
            continue; // [sx, sy]
        }
        if sig.arity() != arity {
            out.push(Diagnostic::error(format!("{what}: `{pname}` needs {arity} component(s), got {}", sig.arity())).stack(item.stack()));
        }
    }
    if let VectorItem::Group { items, .. } = item {
        for child in items {
            check_item(out, child, node_id);
        }
    }
}

fn check_signal(out: &mut Vec<Diagnostic>, what: &str, sig: &Signal, stack: &[Site]) {
    let Signal::Keys { keys, .. } = sig else { return };
    if keys.is_empty() {
        out.push(Diagnostic::error(format!("{what}: keyframes are empty")).stack(stack));
        return;
    }
    let arity = keys[0].1.len();
    for (i, k) in keys.iter().enumerate() {
        if k.1.len() != arity {
            out.push(
                Diagnostic::error(format!("{what}: key {i} has {} component(s) but key 0 has {arity}", k.1.len())).stack(stack),
            );
        }
        if i > 0 && k.0 < keys[i - 1].0 {
            out.push(
                Diagnostic::error(format!("{what}: key times must not decrease ({} comes after {})", k.0, keys[i - 1].0)).stack(stack),
            );
        }
        if !k.2.is_known() {
            let name = match &k.2 {
                Ease::Named(n) => n.clone(),
                Ease::Bezier(_) => String::new(),
            };
            let mut d = Diagnostic::error(format!("{what}: unknown ease {name:?}")).stack(stack);
            if let Some(s) = suggest(&name, EASE_NAMES.iter().copied()) {
                d = d.note(format!("did you mean {s:?}?"));
            }
            out.push(d.note(format!("eases: {} or a cubic-bezier [x1, y1, x2, y2]", EASE_NAMES.join(", "))));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signals_interpolate_and_loop() {
        let s: Signal = serde_json::from_str(r#"{"keys":[[0,0,"linear"],[2,10,"linear"]]}"#).unwrap();
        assert_eq!(s.scalar(-1.0), 0.0);
        assert_eq!(s.scalar(1.0), 5.0);
        assert_eq!(s.scalar(9.0), 10.0);
        let s: Signal = serde_json::from_str(r#"{"keys":[[0,[0,0],"linear"],[2,[10,20],"linear"]],"loop":"pingpong"}"#).unwrap();
        assert_eq!(s.eval(3.0), vec![5.0, 10.0]);
        let c: Signal = serde_json::from_str("[1,2,3]").unwrap();
        assert_eq!(c.arity(), 3);
    }

    #[test]
    fn node_json_roundtrip() {
        let j = r#"{"id":"a","kind":"image","kernel":{"code":"fn image(uv: vec2f) -> vec4f { return vec4f(1.0); }"},"scale":0.5}"#;
        let n: Node = serde_json::from_str(j).unwrap();
        let NodeKind::Image(img) = &n.kind else { panic!() };
        assert_eq!(img.target.scale, Some(0.5));
        assert_eq!(img.kernel.line, 1);
    }
}
