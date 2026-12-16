"""Summarize the frozen hard-prompt agent runs offline.

Run python3 tools/video-bench/workflow.py from the repository root. The local report
links to private logs. Never execute or unpack a submitted project.
"""

import argparse
import csv
import json
import os
import re
import shlex
import tarfile
from collections import Counter
from pathlib import Path
from statistics import mean

from preference_media import BASE, read

ENGINES = {"sw": "SceneWright", "blender": "Blender MCP", "hyperframes": "HyperFrames"}
TOOLS = {"sw": "scenewright", "blender": "blender", "hyperframes": "hyperframes"}

# Observations manually reviewed in these submissions. Require the matching
# public progress marker before linking a note to a particular event line.
NOTES = {
    11: (
        "driving the grippers from points",
        "The jaws followed a programmed lace path. Check grip, length and crossings between stored poses.",
    ),
    12: (
        "exact volume conservation",
        "The procedural pour left conservation open. Track the amount in the vessels, stream and receiver.",
    ),
    13: (
        "passing through one another in 339 frames",
        "The paper audit reported crossings in 339 frames. Test disjoint faces even when total area looks correct.",
    ),
    14: (
        "renderer’s memory limit",
        "The museum exceeded available memory. Estimate scene cost before expanding repeated parts.",
    ),
    15: (
        "prescribed timing",
        "Some releases followed a schedule. Delay the strike and check that the fracture follows.",
    ),
    16: (
        "black rectangle on the glass",
        "A numerical reflection defect survived playback checks. Inspect local pixel outliers on the final frame.",
    ),
    17: (
        "gap under the fingertip",
        "The fingertip missed the depressed key. Measure the transformed pad after reach limits.",
    ),
    18: (
        "96,320 sampled radii",
        "The carving passed monotonicity checks. Compare changed locations with the swept cutter.",
    ),
    19: (
        "joint check flagged possible hand contacts",
        "After checking center spacing the agent found possible limb conflicts. Check extremities through interpolation.",
    ),
    20: (
        "marble showing through the silk",
        "A camera transition check missed surface penetration. Track hem clearance through the step.",
    ),
    21: (
        "312 triangle-contact pairs",
        "The agent checked connectivity of the exported geometry. Reuse this final-geometry check across edits.",
    ),
}
COMPARISONS = {
    (13, "blender"): ("wing opening through the neck", "reversed the offending fold"),
    (18, "blender"): ("sampled stock radius stayed", "also checked decreasing radii"),
    (18, "hyperframes"): (
        "no increase in any sampled radius",
        "checked the same condition at checkpoints",
    ),
    (19, "blender"): (
        "possible hand contact in the grid",
        "adjusted arm poses after a mesh check",
    ),
    (19, "hyperframes"): ("closest floor positions", "reported floor spacing"),
    (21, "blender"): (
        "6,421 shadow pixels",
        "checked selective shadow response to an obstruction",
    ),
}
SW_CALL = re.compile(
    r"(?:^|[;&|])\s*(?:(?:do|time|then)\s+)?sw\s+"
    r"(examples\s+(?:search|show\s+(?:author\.ts|mechanism\.ops\.ts))|[a-z][-a-z]*)\b"
)
HELPER = re.compile(
    r"(?:camera_check|audit|verify|check|contacts|crossings|compare|test|proof|inspect)\.(?:py|m?js|ts|sh|c|cpp)$"
)


def shell_lines(command):
    """Ignore heredoc bodies to avoid counting instructions inside generated files.

    >>> list(shell_lines("cat >file <<'EOF'\\nsw verify file\\nEOF\\nsw check file"))
    ["cat >file <<'EOF'", 'sw check file']
    """
    tokens = shlex.split(command)
    if len(tokens) == 3 and tokens[1] in ("-lc", "-c"):
        command = tokens[2]
    stop = None
    for line in command.splitlines():
        if stop:
            if line.strip() == stop:
                stop = None
            continue
        yield line
        marker = re.search(r"(?<!<)<<-?\s*['\"]?([A-Za-z_]\w*)", line)
        if marker:
            stop = marker[1]


def events(path, marker):
    counts = Counter()
    attempts = {}
    note = None
    for n, line in enumerate(path.read_text().splitlines(), 1):
        entry = json.loads(line)
        if entry["type"] != "item.completed":
            continue
        item = entry["item"]
        counts["items"] += 1
        if item["type"] == "agent_message" and marker and marker in item["text"]:
            note = note or n
        elif item["type"] == "mcp_tool_call":
            counts["mcp"] += 1
            counts["mcp_failed"] += item["status"] != "completed"
        elif item["type"] == "command_execution":
            counts["shell"] += 1
            if item["exit_code"] is None:
                counts["unknown_exit"] += 1
            else:
                counts["nonzero"] += item["exit_code"] != 0
            for fragment in shell_lines(item["command"]):
                for match in SW_CALL.finditer(fragment):
                    attempts.setdefault(" ".join(match[1].split()), n)
    fields = ("items", "shell", "nonzero", "unknown_exit", "mcp", "mcp_failed")
    return {key: counts[key] for key in fields}, attempts, note


