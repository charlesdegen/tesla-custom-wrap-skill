// node tests/editor_browser.cjs https://owner.github.io/repo/ [--all]
// Set EDITOR_OUTPUT_DIR to retain one real download per vehicle for mask validation.
const assert = require("node:assert/strict");
const { mkdir, readFile } = require("node:fs/promises");
const { basename, resolve } = require("node:path");
const { chromium, request } = require("playwright-core");

const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/"), "Provide the site URL with a trailing slash");
const { TESLA_MESH_DIR, EDITOR_OUTPUT_DIR, PAGES_EVIDENCE_DIR } = process.env;
const door = 0.41,
  destination = 0.59,
  row = 0.585;

async function artwork(page, type, noise = false) {
  const mimeType = "image/" + type;
  const data = await page.evaluate(
    ({ mimeType, noise }) => {
      const el = document.createElement("canvas");
      el.width = noise ? 1600 : 480;
      el.height = noise ? 1600 : 240;
      const ctx = el.getContext("2d");
      if (noise) {
        // Deterministic photographic-size input with little spatial redundancy.
        const image = ctx.createImageData(el.width, el.height);
        let seed = 27;
        for (let i = 0; i < image.data.length; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          image.data[i] = i % 4 === 3 ? 255 : seed >>> 24;
        }
        ctx.putImageData(image, 0, 0);
      } else {
        ctx.fillStyle = "#ff1248";
        ctx.fillRect(0, 0, 180, 240);
        ctx.fillStyle = "#ffe906";
        ctx.fillRect(180, 0, 120, 240);
        ctx.fillStyle = "#00eeff";
        ctx.fillRect(300, 0, 180, 240);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(18, 18, 72, 32);
      }
      return el.toDataURL(mimeType, 0.97).split(",")[1];
    },
    { mimeType, noise },
  );
  const buffer = Buffer.from(data, "base64");
  if (noise) assert.ok(buffer.length > 1048576);
  const name = (noise ? "noise." : "private.") + type;
  await page.setInputFiles("#artFile", { name, mimeType, buffer });
  await page.locator("#artName").filter({ hasText: name }).waitFor();
  await page.waitForSelector("#downloadWrap:enabled");
}

// Read the WebGL surface, not a DOM status or the artwork preview. Average over a
// narrow strip so small differences in seams, curvature and antialiasing are OK.
async function rendered(page, center, { reversed = false, maxWidth = 1, moved = false } = {}) {
  const deadline = Date.now() + 15000;
  let bands;
  do {
    bands = await page.evaluate(
      async ({ row, door }) => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const gl = document.querySelector("#gl");
        const ctx = document.createElement("canvas").getContext("2d");
        const w = (ctx.canvas.width = gl.width);
        const h = (ctx.canvas.height = 7);
        ctx.drawImage(gl, 0, Math.floor(gl.height * row) - 3, w, h, 0, 0, w, h);
        const pixels = ctx.getImageData(0, 0, w, h).data;
        let red = 0,
          cyan = 0,
          yellow = 0,
          oldBase = 0,
          rX = 0,
          cX = 0,
          yX = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          const x = ((i / 4) % w) / w;
          const r = pixels[i],
            g = pixels[i + 1],
            b = pixels[i + 2];
          if (r > 220 && g < 60 && b < 115) {
            red++;
            rX += x;
          }
          if (r < 48 && g > 195 && b > 210) {
            cyan++;
            cX += x;
          }
          if (r > 220 && g > 195 && b < 52) {
            yellow++;
            yX += x;
          }
          if (Math.abs(x - door) < 0.015 && Math.abs(r - 53) + Math.abs(g - 35) + Math.abs(b - 105) < 25)
            oldBase++;
        }
        return {
          red: rX / red,
          cyan: cX / cyan,
          yellow: yX / yellow,
          width: (red + cyan + yellow) / (w * h),
          oldBase,
        };
      },
      { row, door },
    );
    const left = reversed ? bands.cyan : bands.red;
    const right = reversed ? bands.red : bands.cyan;
    if (
      left < bands.yellow &&
      bands.yellow < right &&
      Math.abs(bands.yellow - center) < 0.025 &&
      bands.width > 0.035 &&
      bands.width < maxWidth &&
      (!moved || bands.oldBase > 5)
    )
      return bands.width;
  } while (Date.now() < deadline);
  assert.fail("Wrong artwork at x=" + center + " (reversed=" + reversed + "): " + JSON.stringify(bands));
}

