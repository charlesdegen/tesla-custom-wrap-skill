// After fetching templates and building dist/pages, run in the Python environment:
// TESLA_MESH_DIR=/path/to/pinned/models node tests/mural.mjs  (Node 22.15+ or 24+)
import assert from "node:assert/strict";
import { project } from "../pages/artwork.js";
import { eachSurface } from "./surfaces.mjs";
import { muralUV, muralZones } from "../pages/mural.js";
import { bodyPairs, edgePairs, tilePartners } from "../pages/surface.js";

// Collect image coordinates over broad regions in physical camera space.
// Native UV axes vary by trim, including the rotated Model Y L hatch.
function viewStats() {
  const cells = new Uint8Array(64 * 32);
  let left = 0,
    right = 0,
    high = 0,
    low = 0,
    nLeft = 0,
    nRight = 0,
    nHigh = 0,
    nLow = 0;
  return {
    add(across, height, u, v) {
      if (u >= 0 && u < 1 && v >= 0 && v < 1) cells[Math.floor(v * 32) * 64 + Math.floor(u * 64)] = 1;
      if (across < -0.08) {
        left += u;
        nLeft++;
      }
      if (across > 0.08) {
        right += u;
        nRight++;
      }
      if (height < 0.45) {
        low += v;
        nLow++;
      }
      if (height > 0.54) {
        high += v;
        nHigh++;
      }
    },
    verify(name) {
      assert.ok(Math.min(nLeft, nRight, nLow, nHigh) > 50, name + " lacks painted landmarks");
      assert.ok(right / nRight - left / nLeft > 0.2, name + " reversed or collapsed horizontally");
      assert.ok(low / nLow - high / nHigh > 0.1, name + " inverted or collapsed vertically");
      return cells.reduce((a, b) => a + b, 0) / cells.length;
    },
  };
}

function check(slug, surface, size) {
  const { mask } = surface;
  const zones = muralZones(surface, size);
  assert.ok(zones instanceof Uint8Array);
  assert.equal(zones.length, mask.width * mask.height);
  assert.ok(zones === muralZones(surface, size), slug + " zone map not reused");
  const counts = new Uint32Array(4);
  for (let i = 0; i < zones.length; i++) {
    if (zones[i] > 3 || (zones[i] && mask.data[4 * i + 3] <= 128))
      assert.fail(slug + " invalid zone at " + i);
    counts[zones[i]]++;
  }
  assert.equal(counts[1] + counts[2] + counts[3], surface.indices.length);
  assert.ok(
    counts[1] > counts[2] && counts[2] > 1000 && counts[3] > 1000,
    slug + " incomplete panel selection",
  );
  checkFlight(slug, surface, size, zones);
  checkPanorama(slug, surface, size);
  const original = checkMap(slug, surface, size, zones, false);
  const fitted = checkMap(slug, surface, size, zones, true);
  assert.ok(
    fitted.left > original.left && fitted.right > original.right,
    slug + " fit did not improve both sides",
  );
  assert.ok(
    fitted.uv !== original.uv && muralUV(surface, size) === original.uv,
    slug + " fit replaced original map",
  );
}