def images(path):
    """Count image blocks in custom tool responses, retaining no payload."""
    found = responses = blocks = 0
    with tarfile.open(path, "r|gz") as archive:
        for member in archive:
            if (
                not member.isfile()
                or "/sessions/" not in member.name
                or not member.name.endswith(".jsonl")
            ):
                continue
            found += 1
            for line in archive.extractfile(member):
                if b"custom_tool_call_output" not in line:
                    continue
                event = json.loads(line)
                item = event["payload"]
                if (
                    event["type"] == "response_item"
                    and item.get("type") == "custom_tool_call_output"
                ):
                    responses += 1
                    if isinstance(item["output"], list):
                        blocks += sum(
                            isinstance(v, dict) and v.get("type") == "input_image"
                            for v in item["output"]
                        )
    if found != 1:
        raise ValueError(f"{path} contains {found} sessions, expected one")
    return dict(tool_responses=responses, image_blocks=blocks)


def source(path, sw):
    helpers, imports, film = [], set(), None
    with tarfile.open(path, "r|gz") as archive:
        for member in archive:
            name = Path(member.name)
            if not member.isfile() or {"node_modules", "vendor"} & set(name.parts):
                continue
            if HELPER.fullmatch(name.name):
                helpers.append(name.name)
            if not sw or name.suffix != ".ts":
                continue
            if member.size > 8_000_000:
                raise ValueError(f"Oversized TypeScript source in {path}")
            text = archive.extractfile(member).read().decode()
            imports.update(
                re.findall(r"""\bfrom\s*['"]scenewright/([a-z]+)['"]""", text)
            )
            if name.name == "film.ts":
                film = " ".join(
                    key
                    for key in ("studio", "draw", "image", "compute")
                    if re.search(rf"\b{key}\s*\(", text)
                )
    if sw and film is None:
        raise ValueError(f"No film.ts in {path}")
    return dict(
        helpers=" ".join(sorted(helpers)),
        modules=" ".join(sorted(imports)),
        film=film or "",
    )


def collect(active, out):
    data = read(active / "manifest.json")
    expected = {(i, key) for i in range(11, 22) for key in ENGINES}
    clips = sorted(data["clips"], key=lambda c: (c["prompt"], c["engine"]))
    if (
        len(clips) != len(expected)
        or {(c["prompt"], c["engine"]) for c in clips} != expected
    ):
        raise ValueError("Expected exactly one film per hard brief and engine")
    rows = []
    for clip in clips:
        i, engine = clip["prompt"], clip["engine"]
        paths = {
            key: (active / clip[key]).resolve(strict=True)
            for key in ("events", "source", "session")
        }
        folder = paths["events"].parent
        if not folder.is_relative_to(active.parent) or any(
            p.parent != folder for p in paths.values()
        ):
            raise ValueError("Run logs outside the benchmark folder")
        r = read(folder / "result.json")
        if (r["tool"], r["prompt"], r["status"]) != (TOOLS[engine], i, "ok"):
            raise ValueError(f"Unexpected run in {folder}")
        observation = NOTES[i] if engine == "sw" else COMPARISONS.get((i, engine))
        stats, commands, note = events(paths["events"], observation and observation[0])
        rows.append(
            dict(
                brief=i,
                engine=engine,
                **stats,
                **images(paths["session"]),
                **source(paths["source"], engine == "sw"),
                setup_s=r["setup_seconds"],
                agent_s=r["wall_seconds"],
                total_s=r["total_seconds"],
                output_tokens=r["output_tokens"],
                estimated_usd=r["estimated_usd"],
                first_sw_lines=commands if engine == "sw" else {},
                note_line=note,
                **{k: os.path.relpath(v, out) for k, v in paths.items()},
            )
        )
    return rows


