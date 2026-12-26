import { paddedMark, wordmarkAspect } from "./flight-logo.js";
import { continuousScene, markUV, paintFlight } from "./flight-wrap.js";
import { subjectCenter } from "./framing.js";
import { muralUV, muralZones, placement } from "./mural.js";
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

// A reflected photograph can repeat the subject above each wheel. For
// soft fill, average the outer eighth of each quadrant in premultiplied
// color and interpolate those four swatches beyond the image instead.
const borders = new WeakMap();
function borderColors(image) {
  if (borders.has(image)) return borders.get(image);
  const { data, width, height } = image;
  const colors = new Float32Array(16);
  const samples = 16 * 16 - 12 * 12; // Border taps per quadrant.
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      if (x >= 4 && x < 28 && y >= 4 && y < 28) continue;
      const q = (y >= 16 ? 8 : 0) + (x >= 16 ? 4 : 0);
      const i = 4 * (Math.floor(((x + 0.5) * width) / 32) + width * Math.floor(((y + 0.5) * height) / 32));
      for (let c = 0; c < 4; c++) colors[q + c] += data[i + c] / samples;
    }
  borders.set(image, colors);
  return colors;
}

// Project through the unrolled mesh into native texels. Keep the body-space
// facing and depth tests for decals to avoid painting through the car.
const subjects = new WeakMap();
const zones = { sides: 1, nose: 2, rear: 3 };
export function project(surface, frame, image, state, size) {
  const { positions: p, normals: n, indices } = surface;
  if (continuousScene(state)) return paintFlight(surface, frame, image, state, size);
  const { anchor: a, scale, rotate, layout } = state;
  const tile = layout === "tile",
    both = a.axis === 1 && (layout === "copy" || layout === "mirror");
  const { width: w, height: h, data: source } = image;
  const length = size.z;
  const fit = layout === "mural" && state.muralFit === "subject";
  const mural =
    layout !== "mural"
      ? null
      : state.recipe?.style === "spacex-wordmark-v2"
        ? markUV(surface, size)
        : muralUV(surface, size, fit);
  const zone = mural && zones[state.muralPanel];
  const panelMap = zone ? muralZones(surface, size) : null;
  const chart = mural ? null : placement(surface, size, a);
  if (fit && !subjects.has(image)) subjects.set(image, subjectCenter(image));
  const focus = fit ? subjects.get(image) : { u: 0.5, v: 0.5 };
  const center = state.muralCenter ?? { u: 0.5, v: 0.5 };
  // A single scale in both axes preserves the aspect ratio even outside
  // the subject. Wrapping happens after the rotation in source pixels.
  const width = (length * scale) / 100;
  const artHeight = state.recipe?.style === "spacex-wordmark-v2" ? paddedMark.inkWidth / wordmarkAspect : h;
  const extent = length * Math.min(fit ? 1.9 : 1.52, (2 * artHeight) / w);
  const border = mural && state.muralEdges === "soft" ? borderColors(image) : null;
  const angle = (rotate * Math.PI) / 180,
    cos = (Math.cos(angle) * w) / width,
    sin = (Math.sin(angle) * w) / width;
  const tileOrigin = tile
    ? chart.origin === 1
      ? -Math.sign(a.x) * chart.u
      : (chart.origin === 2 ? -1 : 1) * (chart.turn - Math.abs(chart.u))
    : 0;
  const data = frame.data;
  const packed = new Uint32Array(data.buffer);
  packed.fill(0);
  let painted = 0;
  for (let i = 0; i < indices.length; i++) {
    const index = indices[i],
      j = 3 * index,
      k = 4 * index;
    if (zone && panelMap && panelMap[index] !== zone) continue;
    let dx, dy;
    if (mural) {
      dx = (mural[2 * index] - center.u) * extent;
      dy = (mural[2 * index + 1] - center.v) * extent * 0.5;
    } else {
      const x = p[j],
        y = p[j + 1],
        z = p[j + 2];
      const sign = both ? (x < 0 ? -1 : 1) : a.sign;
      if (!tile) {
        if (n[j + a.axis - 1] * sign < 0.1) continue;
        const depth = a.axis === 1 ? x - a.x * a.sign * sign : a.axis === 2 ? y - a.y : z - a.z;
        if (Math.abs(depth) > length * 0.16) continue;
      }
      const region = chart.zone[index];
      const u = chart.uv[2 * index];
      dy = chart.uv[2 * index + 1] - chart.v;
      if (tile) {
        // Fold at the center of the nose and tail. A stripe travelling
        // down the doors keeps its phase as it turns onto the bumper.
        const along = region === 1 ? -Math.sign(x) * u : (region === 2 ? -1 : 1) * (chart.turn - Math.abs(u));
        dx = along - tileOrigin;
      } else {
        // Each end has its own origin. Equal chart coordinates on the
        // other deck or the opposite roof rail are separate placements.
        if (region !== 1 && chart.origin !== 1 && region !== chart.origin) continue;
        if (a.axis === 2 && chart.origin === 1 && x * a.x < 0) continue;
        dx = u - chart.u;
        if ((region === 1) !== (chart.origin === 1)) {
          dx += (region === 1 ? 1 : -1) * Math.sign(x * z) * chart.turn;
        }
        if (both && sign !== a.sign) dx = layout === "mirror" ? -dx - 2 * chart.u : dx + 2 * chart.u;
        if (a.axis === 2 && chart.origin === 1) {
          // On horizontal rails the side chart runs along Z. Rotate it
          // into the top camera's +X right, +Z down coordinate system.
          const side = Math.sign(a.x) || 1;
          const along = dx;
          dx = side * dy;
          dy = -side * along;
        } else if (a.axis === 2 && chart.origin === 2) {
          dx = -dx;
          dy = -dy;
        }
      }
    }
    let u = cos * dx + sin * dy + w * focus.u,
      v = -sin * dx + cos * dy + h * focus.v;
    const outside = border ? Math.max(0, -u / w, u / w - 1, -v / h, v / h - 1) : 0;
    const edgeU = outside ? Math.min(1, Math.max(0, u / w)) : 0;
    const edgeV = outside ? Math.min(1, Math.max(0, v / h)) : 0;
    if (mural && state.muralEdges !== "clear") {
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
    if (alpha < 1 && !outside) continue;

    data[k] = source[tl] * s0 + source[tr] * s1 + source[bl] * s2 + source[br] * s3;
    data[k + 1] = source[tl + 1] * s0 + source[tr + 1] * s1 + source[bl + 1] * s2 + source[br + 1] * s3;
    data[k + 2] = source[tl + 2] * s0 + source[tr + 2] * s1 + source[bl + 2] * s2 + source[br + 2] * s3;
    data[k + 3] = alpha;
    if (outside) {
      const t = Math.min(1, outside * 5);
      const blend = t * t * (3 - 2 * t);
      for (let c = 0; c < 4; c++) {
        const upper = border[c] * (1 - edgeU) + border[c + 4] * edgeU;
        const lower = border[c + 8] * (1 - edgeU) + border[c + 12] * edgeU;
        data[k + c] += blend * (upper * (1 - edgeV) + lower * edgeV - data[k + c]);
      }
    }
    if (data[k + 3]) painted++;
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
        const painted = project(surface, pixels, layer.pixels, { ...layer, anchor }, size);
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
