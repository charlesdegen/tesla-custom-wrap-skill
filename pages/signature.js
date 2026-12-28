// V2 designs use the original artwork as a passive image. Projects only
// serialize a catalog ID. No URL, bitmap or executable content is imported.
const loaded = new Map();
const TAU = 2 * Math.PI;

function context(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d", { willReadFrequently: true });
}

async function readMark(record) {
  const image = new Image();
  const url = new URL("./marks/" + record.file + "?v=" + record.revision, import.meta.url).href;
  image.src = url;
  try {
    await image.decode();
  } catch {
    // Allow a transient edge failure to recover without discarding the grid.
    image.src = url + "&retry=1";
    await image.decode();
  }
  const w = image.naturalWidth,
    h = image.naturalHeight;
  const scale = 640 / Math.max(w, h);
  const g = context(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  const { width, height } = g.canvas;
  g.drawImage(image, 0, 0, width, height);
  // Measure ink, not the size of an empty square around a wide wordmark.
  const { data } = g.getImageData(0, 0, width, height);
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!data[4 * (y * width + x) + 3]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) throw new Error("Empty logo");
  return { image: g.canvas, left, top, width: right - left + 1, height: bottom - top + 1 };
}

async function mark(record) {
  const id = record.id;
  if (!loaded.has(id)) {
    // Bound decoded image memory when browsing several collections.
    if (loaded.size >= 32) loaded.delete(loaded.keys().next().value);
    const job = readMark(record).catch(() => {
      if (loaded.get(id) === job) loaded.delete(id);
      throw new Error("Couldn’t load the " + record.name + " logo. Select the design to retry.");
    });
    loaded.set(id, job);
  }
  return loaded.get(id);
}

function path(g, d, color, width = 0) {
  const p = typeof d === "string" ? new Path2D(d) : d;
  if (width) {
    g.lineWidth = width;
    g.strokeStyle = color;
    g.stroke(p);
  } else {
    g.fillStyle = color;
    g.fill(p);
  }
}
function rect(g, x, y, w, h, color) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function circle(x, y, r) {
  const p = new Path2D();
  p.arc(x, y, r, 0, TAU);
  return p;
}
function gradient(g, x, y, u, v, ...colors) {
  const dye = g.createLinearGradient(x, y, u, v);
  colors.forEach((color, i) => dye.addColorStop(i / (colors.length - 1), color));
  return dye;
}
function flipped(g, paint) {
  for (const dir of [-1, 1]) {
    g.save();
    g.scale(dir, 1);
    paint();
    g.restore();
  }
}
function tone(color) {
  return color
    .slice(1)
    .match(/../g)
    .reduce((sum, c, i) => sum + parseInt(c, 16) * [0.21, 0.72, 0.07][i], 0);
}
function inks(record) {
  const [base, a, b] = record.colors;
  const [type, trim] = Math.abs(tone(base) - tone(a)) >= Math.abs(tone(base) - tone(b)) ? [a, b] : [b, a];
  return { base, trim, type, plate: record.plate };
}

// The graphic underneath the mark is a solid field, sized around the original
// aspect ratio. Never recolor, skew, mirror or stretch the supplied artwork.
function emblem(g, record, logo, x, y, size) {
  const { plate, base, type, trim } = inks(record);
  const tech = record.group === "Tech";
  const wide = logo.width > logo.height * 1.36;
  g.save();
  g.translate(x, y);
  g.scale(size / 400, size / 400);
  const outline = new Path2D();
  let boxW = 314,
    boxH = 303;
  if (record.group === "NHL") {
    // Rounded rink corners leave room for the tips of wide wings and shields.
    const h = wide ? 145 : 179;
    outline.roundRect(-199, -h, 398, h * 2, 78);
    boxW = 343;
    boxH = 2 * h - 48;
  } else if (wide || tech) {
    const h = wide ? 145 : 190;
    outline.roundRect(-202, -h, 404, h * 2, tech ? 51 : 76);
    boxW = tech ? 290 : 348;
    boxH = wide ? 222 : 265;
  } else if (record.group === "NFL") {
    outline.moveTo(-180, -156);
    outline.quadraticCurveTo(0, -214, 180, -156);
    outline.bezierCurveTo(184, 64, 158, 120, 0, 196);
    outline.bezierCurveTo(-158, 120, -184, 64, -180, -156);
    outline.closePath();
    boxW = 281;
    boxH = 254;
  } else {
    outline.arc(0, 0, 190, 0, TAU);
    boxW = boxH = record.group === "MLB" ? 304 : 316;
  }
  path(g, outline, base, 43);
  path(g, outline, type, 26);
  path(g, outline, trim, 15);
  path(g, outline, plate);
  const fit = Math.min(boxW / logo.width, boxH / logo.height);
  const w = fit * logo.width,
    h = fit * logo.height;
  const offset = record.group === "NFL" && !wide ? -18 : 0;
  g.imageSmoothingQuality = "high";
  g.drawImage(logo.image, logo.left, logo.top, logo.width, logo.height, -w / 2, offset - h / 2, w, h);
  g.restore();
}

