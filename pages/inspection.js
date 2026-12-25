// These are local checks on the projected design. They cannot establish how
// every seam, glyph or occluded panel will look in the vehicle.
const topology = new WeakMap();

function pin(surface, p) {
  const w = surface.mask.width,
    j = 3 * p,
    n = surface.normals;
  const x = n[j],
    y = n[j + 1],
    z = n[j + 2];
  const view =
    y > Math.max(Math.abs(x), Math.abs(z))
      ? "top"
      : Math.abs(x) > Math.abs(z)
        ? x < 0
          ? "side"
          : "right"
        : z
          ? z < 0
            ? "front"
            : "rear"
          : undefined;
  return { x: p % w, y: Math.floor(p / w), view };
}

function checkAlpha(surface, frame) {
  const { mask } = surface;
  let area = 0,
    missing = 0,
    outside = 0,
    changed = 0,
    first = -1;
  for (let i = 3; i < mask.data.length; i += 4) {
    const original = mask.data[i],
      actual = frame.data[i];
    if (original > 128) area++;
    if (original === actual) continue;
    if ((original > 128 && actual <= 128) || (original && !actual)) missing++;
    else if ((original <= 128 && actual > 128) || (!original && actual)) outside++;
    else {
      changed++;
      continue;
    }
    if (first < 0) first = (i - 3) / 4;
  }
  if (!area) return { level: "warn", title: "Empty paint mask", detail: "Reload the vehicle template." };
  if (missing || outside)
    return {
      level: "warn",
      title: "Check transparency",
      detail:
        missing.toLocaleString() +
        " missing paint pixels and " +
        outside.toLocaleString() +
        " outside the mask. Check the selected trim.",
      ...pin(surface, first),
    };
  if (changed)
    return {
      level: "info",
      title: "Opacity changed",
      detail: changed.toLocaleString() + " pixels have different opacity within the same outline.",
    };
  return {
    level: "pass",
    title: "Template coverage",
    detail: area.toLocaleString() + " paint pixels. The alpha channel matches the template exactly.",
  };
}

// Label four-connected islands only on mapped pixels. Mask padding can join
// islands in the PNG even where their actual UV footprints are separate.
function edgePairs(surface, length) {
  if (topology.has(surface)) return topology.get(surface);
  const {
    positions: p,
    normals: n,
    indices,
    mask: { width: w, height: h },
  } = surface;
  const labels = new Uint32Array(w * h),
    queue = new Uint32Array(indices.length),
    edge = [];
  for (const i of indices) labels[i] = 1;
  const offsets = [-1, 1, -w, w];
  let id = 1;
  for (const start of indices) {
    if (labels[start] !== 1) continue;
    queue[0] = start;
    labels[start] = ++id;
    let end = 1;
    for (let k = 0; k < end; k++) {
      const i = queue[k],
        x = i % w;
      let border = false;
      for (const step of offsets) {
        const q = i + step;
        if ((step === -1 && x === 0) || (step === 1 && x === w - 1) || !labels[q]) {
          border = true;
          continue;
        }
        if (labels[q] !== 1) continue;
        queue[end++] = q;
        labels[q] = id;
      }
      if (border) edge.push(i);
    }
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
  topology.set(surface, pairs);
  return pairs;
}

function checkSeams(surface, frame, length) {
  const pairs = edgePairs(surface, length),
    count = pairs.length / 2;
  if (!count)
    return {
      level: "info",
      title: "Panel seams",
      detail: "No nearby edges on separate islands could be paired. Inspect the joins in 3D.",
    };
  const { data, width } = frame,
    p = surface.positions,
    groups = new Map();
  const contrast = (a, b) => {
    const dr = data[4 * a] - data[4 * b],
      dg = data[4 * a + 1] - data[4 * b + 1],
      db = data[4 * a + 2] - data[4 * b + 2];
    return dr * dr + dg * dg + db * db;
  };
  const offsets = [-width, width, -1, 1];
  function texture(i) {
    let max = 0;
    for (const offset of offsets) {
      const q = i + offset;
      if (data[4 * q + 3] > 128 && Math.abs((q % width) - (i % width)) <= 1)
        max = Math.max(max, contrast(i, q));
    }
    return max;
  }
  // Only report a repeated, locally unusual jump. One stripe crossing the
  // sampling gap or a noisy photographic texture can differ legitimately.
  let worst,
    compared = 0;
  const span = length * 0.02;
  for (let i = 0; i < pairs.length; i += 2) {
    const a = pairs[i],
      b = pairs[i + 1];
    if (data[4 * a + 3] <= 128 || data[4 * b + 3] <= 128) continue;
    compared++;
    const delta = contrast(a, b);
    if (delta < 130 * 130 || delta < 4 * Math.max(texture(a), texture(b))) continue;
    const j = 3 * a;
    const key =
      Math.floor(p[j] / span) + 256 * Math.floor(p[j + 1] / span) + 65536 * Math.floor(p[j + 2] / span);
    const group = groups.get(key) ?? { a, b, count: 0 };
    groups.set(key, group);
    group.count++;
    if (!worst || group.count > worst.count) worst = group;
  }
  if (worst?.count >= 4) {
    const partner = pin(surface, worst.b);
    return {
      level: "warn",
      title: "Check a panel seam",
      detail:
        worst.count +
        " nearby pairs show strong color changes across a join. Compare the pin with (" +
        partner.x +
        ", " +
        partner.y +
        "). This may be intentional.",
      ...pin(surface, worst.a),
    };
  }
  return {
    level: compared >= 4 ? "pass" : "info",
    title: "Panel seams",
    detail:
      compared >= 4
        ? compared.toLocaleString() + " edge pairs sampled. No sustained color jumps found in this sample."
        : "Too few opaque edge pairs to assess continuity. Check the joins in 3D.",
  };
}

function layerPin(surface, a, opposite) {
  if (!a) return {};
  const sign = opposite ? -a.sign : a.sign;
  const view =
    a.axis === 2 ? "top" : a.axis === 3 ? (sign < 0 ? "front" : "rear") : sign < 0 ? "side" : "right";
  const x = opposite ? -a.x : a.x,
    p = surface.positions;
  let nearest = -1,
    best = Infinity;
  for (const i of surface.indices) {
    const j = 3 * i;
    if (surface.normals[j + a.axis - 1] * sign < 0.1) continue;
    const dx = p[j] - x,
      dy = p[j + 1] - a.y,
      dz = p[j + 2] - a.z;
    const distance = dx * dx + dy * dy + dz * dz;
    if (distance < best) {
      best = distance;
      nearest = i;
    }
  }
  return nearest < 0 ? { view } : { ...pin(surface, nearest), view };
}

// Sample nontransparent source pixels against the vehicle's outer bounds.
// A fit inside this box says nothing about windows, wheel openings or overlap.
function exceedsBounds(layer, size) {
  const { pixels, anchor: a, scale, rotate = 0, layout } = layer;
  if (!pixels || !a || layout === "tile") return false;
  const { width: w, height: h, data } = pixels;
  const angle = (rotate * Math.PI) / 180,
    unit = (size.z * scale) / (100 * w);
  const cos = unit * Math.cos(angle),
    sin = unit * Math.sin(angle);
  const step = Math.max(1, Math.ceil(Math.max(w, h) / 96));
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step) {
      if (data[4 * (y * w + x) + 3] < 64) continue;
      const u = x + 0.5 - w / 2,
        v = y + 0.5 - h / 2;
      const dx = (u * cos - v * sin) * a.sign,
        dy = u * sin + v * cos;
      if (a.axis !== 1 && Math.abs(a.x + dx) > size.x / 2) return true;
      if (a.axis !== 2 && (a.y - dy < 0 || a.y - dy > size.y)) return true;
      if (a.axis !== 3 && Math.abs(a.z + (a.axis === 1 ? -dx : dy)) > size.z / 2) return true;
    }
  return false;
}

