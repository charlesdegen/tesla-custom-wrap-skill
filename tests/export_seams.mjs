// node tests/export_seams.mjs
import assert from "node:assert/strict";
import { encodeWrap } from "../pages/export.js";

// Identical edge pixels surrounded by red on one UV island and blue on the other.
const width = 16,
  height = 8;
const source = new Uint8ClampedArray(width * height * 4);
for (let i = 0; i < width * height; i++)
  source.set(i % width < 8 ? [232, 15, 18, 255] : [8, 30, 222, 255], i * 4);
for (const i of [0, 15]) source.set([19, 171, 91, 255], i * 4);
for (const i of [48, 63]) source.set([36, 44, 52, 127], i * 4);
for (const i of [80, 95]) source.set([18, 41, 70, i === 80 ? 204 : 255], 4 * i);
source.set([127, 127, 127, 0], 32 * 4);
source.set([0, 0, 0, 216], 47 * 4);
const pairs = new Uint32Array([0, 15, 48, 63, 2, 13, 32, 47, 80, 95]);
const pixel = (data, i) => data.slice(i * 4, i * 4 + 4);

// Control only the encoder's reported size. Inspect the actual ImageData sent
// to the browser's PNG encoder at each quantization and pooling level.
async function encode(retries, seams) {
  let attempt = 0,
    encoded;
  const input = {
    width,
    height,
    getContext: () => ({ getImageData: () => ({ width, height, data: source.slice() }) }),
  };
  const output = {
    getContext: () => ({ putImageData: ({ data }) => (encoded = data.slice()) }),
    toBlob(done, type) {
      done({ type, size: attempt++ < retries ? 980_001 : 980_000 });
    },
  };
  globalThis.document = { createElement: () => output };
  try {
    const { blob, reduced } = await encodeWrap(input, "modely", seams, { data: source });
    assert.equal(attempt, retries + 1);
    assert.equal(reduced, retries > 0);
    assert.equal(blob.size, 980_000);
    return encoded;
  } finally {
    delete globalThis.document;
  }
}

for (let retry = 0; retry <= 6; retry++) {
  const plain = await encode(retry);
  const saved = await encode(retry, pairs);
  if (retry >= 4)
    assert.notDeepEqual(pixel(plain, 0), pixel(plain, 15), "Fixture must expose a pooling seam");
  for (const i of [0, 15, 48, 63]) assert.deepEqual(pixel(saved, i), pixel(source, i));
  assert.deepEqual(pixel(saved, 80).slice(0, 3), pixel(saved, 95).slice(0, 3));
  assert.equal(saved[4 * 80], 19, "Avoid tie rounding at partial alpha");
  for (const i of [2, 13, 32, 47]) assert.deepEqual(pixel(saved, i), pixel(plain, i));
  for (let i = 3; i < source.length; i += 4) assert.equal(saved[i], source[i]);
  assert.deepEqual(pixel(saved, 32), new Uint8ClampedArray(4));
}
await assert.rejects(encode(7, pairs), /980,000 bytes/);
console.log("PASS export seams, native alpha, transparency and size cap across all reductions");
