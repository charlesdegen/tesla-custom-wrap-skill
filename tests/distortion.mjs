// TESLA_MESH_DIR=/path/to/pinned/models node tests/distortion.mjs
import assert from "node:assert/strict";
import { muralUV, muralZones } from "../pages/mural.js";
import { tilePartners } from "../pages/surface.js";
import { eachSurface } from "./surfaces.mjs";

// G = [[a,b],[b,c]] is the Gram matrix of two physical triangle edges.
// H is its equivalent in the artwork. The eigenvalues of G^-1 H are the
// squared principal stretches. For their singular value ratio r >= 1,
// trace(G^-1 H) / sqrt(det(G^-1 H)) = r + 1/r. This accounts for skew or
// unequal pitch in Tesla's UV atlas, independent of the panel's orientation.
function stretch(a, b, c, detG, ux, uy, vx, vy) {
  const area = Math.abs(ux * vy - uy * vx);
  if (area === 0) return Infinity; // A collapsed image must count as distortion.
  const trace = c * (ux * ux + uy * uy) + a * (vx * vx + vy * vy) - 2 * b * (ux * vx + uy * vy);
  const half = Math.max(1, trace / (2 * area * Math.sqrt(detG)));
  return half + Math.sqrt(half * half - 1);
}

// A skew triangle with edges (2,0) and (1,1), then the same image stretched
// threefold in X. The sign of the projection has no effect on anisotropy.
assert.equal(stretch(4, 2, 2, 4, 2, 0, 1, 1), 1);
assert.ok(Math.abs(stretch(4, 2, 2, 4, -6, 0, -3, 1) - 3) < 1e-12);
assert.equal(stretch(4, 2, 2, 4, 2, 0, 1, 0), Infinity);

function curvedPaint(surface, size) {
  const { normals: n, indices, mask, copies, panelIds } = surface;
  const peers = tilePartners(surface, size.z);
  const region = muralZones(surface, size).slice();
  // Bleed replicates other samples. Matched edges share a forced coordinate,
  // checked for exact equality in mural.mjs instead of estimating a slope here.
  for (let k = 0; k < copies.length; k += 2) region[copies[k]] = 0;
  for (const i of indices) {
    const k = 3 * i;
    if (peers[i] || Math.max(Math.abs(n[k]), Math.abs(n[k + 1]), Math.abs(n[k + 2])) >= 0.965) region[i] = 0;
  }
  const smooth = (i, j) =>
    (!panelIds || panelIds[i] === panelIds[j]) &&
    n[3 * i] * n[3 * j] + n[3 * i + 1] * n[3 * j + 1] + n[3 * i + 2] * n[3 * j + 2] > 0.985;
  const triangles = [];
  for (const i of indices) {
    const j = i + 1,
      k = i + mask.width;
    if (!region[i] || j % mask.width === 0 || region[i] !== region[j] || region[i] !== region[k]) continue;
    if (smooth(i, j) && smooth(i, k) && smooth(j, k)) triangles.push(i);
  }
  return triangles;
}

function measure(surface, size, triangles, uv) {
  const {
    positions: p,
    mask: { width },
  } = surface;
  const ratios = [];
  const maxEdge2 = (0.01 * size.z) ** 2;
  let above = 0;
  for (const i of triangles) {
    const j = i + 1,
      k = i + width;
    const x = p[3 * j] - p[3 * i],
      y = p[3 * j + 1] - p[3 * i + 1],
      z = p[3 * j + 2] - p[3 * i + 2];
    const X = p[3 * k] - p[3 * i],
      Y = p[3 * k + 1] - p[3 * i + 1],
      Z = p[3 * k + 2] - p[3 * i + 2];
    const a = x * x + y * y + z * z,
      b = x * X + y * Y + z * Z,
      c = X * X + Y * Y + Z * Z;
    const detG = a * c - b * b;
    // Reject jumps across disconnected surfaces and nearly collinear edges.
    if (Math.max(a, c, a + c - 2 * b) > maxEdge2 || detG <= 1e-6 * a * c) continue;
    // The 1536 x 768 diagnostic in alignment_browser.cjs samples U and
    // V at [1, 0.5] in image-width units. Its aspect needs no extra spread.
    const ratio = stretch(
      a,
      b,
      c,
      detG,
      uv[2 * j] - uv[2 * i],
      0.5 * (uv[2 * j + 1] - uv[2 * i + 1]),
      uv[2 * k] - uv[2 * i],
      0.5 * (uv[2 * k + 1] - uv[2 * i + 1]),
    );
    if (Number.isNaN(ratio)) assert.fail("Invalid projection at texel " + i);
    if (ratio > 2) above++;
    ratios.push(ratio);
  }
  const count = ratios.length;
  assert.ok(count, "Missing painted triangles");
  ratios.sort((a, b) => a - b);
  const quantile = (q) => ratios[Math.ceil(q * count) - 1];
  return { count, p50: quantile(0.5), p95: quantile(0.95), over2: (100 * above) / count };
}

await eachSurface((slug, surface, size) => {
  const triangles = curvedPaint(surface, size);
  for (const fit of [false, true]) {
    const { count, p50, p95, over2 } = measure(surface, size, triangles, muralUV(surface, size, fit));
    const name = slug + (fit ? " fit" : " cover");
    assert.ok(count > 95000, name + " insufficient surface samples");
    assert.ok(
      p50 <= 1.1 && p95 <= 1.55 && over2 < 1.6,
      name + " stretch regression " + JSON.stringify({ p50, p95, over2 }),
    );
    console.log(
      slug,
      fit ? "fit" : "cover",
      "n=" + count,
      "p50=" + p50.toFixed(3),
      "p95=" + p95.toFixed(3),
      ">2x=" + over2.toFixed(2) + "%",
    );
  }
});
