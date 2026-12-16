"""Supplemental multi-angle continuity study of the archived marble entries."""

import subprocess
from preference_media import ARCHIVE, read, sha
from preference_judge import freeze
import preference_integrity as pi

# Centers measured on 270x480 previews. Fixed within each excerpt.
CENTERS = {
    "728087e6ac9d30c3": ([36, 42, 40, 85, 70], 280),
    "c5a40586fc8bc774": ([190, 208, 229, 231, 208], 295),
    "40db37723bbb8820": ([103, 120, 79, 95, 92], 215),
    "0025121098d7ea24": ([184, 192, 220, 220, 212], 266),
    "9018a748b9199b24": ([187, 163, 176, 207, 205], 282),
    "59b4e51eb2fcb413": ([55, 68, 96, 87, 70], 275),
}
STARTS = [1, 5, 9, 13, 17]


def prepare():
    root = ARCHIVE / "lifts"
    (root / "media").mkdir(parents=True, exist_ok=True)
    data = read(ARCHIVE / "manifest.json")
    clips = []
    for c in data["clips"]:
        if c["prompt"] != 8:
            continue
        cid = c["id"]
        xs, y = CENTERS[cid]
        src = ARCHIVE / c["muted"]
        assert sha(src) == c["muted_sha256"]
        dest = root / c["muted"]
        filters = ["[0:v]split=5[a][b][c][d][e]"]
        for j, x, s in zip("abcde", xs, STARTS):
            filters.append(
                f"[{j}]trim=start={s}:end={s + 2},setpts=PTS-STARTPTS,crop=480:720:{max(0, min(600, x * 4 - 240))}:{4 * y - 360}[v{j}]"
            )
        filters.append("[va][vb][vc][vd][ve]concat=n=5:v=1:a=0[out]")
        if not dest.exists():
            subprocess.run(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-i",
                    str(src),
                    "-filter_complex",
                    ";".join(filters),
                    "-map",
                    "[out]",
                    "-an",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "14",
                    "-movflags",
                    "+faststart",
                    str(dest),
                ],
                check=True,
            )
        clips.append(
            dict(
                id=cid,
                prompt=8,
                muted=c["muted"],
                duration=10.0,
                muted_sha256=sha(dest),
                source_hash=c["muted_sha256"],
                filters=filters,
            )
        )
    freeze(
        root / "manifest.json",
        dict(
            seed=data["seed"],
            clips=clips,
            briefs=[
                dict(
                    id=8,
                    brief="Inspect only the elevator of this marble machine. Five independent cropped views, each 2 seconds. Cuts every 2 seconds are analytical. Ignore the edits and anything outside the crop.",
                )
            ],
        ),
    )
    return root


def configure():
    # Standalone process only. No influence on the main study.
    pi.CHECKS = {
        8: {
            "continuity": "Follow a single rigid step or carrier through pickup, rise, handoff and return. Does it keep its shape and have a plausible path? Describe visible geometry changes, support and contact. If obscured, say so."
        }
    }
    pi.FOCUS = {
        8: "Read all five views at 12 fps, especially the side angles. Distinguish translation behind a housing or rotation from scaling in open air. Identify strongest evidence for and against continuous transport. Do not assume either a hidden mechanism or a defect."
    }


if __name__ == "__main__":
    configure()
    pi.inspect_all(prepare(), jobs=6)
