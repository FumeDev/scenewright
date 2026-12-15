//! Render complete, independently playable GOPs. A later process can skip *only* the
//! verified chunks of the same film. Program::render_frame replays stateful dependencies
//! on seek, so a recovered render doesn't start a simulation from an empty state.
use super::*;
use sha1::{Digest, Sha1};
use std::{
    fs::{self, File},
    io::{Read, Write},
    process::Command,
};

#[derive(Args, Default)]
pub struct Options {
    /// Frames per restartable chunk. Defaults to two seconds for films of at least five seconds.
    #[arg(long, value_parser=clap::value_parser!(u32).range(1..), conflicts_with_all=["no_checkpoint","no_encode"])]
    checkpoint_frames: Option<u32>,
    /// Stream directly to the encoder instead of saving resumable chunks
    #[arg(long)]
    no_checkpoint: bool,
    /// Keep verified chunks after success, for repeat exports to the same path
    #[arg(long, conflicts_with_all=["no_checkpoint","no_encode"])]
    keep_checkpoints: bool,
}

impl Options {
    pub fn keep(&self) -> bool {
        self.keep_checkpoints
    }
    pub fn interval(&self, frames: u32, fps: f64, path: &str) -> Option<u32> {
        if self.no_checkpoint
            || std::env::var_os("SW_DUMP_NV12").is_some()
            || !path.to_lowercase().ends_with(".mp4")
        {
            return None;
        }
        if self.checkpoint_frames.is_none() && !self.keep_checkpoints && (frames as f64) < 5.0 * fps
        {
            return None;
        }
        Some(
            self.checkpoint_frames
                .unwrap_or_else(|| (fps * 2.).round().max(1.) as u32),
        )
    }
}

