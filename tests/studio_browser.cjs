// node tests/studio_browser.cjs https://owner.github.io/repo/ [--all]
// Exercise both real ONNX models. Only the pinned vehicle meshes can be served from fixtures.
const assert = require("node:assert/strict");
const { mkdir, readFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { chromium } = require("playwright-core");

const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/") && !base.search, "Provide the site URL with a trailing slash");
const { TESLA_MESH_DIR, EDITOR_OUTPUT_DIR, PAGES_EVIDENCE_DIR } = process.env;
const first = "modely-2025-premium",
  photo = "Dot.png",
  words = "ACE";
const rows = "#layers .layerRow";
const meshRevision = "c625ae67988e70226bfdc07feab5882939c95f01";
const assets = [
  "",
  "site.css",
  "studio.css",
  "site.js",
  "catalog.json",
  "gallery.json",
  "viewer.js",
  "editor.js",
  "artwork.js",
  "surface.js",
  "export.js",
  "inspection.js",
  "projects.js",
  "designer.js",
  "spaceflight.js",
  "flight-logo.js",
  "flight-scenes.js",
  "flight-wrap.js",
  ...["starship", "mechazilla", "falcon", "dragon", "starbase", "mars"].map((id) => "flights/" + id + ".webp"),
  "cutout.js",
  "clip.js",
  "diffusion.js",
  "freeform.js",
  "mural.js",
  "review.js",
  "framing.js",
  "tools.js",
  "remap.js",
  "vendor/three.module.js",
  "vendor/controls/OrbitControls.js",
  "vendor/environments/RoomEnvironment.js",
  "vendor/loaders/GLTFLoader.js",
  "vendor/utils/BufferGeometryUtils.js",
  "vendor/ort/ort.wasm.min.mjs",
  "vendor/ort/ort-wasm-simd-threaded.mjs",
  "vendor/ort/ort-wasm-simd-threaded.wasm",
  "vendor/designer/vocab.txt",
  "vendor/designer/model.onnx",
  "vendor/u2netp.onnx",
];

async function watchNetwork(page, catalog, errors) {
  const local = new Set(assets.map((path) => new URL(path, base).href));
  const meshes = new Map();
  for (const [slug, meta] of Object.entries(catalog)) {
    assert.match(slug, /^[a-z0-9-]+$/);
    assert.equal(meta.model, slug);
    assert.match(meta.digest, /^[a-f0-9]{64}$/);
    const file = slug + ".glb";
    const urls = [
      "https://raw.githubusercontent.com/bowiehole/wrap-factory/" + meshRevision + "/docs/models/" + file,
      ...(slug === "modely-2025-performance"
        ? []
        : ["https://cdn.jsdelivr.net/gh/bowiehole/wrap-factory@" + meshRevision + "/docs/models/" + file]),
      "https://api.github.com/repos/bowiehole/wrap-factory/contents/docs/models/" + file + "?ref=" + meshRevision,
    ];
    assert.deepEqual(meta.urls, urls);
    for (const url of urls) meshes.set(url, file);
    const sample = new URL("samples/" + slug + ".png", base).href;
    assert.equal(new URL(meta.sample, base).href, sample);
    local.add(sample);
  }

  // Observe the whole context, including requests from dedicated inference workers.
  // Exact URLs exclude arbitrary query strings, paths or external model providers.
  page.context().on("request", (req) => {
    const url = req.url();
    if (/^(blob:|data:)/.test(url)) return;
    if (req.method() !== "GET" || req.postDataBuffer() || (!local.has(url) && !meshes.has(url)))
      errors.push("Unexpected request " + req.method() + " " + url);
  });
  page.on("websocket", (socket) => errors.push("WebSocket " + socket.url()));
  page.on("pageerror", (error) => errors.push(error.stack || error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.warn("Console error", msg.text().slice(0, 400));
  });
  page.on("requestfailed", (req) => console.warn("Request failed", req.url(), req.failure()?.errorText));
  if (TESLA_MESH_DIR) {
    await page.route(/\.glb(?:\?|$)/, (route) => {
      const name = meshes.get(route.request().url());
      if (!name || route.request().method() !== "GET") return route.abort();
      return route.fulfill({
        path: resolve(TESLA_MESH_DIR, name),
        contentType: "model/gltf-binary",
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    });
  }
}

async function capture(page, name) {
  if (PAGES_EVIDENCE_DIR) await page.screenshot({ path: resolve(PAGES_EVIDENCE_DIR, "studio-" + name + ".png") });
}

async function vehicle(page, slug) {
  const model = slug.split("-")[0];
  if ((await page.inputValue("#model")) !== model) await page.selectOption("#model", model);
  if ((await page.inputValue("#trim")) !== slug) await page.selectOption("#trim", slug);
  await page.waitForFunction(
    (key) => document.querySelector("#trim").value === key && document.querySelector("#snapshot:enabled"),
    slug,
    { timeout: 90000 },
  );
  assert.equal(await page.inputValue("#model"), model);
  assert.equal(new URL(page.url()).searchParams.get("vehicle") || first, slug);
  await page.click("#createTab");
  await page.click('[data-view="side"]');
}

function layer(page, name, action = "select") {
  return page
    .locator(rows)
    .filter({ hasText: name })
    .locator('button[data-action="' + action + '"]');
}

// Compare the actual RGBA bytes, independent of PNG encoder settings and renderer lighting.
async function pixels(page) {
  return page.locator("#designMap").evaluate(async (canvas) => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest));
  });
}

