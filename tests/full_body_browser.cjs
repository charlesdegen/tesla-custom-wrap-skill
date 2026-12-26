// node tests/full_body_browser.cjs URL/ [--all] [--skip-spacex]
// Real uploads, gallery projects and local MiniLM inference. Only the SDXS worker result
// is synthetic. Use tests/freeform_browser.cjs --all to exercise actual SDXS generation.
// For --all, pass the EDITOR_OUTPUT_DIR subfolders to tests/export_pairs.mjs.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { mkdir, readFile, writeFile } = require("node:fs/promises");
const { basename, resolve } = require("node:path");
const { chromium } = require("playwright-core");

const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/"), "Supply the studio URL ending in /");
const { CHROME_BIN, TESLA_MESH_DIR, EDITOR_OUTPUT_DIR, PAGES_EVIDENCE_DIR } = process.env;
const first = "modely-2025-premium";
const defaults = ["mural", "all", "seamless"];
const expected = ["upload", "freeform-fixture", "ai-pattern"];

// A wide source with an off-centre sun, strong horizon and easily distinguishable ridges.
function landscape() {
  const c = document.createElement("canvas");
  c.width = 1536;
  c.height = 768;
  const ctx = c.getContext("2d");
  const sky = ctx.createLinearGradient(0, 0, 0, 480);
  sky.addColorStop(0, "#24167e");
  sky.addColorStop(1, "#ff553e");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#ffea24";
  ctx.beginPath();
  ctx.arc(830, 335, 118, 0, Math.PI * 2);
  ctx.fill();
  for (const [i, color] of ["#501879", "#02f3da", "#091842"].entries()) {
    ctx.beginPath();
    ctx.moveTo(0, c.height);
    for (let x = 0; x <= c.width; x += 64)
      ctx.lineTo(x, 413 + i * 100 + 72 * Math.cos(x / 91 + i) + 39 * Math.sin(x / 39));
    ctx.lineTo(c.width, c.height);
    ctx.fillStyle = color;
    ctx.fill();
  }
  return c.toDataURL().split(",")[1];
}

// Inject a deterministic, opaque 512-square result at the worker boundary. Keep the
// real consent, submission, layer construction, projection and download paths.
function fixture({ data }) {
  if (data.prompt !== "A blue sun over patterned rose dunes") throw Error("Unexpected prompt");
  const pixels = new Uint8ClampedArray(512 * 512 * 4);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const disk = (x - 285) ** 2 + (y - 190) ** 2 < 112 ** 2;
      const dune = Math.cos(y / 14 + 2 * Math.sin(x / 60)) > 0;
      const i = (y * 512 + x) * 4;
      pixels[i] = disk ? 14 : dune ? 253 : 112;
      pixels[i + 1] = disk ? 210 : y / 4;
      pixels[i + 2] = disk ? 255 : 118;
      pixels[i + 3] = 255;
    }
  }
  self.postMessage({ type: "result", pixels, gpu: false, cached: false, ms: 1 }, [pixels.buffer]);
}

async function routes(page, catalog, errors) {
  await page.route("https://huggingface.co/**", (r) => {
    errors.push("Unexpected SDXS weight request");
    return r.abort();
  });
  await page.route(new URL("diffusion.js", base).href, async (r) => {
    const source = await r.fetch();
    try {
      // diffusion.js is also imported by the main window for consent management.
      const body =
        (await source.text()) +
        '\nif (typeof document === "undefined") self.onmessage = ' +
        fixture.toString();
      await r.fulfill({ response: source, body });
    } finally {
      await source.dispose();
    }
  });
  if (TESLA_MESH_DIR) {
    const meshes = new Set(Object.values(catalog).flatMap((meta) => meta.urls));
    await page.route(/\.glb(?:\?|$)/, (r) => {
      const url = r.request().url();
      return meshes.has(url)
        ? r.fulfill({
            path: resolve(TESLA_MESH_DIR, basename(new URL(url).pathname)),
            contentType: "model/gltf-binary",
            headers: { "Access-Control-Allow-Origin": "*" },
          })
        : r.abort();
    });
  }
}

