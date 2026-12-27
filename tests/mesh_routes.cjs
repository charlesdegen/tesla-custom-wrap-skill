const assert = require("node:assert/strict");
const meshRevision = "c625ae67988e70226bfdc07feab5882939c95f01";

function validateMeshCatalog(base, catalog) {
  const meshes = new Set();
  for (const [slug, meta] of Object.entries(catalog)) {
    assert.match(slug, /^[a-z0-9-]+$/);
    assert.equal(meta.model, slug);
    assert.match(meta.digest, /^[a-f0-9]{64}$/);
    const file = slug + ".glb";
    const urls = [
      "./models/" + meshRevision + "/" + file,
      "https://raw.githubusercontent.com/bowiehole/wrap-factory/" + meshRevision + "/docs/models/" + file,
      ...(slug === "modely-2025-performance"
        ? []
        : ["https://cdn.jsdelivr.net/gh/bowiehole/wrap-factory@" + meshRevision + "/docs/models/" + file]),
      "https://api.github.com/repos/bowiehole/wrap-factory/contents/docs/models/" +
        file +
        "?ref=" +
        meshRevision,
    ];
    assert.deepEqual(meta.urls, urls);
    meshes.add(new URL(meta.urls[0], base).href);
  }
  assert.equal(meshes.size, 12);
  return meshes;
}

// Never let a fallback or a test fixture hide a missing hosted GLB.
async function hostedMeshes(page, base, catalog, errors) {
  const meshes = validateMeshCatalog(base, catalog);
  await page.route(/\.glb(?:\?|$)/, (route) => {
    const req = route.request();
    if (req.method() === "GET" && !req.postDataBuffer() && meshes.has(req.url())) return route.continue();
    errors.push("Unexpected mesh request " + req.method() + " " + req.url());
    return route.abort();
  });
  return meshes;
}

module.exports = { hostedMeshes, validateMeshCatalog };
