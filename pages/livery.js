// Artwork is drawn in a 640-unit paint band. Keep the full lockup inside
// the center 1,000 units so both door charts read in the driver's direction.
// The striping continues out to the fenders. Never mirror the lettering.
const tau = 2 * Math.PI;
const ink = "#08101F";
const white = "#FFFCF4";

function shape(g, path, fill, stroke, width) {
  const p = typeof path === "string" ? new Path2D(path) : path;
  if (fill) {
    g.fillStyle = fill;
    g.fill(p);
  }
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.stroke(p);
  }
}

function oval(x, y, rx, ry = rx, rotation = 0) {
  const p = new Path2D();
  p.ellipse(x, y, rx, ry, rotation, 0, tau);
  return p;
}

function gradient(ramp, ...colors) {
  colors.forEach((color, i) => ramp.addColorStop(i / (colors.length - 1), color));
  return ramp;
}

function wings(g, { group, colors: [base, light, trim] }) {
  g.fillStyle = base;
  g.fillRect(-1024, -320, 2048, 640);
  g.fillStyle = gradient(g.createLinearGradient(0, -320, 0, 320), trim + "3A", base + "00", ink + "91");
  g.fillRect(-1024, -320, 2048, 640);
  for (const direction of [-1, 1]) {
    g.save();
    g.scale(direction, 1);
    // The sports striping starts with a field of jersey perforations.
    // The tech variants get the same fade in a rectilinear via array.
    const mesh = new Path2D();
    for (let col = 0; col < 28; col++) {
      for (let row = 0; row < 21; row++) {
        const x = 395 + 24 * col;
        const y = -316 + 24 * row + (col % 2) * 12;
        const radius = Math.max(0, Math.min(9, (x - y - 418) * 0.013));
        if (!radius) continue;
        if (group === "Tech") mesh.rect(x - radius, y - radius, radius * 2, radius * 2);
        else {
          mesh.moveTo(x + radius, y);
          mesh.arc(x, y, radius, 0, tau);
        }
      }
    }
    shape(g, mesh, light + "28");
    // Sweep toward each wheel arch. The outer ends share a keyline height
    // so this band survives the roll onto the bumper.
    shape(g, "M250 215L1024 -248V-53L480 222Z", trim);
    shape(g, "M330 132L1024 -263V-221Z", light);
    shape(g, "M245 256L1024 -101V-41Z", light);
    shape(g, "M90 198L1024 -257V-222L310 182Z", base);
    if (group === "MLB") {
      g.translate(145, 0);
      shape(g, "M310 220Q530 -105 1050 -165", null, ink + "99", 8);
      for (let k = 1; k <= 22; k++) {
        const t = k / 22;
        g.save();
        g.translate(310 + 440 * t + 300 * t * t, 220 - 650 * t + 265 * t * t);
        g.rotate(Math.atan2(-650 + 530 * t, 440 + 600 * t));
        shape(g, "M-9 -22L9 0L-9 22", null, base, 13);
        shape(g, "M-9 -22L9 0L-9 22", null, light, 7);
        g.restore();
      }
    } else if (group === "NBA") {
      for (const r of [143, 326]) shape(g, oval(968, 10, r), null, light + "B8", 7);
      shape(g, "M1024 -134H792V154H1024M792 -100A110 110 0 1 0 792 120", null, light + "B8", 7);
    } else if (group === "NFL") {
      g.transform(1, 0, -0.28, 1, 0, 0);
      for (let i = 0; i < 24; i++) {
        g.fillStyle = light + (i % 5 ? "CB" : "66");
        g.fillRect(550 + i * 24, i % 5 ? 8 : -320, i % 5 ? 6 : 8, i % 5 ? 38 : 640);
      }
    } else {
      for (let i = 0; i < 7; i++) {
        const x = 563 + i * 41,
          y = 147 + i * 14;
        shape(g, `M${x} ${y}l100 -100h400`, null, light + "A8", 4);
        shape(g, oval(x, y, 7), trim, light, 2);
      }
    }
    g.restore();
  }
  // Two narrow rocker stripes also carry color around the lower fascia.
  g.fillStyle = trim;
  g.fillRect(-1024, 218, 2048, 46);
  g.fillStyle = light;
  g.fillRect(-1024, 205, 2048, 8);
}

function baseball(g) {
  g.rotate(-0.33);
  const ball = oval(0, 0, 132);
  const leather = gradient(g.createRadialGradient(-45, -61, 0, -45, -61, 208), white, "#F7EBD0", "#9C9C91");
  shape(g, ball, leather, ink, 11);
  g.clip(ball);
  for (let i = 0; i < 2; i++) {
    g.rotate(Math.PI);
    shape(g, oval(194, 0, 137), null, "#831B23", 5);
    for (let k = -5; k <= 5; k++) {
      g.save();
      g.translate(194, 0);
      g.rotate(k * 0.158);
      shape(g, "M-151 6L-137 -4L-123 6", null, "#D63436", 8);
      g.restore();
    }
  }
}