// A smooth two-axis ramp exposes abrupt changes of projection even when
// the outermost matched texels are welded. Blue identifies genuine coverage
// before the base coat, export padding or PNG quantization can conceal a gap.
function checkFlight(slug, surface, size, zones) {
  const { mask, indices, panelIds, positions: p } = surface;
  const image = { width: 6, height: 2, data: new Uint8ClampedArray(48) };
  for (let i = 0; i < 12; i++) image.data.set([(i % 6) * 51, i >= 6 ? 255 : 0, 193, 255], i * 4);
  const layer = {
    layout: "mural",
    muralEdges: "soft",
    muralPanel: "all",
    scale: 100,
    rotate: 0,
    recipe: { style: "flight-v2-starship" },
  };
  const data = new Uint8ClampedArray(mask.data.length);
  assert.equal(project(surface, { data }, image, layer, size), indices.length);
  const jumps = [],
    steps = [1, mask.width];
  for (const i of indices) {
    if (data[i * 4 + 2] !== 193 || data[i * 4 + 3] !== 255)
      assert.fail(slug + " unpainted flight texel " + i);
    if (!panelIds[i]) continue;
    for (const step of steps) {
      const j = i + step;
      if (zones[j] === zones[i] || panelIds[j] !== panelIds[i]) continue;
      const a = 3 * i,
        b = 3 * j;
      if (Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]) > size.z * 0.005) continue;
      jumps.push(Math.max(Math.abs(data[4 * i] - data[4 * j]), Math.abs(data[4 * i + 1] - data[4 * j + 1])));
    }
  }
  jumps.sort((a, b) => a - b);
  if (jumps.length) {
    const p95 = jumps[Math.ceil(jumps.length * 0.95) - 1];
    console.log("Flight gradient", slug, jumps.length, "transitions, p95", p95);
    assert.ok(p95 <= 15, slug + " abrupt gradient at end of side panel");
  }
}

// Test the source stamp before base paint, antialias padding or PNG
// reduction could hide lost alpha, missed regions or mismatched corners.
function checkPanorama(slug, surface, size) {
  const { mask, indices, positions: p } = surface;
  const data = new Uint8ClampedArray(mask.data.length);
  const pairs = bodyPairs(surface, size.z);
  const smooth = edgePairs(surface, size.z);
  assert.equal(new Set(pairs).size, pairs.length, slug + " reused seam sample");
  assert.deepEqual(pairs.slice(0, smooth.length), smooth);
  if (slug === "cybertruck") {
    const sideEnd = [0, 0, 0, 0];
    for (let k = smooth.length; k < pairs.length; k += 2) {
      const i = pairs[k] * 3;
      sideEnd[Number(p[i] > 0) + 2 * Number(p[i + 2] > 0)]++;
    }
    assert.ok(
      sideEnd.every((n) => n > 60),
      "Missing Cybertruck fold " + sideEnd,
    );
  }
  const tiny = { width: 1, height: 1, data: new Uint8ClampedArray([45, 85, 115, 127]) };
  const base = {
    layout: "mural",
    muralEdges: "seamless",
    muralPanel: "all",
    scale: 100,
    rotate: 0,
    kind: "image",
  };
  assert.equal(project(surface, { data }, tiny, base, size), indices.length);
  for (const i of indices) {
    if (data[4 * i] !== 45 || data[4 * i + 1] !== 85 || data[4 * i + 2] !== 115 || data[4 * i + 3] !== 127)
      assert.fail(slug + " lost premultiplied RGBA at " + i);
  }
  const input = { width: 23, height: 37, data: new Uint8ClampedArray(23 * 37 * 4) };
  for (let i = 0; i < input.data.length; i += 4) input.data.set([i % 197, i % 211, i % 157, 255], i);
  for (const settings of [{}, { muralFit: "subject" }, { kind: "pattern", recipe: { style: "racing" } }]) {
    const l = { ...base, ...settings, scale: 63, rotate: 24, muralCenter: { u: 0.45, v: 0.56 } };
    assert.equal(project(surface, { data }, input, l, size), indices.length);
    const packed = new Uint32Array(data.buffer);
    for (let k = 0; k < pairs.length; k += 2)
      if (packed[pairs[k]] !== packed[pairs[k + 1]]) assert.fail(slug + " seamless pair " + k / 2);
  }
  console.log(
    "PASS",
    slug,
    "seamless wrap",
    pairs.length / 2,
    "pairs, partial alpha, portrait, subject and pattern",
  );
}

