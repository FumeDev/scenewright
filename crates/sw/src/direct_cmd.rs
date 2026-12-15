//! Non-destructive shot planning. Print measurements, save only plain operations.
use anyhow::{ensure, Context, Result};
use scenewright::scene::{
    direct::{self, Brief},
    Scene, SceneError,
};
use serde_json::json;
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::PathBuf,
};

#[derive(clap::Args)]
pub struct Options {
    /// Input NAME.scene.json. The original is never edited.
    file: PathBuf,
    /// JSON brief with optional timed beats, framing, lighting and search settings.
    #[arg(short = 'f', long)]
    brief: Option<PathBuf>,
    /// Object or group path. Include a brief or specify this flag.
    #[arg(long, required_unless_present = "brief")]
    subject: Option<String>,
    /// Target framing fraction (0.1..0.98, default 0.72).
    #[arg(long)]
    fill: Option<f64>,
    /// Minimum visible share of the projected subject (0..1, default 0.85).
    #[arg(long)]
    visibility: Option<f64>,
    /// Preferred direction in degrees (0 looks from +Z).
    #[arg(long, allow_negative_numbers = true)]
    azimuth: Option<f64>,
    /// Preferred height angle in degrees above the horizon.
    #[arg(long, allow_negative_numbers = true)]
    elevation: Option<f64>,
    /// Compare rendered lighting setups. Keep uses only CPU geometry.
    #[arg(long, value_parser = ["keep", "studio", "soft", "dramatic"])]
    lighting: Option<String>,
    /// New file to receive an operation array for sw do -f.
    #[arg(short = 'o', long)]
    out: Option<PathBuf>,
    /// Include every timed check and the full operation array in stdout.
    #[arg(long)]
    details: bool,
    /// Exit with failure if measured visibility or framing goals were missed.
    #[arg(long)]
    strict: bool,
}

pub fn run(o: &Options) -> Result<()> {
    if let Some(path) = &o.out {
        ensure!(
            !path.exists(),
            "{} already exists, choose a new output file",
            path.display()
        );
    }
    let mut b: Brief = match &o.brief {
        Some(path) => serde_json::from_slice(&fs::read(path)?)
            .with_context(|| format!("direct brief {}", path.display()))?,
        None => Brief::default(),
    };
    if let Some(subject) = &o.subject {
        b.subject.clone_from(subject);
    }
    b.fill = o.fill.or(b.fill);
    b.visibility = o.visibility.or(b.visibility);
    b.azimuth = o.azimuth.or(b.azimuth);
    b.elevation = o.elevation.or(b.elevation);
    if let Some(style) = &o.lighting {
        b.lighting = serde_json::from_value(json!(style))?;
    }
    let scene = Scene::load(&o.file)?;
    let report = direct::plan_with_renderer(&scene, &b, |scene, preview| {
        crate::objective::render_plate(
            &o.file,
            scene,
            preview.size,
            preview.samples,
            preview.at,
            None,
            false,
        )
        .map(|p| p.into_raw())
        .map_err(|e| SceneError(format!("lighting preview at {}s: {e:#}", preview.at)))
    })?;
    let mut summary = serde_json::to_value(&report)?;
    if let Some(path) = &o.out {
        let mut file = OpenOptions::new().write(true).create_new(true).open(path)?;
        writeln!(file, "{}", serde_json::to_string_pretty(&report.ops)?)?;
        summary["editsFile"] = json!(path);
        if !o.details {
            summary.as_object_mut().unwrap().remove("ops");
        }
    }
    if !o.details {
        summary["samplesChecked"] = json!(report.checks.len());
        summary.as_object_mut().unwrap().remove("checks");
    }
    println!("{}", serde_json::to_string_pretty(&summary)?);
    ensure!(
        !o.strict || report.passed,
        "direct missed one or more framing or visibility goals"
    );
    Ok(())
}
