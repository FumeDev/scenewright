//! Keep the recipes discoverable in standalone binaries and offline sandboxes.
use super::*;

#[derive(clap::Subcommand)]
pub enum Action {
    /// Find runnable examples. Prefer exact matches, then rank the three closest behaviors.
    Search {
        #[arg(default_value = "")]
        query: String,
        #[arg(long)]
        json: bool,
    },
    /// Print a complete source file to stdout.
    Show { name: String },
}

const RECIPES:&[(&str,&str,&str)] = &[
    ("hold.ts","contact grip grab grasp hand finger press release reach ik inverse kinematics joint elbow arm wrist knee ankle bend pole two-link clamp unreachable target foot feet sole planted slip lock hold pin animated moving surface local point parent camera screen framing frame check verify rehearsal",include_str!("../../../examples/hold.ts")),
    ("strand.ts","rope cord lace cable string flexible chain pull strand filament curve bending segment length shrink crossing knot interpolation self collision sweep swept between frames verify rehearsal",include_str!("../../../examples/strand.ts")),
    ("fold.ts","fold folded paper sheet cloth fabric panel crease triangle face mesh intersection crossing pierce piercing layer verify rehearsal",include_str!("../../../examples/fold.ts")),
    ("carve.ts","carve carving wood cutting cut mill machining cutter ball-end toolpath swept stock heightfield mesh removal regrowth cache verify rehearsal",include_str!("../../../examples/carve.ts")),
    ("probe.ts","GPU compute WGSL draw readback geometry buffer actual vertex cloth garment hand clipping contact mesh penetration intersections grip grid check verify",include_str!("../../../examples/probe.ts")),
    ("weave.ts","surfaces cinematic fabric silk cloth gripping sliding pad smooth grip material UV simultaneous GPU instancing procedural grid shader shadow reflection finish garment pin hand crease WGSL",include_str!("../../../examples/weave.ts")),
    ("relations.ts","relations assembly landmark sculpt form region taper mesh pose hierarchy seat repair support hand linkage constraints wrap plant stem sweep",include_str!("../../../examples/relations.ts")),
    ("gesture.ts","hand finger pose palm wrist anatomical thumb curl inverse kinematics tip IK skin rig joint bone character",include_str!("../../../examples/gesture.ts")),
    ("cord.ts","rope cord cable string lace material anchor pulley eyelet length winding guide braid tube GPU clearance",include_str!("../../../examples/cord.ts")),
    ("cinch.ts","knot tie untie draw pull slack flexible cord string gravity pins anchor self collision solve contact dynamics",include_str!("../../../examples/cinch.ts")),
    ("pleat.ts","fold paper origami crease stack sheet hinge accordion corner gripper grip paper quad material",include_str!("../../../examples/pleat.ts")),
    ("turning.ts","carve cut stock sculpture rough finish machining billet rotary spindle tilt chips material history ball contact",include_str!("../../../examples/turning.ts")),
    ("relief.ts","carve rotary detailed artist sculpture tool path precision cutting CNC stock GPU sparse passes grain curved profile",include_str!("../../../examples/relief.ts")),
    ("sitter.ts","human sculpt face portrait eye eyelid smile gaze expression procedural model anatomy hair focus light",include_str!("../../../examples/sitter.ts")),
    ("parade.ts","crowd formation many people choreography layout identity actor march walking distance path feet move swarm",include_str!("../../../examples/parade.ts")),
    ("decant.ts","liquid water pour stream splash glass tilt volume contact float buoyancy transfer flow",include_str!("../../../examples/decant.ts")),
    ("mosaic.ts","fracture destruction collapse support impact crack falling break debris glass stone wall panels gravity bounce",include_str!("../../../examples/mosaic.ts")),
    ("caustic.ts","optics spectral dispersion lens light reflection mirror refraction prism ray glass screen focus obstruction",include_str!("../../../examples/caustic.ts")),
    ("studio-step.ts","human pose walk run lift step balance perform character skeleton bones body dress wrist planted position goal animation solver",include_str!("../../../examples/studio-step.ts")),
    ("atrium.ts","projection light sculpture casting solid inverse design silhouette connected shadows profile mesh occlusion camera rays",include_str!("../../../examples/atrium.ts")),
    ("banner.ts","cloth contact fabric flutter garment wet skirt wrap panel fold pin collision drape water",include_str!("../../../examples/banner.ts")),
    ("flex.ts","sculpt muscle organic volume skin automatic bone rig correctives continuous joint pose armature",include_str!("../../../examples/flex.ts")),
    ("stride.ts","walk human run jump foot roll planted sole support gap ballistic pose arm target wrist finger hold contact",include_str!("../../../examples/stride.ts")),
    ("thread.ts","rope thread knot bight slip material self crossing swept aperture ring loop route cord feed",include_str!("../../../examples/thread.ts")),
    ("relay.ts","keys press mechanism lever button fingers link chain reach gesture drive robotic gripper latch spring timing events vibration pressure",include_str!("../../../examples/relay.ts")),
    ("flock.ts","group crowd avoid arm contact swept collision tuck hands elbow gait choreography formation",include_str!("../../../examples/flock.ts")),
    ("atelier.ts","material finish procedural pbr lighting texture brushed metal copper oak walnut wood marble ivory concrete enamel ceramic silk grain fabric leather cotton braid skin orrery planets",include_str!("../../../examples/atelier.ts")),
    ("cape.ts","garment cape wardrobe fabric drape actor turn hand clothing garment water wind wet silk garment dynamics body collisions",include_str!("../../../examples/cape.ts")),
    ("handle.ts","hand grasp fingers contact skin handle reach hold grip close action rail wrist collision clearance",include_str!("../../../examples/handle.ts")),
    ("reeve.ts","lacing rope loop feed through hole moving guard swept cable tension check material marker handoff braid",include_str!("../../../examples/reeve.ts")),
    ("parcel.ts","origami layers paper thickness finite gauge hinge reverse turn grip print UV fold envelope pockets",include_str!("../../../examples/parcel.ts")),
    ("arcade.ts","arch architecture masonry brittle column contacts stacked collision debris progressive structural panel damage fracture",include_str!("../../../examples/arcade.ts")),
    ("crank.ts","machine hardware crank linkage socket bevel pivot gears bolt loom wire piston spring parent hierarchy engineering millimetres",include_str!("../../../examples/crank.ts")),
    ("swatch.ts","grasp pickup gesture fabric drape cloth silk swatch reach fingers hand skin pinch lift release material contact physics",include_str!("../../../examples/swatch.ts")),
    ("hem.ts","cloth moving grip lift garment actor reach dressing pinch fingers carry release",include_str!("../../../examples/hem.ts")),
    ("buoy.ts","float buoyancy displacement solids fluid liquid glass contact",include_str!("../../../examples/buoy.ts")),
    ("author.ts","typed native scene 3d film studio material depth normal id mask camera WGSL effect",include_str!("../../../examples/author.ts")),
    ("mechanism.ops.ts","mechanism mechanical rolling marble screw funnel bounce gear rail lift loop drive gate collision gravity contact timing",include_str!("../../../examples/scenes/mechanism.ops.ts")),
    ("rig.ops.json","direct tracked camera arm native motion framing",include_str!("../../../examples/scenes/rig.ops.json")),
    ("direct.json","direct automatic camera visibility lighting optimization rig brief",include_str!("../../../examples/scenes/direct.json")),
    ("chain.ops.ts","falling domino physics kinematic impact contacts tracking camera concrete material shadows",include_str!("../../../examples/scenes/chain.ops.ts")),
    ("dominoes.ops.json","falling domino physics dynamic rigid bodies ball ramp collision",include_str!("../../../examples/scenes/dominoes.ops.json")),
    ("surfaces.ops.ts","material concrete asphalt brushed steel painted metal wood rubber ceramic fabric texture brass glass stone slate enamel leather copper lacquer",include_str!("../../../examples/scenes/surfaces.ops.ts")),
    ("motion.ops.ts","procedural material motion camera fields drivers animation",include_str!("../../../examples/scenes/motion.ops.ts")),
    ("agent-kit.ts","film titles graphics timing animation",include_str!("../../../examples/agent-kit.ts")),
];
pub fn run(action: &Action) -> Result<()> {
    match action {
        Action::Show { name } => print!(
            "{}",
            RECIPES
                .iter()
                .find(|e| e.0 == name)
                .context("unknown example, run sw examples search")?
                .2
        ),
        Action::Search { query, json } => {
            let query = query.to_lowercase();
            let words: Vec<_> = query
                .split(|c: char| !c.is_alphanumeric())
                .filter(|w| {
                    !matches!(
                        *w,
                        "" | "a"
                            | "the"
                            | "to"
                            | "and"
                            | "an"
                            | "of"
                            | "on"
                            | "in"
                            | "with"
                            | "for"
                            | "how"
                    )
                })
                .collect();
            let mut ranked = Vec::new();
            for recipe @ (name, tags, _) in RECIPES {
                let text = format!("{name} {tags}").to_lowercase();
                let hits = words
                    .iter()
                    .filter(|word| {
                        text.split(|c: char| !c.is_alphanumeric()).any(|key| {
                            key == **word
                                || (word.len() >= 4 && key.starts_with(**word))
                                || (key.len() >= 4 && word.strip_suffix('s') == Some(key))
                        })
                    })
                    .count();
                if hits > 0 || words.is_empty() {
                    ranked.push((hits, recipe));
                }
            }
            ranked.sort_by_key(|(hits, _)| std::cmp::Reverse(*hits));
            let exact = ranked.first().is_some_and(|(hits, _)| *hits == words.len());
            let hits: Vec<_> = ranked
                .into_iter()
                .filter(|(n, _)| !exact || *n == words.len())
                .take(if exact { usize::MAX } else { 3 })
                .map(|(_, r)| r)
                .collect();
            if *json {
                println!(
                    "{}",
                    serde_json::to_string(
                        &hits
                            .iter()
                            .map(|(name, tags, _)| {
                                let mut row = serde_json::json!({"name":name,"tags":tags});
                                if let Some((scope, limit)) = scope(name) {
                                    row["scope"] = scope.into();
                                    row["limit"] = limit.into();
                                    row["verify"] =
                                        serde_json::json!(["sw", "verify", name, "--json"]);
                                }
                                row
                            })
                            .collect::<Vec<_>>()
                    )?
                );
            } else {
                for (name, tags, _) in hits {
                    println!("{name}  {tags}");
                }
            }
        }
    }
    Ok(())
}

