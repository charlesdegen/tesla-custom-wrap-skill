// Both the interactive viewer and gallery exporter use this exact paint surface.
// CLI template masks use luminance. Pages uses the sample image's alpha channel.
export function paintGeometry(THREE, car, mask, channel) {
  const bounds = new THREE.Box3().setFromObject(car, true);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  car.position.sub(center);
  car.position.y += size.y / 2;
  car.updateMatrixWorld(true);
  const panels = [];
  // A wheel well or return face can collapse onto one UV point, even
  // inside the mask. Drawing it with the wrap would smear that one color
  // across the part. Exclude the same zero-area faces as the editor.
  const native = mask.data;
  let trimTriangles = 0;
  function nearMask(u, v) {
    const x = Math.floor(u * mask.width),
      y = Math.floor(v * mask.height);
    for (let r = 0; r <= 4; ++r) {
      for (let i = -r; i <= r; ++i) {
        const col = x + i;
        if (col < 0 || col >= mask.width) continue;
        const dy = r - Math.abs(i);
        if (
          native[4 * ((y - dy) * mask.width + col) + channel] > 128 ||
          native[4 * ((y + dy) * mask.width + col) + channel] > 128
        )
          return true;
      }
    }
    return false;
  }
  function classify(geometry) {
    const uv = geometry.getAttribute("uv"),
      index = geometry.index;
    if (!uv) throw new Error("Missing paint UVs");
    const paint = [],
      trim = [];
    const count = index ? index.count : uv.count;
    for (let i = 0; i < count; i += 3) {
      const a = index ? index.getX(i) : i,
        b = index ? index.getX(i + 1) : i + 1,
        c = index ? index.getX(i + 2) : i + 2;
      const ax = uv.getX(a), ay = uv.getY(a);
      const bx = uv.getX(b), by = uv.getY(b);
      const cx = uv.getX(c), cy = uv.getY(c);
      const area = ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * mask.width * mask.height;
      const mapped = Math.abs(area) >= 1e-9 && nearMask((ax + bx + cx) / 3, (ay + by + cy) / 3);
      (mapped ? paint : trim).push(a, b, c);
    }
    if (!trim.length) return;
    geometry.setIndex(paint.concat(trim));
    geometry.clearGroups();
    geometry.addGroup(0, paint.length, 0);
    geometry.addGroup(paint.length, trim.length, 1);
    trimTriangles += trim.length / 3;
  }
  car.traverse((obj) => {
    if (obj.isMesh && obj.material.name === "Tesla_Wrap") {
      classify(obj.geometry);
      panels.push(obj);
    }
  });
  if (!panels.length) throw new Error("No paint surfaces");
  return { size, panels, trimTriangles };
}

const byId = (id) => document.getElementById(id);

