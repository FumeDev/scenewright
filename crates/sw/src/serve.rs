//! `sw serve`: a long-lived session on one script, answering over HTTP.
//!
//! The same protocol serves a model (JSON answers in milliseconds, with no start-up cost per
//! question) and an editor (the viewport page at `/` is the first client). The session keeps the
//! compiled graph and the simulation state between requests, watches every file the script
//! depends on, and rebuilds when one changes.
//!
//!   GET  /                      the viewport page
//!   GET  /api/state             revision, size, fps, duration, nodes, editable ids, errors
//!   GET  /api/frame?t=1.5       the picture at a time (also frame=N, node=ID, format=png|jpeg, quality=80)
//!   GET  /api/inspect?t=1.5     every text, shape and 3D object at that time
//!   GET  /api/pick?t=&x=&y=     what is at a pixel: item, 3D object, value in every node
//!   GET  /api/table?node=&t=    a buffer as numbers
//!   GET  /api/overrides         the override layer
//!   POST /api/override          { "id": "title", "set": { "at": [120, 300] } }  (null removes a key; "remove": true the id)
//!   GET  /api/events            server-sent events: one line of JSON after every rebuild
//!
//! Everything GPU-side happens on one thread, in request order. Connections are handled on their
//! own threads, which only parse and wait.

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use anyhow::{Context, Result};
use scenewright::diag::Failure;
use scenewright::exec::{Engine, Program};
use scenewright::perceive::capture;
use scenewright::script::{overrides_file, PreviewCompiler};
use serde_json::{json, Value};

const VIEWPORT: &str = include_str!("viewport.html");

struct Request {
    method: String,
    path: String,
    query: BTreeMap<String, String>,
    body: Vec<u8>,
}

struct Response {
    status: u16,
    kind: &'static str,
    body: Vec<u8>,
}

impl Response {
    fn json(v: Value) -> Self {
        Response { status: 200, kind: "application/json", body: v.to_string().into_bytes() }
    }
    fn error(status: u16, message: impl Into<String>) -> Self {
        Response { status, kind: "application/json", body: json!({ "error": message.into() }).to_string().into_bytes() }
    }
}

enum Job {
    Http(Request, Sender<Response>),
    FilesChanged,
}

/// The session: one script, compiled, with everything needed to answer questions about it.
struct Live {
    compiler: PreviewCompiler,
    built_revision: Option<u64>,
    engine: Engine,
    script: PathBuf,
    scale: f64,
    /// The last version of the script that compiled. Kept while a newer one is broken.
    program: Option<Program>,
    /// What is wrong with the current version of the script, if anything.
    error: Option<String>,
    warnings: Vec<String>,
    revision: u64,
    reload_ms: f64,
    logs: Vec<String>,
    overrides_applied: usize,
    /// The files the current revision was built from, each with its modification time as it
    /// was when that build started. Shared with the watcher thread, which asks for a rebuild
    /// when any of them no longer matches.
    watched: Arc<Mutex<Vec<(PathBuf, Option<SystemTime>)>>>,
    /// Set by the watcher when it has asked for a rebuild that has not happened yet.
    rebuild_asked: Arc<std::sync::atomic::AtomicBool>,
    subscribers: Arc<Mutex<Vec<Sender<String>>>>,
}

