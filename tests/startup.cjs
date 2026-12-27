// node tests/startup.cjs URL/ [--rounds=3] [--broadband] [--budget-ms=1000]
// No routes, fixture GLBs or warm contexts. The optional budget applies to each trim's median.
const assert = require("node:assert/strict");
const { mkdir, writeFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { chromium } = require("playwright-core");
const { validateMeshCatalog, packedURLs, meshRequest } = require("./mesh_routes.cjs");
const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/") && !base.search);
const args = process.argv.slice(3);
const number = (flag, fallback) =>
  Number(args.find((x) => x.startsWith(flag + "="))?.split("=")[1] ?? fallback);
const rounds = number("--rounds", 3),
  budget = number("--budget-ms", Infinity);
const broadband = args.includes("--broadband");
assert.ok(Number.isInteger(rounds) && rounds > 0 && budget > 0);
const median = (entries) => {
  const values = [...entries].sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
};

// Observe the running application from navigation start. A renderer flag alone
// can be set before the first draw. Wait for a nontransparent body pixel too.
function probe() {
  const observer = new MutationObserver(() => {
    if (
      !document.querySelector('#view[data-state="ready"] #gl') ||
      !document.querySelector("#snapshot:enabled")
    )
      return;
    observer.disconnect();
    const ready = performance.now();
    const car = document.querySelector("#gl"),
      probe = document.createElement("canvas");
    probe.width = probe.height = 1;
    const ctx = probe.getContext("2d", { willReadFrequently: true });
    function frame() {
      ctx.drawImage(car, Math.floor(car.width * 0.49), Math.floor(car.height * 0.56), 1, 1, 0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      if (a > 150 && r + g + b > 0) {
        window.firstCar = { readyMs: Math.round(ready), frameMs: Math.round(performance.now()) };
      } else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
  observer.observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-state", "disabled"],
  });
}

async function cold(browser, meta, round) {
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 } });
  try {
    if (broadband) {
      const client = await page.context().newCDPSession(page);
      await client.send("Network.enable");
      await client.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 40,
        downloadThroughput: 12500000,
        uploadThroughput: 2500000,
      });
    }
    const errors = [],
      requests = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (req) => {
      if (meshRequest.test(req.url())) requests.push(req.url());
    });
    await page.addInitScript(probe);
    const link = new URL(base);
    if (meta.model !== "modely-2025-premium") link.searchParams.set("vehicle", meta.model);
    assert.ok((await page.goto(link.href, { waitUntil: "commit", timeout: 60000 })).ok());
    await page.waitForFunction(
      () => window.firstCar || document.querySelector('#view[data-state="flat"]'),
      null,
      { timeout: 90000 },
    );
    const measurement = await page.evaluate(() => ({
      ...window.firstCar,
      vehicle: document.querySelector("#trim").value,
      ttfbMs: Math.round(performance.getEntriesByType("navigation")[0].responseStart),
      resources: performance.getEntriesByType("resource").map((r) => ({
        name: r.name,
        start: Math.round(r.startTime),
        end: Math.round(r.responseEnd),
        bytes: r.transferSize,
      })),
    }));
    assert.ok(measurement.frameMs > 0, "No rendered 3D frame for " + meta.model);
    assert.equal(measurement.vehicle, meta.model);
    assert.deepEqual(requests.sort(), packedURLs(base, meta).sort());
    await page.click('[data-view="side"]');
    assert.equal(await page.inputValue("#viewpreset"), "side");
    assert.deepEqual(errors, []);
    console.log(round, meta.model, measurement.frameMs + " ms", measurement.ttfbMs + " ms TTFB");
    return { round, ...measurement };
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
  const samples = [];
  try {
    const context = await browser.newContext();
    const catalog = await (await context.request.get(new URL("catalog.json", base).href)).json();
    await context.close();
    validateMeshCatalog(base, catalog);
    const order = Object.keys(catalog);
    order.unshift(...order.splice(order.indexOf("modely-2025-premium"), 1));
    for (let i = 1; i <= rounds; i++) {
      for (const slug of order) samples.push(await cold(browser, catalog[slug], i));
      order.reverse();
    }
    const medians = Object.fromEntries(
      order.map((slug) => [slug, median(samples.filter((s) => s.vehicle === slug).map((s) => s.frameMs))]),
    );
    const times = samples.map((s) => s.frameMs);
    console.table(medians);
    console.log(
      "Median",
      median(times),
      "ms, max",
      Math.max(...times),
      "ms, below 1 s",
      times.filter((ms) => ms < 1000).length,
      "of",
      times.length,
    );
    if (process.env.PAGES_EVIDENCE_DIR) {
      await mkdir(process.env.PAGES_EVIDENCE_DIR, { recursive: true });
      await writeFile(
        resolve(process.env.PAGES_EVIDENCE_DIR, "startup.json"),
        JSON.stringify(
          { url: base.href, chrome: browser.version(), rounds, broadband, medians, samples },
          null,
          2,
        ) + "\n",
      );
    }
    for (const [slug, ms] of Object.entries(medians))
      assert.ok(ms < budget, slug + " median " + ms + " ms exceeded the budget");
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
