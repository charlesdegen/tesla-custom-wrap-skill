// No argument beyond the URL runs the consent + corrupted download checks.
// --all uses the real SDXS model (~911 MB) and exports all 12 templates.
// Use only a disposable, test-owned FREEFORM_PROFILE for cache reuse.
const assert = require("node:assert/strict");
const { mkdir, readFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { chromium } = require("playwright-core");
const { TESLA_MESH_DIR, EDITOR_OUTPUT_DIR, PAGES_EVIDENCE_DIR, FREEFORM_PROFILE, CHROME_BIN } = process.env;
const base = new URL(process.argv[2]);
const full = process.argv.includes("--all");
const cpu = process.argv.includes("--cpu");
const first = "modely-2025-premium";
const prompts = [
  "Electric blue jellyfish floating in a dark ocean, luminous tendrils, vivid neon illustration",
  "Golden koi swimming through indigo waves, Japanese woodblock print, vermilion accents",
  "A silver astronaut in a field of violet flowers, cinematic oil painting",
  "Faceted emerald mountains, glowing glacier, low-poly geometric facets",
  "A red hot air balloon drifting over snowy Alps at sunrise, vintage travel illustration",
  "A herd of wild painted horses galloping across orange sand, charcoal ink",
  "A toucan in a lush tropical jungle, bold cut paper illustration",
  "Golden dragon weaving through red clouds, intricate decorative ink",
  "A glowing spiral galaxy above a purple desert, surreal landscape",
  "Macro photograph of a honey bee on yellow blossoms, dramatic light",
  "Breaking turquoise waves at sunset with silhouettes of palm trees, silk screen",
  "A white owl with copper feathers in a night forest, detailed illustration",
];
const capture = (p, name) =>
  PAGES_EVIDENCE_DIR && p.screenshot({ path: resolve(PAGES_EVIDENCE_DIR, name + ".png") });
async function pixels(p, sel = "#designMap") {
  return p.locator(sel).evaluate(async (c) => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
  });
}
async function download(p, button) {
  const [file] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), p.click(button)]);
  return file;
}
async function done(p) {
  await p.waitForFunction(
    () => {
      const msg = document.querySelector("#aiStatus").textContent;
      return (
        /^(CPU|WebGPU) ·/.test(msg) ||
        /failed|could not|unavailable|timed out|stopped|error|unexpected|invalid|changed/i.test(msg)
      );
    },
    null,
    { timeout: 610000 },
  );
  const result = await p.innerText("#aiStatus");
  assert.match(result, /^(CPU|WebGPU) ·/);
  await p.waitForSelector("#downloadWrap:enabled");
  return result;
}
async function consent(p) {
  await p.fill("#imagePrompt", prompts[0]);
  await p.click("#freeGenerate");
  await p.waitForSelector("#modelDialog[open]");
  assert.ok(await p.isDisabled("#startModel"));
  await capture(p, "terms");
  await p.click("#modelDialog .closeDialog");
  await p.click("#freeGenerate");
  await p.check("#agreeModel");
  await p.waitForSelector("#startModel:enabled");
}
async function editing(p) {
  const before = await pixels(p);
  const prompt = await p.inputValue("#imagePrompt");
  await p.fill("#imagePrompt", "a violet flower");
  await p.click("#studioAI summary");
  await p
    .locator("#aiStatus")
    .filter({ hasText: /stopped/ })
    .waitFor({ state: "attached", timeout: 4000 });
  await p.click("#studioAI summary");
  assert.equal(await pixels(p), before);
  await p.fill("#imagePrompt", prompt);
  await p.click("#freeGenerate");
  await done(p);
  assert.equal(await pixels(p), before, "Same seed and prompt should reproduce the artwork");
  await p.locator("#layers [data-action=lock]").first().click();
  await p.click("#freeGenerate");
  assert.match(await p.innerText("#aiStatus"), /unlock/);
  await p.locator("#layers [data-action=lock]").first().click();
  const start = Date.now();
  await p.fill("#imagePrompt", "pink crystal lotus flower");
  await p.fill(
    "#imagePrompt",
    "amber phoenix across a field of stars, orange fire, midnight sky, oil painting",
  );
  const result = await done(p);
  console.log("Live prompt to painted car (includes 650 ms debounce)", Date.now() - start, "ms", result);
  const latest = await pixels(p);
  assert.notEqual(before, latest);
  await p.click("#undo");
  assert.equal(await pixels(p), before);
  await p.click("#redo");
  assert.equal(await pixels(p), latest);
  await p.click("#reroll");
  await done(p);
  assert.notEqual(await pixels(p), latest);
  const img = await readFile(await (await download(p, "#saveAI")).path());
  assert.deepEqual([img.readUInt32BE(16), img.readUInt32BE(20)], [512, 512]);
  const original = await pixels(p);
  const box = await p.locator("#gl").boundingBox();
  await p.mouse.move(box.x + box.width * 0.48, box.y + box.height * 0.56);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.54, box.y + box.height * 0.56, { steps: 3 });
  await p.mouse.up();
  assert.notEqual(await pixels(p), original, "Dragging on the door must change placement");
  await p.locator("#scale").evaluate((e) => {
    e.value = 86;
    e.dispatchEvent(new Event("input"));
    e.dispatchEvent(new Event("change"));
  });
  const moved = await pixels(p);
  await p.click("#projects");
  const file = await download(p, "#saveProject");
  const buffer = await readFile(await file.path()),
    json = JSON.parse(buffer.toString());
  assert.equal(json.layers.length, 1);
  assert.equal(json.layers[0].layout, "mural");
  assert.equal(json.layers[0].scale, 86);
  assert.ok(json.layers[0].muralCenter);
  assert.doesNotMatch(buffer.toString(), /phoenix|crystal lotus|jellyfish|prompt/i);
  await p.click("#projectDialog .closeDialog");
  await p.click("#removeArt");
  await p.click("#projects");
  await p.setInputFiles("#projectFile", {
    name: file.suggestedFilename(),
    mimeType: "application/json",
    buffer,
  });
  await p.locator("#projectDialog").waitFor({ state: "hidden" });
  assert.equal(await pixels(p), moved);
  assert.equal(await p.inputValue("#imagePrompt"), "");
  assert.ok(await p.isHidden("#saveAI"));
  await p.click("#removeArt");
  await p.uncheck("#liveAI");
}
async function main() {
  for (const dir of [PAGES_EVIDENCE_DIR, EDITOR_OUTPUT_DIR]) if (dir) await mkdir(dir, { recursive: true });
  const c = await chromium.launchPersistentContext((full && FREEFORM_PROFILE) || "", {
    executablePath: CHROME_BIN,
    channel: full && !CHROME_BIN ? "chromium" : undefined,
    args: ["--enable-unsafe-swiftshader", ...(cpu ? ["--disable-webgpu"] : [])],
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
    acceptDownloads: true,
  });
  const p = await c.newPage(),
    errors = [];
  let downloads = 0,
    approved = false;
  try {
    const catalog = await (await p.request.get(new URL("catalog.json", base).href)).json();
    const meshes = new Set(Object.values(catalog).flatMap((meta) => meta.urls));
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("websocket", () => errors.push("Socket opened"));
    c.on("request", (req) => {
      const url = req.url();
      if (/^(blob|data):/.test(url)) return;
      let src = req;
      while (src.redirectedFrom()) src = src.redirectedFrom();
      const model =
        /^https:\/\/huggingface\.co\/skillsafeai\/sdxs-512-dreamshaper-onnx-webgpu\/resolve\/b23bf8f4f809a0beb6d095bf52b5854e0b66caef\/(text_encoder|unet|vae_decoder)\.onnx$/.test(
          src.url(),
        );
      if (model) {
        if (!approved) errors.push("Model request before explicit action");
        if (req === src) downloads++;
      }
      if (
        req.method() !== "GET" ||
        req.postDataBuffer() ||
        (!model && !meshes.has(src.url()) && !src.url().startsWith(base.href)) ||
        /phoenix|jellyfish|lotus|tropical|indigo/i.test(decodeURI(url))
      )
        errors.push("Unexpected request to " + new URL(url).hostname);
    });
    if (TESLA_MESH_DIR)
      await p.route(/\.glb(?:\?|$)/, (r) =>
        meshes.has(r.request().url())
          ? r.fulfill({
              path: resolve(TESLA_MESH_DIR, new URL(r.request().url()).pathname.split("/").pop()),
              contentType: "model/gltf-binary",
              headers: { "Access-Control-Allow-Origin": "*" },
            })
          : r.abort(),
      );
    if (!full)
      await c.route("https://huggingface.co/**", (r) =>
        r.fulfill({ body: "bad weights", headers: { "Access-Control-Allow-Origin": "*" } }),
      );
    await p.goto(new URL("?vehicle=" + first, base).href);
    await p.waitForSelector("#snapshot:enabled", { timeout: 90000 });
    await p.evaluate(() => {
      for (const key of Object.keys(localStorage))
        if (key.startsWith("wrap-studio-sdxs-")) localStorage.removeItem(key);
    });
    await p.reload();
    await p.waitForSelector("#snapshot:enabled", { timeout: 90000 });
    await capture(p, "start");
    if (!full) await p.setViewportSize({ width: 390, height: 844 });
    await consent(p);
    assert.equal(downloads, 0);
    approved = true;
    if (!full) {
      await p.click("#startModel");
      await p
        .locator("#aiStatus")
        .filter({ hasText: /integrity check failed/i })
        .waitFor({ timeout: 60000 });
      assert.equal(downloads, 2);
      assert.equal(await p.locator("#layers .layerRow").count(), 0);
      assert.ok(await p.isDisabled("#downloadWrap"));
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      console.log("PASS consent, retry, invalid bytes rejected, no artwork inserted");
    } else {
      const hashes = new Set();
      for (const [i, key] of [first, ...Object.keys(catalog).filter((k) => k !== first)].entries()) {
        if (i) {
          const model = key.split("-")[0];
          if ((await p.inputValue("#model")) !== model) await p.selectOption("#model", model);
          if ((await p.inputValue("#trim")) !== key) await p.selectOption("#trim", key);
          await p.waitForSelector("#snapshot:enabled", { timeout: 90000 });
          assert.equal(await p.inputValue("#trim"), key);
          await p.fill("#imagePrompt", prompts[i]);
        }
        const start = Date.now();
        await p.click(i ? "#freeGenerate" : "#startModel");
        const result = await done(p);
        const elapsed = Date.now() - start;
        if (cpu) assert.match(result, /^CPU/);
        assert.equal(await p.locator("#layers .layerRow").count(), 1);
        assert.equal(await p.inputValue("#layout"), "mural");
        const digest = await pixels(p, "#sourceImage");
        assert.ok(!hashes.has(digest));
        hashes.add(digest);
        await p.locator("aside").evaluate((e) => (e.scrollTop = 0));
        await p.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
        await capture(p, key);
        const file = await download(p, "#downloadWrap"),
          png = await readFile(await file.path());
        assert.deepEqual(
          [png.readUInt32BE(16), png.readUInt32BE(20)],
          [catalog[key].width, catalog[key].height],
        );
        assert.ok(png.length <= 980000);
        if (EDITOR_OUTPUT_DIR) await file.saveAs(resolve(EDITOR_OUTPUT_DIR, key + ".png"));
        console.log("PASS", key, elapsed + "ms", result, png.length, digest.slice(0, 16));
        if (!i) await editing(p);
      }
      assert.equal(hashes.size, 12);
      await p.setViewportSize({ width: 390, height: 844 });
      await p.locator("#imagePrompt").scrollIntoViewIfNeeded();
      await capture(p, "narrow");
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      console.log("Model file requests", downloads);
      if (process.argv.includes("--clear")) {
        const last = await pixels(p);
        await p.click("#aiSettings");
        await p.click("#clearModel");
        await p
          .locator("#aiStatus")
          .filter({ hasText: /Model cleared/ })
          .waitFor();
        assert.equal(await pixels(p), last);
        assert.ok(
          await p.evaluate(async () => !(await caches.keys()).some((k) => k.startsWith("wrap-studio-sdxs-"))),
        );
      }
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    await capture(p, "failure").catch(() => {});
    console.error(errors.slice(0, 5), await p.innerText("#aiStatus", { timeout: 1000 }).catch(() => ""));
    throw e;
  } finally {
    await c.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
