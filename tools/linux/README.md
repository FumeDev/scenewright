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

## Build a local benchmark image

From the repository root, use Docker with BuildKit and Linux amd64 support. The commands below build, smoke-test and inspect the image locally. They use no credentials, publish nothing and start no cloud jobs. Docker needs network access to pull the base images and build dependencies. On Apple Silicon, enable amd64 emulation or use a native amd64 builder for faster Rust compilation.

```sh
docker build --platform linux/amd64 -f tools/linux/Dockerfile -t scenewright-bench:local .
docker run --platform linux/amd64 --rm --network none --entrypoint bash scenewright-bench:local -ec '
  sha256sum --strict --quiet -c /opt/sw/runtime.sha256
  runuser -u filmmaker -- sw direct --help
  runuser -u filmmaker -- ffmpeg -version
  cat /opt/sw/runtime.digest
'
```

The builder uses the checked-out files, including local edits, and the Linux bundle above. Dockerfile.dockerignore restricts the build context. Keep credentials, generated files and unrelated data out of the allowed source directories. The runtime includes software Vulkan, FFmpeg, the TypeScript checker, native examples, the official skill and guide, Codex CLI 0.177.4 and the same worker as the benchmark launcher. It follows the [Blaxel sandbox image format](https://docs.blaxel.ai/Sandboxes/Templates) and uses the sandbox API as the entry point.

The Dockerfile pins amd64 base manifests, Rust, TypeScript and Codex. Cargo uses the lockfile. Debian updates and transitive package resolution can still change outputs. The build records installed package versions and hashes the actual runtime files in `/opt/sw/runtime.sha256`. Its SHA-256 is the expected `/opt/sw/runtime.digest` for a prebuilt benchmark. This fingerprint is distinct from a Docker image ID and a Linux bundle checksum. Keep the digest from your trusted build together with the matching Blaxel image ID. The [benchmark launcher](../video-bench/README.md) requires both for prebuilt runs.
