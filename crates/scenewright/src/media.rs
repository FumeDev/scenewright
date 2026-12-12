//! Media files: probing, frame-accurate video decode, still images, and the audio mix.
//!
//! Decoding is done by `ffmpeg` child processes that stream raw frames or samples over a pipe.

use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::Mutex;

use anyhow::{anyhow, Context, Result};
use serde::Serialize;

use crate::graph::AudioItem;

#[derive(Clone, Debug, Serialize)]
pub struct VideoInfo {
    /// Display size in pixels (after rotation metadata).
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    /// BT.601 (true) or BT.709 (false) color matrix.
    pub bt601: bool,
    pub full_range: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct MediaInfo {
    pub path: String,
    /// Seconds.
    pub duration: f64,
    pub video: Option<VideoInfo>,
    pub has_audio: bool,
}

static PROBES: Mutex<Option<HashMap<PathBuf, MediaInfo>>> = Mutex::new(None);

fn rate(s: &str) -> f64 {
    match s.split_once('/') {
        Some((a, b)) => a.parse::<f64>().unwrap_or(0.0) / b.parse::<f64>().unwrap_or(1.0).max(1e-9),
        None => s.parse().unwrap_or(0.0),
    }
}

/// Read a media file's duration, size, frame rate and whether it has sound. Cached per process.
pub fn probe(path: &Path) -> Result<MediaInfo> {
    if let Some(hit) = PROBES.lock().unwrap().get_or_insert_with(HashMap::new).get(path) {
        return Ok(hit.clone());
    }
    anyhow::ensure!(path.exists(), "media file not found: {}", path.display());
    let out = Command::new("ffprobe")
        .args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams"])
        .arg(path)
        .output()
        .context("failed to run ffprobe (is ffmpeg installed and on PATH?)")?;
    anyhow::ensure!(out.status.success(), "ffprobe cannot read {}: {}", path.display(), String::from_utf8_lossy(&out.stderr).trim());
    let v: serde_json::Value = serde_json::from_slice(&out.stdout)?;
    let streams = v["streams"].as_array().cloned().unwrap_or_default();
    let mut duration = v["format"]["duration"].as_str().and_then(|d| d.parse::<f64>().ok()).unwrap_or(0.0);
    let mut video = None;
    let mut has_audio = false;
    for s in &streams {
        match s["codec_type"].as_str() {
            Some("video") if video.is_none() && s["disposition"]["attached_pic"].as_i64() != Some(1) => {
                let (mut w, mut h) = (s["width"].as_u64().unwrap_or(0) as u32, s["height"].as_u64().unwrap_or(0) as u32);
                let rotation = s["side_data_list"]
                    .as_array()
                    .and_then(|l| l.iter().find_map(|d| d["rotation"].as_f64()))
                    .or_else(|| s["tags"]["rotate"].as_str().and_then(|r| r.parse().ok()))
                    .unwrap_or(0.0);
                if (rotation.abs() as i64) % 180 == 90 {
                    std::mem::swap(&mut w, &mut h);
                }
                let fps = [s["avg_frame_rate"].as_str(), s["r_frame_rate"].as_str()]
                    .into_iter()
                    .flatten()
                    .map(rate)
                    .find(|f| *f > 0.0 && f.is_finite())
                    .unwrap_or(30.0);
                let space = s["color_space"].as_str().unwrap_or("");
                let bt601 = match space {
                    "bt709" => false,
                    "smpte170m" | "bt470bg" => true,
                    _ => h < 720,
                };
                if let Some(d) = s["duration"].as_str().and_then(|d| d.parse::<f64>().ok()) {
                    if duration <= 0.0 {
                        duration = d;
                    }
                }
                video = Some(VideoInfo { width: w, height: h, fps, bt601, full_range: s["color_range"].as_str() == Some("pc") });
            }
            Some("audio") => has_audio = true,
            _ => {}
        }
    }
    let info = MediaInfo { path: path.to_string_lossy().into_owned(), duration, video, has_audio };
    PROBES.lock().unwrap().get_or_insert_with(HashMap::new).insert(path.to_path_buf(), info.clone());
    Ok(info)
}

/// Streams decoded frames of one video file as planar YUV 4:2:0.
///
/// Frames are addressed by source time. Playing forward reads straight from the pipe; jumping
/// backward or far ahead restarts ffmpeg at the new position.
pub struct ClipDecoder {
    path: PathBuf,
    pub info: VideoInfo,
    /// Decoded frame size (even numbers, as 4:2:0 needs).
    pub width: u32,
    pub height: u32,
    child: Option<Child>,
    stdout: Option<ChildStdout>,
    /// Index of the frame the pipe will deliver next.
    next: i64,
    /// Index of the frame currently in `frame` (-1 = none).
    current: i64,
    frame: Vec<u8>,
    ended: bool,
    /// How many times ffmpeg was (re)started: a measure of seek cost.
    pub restarts: u32,
}

impl ClipDecoder {
    pub fn new(path: &Path) -> Result<Self> {
        let info = probe(path)?;
        let video = info.video.ok_or_else(|| anyhow!("{} has no video stream", path.display()))?;
        let (width, height) = (video.width.div_ceil(2) * 2, video.height.div_ceil(2) * 2);
        let mut frame = vec![16u8; (width * height) as usize];
        frame.resize((width * height * 3 / 2) as usize, 128);
        Ok(Self { path: path.to_path_buf(), info: video, width, height, child: None, stdout: None, next: 0, current: -1, frame, ended: false, restarts: 0 })
    }

