// Exhaustive surface registration with actual meshes. Run the upload/download
// cycle separately in transfer_browser.cjs to exercise the UI and PNG encoder.
const assert = require("node:assert/strict");
const { basename, resolve } = require("node:path");
const { chromium } = require("playwright-core");
const url = new URL(process.argv[2]);
const { TESLA_MESH_DIR, CHROME_BIN } = process.env;
// Optional release sweep. Generate each prompt once and check all three
// variations plus every approved starter against the same twelve surfaces.
async function preparePatterns() {
  const { compositor } = await import("./artwork.js");
  const { fullBody, home, pattern, parseProject } = await import("./projects.js");
  const { generateDesigns } = await import("./designer.js");
  const { bodyPairs } = await import("./surface.js");
  const { encodeWrap } = await import("./export.js");
  const { inspectDesign } = await import("./inspection.js");
  const catalog = await (await fetch("./catalog.json")).json();
  const gallery = await (await fetch("./gallery.json")).json();
  const tests = [];
  for (const entry of gallery) {
    const { doc } = await parseProject(entry.project, catalog, true);
    tests.push({ name: "gallery/" + entry.id, doc });
  }
  const prompts = {
    mountains: "sunlit mountain peaks above pine forests",
    racing: "Red motorsport rally stripes",
    topo: "Topographic map of terrain contours",
    floral: "pink botanical blossoms and garden flowers",
    waves: "Teal waves on an ocean",
    lightning: "purple thunderstorm with electric lightning bolts",
    pixel: "retro arcade pixel art blocks",
    city: "modern city skyline with illuminated skyscrapers",
    animal: "Black and white zebra animal print",
    cosmic: "galaxy of planets and stars",
    camo: "green military woodland camouflage",
    geometric: "geometric purple polygon facets",
    flame: "red and gold hot rod flames",
    circuits: "neon cyan electronic circuit board traces",
  };
  for (const [style, prompt] of Object.entries(prompts)) {
    const choices = await generateDesigns(prompt, { seed: 1245 });
    if (choices[0].recipe.style !== style) throw new Error(style + " -> " + choices[0].recipe.style);
    for (const [i, design] of choices.entries()) {
      const { recipe, title, baseColor } = design;
      const layer = {
        ...pattern(recipe, title),
        anchor: home,
        ...fullBody(66),
        rotate: 0,
        visible: true,
        opacity: 100,
        locked: false,
      };
      tests.push({ name: "prompt/" + style + "/" + (i + 1), doc: { baseColor, layers: [layer] } });
    }
  }
  window.testAll = async (slug) => {
    const { size, surface } = window.surfaces.get(slug);
    const compose = compositor(surface, size);
    const c = document.createElement("canvas");
    const a = surface.mask;
    c.width = a.width;
    c.height = a.height;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    const stats = [];
    for (const { name, doc } of tests) {
      const { frame, count, visible } = compose(doc.layers, doc.baseColor);
      const results = inspectDesign(surface, frame, visible, size, slug);
      if (!count || !results.some((x) => x.title === "Template coverage" && x.level === "pass"))
        throw new Error(slug + " " + name + " coverage");
      ctx.putImageData(frame, 0, 0);
      const { blob, reduced } = await encodeWrap(c, slug, bodyPairs(surface, size.z), frame);
      if (blob.size > 980000) throw new Error("oversize");
      const bmp = await createImageBitmap(blob);
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      let lo = 255,
        hi = 0;
      for (let k = 3; k < data.length; k += 4) {
        if (data[k] !== a.data[k]) throw new Error("alpha mismatch");
        if (data[k] === 255) {
          lo = Math.min(lo, data[k - 3]);
          hi = Math.max(hi, data[k - 3]);
        }
      }
      if (hi - lo < 10) throw new Error(slug + " " + name + " flat");
      stats.push(
        [slug, name, blob.size, reduced, results.filter((x) => x.level === "warn").length].join(","),
      );
    }
    window.surfaces.delete(slug);
    return stats;
  };
}

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME_BIN,
    args: ["--enable-unsafe-swiftshader"],
  });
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
      window.surfaces = surfaces;
      const attach = editor.attach;
      editor.attach = (api, slug, swap) => {
        const { THREE, panels, mask, size } = api;
        surfaces.set(slug, {
          surface: { ...buildSurface(THREE, panels, mask), mask, slug },
          size,
          frame: mask,
        });
        attach(api, slug, swap);
      };
      window.compareSurfaces = (source, target) => {
        const destination = surfaces.get(target);
        const { frame, matched, total } = remap(surfaces.get(source), destination);
        const mask = destination.surface.mask;
        if (frame.width !== mask.width || frame.height !== mask.height)
          throw new Error("Wrong target dimensions");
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
    const patterns = process.argv.includes("--patterns");
    if (patterns) {
      await page.evaluate(preparePatterns);
      console.log("model,pattern,bytes,reduced,warnings");
    }
    for (const key of slugs) {
      const model = key.split("-")[0];
      if ((await page.inputValue("#model")) !== model) await page.selectOption("#model", model);
      await page.selectOption("#trim", key);
      await page.waitForSelector("#snapshot:enabled", { timeout: 90000 });
      assert.equal(await page.inputValue("#trim"), key);
      if (patterns) {
        const stats = await page.evaluate((slug) => window.testAll(slug), key);
        assert.ok(stats.length >= 51);
        console.log(stats.join("\n"));
      }
    }
    if (patterns) return;
    console.log("source,target,matched,total,percent,alpha_mismatches");
    for (const source of slugs)
      for (const target of slugs) {
        if (source === target) continue;
        const { matched, total, range, different } = await page.evaluate(
          ([from, to]) => window.compareSurfaces(from, to),
          [source, target],
        );
        assert.ok(
          matched > 0 && matched <= total && range > 15 && different > 1000,
          source + " to " + target,
        );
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
