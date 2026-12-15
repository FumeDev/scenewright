//! Commands on scene documents: make one, change it, read it back, look at it.
//!
//! None of these but `view` touches the GPU: a change and the facts about what it did come back
//! in milliseconds.

use std::io::Read;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use scenewright::scene::eval::resolve;
use scenewright::scene::ops::{apply, history, parse_ops, record, undo, OPS_HELP};
use scenewright::scene::report::{changes, describe, describe_json, issues, measure, DescribeOptions};
use scenewright::scene::{clean_path, Scene};

/// Is this file a scene document (rather than a script)?
pub fn is_scene(file: &Path) -> bool {
    file.extension().is_some_and(|e| e == "json") && !file.to_string_lossy().ends_with(".overrides.json")
}

fn load(file: &Path) -> Result<Scene> {
    if !file.exists() {
        anyhow::bail!("{} does not exist. Make it with `sw new {}`", file.display(), file.display());
    }
    Ok(Scene::load(file)?)
}

fn name_of(file: &Path) -> String {
    file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// How a picture of a scene differs from the scene's own settings.
#[derive(Default, Clone)]
pub struct ViewFlags {
    pub exr:bool,
    pub camera: Option<String>,
    pub look: Option<String>,
    pub pathtrace: bool,
    pub realtime: bool,
    pub clay: bool,
    pub pass: Option<String>,
    pub size: Option<String>,
    pub samples: Option<u32>,
    pub hide: Vec<String>,
}

fn size_of(text: &str) -> Result<[u32; 2]> {
    let parts: Vec<u32> = text.split(['x', 'X', ',', '×']).map(|p| p.trim().parse::<u32>()).collect::<std::result::Result<_, _>>().map_err(|_| anyhow::anyhow!("--size is WIDTHxHEIGHT in pixels, e.g. 1280x720"))?;
    anyhow::ensure!(parts.len() == 2, "--size is WIDTHxHEIGHT in pixels, e.g. 1280x720");
    anyhow::ensure!(parts[0] % 4 == 0 && parts[1] % 2 == 0, "--size: the width must be a multiple of 4 and the height even, got {}x{}", parts[0], parts[1]);
    Ok([parts[0], parts[1]])
}

/// The small film that draws a scene: kept in the cache folder under a name made from what it
/// says, so the same view of the same scene is the same script (and its results are cached too).
pub fn scene_film(scene: &Path, flags: &ViewFlags, looks: Option<&[String]>) -> Result<PathBuf> {
    use std::hash::{Hash, Hasher};
    let full = scene.canonicalize().with_context(|| format!("scene not found: {}", scene.display()))?;
    // Checked here so that a broken scene is reported as itself, not as a script error.
    let doc = Scene::load(&full)?;
    let mut view = serde_json::Map::new();
    if let Some(c) = &flags.camera {
        anyhow::ensure!(doc.cameras.contains_key(c), "no camera \"{c}\" in {}. Cameras: {}", scene.display(), if doc.cameras.is_empty() { "none".to_string() } else { doc.cameras.keys().cloned().collect::<Vec<_>>().join(", ") });
        view.insert("camera".into(), c.clone().into());
    }
    if let Some(l) = &flags.look {
        anyhow::ensure!(scenewright::scene::lower::LOOKS.contains(&l.as_str()), "unknown --look \"{l}\". Looks: {}", scenewright::scene::lower::LOOKS.join(", "));
        view.insert("look".into(), l.clone().into());
    }
    if flags.pathtrace {
        view.insert("engine".into(), "pathtrace".into());
    } else if flags.realtime {
        view.insert("engine".into(), "realtime".into());
    }
    if let Some(channel) = &flags.pass {
        view.insert("pass".into(), channel.clone().into());
        view.insert("engine".into(), "realtime".into());
    }
    if flags.clay {
        view.insert("clay".into(), true.into());
    }
    if let Some(s) = &flags.size {
        view.insert("size".into(), serde_json::json!(size_of(s)?));
    }
    if !flags.hide.is_empty() {
        let paths: Vec<String> = flags.hide.iter().map(|h| clean_path(h)).collect::<std::result::Result<_, _>>()?;
        for h in &paths {
            doc.object(h)?;
        }
        view.insert("hide".into(), serde_json::json!(paths));
    }
    if let Some(s) = flags.samples {
        view.insert("samples".into(), s.into());
    }
    let path = serde_json::to_string(&full.to_string_lossy())?;
    let body = match looks {
        Some(looks) => {
            for l in looks {
                anyhow::ensure!(doc.cameras.contains_key(l) || scenewright::scene::lower::LOOKS.contains(&l.as_str()), "unknown look \"{l}\": use a camera of the scene ({}) or one of {}", doc.cameras.keys().cloned().collect::<Vec<_>>().join(", "), scenewright::scene::lower::LOOKS.join(", "));
            }
            view.remove("camera");
            view.remove("look");
            view.insert("cameras".into(), serde_json::json!(doc.cameras.keys().collect::<Vec<_>>()));
            format!("import {{ sceneSheet }} from \"scenewright/world\";\nexport default sceneSheet({path}, {}, {});\n", serde_json::to_string(looks)?, serde_json::Value::Object(view))
        }
        None => format!("import {{ sceneFilm }} from \"scenewright/world\";\nexport default sceneFilm({path}, {}{});\n", serde_json::Value::Object(view), if flags.exr { ", true" } else { "" }),
    };
    let base = std::env::var_os("XDG_CACHE_HOME").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(if cfg!(target_os = "macos") { "Library/Caches" } else { ".cache" }))).unwrap_or_else(std::env::temp_dir);
    let dir = base.join("scenewright").join("views");
    std::fs::create_dir_all(&dir).with_context(|| format!("cannot make {}", dir.display()))?;
    let mut h = std::collections::hash_map::DefaultHasher::new();
    body.hash(&mut h);
    let stem = full.file_name().map(|n| n.to_string_lossy().replace(".scene.json", "").replace(".json", "")).unwrap_or_default();
    let file = dir.join(format!("{stem}-{:016x}.ts", h.finish()));
    if std::fs::read_to_string(&file).ok().as_deref() != Some(body.as_str()) {
        std::fs::write(&file, &body).with_context(|| format!("cannot write {}", file.display()))?;
    }
    Ok(file)
}

