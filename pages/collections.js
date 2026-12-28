// Only packaged records may provide artwork. A saved project carries its recipe
// ID and layer settings, never a script URL or an external asset reference.
import { canvasAsset } from "./artwork.js";

const records = new Map();
function catalog(legacy = false) {
  const url = legacy ? "./collections.json" : "./collections-v2.json?v=3";
  if (records.has(url)) return records.get(url);
  const pending = fetch(new URL(url, import.meta.url))
    .then((response) => {
      if (!response.ok) throw new Error("Could not load the team and tech collections.");
      return response.json();
    })
    .catch((error) => {
      records.delete(url);
      throw error;
    });
  records.set(url, pending);
  return pending;
}

function entry(record, racing) {
  const { id, name, colors } = record;
  return {
    id,
    title: name,
    collection: record.group,
    racing,
    project: {
      format: "wrap-studio",
      version: 1,
      vehicle: "modely-2025-premium",
      baseColor: colors[0],
      layers: [
        {
          kind: "pattern",
          name,
          recipe: { style: "livery-v2", id, ...(racing && { edition: "race" }) },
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

export async function collectionEntry(id, edition) {
  if (!/^(mlb|nba|nfl|nhl|tech)-[a-z0-9-]+$/.test(id)) return null;
  const record = (await catalog()).find((r) => r.id === id);
  return record ? entry(record, edition === "race") : null;
}

export async function collectionLayer(recipe) {
  const legacy = recipe.style === "livery-v1";
  const racing = !legacy && recipe.edition === "race";
  const record = (await catalog(legacy)).find((r) => r.id === recipe.id);
  if (!record) throw new Error("Unknown team or tech template.");
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 640;
  let endArt;
  if (legacy) {
    const { drawLivery } = await import("./livery.js");
    drawLivery(canvas, record);
  } else {
    const { drawSignature } = await import("./signature.js");
    endArt = await drawSignature(canvas, record, racing);
  }
  return {
    ...canvasAsset(canvas, record.name),
    endArt,
    stripe: legacy ? undefined : record.colors.map((hex) => parseInt(hex.slice(1), 16)),
    kind: "pattern",
    recipe: { style: recipe.style, id: record.id, ...(racing && { edition: "race" }) },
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
  const editions = document.querySelectorAll("[data-edition]");
  let racing = new URLSearchParams(location.search).get("edition") === "race";
  function reflectEdition() {
    for (const button of editions)
      button.setAttribute("aria-pressed", String((button.dataset.edition === "race") === racing));
  }
  reflectEdition();
  for (const button of editions)
    button.onclick = () => {
      if (button.getAttribute("aria-pressed") === "true") return;
      racing = button.dataset.edition === "race";
      reflectEdition();
      select(group, true);
    };
  // Match both Montréal and Montreal without changing the displayed name.
  const fold = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  function search() {
    const terms = fold(field.value.trim()).split(/\s+/);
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
  async function select(value, refresh = false) {
    const request = ++generation;
    for (const button of filters)
      button.setAttribute("aria-pressed", String(button.dataset.collection === value));
    $("teamPicker").hidden = !value;
    if (!value) return;
    switchGroup(value, racing);
    if (!refresh && group === value && grid.childElementCount) return;
    group = value;
    if (!refresh) field.value = "";
    field.placeholder =
      value === "Tech" ? "Search companies and products" : "Search by team, city or abbreviation";
    grid.replaceChildren();
    count.textContent = "Loading designs…";
    try {
      const [items, { drawBadge }] = await Promise.all([catalog(), import("./signature.js")]);
      if (generation !== request) return;
      const cards = items
        .filter((r) => r.group === value)
        .map((record) => {
          const button = document.createElement("button");
          button.dataset.id = record.id;
          button.dataset.search = fold(
            [record.id, record.name, record.title, record.city, record.monogram].join(" "),
          );
          const thumb = document.createElement("canvas");
          thumb.width = 480;
          thumb.height = 240;
          thumb.setAttribute("aria-hidden", "true");
          // A missing file must not hide the rest of a league. Clicking its
          // card retries the asset and reports the failure in the dialog.
          drawBadge(thumb, record, racing).then(
            () => (button.dataset.mark = "ready"),
            () => {
              button.dataset.mark = "failed";
              button.title = "Logo unavailable. Select to retry.";
            },
          );
          const name = document.createElement("strong");
          name.textContent = record.name;
          const swatches = document.createElement("span");
          swatches.className = "teamColors";
          swatches.setAttribute("aria-label", "Colors " + record.colors.join(", "));
          for (const color of record.colors) {
            const dot = document.createElement("i");
            dot.style.backgroundColor = color;
            dot.title = color;
            swatches.append(dot);
          }
          button.append(thumb, name, swatches);
          button.onclick = () => remix(entry(record, racing));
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
