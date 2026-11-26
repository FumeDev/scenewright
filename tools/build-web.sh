#!/bin/sh
# Build the engine for the browser: Rust → WebAssembly → the JavaScript that loads it.
#   needs: rustup target add wasm32-unknown-unknown
#          cargo install wasm-bindgen-cli --version 0.2.130 --locked --root .tools
# Then serve the project folder over HTTP and open
#   /crates/web/www/index.html?script=examples/flag.ts
set -e
cd "$(dirname "$0")/.."
cargo build --release --target wasm32-unknown-unknown -p scenewright-web
.tools/bin/wasm-bindgen --target web --no-typescript --out-dir crates/web/www/pkg target/wasm32-unknown-unknown/release/scenewright_web.wasm
ls -l crates/web/www/pkg
