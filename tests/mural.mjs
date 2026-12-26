// After fetching templates and building dist/pages, run in the Python environment:
// TESLA_MESH_DIR=/path/to/pinned/models node tests/mural.mjs  (Node 22.15+ or 24+)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "../dist/pages/vendor/three.module.js";
import { muralUV, muralZones } from "../pages/mural.js";
import { buildSurface, tilePartners } from "../pages/surface.js";

const directory = process.env.TESLA_MESH_DIR;
assert.ok(directory, "Set TESLA_MESH_DIR to the directory containing the pinned GLBs");
const build = new URL("../dist/pages/", import.meta.url);
const catalog = JSON.parse(await readFile(new URL("catalog.json", build), "utf8"));
assert.equal(Object.keys(catalog).length, 12);

// Resolve the same bare import as the browser import map. Geometry, UVs,
// node transforms and names are real. Skip loading textures in headless Node.
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "three")
      return { shortCircuit: true, url: new URL("vendor/three.module.js", build).href };
    return next(specifier, context);
  },
});
const { GLTFLoader } = await import("../dist/pages/vendor/loaders/GLTFLoader.js");
hook.deregister();
const loader = new GLTFLoader().register((parser) => ({
  name: "GeometryOnly",
  beforeRoot() {
    parser.json.materials = parser.json.materials.map(({ name }) => ({ name }));
  },
}));

function template(slug, { width, height }) {
  const file = fileURLToPath(new URL("../templates/" + slug + "/template.png", import.meta.url));
  // Read the original alpha independently of the Pages samples.
  const alpha = execFileSync(
    process.env.PYTHON || "python3",
    [
      "-c",
      'import sys; from PIL import Image; sys.stdout.buffer.write(Image.open(sys.argv[1]).convert("RGBA").getchannel("A").tobytes())',
      file,
    ],
    { maxBuffer: 2 * 1024 * 1024 },
  );
  assert.equal(alpha.length, width * height);
  const data = new Uint8ClampedArray(4 * alpha.length);
  for (let i = 0; i < alpha.length; i++) data[4 * i + 3] = alpha[i];
  return { width, height, data };
}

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
      cells[Math.floor(v * 32) * 64 + Math.floor(u * 64)] = 1;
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

async function check(slug, meta) {
  const bytes = await readFile(resolve(directory, slug + ".glb"));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), meta.digest, slug + " mesh mismatch");
  const { scene } = await loader.parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
    "",
  );
  const box = new THREE.Box3().setFromObject(scene, true);
  const size = box.getSize(new THREE.Vector3());
  scene.position.sub(box.getCenter(new THREE.Vector3()));
  scene.position.y += size.y / 2;
  scene.updateMatrixWorld(true);
  const panels = [];
  scene.traverse((obj) => {
    if (obj.isMesh && obj.material.name === "Tesla_Wrap") panels.push(obj);
  });
  assert.ok(panels.length, slug + " has no paint material");
  const mask = template(slug, meta);
  const surface = { ...buildSurface(THREE, panels, mask), mask };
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

function checkMap(slug, surface, size, zones, fit) {
  const { mask } = surface;
  const { positions: p, normals: n, indices, copies } = surface;
  const uv = muralUV(surface, size, fit);
  assert.ok(uv instanceof Float32Array);
  assert.equal(uv.length, 2 * mask.width * mask.height);
  assert.ok(muralUV(surface, size, fit) === uv, slug + " map not reused");

  let area = 0,
    paired = 0;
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
    if (!(u > 0 && u < 1 && v > 0 && v < 1 && mask.data[4 * i + 3] > 128))
      assert.fail(slug + " invalid or unpainted coordinate at " + i);
    if (peers[i]) {
      const j = peers[i] - 1;
      equalUV(i, j);
      // Exclude duplicated bleed from the count of mutual physical pairs.
      if (i < j && peers[j] === i + 1) paired++;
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
  // The truck has no separate islands within the close, parallel seam threshold.
  if (slug !== "cybertruck") assert.ok(paired > 0, slug + " no seam pairs checked");
  const a = left.verify(slug + " left"),
    b = right.verify(slug + " right");
  front.verify(slug + " front and hood");
  rear.verify(slug + " rear");
  assert.ok(Math.min(a, b) > 0.6 && Math.abs(a - b) < 0.08, slug + " uneven or cropped door artwork");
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

for (const [slug, meta] of Object.entries(catalog)) await check(slug, meta);
