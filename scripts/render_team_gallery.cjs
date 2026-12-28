// node scripts/render_team_gallery.cjs STUDIO_URL/ ARCHIVE_ROOT [--nhl]
// Input png/{vehicle}/{id}-{signature|race}.png. Output views/ and views.jsonl.
// Use a dedicated archive outside the tree. Reruns validate and skip recorded sets.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { appendFile, mkdir, readFile, writeFile } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const { chromium } = require("playwright-core");

const angles = ["iso", "side", "right", "front", "rear", "top"];
const labels = ["Three-quarter", "Left", "Right", "Front", "Rear", "Top"];
const digest = (data) => createHash("sha256").update(data).digest("hex");
const base = new URL(process.argv[2]);
const root = resolve(process.argv[3]);
const ledger = join(root, "views.jsonl");
assert.ok(base.pathname.endsWith("/") && !base.search && !base.hash);

// Upload the actual exported PNG through Check wrap, including its Tesla alpha
// mask. Studio's six-view review uses fixed cameras and excludes controls.
async function capture(page, file, name, meta) {
  await page.setInputFiles("#upload", file);
  await page.waitForFunction(
    (expected) => document.getElementById("filename").textContent === expected,
    name,
    { timeout: 10000 },
  );
  return page.evaluate(
    async ({ width, height, model, labels }) => {
      const $ = (id) => document.getElementById(id);
      await $("uv").decode();
      if (
        $("trim").value !== model ||
        $("uv").naturalWidth !== width ||
        $("uv").naturalHeight !== height ||
        !/Full mask.*No spill/.test($("fit").textContent)
      )
        throw new Error("Incorrect template or incomplete coverage for " + model);

      $("sixViews").click();
      const views = [...document.querySelectorAll("#proofGrid canvas")];
      if (!$("proofDialog").open || views.length !== labels.length) throw new Error("No six-view proof");
      try {
        return await Promise.all(
          views.map(async (view, i) => {
            if (view.nextElementSibling.textContent !== labels[i]) throw new Error("Unexpected camera order");
            const canvas = document.createElement("canvas");
            canvas.width = 768;
            canvas.height = 512;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#f1f3f6";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(view, 0, 0, canvas.width, canvas.height);
            const blob = await new Promise((done) => canvas.toBlob(done, "image/webp", 0.75));
            if (!blob || blob.type !== "image/webp") throw new Error("WebP encoder unavailable");

            // Check the actual encoded image, not just the renderer state.
            const test = await createImageBitmap(blob);
            canvas.width = 48;
            canvas.height = 32;
            ctx.drawImage(test, 0, 0, 48, 32);
            test.close();
            const pixels = ctx.getImageData(0, 0, 48, 32).data;
            let dark = 0,
              light = 0;
            for (let j = 0; j < pixels.length; j += 4) {
              if (pixels[j + 3] !== 255) throw new Error("Transparent proof " + j + " " + pixels[j + 3]);
              if (pixels[j] < 120) dark++;
              if (pixels[j] > 220) light++;
            }
            if (dark < 25 || light < 100) throw new Error("Blank or incomplete " + labels[i]);
            const reader = new FileReader();
            return new Promise((done, fail) => {
              reader.onload = () => done(reader.result.split(",")[1]);
              reader.onerror = () => fail(reader.error);
              reader.readAsDataURL(blob);
            });
          }),
        );
      } finally {
        $("proofDialog").close();
      }
    },
    { width: meta.width, height: meta.height, model: meta.model, labels },
  );
}

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 724 }, serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const load = async (name) => {
    const r = await page.request.get(new URL(name, base).href);
    assert.ok(r.ok(), name);
    return r.json();
  };
  const catalog = await load("catalog.json");
  const hockey = process.argv.includes("--nhl");
  const ids = (await load("collections-v2.json"))
    .filter(({ group }) => (group === "NHL") === hockey)
    .map(({ id }) => id);
  assert.equal(Object.keys(catalog).length, 12);
  assert.equal(ids.length, hockey ? 32 : 102);
  assert.equal(new Set(ids).size, ids.length);
  const recorded = new Map();
  const existing = await readFile(ledger, "utf8").catch((e) => {
    if (e.code !== "ENOENT") throw e;
    return "";
  });
  for (const line of existing.trim().split("\n").filter(Boolean)) {
    const row = JSON.parse(line);
    const key = [row.slug, row.id, row.edition].join("/");
    assert.ok(!recorded.has(key), key);
    recorded.set(key, row);
  }

  const start = Date.now();
  const seen = new Set();
  let bytes = 0,
    rendered = 0;
  for (const [slug, meta] of Object.entries(catalog)) {
    assert.match(slug, /^[a-z0-9-]+$/);
    assert.equal(meta.model, slug);
    const directory = join(root, "views", slug);
    await mkdir(directory, { recursive: true });
    await page.goto(base.href + "?vehicle=" + slug);
    await page.waitForSelector("#snapshot:enabled", { timeout: 90000 });
    await page.click("#checkTab");
    for (const id of ids) {
      assert.match(id, /^[a-z0-9-]+$/);
      for (const edition of ["signature", "race"]) {
        const key = [slug, id, edition].join("/");
        const stem = id + "-" + edition;
        const source = join(root, "png", slug, stem + ".png");
        const sha256 = digest(await readFile(source));
        const paths = angles.map((angle) => join(directory, stem + "-" + angle + ".webp"));
        const row = recorded.get(key);
        let data;
        if (row) {
          assert.equal(row.sha256, sha256, key);
          data = await Promise.all(paths.map((p) => readFile(p)));
          assert.deepEqual(data.map(digest), row.views, key);
          recorded.delete(key);
        } else {
          const encodings = await capture(page, source, stem + ".png", meta);
          data = encodings.map((s) => Buffer.from(s, "base64"));
          assert.deepEqual(errors, []);
        }
        const views = data.map(digest);
        assert.equal(new Set(views).size, 6, key);
        assert.ok(!seen.has(views.join()), key);
        seen.add(views.join());
        if (!row) {
          await Promise.all(paths.map((p, i) => writeFile(p, data[i])));
          await appendFile(ledger, JSON.stringify({ slug, id, edition, sha256, views }) + "\n");
          rendered++;
        }
        bytes += data.reduce((sum, data) => sum + data.length, 0);
        if (seen.size % 34 === 0)
          console.log(slug, seen.size, "sets,", rendered, "new,", bytes, "bytes,", Date.now() - start, "ms");
      }
    }
  }
  assert.equal(recorded.size, 0);
  assert.equal(seen.size, hockey ? 768 : 2448);
  assert.deepEqual(errors, []);
  assert.ok(bytes <= (hockey ? 110000000 : 335000000), "Preview budget exceeded");
  console.log("PASS", seen.size * angles.length, "WebP images,", bytes, "bytes");
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    await run(browser);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
