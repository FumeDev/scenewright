//! Adaptive visual review. Temporal findings require consecutive frames. A sparse
//! probe across a gap directs the next inspection, but never proves a missing frame.
use super::*;
use image::imageops::{resize, FilterType};
use scenewright::{
    perceive::{contact_sheet, Tile},
    scene::{contact, eval::resolve, Scene},
};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Args)]
pub struct Options {
    /// Write a captioned sheet of the most informative frames
    #[arg(short, long)]
    out: Option<String>,
    /// Sheet capacity, including opening and ending frames
    #[arg(long,default_value_t=12,value_parser=clap::value_parser!(u32).range(2..=48))]
    frames: u32,
    /// Maximum number of adaptive low-resolution samples
    #[arg(long, default_value_t=48, value_parser=clap::value_parser!(u32).range(3..=2000),conflicts_with="all")]
    probes: u32,
    /// Soft sampling budget in seconds, e.g. 3s. Excludes compile and output.
    #[arg(long,conflicts_with="all",value_parser=seconds)]
    budget: Option<f64>,
    /// Analyze every frame in order, including all adjacent triples
    #[arg(long)]
    all: bool,
    /// Check continuity across the last-to-first transition
    #[arg(long = "loop")]
    looping: bool,
    /// Include explicit events in seconds, e.g. --at 0.2,1.4
    #[arg(long, value_delimiter = ',')]
    at: Vec<f64>,
    /// Emit structured diagnostics, suggestions, measurements and coverage
    #[arg(long)]
    json: bool,
    /// Fail on nonfinite pixels, failed scheduled contact or a requested loop discontinuity
    #[arg(long)]
    strict: bool,
}

fn seconds(s: &str) -> std::result::Result<f64, String> {
    s.strip_suffix('s')
        .unwrap_or(s)
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite() && *v > 0.)
        .ok_or_else(|| "expected a positive number of seconds".into())
}
struct Sample {
    thumb: Vec<u8>,
    tile: Option<Tile>,
    light: f32,
    contrast: f32,
    white: f32,
    invalid: f32,
    clipped: f32,
}
fn measure(engine: &mut Engine, program: &mut Program, f: u32, keep: bool) -> Result<Sample> {
    program.render_frame(engine, f)?;
    let cap = capture(engine, program, None)?;
    let st = stats(&cap, None)?;
    let img = image::RgbaImage::from_raw(cap.width, cap.height, cap.display)
        .context("invalid review capture")?;
    let tile = keep.then(|| Tile {
        label: format!("f{f}   {:.3}s", f as f64 / program.fps()),
        width: img.width(),
        height: img.height(),
        rgba: img.as_raw().clone(),
    });
    let thumb = resize(&img, 48, 48, FilterType::Triangle).into_raw();
    Ok(Sample {
        thumb,
        tile,
        light: st.brightness,
        contrast: st.contrast,
        white: st.white,
        invalid: st.nan_or_inf,
        clipped: st.over_range,
    })
}
fn distance(a: &Sample, b: &Sample) -> f32 {
    let sum: u64 = a
        .thumb
        .chunks_exact(4)
        .zip(b.thumb.chunks_exact(4))
        .map(|(p, q)| (0..3).map(|i| p[i].abs_diff(q[i]) as u64).sum::<u64>())
        .sum();
    sum as f32 / (a.thumb.len() as f32 * 0.75 * 255.)
}
fn cuts_between(cuts: &BTreeSet<u32>, a: u32, b: u32) -> bool {
    cuts.range((a + 1)..=b).next().is_some()
}
type Samples = BTreeMap<u32, Sample>;

// Split long unobserved intervals first, weighted by how much their endpoints
// actually differ. Declared cuts shouldn't consume the entire probe budget.
fn refine(samples: &Samples, cuts: &BTreeSet<u32>) -> Option<u32> {
    let gaps = samples.iter().zip(samples.iter().skip(1));
    gaps.filter(|((a, _), (b, _))| **b - **a > 1)
        .map(|((&a, p), (&b, q))| {
            let change = if cuts_between(cuts, a, b) {
                0.
            } else {
                distance(p, q)
            };
            ((b - a) as f32 * (0.04 + change.min(0.4)), a + (b - a) / 2)
        })
        .max_by(|a, b| a.0.total_cmp(&b.0))
        .map(|v| v.1)
}