async function digest(page) {
  return page.locator("#designMap").evaluate(async (c) => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const pixels = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", pixels))].join(",");
  });
}

async function download(page, selector) {
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click(selector)]);
  try {
    return await readFile(await file.path());
  } finally {
    await file.delete();
  }
}

async function checkLayout(page, label) {
  await page.waitForSelector("#downloadWrap:enabled");
  const settings = await page.evaluate(() =>
    ["layout", "muralPanel", "muralEdges"].map((id) => document.getElementById(id).value),
  );
  assert.deepEqual(settings, defaults, label + " initial layout");
}

async function roundTrip(page, slug) {
  const before = await digest(page);
  await page.click("#projects");
  const buffer = await download(page, "#saveProject");
  const saved = JSON.parse(buffer.toString());
  assert.equal(saved.vehicle, slug);
  assert.equal(saved.layers.length, 1);
  const layer = saved.layers[0];
  assert.equal(layer.kind, "image");
  assert.deepEqual([layer.layout, layer.muralPanel, layer.muralEdges], defaults);
  await page.click("#projectDialog .closeDialog");
  await page.selectOption("#muralPanel", "sides");
  assert.notEqual(await digest(page), before, "Restricting the artwork to the sides had no effect");
  await page.selectOption("#muralPanel", "all");
  assert.equal(await digest(page), before, "Returning to the full body changed the artwork");
  await page.selectOption("#muralEdges", "reflect");
  await page.selectOption("#layout", "single");
  assert.ok(await page.isHidden("#muralOptions"));
  assert.notEqual(await digest(page), before, "Single placement did not change the wrap");
  await page.click("#projects");
  await page.setInputFiles("#projectFile", { name: "body.wrap.json", mimeType: "application/json", buffer });
  await page.locator("#projectDialog").waitFor({ state: "hidden" });
  await checkLayout(page, "reopened project");
  assert.equal(await digest(page), before, "Project reload changed native paint pixels");
}

async function openDesign(page, id, image) {
  if (!expected.includes(id)) {
    await page.click("#gallery");
    await page.click('#galleryGrid [data-id="' + id + '"]', { timeout: 90000 });
    await page.locator("#galleryDialog").waitFor({ state: "hidden" });
    // Wordmarks and decals can have independent panel choices. Check the backdrop.
    await page.click("#layers .layerRow:last-child [data-action=select]");
    return;
  }
  if (await page.locator("#layers .layerRow").count()) {
    await page.click("#projects");
    await page.click("#newProject");
  }
  if (id === "upload") {
    await page.setInputFiles("#artFile", { name: "sunset.png", mimeType: "image/png", buffer: image });
  } else if (id === "freeform-fixture") {
    await page.uncheck("#liveAI");
    await page.fill("#imagePrompt", "A blue sun over patterned rose dunes");
    await page.click("#freeGenerate");
    if (await page.isVisible("#modelDialog")) {
      await page.check("#agreeModel");
      await page.click("#startModel");
    }
    await page.waitForSelector("#saveAI:visible");
    const sample = await page
      .locator("#sourceImage")
      .evaluate((c) => Array.from(c.getContext("2d").getImageData(285, 190, 1, 1).data));
    assert.deepEqual(sample, [14, 210, 255, 255], "Expected the SDXS worker fixture");
  } else {
    await page.click("#designAI");
    await page.fill("#prompt", "Teal ocean waves with golden crests and deep blue surf");
    await page.click("#generate");
    await page.locator("#choices button").nth(2).waitFor({ timeout: 135000 });
    await page.locator("#choices button").first().click();
    const preview = await digest(page);
    await page.click("#applyDesign");
    await page.locator("#compare").waitFor({ state: "hidden" });
    assert.equal(await digest(page), preview, "Pattern changed between preview and approval");
  }
  await page.waitForSelector("#layers .layerRow");
  assert.equal(await page.locator("#layers .layerRow").count(), 1, id);
}

