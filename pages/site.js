import { editor } from "./editor.js";
import { mountViewer } from "./viewer.js";
export { editor };

const $ = (id) => document.getElementById(id);
const model = $("model"),
  trim = $("trim"),
  status = $("status");
const angle = $("viewpreset");
const defaults = {
  model3: "model3-2024-base",
  modely: "modely-2025-premium",
  models: "models-2021",
  modelx: "modelx-2021",
  cybertruck: "cybertruck",
};
const trims = {
  model3: ["2017–2023", "Original"],
  "model3-2024-base": ["2024+", "Standard & Premium"],
  "model3-2024-performance": ["2024+", "Performance"],
  modely: ["2020–2024", "Original"],
  "modely-2025-base": ["2025+", "Standard"],
  "modely-2025-premium": ["2025+", "Premium"],
  "modely-2025-performance": ["2025+", "Performance"],
  "modely-l": ["", "Model Y L"],
  "models-2021": ["2021+", "Original"],
  "models-2025-plaid": ["2025+", "Plaid"],
  "modelx-2021": ["2021+", "Model X"],
  cybertruck: ["", "Cybertruck"],
};
let catalog,
  viewer,
  currentFile,
  selection = 0;
const cameraButtons = [...angle.options].map((item) => {
  const b = document.createElement("button");
  b.textContent = item.textContent;
  b.dataset.view = item.value;
  b.setAttribute("aria-label", item.value === "iso" ? "Three-quarter view" : item.textContent + " view");
  b.disabled = true;
  b.onclick = () => look(item.value);
  $("angles").append(b);
  return b;
});
function look(value) {
  angle.value = value;
  angle.dispatchEvent(new Event("change", { bubbles: true }));
}
function highlight() {
  cameraButtons.forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.view === angle.value && !$("spin").checked)),
  );
}
angle.addEventListener("change", () => queueMicrotask(highlight));
$("spin").addEventListener("change", highlight);
$("gl").addEventListener("pointerdown", () =>
  cameraButtons.forEach((b) => b.setAttribute("aria-pressed", "false")),
);
$("resetCamera").onclick = () => look("iso");
function lighting(show) {
  $("lighting").hidden = !show;
  $("appearance").setAttribute("aria-expanded", String(show));
}
$("appearance").onclick = () => lighting($("lighting").hidden);
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest("#lighting,#appearance")) lighting(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") lighting(false);
});
$("help").onclick = () => $("guide").showModal();
$("close").onclick = () => $("guide").close();
$("guide").onclick = (e) => {
  if (e.target === $("guide")) $("guide").close();
};
$("clear").onclick = () => viewer?.reset();
$("retry").onclick = () => (catalog ? selectVehicle(trim.value, currentFile, true) : location.reload());

function showFile(file, fit) {
  if (file) startupPending = false;
  currentFile = file;
  editor.preview(file);
  $("result").hidden = !file;
  $("filename").textContent = file?.name || "Sample wrap";
  $("swap").querySelector("span").textContent = file ? "Replace wrap PNG" : "Open wrap PNG";
  if (!file) return;
  const coverage = (100 * fit.inside) / fit.area;
  $("fit").textContent =
    (fit.inside === fit.area ? "Full mask" : (coverage > 99.9 ? ">99.9" : coverage.toFixed(1)) + "% of mask") +
    (fit.outside ? " · " + fit.outside.toLocaleString() + " px outside" : " · No spill");
  if (file.size > 1024 * 1024) $("fit").textContent += " · Over 1 MB";
}

function controls(enabled) {
  for (const id of ["snapshot", "appearance", "resetCamera", "spin", "grid", "truecolor"])
    $(id).disabled = !enabled;
  cameraButtons.forEach((b) => (b.disabled = !enabled));
}

