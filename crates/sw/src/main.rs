//! `sw` — the Scenewright command line.
//!
//! The core object is a scene document (NAME.scene.json): made, changed and read back here
//! without a GPU, and drawn by every command below. There is no hidden state: a command reads the
//! file, and the only thing that changes it is `sw do`.
//!
//!   sw new      room.scene.json              an empty scene
//!   sw ops                                   the operations `sw do` takes
//!   sw do       room.scene.json '{"op":…}'   change it: all or nothing, answers with facts
//!   sw describe room.scene.json              every object: size, place, what it rests on; issues
//!   sw measure  room.scene.json a b          two objects against each other
//!   sw view     room.scene.json -o v.png     a picture (--looks front,right,top,persp for four)
//!   sw undo / sw log room.scene.json         take a step back; list the steps
//!   sw export   room.scene.json -o room.glb  for other 3D tools
//!
//! A film is a script (film.ts) that composites scenes, 2D and footage over time. Every command
//! below takes either a scene file or a script.
//!
//!   sw check   film.ts                      types, script, graph, kernels, sample frames
//!   sw render  film.ts -o film.mp4          the video
//!   sw frame   film.ts --at 2.5 -o f.png    one frame of any node, as a PNG
//!   sw sheet   film.ts -o sheet.png         many frames in one captioned image
//!   sw stats   film.ts --at 2.5             the same frame as numbers
//!   sw probe   film.ts --at 2.5 --pixel 960,540   what is at this pixel, and which line made it
//!   sw inspect film.ts --at 2.5             every text and shape: box, opacity, size
//!   sw audio   film.ts                      the soundtrack as numbers
//!   sw graph   film.ts                      the nodes and where each was created
//!   sw fonts   [filter]                     font families text() can use
//!   sw profile film.ts                      milliseconds per node

use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::Instant;

use anyhow::{Context, Result};
use clap::{Args, Parser, Subcommand};
use scenewright::diag::{Diagnostic, Failure};
use scenewright::exec::{Engine, Program};
use scenewright::graph::NodeKind;
use scenewright::perceive::{capture, stats, write_png, Region};
use scenewright::script::{run_script, ScriptOutput};
use scenewright::sink::{Present, Quality, VideoSink};

mod scene_cmd;
mod objective;
mod direct_cmd;
mod motion;
mod rehearsal;
mod checkpoint;
mod critique;
mod examples;
mod guide;
mod assets;
mod image_error;
mod exr;
mod query;
mod explain;
mod check_report;
mod serve;

#[derive(Parser)]
#[command(name = "sw", version, about = "Scenewright: a programmatic 3D engine for agents — a scene document changed by operations, drawn on the GPU", after_help = "Start: sw new room.scene.json · sw ops · sw do room.scene.json '{\"op\":\"add\",…}' · sw describe room.scene.json · sw view room.scene.json")]
struct Cli {
    #[command(subcommand)]
    command: Cmd,
}

#[derive(Args)]
struct Common {
    /// A scene file (NAME.scene.json) or an authoring script (.ts)
    script: PathBuf,
    /// Preview scale: 0.5 renders every texture at half resolution (4x fewer pixels)
    #[arg(long, default_value_t = 1.0)]
    scale: f64,
    /// Limit multi-sample kernels (the path tracer) to this many samples per frame. `check`, `sheet` and `inspect` use small limits by themselves
    #[arg(long)]
    samples: Option<u32>,
    /// Draw path-traced stages with the fast real-time renderer instead (for quick looks at layout and motion)
    #[arg(long)]
    realtime: bool,
    /// Run the script as written, ignoring its override layer (film.overrides.json)
    #[arg(long)]
    no_overrides: bool,
    /// Render path-traced stages in their fast mode (`quality: "fast"`): many times quicker, slightly softer light
    #[arg(long)]
    fast: bool,
    /// Trace rays with the hierarchy walk written in WGSL even if the GPU has ray-tracing hardware
    #[arg(long)]
    software_rays: bool,
    /// Scene files: take the picture with this camera of the scene
    #[arg(long, conflicts_with = "look")]
    camera: Option<String>,
    /// Scene files: a fixed look at everything instead of a camera: front | back | left | right | top | persp
    #[arg(long)]
    look: Option<String>,
    /// Scene files: draw with the path tracer whatever the scene's render.engine says
    #[arg(long, conflicts_with = "realtime")]
    pathtrace: bool,
    /// Scene files: every object in a flat color of its own (to tell parts apart)
    #[arg(long)]
    clay: bool,
    /// Show an unlit scene surface diagnostic
    #[arg(long, value_parser=["normals","albedo","roughness","metallic","depth","uv","curvature","emission"], conflicts_with_all=["clay","pathtrace"])]
    pass: Option<String>,
    /// Scene files: picture size, WIDTHxHEIGHT, instead of the scene's render.size
    #[arg(long)]
    size: Option<String>,
    /// Scene files: leave these objects (and what is below them) out of the picture, e.g. room/ceiling,room/wall.front
    #[arg(long, value_delimiter = ',')]
    hide: Vec<String>,
    /// The scene file this command was given, when `script` is the film made to draw it.
    #[arg(skip)]
    scene: Option<PathBuf>,
}

impl Common {
    /// A scene file is drawn by a small film made for it (see `scene_cmd::scene_film`): from here on, that film is the script.
    fn prepare(&mut self, looks: Option<&[String]>, exr: bool) -> Result<()> {
        if !scene_cmd::is_scene(&self.script) {
            let flag = [("--camera", self.camera.is_some()), ("--look", self.look.is_some()), ("--pathtrace", self.pathtrace), ("--clay", self.clay), ("--pass", self.pass.is_some()), ("--size", self.size.is_some()), ("--hide", !self.hide.is_empty())].into_iter().find(|f| f.1);
            if let Some((name, _)) = flag {
                anyhow::bail!("{name} is for scene files (NAME.scene.json); {} is a script, which chooses these itself", self.script.display());
            }
            anyhow::ensure!(looks.is_none(), "`sw view` shows scene files (NAME.scene.json); for a script use `sw frame` or `sw sheet`");
            return Ok(());
        }
        if exr {
            anyhow::ensure!(!self.realtime && self.pass.is_none() && looks.is_none(), "linear EXR output needs a single path-traced view");
            self.pathtrace = true;
        }
        let flags = scene_cmd::ViewFlags { exr, camera: self.camera.clone(), look: self.look.clone(), pathtrace: self.pathtrace, realtime: self.realtime, clay: self.clay, pass:self.pass.clone(), size: self.size.clone(), samples: None, hide: self.hide.clone() };
        let film = scene_cmd::scene_film(&self.script, &flags, looks)?;
        self.scene = Some(std::mem::replace(&mut self.script, film));
        Ok(())
    }
}

/// An engine set up for this command: `quick` is the sample limit used when the user gave none.
fn engine_for(common: &Common, quick: Option<u32>) -> Result<Engine> {
    scenewright::script::REALTIME_ONLY.store(common.realtime, std::sync::atomic::Ordering::Relaxed);
    scenewright::script::NO_OVERRIDES.store(common.no_overrides, std::sync::atomic::Ordering::Relaxed);
    scenewright::script::FAST_RENDER.store(common.fast, std::sync::atomic::Ordering::Relaxed);
    let mut engine = Engine::new()?;
    scenewright::script::HARDWARE_RAYS.store(engine.gpu.ray_query && !common.software_rays, std::sync::atomic::Ordering::Relaxed);
    engine.max_samples = common.samples.or(quick);
    Ok(engine)
}

#[derive(Args)]
struct At {
    /// Time in seconds
    #[arg(long, short = 't', visible_alias = "time", conflicts_with = "frame")]
    at: Option<f64>,
    /// Frame index (alternative to --at)
    #[arg(long)]
    frame: Option<u32>,
    /// Node id to look at. Default: the graph output
    #[arg(long)]
    node: Option<String>,
}

