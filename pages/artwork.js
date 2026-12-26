import { subjectCenter } from "./framing.js";
import { muralUV, muralZones } from "./mural.js";
import { tilePartners } from "./surface.js";
// Read only raster formats. Check the frame size before asking the browser
// to allocate decoded pixels, including images with a misleading extension.
function dimensions(bytes) {
  const view = new DataView(bytes);
  if (bytes.byteLength < 24) return;
  const u = (i) => view.getUint8(i);
  if (
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    view.getUint32(12) === 0x49484452
  )
    return [view.getUint32(16), view.getUint32(20), "image/png"];
  if (view.getUint16(0) === 0xffd8) {
    for (let i = 2; i + 9 < view.byteLength && u(i) === 255;) {
      if (u(i + 1) === 255) {
        i++;
        continue;
      }
      const type = u(i + 1),
        length = view.getUint16(i + 2);
      if (type >= 0xc0 && type <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(type))
        return [view.getUint16(i + 7), view.getUint16(i + 5), "image/jpeg"];
      if (length < 2 || type === 0xda) break;
      i += length + 2;
    }
  }
  if (view.byteLength >= 30 && view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250) {
    const frame = view.getUint32(12);
    if (frame === 0x56503858)
      return [
        1 + (view.getUint32(24, true) & 0xffffff),
        1 + view.getUint16(27, true) + 65536 * u(29),
        "image/webp",
      ];
    if (frame === 0x5650384c)
      return [
        1 + (view.getUint16(21, true) & 16383),
        1 + ((view.getUint32(21, true) >>> 14) & 16383),
        "image/webp",
      ];
    if (frame === 0x56503820)
      return [view.getUint16(26, true) & 16383, view.getUint16(28, true) & 16383, "image/webp"];
  }
}

function palette({ data }) {
  const buckets = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const key = (data[i] >> 5) * 64 + (data[i + 1] >> 5) * 8 + (data[i + 2] >> 5);
    let entry = buckets.get(key);
    if (!entry) buckets.set(key, (entry = [0, 0, 0, 0]));
    entry[0]++;
    for (let c = 0; c < 3; c++) entry[c + 1] += data[i + c];
  }
  if (!buckets.size) throw new Error("This image is fully transparent. Choose visible artwork.");
  const picked = [];
  for (const [count, r, g, b] of [...buckets.values()].sort((a, b) => b[0] - a[0])) {
    const rgb = [r, g, b].map((x) => Math.round(x / count));
    if (picked.every((p) => Math.hypot(p[0] - rgb[0], p[1] - rgb[1], p[2] - rgb[2]) > 60)) picked.push(rgb);
    if (picked.length === 3) break;
  }
  return picked.map((rgb) => "#" + rgb.map((x) => x.toString(16).padStart(2, "0")).join(""));
}

export async function readArt(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error("Choose an image under 25 MB.");
  const info = dimensions(await file.slice(0, 1024 * 1024).arrayBuffer());
  if (!info) throw new Error("Choose a JPG, PNG or WebP image.");
  const [w, h, type] = info;
  if (!w || !h || Math.max(w, h) > 16384 || w * h > 50_000_000)
    throw new Error("Choose an image up to 50 megapixels and 16,384 pixels per side.");
  const url = URL.createObjectURL(new Blob([file], { type }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error("Cannot read this image. Try saving it as a PNG.");
    });
    const c = document.createElement("canvas");
    const factor = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
    c.width = Math.max(1, Math.round(image.naturalWidth * factor));
    c.height = Math.max(1, Math.round(image.naturalHeight * factor));
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, c.width, c.height);
    return canvasAsset(c, file.name);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function canvasAsset(c, name) {
  const pixels = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  const colors = palette(pixels);
  // Premultiply in the source, so filtering across transparent edges
  // doesn't mix invisible black RGB into the paint.
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    data[i] *= a;
    data[i + 1] *= a;
    data[i + 2] *= a;
  }
  return { name, colors, pixels };
}

// Restore straight RGB for a preview or the lossless project asset. Stored
// working pixels are premultiplied to sample transparent logos cleanly.
export function assetCanvas(asset, limit = 2048) {
  const { width, height, data } = asset.pixels;
  const image = new ImageData(data.slice(), width, height);
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3];
    if (alpha > 0 && alpha !== 255)
      for (let c = 0; c < 3; c++) image.data[i + c] = (data[i + c] * 255) / alpha;
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").putImageData(image, 0, 0);
  if (Math.max(width, height) <= limit) return canvas;
  const scale = limit / Math.max(width, height);
  const thumb = document.createElement("canvas");
  thumb.width = Math.max(1, Math.round(width * scale));
  thumb.height = Math.max(1, Math.round(height * scale));
  thumb.getContext("2d").drawImage(canvas, 0, 0, thumb.width, thumb.height);
  return thumb;
}

