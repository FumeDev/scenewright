# /// script
# requires-python = ">=3.11"
# dependencies = ["blaxel==0.4.33","python-dotenv==1.2.2"]
# ///
import argparse
import asyncio
import hashlib
import json
import os
import re
import subprocess
import time
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TOOLS = ("scenewright", "hyperframes", "blender")
MODEL = "gpt-6.3-astra"
BASE_IMAGE = "blaxel/node-slim:latest"
NEW_EXAMPLES = (
    "examples/author.ts",
    "examples/weave.ts",
    "examples/probe.ts",
    "examples/gesture.ts",
    "examples/cord.ts",
    "examples/cinch.ts",
    "examples/pleat.ts",
    "examples/turning.ts",
    "examples/relief.ts",
    "examples/sitter.ts",
    "examples/relations.ts",
    "examples/parade.ts",
    "examples/decant.ts",
    "examples/mosaic.ts",
    "examples/caustic.ts",
    "examples/studio-step.ts",
    "examples/atrium.ts",
    "examples/banner.ts",
    "examples/flex.ts",
    "examples/stride.ts",
    "examples/thread.ts",
    "examples/relay.ts",
    "examples/flock.ts",
    "examples/atelier.ts",
    "examples/cape.ts",
    "examples/handle.ts",
    "examples/reeve.ts",
    "examples/parcel.ts",
    "examples/arcade.ts",
    "examples/crank.ts",
    "examples/swatch.ts",
    "examples/hem.ts",
    "examples/buoy.ts",
    "examples/hold.ts",
    "examples/strand.ts",
    "examples/fold.ts",
    "examples/carve.ts",
    "examples/scenes/mechanism.ops.ts",
    "examples/scenes/direct.json",
    "examples/scenes/rig.ops.json",
)


def keys():
    from dotenv import dotenv_values

    d = dotenv_values(
        ROOT.parent / "latted/fun-little-book-thing/.env", interpolate=False
    )
    for key in ("BL_API_KEY", "BL_WORKSPACE", "OPENAI_API_KEY"):
        if not os.getenv(key) and d.get(key):
            os.environ[key] = d[key]
        if not os.getenv(key):
            raise SystemExit(f"Missing {key}")


async def snapshot(s, path, remote, attempts=1):
    target = path / Path(remote).name
    temp = target.with_suffix(target.suffix + ".part")
    for attempt in range(attempts):
        try:
            data = await s.fs.read_binary(remote)
            temp.write_bytes(data)
            temp.replace(target)
            return True
        except Exception:
            if attempt + 1 < attempts:
                await asyncio.sleep(2**attempt)
    return False


async def execute(s, command, name, secret=False, path=None):
    r = await s.process.exec(
        dict(command=command, name=name, keep_alive=True, timeout=0, stdin=secret)
    )
    if secret:
        await s.process.write_stdin(name, os.environ["OPENAI_API_KEY"] + "\n")
        await s.process.close_stdin(name)
    last_checkpoint = time.monotonic()
    while str(r.status) == "running":
        if path and time.monotonic() - last_checkpoint >= 20:
            await asyncio.gather(
                snapshot(s, path, "/root/events.jsonl"),
                snapshot(s, path, "/root/agent.log"),
            )
            last_checkpoint = time.monotonic()
        await asyncio.sleep(4)
        for attempt in range(5):
            try:
                r = await s.process.get(name)
                break
            except Exception:
                if attempt == 4:
                    raise
                await asyncio.sleep(2**attempt)
    if r.exit_code or str(r.status) != "completed":
        raise RuntimeError(f"{name} {r.status} ({r.exit_code})")


