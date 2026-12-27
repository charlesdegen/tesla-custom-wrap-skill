// node tests/hosted_meshes.cjs https://owner.github.io/repo/
// The normal pass deliberately uses no Playwright routes or TESLA_MESH_DIR.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { mkdir, writeFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { chromium } = require("playwright-core");
const { meshRequest, packedURLs, validateMeshCatalog } = require("./mesh_routes.cjs");

const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/"), "Provide the site URL with a trailing slash");
const evidence = process.env.PAGES_EVIDENCE_DIR;
// Switch to each family's default first so changing #model loads exactly one trim’s pack.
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
// Pin the decoded bytes independently of both the site's inline metadata and catalog.json.
const registry = JSON.parse(
  execFileSync(
    process.env.PYTHON || "python3",
    ["-c", "import json; from tesla_wrap.vehicles import MESH_SHA256; print(json.dumps(MESH_SHA256))"],
    { cwd: resolve(__dirname, ".."), encoding: "utf8" },
  ),
);
const hash = (data) => createHash("sha256").update(data).digest("hex");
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
    [new URL(meta.preview, base).href, meta.width, meta.height],
  );
}

async function restored(page, meta) {
  // Cache writes can finish just after rendering. Hash the actual reconstructed bytes.
  const handle = await page.waitForFunction(async (slug) => {
    const cache = await caches.open("wrap-studio-meshes");
    const saved = await cache.match("./models/" + slug + ".glb");
    if (!saved) return false;
    const bytes = await saved.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return {
      bytes: bytes.byteLength,
      sha256: Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join(""),
    };
  }, meta.model);
  const result = await handle.jsonValue();
  await handle.dispose();
  assert.equal(result.bytes, meta.pack.bytes, meta.model);
  assert.equal(result.sha256, registry[meta.model], meta.model);
  return result;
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
    if (meshRequest.test(req.url())) requests.push(req.url());
  });
  // Observe real responses without interception or disabling Chromium's HTTP cache.
  await page.addInitScript(() => performance.setResourceTimingBufferSize(1000));
  const client = await page.context().newCDPSession(page);
  await client.send("Network.enable", {
    maxTotalBufferSize: 64 * 1024 * 1024,
    maxResourceBufferSize: 32 * 1024 * 1024,
  });
  client.on("Network.responseReceived", (event) => {
    if (meshRequest.test(event.response.url)) responses.push(event);
  });
  let firstPart;
  try {
    for (const [i, slug] of [...order, order[0]].entries()) {
      const meta = catalog[slug];
      const urls = packedURLs(base, meta);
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
        results.push({ slug, warm, readyMs, transferBytes: 0 });
        console.log("PASS", slug, "revisit, zero mesh bytes transferred", readyMs, "ms ready");
        continue;
      }
      assert.deepEqual(requests.splice(0).sort(), [...urls].sort());
      const fetched = new Map(responses.splice(0).map((event) => [event.response.url, event]));
      assert.equal(fetched.size, urls.length);
      let packedBytes = 0;
      for (const [index, url] of urls.entries()) {
        const { response, requestId } = fetched.get(url);
        assert.equal(response.status, 200, url);
        const { body, base64Encoded } = await client.send("Network.getResponseBody", { requestId });
        const data = Buffer.from(body, base64Encoded ? "base64" : "utf8");
        assert.equal(hash(data), meta.pack.parts[index].digest, url);
        packedBytes += data.length;
        if (slug === "cybertruck" && !index) firstPart = data;
      }
      assert.equal(packedBytes, meta.pack.size, slug);
      const timing = await page.evaluate((urls) => {
        const entries = urls.map((url) => performance.getEntriesByName(url, "resource").at(-1));
        const elapsed =
          Math.max(...entries.map((e) => e.responseEnd)) - Math.min(...entries.map((e) => e.startTime));
        return {
          fetchMs: Math.round(elapsed),
          transferBytes: entries.reduce((n, e) => n + e.transferSize, 0),
        };
      }, urls);
      const original = await restored(page, meta);
      await inspect(page, meta);
      results.push({ slug, warm, urls, packedBytes, ...original, readyMs, ...timing });
      console.log(
        "PASS",
        slug,
        "cold",
        original.bytes,
        "B restored from",
        packedBytes,
        "B packed",
        timing.transferBytes,
        "B transferred",
        timing.fetchMs,
        "ms fetch",
        readyMs,
        "ms ready",
      );
    }
    // A stale or damaged cached entry must be rejected and replaced from Pages.
    const urls = packedURLs(base, catalog[order[0]]);
    await page.evaluate(async () => {
      const cache = await caches.open("wrap-studio-meshes");
      await cache.put("./models/modely-2025-premium.glb", new Response("invalid"));
    });
    await page.reload();
    await ready(page, order[0]);
    assert.deepEqual(requests.splice(0).sort(), urls.sort());
    await inspect(page, catalog[order[0]]);
    await page.reload();
    await ready(page, order[0]);
    assert.deepEqual(requests, [], "the repaired cache entry should be reusable");
    assert.deepEqual(errors, []);
    console.log("PASS corrupt cache → verified Pages response → warm reload");
    return { results, firstPart };
  } finally {
    await page.close();
  }
}

// Use one-bit changes to real payloads so MIME or length checks alone cannot pass.
function damaged(data) {
  const copy = Buffer.from(data);
  copy[copy.length - 1] ^= 1;
  return copy;
}