/// `sw new`: an empty scene.
pub fn new_cmd(file: &Path, force: bool) -> Result<()> {
    anyhow::ensure!(is_scene(file), "scene files end in .json (the usual name is NAME.scene.json), got {}", file.display());
    anyhow::ensure!(force || !file.exists(), "{} already exists (--force replaces it)", file.display());
    if let Some(dir) = file.parent().filter(|d| !d.as_os_str().is_empty()) {
        std::fs::create_dir_all(dir)?;
    }
    Scene::default().save(file)?;
    println!("{} — an empty scene. Meters, Y up, +Z toward the camera, degrees.\nAdd to it: sw do {} '{{\"op\":\"add\",\"path\":\"cube\",\"shape\":{{\"kind\":\"box\",\"size\":[1,1,1]}}}}'   (`sw ops` lists every operation)", file.display(), file.display());
    Ok(())
}

/// `sw do`: apply operations, all or none, and say what is now true.
pub fn do_cmd(file: &Path, ops: &[String], from: Option<&Path>, dry_run: bool, json: bool) -> Result<()> {
    let text = match (ops.is_empty(), from) {
        (false, None) => {
            // Several arguments are several operations.
            if ops.len() == 1 { ops[0].clone() } else { format!("[{}]", ops.join(",")) }
        }
        (true, Some(f)) if f == Path::new("-") => {
            let mut s = String::new();
            std::io::stdin().read_to_string(&mut s)?;
            s
        }
        (true, Some(f)) if f.extension().is_some_and(|e| e == "ts") => scenewright::script::run_operations(f)?.to_string(),
        (true, Some(f)) => std::fs::read_to_string(f).with_context(|| format!("cannot read {}", f.display()))?,
        (true, None) => anyhow::bail!("give operations as JSON arguments, or --file ops.json, --file build.ops.ts or --file - for standard input. `sw ops` lists them"),
        (false, Some(_)) => anyhow::bail!("give operations as arguments or with --file, not both"),
    };
    let ops = parse_ops(&text)?;
    let scene = load(file)?;
    let before = resolve(&scene).map(|r| issues(&scene, &r)).unwrap_or_default();
    let done = apply(&scene, &ops)?;
    if !dry_run {
        record(file, &scene, &ops)?;
        done.scene.save(file)?;
    }
    let resources = scenewright::scene::receipt::changes(&scene, &done.scene);
    if json {
        let now = issues(&done.scene, &done.resolved);
        let facts = describe_json(&done.scene, &done.resolved);
        let touched: serde_json::Map<String, serde_json::Value> = done.touched.iter().map(|p| (p.clone(), facts["objects"][p].clone())).collect();
        println!(
            "{}",
            serde_json::to_string_pretty(&serde_json::json!({
                "ok":true, "applied": !dry_run, "impact":scenewright::scene::dependency::impact(&scene,&done.scene,&resources), "resources":resources, "operations": ops.len(), "touched": touched, "removed": done.removed, "notes": done.notes,
                "issues": now.iter().map(|i| serde_json::json!({ "level": i.level, "about": i.about, "message": i.message, "new": !before.contains(i) })).collect::<Vec<_>>(),
            }))?
        );
    } else {
        if dry_run {
            println!("dry run — {} not changed. This is what would be true:", file.display());
        }
        for change in &resources {
            println!("{}  {}", change["resource"].as_str().unwrap_or("scene"), change["fields"]);
            if let Some(frames) = change.get("activeFrames") {
                println!("  active frames [first, end): {frames}");
            }
        }
        let text = changes(&done.scene, &done.resolved, &done.touched, &done.removed, &done.notes, &before);
        if !text.starts_with("done\n") || (scene.world == done.scene.world && scene.render == done.scene.render && scene.cameras == done.scene.cameras && scene.materials == done.scene.materials) {
            print!("{text}");
        } else {
            print!("{}", text.trim_start_matches("done\n"));
        }
    }
    Ok(())
}

