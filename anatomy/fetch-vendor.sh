#!/bin/sh
# 手の検出に使う MediaPipe を vendor/ に取得する
set -eu
cd "$(dirname "$0")"; mkdir -p vendor
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
curl -fsSL https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.21.tgz | tar xz -C "$t"
cp "$t/package/vision_bundle.mjs" vendor/vision_bundle.js
cp "$t/package/wasm/vision_wasm_internal.js" "$t/package/wasm/vision_wasm_internal.wasm" vendor/
curl -fsSL -o vendor/hand_landmarker.task https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
