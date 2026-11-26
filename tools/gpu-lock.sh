#!/bin/sh
# Run a GPU-heavy command (a path-traced render) only when no other is running.
# Several path-traced renders sharing the GPU crawl, and long GPU jobs together have hung this Mac.
#   tools/gpu-lock.sh sw frame film.ts --at 1 --scale 0.5 -o out/look.png
LOCK="${TMPDIR:-/tmp}/scenewright-gpu.lock"
while ! mkdir "$LOCK" 2>/dev/null; do
  # A lock left by a process that is gone is stale.
  if [ -f "$LOCK/pid" ] && ! kill -0 "$(cat "$LOCK/pid")" 2>/dev/null; then rm -rf "$LOCK"; continue; fi
  sleep 3
done
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT INT TERM
"$@"
