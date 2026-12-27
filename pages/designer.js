import { flightNames, flightArt } from "./spaceflight.js";
// MiniLM supplies semantic matches and palette cues. The renderer is deterministic
// and independent of the encoder, so a saved recipe needs no model or prompt.
const motifs = {
  racing: [
    "Apex",
    "motor racing stripes motorsport speed lines rally car livery checkered flag",
    "101a32 ff4b32 fff2d8 4bcadf",
  ],
  mountains: [
    "High Sierra",
    "mountains alpine peaks snowy ridges pine forest sunset moon landscape",
    "0c1834 567edb ffa784 ffe7ae",
  ],
  topo: [
    "Ridgeline",
    "topographic contours terrain elevation map winding thin lines cartography",
    "082f3b 38c6bd fce4ab 689dba",
  ],
  floral: [
    "Wild bloom",
    "flowers blossom botanical floral garden petals daisies tropical leaves",
    "102e31 ff6469 ffc06f 8fc491",
  ],
  waves: [
    "Undertow",
    "ocean waves sea water ripples currents surf rolling fluid curves",
    "081e45 008bad 7de2d5 f7f1c5",
  ],
  lightning: [
    "High voltage",
    "thunderstorm lightning electric forks bolts bright energy sparks",
    "110e38 6553ed 6edcfc f3f9ff",
  ],
  pixel: [
    "Arcade",
    "pixel art blocks video game retro arcade digital glitch mosaic squares",
    "182146 595ee9 ff719c 4cf6da",
  ],
  city: [
    "After hours",
    "urban night city skyline skyscrapers buildings illuminated windows downtown",
    "171432 5a54a4 fd7e79 ffd392",
  ],
  animal: [
    "Wildcat",
    "animal print zebra tiger stripes leopard spotted cheetah cat fur safari",
    "ebc374 31202a b95530 fbe7b1",
  ],
  cosmic: [
    "Orbit",
    "stars galaxy nebula space planets cosmos milky way constellations moon",
    "080d2d 5556cf f484a8 9cf7fb",
  ],
  camo: [
    "Field notes",
    "camouflage army military tactical woodland forest desert organic patches",
    "182f32 506452 bfac82 898855",
  ],
  geometric: [
    "Prism",
    "geometric triangles abstract polygon facets modern diamonds crystal shapes",
    "201d42 6748bb f36988 ffc276",
  ],
  flame: [
    "Ignition",
    "flames fire burning hot rod lava inferno glowing embers",
    "2c1022 e52b32 ff932e ffe87d",
  ],
  circuits: [
    "Signal",
    "circuit board electronic chip cyberpunk tech computer wires network traces",
    "091f30 119f9f 7afbe5 f6c84e",
  ],
};
export const recipes = {
  ...Object.fromEntries(Object.entries(motifs).map(([style, [title]]) => [style, title])),
  ...flightNames,
};

const moods = [
  ["dark night moonlight midnight moody shadows", "0a132c 5265cb 88ddeb b2a0ff"],
  ["soft pastel cream spring delicate airy", "f7ebd9 46667d e18a90 92c1bd"],
  ["warm golden autumn sunset fiery sunrise orange", "421432 e95249 f9b448 fce5ae"],
  ["cold icy snowy winter glacier arctic", "12324a 65a6ca e7fcff 82e4dd"],
  ["neon synthwave ultraviolet laser glow futuristic", "120a35 843bf7 ff427d 28ffe8"],
  ["monochrome grayscale black and white minimal", "10151b 9ea3ac f3f3f3 51565e"],
];
const swatches = {
  black: "101116",
  white: "f9f9f7",
  gray: "808695",
  grey: "808695",
  silver: "c9ceda",
  charcoal: "272d35",
  graphite: "363a44",
  cream: "fff2ce",
  ivory: "ffffe8",
  sand: "d8b578",
  beige: "ddc8a2",
  tan: "cc9e6d",
  bronze: "b87841",
  copper: "d5814b",
  gold: "ffcb5b",
  golden: "ffcb5b",
  yellow: "ffdf21",
  amber: "ffad18",
  brown: "623b2b",
  rust: "b54427",
  orange: "ff7518",
  red: "ed233a",
  crimson: "c90042",
  cherry: "be103d",
  maroon: "781739",
  burgundy: "6f1230",
  coral: "ff725f",
  pink: "ff74b3",
  rose: "e84680",
  magenta: "f90cbf",
  purple: "7e42ed",
  violet: "9656fa",
  lavender: "c49bff",
  indigo: "392995",
  navy: "081e45",
  cobalt: "1c42cd",
  midnight: "09112d",
  blue: "2475f5",
  azure: "158dff",
  cyan: "00e4ff",
  aqua: "2afbe6",
  teal: "008f90",
  turquoise: "2ed9c3",
  mint: "84f6b8",
  emerald: "01865f",
  green: "2db55b",
  lime: "baf233",
  olive: "697038",
};

