// Continuous panorama and separate, readable front, side and rear marks.
// A body point has the same coordinates regardless of the UV island that
// supplied it. Mix colors over the shoulders, never two offsets through
// the rocket. This keeps the subject out of the corner transition.
import { measure, muralUV, muralZones } from "./mural.js";
import { bodyPairs, edgePairs } from "./surface.js";

const frames = new WeakMap();
const repeats = new WeakMap();
const zones = { sides: 1, nose: 2, rear: 3 };

export function isPanorama(layer) {
  if (layer.layout !== "mural") return false;
  if (layer.muralEdges === "seamless") return true;
  // Retain the full-body projection on previously saved flight projects.
  return (
    layer.muralPanel === "all" &&
    layer.recipe?.style?.startsWith("flight-v2-") &&
    layer.muralEdges === "soft" &&
    layer.muralFit !== "subject"
  );
}

function repeating(layer) {
  return (
    layer.kind === "pattern" &&
    !layer.recipe.style.startsWith("livery-") &&
    !layer.recipe.style.startsWith("flight-") &&
    !layer.recipe.style.startsWith("spacex-wordmark")
  );
}

// Corresponding painted samples share a coordinate, including the one-pixel
// extensions used to cover the outer antialiased rim of a native template.
function join(surface, pairs, maps, mix) {
  for (let q = 0; q < pairs.length; q += 2) {
    const a = pairs[q],
      b = pairs[q + 1];
    if (mix) mix[a] = mix[b] = (mix[a] + mix[b]) / 2;
    for (const map of maps)
      for (let c = 0; c < 2; c++) map[a * 2 + c] = map[b * 2 + c] = (map[a * 2 + c] + map[b * 2 + c]) / 2;
  }
  const { copies } = surface;
  for (let q = 0; q < copies.length; q += 2) {
    const a = copies[q],
      b = copies[q + 1];
    if (mix) mix[a] = mix[b];
    for (const map of maps) {
      map[a * 2] = map[b * 2];
      map[a * 2 + 1] = map[b * 2 + 1];
    }
  }
}