async function addPhoto(page) {
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 320;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 320, 320);
    ctx.fillStyle = "#ff3723";
    ctx.beginPath();
    ctx.arc(160, 160, 80, 0, Math.PI * 2);
    ctx.fill();
    return canvas.toDataURL().split(",")[1];
  });
  await page.setInputFiles("#artFile", {
    name: photo,
    mimeType: "image/png",
    buffer: Buffer.from(image, "base64"),
  });
  await layer(page, photo).waitFor();
}

async function cutout(page, initial) {
  await layer(page, photo).click();
  if (!initial) await page.click("#restoreArt");
  const before = await pixels(page);
  await page.click("#cutout");
  await page.waitForSelector("#cutDialog[open] #applyCut:enabled", { timeout: 135000 });
  if (initial) {
    await capture(page, "cutout");
    const preview = page.locator("#cutPreview");
    const centerAlpha = () => preview.evaluate((c) => c.getContext("2d").getImageData(160, 160, 1, 1).data[3]);
    await preview.click();
    assert.equal(await centerAlpha(), 0);
    await page.click("#recover");
    await preview.click();
    assert.equal(await centerAlpha(), 255);
    await page.click("#contrast");
    await page.click("#resetCut");
    assert.ok((await centerAlpha()) > 210);
  }
  await page.click("#applyCut");
  await page.locator("#cutDialog").waitFor({ state: "hidden" });
  await page.locator("#restoreArt").waitFor();
  assert.notDeepEqual(await pixels(page), before, "Cutout did not change the projected photo");
}

async function addText(page) {
  await page.click("#addText");
  await page.fill("#words", words);
  await page.selectOption("#font", "mono");
  await page.fill("#ink", "#ffd627");
  await page.click("#applyText");
  await layer(page, words).waitFor();
  assert.equal(await page.locator(rows).count(), 2);
}

async function layerTools(page) {
  const stack = page.locator(rows);
  const before = await pixels(page);
  await layer(page, words, "hide").click();
  assert.notDeepEqual(await pixels(page), before, "Hidden text is still rendered");
  await layer(page, words, "hide").click();
  assert.deepEqual(await pixels(page), before);
  await layer(page, words).click();
  await layer(page, words, "lock").click();
  assert.equal(await layer(page, words, "lock").getAttribute("aria-pressed"), "true");
  assert.ok(await page.isDisabled("#scale"), "Locked text remains editable");
  assert.ok(await page.isDisabled("#removeArt"), "Locked text can be deleted");
  await layer(page, words, "lock").click();
  await layer(page, words, "down").click();
  assert.match(await stack.first().textContent(), /Dot\.png/);
  await layer(page, words, "up").click();
  assert.match(await stack.first().textContent(), /ACE/);
  await layer(page, words).click();
  await page.click("#editText");
  await page.fill("#words", "EDIT");
  await page.click("#applyText");
  assert.notDeepEqual(await pixels(page), before);
  await page.click("#undo");
  assert.deepEqual(await pixels(page), before);
  await page.fill("#opacity", "40");
  assert.notDeepEqual(await pixels(page), before);
  await page.click("#undo");
  assert.deepEqual(await pixels(page), before);
  await page.click("#duplicate");
  assert.equal(await stack.count(), 3);
  await page.click("#undo");
  assert.equal(await stack.count(), 2);
  assert.deepEqual(await pixels(page), before, "Undo did not restore the layer stack");
}

async function inspect(page, initial) {
  await layer(page, words).click();
  await page.selectOption("#layout", "mirror");
  await page.click("#inspect");
  const findings = page.locator("#findings .finding.warn").filter({ hasText: /mirrored/i });
  await findings.waitFor();
  assert.match(await findings.textContent(), /both sides.*readable/i);
  if (initial) {
    await capture(page, "inspection");
    await findings.locator("button").click();
    assert.equal(await page.inputValue("#viewpreset"), "right");
    await page.click('[data-view="side"]');
  } else await page.click("#inspectDialog .closeDialog");
  await page.selectOption("#layout", "copy");
}