const unpack = (str) => str.split(" ").map((c) => "#" + c);
const keys = Object.keys(motifs);
const anchors = [...Object.values(motifs).map((m) => m[1]), ...moods.map((m) => m[0])];

// WordPiece with uncased BERT normalization, [CLS], [SEP] and right padding.
function tokenize(text, vocab) {
  const words =
    text
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .match(/[\p{L}\p{N}]+|[^\s]/gu) || [];
  const ids = [vocab.get("[CLS]")];
  for (const word of words) {
    const pieces = [];
    for (let i = 0; i < word.length;) {
      let end = word.length > 100 ? 0 : word.length,
        id;
      while (end > i) {
        id = vocab.get((i ? "##" : "") + word.slice(i, end));
        if (id !== undefined) break;
        end--;
      }
      if (id === undefined) {
        pieces.splice(0, pieces.length, vocab.get("[UNK]"));
        break;
      }
      pieces.push(id);
      i = end;
    }
    ids.push(...pieces);
    if (ids.length >= 95) break;
  }
  return [...ids.slice(0, 95), vocab.get("[SEP]")];
}

async function embed(ort, session, vocab, texts) {
  const input = texts.map((t) => tokenize(t, vocab));
  const width = Math.max(...input.map((row) => row.length));
  const ids = new BigInt64Array(input.length * width),
    mask = new BigInt64Array(ids.length);
  input.forEach((row, i) => {
    ids.set(row.map(BigInt), i * width);
    mask.fill(1n, i * width, i * width + row.length);
  });
  const tensor = (data) => new ort.Tensor("int64", data, [input.length, width]);
  const { last_hidden_state: output } = await session.run({
    input_ids: tensor(ids),
    attention_mask: tensor(mask),
    token_type_ids: tensor(new BigInt64Array(ids.length)),
  });
  const dims = output.dims[2];
  // Masked mean pooling followed by L2 normalization cancels the mean divisor.
  return input.map((row, i) => {
    const sum = new Float32Array(dims);
    const first = i * width * dims;
    for (let k = 0; k < row.length * dims; k++) sum[k % dims] += output.data[first + k];
    const norm = Math.hypot(...sum);
    return sum.map((x) => x / norm);
  });
}

async function asset(name, digest) {
  const url = new URL("./vendor/designer/" + name, import.meta.url);
  const response = await fetch(url, {
    mode: "same-origin",
    credentials: "omit",
    redirect: "error",
    integrity: "sha256-" + digest,
  });
  if (!response.ok) throw new Error("Unable to load " + name);
  return response;
}

async function similarity(prompt) {
  const [ort, weights, vocabulary] = await Promise.all([
    import("./vendor/ort/ort.wasm.min.mjs"),
    asset("model.onnx", "r9tvGg5FtxXQu5sRdy8DLDmbq9I7/DH+0cFwr8hIvbE=").then((r) => r.arrayBuffer()),
    asset("vocab.txt", "B+ztN1zsFE0nyQAkHz4zlHjeyVj5L928VR8pXJkgOKM=").then((r) => r.text()),
  ]);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL("./vendor/ort/", import.meta.url).href;
  const vocab = new Map(vocabulary.split(/\r?\n/).map((s, i) => [s, i]));
  const session = await ort.InferenceSession.create(new Uint8Array(weights), {
    executionProviders: ["wasm"],
  });
  try {
    const [query] = await embed(ort, session, vocab, [prompt]);
    const encoded = await embed(ort, session, vocab, anchors);
    return encoded.map((v) => v.reduce((dot, x, i) => dot + x * query[i], 0));
  } finally {
    await session.release();
  }
}

// A short-lived worker owns the WASM heap. Canceling also interrupts inference,
// and no prompt text is sent in the URL, request headers, or network payload.
if (typeof DedicatedWorkerGlobalScope !== "undefined" && self instanceof DedicatedWorkerGlobalScope) {
  self.onmessage = async (event) => {
    try {
      self.postMessage(await similarity(event.data));
    } catch {
      self.postMessage(null);
    }
  };
}

