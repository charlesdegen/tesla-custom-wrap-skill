// A public, immutable SDXS export. Only constant asset URLs leave this worker.
// Tokenization, denoising and image decoding happen entirely on this device.
import { clipTokenizer } from "./clip.js";
const revision = "b23bf8f4f809a0beb6d095bf52b5854e0b66caef";
const origin =
  "https://huggingface.co/skillsafeai/sdxs-512-dreamshaper-onnx-webgpu/resolve/" + revision + "/";
const cacheName = "wrap-studio-sdxs-" + revision;
export const modelTerms = cacheName + "-terms-v1";
const files = [
  ["text_encoder", 246275486, "73464847bad29badc218bf9f0d285f36b92ddccd6b874643d2a2d31766870e83"],
  ["unet", 631766742, "f81dc16670944fead5561851a06038a21c23779760065249274801f47896ece7"],
  ["vae_decoder", 2467568, "75c5e431703b1d87bcc44f5610b49f6b73594b09857a2263958123afe0be7190"],
];
const total = files.reduce((sum, f) => sum + f[1], 0);
function url(name) {
  return origin + name + ".onnx";
}
export async function clearWeights() {
  if (self.caches) await caches.delete(cacheName);
}
export async function hasWeights() {
  try {
    if (!self.caches || !(await caches.has(cacheName))) return false;
    const cache = await caches.open(cacheName);
    const keys = new Set((await cache.keys()).map((x) => x.url));
    return files.every(([name]) => keys.has(url(name)));
  } catch {
    return false;
  }
}
function progress(text, loaded) {
  self.postMessage({ type: "progress", text, loaded, total });
}
function hex(array) {
  return Array.from(new Uint8Array(array), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function weights(cache, [name, size, digest], done, allowDownload) {
  const key = url(name);
  const bytes = new Uint8Array(size);
  let saved = await cache?.match(key).catch(() => null);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!saved && !allowDownload) {
      throw Object.assign(new Error("Model files missing. Select Generate to confirm a new download."), {
        missing: true,
      });
    }
    if (attempt) progress("Retrying model download…", done);
    try {
      const response =
        saved ||
        (await fetch(key, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          cache: "no-store",
          signal: AbortSignal.timeout(480000),
        }));
      if (!response.ok || !response.body) throw new Error("Model host returned " + response.status);
      const reader = response.body.getReader();
      let offset = 0,
        last = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (offset + chunk.value.length > size) {
          await reader.cancel();
          throw new Error("Unexpected model size");
        }
        bytes.set(chunk.value, offset);
        offset += chunk.value.length;
        if (offset - last >= 2000000 || offset === size) {
          progress(saved ? "Reading saved model…" : "Downloading model…", done + offset);
          last = offset;
        }
      }
      progress("Verifying model…", done + size);
      if (offset !== size || hex(await crypto.subtle.digest("SHA-256", bytes)) !== digest)
        throw new Error("Model integrity check failed");
      if (!saved && cache) {
        // A new response omits the provider's temporary redirect URL and headers.
        try {
          await cache.put(key, new Response(bytes));
        } catch {
          cache = null;
        }
      }
      return bytes;
    } catch (error) {
      if (attempt)
        throw new Error("Could not verify the model. Check your connection and retry. " + error.message);
      if (saved) await cache.delete(key).catch(() => {});
      saved = null;
    }
  }
}