async function design(page, index) {
  const before = await pixels(page);
  await page.click("#designAI");
  const prompt = [
    "Teal ocean waves, sea water ripples and surf",
    "Neon circuit board with gold traces",
    "Motor racing rally stripes in red and navy",
  ][index % 3];
  await page.fill("#prompt", prompt);
  await page.click("#generate");
  const choices = page.locator("#choices button");
  await choices.nth(2).waitFor({ timeout: 135000 });
  assert.equal(await choices.count(), 3);
  if (!index) await capture(page, "choices");
  await choices.nth(index % 3).click();
  const firstPreview = await pixels(page);
  await page.click("#next");
  assert.notDeepEqual(await pixels(page), firstPreview);
  await page.click("#previous");
  assert.deepEqual(await pixels(page), firstPreview);
  await page.click("#applyDesign");
  await page.locator("#compare").waitFor({ state: "hidden" });
  assert.equal(await page.locator(rows).count(), 3);
  assert.notDeepEqual(await pixels(page), before, "AI design was not composited");
  assert.deepEqual(await pixels(page), firstPreview, "Approved AI design differs from preview");
  if (index === 0) {
    await page.click("#variations");
    assert.ok(await page.isChecked("#usePalette"));
    await page.click("#generate");
    await choices.nth(2).click({ timeout: 135000 });
    await page.click("#discard");
    assert.deepEqual(await pixels(page), firstPreview, "Discard changed the editor");
  }
}

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
  return file;
}

async function projects(page, slug) {
  const before = await pixels(page);
  await page.click("#projects");
  const file = await download(page, "#saveProject");
  const buffer = await readFile(await file.path());
  const saved = JSON.parse(buffer.toString());
  assert.equal(saved.vehicle, slug);
  assert.deepEqual(
    saved.layers.map((l) => l.kind),
    ["pattern", "image", "text"],
  );
  const [design, image, text] = saved.layers;
  assert.ok(design.recipe.style && design.recipe.colors.length);
  if (slug === first) assert.equal(design.recipe.style, "waves", "Ocean prompt matched the wrong design");
  assert.deepEqual([text.text, text.font, text.ink, text.layout], [words, "mono", "#ffd627", "copy"]);
  assert.ok(image.original && image.png !== image.original);
  const alpha = await page.evaluate(async (png) => {
    const img = new Image();
    img.src = "data:image/png;base64," + png;
    await img.decode();
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.canvas.width = img.width;
    ctx.canvas.height = img.height;
    ctx.drawImage(img, 0, 0);
    return [img.width, img.height, ctx.getImageData(160, 160, 1, 1).data[3], ctx.getImageData(0, 0, 1, 1).data[3]];
  }, image.png);
  assert.deepEqual(alpha.slice(0, 2), [320, 320]);
  assert.ok(alpha[2] > 210 && alpha[3] < 30, "Incorrect local segmentation " + alpha);
  if (await page.isVisible("#projectDialog")) await page.click("#projectDialog .closeDialog");
  await layer(page, words, "hide").click();
  const changed = await pixels(page);
  assert.notDeepEqual(changed, before);
  await page.click("#projects");
  const project = { name: file.suggestedFilename(), mimeType: "application/json", buffer };
  await page.setInputFiles("#projectFile", {
    ...project,
    buffer: Buffer.from('{"format":"wrap-studio","version":1}'),
  });
  await page
    .locator("#projectStatus")
    .filter({ hasText: /invalid|unsupported/i })
    .waitFor();
  assert.deepEqual(await pixels(page), changed, "Malformed project changed the open design");
  await page.setInputFiles("#projectFile", project);
  await page.locator("#projectDialog").waitFor({ state: "hidden" });
  assert.deepEqual(await pixels(page), before, "Project reload changed the flat wrap");
}

async function gallery(page) {
  const before = await pixels(page);
  await page.click("#projects");
  await page.click("#shareProject");
  assert.match(await page.innerText("#projectStatus"), /hide imported/i);
  await page.click("#projectDialog .closeDialog");
  await layer(page, photo, "hide").click();
  await page.click("#projects");
  const shared = await download(page, "#shareProject");
  const copy = await readFile(await shared.path(), "utf8");
  assert.doesNotMatch(copy, /Dot\.png|iVBORw0|\bprompt\b|sea water|original/i);
  assert.deepEqual(
    JSON.parse(copy).layers.map((l) => l.kind),
    ["pattern", "text"],
  );
  await page.click("#projectDialog .closeDialog");
  await page.click("#undo");
  assert.deepEqual(await pixels(page), before);
  await page.click("#gallery");
  const remix = page.locator("#galleryGrid button.remix").first();
  await page.locator("#galleryGrid button.remix").nth(8).waitFor();
  assert.equal(await page.locator("#featured button").count(), 3);
  await capture(page, "gallery");
  await remix.click();
  await page.locator("#galleryDialog").waitFor({ state: "hidden" });
  assert.notDeepEqual(await pixels(page), before, "Remix did not replace the project");
  await page.click("#undo");
  assert.deepEqual(await pixels(page), before, "A single Undo must restore the prior project");
}