function infer(prompt, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new Worker(new URL("./designer.js", import.meta.url), { type: "module" });
    const timeout = setTimeout(fail, 120_000);
    function close() {
      clearTimeout(timeout);
      worker.terminate();
      signal?.removeEventListener("abort", cancel);
    }
    function cancel() {
      close();
      reject(signal.reason);
    }
    function fail() {
      close();
      reject(new Error("Couldn’t start the local designer. Check your connection or try a preset."));
    }
    worker.onmessage = ({ data }) => {
      if (!Array.isArray(data)) return fail();
      close();
      resolve(data);
    };
    worker.onerror = worker.onmessageerror = fail;
    signal?.addEventListener("abort", cancel, { once: true });
    worker.postMessage(prompt);
  });
}

function hash(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}
function random(seed) {
  let state = hash(seed) || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}
function hex(color) {
  if (/^#[a-f0-9]{6}$/i.test(color)) return color.toLowerCase();
  if (/^#[a-f0-9]{3}$/i.test(color)) return color.toLowerCase().replace(/[a-f0-9]/g, (c) => c + c);
  if (Object.hasOwn(swatches, color)) return "#" + swatches[color];
}
function palette(style, colors) {
  return [...new Set([...colors.map(hex).filter(Boolean), ...unpack(motifs[style][2])])].slice(0, 4);
}
function namedColors(prompt) {
  const found = [];
  let base;
  for (const match of prompt.toLowerCase().matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b|[a-z]+/g)) {
    const color = hex(match[0]);
    if (!color || /^cherry\s+blossom/i.test(prompt.slice(match.index))) continue;
    const prefix = prompt.slice(0, match.index);
    if (/\b(?:avoid|without|no)\s*$/i.test(prefix)) continue;
    if (
      /\b(?:on|over|base|background)\s+(?:a\s+)?$/i.test(prefix) ||
      /^\s+(?:base|background)\b/i.test(prompt.slice(match.index + match[0].length))
    )
      base = color;
    found.push(color);
  }
  return { named: [...new Set(base ? [base, ...found] : found)], base };
}

export async function generateDesigns(prompt, { seed = 1, colors = [], signal, onProgress } = {}) {
  const text = String(prompt ?? "")
    .trim()
    .slice(0, 800);
  if (!text) throw new Error("Describe a pattern to generate designs.");
  signal?.throwIfAborted();
  onProgress?.("Loading MiniLM and reading your prompt on this device…");
  const query = text
    .replace(/\btopo\b/gi, "topographic contours")
    .replace(/\bcamo\b/gi, "camouflage")
    .replace(/\bcircuitry\b/gi, "circuit board traces");
  const scores = await infer(query, signal);
  const rank = (values) => values.map((score, id) => ({ score, id })).sort((a, b) => b.score - a.score);
  const styles = rank(scores.slice(0, keys.length));
  const mood = rank(scores.slice(keys.length))[0];
  const { named, base } = namedColors(text);
  const source = colors.map(hex).filter(Boolean);
  const results = [];
  for (let i = 0; i < 3; i++) {
    signal?.throwIfAborted();
    const choice = i === 2 && styles[0].score - styles[1].score < 0.095 ? 1 : 0;
    const style = keys[styles[choice].id];
    const accents = i === 1 ? [...source.slice(1), ...source.slice(0, 1)] : source;
    const tone = unpack(moods[mood.id][1]);
    const fallback = unpack(motifs[style][2]);
    const hints =
      i === 1 || (i === 0 && mood.score > 0.38)
        ? [tone[0], fallback[1], tone[2], tone[3]]
        : i === 2
          ? [fallback[0], tone[2], fallback[1], fallback[3]]
          : fallback;
    const priority = named.length === 1 && !base ? [accents[0] ?? hints[0], named[0]] : named;
    const swatch = palette(style, [...priority, ...accents, ...hints]);
    let value = hash(text + "|" + seed + "|" + i);
    if (style === "animal") {
      if (/\b(?:leopard|cheetah|spots?|spotted)\b/i.test(text)) value = (value | 1) >>> 0;
      if (/\b(?:zebra|tiger|stripes?)\b/i.test(text)) value = (value & ~1) >>> 0;
      if (!named.length && !source.length && /\bzebra\b/i.test(text)) {
        swatch[0] = "#fffaf3";
        swatch[1] = "#181923";
      }
    }
    const recipe = { style, colors: swatch, seed: value };
    onProgress?.("Drawing design " + (i + 1) + " of 3…");
    await new Promise((done) => setTimeout(done, 0));
    signal?.throwIfAborted();
    results.push({
      canvas: renderRecipe(style, swatch, value),
      title: recipes[style] + " " + (i + 1),
      baseColor: swatch[0],
      recipe,
    });
  }
  return results;
}

const S = 1024,
  TAU = Math.PI * 2;
const rgb = (color) =>
  color
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16));
function mix(first, second, t) {
  const end = rgb(second);
  return (
    "#" +
    rgb(first)
      .map((n, i) =>
        Math.round(n + (end[i] - n) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
function path(ctx, points, ink, width = 0) {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  if (width) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = width;
    ctx.stroke();
  } else {
    ctx.fillStyle = ink;
    ctx.fill();
  }
}
function ellipse(ctx, x, y, r, ink, height = r, rotation = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, r, height, rotation, 0, TAU);
  ctx.fillStyle = ink;
  ctx.fill();
}
function gradient(ctx, start, end) {
  const ink = ctx.createLinearGradient(0, 0, 0, S);
  ink.addColorStop(0, start);
  ink.addColorStop(0.52, end);
  ink.addColorStop(1, start);
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, S, S);
}
// Repeat edge-crossing objects in identical z order on the opposite side.
// Each copy gets a fresh PRNG at the same state for interior decoration.
function stamp(ctx, x, y, radius, draw) {
  for (const dx of [-S, 0, S])
    for (const dy of [-S, 0, S]) {
      if (x + dx + radius < 0 || x + dx - radius > S || y + dy + radius < 0 || y + dy - radius > S) continue;
      ctx.save();
      ctx.translate(x + dx, y + dy);
      draw(random(x + ":" + y));
      ctx.restore();
    }
}
function sparkle(ctx, x, y, r, color) {
  path(
    ctx,
    [
      [x - r, y],
      [x - r * 0.14, y - r * 0.14],
      [x, y - r * 1.4],
      [x + r * 0.14, y - r * 0.14],
      [x + r, y],
      [x + r * 0.14, y + r * 0.14],
      [x, y + r * 1.4],
      [x - r * 0.14, y + r * 0.14],
    ],
    color,
  );
}
function sky(ctx, [a, b, c, d], rng, style) {
  gradient(ctx, a, style === "cosmic" ? mix(a, b, 0.27) : b);
  for (let i = 0; i < 260; i++) {
    const x = rng() * S,
      y = rng() * S,
      r = 0.6 + rng() * 2;
    stamp(ctx, x, y, 20, () => (i % 15 ? ellipse(ctx, 0, 0, r, d) : sparkle(ctx, 0, 0, r * 4, c)));
  }
  if (style === "cosmic") {
    for (let i = 0; i < 6; i++) {
      const x = ((i % 3) * S) / 3 + rng() * 145,
        y = Math.floor(i / 3) * 512 + rng() * 180 + 90;
      const r = 45 + rng() * 69;
      stamp(ctx, x, y, 2 * r + 8, (local) => {
        ctx.rotate(local() - 0.5);
        const ink = ctx.createLinearGradient(-r * 0.6, -r, r * 0.6, r);
        ink.addColorStop(0, i % 2 ? c : d);
        ink.addColorStop(0.48, b);
        ink.addColorStop(1, a);
        ctx.strokeStyle = i % 2 ? d : c;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(0, 0, 1.9 * r, 0.44 * r, 0, 0, TAU);
        ctx.stroke();
        ellipse(ctx, 0, 0, r, ink);
        ctx.beginPath();
        ctx.ellipse(0, 0, 1.9 * r, 0.44 * r, 0, 0, Math.PI);
        ctx.stroke();
        ellipse(ctx, 1.74 * r, -0.18 * r, r * 0.09, c);
        ellipse(ctx, -0.35 * r, -0.32 * r, r * 0.1, a + "30");
      });
    }
    return;
  }
  const x = 250 + rng() * 524,
    y = 275 + rng() * 100,
    r = 134 + rng() * 79;
  const sun = ctx.createLinearGradient(0, y - r, 0, y + r);
  sun.addColorStop(0, d);
  sun.addColorStop(1, c);
  if (style === "mountains" && rng() < 0.4) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.clip();
    ctx.moveTo(x + r * 1.35, y - r * 0.27);
    ctx.arc(x + r * 0.42, y - r * 0.27, r * 0.93, 0, TAU);
    ctx.fillStyle = d;
    ctx.fill("evenodd");
    ctx.restore();
  } else {
    ellipse(ctx, x, y, r, sun);

    ctx.save();
    ctx.clip();
    for (let j = 0; j < 10; j++) {
      ctx.fillStyle = mix(b, a, 0.22);
      ctx.fillRect(x - r, y - 25 + j * 21, r * 2, 1 + j * 1.1);
    }
    ctx.restore();
  }
  for (let k = 0; k < 4; k++) {
    const ink = mix(b, a, [0.27, 0.53, 0.76, 1][k]);
    if (style === "city") {
      const n = 20 - 2 * k;
      for (let i = 0; i < n; i++) {
        const w = S / n,
          h = 140 + rng() * 370,
          sy = 770 + k * 70 - h;
        const left = i * w,
          top = sy;
        ctx.fillStyle = ink;
        ctx.fillRect(left, top, w + 0.7, S - top);
        if (i % 3 === 0) {
          ctx.fillRect(left + w * 0.1, top - 23, w * 0.8, 24);
          ctx.fillRect(left + w * 0.5, top - 75, 4, 76);
          ellipse(ctx, left + w * 0.5 + 2, top - 75, 3, c);
        }
        for (let j = top + 14; j < S - 32; j += 18)
          for (let col = left + 8; col < left + w - 10; col += 14) {
            if (rng() < 0.52) continue;
            ctx.fillStyle = rng() < 0.38 ? c : d;
            ctx.fillRect(col, j, 7, k === 3 ? 10 : 5);
          }
      }
      continue;
    }
    // Periodic midpoint displacement keeps every ridge continuous at the edge.
    let ridge = [506 + k * 123 + rng() * 35];
    for (let level = 0; level < 8; level++) {
      const before = ridge;
      ridge = before.flatMap((v, i) => [
        v,
        (v + before[(i + 1) % before.length]) / 2 + (rng() - 0.51) * 278 * 0.58 ** level,
      ]);
    }
    const pts = [...ridge, ridge[0]].map((v, i) => [i * 4, Math.max(198, Math.min(949, v))]);
    path(ctx, [[0, S], ...pts, [S, S]], ink);
    if (k < 3) {
      const highlight = mix(ink, d, 0.38 - k * 0.09);
      for (let i = 1; i < pts.length; i++) {
        const [x1, y1] = pts[i - 1],
          [x2, y2] = pts[i];
        if (y2 > y1)
          path(
            ctx,
            [
              [x1, y1],
              [x2, y2],
              [x1 + 16, y1 + 18 + (y2 - y1) * 2],
            ],
            highlight,
          );
      }
    } else {
      for (let i = 0; i < 256; i += 2) {
        const height = 25 + rng() * 82;
        stamp(ctx, pts[i][0], pts[i][1], height + 20, () => {
          for (let j = 0; j < 3; j++)
            path(
              ctx,
              [
                [-height * 0.17, 10 - j * 0.28 * height],
                [0, -height * (0.48 + j * 0.28)],
                [height * 0.17, 10 - j * 0.28 * height],
              ],
              ink,
            );
        });
      }
    }
  }
}

