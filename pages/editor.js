import { isBackdrop } from "./flight-scenes.js";
import { reviewSheet } from "./review.js";
import { isPanorama, panoramaCenter, markUV } from "./panorama.js";
import { muralUV, muralZones } from "./mural.js";
import { anchorFor, relative, readArt, assetCanvas, compositor } from "./artwork.js";
import { buildSurface, bodyPairs } from "./surface.js";
import { encodeWrap } from "./export.js";
import { downloadFile, fullBody, withinBudget, home } from "./projects.js";
import { setupTools } from "./tools.js";
import { inspectDesign } from "./inspection.js";
import { remap } from "./remap.js";

const $ = (id) => document.getElementById(id);
const canvas = $("gl"),
  flat = $("designMap"),
  texture = document.createElement("canvas");
const message = $("editStatus"),
  download = $("downloadWrap");
const defaults = {
  scale: 30,
  rotate: 0,
  opacity: 100,
  layout: "single",
  anchor: home,
  visible: true,
  locked: false,
};
const blank = () => ({ baseColor: "#f1f3f6", layers: [], selected: 0 });
let doc = blank(),
  view,
  slug,
  surface,
  compose,
  rendered,
  previewName = "Sample wrap";
let queued, scheduled, activeGroup, pinch, comparing, loadOnAttach, sourceWrap;
let moving = false,
  creating = true,
  revision = 0,
  request = 0,
  downloading = false;
const past = [],
  future = [],
  touches = new Map(),
  thumbnails = new WeakMap();
