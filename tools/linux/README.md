# Linux x64 bundle

Extract the archive on x86-64 Debian 12 or a compatible glibc host with a POSIX shell and coreutils.

```sh
sha256sum -c scenewright-linux-x64.tar.gz.sha256
tar xzf scenewright-linux-x64.tar.gz
export PATH="$PWD/scenewright/bin:$PATH"
sw check scenewright/examples/agent-kit.ts --strict --json
sw render scenewright/examples/agent-kit.ts -o demo.mp4
```

Keep the extracted tree together. Copy the entire `skills/scenewright` folder to your agent's skills directory if needed. The wrappers supply the runtime libraries, DejaVu fonts, TypeScript compiler, FFmpeg and FFprobe. Without a detected GPU device, the wrapper selects Mesa lavapipe for software Vulkan. For a different driver set `VK_DRIVER_FILES` to its absolute ICD manifest path. To force software rendering set it to `$PWD/scenewright/lavapipe.json`. CPU rendering can be slow.

## Build from the checkout

Use a Debian 12 x64 builder with stable Rust, npm, Python 3, build-essential, pkg-config, libfontconfig1-dev, ffmpeg, fonts-dejavu-core, libvulkan1 and mesa-vulkan-drivers. Run `bash tools/linux/build.sh` from the root. The script runs a strict smoke test, then writes an archive and checksum to `out/`. Use `python3 tools/test-agent-workflow.py /absolute/path/to/scenewright/bin/sw` from the checkout for the extended test.

The bundle includes third-party software under its own terms. Review source distribution obligations for the selected Debian packages and Rust dependencies before public redistribution.
