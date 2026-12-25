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
  let art, sourceId, shown;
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
  function apply(data) {
    const i = activeIndex(),
      doc = host.doc;
    const target = doc.layers[i];
    if (target && (target.locked || !target.visible))
      throw new Error("Show and unlock the AI layer to update it.");
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    c.getContext("2d").putImageData(new ImageData(data.pixels, 512, 512), 0, 0);
    const asset = { ...canvasAsset(c, "AI artwork"), kind: "image", original: undefined };
    sources.set(asset.pixels, { seed: current.seed, prompt: current.prompt });
    if (i < 0) {
      const layers = doc.layers.slice();
      // Keep lettering and uploaded foreground graphics above the new art.
      const position = layers.findLastIndex((l) => l.kind === "pattern") + 1;
      art = Symbol();
      layers.splice(position, 0, {
        ...host.defaults,
        ...asset,
        layout: "mural",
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
  function receive({ data }) {
    if (!current) return;
    if (data.type === "progress") {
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