impl Live {
    /// Run the script again and rebuild the graph. On failure the last good graph stays in use.
    fn reload(&mut self) {
        let started = Instant::now();
        // Times are taken before the script runs: a save that lands during the build is then
        // still seen as a change afterwards.
        let before: Vec<(PathBuf, Option<SystemTime>)> = {
            let mut files: Vec<PathBuf> = self.watched.lock().unwrap().iter().map(|w| w.0.clone()).collect();
            for f in [self.script.clone(), overrides_file(&self.script)] {
                if !files.contains(&f) {
                    files.push(f);
                }
            }
            files.into_iter().map(|f| (modified(&f), f)).map(|(m, f)| (f, m)).collect()
        };
        let stamp = |f: &PathBuf| before.iter().find(|b| &b.0 == f).map(|b| b.1).unwrap_or_else(|| modified(f));
        let built = (|| -> Result<(Program, Vec<PathBuf>, Vec<String>, usize)> {
            let out = self.compiler.build(&self.script, &mut self.engine.fonts)?;
            let roots = scenewright::stage3d::id_nodes(&out.graph);
            let mut program = Program::compile_with_roots(&mut self.engine, out.graph, self.scale, &roots)?;
            // Going back in time should not replay a simulation from its start.
            program.keep_checkpoints(512 << 20);
            Ok((program, out.files, out.logs, out.overrides_applied))
        })();
        self.revision += 1;
        self.reload_ms = started.elapsed().as_secs_f64() * 1e3;
        match built {
            Ok((program, files, logs, applied)) => {
                self.warnings = program.warnings.iter().map(|w| w.to_string()).collect();
                self.program = Some(program);
                self.built_revision = Some(self.revision);
                self.error = None;
                self.logs = logs;
                self.overrides_applied = applied;
                *self.watched.lock().unwrap() = files.iter().map(|f| (f.clone(), stamp(f))).collect();
            }
            Err(e) => {
                self.error = Some(match e.downcast_ref::<Failure>() {
                    Some(f) => f.to_string(),
                    None => format!("error: {e:#}"),
                });
                // Keep watching what the last good build used, so a fix is picked up.
                let mut files = before.clone();
                for path in self.compiler.dependencies() {
                    if !files.iter().any(|(f,_)| f == &path) {
                        files.push((path.clone(), modified(&path)));
                    }
                }
                *self.watched.lock().unwrap() = files;
            }
        }
        self.rebuild_asked.store(false, std::sync::atomic::Ordering::SeqCst);
        let note = json!({ "revision": self.revision, "ok": self.error.is_none(), "ms": self.reload_ms }).to_string();
        self.subscribers.lock().unwrap().retain(|s| s.send(note.clone()).is_ok());
        match &self.error {
            None => eprintln!("rebuilt in {:.0} ms (revision {})", self.reload_ms, self.revision),
            Some(e) => eprintln!("revision {} does not build; still showing the last one that did:\n{e}", self.revision),
        }
    }

    fn frame_of(&self, q: &BTreeMap<String, String>) -> Result<u32> {
        if let Some(revision) = q.get("revision") {
            let n = revision.parse::<u64>().context("revision must be a whole number")?;
            anyhow::ensure!(self.built_revision == Some(n), "revision {n} is not available. Check /api/state");
        }
        let program = self.program.as_ref().context("the script has not built yet")?;
        let total = program.graph.frame_count();
        let f = match (q.get("frame"), q.get("t")) {
            (Some(f), _) => f.parse::<u32>().context("frame must be a whole number")?,
            (None, Some(t)) => (t.parse::<f64>().context("t must be a number of seconds")? * program.fps()).round().max(0.0) as u32,
            (None, None) => 0,
        };
        Ok(f.min(total.saturating_sub(1)))
    }

    fn state(&self) -> Value {
        let mut v = json!({
            "script": self.script.to_string_lossy(),
            "revision": self.revision,
            "ok": self.error.is_none(),
            "error": self.error,
            "warnings": self.warnings,
            "logs": self.logs,
            "reloadMs": self.reload_ms,
            "builtRevision": self.built_revision,
            "modules": {"reused": self.compiler.stats().0,"compiled": self.compiler.stats().1},
            "reuse": {"kernelHits": self.engine.reuse_stats().0, "bufferHits": self.engine.reuse_stats().1, "bytes": self.engine.reuse_stats().2},
            "scale": self.scale,
            "overridesApplied": self.overrides_applied,
        });
        if let Some(p) = &self.program {
            let g = &p.graph;
            let active: Vec<&str> = p.active_nodes();
            let nodes: Vec<Value> = g
                .nodes
                .iter()
                .filter(|n| active.contains(&n.id.as_str()))
                .map(|n| json!({ "id": n.id, "kind": n.kind.name(), "texture": n.kind.is_texture(), "at": n.stack.first().map(|s| s.to_string()) }))
                .collect();
            let (w, h) = p.output_size();
            v["size"] = json!(g.size);
            v["fps"] = json!(g.fps);
            v["duration"] = json!(g.duration);
            v["frames"] = json!(g.frame_count());
            v["output"] = json!(g.output);
            v["picture"] = json!([w, h]);
            v["nodes"] = json!(nodes);
            v["editable"] = json!(g.editable);
            v["overridesUnused"] = json!(g.overrides_unused);
            v["checkpointEvery"] = json!(p.checkpoint_interval());
        }
        v
    }