async function recovery(browser, meta, firstPart, bytes, scenario) {
  const page = await browser.newPage({ viewport });
  const urls = meta.urls.map((u) => new URL(u, base).href);
  const parts = packedURLs(base, meta);
  const outage = scenario === "outage";
  const stalled = scenario === "stalled-decoder";
  if (stalled) {
    await page.route(new URL("vendor/zstddec.module.js", base).href, (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: "export class ZSTDDecoder { init() { window.decoderStarted = true; return new Promise(() => {}); } }",
      }),
    );
  }
  const attempts = [],
    errors = [],
    requested = [],
    refreshed = [];
  let retry = false;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(meshRequest, (route) => {
    const url = route.request().url();
    if (parts.includes(url)) {
      if (retry) {
        refreshed.push(url);
        return route.continue();
      }
      requested.push(url);
      if (stalled) return route.continue();
      if (outage) return route.fulfill({ status: 503, body: "unavailable" });
      if (url === parts[0])
        return route.fulfill({ body: damaged(firstPart), contentType: "application/octet-stream" });
      return route.continue();
    }
    if (!requested.length || !urls.includes(url)) {
      errors.push("Unexpected request " + url);
      return route.abort();
    }
    attempts.push(url);
    if (retry || stalled || scenario === "damaged-pack")
      return url === urls[0] ? route.continue() : route.abort();
    const unavailable = outage || url === urls[1];
    return route.fulfill({
      status: unavailable ? 503 : 200,
      headers: { "Access-Control-Allow-Origin": "*" },
      contentType: "model/gltf-binary",
      body: unavailable ? "unavailable" : url === urls[0] ? damaged(bytes) : bytes,
    });
  });
  try {
    if (scenario === "damaged-glb")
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
      // A second tab may fill the cache while the first is in flat preview.
      await page.evaluate(async (url) => {
        const cache = await caches.open("wrap-studio-meshes");
        await cache.put("./models/cybertruck.glb", await fetch(url));
      }, urls[0]);
      assert.equal(attempts.pop(), urls[0]);
      await page.click("#retry");
    }
    await ready(page, "cybertruck");
    assert.ok(requested.length);
    assert.deepEqual(attempts, outage ? urls : urls.slice(0, stalled || scenario === "damaged-pack" ? 1 : 3));
    if (outage) {
      assert.deepEqual(refreshed.sort(), parts.sort());
      await page.waitForSelector("#downloadWrap:enabled");
      assert.equal(await page.locator("#layers .layerRow").count(), 1);
      assert.equal(await page.getAttribute("#createTab", "aria-pressed"), "true");
      await page.click("#checkTab");
    } else if (stalled) {
      assert.ok(await page.evaluate(() => window.decoderStarted), "decoder did not start");
      assert.deepEqual(requested.sort(), parts.sort());
      await restored(page, meta);
    } else assert.ok(requested.includes(parts[0]), "failed to exercise corrupted part");
    await inspect(page, meta);
    assert.deepEqual(errors, []);
    console.log(
      "PASS",
      scenario,
      "pack attempts",
      requested.length,
      "GLB attempts",
      attempts.length,
      "retry parts",
      refreshed.length,
    );
    return { requested, attempts, refreshed };
  } finally {
    await page.close();
  }
}

// A transient part outage must not fetch the full GLB or repeat its siblings.
// Disable WebP in the same session to check the native PNG recovery path.
async function partialFailure(browser, meta) {
  const page = await browser.newPage({ viewport });
  try {
    const parts = packedURLs(base, meta);
    const requests = [];
    const failed = parts[0];
    await page.route(new URL(meta.preview, base).href, (route) => route.abort());
    await page.route(meshRequest, (route) => {
      const url = route.request().url();
      const interrupt = url === failed && !requests.includes(url);
      requests.push(url);
      if (interrupt) return route.fulfill({ status: 503, body: "unavailable" });
      if (!parts.includes(url)) return route.abort();
      return route.continue();
    });
    await page.goto(new URL("?vehicle=" + meta.model, base).href);
    await ready(page, meta.model);
    assert.deepEqual(requests.sort(), [...parts, failed].sort());
    await restored(page, meta);
    await inspect(page, { ...meta, preview: meta.sample });
    console.log("PASS single-part retry, no GLB download, lossless PNG fallback");
  } finally {
    await page.close();
  }
}

// Hold a mesh while the visitor chooses a PNG instead of the linked project.
async function duringLoad(browser, catalog) {
  const page = await browser.newPage({ viewport });
  try {
    const meta = catalog.cybertruck;
    const url = packedURLs(base, meta)[0];
    const sample = await page.request.get(new URL(meta.sample, base).href);
    assert.ok(sample.ok());
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route(url, async (route) => {
      await held;
      await route.continue();
    });
    const started = page.waitForRequest(url);
    await page.goto(new URL("?vehicle=cybertruck&design=chicane", base).href);
    await started;
    await page.waitForSelector("#swap:enabled", { state: "attached" });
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
    for (const slug of order) assert.equal(catalog[slug].digest, registry[slug], slug);
    const { results, firstPart } = await live(browser, catalog);
    // Fetch the uncompressed source only for independent fallback simulations.
    const meta = catalog.cybertruck;
    const source = await browser.newContext();
    const glb = await source.request.get(new URL(meta.urls[0], base).href);
    assert.ok(glb.ok());
    const bytes = await glb.body();
    await source.close();
    assert.equal(hash(bytes), registry.cybertruck);
    const simulated = {};
    for (const scenario of ["damaged-pack", "damaged-glb", "outage", "stalled-decoder"]) {
      simulated[scenario] = await recovery(browser, meta, firstPart, bytes, scenario);
    }
    await partialFailure(browser, meta);
    await duringLoad(browser, catalog);
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await writeFile(
        resolve(evidence, "hosted-meshes.json"),
        JSON.stringify({ base, results, simulated }, null, 2) + "\n",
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