function racing(ctx, [a, b, c, d], rng) {
  const w = rng() < 0.5 ? 512 : 1024;
  const slope = rng() < 0.5 ? -1 : 1;
  const stripes = [
    [0, 0.015, c],
    [0.044, 0.32, b],
    [0.38, 0.07, c],
    [0.47, 0.012, b],
    [0.52, 0.029, d],
  ];
  ctx.transform(1, 0, slope, 1, Math.round((rng() - 0.5) * w * 0.6), 0);
  const bright = Math.floor(rng() * 4);
  for (let x = -S * 2; x <= 2 * S; x += w) {
    for (const [offset, span, color] of stripes) {
      ctx.fillStyle = color;
      ctx.fillRect(x + offset * w, 0, w * span, S);
    }
    const unit = w / 32;
    ctx.fillStyle = a;
    for (let j = 0; j < S / unit; j++) {
      ctx.fillRect(x + 0.28 * w + (j % 2) * unit, j * unit, unit, unit);
    }
    for (let j = 0; j < 4; j++) {
      const left = x + 0.63 * w,
        top = 256 * j;
      path(
        ctx,
        [
          [left, top + 20],
          [x + 0.88 * w, top + 104],
          [left, top + 188],
          [left, top + 149],
          [x + 0.76 * w, top + 104],
          [left, top + 58],
        ],
        j === bright ? d : mix(a, b, 0.38),
      );
    }
  }
}