    fn handle(&mut self, r: &Request) -> Response {
        let answer = (|| -> Result<Response> {
            match (r.method.as_str(), r.path.as_str()) {
                ("GET", "/") => Ok(Response { status: 200, kind: "text/html; charset=utf-8", body: VIEWPORT.as_bytes().to_vec() }),
                ("POST", "/api/reload") => {
                    self.reload();
                    Ok(Response::json(self.state()))
                }
                ("GET", "/api/state") => Ok(Response::json(self.state())),
                ("GET", "/api/frame") => {
                    let f = self.frame_of(&r.query)?;
                    let started = Instant::now();
                    let program = self.program.as_mut().unwrap();
                    program.render_frame(&mut self.engine, f)?;
                    let cap = capture(&self.engine, program, r.query.get("node").map(String::as_str))?;
                    let (kind, body) = match r.query.get("format").map(String::as_str) {
                        Some("png") => ("image/png", scenewright::perceive::encode_png(cap.width, cap.height, &cap.display)?),
                        _ => {
                            let quality = r.query.get("quality").and_then(|q| q.parse().ok()).unwrap_or(82);
                            ("image/jpeg", scenewright::perceive::encode_jpeg(cap.width, cap.height, &cap.display, quality)?)
                        }
                    };
                    let _ = started;
                    Ok(Response { status: 200, kind, body })
                }
                ("GET", "/api/inspect") => {
                    let f = self.frame_of(&r.query)?;
                    let program = self.program.as_mut().unwrap();
                    let mut stages = scenewright::stage3d::stage_states(program, f);
                    if !stages.is_empty() {
                        program.render_frame(&mut self.engine, f)?;
                        scenewright::stage3d::measure_coverage(&self.engine, program, &mut stages)?;
                    }
                    let mut items = Vec::new();
                    for id in program.vector_nodes() {
                        items.extend(program.vector_states(&id, f));
                    }
                    Ok(Response::json(json!({ "frame": f, "time": f as f64 / program.fps(), "items": items, "clips": program.clips_at(f), "stages": stages })))
                }
                ("GET", "/api/pick") => {
                    let f = self.frame_of(&r.query)?;
                    let num = |k: &str| -> Result<f64> { r.query.get(k).with_context(|| format!("give {k}"))?.parse::<f64>().with_context(|| format!("{k} must be a number")) };
                    let (px, py) = (num("x")?, num("y")?);
                    let program = self.program.as_mut().unwrap();
                    let [vw, vh] = program.graph.size;
                    program.render_frame(&mut self.engine, f)?;
                    // Topmost visible text or shape whose box holds the pixel (later items are drawn on top).
                    let mut item = Value::Null;
                    for id in program.vector_nodes() {
                        for st in program.vector_states(&id, f) {
                            let b = st.bounds;
                            if st.kind != "group" && st.opacity > 0.0 && px >= b[0] && px < b[2] && py >= b[1] && py < b[3] {
                                item = serde_json::to_value(&st)?;
                            }
                        }
                    }
                    // The 3D object drawn at the pixel, read from the stage's object-id picture.
                    let mut object = Value::Null;
                    let mut stages = scenewright::stage3d::stage_states(program, f);
                    scenewright::stage3d::measure_coverage(&self.engine, program, &mut stages)?;
                    for st in &stages {
                        if let Some(o) = scenewright::stage3d::object_at(&self.engine, program, st, px, py)? {
                            object = json!({ "stage": st.id, "object": o });
                        }
                    }
                    let mut values = Vec::new();
                    let ids: Vec<String> = program.active_nodes().into_iter().rev().map(str::to_string).collect();
                    for id in ids.iter().take(64) {
                        let node = program.graph.node(id).unwrap().clone();
                        if !node.kind.is_texture() {
                            continue;
                        }
                        let cap = capture(&self.engine, program, Some(id))?;
                        let x = (((px / vw as f64) * cap.width as f64) as u32).min(cap.width - 1);
                        let y = (((py / vh as f64) * cap.height as f64) as u32).min(cap.height - 1);
                        let v = cap.linear[(y * cap.width + x) as usize];
                        values.push(json!({ "node": id, "kind": node.kind.name(), "linear": v, "at": node.stack.first().map(|s| s.to_string()) }));
                    }
                    Ok(Response::json(json!({ "frame": f, "pixel": [px, py], "item": item, "object": object, "values": values })))
                }
                ("GET", "/api/table") => {
                    let f = self.frame_of(&r.query)?;
                    let id = r.query.get("node").context("give node=<buffer id>")?.clone();
                    let program = self.program.as_mut().unwrap();
                    program.render_frame(&mut self.engine, f)?;
                    Ok(Response::json(crate::buffer_table(&self.engine, program, &id, f, 0, 16)?))
                }
                ("GET", "/api/overrides") => Ok(Response::json(read_layer(&self.script)?)),
                ("POST", "/api/override") => {
                    let body: Value = serde_json::from_slice(&r.body).context("the body must be JSON: { \"id\": …, \"set\": { … } }")?;
                    let id = body["id"].as_str().context("give \"id\"")?.to_string();
                    let mut layer = read_layer(&self.script)?;
                    edit_layer(&mut layer, &id, body.get("set"), body["remove"].as_bool().unwrap_or(false));
                    write_layer(&self.script, &layer)?;
                    self.reload();
                    Ok(Response::json(json!({ "revision": self.revision, "ok": self.error.is_none(), "error": self.error, "overrides": layer["overrides"] })))
                }
                _ => Ok(Response::error(404, format!("no such endpoint: {} {}", r.method, r.path))),
            }
        })();
        answer.unwrap_or_else(|e| {
            Response::error(
                400,
                match e.downcast_ref::<Failure>() {
                    Some(f) => f.to_string(),
                    None => format!("{e:#}"),
                },
            )
        })
    }
}

