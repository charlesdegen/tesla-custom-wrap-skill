import { anchorFor, project, readArt } from "./artwork.js";
import { buildSurface } from "./surface.js";
import { encodeWrap } from "./export.js";

const $ = (id) => document.getElementById(id);
const canvas = $("gl"),
  flat = $("designMap"),
  texture = document.createElement("canvas");
const message = $("editStatus"),
  download = $("downloadWrap");
const defaults = { scale: 30, rotate: 0, layout: "single", baseColor: "#f1f3f6" };
const past = [],
  future = [],
  touches = new Map();
let view,
  slug,
  surface,
  frame,
  art,
  state,
  moving = false,
  creating = true;
let pendingArt,
  revision = 0,
  request = 0,
  scheduled,
  activeGroup,
  pinch,
  downloading = false;
const layer = { flat, texture, refresh: paint };
const inputs = Object.keys(defaults);

function controls() {
  if (!art) return;
  for (const id of inputs) $(id).value = state[id];
  $("scaleValue").textContent = state.scale + "%";
  $("rotateValue").textContent = state.rotate + "°";
  $("undo").disabled = !past.length;
  $("redo").disabled = !future.length;
  for (const chip of $("swatches").children)
    chip.setAttribute("aria-pressed", String(chip.dataset.color === state.baseColor));
}

