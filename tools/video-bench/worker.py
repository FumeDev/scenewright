"""Inside one microVM. Keep the key in a root-owned proxy, outside Codex and its tools."""

import json
from pathlib import Path
import subprocess
import sys
import time

model, tool = sys.argv[1:]
home = Path("/home/filmmaker")
config = home / ".codex/config.toml"
config.parent.mkdir(exist_ok=True)
settings = """
model_provider = "bench"
model_reasoning_effort = "medium"
web_search = "disabled"
[model_providers.bench]
name = "OpenAI"
base_url = "http://127.0.0.1:8317/v1"
wire_api = "responses"
"""
if tool == "blender":
    settings += """
[mcp_servers.blender]
command = "/opt/mcp/bin/mcp-for-blender"
required = true
startup_timeout_sec = 90
"""
config.write_text(settings)
subprocess.run(["chown", "-R", "filmmaker", str(config.parent)], check=True)
proxy = subprocess.Popen(
    [
        "codex",
        "responses-api-proxy",
        "--port",
        "8317",
        "--server-info",
        "/root/proxy.json",
    ],
    stdin=subprocess.PIPE,
)
try:
    proxy.stdin.write(sys.stdin.buffer.readline())
    proxy.stdin.close()
    while not Path("/root/proxy.json").exists():
        if proxy.poll() is not None:
            raise RuntimeError("proxy startup failed")
        time.sleep(0.1)
    cmd = [
        "runuser",
        "-u",
        "filmmaker",
        "--",
        "env",
        "DISABLE_TELEMETRY=true",
        "SW_LIB=/opt/sw/lib",
        "CHROME_PATH=/usr/bin/chromium",
        "codex",
        "exec",
        "--json",
        "--skip-git-repo-check",
        "--output-last-message",
        "/home/filmmaker/final.md",
        "--dangerously-bypass-approvals-and-sandbox",
        "-m",
        model,
        "-",
    ]
    with (
        open("/root/prompt", "rb") as prompt,
        open("/root/events.jsonl", "wb") as events,
    ):
        start = time.monotonic()
        result = subprocess.run(cmd, cwd="/work", stdin=prompt, stdout=events)
        Path("/root/clock.json").write_text(
            json.dumps(
                dict(
                    wall_seconds=round(time.monotonic() - start, 3),
                    codex_exit=result.returncode,
                )
            )
        )
finally:
    proxy.terminate()
    proxy.wait()
    # Archive only session and diagnostic log files, never the whole Codex home.
    with open("/root/session.tar.gz", "wb") as output:
        subprocess.run(
            [
                "runuser",
                "-u",
                "filmmaker",
                "--",
                "bash",
                "-ec",
                r"cd ~/.codex; find . -type f \( -name '*.jsonl' -o -name '*.log' -o -name 'logs_*.sqlite*' \) -print0 | tar czf - --null -T -",
            ],
            stdout=output,
            check=True,
        )
