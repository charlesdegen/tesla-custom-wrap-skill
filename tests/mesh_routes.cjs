const assert = require("node:assert/strict");
const meshRevision = "c625ae67988e70226bfdc07feab5882939c95f01";
const meshRequest = /\.(?:glb|bin)(?:\?|$)/;

function packedURLs(base, meta) {
  return meta.pack.parts.map(({ url }) => new URL(url, base).href);
}

function validateMeshCatalog(base, catalog) {
  const meshes = new Set();
  assert.equal(Object.keys(catalog).length, 12);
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
    const { revision, bytes, size, parts } = meta.pack;
    assert.match(revision, /^[a-f0-9]{16}$/);
    assert.ok(Number.isSafeInteger(bytes) && Number.isSafeInteger(size) && bytes > size && size > 0);
    assert.ok(Array.isArray(parts) && parts.length > 0);
    for (const [i, part] of parts.entries()) {
      assert.equal(part.url, `./models/${meshRevision}/zstd/${revision}/${slug}.${i}.bin`);
      assert.match(part.digest, /^[a-f0-9]{64}$/);
      meshes.add(new URL(part.url, base).href);
    }
  }
  return meshes;
}

// Disallow even a same-origin raw GLB so a fallback cannot hide a missing part.
async function hostedMeshes(page, base, catalog, errors) {
  const meshes = validateMeshCatalog(base, catalog);
  await page.route(meshRequest, (route) => {
    const req = route.request();
    if (req.method() === "GET" && !req.postDataBuffer() && meshes.has(req.url())) return route.continue();
    errors.push("Unexpected mesh request " + req.method() + " " + req.url());
    return route.abort();
  });
  return meshes;
}

module.exports = { hostedMeshes, meshRequest, packedURLs, validateMeshCatalog };
