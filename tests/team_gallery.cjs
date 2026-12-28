// node tests/team_gallery.cjs STUDIO_URL/ [--all] [--nhl] [--from=N] [--to=N]
// Default: all trims, five collections and two editions. --all downloads every
// PNG and decodes every angle. Run with WebGL disabled so regressions cannot
// silently turn the gallery into a GPU-dependent application.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { createHash } = require("node:crypto");
const { mkdir, readFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const base = new URL(process.argv[2]);
const gallery = new URL("gallery/", base);
const angles = ["iso", "side", "right", "front", "rear", "top"];
const hockey = process.argv.includes("--nhl");
const all = process.argv.includes("--all");
const { CHROME_BIN, PAGES_EVIDENCE_DIR } = process.env;
const sha = (data) => createHash("sha256").update(data).digest("hex");
const flag = (key, fallback) =>
  Number(process.argv.find((s) => s.startsWith("--" + key + "="))?.split("=")[1] ?? fallback);

async function capture(page, name) {
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    name + " overflow",
  );
  if (PAGES_EVIDENCE_DIR) await page.screenshot({ path: resolve(PAGES_EVIDENCE_DIR, name + ".png") });
}

async function interaction(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [],
    requests = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (["warning", "error"].includes(m.type())) errors.push(m.text());
  });
  page.on("request", (r) => requests.push(r.url()));
  await page.goto(new URL("?vehicle=modely-2025-performance&design=nba-lakers&edition=race", gallery).href);
  await page.waitForSelector("#views button[data-view=top] img");
  assert.equal(await page.title(), "Los Angeles Lakers · Racing · Model Y (2025+) Performance · Wrap Studio");
  assert.equal(await page.locator("#clubs button").count(), 30);
  await page.evaluate(() =>
    Promise.all([...document.querySelectorAll("#views img, #badge")].map((el) => el.decode())),
  );
  await capture(page, "team-desktop");
  await page.click('[data-group="nhl"]');
  assert.equal(await page.locator("#clubs button").count(), 32);
  await page.fill("#search", "montreal");
  assert.equal(await page.locator("#clubs button:visible").count(), 1);
  await page.click('#clubs [data-id="nhl-canadiens"]');
  assert.equal(await page.inputValue("#design"), "nhl-canadiens");
  assert.match(await page.textContent("#pack"), /64 NHL/);
  assert.match(await page.textContent("#otherEdition"), /384 Racing/);
  await page.evaluate(() =>
    Promise.all([...document.querySelectorAll("#views img, #badge")].map((el) => el.decode())),
  );
  await capture(page, "nhl-desktop");
  await page.click('[data-view="iso"]');
  await page.click("#nextView");
  await page.keyboard.press("ArrowRight");
  await page.locator("#zoom img").evaluate((el) => el.decode());
  assert.match(await page.locator("#zoom img").getAttribute("src"), /-race-right.webp$/);
  await capture(page, "team-zoom");
  await page.keyboard.press("Escape");
  await page.click('[data-group="nfl"]');
  await page.fill("#search", "no match");
  assert.ok(await page.isVisible("#empty"));
  await page.fill("#search", "las vegas");
  assert.equal(await page.locator("#clubs button:visible").count(), 1);
  await page.click('#clubs [data-id="nfl-raiders"]');
  assert.equal(await page.inputValue("#design"), "nfl-raiders");
  assert.equal(
    await page.getAttribute("#studio", "href"),
    "../?vehicle=modely-2025-performance&design=nfl-raiders&edition=race",
  );
  await page.click("#nextDesign");
  await page.click("#prevDesign");
  assert.equal(await page.inputValue("#design"), "nfl-raiders");
  await page.click('[data-edition="signature"]');
  await page.selectOption("#model", "cybertruck");
  await page.click('[data-group="tech"]');
  await page.selectOption("#design", "tech-nvidia");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.waitForSelector("#badge");
  await page.evaluate(() =>
    Promise.all([...document.querySelectorAll("#views img, #badge")].map((el) => el.decode())),
  );
  assert.equal(await page.inputValue("#model"), "cybertruck");
  assert.equal(await page.inputValue("#design"), "tech-nvidia");
  assert.ok(await page.isHidden("#png"));
  await capture(page, "team-mobile");
  await page.goto(new URL("?gallery=nhl&vehicle=cybertruck", gallery).href);
  await page.waitForSelector("#saveWrap");
  assert.equal(await page.inputValue("#design"), "nhl-bruins");
  await page.evaluate(() =>
    Promise.all([...document.querySelectorAll("#views img, #badge")].map((el) => el.decode())),
  );
  await capture(page, "nhl-mobile");
  assert.ok(
    !requests.some((s) => /\.(glb|bin|onnx|wasm)(\?|$)|\/render\.js/.test(s)),
    "preview fetched model or renderer",
  );
  await page.click('[data-group="mlb"]');
  await page.click('[data-group="original"]');
  assert.equal(await page.locator("#design option").count(), 15);
  assert.ok(await page.isVisible("#png"));
  assert.ok(await page.isHidden("#saveWrap"));
  await page.goto(new URL("?gallery=mlb&vehicle=modely-l", gallery).href);
  await page.waitForSelector("#saveWrap");
  assert.equal(await page.inputValue("#design"), "mlb-yankees");
  assert.ok(await page.isHidden("#fallback"));
  assert.deepEqual(errors, []);
  await page.close();
  console.log(
    "PASS responsive gallery, filter, zoom, URL, keyboard, original gallery and lightweight preview",
  );
}