function ramp(lo, hi, value) {
  const t = Math.min(1, Math.max(0, (value - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

function frame(surface, size) {
  if (frames.has(surface)) return frames.get(surface);
  const { positions: p, indices, mask } = surface;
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
  const truck = surface.slug === "cybertruck";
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
    const door = !truck && zones[i] === 1 ? 1 - ramp(0.17, 0.285, along) : 0;
    // A flat fascia barely changes Z as X moves inward. Continue the side
    // distance around both square ends instead of stretching the last column.
    const turn = truck
      ? ramp(0.285, 0.38, along) * Math.max(0, (z < 0 ? 0.382 : 0.374) * beam - Math.abs(x))
      : 0;
    const u = 0.5 - (Math.sign(x) * (z + Math.sign(z) * turn + 0.03 * length)) / (2 * doorHeight);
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
    mix[i] =
      ramp(0.13, 0.25, along) * (1 - (truck ? ramp(0.26, 0.398, lateral) : ramp(0.255, 0.436, lateral)));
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
  join(surface, bodyPairs(surface, length), [sides, ends], mix);
  // Independent marks never borrow a center from a perpendicular face.
  join(surface, edgePairs(surface, length), [marks]);
  // Convert unfolded end coordinates to vehicle widths. They use the same
  // physical scale along the center of the hood and across the fascia.
  const frontWidth = Math.min(0.575, (0.95 * nose.height) / beam);
  const rearWidth = Math.max(0.42, tail.height / beam);
  const result = { sides, ends, marks, mix, doorHeight, frontWidth, rearWidth };
  frames.set(surface, result);
  return result;
}

// A single continuous folded coordinate for repeating graphics. At either
// end the distance along the body turns into distance across the bumper,
// and hood depth unfolds vertically. A single sample keeps stripes sharp.
function patternUV(surface, size) {
  if (repeats.has(surface)) return repeats.get(surface);
  const { positions: p, indices, mask } = surface;
  const uv = new Float32Array(mask.width * mask.height * 2);
  const length = size.z,
    beam = size.x;
  const [, doors] = measure(surface, size, 0.01);
  const truck = surface.slug === "cybertruck";
  for (const i of indices) {
    if (!surface.panelIds[i]) continue;
    const j = 3 * i,
      x = Math.abs(p[j]),
      y = p[j + 1],
      z = p[j + 2];
    const across = x / beam,
      along = Math.abs(z) / length;
    const sideWidth = truck ? (z < 0 ? 0.382 : 0.374) : 0.42;
    const deck = ramp(0.15, 0.32, along) * (1 - ramp(0.24, sideWidth, across));
    const depth = length * 0.5 - Math.abs(z);
    const turn = ramp(0.23, 0.42, along) * (sideWidth * beam - x);
    uv[2 * i] = 0.5 + (z + Math.sign(z) * (turn + deck * depth)) / length;
    uv[2 * i + 1] = 0.5 + (doors.center - y - deck * 0.8 * depth) / length;
  }
  join(surface, bodyPairs(surface, length), [uv]);
  repeats.set(surface, uv);
  return uv;
}

export function markUV(surface, size) {
  return frame(surface, size).marks;
}

// Match the color blend during a drag. Switching charts at a fixed weight
// moves the whole scene abruptly when the pointer crosses a shoulder.
export function panoramaCenter(surface, size, layer, index) {
  if (repeating(layer)) {
    const uv = patternUV(surface, size);
    return { u: uv[index * 2], v: uv[index * 2 + 1] };
  }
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

// Estimate the footprint of a native texel on paint. Use the median of
// sparse neighbors so gaps, UV returns and copied margins cannot inflate it.
const spacing = new WeakMap();
function samplePitch(surface) {
  if (spacing.has(surface)) return spacing.get(surface);
  const { indices, panelIds, positions: p, mask } = surface,
    steps = [];
  for (let q = 0; q < indices.length; q += 101) {
    const i = indices[q],
      j = i + (q % 2 ? mask.width : 1);
    if (!panelIds[i] || panelIds[i] !== panelIds[j]) continue;
    const a = 3 * i,
      b = 3 * j;
    const d = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
    if (d > 0) steps.push(d);
  }
  steps.sort((a, b) => a - b);
  const pitch = steps[steps.length >> 1] || 0;
  spacing.set(surface, pitch);
  return pitch;
}

// Mip levels use the same premultiplied colors as the source. Filter before
// projection so sub-texel detail does not alias differently on adjacent panels.
const smaller = new WeakMap();
function filtered(source, footprint) {
  while (footprint > Math.SQRT2 && source.width > 2 && source.height > 2) {
    if (!smaller.has(source)) {
      const { width: w, height: h, data: src } = source;
      const width = Math.ceil(w / 2),
        height = Math.ceil(h / 2);
      const data = new Uint8ClampedArray(4 * width * height);
      for (let y = 0; y < h; y += 2) {
        const dy = y + 1 < h ? 4 * w : 0;
        for (let x = 0; x < w; x += 2) {
          const dx = x + 1 < w ? 4 : 0;
          const a = (y * w + x) * 4,
            b = 2 * (y * width + x);
          for (let c = 0; c < 4; c++)
            data[b + c] = (src[a + c] + src[a + c + dx] + src[a + c + dy] + src[a + c + dx + dy]) / 4;
        }
      }
      smaller.set(source, { width, height, data });
    }
    source = smaller.get(source);
    footprint /= 2;
  }
  return source;
}

// Interpolate premultiplied RGBA. Wrap the neighboring texel on both axes
// for periodic tiles. Even a 1px-wide photograph has valid taps.
function sample(image, u, v, color, tile = false) {
  const { width: w, height: h, data } = image;
  const x = tile ? (u - Math.floor(u)) * w : bound(u) * (w - 1);
  const y = tile ? (v - Math.floor(v)) * h : bound(v) * (h - 1);
  const i = Math.floor(x),
    j = Math.floor(y),
    fx = x - i,
    fy = y - j;
  const dx = i + 1 < w ? 4 : tile ? -4 * i : 0;
  const dy = j + 1 < h ? 4 * w : tile ? -4 * j * w : 0;
  const a = 4 * (j * w + i),
    b = a + dy;
  for (let c = 0; c < 4; c++) {
    const top = data[a + c] + fx * (data[a + c + dx] - data[a + c]);
    const bottom = data[b + c] + fx * (data[b + c + dx] - data[b + c]);
    color[c] = top + fy * (bottom - top);
  }
}

export function paintPanorama(surface, output, image, layer, size, focus) {
  const { u, v } = layer.muralCenter ?? { u: 0.5, v: 0.5 };
  const tile = repeating(layer);
  const flight = layer.recipe?.style?.startsWith("flight-v2-");
  const livery = layer.recipe?.style === "livery-v1";
  const signature = layer.recipe?.style === "livery-v2";
  const aspect = image.width / image.height;
  const angle = (layer.rotate * Math.PI) / 180;
  // Keep square and portrait subjects proportional. Fit subject uses the
  // same image-space focus as the region layouts without cropping the sides.
  const fit = layer.muralFit === "subject";
  const factor = tile || flight ? 1 : Math.min(1, aspect / (fit ? 1.6 : 2.1)) * (fit ? 1.14 : 1);
  const zoom = (factor * 100) / layer.scale;
  const cos = Math.cos(angle) * zoom,
    sin = Math.sin(angle) * zoom;
  const region = zones[layer.muralPanel];
  const chart = region && muralZones(surface, size);
  const uv = tile && patternUV(surface, size);
  const maps = !tile && frame(surface, size);
  if (layer.muralEdges === "seamless") {
    const footprint =
      samplePitch(surface) * zoom * (tile ? image.width / size.z : image.height / maps.doorHeight);
    image = filtered(image, footprint);
  }
  const endArt =
    signature && filtered(layer.endArt, (samplePitch(surface) * zoom * layer.endArt.width) / size.x);
  const truck = surface.slug === "cybertruck";
  const frontCenter = truck ? -0.068 : -0.154;
  const rearCenter =
    {
      cybertruck: 0.006,
      model3: 0.066,
      "modely-2025-base": 0.142,
      "modely-2025-premium": 0.164,
      "modely-2025-performance": 0.164,
      "models-2021": 0.091,
      "models-2025-plaid": 0.091,
    }[surface.slug] ?? 0.112;
  const rearScale = truck ? 1.95 : surface.slug?.startsWith("models-") ? 2.52 : 2.23;
  const belt = endArt && layer.stripe;
  const band = belt && patternUV(surface, size);
  const heightRatio = belt && size.z / maps.doorHeight;
  const side = new Float32Array(4),
    end = new Float32Array(4);
  const flank = layer.recipe?.style === "flight-v2-mars" ? 0.175 : 0.82;
  const dst = output.data;
  dst.fill(0);
  let count = 0;
  for (const i of surface.indices) {
    if (region && chart[i] !== region) continue;
    const k = i * 2;
    const a = tile ? 0 : maps.mix[i];
    if (tile) {
      const x = uv[k] - u,
        y = uv[k + 1] - v;
      sample(image, focus.u + cos * x + sin * y, focus.v + cos * y - sin * x, side, true);
    } else if (a < 1) {
      const x = 2 * (maps.sides[k] - u),
        y = maps.sides[k + 1] - v;
      sample(image, focus.u + (cos * x + sin * y) / aspect, focus.v + (cos * y - sin * x), side);
    }
    if (a > 0) {
      const x = 2 * (maps.ends[k] - u),
        y = maps.ends[k + 1] - v;
      const sx = cos * x + sin * y,
        sy = cos * y - sin * x;
      if (flight && surface.positions[i * 3 + 2] > 0)
        sample(image, flank + 0.16 * Math.tanh(0.85 * sx), 0.5 + 0.85 * sy, end);
      else if (endArt) {
        // Keep the badge off the bumper and below rear lamps. Use a smaller
        // lockup on the tailgate, but keep the center stripes at full length.
        const rear = surface.positions[i * 3 + 2] > 0;
        const width = rear ? maps.rearWidth : maps.frontWidth;
        const center = rear ? rearCenter : frontCenter;
        const scale = rear ? rearScale : truck ? 1.38 : 1;
        sample(
          endArt,
          0.5 + scale * width * (sx - center * sin),
          0.5 + scale * width * (sy - center * cos),
          end,
        );
      } else if (livery) {
        // Clear rear light bars and hood shut lines without scaling the doors.
        const rear = surface.positions[i * 3 + 2] > 0;
        const scale = rear ? 1.36 : 1.18;
        const drop = rear ? (surface.slug === "cybertruck" ? 0.025 : 0.112) : 0.035;
        sample(image, focus.u + (scale * sx) / aspect, focus.v + scale * (sy - drop), end);
      } else sample(image, focus.u + sx / aspect, focus.v + sy, end);
    }
    for (let c = 0; c < 4; c++) dst[4 * i + c] = (1 - a) * side[c] + a * end[c];
    if (band) {
      // One unbroken pair of rocker stripes at a shared physical elevation.
      // Fold the distance around the fascia and rear instead of restarting
      // on each UV island. All other artwork remains movable on the car.
      const y = (band[k + 1] - 0.5) * heightRatio;
      if (y > 0.292 && y < 0.38) {
        const color = y < 0.309 ? belt[1] : y < 0.325 ? belt[0] : belt[2];
        dst[4 * i] = (color >> 16) & 255;
        dst[4 * i + 1] = (color >> 8) & 255;
        dst[4 * i + 2] = color & 255;
      }
    }
    if (dst[4 * i + 3]) count++;
  }
  return count;
}
