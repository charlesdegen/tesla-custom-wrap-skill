import { assetCanvas, canvasAsset, readArt } from "./artwork.js";
import { collectionLayer } from "./collections.js";
import { flightLayer } from "./flight-scenes.js";
import { recipes, renderRecipe } from "./designer.js";

export const MAX_LAYERS = 12;
const MAX_PIXELS = 18 * 1024 * 1024,
  MAX_BYTES = 64 * 1024 * 1024;
const formats = {
  sport: "italic 900 196px Arial, sans-serif",
  bold: "900 196px Arial, sans-serif",
  classic: "bold 196px Georgia, serif",
  mono: "bold 196px monospace",
  clean: "196px Arial, sans-serif",
};
const bad = () => {
  throw new Error("Invalid or unsupported project. Your current design is unchanged.");
};
const color = (value) => (typeof value === "string" && /^#[\da-f]{6}$/i.test(value) ? value : bad());
const bounded = (value, low, high) =>
  Number.isFinite(value) && value >= low && value <= high ? value : bad();
const choice = (value, options) => (options.includes(value) ? value : bad());
const label = (value, max) =>
  typeof value === "string" && value.trim() && value.length <= max ? value : bad();
const integer = (value, min, max) => (Number.isInteger(value) ? bounded(value, min, max) : bad());
// New backgrounds share the same defaults. Older projects keep their
// serialized edge setting, including the original panel-by-panel layout.
export function fullBody(scale = 100, muralFit = "cover") {
  return { layout: "mural", muralPanel: "all", muralEdges: "seamless", muralFit, scale };
}

export const home = { x: -0.44, y: 0.41, z: -0.03, axis: 1, sign: -1 };

export function lettering({ text, ink, font }) {
  const name = label(text, 60);
  const c = document.createElement("canvas");
  // Read the glyph mask on a CPU-backed canvas. Switching GPU and CPU
  // rasterizers mid-session can change edge coverage on project reload.
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.font = formats[choice(font, Object.keys(formats))];
  const width = Math.ceil(ctx.measureText(name).width) + 72;
  const ratio = Math.min(1, 2048 / width);
  c.width = Math.ceil(width * ratio);
  c.height = Math.ceil(266 * ratio);
  ctx.scale(ratio, ratio);
  ctx.font = formats[font];
  ctx.fillStyle = color(ink);
  ctx.fillText(name, 30, 202);
  return { ...canvasAsset(c, name), kind: "text", text: name, ink, font };
}

export function pattern(recipe, title) {
  const style = choice(recipe?.style, Object.keys(recipes));
  const seed = integer(recipe.seed, 0, 0xffffffff);
  if (!Array.isArray(recipe.colors) || recipe.colors.length > 12) bad();
  const colors = recipe.colors.map(color);
  return {
    ...canvasAsset(renderRecipe(style, colors, seed), label(title, 100)),
    kind: "pattern",
    recipe: { style, colors, seed },
  };
}
export function withinBudget(layers) {
  let total = 0;
  for (const layer of layers) {
    total += layer.pixels.width * layer.pixels.height;
    if (layer.endArt) total += layer.endArt.width * layer.endArt.height;
    if (layer.original) total += layer.original.pixels.width * layer.original.pixels.height;
  }
  if (layers.length > MAX_LAYERS || total > MAX_PIXELS)
    throw new Error("Layer limit reached. Save this project, then remove a layer or use a smaller image.");
}
export function downloadFile(blob, name) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(blob);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function settings(l) {
  const a = l.anchor;
  if (!a || typeof a !== "object") bad();
  const anchor = {
    axis: choice(a.axis, [1, 2, 3]),
    sign: choice(a.sign, [1, -1]),
    x: bounded(a.x, -1, 1),
    y: bounded(a.y, -0.5, 1.5),
    z: bounded(a.z, -1, 1),
  };
  return {
    anchor,
    layout: choice(l.layout, ["single", "tile", "copy", "mirror", "mural"]),
    ...(l.layout === "mural"
      ? {
          muralPanel: choice(l.muralPanel ?? "all", ["all", "sides", "nose", "rear"]),
          muralFit: choice(l.muralFit ?? "cover", ["cover", "subject"]),
          muralEdges: choice(l.muralEdges ?? "reflect", ["seamless", "reflect", "soft", "clear"]),
        }
      : {}),
    ...(l.layout === "mural" && l.muralCenter !== undefined
      ? { muralCenter: { u: bounded(l.muralCenter?.u, -8, 8), v: bounded(l.muralCenter?.v, -8, 8) } }
      : {}),
    rotate: integer(l.rotate, -180, 180),
    scale: integer(l.scale, 5, 200),
    opacity: integer(l.opacity, 0, 100),
    visible: choice(l.visible, [true, false]),
    locked: choice(l.locked, [true, false]),
  };
}
function png(layer) {
  return assetCanvas(layer).toDataURL("image/png").split(",")[1];
}
export function saveProject(doc, vehicle, publicCopy = false) {
  // A community copy never includes private raster sources, hidden items,
  // prompts, file names or undo data. Check this before encoding any pixels.
  const shown = (l) => l.visible && l.opacity > 0;
  if (publicCopy && doc.layers.some((l) => shown(l) && l.kind === "image"))
    throw new Error(
      "Gallery submissions accept text and pattern layers. Hide imported photos and generated images first, or save a private project instead.",
    );
  const layers = doc.layers
    .filter((l) => !publicCopy || shown(l))
    .map((l) => {
      const common = { ...settings(l), kind: l.kind };
      if (l.kind === "pattern") return { ...common, name: l.name, recipe: l.recipe };
      if (l.kind === "text") return { ...common, text: l.text, font: l.font, ink: l.ink };
      return {
        ...common,
        name: l.name.slice(0, 160),
        png: png(l),
        original: l.original ? png(l.original) : undefined,
      };
    });
  if (!layers.length) throw new Error("Add a visible layer to share.");
  const json = JSON.stringify(
    { format: "wrap-studio", version: 1, vehicle, baseColor: doc.baseColor, layers },
    null,
    2,
  );
  const blob = new Blob([json], { type: "application/json" });
  if (blob.size > MAX_BYTES) throw new Error("Project exceeds 64 MB. Remove a large image first.");
  downloadFile(blob, (publicCopy ? "remix-" : "wrap-") + vehicle + ".wrap.json");
}
async function readBitmap(encoded, name) {
  if (typeof encoded !== "string" || encoded.length > 24 * 1024 * 1024 || !encoded.startsWith("iVBORw0KGgo"))
    bad();
  const raw = atob(encoded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const header = new DataView(bytes.buffer);
  if (raw.length < 24 || header.getUint32(16) > 2048 || header.getUint32(20) > 2048) bad();
  return readArt(new File([bytes], name, { type: "image/png" }));
}
export async function parseProject(input, catalog, community = false) {
  if (input instanceof File) {
    if (input.size > MAX_BYTES) throw new Error("Projects are limited to 64 MB.");
    try {
      input = JSON.parse(await input.text());
    } catch {
      bad();
    }
  }
  if (
    input?.format !== "wrap-studio" ||
    input.version !== 1 ||
    typeof input.vehicle !== "string" ||
    !Object.hasOwn(catalog, input.vehicle) ||
    !Array.isArray(input.layers) ||
    input.layers.length < 1 ||
    input.layers.length > MAX_LAYERS
  )
    bad();
  const doc = { baseColor: color(input.baseColor), layers: [], selected: 0 };
  for (const layer of input.layers) {
    if (!layer || typeof layer !== "object" || (community && (!layer.visible || layer.opacity === 0))) bad();
    const common = settings(layer);
    let data;
    if (layer.kind === "image" && !community) {
      const name = label(layer.name, 160);
      data = { ...(await readBitmap(layer.png, name)), kind: "image" };
      if (layer.original) {
        data.original = await readBitmap(layer.original, name);
        if (
          data.original.pixels.width !== data.pixels.width ||
          data.original.pixels.height !== data.pixels.height
        )
          bad();
      }
    } else if (layer.kind === "text") data = lettering(layer);
    else if (layer.kind === "pattern") {
      const name = label(layer.name, 100);
      data = ["livery-v1", "livery-v2"].includes(layer.recipe?.style)
        ? await collectionLayer(layer.recipe)
        : (await flightLayer(layer.recipe, name)) ?? pattern(layer.recipe, name);
    } else bad();
    doc.layers.push({ ...common, ...data });
    withinBudget(doc.layers);
  }
  doc.selected = doc.layers.length - 1;
  return { doc, vehicle: input.vehicle };
}