/// `sw describe`: the scene in words.
pub fn describe_cmd(file: &Path, under: Option<&str>, tag: Option<&str>, depth: Option<usize>, json: bool) -> Result<()> {
    let scene = load(file)?;
    let resolved = resolve(&scene)?;
    let under = match under {
        Some(u) => {
            let p = clean_path(u)?;
            scene.object(&p)?;
            Some(p)
        }
        None => None,
    };
    if json {
        let mut all = describe_json(&scene, &resolved);
        if let Some(objects) = all["objects"].as_object_mut() {
            let base = under.as_deref().map_or(0, |p| p.matches('/').count());
            objects.retain(|k,_| {
                under.as_ref().is_none_or(|u| scenewright::scene::within(k,u))
                    && depth.is_none_or(|d| k.matches('/').count() <= d.saturating_add(base))
                    && tag.is_none_or(|t| scene.objects.iter().any(|(p,o)| scenewright::scene::within(p,k) && o.tags.iter().any(|v|v==t)))
            });
        }
        println!("{}", serde_json::to_string_pretty(&all)?);
    } else {
        print!("{}", describe(&scene, &resolved, &name_of(file), &DescribeOptions { under: under.as_deref(), tag, depth }));
    }
    Ok(())
}

/// `sw measure`: two objects against each other.
pub fn measure_cmd(file: &Path, a: &str, b: &str, json: bool) -> Result<()> {
    let scene = load(file)?;
    let resolved = resolve(&scene)?;
    let (a, b) = (clean_path(a)?, clean_path(b)?);
    scene.object(&a)?;
    scene.object(&b)?;
    let (text, data) = measure(&resolved, &a, &b).with_context(|| format!("\"{a}\" or \"{b}\" has no shape and nothing below it, so there is nothing to measure"))?;
    if json {
        println!("{}", serde_json::to_string_pretty(&data)?);
    } else {
        print!("{text}");
    }
    Ok(())
}

