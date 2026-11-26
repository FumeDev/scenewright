//! The live session over HTTP: state, frames, picking, overrides, and rebuilding on file changes.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

struct Server(Child, u16);

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

impl Server {
    fn request(&self, method: &str, path: &str, body: &str) -> (u16, Vec<u8>) {
        let mut s = TcpStream::connect(("127.0.0.1", self.1)).expect("connect");
        write!(s, "{method} {path} HTTP/1.1\r\nHost: localhost\r\nContent-Length: {}\r\n\r\n{body}", body.len()).unwrap();
        let mut all = Vec::new();
        s.read_to_end(&mut all).unwrap();
        let split = all.windows(4).position(|w| w == b"\r\n\r\n").expect("a response");
        let head = String::from_utf8_lossy(&all[..split]).into_owned();
        let status = head.split_whitespace().nth(1).and_then(|c| c.parse().ok()).unwrap_or(0);
        (status, all[split + 4..].to_vec())
    }
    fn json(&self, path: &str) -> serde_json::Value {
        let (status, body) = self.request("GET", path, "");
        assert_eq!(status, 200, "{path}: {}", String::from_utf8_lossy(&body));
        serde_json::from_slice(&body).expect("JSON")
    }
    /// Wait until the session reports a revision other than `after`.
    fn next_revision(&self, after: u64) -> serde_json::Value {
        let started = Instant::now();
        loop {
            let state = self.json("/api/state");
            if state["revision"].as_u64() != Some(after) {
                return state;
            }
            assert!(started.elapsed() < Duration::from_secs(10), "the session did not rebuild");
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}

#[test]
fn a_session_answers_shows_edits_and_follows_the_file() {
    let dir = std::env::temp_dir().join(format!("sw-serve-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let script = dir.join("film.ts");
    let source = r##"import { over, solid, text, vector, video, rgb } from "scenewright/std";
export default video({ size: [640, 360], fps: 30, duration: 2 }, () =>
  over(solid(rgb("#102030")), vector([text("Hello", { id: "title", at: [40, 40], size: 64 })], { id: "words" })));
"##;
    std::fs::write(&script, source).unwrap();
    let port = TcpListener::bind(("127.0.0.1", 0)).unwrap().local_addr().unwrap().port();
    let child = Command::new(env!("CARGO_BIN_EXE_sw"))
        .args(["serve", script.to_str().unwrap(), "--port", &port.to_string(), "--scale", "0.5"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("start sw serve");
    let server = Server(child, port);
    let started = Instant::now();
    while TcpStream::connect(("127.0.0.1", port)).is_err() {
        assert!(started.elapsed() < Duration::from_secs(20), "the server did not start");
        std::thread::sleep(Duration::from_millis(50));
    }

    let state = server.json("/api/state");
    assert_eq!(state["ok"], true);
    assert_eq!(state["frames"], 60);
    assert!(state["editable"].as_array().unwrap().iter().any(|e| e["id"] == "title"));
    let first = state["revision"].as_u64().unwrap();

    // The viewport page, and a frame as a JPEG.
    let (status, page) = server.request("GET", "/", "");
    assert!(status == 200 && String::from_utf8_lossy(&page).contains("Scenewright viewport"));
    let (status, jpeg) = server.request("GET", "/api/frame?t=1", "");
    assert!(status == 200 && jpeg.starts_with(&[0xff, 0xd8]), "a JPEG picture");
    let (status, png) = server.request("GET", "/api/frame?frame=5&format=png", "");
    assert!(status == 200 && png.starts_with(b"\x89PNG"));

    // What is at a pixel: the text, and the line that made it.
    let pick = server.json("/api/pick?t=1&x=60&y=70");
    assert_eq!(pick["item"]["id"], "title");
    assert_eq!(pick["item"]["site"]["line"], 3);

    // An override moves it, in exactly one rebuild, and lands in the layer file — not in the script.
    let (status, body) = server.request("POST", "/api/override", r#"{ "id": "title", "set": { "at": [300, 200] } }"#);
    assert_eq!(status, 200, "{}", String::from_utf8_lossy(&body));
    let after: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(after["revision"].as_u64(), Some(first + 1));
    std::thread::sleep(Duration::from_millis(500));
    assert_eq!(server.json("/api/state")["revision"].as_u64(), Some(first + 1), "one change, one rebuild");
    let inspect = server.json("/api/inspect?t=1");
    let title = inspect["items"].as_array().unwrap().iter().find(|i| i["id"] == "title").unwrap().clone();
    assert!((title["bounds"][0].as_f64().unwrap() - 300.0).abs() < 4.0, "the title moved: {title}");
    assert_eq!(std::fs::read_to_string(&script).unwrap(), source);
    assert!(std::fs::read_to_string(dir.join("film.overrides.json")).unwrap().contains("300"));

    // Editing the script on disk rebuilds the session; a broken edit keeps the last good picture.
    std::fs::write(&script, source.replace("Hello", "Changed on disk")).unwrap();
    let state = server.next_revision(first + 1);
    assert_eq!(state["ok"], true);
    let inspect = server.json("/api/inspect?t=1");
    assert!(inspect["items"].to_string().contains("Changed on disk"));
    std::fs::write(&script, source.replace("solid(", "soild(")).unwrap();
    let broken = server.next_revision(state["revision"].as_u64().unwrap());
    assert_eq!(broken["ok"], false);
    assert!(broken["error"].as_str().unwrap().contains("soild"), "{}", broken["error"]);
    let (status, jpeg) = server.request("GET", "/api/frame?t=1", "");
    assert!(status == 200 && jpeg.starts_with(&[0xff, 0xd8]), "the last good version is still shown");

    // Unknown endpoints and bad input answer with an error, not a crash.
    assert_eq!(server.request("GET", "/api/nothing", "").0, 404);
    assert_eq!(server.request("GET", "/api/table?node=nope&t=0", "").0, 400);
    drop(server);
    let _ = std::fs::remove_dir_all(&dir);
}