fn anchors(last: u32, events: &BTreeSet<u32>, cuts: &BTreeSet<u32>, count: u32) -> Vec<u32> {
    let mut a = vec![0, last, last / 2];
    // Spread a long series of impacts over the film before zooming in on any one.
    let ev: Vec<_> = events.union(cuts).copied().collect();
    let n = ev.len().min((count / 6).max(1) as usize);
    for i in 0..n {
        let f = ev[if n == 1 {
            ev.len() / 2
        } else {
            i * (ev.len() - 1) / (n - 1)
        }];
        a.extend([f, f.saturating_sub(1), (f + 1).min(last)]);
    }
    a.extend([
        last / 4,
        last - last / 4,
        1.min(last),
        last.saturating_sub(1),
    ]);
    a
}

#[derive(Default)]
struct Review {
    findings: Vec<Value>,
    failed: bool,
    interest: BTreeMap<u32, f32>,
    last: BTreeMap<&'static str, u32>,
}
impl Review {
    fn note(
        &mut self,
        code: &'static str,
        f: u32,
        end: u32,
        fps: f64,
        evidence: Value,
        fix: &str,
        error: bool,
    ) {
        self.failed |= error;
        // Collapse adjacent hits of the same kind, retaining the first measurement.
        if self.last.get(code).is_some_and(|&prev| f <= prev + 1) {
            if let Some(row) = self.findings.iter_mut().rev().find(|r| r["code"] == code) {
                row["throughFrame"] = json!(end);
            }
        } else {
            self.findings.push(json!({"code":code,"severity":if error{"error"}else{"review"},"frame":f,"throughFrame":end,"time":f as f64/fps,"evidence":evidence,"suggestion":fix,"inspect":{"command":"inspect-motion","around":f as f64/fps,"frames":7}}));
            *self.interest.entry(f).or_default() += if error { 20. } else { 3. };
        }
        self.last.insert(code, end);
    }
}
fn analyze(s: &Samples, cuts: &BTreeSet<u32>, fps: f64, looping: bool) -> Review {
    let mut r = Review::default();
    let mut previous = None;
    let mut still = None;
    let mut deltas = Vec::new();
    for (&f, p) in s {
        if p.invalid > 0. {
            r.note(
                "nonfinite",
                f,
                f,
                fps,
                json!({"fraction":p.invalid}),
                "Clamp invalid shader inputs and guard division and normalization at zero.",
                true,
            );
        }
        if p.contrast < 0.006 {
            r.note(
                "flat",
                f,
                f,
                fps,
                json!({"contrast":p.contrast,"brightness":p.light}),
                "Check the fade, alpha and camera aim. Inspect depth before changing the lighting.",
                false,
            );
        }
        if p.clipped > 0.12 || p.white > 0.35 {
            r.note("clipping",f,f,fps,json!({"overRange":p.clipped,"white":p.white}),"Reduce exposure before the display transform or tone-map the highlights. Verify the white area is intentional.",false);
        }
        if let Some(last) = previous {
            let d = distance(&s[&last], p);
            if !cuts_between(cuts, last, f) {
                *r.interest.entry(f).or_default() += d;
                if f == last + 1 {
                    deltas.push(d);
                    if d > 0.22 {
                        r.note("abrupt-change",f,f,fps,json!({"meanRgbDelta":d}),"Check for a cut or a jump in the camera or material keyframes. Ease the transition if it should be continuous.",false);
                    }
                    if let Some(a) = f
                        .checked_sub(2)
                        .and_then(|i| s.get(&i))
                        .filter(|_| !cuts.contains(&last))
                    {
                        let back = distance(a, p);
                        let before = distance(a, &s[&last]);
                        if d.min(before) > 0.055 && back < 0.32 * d.min(before) {
                            r.note("flash-or-flicker",last,last,fps,json!({"enter":before,"exit":d,"return":back}),"Compare this frame to both neighbors. Remove an isolated visibility or exposure key, or stabilize shader sampling across frames.",false);
                        }
                    }
                    if d < 0.00012 {
                        let a = *still.get_or_insert(last);
                        if (f - a) as f64 >= fps * 0.5 {
                            if r.last.get("hold") == Some(&last) {
                                r.note("hold", f, f, fps, Value::Null, "", false);
                            } else {
                                r.note("hold",a,f,fps,json!({"threshold":0.00012}),"If motion should continue, check the last key, clamped time and simulation end. Intentional holds need no edit.",false);
                            }
                        }
                    } else {
                        still = None;
                    }
                } else {
                    still = None;
                }
            } else {
                still = None;
            }
        }
        previous = Some(f);
    }
    if looping && s.len() > 1 {
        let (&last, end) = s.last_key_value().unwrap();
        let first = s.first_key_value().unwrap().1;
        let d = distance(end, first);
        deltas.sort_by(f32::total_cmp);
        let median = deltas.get(deltas.len() / 2).copied().unwrap_or_default();
        if d > 0.035_f32.max(3.0 * median) {
            r.note("loop-seam",last,last,fps,json!({"lastToFirst":d,"medianAdjacent":median}),"Match position, velocity, lighting and camera at the wrap. Use a periodic phase and exclude the duplicated endpoint.",true);
        }
    }
    r
}