// Model axes are left (-X), up (+Y), front (-Z). Quantizing the frame
// makes the artwork stable when the pointer crosses a curved panel or seam.
export function anchorFor(hit) {
  const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
  const { x, y, z } = hit.point;
  const side = Math.abs(normal.x),
    end = Math.abs(normal.z);
  if (normal.y > Math.max(side, end)) return { x, y, z, axis: 2, sign: 1 };
  if (side > end) return { x, y, z, axis: 1, sign: Math.sign(x) || 1 };
  return { x, y, z, axis: 3, sign: Math.sign(z) || 1 };
}

// Reflect at image edges so zooming out or moving a mural never leaves
// hard seams or unpainted strips at the image boundary.
function reflect(value, size) {
  const fold = Math.abs(value % (2 * size));
  return Math.min(size - 0.00001, fold > size ? 2 * size - fold : fold);
}

// Project from a body-space plane into native UV texels, never from the
// screenshot. Reject back faces to stop the image bleeding through the car.
const subjects = new WeakMap();
const zones = { sides: 1, nose: 2, rear: 3 };
export function project(surface, frame, image, state, length, mural = null, panelMap = null) {
  const { positions: p, normals: n, indices } = surface;
  const { anchor: a, scale, rotate, layout } = state;
  const tile = layout === "tile",
    both = a.axis === 1 && (layout === "copy" || layout === "mirror");
  const { width: w, height: h, data: source } = image;
  const peers = tile ? tilePartners(surface, length) : null;
  const zone = zones[state.muralPanel];
  const fit = mural && state.muralFit === "subject";
  if (fit && !subjects.has(image)) subjects.set(image, subjectCenter(image));
  const focus = fit ? subjects.get(image) : { u: 0.5, v: 0.5 };
  const center = state.muralCenter ?? { u: 0.5, v: 0.5 };
  // Fit the subject into the narrow painted door band. Compress only the
  // outer margins of square images to preserve more of their height.
  const width = (length * scale) / 100;
  const extent = length * Math.min(fit ? 1.9 : 1.52, (2 * h) / w);
  const spread = extent > length ? 4 * ((extent / length) ** 2 - 1) : 0;
  const angle = (rotate * Math.PI) / 180,
    cos = (Math.cos(angle) * w) / width,
    sin = (Math.sin(angle) * w) / width;
  const data = frame.data;
  const packed = new Uint32Array(data.buffer);
  packed.fill(0);
  let painted = 0;
  for (let i = 0; i < indices.length; i++) {
    const index = indices[i],
      j = 3 * index,
      k = 4 * index;
    if (zone && panelMap && panelMap[index] !== zone) continue;
    let x = p[j],
      y = p[j + 1],
      z = p[j + 2];
    let axis = a.axis,
      sign = a.sign;
    if (tile) {
      const other = peers[index] ? 3 * (peers[index] - 1) : j;
      if (other !== j) {
        x = (x + p[other]) / 2;
        y = (y + p[other + 1]) / 2;
        z = (z + p[other + 2]) / 2;
      }
      const nx = Math.abs(n[j] + n[other]),
        ny = Math.abs(n[j + 1] + n[other + 1]),
        nz = Math.abs(n[j + 2] + n[other + 2]);
      axis = ny > nx && ny > nz ? 2 : nx > nz ? 1 : 3;
      sign = axis === 1 ? Math.sign(x) : axis === 3 ? Math.sign(z) : 1;
    } else if (both) sign = x < 0 ? -1 : 1;
    if (!tile && !mural && n[j + axis - 1] * sign < 0.1) continue;
    // The projected graphic spans panel boundaries, but does not extend
    // to unrelated parallel surfaces facing the same direction.
    if (!tile && !mural) {
      const depth = axis === 1 ? x - a.x * a.sign * sign : axis === 2 ? y - a.y : z - a.z;
      if (Math.abs(depth) > length * 0.16) continue;
    }
    const offset = mural ? mural[2 * index] - center.u : 0;
    const dx = mural
      ? (offset * extent) / Math.sqrt(1 + spread * offset * offset)
      : axis === 1
        ? -(layout === "mirror" ? a.sign : sign) * (z - a.z)
        : sign * (x - a.x);
    const dy = mural ? (mural[2 * index + 1] - center.v) * extent * 0.5 : axis === 2 ? z - a.z : a.y - y;
    let u = cos * dx + sin * dy + w * focus.u,
      v = -sin * dx + cos * dy + h * focus.v;
    if (mural) {
      u = reflect(u, w);
      v = reflect(v, h);
    } else if (tile) {
      u -= Math.floor(u / w) * w;
      v -= Math.floor(v / h) * h;
    }
    if (u < 0 || v < 0 || u >= w || v >= h) continue;
    u = Math.max(0, u - 0.5);
    v = Math.max(0, v - 0.5);
    const left = Math.floor(u),
      top = Math.floor(v),
      fx = u - left,
      fy = v - top;
    const tl = (top * w + left) * 4,
      tr = tl + (left + 1 < w ? 4 : 0);
    const bl = tl + (top + 1 < h ? 4 * w : 0),
      br = bl + (tr - tl);
    const s0 = (1 - fx) * (1 - fy),
      s1 = fx * (1 - fy),
      s2 = (1 - fx) * fy,
      s3 = fx * fy;
    const alpha = source[tl + 3] * s0 + source[tr + 3] * s1 + source[bl + 3] * s2 + source[br + 3] * s3;
    if (alpha < 1) continue;

    data[k] = source[tl] * s0 + source[tr] * s1 + source[bl] * s2 + source[br] * s3;
    data[k + 1] = source[tl + 1] * s0 + source[tr + 1] * s1 + source[bl + 1] * s2 + source[br + 1] * s3;
    data[k + 2] = source[tl + 2] * s0 + source[tr + 2] * s1 + source[bl + 2] * s2 + source[br + 2] * s3;
    data[k + 3] = alpha;
    painted++;
  }
  return painted;
}

