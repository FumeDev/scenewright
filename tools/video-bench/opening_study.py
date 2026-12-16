"""Post-hoc visual-only test. Only first five seconds of each perfume entry."""

import subprocess
from preference_media import ARCHIVE, read, sha
from preference_judge import freeze
import preference_integrity as pi

PROMPT = """Use native video_read over all five seconds at 12 fps or higher, at 360x640 or better. Review only the visual taste and motion design of this anonymous silent opening for a luxury fragrance ad. The clip ends deliberately before the product shot. No narrative, shot list, required camera direction, camera travel or physical plausibility is being graded here.
In each third describe the movement relative to the viewer, then evaluate (1) flow, easing, smoothness of individual paths and the ensemble (2) visual design of the forms in motion, variation of line weight, silhouette, density, contrast and negative space (3) sophistication of the composition, restraint and visual rhythm. Does a specific shape or transition look cheap, awkward or generic? What makes it refined? Neither maximal drama nor minimalism earns automatic credit. A static viewpoint, graphic abstraction or any particular orientation is equally eligible. Avoid inferring missing requirements. Cite what is visible before scoring.
1 distracting, 2 crude, 3 competent but generic, 4 refined and intentional, 5 outstanding commercial craft. Return JSON only {"checks":{"opening":{"observation":"...","score":3},"development":{"observation":"...","score":3},"payoff":{"observation":"...","score":3}}}."""


def prepare():
    root = ARCHIVE / "openings"
    (root / "media").mkdir(parents=True, exist_ok=True)
    data = read(ARCHIVE / "manifest.json")
    clips = []
    for c in data["clips"]:
        if c["prompt"] != 6:
            continue
        src = ARCHIVE / c["muted"]
        assert sha(src) == c["muted_sha256"]
        dest = root / c["muted"]
        if not dest.exists():
            subprocess.run(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-i",
                    str(src),
                    "-t",
                    "5",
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
                id=c["id"],
                prompt=6,
                muted=c["muted"],
                duration=5.0,
                muted_sha256=sha(dest),
                source_hash=c["muted_sha256"],
            )
        )
    freeze(
        root / "manifest.json",
        dict(
            seed=data["seed"],
            clips=clips,
            briefs=[dict(id=6, brief="Visual taste only.")],
        ),
    )
    return root


if __name__ == "__main__":
    pi.ART = PROMPT
    pi.inspect_all(prepare(), jobs=6, art=True)