function layerChecks(surface, layers, size, limit) {
  if (!layers.length) return [];
  const notes = [];
  let reached = 0,
    unknown = 0;
  for (const layer of layers) {
    const { name, kind, layout, anchor: a, rotate = 0, painted } = layer;
    const issues = [];
    let warn = false;
    if (painted === 0) {
      issues.push("No artwork reached paint. Move the layer to a body panel.");
      warn = true;
    } else if (painted > 0) reached++;
    else unknown++;
    const mirrored = layout === "mirror" && a?.axis === 1;
    if ((layout === "copy" || layout === "mirror") && a?.axis !== 1) {
      issues.push("Place the layer on a side panel to use both sides.");
      warn = true;
    } else if (mirrored && kind !== "pattern") {
      issues.push(
        kind === "text"
          ? "This layout puts mirrored text on the opposite side. Choose Both sides · readable."
          : "Check reversed lettering or logos on the opposite side.",
      );
      if (kind === "text") warn = true;
    }
    const turn = Math.abs((((rotate % 360) + 540) % 360) - 180);
    if (kind === "text" && turn >= 135) {
      issues.push("Text is nearly upside down in its projection view. Try 0°.");
      warn = true;
    } else if (kind === "text" && layout === "tile")
      issues.push("Check for cropped words where the pattern repeats or changes direction.");
    if (painted !== 0 && exceedsBounds(layer, size)) {
      issues.push("Artwork extends past the vehicle bounds. Reduce scale if the crop is unintended.");
      if (kind === "text") warn = true;
    }
    if (issues.length)
      notes.push({
        level: warn ? "warn" : "info",
        title: name || "Layer placement",
        detail: issues.join(" "),
        anchor: a,
        mirrored,
      });
  }
  notes.sort((a, b) => Number(b.level === "warn") - Number(a.level === "warn"));
  const result = notes
    .slice(0, limit - 1)
    .map(({ anchor, mirrored, ...row }) => ({ ...row, ...layerPin(surface, anchor, mirrored) }));
  const extra = notes.length - result.length;
  result.push({
    level:
      reached + unknown < layers.length || notes[result.length]?.level === "warn"
        ? "warn"
        : unknown
          ? "info"
          : "pass",
    title: "Layer projection",
    detail:
      reached +
      " of " +
      layers.length +
      " layers reached paint before overlap." +
      (unknown ? " " + unknown + " could not be measured." : "") +
      (extra ? " " + extra + " more layers need review." : " Check small details and overlap in 3D."),
  });
  return result;
}

export function inspectDesign(surface, frame, layers, size, slug) {
  const { mask } = surface;
  if (frame.width !== mask.width || frame.height !== mask.height)
    return [
      {
        level: "warn",
        title: "Template size mismatch",
        detail:
          "Check the vehicle and trim. This template requires " +
          mask.width +
          " × " +
          mask.height +
          " pixels.",
      },
    ];
  const results = [checkAlpha(surface, frame), checkSeams(surface, frame, size.z)];
  if (slug === "modely-l")
    results.push({
      level: "info",
      title: "Model Y L hatch",
      detail: "The center hatch is rotated 180° on the flat map. Judge lettering from the rear view.",
      view: "rear",
      x: Math.floor(mask.width * 0.5),
      y: Math.floor(mask.height * 0.93),
    });
  return results.concat(layerChecks(surface, layers, size, 7 - results.length));
}
