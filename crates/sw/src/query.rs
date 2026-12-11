//! World-space surface inspection. Queries operate on the resolved scene without a GPU.
use anyhow::Result;
use scenewright::scene::{clean_path, eval::resolve, mesh::closest, Scene};
use std::path::Path;

pub fn query_cmd(file: &Path, path: &str, at: &str) -> Result<()> {
    let position = crate::parse_nums::<3>(at, "--at")?;
    let scene = Scene::load(file)?;
    let resolved = resolve(&scene)?;
    let hit = closest(&scene, &resolved, &clean_path(path)?, position)?;
    println!("{}", serde_json::to_string_pretty(&hit)?);
    Ok(())
}
