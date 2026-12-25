// A flattened wrap lacks the original projection and layer boundaries. Match
// nearby same-facing surface samples in normalized vehicle space, then fill
// gaps on the destination map. Only direct correspondences count as matches.
const CELL = 0.007; // metres in the source model's projection plane
const bounds = ({ x, y, z }) => [x, y, z];
const center = (axis) => (axis === 1 ? 0 : 0.5);

function transfer(source, target, frame, filled) {
  const { positions: p, normals: n, indices } = source.surface;
  const { positions: q, normals: m, indices: dest } = target.surface;
  const src = source.frame.data,
    dst = frame.data;
  const extent = bounds(source.size),
    to = bounds(target.size);
  const ratio = extent.map((value, i) => value / to[i]);
  const next = new Uint32Array(source.frame.width * source.frame.height);
  let matched = 0;

  // Use the dominant normal to choose the lookup plane. Index oblique
  // surfaces in more than one plane to keep curved edges searchable.
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3,
      v = (axis + 2) % 3;
    const left = extent[u] * center(u),
      top = extent[v] * center(v);
    const stride = Math.ceil(extent[u] / CELL) + 3,
      rows = Math.ceil(extent[v] / CELL) + 3;
    const cells = new Uint32Array(stride * rows);
    function bin(x, y) {
      const column = 1 + Math.floor((x + left) / CELL),
        row = 1 + Math.floor((y + top) / CELL);
      return column + row * stride;
    }
    for (const i of indices) {
      const j = 3 * i;
      if (src[4 * i + 3] <= 128 || Math.abs(n[j + axis]) < 0.25) continue;
      const cell = bin(p[j + u], p[j + v]);
      next[i] = cells[cell];
      cells[cell] = i + 1; // Zero marks an empty bucket, and pixel zero is valid.
    }
    for (const i of dest) {
      const j = 3 * i,
        ax = Math.abs(m[j]),
        ay = Math.abs(m[j + 1]),
        az = Math.abs(m[j + 2]);
      const dominant = ay > ax && ay > az ? 1 : ax > az ? 0 : 2;
      if (dominant !== axis) continue;
      const x = q[j + u] * ratio[u],
        y = q[j + v] * ratio[v],
        z = q[j + axis] * ratio[axis];
      const cell = bin(x, y);
      let nearest = -1,
        best = Infinity;
      for (let row = -stride; row <= stride; row += stride) {
        for (let col = -1; col <= 1; col++) {
          for (let k = cells[cell + row + col]; k; k = next[k - 1]) {
            const a = 3 * (k - 1);
            const dot = n[a] * m[j] + n[a + 1] * m[j + 1] + n[a + 2] * m[j + 2];
            if (dot < 0.65 || n[a + axis] * m[j + axis] <= 0) continue;
            const dz = (p[a + axis] - z) / extent[axis];
            if (Math.abs(dz) > 0.1) continue;
            const dx = p[a + u] - x,
              dy = p[a + v] - y;
            const distance = dx * dx + dy * dy;
            if (distance > 2.25 * CELL * CELL) continue;
            // Prefer lateral registration of lettering and stripes. Allow
            // modest depth changes from different fenders and door curvature.
            const score = distance + 0.01 * dz * dz + 0.0002 * (1 - dot);
            if (score < best || (score === best && k - 1 === i)) {
              nearest = k - 1;
              best = score;
            }
          }
        }
      }
      if (nearest < 0) continue;
      dst[4 * i] = src[4 * nearest];
      dst[4 * i + 1] = src[4 * nearest + 1];
      dst[4 * i + 2] = src[4 * nearest + 2];
      filled[i] = 1;
      matched++;
    }
  }
  return matched;
}

// An entirely unmatched island (e.g. a mirror absent on the source vehicle)
// takes a representative source color rather than a graphic from another part.
function commonColor({ frame: { data }, surface: { mask } }) {
  const bins = new Uint32Array(32768);
  let best = 0,
    sample = -1;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] <= 128 || mask.data[i + 3] <= 128) continue;
    const id = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
    if (++bins[id] > best) {
      best = bins[id];
      sample = i;
    }
  }
  if (sample < 0) throw new Error("The source wrap has no opaque paint to transfer.");
  return data.subarray(sample, sample + 3);
}

function fillGaps(frame, filled, fallback) {
  const { width: w, data } = frame;
  const queue = new Uint32Array(filled.length);
  let end = 0;
  for (let i = 0; i < filled.length; i++) if (filled[i]) queue[end++] = i;
  // Multi-source flood constrained to the mask. Never bridge a transparent
  // strip between islands or wrap around the left and right map borders.
  function copy(i, k) {
    if (filled[k] || !data[4 * k + 3]) return;
    data[4 * k] = data[4 * i];
    data[4 * k + 1] = data[4 * i + 1];
    data[4 * k + 2] = data[4 * i + 2];
    filled[k] = 1;
    queue[end++] = k;
  }
  for (let head = 0; head < end; head++) {
    const i = queue[head],
      x = i % w;
    if (x > 0) copy(i, i - 1);
    if (x + 1 < w) copy(i, i + 1);
    if (i >= w) copy(i, i - w);
    if (i + w < filled.length) copy(i, i + w);
  }
  for (let i = 0; i < filled.length; i++) {
    if (!filled[i] && data[4 * i + 3]) data.set(fallback, 4 * i);
  }
}

export function remap(source, target) {
  const { mask: original } = source.surface,
    { mask, indices } = target.surface;
  if (source.frame.width !== original.width || source.frame.height !== original.height)
    throw new Error("Use the source vehicle's native wrap dimensions.");
  const frame = new ImageData(mask.width, mask.height);
  const filled = new Uint8Array(mask.width * mask.height);
  for (let k = 3; k < frame.data.length; k += 4) frame.data[k] = mask.data[k];
  const matched = transfer(source, target, frame, filled);
  fillGaps(frame, filled, commonColor(source));
  return { frame, matched, total: indices.length };
}