/// The override layer of a script as JSON (`{ "version": 1, "overrides": { … } }`), empty if there is none.
pub fn read_layer(script: &Path) -> Result<Value> {
    let file = overrides_file(script);
    match std::fs::read_to_string(&file) {
        Ok(text) => {
            let mut v: Value = serde_json::from_str(&text).with_context(|| format!("{} is not valid JSON", file.display()))?;
            if !v["overrides"].is_object() {
                v["overrides"] = json!({});
            }
            Ok(v)
        }
        Err(_) => Ok(json!({ "version": 1, "overrides": {} })),
    }
}

/// Change one id's entry: `set` merges keys (a null value removes the key), `remove` drops the id.
pub fn edit_layer(layer: &mut Value, id: &str, set: Option<&Value>, remove: bool) {
    let all = layer["overrides"].as_object_mut().unwrap();
    if remove {
        all.remove(id);
        return;
    }
    let entry = all.entry(id.to_string()).or_insert_with(|| json!({}));
    if let (Some(Value::Object(set)), Some(entry)) = (set, entry.as_object_mut()) {
        for (k, v) in set {
            // One level of nesting merges too (camera: { azimuth }, params: { glow }).
            match (v, entry.get_mut(k)) {
                (Value::Null, _) => {
                    entry.remove(k);
                }
                (Value::Object(new), Some(Value::Object(old))) => {
                    for (k2, v2) in new {
                        if v2.is_null() {
                            old.remove(k2);
                        } else {
                            old.insert(k2.clone(), v2.clone());
                        }
                    }
                }
                _ => {
                    entry.insert(k.clone(), v.clone());
                }
            }
        }
    }
    if all.get(id).and_then(Value::as_object).map(|o| o.is_empty()).unwrap_or(false) {
        all.remove(id);
    }
}

