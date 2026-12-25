import { tilePartners } from "./surface.js";

const maps = new WeakMap();
const fittedMaps = new WeakMap();
const zones = new WeakMap();

// Choose a projection per native UV island. Switching projection on each
// triangle normal would break a subject across a curved fender or door crease.
// Keep the whole hood and bumper together, including their turned corners.
function endPanels(surface, size) {
  const { indices, copies = [], positions: p, mask } = surface;
  const w = mask.width;
  const chart = new Int8Array(w * mask.height);
  const queue = new Uint32Array(indices.length);
  const steps = [-1, 1, -w, w];
  for (const i of indices) chart[i] = 2;
  for (let i = 0; i < copies.length; i += 2) chart[copies[i]] = 0;
  for (const start of indices) {
    if (chart[start] !== 2) continue;
    let x = 0,
      z = 0,
      count = 1;
    queue[0] = start;
    chart[start] = 0;
    for (let k = 0; k < count; k++) {
      const i = queue[k];
      x += p[3 * i];
      z += p[3 * i + 2];
      for (const step of steps) {
        const j = i + step;
        if (chart[j] !== 2 || Math.abs((j % w) - (i % w)) > 1) continue;
        chart[j] = 0;
        queue[count++] = j;
      }
    }
    // Doors, rails, mirrors and side quarters are offset from the centerline.
    if (Math.abs(x) < count * size.x * 0.21 && Math.abs(z) > count * size.z * 0.2) {
      const end = Math.sign(z);
      for (let k = 0; k < count; k++) chart[queue[k]] = end;
    }
  }
  for (let i = 0; i < copies.length; i += 2) chart[copies[i]] = chart[copies[i + 1]];
  return chart;
}

// 0 = unmapped, 1 = both sides, 2 = hood and nose, 3 = hatch and tail.
// End panels own shared boundary samples on both sides of the seam.
export function muralZones(surface, size) {
  if (zones.has(surface)) return zones.get(surface);
  const chart = endPanels(surface, size);
  const peer = tilePartners(surface, size.z);
  const result = new Uint8Array(chart.length);
  for (const i of surface.indices) {
    const end = chart[i] || (peer[i] ? chart[peer[i] - 1] : 0);
    result[i] = end < 0 ? 2 : end > 0 ? 3 : 1;
  }
  zones.set(surface, result);
  return result;
}

// An end image drapes over the hood or hatch, then down its bumper. Increasing
// inboard distance and height both move toward the top of the image.
function elevation(y, z, length) {
  return y + 0.8 * (length / 2 - Math.abs(z));
}

// Measure the painted door band between the wheels, and the center of each
// end panel. Ignore extreme samples from trim returns and the narrow pillars.
function measure(surface, size, inset) {
  const { positions: p, normals: n, indices } = surface;
  const front = new Uint32Array(512),
    rear = new Uint32Array(512),
    side = new Uint32Array(512);
  const step = size.y / 256;
  for (const i of indices) {
    const j = 3 * i;
    const x = p[j],
      y = p[j + 1],
      z = p[j + 2];
    if (
      Math.abs(z) < size.z * 0.16 &&
      Math.abs(x) > size.x * 0.33 &&
      y < size.y * 0.75 &&
      Math.abs(n[j]) > 0.6 &&
      n[j] * x > 0
    ) {
      side[Math.floor(y / step)]++;
    } else if (
      Math.abs(x) < size.x * 0.1 &&
      Math.abs(z) > size.z * 0.2 &&
      (n[j + 1] > 0.35 || n[j + 2] * Math.sign(z) > 0.15)
    ) {
      const bins = z < 0 ? front : rear;
      bins[Math.floor(elevation(y, z, size.z) / step)]++;
    }
  }
  function band(bins, low, high) {
    const total = bins.reduce((a, b) => a + b, 0);
    let seen = 0;
    // Retain the nominal band for a surface with no samples in this view.
    for (let i = 0; total && i < bins.length; i++) {
      seen += bins[i];
      if (seen <= total * inset) low = (i + 1) / 256;
      if (seen >= total * (1 - inset)) {
        high = (i + 1) / 256;
        break;
      }
    }
    return { center: ((low + high) * size.y) / 2, height: Math.max(0.18, high - low) * size.y };
  }
  return [band(front, 0.2, 1.2), band(side, 0.15, 0.68), band(rear, 0.2, 0.9)];
}

