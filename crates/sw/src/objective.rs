//! Fit uses the same path tracer as sw view. Evaluate references serially.
use anyhow::{ensure, Context, Result};
use scenewright::scene::{
    eval,
    verify::{self, Reference, Spec},
    Scene, SceneError,
};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    process::Command,
};
struct Scratch(PathBuf);
impl Scratch {
    fn write(folder: &Path, ext: &str, data: &[u8]) -> Result<Self> {
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_nanos();
        let path = folder.join(format!(".sw-fit-{}-{ts}.{ext}", std::process::id()));
        let mut f = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&path)?;
        let result = Self(path);
        f.write_all(data)?;
        Ok(result)
    }
}
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
fn image_loss(file: &Path, dir: &Path, scene: &Scene, r: &Reference) -> Result<f64> {
    let [w, h] = r.size.unwrap_or([320, 180]);
    let samples = r.samples.unwrap_or(4);
    ensure!(w>0&&h>0&&w%4==0&&h%2==0&&w<=8192&&h<=8192&&samples>0,"reference size needs a positive multiple of four by an even height up to 8192 and positive samples");
    let path = dir.join(&r.image);
    let target = image::open(&path).with_context(|| format!("reference {}", path.display()))?;
    ensure!(
        target.width() as u64 * h as u64 == target.height() as u64 * w as u64,
        "reference aspect ratio must match size"
    );
    let target = target
        .resize_exact(w, h, image::imageops::FilterType::Lanczos3)
        .to_rgb8();
    let target = crate::image_error::Target::new(r, dir, &target)?;
    let frame = render_plate(
        file,
        scene,
        [w, h],
        samples,
        r.at.unwrap_or(0.),
        r.camera.as_deref(),
        true,
    )?;
    target.compare(&frame)
}

/// Render a candidate scene as a normal view. Fit always requests the path
/// tracer. The director can keep the scene's own rendering engine.
pub(super) fn render_plate(
    file: &Path,
    scene: &Scene,
    [w, h]: [u32; 2],
    samples: u32,
    at: f64,
    camera: Option<&str>,
    pathtrace: bool,
) -> Result<image::RgbImage> {
    // Sibling of the original keeps relative asset paths intact. Exclusive creation protects user files.
    let input = Scratch::write(
        file.parent().unwrap_or(Path::new(".")),
        "scene.json",
        scene.to_text().as_bytes(),
    )?;
    let output = Scratch::write(&std::env::temp_dir(), "png", &[])?;
    let mut cmd = Command::new(std::env::current_exe()?);
    cmd.arg("view")
        .arg(&input.0)
        .args([
            "--size",
            &format!("{w}x{h}"),
            "--samples",
            &samples.to_string(),
            "-t",
            &at.to_string(),
            "-o",
        ])
        .arg(&output.0);
    if pathtrace {
        cmd.arg("--pathtrace");
    }
    if let Some(cam) = camera {
        cmd.arg("--camera").arg(cam);
    }
    let res = cmd.output()?;
    ensure!(
        res.status.success(),
        "image evaluation: {}",
        String::from_utf8_lossy(&res.stderr)
    );
    Ok(image::open(&output.0)?.to_rgb8())
}
pub fn run(file: &Path, spec_path: &Path, fit: bool, out: Option<&Path>) -> Result<()> {
    let spec: Spec = serde_json::from_str(&fs::read_to_string(spec_path)?)?;
    let scene = Scene::load(file)?;
    let compare = |s: &Scene, r: &Reference| {
        image_loss(file, spec_path.parent().unwrap_or(Path::new(".")), s, r)
            .map_err(|e| SceneError(format!("{e:#}")))
    };
    if fit {
        if let Some(p) = out {
            ensure!(
                !p.exists(),
                "{} already exists, choose a new output file",
                p.display()
            );
        }
        let result = verify::fit(&scene, &spec, compare)?;
        if let Some(p) = out {
            let mut f = OpenOptions::new().write(true).create_new(true).open(p)?;
            writeln!(f, "{}", serde_json::to_string_pretty(&result.ops)?)?;
        }
        println!("{}", serde_json::to_string_pretty(&result)?);
    } else {
        let result = verify::verify(&scene, &eval::resolve(&scene)?, &spec, compare)?;
        println!("{}", serde_json::to_string_pretty(&result)?);
        ensure!(result.passed, "scene failed its verification rules");
    }
    Ok(())
}