def prebuilt_config(image, digest, bundle):
    """Validate image selection before loading credentials or allocating a VM."""
    if not image and not digest:
        return {}
    if bundle:
        raise ValueError("Select one of SW_LINUX_BUNDLE or a prebuilt image")
    if not image or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.@/:-]*", image):
        raise ValueError("Provide a Blaxel image ID with --sw-image")
    match = re.fullmatch(r"(?:sha256:)?([a-fA-F0-9]{64})", digest or "")
    if not match:
        raise ValueError("Provide the 64-hex runtime digest with --sw-digest")
    return dict(prebuilt_image=image, revision="sha256:" + match[1].lower())


async def verify_image(s, revision):
    """Require the chosen runtime manifest and the launcher's exact worker."""
    expected = revision.removeprefix("sha256:")
    if not re.fullmatch(r"[0-9a-f]{64}", expected):
        raise ValueError("Invalid runtime digest")
    worker = hashlib.sha256((HERE / "worker.py").read_bytes()).hexdigest()
    await execute(
        s,
        f"""(
set -eu
echo "Checking prebuilt SceneWright runtime {expected}"
test "$(cat /opt/sw/runtime.digest)" = "{expected}"
echo '{expected}  /opt/sw/runtime.sha256' | sha256sum --strict -c -
sha256sum --strict --quiet -c /opt/sw/runtime.sha256
echo '{worker}  /root/worker.py' | sha256sum --strict -c -
sha256sum --strict --quiet -c /root/skills.sha256
codex --version
runuser -u filmmaker -- test -w /work
runuser -u filmmaker -- test -r /home/filmmaker/.agents/skills/scenewright/SKILL.md
runuser -u filmmaker -- sw direct --help
runuser -u filmmaker -- ffmpeg -version
runuser -u filmmaker -- ffprobe -version
) >/tmp/setup.log 2>&1""",
        "verify-image",
    )


async def setup(s, tool, revision, prebuilt=False):
    if prebuilt:
        if tool != "scenewright":
            raise ValueError("The prebuilt image is only for SceneWright")
        await verify_image(s, revision)
        return
    if tool == "scenewright" and revision.startswith("sha256:"):
        with open(os.environ["SW_LINUX_BUNDLE"], "rb") as f:
            i = 0
            while part := f.read(16 * 1024**2):
                await s.fs.write_binary(f"/tmp/sw-part-{i:04}", part)
                i += 1
        await s.fs.write("/tmp/sw.sha256", revision[7:] + "  /tmp/sw-bundle.tgz\n")
    elif tool == "scenewright":
        # Older revisions remain runnable before the new files land at HEAD.
        available = subprocess.check_output(
            ["git", "ls-tree", "-r", "--name-only", revision, "--", *NEW_EXAMPLES],
            cwd=ROOT,
            text=True,
        ).splitlines()
        archive = subprocess.check_output(
            [
                "git",
                "archive",
                "--format=tar.gz",
                revision,
                "Cargo.toml",
                "Cargo.lock",
                "crates",
                "lib",
                "examples/first.ts",
                "examples/agent-kit.ts",
                "examples/scenes/chain.ops.ts",
                "examples/scenes/surfaces.ops.ts",
                "examples/scenes/dominoes.ops.json",
                "examples/scenes/motion.ops.ts",
                *available,
                "npm/skills/scenewright",
                "*.md",
            ],
            cwd=ROOT,
        )
        await s.fs.write_binary("/tmp/sw.tgz", archive)
    await s.fs.write("/tmp/setup.sh", (HERE / "setup.sh").read_text())
    await execute(s, f"bash /tmp/setup.sh {tool} >/tmp/setup.log 2>&1", "setup")