/// `sw undo`: take back the last `sw do`.
pub fn undo_cmd(file: &Path) -> Result<()> {
    anyhow::ensure!(file.exists(), "{} does not exist", file.display());
    let (scene, ops, left) = undo(file)?;
    scene.save(file)?;
    println!("took back {} operation{}: {}", ops.len(), if ops.len() == 1 { "" } else { "s" }, summary(&ops));
    println!("{left} earlier step{} can still be undone", if left == 1 { "" } else { "s" });
    Ok(())
}

fn summary(ops: &[serde_json::Value]) -> String {
    let parts: Vec<String> = ops
        .iter()
        .take(6)
        .map(|o| {
            let what = o.get("path").or(o.get("name")).or(o.get("material")).or(o.get("camera")).and_then(|v| v.as_str()).unwrap_or("");
            format!("{} {what}", o.get("op").and_then(|v| v.as_str()).unwrap_or("?")).trim().to_string()
        })
        .collect();
    format!("{}{}", parts.join(", "), if ops.len() > 6 { format!(", … ({} in all)", ops.len()) } else { String::new() })
}

/// `sw log`: the steps that made the scene what it is.
pub fn log_cmd(file: &Path, json: bool) -> Result<()> {
    anyhow::ensure!(file.exists(), "{} does not exist", file.display());
    let steps = history(file);
    if json {
        println!("{}", serde_json::to_string_pretty(&steps)?);
        return Ok(());
    }
    if steps.is_empty() {
        println!("no recorded steps");
    }
    for (i, ops) in steps.iter().enumerate() {
        println!("{:>3}  {}", i + 1, summary(ops));
    }
    Ok(())
}

pub fn ops_cmd() {
    print!("{OPS_HELP}");
}

/// The scene's own checks, printed the way `sw check` prints the rest. Returns (errors, warnings).
pub fn check_scene(file: &Path, report: &mut crate::check_report::Report) -> Result<usize> {
    let scene = load(file)?;
    let resolved = resolve(&scene)?;
    for impact in scenewright::scene::contact::impacts(&scene, &resolved)? {
        anyhow::ensure!(impact.passed, "contact {} → {} at {}s: gap {} m exceeds ±{} m, {}. Run sw verify {} --contacts", impact.path,impact.target,impact.at,impact.gap_meters,impact.tolerance,impact.diagnosis,file.display());
    }
    let found = issues(&scene, &resolved);
    let warnings = found.iter().filter(|i| i.level == "warning").count();
    for issue in found.iter().filter(|i| i.level == "warning") {
        report.add(&scenewright::diag::Diagnostic::warning(format!("{}: {}",issue.about,issue.message)));
    }
    if report.json { return Ok(warnings); }
    println!("scene     ok — {} objects, {} cameras{}", scene.objects.len(), scene.cameras.len(), if warnings > 0 { format!(", {warnings} placement warning(s):") } else { String::new() });
    print!("{}", scenewright::scene::report::issue_lines(&found.into_iter().filter(|i| i.level == "warning").collect::<Vec<_>>()));
    Ok(warnings)
}

