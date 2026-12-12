//! Link a compact scene source to concrete, addressable objects before placement.
//! Only authored objects are serialized. Instantiation is deterministic and bounded.
use super::{
    clean_path, err, field::Program, MaterialRef, Object, Result, Scene, SceneError, Shape,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
type Map = BTreeMap<String, Value>;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Definition {
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: Map,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub objects: Map,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shape: Option<Value>,
}

fn quantity(v: &Value, kind: &str) -> Result<Value> {
    if let Some(m) = v.as_object().filter(|m| m.len() == 1) {
        let (unit, x) = m.iter().next().unwrap();
        let (dim, k) = match unit.as_str() {
            "m" => ("length", 1.),
            "cm" => ("length", 0.01),
            "mm" => ("length", 0.001),
            "deg" => ("angle", 1.),
            "rad" => ("angle", 180. / std::f64::consts::PI),
            "s" => ("time", 1.),
            "ms" => ("time", 0.001),
            _ => return err(format!("unknown unit {unit:?}")),
        };
        if kind != dim {
            return err(format!("{unit} is a {dim}, expected {kind}"));
        }
        if let Some(n) = x.as_f64().map(|x| x * k).filter(|n| n.is_finite()) {
            return Ok(json!(n));
        }
    }
    let ok = match kind {
        "length" | "angle" | "time" | "number" => v.is_number(),
        "integer" => v.is_i64() || v.is_u64(),
        "vec3" => v
            .as_array()
            .is_some_and(|a| a.len() == 3 && a.iter().all(Value::is_number)),
        "string" | "material" => v.is_string(),
        "color" => v.as_str().is_some_and(|s| {
            s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
        }),
        "bool" => v.is_boolean(),
        _ => return err(format!("unknown parameter type {kind:?}")),
    };
    if ok {
        Ok(v.clone())
    } else {
        err(format!("expected {kind}, got {v}"))
    }
}
fn spec(v: &Value) -> Result<(&str, Option<&Value>)> {
    if let Some(s) = v.as_str() {
        return Ok((s, None));
    }
    if let Some(m) = v
        .as_object()
        .filter(|m| m.keys().all(|s| s == "type" || s == "default"))
    {
        if let Some(s) = m.get("type").and_then(Value::as_str) {
            return Ok((s, m.get("default")));
        }
    }
    err("a parameter needs a type name or {type,default}")
}

fn substitute(v: &Value, params: &Map, path: &str) -> Result<Value> {
    Ok(match v {
        Value::String(s) if s == "$path" => json!(path),
        Value::String(s) if s.starts_with("$path/") => json!(format!("{path}{}", &s[5..])),
        Value::String(s) if s.starts_with('$') => params
            .get(&s[1..])
            .ok_or_else(|| SceneError(format!("{path}: undeclared parameter {s}")))?
            .clone(),
        Value::Array(a) => Value::Array(
            a.iter()
                .map(|v| substitute(v, params, path))
                .collect::<Result<_>>()?,
        ),
        Value::Object(m) if m.len() == 1 && m.contains_key("calc") => {
            let val = substitute(&m["calc"], params, path)?;
            Program::compile(&val, &Map::new())?.constant()?
        }
        Value::Object(m) => Value::Object(
            m.iter()
                .map(|(k, v)| Ok((k.clone(), substitute(v, params, path)?)))
                .collect::<Result<_>>()?,
        ),
        _ => v.clone(),
    })
}

fn validate_def(
    name: &str,
    defs: &BTreeMap<String, Definition>,
    stack: &mut Vec<String>,
    seen: &mut BTreeSet<String>,
) -> Result<()> {
    if seen.contains(name) {
        return Ok(());
    }
    if stack.len() >= 32 || stack.iter().any(|s| s == name) {
        return err(format!(
            "definition cycle or depth > 32: {} -> {name}",
            stack.join(" -> ")
        ));
    }
    let d = defs
        .get(name)
        .ok_or_else(|| SceneError(format!("unknown definition {name:?}")))?;
    if d.shape.is_none() && d.objects.is_empty() {
        return err(format!("definition {name} needs a shape or objects"));
    }
    stack.push(name.into());
    for (k, v) in &d.params {
        if k == "path" || k.is_empty() {
            return err(format!("reserved or empty parameter {k:?}"));
        }
        let (kind, default) = spec(v)?;
        if let Some(x) = default {
            quantity(x, kind)?;
        } else if !matches!(
            kind,
            "length"
                | "angle"
                | "time"
                | "number"
                | "vec3"
                | "bool"
                | "string"
                | "material"
                | "color"
                | "integer"
        ) {
            return err(format!("{name}.{k}: unknown type {kind:?}"));
        }
    }
    for (k, v) in &d.objects {
        if !v.is_object() || clean_path(k)? != *k {
            return err(format!("bad object {k:?} in definition {name}"));
        }
        if let Some(target) = v.get("definition").and_then(Value::as_str) {
            if !target.starts_with('$') {
                validate_def(target, defs, stack, seen)?;
            }
        }
    }
    stack.pop();
    seen.insert(name.into());
    Ok(())
}

fn expand(s: &mut Scene, path: &str, depth: usize, budget: &mut usize) -> Result<()> {
    if depth >= 32 {
        return err(format!("{path}: cyclic definition or nesting exceeds 32"));
    }
    let o = &s.objects[path];
    let Some(name) = o.definition.as_ref() else {
        if !o.params.is_empty() {
            return err(format!("{path}: params require a definition"));
        }
        return Ok(());
    };
    let def = s
        .definitions
        .get(name)
        .ok_or_else(|| SceneError(format!("{path}: unknown definition {name:?}")))?;
    if o.shape.is_some() {
        return err(format!("{path}: choose a shape or definition"));
    }
    for k in o.params.keys() {
        if !def.params.contains_key(k) {
            return err(format!("{path}: unknown parameter {k:?} for {name}"));
        }
    }
    let mut params = Map::new();
    for (k, specification) in &def.params {
        let (kind, default) = spec(specification)?;
        let val = o
            .params
            .get(k)
            .or(default)
            .ok_or_else(|| SceneError(format!("{path}: missing parameter {k:?} for {name}")))?;
        params.insert(
            k.clone(),
            quantity(val, kind).map_err(|e| SceneError(format!("{path}.{k}: {e}")))?,
        );
    }
    if let Some(shape) = &def.shape {
        s.objects.get_mut(path).unwrap().defined_shape = true;
        s.objects.get_mut(path).unwrap().shape = Some(
            serde_json::from_value(substitute(shape, &params, path)?)
                .map_err(|e| SceneError(format!("{path}.shape: {e}")))?,
        );
    }
    let mut nested = vec![];
    for (k, v) in &def.objects {
        if *budget == 0 {
            return err("more than 100000 generated objects; use instances for repeated geometry");
        }
        *budget -= 1;
        let p = format!("{path}/{k}");
        let mut obj: Object = serde_json::from_value(substitute(v, &params, path)?)
            .map_err(|e| SceneError(format!("{p}: {e}")))?;
        if obj.physics.is_some() {
            return err(format!(
                "{p}: apply physics to the instance root so bake can preserve it"
            ));
        }
        // Normalize substituted references on every expansion, including file reloads.
        if let Some(place) = &mut obj.place {
            for target in place.on.iter_mut().chain(&mut place.beside) {
                if target != "ground" {
                    *target = clean_path(target)?;
                }
            }
        }
        obj.generated = true;
        if obj.definition.is_some() || !obj.params.is_empty() {
            nested.push(p.clone());
        }
        if s.objects.insert(p.clone(), obj).is_some() {
            return err(format!("definition at {path} collides with {p}"));
        }
    }
    for p in nested {
        expand(s, &p, depth + 1, budget)?;
    }
    Ok(())
}

/// Retain dependencies instead of recursively inlining references (shared graphs
/// can grow exponentially if expanded into trees).
pub(super) fn bind(shape: &mut Shape, fields: &Map) -> Result<bool> {
    if let Shape::Isosurface { field, .. } = shape {
        let p = Program::compile(field, fields)?;
        let deps: Map = p
            .dependencies()
            .map(|n| (n.to_owned(), fields[n].clone()))
            .collect();
        if deps.is_empty() {
            return Ok(false);
        }
        *field = json!({"dependencies":deps,"expression":field});
        return Ok(true);
    }
    if let Shape::Cage(c) = shape {
        return bind_cage(&mut c.ops, fields);
    }
    let Shape::Geometry { modifiers, source } = shape else {
        return Ok(false);
    };
    let mut changed = bind(source, fields)?;
    for m in modifiers {
        use super::mesh::Modifier;
        if let Modifier::Topology { ops, .. } = m {
            changed |= bind_cage(ops, fields)?;
        }
        if let Modifier::Project(spec) = m {
            changed |= bind(spec.target.shape_mut(), fields)?;
            if let Some(ray) = &mut spec.ray {
                changed |= bind_expression(ray, fields)?;
            }
        }
        if let Modifier::Select { field: expr, .. }
        | Modifier::Displace { field: expr, .. }
        | Modifier::Extrude { field: expr, .. } = m
        {
            changed |= bind_expression(expr, fields)?;
        }
    }
    Ok(changed)
}

fn bind_expression(expr: &mut Value, fields: &Map) -> Result<bool> {
    let program = Program::compile(expr, fields)?;
    let deps: Map = program.dependencies().map(|k| (k.to_owned(), fields[k].clone())).collect();
    if deps.is_empty() {
        return Ok(false);
    }
    *expr = json!({"dependencies":deps,"expression":expr});
    Ok(true)
}

fn bind_cage(ops: &mut [super::mesh::CageEdit], fields: &Map) -> Result<bool> {
    use super::mesh::CageEdit;
    let mut changed = false;
    for op in ops {
        if let CageEdit::Select { field, .. } | CageEdit::MapPoints { field, .. } = op {
            changed |= bind_expression(field, fields)?;
        }
    }
    Ok(changed)
}

pub fn source(scene: &mut Scene) {
    scene.objects.retain(|_, o| !o.generated);
    for o in scene.objects.values_mut() {
        o.clear_samples();
        if let Some(shape) = o.shape_source.take() {
            o.shape = Some(shape);
        }
        if o.defined_shape {
            o.defined_shape = false;
            o.shape = None;
        }
    }
}
pub fn compile(s: &mut Scene) -> Result<()> {
    compile_after(s,None)
}
/// Instance buffers are immutable. Keep unchanged distributions shared across
/// transactional edits, including all camera and material fitting iterations.
pub(super) fn compile_after(s: &mut Scene, previous:Option<&Scene>) -> Result<()> {
    let same_fields=previous.is_some_and(|prior| prior.fields==s.fields);
    source(s);
    let mut seen = BTreeSet::new();
    for n in s.definitions.keys() {
        validate_def(n, &s.definitions, &mut vec![], &mut seen)?;
    }
    for n in s.fields.keys() {
        Program::compile(&json!({"field":n}), &s.fields)
            .map_err(|e| SceneError(format!("field {n}: {e}")))?;
    }
    let mut budget = 100_000;
    let roots: Vec<_> = s
        .objects
        .iter()
        .filter(|(_, o)| o.definition.is_some() || !o.params.is_empty())
        .map(|(p, _)| p.clone())
        .collect();
    for path in roots {
        expand(s, &path, 0, &mut budget)?;
    }
    super::drivers::compile(s)?;
    for (p, o) in &mut s.objects {
        if let Some(old) = previous.and_then(|scene|scene.objects.get(p)).filter(|old| {
            old.rows.is_some() && old.instances == o.instances && old.shape == o.shape && old.physics == o.physics
                && (same_fields || matches!(o.instances,Some(super::instances::Instances::Rows(_))))
        }) {
            o.rows = old.rows.clone();
        } else {
            super::instances::compile(o, &s.fields).map_err(|e| SceneError(format!("{p}: {e}")))?;
        }
        if let Some(Shape::Geometry { .. } | Shape::Isosurface { .. } | Shape::Cage(_)) = &o.shape {
            let mut shape = o.shape.clone().unwrap();
            if bind(&mut shape, &s.fields).map_err(|e| SceneError(format!("{p}: {e}")))? {
                o.shape_source = o.shape.replace(shape);
            }
        }
    }
    for (name, m) in s
        .materials
        .iter()
        .map(|(k, v)| (k, v))
        .chain(s.objects.iter().filter_map(|(k, o)| match &o.material {
            Some(MaterialRef::Inline(m)) => Some((k, m)),
            _ => None,
        }))
    {
        if m.mix.is_some() || !m.channels.is_empty() {
            super::material_mix::compile(s, m).map_err(|e| SceneError(format!("{name}: {e}")))?;
        }
    }
    Ok(())
}