async function click(page, selector) {
  const target = page.locator(selector);
  // On phones the preview stays fixed over the top of the scrolling sidebar.
  await target.evaluate((el) => {
    if (el.closest("aside")) el.scrollIntoView({ block: "end" });
  });
  await target.click();
}

async function moveArt(page, phone) {
  await click(page, "#moveArt");
  const canvas = page.locator("#gl");
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const x = (fraction) => box.x + box.width * fraction;
  const y = box.y + box.height * row;
  if (phone) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, fraction) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: fraction ? [{ x: x(fraction), y }] : [],
      });
    await touch("touchStart", door);
    await touch("touchMove", 0.5);
    await touch("touchMove", destination);
    await touch("touchEnd");
    await cdp.detach();
  } else {
    await page.mouse.move(x(door), y);
    await page.mouse.down();
    await page.mouse.move(x(destination), y, { steps: 5 });
    await page.mouse.up();
  }
  await rendered(page, destination, { moved: true });
  if (!phone) {
    const before = await page.inputValue("#scale");
    await page.mouse.wheel(0, -120);
    await page.waitForFunction((value) => document.querySelector("#scale").value !== value, before);
  }
}

async function download(page, meta, point) {
  const [file] = await Promise.all([page.waitForEvent("download"), click(page, "#downloadWrap")]);
  const image = await readFile(await file.path());
  assert.match(file.suggestedFilename(), /^[a-zA-Z0-9 _-]{1,26}\.png$/);
  assert.ok(image.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")));
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [meta.width, meta.height]);
  assert.ok(image.length <= 980000, "Oversize wrap: " + image.length);
  if (point) {
    // A yellow pixel on the car must still be yellow at the picked UV in the
    // exported PNG. This also catches accidentally exporting the preview.
    const pixel = await page.evaluate(
      async ({ data, point }) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.drawImage(bitmap, point[0], point[1], 1, 1, 0, 0, 1, 1);
        bitmap.close();
        return Array.from(ctx.getImageData(0, 0, 1, 1).data);
      },
      { data: image.toString("base64"), point },
    );
    const [r, g, b, a] = pixel;
    assert.ok(r > 220 && g > 195 && b < 52 && a > 240, "Wrong export pixel at " + point + ": " + pixel);
    if (EDITOR_OUTPUT_DIR) await file.saveAs(resolve(EDITOR_OUTPUT_DIR, meta.model + ".png"));
  } else if (EDITOR_OUTPUT_DIR) {
    await file.saveAs(resolve(EDITOR_OUTPUT_DIR, "noise.png"));
  }
  return image.length;
}