// Model-relative anchors keep a door logo on the same side when moving
// between meshes of different sizes. Always recompute from the same anchor.
export function relative(anchor, size) {
  return { ...anchor, x: anchor.x / size.x, y: anchor.y / size.y, z: anchor.z / size.z };
}
export function absolute(anchor, size) {
  return { ...anchor, x: anchor.x * size.x, y: anchor.y * size.y, z: anchor.z * size.z };
}

// Reproject only changed layers. Drop unused stamps immediately so a long
// undo history does not keep one full-size texture per pointer event.
export function compositor(surface, size) {
  const { mask } = surface;
  const frame = new ImageData(mask.width, mask.height),
    data = frame.data;
  let cache = new Map();
  return function compose(layers, baseColor) {
    const color = parseInt(baseColor.slice(1), 16);
    const r = color >> 16,
      g = (color >> 8) & 255,
      b = color & 255;
    for (let i = 0; i < data.length; i += 4) {
      const alpha = mask.data[i + 3];
      if (alpha) {
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
      } else data[i] = data[i + 1] = data[i + 2] = 0;
      data[i + 3] = alpha;
    }
    const stamps = new Map();
    const visible = [];
    let count = 0;
    for (const layer of layers) {
      if (!layer.visible || layer.opacity === 0) continue;
      const anchor = absolute(layer.anchor, size);
      let stamp = cache.get(layer);
      if (!stamp) {
        const pixels = new ImageData(mask.width, mask.height);
        const painted = project(
          surface,
          pixels,
          layer.pixels,
          { ...layer, anchor },
          size.z,
          layer.layout === "mural" ? muralUV(surface, size, layer.muralFit === "subject") : null,
          layer.layout === "mural" && zones[layer.muralPanel] ? muralZones(surface, size) : null,
        );
        stamp = { pixels, painted };
      }
      stamps.set(layer, stamp);
      visible.push({ ...layer, anchor, painted: stamp.painted });
      count += stamp.painted;
      const src = stamp.pixels.data,
        factor = layer.opacity / 100;
      for (const index of surface.indices) {
        const k = index * 4;
        if (!src[k + 3]) continue;
        const remain = 1 - (factor * src[k + 3]) / 255;
        data[k] = src[k] * factor + data[k] * remain;
        data[k + 1] = src[k + 1] * factor + data[k + 1] * remain;
        data[k + 2] = src[k + 2] * factor + data[k + 2] * remain;
      }
    }
    cache = stamps;
    return { frame, count, visible };
  };
}
