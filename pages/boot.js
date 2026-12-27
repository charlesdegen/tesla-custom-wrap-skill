// Inlined by the Pages builder, before the stylesheet and editor dependency graph.
window.wrapBoot = (() => {
  const catalog = __VEHICLE_CATALOG__;
  const requested = new URLSearchParams(location.search).get("vehicle");
  const initial = Object.hasOwn(catalog, requested) ? requested : "modely-2025-premium";
  const base64 = (bytes) => btoa(String.fromCharCode(...bytes));
  const expected = (hex) => base64(hex.match(/../g).map((pair) => parseInt(pair, 16)));
  async function matches(bytes, digest) {
    return base64(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))) === expected(digest);
  }

  // Invert pages/mesh_pack.py's byte-plane and modular delta transforms in place.
  // All faces keep their original winding, vertex order and texture coordinates.
  function restoreIndices(bytes) {
    const length = new DataView(bytes.buffer).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
    for (const accessor of json.accessors) {
      const view = json.bufferViews[accessor.bufferView];
      if (view.target !== 34963) continue;
      const offset = 28 + length + (view.byteOffset || 0) + (accessor.byteOffset || 0);
      const n = accessor.count;
      const Type = accessor.componentType === 5123 ? Uint16Array : Uint32Array;
      const indices = new Type(bytes.buffer, offset, n);
      const lanes = bytes.slice(offset, offset + indices.byteLength);
      let value = 0;
      for (let i = 0; i < n; i++) {
        let delta = lanes[i] | (lanes[n + i] << 8);
        if (Type === Uint32Array) delta |= (lanes[2 * n + i] << 16) | (lanes[3 * n + i] << 24);
        indices[i] = value = (value + delta) >>> 0;
      }
    }
    return bytes.buffer;
  }

  async function decoder() {
    const { ZSTDDecoder } = await import("./vendor/zstddec.module.js");
    const codec = new ZSTDDecoder();
    await codec.init();
    return codec;
  }

  async function unpack(meta, signal, cacheMode) {
    const { parts, size, bytes } = meta.pack;
    const chunks = parts.map(async (part) => {
      const response = await fetch(part.url, {
        signal,
        priority: "high",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: cacheMode,
        integrity: "sha256-" + expected(part.digest),
      });
      if (!response.ok) throw new Error("Missing mesh part");
      return new Uint8Array(await response.arrayBuffer());
    });
    const [codec, data] = await Promise.all([decoder(), Promise.all(chunks)]);
    signal.throwIfAborted();
    const packed = new Uint8Array(size);
    let offset = 0;
    for (const part of data) {
      packed.set(part, offset);
      offset += part.byteLength;
    }
    if (offset !== size) throw new Error("Incomplete mesh");
    const decoded = codec.decode(packed, bytes);
    if (decoded.length !== bytes) throw new Error("Incorrect mesh length");
    const glb = restoreIndices(decoded);
    if (!(await matches(glb, meta.digest))) throw new Error("Incorrect restored mesh");
    return glb;
  }

  async function load(meta, controller, retry) {
    if (!self.crypto?.subtle) return {};
    const key = new URL("./models/" + meta.model + ".glb", location.href).href;
    let cache;
    try {
      cache = await caches.open("wrap-studio-meshes");
      const saved = !retry && (await cache.match(key));
      if (saved) {
        const bytes = await saved.arrayBuffer();
        if (await matches(bytes, meta.digest)) return { bytes };
        await cache.delete(key);
      }
    } catch {
      // Storage is optional, including in private browsing.
      cache = null;
    }
    const save = cache && ((bytes) => cache.put(key, new Response(bytes)).catch(() => {}));
    if (!self.WebAssembly || controller.signal.aborted) return { save };
    // A stalled dynamic import or WebAssembly initialization can outlive all
    // the fetches. Bound the entire unpack, even after the last part arrives.
    const signal = controller.signal;
    const aborted = new Promise((_, reject) => {
      signal.onabort = () => reject(signal.reason);
    });
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const mode = cache ? "no-store" : retry ? "reload" : "default";
      const bytes = await Promise.race([unpack(meta, signal, mode), aborted]);
      save?.(bytes);
      return { bytes };
    } catch {
      // Cancel sibling requests. The renderer can still fetch the pinned full GLB.
      controller.abort();
      return { save };
    } finally {
      signal.onabort = null;
      clearTimeout(timeout);
    }
  }

  let active;
  function start(slug, retry = false) {
    active?.abort();
    const controller = (active = new AbortController());
    const meta = catalog[slug];
    const sample = new Image();
    sample.fetchPriority = "high";
    sample.src = meta.sample;
    const mesh = load(meta, controller, retry).catch(() => ({}));
    return { sample, mesh, cancel: () => controller.abort() };
  }
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) active?.abort();
  });
  let first = start(initial);
  return {
    catalog,
    select(slug, retry) {
      // Release the resolved ArrayBuffer after the viewer has taken ownership.
      const current = first && slug === initial && !retry ? first : start(slug, retry);
      first = null;
      return current;
    },
  };
})();