async def prepare_tool(s, tool):
    if tool == "blender":
        await s.process.exec(
            dict(
                name="bridge",
                keep_alive=True,
                timeout=0,
                command="runuser -u filmmaker -- env DISABLE_TELEMETRY=true xvfb-run -a blender --factory-startup -noaudio --python /opt/addon.py >/tmp/blender.log 2>&1",
            )
        )
        await s.fs.write(
            "/tmp/check.py",
            """import socket,time,json
for i in range(90):
    try:
        with socket.create_connection(('127.0.0.1',9876),5) as c:
            c.sendall(b'{"type":"get_scene_info","params":{}}')
            if b'success' in c.recv(65536): break
    except OSError: pass
    time.sleep(1)
else: raise SystemExit(1)
""",
        )
        await execute(s, "python3 /tmp/check.py", "check")
    if tool == "hyperframes":
        await execute(
            s,
            "runuser -u filmmaker -- chromium --headless --no-sandbox --disable-dev-shm-usage --dump-dom about:blank >/tmp/browser.log 2>&1",
            "check",
        )


async def agent(s, tool, prompt, path, prebuilt=False):
    await s.fs.write("/root/prompt", prompt)
    if not prebuilt:
        await s.fs.write("/root/worker.py", (HERE / "worker.py").read_text())
    await execute(
        s,
        f"python3 /root/worker.py {MODEL} {tool} >/root/agent.log 2>&1",
        "agent",
        secret=True,
        path=path,
    )


DIRECTIONS = {
    "scenewright": "SceneWright (sw). Read /opt/sw/GUIDE.md. Use sw to render.",
    "blender": "Blender via Blender MCP. Use the blender MCP server to build the scene. You may render the saved .blend with Blender CLI.",
    "hyperframes": "HyperFrames (hyperframes CLI). Use HyperFrames to render. Chromium is installed at /usr/bin/chromium.",
}


def brief(body, tool):
    return (
        body
        + "\n\nAssigned engine: "
        + DIRECTIONS[tool]
        + f"\nUse ${tool} and read /home/filmmaker/.agents/skills/{tool}/SKILL.md before starting. Follow relevant references. Skip telemetry, publishing, external media services and user interaction."
        + """

Produce the finished video autonomously using your assigned engine. Create all visual assets procedurally within the engine. Do not use external image generators, video generators, downloaded 3D models, stock footage, or pre-rendered visual assets. Deliver a playable 1080×1920 MP4 at 30 fps and the complete editable source project. Inspect your own rendered frames and correct visible problems before delivery.

Write /work/video.mp4 and /work/source/ (including reproduction instructions, editable files and dependency manifests). Keep temporary frames and build caches outside source. FFmpeg is available for encoding and inspection. Work in this single agent session.
"""
    )


def usage(events):
    totals = dict(
        input_tokens=0,
        cached_input_tokens=0,
        cache_write_input_tokens=0,
        output_tokens=0,
        reasoning_output_tokens=0,
    )
    found = False
    for line in events.splitlines():
        event = json.loads(line)
        if event["type"] != "turn.completed" or not event.get("usage"):
            continue
        found = True
        for key in totals:
            totals[key] += event["usage"].get(key, 0)
    if not found:
        return {}
    # Input includes cache reads and writes. Output already includes reasoning.
    i = totals["input_tokens"]
    c = totals["cached_input_tokens"]
    w = totals["cache_write_input_tokens"]
    o = totals["output_tokens"]
    return dict(
        **totals,
        total_tokens=i + o,
        estimated_usd=round(((i - c - w) * 8 + c * 0.4 + w * 10 + o * 40) / 1e6, 8),
    )


async def collect(s, path, row):
    row.update(json.loads(await s.fs.read("/root/clock.json")))
    if not await snapshot(s, path, "/root/events.jsonl", 3):
        raise RuntimeError("Failed to fetch final Codex events")
    row.update(usage((path / "events.jsonl").read_text()))
    if row["codex_exit"] or "total_tokens" not in row:
        raise RuntimeError(
            "Codex failed or usage missing. See events.jsonl and agent.log"
        )
    await execute(
        s,
        """cd /work && test -s video.mp4 && test -n "$(find source -type f -print -quit)" &&
        runuser -u filmmaker -- ffprobe -v error -select_streams v:0 -show_entries stream=width,height,avg_frame_rate,duration -of json video.mp4 >/root/video.json &&
        runuser -u filmmaker -- tar czf - --exclude=node_modules --exclude=.git source >/root/source.tar.gz""",
        "package",
    )
    for src in ["/work/video.mp4", "/root/source.tar.gz", "/root/video.json"]:
        await s.fs.download(src, str(path / Path(src).name))
    from fractions import Fraction

    v = json.loads((path / "video.json").read_text())["streams"][0]
    if (v["width"], v["height"], Fraction(v["avg_frame_rate"])) != (
        1080,
        1920,
        30,
    ) or abs(float(v["duration"]) - row["seconds"]) > 0.1:
        raise RuntimeError("Video format or duration mismatch")


