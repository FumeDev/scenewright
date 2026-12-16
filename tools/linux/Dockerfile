# syntax=docker/dockerfile:1
# Build from the repository root with --platform linux/amd64. Keep the
# sandbox API, compiler and Debian Node image pinned to amd64 manifests.
FROM ghcr.io/blaxel-ai/sandbox@sha256:ee1255fa3a4f8280d7028c380a00fc896e5c7cf208534160773dc78a0e5e07eb AS blaxel
FROM node:22-bookworm-slim@sha256:7d44e1134e45410e9d513b5b0ca605e0d5b2140eee40fcf77e85f3dded87e4ce AS node
FROM rust:1.93.0-bookworm@sha256:7274e0edb5b47eda8053b350ebf3d489f7e0f65d2d7e77b16076299c7c047c28 AS builder

ENV CARGO_BUILD_JOBS=3 DEBIAN_FRONTEND=noninteractive
RUN apt-get update -qq && apt-get install -y --no-install-recommends \
    build-essential pkg-config libfontconfig1-dev python3 ffmpeg fonts-dejavu-core \
    libvulkan1 mesa-vulkan-drivers
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules/npm/ /usr/local/lib/node_modules/npm/
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm
WORKDIR /src
COPY Cargo.toml Cargo.lock LICENSE GUIDE.md SW_AGENT_GUIDE.md ./
COPY crates/ crates/
COPY tools/sw_import.py tools/sw_autorig.py tools/sw_assets.py tools/
COPY lib/ lib/
COPY examples/ examples/
COPY npm/skills/scenewright/ npm/skills/scenewright/
COPY npm/notices/ npm/notices/
COPY tools/linux/ tools/linux/
COPY tools/test-contacts.py tools/
# Keep the release build cache available to local rebuilds without putting
# the compiler, source tree or intermediate archives in the sandbox.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    bash tools/linux/build.sh && \
    cargo test --release --locked -p scenewright --lib scene::direct && \
    cd out && sha256sum -c scenewright-linux-x64.tar.gz.sha256 && \
    tar xzf scenewright-linux-x64.tar.gz

FROM node AS runtime
ENV SW_LIB=/opt/sw/lib PATH=/opt/sw/bin:${PATH}
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates curl git python3 passwd util-linux tar gzip xz-utils && \
    npm install -g --no-audit --no-fund @openai/codex@0.177.4 && \
    useradd -m filmmaker && install -d -o filmmaker -g filmmaker /work
COPY --from=blaxel /sandbox-api /usr/local/bin/sandbox-api
COPY --from=builder /src/out/scenewright/ /opt/sw/
COPY tools/video-bench/worker.py /root/worker.py
COPY tools/linux/qualify.sh /opt/sw/qualify.sh
RUN bash /opt/sw/qualify.sh
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/sandbox-api"]
CMD []
