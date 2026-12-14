#!/usr/bin/env bash
# Run from anywhere. Keep build intermediates outside the committed library.
set -euo pipefail
tools=$(cd "$(dirname "$0")" && pwd)
dest="$tools/../../lib/studies"
rev=1dd7db63d48a661fd8d94471dfb5574ec6803c52
work=$(mktemp -d)
echo "Shader build directory: $work"
cd "$work"
curl -fsSL "https://codeload.github.com/gokayfem/glsl-studies/tar.gz/$rev" |
  python3 -c '
import pathlib, shutil, sys, tarfile
with tarfile.open(fileobj=sys.stdin.buffer, mode="r|gz") as archive:
    for entry in archive:
        path = pathlib.Path(entry.name)
        if not entry.isfile() or path.is_absolute() or ".." in path.parts:
            continue
        if path.suffix == ".glsl" or path.name in {"README.md","LICENSE","THIRD_PARTY_NOTICES.md","credit.md"}:
            path.parent.mkdir(exist_ok=True, parents=True)
            with path.open("wb") as out:
                shutil.copyfileobj(archive.extractfile(entry), out)
'
npm install --prefix "$work" --ignore-scripts @webgpu/glslang@0.0.15
cargo build --release --locked --manifest-path "$tools/Cargo.toml"
compiler="$tools/target/release/import-studies"
python3 "$tools/prepare.py"
"$compiler" src/*.frag > fallback.txt
# Some GLSL declarations and overloads require the glslang frontend.
if [ -s fallback.txt ]; then
  awk '{print $1}' fallback.txt | NODE_PATH="$work/node_modules" xargs node "$tools/fallback.cjs"
  "$compiler" src/*.spv > failures.txt
  if [ -s failures.txt ]; then cat failures.txt >&2; exit 1; fi
fi
test "$(find src -name '*.frag.wgsl' | wc -l)" -eq 1000
python3 "$tools/pack.py"
python3 "$tools/functions.py"
cp "glsl-studies-$rev"/{LICENSE,credit.md,THIRD_PARTY_NOTICES.md} "$dest/"
