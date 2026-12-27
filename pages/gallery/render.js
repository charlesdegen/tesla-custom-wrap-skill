// Loaded only for a single PNG download. Reuse Studio's native paint pipeline
// without starting a second editor, WebGL renderer or inference runtime.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { compositor } from "../artwork.js";
import { collectionEntry } from "../collections.js";
import { encodeWrap } from "../export.js";
import { loadPackedMesh } from "../mesh.js";
import { parseProject } from "../projects.js";
import { bodyPairs, buildSurface } from "../surface.js";
import { paintGeometry } from "../viewer.js";

const root = new URL("../", import.meta.url);
let catalog, current;

async function vehicles() {
  if (catalog) return catalog;
  const response = await fetch(new URL("catalog.json", root));
  if (!response.ok) throw new Error("Vehicle catalog unavailable.");
  catalog = await response.json();
  return catalog;
}

async function geometry(meta) {
  const packed = await loadPackedMesh(meta, new AbortController(), false, root);
  let bytes = packed.bytes;
  if (!bytes) {
    // Packed parts and the full fallback must resolve to the same pinned GLB.
    const hash = btoa(String.fromCharCode(...meta.digest.match(/../g).map((hex) => parseInt(hex, 16))));
    const response = await fetch(new URL(meta.urls[0], root), {
      integrity: "sha256-" + hash,
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error("Vehicle mesh unavailable.");
    bytes = await response.arrayBuffer();
    packed.save?.(bytes);
  }
  const loader = new GLTFLoader().register((parser) => ({
    name: "GeometryOnly",
    beforeRoot() {
      // Keep the material names for panel identification. Skip all textures.
      parser.json.materials = parser.json.materials.map(({ name }) => ({ name }));
    },
  }));
  return (await loader.parseAsync(bytes, "")).scene;
}

async function nativeMask(meta) {
  const image = new Image();
  image.src = new URL(meta.sample, root).href;
  await image.decode();
  const { width, height } = meta;
  if (image.naturalWidth !== width || image.naturalHeight !== height)
    throw new Error("Incorrect template dimensions.");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, width, height);
}

async function prepare(meta) {
  const [car, mask] = await Promise.all([geometry(meta), nativeMask(meta)]);
  const { size, panels } = paintGeometry(THREE, car, mask, 3);
  const surface = { ...buildSurface(THREE, panels, mask), mask, slug: meta.model };
  return { compose: compositor(surface, size), pairs: bodyPairs(surface, size.z) };
}

function surfaceFor(meta) {
  // Retain one vehicle's projection for subsequent downloads. A failed fetch
  // must be retryable, even after switching away from an in-flight request.
  if (current?.meta !== meta) {
    const pending = prepare(meta).catch((error) => {
      if (current?.pending === pending) current = null;
      throw error;
    });
    current = { meta, pending };
  }
  return current.pending;
}

export async function wrapPNG(slug, designId, racing = false) {
  const [list, entry] = await Promise.all([vehicles(), collectionEntry(designId, racing ? "race" : "")]);
  if (!Object.hasOwn(list, slug) || !entry) throw new Error("Unknown vehicle or design.");
  const [{ compose, pairs }, { doc }] = await Promise.all([
    surfaceFor(list[slug]),
    parseProject(entry.project, list, true),
  ]);
  const { frame, count } = compose(doc.layers, doc.baseColor);
  if (!count) throw new Error("No painted panels.");
  const canvas = document.createElement("canvas");
  canvas.width = frame.width;
  canvas.height = frame.height;
  canvas.getContext("2d", { willReadFrequently: true }).putImageData(frame, 0, 0);
  return (await encodeWrap(canvas, slug, pairs, frame)).blob;
}
