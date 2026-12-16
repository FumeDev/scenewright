#!/usr/bin/env bash
# Build-time smoke checks and provenance. No API keys or network required.
set -euo pipefail
export LC_ALL=C
skills=/home/filmmaker/.agents/skills
install -d "$skills"
cp -R /opt/sw/skills/scenewright "$skills/"
find "$skills" -type f -exec sha256sum {} + | sort >/root/skills.sha256
test -x /usr/local/bin/sandbox-api
# Keep test renders and Codex's temporary launchers out of the runtime layer.
# An inherited launcher directory cannot be renamed across overlay filesystems.
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
chmod 755 "$scratch"
install -d "$scratch/root"
install -d -o filmmaker -g filmmaker "$scratch/film"
CODEX_HOME="$scratch/root" codex --version | grep -F 0.177.4
runuser -u filmmaker -- bash -euc '
  cd "$1"
  export CODEX_HOME="$PWD/codex" XDG_CACHE_HOME="$PWD/cache"
  mkdir -p "$CODEX_HOME"
  test -r "$HOME/.agents/skills/scenewright/SKILL.md"
  test -s "$HOME/.agents/skills/scenewright/references/SW_AGENT_GUIDE.md"
  test -w /work
  codex --version
  ffmpeg -version
  ffprobe -version
  for demo in weave probe relations gesture cord cinch pleat turning relief sitter parade decant mosaic caustic studio-step atrium banner flex stride thread relay flock atelier cape handle reeve parcel arcade crank swatch hem buoy hold strand fold carve; do sw verify "/opt/sw/examples/$demo.ts" --json; done
  sw check /opt/sw/examples/author.ts --strict --json
  sw new rig.scene.json
  sw do rig.scene.json -f /opt/sw/examples/scenes/rig.ops.json
  sw direct rig.scene.json -f /opt/sw/examples/scenes/direct.json --lighting keep --strict -o edits.json
  sw do rig.scene.json -f edits.json
  sw frame /opt/sw/examples/first.ts --at 1 -o smoke.png
  test -s smoke.png
' smoke "$scratch/film"
# Hash the delivered runtime, including the executable actually selected by
# each wrapper, the skill the agent will read and the exact harness.
dpkg-query -W -f='${binary:Package} ${Version}\n' > /opt/sw/debian-runtime.txt
find -L /opt/sw/{bin,native,shared,lib,fonts,typescript,examples,skills} \
    /opt/sw/{GUIDE.md,SW_AGENT_GUIDE.md,fonts.conf,lavapipe.json,debian-runtime.txt,qualify.sh} \
    "$skills" /root/worker.py /root/skills.sha256 \
    /usr/local/bin/{sandbox-api,node,codex} /usr/local/lib/node_modules/@openai \
    -type f -print0 | sort -z | xargs -0 sha256sum > /opt/sw/runtime.sha256
sha256sum /opt/sw/runtime.sha256 | cut -d' ' -f1 > /opt/sw/runtime.digest
cat /opt/sw/runtime.digest
