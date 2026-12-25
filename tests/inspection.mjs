// node tests/inspection.mjs
import { project } from "../pages/artwork.js";
import { tilePartners } from "../pages/surface.js";
import assert from "node:assert/strict";
import { inspectDesign } from "../pages/inspection.js";
import { remap } from "../pages/remap.js";

const width = 10,
  height = 8;
const size = { x: 2, y: 1.5, z: 4 };
const mask = { width, height, data: new Uint8ClampedArray(width * height * 4) };
const positions = new Float32Array(width * height * 3);
const normals = new Float32Array(positions.length);
const indices = [];
// Two separated UV strips share a narrow physical join down a left door.
for (let p = 0; p < width * height; p++) {
  const x = p % width;
  if (x === 4 || x === 5) continue;
  indices.push(p);
  positions.set([-1, 0.5 + Math.floor(p / width) / 200, (x > 4 ? x - 2 : x) / 200], p * 3);
  normals[3 * p] = -1;
  mask.data[4 * p + 3] = 255;
}
const surface = { mask, positions, normals, indices: Uint32Array.from(indices) };
const frame = { width, height, data: mask.data.slice() };
const check = (layers = [], slug = "modely") => inspectDesign(surface, frame, layers, size, slug);
assert.ok(check().every((row) => row.level === "pass"));
for (const p of indices) {
  if (p % width >= 6) frame.data[4 * p] = 255;
}
const join = check().find((row) => row.level === "warn");
assert.match(join.title, /seam/);
assert.equal(join.view, "side");
assert.equal(join.x, 3);
const flipped = normals.slice();
for (const p of indices) if (p % width >= 6) flipped[3 * p] = 1;
assert.ok(
  inspectDesign({ ...surface, normals: flipped }, frame, [], size, "modely").every((row) => row.level !== "warn"),
);
frame.data.set(mask.data);
frame.data[3] = 0;
frame.data[4 * 4 + 3] = 255;
assert.match(check()[0].detail, /1 missing.*1 outside/);
frame.data.set(mask.data);

const anchor = { axis: 1, sign: -1, x: -1, y: 0.5, z: 0 };
const text = { kind: "text", layout: "mirror", name: "Name", anchor, rotate: -180, painted: 42 };
const issue = check([text]).find((row) => row.title === "Name");
assert.equal(issue.view, "right");
assert.match(issue.detail, /mirrored.*upside down/);
assert.ok(check([{ ...text, layout: "copy", rotate: 360 }]).every((row) => row.level === "pass"));
assert.ok(check([{ ...text, painted: 0 }]).some((row) => row.detail.includes("No artwork")));
const long = check(Array(20).fill(text), "modely-l");
assert.ok(long.some((row) => row.view === "rear" && row.detail.includes("180°")));
assert.ok(long.length <= 7);

// Reversing a whole island in UV space and scaling the vehicle must keep
// paint registered in body space. No browser canvas is needed.
globalThis.ImageData ??= class {
  constructor(width, height) {
    Object.assign(this, { width, height, data: new Uint8ClampedArray(width * height * 4) });
  }
};
const target = {
  ...surface,
  mask: { ...mask, data: mask.data.slice() },
  positions: positions.slice(),
  normals: normals.slice(),
};
for (const i of indices) {
  frame.data[4 * i] = i;
  const origin = 3 * (width * height - 1 - i);
  for (let c = 0; c < 3; c++) target.positions[3 * i + c] = positions[origin + c] * 1.25;
}
target.normals[0] = 1; // opposite facing, must use a fill color
target.mask.data[4 * 4 + 3] = 60; // preserve antialiasing
const result = remap({ surface, size, frame }, { surface: target, size: { x: 2.5, y: 1.875, z: 5 } });
assert.equal(result.total, indices.length);
assert.equal(result.matched, result.total - 1);
for (const i of indices.slice(1)) assert.equal(result.frame.data[4 * i], width * height - 1 - i);
assert.equal(result.frame.data[0], result.frame.data[4]);
for (let k = 3; k < mask.data.length; k += 4) assert.equal(result.frame.data[k], target.mask.data[k]);

// A coordinate ramp proves that both sides of the join use the correct
// midpoint sample, while the adjacent pixels keep their own coordinates.
const peers = tilePartners(surface, size.z);
assert.equal(peers[3], 7);
assert.equal(peers[6], 4);
assert.equal(peers[2], 0);
const ramp = { width: 200, height: 200, data: new Uint8ClampedArray(200 * 200 * 4) };
for (let i = 0; i < 200 * 200; i++) {
  ramp.data[i * 4] = i % 200;
  ramp.data[i * 4 + 3] = 255;
}
const sampled = { data: new Uint8ClampedArray(mask.data.length) };
const tiled = { anchor, scale: 5, rotate: 0, layout: "tile" };
project(surface, sampled, ramp, tiled, size.z);
for (const i of [3, 6]) assert.equal(sampled.data[i * 4], 117);
assert.ok(Math.abs(sampled.data[2 * 4] - 109.5) <= 1);
assert.ok(Math.abs(sampled.data[7 * 4] - 124.5) <= 1);
project(surface, sampled, ramp, { ...tiled, layout: "single" }, size.z);
assert.ok(sampled.data[3 * 4] < sampled.data[6 * 4]);
assert.equal(tilePartners({ ...surface, normals: flipped }, size.z)[3], 0);
