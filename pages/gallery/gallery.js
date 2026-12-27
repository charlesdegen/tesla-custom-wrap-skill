const $ = (id) => document.getElementById(id);
const model = $("model"),
  design = $("design"),
  views = $("views"),
  zoom = $("zoom");
const angles = [
  ["iso", "Three-quarter"],
  ["side", "Left"],
  ["right", "Right"],
  ["front", "Front"],
  ["rear", "Rear"],
  ["top", "Top"],
];
const names = {
  cybertruck: "Cybertruck",
  model3: "Model 3",
  modely: "Model Y",
  models: "Model S",
  modelx: "Model X",
};
// Include the trim when the user saves loose PNGs from more than one vehicle.
// Keep filenames within 30 characters including the extension.
const fileTags = {
  cybertruck: "Cybertruck",
  model3: "M3-17",
  "model3-2024-base": "M3-24StdPrem",
  "model3-2024-performance": "M3-24Perf",
  modely: "MY-20",
  "modely-2025-base": "MY-25Std",
  "modely-2025-premium": "MY-25Prem",
  "modely-2025-performance": "MY-25Perf",
  "modely-l": "MY-L",
  "models-2021": "MS-21",
  "models-2025-plaid": "MS-25Plaid",
  "modelx-2021": "MX-21",
};
const mb = (bytes) => (bytes / 1e6).toFixed(1) + " MB";
let angle = 0,
  timer;

function notify(text) {
  clearTimeout(timer);
  $("message").textContent = text;
  timer = setTimeout(() => {
    $("message").textContent = "";
  }, 4000);
}

function showView(index) {
  const next = (index + angles.length) % angles.length;
  const shot = views.children[next].querySelector("img");
  if (!shot.naturalWidth) {
    if (!zoom.open) notify("This preview hasn’t loaded. Check your connection and try again.");
    return;
  }
  angle = next;
  const image = zoom.querySelector("img");
  image.src = shot.src;
  image.alt = shot.alt;
  $("angle").textContent = angles[angle][1] + " · " + (angle + 1) + " / " + angles.length;
  if (!zoom.open) zoom.showModal();
}
$("prevView").onclick = () => showView(angle - 1);
$("nextView").onclick = () => showView(angle + 1);
$("closeView").onclick = () => zoom.close();
zoom.onkeydown = (e) => {
  if (e.key === "ArrowLeft") showView(angle - 1);
  if (e.key === "ArrowRight") showView(angle + 1);
};
zoom.addEventListener("click", (e) => {
  if (e.target === zoom) zoom.close();
});
let startX;
zoom.ontouchstart = (e) => {
  startX = e.touches.length === 1 ? e.touches[0].clientX : null;
};
zoom.ontouchend = (e) => {
  if (startX === null || e.touches.length) return;
  const dx = e.changedTouches[0].clientX - startX;
  if (Math.abs(dx) > 50) showView(angle - Math.sign(dx));
};

$("share").onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    notify("Link copied");
  } catch {
    window.prompt("Copy this link", location.href);
  }
};

function options(select, rows, preferred, fallback) {
  const groups = new Map();
  for (const [id, label, group] of rows) {
    if (!groups.has(group)) {
      const opt = document.createElement("optgroup");
      opt.label = group;
      select.append(opt);
      groups.set(group, opt);
    }
    groups.get(group).append(new Option(label, id));
  }
  select.value = rows.some(([id]) => id === preferred) ? preferred : fallback;
}

function init({ vehicles, designs, bytes }) {
  const params = new URLSearchParams(location.search);
  const byDesign = new Map(designs.map((d) => [d.id, d]));
  options(
    model,
    Object.entries(vehicles).map(([id, meta]) => [id, meta.vehicle, names[id.split("-")[0]]]),
    params.get("vehicle"),
    "cybertruck",
  );
  options(
    design,
    designs.map(({ id, title }) => [id, title, id.startsWith("spacex-") ? "SpaceX" : "Studio"]),
    params.get("design"),
    "spacex-mechazilla",
  );
  const invalid =
    (params.has("vehicle") && params.get("vehicle") !== model.value) ||
    (params.has("design") && params.get("design") !== design.value);
  $("allWraps").textContent = "All 180 wraps · ZIP · " + mb(bytes);

  function render() {
    const slug = model.value,
      meta = vehicles[slug],
      item = byDesign.get(design.value);
    const query = "?" + new URLSearchParams({ vehicle: slug, design: item.id });
    if (location.search !== query) history.replaceState(null, "", query);
    $("fallback").hidden = true;
    const description = item.title + " · " + meta.vehicle;
    document.title = description + " · Wrap Studio";
    $("caption").textContent = description;
    $("stats").textContent =
      meta.width + " × " + meta.height + " · " + (item.bytes[slug] / 1000).toFixed(1) + " kB · PNG";
    $("png").href = "./" + slug + "/" + item.stem + ".png";
    $("png").download = fileTags[slug] + "-" + item.stem + ".png";
    $("png").title = "Download " + description;
    $("pack").href = "./" + slug + "/Wraps-" + slug + ".zip";
    $("pack").textContent = "All 15 for this trim · ZIP · " + mb(meta.bytes);
    $("pack").title = "Download all 15 wraps for " + meta.vehicle;
    $("studio").href = "../" + query;
    for (const link of document.querySelectorAll("[data-team]"))
      link.href = "../?" + new URLSearchParams({ vehicle: slug, gallery: link.dataset.team });
    views.replaceChildren(
      ...angles.map(([key, label], i) => {
        const button = document.createElement("button");
        button.dataset.view = key;
        button.onclick = () => showView(i);
        const image = new Image();
        image.alt = description + ", " + label.toLowerCase() + " view";
        const caption = document.createElement("span");
        caption.textContent = label;
        image.onerror = () => {
          caption.textContent = label + " · Retry";
          button.onclick = () => {
            image.src = image.src;
            caption.textContent = label;
            button.onclick = () => showView(i);
          };
        };
        image.src = "./" + slug + "/" + item.id + "-" + key + ".jpg";
        button.append(image, caption);
        return button;
      }),
    );
  }
  function step(delta) {
    const n = design.options.length;
    design.selectedIndex = (design.selectedIndex + delta + n) % n;
    render();
  }
  $("prevDesign").onclick = () => step(-1);
  $("nextDesign").onclick = () => step(1);
  model.onchange = design.onchange = render;
  render();
  $("fallback").hidden = !invalid;
  $("loading").hidden = true;
  for (const el of document.querySelectorAll("nav, section, .packs")) el.hidden = false;
}

async function start() {
  try {
    const res = await fetch("./manifest.json");
    if (!res.ok) throw new Error("Gallery unavailable");
    init(await res.json());
  } catch {
    const retry = document.createElement("a");
    retry.href = location.href;
    retry.textContent = "Reload gallery";
    $("loading").replaceChildren("Couldn’t open the gallery. ", retry);
  }
}
start();