const layer = { flat, texture, refresh: paint };
const inputs = ["scale", "rotate", "opacity", "layout"];
const current = () => doc.layers[doc.selected];
const editable = () => view && creating && !comparing && current()?.visible && !current().locked;
const side = () => document.querySelector('[data-view="side"]').click();
function notice(text) {
  message.textContent = text;
}
function attempt(action) {
  try {
    action();
  } catch (error) {
    notice(error.message);
  }
}
function controls() {
  const l = current();
  $("undo").disabled = !past.length;
  $("redo").disabled = !future.length;
  $("baseColor").value = doc.baseColor;
  for (const chip of $("swatches").children)
    chip.setAttribute("aria-pressed", String(chip.dataset.color === doc.baseColor));
  if (!l) return;
  for (const id of inputs) {
    $(id).value = l[id];
    $(id).disabled = !editable();
  }
  $("muralOptions").hidden = l.layout !== "mural";
  $("muralPanel").value = l.muralPanel ?? "all";
  $("muralEdges").value = l.muralEdges ?? "reflect";
  $("muralEdges").disabled =
    $("muralPanel").disabled =
    $("subjectFit").disabled =
    $("coverFit").disabled =
      !editable();
  $("subjectFit").setAttribute("aria-pressed", String(l.muralFit === "subject"));
  $("coverFit").setAttribute("aria-pressed", String(l.muralFit !== "subject"));
  $("scaleValue").textContent = l.scale + "%";
  $("rotateValue").textContent = l.rotate + "°";
  $("opacityValue").textContent = l.opacity + "%";
  $("removeArt").disabled = l.locked;
  $("moveArt").disabled = !editable();
  $("editText").hidden = l.kind !== "text";
  $("cutout").hidden = l.kind !== "image";
  $("restoreArt").hidden = !l.original;
  for (const id of ["editText", "cutout", "restoreArt"]) $(id).disabled = !editable();
}
function dragMode(enable) {
  moving = Boolean(enable && editable());
  view?.orbit(!moving);
  canvas.classList.toggle("placing", moving);
  $("moveArt").setAttribute("aria-pressed", String(moving));
  $("orbit").setAttribute("aria-pressed", String(!moving));
  $("gestures").textContent = moving
    ? "Drag on paint to move · Pinch or scroll to scale"
    : "Drag to rotate · Pinch or scroll to zoom";
  touches.clear();
  activeGroup = null;
}
function icon(path) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const shape = document.createElementNS(svg.namespaceURI, "path");
  shape.setAttribute("d", path);
  svg.append(shape);
  return svg;
}
function layerRow(l, i) {
  const row = document.createElement("div");
  row.className = "layerRow";
  row.dataset.active = String(doc.selected === i);
  function button(action, title, d, fn, disabled = false) {
    const b = document.createElement("button");
    b.dataset.action = action;
    b.title = title;
    b.setAttribute("aria-label", title + " " + l.name);
    b.disabled = disabled;
    if (d) b.append(icon(d));
    b.onclick = () => {
      if (!comparing) attempt(fn);
    };
    row.append(b);
    return b;
  }
  const select = button("select", "Select", null, () => {
    doc = { ...doc, selected: i };
    workspace();
    dragMode(true);
    paint();
  });
  select.setAttribute("aria-pressed", String(i === doc.selected));
  if (!thumbnails.has(l.pixels)) thumbnails.set(l.pixels, assetCanvas(l, 72));
  const name = document.createElement("span");
  name.textContent = l.name;
  const thumb = document.createElement("canvas");
  thumb.width = thumb.height = 72;
  const src = thumbnails.get(l.pixels);
  thumb.getContext("2d").drawImage(src, (72 - src.width) / 2, (72 - src.height) / 2);
  select.append(thumb, name);
  const shift = (delta) => {
    const layers = doc.layers.slice();
    layers.splice(i, 1);
    layers.splice(i + delta, 0, l);
    commit({ ...doc, layers, selected: i + delta });
  };
  const toggle = (key) => replace({ ...l, [key]: !l[key] }, i);
  button("up", "Move forward", "M5 15l7-7 7 7", () => shift(1), l.locked || i === doc.layers.length - 1);
  button("down", "Move backward", "M5 9l7 7 7-7", () => shift(-1), l.locked || i === 0);
  button(
    "hide",
    l.visible ? "Hide" : "Show",
    "M2 12q10-16 20 0-10 16-20 0M15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0" + (l.visible ? "" : "M3 3l18 18"),
    () => toggle("visible"),
  );
  button(
    "lock",
    l.locked ? "Unlock" : "Lock",
    "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0" + (l.locked ? "v3" : "") + "M12 15v2",
    () => toggle("locked"),
  ).setAttribute("aria-pressed", String(l.locked));
  return row;
}
function workspace() {
  tools.syncGeneration();
  const l = current(),
    editing = Boolean(creating && view && l);
  $("createTab").setAttribute("aria-pressed", String(creating));
  $("checkTab").setAttribute("aria-pressed", String(!creating));
  $("createPanel").hidden = !creating;
  $("checkPanel").hidden = creating;
  $("editTools").hidden = !editing;
  $("inspiration").hidden = $("artHint").hidden = Boolean(l);
  $("convert").hidden = !editing;
  $("recoverProject").hidden = Boolean(l) || !past.length;
  for (const id of ["designAI", "addText", "gallery", "openCollections", "projects"]) $(id).disabled = !view;
  $("addArt").disabled = false;
  $("manipulate").hidden = !editing || Boolean(comparing);
  flat.hidden = !(editing || comparing);
  $("uv").hidden = !flat.hidden;
  $("filename").textContent = comparing ? comparing.title : editing ? l.name : previewName;
  document.body.classList.toggle("editing", editing);
  document.body.classList.toggle("creating", creating);
  document.body.classList.toggle("comparing", !!comparing);
  $("compare").hidden = !comparing;
  document.querySelector("aside").inert = Boolean(comparing);
  document.querySelector("header").inert = Boolean(comparing);
  $("artName").textContent = l?.name || "";
  $("layerCount").textContent = "Layers · " + doc.layers.length;
  $("layers").replaceChildren(...doc.layers.map(layerRow).reverse());
  const colors = [...new Set(["#f1f3f6", "#171b24", ...(l?.colors || [])])];
  $("swatches").replaceChildren(
    ...colors.map((color) => {
      const b = document.createElement("button");
      b.style.background = color;
      b.dataset.color = color;
      b.title = "Use " + color + " as base color";
      b.setAttribute("aria-label", b.title);
      b.onclick = () => change({ baseColor: color });
      return b;
    }),
  );
  controls();
}
function prepare() {
  if (!view) throw new Error("Wait for the vehicle to load.");
  if (surface) return;
  surface = { ...buildSurface(view.THREE, view.panels, view.mask), mask: view.mask, slug };
  flat.width = texture.width = view.mask.width;
  flat.height = texture.height = view.mask.height;
  compose = compositor(surface, view.size);
}
function paint() {
  cancelAnimationFrame(scheduled);
  scheduled = null;
  if (!view || !creating) return;
  if (!current() && !comparing) {
    view.present(null);
    notice("");
    return;
  }
  prepare();
  const design = comparing?.doc ?? doc;
  rendered = compose(design.layers, design.baseColor);
  const { frame, count } = rendered;
  // Keep partially transparent RGB rounding stable on first paint and project replay.
  flat.getContext("2d", { willReadFrequently: true }).putImageData(frame, 0, 0);
  // Diagnostic guides, four-pixel bleed and studio lighting belong to the
  // preview only. Keep the frame used for inspection and export pristine.
  const rgba = new Uint32Array(frame.data.buffer),
    pad = surface.padding;
  for (let i = 0; i < pad.length; i += 2) rgba[pad[i]] = rgba[pad[i + 1]];
  texture.getContext("2d").putImageData(frame, 0, 0);
  for (let i = 0; i < pad.length; i += 2) rgba[pad[i]] = 0;
  view.present(layer);
  download.disabled = !count || downloading || !!comparing;
  const l = current();
  if (comparing || downloading) return;
  if (!count) notice("No visible artwork on paint. Show a layer or move it onto a panel.");
  else if (!l.visible || l.locked)
    notice(l.locked ? "Unlock this layer to make changes." : "Show this layer to make changes.");
  else if (l.anchor.axis !== 1 && ["copy", "mirror"].includes(l.layout))
    notice("Place this layer on a side panel to use both sides.");
  else notice("");
}

