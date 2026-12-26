import { canvasAsset } from "./artwork.js";
import { drawBackedMark, paddedMark, drawWordmark, wordmarkAspect } from "./flight-logo.js";

// Saved projects contain fixed recipe IDs only. Neither community JSON nor
// private projects may supply a URL, path or SVG to render.
const scenes = new Set(["starship", "mechazilla", "falcon", "dragon", "starbase", "mars"]);
const loaded = new Map();
const marks = new Set(["spacex-wordmark", "spacex-wordmark-v2"]);

// A new full-body image should not cover existing lettering, cutouts or
// decals. Conversely, an opaque photo must not hide the next AI pattern.
const opaque = new WeakMap();
export function isBackdrop(layer) {
  if (layer.kind === "pattern") return !marks.has(layer.recipe?.style);
  if (
    layer.kind !== "image" ||
    layer.original ||
    layer.layout !== "mural" ||
    layer.muralPanel !== "all" ||
    layer.muralEdges !== "seamless"
  )
    return false;
  const { pixels } = layer;
  if (!opaque.has(pixels)) {
    const { data } = pixels;
    let i = 3;
    while (i < data.length && data[i] === 255) i += 4;
    opaque.set(pixels, i >= data.length);
  }
  return opaque.get(pixels);
}

export function flightImage(style) {
  const key = typeof style === "string" && style.match(/^flight-v[12]-([a-z]+)$/)?.[1];
  if (!scenes.has(key)) return null;
  if (!loaded.has(key)) {
    const image = new Image();
    image.src = new URL(`./flights/${key}.webp`, import.meta.url).href;
    loaded.set(
      key,
      image
        .decode()
        .then(() => image)
        .catch(() => {
          loaded.delete(key);
          throw new Error("Could not load this flight scene. Check your connection and try again.");
        }),
    );
  }
  return loaded.get(key);
}

export async function flightLayer(recipe, name) {
  const style = recipe?.style;
  const logo = marks.has(style);
  const image = logo ? null : await flightImage(style);
  if (!image && !logo) return null;
  if (recipe.seed !== 0 || !Array.isArray(recipe.colors) || recipe.colors.length)
    throw new Error("Invalid flight recipe. Choose a scene from the gallery.");
  const c = document.createElement("canvas");
  const backed = style === "spacex-wordmark-v2";
  c.width = backed ? paddedMark.width : logo ? 1470 : image.naturalWidth;
  c.height = backed ? paddedMark.height : logo ? Math.round(c.width / wordmarkAspect) : image.naturalHeight;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (backed) drawBackedMark(ctx);
  else if (logo) drawWordmark(ctx, c.width, c.height);
  else ctx.drawImage(image, 0, 0);
  return {
    ...canvasAsset(c, name),
    kind: "pattern",
    recipe: { style, seed: 0, colors: [] },
  };
}