fn scope(name: &str) -> Option<(&'static str, &'static str)> {
    Some(match name {
        "hold.ts" => (
            "Moving point contact, reach and framing",
            "Rigid local points, no joint limits or occlusion",
        ),
        "strand.ts" => (
            "Segment length, capsule clearance and swept crossings",
            "Linear sweeps, no friction or knot stability",
        ),
        "fold.ts" => (
            "Strict edge/triangle piercing at sampled poses",
            "No coplanar or shared-index contacts",
        ),
        "probe.ts" => (
            "Read final simulation buffers, test a patch for triangle crossings",
            "Nearest frames and declared connectivity, excludes vertex shader changes and tangency",
        ),
        "carve.ts" => (
            "Tool-driven stock and per-frame removal",
            "Vertical ball-end cutter on a height field, no undercuts",
        ),
        "weave.ts" => (
            "Batched parametric meshes with linked shadows, lighting, grip patches and GPU contact checks",
            "Geometric constraints on a driven sheet, no fluid, material or self-contact solver",
        ),
        "gesture.ts" => (
            "Study a continuous hand mesh with 15 finger segments, a moving wrist and a surface attachment.",
            "These poses demonstrate skinning. They do not certify contacts, anatomical limits or the absence of self-intersection.",
        ),
        "cord.ts" => (
            "Route one material curve through moving guides. Test skin clearance and a GPU material marker.",
            "Choose an ordered route and bend direction. The route is prescribed. Use tether for dynamics.",
        ),
        "cinch.ts" => (
            "Tighten a loose open knot with two moving grips. Check length, clearance and sweeps.",
            "The initial route is supplied. Inspect slack and contact residuals. Rehearse winding and threading separately.",
        ),
        "pleat.ts" => (
            "Crease one sheet with three hinges. Read material positions, verify strain and check the gripper.",
            "Zero thickness. Use paper for compound folds and analytic bases. Test all the layers and the sweep.",
        ),
        "turning.ts" => (
            "Remove material with a rotating cutter and keep a changing stock mesh and shavings.",
            "Radial field, sampled motion. Inspect allowance and stock coverage. Use relief.ts for fine details.",
        ),
        "relief.ts" => (
            "Machine a detailed relief with stored cutting events and a tilted table. Verify rendered positions.",
            "Radial surface, no undercuts. Check fixture clearance and inspect the final silhouette.",
        ),
        "relations.ts" => (
            "Seat skinned geometry, pose a linked mechanism and wrap a tapered stem around a post.",
            "Static positional constraints. Verify the rendered meshes separately from joint residuals.",
        ),
        "sitter.ts" => (
            "Light a procedural portrait. Sample a blink and focus on moving eyes.",
            "Art-directed anatomy and skin shading. Inspect hero views and adapt proportions and material detail.",
        ),
        "parade.ts" => (
            "Plan marked trajectories and verify spacing, placement and foot positions.",
            "Swept disc clearance in the horizontal plane omits individual limbs. Check the meshes at close passes.",
        ),
        "decant.ts" => (
            "Tilt a reservoir into a moving receiver. Trace impact time and measure remaining liquid.",
            "Cylindrical vessels, planar free surfaces, guided spherical flotation and discrete ballistic parcels.",
        ),
        "mosaic.ts" => (
            "A swept contact fractures a suspended panel and debris strikes a lower surface.",
            "Prescribed driving motion and one-way damage. Independent fragments have no mutual collision or pile solver.",
        ),
        "caustic.ts" => (
            "Aim multiple wavelengths through glass and measure where each beam arrives.",
            "Geometric optics in separated solids. The visible glass uses one wavelength for the camera.",
        ),
        "studio-step.ts" => (
            "Pose a performer with simultaneous world-space goals. Rehearse a planted support and constant leg length.",
            "Contact goals refer to rig markers. Check the visible skin as well. The centre of mass is an approximation.",
        ),
        "atrium.ts" => (
            "Construct a connected form with different projected silhouettes and measure forward projection error.",
            "The result depends on compatible views and finite grid resolution. Check thickness and hidden connections separately.",
        ),
        "banner.ts" => (
            "Animate fabric responding to pins, submerged regions and a moving obstacle. Compare displayed and simulated vertices.",
            "Finite resolution and sampled contacts. Check self-piercing, strain and body clearance throughout critical intervals.",
        ),
        "flex.ts" => (
            "Sculpt a single sleeve, automatically assign skin weights and bulge a muscle as an elbow flexes. Inspect the pose with sw study.",
            "Checks fixed lengths and mesh topology in the rest pose. Extreme curls may still self-intersect.",
        ),
        "stride.ts" => (
            "Follow a route, solve takeoff and landing, then reach a beacon with a planted fingertip. Check joint and GPU contacts.",
            "Uses a kinematic gait and an estimated center of mass. It cannot certify balance or whole-body clearance.",
        ),
        "thread.ts" => (
            "Move a bight through an aperture, thread the end, then tighten and release. Check material length, sweeps and rendered clearance.",
            "Kinematic routing with witness events. Material paths and guards are authored, and dynamics require a separate simulation.",
        ),
        "relay.ts" => (
            "Coordinate three articulated tools over five controls. Test physical seats, independent signals and moving parts.",
            "Prescribed drive. Samples confirm assigned checks and do not prove continuous contact between samples.",
        ),
        "flock.ts" => (
            "Anticipate arm conflicts between moving individuals, resolve poses and check the rendered contact points.",
            "Swept capsules approximate moving bodies and exclude costume, hair and obstacles outside the supplied model.",
        ),
        "atelier.ts" => (
            "Use material coordinates on a moving orrery and verify two rotating features with GPU readbacks.",
            "Procedural material shading. A rest coordinate or physical UV scale keeps features attached through motion.",
        ),
        "cape.ts" => (
            "Drape a cut panel over a performer and let wind and water affect the cloth.",
            "Garment colliders are body proxies. Measure penetration into the clothed silhouette separately.",
        ),
        "handle.ts" => (
            "Shape a hand around a cylindrical grip. Check the posed skin and closest handle distance throughout the movement.",
            "The solver starts with articulated proxies. Changing grip, scale or mesh detail requires fresh skin checks.",
        ),
        "reeve.ts" => (
            "Two fixed length cords route through moving guides with a handoff on the same material mark.",
            "Uses authored routes and swept clearance checks. Test the released state, length errors, gripper alignment and actual rendered surfaces for your motion.",
        ),
        "parcel.ts" => (
            "A printed square folds over existing layers, then opens a flap using the same crease.",
            "Inspect layer order, panel clearance, landing heights and contact in your own sheet. Bends have finite radius and can touch neighboring layers.",
        ),
        "arcade.ts" => (
            "A support gives way and falling masonry strikes a second structure. Contacts and visible gaps are checked.",
            "Constrained masonry keeps orientation fixed for continuous translation tests. Check penetration and subframe witnesses in the new layout.",
        ),
        "crank.ts" => (
            "One slider-crank signal drives a rigid assembly with moving sockets and detail.",
            "Verify link reach, socket agreement and surface clearance in the fitted mechanism.",
        ),
        "swatch.ts" => (
            "An animated hand intercepts a free corner. A finite pinch region carries the material and releases it under gravity.",
            "Re-check finger and palm clearances, shape strain and the gripped UV at all sampled poses. Contact radius approximates a rigid pad footprint.",
        ),
        "hem.ts" => (
            "Coordinate a wearer, the moving garment and both fingers through a pickup.",
            "A kinematic grip does not prove friction. Check self-contact and all rendered layers.",
        ),
        "buoy.ts" => (
            "Measure displacement and moving solid bodies in a liquid.",
            "Approximate interactions inside vessel coordinates, not a full fluid solver.",
        ),
        _ => return None,
    })
}
