//! A motion feedback loop for film authors. Keep declarations separate
//! from results so a later edit cannot silently drop a required test or shorten a hold.
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::{fs, io::Write, path::Path};

fn contract(r: &Value) -> Result<Value> {
    let mut rules = serde_json::Map::new();
    for item in r["results"]
        .as_array()
        .context("expected rehearse({...})")?
    {
        let id = item["id"].as_str().context("missing check name")?;
        let mut fields = json!({"during":item["during"], "unit":item["unit"], "tolerance":item["tolerance"],
                            "intervals":item["intervals"], "nativePaths":item["nativePaths"]});
        for key in ["at", "gpuBuffers", "surfacePairs", "guardSurfaces"] {
            if let Some(value) = item.get(key) {
                fields[key] = value.clone();
            }
        }
        ensure!(
            rules.insert(id.to_string(), fields).is_none(),
            "duplicate check {id}"
        );
    }
    Ok(
        json!({"version":1, "film":r["film"], "size":r["size"], "fps":r["fps"], "duration":r["duration"], "substeps":r["substeps"], "rules":rules}),
    )
}

fn measure(file: &Path, save: Option<&Path>, required: Option<&Path>) -> Result<Value> {
    let mut r = scenewright::script::run_checks(file)?;
    if r.is_null() {
        return Ok(
            json!({"version":1,"passed":false,"status":"untested","results":[],
            "reason":"No checks export. Run sw examples show hold.ts and export const checks = rehearse({...}) with your motion."}),
        );
    }
    ensure!(
        r["version"] == 1 && r["fps"].is_number(),
        "export const checks = rehearse({{...}}) from scenewright/rehearse"
    );
    let current = contract(&r)?;
    let mut conflicts = Vec::new();
    if let Some(path) = required {
        let old: Value = serde_json::from_str(
            &fs::read_to_string(path).with_context(|| format!("reading {}", path.display()))?,
        )?;
        let rules = old["rules"]
            .as_object()
            .context("expected a contract from --save-contract")?;
        ensure!(
            old["version"] == 1 && !rules.is_empty(),
            "invalid or empty contract"
        );
        for key in ["film", "size", "fps", "duration", "substeps"] {
            if old[key] != current[key] {
                conflicts.push(format!("{key} changed"));
            }
        }
        for (id, expected) in rules {
            if current["rules"].get(id).is_none() {
                conflicts.push(format!("missing check {id}"));
            } else if &current["rules"][id] != expected {
                conflicts.push(format!("changed requirement {id}"));
            }
        }
    }
    let results = r["results"].as_array().context("missing measurements")?;
    if let Some(path) = save {
        ensure!(!results.is_empty(), "cannot lock an empty study");
        let mut file = fs::File::create_new(path).with_context(|| {
            format!(
                "use a new contract path, {} cannot be created",
                path.display()
            )
        })?;
        writeln!(file, "{}", serde_json::to_string_pretty(&current)?)?;
    }
    let empty = results.is_empty();
    let first = results
        .iter()
        .filter_map(|x| x["first"]["time"].as_f64().map(|t| (t, x)))
        .min_by(|a, b| a.0.total_cmp(&b.0));
    let status = if !conflicts.is_empty() || first.is_some() {
        "failed"
    } else if results.is_empty() || results.iter().any(|x| x["status"] == "untested") {
        "untested"
    } else if results
        .iter()
        .any(|x| x["status"] != "passed" || x["samples"].as_u64().unwrap_or(0) == 0)
    {
        "inconclusive"
    } else {
        "passed"
    };
    if let Some((t, rule)) = first {
        let mut first = json!({"id":rule["id"], "witness":rule["first"], "hint":rule["hint"]});
        if r["film"] == true {
            first["inspect"] = json!([
                "sw",
                "inspect-motion",
                file,
                "--around",
                t.to_string(),
                "--frames",
                "7",
                "-o",
                "failure.png"
            ]);
        }
        r["firstFailure"] = first;
    }
    if empty {
        r["reason"] = json!("No measurements. Add a named rule with a sample function.");
    }
    r["passed"] = json!(status == "passed");
    r["status"] = json!(status);
    r["contractConflicts"] = json!(conflicts);
    r["coverage"]=json!("Declared samples only. Native paths are queried transforms. gpuBuffers are read after rendering the nearest frame, using author-supplied topology. Other measurements are author-supplied. Pixels, vertex shader deformation, occlusion and unsampled motion are untested.");
    Ok(r)
}

pub fn run(
    file: &Path,
    json_output: bool,
    save: Option<&Path>,
    required: Option<&Path>,
) -> Result<()> {
    let r = match measure(file, save, required) {
        Ok(r) => r,
        Err(e) if json_output => {
            json!({"version":1,"status":"untested","passed":false,"results":[],"reason":format!("{e:#}")})
        }
        Err(e) => return Err(e),
    };
    if json_output {
        println!("{}", serde_json::to_string_pretty(&r)?);
    } else {
        let text = |v: &Value| v.as_str().unwrap_or("").to_owned();
        println!("Motion {}", text(&r["status"]));
        if let Some(reason) = r["reason"].as_str() {
            println!("  {reason}");
        }
        if let Some(site) = r["stack"].get(0) {
            println!("  {}:{}", text(&site["file"]), site["line"]);
        }
        if let Some(conflicts) = r["contractConflicts"].as_array() {
            for c in conflicts {
                println!("  {}", text(c));
            }
        }
        for rule in r["results"].as_array().into_iter().flatten() {
            println!(
                "  {}  {}  {} samples",
                text(&rule["status"]),
                text(&rule["id"]),
                rule["samples"]
            );
            if let Some(t) = rule["first"]["time"].as_f64() {
                println!(
                    "    first {t:.5}s (frame {}), worst {} {} at {}s, limit {}. {}",
                    rule["first"]["frame"],
                    rule["worst"]["error"],
                    text(&rule["unit"]),
                    rule["worst"]["time"],
                    rule["tolerance"],
                    text(&rule["worst"]["detail"])
                );
                if let Some(hint) = rule["hint"].as_str() {
                    println!("    {hint}");
                }
            }
            if let Some(reason) = rule["unknown"]["detail"].as_str() {
                println!("    {}s  {reason}", rule["unknown"]["time"]);
            }
        }
        if let Some(t) = r["firstFailure"]["inspect"][4].as_str() {
            println!("  Inspect the first failure with sw inspect-motion {:?} --around {t} --frames 7 -o failure.png",file);
        }
        if let Some(note) = r["coverage"].as_str() {
            println!("{note}");
        }
    }
    ensure!(r["passed"] == true, "motion checks did not pass");
    Ok(())
}
