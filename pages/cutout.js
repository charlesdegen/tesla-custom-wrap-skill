// Inference runs in a disposable worker. Only a 320px preview crosses the
// worker boundary. The full-resolution artwork stays in the editor.
const SIZE = 320;
const AREA = SIZE * SIZE;
const NO_SUBJECT = "No clear subject found. Try an image with stronger contrast.";

function modelInput(rgba) {
  // U²-Net uses channel-first RGB normalized by the image's brightest channel.
  let peak = 1;
  for (let i = 0; i < rgba.length; i += 4) {
    peak = Math.max(peak, rgba[i], rgba[i + 1], rgba[i + 2]);
  }
  const tensor = new Float32Array(3 * AREA);
  for (let i = 0; i < AREA; i++) {
    tensor[i] = (rgba[4 * i] / peak - 0.485) / 0.229;
    tensor[i + AREA] = (rgba[4 * i + 1] / peak - 0.456) / 0.224;
    tensor[i + 2 * AREA] = (rgba[4 * i + 2] / peak - 0.406) / 0.225;
  }
  return tensor;
}

function alphaMask(scores) {
  let min = Infinity;
  let max = -Infinity;
  for (const score of scores) {
    min = Math.min(min, score);
    max = Math.max(max, score);
  }
  if (scores.length !== AREA || !Number.isFinite(max - min) || max - min < 1e-6) {
    throw new Error(NO_SUBJECT);
  }
  return Uint8ClampedArray.from(scores, (score) => ((score - min) * 255) / (max - min));
}

async function infer(rgba) {
  const [ort, model] = await Promise.all([
    import("./vendor/ort/ort.wasm.min.mjs"),
    fetch(new URL("./vendor/u2netp.onnx", import.meta.url), {
      mode: "same-origin",
      redirect: "error",
      credentials: "omit",
      integrity: "sha256-MJyEaSWN2nQnk9zg6+qObdOTF0+Jk0cz7MixTHb03dg=",
    }),
  ]);
  if (!model.ok) throw new Error("Cutout model unavailable.");
  ort.env.wasm.numThreads = 1; // No SharedArrayBuffer or cross-origin isolation required.
  ort.env.wasm.wasmPaths = new URL("./vendor/ort/", import.meta.url).href;
  const session = await ort.InferenceSession.create(new Uint8Array(await model.arrayBuffer()), {
    executionProviders: ["wasm"],
  });
  try {
    self.postMessage({ progress: "Finding the subject on this device…" });
    const input = new ort.Tensor("float32", modelInput(rgba), [1, 3, SIZE, SIZE]);
    const [output] = session.outputNames;
    const result = await session.run({ [session.inputNames[0]]: input }, [output]);
    return alphaMask(result[output].data);
  } finally {
    await session.release();
  }
}

const UNAVAILABLE = "Local cutout unavailable. Check your connection and browser’s WebAssembly support.";
if (typeof DedicatedWorkerGlobalScope !== "undefined" && self instanceof DedicatedWorkerGlobalScope) {
  self.onmessage = async ({ data }) => {
    try {
      const mask = await infer(data);
      self.postMessage({ mask }, [mask.buffer]);
    } catch (error) {
      self.postMessage({
        error: error?.message === NO_SUBJECT ? NO_SUBJECT : UNAVAILABLE,
      });
    }
  };
}

async function runWorker(rgba, signal, onProgress) {
  const worker = new Worker(new URL("./cutout.js", import.meta.url), { type: "module" });
  let timer, cancel;
  try {
    return await new Promise((resolve, reject) => {
      cancel = () => reject(signal.reason ?? new DOMException("Cutout cancelled", "AbortError"));
      signal?.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(() => reject(new Error("Cutout timed out. Try again.")), 120_000);
      worker.onerror = worker.onmessageerror = () => reject(new Error(UNAVAILABLE));
      worker.onmessage = ({ data }) => {
        if (data.progress) onProgress?.(data.progress);
        else if (data.error) reject(new Error(data.error));
        else resolve(data.mask);
      };
      worker.postMessage(rgba, [rgba.buffer]);
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    worker.terminate();
  }
}

export async function removeBackground(canvas, { signal, onProgress } = {}) {
  signal?.throwIfAborted();
  if (!canvas.width || !canvas.height) throw new Error("Choose an image first.");
  if (typeof Worker === "undefined" || typeof WebAssembly === "undefined") throw new Error(UNAVAILABLE);
  const output = document.createElement("canvas");
  output.width = canvas.width;
  output.height = canvas.height;
  const ctx = output.getContext("2d");
  ctx.drawImage(canvas, 0, 0);

  const preview = document.createElement("canvas");
  preview.width = preview.height = SIZE;
  const small = preview.getContext("2d");
  small.imageSmoothingQuality = "high";
  small.fillStyle = "#808080"; // A neutral backing for partially transparent artwork.
  small.fillRect(0, 0, SIZE, SIZE);
  small.drawImage(output, 0, 0, SIZE, SIZE);
  const image = small.getImageData(0, 0, SIZE, SIZE);
  onProgress?.("Loading the local cutout model…");
  signal?.throwIfAborted();
  const mask = await runWorker(image.data, signal, onProgress);
  signal?.throwIfAborted();

  const matte = small.createImageData(SIZE, SIZE);
  for (let i = 0; i < AREA; i++) matte.data[4 * i + 3] = mask[i];
  small.putImageData(matte, 0, 0);
  ctx.save();
  // Multiplication preserves existing transparency and can only reduce opacity.
  ctx.globalCompositeOperation = "destination-in";
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(preview, 0, 0, output.width, output.height);
  ctx.restore();
  return output;
}
