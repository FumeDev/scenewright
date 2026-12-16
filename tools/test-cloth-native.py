"""Check the native constraint projector against portable JS on the same steps."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from time import perf_counter

SAMPLE = r"""
import {cloth} from "scenewright/cloth";
if (!__sw.clothProjector) throw Error("Need the embedded projector");
const solver = "$SOLVER";
const cases=[];
for(const tube of [false,true]){
  const cells=tube?[9,5]:[7,6];
  const shape=(u,v,theta=0)=>{
    const a=u*2*Math.PI+theta;
    return tube?[.09*Math.sin(a),.45-.4*v,.09*Math.cos(a)]:[(u-.5)*.36,.46-.47*v,.04*Math.sin(8*u)];
  };
  const sim=cloth({solver,duration:.5,fps:24,cells,wrap:tube,substeps:2,iterations:4,
    rest:(u,v)=>shape(u,v),floor:-.015,
    pin:(u,v,t)=>v===0?shape(u,v,t*.33):null,
    guide:{at:(u,v,t)=>v>.25?shape(u,v,t*.27):null,hz:1.3},
    bodies:t=>[{name:"first",a:[t*.21-.06,.15,.01],b:[-.026,.23,-.012],radius:.064},
               {a:[.1,.052,.04],radius:.04}],
    water:{level:(x,z,t)=>.13+.06*Math.cos(6*t-x),current:[.07,0,.1]},
    wind:(_,t)=>[.1,.1,.47+t],skin:.0041,settle:.025
  });
  cases.push(sim.bake);
}
// A folded band, an impossible pin and a swept obstacle test self-contact,
// persistent witnesses and recursive substeps without the wind controls.
cases.push(cloth({solver,duration:.125,fps:24,cells:[4,6],iterations:3,skin:.0015,
  rest:(u,v)=>[u*.4,v*.3,0],
  initial:(u,v)=>[u*.4,Math.abs(v-.5)*.3,.001*v],
  pin:(u,v)=>v===0||v===1?[u*.4,.15,.001*v]:null,
  floor:-.001,bodies:t=>[{a:[.2,.15,.057-1.2*t],radius:.024}]
}).bake);
export const study=()=>cases;
"""


def compare(a, b, path=""):
    if isinstance(a, dict):
        assert a.keys() == b.keys(), (path, a.keys(), b.keys())
        for k in a:
            compare(a[k], b[k], f"{path}.{k}")
    elif isinstance(a, list):
        assert len(a) == len(b), path
        for i, (x, y) in enumerate(zip(a, b)):
            compare(x, y, f"{path}[{i}]")
    elif isinstance(a, (float, int)):
        assert abs(a-b) < 1e-10, (path, a, b)
    else:
        assert a == b, (path, a, b)


def main():
    sw = Path(sys.argv[1] if len(sys.argv)>1 else "target/release/sw").resolve()
    with tempfile.TemporaryDirectory() as folder:
        scene = Path(folder, "band.ts")

        def run(mode):
            scene.write_text(SAMPLE.replace("$SOLVER", mode))
            start = perf_counter()
            p = subprocess.run([sw, "study", scene, "--json"], cwd=folder, capture_output=True, text=True)
            assert p.returncode == 0, p.stderr
            elapsed = perf_counter()-start
            return json.loads(p.stdout)["samples"][0]["value"], elapsed

        fast, a = run("auto")
        portable, b = run("portable")
        compare(fast, portable)
        assert max(c["worst"]["body"] for c in fast) > 0
        assert max(c["worst"]["self"] for c in fast) > 0
        print(f"Three cloth bakes agree. Native {a:.3f}s, portable {b:.3f}s, overall {b/a:.1f}x.")


if __name__ == "__main__":
    main()