async def run_one(S, path, row, prompt):
    path.mkdir(parents=True)
    name = "video-" + uuid.uuid4().hex[:16]
    row.update(sandbox=name, model=MODEL, reasoning="medium", status="started")
    prebuilt = bool(row.get("prebuilt_image"))
    row["image"] = row.get("prebuilt_image", BASE_IMAGE)
    row["skill"] = {
        "blender": "Blender MCP official guides with benchmark adapter",
        "hyperframes": "HeyGen official skills",
        "scenewright": "SceneWright official skill",
    }[row["tool"]]
    (path / "prompt.txt").write_text(prompt)

    def save():
        (path / "result.json").write_text(json.dumps(row, indent=2) + "\n")

    save()
    started = time.monotonic()
    s = None
    try:
        print(path.name, name, "provisioning", flush=True)
        s = await S.create(
            dict(
                name=name,
                image=row["image"],
                region="us-pdx-1",
                memory=8192,
            )
        )
        await setup(s, row["tool"], row.get("revision"), prebuilt)
        await prepare_tool(s, row["tool"])
        row["setup_seconds"] = round(time.monotonic() - started, 3)
        save()
        print(path.name, "running Codex", flush=True)
        await agent(s, row["tool"], prompt, path, prebuilt)
        await collect(s, path, row)
        row["status"] = "ok"
    except asyncio.CancelledError:
        row["status"] = "interrupted"
        raise
    except Exception as e:
        row.update(
            status="failed",
            error=str(e) if type(e) is RuntimeError else type(e).__name__,
        )
    finally:
        try:
            if s:
                logs = ["/tmp/setup.log"]
                if prebuilt:
                    logs.extend(["/opt/sw/runtime.sha256", "/opt/sw/runtime.digest"])
                if "setup_seconds" in row:
                    logs.extend(
                        [
                            "/root/agent.log",
                            "/root/skills.sha256",
                            "/root/session.tar.gz",
                            "/root/clock.json",
                            "/root/events.jsonl",
                        ]
                    )
                    if row.get("codex_exit") == 0:
                        logs.append("/home/filmmaker/final.md")
                extra = {
                    "blender": "/tmp/blender.log",
                    "hyperframes": "/tmp/browser.log",
                }.get(row["tool"])
                if extra and "setup_seconds" in row:
                    logs.append(extra)
                saved = await asyncio.gather(
                    *(snapshot(s, path, remote, 3) for remote in logs)
                )
                missing = [name for name, ok in zip(logs, saved) if not ok]
                if missing:
                    row["missing_logs"] = " ".join(missing)
                    if row["status"] == "ok":
                        row["status"] = "incomplete_logs"
                if row["status"] != "ok":
                    for remote in [
                        "/work/video.mp4",
                        "/root/source.tar.gz",
                        "/home/filmmaker/final.md",
                    ]:
                        if not (path / Path(remote).name).exists():
                            await snapshot(s, path, remote)
        finally:
            for attempt in range(3):
                try:
                    await S.delete(name)
                    break
                except Exception:
                    if attempt == 2:
                        row["cleanup_error"] = f"Check Blaxel for {name}"
                    else:
                        await asyncio.sleep(2**attempt)
            row["total_seconds"] = round(time.monotonic() - started, 3)
            save()
            print(json.dumps(row), flush=True)