// Content digest for invalidation and accidental damage, not authentication.
fn digest(file: &Path) -> Result<String> {
    let mut f = File::open(file)?;
    let mut h = Sha1::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

pub fn key(script: &ScriptOutput, common: &Common, engine: &Engine) -> Result<String> {
    let mut h = Sha1::new();
    h.update(serde_json::to_vec(&script.json)?);
    h.update(digest(&std::env::current_exe()?)?);
    h.update(format!(
        "{:?}/{:?}/{:?}/{:?}/{:?}/{:?}/{:?}",
        engine.gpu.info,
        common.scale,
        common.samples,
        common.fast,
        common.software_rays,
        common.realtime,
        std::env::var_os("SW_NO_DITHER")
    ));
    for path in &script.files {
        h.update(path.as_os_str().as_encoded_bytes());
        if path.try_exists()? {
            h.update(digest(path)?);
        } else {
            h.update(b"absent");
        }
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

fn valid(part: &Path, id: &str) -> bool {
    let Ok(text) = fs::read_to_string(part.with_extension("ok")) else {
        return false;
    };
    text.strip_prefix(id)
        .and_then(|s| s.strip_prefix(' '))
        .is_some_and(|hash| digest(part).is_ok_and(|d| d == hash))
}

fn verify_video(path: &Path, frames: u32, fps: f64) -> Result<()> {
    let probe = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-count_packets",
            "-show_entries",
            "stream=duration,nb_read_packets",
            "-of",
            "json",
        ])
        .arg(path)
        .output()
        .context("checking render with ffprobe")?;
    let info: serde_json::Value = serde_json::from_slice(&probe.stdout)?;
    let st = &info["streams"][0];
    let duration = st["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or_default();
    anyhow::ensure!(
        probe.status.success()
            && st["nb_read_packets"].as_str() == Some(frames.to_string().as_str())
            && (duration * fps - frames as f64).abs() < 0.51,
        "checkpoint assembly failed validation: expected {frames} frames at {fps} fps, got {st}"
    );
    Ok(())
}

pub struct Job<'a> {
    pub start: u32,
    pub end: u32,
    pub step: u32,
    pub quality: Quality,
    pub audio: Option<&'a Path>,
    pub out: &'a str,
    pub keep: bool,
}

impl Job<'_> {
    pub fn draw(&self, s: &mut Session, present: &Present, signature: &str) -> Result<()> {
        let fps = s.program.fps();
        let dir = PathBuf::from(format!("{}.sw-resume", self.out));
        fs::create_dir_all(&dir)?;
        anyhow::ensure!(!dir.is_symlink(), "checkpoint folder cannot be a symlink");
        let lock = File::options()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(dir.join("writer.lock"))?;
        lock.try_lock()
            .context("another process owns this render's checkpoints")?;
        let list = dir.join("chunks.ffconcat");
        let mut manifest = File::create(&list)?;
        writeln!(manifest, "ffconcat version 1.0")?;
        let mut parts = vec![];
        let mut reused = 0;
        let started = Instant::now();
        let mut told = Instant::now();
        let temp = dir.join("partial.mp4");
        for a in (self.start..self.end).step_by(self.step as usize) {
            let b = a.saturating_add(self.step).min(self.end);
            let name = format!("f{a:09}-{b:09}.mp4");
            let part = dir.join(&name);
            let id = format!("{signature}/{:?}/{a}/{b}/{fps}", self.quality);
            if valid(&part, &id) {
                reused += b - a;
            } else {
                let mut sink = VideoSink::new(
                    &s.engine.gpu,
                    &present.target,
                    fps,
                    self.quality,
                    temp.to_str().context("checkpoint path is not UTF-8")?,
                    None,
                )?;
                for f in a..b {
                    s.program.render_frame(&mut s.engine, f)?;
                    present.draw(&s.engine.gpu, s.program.output().view);
                    sink.push_frame(&s.engine.gpu)?;
                    if told.elapsed().as_secs_f64() > 5. {
                        told = Instant::now();
                        let elapsed = started.elapsed().as_secs_f64();
                        let per = elapsed / (f - self.start + 1 - reused) as f64;
                        eprintln!(
                            "frame {}/{} · {:.2} s/frame · about {:.0} s left · {reused} reused",
                            f + 1 - self.start,
                            self.end - self.start,
                            per,
                            per * (self.end - f - 1) as f64
                        );
                    }
                }
                sink.finish(&s.engine.gpu)?;
                fs::rename(&temp, &part)?;
                fs::write(
                    part.with_extension("ok"),
                    format!("{id} {}", digest(&part)?),
                )?;
            }
            // Override MP4's millisecond container rounding, including at fractional fps.
            writeln!(
                manifest,
                "file {name}\nduration {:.12}",
                (b - a) as f64 / fps
            )?;
            parts.push(part);
        }
        drop(manifest);
        let joined = dir.join("joined.mp4");
        let mut cmd = Command::new("ffmpeg");
        cmd.args([
            "-nostdin", "-y", "-v", "error", "-f", "concat", "-safe", "1", "-i",
        ])
        .arg(&list);
        if let Some(audio) = self.audio {
            cmd.arg("-i").arg(audio).args([
                "-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "192k",
            ]);
        }
        let status = cmd
            .args(["-c:v", "copy", "-movflags", "+faststart"])
            .arg(&joined)
            .status()?;
        anyhow::ensure!(
            status.success(),
            "could not assemble checkpoints at {}",
            dir.display()
        );
        verify_video(&joined, self.end - self.start, fps)?;
        fs::rename(&joined, self.out)?;
        eprintln!(
            "{} checkpoints · {reused} frames reused{}",
            parts.len(),
            if self.keep {
                format!(" · {}", dir.display())
            } else {
                String::new()
            }
        );
        if !self.keep {
            for part in parts {
                let _ = fs::remove_file(part.with_extension("ok"));
                let _ = fs::remove_file(part);
            }
            let _ = fs::remove_file(list);
            let _ = fs::remove_file(dir.join("writer.lock"));
            let _ = fs::remove_dir(dir);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalidate_mismatch_and_corruption() {
        let path = std::env::temp_dir().join(format!("chunk-{}.mp4", std::process::id()));
        fs::write(&path, b"complete").unwrap();
        fs::write(
            path.with_extension("ok"),
            format!("one {}", digest(&path).unwrap()),
        )
        .unwrap();
        assert!(valid(&path, "one"));
        assert!(!valid(&path, "two"));
        fs::write(&path, b"corrupt!").unwrap();
        assert!(!valid(&path, "one"));
        fs::remove_file(&path).unwrap();
        fs::remove_file(path.with_extension("ok")).unwrap();
    }
    #[test]
    fn auto_long_mp4_only() {
        let o = Options::default();
        assert_eq!(o.interval(149, 30., "test.mp4"), None);
        assert_eq!(o.interval(150, 30., "test.mp4"), Some(60));
        assert_eq!(o.interval(600, 30., "test.mov"), None);
    }
}
