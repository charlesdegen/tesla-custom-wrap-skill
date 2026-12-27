// Inlined by the Pages builder, before the stylesheet and editor dependency graph.
window.wrapBoot = (() => {
  const catalog = __VEHICLE_CATALOG__;
  const requested = new URLSearchParams(location.search).get("vehicle");
  const initial = Object.hasOwn(catalog, requested) ? requested : "modely-2025-premium";
  /* PACKED_LOADER */

  let active;
  function start(slug, retry = false) {
    active?.abort();
    const controller = (active = new AbortController());
    const meta = catalog[slug];
    const sample = new Image();
    sample.fetchPriority = "high";
    sample.src = meta.preview || meta.sample;
    const mesh = loadPackedMesh(meta, controller, retry).catch(() => ({}));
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
