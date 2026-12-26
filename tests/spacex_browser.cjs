// node tests/spacex_browser.cjs URL/ [--all] · 6 projects × 2 or 12 trims
const assert = require("node:assert/strict");
const { mkdir, readFile } = require("node:fs/promises");
const { basename, resolve } = require("node:path");
const { chromium } = require("playwright-core");
const { CHROME_BIN, TESLA_MESH_DIR, PAGES_EVIDENCE_DIR, EDITOR_OUTPUT_DIR } = process.env;
const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/"));
const ids = [
  "spacex-starship",
  "spacex-mechazilla",
  "spacex-falcon",
  "spacex-dragon",
  "spacex-starbase",
  "spacex-mars",
];
const first = "modely-2025-premium";

async function click(page, selector) {
  // Keep the phone's sticky car preview clear of the sidebar control.
  const target = page.locator(selector);
  await target.evaluate((el) => {
    if (el.closest("aside")) el.scrollIntoView({ block: "end" });
  });
  await target.click();
}
async function download(page, selector) {
  const [file] = await Promise.all([page.waitForEvent("download"), click(page, selector)]);
  return file;
}
async function pixels(page) {
  return page.locator("#designMap").evaluate(async (c) => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const rgba = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let white = 0;
    for (let i = 0; i < rgba.length; i += 4)
      if (rgba[i] >= 240 && rgba[i + 1] >= 240 && rgba[i + 2] >= 240 && rgba[i + 3] === 255) white++;
    return { digest: [...new Uint8Array(await crypto.subtle.digest("SHA-256", rgba))].join(","), white };
  });
}
async function checkWordmark(page, label, before) {
  const toggles = ["Side logos", "Rear logo", "Front logo"].map((name, i) => ({
    name,
    selector: `#layers .layerRow:nth-child(${i + 1}) [data-action=hide]`,
  }));
  let scene = before;
  for (const { name, selector } of toggles) {
    await click(page, selector);
    const previous = scene;
    scene = await pixels(page);
    // Confirm each independently editable logo contributes visible white ink.
    assert.ok(previous.white - scene.white >= 32, label + " missing or clipped " + name);
  }
  for (const { selector } of toggles.reverse()) await click(page, selector);
  assert.deepEqual(await pixels(page), before, label + " wordmark toggles changed the artwork");
  return scene.digest;
}
async function roundTrip(page, slug, project, before) {
  await page.click("#projects");
  const file = await download(page, "#saveProject");
  const buffer = await readFile(await file.path());
  const saved = JSON.parse(buffer.toString());
  assert.equal(saved.vehicle, slug);
  const content = (doc) => doc.layers.map((l) => [l.kind, l.recipe ?? [l.text, l.font, l.ink]]);
  assert.deepEqual(content(saved), content(project));
  await page.click("#projectDialog .closeDialog");
  await click(page, "#layers .layerRow:last-child [data-action=hide]");
  assert.notEqual((await pixels(page)).digest, before.digest, "Layer visibility failed");
  await page.click("#projects");
  await page.setInputFiles("#projectFile", {
    name: file.suggestedFilename(),
    mimeType: "application/json",
    buffer,
  });
  await page.locator("#projectDialog").waitFor({ state: "hidden" });
  assert.deepEqual(await pixels(page), before, "Reload changed artwork");
}
async function legacyProject(page) {
  // The original illustrated gallery used a procedural recipe and editable sport text.
  const buffer = await readFile(resolve(__dirname, "fixtures/spacex-legacy.json"));
  const legacy = JSON.parse(buffer.toString());
  await page.click("#projects");
  await page.setInputFiles("#projectFile", {
    name: "legacy.wrap.json",
    mimeType: "application/json",
    buffer,
  });
  await page.locator("#projectDialog").waitFor({ state: "hidden" });
  await page.waitForSelector("#downloadWrap:enabled", { timeout: 90000 });
  assert.equal(await page.inputValue("#trim"), legacy.vehicle);
  assert.equal(await page.innerText("#layers .layerRow:first-child span"), "SPACEX");
  await roundTrip(page, legacy.vehicle, legacy, await pixels(page));
  console.log("PASS legacy SpaceX project, editable lettering and original illustration");
}
async function exportWrap(page, id, slug, meta) {
  const file = await download(page, "#downloadWrap");
  const png = await readFile(await file.path());
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [meta.width, meta.height]);
  assert.ok(png.length <= 980000);
  const matches = await page.evaluate(
    async ([sample, data]) => {
      async function decode(url) {
        const img = new Image();
        img.src = url;
        await img.decode();
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.canvas.width = img.width;
        ctx.canvas.height = img.height;
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height).data;
      }
      const mask = await decode(sample),
        actual = await decode("data:image/png;base64," + data);
      for (let i = 3; i < mask.length; i += 4) if (mask[i] !== actual[i]) return false;
      return mask.length === actual.length;
    },
    [meta.sample, png.toString("base64")],
  );
  assert.ok(matches, slug + " wrong alpha");
  if (EDITOR_OUTPUT_DIR) await file.saveAs(resolve(EDITOR_OUTPUT_DIR, id, slug + ".png"));
  console.log("PASS", id, slug, png.length, "bytes");
}
async function exercise(browser, mobile) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 },
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: "block",
  });
  const errors = [],
    sceneRequests = new Set();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith(".webp")) sceneRequests.add(url.href);
  });
  page.on("pageerror", (err) => errors.push(err.message));
  const json = async (path) => (await page.request.get(new URL(path, base).href)).json();
  const catalog = await json("catalog.json"),
    gallery = await json("gallery.json");
  assert.equal(Object.keys(catalog).length, 12);
  assert.equal(gallery.length, 15);
  const flights = gallery.filter((entry) => entry.id.startsWith("spacex-"));
  assert.deepEqual(
    flights.map((entry) => entry.id),
    ids,
  );
  for (const { project } of flights) {
    assert.deepEqual(
      project.layers.map((layer) => layer.kind),
      Array(4).fill("pattern"),
    );
    assert.match(project.layers[0].recipe.style, /^flight-v2-/);
    assert.equal(project.layers[0].muralEdges, "seamless");
    assert.deepEqual(
      project.layers.map((l) => l.muralPanel),
      ["all", "nose", "rear", "sides"],
    );
    for (const logo of project.layers.slice(1)) assert.equal(logo.recipe.style, "spacex-wordmark-v2");
  }
  const meshes = new Set(Object.values(catalog).flatMap((m) => m.urls));
  if (TESLA_MESH_DIR)
    await page.route(/\.glb(?:\?|$)/, (route) => {
      const url = route.request().url();
      return meshes.has(url)
        ? route.fulfill({
            path: resolve(TESLA_MESH_DIR, basename(new URL(url).pathname)),
            contentType: "model/gltf-binary",
            headers: { "Access-Control-Allow-Origin": "*" },
          })
        : route.abort();
    });
  const start = mobile ? "cybertruck" : first;
  const targets = [start];
  if (process.argv.includes("--all")) {
    const others = Object.keys(catalog).filter((k) => k !== first && k !== "cybertruck");
    targets.push(...(mobile ? others.slice(5) : others.slice(0, 5)));
  }
  await page.goto(new URL("?vehicle=" + start + "&gallery=spacex", base).href, { timeout: 90000 });
  await page.waitForSelector("#galleryDialog[open] [data-id=spacex-mars]", { timeout: 90000 });
  assert.deepEqual(
    sceneRequests,
    new Set(ids.map((id) => new URL("flights/" + id.slice("spacex-".length) + ".webp", base).href)),
  );
  const visible = page.locator("#galleryGrid button:visible");
  assert.deepEqual(await visible.evaluateAll((buttons) => buttons.map((b) => b.dataset.id)), ids);
  assert.equal(await page.getAttribute("#gallerySpaceX", "aria-pressed"), "true");
  assert.ok(await page.locator("#galleryDialog").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.click("#galleryAll");
  await visible.nth(gallery.length - 1).waitFor();
  await page.click("#galleryDialog .closeDialog");
  for (const slug of targets) {
    assert.match(slug, /^[a-z0-9-]+$/);
    const model = slug.split("-")[0];
    await page.waitForSelector("#model:enabled");
    if ((await page.inputValue("#model")) !== model) await page.selectOption("#model", model);
    if ((await page.inputValue("#trim")) !== slug) await page.selectOption("#trim", slug);
    await page.waitForSelector("#snapshot:enabled", { timeout: 90000 });
    const designs = new Set();
    for (const id of ids) {
      await page.click("#gallery");
      if ((await page.getAttribute("#gallerySpaceX", "aria-pressed")) !== "true")
        await page.click("#gallerySpaceX");
      await page.click('#galleryGrid [data-id="' + id + '"]');
      await page.locator("#galleryDialog").waitFor({ state: "hidden" });
      await page.waitForSelector("#downloadWrap:enabled");
      assert.equal(await page.inputValue("#trim"), slug);
      const before = await pixels(page);
      designs.add(await checkWordmark(page, id + " " + slug, before));
      if (slug === start) {
        await roundTrip(page, slug, gallery.find((entry) => entry.id === id).project, before);
        await page.click('[data-view="side"]');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (PAGES_EVIDENCE_DIR)
          await page.screenshot({ path: resolve(PAGES_EVIDENCE_DIR, id + "-" + slug + ".png") });
      }
      await exportWrap(page, id, slug, catalog[slug]);
      assert.deepEqual(errors, []);
    }
    assert.equal(designs.size, ids.length, "Duplicate SpaceX scenes on " + slug);
  }
  if (!mobile) await legacyProject(page);
  assert.deepEqual(errors, []);
  await page.close();
}
async function main() {
  if (PAGES_EVIDENCE_DIR) await mkdir(PAGES_EVIDENCE_DIR, { recursive: true });
  if (EDITOR_OUTPUT_DIR)
    for (const id of ids) await mkdir(resolve(EDITOR_OUTPUT_DIR, id), { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    await exercise(browser, false);
    await exercise(browser, true);
  } finally {
    await browser.close();
  }
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
