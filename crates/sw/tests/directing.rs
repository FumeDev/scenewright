//! Exercise the same commands and output files a scene author uses.
use serde_json::{json, Value};
use std::{fs, path::PathBuf, process::Command};

struct Study(PathBuf);

impl Study {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "sw-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
        ));
        fs::create_dir(&dir).unwrap();
        let study = Study(dir);
        study.sw(&["new", "study.scene.json"], true);
        let ops =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../examples/scenes/rig.ops.json");
        let receipt = study.sw(
            &["do", "study.scene.json", "-f", ops.to_str().unwrap()],
            true,
        );
        assert!(
            receipt.trim_end().ends_with("scene: no issues"),
            "{receipt}"
        );
        study
    }

    fn sw(&self, args: &[&str], success: bool) -> String {
        let o = Command::new(env!("CARGO_BIN_EXE_sw"))
            .current_dir(&self.0)
            .args(args)
            .output()
            .unwrap();
        assert_eq!(
            o.status.success(),
            success,
            "{args:?}: {} {}",
            String::from_utf8_lossy(&o.stderr),
            String::from_utf8_lossy(&o.stdout)
        );
        String::from_utf8(o.stdout).unwrap()
    }
    fn read(&self, name: &str) -> Vec<u8> {
        fs::read(self.0.join(name)).unwrap()
    }
}

impl Drop for Study {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn fitting_creates_only_a_replayable_patch_and_preserves_existing_files() {
    let s = Study::new("fit");
    fs::write(
        s.0.join("spec.json"),
        include_bytes!("../../../examples/scenes/rig.fit.json"),
    )
    .unwrap();
    let before = s.read("study.scene.json");
    let verify = ["verify", "study.scene.json", "-f", "spec.json"];
    let initial: Value = serde_json::from_str(&s.sw(&verify, false)).unwrap();
    assert_eq!(initial["passed"], false);
    let fit = [
        "fit",
        "study.scene.json",
        "-f",
        "spec.json",
        "-o",
        "candidate.json",
    ];
    let result: Value = serde_json::from_str(&s.sw(&fit, true)).unwrap();
    assert_eq!(result["report"]["passed"], true);
    let patch = s.read("candidate.json");
    assert_eq!(
        serde_json::from_slice::<Value>(&patch).unwrap(),
        result["ops"]
    );
    s.sw(&fit, false);
    assert_eq!(patch, s.read("candidate.json"));
    assert_eq!(before, s.read("study.scene.json"));
    let receipt = s.sw(&["do", "study.scene.json", "-f", "candidate.json"], true);
    assert!(
        receipt.trim_end().ends_with("scene: no issues"),
        "{receipt}"
    );
    let replay: Value = serde_json::from_str(&s.sw(&verify, true)).unwrap();
    assert_eq!(replay, result["report"]);
}

#[test]
fn linear_layers_have_complete_scanlines_and_reference_render_is_reproducible() {
    let s = Study::new("layers");
    let before = s.read("study.scene.json");
    for name in ["layers.exr", "reference.png"] {
        s.sw(
            &[
                "view",
                "study.scene.json",
                "--pathtrace",
                "--size",
                "96x54",
                "--samples",
                "2",
                "-o",
                name,
            ],
            true,
        );
    }
    let spec = json!({"references":[{"image":"reference.png","size":[96,54],"samples":2,"maxRmse":0.0001}]});
    fs::write(s.0.join("check.json"), spec.to_string()).unwrap();
    s.sw(&["verify", "study.scene.json", "-f", "check.json"], true);
    assert_eq!(before, s.read("study.scene.json"));
    assert!(fs::read_dir(&s.0).unwrap().all(|e| !e
        .unwrap()
        .file_name()
        .to_string_lossy()
        .starts_with(".sw-fit-")));

    // Independently walk the uncompressed OpenEXR header and row offsets.
    let exr = s.read("layers.exr");
    let u32_at = |i: usize| u32::from_le_bytes(exr[i..i + 4].try_into().unwrap()) as usize;
    let string = |i: &mut usize| {
        let start = *i;
        while exr[*i] != 0 {
            *i += 1;
        }
        *i += 1;
        std::str::from_utf8(&exr[start..*i - 1]).unwrap()
    };
    assert_eq!(u32_at(0), 20000630);
    assert_eq!(u32_at(4), 2);
    let mut pos = 8;
    let mut channels = Vec::new();
    while exr[pos] != 0 {
        let attr = string(&mut pos);
        let ty = string(&mut pos);
        let len = u32_at(pos);
        pos += 4;
        let end = pos + len;
        if attr == "channels" {
            assert_eq!(ty, "chlist");
            while exr[pos] != 0 {
                channels.push(string(&mut pos));
                assert_eq!(u32_at(pos), 2); // float32
                pos += 16;
            }
            assert_eq!(pos + 1, end);
        }
        pos = end;
    }
    assert_eq!(channels.len(), 19);
    assert!(channels.windows(2).all(|w| w[0] < w[1]));
    for name in [
        "R",
        "N.X",
        "Z",
        "albedo.B",
        "objectID",
        "material.ior",
        "motion.valid",
    ] {
        assert!(channels.contains(&name));
    }
    let table = pos + 1;
    let row = 96 * 4 * channels.len();
    let start = table + 54 * 8;
    assert_eq!(exr.len(), start + 54 * (row + 8));
    for y in 0..54 {
        let offset = table + y * 8;
        let line = u64::from_le_bytes(exr[offset..offset + 8].try_into().unwrap()) as usize;
        assert_eq!(line, start + y * (8 + row));
        assert_eq!(u32_at(line), y);
        assert_eq!(u32_at(line + 4), row);
        assert!(exr[line + 8..line + 8 + row]
            .chunks_exact(4)
            .all(|p| f32::from_le_bytes(p.try_into().unwrap()).is_finite()));
    }
}
