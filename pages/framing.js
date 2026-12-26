// A box filter keeps fine lettering and narrow alpha strokes from falling
// between samples. Store the mean squared color too, for texture within a cell.
function summarize({ data, width, height }, cols, rows) {
  const cells = new Float32Array(cols * rows * 5);
  const mean = [0, 0, 0];
  let alpha = 0,
    peak = 0;
  for (let y = 0; y < rows; y++) {
    const top = Math.floor((y * height) / rows),
      bottom = Math.floor(((y + 1) * height) / rows);
    for (let x = 0; x < cols; x++) {
      const left = Math.floor((x * width) / cols),
        right = Math.floor(((x + 1) * width) / cols);
      let r = 0,
        g = 0,
        b = 0,
        a = 0,
        energy = 0;
      for (let j = top; j < bottom; j++) {
        for (let i = 4 * (j * width + left), end = i + 4 * (right - left); i < end; i += 4) {
          if (!data[i + 3]) continue;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          a += data[i + 3];
          energy += data[i] ** 2 + data[i + 1] ** 2 + data[i + 2] ** 2;
        }
      }
      mean[0] += r;
      mean[1] += g;
      mean[2] += b;
      alpha += a;
      const p = 5 * (y * cols + x),
        divisor = (right - left) * (bottom - top) * 255;
      cells[p] = r / divisor;
      cells[p + 1] = g / divisor;
      cells[p + 2] = b / divisor;
      cells[p + 3] = a / divisor;
      peak = Math.max(peak, cells[p + 3]);
      cells[p + 4] = Math.max(0, energy / (255 * divisor) - (r * r + g * g + b * b) / (divisor * divisor));
    }
  }
  return {
    cells,
    mean: mean.map((c) => c / (alpha || 1)),
    cutout: alpha < peak * width * height * 255 * 0.88,
  };
}

function contrast(cells, i, j) {
  return (cells[i] - cells[j]) ** 2 + (cells[i + 1] - cells[j + 1]) ** 2 + (cells[i + 2] - cells[j + 2]) ** 2;
}

/** Estimate a focal point in the source image, measured from its top left.
 * Input uses the editor's premultiplied RGBA. No DOM, GPU or model required.
 */
export function subjectCenter(pixels) {
  const cols = Math.min(64, pixels.width),
    rows = Math.min(64, pixels.height);
  const { cells, mean, cutout } = summarize(pixels, cols, rows);
  const saliency = new Float32Array(rows * cols);
  const stride = cols + 1;
  const integral = new Float64Array((rows + 1) * stride);
  for (let y = 0; y < rows; y++) {
    let line = 0;
    for (let x = 0; x < cols; x++) {
      const p = y * cols + x,
        i = p * 5;
      const u = (x + 0.5) / cols,
        v = (y + 0.5) / rows,
        a = cells[i + 3];
      const delta =
        (cells[i] - mean[0] * a) ** 2 + (cells[i + 1] - mean[1] * a) ** 2 + (cells[i + 2] - mean[2] * a) ** 2;
      const edge =
        (x ? contrast(cells, i, i - 5) : 0) +
        (x + 1 < cols ? contrast(cells, i, i + 5) : 0) +
        (y ? contrast(cells, i, i - 5 * cols) : 0) +
        (y + 1 < rows ? contrast(cells, i, i + 5 * cols) : 0);
      // A cutout already tells us its silhouette. Prefer it to internal
      // lettering. For photos, suppress frames and isolated edge highlights.
      const margin = Math.min(u, v, 1 - u, 1 - v);
      const border = cutout ? 1 : Math.min(1, Math.max(0, (margin - 0.105) * 10));
      const prior = 1 - (u - 0.5) ** 2 - (v - 0.5) ** 2;
      const score = cutout ? a * a + 0.04 * delta : delta + 0.45 * edge + 1.5 * cells[i + 4];
      saliency[p] = a ? score * prior * border : 0;
      line += saliency[p];
      integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1] + line;
    }
  }
  const total = integral.at(-1);
  if (!(total > 0) || (!cutout && total < cols * rows * 0.0001)) return { u: 0.5, v: 0.5 };

  // The summed-area table lets us favor clusters over scattered detail in
  // constant time per cell. Retain some weight for extended subjects.
  const rx = Math.ceil(cols / 9),
    ry = Math.ceil(rows / 9);
  let weight = 0,
    sumX = 0,
    sumY = 0;
  for (let y = 0; y < rows; y++) {
    const top = Math.max(0, y - ry) * stride,
      bottom = Math.min(rows, y + ry + 1) * stride;
    for (let x = 0; x < cols; x++) {
      const left = Math.max(0, x - rx),
        right = Math.min(cols, x + rx + 1);
      const nearby =
        integral[bottom + right] - integral[top + right] - integral[bottom + left] + integral[top + left];
      const w = saliency[y * cols + x] * (0.05 + nearby / total);
      weight += w;
      sumX += (x + 0.5) * w;
      sumY += (y + 0.5) * w;
    }
  }
  const limit = cutout ? 0.38 : 0.27;
  // Snap estimates within half a grid cell to center to avoid jitter on
  // symmetric and nearly featureless images.
  const bound = (t) => (Math.abs(t - 0.5) < 0.5 / 64 ? 0.5 : Math.max(0.5 - limit, Math.min(0.5 + limit, t)));
  return { u: bound(sumX / (weight * cols)), v: bound(sumY / (weight * rows)) };
}
