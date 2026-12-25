// node tests/transfer_browser.cjs https://owner.github.io/repo/ [--all]
// --all covers each vehicle once as a source and once as a destination.
const assert = require("node:assert/strict");
const { mkdir, readFile } = require("node:fs/promises");
const { basename, resolve } = require("node:path");
const { chromium, request } = require("playwright-core");

const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/"), "Provide the site URL with a trailing slash");
const { TESLA_MESH_DIR, EDITOR_OUTPUT_DIR, PAGES_EVIDENCE_DIR } = process.env;
const cycle = [
  "modely-2025-premium",
  "cybertruck",
  "model3",
  "model3-2024-base",
  "model3-2024-performance",
  "models-2021",
  "models-2025-plaid",
  "modelx-2021",
  "modely",
  "modely-l",
  "modely-2025-base",
  "modely-2025-performance",
];

async function sample(page, meta) {
  const response = await page.request.get(new URL(meta.sample, base).href);
  assert.ok(response.ok(), response.url());
  return response.body();
}

async function ready(page, slug) {
  await page.waitForFunction(
    (key) =>
      document.querySelector("#trim")?.value === key &&
      document.querySelector('#view[data-state="ready"]') &&
      document.querySelector("#snapshot:enabled"),
    slug,
    { timeout: 90000 },
  );
  assert.equal(await page.inputValue("#model"), slug.split("-")[0]);
  const url = new URL(page.url());
  assert.equal(url.pathname, base.pathname);
  assert.equal(url.searchParams.get("vehicle") || "modely-2025-premium", slug);
}

async function click(page, selector) {
  await page.locator(selector).evaluate((el) => {
    if (el.closest("aside")) el.scrollIntoView({ block: "end" });
  });
  await page.click(selector);
}

async function loaded(page, previous) {
  await page.waitForFunction((old) => {
    const image = document.querySelector("#uv");
    return (
      image.src.startsWith("blob:") &&
      image.src !== old &&
      image.complete &&
      image.naturalWidth &&
      !document.querySelector("#result").hidden
    );
  }, previous);
  assert.match(await page.innerText("#fit"), /^Full mask · No spill(?: · Over 1 MB)?$/);
  assert.equal(await page.getAttribute("#checkTab", "aria-pressed"), "true");
  return page.getAttribute("#uv", "src");
}

// Decode the actual download and independent destination sample. The gallery
// image has the exact target alpha, but its artwork must not be the result.
async function verifyPixels(page, bytes, sampleBytes) {
  const stats = await page.evaluate(
    async ([output, expected]) => {
      const bitmap = (text) =>
        createImageBitmap(
          new Blob([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))], { type: "image/png" }),
        );
      const png = await bitmap(output),
        template = await bitmap(expected);
      const uv = document.querySelector("#uv");
      await uv.decode();
      const { width, height } = template;
      if (
        png.width !== width ||
        png.height !== height ||
        uv.naturalWidth !== width ||
        uv.naturalHeight !== height
      )
        throw new Error("Download, preview or target dimensions disagree");
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const read = (image) => {
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, width, height).data;
      };
      const result = read(png),
        mask = read(template),
        shown = read(uv);
      png.close();
      template.close();
      let mismatches = 0,
        opaque = 0,
        changed = 0,
        error = 0,
        min = 765,
        max = 0;
      for (let i = 0; i < result.length; i += 4) {
        const alpha = mask[i + 3];
        if (result[i + 3] !== alpha || shown[i + 3] !== alpha) mismatches++;
        if (alpha !== 255) continue;
        opaque++;
        const sum = result[i] + result[i + 1] + result[i + 2];
        min = Math.min(min, sum);
        max = Math.max(max, sum);
        if (result[i] !== mask[i] || result[i + 1] !== mask[i + 1] || result[i + 2] !== mask[i + 2])
          changed++;
        for (let c = 0; c < 3; c++) error += Math.abs(result[i + c] - shown[i + c]);
      }
      return { mismatches, opaque, changed, range: max - min, meanError: error / (3 * opaque) };
    },
    [bytes.toString("base64"), sampleBytes.toString("base64")],
  );
  assert.equal(stats.mismatches, 0, "Preview or downloaded PNG changed template alpha");
  assert.ok(stats.opaque > 100000 && stats.range > 20, "Empty or solid-color transfer");
  assert.ok(stats.changed > stats.opaque * 0.1, "Destination sample replaced the transferred art");
  // encodeWrap can reduce RGB precision while fitting the size budget.
  assert.ok(stats.meanError < 20, "Downloaded colors differ from the transferred map");
}

