# /// script
# requires-python = ">=3.11"
# dependencies = ["python-dotenv>=1.2,<2"]
# ///
"""Local macOS benchmark worker. Make a frozen copy before starting blind agents.
Each process tree is OS-isolated including tools. The authentication proxy and
private result directory stay outside. Do not publish the raw logs.
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess as sp
import sys
import tarfile
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from dotenv import dotenv_values
from preference_media import ACTIVE_BATCHES
from run import MODEL, NEW_EXAMPLES, brief, prompts, usage

repo = Path(__file__).resolve().parents[2]


def make(base, work, port):
    home = work.parent / "home"
    tmp = work.parent / "tmp"
    for folder in (work, home, tmp, home / ".codex", home / ".agents" / "skills"):
        folder.mkdir(exist_ok=True, parents=True)
    env = dict(
        HOME=str(home),
        CODEX_HOME=str(home / ".codex"),
        TMPDIR=str(tmp) + "/",
        XDG_CACHE_HOME=str(home / ".cache"),
        SW_LIB=str(base / "lib"),
        DISABLE_TELEMETRY="true",
        LANG="en_US.UTF-8",
        USER="filmmaker",
        SHELL="/bin/bash",
        PATH=str(base / "bin") + ":/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin",
    )
    if (base / "library").is_dir():
        env.update(
            SW_ASSET_LIBRARY=str(base / "library"),
            SW_ASSET_OFFLINE="1",
            SW_ASSET_CACHE=str(home / ".cache/assets"),
        )
    # bash -l on macOS otherwise prepends system paths, including a non-bundled tsc.
    (home / ".bash_profile").write_text("export PATH=" + env["PATH"] + "\n")
    checker = work / "node_modules/.bin/tsc"
    checker.parent.mkdir(parents=True, exist_ok=True)
    if not checker.is_symlink():
        checker.symlink_to(base / "typescript/lib/tsc")
    # Run the entire worker, including its shell, in a dedicated deny-by-default seatbelt.
    # Read-only system & tool paths, per-session writes and the one responses proxy.
    profile = f'''(version 1)
(deny default)
(import "dyld-support.sb")
(allow mach-bootstrap mach-register syscall*)
(allow process-fork process-exec file-map-executable sysctl-read mach-lookup iokit-open ipc-posix-shm ipc-posix-sem)
(allow signal (target self))
(allow file-read-metadata)
(allow file-read* (subpath "/System") (subpath "/private/preboot/Cryptexes") (subpath "/private/var/db/dyld") (subpath "/Library/Apple/System")  (subpath "/Library/Apple") (subpath "/Library/Fonts")
 (subpath "/usr/lib") (subpath "/usr/libexec") (subpath "/usr/bin") (subpath "/usr/share") (subpath "/usr/sbin")
 (subpath "/bin") (subpath "/sbin") (subpath "/dev") (subpath "/private/etc") (subpath "/private/var/db/timezone")
 (subpath "/opt/homebrew/Cellar") (subpath "/opt/homebrew/opt") (subpath "/opt/homebrew/bin") (subpath "/opt/homebrew/lib")
 (subpath "/Applications/Xcode.app/Contents/Developer") (subpath "/Library/Developer/CommandLineTools")
 (subpath "{base}") (subpath "{work.parent}"))
(allow file-write* (subpath "{work.parent}") (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (subpath "/dev/fd"))
(allow network-outbound (remote tcp "localhost:{port}"))
'''
    return ["/usr/bin/sandbox-exec", "-p", profile], env


def setup(base, exe):
    (base / "bin").mkdir(exist_ok=True, parents=True)
    for tool in ["node", "rg", "codex"]:
        clone(Path(shutil.which(tool)).resolve(), base / "bin" / tool)
    for f in Path(shutil.which("codex")).resolve().parent.glob("codex-*"):
        clone(f, base / "bin" / f.name)
    clone(exe, base / "bin" / "sw")
    shutil.copytree(
        repo / "node_modules/@typescript/typescript-darwin-arm64", base / "typescript"
    )
    (base / "bin" / "tsc").symlink_to("../typescript/lib/tsc")
    # Freeze only the actual embedded library. A concurrently developed module
    # should never become a phantom API in a blind worker's type checker.
    shutil.copytree(
        repo / "lib", base / "lib", ignore=shutil.ignore_patterns("scenewright")
    )
    embedded = (base / "bin/sw").read_bytes()
    modules = set(
        re.findall(
            r'include_str!\("\.\./\.\./\.\./lib/(scenewright/[^"]+\.ts)"\)',
            (repo / "crates/scenewright/src/script.rs").read_text(),
        )
    )
    if "scenewright/index.ts" not in modules:
        raise RuntimeError("Cannot identify the embedded library")
    (base / "lib/scenewright").mkdir()
    for module in sorted(modules):
        target = base / "lib" / module
        shutil.copy2(repo / "lib" / module, target)
        if target.read_bytes() not in embedded:
            raise RuntimeError(
                f"Stale binary for {module}. Rebuild sw before freezing."
            )
    for f in ["GUIDE.md", "SW_AGENT_GUIDE.md", "LANGUAGE.md", "LICENSE"]:
        shutil.copy2(repo / f, base / f)
    shutil.copytree(repo / "npm" / "skills", base / "skills")
    for f in [
        "examples/first.ts",
        "examples/agent-kit.ts",
        "examples/scenes/chain.ops.ts",
        "examples/scenes/dominoes.ops.json",
        "examples/scenes/surfaces.ops.ts",
        "examples/scenes/motion.ops.ts",
        *NEW_EXAMPLES,
    ]:
        (base / f).parent.mkdir(exist_ok=True, parents=True)
        shutil.copy2(repo / f, base / f)


def clone(a, b):
    sp.run(["/bin/cp", "-c", str(a), str(b)], check=True)


def record(p, value):
    p.write_text(json.dumps(value, indent=2) + "\n")


def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def includes_skill(obj, skill):
    if isinstance(obj, str):
        return skill in obj
    if isinstance(obj, dict):
        return any(includes_skill(v, skill) for v in obj.values())
    if isinstance(obj, list):
        return any(includes_skill(v, skill) for v in obj)
    return False


def with_assets(prompt):
    """Change only asset sourcing rules for a separately reported experiment."""
    old = "All character geometry, clothing, motion and environmental assets must be created procedurally. No downloaded character models, garments or motion-capture data."
    old_runner = "Create all visual assets procedurally within the engine. Do not use external image generators, video generators, downloaded 3D models, stock footage, or pre-rendered visual assets."
    if prompt.count(old) != 1 or prompt.count(old_runner) != 1:
        raise ValueError(
            "Review this brief's asset rules before running this experiment"
        )
    return prompt.replace(
        old,
        "Public 3D models, textures, garments, environment maps and animation data are allowed.",
    ).replace(
        old_runner,
        "Licensed public 3D assets are available locally via sw assets search. Include any used packages and their credits in source/. Do not use external image or video generators, stock footage or pre-rendered video.",
    )


def worker(base, index, out, tmp_root):
    start = time.monotonic()
    sandbox = Path(tmp_root)
    work = sandbox / "work"
    result = out / f"{index:02}-scenewright"
    result.mkdir()
    original = next(
        d
        for d in (
            out.parent.parent / n / f"{index:02}-scenewright" for n in ACTIVE_BATCHES
        )
        if (d / "prompt.txt").is_file()
    )
    seconds = json.loads((original / "result.json").read_text())["seconds"]
    print("starting", result.name, flush=True)
    row = dict(
        prompt=index,
        tool="scenewright",
        seconds=seconds,
        model=MODEL,
        reasoning="medium",
        status="started",
        sandbox=str(sandbox),
        skill="SceneWright official skill",
        revision="sha256:" + digest(base / "bin/sw"),
    )
    record(result / "result.json", row)
    proxy_file = result / "proxy.json"
    key = (
        os.getenv("OPENAI_API_KEY")
        or dotenv_values(
            repo.parent / "latted/fun-little-book-thing/.env", interpolate=False
        )["OPENAI_API_KEY"]
    )
    proxy = sp.Popen(
        ["codex", "responses-api-proxy", "--server-info", proxy_file],
        stdin=sp.PIPE,
        stdout=sp.DEVNULL,
        stderr=sp.DEVNULL,
    )
    try:
        proxy.stdin.write((key + "\n").encode())
        proxy.stdin.close()
        del key
        while not proxy_file.is_file():
            if proxy.poll() is not None:
                raise RuntimeError("proxy unavailable")
            time.sleep(0.05)
        port = json.loads(proxy_file.read_text())["port"]
        command, env = make(base, work, port)
        home = Path(env["HOME"])
        shutil.copytree(
            base / "skills" / "scenewright", home / ".agents/skills/scenewright"
        )
        (home / ".codex/config.toml").write_text(f"""model_provider = "bench"