function flowers(ctx, [a, b, c, d], rng) {
  for (let i = 0; i < 60; i++) {
    const x = rng() * S,
      y = rng() * S;
    stamp(ctx, x, y, 185, (local) => {
      ctx.rotate(local() * TAU);
      ctx.scale(0.55 + local() * 0.45, 0.82);
      const leaf = local() < 0.5 ? d : mix(a, d, 0.58);
      ctx.fillStyle = leaf;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-18, -80, 68, -105, 145, -93);
      ctx.bezierCurveTo(127, -28, 78, 28, 0, 0);
      ctx.fill();
      path(
        ctx,
        [
          [0, 0],
          [64, -48],
          [118, -78],
        ],
        a,
        4,
      );
    });
  }
  for (let i = 0; i < 16; i++) {
    const x = (i % 4) * 256 + rng() * 95,
      y = Math.floor(i / 4) * 256 + rng() * 130;
    const r = 64 + rng() * 70;
    stamp(ctx, x, y, r + 9, (local) => {
      const n = 5 + Math.floor(6 * local()),
        petal = i % 4 ? b : c;
      ctx.rotate(local() * TAU);
      for (let k = 0; k < 2; k++) {
        for (let j = 0; j < n; j++) {
          ctx.rotate(TAU / n);
          ellipse(ctx, 0.53 * r, 0, 0.46 * r, k ? mix(petal, c, 0.4) : petal, (r * 1.56) / n);
          path(
            ctx,
            [
              [0.23 * r, 0],
              [0.78 * r, 0],
            ],
            mix(a, petal, 0.62),
            2.8,
          );
        }
        ctx.scale(0.68, 0.68);
        ctx.rotate(Math.PI / n);
      }
      ellipse(ctx, 0, 0, r * 0.48, a);
      for (let j = 0; j < 12; j++) {
        ctx.rotate(TAU / 12);
        ellipse(ctx, r * 0.34, 0, r * 0.055, c);
      }
      ellipse(ctx, 0, 0, r * 0.17, d);
    });
  }
}

