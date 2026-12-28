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

const featured = {
  original: "spacex-mechazilla",
  mlb: "mlb-yankees",
  nba: "nba-lakers",
  nfl: "nfl-49ers",
  nhl: "nhl-bruins",
  tech: "tech-nvidia",
};

function mark(img, item) {
  img.src = "../marks/" + item.file + "?v=" + item.revision;
  img.style.backgroundColor = item.plate;
  img.alt = "";
}

function previews(description, source) {
  views.replaceChildren(
    ...angles.map(([key, label], i) => {
      const button = document.createElement("button");
      button.dataset.view = key;
      const image = new Image();
      image.alt = description + ", " + label.toLowerCase() + " view";
      const caption = document.createElement("span");
      caption.textContent = label;
      image.onerror = () => {
        button.classList.add("failed");
        caption.textContent = label + " · Retry";
      };
      button.onclick = () => {
        if (button.classList.contains("failed")) {
          button.classList.remove("failed");
          caption.textContent = label;
          image.src = source(key);
        } else showView(i);
      };
      image.src = source(key);
      button.append(image, caption);
      return button;
    }),
  );
}

function fold(text) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function clubs(items, pick) {
  const field = $("search");
  field.value = "";
  field.placeholder = items[0].group === "Tech" ? "Search tech designs" : "Search team, city or abbreviation";
  $("collectionHeading").textContent = items[0].group + " designs · " + items.length;
  $("empty").hidden = true;
  $("clubs").replaceChildren(
    ...items.map((item) => {
      const button = document.createElement("button");
      button.dataset.id = item.id;
      button.dataset.search = fold([item.name, item.title, item.monogram, item.city, item.id].join(" "));
      const logo = new Image();
      logo.loading = "lazy";
      mark(logo, item);
      button.append(logo, item.name);
      button.onclick = () => {
        pick(item.id);
        design.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      };
      return button;
    }),
  );
  field.oninput = () => {
    const terms = fold(field.value.trim()).split(/\s+/);
    let matches = 0;
    for (const button of $("clubs").children) {
      button.hidden = !terms.every((word) => button.dataset.search.includes(word));
      if (!button.hidden) matches++;
    }
    $("empty").hidden = matches > 0;
  };
}

function packLink(anchor, manifest, item, label) {
  anchor.href = manifest.release + item.zip;
  anchor.textContent = label + " · ZIP · " + mb(item.bytes);
  anchor.title = "Download " + label;
}

function packFolder(group) {
  return group === "nhl" ? "nhl" : "teams";
}

