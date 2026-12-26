// TESLA_MESH_DIR=/path/to/models node tests/export_pairs.mjs downloads/cover downloads/subject
// Supply one or more folders of native, continuous mural exports named <slug>.png.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { eachSurface } from "./surfaces.mjs";
import { bodyPairs, edgePairs } from "../pages/surface.js";

const folders = process.argv.slice(2);
const fullBody = folders[0] === "--full-body";
if (fullBody) folders.shift();
assert.ok(folders.length, "Usage: node tests/export_pairs.mjs <download-folder> [more-folders...]");

function decode(file, { width, height, data }) {
  const rgba = execFileSync(
    process.env.PYTHON || "python3",
    [
      "-c",
      `import sys
from PIL import Image
with Image.open(sys.argv[1], formats=["PNG"]) as image:
    if image.size != (int(sys.argv[2]), int(sys.argv[3])):
        raise ValueError(f"Wrong native size {image.size} for {sys.argv[1]}")
    sys.stdout.buffer.write(image.convert("RGBA").tobytes())`,
      file,
      String(width),
      String(height),
    ],
    { maxBuffer: data.length + 1024 },
  );
  assert.equal(rgba.length, data.length);
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] !== data[i]) assert.fail(file + " alpha mismatch at pixel " + (i - 3) / 4);
  }
  return rgba;
}

const totals = { files: 0, opaque: 0, partial: 0, failed: 0, maxDelta: 0 };
await eachSurface((slug, surface, size) => {
  const { mask } = surface;
  const pairs = (fullBody ? bodyPairs : edgePairs)(surface, size.z);
  assert.ok(pairs.length > 0 && pairs.length % 2 === 0, slug + " missing or incomplete seam pairs");
  for (const folder of folders) {
    const file = resolve(folder, slug + ".png");
    const rgba = decode(file, mask);
    const describe = (p) => {
      const channels = rgba.subarray(4 * p, 4 * p + 4).join(",");
      return "(" + (p % mask.width) + "," + Math.floor(p / mask.width) + ") RGBA [" + channels + "]";
    };
    let opaque = 0,
      partial = 0,
      failed = 0,
      maxDelta = 0,
      worst = "";
    for (let k = 0; k < pairs.length; k += 2) {
      const a = pairs[k],
        b = pairs[k + 1];
      const left = rgba[4 * a + 3],
        right = rgba[4 * b + 3];
      assert.ok(left > 128 && right > 128, file + " invalid native pair");
      if (left === 255 && right === 255) opaque++;
      else partial++;
      let delta = 0;
      for (let c = 0; c < 3; c++) delta = Math.max(delta, Math.abs(rgba[4 * a + c] - rgba[4 * b + c]));
      if (delta > maxDelta) {
        maxDelta = delta;
        worst = describe(a) + " vs " + describe(b);
      }
      if (delta) {
        if (failed++ < 3) console.error(file, describe(a), describe(b), "delta", delta);
      }
    }
    totals.files++;
    totals.opaque += opaque;
    totals.partial += partial;
    totals.failed += failed;
    totals.maxDelta = Math.max(totals.maxDelta, maxDelta);
    console.log(file, { opaque, partial, failed, maxDelta }, worst);
  }
});
assert.equal(totals.files, 12 * folders.length);
console.log("Export seam totals", { ...totals, pairs: totals.opaque + totals.partial });
assert.equal(totals.failed, 0, "Paired RGB differs in downloaded files");
