# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx>=0.28,<0.29","python-dotenv>=1.2,<2"]
# ///
"""Local benchmark. Only judge and inspect submit silent video for analysis."""

import argparse
import knot_rubric
import frontier_rubric
import csv
import json
import os
import re
from collections import Counter
from pathlib import Path

from human_review import read_votes, serve
from preference_judge import MODEL, coverage, judge, validate
from preference_media import (
    ARCHIVE,
    BASE,
    DEFAULT,
    HERE,
    briefs,
    digest,
    prepare,
    read,
    save,
)
from preference_stats import summarize, apply_integrity
from preference_integrity import inspect_all, inspection_data, POLICY

METHOD = (
    "Each AI vote is a fresh GPT-6.3 Astra native video_read session at medium reasoning. "
    "Both original MP4 video streams are anonymized and muted. A timestamp check requires coverage from opening through ending at about 4 fps or better. "
    "After both presentations, an independent judge checks five dimensions and replays action at 10 fps or more. Its notes do not change the votes. "
    "Native video reads are sampled. Only human reviewers see continuous 1× playback. The model has not been calibrated to these viewers."
)


def canonical(result, reverse):
    if not reverse:
        return result.copy()

    def swap(s):
        return re.sub(r"\b[AB]\b", lambda m: "B" if m[0] == "A" else "A", s)

    return {k: swap(result[k]) for k in ("choice", "reason", "counterpoint")}


def write_csv(file, rows, fields):
    with file.open("w", newline="") as f:
        writer = csv.DictWriter(f, fields, extrasaction="ignore")
        writer.writeheader()
        for row in rows:
            writer.writerow(
                {
                    k: (
                        "'" + v
                        if isinstance(v, str) and v.startswith(("=", "+", "-", "@"))
                        else v
                    )
                    for k, v in row.items()
                }
            )


def archive_links(root):
    if root.resolve() != ARCHIVE.resolve():
        raise ValueError(
            "Use the archived preference-v1 output to update archive links"
        )
    for folder in [
        "local-005",
        "local-005-verified",
        "remaining-004",
        "domino-004",
        "review-133435",
    ]:
        for file in (BASE / folder).glob("*.html"):
            if file.stem not in ["index", "compare"] and not file.stem.isdigit():
                continue
            src = file.read_text()
            if 'id="preference-link"' in src:
                continue
            task = (
                int(file.stem)
                if file.stem.isdigit()
                else 1
                if file.stem == "compare"
                else None
            )
            href = "../preference-v1/index.html" + (f"#brief={task}" if task else "")
            note = f'<div id="preference-link" style="font:14px system-ui;padding:10px 16px;background:#15372d;color:#bcf6d4">Archived panel · <a style="color:inherit" href="../preference-v1/early.html">Compare blind</a> · <a style="color:inherit;font-weight:650" href="{href}">Open new pairwise review →</a></div>'
            if "</style>" not in src:
                raise ValueError(file)
            file.write_text(src.replace("</style>", "</style>" + note, 1))