async function exportWrap(page, id, slug, meta, mask) {
  const label = slug + "/" + id;
  const png = await download(page, "#downloadWrap");
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", label);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [meta.width, meta.height], label);
  assert.ok(png.length <= 980000, label + " exceeds the file size budget");
  const mismatch = await page.evaluate(
    async ({ ref, data }) => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const rgba = ctx.getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== ref[i]) return (i - 3) / 4;
      return -1;
    },
    { ref: mask, data: png.toString("base64") },
  );
  assert.equal(mismatch, -1, label + " native alpha mismatch at pixel " + mismatch);
  if (EDITOR_OUTPUT_DIR) await writeFile(resolve(EDITOR_OUTPUT_DIR, id, slug + ".png"), png);
  console.log("PASS", label, png.length, "bytes, exact native mask");
  return { slug, id, bytes: png.length, sha256: createHash("sha256").update(png).digest("hex") };
}

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" });
  const errors = [],
    results = [];
  let label;
  try {
    if (PAGES_EVIDENCE_DIR) await mkdir(PAGES_EVIDENCE_DIR, { recursive: true });
    const json = async (path) => (await page.request.get(new URL(path, base).href)).json();
    const catalog = await json("catalog.json"),
      gallery = await json("gallery.json");
    assert.equal(Object.keys(catalog).length, 12);
    assert.equal(gallery.length, 15);
    const ids = [
      ...expected,
      ...gallery
        .map(({ id }) => id)
        .filter((id) => !(process.argv.includes("--skip-spacex") && id.startsWith("spacex-"))),
    ];
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) {
      assert.match(id, /^[a-z0-9-]+$/);
      if (EDITOR_OUTPUT_DIR) await mkdir(resolve(EDITOR_OUTPUT_DIR, id), { recursive: true });
    }
    page.on("pageerror", (e) => errors.push(e.message));
    await routes(page, catalog, errors);
    const vehicles = [
      first,
      ...(process.argv.includes("--all") ? Object.keys(catalog).filter((slug) => slug !== first) : []),
    ];
    await page.goto(new URL("?vehicle=" + first, base).href, { timeout: 90000 });
    const image = Buffer.from(await page.evaluate(landscape), "base64");
    for (const slug of vehicles) {
      assert.match(slug, /^[a-z0-9-]+$/);
      const model = slug.split("-")[0];
      await page.waitForSelector("#model:enabled");
      if ((await page.inputValue("#model")) !== model) await page.selectOption("#model", model);
      if ((await page.inputValue("#trim")) !== slug) await page.selectOption("#trim", slug);
      await page.waitForSelector("#snapshot:enabled", { timeout: 90000 });
      const meta = catalog[slug];
      const mask = await page.evaluateHandle(async (sample) => {
        const img = new Image();
        img.src = sample;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, c.width, c.height).data;
      }, meta.sample);
      const digests = new Set();
      try {
        for (const id of ids) {
          label = slug + "/" + id;
          await openDesign(page, id, image);
          assert.equal(await page.inputValue("#trim"), slug);
          await checkLayout(page, label);
          if (slug === first && id === "upload") await roundTrip(page, slug);
          if (PAGES_EVIDENCE_DIR && slug === first)
            await page.screenshot({ path: resolve(PAGES_EVIDENCE_DIR, id + ".png") });
          const result = await exportWrap(page, id, slug, meta, mask);
          assert.ok(!digests.has(result.sha256), label + " duplicate export");
          digests.add(result.sha256);
          results.push(result);
          assert.deepEqual(errors, []);
        }
      } finally {
        await mask.dispose();
      }
    }
    if (PAGES_EVIDENCE_DIR)
      await writeFile(resolve(PAGES_EVIDENCE_DIR, "full-body.json"), JSON.stringify(results, null, 2) + "\n");
    console.log("PASS", vehicles.length, "trims ×", ids.length, "designs =", results.length, "native PNGs");
  } catch (error) {
    if (PAGES_EVIDENCE_DIR)
      await page.screenshot({ path: resolve(PAGES_EVIDENCE_DIR, "failure.png") }).catch(() => {});
    console.error(label, errors, await page.innerText("#aiStatus", { timeout: 1000 }).catch(() => ""));
    throw error;
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
