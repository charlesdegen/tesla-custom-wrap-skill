// node tests/alignment_browser.cjs URL/ [--all]
// Use separate PAGES_EVIDENCE_DIR paths for before/after runs. The proof sheets
// expose stretching and seam offsets for visual review at the same camera angles.
const assert = require("node:assert/strict");
const { mkdir, readFile, writeFile } = require("node:fs/promises");
const { basename, resolve } = require("node:path");
const { chromium } = require("playwright-core");

const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/"), "Provide the site URL with a trailing slash");
const { CHROME_BIN, TESLA_MESH_DIR, PAGES_EVIDENCE_DIR, EDITOR_OUTPUT_DIR } = process.env;
const output = EDITOR_OUTPUT_DIR || PAGES_EVIDENCE_DIR;
const modes = ["cover", "subject", "soft", "clear", "tile"];

// Keep the same source pixels on every car. Circles show changes in aspect,
// asymmetric stripes show flips and the crosshair locates the image center.
function drawGrid() {
  const c = document.createElement("canvas");
  const w = (c.width = 1536),
    h = (c.height = 768),
    step = 128;
  const ctx = c.getContext("2d");
  function circle(x, y, r, color, stroke) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.lineWidth = stroke;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      ctx.fillStyle = (x + y) % (step * 2) ? "#112946" : "#25476a";
      ctx.fillRect(x, y, step, step);
      ctx.fillStyle = "#edf7ff";
      ctx.fillRect(x, y, step, 4);
      ctx.fillRect(x, y, 4, step);
      circle(x + 64, y + 64, 44, x < w / 2 ? "#00eafa" : "#ff6930", 9);
    }
  }
  ctx.fillStyle = "#ffce26";
  ctx.fillRect(0, h / 2 - 7, w, 14);
  ctx.fillRect(w / 2 - 7, 0, 14, h);
  ctx.fillStyle = "#fc4063";
  ctx.fillRect(0, h / 4 - 6, w, 12);
  ctx.fillRect(0, h / 4 + 14, w, 5);
  ctx.fillRect((3 * w) / 4 - 6, 0, 12, h);
  circle(w / 2, h / 2, 48, "#091229", 22);
  circle(w / 2, h / 2, 48, "#ffffff", 12);
  circle(w / 2, h / 2, 12, "#ff2954", 12);
  return c.toDataURL().split(",")[1];
}

async function download(page, selector, width, height, path) {
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click(selector)]);
  const png = await readFile(await file.path());
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", selector);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], selector);
  if (path) await file.saveAs(path);
  return png;
}

// The site builder verifies the sample's alpha against the original template.
// Decode the actual download separately to catch clipping or resampling in export.
async function inspectWrap({ sample, data }) {
  const source = new Image(),
    result = new Image();
  source.src = sample;
  result.src = "data:image/png;base64," + data;
  await Promise.all([source.decode(), result.decode()]);
  const c = document.createElement("canvas");
  const w = (c.width = result.naturalWidth),
    h = (c.height = result.naturalHeight);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  const pixels = (image) => {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, w, h).data;
  };
  const expected = pixels(source),
    actual = pixels(result);
  let mismatch = 0,
    cyan = 0,
    orange = 0;
  for (let i = 0; i < actual.length; i += 4) {
    if (actual[i + 3] !== expected[i + 3]) mismatch++;
    if (actual[i + 3] !== 255) continue;
    if (actual[i] < 50 && actual[i + 1] > 190 && actual[i + 2] > 190) cyan++;
    if (actual[i] > 210 && actual[i + 1] < 140 && actual[i + 2] < 80) orange++;
  }
  return { mismatch, cyan, orange };
}

async function review(page, label) {
  await page.click("#sixViews");
  await page.waitForSelector("#proofDialog[open] #proofGrid canvas");
  const hashes = await page.locator("#proofGrid canvas").evaluateAll(async (canvases) =>
    Promise.all(
      canvases.map(async (c) => {
        const rgba = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        return [...new Uint8Array(await crypto.subtle.digest("SHA-256", rgba))].join(",");
      }),
    ),
  );
  assert.equal(hashes.length, 6, label);
  assert.equal(new Set(hashes).size, 6, label + " duplicated views");
  await download(
    page,
    "#saveProof",
    1992,
    2202,
    PAGES_EVIDENCE_DIR && resolve(PAGES_EVIDENCE_DIR, label + "-proof.png"),
  );
  await page.click("#proofDialog .closeDialog[aria-label=Close]");
  return hashes;
}

