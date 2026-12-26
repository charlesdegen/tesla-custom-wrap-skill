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
import { buildSurface } from "../pages/surface.js";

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

async function check(slug, meta, verify) {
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
  const surface = { ...buildSurface(THREE, panels, mask), mask, slug };
  await verify(slug, surface, size);
}

export async function eachSurface(verify, onlySlug) {
  for (const [slug, meta] of Object.entries(catalog))
    if (!onlySlug || slug === onlySlug) await check(slug, meta, verify);
}
