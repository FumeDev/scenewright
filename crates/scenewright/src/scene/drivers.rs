//! Time expressions become native signals, using the authored scene clock.
//! The document retains the expressions so timing or field edits can recompile them.
use super::{err, field::Program, Object, Result, Scene, SceneError};
use crate::graph::Signal;

impl Object {
    pub(super) fn clear_samples(&mut self) {
        self.clear_rig();
        if self.driven {
            for name in self.drivers.keys() {
                match name.as_str() {
                    "position" => self.position = None,
                    "rotation" => self.rotation = None,
                    "scale" => self.scale = None,
                    "visible" => self.visible = None,
                    _ => {}
                }
            }
            self.driven = false;
        }
    }
}

pub(super) fn compile(scene: &mut Scene) -> Result<()> {
    let fps = scene.render.fps();
    let seconds = scene.render.duration();
    let substeps = scene.render.motion_substeps.unwrap_or(4) as usize;
    let rate = substeps as f64 * fps;
    let mut budget = 16_000_000usize;
    for (path, obj) in &mut scene.objects {
        if obj.drivers.is_empty() {
            continue;
        }
        if !(fps > 0.
            && fps <= 240.
            && seconds > 0.
            && seconds <= 3600.
            && (1..=32).contains(&substeps))
        {
            return err(format!("{path}: drivers need a positive render.duration and a valid fps and motionSubsteps"));
        }
        let count = (seconds * rate).ceil() as usize + 1;
        for (name, expr) in &obj.drivers {
            let label = format!("{path}.drivers.{name}");
            let signal = match name.as_str() {
                "position" if obj.place.is_some() => {
                    return err(format!("{label}: remove place before driving position"))
                }
                "position" => &mut obj.position,
                "rotation" => &mut obj.rotation,
                "scale" => &mut obj.scale,
                "visible" => &mut obj.visible,
                _ => {
                    return err(format!(
                        "{label}: expected position, rotation, scale or visible"
                    ))
                }
            };
            if signal.is_some() {
                return err(format!(
                    "{label}: already has a value or keys. Give one source for {name}"
                ));
            }
            let p = Program::compile(expr, &scene.fields)
                .map_err(|e| SceneError(format!("{label}: {e}")))?;
            p.validate_time()
                .map_err(|e| SceneError(format!("{label}: {e}")))?;
            let dims = if p.vector() { 3 } else { 1 };
            if (dims == 3 && name == "visible")
                || (dims == 1 && (name == "position" || name == "rotation"))
            {
                return err(format!("{label}: position and rotation require vectors, scale a scalar or vector, visible a scalar"));
            }
            budget = budget.checked_sub(count * dims).ok_or_else(|| {
                SceneError(format!(
                    "{label}: exceeds 16 million motion values in a scene"
                ))
            })?;
            let mut sampled = Vec::with_capacity(count * dims);
            for k in 0..count {
                let t = k as f64 / rate;
                let v = p.evaluate([0.; 3], [0.; 3], [0.; 2], t);
                for x in &v[..dims] {
                    let x = *x as f32;
                    if !x.is_finite()
                        || (name == "scale" && x <= 0.)
                        || (name == "visible" && !(0.0..=1.0).contains(&x))
                    {
                        return err(format!("{label}: invalid value {x} at {t} seconds"));
                    }
                    sampled.push(x)
                }
            }
            *signal = Some(Signal::Sampled {
                sampled,
                rate,
                start: 0.,
                dims,
            });
        }
        obj.driven = true;
    }
    Ok(())
}
