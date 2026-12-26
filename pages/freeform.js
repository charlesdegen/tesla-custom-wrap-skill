import { isBackdrop } from "./flight-scenes.js";
import { saveSheet } from "./review.js";
import { canvasAsset } from "./artwork.js";
import { downloadFile, withinBudget } from "./projects.js";
import { clearWeights, hasWeights, modelTerms } from "./diffusion.js";

const $ = (id) => document.getElementById(id);
const ideas = [
  "Electric blue jellyfish floating in a dark ocean, luminous tendrils, vivid neon illustration",
  "Golden koi swimming through indigo waves, Japanese woodblock print, vermilion accents",
  "Snowy mountain peaks under a rose sunset, layered vintage travel poster, panoramic landscape",
  "A leaping tiger surrounded by emerald tropical leaves, bold screen print, warm orange",
  "A red planet rising above violet sand dunes, sweeping retro sci-fi illustration",
];
// A second, optional pass varies the art direction around a fixed noise
// field. Keep the exact instruction available for subsequent live edits.
const styles = [
  ["Woodcut", "Detailed Japanese woodblock print of "],
  ["Pop art", "Graphic pop art, comic ink and halftone dots, "],
  ["Chrome", "Polished liquid chrome sculpture of "],
  ["Watercolor", "Loose watercolor and ink painting of "],
  ["Low poly", "Faceted low poly geometric illustration of "],
  ["Papercut", "Layered cut paper collage of "],
  ["Noir", "Black and white cinematic photograph of "],
  ["Mosaic", "Intricate stained glass mosaic of "],
  ["Oil paint", "Bold impasto oil painting of "],
  ["Synthwave", "Retro 1980s synthwave poster of "],
];
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];
export function setupFreeform(host) {
  const input = $("imagePrompt"),
    live = $("liveAI"),
    panel = $("studioAI"),
    status = $("aiStatus"),
    dialog = $("modelDialog"),
    agree = $("agreeModel"),
    generate = $("freeGenerate"),
    start = $("startModel"),
    bar = $("modelProgress"),
    source = $("sourceImage");
  let index = 0,
    noise = seed(),
    cpu = false;
  let worker,
    current,
    pending,
    timer,
    idle,
    timeout,
    version = 0,
    enabled = false,
    accepted = false,
    cached = false;
  // Track the actual layer by an ephemeral identity. A duplicate, imported
  // project or new project must never become a silent replacement target.
  const sources = new WeakMap();
  let art, sourceId, shown, batch;
  const exploreDialog = $("exploreDialog"),
    looks = $("looks"),
    applyLook = $("applyLook"),
    saveLooks = $("saveLooks");
  const activeIndex = () => (art ? host.doc.layers.findIndex((l) => l.generation === art) : -1);
  const release = () => {
    clearTimeout(idle);
    clearTimeout(timeout);
    worker?.terminate();
    worker = null;
  };
  function controls() {
    $("stopAI").hidden = !current && !pending && !timer;
    generate.disabled = !!current || !!pending;
    generate.textContent = current ? "Generating…" : activeIndex() < 0 ? "Generate wrap" : "Update wrap";
    $("reroll").hidden = sourceId === undefined || !!current || !!pending;
    $("aiSettings").disabled = !!current || !!pending;
    $("explore").hidden = sourceId === undefined || !!current || !!pending;
    $("explore").disabled = !worker && !cached;
    if (!current) bar.hidden = true;
  }
  function stop(message = "Generation stopped.") {
    if (current || pending || timer) status.textContent = message;
    clearTimeout(timer);
    timer = null;
    version++;
    if (current) release();
    current = pending = null;
    enabled = false;
    controls();
  }
  // Keep live editing armed across trim switches when the last image has
  // already settled. An in-flight request belongs to the old view.
  function suspend() {
    if (current || pending || timer) stop();
  }
  function fail(text) {
    stop(text);
    if (batch) $("exploreStatus").textContent = text;
    status.textContent = text;
    release();
  }
  function sync() {
    const target = host.doc.layers[activeIndex()];
    const pixels = target?.original?.pixels ?? target?.pixels;
    if (shown !== pixels) {
      shown = pixels;
      const record = sources.get(pixels);
      $("saveAI").hidden = !record;
      sourceId = record?.seed;
      if (record) {
        source.getContext("2d").putImageData(pixels, 0, 0);
        if (!current) {
          input.value = record.prompt;
          noise = sourceId;
          status.textContent = "Restored artwork.";
        }
      } else {
        source.getContext("2d").clearRect(0, 0, 512, 512);
        if (!current) {
          enabled = false;
          status.textContent = "Generate to add artwork.";
        }
      }
    }
    controls();
  }
  function reset() {
    stop();
    art = null;
    input.value = "";
    noise = seed();
    sync();
    status.textContent = worker || cached ? "Image model ready." : "First use downloads about 911 MB.";
  }
  function makeAsset(data) {
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    c.getContext("2d").putImageData(new ImageData(data.pixels, 512, 512), 0, 0);
    const asset = { ...canvasAsset(c, "AI artwork"), kind: "image", original: undefined };
    sources.set(asset.pixels, { seed: current.seed, prompt: current.prompt });
    return asset;
  }
  function apply(data) {
    const i = activeIndex(),
      doc = host.doc;
    const target = doc.layers[i];
    if (target && (target.locked || !target.visible))
      throw new Error("Show and unlock the AI layer to update it.");
    const asset = makeAsset(data);
    if (i < 0) {
      const layers = doc.layers.slice();
      // Keep lettering and uploaded foreground graphics above the new art.
      const position = layers.findLastIndex(isBackdrop) + 1;
      art = Symbol();
      layers.splice(position, 0, {
        ...host.defaults,
        ...asset,
        layout: "mural",
        muralFit: "subject",
        muralEdges: "soft",
        muralPanel: "all",
        scale: 100,
        generation: art,
      });
      withinBudget(layers);
      host.side();
      host.commit({ ...doc, layers, selected: position });
    } else host.replace({ ...target, ...asset }, i);
    cached = data.cached;
    enabled = true;
    status.textContent = [
      data.gpu ? "WebGPU" : "CPU",
      data.ms >= 1000 ? (data.ms / 1000).toFixed(1) + " s" : Math.round(data.ms) + " ms",
      data.truncated ? "Prompt shortened to 75 tokens." : live.checked ? "Edit to redraw." : "Ready.",
      !cached ? "Model not saved." : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }

  // Render ten seeds serially in the existing worker, then let the user
  // commit just one. The original document and camera stay intact.
  function nextLook() {
    const n = batch.views.length;
    current = {
      prompt: (batch.styled ? styles[n][1] : "") + batch.prompt,
      seed: batch.styled ? batch.baseSeed : seed(),
      doc: batch.doc,
      version: ++version,
      explore: true,
    };
    $("exploreStatus").textContent =
      "Drawing " + (batch.views.length + 1) + " of 10… Select any finished look.";
    controls();
    run();
  }
  function previewLook(data) {
    if (!batch || !exploreDialog.open || batch.doc !== host.doc) {
      stop();
      return;
    }
    const { doc, index, views } = batch;
    const candidate = { ...doc, layers: doc.layers.slice() };
    const layer = { ...candidate.layers[index], ...makeAsset(data) };
    candidate.layers[index] = layer;
    const angle =
      layer.layout === "mural"
        ? { nose: "iso", rear: "rear" }[layer.muralPanel] || "side"
        : layer.anchor.axis === 1
          ? layer.anchor.sign === 1
            ? "right"
            : "side"
          : layer.anchor.axis === 3
            ? layer.anchor.sign === 1
              ? "rear"
              : "front"
            : "top";
    const full = host.previewLook(candidate, angle);
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 400;
    const crop = angle === "side" || angle === "right";
    const h = crop ? full.width / 2 : full.height;
    const width = (400 * full.width) / h;
    canvas
      .getContext("2d")
      .drawImage(full, 0, (full.height - h) / 2, full.width, h, (800 - width) / 2, 0, width, 400);
    const b = document.createElement("button"),
      label = document.createElement("span");
    const name = batch.styled ? styles[views.length][0] : "Look " + String(views.length + 1).padStart(2, "0");
    label.textContent = name;
    b.append(canvas, label);
    b.setAttribute("aria-pressed", "false");
    b.onclick = () => {
      if (!batch) return;
      for (const other of looks.children) other.setAttribute("aria-pressed", String(other === b));
      batch.choice = layer;
      batch.selected = b;
      $("chosenLook").hidden = false;
      const large = $("chosenCar").getContext("2d");
      large.clearRect(0, 0, 800, 400);
      large.drawImage(canvas, 0, 0);
      $("chosenArt").getContext("2d").putImageData(layer.pixels, 0, 0);
      applyLook.disabled = false;
      applyLook.textContent = "Use " + name.toLowerCase();
    };
    views.push({ canvas, name });
    looks.append(b);
    if (views.length === 1) b.click();
    if (views.length < 10) nextLook();
    else {
      current = null;
      idle = setTimeout(release, 300000);
      saveLooks.disabled = false;
      $("otherLooks").disabled = false;
      $("exploreStatus").textContent = batch.styled
        ? "Ten art styles · same seed"
        : "Ten compositions · same prompt";
      controls();
    }
  }
  $("explore").onclick = () => {
    const index = activeIndex(),
      target = host.doc.layers[index];
    if (!target || !host.canGenerate) return;
    if (!input.value.trim()) {
      input.focus();
      return;
    }
    if (target.locked || !target.visible || !target.opacity) {
      status.textContent = "Show and unlock your AI layer first.";
      return;
    }
    clearTimeout(timer);
    timer = null;
    batch = {
      doc: host.doc,
      index,
      prompt: input.value.trim(),
      baseSeed: sourceId,
      views: [],
      styled: false,
    };
    $("otherLooks").textContent = "Try 10 styles";
    $("otherLooks").disabled = true;
    $("explorePrompt").textContent = batch.prompt;
    applyLook.textContent = "Use selected look";
    applyLook.disabled = saveLooks.disabled = true;
    looks.replaceChildren();
    exploreDialog.showModal();
    nextLook();
  };
  // Keep the finished canvases for instant A/B switching without inference.
  $("otherLooks").onclick = () => {
    if (!batch || current || batch.views.length !== 10) return;
    const { views, selected, alternate, styled } = batch;
    batch.alternate = { views, selected, nodes: [...looks.children] };
    batch.styled = !styled;
    $("otherLooks").textContent = styled ? "Show 10 styles" : "Back to compositions";
    looks.scrollTop = 0;
    if (alternate) {
      batch.views = alternate.views;
      looks.replaceChildren(...alternate.nodes);
      alternate.selected.click();
      $("exploreStatus").textContent = batch.styled
        ? "Ten art styles · same seed"
        : "Ten compositions · same prompt";
    } else {
      batch.views = [];
      batch.choice = null;
      looks.replaceChildren();
      applyLook.textContent = "Use selected look";
      applyLook.disabled = saveLooks.disabled = $("otherLooks").disabled = true;
      nextLook();
    }
  };
  function finishLooks() {
    if (current?.explore) stop();
    batch = null;
    $("chosenLook").hidden = true;
    for (const id of ["chosenCar", "chosenArt"]) $(id).getContext("2d").clearRect(0, 0, 800, 512);
    looks.replaceChildren();
    enabled = Boolean(shown);
    controls();
  }
  exploreDialog.onclose = () => {
    if (!exploreDialog.open) finishLooks();
  };
  saveLooks.onclick = () => {
    if (batch?.views.length === 10) saveSheet(batch.views, host.slug, batch.styled ? "styles" : "looks");
  };
  applyLook.onclick = () => {
    if (!batch?.choice || batch.doc !== host.doc) return;
    const { index, choice } = batch;
    exploreDialog.close();
    finishLooks();
    try {
      host.replace(choice, index);
      status.textContent = "Look applied. Undo restores the previous artwork.";
    } catch (error) {
      status.textContent = error.message;
    }
  };

  function receive({ data }) {
    if (!current) return;
    if (data.type === "progress") {
      if (current.explore) return;
      const count = Math.floor(data.loaded / 1e6);
      bar.hidden = false;
      bar.max = data.total;
      bar.value = data.loaded;
      const suffix =
        data.loaded && data.loaded < data.total
          ? " " + count + " / " + Math.ceil(data.total / 1e6) + " MB"
          : "";
      status.textContent = data.text + suffix;
      return;
    }
    clearTimeout(timeout);
    if (data.type === "error") {
      if (data.missing) cached = false;
      if (data.retryCPU && !cpu) {
        current.allowDownload = false;
        release();
        cpu = true;
        status.textContent = "Switching to CPU…";
        run();
        return;
      }
      fail(data.message || "Could not generate artwork. Try a shorter prompt.");
      return;
    }
    if (current.explore) {
      try {
        previewLook(data);
      } catch (error) {
        fail(error.message);
      }
      return;
    }
    if (
      current.version === version &&
      current.doc === host.doc &&
      host.canGenerate &&
      current.prompt === input.value.trim()
    ) {
      try {
        apply(data);
      } catch (error) {
        status.textContent = error.message;
        enabled = false;
      }
    } else if (!pending) status.textContent = "Design changed. Generate again to apply this prompt.";
    current = null;
    idle = setTimeout(release, 300000);
    pump();
  }
  function run() {
    try {
      clearTimeout(idle);
      if (!worker) {
        worker = new Worker(new URL("./diffusion.js", import.meta.url), { type: "module" });
        // A stopped worker must never deliver into a subsequent request.
        const owner = worker;
        worker.onmessage = (event) => {
          if (worker === owner) receive(event);
        };
        worker.onerror = () =>
          worker === owner && fail("The image model stopped. Close other tabs or try a desktop browser.");
      }
      timeout = setTimeout(
        () => fail("Generation timed out. Check the network or try a desktop browser."),
        600000,
      );
      worker.postMessage({
        prompt: current.prompt,
        seed: current.seed,
        cpu,
        allowDownload: current.allowDownload,
      });
    } catch (error) {
      fail(error.message);
    }
  }
  function pump() {
    if (!current && pending) {
      current = pending;
      pending = null;
      status.textContent = "Preparing artwork…";
      run();
    }
    controls();
  }
  function submit(allowDownload = false) {
    clearTimeout(timer);
    timer = null;
    const prompt = input.value.trim(),
      target = host.doc.layers[activeIndex()];
    if (!host.canGenerate) {
      status.textContent = "Wait for the vehicle to load and finish other edits.";
      controls();
      return;
    }
    if (!prompt) {
      input.focus();
      status.textContent = "Describe a subject, colors and style first.";
      controls();
      return;
    }
    if (target && (target.locked || !target.visible)) {
      status.textContent = "Show and unlock the AI layer to update it.";
      controls();
      return;
    }
    try {
      const layers = host.doc.layers.filter((l) => l !== target);
      withinBudget([...layers, { pixels: { width: 512, height: 512 } }]);
    } catch (error) {
      status.textContent = error.message;
      controls();
      return;
    }
    if (!worker && (!accepted || !cached) && !allowDownload) {
      settings();
      return;
    }
    enabled = true;
    pending = { prompt, doc: host.doc, seed: noise, version: ++version, allowDownload };
    pump();
  }
  function edit() {
    clearTimeout(timer);
    timer = null;
    pending = null;
    version++;
    if (enabled && live.checked && input.value.trim()) {
      timer = setTimeout(submit, 650);
      status.textContent = "Waiting for you to finish typing…";
    } else if (!current)
      status.textContent = enabled
        ? "Generate to update your artwork."
        : cached
          ? "Image model saved on this device."
          : "First use downloads about 911 MB.";
    controls();
  }
  async function settings() {
    if (dialog.open) return;
    if (timer || pending) stop();
    dialog.showModal();
    start.disabled = true;
    $("clearModel").hidden = true;
    cached = await hasWeights();
    if (!dialog.open) return;
    agree.checked = accepted;
    const ready = Boolean(worker || cached);
    $("modelStorage").textContent = cached
      ? "The verified model is saved in this browser. Clearing it leaves your layers intact."
      : worker
        ? "Model loaded for this session. Storage is unavailable."
        : "First use downloads about 911 MB. This browser will try to cache 881 MB of model files for future visits. Use an unmetered connection.";
    $("clearModel").hidden = !(ready || accepted);
    start.textContent = ready ? "Generate wrap" : "Download & generate";
    start.disabled = !agree.checked || !input.value.trim();
  }
  agree.onchange = () => {
    start.disabled = !agree.checked || !input.value.trim();
  };
  start.onclick = () => {
    if (!agree.checked || !dialog.open) return;
    dialog.close();
    accepted = true;
    try {
      localStorage.setItem(modelTerms, "accepted");
    } catch {}
    submit(!cached && !worker);
  };
  $("clearModel").onclick = async () => {
    stop();
    release();
    accepted = cached = false;
    try {
      localStorage.removeItem(modelTerms);
    } catch {}
    dialog.close();
    try {
      await clearWeights();
      status.textContent = "Model cleared. Your design is unchanged.";
    } catch {
      status.textContent = "Could not clear the model. Check browser storage settings.";
    }
  };
  generate.onclick = () => submit();
  $("reroll").onclick = () => {
    noise = seed();
    submit();
  };
  $("inspireAI").onclick = () => {
    input.value = ideas[index++ % ideas.length];
    edit();
    input.focus();
  };
  $("aiSettings").onclick = settings;
  $("stopAI").onclick = () => stop();
  $("saveAI").onclick = () =>
    source.toBlob((blob) => {
      if (blob) downloadFile(blob, "artwork-" + sourceId + ".png");
    });
  input.oninput = edit;
  live.onchange = () => {
    if (!live.checked) {
      if (timer && !current) status.textContent = "Generate to update your artwork.";
      clearTimeout(timer);
      timer = null;
      pending = null;
      controls();
    }
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
    }
  };
  try {
    accepted = localStorage.getItem(modelTerms) === "accepted";
  } catch {}
  if (accepted)
    hasWeights().then((ok) => {
      if (!current && !sourceId && accepted && ok) {
        cached = true;
        status.textContent = "Image model saved on this device.";
      }
    });
  panel.ontoggle = () => {
    if (!panel.open) suspend();
  };
  window.addEventListener("pagehide", () => {
    stop();
    release();
  });
  return { suspend, reset, sync };
}