fn select(
    s: &Samples,
    review: &Review,
    events: &BTreeSet<u32>,
    cuts: &BTreeSet<u32>,
    count: usize,
) -> BTreeSet<u32> {
    let last = *s.last_key_value().unwrap().0;
    let mut chosen = BTreeSet::from([0, last]);
    while chosen.len() < count.min(s.len()) {
        let score = |f: &u32| {
            let gap =
                chosen.iter().map(|g| f.abs_diff(*g)).min().unwrap() as f32 / last.max(1) as f32;
            let event = if events.contains(f) || cuts.contains(f) {
                0.6
            } else {
                0.
            };
            (0.1 + gap.sqrt())
                * (0.12 + event + review.interest.get(f).copied().unwrap_or_default())
        };
        let Some(&best) = s
            .keys()
            .filter(|k| !chosen.contains(*k))
            .max_by(|a, b| score(a).total_cmp(&score(b)))
        else {
            break;
        };
        chosen.insert(best);
    }
    chosen
}

pub fn run(common: &Common, o: &Options, preview: bool) -> Result<()> {
    anyhow::ensure!(
        common.scale.is_finite() && common.scale > 0. && common.scale <= 4.,
        "invalid preview scale"
    );
    let out = o.out.as_deref().or(preview.then_some("preview.png"));
    let mut engine = engine_for(common, Some(4))?;
    let script = load(&common.script, &mut engine)?;
    let graph = script.graph;
    let scale = common
        .scale
        .min(384. / *graph.size.iter().max().unwrap() as f64);
    let mut program = Program::compile(&mut engine, graph, scale)?;
    let total = program.graph.frame_count();
    let last = total.checked_sub(1).context("empty film")?;
    let fps = program.fps();
    let frame = |t: f64| ((t * fps).round() as u32).min(last);
    let cuts = program
        .graph
        .stages
        .iter()
        .flat_map(|st| st.camera.cuts.iter().copied())
        .map(frame)
        .collect::<BTreeSet<_>>();
    let mut events = BTreeSet::new();
    for &t in &o.at {
        anyhow::ensure!(
            (0.0..=program.graph.duration).contains(&t),
            "event {t} outside film"
        );
        events.insert(frame(t));
    }
    let mut impacts = vec![];
    if let Some(path) = &common.scene {
        let scene = Scene::load(path)?;
        impacts = contact::impacts(&scene, &resolve(&scene)?)?;
        events.extend(impacts.iter().map(|e| frame(e.at)));
    }
    let mut s = Samples::new();
    let started = Instant::now();
    let limit = if o.all { total } else { o.probes.min(total) };
    let mut seed = anchors(last, &events, &cuts, limit).into_iter();
    let cache = out.is_some() && limit <= 96;
    while s.len() < limit as usize {
        if s.len() >= 3
            && o.budget
                .is_some_and(|b| started.elapsed().as_secs_f64() >= b)
        {
            break;
        }
        let next = if o.all {
            Some(s.len() as u32)
        } else {
            seed.find(|f| !s.contains_key(f))
                .or_else(|| refine(&s, &cuts))
        };
        let Some(f) = next else { break };
        s.insert(f, measure(&mut engine, &mut program, f, cache)?);
        // Check the two sides of the most interesting jumps, not just isolated stills.
        if !o.all
            && seed.len() == 0
            && s.len() < limit as usize
            && s.len() % 3 == 0
            && f > 0
            && f < last
        {
            seed = vec![f - 1, f + 1].into_iter();
        }
    }
    let elapsed = started.elapsed().as_secs_f64();
    let mut r = analyze(&s, &cuts, fps, o.looping);
    for hit in impacts.iter().filter(|h| !h.passed) {
        let f = frame(hit.at);
        r.note(
            "missed-contact",
            f,
            f,
            fps,
            json!(hit),
            &hit.diagnosis,
            true,
        );
    }
    let chosen = select(&s, &r, &events, &cuts, o.frames as usize);
    if let Some(path) = out {
        let mut tiles = vec![];
        for &f in &chosen {
            let tile = match s.get_mut(&f).and_then(|v| v.tile.take()) {
                Some(t) => t,
                None => measure(&mut engine, &mut program, f, true)?.tile.unwrap(),
            };
            tiles.push(tile);
        }
        let columns = (chosen.len() as f64).sqrt().ceil() as u32;
        let (w, h, img) = contact_sheet(&mut engine, tiles, columns)?;
        write_png(path, w, h, &img)?;
    }
    let adjacent = s
        .keys()
        .filter(|&&f| f > 0 && s.contains_key(&(f - 1)))
        .count();
    let coverage = json!({"totalFrames":total,"sampled":s.len(),"adjacentPairs":adjacent,"complete":s.len()==total as usize,"samplingSeconds":elapsed,"scale":scale,"size":program.output_size(),"fps":fps});
    if o.json {
        let measurements=s.iter().map(|(&f,p)|json!({"frame":f,"brightness":p.light,"contrast":p.contrast,"overRange":p.clipped,"nonfinite":p.invalid})).collect::<Vec<_>>();
        println!(
            "{}",
            json!({"schema":"sw.critique.v1","passed":!r.failed,"coverage":coverage,"diagnostics":r.findings,"frames":measurements,"selected":chosen,"sheet":out,"cuts":cuts,"events":events,"contacts":impacts})
        );
    } else {
        println!(
            "{} of {total} frames · {adjacent} adjacent pairs · {:.2}s sampling · {} findings",
            s.len(),
            elapsed,
            r.findings.len()
        );
        if s.len() != total as usize {
            println!("Sampled review. Use --all for every transition.");
        }
        for item in &r.findings {
            println!(
                "f{}–{} {} · {}",
                item["frame"],
                item["throughFrame"],
                item["code"].as_str().unwrap(),
                item["suggestion"].as_str().unwrap()
            );
        }
        if let Some(path) = out {
            println!("{} frames → {path}", chosen.len());
        }
    }
    anyhow::ensure!(!o.strict || !r.failed, "visual review found errors");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(v: u8) -> Sample {
        Sample {
            thumb: vec![v, v, v, 255],
            tile: None,
            light: v as f32 / 255.,
            contrast: 0.2,
            white: 0.,
            clipped: 0.,
            invalid: 0.,
        }
    }
    #[test]
    fn transient_and_cuts() {
        let s = Samples::from([(0, sample(30)), (1, sample(240)), (2, sample(30))]);
        let r = analyze(&s, &BTreeSet::new(), 30., false);
        assert!(r
            .findings
            .iter()
            .any(|v| v["code"] == "flash-or-flicker" && v["frame"] == 1));
        assert!(analyze(&s, &BTreeSet::from([1, 2]), 30., false)
            .findings
            .is_empty());
    }
    #[test]
    fn sparse_probes_are_not_frame_evidence() {
        let s = Samples::from([(0, sample(30)), (50, sample(30)), (100, sample(180))]);
        assert_eq!(refine(&s, &BTreeSet::new()), Some(75));
        assert!(analyze(&s, &BTreeSet::new(), 30., false)
            .findings
            .is_empty());
        assert!(analyze(&s, &BTreeSet::new(), 30., true).failed);
    }
    #[test]
    fn continuous_holds_grouped() {
        let mut s: Samples = (0..50).map(|i| (i, sample(40))).collect();
        let r = analyze(&s, &BTreeSet::new(), 30., true);
        assert_eq!(r.findings.len(), 1);
        assert_eq!(r.findings[0]["frame"], 0);
        assert_eq!(r.findings[0]["throughFrame"], 49);
        s.get_mut(&24).unwrap().invalid = 0.02;
        assert!(analyze(&s, &BTreeSet::new(), 30., false).failed);
    }
}
