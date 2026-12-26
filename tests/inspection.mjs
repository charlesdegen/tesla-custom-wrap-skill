// node tests/inspection.mjs
import { project } from "../pages/artwork.js";
import { edgePairs, tilePartners } from "../pages/surface.js";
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
const panelIds = Uint8Array.from({ length: width * height }, (_, i) => (mask.data[4 * i + 3] ? 1 : 0));
const surface = { mask, positions, normals, indices: Uint32Array.from(indices), panelIds, copies: [] };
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
  inspectDesign({ ...surface, normals: flipped }, frame, [], size, "modely").every(
    (row) => row.level !== "warn",
  ),
);
frame.data.set(mask.data);
frame.data[3] = 0;
frame.data[4 * 4 + 3] = 255;
assert.match(check()[0].detail, /1 missing.*1 outside/);
frame.data.set(mask.data);

// Cybertruck doors touch other meshes in one continuous UV footprint.
// Each texel is 5 mm wide, with the physical seam between columns 4 and 5.
function touchingPanels({ cut = 5, gap = 0, depth = 0, flipped = false } = {}) {
  const indices = Uint32Array.from({ length: width * height }, (_, i) => i);
  const positions = new Float32Array(3 * indices.length);
  const normals = new Float32Array(positions.length);
  const panelIds = new Uint8Array(indices.length);
  const data = new Uint8ClampedArray(4 * indices.length);
  for (const i of indices) {
    const x = i % width;
    const second = x >= cut;
    panelIds[i] = second ? 2 : 1;
    positions.set(
      [-1 + (second ? depth : 0), 0.5 + Math.floor(i / width) / 200, x / 200 + (second ? gap : 0)],
      3 * i,
    );
    normals[3 * i] = second && flipped ? 1 : -1;
    data[4 * i + 3] = 255;
  }
  return { mask: { width, height, data }, indices, positions, normals, panelIds };
}
const doors = touchingPanels();
const doorPeers = tilePartners(doors, size.z);
assert.equal(edgePairs(doors, size.z).length, 2 * height);
for (let i = 4; i < doors.indices.length; i += width) {
  assert.equal(doorPeers[i], i + 2);
  assert.equal(doorPeers[i + 1], i + 1);
}
for (const [reason, options] of [
  ["continuous panel", { cut: width }],
  ["one-pixel return face", { cut: width - 1 }],
  ["opposed faces", { flipped: true }],
  ["parallel sheets", { depth: 0.009 }],
  ["wide opening", { gap: 0.03 }],
]) {
  assert.deepEqual(edgePairs(touchingPanels(options), size.z), [], reason);
}

// Crossing the cut must not inflate the estimate of on-panel texture.
const paint = { width, height, data: doors.mask.data.slice() };
const doorCheck = () =>
  inspectDesign(doors, paint, [], size, "cybertruck").find((row) => row.level === "warn");
for (const i of doors.indices) if (doors.panelIds[i] === 2) paint.data[4 * i] = 255;
const warning = doorCheck();
assert.ok(warning, "missed color jump between touching door meshes");
assert.match(warning.title, /seam/);
assert.equal(warning.x, 4);
for (const i of doors.indices) if (i % width === 3) paint.data[4 * i] = 255;
assert.equal(doorCheck(), undefined, "on-panel stripes should still count as texture");

// Fill the original two-column UV gutter with copies. They must inherit
// the source partners without creating any more native seam samples.
const padded = {
  ...doors,
  positions: positions.slice(),
  panelIds: doors.panelIds.slice(),
  copies: [],
};
for (let i = 4; i < doors.indices.length; i += width) {
  for (const [dest, src] of [
    [i, i - 1],
    [i + 1, i + 2],
  ]) {
    padded.panelIds[dest] = 0;
    padded.positions.copyWithin(3 * dest, 3 * src, 3 * src + 3);
    padded.copies.push(dest, src);
  }
}
assert.deepEqual(edgePairs(padded, size.z), edgePairs(surface, size.z));
const paddedPeers = tilePartners(padded, size.z);
for (let i = 0; i < padded.copies.length; i += 2)
  assert.equal(paddedPeers[padded.copies[i]], paddedPeers[padded.copies[i + 1]]);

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

// A coordinate ramp proves that both sides of the join use a single
// sample and preserve the 5 mm pitch on both sides of the seam.
const peers = tilePartners(surface, size.z);
assert.equal(peers[3], 7);
assert.equal(peers[6], 4);
assert.equal(peers[2], 0);
const ramp = { width: 200, height: 200, data: new Uint8ClampedArray(200 * 200 * 4) };
for (let i = 0; i < 200 * 200; i++) {
  ramp.data[i * 4] = i % 200;
  ramp.data[i * 4 + 1] = Math.floor(i / 200);
  ramp.data[i * 4 + 3] = 255;
}
const sampled = { data: new Uint8ClampedArray(mask.data.length) };
const tiled = { anchor, scale: 5, rotate: 0, layout: "tile" };
project(surface, sampled, ramp, tiled, size);
for (const [i, expected] of [
  [0, 100],
  [2, 110],
  [3, 115],
  [6, 115],
  [7, 120],
  [9, 130],
]) {
  assert.ok(Math.abs(sampled.data[i * 4] - expected) <= 1);
}
assert.equal(sampled.data[3 * 4], sampled.data[6 * 4]);
project(surface, sampled, ramp, { ...tiled, layout: "single" }, size);
assert.equal(sampled.data[3 * 4], sampled.data[6 * 4]);
assert.equal(tilePartners({ ...surface, normals: flipped }, size.z)[3], 0);

// Equal-height patches share local coordinates in different charts. A
// 20 cm decal viewed from above must land only on the selected 4×8 patch.
for (const [name, x, z] of [
  ["hood and rear deck", 0, 1.55],
  ["opposite roof rails", 0.9, 0.65],
]) {
  const panels = {
    ...surface,
    positions: new Float32Array(positions.length),
    normals: new Float32Array(normals.length),
    panelIds: panelIds.slice(),
  };
  for (const i of indices) {
    const column = i % width;
    const sign = column < 4 ? -1 : 1;
    const dx = ((column % 6) - 1.5) / 200;
    const dz = (Math.floor(i / width) - 3.5) / 200;
    panels.positions.set([sign * x + dx, 1, sign * z + dz], 3 * i);
    panels.normals[3 * i + 1] = 1;
    panels.panelIds[i] = sign < 0 ? 1 : 2;
  }
  for (const sign of [-1, 1]) {
    const anchor = { axis: 2, sign: 1, x: sign * x, y: 1, z: sign * z };
    const start = sign < 0 ? 0 : 6;
    project(panels, sampled, ramp, { anchor, scale: 5, rotate: 0, layout: "single" }, size);
    for (const i of indices) {
      const selected = i % width >= start && i % width < start + 4;
      assert.equal(sampled.data[4 * i + 3], selected ? 255 : 0, name + " wrong coverage at " + i);
    }
    // In the top camera +X goes right and +Z goes down. Both ramp
    // channels must advance even when the entire patch has constant Y.
    const k = 4 * start;
    assert.ok(sampled.data[k + 12] - sampled.data[k] > 10, name + " lost width");
    assert.ok(sampled.data[k + 4 * width * 7 + 1] - sampled.data[k + 1] > 25, name + " lost height");
  }
}
