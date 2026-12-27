import { flightImage, isBackdrop } from "./flight-scenes.js";
import { collectionEntry, collectionPicker } from "./collections.js";
import { setupFreeform } from "./freeform.js";
import { assetCanvas, canvasAsset } from "./artwork.js";
import { generateDesigns } from "./designer.js";
import { removeBackground } from "./cutout.js";
import { downloadFile, fullBody, lettering, parseProject, saveProject, withinBudget } from "./projects.js";
import { encodeWrap } from "./export.js";
const $ = (id) => document.getElementById(id);
const show = (id) => $(id).showModal();
const close = (id) => $(id).close();
const status = (id, text) => ($(id).textContent = text);
const panel = (id, action) => {
  try {
    action();
  } catch (error) {
    status(id, error.message);
  }
};

function textTools(host) {
  let editing;
  function textAsset() {
    return lettering({ text: $("words").value.trim() || "Aa", ink: $("ink").value, font: $("font").value });
  }
  function preview() {
    $("typePreview").replaceChildren(assetCanvas(textAsset(), 768));
    $("applyText").disabled = !$("words").value.trim();
  }
  function start(layer) {
    editing = layer;
    $("words").value = layer?.text || "";
    $("ink").value = layer?.ink || "#142451";
    $("font").value = layer?.font || "sport";
    status("applyText", layer ? "Update lettering" : "Add lettering");
    preview();
    show("textDialog");
    $("words").focus();
  }
  $("addText").onclick = () => start(null);
  $("editText").onclick = () => start(host.active);
  $("textForm").oninput = preview;
  $("textForm").onsubmit = (e) => {
    e.preventDefault();
    close("textDialog");
    try {
      if (editing) host.replace({ ...editing, ...textAsset() });
      else host.addLayer(textAsset());
    } catch (error) {
      host.notice(error.message);
    }
  };
  $("textDialog").onclose = () => {
    editing = null;
  };
}

function card(canvas, title, credit, action) {
  const button = document.createElement("button");
  const thumb = document.createElement("canvas");
  thumb.width = 576;
  thumb.height = 352;
  const w = canvas.width,
    h = canvas.height;
  const cropW = Math.min(w, (h * 288) / 176),
    cropH = (cropW * 176) / 288;
  const ctx = thumb.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, (w - cropW) / 2, (h - cropH) / 2, cropW, cropH, 0, 0, thumb.width, thumb.height);
  const name = document.createElement("strong");
  name.textContent = title;
  button.append(thumb, name);
  if (credit) {
    button.className = "remix";
    const by = document.createElement("small");
    by.textContent = credit + " · Remix ↗";
    button.append(by);
  }
  button.onclick = action;
  return button;
}

function promptTools(host) {
  let controller,
    choices = [],
    index;
  function begin(variation) {
    const active = host.active;
    $("usePaletteRow").hidden = !active;
    $("usePalette").checked = Boolean(variation && active);
    $("prompt").value = variation
      ? (active?.recipe?.style || "Racing stripes") + " in the colors of my artwork"
      : "";
    $("choices").replaceChildren();
    choices = [];
    status("genStatus", "");
    show("aiDialog");
    $("prompt").focus();
  }
  $("designAI").onclick = () => begin(false);
  $("variations").onclick = () => begin(true);
  for (const b of document.querySelectorAll(".suggestions button"))
    b.onclick = () => {
      $("prompt").value = b.textContent;
      $("prompt").focus();
    };
  function compare(i) {
    index = (i + choices.length) % choices.length;
    const { title, doc } = choices[index];
    status("choiceName", index + 1 + " / " + choices.length + " · " + title);
    host.preview({ doc, title });
    $("view").scrollIntoView({ block: "nearest" });
  }
  $("promptForm").onsubmit = async (event) => {
    event.preventDefault();
    controller = new AbortController();
    const { signal } = controller;
    $("generate").disabled = true;
    $("choices").replaceChildren();
    try {
      const designs = await generateDesigns($("prompt").value, {
        seed: crypto.getRandomValues(new Uint32Array(1))[0],
        colors: $("usePalette").checked ? host.active?.colors : [],
        signal,
        onProgress: (message) => status("genStatus", message),
      });
      if (signal.aborted) return;
      choices = designs.map(({ title, canvas, baseColor, recipe }) => {
        const layer = {
          ...host.defaults,
          ...canvasAsset(canvas, title),
          kind: "pattern",
          recipe,
          ...fullBody(66),
        };
        const layers = [...host.doc.layers];
        const selected = layers.findLastIndex(isBackdrop) + 1;
        layers.splice(selected, 0, layer);
        withinBudget(layers);
        return { title, canvas, doc: { baseColor, layers, selected } };
      });
      $("choices").replaceChildren(
        ...choices.map(({ canvas, title }, i) =>
          card(canvas, title, null, () => {
            close("aiDialog");
            compare(i);
          }),
        ),
      );
      status("genStatus", "Pick a design to compare all three on your car.");
      $("choices").scrollIntoView({ block: "nearest" });
    } catch (error) {
      if (!signal.aborted) status("genStatus", error.message);
    } finally {
      if (!signal.aborted) $("generate").disabled = false;
    }
  };
  function stop() {
    controller?.abort();
    $("generate").disabled = false;
    $("choices").replaceChildren();
    if ($("compare").hidden) choices = [];
  }
  $("aiDialog").onclose = stop;
  $("previous").onclick = () => compare(index - 1);
  $("next").onclick = () => compare(index + 1);
  $("discard").onclick = () => {
    host.preview(null);
    choices = [];
  };
  $("applyDesign").onclick = () => {
    const next = choices[index].doc;
    host.preview(null);
    choices = [];
    host.commit(next);
  };
  return () => {
    stop();
    choices = [];
  };
}

