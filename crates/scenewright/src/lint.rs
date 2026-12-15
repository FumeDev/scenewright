//! Layout checks: things a viewer would notice that a script author cannot see.
//!
//! Every rule works from the item geometry the engine already knows, plus real pixels for
//! contrast. Findings are merged per item, with the time range they hold for.

use std::collections::BTreeMap;

use anyhow::Result;

use crate::diag::{Diagnostic, Site};
use crate::exec::{Engine, Program};
use crate::perceive::capture;
use crate::vector::ItemState;

#[derive(Default)]
struct Track {
    label: String,
    site: Option<Site>,
    words: usize,
    /// Seconds with opacity above one half.
    visible: f64,
    last_frame: Option<u32>,
    continuous: u32,
    off_frame: Vec<(f64, String)>,
    tiny: Option<f64>,
    overlaps: BTreeMap<String, Vec<f64>>,
    low_contrast: Vec<(f64, f64)>,
}

impl Track {
    // Two overlapping values in a crossfade count as one interval. A hidden gap
    // starts a new reading interval instead of adding unrelated flashes together.
    fn observe(&mut self, frame: u32, fps: f64) {
        if self.last_frame == Some(frame) { return; }
        self.continuous = if self.last_frame == frame.checked_sub(1) { self.continuous + 1 } else { 1 };
        self.last_frame = Some(frame);
        self.visible = self.visible.max(self.continuous as f64 / fps);
    }
}

fn track_key(st: &ItemState) -> String {
    match &st.reading_group {
        Some(group) => format!("{}/readout:{group}", st.path.split('/').next().unwrap_or_default()),
        None => st.path.clone(),
    }
}

fn span(ts: &[f64]) -> String {
    match ts {
        [] => String::new(),
        [one] => format!("at {one:.2}s"),
        _ => format!("from {:.2}s to {:.2}s", ts[0], ts[ts.len() - 1]),
    }
}

fn area(b: &[f64; 4]) -> f64 {
    ((b[2] - b[0]).max(0.0)) * ((b[3] - b[1]).max(0.0))
}

fn luminance(p: &[f32; 4]) -> f64 {
    (0.2126 * p[0].max(0.0) + 0.7152 * p[1].max(0.0) + 0.0722 * p[2].max(0.0)) as f64
}

/// Is the item standing still at this frame (so it is not mid-entrance or mid-exit)?
fn at_rest(now: &ItemState, next: Option<&ItemState>) -> bool {
    match next {
        None => true,
        Some(n) => (0..4).all(|k| (now.bounds[k] - n.bounds[k]).abs() < 0.75) && (now.opacity - n.opacity).abs() < 0.02,
    }
}