function lettering(g, word, font, x, y, width, height, color, slant = 0) {
  g.save();
  g.font = font;
  const m = g.measureText(word);
  const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight || m.width;
  const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent || 100;
  g.translate(x, y);
  g.transform(1, 0, slant, 1, 0, 0);
  g.scale(width / w, height / h);
  g.fillStyle = color;
  g.fillText(word, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent);
  g.restore();
}

function pinstripes(g, { base, type, trim }) {
  for (let x = -1024; x < 1024; x += 28) rect(g, x, -320, 3, 640, type + "45");
  flipped(g, () => {
    const sweep = "M-20 131 Q430 207 724 -60 T1240 -275";
    path(g, sweep, base, 160);
    path(g, sweep, type, 112);
    path(g, sweep, trim, 85);
    path(g, sweep, base, 46);
    // Double baseball seam with angled stitches around both wheel arches.
    g.save();
    g.translate(894, 201);
    g.rotate(-2.86);
    for (let i = 0; i < 42; i++) {
      g.rotate(0.05);
      path(g, "M342 -13L363 0L386 -13", type, 6);
    }
    g.restore();
  });
  path(g, "M-380 -185 Q32 -124 510 -186L590 76 Q352 217 -380 167Z", base);
  path(g, "M-172 136 Q264 124 574 77 L481 150 Q262 135 -172 164Z", trim);
}

function hardwood(g, { base, trim, type }) {
  flipped(g, () => {
    path(g, "M72 268L810 -320H1180V-104L295 297Z", trim);
    path(g, "M-130 334L779 -320H854L82 333Z", type);
    for (let i = 0; i < 4; i++) path(g, "M" + (240 + i * 45) + " 298l720 -520", base, 18);
    // The lane, arc and center circle continue onto the quarter panels.
    g.save();
    g.translate(900, 40);
    g.rotate(-0.48);
    path(g, circle(0, 0, 312), type + "b0", 9);
    path(g, circle(0, 0, 139), type + "c0", 9);
    path(g, "M360 -139 H0 M360 139 H0 M-335 0H320", type + "aa", 8);
    g.restore();
  });
  path(g, "M-532 -94L626 -220L500 149L-510 185Z", base);
  for (let i = 0; i < 3; i++) path(g, "M" + (437 - 30 * i) + " 120l-23 32h22l23 -32Z", type);
}

function gridiron(g, { base, type, trim }) {
  flipped(g, () => {
    path(g, "M342 320L738 -320H950L556 320Z", trim);
    path(g, "M520 320L916 -320H972L576 320Z", type);
    path(g, "M587 320L983 -320H1001L604 320Z", type);
    for (let x = 60; x < 1100; x += 38) {
      const h = x % 190 === 60 ? 79 : 30;
      rect(g, x, -288, 6, h, type + "ac");
      rect(g, x, 288 - h, 6, h, type + "ac");
    }
    for (let x = 0; x < 5; x++) path(g, "M" + (710 + x * 65) + " 155l95 -156l-95 -156", type + "60", 12);
  });
  path(g, "M-454 -186H621L477 171H-473Z", base);
  path(g, "M-200 129H486L464 157H-210Z", trim);
}