def report(rows):
    sw = [r for r in rows if r["engine"] == "sw"]
    lines = [
        "# Agent workflows across the hard prompts",
        "",
        f"[Per-run data](runs.csv) · {len(rows)} completed runs · {sum(r['items'] for r in rows):,} completed agent events",
        "",
        "| Engine | Shell | Nonzero | Rate | MCP | Failed MCP | Images | Mean setup | Mean agent | Mean output tokens | Runs with audit files |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for engine, name in ENGINES.items():
        runs = [r for r in rows if r["engine"] == engine]
        shell, nonzero, unknown, mcp, failed, blocks = (
            sum(r[k] for r in runs)
            for k in (
                "shell",
                "nonzero",
                "unknown_exit",
                "mcp",
                "mcp_failed",
                "image_blocks",
            )
        )
        rate = f"{nonzero / (shell - unknown):.1%}" if shell > unknown else "—"
        lines.append(
            f"| {name} | {shell} | {nonzero} | {rate} | {mcp} | {failed} | {blocks} | "
            f"{mean(r['setup_s'] for r in runs):.0f}s | {mean(r['agent_s'] for r in runs):.0f}s | "
            f"{mean(r['output_tokens'] for r in runs):,.0f} | {sum(bool(r['helpers']) for r in runs)}/{len(runs)} |"
        )
    lines += [
        "",
        "Each shell or MCP count represents a completed agent event. Shell commands can combine multiple operations. "
        "The rate uses known shell exit codes. Nonzero exits include intentional probes. MCP status describes the tool call. "
        "Setup precedes agent work, which includes rendering. Images count input image blocks in recorded custom tool responses. "
        "Audit files are submitted scripts with inspection-related filenames listed below. Inline or unsaved checks may be absent.",
        "",
        "## SceneWright adoption",
        "",
        "| Signal | Briefs | Count |",
        "|---|---|---:|",
    ]
    for field, terms in [
        (
            "first_sw_lines",
            [
                "examples show author.ts",
                "examples show mechanism.ops.ts",
                "examples search",
                "check",
                "preview",
                "critique",
                "inspect-motion",
                "do",
                "direct",
                "measure",
                "verify",
                "fit",
            ],
        ),
        ("film", ["studio", "draw", "image", "compute"]),
        ("modules", ["author", "mechanism", "character", "particles"]),
    ]:
        for term in terms:
            hits = [
                str(r["brief"])
                for r in sw
                if term in (r[field] if field == "first_sw_lines" else r[field].split())
            ]
            label = {
                "first_sw_lines": "sw ",
                "film": "film.ts · ",
                "modules": "project import · ",
            }[field]
            lines.append(
                f"| {label}`{term}` | {', '.join(hits) or '—'} | {len(hits)} |"
            )
    lines += [
        "",
        "Command matches are textual attempts in the shell outside simple heredocs. Loops, conditionals, aliases and indirect calls limit this evidence. "
        "Film calls are literal names in the submitted film.ts. Imports cover every TypeScript file in the submission, including auxiliary projects. "
        "The archived sources and logs can show techniques and repair work. They cannot isolate the cause of quality or predict a speedup.",
        "",
        "## Engineering priorities",
        "",
        "Make examples searchable by physical action. Keep measurements available to custom drawing code. "
        "Test the geometry that moves on screen and report the earliest failure before a costly render. "
        "These specific agent observations suggest tests for future versions.",
        "",
    ]
    for r in sw:
        if not r["note_line"]:
            continue
        i = r["brief"]
        note = f"- [Brief {i}, line {r['note_line']}]({r['events']}) · {NOTES[i][1]}"
        for peer in rows:
            engine = peer["engine"]
            if peer["brief"] == i and engine != "sw" and peer["note_line"]:
                link = (
                    f"[{ENGINES[engine]}, line {peer['note_line']}]({peer['events']})"
                )
                note += f" {link} {COMPARISONS[i, engine][1]}."
        lines.append(note)
    lines += [
        "",
        "## Run evidence",
        "",
        "| Brief | Engine | Shell | Nonzero | MCP | Setup | Agent | Audit files | Private evidence |",
        "|---|---|---:|---:|---:|---:|---:|---|---|",
    ]
    for r in rows:
        links = " · ".join(f"[{k}]({r[k]})" for k in ("events", "session", "source"))
        lines.append(
            f"| {r['brief']} | {ENGINES[r['engine']]} | {r['shell']} | {r['nonzero']} | {r['mcp']} | "
            f"{r['setup_s']:.0f}s | {r['agent_s']:.0f}s | {r['helpers'] or '—'} | {links} |"
        )
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--active", type=Path, default=BASE / "active")
    parser.add_argument("--out", type=Path, default=BASE / "workflow")
    args = parser.parse_args()
    os.umask(0o077)
    out = args.out.resolve()
    rows = collect(args.active.resolve(), out)
    out.mkdir(parents=True, exist_ok=True)
    with (out / "runs.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        for row in rows:
            w.writerow(
                dict(
                    row,
                    first_sw_lines=json.dumps(row["first_sw_lines"], sort_keys=True),
                )
            )
    (out / "analysis.md").write_text(report(rows))
    print(out / "analysis.md")


if __name__ == "__main__":
    main()