function cutTools(host) {
  const canvas = $("cutPreview"),
    ctx = canvas.getContext("2d");
  let controller, source, mask, recover, last, layer;
  function mode(value) {
    recover = value;
    $("erase").setAttribute("aria-pressed", String(!value));
    $("recover").setAttribute("aria-pressed", String(value));
  }
  function draw(input) {
    canvas.width = input.width;
    canvas.height = input.height;
    ctx.drawImage(input, 0, 0);
  }
  function stop() {
    controller?.abort();
    source = mask = last = layer = null;
    canvas.width = canvas.height = 1;
  }
  $("cutout").onclick = async () => {
    controller = new AbortController();
    const { signal } = controller;
    layer = host.active;
    source = assetCanvas(layer.original || layer);
    draw(source);
    mode(false);
    $("applyCut").disabled = $("resetCut").disabled = true;
    show("cutDialog");
    try {
      const result = await removeBackground(source, {
        signal,
        onProgress: (message) => status("cutStatus", message),
      });
      if (signal.aborted) return;
      draw(result);
      mask = result;
      $("applyCut").disabled = $("resetCut").disabled = false;
      status("cutStatus", "Check fine edges. Erase or restore with the brush.");
    } catch (error) {
      if (!signal.aborted) status("cutStatus", error.message);
    }
  };
  $("cutDialog").onclose = stop;
  $("erase").onclick = () => mode(false);
  $("recover").onclick = () => mode(true);
  $("contrast").onclick = () => $("matte").classList.toggle("dark");
  $("resetCut").onclick = () => draw(mask);
  function brush(e) {
    if (!mask || !canvas.hasPointerCapture(e.pointerId)) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) * canvas.width) / rect.width;
    const y = ((e.clientY - rect.top) * canvas.height) / rect.height;
    const radius = (Number($("brush").value) * Math.max(canvas.width, canvas.height)) / 200;
    const from = last || { x, y };
    const n = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / Math.max(0.5, radius / 2)));
    ctx.save();
    ctx.beginPath();
    for (let i = 1; i <= n; i++) {
      const u = from.x + ((x - from.x) * i) / n,
        v = from.y + ((y - from.y) * i) / n;
      ctx.moveTo(u + radius, v);
      ctx.arc(u, v, radius, 0, 2 * Math.PI);
    }
    ctx.clip();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (recover) ctx.drawImage(source, 0, 0);
    ctx.restore();
    last = { x, y };
  }
  canvas.onpointerdown = (e) => {
    if (!mask || !e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    last = null;
    brush(e);
  };
  canvas.onpointermove = brush;
  $("applyCut").onclick = () =>
    panel("cutStatus", () => {
      const original = layer.original || { pixels: layer.pixels, colors: layer.colors, name: layer.name };
      host.replace({ ...layer, ...canvasAsset(canvas, layer.name), original });
      close("cutDialog");
    });
  $("restoreArt").onclick = () =>
    host.replace({ ...host.active, ...host.active.original, original: undefined });
  return stop;
}

