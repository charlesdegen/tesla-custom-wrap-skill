// Exhaustive surface registration with actual meshes. Run the upload/download
// cycle separately in transfer_browser.cjs to exercise the UI and PNG encoder.
const assert = require("node:assert/strict");
const { basename, resolve } = require("node:path");
const { chromium } = require("playwright-core");
const url = new URL(process.argv[2]);
const { TESLA_MESH_DIR, CHROME_BIN } = process.env;
async function main() {
  const browser = await chromium.launch({ executablePath: CHROME_BIN, args: ["--enable-unsafe-swiftshader"] });
  try {
    const page = await browser.newPage({ viewport: { width: 865, height: 600 } });
    const catalog = await (await page.request.get(new URL("catalog.json", url).href)).json();
    const slugs = Object.keys(catalog);
    assert.equal(slugs.length, 12);
    if (TESLA_MESH_DIR)
      await page.route(/\.glb$/, (route) => {
        const file = basename(route.request().url());
        if (!slugs.includes(basename(file, ".glb"))) return route.abort();
        return route.fulfill({
          path: resolve(TESLA_MESH_DIR, file),
          contentType: "model/gltf-binary",
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      });
    await page.goto(url.href);
    await page.waitForSelector("#snapshot:enabled", { timeout: 90000 });
    // Record the actual surfaces passed to the editor after material
    // classification and ground alignment. No GLB or DOM mock.
    await page.evaluate(async () => {
      const { editor } = await import("./editor.js");
      const { buildSurface } = await import("./surface.js");
      const { remap } = await import("./remap.js");
      const surfaces = new Map();
      const attach = editor.attach;
      editor.attach = (api, slug, swap) => {
        const { THREE, panels, mask, size } = api;
        surfaces.set(slug, { surface: { ...buildSurface(THREE, panels, mask), mask }, size, frame: mask });
        attach(api, slug, swap);
      };
      window.compareSurfaces = (source, target) => {
        const destination = surfaces.get(target);
        const { frame, matched, total } = remap(surfaces.get(source), destination);
        const mask = destination.surface.mask;
        if (frame.width !== mask.width || frame.height !== mask.height) throw new Error("Wrong target dimensions");
        const a = frame.data,
          b = mask.data;
        let min = 255,
          max = 0,
          different = 0;
        for (let k = 3; k < a.length; k += 4) {
          if (a[k] !== b[k]) throw new Error("Alpha changed at " + (k - 3) / 4);
          if (a[k] < 240) continue;
          min = Math.min(min, a[k - 3]);
          max = Math.max(max, a[k - 3]);
          if (a[k - 3] !== b[k - 3] || a[k - 2] !== b[k - 2] || a[k - 1] !== b[k - 1]) different++;
        }
        return { matched, total, range: max - min, different };
      };
    });
    for (const key of slugs) {
      const model = key.split("-")[0];
      if ((await page.inputValue("#model")) !== model) await page.selectOption("#model", model);
      await page.selectOption("#trim", key);
      await page.waitForSelector("#snapshot:enabled", { timeout: 90000 });
      assert.equal(await page.inputValue("#trim"), key);
    }
    console.log("source,target,matched,total,percent,alpha_mismatches");
    for (const source of slugs)
      for (const target of slugs) {
        if (source === target) continue;
        const { matched, total, range, different } = await page.evaluate(
          ([from, to]) => window.compareSurfaces(from, to),
          [source, target],
        );
        assert.ok(matched > 0 && matched <= total && range > 15 && different > 1000, source + " to " + target);
        console.log([source, target, matched, total, ((100 * matched) / total).toFixed(2), 0].join(","));
      }
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
