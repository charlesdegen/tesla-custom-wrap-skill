// Keep the same safety margin as tesla_wrap.common.SAFE_BYTES.
const MAX_BYTES = 980_000;

function png(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob?.size && blob.type === "image/png") resolve(blob);
      else reject(new Error("The browser could not encode this PNG."));
    }, "image/png");
  });
}

function quantize(source, target, levels) {
  const ramp = Uint8ClampedArray.from({ length: 256 }, (_, value) => {
    return (Math.round((value * levels) / 255) * 255) / levels;
  });
  for (let i = 0; i < source.length; i += 4) {
    target[i] = ramp[source[i]];
    target[i + 1] = ramp[source[i + 1]];
    target[i + 2] = ramp[source[i + 2]];
  }
}

// Pool only RGB in noisy artwork. Weight by coverage so transparent black
// never darkens a panel edge. Never resize or re-sample the alpha channel.
function poolColors(source, { data, width, height }, step) {
  for (let y = 0; y < height; y += step) {
    const bottom = Math.min(y + step, height);
    for (let x = 0; x < width; x += step) {
      const right = Math.min(x + step, width);
      let r = 0,
        g = 0,
        b = 0,
        weight = 0;
      for (let row = y; row < bottom; row++) {
        for (let col = x; col < right; col++) {
          const i = (row * width + col) * 4;
          const alpha = source[i + 3];
          r += source[i] * alpha;
          g += source[i + 1] * alpha;
          b += source[i + 2] * alpha;
          weight += alpha;
        }
      }
      if (!weight) continue;
      for (let row = y; row < bottom; row++) {
        for (let col = x; col < right; col++) {
          const i = (row * width + col) * 4;
          if (!source[i + 3]) continue;
          data[i] = r / weight;
          data[i + 1] = g / weight;
          data[i + 2] = b / weight;
        }
      }
    }
  }
}

export async function encodeWrap(canvas, slug) {
  const stem =
    String(slug ?? "")
      .replace(/[^a-z0-9_-]/gi, "")
      .slice(0, 26) || "Tesla-Wrap";
  const name = stem + ".png";
  const { width, height } = canvas;
  // Snapshot before yielding. Changes in the editor cannot affect retries.
  const frame = canvas.getContext("2d").getImageData(0, 0, width, height);
  const { data } = frame;
  const output = document.createElement("canvas");
  output.width = width;
  output.height = height;
  const ctx = output.getContext("2d");
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) data[i] = data[i + 1] = data[i + 2] = 0;
  }
  try {
    ctx.putImageData(frame, 0, 0);
    let blob = await png(output);
    if (blob.size <= MAX_BYTES) return { blob, name, reduced: false };

    // Each retry starts from the original colors. Keep full spatial detail
    // first, then trade some detail for a wider color range on heavy noise.
    const source = data.slice();
    for (const levels of [63, 31, 15]) {
      quantize(source, data, levels);
      ctx.putImageData(frame, 0, 0);
      blob = await png(output);
      if (blob.size <= MAX_BYTES) return { blob, name, reduced: true };
    }
    for (const step of [2, 4, 8]) {
      poolColors(source, frame, step);
      ctx.putImageData(frame, 0, 0);
      blob = await png(output);
      if (blob.size <= MAX_BYTES) return { blob, name, reduced: true };
    }
    throw new Error("Could not fit this wrap into 980,000 bytes. Try artwork with less noise.");
  } finally {
    output.width = output.height = 0;
  }
}
