// node tests/hosted_meshes.cjs https://owner.github.io/repo/
// The normal pass deliberately uses no Playwright routes or TESLA_MESH_DIR.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { mkdir, writeFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { chromium } = require("playwright-core");
const { validateMeshCatalog } = require("./mesh_routes.cjs");

const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/"), "Provide the site URL with a trailing slash");
const evidence = process.env.PAGES_EVIDENCE_DIR;
// Switch to each family's default first so changing #model loads exactly one GLB.
const order = [
  "modely-2025-premium",
  "modely",
  "modely-2025-base",
  "modely-2025-performance",
  "modely-l",
  "model3-2024-base",
  "model3",
  "model3-2024-performance",
  "models-2021",
  "models-2025-plaid",
  "modelx-2021",
  "cybertruck",
];
const mesh = /\.glb(?:\?|$)/;
const viewport = { width: 1360, height: 850 };

async function ready(page, slug) {
  await page.waitForFunction(
    (key) =>
      document.querySelector("#trim")?.value === key &&
      document.querySelector('#view[data-state="ready"], #view[data-state="flat"]'),
    slug,
    { timeout: 90000 },
  );
  assert.equal(
    await page.getAttribute("#view", "data-state"),
    "ready",
    slug + ": " + (await page.textContent("#status")),
  );
  assert.ok((await page.isEnabled("#snapshot")) && (await page.isHidden("#retry")));
  assert.equal(await page.inputValue("#model"), slug.split("-")[0]);
  assert.equal(new URL(page.url()).searchParams.get("vehicle") || order[0], slug);
}

// Check a rendered body pixel AND an actual paint-panel intersection on that body.
async function inspect(page, meta) {
  await page.click('[data-view="side"]');
  const canvas = page.locator("#gl");
  const pixel = await canvas.evaluate(async (el) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const gl = el.getContext("webgl2") || el.getContext("webgl");
    if (!gl || gl.isContextLost() || !gl.drawingBufferWidth || !gl.drawingBufferHeight) return null;
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.drawImage(el, Math.floor(el.width * 0.41), Math.floor(el.height * 0.585), 1, 1, 0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  });
  assert.ok(pixel && pixel[3] > 200 && pixel.slice(0, 3).some((c) => c > 0), meta.model + " blank WebGL");
  const error = await canvas.evaluate((el) => (el.getContext("webgl2") || el.getContext("webgl")).getError());
  assert.equal(error, 0, meta.model + " WebGL error after trim switch");
  const box = await canvas.boundingBox();
  await canvas.click({ position: { x: box.width * 0.41, y: box.height * 0.585 } });
  const coords = (await page.textContent("#coords")).match(/x\s*(\d+).*y\s*(\d+)/i);
  assert.ok(coords && +coords[1] < meta.width && +coords[2] < meta.height, meta.model + " paint UV");
  assert.deepEqual(
    await page.locator("#uv").evaluate((img) => [img.src, img.naturalWidth, img.naturalHeight]),
    [new URL(meta.sample, base).href, meta.width, meta.height],
  );
}

async function live(browser, catalog) {
  const page = await browser.newPage({ viewport });
  const errors = [],
    requests = [],
    responses = [],
    results = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (/^https?:/.test(url.protocol) && url.origin !== base.origin) errors.push(req.url());
    if (mesh.test(req.url())) requests.push(req.url());
  });
  // Retain even the 24 MB Performance response. Passive CDP observation leaves
  // Chromium's HTTP cache enabled and avoids a second download to check the hash.
  const client = await page.context().newCDPSession(page);
  await client.send("Network.enable", {
    maxTotalBufferSize: 64 * 1024 * 1024,
    maxResourceBufferSize: 32 * 1024 * 1024,
  });
  client.on("Network.responseReceived", (event) => {
    if (mesh.test(event.response.url)) responses.push(event);
  });
  let cybertruck;
  try {
    for (const [i, slug] of [...order, order[0]].entries()) {
      const meta = catalog[slug],
        url = new URL(meta.urls[0], base).href;
      const warm = i === order.length;
      const start = performance.now();
      const family = slug.split("-")[0];
      if (!i) assert.ok((await page.goto(base.href)).ok());
      else if (family === (await page.inputValue("#model"))) await page.selectOption("#trim", slug);
      else await page.selectOption("#model", family);
      await ready(page, slug);
      const readyMs = Math.round(performance.now() - start);
      assert.deepEqual(errors, [], slug + " unexpected external request or page error");
      if (warm) {
        assert.deepEqual(requests, [], "repeat trim should not hit the network");
        await inspect(page, meta);
        results.push({ slug, warm, url, readyMs, transferBytes: 0 });
        console.log("PASS", slug, "revisit, zero mesh bytes transferred", readyMs, "ms ready");
        continue;
      }
      assert.deepEqual(requests.splice(0), [url]);
      assert.equal(responses.length, 1);
      const { response, requestId } = responses.shift();
      assert.equal(response.url, url);
      assert.equal(response.status, 200);
      const { body, base64Encoded } = await client.send("Network.getResponseBody", { requestId });
      const data = Buffer.from(body, base64Encoded ? "base64" : "utf8");
      const sha256 = createHash("sha256").update(data).digest("hex");
      assert.equal(sha256, meta.digest, slug);
      if (slug === "cybertruck") cybertruck = data;
      const timing = await page.evaluate((u) => {
        const entry = performance.getEntriesByName(u, "resource").at(-1);
        return { fetchMs: Math.round(entry.duration), transferBytes: entry.transferSize };
      }, url);
      await inspect(page, meta);
      results.push({ slug, warm, url, sha256, bytes: data.length, readyMs, ...timing });
      console.log(
        "PASS",
        slug,
        "cold",
        data.length,
        "B",
        timing.transferBytes,
        "B transferred",
        timing.fetchMs,
        "ms fetch",
        readyMs,
        "ms ready",
      );
    }
    // A stale or damaged cached entry must be rejected and replaced from Pages.
    const url = new URL(catalog[order[0]].urls[0], base).href;
    await page.evaluate(async () => {
      const cache = await caches.open("wrap-studio-meshes");
      await cache.put("./models/modely-2025-premium.glb", new Response("invalid"));
    });
    await page.reload();
    await ready(page, order[0]);
    assert.deepEqual(requests.splice(0), [url]);
    await inspect(page, catalog[order[0]]);
    await page.reload();
    await ready(page, order[0]);
    assert.deepEqual(requests, [], "the repaired cache entry should be reusable");
    assert.deepEqual(errors, []);
    console.log("PASS corrupt cache → verified Pages response → warm reload");
    return { results, cybertruck };
  } finally {
    await page.close();
  }
}