/// Run the layout rules over the whole timeline. `contrast_frames` are frames to measure
/// contrast on from rendered pixels (the caller picks a handful; each costs a render).
pub fn lint_layout(engine: &mut Engine, program: &mut Program, contrast_frames: &[u32]) -> Result<Vec<Diagnostic>> {
    let (fw, fh) = (program.graph.size[0] as f64, program.graph.size[1] as f64);
    let fps = program.fps();
    let total = program.graph.frame_count();
    let nodes = program.vector_nodes();
    let mut tracks: BTreeMap<String, Track> = BTreeMap::new();
    if nodes.is_empty() {
        return Ok(vec![]);
    }

    // Include single-frame numeric updates. Discard hidden alternatives before pairing.
    for f in 0..total {
        let t = f as f64 / fps;
        let mut texts: Vec<(ItemState, bool)> = Vec::new();
        for id in &nodes {
            let now = program.vector_states(id, f);
            let next = if f + 1 < total { program.vector_states(id, f + 1) } else { vec![] };
            for (k, st) in now.into_iter().enumerate() {
                if st.kind != "text" || !st.lint || st.opacity < 0.3 {
                    continue;
                }
                let rest = st.reading_group.is_some() || at_rest(&st, next.get(k).filter(|n| n.path == st.path));
                texts.push((st, rest));
            }
        }
        for (st, rest) in &texts {
            let tr = tracks.entry(track_key(st)).or_default();
            if tr.label.is_empty() {
                tr.label = st.reading_group.as_ref().map(|g| format!("readout {g:?}")).unwrap_or_else(|| st.label.clone());
                tr.site = st.site.clone();

            }
            if st.opacity > 0.5 {
                tr.words = tr.words.max(st.text.as_deref().map(|x| x.split_whitespace().count()).unwrap_or(0));
                tr.observe(f, fps);
            }
            if st.opacity < 0.3 || !rest {
                continue;
            }
            let b = st.bounds;
            let over = [(-b[0], "left"), (b[2] - fw, "right"), (-b[1], "top"), (b[3] - fh, "bottom")];
            if let Some((px, edge)) = over.iter().filter(|(px, _)| *px > 2.0).max_by(|a, b| a.0.total_cmp(&b.0)) {
                tr.off_frame.push((t, format!("{px:.0} px past the {edge} edge")));
            }
            if let Some(px) = st.font_px {
                if px < fh * 0.022 {
                    tr.tiny.get_or_insert(px);
                }
            }
        }
        // Overlap between resting, clearly visible texts.
        for i in 0..texts.len() {
            for j in (i + 1)..texts.len() {
                let (a, b) = (&texts[i], &texts[j]);
                if !(a.1 && b.1) || a.0.opacity < 0.5 || b.0.opacity < 0.5 {
                    continue;
                }
                // Texts of two different scenes share the frame only while one replaces the
                // other in a transition: that is not a layout collision.
                if program.window_of(&a.0.path) != program.window_of(&b.0.path) {
                    continue;
                }
                // The same words drawn twice on top of each other is a shadow or an echo, not a clash.
                if a.0.text == b.0.text || (a.0.reading_group.is_some() && track_key(&a.0) == track_key(&b.0)) {
                    continue;
                }
                let inter = [a.0.bounds[0].max(b.0.bounds[0]), a.0.bounds[1].max(b.0.bounds[1]), a.0.bounds[2].min(b.0.bounds[2]), a.0.bounds[3].min(b.0.bounds[3])];
                let smaller = area(&a.0.bounds).min(area(&b.0.bounds));
                if smaller > 0.0 && area(&inter) / smaller > 0.12 {
                    tracks.entry(track_key(&a.0)).or_default().overlaps.entry(b.0.label.clone()).or_default().push(t);
                }
            }
        }
    }

    // Contrast: measured from the rendered picture, using a mask of each text's own glyphs.
    for &f in contrast_frames {
        program.render_frame(engine, f)?;
        let out = capture(engine, program, None)?;
        let (w, h) = (out.width, out.height);
        let t = f as f64 / fps;
        for id in &nodes {
            let now = program.vector_states(id, f);
            let next = if f + 1 < total { program.vector_states(id, f + 1) } else { vec![] };
            for (k, st) in now.iter().enumerate() {
                if st.kind != "text" || !st.lint || st.opacity < 0.9 || (st.reading_group.is_none() && !at_rest(st, next.get(k).filter(|n| n.path == st.path))) {
                    continue;
                }
                let mask = program.text_mask(engine, &st.path, f, w, h)?;
                let (sx, sy) = (w as f64 / fw, h as f64 / fh);
                let pad = (st.bounds[3] - st.bounds[1]) * 0.25;
                let x0 = (((st.bounds[0] - pad) * sx).floor().max(0.0)) as u32;
                let y0 = (((st.bounds[1] - pad) * sy).floor().max(0.0)) as u32;
                let x1 = (((st.bounds[2] + pad) * sx).ceil().min(w as f64)) as u32;
                let y1 = (((st.bounds[3] + pad) * sy).ceil().min(h as f64)) as u32;
                let (mut lt, mut nt, mut lb, mut nb) = (0f64, 0u32, 0f64, 0u32);
                let mut seen = [0f64; 3];
                // What matters for reading is the picture right around the letters — which is
                // also where a shadow or an outline does its work — not the whole box.
                let reach = ((st.font_px.unwrap_or(40.0) * sy * 0.1).round() as i64).clamp(1, 8);
                let glyph = |x: i64, y: i64| x >= 0 && y >= 0 && x < w as i64 && y < h as i64 && mask[(y as u32 * w + x as u32) as usize] > 170;
                for y in y0..y1 {
                    for x in x0..x1 {
                        let i = (y * w + x) as usize;
                        let l = luminance(&out.linear[i]);
                        if mask[i] > 170 {
                            lt += l;
                            nt += 1;
                            for c in 0..3 {
                                seen[c] += out.linear[i][c] as f64;
                            }
                        } else if mask[i] < 6 {
                            let (xi, yi) = (x as i64, y as i64);
                            let beside = (1..=reach).any(|d| glyph(xi - d, yi) || glyph(xi + d, yi) || glyph(xi, yi - d) || glyph(xi, yi + d));
                            if beside {
                                lb += l;
                                nb += 1;
                            }
                        }
                    }
                }
                if nt < 12 || nb < 12 {
                    continue;
                }
                // Only judge when the picture really shows this text where the layout says it is.
                // After a slide transition, an inset or a fade, the pixels are something else.
                let lin = |v: f64| if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) };
                let is_here = (0..3).all(|c| (seen[c] / nt as f64 - lin(st.color[c])).abs() < 0.2);
                if !is_here {
                    continue;
                }
                let (lt, lb) = ((lt / nt as f64).min(1.0), (lb / nb as f64).min(1.0));
                let ratio = (lt.max(lb) + 0.05) / (lt.min(lb) + 0.05);
                if ratio < 2.5 {
                    tracks.entry(track_key(st)).or_default().low_contrast.push((t, ratio));
                }
            }
        }
    }

    let mut out = Vec::new();
    for (path, tr) in tracks {
        let what = format!("{} ({path})", tr.label);
        let diag = |msg: String| {
            let d = Diagnostic::warning(msg);
            match &tr.site {
                Some(s) => d.at(s.clone()),
                None => d,
            }
        };
        if !tr.off_frame.is_empty() {
            let ts: Vec<f64> = tr.off_frame.iter().map(|(t, _)| *t).collect();
            out.push(diag(format!("{what} is cut off by the frame: {} {}", tr.off_frame[0].1, span(&ts))).note("move it, shrink it, or give it `maxWidth` so it wraps; place(item, \"…\") keeps items inside the safe area"));
        }
        for (other, ts) in &tr.overlaps {
            out.push(diag(format!("{what} overlaps {other} {}", span(ts))).note("space them with below()/column(), or stagger them in time"));
        }
        if let Some(px) = tr.tiny {
            out.push(diag(format!("{what} is only {px:.0} px tall on a {fh:.0} px frame: hard to read")).note(format!("use at least {:.0} px", fh * 0.03)));
        }
        if !tr.low_contrast.is_empty() {
            let ts: Vec<f64> = tr.low_contrast.iter().map(|(t, _)| *t).collect();
            let worst = tr.low_contrast.iter().map(|(_, r)| *r).fold(f64::MAX, f64::min);
            out.push(
                diag(format!("{what} has low contrast against what is behind it ({worst:.1}:1) {}", span(&ts)))
                    .note("aim for 3:1 or more: change the text color, darken the picture behind it, or wrap the layer in shadow() — over a bright or busy picture, put the text on a card()"),
            );
        }
        let needed = 0.4 + tr.words as f64 * 0.22;
        if tr.last_frame.is_some() && tr.visible + 1e-6 < needed && tr.words > 0 {
            out.push(diag(format!("{what} is readable for only {:.1}s; {} word(s) need about {needed:.1}s", tr.visible, tr.words)).note("hold the text longer or shorten it. For changing values of one readout use a shared readingGroup"));
        }
    }
    Ok(out)
}