function dragMode(enable) {
  moving = Boolean(enable && view && art && creating);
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

function workspace() {
  $("createTab").setAttribute("aria-pressed", String(creating));
  $("checkTab").setAttribute("aria-pressed", String(!creating));
  $("createPanel").hidden = !creating;
  $("checkPanel").hidden = creating;
  $("editTools").hidden = !art || !view;
  $("artHint").hidden = Boolean(art);
  $("addArt").querySelector("span").textContent = art ? "Replace image" : "Add image";
  $("addArt").disabled = false;
  const editing = Boolean(creating && view && art);
  $("manipulate").hidden = flat.hidden = !editing;
  $("uv").hidden = editing;
  $("filename").textContent = editing ? art.name : previewName;
  document.body.classList.toggle("editing", editing);
  document.body.classList.toggle("creating", creating);
}

function paint() {
  cancelAnimationFrame(scheduled);
  scheduled = null;
  if (!view || !art || !creating) return;
  if (!surface) {
    surface = buildSurface(view.THREE, view.panels, view.mask);
    surface.mask = view.mask;
    flat.width = texture.width = view.mask.width;
    flat.height = texture.height = view.mask.height;
    frame = new ImageData(flat.width, flat.height);
  }
  const count = project(surface, frame, art.pixels, state, view.size.z);
  flat.getContext("2d").putImageData(frame, 0, 0);
  // The renderer gets its own padded copy. The map and export retain the
  // original alpha, without any guide, lighting or sampling margin.
  const rgba = new Uint32Array(frame.data.buffer);
  const pad = surface.padding;
  for (let i = 0; i < pad.length; i += 2) rgba[pad[i]] = rgba[pad[i + 1]];
  texture.getContext("2d").putImageData(frame, 0, 0);
  view.present(layer);
  download.disabled = !count || downloading;
  if (!count) message.textContent = "No artwork on paint. Tap a panel or adjust the scale.";
  else if (state.anchor.axis !== 1 && ["copy", "mirror"].includes(state.layout))
    message.textContent = "Place the image on a side panel to use both sides.";
  else if (!downloading) message.textContent = "Drag on the car to move. Pinch or scroll to scale.";
}
function change(values, group) {
  if (!art || !view || !creating) return;
  if (!group || activeGroup !== group) {
    past.push(state);
    if (past.length > 40) past.shift();
    activeGroup = group;
  }
  future.length = 0;
  state = { ...state, ...values };
  revision++;
  controls();
  scheduled ??= requestAnimationFrame(paint);
}
function undo(from, to) {
  if (!from.length || !creating || !art || !view) return;
  activeGroup = null;
  to.push(state);
  state = from.pop();
  revision++;
  controls();
  paint();
}
function swatches() {
  const colors = [...new Set(["#f1f3f6", "#171b24", ...art.colors])];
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
}

function place() {
  // Start on a visible side panel. Recenter wide designs between the wheels
  // when transferring the artwork to another vehicle.
  if ($("viewpreset").value !== "side" || !document.querySelector("[data-view=side][aria-pressed=true]"))
    document.querySelector("[data-view=side]").click();
  const hit =
    (state.scale > 30 && view.pick(0.5, 0.555)) ||
    view.pick(0.41, 0.585) ||
    view.pick(0.49, 0.56) ||
    view.pick(0.55, 0.55);
  if (!hit) {
    // A very wide or narrow viewport can miss the scripted camera landmark.
    // Fall back to a body-space anchor. The next tap uses the actual mesh.
    state = {
      ...(state || defaults),
      anchor: { x: -view.size.x * 0.45, y: view.size.y * 0.4, z: -view.size.z * 0.1, axis: 1, sign: -1 },
    };
  } else state = { ...(state || defaults), anchor: anchorFor(hit) };
  past.length = future.length = 0;
  $("artName").textContent = art.name;
  $("artName").title = art.name;
  workspace();
  swatches();
  controls();
  dragMode(true);
  paint();
}

async function add(file) {
  if (!file) return;
  const version = ++request;
  message.textContent = "Preparing image…";
  try {
    const decoded = await readArt(file);
    if (version !== request) return;
    if (!view) {
      pendingArt = decoded;
      message.textContent = "Image ready. Waiting for the vehicle…";
    } else {
      $("status").textContent = "";
      useArt(decoded);
    }
  } catch (error) {
    if (version === request) message.textContent = error.message;
  }
}
function useArt(decoded) {
  art = decoded;
  pendingArt = null;
  const { width, height } = art.pixels;
  // Fit portrait images onto a door too. Leave the full original available
  // for larger placements and texture repeats.
  const scale = Math.min(30, Math.max(5, Math.round((14 * width) / height)));
  state = { ...defaults, scale, baseColor: state?.baseColor ?? defaults.baseColor };
  revision++;
  place();
}

function switchTab(create) {
  if (creating === create) return;
  request++;
  revision++;
  creating = create;
  workspace();
  dragMode(create && art);
  if (view) {
    $("status").textContent = "";
    if (create && pendingArt) useArt(pendingArt);
    else if (create && art && !surface) place();
    else if (create && art) paint();
    else view.present(null);
  }
}
let previewName = "Sample wrap";
export const editor = {
  attach(api, vehicle) {
    view = api;
    slug = vehicle;
    workspace();
    if (pendingArt && creating) useArt(pendingArt);
    else if (art && creating) place();
  },
  detach() {
    dragMode(false);
    revision++;
    view = surface = frame = null;
    past.length = future.length = 0;
    cancelAnimationFrame(scheduled);
    scheduled = null;
    message.textContent = pendingArt ? "Image ready. Waiting for the vehicle…" : "";
    download.disabled = true;
    workspace();
  },

  preview(file) {
    previewName = file?.name || "Sample wrap";
    if (file) switchTab(false);
    workspace();
  },
};
// Accept artwork even if the vehicle is still loading. Let the existing
// masked-PNG viewer handle drops in the Check workspace.
document.addEventListener(
  "drop",
  (e) => {
    if (!creating) return;
    e.preventDefault();
    e.stopPropagation();
    document.body.classList.remove("drag");
    add(e.dataTransfer.files[0]);
  },
  true,
);
$("createTab").onclick = () => switchTab(true);
$("checkTab").onclick = () => switchTab(false);
$("addArt").onclick = () => $("artFile").click();
$("artFile").onchange = (e) => {
  add(e.target.files[0]);
  e.target.value = "";
};
$("removeArt").onclick = () => {
  revision++;
  request++;
  pendingArt = art = state = null;
  past.length = future.length = 0;
  message.textContent = "";
  $("artName").textContent = "";
  $("swatches").replaceChildren();
  dragMode(false);
  view?.present(null);
  workspace();
};
$("moveArt").onclick = () => dragMode(true);
$("orbit").onclick = () => dragMode(false);
$("spin").addEventListener("change", () => dragMode(false));
$("undo").onclick = () => undo(past, future);
$("redo").onclick = () => undo(future, past);
document.addEventListener("keydown", (e) => {
  if (!creating || !art || $("guide").open || (!e.metaKey && !e.ctrlKey) || e.key.toLowerCase() !== "z") return;
  e.preventDefault();
  if (e.shiftKey) undo(future, past);
  else undo(past, future);
});
for (const id of inputs) {
  const input = $(id);
  input.oninput = () => change({ [id]: input.type === "range" ? Number(input.value) : input.value }, id);
  input.onchange = () => {
    activeGroup = null;
  };
}

function move(x, y) {
  const rect = canvas.getBoundingClientRect();
  const hit = view.pick((x - rect.left) / rect.width, (y - rect.top) / rect.height);
  if (hit) change({ anchor: anchorFor(hit) }, "drag");
}
function scaleBy(value, group) {
  const scale = Math.round(Math.min(200, Math.max(5, value)));
  if (scale !== state.scale) change({ scale }, group);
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
  } else if (touches.size === 2) pinch = { distance: Math.max(1, distance()), scale: state.scale };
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
    scaleBy(state.scale * Math.exp(-delta * 0.002), "wheel");
  },
  { passive: false },
);

download.onclick = async () => {
  if (!view || !art || downloading) return;
  if (scheduled) paint();
  if (download.disabled) return;
  const version = revision;
  download.disabled = downloading = true;
  message.textContent = "Preparing wrap PNG…";
  try {
    const { blob, name, reduced } = await encodeWrap(flat, slug);
    if (revision !== version) return;
    const link = document.createElement("a");
    link.download = name;
    link.href = URL.createObjectURL(blob);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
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
    else if (creating && art && view) paint();
  }
};
workspace();
