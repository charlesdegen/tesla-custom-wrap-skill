// Continuous panorama and separate, readable front, side and rear marks.
// A body point has the same coordinates regardless of the UV island that
// supplied it. Mix colors over the shoulders, never two offsets through
// the rocket. This keeps the subject out of the corner transition.
import { measure, muralUV, muralZones } from "./mural.js";
import { edgePairs } from "./surface.js";

const frames = new WeakMap();

function ramp(lo, hi, value) {
  const t = Math.min(1, Math.max(0, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

function frame(surface, size) {
  if (frames.has(surface)) return frames.get(surface);
  const { positions: p, indices, mask, copies } = surface;
  const [nose, doors, tail] = measure(surface, size, 0.01);
  const beam = size.x,
    length = size.z;
  const n = mask.width * mask.height;
  const sides = new Float32Array(n * 2),
    ends = new Float32Array(n * 2);
  const marks = new Float32Array(n * 2),
    mix = new Float32Array(n);
  const unrolled = muralUV(surface, size),
    zones = muralZones(surface, size);
  // Fractions of the measured end band. Clear the refreshed light bars,
  // the Model 3 trunk joint and the Model S license plate recess.
  const noseOffset =
    surface.slug?.startsWith("modely-") ||
    surface.slug === "models-2025-plaid" ||
    surface.slug === "model3-2024-performance"
      ? -0.376
      : -0.32;
  const tailOffset =
    {
      model3: -0.052,
      "model3-2024-base": -0.123,
      "model3-2024-performance": -0.123,
      "models-2021": -0.264,
      "models-2025-plaid": -0.264,
      cybertruck: -0.06,
    }[surface.slug] ?? -0.17;
  const doorHeight = doors.height * 1.22;
  for (const i of indices) {
    if (!surface.panelIds[i]) continue;
    const j = i * 3,
      k = i * 2,
      x = p[j],
      y = p[j + 1],
      z = p[j + 2];
    const lateral = Math.abs(x) / beam,
      along = Math.abs(z) / length;
    // Unfold the doors as usual. Before crossing a panel boundary, ease
    // into a common elevation and fore/aft distance on the entire shell.
    const door = zones[i] === 1 ? 1 - ramp(0.17, 0.285, along) : 0;
    const u = 0.5 - (Math.sign(x) * (z + 0.03 * length)) / (2 * doorHeight);
    const v = 0.5 + (doors.center - y) / doorHeight;
    sides[k] = u + door * (unrolled[k] - u);
    sides[k + 1] = v + door * (unrolled[k + 1] - v);
    const front = z < 0;
    const band = front ? nose : tail;
    const rise = y + 0.8 * (length / 2 - Math.abs(z));
    const height = front ? Math.min(0.575 * beam, 0.95 * band.height) : Math.max(0.42 * beam, band.height);
    const across = Math.sign(z) * x;
    // Front artwork spans the center hood and rolls over its leading edge.
    // The rear uses the environment from the outer part of the panorama.
    ends[k] = 0.5 + across / (2 * height);
    ends[k + 1] = 0.5 + (band.center + (front ? 0.08 : 0) * band.height - rise) / height;
    mix[i] = ramp(0.13, 0.25, along) * (1 - ramp(0.255, 0.436, lateral));
    // Normalize logo size by vehicle width, independent of trunk height.
    // Keep its center below the tail lights and the hood shut line.
    if (zones[i] === 1) {
      marks[k] = unrolled[k];
      marks[k + 1] = unrolled[k + 1];
    } else {
      const middle = band.center + (front ? noseOffset : tailOffset) * band.height;
      marks[k] = 0.5 + across / (0.81 * beam);
      marks[k + 1] = 0.5 + (middle - rise) / (0.405 * beam);
    }
  }
  const pairs = edgePairs(surface, length);
  function weld(a, b) {
    mix[a] = mix[b] = (mix[a] + mix[b]) / 2;
    for (const map of [sides, ends, marks]) {
      for (let c = 0; c < 2; c++) map[a * 2 + c] = map[b * 2 + c] = (map[a * 2 + c] + map[b * 2 + c]) / 2;
    }
  }
  for (let q = 0; q < pairs.length; q += 2) weld(pairs[q], pairs[q + 1]);
  for (let q = 0; q < copies.length; q += 2) {
    const a = copies[q],
      b = copies[q + 1];
    mix[a] = mix[b];
    for (const map of [sides, ends, marks]) {
      map[a * 2] = map[b * 2];
      map[a * 2 + 1] = map[b * 2 + 1];
    }
  }
  const result = { sides, ends, marks, mix };
  frames.set(surface, result);
  return result;
}

export function continuousScene(layer) {
  return (
    layer.layout === "mural" &&
    layer.muralPanel === "all" &&
    layer.recipe?.style?.startsWith("flight-v2-") &&
    layer.muralEdges === "soft" &&
    layer.muralFit !== "subject"
  );
}

export function markUV(surface, size) {
  return frame(surface, size).marks;
}

// Match the color blend during a drag. Switching charts at a fixed weight
// moves the whole scene abruptly when the pointer crosses a shoulder.
export function flightCenter(surface, size, index) {
  const { sides, ends, mix } = frame(surface, size);
  const a = mix[index];
  const blend = (i) => (1 - a) * sides[i] + a * ends[i];
  return { u: blend(2 * index), v: blend(2 * index + 1) };
}

// Ease into the outer pixels instead of reflecting spacecraft, suns and
// horizons back into the paint when the image is smaller than a panel.
function bound(t) {
  if (t < 0.16) return 0.16 / (2 - t / 0.16);
  if (t > 0.84) return 1 - 0.16 / (2 - (1 - t) / 0.16);
  return t;
}

function sample(image, u, v, color) {
  const { width: w, height: h, data } = image;
  const x = bound(u) * (w - 1),
    y = bound(v) * (h - 1);
  const i = Math.floor(x),
    j = Math.floor(y),
    fx = x - i,
    fy = y - j;
  const a = 4 * (j * w + i),
    b = a + 4 * w;
  for (let c = 0; c < 3; c++) {
    const top = data[a + c] + fx * (data[a + c + 4] - data[a + c]);
    const bottom = data[b + c] + fx * (data[b + c + 4] - data[b + c]);
    color[c] = top + fy * (bottom - top);
  }
}

export function paintFlight(surface, output, image, layer, size) {
  const { sides, ends, mix } = frame(surface, size);
  const { u, v } = layer.muralCenter ?? { u: 0.5, v: 0.5 };
  const angle = (layer.rotate * Math.PI) / 180,
    zoom = 100 / layer.scale;
  const cos = Math.cos(angle) * zoom,
    sin = Math.sin(angle) * zoom;
  const aspect = image.width / image.height;
  const left = new Float32Array(3),
    right = new Float32Array(3);
  const flank = layer.recipe.style === "flight-v2-mars" ? 0.175 : 0.82;
  const dst = output.data;
  new Uint32Array(dst.buffer).fill(0);
  let count = 0;
  for (const i of surface.indices) {
    const k = i * 2,
      a = mix[i];
    if (a < 1) {
      const x = 2 * (sides[k] - u),
        y = sides[k + 1] - v;
      sample(image, 0.5 + (cos * x + sin * y) / aspect, 0.5 + (cos * y - sin * x), left);
    }
    if (a > 0) {
      const x = 2 * (ends[k] - u),
        y = ends[k + 1] - v;
      const rear = surface.positions[i * 3 + 2] > 0;
      const sx = cos * x + sin * y,
        sy = cos * y - sin * x;
      if (rear) sample(image, flank + 0.16 * Math.tanh(0.85 * sx), 0.5 + 0.85 * sy, right);
      else sample(image, 0.5 + sx / aspect, 0.5 + sy, right);
    }
    for (let c = 0; c < 3; c++) dst[4 * i + c] = (1 - a) * left[c] + a * right[c];
    dst[4 * i + 3] = 255;
    count++;
  }
  return count;
}