def prompt_entries(filename=None):
    result = {}
    for name in [filename] if filename else ["prompts.md", "challenges.md"]:
        for block in (HERE / name).read_text().split("## ")[1:]:
            heading, body = block.strip().split("\n", 1)
            number, title = heading.split(" ", 1)
            i = int(number)
            if i in result:
                raise ValueError(f"Duplicate prompt {i}")
            result[i] = (title, body.strip())
    return result


def prompts(filename=None):
    return {i: body for i, (_, body) in prompt_entries(filename).items()}


def summary(folder):
    import csv

    rows = [json.loads(p.read_text()) for p in sorted(folder.glob("*/result.json"))]
    fields = list(dict.fromkeys(k for row in rows for k in row))
    with (folder / "summary.csv").open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


async def main():
    bodies = prompts()
    parser = argparse.ArgumentParser(
        description="Preview by default. --run starts paid Blaxel and OpenAI jobs."
    )
    parser.add_argument("--run", action="store_true")
    parser.add_argument("--tools", choices=TOOLS, nargs="+", default=TOOLS)
    parser.add_argument(
        "--prompts", choices=sorted(bodies), type=int, nargs="+", default=sorted(bodies)
    )
    parser.add_argument("--jobs", type=int, default=1)
    parser.add_argument(
        "--sw-image",
        default=os.environ.get("SW_BLAXEL_IMAGE"),
        help="Use this trusted prebuilt Blaxel sandbox image for SceneWright only",
    )
    parser.add_argument(
        "--sw-digest",
        default=os.environ.get("SW_BLAXEL_DIGEST"),
        help="Expected SHA-256 from the local image's /opt/sw/runtime.digest",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=ROOT / "out/video-bench" / time.strftime("%Y%m%d-%H%M%S"),
    )
    args = parser.parse_args()
    if args.jobs < 1:
        parser.error("jobs must be positive")
    image = {}
    if "scenewright" in args.tools:
        try:
            image = prebuilt_config(
                args.sw_image, args.sw_digest, os.environ.get("SW_LINUX_BUNDLE")
            )
        except ValueError as e:
            parser.error(str(e))
    plan = {}
    for i in args.prompts:
        for tool in args.tools:
            name = f"{i:02}-{tool}"
            plan[name] = (
                dict(
                    prompt=i,
                    tool=tool,
                    seconds=int(re.search(r"(\d+)-second", bodies[i])[1]),
                    **(image if tool == "scenewright" else {}),
                ),
                brief(bodies[i], tool),
            )
    print(MODEL, "medium", len(plan), "runs", args.out)
    if image:
        print("SceneWright prebuilt", image["prebuilt_image"], image["revision"])
    if not args.run:
        print("Preview only. Use --run to launch.", " ".join(plan))
        return
    os.umask(0o077)
    keys()
    from blaxel.core import SandboxInstance

    args.out.mkdir(parents=True, exist_ok=False)
    if "scenewright" in args.tools and not image:
        if bundle := os.environ.get("SW_LINUX_BUNDLE"):
            with open(bundle, "rb") as f:
                revision = "sha256:" + hashlib.file_digest(f, "sha256").hexdigest()
        else:
            revision = subprocess.check_output(
                ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True
            ).strip()
        for row, _ in plan.values():
            if row["tool"] == "scenewright":
                row["revision"] = revision
    pool = asyncio.Semaphore(args.jobs)

    async def one(name, row, prompt):
        async with pool:
            try:
                await run_one(SandboxInstance, args.out / name, row, prompt)
            finally:
                summary(args.out)

    await asyncio.gather(*(one(name, *data) for name, data in plan.items()))
    if any(r["status"] != "ok" or "cleanup_error" in r for r, _ in plan.values()):
        raise SystemExit(1)


if __name__ == "__main__":
    asyncio.run(main())