function ice(g, { base, type, trim }) {
  // Jersey sleeve bands climb over each wheel. Keep the ice markings out
  // of the nameplate and above the continuous hem projected on the rockers.
  flipped(g, () => {
    const sleeve = "M558 382L665 -176Q684 -274 825 -274H1040";
    path(g, sleeve, type, 164);
    path(g, sleeve, base, 129);
    path(g, sleeve, trim, 92);
    path(g, sleeve, base, 15);
    g.translate(864, -22);
    g.scale(0.87, 0.87);
    path(g, circle(0, 0, 149), type, 10);
    path(g, circle(0, 0, 22), type);
    // Face-off hash marks, with opposing Ls around the dot.
    for (const sign of [-1, 1]) {
      g.save();
      g.scale(1, sign);
      path(g, "M-26 148V186M26 148V186M-98 26H-39V88M98 26H39V88", type, 10);
      g.restore();
    }
  });
  path(g, "M-107 127H481L469 156H-119Z", trim);
  path(g, "M-107 127H481", type, 7);
}

function iceRacing(g, { base, trim, type }) {
  // Tapered stick blades and paired skate cuts sweeping into a checkered flag.
  path(g, "M-1040 -277L-382 -89V94L-1040 -35Z", trim);
  for (let i = 0; i < 2; i++)
    path(g, "M-1040 " + (-215 + 103 * i) + "l656 156", trim === type ? base : type, 14);
  path(g, "M-246 103L129 17Q190 5 234 -41L520 -320H738L326 48Q261 102 179 109L-246 146Z", trim);
  path(g, "M-124 49L113 -8Q162 -19 205 -63L468 -320", type, 21);
  path(g, "M-60 -26L128 -88L390 -320", type, 8);
  path(g, "M-164 176L206 134Q273 126 331 74L765 -320H816L336 98Q282 142 222 148Z", type);
  g.save();
  g.transform(1, -0.23, -0.36, 1, 323, 147);
  for (let i = 0; i < 15; i++) {
    for (let j = i % 2; j < 3; j += 2) rect(g, i * 52, j * 52, 52, 52, i % 4 ? trim : type);
  }
  g.restore();
}

function technology(g, record, { type, trim, base }) {
  const product = record.id.slice(5);
  const accent = gradient(g, -850, -290, 850, 290, trim, type, trim);
  flipped(g, () => {
    if (["nvidia", "codex", "palantir"].includes(product)) {
      // Routed copper traces, offset vias and angular terminal brackets.
      for (let i = 0; i < 10; i++) {
        const x = 602 + i * 42,
          y = -250 + i * 53;
        const start = i < 5 ? -360 : 360;
        path(g, "M" + (x - 180) + " " + start + "L" + x + " " + y + "H1100", i % 3 ? trim : type, 7);
        path(g, circle(x, y, 12), base);
        path(g, circle(x, y, 12), type, 4);
      }
      path(g, "M770 -253L554 0L770 253", trim, 38);
      path(g, "M839 -253L623 0L839 253", type, 9);
    } else if (product === "block") {
      for (let x = 555; x < 1125; x += 104)
        for (let y = -356; y < 400; y += 120) {
          g.save();
          g.translate(x, y);
          path(g, "M0 60L-52 30V-30L0 -60L52 -30V30Z M0 0L52 -30 M0 0L-52 -30 M0 0V60", accent, 5);
          g.restore();
        }
    } else if (product === "anthropic") {
      for (let i = 0; i < 24; i++) {
        g.save();
        g.translate(925, 180);
        g.rotate((i * TAU) / 24);
        path(g, "M30 -8 L710 -34L738 12L32 11Z", i % 4 ? trim : type);
        g.restore();
      }
    } else if (product === "skunk-works" || product === "tesla") {
      for (let i = 0; i < 5; i++)
        path(
          g,
          "M" + (95 + 130 * i) + " 235L1124 " + (-526 + 125 * i) + "V" + (-340 + 110 * i) + "Z",
          i === 1 ? type : trim,
        );
    } else {
      for (let i = 0; i < 11; i++) {
        const h = 104 + i * 21;
        path(g, "M-80 " + h + "Q527 " + (340 + i * 30) + " 1070 " + (-490 + i * 58), accent, i % 4 ? 6 : 17);
      }
      if (product === "gemini" || product === "grok") {
        for (let i = 0; i < 38; i++) {
          const x = 544 + ((i * 149) % 513),
            y = ((i * 77) % 640) - 320;
          const r = i % 9 === 0 ? 17 : 4;
          path(g, circle(x, y, r), type);
        }
      }
    }
  });
  rect(g, -1024, -320, 2048, 640, gradient(g, -885, 0, 885, 0, base + "00", base, base, base, base + "00"));
  path(g, "M-162 137H483", accent, 8);
}