let engine;
async function load(cpu, allowDownload) {
  const adapter = cpu ? null : await self.navigator.gpu?.requestAdapter().catch(() => null);
  const gpu = Boolean(adapter?.features.has("shader-f16") && !adapter.info?.isFallbackAdapter);
  const backend = gpu ? "webgpu" : "wasm";
  progress(gpu ? "Starting WebGPU…" : "Starting CPU inference…", 0);
  const ort = gpu
    ? await import("./vendor/ort/ort.webgpu.min.mjs")
    : await import("./vendor/ort/ort.wasm.min.mjs");
  ort.env.logLevel = "error";
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL("./vendor/ort/", import.meta.url).href;
  const config = await Promise.all(
    ["vocab.json", "merges.txt"].map(async (name) => {
      const res = await fetch(new URL("./vendor/sdxs/" + name, import.meta.url), {
        credentials: "omit",
        mode: "same-origin",
      });
      if (!res.ok) throw new Error("Tokenizer unavailable. Check your connection.");
      return res.text();
    }),
  );
  const tokenizer = clipTokenizer(JSON.parse(config[0]), config[1]);
  let cache = null;
  try {
    cache = await caches.open(cacheName);
  } catch {
    /* Private browsing can disable persistent storage. */
  }
  const sessions = [];
  let done = 0;
  for (const file of files) {
    const data = await weights(cache, file, done, allowDownload);
    done += file[1];
    progress("Preparing " + (gpu ? "GPU" : "CPU") + " model " + (sessions.length + 1) + " of 3…", done);
    try {
      sessions.push(await ort.InferenceSession.create(data, { executionProviders: [backend] }));
    } catch (error) {
      console.warn("Model initialization failed", backend, file[0], error.message);
      throw Object.assign(
        new Error("This device could not load the model. Free memory or try desktop Chrome."),
        { gpu },
      );
    }
  }
  return { ort, tokenizer, sessions, gpu, cached: await hasWeights() };
}
// Integer-seeded PRNG and Box–Muller. A fixed noise field lets artists change
// just the prompt without replacing the whole composition on every keystroke.
function noise(seed) {
  function random() {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let n = seed;
    n = Math.imul(n ^ (n >>> 15), n | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  }
  const z = new Float32Array(4 * 64 * 64);
  for (let i = 0; i < z.length; i += 2) {
    const r = Math.sqrt(-2 * Math.log(1 - random())),
      angle = 2 * Math.PI * random();
    z[i] = r * Math.cos(angle);
    z[i + 1] = r * Math.sin(angle);
  }
  return z;
}
async function render({ prompt, seed }) {
  const {
    ort,
    tokenizer,
    sessions: [text, unet, decoder],
    gpu,
    cached,
  } = engine;
  const start = performance.now();
  const { ids, truncated } = tokenizer(prompt);
  const tensor = (data, dims) => new ort.Tensor("float32", data, dims);
  const run = async (session, feeds) => (await session.run(feeds))[session.outputNames[0]];
  const hidden = await run(text, { input_ids: new ort.Tensor("int64", ids, [1, 77]) });
  progress(gpu ? "Drawing on GPU…" : "Drawing on CPU…", total);
  // One Euler step at t=999. TAESD accepts the scaled latent directly.
  const sigma = 14.614646911621094,
    z = noise(seed),
    dims = [1, 4, 64, 64];
  const factor = sigma / Math.sqrt(1 + sigma * sigma);
  const prediction = await run(unet, {
    sample: tensor(
      z.map((x) => x * factor),
      dims,
    ),
    timestep: tensor(Float32Array.of(999), [1]),
    encoder_hidden_states: hidden,
  });
  const latent = z.map((x, i) => (x - prediction.data[i]) * sigma);
  progress("Decoding artwork…", total);
  const result = await run(decoder, { latent: tensor(latent, dims) });
  const n = 512 * 512,
    values = result.data,
    pixels = new Uint8ClampedArray(4 * n);
  let lo = Infinity,
    hi = 0;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const value = values[k * n + i];
      if (!Number.isFinite(value)) throw new Error("Invalid pixel from image decoder.");
      pixels[i * 4 + k] = (value + 1) * 127.5;
    }
    const rgb = pixels[i * 4] + 256 * pixels[i * 4 + 1] + 65536 * pixels[i * 4 + 2];
    lo = Math.min(lo, rgb);
    hi = Math.max(hi, rgb);
    pixels[i * 4 + 3] = 255;
  }
  if (hi === lo) throw new Error("Image decoder returned a blank canvas.");
  self.postMessage({ type: "result", pixels, truncated, gpu, cached, ms: performance.now() - start }, [
    pixels.buffer,
  ]);
}
if (typeof DedicatedWorkerGlobalScope !== "undefined" && self instanceof DedicatedWorkerGlobalScope) {
  self.onmessage = async ({ data }) => {
    try {
      engine ??= await load(data.cpu, data.allowDownload);
      await render(data);
    } catch (error) {
      console.warn("SDXS", error.message);
      self.postMessage({
        type: "error",
        missing: Boolean(error.missing),
        retryCPU: Boolean(engine?.gpu || error.gpu),
        message: error.message,
      });
    }
  };
}
