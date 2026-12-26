// Texel centers in glTF UV space and ImageData both start at the upper left.
// Build once per vehicle. Changing artwork or camera doesn't change the surface.
const MAPPED = 255;
const RADIUS = 4;

function rasterize(THREE, mesh, mask, positions, normals, state, panelIds, panelId) {
  const { width, height, data } = mask;
  const { geometry, matrixWorld } = mesh;
  const { position, normal, uv } = geometry.attributes;
  const { index, groups, drawRange } = geometry;
  const count = index ? index.count : position.count;
  const end = Math.min(count, drawRange.start + drawRange.count);
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrixWorld);
  const winding = matrixWorld.determinant() < 0 ? -1 : 1;
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3();
  const na = new THREE.Vector3(),
    nb = new THREE.Vector3(),
    nc = new THREE.Vector3();
  const face = new THREE.Vector3(),
    point = new THREE.Vector3(),
    n = new THREE.Vector3();

  for (const group of groups.length ? groups : [{ start: 0, count, materialIndex: 0 }]) {
    if (group.materialIndex !== 0) continue;
    const limit = Math.min(end, group.start + group.count);
    for (let i = Math.max(drawRange.start, group.start); i + 2 < limit; i += 3) {
      const ia = index ? index.getX(i) : i;
      const ib = index ? index.getX(i + 1) : i + 1;
      const ic = index ? index.getX(i + 2) : i + 2;
      const ax = uv.getX(ia) * width - 0.5,
        ay = uv.getY(ia) * height - 0.5;
      const bx = uv.getX(ib) * width - 0.5,
        by = uv.getY(ib) * height - 0.5;
      const cx = uv.getX(ic) * width - 0.5,
        cy = uv.getY(ic) * height - 0.5;
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx)));
      const x1 = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy)));
      const y1 = Math.min(height - 1, Math.floor(Math.max(ay, by, cy)));
      const abx = bx - ax,
        aby = by - ay,
        acx = cx - ax,
        acy = cy - ay;
      const area = abx * acy - aby * acx;
      if (x0 > x1 || y0 > y1 || Math.abs(area) < 1e-9) continue;

      a.fromBufferAttribute(position, ia).applyMatrix4(matrixWorld);
      b.fromBufferAttribute(position, ib).applyMatrix4(matrixWorld);
      c.fromBufferAttribute(position, ic).applyMatrix4(matrixWorld);
      face.subVectors(b, a).cross(point.subVectors(c, a));
      if (face.lengthSq() < 1e-24) continue;
      face.normalize().multiplyScalar(winding);
      if (normal) {
        na.fromBufferAttribute(normal, ia).applyNormalMatrix(normalMatrix);
        nb.fromBufferAttribute(normal, ib).applyNormalMatrix(normalMatrix);
        nc.fromBufferAttribute(normal, ic).applyNormalMatrix(normalMatrix);
      }

      // Signed area handles mirrored UV islands without flipping world normals.
      const inverse = 1 / area;
      for (let y = y0; y <= y1; ++y) {
        for (let x = x0, p = y * width + x; x <= x1; ++x, ++p) {
          if (state[p] || data[4 * p + 3] <= 128) continue;
          const s = ((x - ax) * acy - (y - ay) * acx) * inverse;
          const t = ((y - ay) * abx - (x - ax) * aby) * inverse;
          const r = 1 - s - t;
          if (Math.min(r, s, t) < -1e-7) continue;
          point.copy(a).multiplyScalar(r).addScaledVector(b, s).addScaledVector(c, t);
          point.toArray(positions, 3 * p);
          if (normal) {
            n.copy(na).multiplyScalar(r).addScaledVector(nb, s).addScaledVector(nc, t);
            if (n.lengthSq() < 1e-12) n.copy(face);
            else n.normalize();
          } else n.copy(face);
          n.toArray(normals, 3 * p);
          state[p] = MAPPED;
          panelIds[p] = panelId;
        }
      }
    }
  }
}

// Only perimeter pixels can be nearest to an unmapped pixel. Keep squared
// distance in state until the pass ends so new candidates never propagate.
function extend(mask, state, nearest, inside) {
  const { width, height, data } = mask;
  let count = 0;
  for (let p = 0; p < state.length; ++p) {
    if (state[p] !== MAPPED) continue;
    if (inside) ++count;
    const x = p % width;
    if (
      x > 0 &&
      x + 1 < width &&
      state[p - 1] === MAPPED &&
      state[p + 1] === MAPPED &&
      state[p - width] === MAPPED &&
      state[p + width] === MAPPED
    )
      continue;
    const y = (p - x) / width;
    const dx0 = Math.max(-RADIUS, -x),
      dx1 = Math.min(RADIUS, width - x - 1);
    const dy0 = Math.max(-RADIUS, -y),
      dy1 = Math.min(RADIUS, height - y - 1);
    for (let dy = dy0; dy <= dy1; ++dy) {
      for (let dx = dx0; dx <= dx1; ++dx) {
        const q = p + dy * width + dx;
        const d = dx * dx + dy * dy;
        if (state[q] === MAPPED || d > RADIUS * RADIUS || (state[q] && state[q] <= d)) continue;
        if (data[4 * q + 3] > 128 !== inside) continue;
        if (!state[q]) ++count;
        state[q] = d;
        nearest[q] = p;
      }
    }
  }
  return count;
}