/// Write the layer back; an empty layer removes the file.
pub fn write_layer(script: &Path, layer: &Value) -> Result<()> {
    let file = overrides_file(script);
    if layer["overrides"].as_object().map(|o| o.is_empty()).unwrap_or(true) {
        let _ = std::fs::remove_file(&file);
        return Ok(());
    }
    std::fs::write(&file, serde_json::to_string_pretty(layer)? + "\n").with_context(|| format!("cannot write {}", file.display()))
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'%' if i + 2 < b.len() => {
                let hex = std::str::from_utf8(&b[i + 1..(i + 3).min(b.len())]).unwrap_or("");
                match u8::from_str_radix(hex, 16) {
                    Ok(v) if hex.len() == 2 => {
                        out.push(v);
                        i += 3;
                    }
                    _ => {
                        out.push(b'%');
                        i += 1;
                    }
                }
            }
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            c => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn read_request(stream: &mut TcpStream) -> Result<Request> {
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let mut parts = line.split_whitespace();
    let method = parts.next().context("empty request")?.to_string();
    let target = parts.next().context("no path")?.to_string();
    let mut length = 0usize;
    loop {
        let mut h = String::new();
        if reader.read_line(&mut h)? == 0 || h == "\r\n" || h == "\n" {
            break;
        }
        if let Some((k, v)) = h.split_once(':') {
            if k.eq_ignore_ascii_case("content-length") {
                length = v.trim().parse().unwrap_or(0);
            }
        }
    }
    anyhow::ensure!(length <= 16 << 20, "request body too large");
    let mut body = vec![0u8; length];
    reader.read_exact(&mut body)?;
    let (path, query) = target.split_once('?').unwrap_or((&target, ""));
    let query = query.split('&').filter(|p| !p.is_empty()).map(|p| p.split_once('=').unwrap_or((p, ""))).map(|(k, v)| (percent_decode(k), percent_decode(v))).collect();
    Ok(Request { method, path: path.to_string(), query, body })
}

fn write_response(stream: &mut TcpStream, r: &Response) -> std::io::Result<()> {
    let reason = match r.status {
        200 => "OK",
        400 => "Bad Request",
        404 => "Not Found",
        _ => "Error",
    };
    write!(stream, "HTTP/1.1 {} {reason}\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n", r.status, r.kind, r.body.len())?;
    stream.write_all(&r.body)?;
    stream.flush()
}

fn modified(file: &PathBuf) -> Option<SystemTime> {
    std::fs::metadata(file).and_then(|m| m.modified()).ok()
}

pub fn serve(common: &crate::Common, port: u16) -> Result<()> {
    anyhow::ensure!(common.scale > 0.0 && common.scale <= 2.0, "--scale must be in (0, 2]");
    let engine = crate::engine_for(common, Some(16))?;
    let script = common.script.canonicalize().with_context(|| format!("script not found: {}", common.script.display()))?;
    // Only this machine can reach the session.
    let listener = TcpListener::bind(("127.0.0.1", port)).with_context(|| format!("cannot listen on port {port} (is another `sw serve` running? choose another with --port)"))?;
    let watched: Arc<Mutex<Vec<(PathBuf, Option<SystemTime>)>>> = Arc::default();
    let rebuild_asked = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let subscribers: Arc<Mutex<Vec<Sender<String>>>> = Arc::default();
    let mut live = Live {
        compiler: PreviewCompiler::default(),
        built_revision: None,
        engine,
        script,
        scale: common.scale,
        program: None,
        error: None,
        warnings: vec![],
        revision: 0,
        reload_ms: 0.0,
        logs: vec![],
        overrides_applied: 0,
        watched: watched.clone(),
        rebuild_asked: rebuild_asked.clone(),
        subscribers: subscribers.clone(),
    };
    live.reload();
    println!("serving {} at http://127.0.0.1:{port}/  (the viewport; the JSON API is under /api/, see `sw serve --help`)", common.script.display());
    println!("the session rebuilds when the script, a file it uses, or its override layer changes. Ctrl-C stops it.");

    let (jobs, inbox) = channel::<Job>();

    // Watch the files the current revision was built from.
    let (tx, files, asked) = (jobs.clone(), watched, rebuild_asked);
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(150));
        if asked.load(std::sync::atomic::Ordering::SeqCst) {
            continue;
        }
        let changed = files.lock().unwrap().iter().any(|(f, was)| modified(f) != *was);
        if changed {
            // Let the writer finish, then rebuild once.
            std::thread::sleep(Duration::from_millis(50));
            asked.store(true, std::sync::atomic::Ordering::SeqCst);
            if tx.send(Job::FilesChanged).is_err() {
                break;
            }
        }
    });

    // Accept connections; each gets a thread that parses, asks the session, and writes the answer.
    let tx = jobs.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let (tx, subscribers) = (tx.clone(), subscribers.clone());
            std::thread::spawn(move || {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
                let Ok(request) = read_request(&mut stream) else { return };
                if request.path == "/api/events" {
                    let (send, receive) = channel::<String>();
                    subscribers.lock().unwrap().push(send);
                    if write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nConnection: keep-alive\r\n\r\n").is_err() {
                        return;
                    }
                    loop {
                        let line = match receive.recv_timeout(Duration::from_secs(15)) {
                            Ok(note) => format!("data: {note}\n\n"),
                            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => ": still here\n\n".to_string(),
                            Err(_) => break,
                        };
                        if stream.write_all(line.as_bytes()).and_then(|_| stream.flush()).is_err() {
                            break;
                        }
                    }
                    return;
                }
                let (reply, answer) = channel();
                if tx.send(Job::Http(request, reply)).is_err() {
                    return;
                }
                if let Ok(response) = answer.recv() {
                    let _ = write_response(&mut stream, &response);
                }
            });
        }
    });
    drop(jobs);

    for job in inbox {
        match job {
            // The watcher may ask for a rebuild that has already happened (a change made through
            // the API is rebuilt at once): rebuild only if a file differs from what the current
            // revision was built from.
            Job::FilesChanged => {
                let stale = live.watched.lock().unwrap().iter().any(|(f, was)| modified(f) != *was);
                if stale {
                    live.reload();
                } else {
                    live.rebuild_asked.store(false, std::sync::atomic::Ordering::SeqCst);
                }
            }
            Job::Http(request, reply) => {
                let response = live.handle(&request);
                let _ = reply.send(response);
            }
        }
    }
    Ok(())
}