// Undo snapshots share the same immutable pixel arrays. Bound history by
// both edit count and unique image memory, including original cutouts.
function trimHistory() {
  const seen = new Set();
  let total = 0;
  for (let i = past.length; i >= 0; i--) {
    for (const l of (i === past.length ? doc : past[i]).layers) {
      for (const p of [l.pixels, l.endArt, l.original?.pixels])
        if (p && !seen.has(p)) {
          seen.add(p);
          total += p.data.byteLength;
        }
    }
    if (total > 112 * 1024 * 1024 || past.length - i >= 40) {
      past.splice(0, i + 1);
      break;
    }
  }
}
function commit(next, group = null, fast = false) {
  withinBudget(next.layers);
  if (!group || activeGroup !== group) past.push(doc);
  future.length = 0;
  doc = next;
  trimHistory();
  revision++;
  activeGroup = group;
  if (fast) {
    controls();
    scheduled ??= requestAnimationFrame(paint);
  } else {
    workspace();
    dragMode(true);
    paint();
  }
}
function replace(l, i = doc.selected) {
  const layers = doc.layers.slice();
  layers[i] = l;
  commit({ ...doc, layers, selected: i });
}
function change(values, group) {
  if (!current() || !view || !creating || comparing) return;
  if ("baseColor" in values) commit({ ...doc, ...values }, group, true);
  else if (editable()) {
    const layers = doc.layers.slice();
    layers[doc.selected] = { ...current(), ...values };
    commit({ ...doc, layers }, group, true);
  }
}
function undo(from, to) {
  if (!from.length || !creating || !view || comparing) return;
  to.push(doc);
  doc = from.pop();
  revision++;
  workspace();
  dragMode(true);
  paint();
}
function startAnchor(scale, lettering) {
  if ($("viewpreset").value !== "side" || !document.querySelector("[data-view=side][aria-pressed=true]"))
    side();
  const hit =
    (lettering && view.pick(0.43, 0.536)) ||
    (scale > 30 && view.pick(0.5, 0.555)) ||
    view.pick(0.41, 0.585) ||
    view.pick(0.49, 0.56);
  return hit ? relative(anchorFor(hit), view.size) : home;
}
function addLayer(asset) {
  prepare();
  const placement =
    asset.kind === "text" ? { scale: 28, layout: "copy", anchor: startAnchor(28, true) } : fullBody();
  const l = { ...defaults, ...asset, ...placement };
  const layers = doc.layers.slice();
  const selected = isBackdrop(l) ? layers.findLastIndex(isBackdrop) + 1 : layers.length;
  layers.splice(selected, 0, l);
  commit({ ...doc, layers, selected });
}
async function add(file) {
  if (!file) return;
  const version = ++request;
  notice("Preparing image…");
  try {
    const decoded = { ...(await readArt(file)), kind: "image" };
    if (version !== request) return;
    if (!view) {
      queued = decoded;
      notice("Image ready. Waiting for the vehicle…");
    } else {
      $("status").textContent = "";
      addLayer(decoded);
    }
  } catch (error) {
    if (version === request) notice(error.message);
  }
}
function switchTab(create) {
  if (creating === create || comparing) return;
  if (!create) tools.stopGeneration();
  request++;
  revision++;
  creating = create;
  workspace();
  dragMode(create);
  if (view) {
    $("status").textContent = "";
    if (create && queued) {
      const l = queued;
      queued = null;
      attempt(() => addLayer(l));
    } else if (create && current()) paint();
    else view.present(null);
  }
}
function inspect() {
  paint();
  if (!rendered) return;
  const results = inspectDesign(surface, rendered.frame, rendered.visible, view.size, slug);
  const warnings = results.filter((x) => x.level === "warn").length;
  $("summary").textContent =
    (warnings ? warnings + " to review" : "No automatic warnings") +
    " · " +
    $("vehicle").textContent +
    " · " +
    flat.width +
    " × " +
    flat.height;
  $("findings").replaceChildren(
    ...results.map((item) => {
      const row = document.createElement("div");
      row.className = "finding " + item.level;
      const title = document.createElement("strong");
      title.textContent = { pass: "✓ ", warn: "! ", info: "" }[item.level] + item.title;
      const p = document.createElement("p");
      p.textContent = item.detail;
      row.append(title, p);
      if (item.view) {
        const button = document.createElement("button");
        button.textContent = "Show " + (item.view === "side" ? "left" : item.view) + " view ↗";
        button.className = "link";
        button.onclick = () => {
          $("inspectDialog").close();
          document.querySelector('[data-view="' + item.view + '"]').click();
          if (Number.isFinite(item.x) && Number.isFinite(item.y)) {
            $("pin").hidden = false;
            $("pin").style.left = (100 * item.x) / flat.width + "%";
            $("pin").style.top = (100 * item.y) / flat.height + "%";
            $("coords").textContent = "x " + item.x + " · y " + item.y;
            $("map").scrollIntoView({ block: "nearest" });
          }
        };
        row.append(button);
      }
      return row;
    }),
  );
  $("inspectDialog").showModal();
}
let selectVehicle, previewFile;
const tools = setupTools({
  get doc() {
    return doc;
  },
  get slug() {
    return slug;
  },
  get active() {
    return current();
  },
  get ready() {
    return Boolean(view);
  },
  get canGenerate() {
    return Boolean(creating && view && !comparing && !downloading && !document.querySelector("dialog[open]"));
  },
  side,
  previewLook(candidate, angle) {
    const previous = comparing;
    try {
      comparing = { doc: candidate };
      paint();
      return view.proofViews([angle])[0].canvas;
    } finally {
      comparing = previous;
      paint();
    }
  },
  get defaults() {
    return defaults;
  },
  addLayer,
  replace,
  notice,
  commit,
  preview(option) {
    comparing = option;
    workspace();
    dragMode(false);
    paint();
  },
  install(next, vehicle) {
    tools.resetGeneration();
    request++;
    queued = null;
    creating = true;
    if (vehicle !== slug || !view) {
      loadOnAttach = { next, vehicle };
      selectVehicle(vehicle);
    } else commit(next);
  },
  convert(target, fromFlat) {
    loadOnAttach = null;
    sourceWrap = null;
    if (fromFlat) {
      prepare();
      const c = document.createElement("canvas");
      c.width = flat.width;
      c.height = flat.height;
      const ctx = c.getContext("2d");
      ctx.drawImage($("uv"), 0, 0, c.width, c.height);
      sourceWrap = { target, surface, size: view.size, frame: ctx.getImageData(0, 0, c.width, c.height) };
    }
    selectVehicle(target);
  },
});
export const editor = {
  setup(catalog, select) {
    selectVehicle = select;
    return tools.setup(catalog);
  },
  attach(api, vehicle, swap) {
    view = api;
    slug = vehicle;
    if (loadOnAttach?.vehicle === vehicle) {
      const { next } = loadOnAttach;
      loadOnAttach = null;
      creating = true;
      commit(next);
    } else if (sourceWrap?.target === vehicle) {
      prepare();
      const { frame, matched, total } = remap(sourceWrap, { surface, size: view.size });
      sourceWrap = null;
      const c = document.createElement("canvas");
      c.width = frame.width;
      c.height = frame.height;
      c.getContext("2d").putImageData(frame, 0, 0);
      workspace();
      c.toBlob((blob) => {
        if (view !== api || !blob) return;
        const file = new File([blob], vehicle + ".png", { type: "image/png" });
        swap(file).then(() => {
          if (view === api && previewFile === file) tools.offerRemap(c, vehicle, matched, total);
        });
      });
    } else {
      sourceWrap = loadOnAttach = null;
      workspace();
      if (creating && queued) {
        const l = queued;
        queued = null;
        attempt(() => addLayer(l));
      } else if (creating && current()) {
        side();
        paint();
        dragMode(true);
      }
    }
  },
  detach() {
    tools.dismiss();
    dragMode(false);
    revision++;
    view = surface = compose = rendered = comparing = null;
    cancelAnimationFrame(scheduled);
    scheduled = null;
    notice(queued ? "Image ready. Waiting for the vehicle…" : "");
    download.disabled = true;
    workspace();
  },
  preview(file) {
    tools.clearRemap();
    previewFile = file;
    previewName = file?.name || "Sample wrap";
    if (file) switchTab(false);
    $("transfer").hidden = !file;
    workspace();
  },
};
$("convert").onclick = () => tools.convert(false);
$("transfer").onclick = () => tools.convert(true);
$("inspect").onclick = inspect;
$("sixViews").onclick = () =>
  attempt(() => {
    paint();
    reviewSheet(view.proofViews(), slug);
  });