function basketball(g) {
  g.rotate(-0.36);
  const ball = oval(0, 0, 132);
  const leather = gradient(
    g.createRadialGradient(-54, -63, 8, -54, -63, 213),
    "#FFBE47",
    "#F58125",
    "#B14617",
  );
  shape(g, ball, leather, ink, 11);
  g.clip(ball);
  shape(g, "M-155 0Q0 -32 155 0M0 -150Q42 0 0 150M-96 -110Q-20 0 -96 110M87 -116Q24 0 87 116", null, ink, 11);
}

function football(g) {
  g.rotate(-0.67);
  const shell = new Path2D("M-165 0Q0 -199 165 0Q0 199 -165 0Z");
  shape(
    g,
    shell,
    gradient(g.createLinearGradient(0, -100, 0, 100), "#F3A45D", "#AC4B24", "#622610"),
    ink,
    11,
  );
  g.clip(shell);
  for (let i = 0; i < 2; i++) {
    g.scale(-1, 1);
    shape(g, "M100 -75Q124 0 100 75", null, white, 19);
  }
  shape(g, "M-166 0Q0 -50 166 0", null, "#461807", 8);
  shape(g, "M-74 -22H74", null, white, 10);
  for (let i = -3; i <= 3; i++) shape(g, `M${i * 20} -39v34`, null, white, 10);
}

// Independent illustrations, drawn entirely from primitives. The colors
// belong to the recipe, so these have no external URL or font dependencies.
function tech(g, { id, colors: [base, light, trim] }) {
  const glow = gradient(g.createRadialGradient(0, 0, 0, 0, 0, 181), trim + "77", trim + "00");
  shape(g, oval(0, 0, 182), glow);
  switch (id) {
    case "tech-nvidia":
      g.rotate(-0.16);
      for (let k = 0; k < 4; k++) {
        g.rotate(Math.PI / 2);
        for (let i = -3; i <= 3; i++) shape(g, `M${i * 24} 98v35`, null, light, 12);
      }
      shape(g, "M-96 -96H96V96H-96Z", base, trim, 9);
      for (let i = 0; i < 16; i++) {
        g.fillStyle = i % 5 ? light : trim;
        g.fillRect(-72 + (i % 4) * 38, -72 + Math.floor(i / 4) * 38, 30, 30);
      }
      break;
    case "tech-palantir":
      for (const r of [70, 128]) shape(g, oval(0, 0, r), null, trim, 7);
      shape(g, "M-122 -40L-12 -71L108 70L-19 39L-122 -40M-12 -71L-19 39", null, light, 8);
      for (const [x, y] of [
        [-122, -40],
        [-12, -71],
        [108, 70],
        [-19, 39],
      ])
        shape(g, oval(x, y, 18), light, base, 6);
      break;
    case "tech-tesla":
      shape(g, "M-97 79L-29 -111M96 -79L29 111", null, trim, 22);
      shape(g, "M61 -155L-93 21H-12L-48 158L94 -19H17Z", light, base, 7);
      break;
    case "tech-skunk-works":
      g.rotate(0.58);
      shape(g, oval(0, 0, 122), trim);
      shape(
        g,
        "M0 -164L32 -39L64 1L72 -65L90 23L143 96L63 79L19 94L0 145L-19 94L-63 79L-143 96L-90 23L-72 -65L-64 1L-32 -39Z",
        base,
        light,
        8,
      );
      shape(g, "M0 -91V102M-76 2V86M76 2V86", null, trim, 7);
      break;
    case "tech-grok":
      g.rotate(-0.41);
      for (const [radius, weight] of [
        [119, 3],
        [99, 9],
        [80, 16],
      ])
        shape(g, oval(0, 0, radius), base, light, weight);
      shape(g, "M-166 1Q-92 -48 -52 -12Q2 32 166 -14Q22 67 -52 12Q-94 -19 -166 1", light);
      break;
    case "tech-anthropic":
      g.rotate(-0.37);
      for (let i = 0; i < 6; i++)
        shape(
          g,
          `M${-122 + i * 19} 101v-108a${122 - i * 19} ${122 - i * 19} 0 0 1 ${244 - i * 38} 0v108`,
          null,
          i % 2 ? trim : light,
          11,
        );
      break;
    case "tech-openai":
      for (let i = 0; i < 7; i++) {
        g.rotate(Math.PI / 7);
        shape(g, oval(0, 0, 133, 71), null, i % 2 ? trim : light, 9);
      }
      shape(g, oval(0, 0, 28), light);
      break;
    case "tech-codex":
      shape(g, "M-72 -60L-135 0L-72 60M72 -60L135 0L72 60", null, light, 28);
      shape(g, "M35 -109L-35 109", null, trim, 27);
      break;
    case "tech-gemini":
      shape(g, oval(0, 0, 141, 69, -0.77), null, trim, 5);
      for (const [x, y, scale] of [
        [-39, 32, 1],
        [71, -65, 0.61],
      ]) {
        g.save();
        g.translate(x, y);
        g.scale(scale, scale);
        shape(
          g,
          "M0 -116Q6 -12 101 0Q6 12 0 116Q-6 12 -101 0Q-6 -12 0 -116",
          gradient(g.createLinearGradient(-100, -70, 100, 70), light, white, trim),
        );
        g.restore();
      }
      break;
    case "tech-block":
      for (const [x, y] of [
        [-62, 33],
        [62, 33],
        [0, -70],
      ]) {
        g.save();
        g.translate(x, y);
        shape(g, "M0 -65L59 -31V35L0 69L-59 35V-31Z", light, base, 8);
        shape(g, "M0 4L59 -31V35L0 69Z", trim, base, 7);
        shape(g, "M-59 -31L0 4V69", null, base, 7);
        g.restore();
      }
      break;
  }
}