    fn restart(&mut self, index: i64) -> Result<()> {
        self.stop();
        let fps = self.info.fps;
        // Half a frame early, so the first frame out is exactly `index`.
        let start = ((index as f64 - 0.5) / fps).max(0.0);
        let mut filter = format!("fps={fps}");
        if self.width != self.info.width || self.height != self.info.height {
            filter.push_str(&format!(",scale={}:{}", self.width, self.height));
        }
        let mut child = Command::new("ffmpeg")
            .args(["-v", "error", "-ss", &format!("{start:.6}"), "-i"])
            .arg(&self.path)
            .args(["-an", "-sn", "-vf", &filter, "-pix_fmt", "yuv420p", "-f", "rawvideo", "-"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .context("failed to start ffmpeg for video decode")?;
        self.stdout = child.stdout.take();
        self.child = Some(child);
        self.next = index.max(0);
        self.ended = false;
        self.restarts += 1;
        Ok(())
    }

    fn stop(&mut self) {
        self.stdout = None;
        if let Some(mut c) = self.child.take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }

    /// The frame showing at `seconds` of source time. Returns the YUV bytes and whether they
    /// differ from the previous call. Past the end, the last frame holds.
    pub fn frame_at(&mut self, seconds: f64) -> Result<(&[u8], bool)> {
        let index = (seconds.max(0.0) * self.info.fps + 1e-4).floor() as i64;
        if index == self.current {
            return Ok((&self.frame, false));
        }
        if self.stdout.is_none() || index < self.next || index > self.next + 120 {
            if self.ended && index >= self.current && self.stdout.is_some() {
                return Ok((&self.frame, false));
            }
            self.restart(index)?;
        }
        let mut changed = false;
        while self.next <= index && !self.ended {
            match self.stdout.as_mut().unwrap().read_exact(&mut self.frame) {
                Ok(()) => {
                    self.current = self.next;
                    self.next += 1;
                    changed = true;
                }
                Err(_) => self.ended = true, // end of file: hold the last frame
            }
        }
        Ok((&self.frame, changed))
    }
}

impl Drop for ClipDecoder {
    fn drop(&mut self) {
        self.stop();
    }
}

/// GPU-ready texture. Keep floating-point radiance in linear half floats instead
/// of converting values greater than one to display white in an RGBA8 image.
pub(crate) struct PictureTexture {
    pub width: u32,
    pub height: u32,
    pub bytes: Vec<u8>,
    pub hdr: bool,
}

pub(crate) fn load_picture_texture(path: &Path, data: bool) -> Result<PictureTexture> {
    let image = image::load_from_memory(&crate::files::read(path)?)
        .with_context(|| format!("cannot read image {}", path.display()))?;
    if data || matches!(image.color(), image::ColorType::Rgb32F | image::ColorType::Rgba32F) {
        let (width, height) = (image.width(), image.height());
        let mut bytes = Vec::with_capacity(width as usize * height as usize * 8);
        for pixel in image.into_rgba32f().pixels() {
            // Data maps have independent channels. Keep them linear before
            // filtering and retain 16-bit sources at half-float precision.
            let a = if data { 1.0 } else { pixel[3] };
            for value in [pixel[0] * a, pixel[1] * a, pixel[2] * a, pixel[3]] {
                let f = half::f16::from_f32(value.clamp(0.0, 65504.0));
                bytes.extend_from_slice(&f.to_le_bytes());
            }
        }
        Ok(PictureTexture { width, height, bytes, hdr: true })
    } else {
        let (width, height, bytes) = premultiply_srgb(image.into_rgba8());
        Ok(PictureTexture { width, height, bytes, hdr: false })
    }
}

/// Decode a still image to premultiplied, sRGB-encoded RGBA8.
pub fn load_picture(path: &Path) -> Result<(u32, u32, Vec<u8>)> {
    let img = image::load_from_memory(&crate::files::read(path)?).with_context(|| format!("cannot read image {}", path.display()))?.to_rgba8();
    Ok(premultiply_srgb(img))
}

fn premultiply_srgb(img: image::RgbaImage) -> (u32, u32, Vec<u8>) {
    let (w, h) = img.dimensions();
    let mut data = img.into_raw();
    let decode: Vec<f32> = (0..256).map(|i| {
        let v = i as f32 / 255.0;
        if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
    }).collect();
    let encode = |v: f32| -> u8 {
        let e = if v <= 0.0031308 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 };
        (e.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
    };
    for px in data.chunks_exact_mut(4) {
        let a = px[3] as f32 / 255.0;
        if a < 1.0 {
            for c in &mut px[..3] {
                *c = encode(decode[*c as usize] * a);
            }
        }
    }
    (w, h, data)
}

pub fn picture_size(path: &Path) -> Result<(u32, u32)> {
    let bytes = crate::files::read(path)?;
    image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .ok()
        .and_then(|r| r.into_dimensions().ok())
        .with_context(|| format!("cannot read image {}", path.display()))
}

// ------------------------------------------------------------------ audio

pub const SAMPLE_RATE: u32 = 48_000;

/// Decode (part of) a file's audio to interleaved stereo f32 at 48 kHz.
/// What a recorded voice is doing, `rate` times a second: how loud (0–1, the loudest 2% of the
/// recording is 1) and how bright (high-frequency share: low for vowels, high for s, f, sh, t).
#[derive(Debug, Clone, Serialize)]
pub struct VoiceFeatures {
    pub rate: f64,
    pub loud: Vec<f32>,
    pub bright: Vec<f32>,
}

pub fn voice_features(path: &Path, rate: f64) -> Result<VoiceFeatures> {
    let samples = decode_audio(path, 0.0, None, 1.0)?;
    let mono: Vec<f32> = samples.iter().map(|s| (s[0] + s[1]) * 0.5).collect();
    let hop = (SAMPLE_RATE as f64 / rate).round().max(1.0) as usize;
    let win = hop * 2;
    let frames = mono.len().div_ceil(hop);
    let (mut loud, mut bright) = (Vec::with_capacity(frames), Vec::with_capacity(frames));
    for f in 0..frames {
        let a = (f * hop).saturating_sub(hop / 2);
        let b = (a + win).min(mono.len());
        let (mut e, mut d) = (0.0f64, 0.0f64);
        for i in a..b {
            let x = mono[i] as f64;
            e += x * x;
            if i > a {
                let dx = x - mono[i - 1] as f64;
                d += dx * dx;
            }
        }
        let n = (b - a).max(1) as f64;
        loud.push((e / n).sqrt() as f32);
        // Energy of the change between samples over energy: about 4·sin²(πf/rate) for a tone at f.
        bright.push(if e > 1e-12 { (d / e) as f32 } else { 0.0 });
    }
    let mut sorted = loud.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let top = sorted.get((sorted.len() as f64 * 0.98) as usize).copied().unwrap_or(1.0).max(1e-6);
    for v in &mut loud {
        *v = (*v / top).min(1.0);
    }
    Ok(VoiceFeatures { rate, loud, bright })
}

fn decode_audio(path: &Path, from: f64, source_seconds: Option<f64>, speed: f64) -> Result<Vec<[f32; 2]>> {
    let mut cmd = Command::new("ffmpeg");
    cmd.args(["-v", "error"]);
    if from > 0.0 {
        cmd.args(["-ss", &format!("{from:.6}")]);
    }
    if let Some(d) = source_seconds {
        cmd.args(["-t", &format!("{:.6}", d.max(0.0))]);
    }
    cmd.arg("-i").arg(path).arg("-vn");
    if (speed - 1.0).abs() > 1e-6 {
        cmd.args(["-af", &format!("atempo={:.6}", speed.clamp(0.5, 100.0))]);
    }
    cmd.args(["-ac", "2", "-ar", &SAMPLE_RATE.to_string(), "-f", "f32le", "-"]);
    let out = cmd.output().context("failed to run ffmpeg for audio decode")?;
    anyhow::ensure!(out.status.success(), "ffmpeg cannot decode audio from {}: {}", path.display(), String::from_utf8_lossy(&out.stderr).trim());
    Ok(out
        .stdout
        .chunks_exact(8)
        .map(|c| [f32::from_le_bytes([c[0], c[1], c[2], c[3]]), f32::from_le_bytes([c[4], c[5], c[6], c[7]])])
        .collect())
}

#[derive(Debug, Clone, Serialize)]
pub struct TrackReport {
    pub label: String,
    pub start: f64,
    pub end: f64,
    pub peak_db: f32,
}

pub struct Mix {
    pub samples: Vec<[f32; 2]>,
    pub tracks: Vec<TrackReport>,
}

fn db(v: f32) -> f32 {
    if v <= 1e-9 { -120.0 } else { 20.0 * v.log10() }
}

/// Mix every audio item onto a timeline of `duration` seconds.
pub fn mix(items: &[AudioItem], duration: f64) -> Result<Mix> {
    let total = (duration * SAMPLE_RATE as f64).round() as usize;
    let mut samples = vec![[0f32; 2]; total];
    let mut tracks = Vec::new();
    for item in items {
        let path = Path::new(&item.src);
        let info = probe(path)?;
        anyhow::ensure!(info.has_audio, "{} has no audio track", item.src);
        let natural = if item.repeat { duration - item.start } else { (info.duration - item.from) / item.speed };
        let timeline_len = item.duration.unwrap_or(natural).max(0.0).min((duration - item.start).max(0.0));
        if timeline_len <= 0.0 {
            continue;
        }
        let source_len = if item.repeat { None } else { Some(timeline_len * item.speed) };
        let src = decode_audio(path, item.from, source_len, item.speed)?;
        if src.is_empty() {
            continue;
        }
        let first = (item.start * SAMPLE_RATE as f64).round() as i64;
        let n = (timeline_len * SAMPLE_RATE as f64).round() as usize;
        let mut peak = 0f32;
        for k in 0..n {
            let i = first + k as i64;
            if i < 0 || i as usize >= total {
                continue;
            }
            let s = if item.repeat { src[k % src.len()] } else if k < src.len() { src[k] } else { break };
            let local = k as f64 / SAMPLE_RATE as f64;
            let mut gain = item.volume.scalar(i as f64 / SAMPLE_RATE as f64);
            if item.fade_in > 0.0 {
                gain *= (local / item.fade_in).clamp(0.0, 1.0);
            }
            if item.fade_out > 0.0 {
                gain *= ((timeline_len - local) / item.fade_out).clamp(0.0, 1.0);
            }
            let g = gain as f32;
            let out = &mut samples[i as usize];
            out[0] += s[0] * g;
            out[1] += s[1] * g;
            peak = peak.max((s[0] * g).abs()).max((s[1] * g).abs());
        }
        let label = item.label.clone().unwrap_or_else(|| path.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default());
        tracks.push(TrackReport { label, start: item.start, end: item.start + timeline_len, peak_db: db(peak) });
    }
    Ok(Mix { samples, tracks })
}

#[derive(Debug, Serialize)]
pub struct AudioStats {
    pub duration: f64,
    /// Loudest sample, dBFS (0 = full scale; above 0 clips).
    pub peak_db: f32,
    /// Average level, dBFS.
    pub rms_db: f32,
    /// Fraction of samples that clip.
    pub clipped: f32,
    /// [start, end] ranges quieter than -50 dB for at least half a second.
    pub silences: Vec<[f64; 2]>,
    /// RMS level per second of timeline, dBFS.
    pub per_second_db: Vec<f32>,
}

pub fn audio_stats(mix: &Mix) -> AudioStats {
    let n = mix.samples.len().max(1);
    let (mut peak, mut sq, mut clipped) = (0f32, 0f64, 0usize);
    for s in &mix.samples {
        let m = s[0].abs().max(s[1].abs());
        peak = peak.max(m);
        sq += ((s[0] * s[0] + s[1] * s[1]) * 0.5) as f64;
        clipped += (m > 1.0) as usize;
    }
    let window = SAMPLE_RATE as usize / 10;
    let mut quiet: Vec<bool> = Vec::new();
    for chunk in mix.samples.chunks(window) {
        let e: f64 = chunk.iter().map(|s| ((s[0] * s[0] + s[1] * s[1]) * 0.5) as f64).sum::<f64>() / chunk.len() as f64;
        quiet.push(db(e.sqrt() as f32) < -50.0);
    }
    let mut silences = Vec::new();
    let mut run: Option<usize> = None;
    for (i, q) in quiet.iter().copied().chain(std::iter::once(false)).enumerate() {
        match (q, run) {
            (true, None) => run = Some(i),
            (false, Some(start)) => {
                if i - start >= 5 {
                    silences.push([start as f64 / 10.0, i as f64 / 10.0]);
                }
                run = None;
            }
            _ => {}
        }
    }
    let per_second_db = mix
        .samples
        .chunks(SAMPLE_RATE as usize)
        .map(|c| db((c.iter().map(|s| ((s[0] * s[0] + s[1] * s[1]) * 0.5) as f64).sum::<f64>() / c.len() as f64).sqrt() as f32))
        .collect();
    AudioStats {
        duration: mix.samples.len() as f64 / SAMPLE_RATE as f64,
        peak_db: db(peak),
        rms_db: db((sq / n as f64).sqrt() as f32),
        clipped: clipped as f32 / n as f32,
        silences,
        per_second_db,
    }
}

/// Write (a slice of) the mix as a 16-bit stereo WAV.
pub fn write_wav(path: &Path, samples: &[[f32; 2]]) -> Result<()> {
    use std::io::Write;
    let data_len = (samples.len() * 4) as u32;
    let mut f = std::io::BufWriter::new(std::fs::File::create(path)?);
    f.write_all(b"RIFF")?;
    f.write_all(&(36 + data_len).to_le_bytes())?;
    f.write_all(b"WAVEfmt ")?;
    f.write_all(&16u32.to_le_bytes())?;
    f.write_all(&1u16.to_le_bytes())?; // PCM
    f.write_all(&2u16.to_le_bytes())?; // stereo
    f.write_all(&SAMPLE_RATE.to_le_bytes())?;
    f.write_all(&(SAMPLE_RATE * 4).to_le_bytes())?;
    f.write_all(&4u16.to_le_bytes())?;
    f.write_all(&16u16.to_le_bytes())?;
    f.write_all(b"data")?;
    f.write_all(&data_len.to_le_bytes())?;
    for s in samples {
        for c in s {
            f.write_all(&((c.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes())?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod texture_tests {
    #[test]
    fn data_map_is_linear_with_independent_alpha() {
        let file = std::env::temp_dir().join(format!("sw-data-{}.png", std::process::id()));
        image::ImageBuffer::<image::Rgba<u16>, Vec<u16>>::from_pixel(1, 1, image::Rgba([32768, 5, 65535, 0])).save(&file).unwrap();
        let texture = super::load_picture_texture(&file, true).unwrap();
        std::fs::remove_file(file).unwrap();
        assert!(texture.hdr);
        let channel = |i| half::f16::from_le_bytes([texture.bytes[i], texture.bytes[i + 1]]).to_f32();
        assert_eq!([channel(0), channel(4), channel(6)], [0.5, 1., 0.]);
        assert!((channel(2) - 5. / 65535.).abs() < 1e-6);
    }

    #[test]
    fn radiance_hdr_retains_light_above_display_white() {
        let file = std::env::temp_dir().join(format!("sw-radiance-{}.hdr", std::process::id()));
        let mut bytes = Vec::new();
        image::codecs::hdr::HdrEncoder::new(&mut bytes).encode(&[image::Rgb([8.0, 3.5, 0.25]); 8], 8, 1).unwrap();
        std::fs::write(&file, bytes).unwrap();
        let texture = super::load_picture_texture(&file, false).unwrap();
        assert_eq!(super::picture_size(&file).unwrap(), (8, 1));
        std::fs::remove_file(file).unwrap();
        assert!(texture.hdr);
        assert_eq!(texture.bytes.len(), 8 * 8);
        let channel = |i| half::f16::from_le_bytes([texture.bytes[i], texture.bytes[i + 1]]).to_f32();
        assert_eq!([channel(0), channel(2), channel(4), channel(6)], [8.0, 3.5, 0.25, 1.0]);
    }
}
