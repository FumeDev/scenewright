//! Keep asset discovery and package creation separate from film evaluation.
//! Ship the stdlib helpers inside the same binary on every platform.
use anyhow::{bail, Context, Result};
use std::ffi::OsString;
use std::io::Write;
use std::process::{Command, Stdio};

const IMPORT: &str = include_str!("../../../tools/sw_import.py");
const AUTORIG: &str = include_str!("../../../tools/sw_autorig.py");
const ASSETS: &str = include_str!("../../../tools/sw_assets.py");

pub(super) fn run(args: &[OsString]) -> Result<()> {
    let program = format!(
        "IMPORT_CODE={}\n{}\n{}",
        serde_json::to_string(IMPORT)?,
        AUTORIG,
        ASSETS
    );
    let mut command = Command::new(if cfg!(windows) { "python" } else { "python3" });
    command.args(["-I", "-"]);
    if args.is_empty() {
        command.arg("--help");
    }
    let mut child = command
        .args(args)
        .stdin(Stdio::piped())
        .spawn()
        .context("sw assets requires Python 3.9 or newer")?;
    let sent = child.stdin.take().unwrap().write_all(program.as_bytes());
    let status = child.wait()?;
    sent.context("writing embedded asset helpers")?;
    if !status.success() {
        bail!("asset command failed ({status})");
    }
    Ok(())
}
