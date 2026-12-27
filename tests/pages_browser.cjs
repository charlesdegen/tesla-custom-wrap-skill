// Smoke-test a public URL or a local project-path build in a fresh browser context.
// node tests/pages_browser.cjs https://owner.github.io/repo/ [--all]
const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { resolve } = require("node:path");
const { chromium, request } = require("playwright-core");
const { hostedMeshes, meshRequest, packedURLs, validateMeshCatalog } = require("./mesh_routes.cjs");

const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/"), "Provide the site URL with a trailing slash");
const { TESLA_MESH_DIR, PAGES_EVIDENCE_DIR } = process.env;

async function capture(page, file) {
  if (PAGES_EVIDENCE_DIR) {
    await mkdir(PAGES_EVIDENCE_DIR, { recursive: true });
    await page.screenshot({ path: resolve(PAGES_EVIDENCE_DIR, file + ".png") });
  }
}

async function ready(page, slug) {
  await page.waitForFunction(
    (key) =>
      document.querySelector("#trim")?.value === key &&
      document.querySelector("#snapshot:enabled") &&
      document.querySelector("#uv")?.naturalWidth,
    slug,
    { timeout: 90000 },
  );
  const url = new URL(page.url());
  assert.equal(url.pathname, base.pathname);
  assert.equal(url.searchParams.get("vehicle") || "modely-2025-premium", slug);
  assert.equal(await page.inputValue("#model"), slug.split("-")[0]);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
  const canvas = page.locator("#gl");
  await canvas.waitFor({ state: "visible" });
  assert.ok(
    await canvas.evaluate((el) => {
      const gl = el.getContext("webgl2") || el.getContext("webgl");
      return gl && !gl.isContextLost() && gl.drawingBufferWidth && gl.drawingBufferHeight;
    }),
    slug + " has no active WebGL context",
  );
}

async function sample(page, catalog, slug) {
  const response = await page.request.get(new URL(catalog[slug].sample, base).href);
  assert.ok(response.ok(), response.url());
  return { name: slug + ".png", mimeType: "image/png", buffer: await response.body() };
}

// Recolor the mask in a separate canvas. The live framebuffer must reflect the
// new color before we toggle any overlays or change the selected vehicle.
async function verifyUpload(page, slug) {
  const data = await page.evaluate(() => {
    const image = document.querySelector("#uv");
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = "#e63c92";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL().split(",")[1];
  });
  const name = slug + "-private.png";
  await page.setInputFiles("#upload", { name, mimeType: "image/png", buffer: Buffer.from(data, "base64") });
  await page.waitForFunction(
    () => document.querySelector("#uv").src.startsWith("blob:") && document.querySelector("#uv").naturalWidth,
  );
  assert.equal(await page.textContent("#fit"), "Full mask · No spill");
  assert.equal(await page.textContent("#filename"), name);
  await page.click('[data-view="side"]');
  await page.check("#truecolor");
  const rgb = await page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const el = document.querySelector("#gl");
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.drawImage(el, Math.floor(el.width * 0.41), Math.floor(el.height * 0.585), 1, 1, 0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
  });
  assert.ok(
    rgb.every((val, i) => Math.abs(val - [230, 60, 146][i]) <= 3),
    slug + " failed to render uploaded color " + rgb,
  );
}

async function inspect(page, catalog) {
  const slug = "model3-2024-performance";
  await page.selectOption("#model", "model3");
  await page.waitForSelector('#trim option[value="' + slug + '"]', { state: "attached" });
  await page.selectOption("#trim", slug);
  await ready(page, slug);

  assert.equal(await page.getAttribute("#downloads", "href"), "./gallery/?vehicle=" + slug);

  // APIRequestContext supplies a mismatched mask independently of page traffic.
  const wrong = await sample(page, catalog, "model3-2024-base");
  const requests = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.method() + " " + request.url());
  });
  page.on("websocket", (socket) => requests.push(socket.url()));
  const src = () => page.getAttribute("#uv", "src");
  await verifyUpload(page, slug);
  const accepted = await src();
  await page.check("#grid");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const canvas = page.locator("#gl");
  const box = await canvas.boundingBox();
  await canvas.click({ position: { x: box.width * 0.41, y: box.height * 0.585 } });
  await page.waitForFunction(() => /x\s*\d+.*y\s*\d+/i.test(document.querySelector("#coords").textContent));
  await capture(page, "inspector");

  await page.setInputFiles("#upload", wrong);
  await page
    .locator("#status")
    .filter({ hasText: /does not match/i })
    .waitFor({ state: "visible" });
  assert.equal(await src(), accepted, "Mismatched trim replaced the uploaded wrap");
  await page.click("#clear");
  assert.ok(!(await src()).startsWith("blob:"));
  assert.equal(await page.textContent("#status"), "");
  assert.deepEqual(requests, [], "The page made a network request during local wrap inspection");
}