$("muralEdges").onchange = () => change({ muralEdges: $("muralEdges").value });
$("muralPanel").onchange = () => {
  const muralPanel = $("muralPanel").value;
  if (!editable()) return;
  change({ muralPanel, muralCenter: undefined });
  const target = { all: "iso", nose: "iso", rear: "rear", sides: "side" }[muralPanel];
  document.querySelector('[data-view="' + target + '"]').click();
};
for (const [id, muralFit] of [
  ["subjectFit", "subject"],
  ["coverFit", "cover"],
]) {
  $(id).onclick = () => change({ muralFit, muralCenter: undefined, scale: 100, rotate: 0 });
}
$("createTab").onclick = () => switchTab(true);
$("checkTab").onclick = () => switchTab(false);
document.addEventListener(
  "drop",
  (e) => {
    if (comparing || document.querySelector("dialog[open]")) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (!creating) return;
    e.preventDefault();
    e.stopPropagation();
    document.body.classList.remove("drag");
    add(e.dataTransfer.files[0]);
  },
  true,
);
$("addArt").onclick = () => $("artFile").click();
$("artFile").onchange = (e) => {
  add(e.target.files[0]);
  e.target.value = "";
};
$("removeArt").onclick = () => {
  if (!current() || current().locked) return;
  const layers = doc.layers.filter((_, i) => i !== doc.selected);
  commit({ ...doc, layers, selected: Math.max(0, Math.min(doc.selected, layers.length - 1)) });
};
$("duplicate").onclick = () =>
  attempt(() => {
    if (current())
      commit({
        ...doc,
        layers: [...doc.layers, { ...current(), generation: undefined, locked: false, visible: true }],
        selected: doc.layers.length,
      });
  });