function checkMap(slug, surface, size, zones, fit) {
  const { mask } = surface;
  const { positions: p, normals: n, indices, copies } = surface;
  const uv = muralUV(surface, size, fit);
  assert.ok(uv instanceof Float32Array);
  assert.equal(uv.length, 2 * mask.width * mask.height);
  assert.ok(muralUV(surface, size, fit) === uv, slug + " map not reused");

  let area = 0,
    paired = 0,
    leftPairs = 0,
    rightPairs = 0;
  for (let k = 3; k < mask.data.length; k += 4) if (mask.data[k] > 128) area++;
  assert.ok(indices.length >= 0.8 * area && indices.length <= area, slug + " insufficient mapped mask");
  const peers = tilePartners(surface, size.z);
  function equalUV(i, j) {
    if (zones[i] !== zones[j]) assert.fail(slug + " panel mismatch across join " + i + " and " + j);
    if (uv[2 * i] !== uv[2 * j] || uv[2 * i + 1] !== uv[2 * j + 1])
      assert.fail(slug + " UV drift between " + i + " and " + j);
  }
  const left = viewStats(),
    right = viewStats(),
    front = viewStats(),
    rear = viewStats();
  let sideHits = 0,
    frontHits = 0,
    rearHits = 0;
  for (const i of indices) {
    const u = uv[2 * i],
      v = uv[2 * i + 1];
    if (!(Math.abs(u) < 8 && Math.abs(v) < 8 && mask.data[4 * i + 3] > 128))
      assert.fail(slug + " invalid or unpainted coordinate at " + i);
    if (peers[i]) {
      const j = peers[i] - 1;
      equalUV(i, j);
      // Exclude duplicated bleed from the count of mutual physical pairs.
      if (i < j && peers[j] === i + 1) {
        paired++;
        if (p[3 * i] < 0) leftPairs++;
        else rightPairs++;
      }
    }
    const k = 3 * i,
      x = p[k] / size.x,
      y = p[k + 1] / size.y,
      z = p[k + 2] / size.z;
    if (!zones[i]) assert.fail(slug + " missing panel assignment at " + i);
    if (Math.abs(z) < 0.23 && Math.abs(n[k]) > 0.6 && x * n[k] > 0) {
      (x < 0 ? left : right).add(x < 0 ? z : -z, y, u, v);
      if (zones[i] === 1 && Math.abs(z) < 0.1 && Math.abs(u - 0.5) < 0.15 && Math.abs(v - 0.5) < 0.15)
        sideHits++;
    }
    if (Math.abs(x) < 0.2 && Math.abs(z) > 0.22 && (n[k + 1] > 0.5 || n[k + 2] * Math.sign(z) > 0.5)) {
      (z < 0 ? front : rear).add(z < 0 ? -x : x, y, u, v);
      if (z < 0 && zones[i] === 2) frontHits++;
      if (z > 0 && zones[i] === 3) rearHits++;
    }
  }
  assert.ok(Math.min(sideHits, frontHits, rearHits) > 500, slug + " wrong physical zone");
  for (let i = 0; i < copies.length; i += 2) equalUV(copies[i], copies[i + 1]);
  assert.ok(paired > (slug === "cybertruck" ? 800 : 650), slug + " insufficient matched seam samples");
  if (slug === "cybertruck") assert.ok(Math.min(leftPairs, rightPairs) > 400, "Missing truck door joins");
  const a = left.verify(slug + " left"),
    b = right.verify(slug + " right");
  front.verify(slug + " front and hood");
  rear.verify(slug + " rear");
  assert.ok(
    Math.min(a, b) > (fit ? 0.97 : 0.77) && Math.abs(a - b) < 0.04,
    slug + " uneven or cropped door artwork",
  );
  console.log(
    "PASS",
    slug,
    fit ? "fit" : "original",
    indices.length,
    "mapped pixels,",
    paired,
    "seam pairs, door image coverage",
    Math.round(a * 100) + "% / " + Math.round(b * 100) + "%",
  );
  return { left: a, right: b, uv };
}

await eachSurface(check);
