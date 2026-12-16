#!/usr/bin/env bash
# Run from the checkout root on a Debian 12 x86-64 builder.
set -euo pipefail
test "$(uname -m)" = x86_64
cargo build --locked --release -p sw
mkdir -p out
stage=$(mktemp -d)
trap 'python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1])" "$stage"' EXIT
dest=$stage/scenewright
mkdir -p "$dest"/{bin,native,shared,fonts,skills,examples,notices}
install target/release/sw /usr/bin/ffmpeg /usr/bin/ffprobe "$dest/native/"
cp -R lib "$dest/"
cp -RL npm/skills/scenewright "$dest/skills/"
cp tools/linux/README.md LICENSE GUIDE.md SW_AGENT_GUIDE.md "$dest/"
mkdir -p "$dest/examples/scenes"
cp examples/scenes/{chain.ops.ts,surfaces.ops.ts,dominoes.ops.json,motion.ops.ts,mechanism.ops.ts,direct.json,rig.ops.json} "$dest/examples/scenes/"
cp examples/{first,agent-kit,author,hold,buoy,hem,swatch,crank,arcade,parcel,reeve,handle,cape,atelier,flock,relay,thread,stride,flex,banner,atrium,studio-step,caustic,mosaic,decant,parade,sitter,relief,turning,pleat,cinch,cord,gesture,relations,probe,weave,carve,fold,strand}.ts "$dest/examples/"
cp /usr/share/fonts/truetype/dejavu/*.ttf "$dest/fonts/"
cp tools/linux/sw "$dest/bin/sw"
chmod +x "$dest/bin/sw"
ln -s sw "$dest/bin/ffmpeg"
ln -s sw "$dest/bin/ffprobe"
npm install --prefix "$stage" --no-audit --no-fund --ignore-scripts @typescript/typescript-linux-x64@7.0.2
cp -R "$stage/node_modules/@typescript/typescript-linux-x64" "$dest/typescript"
ln -s ../typescript/lib/tsc "$dest/bin/tsc"
# Collect the runtime closure, including dlopen libraries, without replacing host glibc.
sys=/usr/lib/x86_64-linux-gnu
libs=("$sys/libvulkan_lvp.so" "$sys/libvulkan.so.1" "$sys/libfontconfig.so.1")
{
 printf '%s\n' "${libs[@]}"
 ldd "$dest"/native/* "${libs[@]}" | awk '$2=="=>" && $3~/^\// { print $3 }'
} | sort -u >"$stage/libs"
while read -r so; do
 case "${so##*/}" in
   libc.so.*|libm.so.*|libdl.so.*|libpthread.so.*|libresolv.so.*|librt.so.*|libutil.so.*|libmvec.so.*|libanl.so.*) continue;;
 esac
 cp -L "$so" "$dest/shared/"
done <"$stage/libs"
sed 's|/usr/lib/x86_64-linux-gnu/libvulkan_lvp.so|./shared/libvulkan_lvp.so|' /usr/share/vulkan/icd.d/lvp_icd.x86_64.json > "$dest/lavapipe.json"
cat >"$dest/fonts.conf" <<'XML'
<fontconfig>
  <dir prefix="relative">fonts</dir>
  <dir>/usr/share/fonts</dir>
  <dir prefix="xdg">fonts</dir>
  <cachedir prefix="xdg">fontconfig</cachedir>
</fontconfig>
XML
# Preserve source package and version information alongside copyright notices.
dpkg-query -W -f='${binary:Package} ${Version} ${source:Package}\n' > "$dest/notices/debian.txt"
for notice in /usr/share/doc/*/copyright; do
 pkg=$(basename "$(dirname "$notice")")
 test -f "$notice" || continue
 cp -L "$notice" "$dest/notices/$pkg.txt"
done
cargo metadata --locked --filter-platform x86_64-unknown-linux-gnu --format-version 1 | python3 tools/linux/notices.py "$dest/notices"
"$dest/bin/sw" check "$dest/examples/agent-kit.ts" --strict --json > "$stage/check.json"
python3 -c 'import json,sys; r=json.load(open(sys.argv[1])); assert r["ok"] and r["types"]=="ok"' "$stage/check.json"
python3 tools/test-contacts.py "$dest/bin/sw"
tar -C "$stage" -czf out/scenewright-linux-x64.tar.gz scenewright
(cd out && sha256sum scenewright-linux-x64.tar.gz > scenewright-linux-x64.tar.gz.sha256)
