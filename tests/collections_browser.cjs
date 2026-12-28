// node tests/collections_browser.cjs URL/ [--sample | --all] [--race] [--nhl]
// Smoke: two trims × five groups. --sample: all trims × five groups.
// --all: 12 × 134 real editor downloads. For either twelve-trim run, follow with
// node tests/export_pairs.mjs --full-body "$EDITOR_OUTPUT_DIR"/*
// and tests/editor_exports.py --all --studio for each output folder.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { mkdir, readFile, writeFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { chromium } = require("playwright-core");
const { hostedMeshes } = require("./mesh_routes.cjs");

const base = new URL(process.argv[2]);
assert.ok(base.pathname.endsWith("/") && !base.search, "Supply the studio root with a trailing slash");
const { CHROME_BIN, EDITOR_OUTPUT_DIR, PAGES_EVIDENCE_DIR } = process.env;
const all = process.argv.includes("--all");
const hockey = process.argv.includes("--nhl");
const race = process.argv.includes("--race");
const edition = race ? "race" : "signature";
const counts = { MLB: 30, NBA: 30, NFL: 32, NHL: 32, Tech: 10 };
const examples = ["mlb-yankees", "nba-lakers", "nfl-49ers", "nhl-bruins", "tech-nvidia"];
const linkedDesign = hockey ? "nhl-bruins" : "mlb-yankees";
const first = "modely-2025-premium";
const tab = (group) => `#galleryDialog [data-collection="${group}"]`;
const card = (id) => `#collectionGrid [data-id="${id}"]`;

async function capture(page, name) {
  if (PAGES_EVIDENCE_DIR) await page.screenshot({ path: resolve(PAGES_EVIDENCE_DIR, name + ".png") });
}

// Keep sustained automated downloads below Chrome's burst limit. The exporter
// can finish ten small PNGs in under a second on an accelerated desktop.
let nextDownload = 0;
async function download(page, selector) {
  // On phones the sticky WebGL preview covers the top half of the sidebar.
  if (selector === "#downloadWrap" && page.viewportSize().width < 840)
    await page.locator(selector).evaluate((el) => el.scrollIntoView({ block: "end" }));
  const delay = nextDownload - performance.now();
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click(selector)]);
  nextDownload = performance.now() + 160;
  try {
    return await readFile(await file.path());
  } finally {
    await file.delete();
  }
}

async function mapHash(page) {
  return page.locator("#designMap").evaluate(async (canvas) => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const rgba = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", rgba))).join(",");
  });
}

async function roundTrip(page, slug, id) {
  const before = await mapHash(page);
  await page.click("#projects");
  const buffer = await download(page, "#saveProject");
  const project = JSON.parse(buffer);
  assert.equal(project.vehicle, slug);
  assert.equal(project.layers.length, 1);
  const [layer] = project.layers;
  assert.equal(layer.kind, "pattern");
  assert.deepEqual(layer.recipe, { style: "livery-v2", id, ...(race && { edition }) });
  await page.click("#projectDialog .closeDialog");
  await page.selectOption("#muralPanel", "sides");
  assert.notEqual(await mapHash(page), before, id + " has no artwork beyond the sides");
  await page.click("#projects");
  await page.setInputFiles("#projectFile", { name: "team.wrap.json", mimeType: "application/json", buffer });
  await page.locator("#projectDialog").waitFor({ state: "hidden" });
  assert.equal(await mapHash(page), before, id + " changed on project reload");
  return project;
}

async function legacyProject(page, project) {
  const upload = async (doc) => {
    await page.click("#projects");
    await page.setInputFiles("#projectFile", {
      name: "team.wrap.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(doc)),
    });
    await page.locator("#projectDialog").waitFor({ state: "hidden" });
  };
  const current = await mapHash(page);
  const old = structuredClone(project);
  old.layers[0].recipe.style = "livery-v1";
  old.baseColor = "#0C2340"; // Original Yankees project before the palette update.
  await upload(old);
  assert.notEqual(await mapHash(page), current);
  const png = await download(page, "#downloadWrap");
  if (PAGES_EVIDENCE_DIR) await writeFile(resolve(PAGES_EVIDENCE_DIR, project.vehicle + "-legacy.png"), png);
  await page.click("#projects");
  const saved = JSON.parse(await download(page, "#saveProject"));
  assert.deepEqual(saved.layers[0].recipe, old.layers[0].recipe);
  await page.click("#projectDialog .closeDialog");
  await upload(project);
  assert.equal(await mapHash(page), current);
}

async function views(page, slug) {
  const frames = new Set();
  for (const angle of ["iso", "front", "rear", "top", "right", "side"]) {
    await page.click(`#angles [data-view="${angle}"]`);
    assert.equal(await page.inputValue("#viewpreset"), angle);
    const frame = await page.locator("#gl").evaluate(async (el) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const gl = el.getContext("webgl2") || el.getContext("webgl");
      if (!gl || gl.isContextLost() || gl.getError()) throw Error("WebGL error");
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(el, 0, 0, 128, 72);
      const pixels = ctx.getImageData(0, 0, 128, 72).data;
      let painted = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 200) painted++;
      if (painted < 90) throw Error("Empty vehicle frame");
      return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", pixels))).join(",");
    });
    frames.add(frame);
  }
  assert.equal(frames.size, 6, slug + " has duplicate camera views");
}