function racingStripes(g, { base, type, trim }) {
  path(g, "M-1100 -252L-516 -47L-180 -157L1010 -400V-88L240 118L-390 204L-1100 -63Z", trim);
  path(g, "M-1100 -123L-431 85L1100 -271V-202L-437 129L-1100 -83Z", type);
  for (let i = 0; i < 5; i++) {
    const x = 76 + i * 74;
    path(g, "M" + x + " 249l322 -569h" + (60 - i * 9) + "l-322 569Z", i === 0 ? type : base);
  }
  for (let i = 0; i < 3; i++) path(g, "M-1024 " + (-268 + i * 27) + "l498 161", type, 7);
  // Perspective grid of checks trailing away from the doors.
  for (let i = 0; i < 17; i++) {
    for (let j = 0; j < 3; j++) {
      if ((i + j) % 2) continue;
      const x = 276 + i * 47 - j * 14,
        y = 121 - i * 11 + j * 42;
      path(g, "M" + x + " " + y + "l47 -11l-14 42l-47 11Z", i % 4 ? trim : type);
    }
  }
}

// The racing edition sets the mark into a swept panel. Keep the space
// immediately behind it uniform, including on monochrome tech identities.
function racingSide(g, record, logo) {
  const colors = inks(record);
  const { base, type, trim, plate } = colors;
  rect(g, -1024, -320, 2048, 640, base);
  if (record.group === "NHL") iceRacing(g, colors);
  else racingStripes(g, colors);
  path(g, "M-496 -320H267L-85 320H-786Z", type);
  path(g, "M-522 -320H228L-124 320H-762Z", base);
  path(g, "M-460 -320H187L-165 320H-692Z", trim);
  path(g, "M-432 -320H149L-203 320H-655Z", plate);
  const factor = Math.min(374 / logo.width, 337 / logo.height);
  const w = logo.width * factor,
    h = logo.height * factor;
  g.imageSmoothingQuality = "high";
  g.drawImage(logo.image, logo.left, logo.top, logo.width, logo.height, -277 - w / 2, -h / 2, w, h);
}

function side(g, record, logo, racing) {
  if (racing) return racingSide(g, record, logo);
  const colors = inks(record);
  const { base, type, trim } = colors;
  rect(g, -1024, -320, 2048, 640, base);
  if (record.group === "MLB") pinstripes(g, colors);
  else if (record.group === "NBA") hardwood(g, colors);
  else if (record.group === "NFL") gridiron(g, colors);
  else if (record.group === "NHL") ice(g, colors);
  else technology(g, record, colors);
  const tech = record.group === "Tech",
    baseball = record.group === "MLB";
  const word = tech || baseball ? record.title : record.title.toUpperCase();
  const face = baseball
    ? "italic 900 189px Georgia, serif"
    : record.group === "NFL"
      ? "900 174px Rockwell, Georgia, serif"
      : "900 174px 'Arial Black', Arial, sans-serif";
  const width = Math.min(550, 222 + word.length * 62);
  const left = 205 - width / 2;
  const top = record.city.toUpperCase().split("").join("\u200a");
  const topWidth = Math.min(494, 143 + record.city.length * 25);
  if (record.id === "tech-nvidia") {
    lettering(g, "ACCELERATED", face, -68, -91, 518, 81, type);
    lettering(g, "COMPUTING", face, -68, 19, 487, 83, trim);
  } else {
    lettering(g, top, "bold 100px Arial, sans-serif", 205 - topWidth / 2, -129, topWidth, 46, type);
    lettering(g, word, face, left, -52, width, baseball ? 142 : 151, type, tech || baseball ? 0 : -0.11);
  }
  emblem(g, record, logo, -310, 0, 368);
}

