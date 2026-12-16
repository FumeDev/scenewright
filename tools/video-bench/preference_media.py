"""Build the local, frozen study from the benchmark's delivered MP4s."""

import csv
import hashlib
import itertools
import json
import os
import random
import subprocess as sp
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parents[1] / "out/video-bench"
ARCHIVE = BASE / "preference-v1"
DEFAULT = BASE / "active"
ACTIVE_BATCHES = ("knot-005", "frontier-005", "challenges-005")
BATCHES = {
    "20261214-131744": 3,
    "20261214-133435": 3,
    "domino-004": 4,
    "remaining-004": 4,
    "local-005": 5,
    "local-005-verified": 6,
}
LABELS = {
    3: "SceneWright 0.0.3",
    4: "SceneWright 0.0.4",
    5: "SceneWright 0.0.5-dev · initial",
    6: "SceneWright 0.0.5-dev · verified",
}
AUDIO = (
    "and synchronized impact sounds",
    "and precise mechanical sound design",
    "and realistic engine audio",
    " and synchronized sound design",
    "and satisfying synchronized mechanical audio",
)


def digest(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True).encode()).hexdigest()


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
    tmp.replace(path)


def read(p):
    return json.loads(p.read_text())


def briefs():
    from run import prompt_entries

    result = {}
    for i, (title, body) in prompt_entries().items():
        visual = body
        for audio in AUDIO:
            visual = visual.replace(", " + audio, "").replace(audio, "")
        result[i] = dict(id=i, title=title, brief=visual, loop=i == 8, original=body)
    return result


def probe(path):
    return json.loads(
        sp.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type,duration,width,height,avg_frame_rate,nb_frames",
                "-of",
                "json",
                path,
            ]
        )
    )["streams"]


def stream(path):
    return (
        sp.check_output(
            [
                "ffmpeg",
                "-v",
                "error",
                "-i",
                path,
                "-map",
                "0:v:0",
                "-c:v",
                "copy",
                "-f",
                "hash",
                "-",
            ]
        )
        .decode()
        .strip()
    )


def indexed_jobs(results):
    """Union repeatable CSV inputs. Paths resolve relative to their source CSV."""
    jobs = {}
    for order, table in enumerate(results, 7):
        table = table.resolve()
        with table.open() as fh:
            for row in csv.DictReader(fh):
                if row.get("status", "ok") != "ok":
                    continue
                raw = row.get("path") or row.get("video")
                if not raw:
                    raise ValueError(f"{table} needs path or video")
                folder = (table.parent / raw).resolve()
                if folder.suffix == ".mp4":
                    folder = folder.parent
                if not (folder / "video.mp4").exists():
                    raise ValueError(f"Missing delivery {folder}")
                batch = BATCHES.get(folder.parent.name, order)
                name = LABELS.get(batch) or row.get("engine") or folder.parent.name
                jobs[folder] = (batch, name)
    return jobs


def asset_brief(text):
    old = "All character geometry, clothing, motion and environmental assets must be created procedurally. No downloaded character models, garments or motion-capture data."
    if text.count(old) != 1:
        raise ValueError("Unrecognized garment brief")
    return text.replace(
        old,
        "Public 3D models, textures, garments, environment maps and animation data are allowed.",
    )


