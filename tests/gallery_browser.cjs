// node tests/gallery_browser.cjs STUDIO_URL/ [--all]
// Verify the independent, model-free gallery using real browser downloads.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { mkdir, readFile } = require("node:fs/promises");
const { basename, resolve } = require("node:path");
const { chromium } = require("playwright-core");

const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/"), "Provide the Studio URL with a trailing slash");
const gallery = new URL("gallery/", base);
const views = ["iso", "side", "right", "front", "rear", "top"];
const { CHROME_BIN, PAGES_EVIDENCE_DIR } = process.env;
const all = process.argv.includes("--all");

function checkPath(href, expected) {
  const url = new URL(href);
  assert.equal(url.origin + url.pathname, new URL(expected, gallery).href);
  return url.searchParams;
}

async function capture(page, name) {
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    name + " overflow",
  );
  if (PAGES_EVIDENCE_DIR) {
    await page.screenshot({ path: resolve(PAGES_EVIDENCE_DIR, name + ".png"), fullPage: true });
  }
}

async function download(page, selector, expected, bytes) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.click(selector)]);
  try {
    checkPath(file.url(), expected);
    if (selector === "#png") assert.ok(file.suggestedFilename().endsWith("-" + basename(expected)));
    else assert.equal(file.suggestedFilename(), basename(expected));
    const data = await readFile(await file.path());
    assert.equal(data.length, bytes, expected);
    if (selector === "#png") assert.match(file.suggestedFilename(), /^[A-Za-z0-9 _-]{1,26}\.png$/);
    return data;
  } finally {
    await file.delete();
  }
}

async function selection(page, slug, design) {
  const { id, stem } = design;
  const snapshot = await page.evaluate(async () => {
    const buttons = [...document.querySelectorAll("#views button[data-view]")];
    const images = buttons.map((b) => b.querySelector("img"));
    await Promise.all(images.map((img) => img.decode()));
    const links = ["png", "pack", "allWraps"].map((key) => document.getElementById(key));
    return {
      vehicle: document.querySelector("#model").value,
      design: document.querySelector("#design").value,
      views: buttons.map((b) => b.dataset.view),
      sources: images.map((img) => img.currentSrc),
      visible: images.every((img) => img.naturalWidth && img.getBoundingClientRect().width),
      studio: document.querySelector("#studio").href,
      files: links.map((a) => a.href),
      downloadable: links.every((a) => a.hasAttribute("download")),
    };
  });
  assert.deepEqual([snapshot.vehicle, snapshot.design], [slug, id]);
  assert.deepEqual(snapshot.views, views);
  assert.ok(snapshot.visible, slug + "/" + id);
  snapshot.sources.forEach((src, i) => checkPath(src, slug + "/" + id + "-" + views[i] + ".jpg"));
  assert.ok(snapshot.downloadable);
  checkPath(snapshot.files[0], slug + "/" + stem + ".png");
  checkPath(snapshot.files[1], slug + "/Wraps-" + slug + ".zip");
  checkPath(snapshot.files[2], "Tesla-Gallery.zip");
  const editor = checkPath(snapshot.studio, base.href);
  assert.equal(editor.get("vehicle"), slug);
  assert.equal(editor.get("design"), id);
}

