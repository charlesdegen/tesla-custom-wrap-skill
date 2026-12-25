// Texel centers in glTF UV space and ImageData both start at the upper left.
// Build once per vehicle. Changing artwork or camera doesn't change the surface.
const MAPPED = 255;
const RADIUS = 4;

function rasterize(THREE, mesh, mask, positions, normals, state) {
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
 *  indices contains painted pixels. padding holds [destination, source] pairs
 *  for RGB bleed outside the mask and never modifies the original alpha.
 */
export function buildSurface(THREE, panels, mask) {
  const size = mask.width * mask.height;
  const positions = new Float32Array(3 * size);
  const normals = new Float32Array(3 * size);
  const state = new Uint8Array(size);
  for (const panel of panels) rasterize(THREE, panel, mask, positions, normals, state);

  const nearest = new Uint32Array(size);
  const indices = new Uint32Array(extend(mask, state, nearest, true));
  for (let p = 0, k = 0; p < size; ++p) {
    if (!state[p]) continue;
    if (state[p] !== MAPPED) {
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
  return { positions, normals, indices, padding };
}
