//! Keep the recipes discoverable in standalone binaries and offline sandboxes.
use super::*;

#[derive(clap::Subcommand)]
pub enum Action {
    /// Search example names and tags. All words must match.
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
            let hits: Vec<_> = RECIPES
                .iter()
                .filter(|(name, tags, _)| {
                    let text = format!("{name} {tags}");
                    query.split_whitespace().all(|word| text.contains(word))
                })
                .collect();
            if *json {
                println!(
                    "{}",
                    serde_json::to_string(
                        &hits
                            .iter()
                            .map(|(name, tags, _)| serde_json::json!({"name":name,"tags":tags}))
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