// Simulate failures only in fresh contexts, with verified live bytes for recovery.
// Flip just one bit. The digest must catch it before the GLB parser runs.
async function recovery(browser, meta, bytes, outage) {
  const page = await browser.newPage({ viewport });
  const attempts = [],
    errors = [];
  const urls = meta.urls.map((u) => new URL(u, base).href);
  const corrupt = Buffer.from(bytes);
  corrupt[corrupt.length - 1] ^= 1;
  let retry = false;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(mesh, (route) => {
    const url = route.request().url();
    attempts.push(url);
    if (retry) return url === urls[0] ? route.continue() : route.abort();
    const unavailable = outage || url === urls[1];
    return route.fulfill({
      status: unavailable ? 503 : 200,
      headers: { "Access-Control-Allow-Origin": "*" },
      contentType: "model/gltf-binary",
      body: unavailable ? "unavailable" : url === urls[0] ? corrupt : bytes,
    });
  });
  try {
    // Also verify recovery with browser storage disabled.
    if (!outage)
      await page.addInitScript(() => {
        Object.defineProperty(window, "caches", { value: undefined });
      });
    const link = new URL("?vehicle=cybertruck", base);
    if (outage) link.searchParams.set("design", "chicane");
    assert.ok((await page.goto(link.href)).ok());
    if (outage) {
      await page.locator('#view[data-state="flat"] #fallback').waitFor();
      assert.deepEqual(attempts, urls);
      assert.ok((await page.isDisabled("#snapshot")) && (await page.isHidden("#gl")));
      assert.match(await page.textContent("#status"), /flat fallback/i);
      retry = true;
      // Even if another tab filled the cache, an explicit Retry must refresh from Pages.
      await page.evaluate(async (url) => {
        const cache = await caches.open("wrap-studio-meshes");
        await cache.put("./models/cybertruck.glb", await fetch(url));
      }, urls[0]);
      assert.equal(attempts.pop(), urls[0]);
      await page.click("#retry");
    }
    await ready(page, "cybertruck");
    assert.deepEqual(attempts, outage ? [...urls, urls[0]] : urls.slice(0, 3));
    if (outage) {
      await page.waitForSelector("#downloadWrap:enabled");
      assert.equal(await page.locator("#layers .layerRow").count(), 1);
      assert.equal(await page.getAttribute("#createTab", "aria-pressed"), "true");
      await page.click("#checkTab");
    }
    await inspect(page, meta);
    assert.deepEqual(errors, []);
    console.log(
      "PASS",
      outage ? "all sources unavailable → flat preview → retry" : "bad digest → raw 503 → CDN",
    );
    return attempts;
  } finally {
    await page.close();
  }
}

// Hold a mesh while the visitor chooses a PNG instead of the linked project.
async function duringLoad(browser, catalog, bytes) {
  const page = await browser.newPage({ viewport });
  try {
    const meta = catalog.cybertruck;
    const url = new URL(meta.urls[0], base).href;
    const sample = await page.request.get(new URL(meta.sample, base).href);
    assert.ok(sample.ok());
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route(url, async (route) => {
      await held;
      await route.fulfill({ body: bytes, contentType: "model/gltf-binary" });
    });
    const started = page.waitForRequest(url);
    await page.goto(new URL("?vehicle=cybertruck&design=chicane", base).href);
    await started;
    await page.click("#checkTab");
    await page.setInputFiles("#upload", {
      name: "my-wrap.png",
      mimeType: "image/png",
      buffer: await sample.body(),
    });
    await page.waitForFunction(() => document.querySelector("#uv").src.startsWith("blob:"));
    release();
    await ready(page, "cybertruck");
    assert.equal(await page.getAttribute("#checkTab", "aria-pressed"), "true");
    assert.equal(await page.textContent("#filename"), "my-wrap.png");
    assert.ok((await page.getAttribute("#uv", "src")).startsWith("blob:"));
    console.log("PASS upload during a delayed mesh load takes priority over a gallery link");
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const api = await browser.newContext();
    const response = await api.request.get(new URL("catalog.json", base).href);
    assert.ok(response.ok(), response.url());
    const catalog = await response.json();
    await api.close();
    assert.deepEqual(Object.keys(catalog).sort(), [...order].sort());
    validateMeshCatalog(base, catalog);
    const { results, cybertruck } = await live(browser, catalog);
    const badDigest = await recovery(browser, catalog.cybertruck, cybertruck, false);
    const offline = await recovery(browser, catalog.cybertruck, cybertruck, true);
    await duringLoad(browser, catalog, cybertruck);
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await writeFile(
        resolve(evidence, "hosted-meshes.json"),
        JSON.stringify({ base, results, simulated: { badDigest, offline } }, null, 2) + "\n",
      );
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