/** Return world XYZ and unit normal triples at 3*p, where p = y*width+x.
 *  panelIds identifies the native mesh at each texel (zero for bleed).
 *  indices contains painted pixels. padding holds [destination, source] pairs
 *  for RGB bleed outside the mask and never modifies the original alpha.
 */
export function buildSurface(THREE, panels, mask) {
  const size = mask.width * mask.height;
  const positions = new Float32Array(3 * size);
  const normals = new Float32Array(3 * size);
  const state = new Uint8Array(size);
  const panelIds = panels.length > 255 ? new Uint16Array(size) : new Uint8Array(size);
  for (let i = 0; i < panels.length; i++)
    rasterize(THREE, panels[i], mask, positions, normals, state, panelIds, i + 1);

  const nearest = new Uint32Array(size);
  const indices = new Uint32Array(extend(mask, state, nearest, true));
  const copies = [];
  for (let p = 0, k = 0; p < size; ++p) {
    if (!state[p]) continue;
    if (state[p] !== MAPPED) {
      copies.push(p, nearest[p]);
      const src = 3 * nearest[p];
      positions.copyWithin(3 * p, src, src + 3);
      normals.copyWithin(3 * p, src, src + 3);
      state[p] = MAPPED;
    }
    indices[k++] = p;
  }
  const padding = new Uint32Array(2 * extend(mask, state, nearest, false));
  for (let p = 0, k = 0; p < size; ++p) {
    if (!state[p] || state[p] === MAPPED) continue;
    padding[k++] = p;
    padding[k++] = nearest[p];
  }
  return { positions, normals, indices, padding, panelIds, copies: Uint32Array.from(copies) };
}

const topology = new WeakMap();
const folded = new WeakMap();

// Cybertruck's tailgate meets its flanks at almost 90°. Its front corners
// are beveled. Keep these matches separate from smooth-surface constraints:
// the normal field changes sharply here even when the artwork is continuous.
export function bodyPairs(surface, length) {
  const smooth = edgePairs(surface, length);
  return folded.get(surface) ?? smooth;
}

function truckCorner(p, n, a, b, d) {
  if (d > 0.016 ** 2 || Math.abs(p[a]) < 0.7 || Math.abs(p[a + 2]) < 2) return false;
  if (Math.abs(n[a]) < Math.abs(n[b])) [a, b] = [b, a];
  if (n[a] * Math.sign(p[a]) < 0.84) return false;
  const rear = p[b + 2] > 0;
  if (rear ? n[b + 2] < 0.8 : n[b + 1] < 0.8 && n[b + 2] > -0.6) return false;
  const dot = n[a] * n[b] + n[a + 1] * n[b + 1] + n[a + 2] * n[b + 2];
  if (dot < -0.18 || dot > (rear ? 0.18 : 0.73)) return false;
  // Reject adjacent corners or staggered samples far apart along the crease.
  const x = n[a + 1] * n[b + 2] - n[a + 2] * n[b + 1];
  const y = n[a + 2] * n[b] - n[a] * n[b + 2];
  const z = n[a] * n[b + 1] - n[a + 1] * n[b];
  const along = x * (p[a] - p[b]) + y * (p[a + 1] - p[b + 1]) + z * (p[a + 2] - p[b + 2]);
  return along * along <= 0.004 ** 2 * (x * x + y * y + z * z);
}