// Use the actual ink bounds instead of a font's line box. Long names stay
// clear of the wheel arches, including when the browser substitutes a font.
function lettering(g, text, font, x, y, w, h, fill, outline = 0, slant = 0) {
  g.save();
  g.font = font;
  const m = g.measureText(text);
  const width = m.actualBoundingBoxLeft + m.actualBoundingBoxRight || m.width;
  const height = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent || 100;
  g.translate(x, y);
  g.transform(1, 0, slant, 1, 0, 0);
  g.scale(w / width, h / height);
  const left = m.actualBoundingBoxLeft,
    baseline = m.actualBoundingBoxAscent;
  if (outline) {
    g.strokeStyle = ink;
    g.lineWidth = outline;
    g.strokeText(text, left, baseline);
  }
  g.fillStyle = fill;
  g.fillText(text, left, baseline);
  g.restore();
}

function lockup(g, record) {
  const {
    group,
    city,
    title,
    colors: [, light, trim],
  } = record;
  const mlb = group === "MLB";
  const company = group === "Tech";
  const slab = group === "NFL";
  const face = mlb
    ? "italic 900 190px Georgia,serif"
    : slab
      ? "900 180px Rockwell,Georgia,serif"
      : "900 180px 'Arial Black',Arial,sans-serif";
  const word = mlb || company ? title : title.toUpperCase();
  const w = Math.min(665, 255 + word.length * 77);
  const center = 145;
  const x = center - w / 2;
  const slant = company || mlb ? 0 : slab ? -0.08 : -0.18;
  g.save();
  g.translate(-358, -3);
  if (mlb) baseball(g);
  else if (slab) football(g);
  else if (company) tech(g, record);
  else basketball(g);
  g.restore();
  if (mlb) {
    shape(
      g,
      `M${x - 6} 119Q${center} 74 ${x + w + 24} 93L${x + w - 34} 130Q${center} 102 ${x - 6} 132Z`,
      trim,
      ink,
      7,
    );
  } else if (!company) {
    shape(g, `M${x - 19} 120h${w + 7}l-15 12h${-w}`, trim);
  }
  const textH = mlb ? 126 : company ? 142 : 145;
  lettering(g, word, face, x, -41, w, textH, light, company ? 5 : 13, slant);
  const top = city.toUpperCase().split("").join("\u200a");
  const span = Math.min(583, 144 + city.length * 31);
  lettering(g, top, "bold 100px Arial,sans-serif", center - span / 2, -125, span, 52, light, 6);
  g.fillStyle = trim;
  for (const sign of [-1, 1]) {
    const start = center + sign * (span / 2 + 24);
    g.fillRect(start, -103, sign * Math.max(0, (w - span) / 2 - 32), 9);
  }
}

function render(canvas, record, span) {
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.save();
  g.setTransform(canvas.width / span, 0, 0, canvas.height / 640, canvas.width / 2, canvas.height / 2);
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.lineJoin = "round";
  g.lineCap = "round";
  wings(g, record);
  lockup(g, record);
  g.restore();
  return canvas;
}

export function drawLivery(canvas, record) {
  return render(canvas, record, 2048);
}

export function drawBadge(canvas, record) {
  return render(canvas, record, 1280);
}