async function recovery(browser) {
  const page = await browser.newPage();
  const url = new URL("?vehicle=model3&design=mlb-red-sox&edition=race", gallery);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  let saved = 0;
  page.on("download", async (d) => {
    saved++;
    await d.delete();
  });
  // Only this test replaces the slow module. Delay the old response until a
  // new selection is active, then simulate the new request losing its mesh.
  await page.route("**/gallery/render.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
    export async function wrapPNG() {
      if(window.resolved) throw new Error("Mesh unavailable");
      await new Promise(resolve=>window.finish=resolve);
      window.resolved=true;
      return new Blob(["wrong car"],{type:"image/png"});
    }`,
    }),
  );
  await page.goto(url.href);
  await page.click("#saveWrap");
  await page.waitForFunction(() => typeof window.finish === "function");
  assert.ok(await page.isDisabled("#saveWrap"));
  await page.selectOption("#model", "cybertruck");
  await page.evaluate(() => window.finish());
  await page.waitForFunction(() => window.resolved);
  assert.equal(await page.textContent("#message"), "");
  assert.ok(await page.isEnabled("#saveWrap"));
  await page.click("#saveWrap");
  await page.waitForSelector("#message:visible");
  assert.match(await page.textContent("#message"), /Retry/);
  assert.match(await page.getAttribute("#pack", "href"), /Team-Tech-cybertruck.zip$/);
  assert.ok(await page.isEnabled("#saveWrap"));
  assert.equal(saved, 0, "A stale download reached the visitor");
  // A transient catalog error must retain the exact team URL for retry.
  await page.route("**/teams/packs.json", (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto(url.href);
  await page.waitForSelector("#teamError:visible");
  assert.ok(await page.isVisible('[data-group="nhl"]'));
  assert.ok(await page.isHidden('[data-group="mlb"]'));
  await page.click("#teamError a:first-child");
  await page.waitForSelector("#saveWrap");
  assert.equal(page.url(), url.href);
  assert.equal(await page.inputValue("#model"), "model3");
  // Hold the network request indefinitely. The optional manifest deadline
  // must restore the remaining gallery without waiting for an HTTP failure.
  await page.route("**/nhl/packs.json", () => {}, { times: 1 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#teamError:visible", { timeout: 12000 });
  assert.equal(await page.inputValue("#design"), "mlb-red-sox");
  assert.ok(await page.isHidden('[data-group="nhl"]'));
  assert.deepEqual(errors, []);
  await page.close();
  console.log("PASS stale results discarded, interrupted export, ZIP recovery and link retry");
}

// Limit sustained click frequency so Chromium does not drop burst downloads.
let last = 0;
async function verify(page, slug, item, edition, vehicle, meta) {
  const folder = item.group === "NHL" ? "nhl" : "teams";
  const stem = item.id + "-" + edition;
  const expected = vehicle.wraps[stem];
  const details = await page.evaluate(async () => {
    const images = [...document.querySelectorAll("#views [data-view] img")];
    await Promise.all(images.map((img) => img.decode()));
    return {
      photos: images.map((img) => [img.getAttribute("src"), img.naturalWidth, img.naturalHeight]),
      studio: document.getElementById("studio").href,
      selected: document.getElementById("design").value,
      pack: document.getElementById("pack").href,
      editions: ["allWraps", "otherEdition"].map((id) => document.getElementById(id).href),
    };
  });
  assert.equal(details.selected, item.id);
  assert.deepEqual(
    details.photos,
    angles.map((angle) => ["./" + folder + "/" + slug + "/" + stem + "-" + angle + ".webp", 768, 512]),
  );
  assert.equal(details.studio, base.origin + base.pathname + new URL(page.url()).search);
  assert.equal(details.pack, meta.release + vehicle.zip);
  assert.deepEqual(
    details.editions,
    ["signature", "race"].map((k) => meta.release + meta.editions[k].zip),
  );
  const wait = last + 175 - performance.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  last = performance.now();
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 40000 }),
    page.click("#saveWrap"),
  ]);
  try {
    const name = download.suggestedFilename();
    assert.match(name, /^[a-zA-Z0-9_-]{1,26}\.png$/);
    const raw = await readFile(await download.path());
    assert.equal(raw.length, expected.bytes, slug + " " + stem + " length");
    assert.equal(sha(raw), expected.sha256, slug + " " + stem + " pixels/encoding");
    return name;
  } finally {
    await download.delete();
  }
}
async function main() {
  if (PAGES_EVIDENCE_DIR) await mkdir(PAGES_EVIDENCE_DIR, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME_BIN, args: ["--disable-webgl"] });
  try {
    await interaction(browser);
    if (base.hostname === "127.0.0.1" || base.hostname === "localhost") await recovery(browser);
    const api = await browser.newContext();
    const read = async (path) => (await api.request.get(new URL(path, base).href)).json();
    const teams = await read("gallery/teams/manifest.json"),
      nhl = await read("gallery/nhl/manifest.json"),
      cards = await read("collections-v2.json");
    await api.close();
    assert.equal(cards.length, 134);
    assert.equal(Object.keys(teams.vehicles).length, 12);
    assert.deepEqual(Object.keys(nhl.vehicles).sort(), Object.keys(teams.vehicles).sort());
    const examples = ["mlb-yankees", "nfl-raiders", "nba-lakers", "nhl-mammoth", "tech-nvidia"];
    const selected = cards.filter((c) => (!hockey || c.group === "NHL") && (all || examples.includes(c.id)));
    assert.equal(selected.length, hockey ? (all ? 32 : 1) : all ? 134 : 5);
    const seen = new Set();
    const list = Object.keys(teams.vehicles).slice(flag("from", 0), flag("to", 12));
    for (const slug of list) {
      const mobile = slug === "cybertruck";
      const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 850 },
        hasTouch: mobile,
        isMobile: mobile,
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (["error", "warning"].includes(m.type())) errors.push(m.text());
      });
      await page.goto(new URL("?vehicle=" + slug + "&design=mlb-yankees", gallery).href);
      await page.waitForSelector("#saveWrap");
      for (const group of new Set(selected.map((card) => card.group))) {
        const meta = group === "NHL" ? nhl : teams;
        const vehicle = meta.vehicles[slug];
        await page.click('[data-group="' + group.toLowerCase() + '"]');
        assert.equal(
          await page.locator("#design option").count(),
          cards.filter((c) => c.group === group).length,
        );
        for (const edition of ["signature", "race"]) {
          await page.click('[data-edition="' + edition + '"]');
          for (const item of selected.filter((c) => c.group === group)) {
            await page.selectOption("#design", item.id);
            const name = await verify(page, slug, item, edition, vehicle, meta);
            assert.ok(!seen.has(name), "Duplicate filename " + name);
            seen.add(name);
            assert.deepEqual(errors, []);
          }
        }
      }
      await page.close();
      console.log(
        "PASS",
        slug,
        selected.length * 2,
        "ZIP-matched downloads and",
        selected.length * 12,
        "decoded views",
      );
    }
    assert.equal(seen.size, list.length * selected.length * 2);
    console.log("PASS", seen.size, "unique PNG downloads,", seen.size * 6, "decoded camera views");
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
