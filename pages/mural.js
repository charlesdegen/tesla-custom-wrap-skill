import { tilePartners, edgePairs } from "./surface.js";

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
export function measure(surface, size, inset) {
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

// Flatten in meters first, independent of image aspect, camera or placement.
// A rounded footprint gives a continuous starting distance around the bumper.
// Blend out the arc on the hood before reaching its singular center.
const charts = new WeakMap();
function flatten(surface, size) {
  if (charts.has(surface)) return charts.get(surface);
  const { positions: p, normals: n, indices, mask, copies, panelIds } = surface;
  const w = mask.width;
  const count = w * mask.height;
  const zone = muralZones(surface, size);
  const pairs = edgePairs(surface, size.z);
  const uv = new Float32Array(2 * count);
  const r = Math.min(0.31 * size.x, 0.14 * size.z);
  const cx = size.x * 0.44 - r,
    cz = size.z * 0.49 - r;
  const turn = cx + cz + (Math.PI * r) / 2;
  for (const i of indices) {
    if (!panelIds[i]) continue;
    const j = 3 * i;
    const x = p[j],
      y = p[j + 1],
      z = p[j + 2];
    const a = Math.abs(x) - cx,
      b = Math.abs(z) - cz;
    const radial = Math.sqrt(Math.max(0, a) ** 2 + Math.max(0, b) ** 2);
    const t = Math.max(0, Math.min(1, (radial / r - 0.45) / 0.48));
    const mix = t * t * (3 - 2 * t);
    if (zone[i] === 1) {
      const arc = b <= 0 ? b : a > 0 ? r * Math.atan2(b, a) : (Math.PI * r) / 2 - a;
      uv[2 * i] = -Math.sign(x) * (z + Math.sign(z) * mix * (arc - b));
      uv[2 * i + 1] = -y;
    } else {
      const arc = a <= 0 ? a : b > 0 ? r * Math.atan2(a, b) : (Math.PI * r) / 2 - b;
      uv[2 * i] = Math.sign(x * z) * (Math.abs(x) + mix * (arc - a));
      uv[2 * i + 1] = -elevation(y, z, size.z) + 0.8 * mix * (radial - b);
    }
  }
  // Integrate tangent displacements. A minimal rotation from the averaged
  // normal to the chart's outward axis unfolds both pitch and yaw without
  // switching planes at a crease. Do not connect unrelated UV neighbors.
  const rhs = new Float32Array(uv.length);
  const edges = new Uint8Array(count);
  for (const stride of [6, 1]) {
    // The six-pixel pass distributes the correction over broad bends.
    // The one-pixel pass resolves local curvature and locks seam samples.
    const limit = (size.z * 0.01 * stride) ** 2;
    rhs.fill(0);
    edges.fill(0);
    function link(i, k, direction) {
      if (panelIds[i] !== panelIds[k] || zone[i] !== zone[k]) return;
      if (stride > 1) {
        const step = direction === 1 ? 1 : w;
        for (let q = i + step; q < k; q += step)
          if (panelIds[q] !== panelIds[i] || zone[q] !== zone[i]) return;
      }
      const j = 3 * i,
        l = 3 * k;
      const x = p[l] - p[j],
        y = p[l + 1] - p[j + 1],
        z = p[l + 2] - p[j + 2];
      if (x * x + y * y + z * z > limit) return;
      const nx = n[j] + n[l],
        ny = n[j + 1] + n[l + 1],
        nz = n[j + 2] + n[l + 2];
      const magnitude = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (magnitude < 1.7) return;
      const side = zone[i] === 1;
      const sign = side ? Math.sign(p[j]) : zone[i] === 2 ? -1 : 1;
      const denominator = magnitude + sign * (side ? nx : nz);
      if (denominator < 0.5) return;
      const depth = (sign * (side ? x : z)) / denominator;
      const du = sign * (side ? nz * depth - z : x - nx * depth);
      const dv = ny * depth - y;
      rhs[2 * i] -= du;
      rhs[2 * k] += du;
      rhs[2 * i + 1] -= dv;
      rhs[2 * k + 1] += dv;
      // Low nibble marks right/left/down/up, high nibble counts neighbors.
      edges[i] += direction + 16;
      edges[k] += 2 * direction + 16;
    }
    for (const i of indices) {
      if (!panelIds[i]) continue;
      if (i % w <= w - 1 - stride) link(i, i + stride, 1);
      link(i, i + w * stride, 4);
    }
    // Screened Poisson solve. The weak positional term keeps separate
    // islands registered. Cache the solve across edits and both fit modes.
    const weight = 0.00025 * stride * stride;
    for (const i of indices) {
      rhs[2 * i] += weight * uv[2 * i];
      rhs[2 * i + 1] += weight * uv[2 * i + 1];
    }
    // Fixed successive over-relaxation budget, damped at fine resolution
    // because enforcing equality on shared edges perturbs each sweep.
    const relax = stride === 1 ? 1.45 : 1.8;
    for (let sweep = 0; sweep < 12; sweep++) {
      for (let m = 0; m < indices.length; m++) {
        const i = indices[m],
          e = edges[i];
        if (!e) continue;
        const j = 2 * i;
        let u = rhs[j],
          v = rhs[j + 1];
        if (e & 1) {
          u += uv[j + 2 * stride];
          v += uv[j + 2 * stride + 1];
        }
        if (e & 2) {
          u += uv[j - 2 * stride];
          v += uv[j - 2 * stride + 1];
        }
        if (e & 4) {
          u += uv[j + 2 * w * stride];
          v += uv[j + 2 * w * stride + 1];
        }
        if (e & 8) {
          u += uv[j - 2 * w * stride];
          v += uv[j - 2 * w * stride + 1];
        }
        const scale = 1 / ((e >> 4) + weight);
        uv[j] += relax * (u * scale - uv[j]);
        uv[j + 1] += relax * (v * scale - uv[j + 1]);
      }
      // Use a common sample on both sides of each join. Enforce this on
      // the fine grid so adjacent pixels ease into the shared coordinate.
      if (stride === 1)
        for (let m = 0; m < pairs.length; m += 2) {
          const a = 2 * pairs[m],
            b = 2 * pairs[m + 1];
          uv[a] = uv[b] = 0.5 * (uv[a] + uv[b]);
          uv[a + 1] = uv[b + 1] = 0.5 * (uv[a + 1] + uv[b + 1]);
        }
    }
  }
  for (let k = 0; k < copies.length; k += 2) {
    const j = 2 * copies[k],
      l = 2 * copies[k + 1];
    uv[j] = uv[l];
    uv[j + 1] = uv[l + 1];
  }
  const result = { uv, turn, zone };
  charts.set(surface, result);
  return result;
}

// Coordinates are measured in 2:1 image frames. Continue beyond the frame
// instead of squeezing the outer columns of pixels over the fenders.
export function muralUV(surface, size, fit = false) {
  const cache = fit ? fittedMaps : maps;
  if (cache.has(surface)) return cache.get(surface);
  const { uv: chart } = flatten(surface, size);
  const zone = muralZones(surface, size);
  const bands = measure(surface, size, fit ? 0.05 : 0.01);
  const uv = new Float32Array(chart.length);
  for (const i of surface.indices) {
    const side = zone[i] === 1;
    const band = bands[side ? 1 : zone[i] === 2 ? 0 : 2];
    const height = (side ? band.height : Math.min(band.height, size.x * 0.41)) * (fit ? 1 : 1.22);
    const center = side ? Math.sign(surface.positions[3 * i]) * size.z * 0.03 : 0;
    uv[2 * i] = 0.5 + (chart[2 * i] - center) / (2 * height);
    uv[2 * i + 1] = 0.5 + (chart[2 * i + 1] + band.center) / height;
  }
  cache.set(surface, uv);
  return uv;
}

// Find the chart point closest to the saved body-space anchor. This keeps
// placements portable to another trim without storing a trim-specific texel.
export function placement(surface, size, anchor) {
  const chart = flatten(surface, size);
  const p = surface.positions;
  let best = Infinity,
    index = 0;
  for (const i of surface.indices) {
    const j = 3 * i;
    const dx = p[j] - anchor.x,
      dy = p[j + 1] - anchor.y,
      dz = p[j + 2] - anchor.z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < best) {
      index = i;
      best = d;
    }
  }
  return { ...chart, origin: chart.zone[index], u: chart.uv[2 * index], v: chart.uv[2 * index + 1] };
}