function waves(ctx, [a, b, c, d], rng) {
  const offset = rng() * TAU,
    n = rng() < 0.5 ? 2 : 3;
  // Integer harmonics keep both the value and slope periodic.
  for (let i = 0; i < 8; i++) {
    const line = [];
    for (let x = -44; x <= S + 44; x += 4) {
      const t = (x * TAU) / S;
      line.push([
        x,
        i * 128 + 47 * Math.sin(t * n + offset + (i * TAU) / 8) + 23 * Math.cos(4 * t - (i * TAU) / 4),
      ]);
    }
    const ink = i % 2 ? b : c;
    for (const shift of [-S, 0, S]) {
      ctx.save();
      ctx.translate(0, shift);
      path(ctx, line, mix(ink, a, 0.35), 54);
      path(ctx, line, ink, 31);
      path(ctx, line, a, 17);
      path(ctx, line, i % 2 ? c : d, 5);
      ctx.translate(0, 47);
      path(ctx, line, d, 3);
      ctx.restore();
    }
  }
}

function electricity(ctx, [a, b, c, d], rng) {
  gradient(ctx, a, mix(a, b, 0.24));
  for (let i = 0; i < 3; i++) {
    const x = i * 341 + 115 + rng() * 90;
    let bolt = [
      [x, 0],
      [x, S],
    ];
    for (let k = 0; k < 6; k++) {
      const next = [];
      for (let j = 1; j < bolt.length; j++) {
        const p = bolt[j - 1],
          q = bolt[j];
        next.push(p, [(p[0] + q[0]) * 0.5 + (rng() - 0.5) * 235 * 0.62 ** k, (p[1] + q[1]) * 0.5]);
      }
      bolt = [...next, bolt.at(-1)];
    }
    // Extend the path beyond each join so the translucent glow only paints once.
    for (const offset of [-S, 0, S]) {
      ctx.save();
      ctx.translate(offset, 0);
      const local = random(x);
      const points = [
        ...bolt.slice(-7, -1).map(([u, v]) => [u, v - S]),
        ...bolt,
        ...bolt.slice(1, 7).map(([u, v]) => [u, v + S]),
      ];
      for (const [size, ink] of [
        [70, b + "32"],
        [35, b + "70"],
        [19, b],
        [11, c],
        [4, d],
      ])
        path(ctx, points, ink, size);
      for (let j = 9; j < 50; j += 7) {
        let [x, y] = bolt[j];
        const branch = [[x, y]],
          direction = local() < 0.5 ? 1 : -1;
        for (let k = 0; k < 8; k++) branch.push([(x += direction * local() * 42), (y += local() * 32 - 4)]);
        path(ctx, branch, b, 6);
        path(ctx, branch, c, 2);
        sparkle(ctx, branch[0][0], branch[0][1], 10, d);
      }
      ctx.restore();
    }
  }
}