/// `sw export`: the scene as a .glb file.
pub fn export_cmd(file: &Path, out: &Path) -> Result<()> {
    use base64::Engine as _;
    let full = file.canonicalize().with_context(|| format!("scene not found: {}", file.display()))?;
    Scene::load(&full)?;
    let stem = full.file_name().map(|n| n.to_string_lossy().replace(".scene.json", "").replace(".json", "")).unwrap_or_default();
    let out = if out.extension().is_some_and(|e| e == "glb") { out.to_path_buf() } else { out.join(format!("{stem}.glb")) };
    let dir = std::env::temp_dir().join(format!("sw-export-{}", std::process::id()));
    std::fs::create_dir_all(&dir)?;
    let script = dir.join("export.ts");
    std::fs::write(&script, format!("import {{ sceneExport }} from \"scenewright/world\";\nexport default sceneExport({});\n", serde_json::to_string(&full.to_string_lossy())?))?;
    let result = (|| -> Result<()> {
        let mut fonts = scenewright::vector::Fonts::new();
        let run = scenewright::script::run_script(&script, &mut fonts)?;
        let find = |name: &str| run.emitted.iter().find(|e| e.0 == name).map(|e| e.1.as_str()).with_context(|| format!("the export did not produce {name}"));
        let bin = base64::engine::general_purpose::STANDARD.decode(find("scene.bin")?).context("bad data from the export")?;
        let (bytes, objects, triangles) = scenewright::scene::export::glb(find("scene.json")?, &bin).map_err(anyhow::Error::msg)?;
        if let Some(parent) = out.parent().filter(|d| !d.as_os_str().is_empty()) {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&out, &bytes).with_context(|| format!("cannot write {}", out.display()))?;
        println!("{} — {objects} meshes, {triangles} triangles, {:.1} MB. Meters, Y up; objects stand where they do at t = 0 (hierarchy flattened, keyframes not written)", out.display(), bytes.len() as f64 / 1e6);
        Ok(())
    })();
    let _ = std::fs::remove_dir_all(&dir);
    result
}

fn point<const N: usize>(input: &str) -> Result<[f64; N]> {
    let values = input
        .split(',')
        .map(|s| s.trim().parse::<f64>())
        .collect::<std::result::Result<Vec<_>, _>>()?;
    anyhow::ensure!(
        values.iter().all(|x| x.is_finite()),
        "non-finite coordinate"
    );
    values
        .try_into()
        .map_err(|_| anyhow::anyhow!("expected {N} comma-separated coordinates"))
}

pub fn evaluate_cmd(
    file: &Path,
    name: &str,
    at: &str,
    normal: &str,
    uv: &str,
    t: f64,
) -> Result<()> {
    use scenewright::scene::field::Program;
    use serde_json::json;
    let scene = load(file)?;
    let p = Program::compile(&json!({"field":name}), &scene.fields)?;
    let xyz = point(at)?;
    let out = p.evaluate(xyz, point(normal)?, point(uv)?, t);
    anyhow::ensure!(
        t.is_finite() && out.iter().all(|x| x.is_finite()),
        "non-finite time or result"
    );
    println!(
        "{}",
        json!({"field":name,"at":xyz,"value":if p.vector(){json!(out)}else{json!(out[0])},"instructions":p.instructions()})
    );
    Ok(())
}

pub fn sample_cmd(file: &Path, path: &str, count: usize, seed: u64) -> Result<()> {
    let scene = load(file)?;
    let shape = scene
        .object(&clean_path(path)?)?
        .shape
        .as_ref()
        .context("sample a shape, not a group")?;
    let samples =
        scenewright::scene::mesh::sample_shape(shape, count, seed).map_err(anyhow::Error::msg)?;
    println!("{}", serde_json::to_string(&samples)?);
    Ok(())
}

