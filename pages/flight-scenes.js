import { canvasAsset } from "./artwork.js";
import { drawWordmark, wordmarkAspect } from "./flight-logo.js";

// Saved projects contain fixed recipe IDs only. Neither community JSON nor
// private projects may supply a URL, path or SVG to render.
const scenes = new Set(["starship", "mechazilla", "falcon", "dragon", "starbase", "mars"]);
const loaded = new Map();
const wordmark = "spacex-wordmark";

export function isBackdrop(layer) {
  return layer.kind === "pattern" && layer.recipe?.style !== wordmark;
}

export function flightImage(style) {
  const key = typeof style === "string" && style.match(/^flight-v1-([a-z]+)$/)?.[1];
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
  const logo = style === wordmark;
  const image = logo ? null : await flightImage(style);
  if (!image && !logo) return null;
  if (recipe.seed !== 0 || !Array.isArray(recipe.colors) || recipe.colors.length)
    throw new Error("Invalid flight recipe. Choose a scene from the gallery.");
  const c = document.createElement("canvas");
  c.width = logo ? 1470 : image.naturalWidth;
  c.height = logo ? Math.round(c.width / wordmarkAspect) : image.naturalHeight;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (logo) drawWordmark(ctx, c.width, c.height);
  else ctx.drawImage(image, 0, 0);
  return {
    ...canvasAsset(c, name),
    kind: "pattern",
    recipe: { style, seed: 0, colors: [] },
  };
}