async function check(browser, catalog, slug, mode) {
  const phone = mode === "mobile";
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1360, height: 850 },
    isMobile: phone,
    hasTouch: phone,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    const simulateOutage = Boolean(TESLA_MESH_DIR && phone);
    const attempts = [];
    const unavailable = new Set();
    const expected = catalog[slug].urls.map((path) => new URL(path, base).href);
    if (simulateOutage) {
      validateMeshCatalog(base, catalog);
      const parts = packedURLs(base, catalog[slug]);
      // Reject parallel pack requests, then fail Pages, raw and CDN before the API.
      await page.route(meshRequest, (route) => {
        const req = route.request();
        if (req.method() !== "GET" || req.headers().authorization) {
          errors.push("Unexpected mesh request " + req.url());
          return route.abort();
        }
        if (parts.includes(req.url())) {
          unavailable.add(req.url());
          return route.fulfill({ status: 404, body: "missing part" });
        }
        const index = attempts.length;
        attempts.push(req.url());
        if (!unavailable.size || req.url() !== expected[index]) return route.abort();
        if (index < 3)
          return route.fulfill({
            status: [404, 503, 403][index],
            body: "unavailable",
            headers: { "Access-Control-Allow-Origin": "*" },
          });
        if (req.headers().accept !== "application/vnd.github.raw+json") return route.abort();
        return route.fulfill({
          path: resolve(TESLA_MESH_DIR, slug + ".glb"),
          contentType: "model/gltf-binary",
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      });
    } else {
      await hostedMeshes(page, base, catalog, errors);
    }
    const url = new URL(base);
    const design = phone ? "spacex-mechazilla" : "chicane";
    if (mode !== "desktop") {
      url.searchParams.set("vehicle", slug);
      url.searchParams.set("design", design);
    }
    assert.ok((await page.goto(url.href)).ok(), url.href);
    assert.ok((await page.title()).trim(), "Missing page title");
    await ready(page, slug);
    if (simulateOutage) {
      assert.ok(unavailable.size, "expected the compressed mesh to be attempted first");
      assert.deepEqual(attempts, expected);
      assert.equal(attempts.length, 4);
    }
    if (mode !== "desktop") {
      await page.waitForSelector("#downloadWrap:enabled", { timeout: 90000 });
      assert.equal(await page.locator("#layers .layerRow").count(), phone ? 4 : 1);
      assert.equal(await page.inputValue("#trim"), slug);
      const target = new URL("gallery/" + url.search, base).href;
      for (const id of ["#downloads", "#galleryDownloads"])
        assert.equal(await page.locator(id).evaluate((a) => a.href), target);
      console.log("PASS editable gallery project and return links", slug, design);
    }
    if (mode !== "direct") await capture(page, mode);
    if (mode === "desktop") await inspect(page, catalog);
    else await verifyUpload(page, slug);
    assert.deepEqual(errors, []);
    console.log(
      "PASS",
      mode,
      slug,
      mode === "desktop"
        ? "trim switch, local upload, grid, pixel pick and mismatch"
        : "WebGL and local PNG color",
    );
  } catch (error) {
    console.error(mode, page.url(), errors, await page.locator("#status").allTextContents());
    throw error;
  } finally {
    await page.close();
  }
}

async function main() {
  const api = await request.newContext();
  let catalog;
  try {
    const response = await api.get(new URL("catalog.json", base).href);
    assert.ok(response.ok(), response.url());
    catalog = await response.json();
    assert.equal(Object.keys(catalog).length, 12);
  } finally {
    await api.dispose();
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    await check(browser, catalog, "modely-2025-premium", "desktop");
    await check(browser, catalog, "cybertruck", "mobile");
    if (process.argv.includes("--all")) {
      for (const slug of Object.keys(catalog)) await check(browser, catalog, slug, "direct");
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
