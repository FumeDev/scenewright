set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
cat /etc/os-release
df -h /
nproc
node -v
apt-get update -qq
apt-get install -y -qq --no-install-recommends ca-certificates curl python3 python3-venv ffmpeg git fonts-dejavu-core xz-utils mesa-vulkan-drivers libvulkan1
npm install -g @openai/codex@0.177.4
codex --version
useradd -m filmmaker
mkdir /work
chown filmmaker /work
case "$1" in
scenewright)
 cd /opt
 mkdir sw
 if test -f /tmp/sw.sha256; then
   cat /tmp/sw-part-* > /tmp/sw-bundle.tgz
   sha256sum -c /tmp/sw.sha256
   tar xzf /tmp/sw-bundle.tgz --strip-components=1 -C sw
   ln -s /opt/sw/bin/sw /usr/local/bin/sw
   cd sw
 else
   tar xzf /tmp/sw.tgz -C sw
   cd sw
   npm install -g typescript@7.0.2
   apt-get install -y -qq --no-install-recommends build-essential pkg-config libfontconfig1-dev
   curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal
   . "$HOME/.cargo/env"
   cargo build --release --locked -p sw -j 3
   install target/release/sw /usr/local/bin/sw
   cargo clean
 fi
 sw --version
 sha256sum /usr/local/bin/sw
 sw frame examples/first.ts --at 1 -o /tmp/check.png
 test -s /tmp/check.png
 ;;
hyperframes)
 apt-get install -y -qq --no-install-recommends chromium
 npm install -g hyperframes@0.10.44
 hyperframes --version
 ;;
blender)
 apt-get install -y -qq --no-install-recommends blender xvfb xauth python3-requests
 python3 -m venv /opt/mcp
 /opt/mcp/bin/pip install mcp-for-blender==2.6.4
 curl -fsSL https://raw.githubusercontent.com/ahujasid/mcp-for-blender/72ead2e4e61649ca4ce8ff6f7b43bc212f3bbee1/addon.py -o /opt/addon.py
 echo '30dfa80e5d05d010fd052dff472ab51c90125ef80dca39c1720b948c00ca29f9  /opt/addon.py' | sha256sum -c -
 blender --version
 ;;
esac

skills=/home/filmmaker/.agents/skills
mkdir -p "$skills"
case "$1" in
scenewright)
 # The repository guide symlink would point outside the installed skill.
 if test -f /tmp/sw.sha256; then
   cp -R /opt/sw/skills/scenewright "$skills/"
 else
   cp -RL /opt/sw/npm/skills/scenewright "$skills/"
 fi
 runuser -u filmmaker -- test -s "$skills/scenewright/references/SW_AGENT_GUIDE.md"
 ;;
hyperframes)
 revision=19db8369701cc790eafd6a3656f83f98df1446cd
 git init -q /opt/hf
 git -C /opt/hf remote add origin https://github.com/heygen-com/hyperframes.git
 git -C /opt/hf sparse-checkout set skills
 git -C /opt/hf fetch --depth=1 --filter=blob:none origin "$revision"
 git -C /opt/hf checkout --detach "$revision"
 for skill in /opt/hf/skills/*; do
    if test -f "$skill/SKILL.md"; then cp -R "$skill" "$skills/"; fi
 done
 ;;
blender)
 revision=72ead2e4e61649ca4ce8ff6f7b43bc212f3bbee1
 mkdir -p "$skills/blender/guides"
 for guide in animation bpy level-design materials retopology rigging scene; do
    curl --retry 3 -fsSL "https://raw.githubusercontent.com/ahujasid/mcp-for-blender/$revision/src/blender_mcp/guides/$guide.md" -o "$skills/blender/guides/$guide.md"
 done
 cat > "$skills/blender/SKILL.md" <<'GUIDES'
---
name: blender
description: Use the MCP for Blender project's guides when creating videos with Blender MCP.
---
# Blender MCP guide index
This benchmark adapter points to the project's original guides. Read the relevant files relative to this directory.
- [Scene](guides/scene.md)
- [Python API](guides/bpy.md)
- [Animation](guides/animation.md)
- [Materials](guides/materials.md)
- [Rigging](guides/rigging.md)
- [Level design](guides/level-design.md)
- [Retopology](guides/retopology.md)
GUIDES
 ;;
esac
runuser -u filmmaker -- test -r "$skills/$1/SKILL.md"
find "$skills" -type f -exec sha256sum {} + | sort >/root/skills.sha256