async function exportWrap(page, meta) {
  await page.waitForSelector("#downloadWrap:enabled");
  const raw = await page
    .locator("#designMap")
    .evaluate(async (c) => (await new Promise((resolve) => c.toBlob(resolve, "image/png"))).size);
  const file = await download(page, "#downloadWrap");
  const png = await readFile(await file.path());
  assert.match(file.suggestedFilename(), /^[a-zA-Z0-9 _-]{1,26}\.png$/);
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [meta.width, meta.height]);
  assert.ok(png.length <= 980000);
  // Compare the downloaded PNG against the independently loaded reference mask,
  // including antialiased edges. A screenshot or stale trim must never pass.
  const mismatch = await page.evaluate(
    async ({ encoded, sample }) => {
      async function decode(src) {
        const image = new Image();
        image.src = src;
        await image.decode();
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.canvas.width = image.width;
        ctx.canvas.height = image.height;
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, image.width, image.height).data;
      }
      const reference = await decode(sample);
      const actual = await decode("data:image/png;base64," + encoded);
      for (let i = 3; i < reference.length; i += 4) if (reference[i] !== actual[i]) return (i - 3) / 4;
      return -1;
    },
    { encoded: png.toString("base64"), sample: meta.sample },
  );
  assert.equal(mismatch, -1, "Incorrect alpha at pixel " + mismatch);
  if (EDITOR_OUTPUT_DIR) await file.saveAs(resolve(EDITOR_OUTPUT_DIR, meta.model + ".png"));
  console.log("PASS studio", meta.model, "raw", raw, "export", png.length, "bytes");
}

async function main() {
  for (const dir of [PAGES_EVIDENCE_DIR, EDITOR_OUTPUT_DIR]) if (dir) await mkdir(dir, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
  const errors = [];
  let page, slug;
  try {
    page = await browser.newPage({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" });
    const response = await page.request.get(new URL("catalog.json", base).href);
    assert.ok(response.ok(), response.url());
    const catalog = await response.json();
    assert.equal(Object.keys(catalog).length, 12);
    await watchNetwork(page, catalog, errors);
    const workers = [];
    page.on("worker", (worker) => workers.push(worker.url()));
    const order = [first, "model3-2024-base", "models-2021", "modelx-2021", "cybertruck"];
    const targets = process.argv.includes("--all")
      ? order.flatMap((key) => [
          key,
          ...Object.keys(catalog).filter((slug) => slug !== key && slug.split("-")[0] === key.split("-")[0]),
        ])
      : [first, "cybertruck"];
    if (process.argv.includes("--all")) assert.equal(new Set(targets).size, 12);
    assert.ok((await page.goto(base.href)).ok());
    await page.waitForSelector("#snapshot:enabled", { timeout: 90000 });
    for (const [i, key] of targets.entries()) {
      slug = key;
      await vehicle(page, slug);
      if (i === 0) await addPhoto(page);
      else {
        // Conversion must keep all three editable layers, including the original photo.
        assert.equal(await page.locator(rows).count(), 3);
        await page.locator(rows).last().locator('button[data-action="select"]').click();
        await page.click("#removeArt");
        assert.equal(await page.locator(rows).count(), 2);
      }
      const start = workers.length;
      await cutout(page, i === 0);
      if (i === 0) {
        await addText(page);
        await layerTools(page);
      }
      await inspect(page, i === 0);
      await design(page, i);
      for (const model of ["cutout.js", "designer.js"])
        assert.ok(workers.slice(start).includes(new URL(model, base).href), "No inference worker for " + model);
      await projects(page, slug);
      if (i === 0) await gallery(page);
      await capture(page, slug);
      assert.deepEqual(errors, []);
      await exportWrap(page, catalog[slug]);
    }
    await page.close();
    assert.deepEqual(errors, []);
    console.log("PASS local inference, project recovery, privacy and", targets.length, "vehicle exports");
  } catch (error) {
    console.error("Studio failure", slug, errors);
    if (page && !page.isClosed()) {
      console.error(
        await page
          .locator("#status,#editStatus,#cutStatus,#projectStatus,#genStatus,#galleryStatus")
          .allTextContents(),
      );
      await capture(page, "failure").catch(console.warn);
    }
    throw error;
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