async function vehicle(page, slug, meta, grid) {
  assert.match(slug, /^[a-z0-9-]+$/);
  const url = new URL(base);
  url.searchParams.set("vehicle", slug);
  assert.ok((await page.goto(url.href)).ok(), url.href);
  await page.waitForSelector("#snapshot:enabled", { timeout: 90000 });
  assert.equal(await page.inputValue("#trim"), slug);
  await page.click("#createTab");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#addArt")]);
  await chooser.setFiles({ name: "alignment.png", mimeType: "image/png", buffer: grid });
  await page.waitForSelector("#downloadWrap:enabled");
  assert.equal(await page.inputValue("#layout"), "mural");
  assert.equal(await page.inputValue("#muralEdges"), "seamless");
  await page.selectOption("#muralEdges", "reflect");
  assert.equal(await page.inputValue("#muralPanel"), "all");
  let lastWrap, lastProof;
  for (const mode of modes) {
    const label = slug + "-" + mode;
    if (mode === "cover" || mode === "subject") {
      const button = "#" + mode + "Fit";
      await page.click(button);
      assert.equal(await page.getAttribute(button, "aria-pressed"), "true", label);
      assert.equal(await page.inputValue("#muralEdges"), "reflect");
    } else if (mode === "tile") {
      await page.selectOption("#layout", "tile");
      await page.fill("#scale", "36");
      await page.fill("#rotate", "27");
    } else {
      await page.selectOption("#muralEdges", mode);
    }
    const png = await download(
      page,
      "#downloadWrap",
      meta.width,
      meta.height,
      output && resolve(output, mode, slug + ".png"),
    );
    assert.ok(png.length <= 980000, label + " too large");
    const { mismatch, cyan, orange } = await page.evaluate(inspectWrap, {
      sample: meta.sample,
      data: png.toString("base64"),
    });
    assert.equal(mismatch, 0, label + " alpha mismatches");
    assert.ok(cyan > 100 && orange > 100, label + " missing diagnostic rings");
    const proof = await review(page, label);
    if (lastWrap) {
      assert.ok(!lastWrap.equals(png), label + " unchanged export");
      assert.notDeepEqual(proof, lastProof, label + " unchanged views");
    }
    lastWrap = png;
    lastProof = proof;
    console.log("PASS", label, png.length, "bytes · native alpha · six distinct views");
  }
}

async function main() {
  if (PAGES_EVIDENCE_DIR) await mkdir(PAGES_EVIDENCE_DIR, { recursive: true });
  if (output) for (const mode of modes) await mkdir(resolve(output, mode), { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 960 },
      serviceWorkers: "block",
      acceptDownloads: true,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const response = await page.request.get(new URL("catalog.json", base).href);
    assert.ok(response.ok(), "Missing catalog");
    const catalog = await response.json();
    assert.equal(Object.keys(catalog).length, 12);
    if (TESLA_MESH_DIR) {
      const meshes = new Set(Object.values(catalog).flatMap((meta) => meta.urls));
      await page.route(/\.glb(?:\?|$)/, (route) => {
        const url = route.request().url();
        if (!meshes.has(url)) return route.abort();
        return route.fulfill({
          path: resolve(TESLA_MESH_DIR, basename(new URL(url).pathname)),
          contentType: "model/gltf-binary",
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      });
    }
    const grid = Buffer.from(await page.evaluate(drawGrid), "base64");
    if (PAGES_EVIDENCE_DIR) await writeFile(resolve(PAGES_EVIDENCE_DIR, "alignment.png"), grid);
    const slugs = process.argv.includes("--all")
      ? Object.keys(catalog)
      : ["modely-2025-premium", "cybertruck"];
    for (const slug of slugs) {
      await vehicle(page, slug, catalog[slug], grid);
      assert.deepEqual(errors, [], slug);
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