async function browse(page, records, mobile) {
  await page.click("#gallery");
  const visible = page.locator("#collectionGrid [data-id]:visible");
  for (const [group, count] of Object.entries(counts)) {
    await page.click(tab(group));
    await visible.nth(count - 1).waitFor();
    await page.waitForFunction(
      (n) => document.querySelectorAll('#collectionGrid [data-mark="ready"]').length === n,
      count,
      { timeout: 60000 },
    );
    assert.equal(await page.locator("#collectionGrid .teamColors i").count(), 3 * count);
    const expected = records.filter((r) => r.group === group).map((r) => r.id);
    const shown = await visible.evaluateAll((buttons) => buttons.map((b) => b.dataset.id));
    assert.deepEqual(shown.sort(), expected.sort(), group + " catalog mismatch");
    assert.ok(
      await page
        .locator("#galleryDialog")
        .evaluate(
          (el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth,
        ),
      group + " horizontal overflow",
    );
    if (group === "NHL") {
      await capture(page, mobile ? "gallery-phone" : "gallery-desktop");
      await page.fill("#collectionSearch", "Montreal");
      assert.equal(await visible.count(), 1);
      assert.equal(await visible.first().getAttribute("data-id"), "nhl-canadiens");
    }
  }
  // A click followed immediately by switching groups must cancel the pending remix.
  await page.evaluate(
    ([design, filter]) => {
      document.querySelector(design).click();
      document.querySelector(filter).click();
    },
    [card("tech-nvidia"), tab("NFL")],
  );
  await visible.nth(counts.NFL - 1).waitFor();
  assert.equal(await page.textContent("#artName"), hockey ? "Boston Bruins" : "New York Yankees");
  await page.click(tab("Tech"));
  await visible.nth(counts.Tech - 1).waitFor();
  await page.fill("#collectionSearch", "nViDiA");
  await page.locator(card("tech-nvidia")).waitFor();
  await visible.nth(1).waitFor({ state: "hidden" });
  assert.equal(await visible.count(), 1);
  assert.equal(await page.getAttribute('[data-edition="' + edition + '"]', "aria-pressed"), "true");
  const preview = async () =>
    page.locator(card("tech-nvidia") + '[data-mark="ready"] canvas').evaluate((el) => el.toDataURL());
  const thumbnail = await preview();
  await page.click('[data-edition="' + (race ? "signature" : "race") + '"]');
  assert.notEqual(await preview(), thumbnail);
  assert.equal(await visible.count(), 1);
  await page.click('[data-edition="' + edition + '"]');
  assert.equal(await preview(), thumbnail);
  await page.fill("#collectionSearch", "zzzz-no-match");
  await visible.first().waitFor({ state: "hidden" });
  await page.fill("#collectionSearch", "");
  await visible.nth(counts.Tech - 1).waitFor();
  await page.click(card("tech-nvidia"));
  await page.locator("#galleryDialog").waitFor({ state: "hidden" });
  assert.equal(await page.textContent("#artName"), "NVIDIA");
  await capture(page, mobile ? "tech-phone" : "tech-desktop");
}

async function activate(page, { id, group }) {
  // Keep the real card handlers and download path. Skip scrolling every offscreen
  // card into view during the matrix. browse() separately exercises pointer input.
  const button = card(id);
  await page.evaluate((selector) => {
    document.getElementById("gallery").click();
    const tab = document.querySelector(selector);
    if (tab.getAttribute("aria-pressed") !== "true") tab.click();
  }, tab(group));
  await page.locator(button).evaluate((el) => {
    if (!el.getClientRects().length) throw Error("Selected collection card is hidden");
    el.click();
  });
  await page.locator("#galleryDialog").waitFor({ state: "hidden" });
}

function selected(records) {
  return records.filter((r) => (!hockey || r.group === "NHL") && (all || examples.includes(r.id)));
}

async function exercise(browser, catalog, records, slugs) {
  const start = slugs[0];
  const mobile = start === "cybertruck";
  const entries = selected(records);
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 850 },
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: "block",
  });
  const errors = [],
    results = [];
  let label = start;
  try {
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    await hostedMeshes(page, base, catalog, errors);
    const link = new URL(`?vehicle=${start}&design=${linkedDesign}`, base);
    if (race) link.searchParams.set("edition", "race");
    await page.goto(link.href, { timeout: 90000 });
    await page.waitForSelector("#downloadWrap:enabled", { timeout: 90000 });
    assert.match(await page.title(), /Wrap Studio/);
    assert.equal(await page.textContent("#artName"), hockey ? "Boston Bruins" : "New York Yankees");
    for (const id of ["#downloads", "#galleryDownloads"])
      assert.equal(
        new URL(await page.getAttribute(id, "href"), base).href,
        new URL("gallery/" + link.search, base).href,
      );
    const linked = await mapHash(page);
    await browse(page, records, mobile);
    for (const slug of slugs) {
      const model = slug.split("-")[0];
      if ((await page.inputValue("#model")) !== model) await page.selectOption("#model", model);
      if ((await page.inputValue("#trim")) !== slug) await page.selectOption("#trim", slug);
      await page.waitForSelector('#view[data-state="ready"] #gl', { timeout: 90000 });
      const seen = new Set();
      for (const entry of entries) {
        const { id, name } = entry;
        label = slug + "/" + id;
        await activate(page, entry);
        assert.equal(new URL(page.url()).searchParams.get("edition"), race ? "race" : null);
        assert.equal(
          await page.getAttribute("#downloads", "href"),
          "./gallery/" + new URL(page.url()).search,
        );
        const state = await page.evaluate(() => {
          const $ = (id) => document.getElementById(id);
          return [
            $("trim").value,
            $("artName").textContent,
            $("layers").childElementCount,
            $("layout").value,
            $("muralPanel").value,
            $("muralEdges").value,
            $("viewpreset").value,
            !$("moveArt").disabled && !$("downloadWrap").disabled,
          ];
        });
        assert.deepEqual(state, [slug, name, 1, "mural", "all", "seamless", "side", true], label);
        if (id === linkedDesign) {
          if (slug === start) assert.equal(await mapHash(page), linked, label + " differs via deep link");
          await views(page, slug);
        }
        if (slug === start && examples.includes(id)) {
          await capture(page, slug + "-" + id);
          const doc = await roundTrip(page, slug, id);
          if (!race && id === "mlb-yankees") await legacyProject(page, doc);
        }
        const png = await download(page, "#downloadWrap");
        const { width, height } = catalog[slug];
        assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", label);
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], label);
        assert.ok(png.length <= 980000, label + " exceeds 980,000 bytes");
        const sha256 = createHash("sha256").update(png).digest("hex");
        assert.ok(!seen.has(sha256), label + " duplicate wrap");
        seen.add(sha256);
        if (EDITOR_OUTPUT_DIR) await writeFile(resolve(EDITOR_OUTPUT_DIR, id, slug + ".png"), png);
        results.push({ slug, id, sha256, bytes: png.length });
        assert.deepEqual(errors, []);
      }
      console.log("PASS", slug, seen.size, "unique native wraps and six distinct WebGL views");
    }
    return results;
  } catch (error) {
    console.error(label, errors, await page.textContent("#editStatus", { timeout: 1000 }).catch(() => ""));
    await capture(page, "failure").catch(() => {});
    throw error;
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const api = await browser.newContext();
    const read = async (path) => (await api.request.get(new URL(path, base).href)).json();
    const catalog = await read("catalog.json"),
      records = await read("collections-v2.json");
    await api.close();
    assert.equal(Object.keys(catalog).length, 12);
    assert.equal(records.length, 134);
    assert.equal(new Set(records.map((r) => r.revision)).size, 134);
    assert.equal(new Set(records.map((r) => r.id)).size, 134);
    for (const slug of Object.keys(catalog)) assert.match(slug, /^[a-z0-9-]+$/);
    for (const { id, group } of records) {
      assert.ok(Object.hasOwn(counts, group));
      assert.match(id, new RegExp("^" + group.toLowerCase() + "-[a-z0-9-]+$"));
      if (EDITOR_OUTPUT_DIR && (!hockey || group === "NHL") && (all || examples.includes(id)))
        await mkdir(resolve(EDITOR_OUTPUT_DIR, id), { recursive: true });
    }
    if (PAGES_EVIDENCE_DIR) await mkdir(PAGES_EVIDENCE_DIR, { recursive: true });
    // Scope full-size download sessions to a single trim. This releases Chrome's
    // download and blob state, and also tests each deep link from a fresh context.
    // The sample run deliberately exercises trim changes within a single page.
    const results = [];
    const desktop = [first];
    if (all || process.argv.includes("--sample"))
      desktop.push(...Object.keys(catalog).filter((s) => s !== first && s !== "cybertruck"));
    const batches = all ? desktop.map((slug) => [slug]) : [desktop];
    for (const slugs of [...batches, ["cybertruck"]])
      results.push(...(await exercise(browser, catalog, records, slugs)));

    const perTrim = hockey ? (all ? 32 : 1) : all ? 134 : 5;
    const expected = (desktop.length + 1) * perTrim;
    assert.equal(results.length, expected);
    assert.equal(new Set(results.map(({ slug, id }) => slug + "/" + id)).size, expected);
    if (PAGES_EVIDENCE_DIR)
      await writeFile(
        resolve(PAGES_EVIDENCE_DIR, "collections.json"),
        JSON.stringify(results, null, 2) + "\n",
      );
    console.log("PASS", results.length, "team and tech PNG downloads");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