async function check(browser, catalog, source, target, phone) {
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1360, height: 850 },
    isMobile: phone,
    hasTouch: phone,
    acceptDownloads: true,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    if (TESLA_MESH_DIR) {
      await page.route(/\.glb(\?|$)/, (route) => {
        const file = basename(new URL(route.request().url()).pathname);
        if (!Object.hasOwn(catalog, basename(file, ".glb"))) return route.abort();
        return route.fulfill({
          path: resolve(TESLA_MESH_DIR, file),
          contentType: "model/gltf-binary",
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      });
    }
    const url = new URL(base);
    url.searchParams.set("vehicle", source);
    assert.ok((await page.goto(url.href)).ok(), url.href);
    await ready(page, source);
    const input = await sample(page, catalog[source]);
    const expected = await sample(page, catalog[target]);
    await click(page, "#checkTab");
    await page.setInputFiles("#upload", { name: source + ".png", mimeType: "image/png", buffer: input });
    const original = await loaded(page, null);
    assert.equal(await page.innerText("#filename"), source + ".png");
    await click(page, "#transfer");
    assert.equal(await page.locator("#destination option").count(), cycle.length - 1);
    assert.equal(await page.locator('#destination option[value="' + source + '"]').count(), 0);
    await page.selectOption("#destination", target);
    await click(page, "#applyConversion");
    await ready(page, target);
    await loaded(page, original);
    await page.waitForSelector("#remapInfo");
    const info = await page.innerText("#remapInfo");
    assert.match(info, /direct surface matches.*estimated/i);
    const estimate = Number(info.match(/(\d+(?:\.\d+)?)\s*%/)?.[1]);
    assert.ok(estimate > 0 && estimate <= 100, "Invalid estimated coverage: " + info);

    await click(page, '[data-view="side"]');
    await click(page, "#truecolor");
    assert.ok(
      await page.evaluate(async () => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const car = document.querySelector("#gl");
        const gl = car.getContext("webgl2") || car.getContext("webgl");
        if (!gl || gl.isContextLost()) return false;
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.drawImage(car, Math.floor(car.width * 0.41), Math.floor(car.height * 0.585), 1, 1, 0, 0, 1, 1);
        return ctx.getImageData(0, 0, 1, 1).data[3] > 240;
      }),
      "Expected the transferred vehicle in the WebGL framebuffer",
    );
    if (PAGES_EVIDENCE_DIR) {
      await page.locator("#remapInfo").scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(PAGES_EVIDENCE_DIR, "transfer-" + target + ".png") });
    }
    const [file] = await Promise.all([page.waitForEvent("download"), click(page, "#downloadRemap")]);
    const bytes = await readFile(await file.path());
    assert.equal(file.suggestedFilename(), target + ".png");
    assert.ok(bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")), "Missing PNG signature");
    assert.deepEqual(
      [bytes.readUInt32BE(16), bytes.readUInt32BE(20)],
      [catalog[target].width, catalog[target].height],
    );
    assert.ok(bytes.length <= 980000, "Oversize wrap: " + bytes.length);
    await verifyPixels(page, bytes, expected);
    if (EDITOR_OUTPUT_DIR) await file.saveAs(resolve(EDITOR_OUTPUT_DIR, "transfers", target + ".png"));
    assert.deepEqual(errors, []);
    console.log(
      "PASS transfer",
      source,
      "→",
      target,
      estimate + "% matched,",
      bytes.length,
      "bytes, exact alpha",
    );
  } catch (error) {
    console.error(source, target, errors, await page.locator("#status, #fit, #remapInfo").allTextContents());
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
    assert.deepEqual(Object.keys(catalog).sort(), [...cycle].sort());
  } finally {
    await api.dispose();
  }
  if (PAGES_EVIDENCE_DIR) await mkdir(PAGES_EVIDENCE_DIR, { recursive: true });
  if (EDITOR_OUTPUT_DIR) await mkdir(resolve(EDITOR_OUTPUT_DIR, "transfers"), { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const cases = process.argv.includes("--all") ? cycle.length : 2;
    for (let i = 0; i < cases; i++)
      await check(browser, catalog, cycle[i], cycle[(i + 1) % cycle.length], i === 1);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