#[derive(Subcommand)]
enum Cmd {
    /// Make an empty scene file (NAME.scene.json)
    New {
        /// The scene file to make
        file: PathBuf,
        /// Replace the file if it exists
        #[arg(long)]
        force: bool,
    },
    /// Change a scene: apply operations (JSON), all of them or none, and print what is now true —
    /// sizes, positions, what rests on what, new problems. `sw ops` lists the operations
    Do {
        /// The scene file
        file: PathBuf,
        /// Operations as JSON: one object, an array, or several arguments
        ops: Vec<String>,
        /// Read the operations from a file instead (- for standard input): an array, or one object per line
        #[arg(long, short = 'f')]
        file_ops: Option<PathBuf>,
        /// Check and report, but leave the scene file as it is
        #[arg(long)]
        dry_run: bool,
        /// Print JSON
        #[arg(long)]
        json: bool,
    },
    /// A scene in words: every object's kind, size, position and what it rests on; cameras, light,
    /// and what is probably wrong (things in mid-air, things inside each other, a camera seeing nothing)
    Describe {
        /// The scene file
        file: PathBuf,
        /// Only this object and what is below it
        path: Option<String>,
        /// Only objects with this tag
        #[arg(long)]
        tag: Option<String>,
        /// List this many levels; deeper ones are counted
        #[arg(long)]
        depth: Option<usize>,
        /// Print JSON (boxes, origins, camera positions, issues)
        #[arg(long)]
        json: bool,
    },
    /// Two objects of a scene against each other: distance, direction, clear space, overlap
    Measure {
        /// The scene file
        file: PathBuf,
        a: String,
        b: String,
        /// Print JSON
        #[arg(long)]
        json: bool,
    },
    /// Take back the last `sw do` on a scene
    Undo {
        /// The scene file
        file: PathBuf,
    },
    /// The steps (`sw do` calls) that made a scene what it is
    Log {
        /// The scene file
        file: PathBuf,
        /// Print JSON: every step's operations
        #[arg(long)]
        json: bool,
    },
    /// List the operations `sw do` takes, with an example of each
    Ops,
    /// Explain a pixel using actual rasterized material properties before lens effects
    Explain {
        file:PathBuf,
        #[arg(long)] pixel:String,
        #[arg(long)] camera:Option<String>,
        #[arg(long,default_value_t=0.0)] at:f64,
    },
    /// Query the closest point of a scene object at rest (world metres)
    Query {
        file:PathBuf,
        path:String,
        #[arg(long, allow_hyphen_values=true)] at:String,
    },
    /// Evaluate a named scene field at a local X,Y,Z coordinate
    Evaluate {
        file: PathBuf, field: String,
        #[arg(long, allow_hyphen_values=true)] at:String,
        #[arg(long, default_value="0,1,0", allow_hyphen_values=true)] normal:String,
        #[arg(long, default_value="0,0", allow_hyphen_values=true)] uv:String,
        #[arg(long, default_value_t=0.0)] time:f64,
    },
    /// Seeded, area-weighted local samples with normals and UV coordinates
    Sample {
        file: PathBuf, path:String,
        #[arg(long, default_value_t=10)] points:usize,
        #[arg(long, default_value_t=0)] seed:u64,
    },
    /// Query stable feature IDs and adjacency on an editable cage, before the finishing modifiers.
    Mesh {
        file: PathBuf, path: String,
        /// A JSON query, e.g. '{"domain":"face","where":{"normal":[0,1,0],"angle":15}}'
        #[arg(long)] select: Option<String>,
        /// Maximum matching records to include. Counts still cover the whole set.
        #[arg(long,default_value_t=12)] limit: usize,
        /// Draw the full selection on the local cage in four views. Writes a new PNG.
        #[arg(long)] preview: Option<PathBuf>,
    },
    /// Inspect source sizes, mip levels and physical texture memory, without rendering.
    Textures {
        file: PathBuf,
        /// Model a GPU or browser dimension cap in texels
        #[arg(long,default_value_t=16384)] limit:u32,
        /// Preview a different residency budget. Only maps with explicit priority can shrink.
        #[arg(long)] budget_mib: Option<u32>,
    },
    /// Report the compiled geometry, material bindings and field dependencies
    Analyze {
        file:PathBuf,
        path:Option<String>,
    },
    /// Evaluate console.log and export const study = (t:number) => ({...}) without rendering.
    Study {
        file: PathBuf,
        /// Sample times in seconds. Order and repetitions are preserved.
        #[arg(long, value_delimiter=',', default_value="0", allow_negative_numbers=true)]
        at: Vec<f64>,
        /// Emit compact JSON including logs. Diagnostics always go to stderr.
        #[arg(long)] json: bool,
        /// Save the samples and logs as .json to load with JSON.parse(readText(path)).
        #[arg(short,long)] out: Option<PathBuf>,
    },
    /// Verify a film's exported checks, or pass -f / --contacts for a scene.
    Verify {
        file: PathBuf,
        #[arg(short='f',long)] spec: Option<PathBuf>,
        /// Structured film results, even on a failed check. Scene reports are always JSON.
        #[arg(long)] json: bool,
        /// Save film requirements to a new file before editing.
        #[arg(long,conflicts_with_all=["spec","contacts","contract"])] save_contract: Option<PathBuf>,
        /// Fail if a saved check, window, tolerance, native path set or clock changed.
        #[arg(long,conflicts_with_all=["spec","contacts"])] contract: Option<PathBuf>,
        /// Measure all scheduled rigid box contacts as JSON.
        #[arg(long,conflicts_with="spec")] contacts: bool,
    },
    /// Search and extract runnable offline examples.
    Examples { #[command(subcommand)] action: examples::Action },
    /// Consecutive frames and enlarged details around a scheduled impact or time in seconds.
    InspectMotion {
        #[command(flatten)] common: Common,
        #[arg(long,default_value="impact")] around:String,
        /// One-based impact number, in chronological order.
        #[arg(long,default_value_t=1)] index:usize,
        #[arg(long,default_value_t=7)] frames:u32,
        #[arg(short,long,default_value="motion.png")] out:String,
    },
    /// Select frames adaptively, save a sheet, and diagnose motion, exposure and continuity
    Preview {
        #[command(flatten)] common: Common,
        #[command(flatten)] options: critique::Options,
    },
    /// Report visual and temporal defects with suggested corrections. Use --all for every frame.
    Critique {
        #[command(flatten)] common: Common,
        #[command(flatten)] options: critique::Options,
    },
    /// Plan camera movement, subject visibility and lighting. Suggest editable scene operations.
    Direct { #[command(flatten)] options: direct_cmd::Options },
    /// Optimize numeric parameters in a proposed batch without modifying the source scene
    Fit {
        file: PathBuf,
        #[arg(short = 'f', long)] spec: PathBuf,
        /// Optional operations file, ready for sw do
        #[arg(short, long)] out: Option<PathBuf>,
    },
    /// A picture of a scene: from its camera, another (--camera), a fixed look (--look top), or
    /// several looks in one captioned picture (--looks front,right,top,persp)
    View {
        #[command(flatten)]
        common: Common,
        /// Several looks in one picture: camera names and/or front, back, left, right, top, persp
        #[arg(long, value_delimiter = ',', conflicts_with_all = ["camera", "look"])]
        looks: Option<Vec<String>>,
        /// Time in seconds (for scenes with animation)
        #[arg(long, short = 't', default_value_t = 0.0)]
        at: f64,
        /// Output PNG or scene-linear, multilayer .exr. Default: out/NAME.png
        #[arg(short, long)]
        out: Option<String>,
    },
    /// Render the video to an MP4
    Render {
        #[command(flatten)]
        common: Common,
        /// Output file
        #[arg(short, long, default_value = "out/video.mp4")]
        out: String,
        /// draft (fastest, bigger file) | final | high | hardware
        #[arg(long, default_value = "final")]
        quality: String,
        /// Start time in seconds
        #[arg(long)]
        from: Option<f64>,
        /// End time in seconds
        #[arg(long)]
        to: Option<f64>,
        /// Render every frame but skip encoding (measures render speed)
        #[arg(long)]
        no_encode: bool,
        #[command(flatten)]
        checkpoints: checkpoint::Options,
        /// Only this shot: 1 is from the start to the first cut, 2 from there to the next, …
        /// (cuts come from cameras([...]); `sw race` and `sw review` list them)
        #[arg(long, conflicts_with_all = ["from", "to"])]
        shot: Option<usize>,
    },
    /// Write a frame of any texture node as PNG, PFM or OpenEXR
    Frame {
        #[command(flatten)]
        common: Common,
        #[command(flatten)]
        at: At,
        /// Output file
        #[arg(short, long, default_value = "out/frame.png")]
        out: String,
    },
    /// Many frames in one PNG, each captioned with its time: the whole video at a glance
    Sheet {
        #[command(flatten)]
        common: Common,
        /// How many evenly spaced frames
        #[arg(long, default_value_t = 8)]
        count: u32,
        /// Exact times in seconds instead: 0,1.5,3
        #[arg(long)]
        times: Option<String>,
        /// Spread the frames over part of the video: start here (seconds)
        #[arg(long)]
        from: Option<f64>,
        /// …and end here (seconds)
        #[arg(long)]
        to: Option<f64>,
        /// Tiles per row
        #[arg(long, default_value_t = 4)]
        cols: u32,
        /// Tile width in pixels
        #[arg(long, default_value_t = 480)]
        tile: u32,
        /// Node id to look at. Default: the graph output
        #[arg(long)]
        node: Option<String>,
        /// Output file
        #[arg(short, long, default_value = "out/sheet.png")]
        out: String,
    },
    /// Watch the film where it matters: a strip of frames from a second before to a second after
    /// every cut and every moment the motion checks flag (objects passing through each other,
    /// jumps, camera rushes). One PNG per moment, and a list of them
    Review {
        #[command(flatten)]
        common: Common,
        /// Folder for the strips
        #[arg(short, long, default_value = "out/review")]
        out: String,
        /// Frames per strip
        #[arg(long, default_value_t = 9)]
        frames: u32,
        /// Seconds on each side of a moment
        #[arg(long, default_value_t = 1.0)]
        around: f64,
        /// Tile width in pixels
        #[arg(long, default_value_t = 320)]
        tile: u32,
        /// At most this many moments (the earliest first)
        #[arg(long, default_value_t = 40)]
        limit: usize,
    },
    /// The race at a glance: every car's place, lap, lane and speed at the start, at every cut and
    /// at the end (or at the times given)
    Race {
        #[command(flatten)]
        common: Common,
        /// Times in seconds instead: 0,12.5,30
        #[arg(long)]
        times: Option<String>,
        /// As JSON
        #[arg(long)]
        json: bool,
    },
    /// Measure one frame of any texture node: brightness, contrast, clipping, NaNs, where the content is
    Stats {
        #[command(flatten)]
        common: Common,
        #[command(flatten)]
        at: At,
        /// Region in video pixels: x,y,w,h
        #[arg(long)]
        region: Option<String>,
        /// Print JSON
        #[arg(long)]
        json: bool,
    },
    /// A buffer as numbers at one moment: each field's range, mean and bad values, and some rows.
    /// The way to see what a simulation is doing
    Table {
        #[command(flatten)]
        common: Common,
        #[command(flatten)]
        at: At,
        /// Rows to print: "0-9" (default), "100-120", or "all"
        #[arg(long, default_value = "0-9")]
        rows: String,
        /// Also measure how far a position field is from a point: "x,y,z" or "x,y" (the first vector
        /// field is used; name another with "x,y,z:field"). Answers "is anything inside the ball?"
        #[arg(long)]
        distance_to: Option<String>,
        /// Print JSON (statistics and the chosen rows)
        #[arg(long)]
        json: bool,
    },
    /// What is at a pixel: its value in every texture node, and the source line that made each node
    Probe {
        #[command(flatten)]
        common: Common,
        #[command(flatten)]
        at: At,
        /// Pixel in video coordinates: x,y
        #[arg(long)]
        pixel: String,
        /// Also print the full call stack that created each node
        #[arg(long)]
        stacks: bool,
    },
    /// Validate everything without rendering the video: types, script, graph, kernels, sample frames
    Check {
        #[command(flatten)]
        common: Common,
        /// Emit one JSON report with source sites, suggestions and sample statistics
        #[arg(long)]
        json: bool,
        /// Skip the TypeScript type check
        #[arg(long)]
        no_types: bool,
        /// Fail (exit code 1) on warnings too
        #[arg(long)]
        strict: bool,
    },
    /// Every text and shape at one moment: where it is, how big, how visible
    Inspect {
        #[command(flatten)]
        common: Common,
        #[command(flatten)]
        at: At,
        /// Also list items that are fully transparent at this moment
        #[arg(long)]
        all: bool,
        /// Print JSON
        #[arg(long)]
        json: bool,
    },
    /// The soundtrack as numbers: tracks, loudness per second, clipping, silences
    Audio {
        #[command(flatten)]
        common: Common,
        /// Also write the mix as a WAV file
        #[arg(short, long)]
        out: Option<String>,
    },
    /// List the font families text() can use
    Fonts {
        /// Only families whose name contains this text
        filter: Option<String>,
    },
    /// List the graph's nodes and where each was created
    Graph {
        #[command(flatten)]
        common: Common,
        /// Print the graph as JSON
        #[arg(long)]
        json: bool,
    },
    /// Keep the script open and answer over HTTP: a live viewport in the browser, and a JSON API
    /// (frames, inspection, picking, buffers, overrides) that answers in milliseconds.
    /// The session rebuilds whenever the script or a file it uses changes
    Serve {
        #[command(flatten)]
        common: Common,
        /// Port on this machine
        #[arg(long, default_value_t = 7878)]
        port: u16,
    },
    /// Change something the script made, by id, without editing the script. Changes are kept in
    /// an override layer beside it (film.overrides.json) and applied on every run.
    /// `sw override film.ts` lists what can be changed; `sw override film.ts title at=[120,300] color='"#ffd166"'` sets values (JSON);
    /// `key=null` removes one; `--remove` removes the id; `--clear` removes the layer
    Override {
        /// The authoring script (.ts)
        script: PathBuf,
        /// The id to change
        id: Option<String>,
        /// key=value pairs; values are JSON (numbers, [x, y], "text"). Use a dot for nested keys: camera.azimuth=40
        values: Vec<String>,
        /// Remove this id from the layer
        #[arg(long)]
        remove: bool,
        /// Remove the whole layer
        #[arg(long)]
        clear: bool,
    },
    /// Export the film as a folder a browser can play by itself: the graph, its kernels as WGSL
    /// and a small WebGPU player (index.html). Kernels, buffers and simulations run in the
    /// browser; text, shapes and footage are drawn here and played back as pictures. No sound yet
    Web {
        #[command(flatten)]
        common: Common,
        /// Output folder
        #[arg(short, long, default_value = "out/web")]
        out: PathBuf,
    },
    /// Run a package's golden-frame tests: render its test scripts and compare with the stored pictures
    Test {
        /// The package folder (holding sw-package.json)
        package: PathBuf,
        /// Store what is rendered now as the new golden pictures
        #[arg(long)]
        update: bool,
        /// Run only the test with this name
        #[arg(long)]
        only: Option<String>,
    },
    /// The shape of a 3D element, not its look: clay, zebra stripes (kinks show creases) and
    /// see-through (magenta where a camera sees into the model: holes, gaps), from four sides,
    /// with a check of every part (holes, faceting, parts sunk in others). With --reference, its
    /// outline compared with a photo or drawing of the real thing
    Shape {
        /// The element's file (default-exports element(...))
        element: PathBuf,
        /// Output file
        #[arg(short, long, default_value = "out/shape.png")]
        out: String,
        /// A picture of the real thing on a plain background: compare outlines
        #[arg(long)]
        reference: Option<PathBuf>,
        /// Which way the reference looks: front34 | front | side | top | rear34 | rear
        #[arg(long, default_value = "side")]
        view: String,
        /// Faceting threshold in degrees (smooth-shaded edges bending more than this)
        #[arg(long, default_value_t = 20.0)]
        facet: f64,
        /// Skip the per-part checks (faster for big models)
        #[arg(long)]
        no_check: bool,
    },
    /// A scene as a .glb file other 3D tools open (`sw export room.scene.json -o room.glb`): one
    /// mesh per object where it stands, with its material. Or a 3D element's parts as model.bin +
    /// model.json for tools outside the engine
    Export {
        /// A scene file, or an element's file (default-exports element(...))
        element: PathBuf,
        /// The .glb to write (a scene), or the folder to write into (an element)
        #[arg(short, long, default_value = "out/export")]
        out: PathBuf,
    },
    /// Search animated shader studies by ID, title or collection (see sw doc scenewright/std study).
    Studies {
        /// All words must match. With --source, pass one exact ID.
        words: Vec<String>,
        /// Search reusable functions and show WGSL signatures.
        #[arg(long)]
        functions: bool,
        /// Include upstream paths and animated preview URLs.
        #[arg(long)]
        json: bool,
        /// Print the complete editable WGSL draw kernel.
        #[arg(long, conflicts_with = "json")]
        source: bool,
    },
    /// Search, preview, import, rig, retarget or verify portable asset packages.
    #[command(disable_help_flag = true)]
    Assets {
        #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
        args: Vec<std::ffi::OsString>,
    },
    /// Read one relevant section of the built-in agent guide. Try sw guide grip or sw guide --list.
    Guide {
        /// A module, method, quoted heading or keywords. All words must occur.
        words: Vec<String>,
        /// Only show the matching section titles.
        #[arg(long)]
        list: bool,
        /// Return matching titles and the selected section as JSON.
        #[arg(long)]
        json: bool,
    },
    /// Print a module's exported functions and types with their documentation:
    /// `sw doc scenewright/stage`, `sw doc scenewright/std over`, `sw doc packages/cloth`
    Doc {
        /// A library module ("scenewright/std", "scenewright/stage", …), a package folder, or a .ts file
        module: String,
        /// Show only exports whose name contains this (the full entry, with every field)
        name: Option<String>,
    },
    /// Milliseconds per node, measured on the GPU
    Profile {
        #[command(flatten)]
        common: Common,
        #[command(flatten)]
        at: At,
        /// Frames to average over
        #[arg(long, default_value_t = 8)]
        frames: u32,
    },
}

struct Session {
    engine: Engine,
    program: Program,
    script_ms: f64,
    compile_ms: f64,
}

fn load(script: &Path, engine: &mut Engine) -> Result<ScriptOutput> {
    let out = run_script(script, &mut engine.fonts)?;
    // An override layer changes what the script alone would make: always say so.
    if out.overrides_applied > 0 || !out.graph.overrides_unused.is_empty() {
        let file = scenewright::script::overrides_file(script);
        let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if out.overrides_applied > 0 {
            eprintln!("note: {name} changes {} thing(s) the script made (`sw override {}` lists them; --no-overrides ignores the layer)", out.overrides_applied, script.display());
        }
        for id in &out.graph.overrides_unused {
            eprintln!("warning: {name} has an entry for {id:?}, but nothing in the script has that id — it has no effect");
        }
    }
    Ok(out)
}

fn open(common: &Common) -> Result<Session> {
    Ok(compile_session(common, None)?.0)
}

fn compile_session(common: &Common, resume: Option<(&checkpoint::Options, &str)>) -> Result<(Session, String)> {
    anyhow::ensure!(common.scale > 0.0 && common.scale <= 4.0, "--scale must be in (0, 4]");
    let mut engine = engine_for(common, None)?;
    let out = load(&common.script, &mut engine)?;
    let signature = if resume.is_some_and(|(options, out_path)| options.interval(out.graph.frame_count(), out.graph.fps, out_path).is_some()) { checkpoint::key(&out, common, &engine)? } else { String::new() };
    let script_ms = out.timings.run_ms;
    let t = Instant::now();
    let program = Program::compile(&mut engine, out.graph, common.scale)?;
    for w in &program.warnings {
        eprint!("{w}");
    }
    Ok((Session { engine, program, script_ms, compile_ms: t.elapsed().as_secs_f64() * 1e3 }, signature))
}

fn frame_of(at: &At, program: &Program) -> Result<u32> {
    let total = program.graph.frame_count();
    let f = match (at.frame, at.at) {
        (Some(f), _) => f,
        (None, Some(t)) => (t * program.fps()).round().max(0.0) as u32,
        (None, None) => total / 2,
    };
    anyhow::ensure!(
        f < total,
        "frame {f} ({:.3}s) is past the end: the video has {total} frames ({:.3}s)",
        f as f64 / program.fps(),
        program.graph.duration
    );
    Ok(f)
}

/// One column of a buffer: a field's component, a vector field's length, or a distance.
struct TableCol {
    name: String,
    min: f64,
    max: f64,
    mean: f64,
    spread: f64,
    /// Root of the mean square: the typical size of the values, whatever their sign.
    rms: f64,
    bad: usize,
    /// Which row holds the smallest and the largest value.
    at: (usize, usize),
}

struct BufferTable {
    id: String,
    count: usize,
    stride: u32,
    cols: Vec<TableCol>,
    /// Names of the per-row values, and the chosen rows.
    names: Vec<String>,
    rows: Vec<(usize, Vec<f64>)>,
}

/// Read a buffer (after its frame has been rendered) as statistics and rows `from..to`.
fn read_table(engine: &Engine, program: &Program, id: &str, from: usize, to: usize, distance_to: Option<&str>) -> Result<BufferTable> {
    use scenewright::wgsl::{FieldInfo, Scalar};
    let buffers: Vec<String> = program.buffer_nodes().iter().map(|b| b.to_string()).collect();
    anyhow::ensure!(buffers.iter().any(|b| b == id), "no buffer {id:?}. Buffers: {}", buffers.join(", "));
    let (bytes, stride) = program.read_buffer(engine, id).unwrap()?;
    let fields = program.buffer_fields(id).unwrap_or(&[]).to_vec();
    anyhow::ensure!(!fields.is_empty(), "buffer {id:?} has elements that are not a flat struct of numbers and vectors, so it cannot be printed as a table");
    let count = bytes.len() / stride.max(1) as usize;
    let value = |row: usize, f: &FieldInfo, c: usize| -> f64 {
        let o = row * stride as usize + f.offset as usize + c * 4;
        let b = [bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]];
        match f.scalar {
            Scalar::F32 => f32::from_le_bytes(b) as f64,
            Scalar::I32 => i32::from_le_bytes(b) as f64,
            Scalar::U32 => u32::from_le_bytes(b) as f64,
        }
    };
    // Least, mean, greatest over the finite values; how many are not finite.
    let column = |name: String, of: &dyn Fn(usize) -> f64| -> TableCol {
        let (mut min, mut max, mut sum, mut sq, mut bad, mut at) = (f64::INFINITY, f64::NEG_INFINITY, 0.0, 0.0, 0usize, (0, 0));
        for r in 0..count {
            let v = of(r);
            if !v.is_finite() {
                bad += 1;
                continue;
            }
            if v < min {
                min = v;
                at.0 = r;
            }
            if v > max {
                max = v;
                at.1 = r;
            }
            sum += v;
            sq += v * v;
        }
        let n = (count - bad).max(1) as f64;
        let mean = sum / n;
        TableCol { name, min, max, mean, bad, spread: (sq / n - mean * mean).max(0.0).sqrt(), rms: (sq / n).sqrt(), at }
    };
    let mut cols = Vec::new();
    let mut names = Vec::new();
    for f in &fields {
        for c in 0..f.components as usize {
            let name = if f.components == 1 { f.name.clone() } else { format!("{}.{}", f.name, ["x", "y", "z", "w"][c]) };
            names.push(name.clone());
            cols.push(column(name, &|r| value(r, f, c)));
        }
        // A vector's length: speeds, distances from the origin.
        if f.components >= 2 && f.scalar == Scalar::F32 {
            let n = (f.components as usize).min(3);
            cols.push(column(format!("|{}|", f.name), &|r| (0..n).map(|c| value(r, f, c).powi(2)).sum::<f64>().sqrt()));
        }
    }
    if let Some(spec) = distance_to {
        let (point, named) = spec.split_once(':').map(|(a, b)| (a, Some(b))).unwrap_or((spec, None));
        let p: Vec<f64> = point.split(',').map(|v| v.trim().parse::<f64>()).collect::<Result<_, _>>().with_context(|| format!("--distance-to: expected \"x,y,z\" or \"x,y,z:field\", got {spec:?}"))?;
        let field = match named {
            Some(n) => fields.iter().find(|f| f.name == n).with_context(|| format!("--distance-to: no field {n:?}. Fields: {}", fields.iter().map(|f| f.name.as_str()).collect::<Vec<_>>().join(", ")))?,
            None => fields.iter().find(|f| f.components as usize >= p.len() && f.scalar == Scalar::F32).with_context(|| format!("--distance-to: no field with {} or more components", p.len()))?,
        };
        anyhow::ensure!(field.components as usize >= p.len(), "--distance-to: field `{}` has {} component(s), the point has {}", field.name, field.components, p.len());
        cols.push(column(format!("{} to ({point})", field.name), &|r| (0..p.len()).map(|c| (value(r, field, c) - p[c]).powi(2)).sum::<f64>().sqrt()));
    }
    let rows = (from.min(count)..to.min(count)).map(|r| (r, fields.iter().flat_map(|f| (0..f.components as usize).map(move |c| (f, c))).map(|(f, c)| value(r, f, c)).collect())).collect();
    Ok(BufferTable { id: id.to_string(), count, stride, cols, names, rows })
}

/// A buffer as JSON: statistics per field and rows `from..to` (for the server).
pub(crate) fn buffer_table(engine: &Engine, program: &Program, id: &str, frame: u32, from: usize, to: usize) -> Result<serde_json::Value> {
    let t = read_table(engine, program, id, from, to, None)?;
    Ok(table_json(&t, frame, program.fps()))
}

fn table_json(t: &BufferTable, frame: u32, fps: f64) -> serde_json::Value {
    let stats: Vec<_> = t.cols.iter().map(|c| serde_json::json!({ "field": c.name, "min": c.min, "mean": c.mean, "max": c.max, "spread": c.spread, "rms": c.rms, "notFinite": c.bad, "minRow": c.at.0, "maxRow": c.at.1 })).collect();
    let listed: Vec<_> = t.rows.iter().map(|(r, v)| serde_json::json!({ "row": r, "values": v.iter().map(|v| if v.is_finite() { serde_json::json!(v) } else { serde_json::json!(v.to_string()) }).collect::<Vec<_>>() })).collect();
    serde_json::json!({ "buffer": t.id, "frame": frame, "time": frame as f64 / fps, "elements": t.count, "stride": t.stride, "fields": stats, "columns": t.names, "rows": listed })
}

/// `sw table`: one buffer at one frame, as statistics per field and a few rows.
fn table(common: &Common, at: &At, rows: &str, distance_to: Option<&str>, json: bool) -> Result<()> {
    let mut s = open(common)?;
    let frame = frame_of(at, &s.program)?;
    let buffers: Vec<String> = s.program.buffer_nodes().iter().map(|b| b.to_string()).collect();
    let Some(id) = at.node.clone().or_else(|| (buffers.len() == 1).then(|| buffers[0].clone())) else {
        anyhow::bail!("give the buffer to read with --node <id>. Buffers: {}", buffers.join(", "));
    };
    let (from, to) = match rows {
        "all" => (0, usize::MAX),
        r => {
            let (a, b) = r.split_once('-').unwrap_or((r, r));
            let a: usize = a.trim().parse().with_context(|| format!("--rows: expected \"0-9\" or \"all\", got {r:?}"))?;
            let b: usize = b.trim().parse().with_context(|| format!("--rows: expected \"0-9\" or \"all\", got {r:?}"))?;
            (a, b + 1)
        }
    };
    s.program.render_frame(&mut s.engine, frame)?;
    let t = read_table(&s.engine, &s.program, &id, from, to, distance_to)?;
    if json {
        println!("{}", serde_json::to_string_pretty(&table_json(&t, frame, s.program.fps()))?);
        return Ok(());
    }
    println!("buffer {id:?} at {:.3}s (frame {frame}): {} elements of {} bytes", frame as f64 / s.program.fps(), t.count, t.stride);
    let w = t.cols.iter().map(|c| c.name.chars().count()).max().unwrap_or(5).max(16);
    println!("{:<w$} {:>12} {:>12} {:>12} {:>12} {:>12}  not finite   (row of min, row of max)", "field", "min", "mean", "max", "spread", "rms");
    for c in &t.cols {
        let bad = if c.bad > 0 { format!("{} (NaN or infinite)", c.bad) } else { "0".into() };
        if c.bad == t.count {
            println!("{:<w$} {:>12} {:>12} {:>12} {:>12} {:>12}  {bad}", c.name, "-", "-", "-", "-", "-");
        } else {
            println!("{:<w$} {:>12.5} {:>12.5} {:>12.5} {:>12.5} {:>12.5}  {bad:<12} ({}, {})", c.name, c.min, c.mean, c.max, c.spread, c.rms, c.at.0, c.at.1);
        }
    }
    println!("(spread = standard deviation; rms = typical size regardless of sign: use it for errors and residuals that should be near 0)");
    if !t.rows.is_empty() {
        println!("\n{:>7}  {}", "row", t.names.iter().map(|c| format!("{:>11}", c.chars().take(11).collect::<String>())).collect::<Vec<_>>().join(" "));
        for (r, values) in &t.rows {
            println!("{r:>7}  {}", values.iter().map(|v| format!("{v:>11.4}")).collect::<Vec<_>>().join(" "));
        }
    }
    Ok(())
}

/// `sw web`: write the compiled graph, its data and a WebGPU player to a folder.
fn export_web(common: &Common, out: &Path) -> Result<()> {
    use serde_json::json;
    anyhow::ensure!(common.scale > 0.0 && common.scale <= 2.0, "--scale must be in (0, 2]");
    let mut engine = engine_for(common, Some(1))?;
    engine.describe = true;
    // A browser has no ray queries: export the graph that walks its own hierarchies.
    scenewright::script::HARDWARE_RAYS.store(false, std::sync::atomic::Ordering::Relaxed);
    let script = load(&common.script, &mut engine)?;
    let mut program = Program::compile(&mut engine, script.graph, common.scale)?;
    let order: Vec<usize> = program.needed().to_vec();
    let frames = program.graph.frame_count();
    let fps = program.fps();
    // Pictures from an earlier export of another version would be stale.
    let _ = std::fs::remove_dir_all(out.join("layers"));
    std::fs::create_dir_all(out.join("layers"))?;
    let mut data: Vec<u8> = Vec::new();
    let put = |data: &mut Vec<u8>, bytes: &[u8]| -> serde_json::Value {
        // Everything starts on a 4-byte boundary, as the browser's typed arrays want.
        while data.len() % 4 != 0 {
            data.push(0);
        }
        let at = data.len();
        data.extend_from_slice(bytes);
        json!({ "offset": at, "length": bytes.len() })
    };
    let mut nodes = program.web.clone();
    let mut baked: Vec<usize> = Vec::new();
    let mut notes: Vec<String> = Vec::new();
    for &i in &order {
        let kind = nodes[i]["kind"].as_str().unwrap_or("").to_string();
        match kind.as_str() {
            "buffer" => {
                if let Some(bytes) = program.buffer_start(i).map(<[u8]>::to_vec) {
                    nodes[i]["start"] = put(&mut data, &bytes);
                }
                if nodes[i]["live"] == true {
                    // The table's contents at every frame.
                    let first = program.live_bytes_at(i, 0.0).unwrap();
                    let at = put(&mut data, &first);
                    for f in 1..frames {
                        let bytes = program.live_bytes_at(i, f as f64 / fps).unwrap();
                        data.extend_from_slice(&bytes);
                    }
                    nodes[i]["frames"] = json!({ "offset": at["offset"], "stride": first.len() });
                }
            }
            "image" | "draw" | "compute" => {
                if nodes[i]["samples"].as_u64().unwrap_or(1) > 1 {
                    notes.push(format!("{:?} takes {} samples per frame (path tracing); the player takes one", nodes[i]["id"].as_str().unwrap_or(""), nodes[i]["samples"]));
                }
                let size = nodes[i]["paramsSize"].as_u64().unwrap_or(0) as usize;
                if nodes[i]["hasParams"] == true {
                    let t0 = nodes[i]["t0"].as_f64().unwrap_or(0.0);
                    let substeps = if kind == "compute" { nodes[i]["substeps"].as_u64().unwrap_or(1) as u32 } else { 1 };
                    let stateless = nodes[i]["stateless"] == true;
                    // The moment each set of params is for: a frame, or each substep leading up to it.
                    let moment = |f: u32, s: u32| -> f64 {
                        if kind != "compute" || stateless {
                            return f as f64 / fps;
                        }
                        let local = f as f64 - (t0 * fps).round();
                        if local <= 0.0 { t0 } else { (local - 1.0) / fps + (s as f64 + 1.0) / (fps * substeps as f64) + t0 }
                    };
                    let (mut first, moves) = program.params_bytes_at(i, moment(0, 0)).unwrap();
                    first.resize(size, 0);
                    let at = put(&mut data, &first);
                    let per = if moves { substeps } else { 0 };
                    if moves {
                        for f in 0..frames {
                            for sub in 0..substeps {
                                if f == 0 && sub == 0 {
                                    continue;
                                }
                                let mut bytes = program.params_bytes_at(i, moment(f, sub)).unwrap().0;
                                bytes.resize(size, 0);
                                data.extend_from_slice(&bytes);
                            }
                        }
                    }
                    nodes[i]["params"] = json!({ "offset": at["offset"], "stride": size, "perFrame": per });
                }
            }
            "picture" if nodes[i].get("pages").is_some() => {
                let maps:Vec<scenewright::pages::Source>=serde_json::from_value(nodes[i]["pages"].take())?;
                let budget=serde_json::from_value(nodes[i]["budget"].take())?;
                let (w,h,bytes)=scenewright::pages::web(&maps,budget)?;
                nodes[i]["size"]=json!([w,h]);
                nodes[i]["packed"]=put(&mut data,&bytes);
                nodes[i]["src"]=json!("material pages");
            }
            "picture" => {
                let src = PathBuf::from(nodes[i]["src"].as_str().unwrap_or(""));
                let name = format!("picture-{i}.{}", src.extension().and_then(|e| e.to_str()).unwrap_or("png"));
                std::fs::copy(&src, out.join("layers").join(&name)).with_context(|| format!("cannot copy {}", src.display()))?;
                nodes[i]["file"] = json!(format!("layers/{name}"));
            }
            // Text, shapes and footage are drawn by this engine and played back as pictures.
            _ => baked.push(i),
        }
    }
    if !baked.is_empty() {
        // Render every frame once; keep each layer's picture whenever it differs from the last one kept.
        let mut last: Vec<Option<Vec<u8>>> = vec![None; baked.len()];
        let mut index: Vec<Vec<u32>> = vec![Vec::new(); baked.len()];
        let mut counts = vec![0u32; baked.len()];
        for f in 0..frames {
            program.render_frame(&mut engine, f)?;
            for (b, &i) in baked.iter().enumerate() {
                let id = program.graph.nodes[i].id.clone();
                let cap = capture(&engine, &program, Some(&id))?;
                // Premultiplied, display-encoded bytes: exactly what the player's texture holds.
                let enc = |v: f32| -> u8 {
                    let e = if v <= 0.0031308 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 };
                    (e.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
                };
                let rgba: Vec<u8> = cap.linear.iter().flat_map(|p| [enc(p[0]), enc(p[1]), enc(p[2]), (p[3].clamp(0.0, 1.0) * 255.0 + 0.5) as u8]).collect();
                if last[b].as_ref() != Some(&rgba) {
                    let name = format!("layers/{i}-{}.png", counts[b]);
                    std::fs::write(out.join(&name), scenewright::perceive::encode_png(cap.width, cap.height, &rgba)?)?;
                    counts[b] += 1;
                    last[b] = Some(rgba);
                    nodes[i]["size"] = json!([cap.width, cap.height]);
                }
                index[b].push(counts[b] - 1);
            }
        }
        for (b, &i) in baked.iter().enumerate() {
            nodes[i]["kind"] = json!("baked");
            nodes[i]["pictures"] = json!(index[b]);
            nodes[i]["prefix"] = json!(format!("layers/{i}-"));
            notes.push(format!("{:?} ({}) is played back as {} picture(s)", program.graph.nodes[i].id, program.graph.nodes[i].kind.name(), counts[b]));
        }
    }
    let (w, h) = program.output_size();
    let film = json!({
        "title": common.script.file_name().map(|n| n.to_string_lossy().into_owned()),
        "size": program.graph.size, "picture": [w, h], "fps": fps, "frames": frames, "duration": program.graph.duration,
        "output": program.graph.nodes.iter().position(|n| n.id == program.graph.output),
        "order": order, "nodes": nodes,
    });
    std::fs::write(out.join("film.json"), serde_json::to_string(&film)?)?;
    std::fs::write(out.join("data.bin"), &data)?;
    std::fs::write(out.join("index.html"), include_str!("web_player.html"))?;
    println!("{} node(s), {frames} frames, {:.1} MB of data → {}", order.len(), data.len() as f64 / 1e6, out.display());
    for n in &notes {
        println!("  note: {n}");
    }
    println!("serve the folder over HTTP and open it in a browser with WebGPU, e.g.:  python3 -m http.server -d {} 8000", out.display());
    Ok(())
}

/// `sw override`: list, set or remove entries of a script's override layer.
fn override_cmd(script: &Path, id: Option<&str>, values: &[String], remove: bool, clear: bool) -> Result<()> {
    let script = script.canonicalize().with_context(|| format!("script not found: {}", script.display()))?;
    let file = scenewright::script::overrides_file(&script);
    if clear {
        let _ = std::fs::remove_file(&file);
        println!("removed {}", file.display());
        return Ok(());
    }
    let mut layer = serve::read_layer(&script)?;
    let Some(id) = id else {
        // What can be changed, and what is.
        let mut fonts = scenewright::vector::Fonts::new();
        let out = run_script(&script, &mut fonts)?;
        println!("{} thing(s) with an id can be overridden (give things an `id` in the script to add more):", out.graph.editable.len());
        let w = out.graph.editable.iter().map(|e| e.id.len()).max().unwrap_or(2).max(2);
        for e in &out.graph.editable {
            let at = e.stack.first().map(|s| s.to_string()).unwrap_or_default();
            let now = layer["overrides"].get(&e.id).map(|v| format!("   ← overridden: {v}")).unwrap_or_default();
            println!("  {:<w$}  {:<8} {}   {at}{now}", e.id, e.kind, e.values);
        }
        for id in &out.graph.overrides_unused {
            println!("  ⚠ the layer has an entry for {id:?}, but nothing in the script has that id any more");
        }
        return Ok(());
    };
    let mut set = serde_json::Map::new();
    for pair in values {
        let (key, text) = pair.split_once('=').with_context(|| format!("expected key=value, got {pair:?}"))?;
        // Bare words are taken as text: color=#ffd166, material=chrome.
        let value: serde_json::Value = serde_json::from_str(text).unwrap_or_else(|_| serde_json::Value::String(text.to_string()));
        match key.split_once('.') {
            Some((outer, inner)) => {
                let entry = set.entry(outer.to_string()).or_insert_with(|| serde_json::json!({}));
                entry[inner] = value;
            }
            None => {
                set.insert(key.to_string(), value);
            }
        }
    }
    anyhow::ensure!(remove || !set.is_empty(), "give key=value pairs to set, or --remove");
    serve::edit_layer(&mut layer, id, Some(&serde_json::Value::Object(set)), remove);
    serve::write_layer(&script, &layer)?;
    match layer["overrides"].get(id) {
        Some(v) => println!("{id}: {v}   (in {})", file.display()),
        None => println!("{id}: no overrides left"),
    }
    // Say at once if the id matches nothing.
    let mut fonts = scenewright::vector::Fonts::new();
    if let Ok(out) = run_script(&script, &mut fonts) {
        if out.graph.overrides_unused.iter().any(|u| u == id) {
            let known: Vec<&str> = out.graph.editable.iter().map(|e| e.id.as_str()).collect();
            println!("warning: nothing in the script has the id {id:?}, so this entry has no effect. Ids: {}", known.join(", "));
        }
    }
    Ok(())
}

fn parse_nums<const N: usize>(s: &str, what: &str) -> Result<[f64; N]> {
    let v: Vec<f64> = s.split(',').map(|p| p.trim().parse::<f64>()).collect::<Result<_, _>>().with_context(|| format!("{what}: expected {N} comma-separated numbers, got {s:?}"))?;
    v.try_into().map_err(|_| anyhow::anyhow!("{what}: expected {N} comma-separated numbers, got {s:?}"))
}

fn render(common: &Common, out: &str, quality: &str, from: Option<f64>, to: Option<f64>, no_encode: bool, shot: Option<usize>, checkpoints:&checkpoint::Options) -> Result<()> {
    let quality = Quality::parse(quality)?;
    let total_t = Instant::now();
    let (mut s, signature) = compile_session(common, (!no_encode).then_some((checkpoints, out)))?;
    let fps = s.program.fps();
    let (from, to) = match shot {
        None => (from, to),
        Some(n) => {
            let mut edges: Vec<f64> = s.program.graph.stages.iter().flat_map(|st| st.camera.cuts.iter().copied()).collect();
            edges.sort_by(|a, b| a.total_cmp(b));
            edges.dedup_by(|a, b| (*a - *b).abs() < 1e-6);
            edges.insert(0, 0.0);
            edges.push(s.program.graph.duration);
            anyhow::ensure!(n >= 1 && n < edges.len(), "--shot {n}: this film has {} shot(s) (cuts at {})", edges.len() - 1, edges[1..edges.len() - 1].iter().map(|c| scenewright::stage3d::clock(*c)).collect::<Vec<_>>().join(", "));
            println!("shot {n}: {} to {}", scenewright::stage3d::clock(edges[n - 1]), scenewright::stage3d::clock(edges[n]));
            (Some(edges[n - 1]), Some(edges[n]))
        }
    };
    let total = s.program.graph.frame_count();
    let first = from.map(|t| (t * fps).round() as u32).unwrap_or(0).min(total - 1);
    let last = to.map(|t| (t * fps).round() as u32).unwrap_or(total).clamp(first + 1, total);
    let (w, h) = s.program.output_size();

    // Mix the soundtrack first; the encoder muxes it in as it writes the file.
    let mut wav: Option<PathBuf> = None;
    let mut audio_line = String::new();
    if !no_encode && !s.program.graph.audio.is_empty() {
        let t = Instant::now();
        let mix = scenewright::media::mix(&s.program.graph.audio, s.program.graph.duration)?;
        let st = scenewright::media::audio_stats(&mix);
        let rate = scenewright::media::SAMPLE_RATE as f64;
        let a = ((first as f64 / fps * rate) as usize).min(mix.samples.len());
        let b = ((last as f64 / fps * rate) as usize).min(mix.samples.len());
        let path = std::env::temp_dir().join(format!("sw-mix-{}.wav", std::process::id()));
        scenewright::media::write_wav(&path, &mix.samples[a..b])?;
        audio_line = format!("audio: {} track(s), peak {:.1} dB, mixed in {:.0} ms", mix.tracks.len(), st.peak_db, t.elapsed().as_secs_f64() * 1e3);
        if st.clipped > 0.001 {
            audio_line.push_str(&format!(" — ⚠ {:.1}% of samples clip; lower the volumes (see `sw audio`)", st.clipped * 100.0));
        }
        wav = Some(path);
    }

    let present = Present::for_video(&s.engine.gpu, w, h);
    let t = Instant::now();
    if let Some(step) = checkpoints.interval(last-first, fps, out).filter(|_| !no_encode) {
        let job = checkpoint::Job { start:first, end:last, step, quality, audio:wav.as_deref(), out, keep:checkpoints.keep() };
        job.draw(&mut s, &present, &signature)?;
    } else {
        let mut sink = if no_encode { None } else { Some(VideoSink::new(&s.engine.gpu, &present.target, fps, quality, out, wav.as_deref())?) };
        let mut told = Instant::now();
        for f in first..last {
            s.program.render_frame(&mut s.engine, f)?;
            // A slow render (path tracing) says how far it is every few seconds.
            if told.elapsed().as_secs_f64() > 5.0 {
                told = Instant::now();
                s.engine.gpu.wait_idle();
                let done = (f - first + 1) as f64;
                let per = t.elapsed().as_secs_f64() / done;
                let left = per * (last - f - 1) as f64;
                eprintln!("frame {}/{} · {:.2} s per frame · about {} left", f - first + 1, last - first, per, if left >= 90.0 { format!("{:.0} min", left / 60.0) } else { format!("{left:.0} s") });
            }
            if let Some(sink) = &mut sink {
                present.draw(&s.engine.gpu, s.program.output().view);
                sink.push_frame(&s.engine.gpu)?;
            } else if f % 8 == 7 {
                s.engine.gpu.wait_idle();
            }
        }
        match sink {
            Some(sink) => sink.finish(&s.engine.gpu)?,
            None => s.engine.gpu.wait_idle(),
        }
    }
    if let Some(p) = &wav {
        let _ = std::fs::remove_file(p);
    }
    let secs = t.elapsed().as_secs_f64();
    let n = (last - first) as f64;
    if !audio_line.is_empty() {
        println!("{audio_line}");
    }
    println!(
        "{} frames at {w}x{h} in {:.2}s — {:.0} fps, {:.1}x realtime{}",
        last - first,
        secs,
        n / secs,
        n / secs / fps,
        if no_encode { " (render only, nothing written)".to_string() } else { format!(" → {out}") }
    );
    println!(
        "script {:.0} ms · compile {:.0} ms · total {:.2}s · gpu {}",
        s.script_ms,
        s.compile_ms,
        total_t.elapsed().as_secs_f64(),
        s.engine.gpu.info.name
    );
    Ok(())
}

/// Set by `sw view`: say how long a path-traced picture will take before drawing it.
static ESTIMATE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// How long this frame will take, from the same frame with a few samples: the time samples cost
/// grows in step with their number. Printed only when the answer is worth knowing.
fn estimate(s: &mut Session, f: u32) -> Result<()> {
    let most = s.program.active_nodes().iter().filter_map(|id| match s.program.graph.node(id).map(|n| &n.kind) {
        Some(NodeKind::Image(im)) if im.samples > 1 => Some(im.samples),
        _ => None,
    }).max();
    let Some(full) = most.map(|m| s.engine.max_samples.map(|cap| cap.min(m)).unwrap_or(m)) else { return Ok(()) };
    if full <= 16 {
        return Ok(());
    }
    if !s.program.redraw() {
        return Ok(());
    }
    let keep = s.engine.max_samples;
    let mut timed = |cap: u32| -> Result<f64> {
        s.engine.max_samples = Some(cap);
        s.program.redraw();
        let started = Instant::now();
        s.program.render_frame(&mut s.engine, f)?;
        s.engine.gpu.wait_idle();
        Ok(started.elapsed().as_secs_f64())
    };
    // The first frame also builds everything; the next two differ only in their samples.
    timed(1)?;
    let (one, eight) = (timed(1)?, timed(8)?);
    s.engine.max_samples = keep;
    s.program.redraw();
    let seconds = one + (eight - one).max(0.0) / 7.0 * (full as f64 - 1.0);
    if seconds >= 8.0 {
        let span = if seconds >= 90.0 { format!("{:.0} min", seconds / 60.0) } else { format!("{seconds:.0} s") };
        eprintln!("path tracing: about {span} or less (clean areas stop early). For a quick look: --size 960x540 --samples 32");
    }
    Ok(())
}

fn frame(common: &Common, at: &At, out: &str) -> Result<()> {
    let mut s = open(common)?;
    let f = frame_of(at, &s.program)?;
    if ESTIMATE.load(std::sync::atomic::Ordering::Relaxed) {
        estimate(&mut s, f)?;
    }
    s.program.render_frame(&mut s.engine, f)?;
    let cap = capture(&s.engine, &s.program, at.node.as_deref())?;
    if out.ends_with(".exr") {
        if common.scene.is_some() && at.node.is_none() && cap.node=="scene.linear" {
            let get=|id:&str|capture(&s.engine,&s.program,Some(id));
            exr::write(Path::new(out),&cap,Some((&get("scene.primary-normal")?,&get("scene.primary-color")?,&get("scene.motion")?,&get("scene.primary-properties")?)))?;
        } else {
            exr::write(Path::new(out),&cap,None)?;
        }
    } else if out.ends_with(".pfm") {
        // The exact scene-linear values (premultiplied RGB), as a portable float map: for comparing renders numerically.
        if let Some(dir) = Path::new(out).parent().filter(|d| !d.as_os_str().is_empty()) {
            std::fs::create_dir_all(dir)?;
        }
        let mut bytes = format!("PF\n{} {}\n-1.0\n", cap.width, cap.height).into_bytes();
        for y in (0..cap.height as usize).rev() {
            for px in &cap.linear[y * cap.width as usize..(y + 1) * cap.width as usize] {
                for c in &px[..3] {
                    bytes.extend_from_slice(&c.to_le_bytes());
                }
            }
        }
        std::fs::write(out, bytes).with_context(|| format!("cannot write {out}"))?;
    } else {
        write_png(out, cap.width, cap.height, &cap.display)?;
    }
    let st = stats(&cap, None)?;
    println!("frame {f} (t={:.3}s) of node {:?}, {}x{} → {out}", f as f64 / s.program.fps(), cap.node, cap.width, cap.height);
    println!("brightness {:.3} · contrast {:.3} · black {:.0}% · over-range {:.1}% · nan/inf {:.1}%", st.brightness, st.contrast, st.black * 100.0, st.over_range * 100.0, st.nan_or_inf * 100.0);
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn sheet(common: &Common, count: u32, times: Option<&str>, range: (Option<f64>, Option<f64>), cols: u32, tile: u32, node: Option<&str>, out: &str) -> Result<()> {
    // The sheet picks its own preview scale from the tile width.
    let mut engine = engine_for(common, Some(16))?;
    let script = load(&common.script, &mut engine)?;
    let scale = (tile as f64 / script.graph.size[0] as f64).clamp(0.05, 1.0);
    let mut program = Program::compile(&mut engine, script.graph, scale)?;
    let total = program.graph.frame_count();
    let fps = program.fps();
    let frames: Vec<u32> = match times {
        Some(t) => t
            .split(',')
            .map(|p| p.trim().parse::<f64>().map(|s| ((s * fps).round() as u32).min(total - 1)))
            .collect::<Result<_, _>>()
            .with_context(|| format!("--times: expected comma-separated seconds, got {t:?}"))?,
        None => {
            let first = range.0.map_or(0, |s| ((s * fps).round().max(0.0) as u32).min(total - 1));
            let last = range.1.map_or(total - 1, |s| ((s * fps).round().max(0.0) as u32).min(total - 1)).max(first);
            let n = count.clamp(1, last - first + 1);
            (0..n).map(|k| if n == 1 { (first + last) / 2 } else { first + ((last - first) as f64 * k as f64 / (n - 1) as f64).round() as u32 }).collect()
        }
    };
    let mut tiles = Vec::new();
    for f in &frames {
        program.render_frame(&mut engine, *f)?;
        let cap = capture(&engine, &program, node)?;
        tiles.push(scenewright::perceive::Tile { label: format!("{:.2}s  ·  frame {f}", *f as f64 / fps), width: cap.width, height: cap.height, rgba: cap.display });
    }
    let (w, h, rgba) = scenewright::perceive::contact_sheet(&mut engine, tiles, cols)?;
    write_png(out, w, h, &rgba)?;
    println!("{} frames of node {:?} → {out} ({w}x{h})", frames.len(), node.unwrap_or(&program.graph.output));
    Ok(())
}

fn race_cmd(common: &Common, times: Option<&str>, json: bool) -> Result<()> {
    let mut engine = engine_for(common, Some(1))?;
    let script = load(&common.script, &mut engine)?;
    let g = &script.graph;
    anyhow::ensure!(!g.actors.is_empty(), "this film has no race: actors come from race() in scenewright/drive");
    let mut at: Vec<(f64, String)> = match times {
        Some(t) => t.split(',').map(|p| p.trim().parse::<f64>().map(|v| (v, String::new()))).collect::<Result<_, _>>().with_context(|| format!("--times: expected seconds, got {t:?}"))?,
        None => {
            let mut v = vec![(0.0, "start".to_string())];
            for st in &g.stages {
                for &c in &st.camera.cuts {
                    v.push((c, "cut".to_string()));
                }
            }
            v.push((g.duration - 1.0 / g.fps, "end".to_string()));
            v
        }
    };
    at.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut all = Vec::new();
    for (t, why) in &at {
        let rows = scenewright::stage3d::race_order(g, *t);
        if json {
            all.push(serde_json::json!({ "t": t, "why": why, "order": rows }));
            continue;
        }
        println!("{} {why}", scenewright::stage3d::clock(*t));
        for (k, r) in rows.iter().enumerate() {
            println!("  {:>2}. {:<14} lap {} +{:>6.1} m   lane {:>+5.1} m   {:>5.0} km/h   {}", k + 1, r.id, r.lap + 1, r.into_lap, r.lane, r.kmh, if k == 0 { "leader".to_string() } else { format!("{:.1} m behind", r.behind) });
        }
    }
    if json {
        println!("{}", serde_json::to_string_pretty(&all)?);
    }
    Ok(())
}

fn review(common: &Common, out: &str, per: u32, around: f64, tile: u32, limit: usize) -> Result<()> {
    let mut engine = engine_for(common, Some(16))?;
    let script = load(&common.script, &mut engine)?;
    let scale = (tile as f64 / script.graph.size[0] as f64).clamp(0.05, 1.0);
    let (_, mut moments) = scenewright::stage3d::motion_findings(&script.graph);
    // Every declared cut is worth watching too: does the next shot continue the last?
    for stage in &script.graph.stages {
        for &c in &stage.camera.cuts {
            moments.push(scenewright::stage3d::Moment { from: c, to: c, what: format!("cut at {}", scenewright::stage3d::clock(c)) });
        }
    }
    moments.sort_by(|a, b| a.from.total_cmp(&b.from));
    if moments.is_empty() {
        println!("nothing to review: no cuts, and the motion checks found nothing");
        return Ok(());
    }
    let mut program = Program::compile(&mut engine, script.graph, scale)?;
    let total = program.graph.frame_count();
    let fps = program.fps();
    std::fs::create_dir_all(out)?;
    let mut index = String::new();
    let shown = moments.len().min(limit);
    for (k, m) in moments.iter().take(limit).enumerate() {
        let (a, b) = ((m.from - around).max(0.0), (m.to + around).min(program.graph.duration));
        let frames: Vec<u32> = (0..per).map(|i| (((a + (b - a) * i as f64 / (per - 1).max(1) as f64) * fps).round() as u32).min(total - 1)).collect();
        let mut tiles = Vec::new();
        for f in &frames {
            program.render_frame(&mut engine, *f)?;
            let cap = capture(&engine, &program, None)?;
            let t = *f as f64 / fps;
            let mark = if t >= m.from - 0.5 / fps && t <= m.to + 0.5 / fps { "  ◀" } else { "" };
            tiles.push(scenewright::perceive::Tile { label: format!("{}{mark}", scenewright::stage3d::clock(t)), width: cap.width, height: cap.height, rgba: cap.display });
        }
        let (w, h, rgba) = scenewright::perceive::contact_sheet(&mut engine, tiles, per.min(5))?;
        let file = format!("{out}/{:02}-{}.png", k + 1, scenewright::stage3d::clock(m.from).replace(':', "m"));
        write_png(&file, w, h, &rgba)?;
        index.push_str(&format!("{file}\t{}\n", m.what));
        println!("{file}  {}", m.what);
    }
    std::fs::write(format!("{out}/index.txt"), index)?;
    if moments.len() > shown {
        println!("({} more moments not shown: --limit)", moments.len() - shown);
    }
    Ok(())
}

fn stats_cmd(common: &Common, at: &At, region: Option<&str>, json: bool) -> Result<()> {
    let mut s = open(common)?;
    let f = frame_of(at, &s.program)?;
    s.program.render_frame(&mut s.engine, f)?;
    let cap = capture(&s.engine, &s.program, at.node.as_deref())?;
    let region = match region {
        Some(r) => {
            // Region is given in video pixels; convert to this texture's pixels.
            let [x, y, w, h] = parse_nums::<4>(r, "--region")?;
            let (sx, sy) = (cap.width as f64 / s.program.graph.size[0] as f64, cap.height as f64 / s.program.graph.size[1] as f64);
            Some(Region { x: (x * sx) as u32, y: (y * sy) as u32, w: ((w * sx) as u32).max(1), h: ((h * sy) as u32).max(1) })
        }
        None => None,
    };
    let st = stats(&cap, region)?;
    if json {
        println!("{}", serde_json::to_string_pretty(&st)?);
    } else {
        println!("frame {f} (t={:.3}s)", f as f64 / s.program.fps());
        print!("{st}");
    }
    Ok(())
}

fn probe(common: &Common, at: &At, pixel: &str, stacks: bool) -> Result<()> {
    let [px, py] = parse_nums::<2>(pixel, "--pixel")?;
    let mut s = open(common)?;
    let f = frame_of(at, &s.program)?;
    let [vw, vh] = s.program.graph.size;
    anyhow::ensure!(px >= 0.0 && py >= 0.0 && px < vw as f64 && py < vh as f64, "pixel {px},{py} is outside the {vw}x{vh} frame");
    s.program.render_frame(&mut s.engine, f)?;
    println!("pixel ({px}, {py}) at frame {f} (t={:.3}s) — final picture first, then every node upstream\n", f as f64 / s.program.fps());

    let ids: Vec<String> = s.program.active_nodes().into_iter().rev().map(str::to_string).collect();
    let output = s.program.graph.output.clone();
    let idw = ids.iter().map(|i| i.len()).max().unwrap_or(4).max(4);
    for id in ids {
        let node = s.program.graph.node(&id).unwrap().clone();
        if !node.kind.is_texture() {
            continue;
        }
        let cap = capture(&s.engine, &s.program, Some(&id))?;
        let x = ((px / vw as f64) * cap.width as f64) as u32;
        let y = ((py / vh as f64) * cap.height as f64) as u32;
        let i = (y.min(cap.height - 1) * cap.width + x.min(cap.width - 1)) as usize;
        let v = cap.linear[i];
        let d = &cap.display[i * 4..i * 4 + 3];
        let site = node.stack.first().map(|s| s.to_string()).unwrap_or_else(|| "?".into());
        println!(
            "{:<idw$} {:<7}{} linear rgba({:.3}, {:.3}, {:.3}, {:.3})  display #{:02x}{:02x}{:02x}   created at {site}",
            id,
            node.kind.name(),
            if id == output { " ←out" } else { "      " },
            v[0], v[1], v[2], v[3], d[0], d[1], d[2]
        );
        if stacks {
            for caller in node.stack.iter().skip(1) {
                println!("{:>26}called from {caller}", "");
            }
        }
        if let NodeKind::Vector(_) = &node.kind {
            for st in s.program.vector_states(&id, f) {
                let b = st.bounds;
                if st.kind != "group" && st.opacity > 0.0 && px >= b[0] && px < b[2] && py >= b[1] && py < b[3] {
                    println!(
                        "{:>26}↳ under this pixel: {} — box x {:.0}..{:.0} y {:.0}..{:.0}, opacity {:.2}, created at {}",
                        "",
                        st.label,
                        b[0], b[2], b[1], b[3],
                        st.opacity,
                        st.site.map(|s| s.to_string()).unwrap_or_else(|| "?".into())
                    );
                }
            }
        }
    }
    Ok(())
}

fn inspect(common: &Common, at: &At, show_all: bool, json: bool) -> Result<()> {
    let mut engine = engine_for(common, Some(1))?;
    let out = load(&common.script, &mut engine)?;
    let roots = scenewright::stage3d::id_nodes(&out.graph);
    let has_3d = !roots.is_empty();
    // 3D visibility comes from rendered object ids, so a quarter-size render is enough.
    let mut program = Program::compile_with_roots(&mut engine, out.graph, if has_3d { common.scale.min(0.25) } else { common.scale }, &roots)?;
    let f = frame_of(at, &program)?;
    let [fw, fh] = program.graph.size;
    let mut stages = scenewright::stage3d::stage_states(&program, f);
    if has_3d {
        program.render_frame(&mut engine, f)?;
        scenewright::stage3d::measure_coverage(&engine, &program, &mut stages)?;
    }
    let mut all = Vec::new();
    for id in program.vector_nodes() {
        all.extend(program.vector_states(&id, f));
    }
    let total_items = all.len();
    if !show_all {
        all.retain(|s| s.opacity > 0.0);
    }
    let hidden = total_items - all.len();
    if json {
        println!("{}", serde_json::to_string_pretty(&serde_json::json!({ "frame": f, "time": f as f64 / program.fps(), "items": all, "clips": program.clips_at(f), "stages": stages }))?);
        return Ok(());
    }
    for st in &stages {
        if let (false, Some([a, b])) = (st.showing, st.window) {
            println!("3D stage {:?} is not on screen at t={:.3}s — its scene runs {a:.2}s → {b:.2}s\n", st.id, f as f64 / program.fps());
            continue;
        }
        println!("3D stage {:?} at frame {f} (t={:.3}s) — meters, +Y up, +X right, +Z toward the viewer at azimuth 0", st.id, f as f64 / program.fps());
        println!(
            "camera: azimuth {:.1}°, elevation {:.1}°, {:.2} m from target ({:.2}, {:.2}, {:.2}), fov {:.0}° — eye at ({:.2}, {:.2}, {:.2})",
            st.azimuth, st.elevation, st.distance, st.target[0], st.target[1], st.target[2], st.fov, st.eye[0], st.eye[1], st.eye[2]
        );
        let iw = st.objects.iter().map(|o| o.id.len()).max().unwrap_or(2).max(6);
        println!("{:<iw$} {:>22} {:>19} {:>23} {:>8} {:>8}  {}", "object", "center x,y,z (m)", "size w,h,d (m)", "on screen x0,y0→x1,y1", "visible", "distance", "in view");
        for o in &st.objects {
            let screen = o.screen.map(|s| format!("{:.0},{:.0}→{:.0},{:.0}", s[0], s[1], s[2], s[3])).unwrap_or_else(|| "—".into());
            let view = match o.in_view {
                scenewright::stage3d::InView::Full => "yes".to_string(),
                scenewright::stage3d::InView::Partial => format!("⚠ cut off ({})", o.crosses.join(", ")),
                scenewright::stage3d::InView::Outside => "⚠ OUTSIDE the frame".to_string(),
                scenewright::stage3d::InView::Behind => "⚠ BEHIND the camera".to_string(),
            };
            let view = if o.visible { view } else { "not shown now (visible = 0)".to_string() };
            let hidden = o.visible && matches!(o.coverage, Some(c) if c < 0.00005) && matches!(o.in_view, scenewright::stage3d::InView::Full | scenewright::stage3d::InView::Partial);
            println!(
                "{:<iw$} {:>6.2},{:>6.2},{:>6.2}   {:>5.2},{:>5.2},{:>5.2} {:>23} {:>7.2}% {:>7.2}m  {}{}",
                o.id,
                o.center[0], o.center[1], o.center[2],
                o.size[0], o.size[1], o.size[2],
                screen,
                o.coverage.unwrap_or(0.0) * 100.0,
                o.distance,
                view,
                if hidden { " — ⚠ HIDDEN behind other objects" } else { "" }
            );
        }
        println!("(\"visible\" is the share of the frame's pixels that show the object, measured from a rendered id buffer)\n");
    }
    if stages.is_empty() || !all.is_empty() {
        println!("frame {f} (t={:.3}s) of a {fw}x{fh} video — text and shapes, back to front", f as f64 / program.fps());
    }
    if all.is_empty() && stages.is_empty() {
        println!("(no vector items at this moment)");
    }
    let pw = all.iter().map(|s| s.path.len()).max().unwrap_or(4).max(4);
    if !all.is_empty() {
        println!("{:<pw$} {:<8} {:>23} {:>13} {:>8} {:>7}  {}", "path", "kind", "box x0,y0 → x1,y1", "center", "opacity", "size", "what");
    }
    for st in &all {
        let b = st.bounds;
        let mut flags = Vec::new();
        if st.opacity <= 0.0 {
            flags.push("invisible".to_string());
        }
        if b[2] < 0.0 || b[3] < 0.0 || b[0] > fw as f64 || b[1] > fh as f64 {
            flags.push("OFF-FRAME".to_string());
        } else if st.kind == "text" && (b[0] < -2.0 || b[1] < -2.0 || b[2] > fw as f64 + 2.0 || b[3] > fh as f64 + 2.0) {
            flags.push("CUT OFF".to_string());
        }
        println!(
            "{:<pw$} {:<8} {:>5.0},{:<5.0}→{:>5.0},{:<5.0} {:>6.0},{:<6.0} {:>8.2} {:>7}  {}{}",
            st.path,
            st.kind,
            b[0], b[1], b[2], b[3],
            (b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0,
            st.opacity,
            st.font_px.map(|p| format!("{p:.0}px")).unwrap_or_else(|| format!("{:.0}x{:.0}", b[2] - b[0], b[3] - b[1])),
            st.label,
            if flags.is_empty() { String::new() } else { format!("   ⚠ {}", flags.join(", ")) }
        );
    }
    if hidden > 0 {
        println!("({hidden} item(s) with opacity 0 at this moment are not listed; --all shows them)");
    }
    for (id, source) in program.clips_at(f) {
        println!("clip {id:?} is showing source time {source:.2}s");
    }
    Ok(())
}

fn audio(common: &Common, out: Option<&str>) -> Result<()> {
    let mut engine = engine_for(common, Some(1))?;
    let script = load(&common.script, &mut engine)?;
    let g = &script.graph;
    if g.audio.is_empty() {
        println!("no soundtrack: the script adds no audio() and no clip with sound");
        return Ok(());
    }
    let mix = scenewright::media::mix(&g.audio, g.duration)?;
    let st = scenewright::media::audio_stats(&mix);
    println!("soundtrack of a {:.2}s video — {} track(s)", g.duration, mix.tracks.len());
    println!("{:<28} {:>8} {:>8} {:>9}", "track", "start", "end", "peak dB");
    for t in &mix.tracks {
        println!("{:<28} {:>7.2}s {:>7.2}s {:>9.1}", t.label, t.start, t.end, t.peak_db);
    }
    println!("mix: peak {:.1} dB · average {:.1} dB · clipping {:.2}% of samples", st.peak_db, st.rms_db, st.clipped * 100.0);
    println!("loudness per second (dB; each █ is 3 dB above -48):");
    for (sec, db) in st.per_second_db.iter().enumerate() {
        let bars = (((db + 48.0) / 3.0).round().clamp(0.0, 16.0)) as usize;
        println!("  {:>3}s {:>6.1} {}", sec, db, "█".repeat(bars));
    }
    for [a, b] in &st.silences {
        println!("silent from {a:.1}s to {b:.1}s");
    }
    if st.clipped > 0.001 {
        println!("⚠ the mix clips: lower `volume` on the loudest tracks (peak should stay below 0 dB)");
    }
    if let Some(path) = out {
        scenewright::media::write_wav(Path::new(path), &mix.samples)?;
        println!("wrote {path}");
    }
    Ok(())
}

fn lib_dir() -> PathBuf {
    if let Some(lib) = std::env::var_os("SW_LIB") {
        return PathBuf::from(lib);
    }
    // Keep a checkout portable when its release binary moves with the source.
    if let Ok(exe) = std::env::current_exe() {
        if let Some(target) = exe.ancestors().nth(2).filter(|p| p.ends_with("target")) {
            let lib = target.join("../lib");
            if lib.join("scenewright/index.ts").is_file() {
                return lib;
            }
        }
    }
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../lib")
}

/// Find a TypeScript checker: node_modules/.bin above the script or the library, then PATH.
fn find_tsc(script: &Path) -> Option<PathBuf> {
    let mut starts = vec![script.parent().map(Path::to_path_buf).unwrap_or_default(), lib_dir()];
    starts.push(std::env::current_dir().unwrap_or_default());
    for name in ["tsgo", "tsc"] {
        for start in &starts {
            let mut dir = start.canonicalize().ok();
            while let Some(d) = dir {
                let candidate = d.join("node_modules/.bin").join(name);
                if candidate.exists() {
                    return Some(candidate);
                }
                dir = d.parent().map(Path::to_path_buf);
            }
        }
        if let Some(paths) = std::env::var_os("PATH") {
            for p in std::env::split_paths(&paths) {
                if p.join(name).exists() {
                    return Some(p.join(name));
                }
            }
        }
    }
    None
}

/// Run the TypeScript checker on the script against the engine's library. Returns (ok, output).
fn type_check(script: &Path) -> Result<Option<(bool, String, f64)>> {
    let Some(tsc) = find_tsc(script) else { return Ok(None) };
    let lib = lib_dir().canonicalize().context("engine library directory not found (set SW_LIB)")?;
    let script = script.canonicalize()?;
    let dir = std::env::temp_dir().join(format!("sw-check-{}", std::process::id()));
    std::fs::create_dir_all(&dir)?;
    let config = serde_json::json!({
        "compilerOptions": {
            "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "strict": true,
            "noEmit": true, "skipLibCheck": true, "lib": ["ES2022"], "types": [],
            "allowImportingTsExtensions": true,
            "paths": scenewright::script::LIBS.iter().map(|l| (l.0.to_string(), serde_json::json!([lib.join(l.1)])))
                // Packages the script can import, by name and by file inside them.
                .chain(scenewright::package::visible_from(script.parent().unwrap_or(Path::new("."))).into_iter().flat_map(|(name, dir)| {
                    let main = scenewright::package::read_manifest(&dir).ok().and_then(|m| m.main).unwrap_or_else(|| "index.ts".into());
                    [(name.clone(), serde_json::json!([dir.join(main)])), (format!("{name}/*"), serde_json::json!([dir.join("*")]))]
                }))
                .collect::<serde_json::Map<_, _>>(),
        },
        "files": [script,lib.join("scenewright/index.ts")],
    });
    let config_path = dir.join("tsconfig.json");
    std::fs::write(&config_path, serde_json::to_string_pretty(&config)?)?;
    let t = Instant::now();
    let out = std::process::Command::new(&tsc).arg("-p").arg(&config_path).arg("--pretty").arg("false").output()?;
    let ms = t.elapsed().as_secs_f64() * 1e3;
    let _ = std::fs::remove_dir_all(&dir);
    let cwd = std::env::current_dir().unwrap_or_default();
    let text = String::from_utf8_lossy(&out.stdout).replace(&format!("{}/", cwd.display()), "") + &String::from_utf8_lossy(&out.stderr);
    Ok(Some((out.status.success(), text.trim().to_string(), ms)))
}

/// `sw test`: render each of a package's test scripts at its listed times and compare with `golden/`.
fn test_package(dir: &Path, update: bool, only: Option<&str>) -> Result<()> {
    use scenewright::package::read_manifest;
    let dir = dir.canonicalize().with_context(|| format!("no such folder: {}", dir.display()))?;
    let manifest = read_manifest(&dir)?;
    anyhow::ensure!(!manifest.tests.is_empty(), "package {:?} declares no tests: add `\"tests\": [{{ \"name\": …, \"script\": \"tests/….ts\", \"at\": [0, 1] }}]` to {}", manifest.name, scenewright::package::MANIFEST);
    let golden = dir.join("golden");
    let (mut passed, mut failed, mut written) = (0, 0, 0);
    for test in manifest.tests.iter().filter(|t| only.map(|o| o == t.name).unwrap_or(true)) {
        let script = dir.join(&test.script);
        let mut engine = Engine::new()?;
        engine.max_samples = test.samples;
        let run = (|| -> Result<Program> {
            let out = load(&script, &mut engine)?;
            Program::compile(&mut engine, out.graph, test.scale.unwrap_or(0.5))
        })();
        let mut program = match run {
            Ok(p) => p,
            Err(e) => {
                failed += 1;
                println!("FAIL  {}  the script does not run:", test.name);
                match e.downcast_ref::<Failure>() {
                    Some(f) => println!("{f}"),
                    None => println!("error: {e:#}"),
                }
                continue;
            }
        };
        for &t in &test.at {
            let frame = ((t * program.fps()).round().max(0.0) as u32).min(program.graph.frame_count().saturating_sub(1));
            program.render_frame(&mut engine, frame)?;
            let cap = capture(&engine, &program, None)?;
            let file = golden.join(format!("{}-{t:.2}s.png", test.name));
            let shown = file.strip_prefix(std::env::current_dir().unwrap_or_default()).unwrap_or(&file).display().to_string();
            if update {
                std::fs::create_dir_all(&golden)?;
                write_png(&file.to_string_lossy(), cap.width, cap.height, &cap.display)?;
                written += 1;
                println!("wrote {shown} ({}x{})", cap.width, cap.height);
                continue;
            }
            if !file.exists() {
                failed += 1;
                println!("FAIL  {} at {t}s  no golden picture {shown} — run `sw test {} --update` once the output looks right", test.name, dir.display());
                continue;
            }
            let (gw, gh, want) = scenewright::perceive::read_rgba(&file)?;
            if (gw, gh) != (cap.width, cap.height) {
                failed += 1;
                println!("FAIL  {} at {t}s  the golden picture is {gw}x{gh}, the render is {}x{}", test.name, cap.width, cap.height);
                continue;
            }
            // Mean and largest difference of the display colors, and how many pixels moved visibly.
            let (mut sum, mut worst, mut moved) = (0u64, 0u8, 0usize);
            for (a, b) in want.chunks_exact(4).zip(cap.display.chunks_exact(4)) {
                let d = (0..3).map(|c| a[c].abs_diff(b[c])).max().unwrap_or(0);
                sum += (0..3).map(|c| a[c].abs_diff(b[c]) as u64).sum::<u64>();
                worst = worst.max(d);
                moved += (d > 12) as usize;
            }
            let pixels = (cap.width * cap.height) as f64;
            let mean = sum as f64 / (pixels * 3.0 * 255.0);
            let tolerance = test.tolerance.unwrap_or(0.004);
            if mean <= tolerance {
                passed += 1;
                println!("ok    {} at {t}s  mean difference {:.4} (limit {tolerance})", test.name, mean);
            } else {
                failed += 1;
                let actual = golden.join(format!("{}-{t:.2}s.actual.png", test.name));
                write_png(&actual.to_string_lossy(), cap.width, cap.height, &cap.display)?;
                println!(
                    "FAIL  {} at {t}s  mean difference {:.4} is over the limit {tolerance}; {:.1}% of pixels changed visibly, the largest change is {worst}/255. The render was saved as {} — compare it with {shown}",
                    test.name,
                    mean,
                    moved as f64 / pixels * 100.0,
                    actual.file_name().unwrap().to_string_lossy()
                );
            }
        }
    }
    if update {
        println!("{written} golden picture(s) written to {}", golden.display());
        return Ok(());
    }
    println!("package {:?}: {passed} passed, {failed} failed", manifest.name);
    anyhow::ensure!(failed == 0, "{failed} golden comparison(s) failed");
    Ok(())
}

fn studies(words: &[String], json: bool, source: bool, functions: bool) -> Result<()> {
    use scenewright::studies::{function, kernel, CATALOG, FUNCTIONS};
    if source {
        let [id] = words else { anyhow::bail!("sw studies --source <id>") };
        let code = if functions { function(id)?.to_owned() } else { kernel(id)? };
        println!("// Adapted from https://github.com/gokayfem/glsl-studies ({id})");
        for line in include_str!("../../../lib/studies/LICENSE").lines() {
            println!("// {line}");
        }
        println!("// Third-party notices: https://github.com/gokayfem/glsl-studies/blob/1dd7db63d48a661fd8d94471dfb5574ec6803c52/THIRD_PARTY_NOTICES.md");
        print!("{code}");
        return Ok(());
    }
    let query = words.join(" ").to_lowercase();
    if functions {
        let mut results = std::collections::BTreeMap::new();
        for (name, code) in FUNCTIONS.iter() {
            if query.split_whitespace().all(|word| name.to_lowercase().contains(word)) {
                let prefix = format!("fn sk_{name}(");
                let signature = code.lines().find(|line| line.starts_with(&prefix)).context("missing function signature")?;
                results.insert(name, signature.trim_end_matches(" {"));
            }
        }
        if json {
            println!("{}", serde_json::to_string_pretty(&results)?);
        } else {
            for (name, signature) in results {
                println!("{name}\t{signature}");
            }
        }
        return Ok(());
    }
    let matches: std::collections::BTreeMap<_, _> = CATALOG.iter().filter(|(id, study)| {
        let text = format!("{id} {} {}", study.title, study.source).to_lowercase();
        query.split_whitespace().all(|word| text.contains(word))
    }).collect();
    if json {
        println!("{}", serde_json::to_string_pretty(&matches)?);
    } else {
        for (id, study) in matches {
            println!("{id}\t{}", study.title);
        }
    }
    Ok(())
}

/// `sw doc`: what a module exports, with its documentation.
fn doc(module: &str, filter: Option<&str>) -> Result<()> {
    use scenewright::package::{exports, read_manifest, MANIFEST};
    let mut sources: Vec<(String, String)> = Vec::new();
    let as_path = Path::new(module);
    if let Some(lib) = scenewright::script::LIBS.iter().find(|l| l.0 == module) {
        sources.push((module.to_string(), lib.2.to_string()));
        // The standard library re-exports the rest: list those too, so one command finds anything.
        if module == "scenewright/std" {
            for l in scenewright::script::LIBS.iter().filter(|l| l.0 != "scenewright/std" && l.0 != "scenewright/trace") {
                sources.push((l.0.to_string(), l.2.to_string()));
            }
        }
    } else if as_path.join(MANIFEST).exists() {
        let m = read_manifest(as_path)?;
        println!("package {:?}{}{}", m.name, m.version.map(|v| format!(" {v}")).unwrap_or_default(), m.description.map(|d| format!(" — {d}")).unwrap_or_default());
        println!("import {{ … }} from {:?}   ({} golden test(s): `sw test {}`)\n", m.name, m.tests.len(), as_path.display());
        let main = as_path.join(m.main.unwrap_or_else(|| "index.ts".into()));
        sources.push((m.name, std::fs::read_to_string(&main).with_context(|| format!("cannot read {}", main.display()))?));
    } else if as_path.exists() {
        sources.push((module.to_string(), std::fs::read_to_string(as_path)?));
    } else {
        anyhow::bail!("no module {module:?}. Give a library module ({}), a package folder, or a .ts file", scenewright::script::LIBS.iter().map(|l| l.0).collect::<Vec<_>>().join(", "));
    }
    let mut shown = 0;
    for (name, source) in &sources {
        let all = exports(source);
        let list: Vec<_> = all.iter().filter(|e| filter.map(|f| e.name.to_lowercase().contains(&f.to_lowercase())).unwrap_or(true)).collect();
        if list.is_empty() {
            continue;
        }
        println!("── {name} ──");
        for e in list {
            shown += 1;
            if filter.is_some() {
                // The full entry.
                if !e.doc.is_empty() {
                    println!("{}", e.doc.lines().map(|l| format!("  // {l}")).collect::<Vec<_>>().join("\n"));
                }
                println!("{}", e.signature);
                if let Some(body) = &e.body {
                    println!("{{\n{}}}", body);
                }
                println!();
            } else {
                // One line each: the signature's first line and the comment's first sentence.
                let first = e.doc.lines().next().unwrap_or("");
                let sig = e.signature.lines().next().unwrap_or("");
                let sig = if sig.chars().count() > 110 { format!("{}…", sig.chars().take(110).collect::<String>()) } else { sig.to_string() };
                println!("{sig}\n      {first}");
            }
        }
        println!();
    }
    anyhow::ensure!(shown > 0, "nothing exported by {module:?} matches {:?}", filter.unwrap_or(""));
    if filter.is_none() {
        println!("(`sw doc {module} <name>` prints one entry in full, with every option)");
    }
    Ok(())
}

fn check(common: &Common, no_types: bool, strict: bool, report: &mut check_report::Report) -> Result<()> {
    macro_rules! progress {
        ($($arg:tt)*) => { if !report.json { std::println!($($arg)*); } };
    }
    report.phase = "scene";
    let mut failed = false;
    let mut type_errors = 0;
    // A scene file: its own checks first (placement, sizes, cameras), then what its picture shows.
    let scene_warnings = match &common.scene {
        Some(scene) => scene_cmd::check_scene(scene, report)?,
        None => 0,
    };
    if !no_types && common.scene.is_none() {
        report.phase = "types";
        match type_check(&common.script)? {
            Some((true, _, ms)) => { report.types = "ok"; progress!("types     ok ({ms:.0} ms)"); }
            Some((false, text, _)) => {
                report.types = "failed";
                report.typescript(&text);
                progress!("types     FAILED\n{text}\n");
                type_errors = text.lines().filter(|l| l.contains("error TS")).count().max(1);
                failed = true;
            }
            None => { report.types = "unavailable"; progress!("types     skipped (no tsgo/tsc found; `npm i -D @typescript/native-preview` enables it)"); }
        }
    }

    if common.scene.is_none() && common.script.to_string_lossy().ends_with(".ops.ts") {
        report.phase = if failed { "summary" } else { "operations" };
        anyhow::ensure!(!failed, "scene program has {type_errors} type error(s)");
        let ops = scenewright::script::run_operations(&common.script)?;
        let batch = ops.as_array().context("expected a scene operation array")?;
        let built = scenewright::scene::ops::apply(&Default::default(), batch)
            .context("checking a complete build against an empty scene. For a partial batch use sw do FILE --dry-run -f BATCH")?;
        progress!("program   ok — {} operations, {} resolved objects. Use sw check on the saved scene to check rendering.", batch.len(), built.scene.objects.len());
        return Ok(());
    }

    if common.scene.is_none() && common.script.extension().is_some_and(|e| e == "ts") {
        // Checking sample images cannot validate continuous motion. Make this visible
        // even on a machine with no GPU, where the author can still run verify.
        report.motion = Some(serde_json::json!({
            "status": "notRun",
            "command": ["sw", "verify", common.script, "--json"],
            "hint": "Verify your own animated film. For GPU buffers use gpuAt(t) from scenewright/rehearse (sw examples show probe.ts). For CPU geometry use sw examples show hold.ts."
        }));
        progress!("motion    motion checks available with sw verify {:?} --json", common.script);
    }

    report.phase = "device";
    let mut engine = engine_for(common, Some(4))?;
    report.phase = "script";
    let out = match load(&common.script, &mut engine) {
        Ok(o) => o,
        Err(e) => {
            progress!("script    FAILED");
            return Err(e);
        }
    };
    progress!("script    ok ({:.0} ms) — {} nodes, {}x{} @ {} fps, {:.2}s", out.timings.run_ms, out.graph.nodes.len(), out.graph.size[0], out.graph.size[1], out.graph.fps, out.graph.duration);
    let t = Instant::now();
    let id_roots = scenewright::stage3d::id_nodes(&out.graph);
    report.phase = "kernels";
    let mut program = match Program::compile_with_roots(&mut engine, out.graph, 0.25, &id_roots) {
        Ok(p) => p,
        Err(e) => {
            progress!("kernels   FAILED");
            return Err(e);
        }
    };
    progress!("kernels   ok ({:.0} ms) — {} active nodes", t.elapsed().as_secs_f64() * 1e3, program.active_nodes().len());

    report.phase = "frames";
    // Sample frames across the timeline at quarter resolution and look at the numbers.
    let total = program.graph.frame_count();
    let mut samples: Vec<u32> = (0..8).map(|k| ((total - 1) as f64 * k as f64 / 7.0).round() as u32).collect();
    samples.dedup();
    progress!("frames    sampled at quarter resolution:");
    progress!("          {:>7} {:>10} {:>9} {:>7} {:>7} {:>10} {:>8}", "t", "brightness", "contrast", "black", "white", "over-range", "nan/inf");
    let mut problems: Vec<Diagnostic> = Vec::new();
    let mut all_black = true;
    let (mut nan_times, mut over_times): (Vec<f64>, Vec<(f64, f32)>) = (vec![], vec![]);
    let mut white_times: Vec<(f64, f32)> = vec![];
    let mut nan_origin: Option<String> = None;
    let mut frame_seconds: Vec<f64> = Vec::new();
    let mut bad_buffer: Option<(String, String, usize, usize, f64)> = None;
    for f in samples {
        let started = Instant::now();
        program.render_frame(&mut engine, f)?;
        let cap = capture(&engine, &program, None)?;
        frame_seconds.push(started.elapsed().as_secs_f64());
        let st = stats(&cap, None)?;
        let t = f as f64 / program.fps();
        if report.json { report.samples.push(serde_json::json!({"time": t,"stats":st})); }
        progress!("          {:>6.2}s {:>10.3} {:>9.3} {:>6.0}% {:>6.0}% {:>9.1}% {:>7.1}%", t, st.brightness, st.contrast, st.black * 100.0, st.white * 100.0, st.over_range * 100.0, st.nan_or_inf * 100.0);
        all_black &= st.black > 0.995;
        if st.white > 0.15 {
            white_times.push((t, st.white));
        }
        if st.nan_or_inf > 0.0 {
            nan_times.push(t);
            if nan_origin.is_none() {
                // Walk the graph in order: the first node with bad values is where they start.
                let ids: Vec<String> = program.active_nodes().into_iter().map(str::to_string).collect();
                for id in ids {
                    if program.texture(&id).is_none() {
                        continue;
                    }
                    let c = capture(&engine, &program, Some(&id))?;
                    if stats(&c, None)?.nan_or_inf > 0.0 {
                        let node = program.graph.node(&id).unwrap();
                        let site = node.stack.first().map(|s| s.to_string()).unwrap_or_default();
                        nan_origin = Some(format!("they first appear in {} node {:?}, created at {site}", node.kind.name(), id));
                        break;
                    }
                }
            }
        }
        if st.over_range > 0.05 {
            over_times.push((t, st.over_range));
        }
        // Simulation state that has gone bad may not show in the picture yet: look at the numbers.
        if bad_buffer.is_none() {
            let ids: Vec<String> = program.written_buffers().into_iter().map(str::to_string).collect();
            for id in ids {
                let fields = program.buffer_fields(&id).unwrap_or(&[]).to_vec();
                let Some(Ok((bytes, stride))) = program.read_buffer(&engine, &id) else { continue };
                let rows = bytes.len() / stride.max(1) as usize;
                let hit = fields.iter().filter(|fl| fl.scalar == scenewright::wgsl::Scalar::F32).find_map(|fl| {
                    let bad = (0..rows)
                        .filter(|r| {
                            (0..fl.components as usize).any(|c| {
                                let o = r * stride as usize + fl.offset as usize + c * 4;
                                !f32::from_le_bytes([bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]]).is_finite()
                            })
                        })
                        .count();
                    (bad > 0).then(|| (fl.name.clone(), bad))
                });
                if let Some((field, bad)) = hit {
                    bad_buffer = Some((id, field, bad, rows, t));
                    break;
                }
            }
        }
    }
    if let Some((id, field, bad, rows, t)) = &bad_buffer {
        let node = program.graph.node(id).unwrap();
        problems.push(
            Diagnostic::error(format!("buffer {id:?} holds NaN or infinite values by {t:.2}s: field `{field}` in {bad} of {rows} elements"))
                .stack(&node.stack)
                .note(format!("a simulation has blown up or divided by zero. `sw table {} --node {id} -t T` shows the buffer at any time: find the first moment it goes wrong", common.script.display()))
                .note("usual causes: dividing by a length or a count that can be 0, a time step too large for the forces (raise `substeps`), reading an element another invocation is writing"),
        );
    }
    let span = |ts: &[f64]| match ts {
        [one] => format!("at {one:.2}s"),
        _ => format!("from {:.2}s to {:.2}s ({} sampled frames)", ts[0], ts[ts.len() - 1], ts.len()),
    };
    if !nan_times.is_empty() {
        let mut d = Diagnostic::error(format!("the output has NaN/Inf pixels {}", span(&nan_times)));
        if let Some(o) = nan_origin {
            d = d.note(o);
        }
        problems.push(d.note("a kernel divides by zero, or takes sqrt/log/pow of a negative number"));
    }
    if !over_times.is_empty() {
        let worst = over_times.iter().map(|(_, v)| *v).fold(0.0, f32::max);
        let ts: Vec<f64> = over_times.iter().map(|(t, _)| *t).collect();
        problems.push(
            Diagnostic::warning(format!("up to {:.0}% of pixels exceed 1.0 and will clip, {}", worst * 100.0, span(&ts)))
                .note("finish with tonemap() from \"scenewright/std\", or lower the intensity"),
        );
    }
    if !white_times.is_empty() {
        let worst = white_times.iter().map(|(_, v)| *v).fold(0.0, f32::max);
        let ts: Vec<f64> = white_times.iter().map(|(t, _)| *t).collect();
        problems.push(
            Diagnostic::warning(format!("up to {:.0}% of the frame is pure white, {}: probably overexposed", worst * 100.0, span(&ts)))
                .note("lower the light intensity or the tonemap exposure; look with `sw frame`"),
        );
    }
    if all_black {
        problems.push(Diagnostic::error("every sampled frame is black").note("probe a pixel to see which node goes dark: sw probe <script> --pixel x,y"));
    }

    // Multi-sample kernels (path tracing) make a render slow: say how slow before anyone starts one.
    {
        use scenewright::graph::NodeKind;
        let limit = engine.max_samples.unwrap_or(u32::MAX);
        let (mut full, mut taken) = (0u64, 0u64);
        for id in program.active_nodes() {
            if let Some(NodeKind::Image(im)) = program.graph.node(id).map(|n| &n.kind) {
                if im.samples > 1 {
                    full += im.samples as u64;
                    taken += im.samples.min(limit) as u64;
                }
            }
        }
        if full > 0 && frame_seconds.len() > 1 {
            // Time one frame at the preview's sample limit and at one sample per kernel: the
            // difference is what samples cost, free of everything else a frame does.
            // Time small frames with the real sample counts (up to 256 per kernel) and with one
            // sample: the difference is what the samples cost, with adaptive sampling deciding as
            // it will in the real render which pixels keep going. Two moments of the video,
            // because cost follows what the camera sees.
            let moments: Vec<u32> = [0.25, 0.75].iter().map(|k| ((total as f64 * k) as u32).min(total - 1)).collect();
            let timed = |engine: &mut Engine, program: &mut Program, cap: Option<u32>| -> Result<f64> {
                let keep = engine.max_samples;
                engine.max_samples = cap;
                let mut sum = 0.0;
                for &f in &moments {
                    program.render_frame(engine, f.saturating_sub(1))?;
                    engine.gpu.wait_idle();
                    let started = Instant::now();
                    program.render_frame(engine, f)?;
                    engine.gpu.wait_idle();
                    sum += started.elapsed().as_secs_f64();
                }
                engine.max_samples = keep;
                Ok(sum / moments.len() as f64)
            };
            let probe = 256u32;
            let mut probed = 0u64;
            for id in program.active_nodes() {
                if let Some(NodeKind::Image(im)) = program.graph.node(id).map(|n| &n.kind) {
                    if im.samples > 1 {
                        probed += im.samples.min(probe) as u64;
                    }
                }
            }
            let with_probe = timed(&mut engine, &mut program, Some(probe))?;
            // The same passes on one pixel: what they cost before any pixel is traced. That part
            // does not grow with the picture; the rest grows with its area.
            engine.sample_one_pixel = true;
            let passes_only = timed(&mut engine, &mut program, Some(probe))?;
            engine.sample_one_pixel = false;
            let grow = 1.0 / (program.scale * program.scale);
            let traced = (with_probe - passes_only).max(0.0) * (full as f64 / probed.max(1) as f64);
            let per_frame = traced * grow + passes_only * (full as f64 / probed.max(1) as f64);
            let _ = taken;
            let whole = per_frame * total as f64;
            report.estimate = Some(whole);
            let span = |s: f64| if s >= 5400.0 { format!("{:.1} hours", s / 3600.0) } else if s >= 90.0 { format!("{:.0} min", s / 60.0) } else { format!("{s:.0} s") };
            // (Say which quality this is: a fast-mode draft is many times quicker than final.)
            let quality = if program.graph.nodes.iter().any(|n| n.id.ends_with(".resolved")) { " in fast mode" } else if program.graph.nodes.iter().any(|n| n.id.ends_with(".samples-a")) { " in final quality (`--fast` is many times quicker for drafts)" } else { "" };
            progress!("render    about {} per frame as configured{quality} — about {} for the whole video (a rough estimate from small test frames; expect ±50%)", if per_frame >= 1.0 { format!("{per_frame:.0} s") } else { format!("{:.1} s", per_frame) }, span(whole));
            if whole > 20.0 * 60.0 {
                problems.push(
                    Diagnostic::warning(format!("rendering this video will take about {}", span(whole))).note(
                        "to make it cheaper: `quality: \"fast\"` on the stage or `--fast` (tens of times faster when the light is steady), `resolution: 0.5` (4× faster), fewer `samples` (the denoiser copes with 24–32), a smaller `fog.radius`, fewer `bounces`, a lower frame rate; `--realtime` and `--scale 0.5` are for drafts",
                    ),
                );
            }
        }
    }

    // Layout: text cut off, overlapping, too small, too brief, or hard to read against the picture.
    let contrast_frames: Vec<u32> = (1..=6).map(|k| ((total - 1) as f64 * k as f64 / 7.0).round() as u32).collect();
    report.advance(&problems, "layout");
    let layout = scenewright::lint::lint_layout(&mut engine, &mut program, &contrast_frames)?;
    if program.vector_nodes().is_empty() {
        progress!("layout    no text or shapes");
    } else {
        progress!("layout    {} — text checked for cut-off, overlap, size, contrast and reading time", if layout.is_empty() { "ok".to_string() } else { format!("{} finding(s)", layout.len()) });
    }
    problems.extend(layout);

    report.advance(&problems, "3d");
    // 3D: objects out of view, hidden, tiny, cut off, sunk, floating or intersecting.
    if !program.graph.stages.is_empty() {
        let mut frames3d: Vec<u32> = (0..6).map(|k| ((total - 1) as f64 * k as f64 / 5.0).round() as u32).collect();
        // A stage inside a scene gets its own samples, spread over the time it is on screen.
        for stage in &program.graph.stages {
            if let Some([a, b]) = program.graph.node(&stage.id).and_then(|n| n.when) {
                for k in [0.1, 0.37, 0.63, 0.9] {
                    frames3d.push((((a + (b - a) * k) * program.fps()).round() as u32).min(total - 1));
                }
            }
        }
        frames3d.sort_unstable();
        frames3d.dedup();
        let found = scenewright::stage3d::lint_stages(&mut engine, &mut program, &frames3d)?;
        let objects: usize = program.graph.stages.iter().map(|s| s.objects.len()).sum();
        progress!("3d        {} — {objects} object(s) checked for visibility, framing and floor contact", if found.is_empty() { "ok".to_string() } else { format!("{} finding(s)", found.len()) });
        problems.extend(found);
        // Motion: every frame, not samples — what only shows in playback.
        let started = std::time::Instant::now();
        report.advance(&problems, "motion");
        let (found, _) = scenewright::stage3d::motion_findings(&program.graph);
        progress!("motion    {} — every frame ({total}) checked for objects passing through each other, jumps and camera rushes ({} ms)", if found.is_empty() { "ok".to_string() } else { format!("{} finding(s)", found.len()) }, started.elapsed().as_millis());
        problems.extend(found);
    }

    report.advance(&problems, "elements");
    // Elements: each copy against what its element promised.
    if !program.graph.elements.is_empty() {
        let found: Vec<Diagnostic> = program
            .graph
            .elements
            .iter()
            .flat_map(|e| {
                e.issues.iter().map(move |issue| {
                    let mut d = Diagnostic::warning(format!("element {:?} ({}): {issue}", e.name, e.id)).stack(&e.defined);
                    if let Some(site) = e.stack.first() {
                        d = d.note(format!("this copy is made at {site}"));
                    }
                    d
                })
            })
            .collect();
        let names: std::collections::BTreeSet<&str> = program.graph.elements.iter().map(|e| e.name.as_str()).collect();
        progress!(
            "elements  {} — {} copies of {}: size, resting on the floor, centered",
            if found.is_empty() { "ok".to_string() } else { format!("{} finding(s)", found.len()) },
            program.graph.elements.len(),
            names.iter().copied().collect::<Vec<_>>().join(", ")
        );
        // The numbers, whether or not they pass: declared and built size of each element.
        let size = |v: &[f64; 3]| v.iter().map(|x| if *x < 1.0 { format!("{:.1}", x * 100.0) } else { format!("{:.0}", x * 100.0) }).collect::<Vec<_>>().join(" × ") + " cm";
        let w = names.iter().map(|n| n.len()).max().unwrap_or(4);
        for name in &names {
            let copies: Vec<_> = program.graph.elements.iter().filter(|e| e.name == *name).collect();
            let e = copies[0];
            let same = copies.iter().all(|c| c.actual.iter().zip(&e.actual).all(|(a, b)| (a - b).abs() < 1e-4));
            progress!("            {name:<w$}  declared {}, built {}{}", size(&e.declared), size(&e.actual), if same { String::new() } else { " (copies differ: their options change the size)".into() });
        }
        problems.extend(found);
    }

    report.advance(&problems, "audio");
    // Sound.
    if !program.graph.audio.is_empty() {
        let mix = scenewright::media::mix(&program.graph.audio, program.graph.duration)?;
        let st = scenewright::media::audio_stats(&mix);
        progress!("audio     {} track(s), peak {:.1} dB, average {:.1} dB", mix.tracks.len(), st.peak_db, st.rms_db);
        if st.clipped > 0.001 {
            problems.push(Diagnostic::warning(format!("the soundtrack clips ({:.1}% of samples above full scale)", st.clipped * 100.0)).note("lower `volume` on the loudest tracks; `sw audio` shows each track's peak"));
        }
        if st.peak_db < -60.0 {
            problems.push(Diagnostic::warning("the soundtrack is silent").note("check each track's `volume`, `start` and `trim`"));
        } else if let Some([a, b]) = st.silences.last().filter(|s| s[1] >= program.graph.duration - 0.05 && s[1] - s[0] >= 0.75) {
            problems.push(
                Diagnostic::warning(format!("the sound ends at {a:.1}s but the video runs to {b:.1}s: the last {:.1}s are silent", b - a))
                    .note("the file is shorter than the video: add `loop: true` to the audio (its fadeOut then lands on the video's end), or shorten the video"),
            );
        }
    }
    report.advance(&problems, "kernels");
    for w in &program.warnings {
        report.add(w);
        if !report.json { print!("{w}"); }
    }
    let errors = problems.iter().filter(|d| d.severity == scenewright::diag::Severity::Error).count();
    for p in &problems {
        if !report.json { print!("{p}"); }
    }
    let warnings = problems.len() - errors + program.warnings.len() + scene_warnings;
    report.phase = "summary";
    if failed || errors > 0 {
        let errors = errors + type_errors;
        anyhow::bail!("check failed: {errors} error(s), {warnings} warning(s)");
    }
    if warnings > 0 {
        if strict {
            anyhow::bail!("check failed: {warnings} warning(s) (--strict)");
        }
        progress!("ok, but with {warnings} warning(s) above — each one is something a viewer would notice");
    } else {
        progress!("ok — no warnings");
    }
    Ok(())
}

fn graph(common: &Common, json: bool) -> Result<()> {
    let mut engine = engine_for(common, Some(1))?;
    let out = load(&common.script, &mut engine)?;
    if json {
        println!("{}", serde_json::to_string_pretty(&out.json)?);
        return Ok(());
    }
    let g = &out.graph;
    let needed: Vec<usize> = g.needed();
    println!("{}x{} @ {} fps, {:.2}s ({} frames) — output: {}", g.size[0], g.size[1], g.fps, g.duration, g.frame_count(), g.output);
    let idw = g.nodes.iter().map(|n| n.id.len()).max().unwrap_or(2).max(2);
    println!("{:<idw$} {:<8} {:<34} {}", "id", "kind", "reads", "created at");
    for (i, n) in g.nodes.iter().enumerate() {
        let reads = n
            .kind
            .bind()
            .map(|b| b.iter().map(|(k, v)| format!("{k}←{v}")).collect::<Vec<_>>().join(" "))
            .unwrap_or_default();
        let detail = match &n.kind {
            NodeKind::Buffer(b) => format!("{} elements", b.count),
            NodeKind::Vector(v) => format!("{} item(s)", v.items.len()),
            NodeKind::Compute(c) => format!("{reads} ×{}", c.count),
            NodeKind::Draw(d) => format!("{reads} ×{} inst", d.instances),
            _ => reads,
        };
        let site = n.stack.first().map(|s| s.to_string()).unwrap_or_default();
        let unused = if needed.contains(&i) { "" } else { "  (unused: not upstream of the output)" };
        println!("{:<idw$} {:<8} {:<34} {site}{unused}", n.id, n.kind.name(), detail);
    }
    Ok(())
}

fn profile(common: &Common, at: &At, frames: u32) -> Result<()> {
    let mut s = open(common)?;
    let start = frame_of(at, &s.program)?;
    let total = s.program.graph.frame_count();
    let n = s.program.graph.nodes.len();
    // Warm up to the start frame, then time consecutive frames.
    s.program.render_frame(&mut s.engine, start)?;
    s.engine.gpu.wait_idle();
    let mut sum = vec![0.0; n];
    let mut count = 0;
    let mut prof = Vec::new();
    for f in (start + 1)..(start + 1 + frames).min(total) {
        s.program.render_frame_profiled(&mut s.engine, f, Some(&mut prof))?;
        for (a, b) in sum.iter_mut().zip(&prof) {
            *a += b;
        }
        count += 1;
    }
    anyhow::ensure!(count > 0, "no frames after frame {start} to profile; pick an earlier --at");
    let (w, h) = s.program.output_size();
    let total_ms: f64 = sum.iter().sum::<f64>() / count as f64;
    println!("{count} frames from frame {} at {w}x{h} — {:.2} ms/frame on the GPU ({:.0} fps before encoding)", start + 1, total_ms, 1000.0 / total_ms);
    println!("(measuring waits for the GPU after every node, so a real render runs faster than this total; use it to compare nodes)");
    let idw = s.program.graph.nodes.iter().map(|n| n.id.len()).max().unwrap_or(2).max(2);
    println!("{:<idw$} {:<8} {:>10} {:>7} {:>11}   {}", "id", "kind", "ms/frame", "share", "build ms", "created at");
    let mut rows: Vec<usize> = (0..n).filter(|i| sum[*i] > 0.0).collect();
    rows.sort_by(|a, b| sum[*b].total_cmp(&sum[*a]));
    let mut any_block = false;
    for i in rows {
        let node = &s.program.graph.nodes[i];
        let ms = sum[i] / count as f64;
        // Kernels of one simulate()/derive() block run as one piece: its time is listed once, under its first kernel.
        let block = match &node.kind {
            NodeKind::Compute(c) if c.group.is_some() => {
                let members = s.program.graph.nodes.iter().filter(|o| matches!(&o.kind, NodeKind::Compute(x) if x.group == c.group)).count();
                let runs: u64 = s.program.graph.nodes.iter().filter_map(|o| match &o.kind {
                    NodeKind::Compute(x) if x.group == c.group => Some(x.substeps as u64 * x.repeats.iter().map(|r| r.1 as u64).product::<u64>()),
                    _ => None,
                }).sum();
                any_block = true;
                format!("  ← the whole {} block: {members} kernel(s), {runs} run(s) per frame", if c.stateless { "derive()" } else { "simulate()" })
            }
            _ => String::new(),
        };
        println!(
            "{:<idw$} {:<8} {:>10.3} {:>6.0}% {:>11.1}   {}{block}",
            node.id,
            node.kind.name(),
            ms,
            ms / total_ms * 100.0,
            s.program.build_ms[i],
            node.stack.first().map(|s| s.to_string()).unwrap_or_default()
        );
    }
    println!("(each node is timed by waiting for the GPU after it, so the sum is an upper bound on a normal frame)");
    if any_block {
        println!("(a simulate() or derive() block is one pass on the GPU: its kernels cannot be timed apart. To see what one costs, change its repeat count or leave it out and compare)");
    }
    Ok(())
}

/// A one-frame film beside an element (so its relative imports resolve) that calls `call` on it.
fn element_film(element: &Path, call: &str) -> Result<PathBuf> {
    anyhow::ensure!(element.exists(), "{} does not exist", element.display());
    let dir = element.parent().filter(|d| !d.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let name = element.file_name().context("the element's file name")?.to_string_lossy().into_owned();
    let temp = dir.join(format!(".sw-{}-{}.ts", call.split('(').next().unwrap_or("film"), std::process::id()));
    std::fs::write(&temp, format!("import make from \"./{name}\";\nimport {{ exportFilm, shapeSheet }} from \"scenewright/std\";\nvoid exportFilm; void shapeSheet;\nexport default {call};\n"))?;
    Ok(temp)
}

/// `sw export`: write an element's parts as model.json + model.bin.
fn export_cmd(element: &Path, out: &Path) -> Result<()> {
    if scene_cmd::is_scene(element) {
        return scene_cmd::export_cmd(element, out);
    }
    let temp = element_film(element, "exportFilm(make as any)")?;
    let result = (|| -> Result<()> {
        let mut fonts = scenewright::vector::Fonts::new();
        let script = run_script(&temp, &mut fonts)?;
        std::fs::create_dir_all(out)?;
        for (name, data) in &script.emitted {
            let path = out.join(name);
            if name.ends_with(".bin") {
                use base64::Engine as _;
                let bytes = base64::engine::general_purpose::STANDARD.decode(data).context("bad base64 from the script")?;
                std::fs::write(&path, bytes)?;
            } else {
                std::fs::write(&path, data)?;
            }
            println!("{} ({:.1} MB)", path.display(), std::fs::metadata(&path)?.len() as f64 / 1e6);
        }
        Ok(())
    })();
    let _ = std::fs::remove_file(&temp);
    result
}

/// `sw shape`: render an element's shape sheet (lib/scenewright/shape.ts) and, with a reference,
/// compare outlines.
fn shape_cmd(element: &Path, out: &str, reference: Option<&Path>, view: &str, facet: f64, no_check: bool) -> Result<()> {
    let temp = element_film(element, &format!("shapeSheet(make as any, {{ silhouette: {view:?}, facet: {facet}, check: {} }})", !no_check))?;
    let common = Common { script: temp.clone(), scale: 1.0, samples: None, realtime: true, no_overrides: true, fast: false, software_rays: false, camera: None, look: None, pathtrace: false, clay: false, pass:None, size: None, hide: vec![], scene: None };
    let result = (|| -> Result<()> {
        let t = Instant::now();
        let mut s = open(&common)?;
        s.program.render_frame(&mut s.engine, 0)?;
        let cap = capture(&s.engine, &s.program, None)?;
        write_png(out, cap.width, cap.height, &cap.display)?;
        println!("shape sheet → {out}  ({:.1} s)", t.elapsed().as_secs_f64());
        if let Some(reference) = reference {
            let sil = capture(&s.engine, &s.program, Some("silhouette"))?;
            compare_outline(&sil, reference, out)?;
        }
        Ok(())
    })();
    let _ = std::fs::remove_file(&temp);
    result
}

/// The model's outline against a reference picture's: the reference's subject is cut out from its
/// background (the colour around its border), both outlines are scaled to the same length and set
/// on the same ground line, and the difference is drawn — red where the reference has shape the
/// model lacks, cyan where the model has shape the reference does not.
fn compare_outline(sil: &scenewright::perceive::Capture, reference: &Path, out: &str) -> Result<()> {
    let (w, h) = (sil.width as usize, sil.height as usize);
    let model: Vec<bool> = sil.linear.iter().map(|p| p[3] > 0.5).collect();
    let img = image::open(reference).with_context(|| format!("cannot read {}", reference.display()))?.to_rgba8();
    let (rw, rh) = (img.width() as usize, img.height() as usize);
    // The background: everything reachable from the border in small colour steps (so a studio
    // sweep that darkens gradually still counts as background); the rest is the subject.
    // (Smoothed over 5 × 5 pixels first, so film grain and noise do not stop the fill.)
    let raw: Vec<[f32; 4]> = img.pixels().map(|p| [p[0] as f32 / 255.0, p[1] as f32 / 255.0, p[2] as f32 / 255.0, p[3] as f32 / 255.0]).collect();
    let mut smooth = raw.clone();
    for y in 0..rh {
        for x in 0..rw {
            let mut acc = [0f32; 4];
            let mut n = 0.0;
            for dy in -2i64..=2 {
                for dx in -2i64..=2 {
                    let (sx, sy) = (x as i64 + dx, y as i64 + dy);
                    if sx >= 0 && sy >= 0 && (sx as usize) < rw && (sy as usize) < rh {
                        let q = raw[sy as usize * rw + sx as usize];
                        for c in 0..4 {
                            acc[c] += q[c];
                        }
                        n += 1.0;
                    }
                }
            }
            smooth[y * rw + x] = acc.map(|v| v / n);
        }
    }
    let px_at = |x: usize, y: usize| -> [f32; 4] { smooth[y * rw + x] };
    let step = |a: [f32; 4], b: [f32; 4]| -> f32 { ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt() };
    let mut background = vec![false; rw * rh];
    let mut queue: std::collections::VecDeque<(usize, usize)> = std::collections::VecDeque::new();
    for x in 0..rw {
        queue.push_back((x, 0));
        queue.push_back((x, rh - 1));
    }
    for y in 0..rh {
        queue.push_back((0, y));
        queue.push_back((rw - 1, y));
    }
    for &(x, y) in &queue {
        background[y * rw + x] = true;
    }
    while let Some((x, y)) = queue.pop_front() {
        let here = px_at(x, y);
        let around = [(x.wrapping_sub(1), y), (x + 1, y), (x, y.wrapping_sub(1)), (x, y + 1)];
        for (nx, ny) in around {
            if nx >= rw || ny >= rh || background[ny * rw + nx] {
                continue;
            }
            let there = px_at(nx, ny);
            if there[3] < 0.5 || step(here, there) < 0.02 {
                background[ny * rw + nx] = true;
                queue.push_back((nx, ny));
            }
        }
    }
    let refmask: Vec<bool> = background.iter().map(|b| !b).collect();
    let bbox = |m: &[bool], w: usize, h: usize| -> Option<(usize, usize, usize, usize)> {
        let (mut x0, mut y0, mut x1, mut y1) = (usize::MAX, usize::MAX, 0, 0);
        for y in 0..h {
            for x in 0..w {
                if m[y * w + x] {
                    x0 = x0.min(x);
                    y0 = y0.min(y);
                    x1 = x1.max(x);
                    y1 = y1.max(y);
                }
            }
        }
        (x0 <= x1).then_some((x0, y0, x1, y1))
    };
    let mb = bbox(&model, w, h).context("the model's silhouette is empty")?;
    let rb = bbox(&refmask, rw, rh).context("found no subject in the reference (is its background plain?)")?;
    // One scale (lengths match), the bottoms aligned, centred along the length.
    let k = (rb.2 - rb.0 + 1) as f32 / (mb.2 - mb.0 + 1) as f32;
    let at_ref = |x: usize, y: usize| -> bool {
        let rx = rb.0 as f32 + (x as f32 - mb.0 as f32) * k;
        let ry = rb.3 as f32 - (mb.3 as f32 - y as f32) * k;
        if rx < 0.0 || ry < 0.0 || rx >= rw as f32 || ry >= rh as f32 {
            return false;
        }
        refmask[ry as usize * rw + rx as usize]
    };
    let (mut both, mut only_ref, mut only_model) = (0usize, 0usize, 0usize);
    let mut px = vec![0u8; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            let (m, r) = (model[y * w + x], at_ref(x, y));
            let c: [u8; 3] = match (m, r) {
                (true, true) => { both += 1; [150, 150, 150] }
                (false, true) => { only_ref += 1; [235, 60, 60] }
                (true, false) => { only_model += 1; [60, 210, 235] }
                _ => [24, 24, 26],
            };
            px[(y * w + x) * 4..(y * w + x) * 4 + 4].copy_from_slice(&[c[0], c[1], c[2], 255]);
        }
    }
    let iou = both as f64 / (both + only_ref + only_model).max(1) as f64;
    let m_aspect = (mb.3 - mb.1 + 1) as f64 / (mb.2 - mb.0 + 1) as f64;
    let r_aspect = (rb.3 - rb.1 + 1) as f64 / (rb.2 - rb.0 + 1) as f64;
    let path = out.strip_suffix(".png").unwrap_or(out).to_string() + "-compare.png";
    write_png(&path, w as u32, h as u32, &px)?;
    println!(
        "outline vs reference → {path}\n  overlap {:.0}% (1.0 = identical outlines) · height/length: model {:.3}, reference {:.3} ({:+.0}%)\n  red: in the reference, missing from the model ({:.1}% of it) · cyan: in the model, not in the reference ({:.1}%)",
        iou * 100.0, m_aspect, r_aspect, (m_aspect / r_aspect - 1.0) * 100.0,
        only_ref as f64 / (both + only_ref).max(1) as f64 * 100.0, only_model as f64 / (both + only_model).max(1) as f64 * 100.0
    );
    Ok(())
}

fn main() -> ExitCode {
    // Exit quietly when the reader goes away (`sw graph film.ts | head`).
    unsafe {
        libc::signal(libc::SIGPIPE, libc::SIG_DFL);
    }
    let mut cli = Cli::parse();
    let mut report = check_report::Report {
        json: matches!(cli.command, Cmd::Check { json: true, .. }),
        phase: "prepare",
        types: "skipped",
        ..Default::default()
    };
    let json_edit = matches!(&cli.command,Cmd::Do{json:true,..});
    // A scene file given where a script is expected is drawn by the film made for it.
    let looks = match &cli.command {
        Cmd::View { looks, .. } => looks.clone().or(None),
        _ => None,
    };
    let is_view = matches!(cli.command, Cmd::View { .. });
    let exr = match &cli.command {
        Cmd::View {out:Some(file),..} | Cmd::Frame {out:file,..} => file.ends_with(".exr"),
        _ => false,
    };
    let prepared = match &mut cli.command {
        Cmd::Preview { common, .. } | Cmd::Critique { common, .. } | Cmd::Render { common, .. } | Cmd::Frame { common, .. } | Cmd::Sheet { common, .. } | Cmd::InspectMotion { common, .. } | Cmd::Race { common, .. } | Cmd::Review { common, .. } | Cmd::Stats { common, .. } | Cmd::Probe { common, .. } | Cmd::Table { common, .. }
        | Cmd::Check { common, .. } | Cmd::Graph { common, .. } | Cmd::Inspect { common, .. } | Cmd::Audio { common, .. } | Cmd::Profile { common, .. } | Cmd::Serve { common, .. } | Cmd::Web { common, .. } | Cmd::View { common, .. } => {
            if is_view && !scene_cmd::is_scene(&common.script) {
                Err(anyhow::anyhow!("`sw view` shows scene files (NAME.scene.json); for a script use `sw frame` or `sw sheet`"))
            } else {
                common.prepare(looks.as_deref(), exr)
            }
        }
        _ => Ok(()),
    };
    if report.json && prepared.is_err() {
        report.emit(&prepared, matches!(cli.command, Cmd::Check {strict:true,..}));
        return ExitCode::FAILURE;
    }
    if let Err(e) = prepared {
        eprintln!("error: {e:#}");
        return ExitCode::FAILURE;
    }
    let result = match &cli.command {
        Cmd::New { file, force } => scene_cmd::new_cmd(file, *force),
        Cmd::Do { file, ops, file_ops, dry_run, json } => scene_cmd::do_cmd(file, ops, file_ops.as_deref(), *dry_run, *json),
        Cmd::Describe { file, path, tag, depth, json } => scene_cmd::describe_cmd(file, path.as_deref(), tag.as_deref(), *depth, *json),
        Cmd::Measure { file, a, b, json } => scene_cmd::measure_cmd(file, a, b, *json),
        Cmd::Undo { file } => scene_cmd::undo_cmd(file),
        Cmd::Log { file, json } => scene_cmd::log_cmd(file, *json),
        Cmd::Explain{file,pixel,camera,at}=>explain::run(file,pixel,camera,*at),
        Cmd::Query{file,path,at}=>query::query_cmd(file,path,at),
        Cmd::Evaluate{file,field,at,normal,uv,time}=>scene_cmd::evaluate_cmd(file,field,at,normal,uv,*time),
        Cmd::Sample{file,path,points,seed}=>scene_cmd::sample_cmd(file,path,*points,*seed),
        Cmd::Preview { common, options } => critique::run(common, options, true),
        Cmd::Critique { common, options } => critique::run(common, options, false),
        Cmd::Direct { options } => direct_cmd::run(options),
        Cmd::Study { file, at, json, out } => (|| -> Result<()> {
            let report = scenewright::script::run_study(file, at)?;
            if let Some(path) = out {
                anyhow::ensure!(path.extension().is_some_and(|e| e == "json"), "use -o samples.json");
                std::fs::write(path,serde_json::to_vec(&report)?)?;
            }
            if *json {
                println!("{}", report);
            } else if out.is_none() {
                println!("{}", serde_json::to_string_pretty(&report["samples"])?);
            }
            Ok(())
        })(),
        Cmd::Verify{file,spec:Some(spec),..} => objective::run(file,spec,false,None),
        Cmd::Verify{file,contacts:true,..} => motion::verify(file),
        Cmd::Verify{file,json,save_contract,contract,..} if file.extension().is_some_and(|e|e=="ts") =>
            rehearsal::run(file,*json,save_contract.as_deref(),contract.as_deref()),
        Cmd::Verify{..} => Err(anyhow::anyhow!("use sw verify film.ts or give a scene with -f spec.json or --contacts")),
        Cmd::Examples{action} => examples::run(action),
        Cmd::InspectMotion{common,around,index,frames,out} => motion::inspect(common,around,*index,*frames,out),
        Cmd::Fit{file,spec,out} => objective::run(file,spec,true,out.as_deref()),
        Cmd::Mesh {file,path,select,limit,preview} => scene_cmd::mesh_cmd(file,path,select.as_deref(),*limit,preview.as_deref()),
        Cmd::Textures {file,limit,budget_mib} => scene_cmd::textures_cmd(file,*limit,*budget_mib),
        Cmd::Analyze{file,path}=>scene_cmd::analyze_cmd(file,path.as_deref()),
        Cmd::Ops => {
            scene_cmd::ops_cmd();
            Ok(())
        }
        Cmd::View { common, at, out, .. } => {
            let scene = common.scene.clone().unwrap_or_default();
            let stem = scene.file_name().map(|n| n.to_string_lossy().replace(".scene.json", "").replace(".json", "")).unwrap_or_else(|| "scene".into());
            let out = out.clone().unwrap_or_else(|| format!("out/{stem}.png"));
            ESTIMATE.store(true, std::sync::atomic::Ordering::Relaxed);
            frame(common, &At { at: Some(*at), frame: None, node: None }, &out)
        }
        Cmd::Render { common, out, quality, from, to, no_encode, shot, checkpoints } => render(common, out, quality, *from, *to, *no_encode, *shot, checkpoints),
        Cmd::Frame { common, at, out } => frame(common, at, out),
        Cmd::Sheet { common, count, times, from, to, cols, tile, node, out } => sheet(common, *count, times.as_deref(), (*from, *to), *cols, *tile, node.as_deref(), out),
        Cmd::Race { common, times, json } => race_cmd(common, times.as_deref(), *json),
        Cmd::Review { common, out, frames, around, tile, limit } => review(common, out, *frames, *around, *tile, *limit),
        Cmd::Stats { common, at, region, json } => stats_cmd(common, at, region.as_deref(), *json),
        Cmd::Probe { common, at, pixel, stacks } => probe(common, at, pixel, *stacks),
        Cmd::Table { common, at, rows, distance_to, json } => table(common, at, rows, distance_to.as_deref(), *json),
        Cmd::Check { common, no_types, strict, json } => {
            let result = check(common, *no_types, *strict, &mut report);
            if *json {
                report.emit(&result, *strict);
                return if result.is_ok() { ExitCode::SUCCESS } else { ExitCode::FAILURE };
            }
            result
        }
        Cmd::Graph { common, json } => graph(common, *json),
        Cmd::Inspect { common, at, all, json } => inspect(common, at, *all, *json),
        Cmd::Audio { common, out } => audio(common, out.as_deref()),
        Cmd::Fonts { filter } => {
            let mut fonts = scenewright::vector::Fonts::new();
            let needle = filter.as_deref().unwrap_or("").to_lowercase();
            let names: Vec<String> = fonts.families().into_iter().filter(|n| n.to_lowercase().contains(&needle)).collect();
            println!("{}", names.join("\n"));
            Ok(())
        }
        Cmd::Profile { common, at, frames } => profile(common, at, *frames),
        Cmd::Test { package, update, only } => test_package(package, *update, only.as_deref()),
        Cmd::Serve { common, port } => serve::serve(common, *port),
        Cmd::Web { common, out } => export_web(common, out),
        Cmd::Override { script, id, values, remove, clear } => override_cmd(script, id.as_deref(), values, *remove, *clear),
        Cmd::Studies { words, json, source, functions } => studies(words, *json, *source, *functions),
        Cmd::Doc { module, name } => doc(module, name.as_deref()),
        Cmd::Guide { words, list, json } => guide::print(words, *list, *json),
        Cmd::Assets {args} => assets::run(args),
        Cmd::Export { element, out } => export_cmd(element, out),
        Cmd::Shape { element, out, reference, view, facet, no_check } => shape_cmd(element, out, reference.as_deref(), view, *facet, *no_check),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) if json_edit => {
            println!("{}", serde_json::json!({"ok":false,"error":format!("{e:#}")}));
            ExitCode::FAILURE
        }
        Err(e) => {
            match e.downcast_ref::<Failure>() {
                Some(f) => eprintln!("{f}"),
                None => eprintln!("error: {e:#}"),
            }
            ExitCode::FAILURE
        }
    }
}