// Label four-connected islands on each mesh before adding bleed. On the
// Cybertruck the door and fender footprints touch in the native UV map.
// Joining them here would hide a real panel cut from both paint and checks.
export function edgePairs(surface, length) {
  if (topology.has(surface)) return topology.get(surface);
  const {
    positions: p,
    normals: n,
    indices,
    panelIds,
    copies = [],
    mask: { width: w, height: h },
  } = surface;
  const labels = new Uint32Array(w * h),
    queue = new Uint32Array(indices.length),
    edge = [];
  for (const i of indices) labels[i] = 1;
  for (let i = 0; i < copies.length; i += 2) labels[copies[i]] = 0;
  const offsets = [-1, 1, -w, w];
  let id = 1;
  for (const start of indices) {
    if (labels[start] !== 1) continue;
    queue[0] = start;
    labels[start] = ++id;
    const firstEdge = edge.length;
    let end = 1;
    for (let k = 0; k < end; k++) {
      const i = queue[k],
        x = i % w;
      let border = false;
      for (const step of offsets) {
        const q = i + step;
        if (
          (step === -1 && x === 0) ||
          (step === 1 && x === w - 1) ||
          !labels[q] ||
          (panelIds && panelIds[i] !== panelIds[q])
        ) {
          border = true;
          continue;
        }
        if (labels[q] !== 1) continue;
        queue[end++] = q;
        labels[q] = id;
      }
      if (border) edge.push(i);
    }
    // A grazing return face can rasterize as a chain of disconnected
    // single-pixel slivers. Require at least one 2×2 patch behind the edge.
    let supported = false;
    for (let k = 0; k < end && !supported; k++) {
      const i = queue[k];
      supported = i % w < w - 1 && labels[i + 1] === id && labels[i + w] === id && labels[i + w + 1] === id;
    }
    if (!supported) edge.length = firstEdge;
  }

  // Seek mutual nearest edges within ~17 mm on a sedan. Nearby parallel
  // sheets, folds and return faces are poor witnesses for a continuous join.
  const gap = length * 0.0036,
    grid = new Map(),
    adjacent = [];
  for (let z = -1; z <= 1; z++)
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) adjacent.push(x + 1024 * y + 1048576 * z);
  const link = new Int32Array(edge.length),
    other = new Int32Array(edge.length).fill(-1);
  const best = new Float64Array(edge.length).fill(gap * gap);
  const truck = surface.slug === "cybertruck";
  const corners = [];
  for (let i = 0; i < edge.length; i++) {
    const a = 3 * edge[i],
      x = p[a],
      y = p[a + 1],
      z = p[a + 2];
    const key = Math.floor(x / gap) + 1024 * Math.floor(y / gap) + 1048576 * Math.floor(z / gap);
    for (const offset of adjacent) {
      for (let j = grid.get(key + offset) ?? -1; j >= 0; j = link[j]) {
        if (labels[edge[i]] === labels[edge[j]]) continue;
        const b = 3 * edge[j],
          dx = x - p[b],
          dy = y - p[b + 1],
          dz = z - p[b + 2];
        const d = dx * dx + dy * dy + dz * dz;
        if (truck && panelIds[edge[i]] !== panelIds[edge[j]] && truckCorner(p, n, a, b, d)) {
          corners.push({ a: edge[i], b: edge[j], d });
          continue;
        }
        if (d >= best[i] && d >= best[j]) continue;
        if (n[a] * n[b] + n[a + 1] * n[b + 1] + n[a + 2] * n[b + 2] < 0.86) continue;
        const depth = dx * (n[a] + n[b]) + dy * (n[a + 1] + n[b + 1]) + dz * (n[a + 2] + n[b + 2]);
        if (depth * depth > d) continue;
        if (d < best[i]) {
          best[i] = d;
          other[i] = j;
        }
        if (d < best[j]) {
          best[j] = d;
          other[j] = i;
        }
      }
    }
    link[i] = grid.get(key) ?? -1;
    grid.set(key, i);
  }
  const pairs = [];
  for (let i = 0; i < other.length; i++) {
    const j = other[i];
    if (j > i && other[j] === i) pairs.push(edge[i], edge[j]);
  }
  if (truck) {
    const all = pairs.slice(),
      used = new Set(pairs);
    // Unequal sampling densities can point two flank pixels at the same
    // end pixel. Claim the closest eligible pair first, use each only once.
    corners.sort((a, b) => a.d - b.d);
    for (const { a, b } of corners) {
      if (used.has(a) || used.has(b)) continue;
      all.push(a, b);
      used.add(a);
      used.add(b);
    }
    folded.set(surface, all);
  }
  topology.set(surface, pairs);
  return pairs;
}

// Tiles and murals sample once per physical join, even where panel normals
// select different projection planes. Copies inherit the same partner.
const partners = new WeakMap();
export function tilePartners(surface, length) {
  if (partners.has(surface)) return partners.get(surface);
  const { mask, copies = [] } = surface;
  const peer = new Uint32Array(mask.width * mask.height);
  const paired = edgePairs(surface, length);
  for (let i = 0; i < paired.length; i += 2) {
    const a = paired[i],
      b = paired[i + 1];
    peer[a] = b + 1;
    peer[b] = a + 1;
  }
  for (let i = 0; i < copies.length; i += 2) peer[copies[i]] = peer[copies[i + 1]];
  partners.set(surface, peer);
  return peer;
}
