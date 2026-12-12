//! Compact edit receipts. Large arrays and shader sources stay in the document.
use super::Scene;
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, BTreeSet};

fn summary(v: &Value) -> Value {
    match v {
        Value::Array(a) if a.len() > 8 => {
            json!({"count":a.len(),"first":summary(&a[0]),"last":summary(&a[a.len()-1])})
        }
        Value::Object(m) if m.contains_key("keys") => {
            json!({"keys":summary(&m["keys"]),"loop":m.get("loop")})
        }
        Value::Object(m) if m.len() > 12 => json!({"fields":m.len()}),
        Value::Object(m) => Value::Object(m.iter().map(|(k, v)| (k.clone(), summary(v))).collect()),
        Value::Array(a) => Value::Array(a.iter().map(summary).collect()),
        Value::String(s) if s.len() > 160 => json!({"bytes":s.len(),"lines":s.lines().count()}),
        _ => v.clone(),
    }
}
fn fields(old: Value, new: Value) -> Value {
    let mut out = Map::new();
    if !old.is_object() && !new.is_object() {
        return json!({"from":summary(&old),"to":summary(&new)});
    }
    let keys: BTreeSet<_> = [&old, &new]
        .into_iter()
        .filter_map(|v| v.as_object())
        .flat_map(|m| m.keys())
        .collect();
    for k in keys {
        if old[k] != new[k] {
            out.insert(
                k.clone(),
                json!({"from":summary(&old[k]),"to":summary(&new[k])}),
            );
        }
    }
    Value::Object(out)
}
pub fn camera_ranges(s: &Scene, name: &str) -> Vec<[usize; 2]> {
    let fps = s.render.fps();
    let end = (fps * s.render.duration()).ceil().max(1.) as usize;
    if s.render.shots.is_empty() {
        return if s.active_camera() == Some(name) {
            vec![[0, end]]
        } else {
            vec![]
        };
    }
    s.render
        .shots
        .iter()
        .enumerate()
        .filter(|(_, shot)| shot.camera == name)
        .map(|(i, shot)| {
            [
                (shot.at * fps).round() as usize,
                s.render
                    .shots
                    .get(i + 1)
                    .map_or(end, |q| (q.at * fps).round() as usize),
            ]
        })
        .collect()
}
pub fn changes(before: &Scene, after: &Scene) -> Vec<Value> {
    let mut out = vec![];
    for (label, a, b) in [
        ("world", json!(before.world), json!(after.world)),
        ("render", json!(before.render), json!(after.render)),
    ] {
        if a != b {
            out.push(json!({"resource":label,"fields":fields(a,b)}));
        }
    }
    fn named<T: Serialize + PartialEq>(
        label: &str,
        a: &BTreeMap<String, T>,
        b: &BTreeMap<String, T>,
        scene: &Scene,
        out: &mut Vec<Value>,
    ) {
        let names: BTreeSet<_> = a.keys().chain(b.keys()).collect();
        for k in names {
            if a.get(k) == b.get(k) {
                continue;
            }
            let mut entry = json!({"resource":format!("{label} {k}"),"fields":fields(json!(a.get(k)),json!(b.get(k)))});
            if label == "camera" {
                entry["activeFrames"] = json!(camera_ranges(scene, k));
            }
            out.push(entry);
        }
    }
    named("camera", &before.cameras, &after.cameras, after, &mut out);
    named(
        "material",
        &before.materials,
        &after.materials,
        after,
        &mut out,
    );
    named("field", &before.fields, &after.fields, after, &mut out);
    named(
        "definition",
        &before.definitions,
        &after.definitions,
        after,
        &mut out,
    );
    out
}