pub fn analyze_cmd(file: &Path, path: Option<&str>) -> Result<()> {
    use scenewright::scene::{field::Program, mesh};
    use serde_json::json;
    let scene = load(file)?;
    let resolved = resolve(&scene)?;
    let path = path.map(clean_path).transpose()?;
    if let Some(p) = &path {
        scene.object(p)?;
    }
    let mut fields = serde_json::Map::new();
    for (name, v) in &scene.fields {
        let f = Program::compile(v, &scene.fields)?;
        fields.insert(name.clone(),json!({"type":if f.vector(){"vec3"}else{"scalar"},"dependencies":f.dependencies().collect::<Vec<_>>(),"instructions":f.instructions()}));
    }
    let mut objects = serde_json::Map::new();
    let mut unique = std::collections::BTreeMap::new();
    for (name, o) in &scene.objects {
        if path
            .as_ref()
            .is_some_and(|p| !scenewright::scene::within(name, p))
        {
            continue;
        }
        let m = scene.material_of(o);
        let mut deps = std::collections::BTreeSet::new();
        for expr in m.channels.values() {
            let f = Program::compile(expr, &scene.fields)?;
            deps.extend(f.dependencies().map(str::to_owned));
        }
        let mut info = json!({"definition":o.definition,"generated":o.generated,"material":o.material,"surfaceFields":deps,"instances":o.rows.as_ref().map_or(1,|r|r.len()),"size":resolved.nodes[name].tree.map(|b|b.size())});
        if let Some(shape) = &o.shape {
            info["shape"] = json!(shape.kind());
            use scenewright::scene::Shape;
            match shape {
                Shape::Cage(cage) => info["topology"] = cage.topology().map_err(anyhow::Error::msg)?,
                Shape::Patch(patch) => info["continuity"] = patch.continuity().map_err(anyhow::Error::msg)?,
                _ => {}
            }
            if let Some(mesh) = mesh::build(shape).map_err(anyhow::Error::msg)? {
                unique.insert(
                    mesh.key.clone(),
                    (mesh.vertices.len() + mesh.indices.len()) * 4,
                );
                info["mesh"] = json!({"key":mesh.key,"vertices":mesh.vertices.len()/8,"triangles":mesh.indices.len()/3});
            }
        }
        objects.insert(name.clone(), info);
    }
    println!(
        "{}",
        serde_json::to_string_pretty(
            &json!({"dependencies":scenewright::scene::dependency::subgraph(&scene,path.as_deref()),"fields":fields,"definitions":scene.definitions.keys().collect::<Vec<_>>(),"objects":objects,"compiledMeshBytes":unique.values().sum::<usize>()})
        )?
    );
    Ok(())
}

pub fn mesh_cmd(file:&Path, path:&str, select:Option<&str>, limit:usize, preview:Option<&Path>) -> Result<()> {
    let selector=select.map(serde_json::from_str).transpose().context("--select requires a JSON selector")?;
    let (mut query,image)=load(file)?.inspect_mesh_preview(&clean_path(path)?,selector.as_ref(),limit,preview.is_some())?;
    if let (Some(path),Some(img)) = (preview,image) {
        anyhow::ensure!(path.extension().is_some_and(|e|e.eq_ignore_ascii_case("png")), "--preview expects a new .png path");
        let mut png=std::io::Cursor::new(Vec::new());
        img.write_to(&mut png,image::ImageFormat::Png)?;
        let mut target=std::fs::File::create_new(path).with_context(||format!("creating mesh preview {}",path.display()))?;
        std::io::Write::write_all(&mut target,png.get_ref())?;
        query["preview"]=serde_json::json!({"file":path,"views":["front","right","top","isometric"]});
    }
    println!("{}",serde_json::to_string_pretty(&query)?);
    Ok(())
}

pub fn textures_cmd(file:&Path,limit:u32,budget:Option<u32>) -> Result<()> {
    let script=scene_film(file,&ViewFlags::default(),None)?;
    let mut fonts=scenewright::vector::Fonts::new();
    let graph=scenewright::script::run_script(&script,&mut fonts)?.graph;
    let mut sheets=Vec::new();
    for node in graph.nodes {
        if let scenewright::graph::NodeKind::Picture(pic)=node.kind {
            if !pic.pages.is_empty() {
                sheets.push(scenewright::pages::layout(&pic.pages,budget.or(pic.budget),limit)?);
            }
        }
    }
    let bytes:u64=sheets.iter().map(|s|s.bytes).sum();
    println!("{}",serde_json::to_string_pretty(&serde_json::json!({"bytes":bytes,"sheets":sheets}))?);
    Ok(())
}