function ends(g, record, logo, racing) {
  const { base, type, trim } = inks(record);
  rect(g, -512, -512, 1024, 1024, base);
  if (record.group === "NHL") {
    // The center line rolls from hood to nose and down the tailgate.
    // Keep the crest clear of the shut lines when the rear chart shrinks.
    if (racing) {
      rect(g, -175, -512, 350, 1024, record.plate);
      flipped(g, () => {
        rect(g, 175, -512, 23, 1024, trim);
        rect(g, 209, -512, 12, 1024, type);
        for (let i = 0; i < 20; i++) {
          const y = i * 56 - 560;
          path(g, "M231 " + y + "l118 -67v29l-118 67Z", i % 2 ? type : trim);
        }
      });
    } else {
      rect(g, -44, -512, 88, 1024, trim);
      for (let y = -510; y < 512; y += 60) rect(g, -17, y, 34, 34, base);
      path(g, circle(0, 0, 222), type, 12);
      flipped(g, () => {
        path(g, "M50 -512V512M217 -30H253M217 30H253", type, 11);
        rect(g, 281, -512, 12, 1024, type);
        rect(g, 308, -512, 57, 1024, trim);
      });
    }
    emblem(g, record, logo, 0, 0, 348);
    return;
  }
  if (racing) {
    rect(g, -212, -512, 424, 1024, type);
    rect(g, -193, -512, 386, 1024, base);
    rect(g, -179, -512, 358, 1024, trim);
    rect(g, -159, -512, 318, 1024, record.plate);
    const fit = Math.min(267 / logo.width, 254 / logo.height);
    const w = logo.width * fit,
      h = logo.height * fit;
    g.imageSmoothingQuality = "high";
    g.drawImage(logo.image, logo.left, logo.top, logo.width, logo.height, -w / 2, -h / 2, w, h);
    flipped(g, () => {
      for (let j = 0; j < 22; j++) {
        const x = j % 2 === 0 ? 229 : 278;
        rect(g, x, j * 49 - 538, 49, 49, trim);
      }
    });
    return;
  }
  flipped(g, () => {
    // Leave a central gap to keep the twin stripes legible across the
    // hood shut line and the lower edge of the bumper.
    rect(g, 13, -512, 68, 1024, trim);
    rect(g, 90, -512, 12, 1024, type);
    rect(g, 114, -512, 5, 1024, type);
    if (record.group === "MLB") {
      for (let x = 153; x < 451; x += 23) rect(g, x, -512, 2, 1024, type + "62");
    } else if (record.group === "NBA") {
      for (let i = 0; i < 4; i++)
        path(g, circle(0, -350, 398 + i * 33), i === 1 ? trim : type + "57", i === 1 ? 18 : 5);
    } else if (record.group === "NFL") {
      for (let i = 0; i < 3; i++)
        path(
          g,
          "M189 " + (-202 + i * 53) + "L448 " + (-402 + i * 53),
          i === 0 ? trim : type,
          i === 0 ? 38 : 13,
        );
    } else {
      for (let i = 0; i < 6; i++)
        path(g, "M" + (151 + i * 19) + " -512v330l235 240v500", i % 2 ? type + "60" : trim + "a0", 5);
    }
  });
  emblem(g, record, logo, 0, 0, 320);
}

export async function drawSignature(canvas, record, racing) {
  const logo = await mark(record);
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.translate(canvas.width / 2, canvas.height / 2);
  side(g, record, logo, racing);
  const end = context(1024, 1024);
  end.translate(512, 512);
  ends(end, record, logo, racing);
  return end.getImageData(0, 0, 1024, 1024);
}

export async function drawBadge(canvas, record, racing) {
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.fillStyle = record.colors[0];
  g.fillRect(0, 0, canvas.width, canvas.height);
  const logo = await mark(record);
  g.save();
  g.setTransform(canvas.width / 1230, 0, 0, canvas.height / 615, canvas.width / 2, canvas.height / 2);
  side(g, record, logo, racing);
  g.restore();
}
