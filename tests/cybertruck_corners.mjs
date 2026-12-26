// TESLA_MESH_DIR=/path/to/models node tests/cybertruck_corners.mjs BEFORE_DIRECTORY AFTER_DIRECTORY
// Compare spacex-{scene}/cybertruck.png from two spacex_browser.cjs runs.
// Each sample is a max-channel RGB difference at fixed texels. Real detail
// also changes across these short distances, so color is diagnostic only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { Vector3 } from "../dist/pages/vendor/three.module.js";
import { eachSurface } from "./surfaces.mjs";

const roots = process.argv.slice(2);
assert.equal(roots.length, 2, "Supply both BEFORE_DIRECTORY and AFTER_DIRECTORY");
const scenes = ["starship", "mechazilla", "falcon", "dragon", "starbase", "mars"];

function corners({ positions, normals, indices, panelIds, mask }, size) {
  const w = mask.width;
  const flanks = [],
    ends = [];
  for (const i of indices) {
    const id = panelIds[i];
    if (!id || Math.abs(positions[3 * i]) < 0.3 * size.x || Math.abs(positions[3 * i + 2]) < 0.36 * size.z)
      continue;
    // Require a native boundary and a supporting 2x2 patch. No copied bleed,
    // isolated return slivers or boundaries introduced by classifying normals.
    const same = (j) => panelIds[j] === id && Math.abs((i % w) - (j % w)) <= 1;
    if ([i - 1, i + 1, i - w, i + w].every(same)) continue;
    if (![-1, 1].some((dx) => [-w, w].some((dy) => [i + dx, i + dy, i + dx + dy].every(same)))) continue;
    const p = new Vector3().fromArray(positions, 3 * i);
    const n = new Vector3().fromArray(normals, 3 * i);
    const point = { i, id, p, n, best: Infinity };
    if (Math.sign(p.x) * n.x > 0.85) flanks.push(point);
    else if (p.z < 0 && n.y > 0.85) ends.push({ ...point, edge: "hood" });
    else if (Math.sign(p.z) * n.z > 0.65) ends.push({ ...point, edge: p.z < 0 ? "nose" : "tailgate" });
  }

  // Match in XYZ independently of the artwork, mural zones and renderer welds.
  // Distances use meters in this pinned mesh. The front light bar separates
  // hood and nose by over 40 mm and is outside this close-edge comparison.
  for (const a of flanks)
    for (const b of ends) {
      if (a.id === b.id) continue;
      const d = a.p.distanceToSquared(b.p);
      if (d > 0.015 ** 2) continue;
      if (d < a.best) {
        a.best = d;
        a.peer = b;
      }
      if (d < b.best) {
        b.best = d;
        b.peer = a;
      }
    }
  const pairs = [];
  for (const a of flanks) {
    const b = a.peer;
    if (b?.peer !== a) continue;
    const angle = (a.n.angleTo(b.n) * 180) / Math.PI;
    // Only the tailgate is near-orthogonal. The nose and hood are beveled.
    if (b.edge === "tailgate" ? Math.abs(angle - 90) > 10 : angle < 45 || angle > 75) continue;
    const tangent = new Vector3().crossVectors(a.n, b.n).normalize();
    const offset = Math.abs(tangent.dot(b.p.clone().sub(a.p)));
    if (offset > 0.004) continue;
    pairs.push({
      indices: [a.i, b.i],
      edge: b.edge,
      side: a.p.x < 0 ? "left" : "right",
      angle,
      gap: Math.sqrt(a.best) * 1000,
      offset: offset * 1000,
      along: b.edge === "hood" ? a.p.z : a.p.y,
    });
  }
  assert.equal(new Set(pairs.flatMap((p) => p.indices)).size, pairs.length * 2, "Reused corner texel");
  return pairs;
}

function measure(mask, pairs) {
  const files = roots.flatMap((root) => scenes.map((s) => resolve(root, "spacex-" + s, "cybertruck.png")));
  const digest = createHash("sha256")
    .update(mask.data.filter((_, i) => i % 4 === 3))
    .digest("hex");
  const bytes = execFileSync(
    process.env.PYTHON || "python3",
    [
      "-c",
      `import hashlib, json, sys
from PIL import Image
w, h, digest, pairs, n = json.load(sys.stdin)
locations = [((a%w, a//w), (b%w, b//w)) for a,b in pairs]
for i, file in enumerate(sys.argv[1:]):
    if i % n == 0:
        seen = set()
    with Image.open(file, formats=["PNG"]) as img:
        rgba = img.convert("RGBA")
        if img.size != (w,h) or hashlib.sha256(rgba.getchannel("A").tobytes()).hexdigest() != digest:
            raise ValueError(f"Native Cybertruck template mismatch: {file}")
        scene = hashlib.sha256(rgba.tobytes()).digest()
        if scene in seen:
            raise ValueError(f"Duplicate scene in release: {file}")
        seen.add(scene)
        px = rgba.load()
        sys.stdout.buffer.write(bytes(max(abs(px[a][k]-px[b][k]) for k in range(3)) for a,b in locations))`,
      ...files,
    ],
    { input: JSON.stringify([mask.width, mask.height, digest, pairs.map((p) => p.indices), scenes.length]) },
  );
  assert.equal(bytes.length, files.length * pairs.length);
  for (const [i, pair] of pairs.entries()) pair.jumps = files.map((_, f) => bytes[f * pairs.length + i]);
}

function stats(values) {
  values.sort((a, b) => a - b);
  return [
    values[Math.ceil(values.length * 0.95) - 1],
    (values.reduce((a, b) => a + b, 0) / values.length).toFixed(2),
  ];
}

function report(edge, side, subset) {
  const angles = subset.map((p) => p.angle);
  const geometry = [
    Math.min(...angles),
    Math.max(...angles),
    Math.max(...subset.map((p) => p.gap)),
    Math.max(...subset.map((p) => p.offset)),
  ].map((v) => v.toFixed(2));
  for (const [i, scene] of [...scenes, "ALL"].entries()) {
    const count = scene === "ALL" ? scenes.length : 1;
    const jumps = roots.flatMap((_, r) => {
      const first = r * scenes.length + (scene === "ALL" ? 0 : i);
      return stats(subset.flatMap((p) => p.jumps.slice(first, first + count)));
    });
    console.log([edge, side, scene, subset.length, subset.length * count, ...geometry, ...jumps].join(","));
  }
}

let checked = false;
await eachSurface((slug, surface, size) => {
  assert.equal(slug, "cybertruck");
  const pairs = corners(surface, size);
  measure(surface.mask, pairs);
  console.log(
    "edge,side,scene,pairs,observations,min_angle_deg,max_angle_deg,max_gap_mm,max_along_error_mm,before_p95,before_mean,after_p95,after_mean",
  );
  for (const edge of ["nose", "hood", "tailgate"]) {
    const group = pairs.filter((p) => p.edge === edge);
    for (const side of ["left", "right"]) {
      const subset = group.filter((p) => p.side === side);
      // Reject sparse witnesses and clusters confined to one end of an edge.
      const along = subset.map((p) => p.along).sort((a, b) => a - b);
      assert.ok(
        along.length >= 30 &&
          along.at(-1) - along[0] >= 0.25 &&
          along.every((v, i) => !i || v - along[i - 1] < 0.05),
        "Insufficient coverage: " + edge + " " + side,
      );
      report(edge, side, subset);
    }
    report(edge, "both", group);
  }
  report("ALL", "both", pairs);
  checked = true;
}, "cybertruck");
assert.ok(checked, "Cybertruck missing from catalog");