def report(root, link=False):
    data = read(root / "manifest.json")
    models = sorted((root / "judgments").glob("*/protocol.json"))
    for path in models:
        if read(path)["manifest"] != digest(data):
            raise ValueError("Ballots belong to another study")
    clips = {c["id"]: c for c in data["clips"]}
    checks = inspection_data(root, data)
    phases = inspection_data(root, data, art=True)
    openings = root / "openings"
    data["openings"] = {}
    if (openings / "manifest.json").exists():
        study = read(openings / "manifest.json")
        for clip in study["clips"]:
            if clip["source_hash"] != clips[clip["id"]]["muted_sha256"]:
                raise ValueError("Opening source mismatch")
        data["openings"] = inspection_data(openings, study, art=True)
    lifts = root / "lifts"
    data["lifts"] = {}
    if (lifts / "manifest.json").exists():
        study = read(lifts / "manifest.json")
        for clip in study["clips"]:
            if clip["source_hash"] != clips[clip["id"]]["muted_sha256"]:
                raise ValueError("Lift source mismatch")
        data["lifts"] = inspection_data(lifts, study, study=True)
    data["phases"] = phases
    save(root / "phases.json", phases)
    rows = []
    for p in data["pairs"]:
        p.update(votes=[], audit=None, audits=[])
        for proto in models:
            folder = proto.parent / p["id"]
            for kind in ("forward", "reverse", "audit"):
                path = folder / (kind + ".json")
                if not path.exists():
                    continue
                locked = read(path)
                rev = kind == "reverse"
                keys = [p["a"], p["b"]][:: (-1 if rev else 1)]
                durations = [clips[k]["duration"] for k in keys]
                log = read(root / locked["receipt"])
                if (
                    log["keys"] != keys
                    or locked["pair"] != p["id"]
                    or locked["kind"] != kind
                    or locked["reverse"] != rev
                ):
                    raise ValueError("Mismatched ballot")
                cov = coverage(log["output"], log["file_ids"], durations)
                if cov != locked["coverage"] or not all(
                    x["passed"] and (kind != "audit" or x["detail"]) for x in cov
                ):
                    raise ValueError("Unverified coverage")
                result = locked["result"]
                raw = next(
                    part["text"]
                    for x in reversed(log["output"])
                    if x["type"] == "message"
                    for part in x["content"]
                    if part["type"] == "output_text"
                )
                if (
                    log["status"] != "completed"
                    or json.loads(raw) != result
                    or log["pair"] != p["id"]
                    or log["kind"] != kind
                    or locked["model"] != proto.parent.name
                ):
                    raise ValueError("Ballot differs from original response")
                validate(result, kind == "audit", durations)
                if kind == "audit":
                    obj = dict(
                        result,
                        receipt=locked["receipt"],
                        model=proto.parent.name,
                        coverage=cov,
                    )
                    p["audits"].append(obj)
                    if not p["audit"]:
                        p["audit"] = obj
                    continue
                row = dict(
                    pair=p["id"],
                    prompt=p["prompt"],
                    a=p["a"],
                    b=p["b"],
                    model=proto.parent.name,
                    reverse=rev,
                    receipt=locked["receipt"],
                    samples_a=cov[int(rev)]["samples"],
                    samples_b=cov[int(not rev)]["samples"],
                    **canonical(result, rev),
                )
                rows.append(row)
                p["votes"].append(row)
    humans = read_votes(root)
    stats = summarize(data, rows, humans)
    save(root / "first-view.json", stats)
    stats["inspected"] = len(checks)
    stats["phase_count"] = len(phases)
    stats["strict"] = len(checks) == len(clips) == len(phases)
    if stats["strict"]:
        ranked = apply_integrity(data, stats, checks, phases)
        stats["first_view"] = {
            k: stats[k]
            for k in ("leaderboard", "versions", "clips", "calibration", "pair_results")
        }
        stats.update(ranked)
    data["policy"] = POLICY
    data["checks"] = checks
    data["knot"] = knot_rubric.results(root, data["clips"], checks, MODEL)
    if data["knot"]:
        save(root / "knot.json", data["knot"])
        knot_rubric.screen(root, data)
    stats["ranking"] = frontier_rubric.screens(root, data, checks, MODEL, stats["order"])
    data["frontier"] = (root / "frontier.html").exists()
    save(root / "checks.json", checks)
    for p in data["pairs"]:
        item = stats["pair_results"][p["id"]]
        p["outcome"] = item["status"]
        p["first"] = item.get("raw", item["status"])
        p["basis"] = item.get("basis", "preference")
        p["counts"] = item.get("counts")
    usage = Counter()
    for proto in [
        *models,
        *(root / "integrity").glob("*/protocol.json"),
        *(root / "phases").glob("*/protocol.json"),
        *(openings / "phases").glob("*/protocol.json"),
        *(lifts / "integrity").glob("*/protocol.json"),
    ]:
        for f in proto.parent.glob("*/calls/*.json"):
            u = read(f).get("usage")
            if u:
                usage.update(
                    dict(
                        requests=1,
                        input_tokens=u["input_tokens"],
                        output_tokens=u["output_tokens"],
                        cached_tokens=u["input_tokens_details"].get("cached_tokens", 0),
                        cache_write_tokens=u["input_tokens_details"].get(
                            "cache_write_tokens", 0
                        ),
                    )
                )
    # Descriptive comparison at the same token rates as run.py. Excludes fees
    # for non-token services, upload tests and API failures without usage.
    i, c, w, o = (
        usage[k]
        for k in (
            "input_tokens",
            "cached_tokens",
            "cache_write_tokens",
            "output_tokens",
        )
    )
    stats["usage"] = dict(
        usage,
        estimated_token_usd=round(
            ((i - c - w) * 8 + c * 0.4 + w * 10 + o * 40) / 1e6, 6
        ),
    )
    for p in data["pairs"]:
        a, b = [
            clips[p[k]]["scores"] if "scores" in clips[p[k]] else {} for k in ("a", "b")
        ]
        panel = next(
            (
                k
                for k in ("verified", "original", "004", "initial")
                if k in a and k in b
            ),
            None,
        )
        if panel:
            delta = a[panel] - b[panel]
            p["prior"] = dict(
                panel=panel,
                a=a[panel],
                b=b[panel],
                choice="tie" if abs(delta) <= 1e-6 else "A" if delta > 0 else "B",
            )
        else:
            p["prior"] = None
    stats["audits"] = sum(p["audit"] is not None for p in data["pairs"])
    data.update(stats=stats, method=METHOD, humans=stats["human"]["votes"])
    save(root / "stats.json", stats)
    save(root / "comparisons.json", data["pairs"])
    write_csv(
        root / "pairs.csv",
        [
            dict(
                prompt=p["prompt"],
                pair=p["id"],
                a=clips[p["a"]]["name"],
                b=clips[p["b"]]["name"],
                old=(p["prior"] or {}).get("choice"),
                panel=(p["prior"] or {}).get("panel"),
                first=p["first"],
                basis=p["basis"],
                outcome=p["outcome"],
                **{
                    d["name"]: d["choice"]
                    for d in (p["audit"] or {}).get("dimensions", [])
                },
            )
            for p in data["pairs"]
        ],
        "prompt pair a b panel old first basis outcome intent finish motion physics fidelity".split(),
    )
    write_csv(
        root / "ballots.csv",
        rows,
        "prompt pair a b model reverse choice reason counterpoint samples_a samples_b receipt".split(),
    )
    write_csv(
        root / "results.csv",
        [dict(c, **stats["clips"][c["id"]]) for c in data["clips"]],
        "prompt id name latest share wins ties losses unstable missing pairs old panel time cost video source events session".split(),
    )
    early = root / "early.json"
    shown = read(early) if early.is_file() else []
    for pair in data["pairs"]:
        if len(pair["votes"]) >= 2 and pair["id"] not in shown:
            shown.append(pair["id"])
    if shown:
        save(early, shown)
        data["early"] = shown
    template = (HERE / "review.html").read_text()
    if root.parent != DEFAULT.parent:
        for folder in ("local-005", "local-005-verified", "review-133435"):
            relative = os.path.relpath(BASE / folder, root)
            if not re.fullmatch(r"[./a-zA-Z0-9_-]+", relative):
                raise ValueError("Unexpected archive path")
            template = template.replace("../" + folder + "/", relative + "/")
    js = json.dumps(data, ensure_ascii=False, allow_nan=False).replace("<", r"\u003c")
    tmp = root / "report.tmp"
    tmp.write_text(template.replace("__BENCH_DATA__", js))
    tmp.replace(root / "index.html")
    if shown:
        (root / "early.html").write_text((root / "index.html").read_text())
    if link:
        archive_links(root)
    print(
        root / "index.html",
        len(rows),
        "votes,",
        stats["audits"],
        "audits,",
        stats["human"]["votes"],
        "human votes",
    )
    print(json.dumps(stats["order"]))
    return stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "action",
        choices=["prepare", "judge", "inspect", "human", "calibrate", "report"],
    )
    parser.add_argument("--out", type=Path, default=DEFAULT)
    parser.add_argument("--seed", type=int, default=43681)
    parser.add_argument("--model", default=MODEL)
    parser.add_argument("--jobs", type=int, default=6)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--prompts", type=int, nargs="+", choices=sorted(briefs()))
    parser.add_argument("--port", type=int, default=8743)
    parser.add_argument("--link-archives", action="store_true")
    parser.add_argument(
        "--results",
        type=Path,
        action="append",
        help="Optional input CSV(s) for prepare. Repeat to combine runs, oldest first.",
    )
    for option in ("reverse-order", "require-motion", "mute"):
        parser.add_argument(
            "--" + option, action="store_true", help="Always enabled in this protocol"
        )
    args = parser.parse_args()
    if args.jobs < 1 or (args.limit is not None and args.limit < 1):
        parser.error("Positive jobs and limit required")
    if args.results and args.action != "prepare":
        parser.error("--results belongs to prepare")
    if args.results and args.out.resolve() in (DEFAULT.resolve(), ARCHIVE.resolve()):
        parser.error("Use --out for a custom study to preserve the full benchmark")
    os.umask(0o077)
    root = args.out.resolve()
    if args.action == "prepare":
        if root == DEFAULT.resolve():
            from active_study import assemble

            assemble(root, args.seed)
        else:
            prepare(root, args.seed, args.results)
    elif args.action == "human":
        serve(root, args.port)
    else:
        if args.action in ("judge", "inspect"):
            import fcntl

            with (root / "judge.lock").open("a") as f:
                fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
                if args.action == "judge":
                    judge(root, args.model, args.jobs, args.limit, args.prompts)
                if args.model == MODEL and not args.limit and not args.prompts:
                    inspect_all(root, args.model, args.jobs)
                    inspect_all(root, args.model, args.jobs, art=True)
        stats = report(root, args.link_archives)
        if args.action == "calibrate":
            print(json.dumps(stats["calibration"], indent=2))


if __name__ == "__main__":
    main()
