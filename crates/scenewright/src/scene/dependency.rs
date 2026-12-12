//! Conservative authored resource dependencies. Kept separate from the
//! render graph because edits can remove a resource before the next graph exists.
use super::{parent_of, within, Focus, MaterialRef, Scene, Target};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
type Names = BTreeSet<String>;
pub type Graph = BTreeMap<String, Names>;

fn scan(v: &Value, refs: &mut Names) {
    match v {
        Value::Object(m) => {
            for (k, value) in m {
                if matches!(k.as_str(), "field" | "definition" | "material") {
                    if let Some(name) = value.as_str() {
                        refs.insert(format!("{k} {name}"));
                    }
                }
                scan(value, refs);
            }
        }
        Value::Array(v) => {
            for item in v {
                scan(item, refs);
            }
        }
        _ => (),
    }
}
fn material(m: &super::Material, refs: &mut Names) {
    if let Some(pair) = &m.mix {
        for name in [&pair.a, &pair.b] {
            refs.insert(format!("material {name}"));
        }
        scan(&pair.weight, refs);
    }
    if let Some(field)=m.displacement.as_ref().and_then(|d|d.field.as_ref()) {
        scan(field,refs);
    }
    for v in m.channels.values() {
        scan(v, refs)
    }
}
pub fn graph(s: &Scene) -> Graph {
    let mut g = Graph::new();
    let mut world = Names::new();
    scan(&json!(s.world), &mut world);
    g.insert("world".into(), world);
    for (name, expr) in &s.fields {
        scan(expr, g.entry(format!("field {name}")).or_default());
    }
    for (name, d) in &s.definitions {
        scan(
            &json!(d),
            g.entry(format!("definition {name}")).or_default(),
        );
    }
    for (name, m) in &s.materials {
        material(m, g.entry(format!("material {name}")).or_default());
    }
    for (path, o) in &s.objects {
        let id = format!("object {path}");
        let mut deps = Names::new();
        if let Some(p) = parent_of(path) {
            deps.insert(format!("object {p}"));
        }
        if let Some(d) = &o.definition {
            deps.insert(format!("definition {d}"));
        }
        if let Some(m) = &o.material {
            match m {
                MaterialRef::Name(k) => {
                    deps.insert(format!("material {k}"));
                }
                MaterialRef::Inline(m) => material(m, &mut deps),
            }
        }
        for c in &o.constraints {
            if let Some(target) = c.target() {
                deps.insert(format!("object {target}"));
            }
        }
        if let Some(p) = &o.place {
            for target in p.on.iter().chain(&p.beside) {
                if target != "ground" {
                    deps.insert(format!("bounds {target}"));
                }
            }
        }
        if !o.drivers.is_empty() || o.rig.is_some() {
            deps.insert("render".into());
            scan(&json!(o.drivers), &mut deps);
        }
        if o.physics.is_some() {
            deps.insert("world".into());
        }
        if let Some(shape) = o.shape_source.as_ref().or(o.shape.as_ref()) {
            if matches!(
                shape,
                super::Shape::Geometry { .. }
                    | super::Shape::Cage(_)
                    | super::Shape::Isosurface { .. }
            ) {
                scan(&json!(shape), &mut deps);
            }
        }
        if let Some(super::instances::Instances::Along(spec)) = &o.instances {
            scan(&json!(spec), &mut deps);
        }
        if let Some(cloth) = &o.cloth {
            deps.insert("world".into());
            for pin in &cloth.pins {
                if let Some(p) = &pin.target {
                    deps.insert(format!("object {p}"));
                }
            }
            for c in cloth.colliders.iter().flatten() {
                deps.insert(format!("bounds {c}"));
            }
        }
        if let Some(super::instances::Instances::Scatter(spec)) = &o.instances {
            scan(&json!(spec), &mut deps);
        }
        g.entry(format!("bounds {path}"))
            .or_default()
            .insert(id.clone());
        if let Some(p) = parent_of(path) {
            g.entry(format!("bounds {p}"))
                .or_default()
                .insert(format!("bounds {path}"));
        }
        g.insert(id, deps);
    }
    if let Some(ph) = &s.world.physics {
        for j in &ph.joints {
            if let Some(b) = &j.b {
                g.entry(format!("object {}", j.a))
                    .or_default()
                    .insert(format!("object {b}"));
                g.entry(format!("object {b}"))
                    .or_default()
                    .insert(format!("object {}", j.a));
            }
        }
    }
    for (name, c) in &s.cameras {
        let deps = g.entry(format!("camera {name}")).or_default();
        for t in c.target.iter().chain(&c.look_at) {
            match t {
                Target::Path(p) => {
                    deps.insert(format!("bounds {p}"));
                }
                Target::Paths(ps) => deps.extend(ps.iter().map(|p| format!("bounds {p}"))),
                _ => (),
            }
        }
        if let Some(Focus::Path(p)) = &c.focus {
            deps.insert(format!("bounds {p}"));
        }
    }
    g
}
/// Both sides are needed. A removed upstream dependency is still relevant.
pub fn impact(before: &Scene, after: &Scene, resources: &[Value]) -> Value {
    let mut pending: VecDeque<_> = resources
        .iter()
        .filter_map(|r| r["resource"].as_str().map(str::to_owned))
        .collect();
    let objects: BTreeSet<_> = before.objects.keys().chain(after.objects.keys()).collect();
    for p in objects {
        if before.objects.get(p) != after.objects.get(p) {
            pending.push_back(format!("object {p}"));
        }
    }
    let mut reverse = Graph::new();
    for (key, deps) in graph(before).into_iter().chain(graph(after)) {
        for dep in deps {
            reverse.entry(dep).or_default().insert(key.clone());
        }
    }
    let mut seen = Names::new();
    while let Some(p) = pending.pop_front() {
        if !seen.insert(p.clone()) {
            continue;
        }
        if let Some(dst) = reverse.get(&p) {
            pending.extend(dst.iter().cloned());
        }
    }
    let objects: Vec<_> = seen
        .iter()
        .filter_map(|k| k.strip_prefix("object "))
        .collect();
    let cameras: BTreeMap<_, _> = seen
        .iter()
        .filter_map(|k| k.strip_prefix("camera "))
        .map(|n| (n, super::receipt::camera_ranges(after, n)))
        .collect();
    json!({"objectCount":objects.len(),"objects":objects.iter().take(64).collect::<Vec<_>>(),"cameras":cameras})
}

pub fn subgraph(s: &Scene, path: Option<&str>) -> Graph {
    let mut g = graph(s);
    if let Some(path) = path {
        let mut needed = Names::new();
        let mut queue: VecDeque<_> = g
            .keys()
            .filter(|x| x.strip_prefix("object ").is_some_and(|k| within(k, path)))
            .cloned()
            .collect();
        while let Some(k) = queue.pop_front() {
            if needed.insert(k.clone()) {
                if let Some(d) = g.get(&k) {
                    queue.extend(d.iter().cloned());
                }
            }
        }
        g.retain(|k, _| needed.contains(k));
    }
    g
}
