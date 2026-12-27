// Only packaged records may provide artwork. A saved project carries its recipe
// ID and layer settings, never a script URL or an external asset reference.
import { canvasAsset } from "./artwork.js";

let records;
async function catalog() {
  records ??= fetch("./collections.json")
    .then((response) => {
      if (!response.ok) throw new Error("Could not load the team and tech collections.");
      return response.json();
    })
    .catch((error) => {
      records = null;
      throw error;
    });
  return records;
}

function entry(record) {
  const { id, name, colors } = record;
  return {
    id,
    title: name,
    collection: record.group,
    project: {
      format: "wrap-studio",
      version: 1,
      vehicle: "modely-2025-premium",
      baseColor: colors[0],
      layers: [
        {
          kind: "pattern",
          name,
          recipe: { style: "livery-v1", id },
          anchor: { x: -0.44, y: 0.41, z: -0.03, axis: 1, sign: -1 },
          layout: "mural",
          muralPanel: "all",
          muralFit: "cover",
          muralEdges: "seamless",
          muralCenter: { u: 0.5, v: 0.5 },
          rotate: 0,
          scale: 100,
          opacity: 100,
          visible: true,
          locked: false,
        },
      ],
    },
  };
}

export async function collectionEntry(id) {
  if (!/^(mlb|nba|nfl|tech)-[a-z0-9-]+$/.test(id)) return null;
  const record = (await catalog()).find((r) => r.id === id);
  return record ? entry(record) : null;
}

export async function collectionLayer(recipe) {
  const record = (await catalog()).find((r) => r.id === recipe.id);
  if (!record) throw new Error("Unknown team or tech template.");
  const { drawLivery } = await import("./livery.js");
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 640;
  drawLivery(canvas, record);
  return {
    ...canvasAsset(canvas, record.name),
    kind: "pattern",
    recipe: { style: "livery-v1", id: record.id },
  };
}

// Keep only one league's previews in memory. Never block startup on the catalog.
export function collectionPicker(remix, switchGroup) {
  const $ = (id) => document.getElementById(id);
  const grid = $("collectionGrid"),
    field = $("collectionSearch"),
    count = $("collectionCount");
  let group = "",
    generation = 0;
  const filters = document.querySelectorAll("[data-collection]");
  function search() {
    const terms = field.value.trim().toLowerCase().split(/\s+/);
    let matches = 0;
    for (const button of grid.children) {
      button.hidden = !terms.every((term) => button.dataset.search.includes(term));
      if (!button.hidden) matches++;
    }
    count.textContent = matches
      ? matches + (matches === 1 ? " design" : " designs")
      : "No matches. Try another name or city.";
  }
  field.oninput = search;
  async function select(value) {
    const request = ++generation;
    for (const button of filters)
      button.setAttribute("aria-pressed", String(button.dataset.collection === value));
    $("teamPicker").hidden = !value;
    if (!value) return;
    switchGroup();
    if (group === value && grid.childElementCount) return;
    group = value;
    field.value = "";
    field.placeholder =
      value === "Tech" ? "Search companies and products" : "Search by team, city or abbreviation";
    grid.replaceChildren();
    count.textContent = "Loading designs…";
    try {
      const [items, { drawBadge }] = await Promise.all([catalog(), import("./livery.js")]);
      if (generation !== request) return;
      const cards = items
        .filter((r) => r.group === value)
        .map((record) => {
          const button = document.createElement("button");
          button.dataset.id = record.id;
          button.dataset.search = [record.id, record.name, record.title, record.city, record.monogram]
            .join(" ")
            .toLowerCase();
          const thumb = document.createElement("canvas");
          thumb.width = 480;
          thumb.height = 240;
          thumb.setAttribute("aria-hidden", "true");
          drawBadge(thumb, record);
          const name = document.createElement("strong");
          name.textContent = record.name;
          button.append(thumb, name);
          button.onclick = () => remix(entry(record));
          return button;
        });
      grid.replaceChildren(...cards);
      search();
    } catch {
      if (generation === request)
        count.textContent = "Couldn’t load designs. Select the collection to retry.";
    }
  }
  for (const button of filters) button.onclick = () => select(button.dataset.collection);
  return () => select("");
}