async function lightbox(page, slug, id) {
  const zoom = page.locator("#zoom");
  const check = async (view) => {
    const src = await zoom.locator("img").evaluate(async (img) => {
      await img.decode();
      return img.currentSrc;
    });
    checkPath(src, slug + "/" + id + "-" + view + ".jpg");
  };
  await page.click('#views [data-view="iso"]');
  await zoom.waitFor({ state: "visible" });
  await check("iso");
  await page.click("#nextView");
  await check("side");
  await page.keyboard.press("ArrowRight");
  await check("right");
  await page.keyboard.press("ArrowLeft");
  await check("side");
  await page.keyboard.press("Escape");
  await zoom.waitFor({ state: "hidden" });
}

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" });
  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (req) => {
    if (/\.(glb|onnx|wasm|safetensors)$/i.test(new URL(req.url()).pathname)) errors.push(req.url());
  });
  const response = await page.request.get(new URL("manifest.json", gallery).href);
  assert.ok(response.ok(), response.url());
  const { vehicles, designs } = await response.json();
  const slugs = Object.keys(vehicles);
  assert.equal(slugs.length, 12);
  assert.equal(designs.length, 15);
  const open = async (query) => {
    await page.goto(new URL(query, gallery).href);
    await page.waitForSelector("#views button[data-view=top] img");
    checkPath(page.url(), "./");
    assert.ok(await page.title());
  };
  await open("?vehicle=unknown&design=unknown");
  await selection(
    page,
    "cybertruck",
    designs.find((d) => d.id === "spacex-mechazilla"),
  );
  for (const [selector, ids] of [
    ["#model", slugs],
    ["#design", designs.map((d) => d.id)],
  ]) {
    const options = await page.locator(selector).evaluate((s) => [...s.options].map((o) => o.value));
    assert.deepEqual(options.sort(), ids.slice().sort());
  }
  assert.ok(await page.isVisible("#fallback"));
  await open("./");
  assert.ok(await page.isHidden("#fallback"));
  await page.click("#nextDesign");
  assert.notEqual(await page.inputValue("#design"), "spacex-mechazilla");
  await page.click("#prevDesign");
  await selection(
    page,
    "cybertruck",
    designs.find((d) => d.id === "spacex-mechazilla"),
  );
  await capture(page, "gallery-desktop");
  await lightbox(page, "cybertruck", "spacex-mechazilla");

  const chosen = "model3-2024-performance";
  const chicane = designs.find((d) => d.id === "chicane");
  await page.selectOption("#model", chosen);
  await page.selectOption("#design", chicane.id);
  const link = checkPath(page.url(), "./");
  assert.equal(link.get("vehicle"), chosen);
  assert.equal(link.get("design"), chicane.id);
  await page.setViewportSize({ width: 390, height: 844 });
  await open("?" + link);
  await selection(page, chosen, chicane);
  await capture(page, "gallery-mobile");
  await lightbox(page, chosen, chicane.id);
  const zip = await download(page, "#pack", chosen + "/Wraps-" + chosen + ".zip", vehicles[chosen].bytes);
  assert.equal(zip.readUInt32LE(), 0x04034b50);

  const seen = new Set(),
    filenames = new Set();
  for (const slug of all ? slugs : [chosen]) {
    await page.selectOption("#model", slug);
    const { width, height } = vehicles[slug];
    for (const design of all ? designs : [chicane]) {
      // Pace real clicks so Chromium does not discard rapid-fire downloads.
      if (all) await new Promise((resolve) => setTimeout(resolve, 320));
      await page.selectOption("#design", design.id);
      await selection(page, slug, design);
      const path = slug + "/" + design.stem + ".png";
      const name = await page.getAttribute("#png", "download");
      assert.ok(!filenames.has(name), "Duplicate filename " + name);
      filenames.add(name);
      const png = await download(page, "#png", path, design.bytes[slug]);
      assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", path);
      assert.ok(png.length <= 980000, path);
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], path);
      const hash = createHash("sha256").update(png).digest("hex");
      assert.ok(!seen.has(hash), "Duplicate download " + path);
      seen.add(hash);
      assert.deepEqual(errors, []);
    }
    console.log("PASS", slug, all ? designs.length : 1, "designs");
  }
  assert.equal(seen.size, all ? 180 : 1);
  console.log("PASS", seen.size, "unique PNG downloads,", seen.size * views.length, "decoded previews");
}

async function main() {
  if (PAGES_EVIDENCE_DIR) await mkdir(PAGES_EVIDENCE_DIR, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME_BIN });
  try {
    await run(browser);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