function gallery(host, catalog) {
  let entries = [],
    flights = false;
  const cards = new Map();
  const legacy = (show) => {
    for (const id of ["galleryGrid", "galleryStatus", "submitDesign"])
      $(id).hidden = !show;
  };
  let revision = 0;
  const hideCollection = collectionPicker(remix, (group, racing) => {
    const params = new URLSearchParams({ vehicle: host.slug, gallery: group.toLowerCase() });
    if (racing) params.set("edition", "race");
    $("galleryDownloads").href = "./gallery/?" + params;
    revision++;
    legacy(false);
    $("galleryAll").setAttribute("aria-pressed", "false");
    $("gallerySpaceX").setAttribute("aria-pressed", "false");
    $("flightNote").hidden = true;
  });
  function filter(active) {
    revision++;
    hideCollection();
    legacy(true);
    $("galleryDownloads").href = "./gallery/?vehicle=" + host.slug;
    flights = active;
    populate();
    $("galleryAll").setAttribute("aria-pressed", String(!active));
    $("gallerySpaceX").setAttribute("aria-pressed", String(active));
    $("flightNote").hidden = !active;
    $("galleryGrid").classList.toggle("flights", active);
    for (const b of $("galleryGrid").children) b.hidden = active && !b.dataset.id.startsWith("spacex-");
  }
  $("galleryAll").onclick = () => filter(false);
  $("gallerySpaceX").onclick = () => filter(true);
  $("galleryDialog").addEventListener("close", () => revision++);
  async function remix(entry, initialDoc) {
    const request = ++revision,
      vehicle = host.slug;
    try {
      const { doc } = await parseProject(entry.project, catalog, true);
      if (request !== revision || vehicle !== host.slug) return;
      if (initialDoc && (initialDoc !== host.doc || !host.canGenerate)) return;
      if (!host.ready) throw new Error("Wait for the 3D vehicle to load.");
      host.install(doc, host.slug);
      const link = new URLSearchParams({ vehicle, design: entry.id });
      if (entry.racing) link.set("edition", "race");
      history.replaceState(null, "", "?" + link);
      $("downloads").href = $("galleryDownloads").href = "./gallery/?" + link;
      close("galleryDialog");
      if (entry.collection || entry.id.startsWith("spacex-")) host.side();
    } catch (error) {
      if (request !== revision || vehicle !== host.slug) return;
      if ($("galleryDialog").open) status(entry.collection ? "collectionCount" : "galleryStatus", error.message);
      else host.notice(error.message);
    }
  }
  let drawing = false;
  async function thumbnailFor(entry) {
    const image = flightImage(entry.project.layers[0]?.recipe?.style);
    if (image) return image;
    const { doc } = await parseProject(entry.project, catalog, true);
    return assetCanvas(doc.layers.find(isBackdrop) || doc.layers[0], 576);
  }
  async function populate() {
    if (drawing || !entries.length) return;
    drawing = true;
    const dialog = $("galleryDialog");
    const grid = $("galleryGrid");
    const pending = new Map();
    try {
      status("galleryStatus", "");
      for (const [i, entry] of entries.entries()) {
        if (i >= 3 && (!dialog.open || grid.hidden)) break;
        // Start the six downloads together on first open. Render in catalog
        // order, and retry only the missing cards if the user reopens it.
        if (i === 3) {
          for (const item of entries.slice(i)) {
            if (!cards.has(item) && item.id.startsWith("spacex-"))
              pending.set(
                item,
                thumbnailFor(item).catch(() => null),
              );
          }
          if (pending.size) status("galleryStatus", "Loading flight scenes…");
        }
        if (cards.has(entry)) continue;
        try {
          const thumbnail = await (pending.get(entry) ?? thumbnailFor(entry));
          if (!thumbnail) continue;
          const select = () => remix(entry);
          if (i < 3) $("featured").append(card(thumbnail, entry.title, null, select));
          const button = card(thumbnail, entry.title, entry.author, select);
          button.dataset.id = entry.id;
          button.hidden = flights && !entry.id.startsWith("spacex-");
          cards.set(entry, button);
          const next = entries.slice(i + 1).find((later) => cards.has(later));
          grid.insertBefore(button, cards.get(next) ?? null);
        } catch {
          // Leave the other designs usable if one asset is missing.
        }
        await new Promise((done) => setTimeout(done, 0));
      }
      status(
        "galleryStatus",
        dialog.open && cards.size < entries.length
          ? "Some designs could not load. Reopen the gallery to retry."
          : "",
      );
    } finally {
      drawing = false;
    }
  }
  $("allDesigns").onclick = $("gallery").onclick = () => {
    show("galleryDialog");
    $("galleryDialog").scrollTop = 0;
    prepareGallery();
    populate();
  };
  $("openCollections").onclick = () => {
    if ($("gallery").disabled) return;
    document.querySelector('[data-collection="MLB"]').click();
    $("gallery").click();
  };
  $("submitDesign").onclick = () => {
    close("galleryDialog");
    $("projects").click();
  };
  // Leave the initial download and paint budget to the vehicle. A click or
  // saved link can still request the gallery immediately.
  let ready;
  function prepareGallery() {
    return (ready ??= fetch("./gallery.json")
      .then((response) => response.json())
      .then((data) => {
        entries = data;
        return populate();
      })
      .catch(() => {
        status("galleryStatus", "Could not load the gallery. Reload the page to retry.");
        $("inspiration").hidden = true;
      }));
  }

  // Resolve only a bundled recipe ID. Ignore a late arrival if the visitor has started editing.
  async function openDesign(id, edition) {
    const initialDoc = host.doc,
      request = ++revision,
      vehicle = host.slug;
    const current = () =>
      request === revision && vehicle === host.slug && initialDoc === host.doc && host.canGenerate;
    if (initialDoc.layers.length) return;
    let entry;
    try {
      entry = await collectionEntry(id, edition);
    } catch {
      if (current()) host.notice("Could not load the template. Try the Gallery again.");
      return;
    }
    if (!entry && current()) {
      await prepareGallery();
      entry = entries.find((candidate) => candidate.id === id);
    }
    if (!current()) return;
    if (!entry) return host.notice("Design unavailable. Choose another in Gallery.");
    await remix(entry, initialDoc);
  }
  return { openDesign, prepareGallery };
}