// Keep the center near the artwork's 2:1 aspect ratio. Let the background
// span the longer wings. Soft margins carry edge colors onto the roof rails.
function spread(t, focus = 1) {
  let d = Math.abs(t);
  if (focus < 1) d /= Math.sqrt(focus * focus + (1 - focus * focus) * d * d);
  if (d > 0.9) d = 1 - 0.1 / (1 + 10 * (d - 0.9));
  return 0.5 + Math.sign(t) * 0.5 * d;
}

// Linear in the subject, then approach the image boundary with a continuous
// slope. Retain a small amount of the original wing spacing to avoid streaks.
function contain(t, shoulder) {
  const a = Math.abs(t);
  if (a <= shoulder) return 0.5 + 0.5 * t;
  const d = (a - shoulder) / (1 - shoulder);
  return 0.5 + 0.5 * Math.sign(t) * (shoulder + ((1 - shoulder) * d) / Math.sqrt(1 + d * d));
}

/** Normalized image coordinates at 2 * (y * mask.width + x), in top-left order. */
export function muralUV(surface, size, fit = false) {
  const cache = fit ? fittedMaps : maps;
  if (cache.has(surface)) return cache.get(surface);
  const { positions: p, indices, mask } = surface;
  const uv = new Float32Array(2 * mask.width * mask.height);
  const zone = muralZones(surface, size);
  const bands = measure(surface, size, fit ? 0.05 : 0.01);
  const peer = tilePartners(surface, size.z);
  // Place the image midpoint just forward of the door seam. Preserve a
  // little more horizontal space than a literal 2:1 fit for wide subjects.
  const halfLength = 0.44 * size.z;
  const center = -0.03 * size.z;
  const focus = Math.max(0.4, Math.min(0.62, (1.18 * bands[1].height) / halfLength));

  for (const i of indices) {
    const other = peer[i] ? peer[i] - 1 : i;
    const j = 3 * i,
      k = 3 * other;
    const x = (p[j] + p[k]) / 2,
      y = (p[j + 1] + p[k + 1]) / 2,
      z = (p[j + 2] + p[k + 2]) / 2;
    // Paired texels share a single sample at the join, even where an end
    // panel meets a wing. The factory UV rotation never determines lettering.
    const end = zone[i] === 1 ? 0 : zone[i] === 2 ? -1 : 1;
    const band = bands[1 + end];
    if (fit) {
      // A centered 2:1 subject uses one physical height as its half-width.
      // On the ends, limit that height to the width available on the hood.
      const height = end ? Math.min(band.height, size.x * 0.32) : band.height;
      const across = end ? end * x : x > 0 ? center - z : z - center;
      const up = end ? elevation(y, z, size.z) : y;
      const wing = spread(across / (end ? size.x * 0.39 : halfLength));
      uv[2 * i] = 0.92 * contain(across / height, 0.48) + 0.08 * wing;
      uv[2 * i + 1] = contain((2 * (band.center - up)) / height, 0.88);
    } else if (end) {
      uv[2 * i] = spread((end * x) / (size.x * 0.39));
      uv[2 * i + 1] = spread(
        (2 * (band.center - elevation(y, z, size.z))) / band.height,
        Math.max(0.6, (size.x * 0.39) / band.height),
      );
    } else {
      // The right camera looks toward -X. Reverse longitude there so text
      // reads left to right on both sides, with the subject over the doors.
      const along = (z - center) / (halfLength - Math.sign(z - center) * center);
      uv[2 * i] = spread(x > 0 ? -along : along, focus);
      uv[2 * i + 1] = spread((2 * (band.center - y)) / band.height);
    }
  }
  cache.set(surface, uv);
  return uv;
}