// Both the standalone CLI page and GitHub Pages use this renderer. The public
// site uses the sample's verified alpha as its mask. CLI masks use luminance.
export function mountViewer(meta, initial, mask, options = {}) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const channel = options.useAlpha ? 3 : 0;
  const listen = (target, event, callback) => target.addEventListener(event, callback, { signal });
  let releaseScene, flatObserver, overlay;
  const uv = byId("uv"),
    status = byId("status"),
    canvas = byId("gl");
  const controlsUI = document.querySelectorAll(
    ".settings input, .settings select, #viewpreset, #spin, #snapshot, [data-view]",
  );
  controlsUI.forEach((el) => (el.disabled = true));
  const coords = byId("coords"),
    pin = byId("pin"),
    grid = byId("grid"),
    spin = byId("spin");
  const upload = byId("upload");
  const swapButton = byId("swap");
  swapButton.disabled = false;
  uv.src = initial.src;
  canvas.style.display = "";
  byId("gestures").hidden = false;
  byId("viewtools").style.display = "";
  byId("fallback").style.display = "none";
  let design,
    setWrap,
    fallbackReason,
    current = initial,
    loading = 0;

  function clearPin() {
    pin.hidden = true;
    coords.textContent = design
      ? meta.width + " × " + meta.height
      : current.naturalWidth + " × " + current.naturalHeight;
  }

  function fallback(reason) {
    fallbackReason = reason + " Showing a flat fallback view.";
    status.textContent = fallbackReason;
    controlsUI.forEach((el) => (el.disabled = true));
    canvas.style.display = "none";
    byId("gestures").hidden = true;
    byId("viewtools").style.display = "none";
    const fb = byId("fallback");
    fb.style.display = "block";
    const ctx = fb.getContext("2d");
    function draw() {
      const w = (fb.width = fb.clientWidth * devicePixelRatio),
        h = (fb.height = fb.clientHeight * devicePixelRatio);
      const factor = Math.min((w * 0.88) / current.naturalWidth, (h * 0.62) / current.naturalHeight);
      const a = current.naturalWidth * factor,
        b = current.naturalHeight * factor;
      ctx.drawImage(current, (w - a) / 2, 0.6 * h - b / 2, a, b);
    }
    setWrap = draw;
    flatObserver = new ResizeObserver(draw);
    flatObserver.observe(fb);
    options.onFallback?.();
    draw();
  }

  function imageCanvas(image, w = image.naturalWidth, h = image.naturalHeight) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const source = image === initial && options.sampleBitmap ? options.sampleBitmap : image;
    c.getContext("2d").drawImage(source, 0, 0, w, h);
    return c;
  }

  function fits(image) {
    const w = image.naturalWidth,
      h = image.naturalHeight;
    if (Math.min(w, h) < 512 || Math.max(w, h) > 1024) return false;
    if (!meta.model) return w === meta.width && h === meta.height ? {} : null;
    if (w !== h && !(meta.model === "cybertruck" && Math.abs(w * 3 - h * 4) <= 3)) return false;
    const pixels = imageCanvas(image).getContext("2d").getImageData(0, 0, w, h).data;
    const expected = imageCanvas(mask, w, h).getContext("2d").getImageData(0, 0, w, h).data;
    let outside = 0,
      inside = 0,
      area = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (expected[i + channel] > 128) {
        area++;
        if (pixels[i + 3] > 128) inside++;
      } else if (pixels[i + 3] > 128) outside++;
    }
    return inside > 0 && outside <= area * 0.0125 ? { inside, outside, area } : null;
  }

  function showImage(image, file, fit) {
    const prev = current.src;
    current = image;
    design = null;
    setWrap?.(image);
    uv.src = image.src;
    clearPin();
    if (prev.startsWith("blob:")) URL.revokeObjectURL(prev);
    if (options.onWrap) options.onWrap(file, fit);
    else if (file) document.querySelector("h1").textContent = document.title = file.name;
    status.textContent = fallbackReason || "";
  }

  async function swap(file) {
    if (!file) return;
    const version = ++loading;
    let src;
    try {
      // Bound the encoded bytes and PNG dimensions before allocating a decoded bitmap.
      const bytes = await file.slice(0, 24).arrayBuffer();
      if (version !== loading || signal.aborted) return;
      const header = new DataView(bytes);
      if (
        bytes.byteLength < 24 ||
        header.getUint32(0) !== 0x89504e47 ||
        header.getUint32(4) !== 0x0d0a1a0a ||
        header.getUint32(12) !== 0x49484452
      ) {
        status.textContent = "Choose a PNG wrap.";
        return;
      }
      const w = header.getUint32(16),
        h = header.getUint32(20);
      if (file.size > 8 * 1024 * 1024 || Math.min(w, h) < 512 || Math.max(w, h) > 1024) {
        status.textContent = "Choose a PNG with sides from 512 to 1024 pixels and a file size under 8 MB.";
        return;
      }
      src = URL.createObjectURL(new Blob([file], { type: "image/png" }));
      const image = new Image();
      image.src = src;
      await image.decode();
      if (version !== loading || signal.aborted) return;
      const fit = fits(image);
      if (!fit) {
        status.textContent = "PNG does not match this template. Check the trim and transparency.";
        return;
      }
      showImage(image, file, fit);
    } catch {
      if (version === loading && !signal.aborted) status.textContent = "Cannot read that PNG.";
    } finally {
      if (src && current.src !== src) URL.revokeObjectURL(src);
    }
  }
  listen(swapButton, "click", () => upload.click());
  listen(upload, "change", () => {
    swap(upload.files[0]);
    upload.value = "";
  });
  for (const kind of ["dragenter", "dragover", "dragleave", "drop"]) {
    listen(document.body, kind, (e) => {
      e.preventDefault();
      document.body.classList.toggle("drag", kind === "dragenter" || kind === "dragover");
      if (kind === "drop") swap(e.dataTransfer.files[0]);
    });
  }

  // GLB and wrap coordinates both start at top left. Pad only the space outside
  // the template to keep mip filtering from drawing bright seams along its edge.
  let maskData;
  function paintMap(image) {
    const c = imageCanvas(image),
      w = c.width,
      h = c.height;
    const ctx = c.getContext("2d");
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#a4acb5";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    const raw = ctx.getImageData(0, 0, w, h);
    const rgb = new Uint32Array(raw.data.buffer);
    const alpha =
      w === maskData.width && h === maskData.height
        ? maskData.data
        : imageCanvas(mask, w, h).getContext("2d").getImageData(0, 0, w, h).data;
    const distance = new Uint8Array(w * h);
    for (let i = 0; i < distance.length; ++i) distance[i] = alpha[4 * i + channel] > 128 ? 0 : 255;
    for (let ring = 1; ring <= 4; ++ring) {
      for (let i = 0; i < distance.length; ++i) {
        if (distance[i] !== 255) continue;
        const x = i % w;
        const n =
          x && distance[i - 1] < ring
            ? i - 1
            : x + 1 < w && distance[i + 1] < ring
              ? i + 1
              : distance[i - w] < ring
                ? i - w
                : distance[i + w] < ring
                  ? i + w
                  : -1;
        if (n >= 0) {
          distance[i] = ring;
          rgb[i] = rgb[n];
        }
      }
    }
    ctx.putImageData(raw, 0, 0);
    drawGrid(c);
    return c;
  }
  function drawGrid(c) {
    const { width: w, height: h } = c;
    const ctx = c.getContext("2d");
    if (grid.checked) {
      ctx.font = "bold 14px monospace";
      for (let y = 0; y < h; y += 64)
        for (let x = 0; x < w; x += 64) {
          ctx.fillStyle = (x + y) % 128 ? "#10233899" : "#ceeaf062";
          ctx.fillRect(x, y, 64, 64);
          ctx.strokeStyle = "#ffffffcf";
          ctx.strokeRect(x, y, 64, 64);
          ctx.fillStyle = "#081521";
          ctx.fillRect(x + 3, y + 3, 33, 19);
          ctx.fillStyle = "white";
          ctx.fillText(String.fromCharCode(65 + x / 64) + (1 + y / 64), x + 6, y + 17);
        }
    }
  }

  async function meshBytes() {
    const embedded = byId("mesh")?.textContent;
    if (embedded) {
      const binary = atob(embedded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < bytes.length; ++i) bytes[i] = binary.charCodeAt(i);
      byId("mesh").remove();
      return bytes.buffer;
    }
    const hash = btoa(String.fromCharCode(...meta.digest.match(/../g).map((hex) => parseInt(hex, 16))));
    const prepared = await options.prepared?.mesh;
    if (options.prepared) options.prepared.mesh = null;
    if (prepared?.bytes) return prepared.bytes;
    for (const url of meta.urls) {
      signal.throwIfAborted();
      const request = new AbortController();
      const timeout = setTimeout(() => request.abort(), 30000);
      const stop = () => request.abort();
      signal.addEventListener("abort", stop, { once: true });
      try {
        const response = await fetch(url, {
          // Ask the public contents endpoint for raw bytes, never a JSON envelope.
          headers: url.startsWith("https://api.github.com/")
            ? { Accept: "application/vnd.github.raw+json" }
            : undefined,
          cache: options.retryMesh ? "reload" : "default",
          integrity: "sha256-" + hash,
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: request.signal,
        });
        if (response.ok) {
          const bytes = await response.arrayBuffer();
          prepared?.save?.(bytes);
          return bytes;
        }
      } catch {
        /* Retry only with the same revision and digest. */
      } finally {
        clearTimeout(timeout);
        signal.removeEventListener("abort", stop);
      }
    }
    throw new Error("Mesh unavailable");
  }

  async function studio() {
    const [THREE, { OrbitControls }, { RoomEnvironment }, { GLTFLoader }, standalone] = await Promise.all([
      import("three"),
      import("three/addons/controls/OrbitControls.js"),
      import("three/addons/environments/RoomEnvironment.js"),
      import("three/addons/loaders/GLTFLoader.js"),
      options.prepared ? null : meshBytes(),
    ]);
    signal.throwIfAborted();
    // Pages starts loading the selected mesh in the document head. Prepare lighting
    // and the WebGL context while its compressed parts are still in flight.
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04 * Number(byId("light").value);
    const scene = new THREE.Scene(),
      camera = new THREE.PerspectiveCamera(28, 1, 0.05, 100);
    const env = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const reflection = env.fromScene(room, 0.035);
    room.dispose();
    env.dispose();
    scene.environment = reflection.texture;
    function disposeRenderer() {
      reflection.dispose();
      // The next trim reuses this canvas. Three.js creates 3D textures on startup,
      // which WebGL rejects if a prior 2D upload left either unpack flag enabled.
      const gl = renderer.getContext();
      if (!gl.isContextLost()) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      }
      renderer.dispose();
    }
    releaseScene = disposeRenderer;
    maskData = imageCanvas(mask).getContext("2d").getImageData(0, 0, meta.width, meta.height);
    // Finish edge padding while the model is in transit. An upload can
    // supersede this frame before parseAsync finishes.
    const firstImage = current;
    let firstPaint = paintMap(firstImage);
    const bytes = standalone ?? (await meshBytes());
    signal.throwIfAborted();
    const model = await new GLTFLoader().parseAsync(bytes, "");
    signal.throwIfAborted();
    if (renderer.getContext().isContextLost()) throw new Error("WebGL context lost while loading");
    const car = model.scene;
    const { size, panels, trimTriangles } = paintGeometry(THREE, car, maskData, channel);
    const controls = new OrbitControls(camera, canvas);
    let dirty = true;
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.autoRotateSpeed = 1.15;
    controls.minDistance = size.z * 0.46;
    controls.maxDistance = size.z * 6;
    controls.maxPolarAngle = Math.PI * 0.493;
    controls.target.set(0, size.y * 0.51, 0);
    const hemi = new THREE.HemisphereLight(0xffffff, 0xb6c4d8, 1.25);
    const key = new THREE.DirectionalLight(0xfff8ef, 1.9);
    key.position.set(-3, 6, -4);
    const rim = new THREE.DirectionalLight(0xd6e6ff, 1.5);
    rim.position.set(2, 4, 4);
    scene.add(car, hemi, key, rim);

    const tex = new THREE.CanvasTexture(firstImage === current ? firstPaint : paintMap(current));
    firstPaint = null;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const tires = [];
    const seam = new THREE.MeshStandardMaterial({ color: 0x25282c, roughness: 0.54 });
    const truck = meta.model === "cybertruck";
    const performance = /performance|plaid/.test(meta.model);
    car.traverse((obj) => {
      if (!obj.isMesh) return;
      const m = obj.material;
      if (/tire/i.test(m.name)) {
        tires.push(new THREE.Box3().setFromObject(obj, true).getCenter(new THREE.Vector3()));
        m.color.set(0x232429);
        m.roughness = 0.83;
      } else if (/wheel/i.test(m.name)) {
        if (!m.map) m.color.set(performance ? 0x303238 : 0x44464c);
        m.metalness = 0.66;
        m.roughness = 0.39;
        m.envMapIntensity = 0.6;
      } else if (/^Glass_Lights/.test(m.name)) {
        // Some GLBs share one lens primitive between the front and back.
        const pos = obj.geometry.getAttribute("position");
        const colors = [],
          world = new THREE.Vector3();
        const clear = new THREE.Color(truck ? 0xc2d2dd : 0x8997a4),
          red = new THREE.Color(0xa12228);
        for (let i = 0; i < pos.count; ++i) {
          world.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
          colors.push(...(world.z > 0 ? red : clear).toArray());
        }
        obj.geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
        obj.material = new THREE.MeshStandardMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.56,
          metalness: 0.24,
          roughness: 0.17,
          envMapIntensity: 0.38,
          depthWrite: false,
        });
      } else if (/^Glass(_(Windows|Tinted|Fade)|$)/i.test(m.name)) {
        m.transmission = 0;
        m.transparent = true;
        m.opacity = truck ? 0.71 : 0.86;
        m.depthWrite = false;
        m.color.set(0x202530);
        m.envMapIntensity = 0.36;
        m.roughness = 0.13;
        m.metalness = 0.4;
      }
    });
    canvas.dataset.trimTriangles = String(trimTriangles);
    const finishes = { glossy: [0.31, 0.15], metallic: [0.32, 0.64], satin: [0.49, 0.15], matte: [0.84, 0.03] };
    let material;
    function finish() {
      const [roughness, metalness] = finishes[byId("finish").value];
      material?.dispose();
      material = byId("truecolor").checked
        ? new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
        : new THREE.MeshStandardMaterial({ map: tex, roughness, metalness, envMapIntensity: 0.51 });
      panels.forEach((p) => (p.material = p.geometry.groups.length ? [material, seam] : material));
    }
    finish();
    listen(byId("finish"), "change", finish);
    listen(byId("truecolor"), "change", finish);
    listen(byId("light"), "input", (e) => (renderer.toneMappingExposure = 1.04 * Number(e.target.value)));

    // A soft contact shadow stays under the tires in every view.
    const shade = document.createElement("canvas");
    shade.width = 256;
    shade.height = 512;
    const pen = shade.getContext("2d");
    pen.filter = "blur(17px)";
    pen.fillStyle = "#101720ac";
    pen.beginPath();
    pen.roundRect(39, 78, 178, 356, 42);
    pen.fill();
    pen.filter = "blur(4px)";
    pen.fillStyle = "#0c111ae0";
    for (const tire of tires) {
      const x = 128 + (256 * tire.x) / (size.x * 1.22),
        y = 256 + (512 * tire.z) / (size.z * 1.29);
      pen.beginPath();
      pen.ellipse(x, y, 15, 19, 0, 0, Math.PI * 2);
      pen.fill();
    }
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(size.x * 1.22, size.z * 1.29),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(shade),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    scene.add(shadow);
    if (!options.transparentStage) scene.background = new THREE.Color(0xe7ebef);

    const presets = {
      iso: [-0.96, 0.53, -1],
      side: [-1, 0.03, 0],
      right: [1, 0.03, 0],
      front: [0, 0.08, -1],
      rear: [0, 0.08, 1],
      top: [0, 1, 0.0001],
    };
    const proofNames = {
      iso: "Three-quarter",
      side: "Left",
      right: "Right",
      front: "Front",
      rear: "Rear",
      top: "Top",
    };
    const proofWidth = 1200,
      proofHeight = 800,
      proofCameras = new Map();
    function proofCamera(key) {
      if (proofCameras.has(key)) return proofCameras.get(key);
      if (!Object.hasOwn(presets, key)) throw new Error("Unknown preview angle.");
      // Frame the actual car once per angle. A separate camera leaves the user's
      // zoom, view offset and any remaining OrbitControls motion untouched.
      const slope = 0.18;
      const fov = 2 * THREE.MathUtils.radToDeg(Math.atan(slope));
      const shot = new THREE.PerspectiveCamera(fov, proofWidth / proofHeight, 0.05, 100);
      shot.lookAt(new THREE.Vector3(...presets[key]).negate());
      shot.updateMatrixWorld();
      const v = slope * 0.9,
        h = v * shot.aspect;
      const transform = new THREE.Matrix4(),
        p = new THREE.Vector3();
      let left = Infinity,
        right = -Infinity,
        bottom = Infinity,
        top = -Infinity;
      // For a camera distance d, each vertex must satisfy
      // |x - centerX| <= h * (d - z), and likewise for y. This also fits the
      // near corners of the three-quarter view without shrinking the side views.
      car.traverseVisible((obj) => {
        if (!obj.isMesh) return;
        const position = obj.geometry.getAttribute("position");
        transform.multiplyMatrices(shot.matrixWorldInverse, obj.matrixWorld);
        for (let i = 0; i < position.count; i++) {
          p.fromBufferAttribute(position, i).applyMatrix4(transform);
          left = Math.min(left, p.x - h * p.z);
          right = Math.max(right, p.x + h * p.z);
          bottom = Math.min(bottom, p.y - v * p.z);
          top = Math.max(top, p.y + v * p.z);
        }
      });
      const d = Math.max((right - left) / (2 * h), (top - bottom) / (2 * v));
      shot.position.set((left + right) / 2, (bottom + top) / 2, d).applyQuaternion(shot.quaternion);
      proofCameras.set(key, shot);
      return shot;
    }
    function proofViews(keys = Object.keys(proofNames)) {
      signal.throwIfAborted();
      if (fallbackReason || renderer.getContext().isContextLost()) throw new Error("3D preview unavailable.");
      const previous = renderer.getSize(new THREE.Vector2());
      const ratio = renderer.getPixelRatio(),
        background = scene.background;
      try {
        // Use the same antialiased sRGB drawing buffer and tone mapping as the
        // live preview. The returned canvases hold independent copies.
        renderer.setDrawingBufferSize(proofWidth, proofHeight, 1);
        scene.background = new THREE.Color(0xf1f3f6);
        return keys.map((key) => {
          renderer.render(scene, proofCamera(key));
          return { name: proofNames[key], canvas: imageCanvas(canvas, canvas.width, canvas.height) };
        });
      } finally {
        scene.background = background;
        renderer.setDrawingBufferSize(previous.x, previous.y, ratio);
        renderer.render(scene, camera);
      }
    }
    function aim() {
      const preset = byId("viewpreset").value;
      const direction = new THREE.Vector3(...presets[preset]).normalize();
      const end = preset === "front" || preset === "rear";
      const top = preset === "top",
        iso = preset === "iso";
      const span = end || top ? size.x : size.z;
      const tall = top ? size.z : iso ? size.y + size.z * 0.21 : size.y;
      const h = canvas.clientHeight,
        w = canvas.clientWidth;
      // Reserve room for the title and view buttons even on small, wide screens.
      // In the overhead view the wheelbase runs vertically on the screen.
      const fraction = Math.max(0.4, Math.min(0.66, 1 - (w < 640 ? 148 : 230) / h));
      const distance =
        Math.max(span / (0.91 * camera.aspect), tall / fraction) / (2 * Math.tan((camera.fov * Math.PI) / 360));
      camera.setViewOffset(w, h, 0, iso ? Math.min(h * 0.055, w * 0.038) : 0, w, h);
      camera.position.copy(controls.target).addScaledVector(direction, distance + size.z * (end ? 0.47 : 0.12));
      dirty = true;
      controls.update();
      clearPin();
    }
    listen(byId("viewpreset"), "change", () => {
      controls.autoRotate = spin.checked = false;
      aim();
    });
    listen(spin, "change", () => {
      controls.autoRotate = spin.checked;
      clearPin();
    });
    let width, height;
    function resize() {
      const w = canvas.parentElement.clientWidth,
        h = canvas.parentElement.clientHeight;
      if (!w || !h || (w === width && h === height)) return;
      width = w;
      height = h;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(h, 1);
      camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(0.18 / Math.min(1, camera.aspect)));
      camera.updateProjectionMatrix();
      aim();
      dirty = true;
    }
    const observer = new ResizeObserver(resize);
    observer.observe(canvas.parentElement);
    resize();

    // Intersect the entire car first. Glass and wheels must occlude paint behind them.
    const ray = new THREE.Raycaster(),
      pointer = new THREE.Vector2();
    function pick(x, y) {
      pointer.set(x * 2 - 1, 1 - y * 2);
      camera.updateMatrixWorld();
      ray.setFromCamera(pointer, camera);
      const hit = ray.intersectObject(car, true)[0];
      return hit?.uv && panels.includes(hit.object) && hit.face.materialIndex === 0 ? hit : null;
    }
    function locate(e) {
      if (spin.checked || (e.buttons && e.type === "pointermove")) return;
      const rect = canvas.getBoundingClientRect();
      const hit = pick((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
      if (!hit) {
        clearPin();
        return;
      }
      const { x, y } = hit.uv;
      pin.hidden = false;
      pin.style.left = 100 * x + "%";
      pin.style.top = 100 * y + "%";
      const w = design ? meta.width : current.naturalWidth,
        h = design ? meta.height : current.naturalHeight;
      const u = Math.max(0, Math.min(w - 1, Math.floor(x * w)));
      const v = Math.max(0, Math.min(h - 1, Math.floor(y * h)));
      coords.textContent =
        "x " +
        u +
        "  ·  y " +
        v +
        (grid.checked ? "  ·  " + String.fromCharCode(65 + (u >> 6)) + (1 + (v >> 6)) : "");
    }
    listen(canvas, "pointermove", locate);
    listen(canvas, "pointerup", locate);
    controls.addEventListener("start", clearPin);
    overlay = document.createElement("canvas");
    overlay.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;border-radius:10px;pointer-events:none";
    pin.before(overlay);
    function update(image) {
      // The editor keeps an unpadded export layer and a separate opaque,
      // edge-dilated texture. Diagnostic overlays never touch the saved pixels.
      if (design) {
        tex.image = design.texture;
        drawGrid(tex.image);
        image = design.flat;
      } else tex.image = paintMap(image);
      tex.needsUpdate = true;
      dirty = true;
      overlay.hidden = !grid.checked;
      if (grid.checked) {
        overlay.width = image.naturalWidth || image.width;
        overlay.height = image.naturalHeight || image.height;
        const ctx = overlay.getContext("2d");
        ctx.drawImage(tex.image, 0, 0);
        ctx.globalCompositeOperation = "destination-in";
        ctx.drawImage(image, 0, 0);
      }
    }
    overlay.hidden = true;
    listen(grid, "change", () => {
      if (design) design.refresh();
      else update(current);
      clearPin();
    });
    listen(byId("snapshot"), "click", () => {
      const prev = renderer.getPixelRatio(),
        background = scene.background;
      try {
        renderer.setPixelRatio(2);
        scene.background = new THREE.Color(0xe7ebef);
        renderer.render(scene, camera);
        const a = document.createElement("a");
        a.href = canvas.toDataURL("image/png");
        a.download = meta.model + "-preview.png";
        a.click();
      } finally {
        scene.background = background;
        renderer.setPixelRatio(prev);
        dirty = true;
      }
    });
    // Ready means the car has actually been drawn on the selected canvas.
    controls.update();
    renderer.render(scene, camera);
    dirty = false;
    controlsUI.forEach((el) => (el.disabled = false));
    if (status.textContent.includes("Loading")) status.textContent = "";
    options.onReady?.({
      THREE,
      size,
      panels,
      mask: maskData,
      pick,
      proofViews,
      signal,
      orbit(enabled) {
        controls.enabled = enabled;
        if (!enabled) controls.autoRotate = spin.checked = false;
      },
      present(layer) {
        design = layer;
        update(current);
        clearPin();
      },
    });
    controls.addEventListener("change", () => (dirty = true));
    listen(document, "input", () => (dirty = true));
    listen(document, "change", () => (dirty = true));
    setWrap = (image) => {
      update(image);
      dirty = true;
    };
    renderer.setAnimationLoop(() => {
      if (document.hidden) return;
      controls.update();
      if (dirty) {
        renderer.render(scene, camera);
        dirty = false;
      }
    });
    releaseScene = () => {
      releaseScene = null;
      observer.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      tex.dispose();
      shadow.material.map.dispose();
      scene.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          for (const m of [o.material].flat()) m.dispose();
        }
      });
      disposeRenderer();
    };
    listen(canvas, "webglcontextlost", (e) => {
      e.preventDefault();
      releaseScene?.();
      fallback("WebGL context lost.");
    });
  }

  function destroy() {
    options.prepared?.cancel();
    options.sampleBitmap?.close();
    lifetime.abort();
    releaseScene?.();
    flatObserver?.disconnect();
    overlay?.remove();
    pin.hidden = true;
    if (current.src.startsWith("blob:")) URL.revokeObjectURL(current.src);
  }
  listen(window, "pagehide", (e) => {
    if (!e.persisted) destroy();
  });
  clearPin();
  if (!meta.model) fallback("Unknown mask. Use an original Tesla template for 3D.");
  else
    studio().catch((e) => {
      if (signal.aborted) return;
      if (options.prepared) {
        options.prepared.cancel();
        options.prepared.mesh = null;
      }
      releaseScene?.();
      releaseScene = null;
      console.warn(e.message);
      fallback(options.errorMessage || "3D unavailable. Check WebGL or rebuild with --vendor-three.");
    });
  return {
    destroy,
    swap,
    reset() {
      ++loading;
      showImage(initial, null, null);
    },
  };
}
