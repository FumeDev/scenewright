#!/bin/bash
# Run on a Mac with Metal and FFmpeg, using the exact tarball intended for release.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p 'require("./npm/package.json").version')
testdir=$(mktemp -d)
echo "Testing in $testdir"
npm install --global --prefix "$testdir" --cache "$PWD/out/npm-cache" --no-audit --no-fund "$PWD/out/scenewright-$version.tgz"
cd "$testdir"
export PATH="$testdir/bin:$PATH"
test "$(sw --version)" = "sw $version"
scenewright skill install "$PWD/skills"
if sw skill install "$PWD/skills"; then exit 1; fi
diff -r "$(sw skill path)" skills/scenewright
python3 - <<'PY'
from pathlib import Path
import re
doc = Path("skills/scenewright/references/SW_AGENT_GUIDE.md").read_text()
blocks = re.findall(r'^<!-- sw-file ([A-Za-z0-9_./-]+) -->\n\n```(?:json|ts)\n(.*?)\n```$', doc, re.M|re.S)
assert len(dict(blocks)) == 28
for name in ("intro.ts", "01-study.ops.json"):
    Path(name).write_text(dict(blocks)[name])
PY
sw new study.scene.json
sw do study.scene.json -f 01-study.ops.json
sw describe study.scene.json > description.txt
grep -q plinth description.txt
sw studies --json > studies.json
sw studies --functions --json > functions.json
node -e 'const assert = require("node:assert/strict"); assert.equal(Object.keys(require("./studies.json")).length, 1000); assert.equal(Object.keys(require("./functions.json")).length, 263)'
examples="$(sw skill path)/../../examples"
for demo in weave probe relations gesture cord cinch pleat turning relief sitter parade decant mosaic caustic studio-step atrium banner flex stride thread relay flock atelier cape handle reeve parcel arcade crank swatch hem buoy hold strand fold carve; do sw verify "$examples/$demo.ts" --json; done
cp "$examples/study-grid.ts" .
sw check study-grid.ts
sw frame study-grid.ts --scale 0.5 --at 1.2 -o grid.png
test -s grid.png
sw new metal.scene.json
sw do metal.scene.json -f "$examples/scenes/study-finish.ops.ts"
sw check metal.scene.json
sw check intro.ts
sw view study.scene.json --looks front,right,top,persp --size 320x180 -o layout.png
test -s layout.png
sw render intro.ts -o intro.mp4
test "$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height,nb_frames -of csv=p=0 intro.mp4)" = 960,540,72