function init({ vehicles, designs, bytes }, cards, packs) {
  // One unavailable release must not disable the other league tabs.
  const teams = cards.filter((card) => packs[packFolder(card.group.toLowerCase())]);
  const available = new Set(["original", ...teams.map((card) => card.group.toLowerCase())]);
  for (const button of $("categories").children) button.hidden = !available.has(button.dataset.group);
  const params = new URLSearchParams(location.search);
  const byDesign = new Map([...designs, ...teams].map((d) => [d.id, d]));
  const requested = byDesign.get(params.get("design"));
  let edition = params.get("edition") === "race" ? "race" : "signature";
  let group,
    revision = 0;
  const last = new Map(Object.entries(featured));
  options(
    model,
    Object.entries(vehicles).map(([id, meta]) => [id, meta.vehicle, names[id.split("-")[0]]]),
    params.get("vehicle"),
    "cybertruck",
  );
  function selectGroup(next, preferred) {
    group = next;
    const original = group === "original";
    const items = original ? designs : teams.filter((item) => item.group.toLowerCase() === group);
    for (const button of $("categories").children)
      button.setAttribute("aria-pressed", String(button.dataset.group === group));
    design.replaceChildren();
    options(
      design,
      items.map((d) => [
        d.id,
        d.name || d.title,
        d.group || (d.id.startsWith("spacex-") ? "SpaceX" : "Studio"),
      ]),
      preferred,
      last.get(group),
    );
    $("designLabel").textContent = original || group === "tech" ? "Design" : "Team";
    if (!original)
      clubs(items, (id) => {
        design.value = id;
        render();
      });
    render();
  }

  function render() {
    const current = ++revision;
    const slug = model.value,
      meta = vehicles[slug],
      item = byDesign.get(design.value);
    const team = Boolean(item.group);
    const racing = edition === "race";
    const title = item.name || item.title;
    const query = new URLSearchParams({ vehicle: slug, design: item.id });
    if (team && racing) query.set("edition", "race");
    if (location.search !== "?" + query) history.replaceState(null, "", "?" + query);
    last.set(group, item.id);
    const label = team ? title + (racing ? " · Racing" : " · Signature") : title;
    const description = label + " · " + meta.vehicle;
    document.title = description + " · Wrap Studio";
    $("caption").textContent = description;
    $("name").textContent = title;
    $("description").textContent = meta.vehicle + " · " + meta.width + " × " + meta.height + " PNG";
    $("studio").href = "../?" + query;
    $("fallback").hidden = true;
    $("message").textContent = "";
    for (const id of ["stats", "png"]) $(id).hidden = team;
    for (const id of ["badge", "browse", "editions", "saveWrap", "otherEdition"]) $(id).hidden = !team;
    const save = $("saveWrap");
    save.disabled = false;
    save.querySelector("span").textContent = "Download PNG";
    if (team) {
      mark($("badge"), item);
      for (const button of document.querySelectorAll("[data-edition]"))
        button.setAttribute("aria-pressed", String(button.dataset.edition === edition));
      for (const button of $("clubs").children)
        button.setAttribute("aria-pressed", String(button.dataset.id === item.id));
      const key = item.id + "-" + edition;
      const folder = packFolder(group);
      const manifest = packs[folder];
      const perEdition = teams.filter((t) => packFolder(t.group.toLowerCase()) === folder).length;
      const count = (perEdition * model.options.length).toLocaleString("en-US");
      const collection = folder === "nhl" ? "NHL" : "MLB, NBA, NFL & tech";
      const trimLabel = 2 * perEdition + " " + collection + " for this trim";
      packLink($("pack"), manifest, manifest.vehicles[slug], trimLabel);
      packLink($("allWraps"), manifest, manifest.editions.signature, count + " Signature");
      packLink($("otherEdition"), manifest, manifest.editions.race, count + " Racing");
      previews(description, (view) => "./" + folder + "/" + slug + "/" + key + "-" + view + ".webp");
      // Only an explicit request loads geometry. Discard late results after any selection change.
      save.onclick = async () => {
        save.disabled = true;
        save.querySelector("span").textContent = "Preparing…";
        try {
          const { wrapPNG } = await import("./render.js");
          if (revision !== current) return;
          const blob = await wrapPNG(slug, item.id, racing);
          if (revision !== current) return;
          if (!blob.size || blob.size > 980000 || blob.type !== "image/png") throw new Error("Invalid PNG");
          const link = document.createElement("a");
          link.download = [fileTags[slug], racing ? "R" : "S", item.group, item.monogram].join("-") + ".png";
          link.href = URL.createObjectURL(blob);
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(link.href), 60000);
          notify(link.download + " · " + meta.vehicle);
        } catch {
          if (revision === current) notify("Couldn’t prepare the PNG. Retry or use the ZIP for this trim.");
        } finally {
          if (revision === current) {
            save.disabled = false;
            save.querySelector("span").textContent = "Download PNG";
          }
        }
      };
    } else {
      $("stats").textContent = (item.bytes[slug] / 1000).toFixed(1) + " kB · PNG";
      $("png").href = "./" + slug + "/" + item.stem + ".png";
      $("png").download = fileTags[slug] + "-" + item.stem + ".png";
      $("png").title = "Download " + description;
      $("pack").href = "./" + slug + "/Wraps-" + slug + ".zip";
      $("pack").textContent = "All 15 for this trim · ZIP · " + mb(meta.bytes);
      $("pack").title = "Download all 15 wraps for " + meta.vehicle;
      $("allWraps").href = "./Tesla-Gallery.zip";
      $("allWraps").textContent = "All 180 Studio & SpaceX · ZIP · " + mb(bytes);
      $("allWraps").removeAttribute("title");
      previews(description, (view) => "./" + slug + "/" + item.id + "-" + view + ".jpg");
    }
  }

  function step(delta) {
    const n = design.options.length;
    design.selectedIndex = (design.selectedIndex + delta + n) % n;
    render();
  }
  $("prevDesign").onclick = () => step(-1);
  $("nextDesign").onclick = () => step(1);
  model.onchange = design.onchange = render;
  for (const button of $("categories").children) button.onclick = () => selectGroup(button.dataset.group);
  for (const button of document.querySelectorAll("[data-edition]"))
    button.onclick = () => {
      edition = button.dataset.edition;
      render();
    };
  const tab = params.get("gallery")?.toLowerCase();
  const initial = requested ? requested.group?.toLowerCase() : tab;
  selectGroup(available.has(initial) ? initial : "original", requested?.id);
  $("fallback").hidden = !(
    (params.has("vehicle") && params.get("vehicle") !== model.value) ||
    (params.has("design") && !requested) ||
    (tab && !available.has(tab)) ||
    (params.has("edition") && !["race", "signature"].includes(params.get("edition")))
  );
  $("loading").hidden = true;
  $("categories").hidden = available.size === 1;
  $("teamError").hidden = available.size === Object.keys(featured).length;
  for (const el of document.querySelectorAll("nav, section, .packs")) el.hidden = false;
}

async function data(path, signal) {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error("Gallery unavailable");
  return response.json();
}

// Bound optional requests, including response bodies, so one stalled
// collection cannot keep the original gallery and other leagues offline.
async function optional(path, fallback) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    return await data(path, controller.signal);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timeout);
  }
}

async function start() {
  try {
    $("teamError").querySelector("a").href = location.href;
    const [original, cards, teams, nhl] = await Promise.all([
      data("./manifest.json"),
      optional("../collections-v2.json?v=3", []),
      optional("./teams/packs.json", null),
      optional("./nhl/packs.json", null),
    ]);
    init(original, cards, { teams, nhl });
  } catch {
    const retry = document.createElement("a");
    retry.href = location.href;
    retry.textContent = "Reload gallery";
    $("loading").replaceChildren("Couldn’t open the gallery. ", retry);
  }
}
start();
