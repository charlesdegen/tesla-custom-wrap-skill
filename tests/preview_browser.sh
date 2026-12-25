#!/usr/bin/env bash
# Requires cached templates, the installed CLI, Chrome and playwright-core.
set -euo pipefail
out="$(mktemp -d)"
trap 'rm -rf -- "$out"' EXIT
template="$(tesla-wrap fetch --source templates --model modely-2025-premium)"
tesla-wrap data topo --template "$template" --seed 7 -o "$out/Contour.png"
tesla-wrap data waveform --template "$template" --seed 3 -o "$out/Pulse.png"
tesla-wrap preview3d --wrap "$out/Contour.png" --template "$template" -o "$out/CDN.html"
tesla-wrap preview3d --wrap "$out/Contour.png" --template "$template" -o "$out/Offline.html" --vendor-three
node tests/preview_browser.cjs "$out"
