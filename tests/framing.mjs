// node tests/framing.mjs
import assert from "node:assert/strict";
import { subjectCenter } from "../pages/framing.js";

function image(draw, width = 192, height = 128) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const rgba = draw((x + 0.5) / width, (y + 0.5) / height, x, y);
      if (rgba) data.set(rgba, 4 * (y * width + x));
    }
  return { width, height, data };
}

function check(name, pixels, u, v, epsilon = 0.025) {
  const original = pixels.data.slice();
  const point = subjectCenter(pixels);
  assert.ok(
    Math.abs(point.u - u) < epsilon && Math.abs(point.v - v) < epsilon,
    name + " expected " + [u, v] + " got " + JSON.stringify(point),
  );
  assert.deepEqual(pixels.data, original, name + " mutated pixels");
  assert.deepEqual(subjectCenter(pixels), point, name + " was not repeatable");
}

const red = [218, 22, 47, 255],
  black = [0, 0, 0, 255],
  white = [255, 255, 255, 255];
check(
  "empty",
  image(() => null),
  0.5,
  0.5,
);
check(
  "solid color",
  image(() => red),
  0.5,
  0.5,
);
check(
  "single translucent pixel",
  image(() => [0, 31, 64, 64], 1, 1),
  0.5,
  0.5,
);
check(
  "uniform gradient",
  image((u) => [u * 255, u * 255, u * 255, 255]),
  0.5,
  0.5,
);

const logo = (u, v) => Math.abs(u - 0.78) < 0.075 && Math.abs(v - 0.29) < 0.09;
check(
  "transparent logo",
  image((u, v) => (logo(u, v) ? black : null)),
  0.78,
  0.29,
);
check(
  "dim alpha and hidden RGB",
  image((u, v) => (logo(u, v) ? [8, 0, 0, 8] : [0, 255, 0, 0]), 357, 151),
  0.78,
  0.29,
);
check(
  "opaque badge",
  image((u, v) => (logo(u, v) ? red : white)),
  0.74,
  0.3,
  0.05,
);
check(
  "thin transparent line",
  image((u, v, x) => (x === 31 ? white : null), 513, 15),
  0.12,
  0.5,
);
check(
  "corner shift clamp",
  image((u, v) => (u < 0.05 && v > 0.95 ? red : null)),
  0.12,
  0.88,
);

// Red and green have identical approximate luminance. Hue is still evidence.
check(
  "color contrast",
  image((u, v) => (Math.hypot(u - 0.32, v - 0.61) < 0.1 ? [255, 0, 0, 255] : [0, 76, 0, 255])),
  0.32,
  0.61,
  0.04,
);
// The checkerboard averages to its background at grid scale.
check(
  "detail within cells",
  image(
    (u, v, x, y) =>
      Math.hypot(u - 0.69, v - 0.41) < 0.1 ? ((x + y) % 2 ? black : white) : [128, 128, 128, 255],
    256,
    256,
  ),
  0.69,
  0.41,
);
check(
  "border stripe",
  image((u) => (u < 0.02 ? white : black)),
  0.5,
  0.5,
);
check(
  "wide side border",
  image((u) => (u < 0.09 ? white : black)),
  0.5,
  0.5,
);
check(
  "bounded photo shift",
  image((u, v) => (Math.hypot(u - 0.84, v - 0.15) < 0.06 ? red : white)),
  0.77,
  0.23,
);
check(
  "isolated edge bright spot",
  image((u, v) => (u < 0.018 && v < 0.035 ? white : black)),
  0.5,
  0.5,
);
check(
  "central cluster outweighs frame",
  image((u, v) => (u < 0.025 || Math.hypot(u - 0.62, v - 0.48) < 0.08 ? white : black)),
  0.62,
  0.48,
);
check(
  "balanced detail",
  image((u, v) => (Math.abs(Math.abs(u - 0.5) - 0.25) < 0.04 && Math.abs(v - 0.5) < 0.05 ? red : white)),
  0.5,
  0.5,
);
// A compact subject competes with isolated flecks on the opposite side.
check(
  "cluster over scattered marks",
  image((u, v) =>
    Math.hypot(u - 0.64, v - 0.52) < 0.1 ||
    (u < 0.4 && Math.abs((u % 0.09) - 0.045) < 0.016 && Math.abs((v % 0.16) - 0.08) < 0.014)
      ? red
      : null,
  ),
  0.64,
  0.52,
  0.04,
);
console.log(
  "PASS automatic framing, alpha, color, texture, edge suppression, shift limits and immutable input",
);