$("moveArt").onclick = () => dragMode(true);
$("orbit").onclick = () => dragMode(false);
$("spin").addEventListener("change", () => dragMode(false));
$("recoverProject").onclick = $("undo").onclick = () => undo(past, future);
$("redo").onclick = () => undo(future, past);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && comparing) {
    $("discard").click();
    return;
  }
  if (
    !creating ||
    e.target.matches?.("textarea,input,[contenteditable=true]") ||
    document.querySelector("dialog[open]") ||
    (!e.metaKey && !e.ctrlKey) ||
    e.key.toLowerCase() !== "z"
  )
    return;
  e.preventDefault();
  if (e.shiftKey) undo(future, past);
  else undo(past, future);
});
for (const id of [...inputs, "baseColor"]) {
  const input = $(id);
  input.oninput = () => {
    const next = { [id]: input.type === "range" ? Number(input.value) : input.value };
    if (id === "layout") {
      if (input.value === "mural")
        Object.assign(next, {
          anchor: home,
          ...fullBody(),
          muralCenter: undefined,
        });
      else if (current()?.layout === "mural")
        Object.assign(next, {
          anchor: startAnchor(defaults.scale),
          scale:
            current().kind === "image"
              ? Math.min(30, Math.max(5, Math.round((14 * current().pixels.width) / current().pixels.height)))
              : defaults.scale,
          muralCenter: undefined,
        });
    }
    change(next, id);
  };
  input.onchange = () => {
    activeGroup = null;
  };
}
function move(x, y) {
  const rect = canvas.getBoundingClientRect();
  const hit = view.pick((x - rect.left) / rect.width, (y - rect.top) / rect.height);
  if (!hit) return;
  const anchor = relative(anchorFor(hit), view.size);
  if (current()?.layout === "mural") {
    const { width, height } = surface.mask;
    const i = Math.floor(hit.uv.y * height) * width + Math.floor(hit.uv.x * width);
    const l = current(),
      zone = { sides: 1, nose: 2, rear: 3 }[l.muralPanel];
    if (zone && muralZones(surface, view.size)[i] !== zone) return;
    if (isPanorama(l)) {
      if (i < 0 || i >= width * height) return;
      const muralCenter = panoramaCenter(surface, view.size, l, i);
      if (muralCenter.u || muralCenter.v) change({ anchor, muralCenter }, "drag");
      return;
    }
    const uv =
      l.recipe?.style === "spacex-wordmark-v2"
        ? markUV(surface, view.size)
        : muralUV(surface, view.size, l.muralFit === "subject");
    if (uv[2 * i] || uv[2 * i + 1])
      change({ anchor, muralCenter: { u: uv[2 * i], v: uv[2 * i + 1] } }, "drag");
  } else change({ anchor }, "drag");
}
function scaleBy(value, group) {
  const scale = Math.round(Math.min(200, Math.max(5, value)));
  if (scale !== current().scale) change({ scale }, group);
}
function distance() {
  const [a, b] = touches.values();
  return Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
}
canvas.addEventListener("pointerdown", (e) => {
  if (!moving || e.button !== 0) return;
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  touches.set(e.pointerId, e);
  if (touches.size === 1) {
    pinch = null;
    activeGroup = null;
  } else if (touches.size === 2) pinch = { distance: Math.max(1, distance()), scale: current().scale };
});
canvas.addEventListener("pointermove", (e) => {
  if (!moving || !touches.has(e.pointerId)) return;
  touches.set(e.pointerId, e);
  if (pinch) {
    if (touches.size === 2) scaleBy((pinch.scale * distance()) / pinch.distance, "drag");
  } else move(e.clientX, e.clientY);
});
for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
  canvas.addEventListener(event, (e) => {
    if (!touches.delete(e.pointerId)) return;
    if (!pinch && event === "pointerup") move(e.clientX, e.clientY);
    if (!touches.size) activeGroup = null;
  });
let wheelTime = 0;
canvas.addEventListener(
  "wheel",
  (e) => {
    if (!moving) return;
    e.preventDefault();
    if (e.timeStamp - wheelTime > 300) activeGroup = null;
    wheelTime = e.timeStamp;
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    scaleBy(current().scale * Math.exp(-delta * 0.002), "wheel");
  },
  { passive: false },
);

download.onclick = async () => {
  if (!view || !current() || downloading || comparing) return;
  if (scheduled) paint();
  if (download.disabled) return;
  const version = revision;
  download.disabled = downloading = true;
  message.textContent = "Preparing wrap PNG…";
  try {
    const { blob, name, reduced } = await encodeWrap(
      flat,
      slug,
      bodyPairs(surface, view.size.z),
      rendered.frame,
    );
    if (revision !== version) return;
    downloadFile(blob, name);
    message.textContent =
      name +
      " · " +
      Math.ceil(blob.size / 1000) +
      " KB" +
      (reduced ? " · Detail reduced to fit 1 MB" : " · Ready for Paint Shop");
  } catch (error) {
    if (revision === version) message.textContent = error.message;
  } finally {
    downloading = false;
    if (revision === version) download.disabled = false;
    else if (creating && current() && view) paint();
  }
};
workspace();
