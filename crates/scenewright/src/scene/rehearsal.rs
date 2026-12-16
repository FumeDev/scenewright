//! Short-lived native transform queries. A studio is resolved once during a
//! verification run. A point follows the object frame, not mesh deformation.
use super::{eval, ops, sequence, Scene, V3};
use rquickjs::{Ctx, Exception, Function, Object};
use std::{cell::RefCell, collections::BTreeSet, path::PathBuf, rc::Rc};

struct Snapshot {
    applied: ops::Applied,
    camera: Option<sequence::Rig>,
}

#[derive(Default)]
struct Session {
    clock: Option<(f64, f64, u32, u32)>,
    snapshots: Vec<Snapshot>,
    paths: BTreeSet<String>,
}

impl Session {
    fn measure(
        &mut self,
        i: usize,
        path: &str,
        t: f64,
        local: V3,
        screen: bool,
    ) -> Result<V3, String> {
        let (fps, duration, w, h) = self.clock.ok_or("no rehearsal clock")?;
        let snap = self.snapshots.get_mut(i).ok_or("unknown scene snapshot")?;
        let s = &snap.applied.scene;
        let r = &snap.applied.resolved;
        if !s.objects.contains_key(path) {
            return Err(format!(
                "unknown native path {path:?}{}",
                super::hint(path, s.objects.keys().map(String::as_str))
            ));
        }
        if !(0.0..=duration).contains(&t) || !local.iter().all(|v| v.is_finite()) {
            return Err("expected a finite local point and time inside the film".into());
        }
        self.paths.insert(path.to_string());
        let p = eval::world_at(s, r, path, t).apply(local);
        if !screen {
            return Ok(p);
        }
        if w == 0 || h == 0 {
            return Err("screenAt requires a video with size".into());
        }
        let aspect = w as f64 / h as f64;
        if snap.camera.is_none() {
            let n = (fps * duration).ceil() as usize + 1;
            if n > 2_000_001 {
                return Err("camera track too long".into());
            }
            let track = if s.render.shots.is_empty() {
                let c = s
                    .active_camera()
                    .and_then(|key| s.cameras.get(key))
                    .cloned()
                    .unwrap_or_default();
                sequence::compiled(s, r, &c, aspect, n, fps)
            } else {
                sequence::lower(s, r, aspect, n, fps, fps).map(|v| v.0)
            }
            .map_err(|e| e.0)?;
            snap.camera = Some(sequence::Rig::read(track).map_err(|e| e.0)?);
        }
        let pose = snap.camera.as_ref().unwrap().pose(t);
        let (x, y, z) = eval::project(&pose, aspect, p);
        Ok([(x + 1.) * w as f64 * 0.5, (1. - y) * h as f64 * 0.5, z])
    }
}

pub(crate) fn install<'js>(
    ctx: &Ctx<'js>,
    host: &Object<'js>,
    root: PathBuf,
) -> rquickjs::Result<()> {
    let session = Rc::new(RefCell::new(Session::default()));
    let state = session.clone();
    host.set(
        "motionClock",
        Function::new(
            ctx.clone(),
            move |ctx: Ctx<'_>, fps: f64, duration: f64, w: u32, h: u32| {
                if !fps.is_finite()
                    || fps <= 0.
                    || !duration.is_finite()
                    || duration <= 0.
                    || fps * duration > 2_000_000.
                {
                    return Err(Exception::throw_message(&ctx, "invalid motion clock"));
                }
                let mut s = state.borrow_mut();
                if s.clock.is_some() {
                    return Err(Exception::throw_message(&ctx, "use one rehearsal per film"));
                }
                s.clock = Some((fps, duration, w, h));
                Ok(())
            },
        )?,
    )?;
    let state = session.clone();
    host.set(
        "motionPaths",
        Function::new(ctx.clone(), move || {
            std::mem::take(&mut state.borrow_mut().paths)
                .into_iter()
                .collect::<Vec<_>>()
        })?,
    )?;
    let state = session.clone();
    host.set(
        "motionScene",
        Function::new(
            ctx.clone(),
            move |ctx: Ctx<'_>, text: String, from: String| {
                let mut session = state.borrow_mut();
                // Disallow per-frame reconstruction, which otherwise retains every transient scene.
                if session.snapshots.len() >= 64 {
                    return Err(Exception::throw_message(
                        &ctx,
                        "build the studio once outside sample()",
                    ));
                }
                let ops: Vec<serde_json::Value> = serde_json::from_str(&text)
                    .map_err(|e| Exception::throw_message(&ctx, &e.to_string()))?;
                let dir = root.join(
                    std::path::Path::new(&from)
                        .parent()
                        .unwrap_or(std::path::Path::new("")),
                );
                let applied = ops::apply(
                    &Scene {
                        dir,
                        ..Default::default()
                    },
                    &ops,
                )
                .map_err(|e| Exception::throw_message(&ctx, &e.0))?;
                let i = session.snapshots.len();
                session.snapshots.push(Snapshot {
                    applied,
                    camera: None,
                });
                Ok(i)
            },
        )?,
    )?;
    host.set(
        "motionPoint",
        Function::new(
            ctx.clone(),
            move |ctx: Ctx<'_>, i: usize, path: String, t: f64, xyz: Vec<f64>, screen: bool| {
                let p = xyz
                    .try_into()
                    .map_err(|_| Exception::throw_message(&ctx, "local point needs [x,y,z]"))?;
                session
                    .borrow_mut()
                    .measure(i, &path, t, p, screen)
                    .map(|p| p.to_vec())
                    .map_err(|e| Exception::throw_message(&ctx, &e))
            },
        )?,
    )?;
    Ok(())
}
