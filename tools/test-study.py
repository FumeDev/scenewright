"""Focused tests for script diagnostics without a GPU, project or Node runtime."""
import json
from pathlib import Path
import sys
import subprocess
from tempfile import TemporaryDirectory


def main():
    sw = Path(sys.argv[1] if len(sys.argv) > 1 else "target/release/sw").resolve()
    with TemporaryDirectory() as directory:
        file = Path(directory, "sample.ts")
        data = file.with_suffix(".json")

        def study(source, *args, ok=True):
            file.write_text(source)
            p = subprocess.run(
                [sw, "study", file, "--json", *args],
                cwd=directory, capture_output=True, text=True,
            )
            assert (p.returncode == 0) == ok, (p.stdout, p.stderr)
            if not ok:
                return p.stderr
            assert p.stdout.startswith("{"), p.stdout
            result = json.loads(p.stdout)
            for msg in result["logs"]:
                assert "[script] " + msg in p.stderr
            return result

        row = study("""
import {reach} from "scenewright/contact";
const v = new Float32Array(2);
console.log("chain", {root:[0,0,0]});
export const study = (t:number) => {
  const arm = reach({root:[0,0,0],target:[.5+t,0,0],pole:[0,0,1],lengths:[.5,.5]});
  console.debug("gap",arm.error);
  v.set([t,arm.error]);
  return v;
};
""", "--at", "0,1,.25,1", "-o", data)
        assert row == json.loads(data.read_text())
        assert [e["time"] for e in row["samples"]] == [0, 1, .25, 1]
        assert [e["value"] for e in row["samples"]] == [[0, 0], [1, .5], [.25, 0], [1, .5]]
        assert len(row["logs"]) == 5 and row["logs"][0] == 'chain {"root":[0,0,0]}', row
        row = study("""
import {readText} from "scenewright";
const cycle:any = {};
cycle.self = cycle;
console.assert(false,"check");
console.warn(cycle, {n:Infinity,l:4n});
export const study = () => JSON.parse(readText("sample.json")).samples[1].value;
""")
        assert row["samples"] == [{"time": 0, "value": [1, .5]}]
        assert "Infinity" in row["logs"][1] and "unserializable" in row["logs"][1]
        assert study('console.table([1,"blue"]);') == {"logs": ['[1,"blue"]'], "samples": []}
        assert "export const study" in study("export const x=1", ok=False)
        assert "export const study" in study("export const study=1", ok=False)
        assert "study(2) returned NaN" in study("export const study=(t:number)=>({x:0/(t-2)})", "--at", "1,2", ok=False)
        assert "synchronous" in study("export const study=async()=>0", ok=False)
        assert "samples.json" in study("console.log(1)", "-o", file, ok=False)
        print("study passed — JSON, stderr, snapshots, reload, log-only scripts and failure cases")


if __name__ == "__main__":
    main()