async function check(browser, catalog, slug, mode) {
  const phone = mode === "mobile";
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1360, height: 850 },
    isMobile: phone,
    hasTouch: phone,
  });
  const errors = [],
    requests = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (message) => {
    if (message.type() === "error") console.warn("Console", slug, message.text().slice(0, 180));
  });
  try {
    if (TESLA_MESH_DIR) {
      await page.route(/\.glb(\?|$)/, (route) => {
        const name = basename(new URL(route.request().url()).pathname);
        if (!Object.hasOwn(catalog, basename(name, ".glb"))) return route.abort();
        return route.fulfill({
          path: resolve(TESLA_MESH_DIR, name),
          contentType: "model/gltf-binary",
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      });
    }
    const url = new URL(base);
    url.searchParams.set("vehicle", slug);
    assert.ok((await page.goto(url.href)).ok(), url.href);
    assert.match(await page.title(), /Wrap Studio/);
    assert.equal(new URL(page.url()).pathname, base.pathname);
    await page.waitForSelector("#snapshot:enabled", { timeout: 90000 });
    assert.equal(await page.inputValue("#trim"), slug);
    assert.equal(await page.inputValue("#model"), slug.split("-")[0]);
    await click(page, "#createTab");
    await click(page, '[data-view="side"]');
    page.on("request", (req) => {
      if (/^https?:/.test(req.url())) requests.push(req.method() + " " + req.url());
    });
    page.on("websocket", (socket) => requests.push(socket.url()));

    await artwork(page, phone ? "jpeg" : mode === "direct" ? "webp" : "png");
    assert.equal(await page.inputValue("#layout"), "mural");
    assert.equal(await page.inputValue("#muralEdges"), "seamless");
    await page.selectOption("#layout", "single");
    if (!(await page.isChecked("#truecolor"))) await click(page, "#truecolor");
    await page.fill("#baseColor", "#352369");
    await page.fill("#scale", "30");
    const initial = await rendered(page, door);
    await page.fill("#scale", "14");
    await rendered(page, door, { maxWidth: initial * 0.75 });
    await moveArt(page, phone);
    await page.fill("#scale", "30");
    await page.fill("#rotate", "180");
    await rendered(page, destination, { reversed: true });
    await page.fill("#rotate", "0");
    await rendered(page, destination);
    await click(page, "#orbit");
    const canvas = page.locator("#gl");
    const box = await canvas.boundingBox();
    const position = { x: box.width * destination, y: box.height * row };
    if (phone) await canvas.tap({ position });
    else await canvas.hover({ position });
    await page.waitForFunction(() => /x\s*\d+.*y\s*\d+/i.test(document.querySelector("#coords").textContent));
    const point = (await page.textContent("#coords")).match(/\d+/g).slice(0, 2).map(Number);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), page.viewportSize().width);
    if (PAGES_EVIDENCE_DIR && mode !== "direct") {
      await page.evaluate(() => {
        if (window.innerWidth > 840) document.querySelector("aside").scrollTop = 0;
        else document.querySelector("#downloadWrap").scrollIntoView({ block: "end" });
      });
      await page.screenshot({ path: resolve(PAGES_EVIDENCE_DIR, "editor-" + mode + ".png") });
    }
    if (mode === "desktop") await click(page, "#grid");
    const bytes = await download(page, catalog[slug], point);
    if (mode === "desktop") {
      await click(page, "#grid");
      await page.selectOption("#layout", "copy");
      await click(page, '[data-view="right"]');
      await rendered(page, door);
      await page.selectOption("#layout", "mirror");
      await rendered(page, door, { reversed: true });
      await click(page, "#undo");
      await rendered(page, door);
      await click(page, "#redo");
      await rendered(page, door, { reversed: true });
      await click(page, '[data-view="side"]');
      await artwork(page, "jpeg", true);
      await page.selectOption("#layout", "tile");
      await page.fill("#scale", "100");
      const raw = await page.evaluate(async () => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const map = document.querySelector("#designMap");
        const blob = await new Promise((done) => map.toBlob(done, "image/png"));
        return blob.size;
      });
      assert.ok(raw > 980000, "Noise fixture must exercise the compression path");
      const noisy = await download(page, catalog[slug]);
      assert.ok(noisy > bytes, "High-entropy input exported a stale or empty design");
      console.log("PASS high-entropy image", raw, "to", noisy, "bytes");
    }
    assert.deepEqual(requests, [], "Network activity while editing a private image");
    assert.deepEqual(errors, []);
    console.log("PASS editor", mode, slug, bytes, "bytes");
  } catch (error) {
    console.error(mode, slug, errors, await page.locator("#status, #editStatus").allTextContents());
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
    for (const [slug, meta] of Object.entries(catalog)) {
      assert.match(slug, /^[a-z0-9-]+$/);
      assert.equal(meta.model, slug);
    }
  } finally {
    await api.dispose();
  }
  for (const dir of [PAGES_EVIDENCE_DIR, EDITOR_OUTPUT_DIR]) if (dir) await mkdir(dir, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const cases = new Map([
      ["modely-2025-premium", "desktop"],
      ["cybertruck", "mobile"],
    ]);
    if (process.argv.includes("--all")) {
      for (const slug of Object.keys(catalog)) if (!cases.has(slug)) cases.set(slug, "direct");
    }
    for (const [slug, mode] of cases) await check(browser, catalog, slug, mode);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
