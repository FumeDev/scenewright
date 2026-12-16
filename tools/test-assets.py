"""End-to-end, offline checks for the packaged sw assets command and TS runtime."""

import argparse
import json
import os
import runpy
import subprocess
import tempfile
from pathlib import Path

here = Path(__file__).resolve().parent
fixtures = runpy.run_path(str(here / "test-sw-import.py"))


def test(sw, gpu):
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        cache = root / "cache"
        library = root / "shared"
        project = root / "project"
        project.mkdir()
        env = {
            **os.environ,
            "SW_ASSET_OFFLINE": "1",
            "SW_ASSET_CACHE": str(cache),
            "SW_ASSET_LIBRARY": str(library),
        }

        def run(*command, fail=None):
            r = subprocess.run(
                [sw, *command], text=True, capture_output=True, cwd=project, env=env
            )
            if fail:
                assert r.returncode != 0 and fail in (r.stderr + r.stdout), (
                    r.stdout[-240:],
                    r.stderr[-420:],
                )
            else:
                assert r.returncode == 0, (r.stdout[-240:], r.stderr[-560:])
            return r.stdout

        def assets(*args, **opts):
            return run("assets", *args, **opts)

        fixture = fixtures["Tests"]("test_glb")
        fixture.setUp()
        try:
            fixture.glb()
            assets(
                "import",
                str(fixture.file),
                "--out",
                str(library / "model"),
                "--license",
                "CC0-1.0",
                "--author",
                "Local test fixture",
                "--title",
                "Moving sculpture",
                "--height",
                ".5",
            )
        finally:
            fixture.doCleanups()
        assert len(json.loads(assets("search", "sculpture", "--json"))) == 1
        assets("import", "1", "-o", "assets/sculpt")
        assets("import", "1", "-o", "assets/sculpt", fail="Destination exists")
        assets("import", "2", fail="Search before selecting")
        assets("search", "--provider", "polyhaven", fail="Not cached")
        (project / "swatch.png").write_bytes(fixtures["PNG"])
        assets("import", "swatch.png", "-o", "assets/paint")
        assets("verify", "assets", "--licenses", fail="provenance")
        assets("verify", "--geometry", "--materials")
        assets("verify", "assets/sculpt", "--licenses")
        (project / "film.ts").write_text("""
import {video} from "scenewright";
import {assets} from "scenewright/assets";
import {surfaces} from "scenewright/surfaces";
const p=assets.model("assets/sculpt","sample",{pose:(t,r)=>r.pose(t,{controls:{joint:[0,0,20*t]}})});
const m=assets.material("assets/paint",{woven:true});
const sc=surfaces({parts:[p],patches:{tile:{cells:[1,1],position:"swPlane(u,v,vec3f(0.,0.,-.4),vec3f(2.,0.,0.),vec3f(0.,2.,0.))",...m}}});
export const study=(t:number)=>({scale:p.scale,bones:p.rig.asset.skins[0].joints,at:p.socket("joint",t)});
export default video({duration:1,fps:10,size:[128,128]},()=>sc.render({camera:t=>({eye:[0,.4,2],aim:[0,.2,0],fov:45}),mapSize:128}));
""")
        proof = json.loads(run("study", "film.ts", "--at", "0,.5", "--json"))
        assert (
            len(proof["samples"]) == 2
            and len(proof["samples"][0]["value"]["bones"]) == 2
        )
        if gpu:
            run("frame", "film.ts", "--at", ".5", "-o", "still.png")
            assert (project / "still.png").read_bytes().startswith(b"\x89PNG")
        f = project / "assets/paint/color.png"
        f.write_bytes(b"broken")
        assets("verify", fail="Content changed")
        print(
            "Portable package, offline import, rig playback, provenance, tamper checks and"
            + (" Metal" if gpu else " CPU")
            + " passed"
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--sw", type=Path, default=here.parent / "target/release/sw")
    parser.add_argument("--gpu", action="store_true")
    a = parser.parse_args()
    test(a.sw.resolve(), a.gpu)
