// TESLA_MESH_DIR=/path/to/models node tests/flight_junctions.mjs BEFORE_DIRECTORY AFTER_DIRECTORY
// Both roots contain spacex-{scene}/{slug}.png from spacex_browser.cjs. Absolute
// RGB differences on real photos include legitimate detail. Compare the same
// locations in both releases, independently of the exact joins in export_pairs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { eachSurface } from "./surfaces.mjs";
import { muralZones } from "../pages/mural.js";
import { tilePartners } from "../pages/surface.js";

const roots = process.argv.slice(2);
assert.equal(roots.length, 2, "Supply both BEFORE_DIRECTORY and AFTER_DIRECTORY");
const scenes = ["starship", "mechazilla", "falcon", "dragon", "starbase", "mars"];

function junctions(surface, size) {
  const { positions: p, normals: n, indices, panelIds, mask } = surface;
  const zone = muralZones(surface, size);
  const peer = tilePartners(surface, size.z);
  const w = mask.width,
    gap = size.z * 0.005;
  function distance(i, j) {
    const a = 3 * i,
      b = 3 * j;
    const x = p[a] - p[b],
      y = p[a + 1] - p[b + 1],
      z = p[a + 2] - p[b + 2];
    const d = x * x + y * y + z * z;
    if (d > gap * gap || n[a] * n[b] + n[a + 1] * n[b + 1] + n[a + 2] * n[b + 2] < 0.86) return Infinity;
    // Reject offset, parallel surfaces, e.g. a fold behind an outer skin.
    const depth = x * (n[a] + n[b]) + y * (n[a + 1] + n[b + 1]) + z * (n[a + 2] + n[b + 2]);
    return depth * depth <= d ? d : Infinity;
  }

  // Flood native mesh islands without bleed. Inspect the texel just inside a
  // registered join: its neighbor can already belong to another projection.
  const island = new Uint32Array(panelIds.length);
  const queue = new Uint32Array(indices.length);
  const offsets = [-1, 1, -w, w],
    switches = [],
    boundary = [];
  let label = 0;
  for (const start of indices) {
    if (!panelIds[start] || island[start]) continue;
    island[start] = ++label;
    queue[0] = start;
    let count = 1;
    const first = boundary.length;
    for (let k = 0; k < count; k++) {
      const i = queue[k];
      let edge = false;
      for (const step of offsets) {
        const j = i + step;
        if (panelIds[i] !== panelIds[j] || Math.abs((i % w) - (j % w)) > 1) {
          edge = true;
          continue;
        }
        if (i < j && zone[i] !== zone[j] && Number.isFinite(distance(i, j))) switches.push(i, j);
        if (island[j]) continue;
        island[j] = label;
        queue[count++] = j;
      }
      if (edge && Math.abs(p[3 * i + 2]) > 0.2 * size.z) boundary.push(i);
    }
    if (count < 4) boundary.length = first;
  }

  // Search in XYZ, not packed atlas space. Compare the nearest eligible
  // neighbor from each boundary sample, counting reciprocal hits only once.
  const grid = new Map(),
    edges = [],
    bins = [];
  for (let dz = -1; dz <= 1; dz++)
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) bins.push(dx + 1024 * dy + 1048576 * dz);
  const bin = (i) =>
    Math.floor(p[3 * i] / gap) +
    1024 * Math.floor(p[3 * i + 1] / gap) +
    1048576 * Math.floor(p[3 * i + 2] / gap);
  for (const i of boundary) {
    const key = bin(i);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  }
  const closest = new Map();
  for (const i of boundary) {
    let best = Infinity;
    const key = bin(i);
    for (const offset of bins) {
      const candidates = grid.get(key + offset);
      if (!candidates) continue;
      for (const j of candidates) {
        if (island[i] === island[j] || peer[i] === j + 1) continue;
        const d = distance(i, j);
        if (d < best) {
          best = d;
          closest.set(i, j);
        }
      }
    }
  }
  for (const [i, j] of closest) if (i < j || closest.get(j) !== i) edges.push(i, j);
  return { switches, edges };
}

// One Pillow process per vehicle. Validate full native dimensions and alpha
// before reading only the paired RGB samples from each of the twelve PNGs.
function measure(slug, mask, pairs) {
  const files = roots.flatMap((root) => scenes.map((s) => resolve(root, "spacex-" + s, slug + ".png")));
  const alpha = mask.data.filter((_, i) => i % 4 === 3);
  const digest = createHash("sha256").update(alpha).digest("hex");
  const bytes = execFileSync(
    process.env.PYTHON || "python3",
    [
      "-c",
      `import hashlib, json, sys
from PIL import Image
w, h, digest, indices = json.load(sys.stdin)
locations = [(i % w, i // w) for i in indices]
for file in sys.argv[1:]:
    with Image.open(file, formats=["PNG"]) as img:
        rgba = img.convert("RGBA")
        if img.size != (w, h) or hashlib.sha256(rgba.getchannel("A").tobytes()).hexdigest() != digest:
            raise ValueError(f"Native template mismatch: {file}")
        px = rgba.load()
        output = bytearray()
        for i in range(0, len(locations), 2):
            a, b = px[locations[i]], px[locations[i + 1]]
            output.append(max(abs(a[k] - b[k]) for k in range(3)))
        sys.stdout.buffer.write(output)`,
      ...files,
    ],
    {
      input: JSON.stringify([mask.width, mask.height, digest, pairs]),
      maxBuffer: 1 + (files.length * pairs.length) / 2,
    },
  );
  assert.equal(bytes.length, (files.length * pairs.length) / 2);
  return bytes;
}

const histogram = () => [new Uint32Array(256), new Uint32Array(256)];
const totals = { switches: histogram(), edges: histogram() };
function report(slug, group, hist) {
  const count = hist[0].reduce((sum, n) => sum + n, 0);
  const stats = hist.flatMap((bins) => {
    let cumulative = 0;
    const p95 = bins.findIndex((n) => (cumulative += n) >= count * 0.95);
    const sum = bins.reduce((s, n, i) => s + i * n, 0);
    return count ? [p95, (sum / count).toFixed(2)] : ["", ""];
  });
  console.log([slug, group, count, ...stats].join(","));
}

console.log("vehicle,group,observations,before_p95,before_mean,after_p95,after_mean");
await eachSurface((slug, surface, size) => {
  const { switches, edges } = junctions(surface, size);
  const bytes = measure(slug, surface.mask, switches.concat(edges));
  const stride = (switches.length + edges.length) / 2;
  for (const [group, start, end] of [
    ["switches", 0, switches.length / 2],
    ["edges", switches.length / 2, stride],
  ]) {
    const hist = histogram();
    for (let f = 0; f < 2 * scenes.length; f++) {
      const side = Math.floor(f / scenes.length);
      for (let i = start; i < end; i++) {
        const jump = bytes[f * stride + i];
        hist[side][jump]++;
        totals[group][side][jump]++;
      }
    }
    report(slug, group, hist);
  }
});
for (const [group, hist] of Object.entries(totals)) {
  assert.ok(hist[0].some(Boolean), "No observations for " + group);
  report("ALL", group, hist);
}