def prepare(root, seed=43681, results=None, *, single=False, public_assets=False):
    root = root.resolve()
    b = briefs()
    if public_assets:
        if not single or not results:
            raise ValueError(
                "Keep the public asset trial separate from the main ranking"
            )
        for key in ("brief", "original"):
            b[20][key] = asset_brief(b[20][key])
    (root / "media").mkdir(exist_ok=True, parents=True)
    jobs = (
        indexed_jobs(results)
        if results
        else {
            p.parent: (7, "SceneWright 0.0.5")
            for folder in ACTIVE_BATCHES
            for p in (BASE / folder).glob("??-*/video.mp4")
        }
    )
    dirs = sorted(p for p in jobs if read(p / "result.json")["prompt"] in b)

    def one(p):
        r = read(p / "result.json")
        i = r["prompt"]
        if (
            r["status"] != "ok"
            or (p / "prompt.txt").read_text().split("Assigned engine:")[0].strip()
            != b[i]["original"]
        ):
            raise ValueError(f"Unmatched brief or incomplete job {p}")
        batch, sw_label = jobs[p]
        engine = {"scenewright": "sw"}.get(r["tool"], r["tool"])
        name = {
            "blender": "Blender MCP",
            "hyperframes": "HyperFrames",
            "sw": sw_label,
        }[engine]
        src = p / "video.mp4"
        src_hash = sha(src)
        cid = digest([seed, src_hash, p.parent.name, p.name])[:16]
        muted = root / "media" / f"{cid}.mp4"
        poster = muted.with_suffix(".jpg")
        if not muted.exists():
            tmp = muted.with_suffix(".tmp.mp4")
            sp.run(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-i",
                    src,
                    "-map",
                    "0:v:0",
                    "-c:v",
                    "copy",
                    "-map_metadata",
                    "-1",
                    "-map_chapters",
                    "-1",
                    "-movflags",
                    "+faststart",
                    "-y",
                    tmp,
                ],
                check=True,
            )
            tmp.replace(muted)
        desc = probe(muted)
        if (
            len(desc) != 1
            or desc[0]["codec_type"] != "video"
            or stream(src) != stream(muted)
        ):
            raise ValueError(f"Video integrity failed: {p}")
        meta = desc[0]
        duration = float(meta["duration"])
        if not poster.exists():
            sp.run(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-ss",
                    str(duration * 0.55),
                    "-i",
                    muted,
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=270:-2",
                    "-q:v",
                    "3",
                    "-y",
                    poster,
                ],
                check=True,
            )

        files = {
            k: os.path.relpath(p / f, root)
            for k, f in [
                ("events", "events.jsonl"),
                ("session", "session.tar.gz"),
                ("source", "source.tar.gz"),
                ("video", "video.mp4"),
            ]
        }
        return dict(
            id=cid,
            prompt=i,
            name=name,
            engine=engine,
            batch=batch,
            scores={},
            old=None,
            panel=None,
            sha256=src_hash,
            muted_sha256=sha(muted),
            muted=str(muted.relative_to(root)),
            poster=str(poster.relative_to(root)),
            time=r["wall_seconds"],
            cost=r["estimated_usd"],
            duration=duration,
            metadata=meta,
            **files,
        )

    with ThreadPoolExecutor(4) as pool:
        clips = list(pool.map(one, dirs))
    if not clips:
        raise ValueError("No active benchmark clips")
    rng = random.Random(seed)
    pairs = []
    for i in sorted(b):
        group = [c for c in clips if c["prompt"] == i]
        if not group:
            continue
        by_name = {(c["engine"], c["name"]) for c in group}
        if len(by_name) != len(group) or (len(group) < 2 and not single):
            raise ValueError(f"Brief {i} needs at least two uniquely named entries")
        latest = max(
            (c["batch"] for c in group if c["engine"] == "sw" and c["batch"] != 5),
            default=5,
        )
        for c in group:
            c["latest"] = c["engine"] != "sw" or c["batch"] == latest
        rng.shuffle(group)
        for x, y in itertools.combinations(group, 2):
            if rng.getrandbits(1):
                x, y = y, x
            pairs.append(
                dict(id=digest([x["id"], y["id"]])[:14], prompt=i, a=x["id"], b=y["id"])
            )
    for item in b.values():
        item.pop("original")
    selected = [v for k, v in b.items() if any(c["prompt"] == k for c in clips)]
    result = dict(seed=seed, briefs=selected, clips=clips, pairs=pairs)
    path = root / "manifest.json"
    if path.exists() and read(path) != result:
        raise ValueError("Frozen study differs. Use a new output directory.")
    save(path, result)
    print(len(clips), "videos,", len(pairs), "pairs,", len(selected), "briefs")