// Periodic warped scalar field for contour bands, disruptive patches and stripes.
// Compute trigonometry once per grid point and interpolate at output resolution.
function contour(ctx, [a, b, c, d], rng, style) {
  const topo = style === "topo",
    animal = style === "animal";
  const phase = rng() * TAU,
    phase2 = rng() * TAU,
    f = 1 + Math.floor(rng() * 2);
  const scale = animal ? 8 + Math.floor(rng() * 6) : 4 + Math.floor(rng() * 3);
  const field = new Float32Array(257 * 257);
  for (let j = 0; j <= 256; j++) {
    const v = (TAU * (j % 256)) / 256;
    for (let i = 0; i <= 256; i++) {
      const u = (TAU * (i % 256)) / 256;
      const x = u + 0.31 * Math.cos(2 * v + phase) + 0.13 * Math.sin(3 * u - v + phase2);
      const y = v + 0.26 * Math.sin(2 * u + phase2) + 0.08 * Math.cos(4 * v + u);
      const slow =
        0.53 * Math.sin(x * f + y + phase) +
        0.33 * Math.cos(2 * y * f + phase2) +
        0.14 * Math.cos(3 * x - y * 2);
      const fine =
        Math.sin(4 * x + 4 * y) + 0.52 * Math.sin(9 * x - 5 * y + phase) + 0.37 * Math.cos(9 * y + 13 * x);
      field[j * 257 + i] = animal
        ? Math.sin(scale * u + 4 * slow + Math.cos(4 * v + phase)) + 0.68 * slow
        : slow + fine * (topo ? 0.062 : 0.25);
    }
  }
  const image = ctx.createImageData(S, S);
  const inks = topo ? [a, mix(a, b, 0.12), mix(a, b, 0.24), b, c, d] : [a, b, c, d];
  const colors = inks.map(rgb);
  const put = new Uint32Array(image.data.buffer);
  // Convert once through RGBA bytes to keep the fast path endian independent.
  const palette = colors.map((color) => new Uint32Array(Uint8Array.of(...color, 255).buffer)[0]);
  for (let y = 0; y < S; y++) {
    const t = (y % 4) * 0.25;
    for (let x = 0; x < S; x++) {
      const p = (y >> 2) * 257 + (x >> 2),
        s = (x % 4) * 0.25;
      const h =
        (1 - t) * ((1 - s) * field[p] + s * field[p + 1]) +
        t * ((1 - s) * field[p + 257] + s * field[p + 258]);
      let shade;
      if (topo) {
        const v = (h + 2.5) * scale * 2;
        const closest = Math.round(v),
          delta = Math.abs(v - closest);
        const major = closest % 5 === 0;
        // The local gradient converts field distance into a constant stroke width.
        const dx = field[p + 1] - field[p],
          dy = field[p + 257] - field[p];
        const slope = Math.sqrt(dx * dx + dy * dy) * scale * 0.5;
        const width = Math.min(major ? 0.27 : 0.16, slope * (major ? 1.48 : 0.79));
        shade = delta < width ? (major ? 4 : closest % 3 === 0 ? 5 : 3) : Math.floor(v / 5) % 3;
      } else if (animal) shade = h < -0.12 ? 0 : 1;
      else shade = h < -0.42 ? 0 : h < 0.03 ? 1 : h < 0.47 ? 3 : 2;
      put[y * S + x] = palette[shade];
    }
  }
  ctx.putImageData(image, 0, 0);
}
function spots(ctx, [a, b, c, d], rng) {
  for (let i = 0; i < 100; i++) {
    const x = (i % 10) * 102 + rng() * 68,
      y = Math.floor(i / 10) * 102 + rng() * 64;
    const r = 16 + rng() * 49;
    stamp(ctx, x, y, r * 1.4, (local) => {
      ctx.rotate(local() * TAU);
      ctx.scale(1, 0.58 + 0.28 * local());
      ellipse(ctx, 0, 0, r * 0.84, c);
      for (let j = 0; j < 8; j++) {
        ctx.rotate(TAU / 8);
        if (local() < 0.19) continue;
        ellipse(ctx, r * 0.81, 0, r * (0.16 + local() * 0.24), b, 0.49 * r);
      }
      if (local() < 0.43) ellipse(ctx, 0, 0, r * 0.19, b);
      ellipse(ctx, r, 0, 0.13 * r, d);
    });
  }
}
function blocks(ctx, colors, rng, style) {
  const [a, b, c, d] = colors;
  const hues = [a, mix(a, b, 0.35), mix(a, b, 0.74), b, mix(b, c, 0.5), c, d];
  const digital = style === "pixel";
  const size = digital ? 32 : 128;
  const angle = rng() * TAU;
  for (let y = 0; y < S; y += size)
    for (let x = 0; x < S; x += size) {
      const center = (Math.cos(TAU * (x / S - y / S) + angle) + Math.sin((2 * TAU * x) / S + angle) + 2) / 4;
      const index = Math.floor((rng() * 0.43 + center * 0.57) * 6);
      const ink = hues[index];
      const motif = hues[(index + 1 + Math.floor(rng() * 4)) % hues.length];
      ctx.fillStyle = ink;
      ctx.fillRect(x, y, size, size);
      if (digital) {
        if (rng() < 0.11) {
          ctx.fillStyle = motif;
          ctx.fillRect(x + size / 4, y + size / 4, size / 2, size / 2);
        }
      } else {
        ctx.save();
        ctx.translate(x + size / 2, y + size / 2);
        ctx.rotate((Math.floor(rng() * 4) * Math.PI) / 2);
        path(
          ctx,
          [
            [-64, -64],
            [64, 64],
            [-64, 64],
          ],
          motif,
        );
        if (rng() < 0.38) {
          for (let i = 0; i < 6; i++)
            path(
              ctx,
              [
                [-59, 52 - 17 * i],
                [52 - 17 * i, 52],
              ],
              ink,
              3,
            );
        } else if (rng() < 0.62)
          path(
            ctx,
            [
              [0, -64],
              [64, 0],
              [64, -64],
            ],
            a,
          );
        ctx.restore();
      }
    }
}
function flames(ctx, [a, b, c, d], rng) {
  gradient(ctx, a, mix(a, b, 0.18));
  for (let i = 0; i < 18; i++) {
    const x = ((i % 6) * S) / 6 + rng() * 80,
      y = (Math.floor(i / 6) * S) / 3 + rng() * 70;
    stamp(ctx, x, y, 350, (local) => {
      ctx.scale(0.7 + local() * 0.36, 0.7 + local() * 0.45);
      ctx.rotate(0.45);
      for (const ink of [b, c, d]) {
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.moveTo(0, 135);
        ctx.bezierCurveTo(-82, 115, -118, 36, -62, -63);
        ctx.bezierCurveTo(-75, -25, -56, -6, -45, 2);
        ctx.bezierCurveTo(-48, -115, 57, -101, 112, -250);
        ctx.bezierCurveTo(110, -121, 6, -59, 43, -6);
        ctx.bezierCurveTo(61, -21, 79, -54, 75, -89);
        ctx.bezierCurveTo(130, -7, 98, 135, 0, 135);
        ctx.fill();
        ctx.translate(-4, 38);
        ctx.scale(0.58, 0.61);
      }
    });
  }
}
function circuits(ctx, [a, b, c, d], rng) {
  const n = 4;
  for (let i = 0; i < n * n; i++) {
    const x = (i % n) * 256 + 42 + rng() * 172,
      y = Math.floor(i / n) * 256 + 52 + rng() * 152;
    stamp(ctx, x, y, 245, (local) => {
      ctx.rotate((Math.floor(local() * 4) * Math.PI) / 2);
      for (let j = -2; j < 3; j++) {
        const shift = j * 14;
        const end = 104 + local() * 66;
        const color = local() < 0.35 ? c : b;
        const line = [
          [shift, -22],
          [shift, -62 + shift * 0.4],
          [shift + 68, -130 + shift * 0.4],
          [end, -130 + shift * 0.4],
        ];
        path(ctx, line, a, 10);
        path(ctx, line, color, 4);
        ellipse(ctx, end, -130 + shift * 0.4, 7, d);
        ellipse(ctx, end, -130 + shift * 0.4, 3, a);
      }
      ctx.fillStyle = a;
      ctx.fillRect(-40, -40, 80, 80);
      ctx.strokeStyle = b;
      ctx.lineWidth = 4;
      ctx.strokeRect(-36, -36, 72, 72);
      ctx.fillStyle = local() < 0.38 ? c : mix(a, b, 0.48);
      ctx.fillRect(-22, -22, 44, 44);
      ellipse(ctx, -13, -13, 4, d);
    });
  }
}

export function renderRecipe(style, colors = [], seed = 1) {
  if (Object.hasOwn(flightNames, style)) {
    if (colors.length !== 4 || !colors.every((color) => /^#[0-9a-f]{6}$/i.test(color)))
      throw new Error("Expected four flight colors.");
    return flightArt(style, colors, random(seed));
  }
  if (!Object.hasOwn(motifs, style)) throw new Error("Unknown pattern");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext("2d");
  const inks = palette(style, colors);
  ctx.fillStyle = inks[0];
  ctx.fillRect(0, 0, S, S);
  ctx.lineJoin = "round";
  const renderers = {
    mountains: sky,
    city: sky,
    cosmic: sky,
    floral: flowers,
    racing,
    waves,
    lightning: electricity,
    topo: contour,
    camo: contour,
    animal: Number(seed) % 2 ? spots : contour,
    geometric: blocks,
    pixel: blocks,
    flame: flames,
    circuits,
  };
  renderers[style](ctx, inks, random(seed), style);
  return canvas;
}