model_reasoning_effort = "medium"
web_search = "disabled"
[model_providers.bench]
name = "OpenAI"
base_url = "http://127.0.0.1:{port}/v1"
wire_api = "responses"
""")
        # Refuse to launch an artist unless OS isolation succeeds.
        test = sp.run(
            command + ["/bin/cat", str(repo / "Cargo.toml")],
            env=env,
            cwd=work,
            stdout=sp.DEVNULL,
            stderr=sp.PIPE,
        )
        assert test.returncode == 1 and b"Operation not permitted" in test.stderr, (
            test.stderr
        )
        test = sp.run(
            command + ["/usr/bin/touch", str(base / "bad")],
            env=env,
            cwd=work,
            stdout=sp.DEVNULL,
            stderr=sp.PIPE,
        )
        assert test.returncode == 1 and b"Operation not permitted" in test.stderr, (
            test.stderr
        )
        # Verify end-to-end shell lookup before consuming any agent tokens.
        precheck = sp.run(
            command
            + [
                "/bin/bash",
                "-lc",
                f"sw check {base}/examples/agent-kit.ts --strict --json",
            ],
            env=env,
            cwd=work,
            capture_output=True,
            text=True,
        )
        (result / "setup.log").write_text(precheck.stdout + precheck.stderr)
        assert (
            precheck.returncode == 0 and json.loads(precheck.stdout)["types"] == "ok"
        ), precheck.stderr[:180]
        for example in ["hold", "strand", "fold", "carve", "probe", "weave"]:
            ready = sp.run(
                command
                + [
                    "/bin/bash",
                    "-lc",
                    f"sw verify {base}/examples/{example}.ts --json",
                ],
                env=env,
                cwd=work,
                capture_output=True,
                text=True,
            )
            (result / (example + ".preflight.json")).write_text(ready.stdout)
            assert ready.returncode == 0 and json.loads(ready.stdout)["passed"], (
                ready.stderr[:180]
            )
        prompt = brief(prompts()[index], "scenewright")
        assert prompt == (original / "prompt.txt").read_text()
        if "SW_ASSET_LIBRARY" in env:
            row["track"] = "public-assets"
            prompt = with_assets(prompt)
            inventory = sp.run(
                command + ["/bin/bash", "-lc", "sw assets search --json"],
                cwd=work,
                env=env,
                capture_output=True,
                text=True,
                check=True,
            )
            packages = json.loads(inventory.stdout)
            if not packages:
                raise RuntimeError("Empty asset library in isolated worker")
            record(result / "library.json", packages)
        prompt = (
            prompt.replace("/home/filmmaker", str(home))
            .replace("/opt/sw", str(base))
            .replace("/work/", str(work) + "/")
        )
        (result / "prompt.txt").write_text(prompt)
        (result / "skills.sha256").write_text(
            "".join(
                f"{digest(f)}  {f.relative_to(base)}\n"
                for f in sorted((base / "skills").rglob("*"))
                if f.is_file()
            )
        )
        row["setup_seconds"] = round(time.monotonic() - start, 3)
        record(result / "result.json", row)
        # sandbox-exec confines the entire process tree. macOS cannot nest Seatbelt.
        cmd = command + [
            "codex",
            "exec",
            "--json",
            "--skip-git-repo-check",
            "--output-last-message",
            str(home / "final.md"),
            "-s",
            "danger-full-access",
            "-m",
            MODEL,
            "-",
        ]
        with (
            open(result / "agent.log", "wb") as log,
            open(result / "events.jsonl", "wb") as events,
        ):
            t0 = time.monotonic()
            p = sp.run(
                cmd, cwd=work, env=env, input=prompt.encode(), stdout=events, stderr=log
            )
            clock = dict(
                wall_seconds=round(time.monotonic() - t0, 3), codex_exit=p.returncode
            )
            record(result / "clock.json", clock)
            row.update(clock)
        row.update(usage((result / "events.jsonl").read_text()))
        if p.returncode:
            raise RuntimeError(f"agent exit {p.returncode}")
        if index:
            video = work / "video.mp4"
            assert video.is_file() and not video.is_symlink()
            os.link(video, result / "video.mp4")
            meta = json.loads(
                sp.check_output(
                    ["ffprobe", "-v", "error", "-show_streams", "-of", "json", video]
                )
            )
            record(result / "probe.json", meta)
            v = next(v for v in meta["streams"] if v["codec_type"] == "video")
            assert (
                v["width"],
                v["height"],
                v["avg_frame_rate"],
                int(v["nb_frames"]),
            ) == (1080, 1920, "30/1", row["seconds"] * 30), v
            sp.run(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-xerror",
                    "-i",
                    video,
                    "-an",
                    "-f",
                    "null",
                    "-",
                ],
                check=True,
            )
            assert (work / "source").is_dir()
        row["status"] = "ok"
    except BaseException as e:
        row["status"] = "failed"
        row["error"] = type(e).__name__ + ": " + str(e)[:160]
        raise
    finally:
        proxy.terminate()
        proxy.wait()
        with tarfile.open(result / "session.tar.gz", "w:gz") as a:
            for f in (sandbox / "home/.codex").rglob("*"):
                if (
                    f.is_file()
                    and not f.is_symlink()
                    and f.resolve().is_relative_to(sandbox)
                    and (f.suffix in [".log", ".jsonl"] or f.name.startswith("logs_"))
                ):
                    a.add(f, "./" + str(f.relative_to(sandbox / "home/.codex")))
        if (sandbox / "home/final.md").is_file() and (
            sandbox / "home/final.md"
        ).resolve().is_relative_to(sandbox):
            shutil.copy2(sandbox / "home/final.md", result / "final.md")
        if (work / "source").is_dir() and (work / "source").resolve().is_relative_to(
            work
        ):
            with tarfile.open(result / "source.tar.gz", "w:gz") as a:
                a.add(work / "source", "source")
        row["total_seconds"] = round(time.monotonic() - start, 3)
        if (result / "session.tar.gz").is_file():
            with tarfile.open(result / "session.tar.gz") as tf:
                skill = (base / "skills/scenewright/SKILL.md").read_text().strip()
                session = [m for m in tf if m.name.endswith(".jsonl") and m.isfile()]
                row["skill_seen"] = any(
                    includes_skill(json.loads(line), skill)
                    for m in session
                    for line in tf.extractfile(m)
                    if b"SceneWright" in line
                )
                row["skill_sha256"] = digest(base / "skills/scenewright/SKILL.md")
        record(result / "result.json", row)
        print(
            "done",
            result.name,
            row.get("wall_seconds"),
            row.get("estimated_usd"),
            row["status"],
            flush=True,
        )


def launch(base, index, out):
    if shutil.disk_usage(out).free < 2_500_000_000:
        raise RuntimeError("Insufficient working space for this agent")
    with tempfile.TemporaryDirectory(prefix="sw-artist-", dir="/private/tmp") as tmp:
        return worker(base, index, out, tmp)


def freeze(out, library=None):
    out.mkdir(exist_ok=False, parents=True)
    base = Path(tempfile.mkdtemp(prefix="sw-frozen-", dir="/private/tmp"))
    setup(base, repo / "target/release/sw")
    if library:
        if not library.is_dir() or any(p.is_symlink() for p in library.rglob("*")):
            raise ValueError("Expected an asset library without symlinks")
        for package in library.iterdir():
            if not package.is_dir() or read_license(package) != "CC0-1.0":
                raise ValueError("The public comparison uses CC0 packages only")
        sp.run([base / "bin/sw", "assets", "verify", library, "--licenses"], check=True)
        shutil.copytree(library, base / "library")
    record(out / "frozen.json", str(base))
    record(
        out / "manifest.json",
        {str(f.relative_to(base)): digest(f) for f in base.rglob("*") if f.is_file()},
    )
    for f in NEW_EXAMPLES:
        if f.endswith(".ts"):
            data = sp.check_output([base / "bin/sw", "examples", "show", Path(f).name])
            if data != (base / f).read_bytes():
                raise RuntimeError(f"Stale embedded example {f}")
    print("Frozen", out.name, digest(base / "bin/sw"), flush=True)


def read_license(package):
    return json.loads((package / "receipt.json").read_text())["license"]


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("name")
    parser.add_argument("ids", nargs="*", type=int)
    parser.add_argument("--freeze", action="store_true")
    parser.add_argument(
        "--public-assets",
        type=Path,
        metavar="DIR",
        help="Separate CC0 library track for the garment brief",
    )
    parser.add_argument("--jobs", type=int, default=2)
    args = parser.parse_args()
    if (
        not __debug__
        or sys.platform != "darwin"
        or not args.name.replace("-", "").isalnum()
    ):
        parser.error("Requires macOS and a simple run name")
    out = repo / "out/video-bench/climb" / args.name
    if args.public_assets and (not args.freeze or set(args.ids) - {20}):
        parser.error("Use --public-assets with --freeze and the garment brief")
    if args.freeze:
        freeze(out, args.public_assets)
    if not args.ids:
        return
    if not (
        1 <= args.jobs <= 4
        and set(args.ids) <= set(prompts())
        and len(set(args.ids)) == len(args.ids)
    ):
        parser.error("Use 1 to 4 workers and unique active prompts")
    if any((out / f"{i:02}-scenewright").exists() for i in args.ids):
        raise ValueError("Run already exists. Use a fresh round.")
    base = Path(json.loads((out / "frozen.json").read_text()))
    manifest = json.loads((out / "manifest.json").read_text())
    if (
        not base.is_absolute()
        or base.parent != Path("/private/tmp")
        or not base.name.startswith("sw-frozen-")
        or manifest
        != {str(f.relative_to(base)): digest(f) for f in base.rglob("*") if f.is_file()}
    ):
        raise ValueError("Frozen dependencies changed")
    with ThreadPoolExecutor(args.jobs) as pool:
        list(pool.map(lambda i: launch(base, i, out), args.ids))


if __name__ == "__main__":
    main()