async function selectVehicle(slug, restoreFile, retryMesh = false) {
  const id = ++selection;
  // Keep a gallery link pending through an outage, unless the user picks another trim or file.
  if (id > 1 && (!retryMesh || restoreFile)) startupPending = false;
  if (!Object.hasOwn(catalog, slug)) slug = defaults.modely;
  const meta = catalog[slug];
  const [year, edition] = trims[slug];
  model.value = slug.split("-")[0];
  trim.replaceChildren();
  for (const [key, labels] of Object.entries(trims)) {
    if (key.split("-")[0] === model.value) trim.add(new Option(labels.filter(Boolean).join(" · "), key));
  }
  trim.value = slug;
  model.disabled = trim.disabled = false;
  $("downloads").href = $("galleryDownloads").href = "./gallery/?vehicle=" + slug;
  $("vehicle").textContent = slug === "modely-l" ? "Model Y L" : model.selectedOptions[0].text;
  $("variant").textContent = slug === "modely-l" ? "Long wheelbase" : [edition, year].filter(Boolean).join(" · ");
  if (slug === "cybertruck" || slug === "modelx-2021") $("variant").textContent = year || "Pickup";
  $("trimNote").hidden = slug !== "modely-l";
  $("trimNote").textContent = "The center hatch on Model Y L is rotated 180° on the flat template.";
  document.title = meta.vehicle + " — Wrap Studio";
  $("template").href =
    "https://github.com/teslamotors/custom-wraps/blob/86c7d31454caf0f20af6f6af105f577643f13bce/" +
    slug +
    "/template.png";
  if (new URL(location.href).searchParams.get("vehicle") !== slug) {
    history.replaceState(null, "", location.pathname + (slug === defaults.modely ? "" : "?vehicle=" + slug));
  }
  editor.detach();
  viewer?.destroy();
  viewer = null;
  controls(false);
  $("retry").hidden = true;
  $("view").dataset.state = "loading";
  $("swap").disabled = true;
  $("grid").checked = $("truecolor").checked = $("spin").checked = false;
  $("finish").value = "glossy";
  $("light").value = "1";
  angle.value = "iso";
  highlight();
  lighting(false);
  showFile(null, null);
  $("uv").removeAttribute("src");
  $("coords").textContent = "";
  status.textContent = "Loading 3D preview…";
  const prepared = window.wrapBoot?.select(slug, retryMesh);
  const sample = prepared?.sample || new Image();
  if (!prepared) sample.src = meta.sample;
  try {
    let sampleBitmap;
    try {
      await sample.decode();
      // Keep the source alpha straight until canvas composition. Chromium's
      // default WebP decode rounds semitransparent edge pixels differently.
      if (prepared && meta.preview && id === selection)
        sampleBitmap = await createImageBitmap(sample, { premultiplyAlpha: "none" });
    } catch (error) {
      if (id !== selection) return;
      if (!meta.preview || !prepared) throw error;
      sample.src = meta.sample;
      await sample.decode();
    }
    if (id !== selection) {
      sampleBitmap?.close();
      return;
    }
    viewer = mountViewer(meta, sample, sample, {
      sampleBitmap,
      retryMesh,
      prepared,
      useAlpha: true,
      transparentStage: true,
      onWrap: showFile,
      onReady: (api) => {
        controls(true);
        editor.attach(api, slug, viewer.swap);
        $("view").dataset.state = "ready";
        requestAnimationFrame(() => setTimeout(prepareGallery, 0));
        if (!startupPending) return;
        startupPending = false;
        const group = startup.get("gallery")?.toLowerCase();
        const filter = [...document.querySelectorAll("[data-collection]")].find(
          (button) => button.dataset.collection.toLowerCase() === group,
        );
        if (startup.has("design") || group === "spacex" || filter) {
          if (retryMesh) $("createTab").click();
          if (startup.has("design")) openDesign(startup.get("design"), startup.get("edition"));
          else {
            if (filter) filter.click();
            $("gallery").click();
            if (!filter) $("gallerySpaceX").click();
          }
        }
      },
      onFallback: () => {
        editor.detach();
        $("checkTab").click();
        controls(false);
        $("view").dataset.state = "flat";
        $("retry").hidden = false;
      },
      errorMessage: "3D is unavailable. Check your network and WebGL support.",
    });
    if (restoreFile) await viewer.swap(restoreFile);
  } catch {
    prepared?.cancel();
    if (id === selection) {
      status.textContent = "Couldn’t load this vehicle’s sample. Check your connection.";
      $("retry").hidden = false;
    }
  }
}

const startup = new URLSearchParams(location.search);
let openDesign,
  prepareGallery,
  startupPending = true;
model.onchange = () => selectVehicle(defaults[model.value]);
trim.onchange = () => selectVehicle(trim.value);
for (const kind of ["dragover", "drop"]) document.addEventListener(kind, (e) => e.preventDefault());
try {
  catalog = window.wrapBoot?.catalog;
  if (!catalog) {
    // A previously cached HTML shell can outlive the matching JS during deployment.
    const response = await fetch("./catalog.json");
    if (!response.ok) throw new Error("Catalog unavailable");
    catalog = await response.json();
  }
  ({ openDesign, prepareGallery } = editor.setup(catalog, selectVehicle));
  await selectVehicle(startup.get("vehicle"));
} catch {
  status.textContent = "Couldn’t load the vehicle list.";
  $("retry").hidden = false;
}