export function setupTools(host) {
  let catalog,
    fromFlat,
    opening = 0,
    converted;
  for (const b of document.querySelectorAll(".closeDialog")) b.onclick = () => b.closest("dialog").close();
  textTools(host);
  const generation = setupFreeform(host),
    stopPrompt = promptTools(host),
    stopCut = cutTools(host);
  $("projects").onclick = () => {
    $("shareProject").disabled = $("saveProject").disabled = !host.active;
    status("projectStatus", "");
    show("projectDialog");
  };
  for (const id of ["shareProject", "saveProject"])
    $(id).onclick = () =>
      panel("projectStatus", () => {
        const shared = id === "shareProject";
        saveProject(host.doc, host.slug, shared);
        status(
          "projectStatus",
          shared
            ? "Public copy prepared. Review it before submitting."
            : "Project downloaded. Keep it private if it contains personal photos.",
        );
      });
  $("newProject").onclick = () => {
    host.install({ baseColor: "#f1f3f6", layers: [], selected: 0 }, host.slug);
    close("projectDialog");
  };
  $("openProject").onclick = () => $("projectFile").click();
  $("projectDialog").onclose = () => {
    opening++;
  };
  $("projectFile").onchange = async (event) => {
    const file = event.target.files[0],
      request = ++opening;
    if (!file) return;
    event.target.value = "";
    status("projectStatus", "Checking project…");
    try {
      const { doc, vehicle } = await parseProject(file, catalog);
      if (request !== opening || !$("projectDialog").open) return;
      host.install(doc, vehicle);
      close("projectDialog");
    } catch (error) {
      if (request === opening) status("projectStatus", error.message);
    }
  };
  $("applyConversion").onclick = () => {
    close("convertDialog");
    host.convert($("destination").value, fromFlat);
  };
  $("downloadRemap").onclick = async () => {
    const current = converted;
    $("downloadRemap").disabled = true;
    try {
      const { blob, name, reduced } = await encodeWrap(current.canvas, current.vehicle);
      if (current !== converted) return;
      downloadFile(blob, name);
      if (reduced) status("remapInfo", current.info + " Colors reduced for file size.");
    } catch (error) {
      if (current === converted) status("remapInfo", error.message);
    } finally {
      $("downloadRemap").disabled = false;
    }
  };
  function clearRemap() {
    converted = null;
    $("remapped").hidden = true;
  }
  return {
    setup(data) {
      catalog = data;
      return gallery(host, data);
    },
    stopGeneration: generation.suspend,
    resetGeneration: generation.reset,
    syncGeneration: generation.sync,
    dismiss() {
      generation.suspend();
      for (const d of document.querySelectorAll("dialog[open]")) d.close();
      stopPrompt();
      stopCut();
      clearRemap();
      opening++;
    },
    clearRemap,
    convert(flat) {
      fromFlat = flat;
      status(
        "convertDetails",
        flat
          ? "Estimate the closest surface for every pixel of a flattened PNG. Gaps are filled from nearby colors. Very different bodies may distort artwork."
          : "Keep every layer editable. Positions and sizes scale with the new body dimensions.",
      );
      $("destination").replaceChildren(
        ...Object.entries(catalog)
          .filter(([slug]) => slug !== host.slug)
          .map(([slug, meta]) => new Option(meta.vehicle, slug)),
      );
      show("convertDialog");
    },
    offerRemap(canvas, vehicle, matched, total) {
      const info =
        ((100 * matched) / total).toFixed(1) +
        "% direct surface matches. Remaining colors estimated. Check all panels.";
      converted = { canvas, vehicle, info };
      status("remapInfo", info);
      $("remapped").hidden = false;
    },
  };
}
