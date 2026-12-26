// Original, deterministic illustrations. The center of each panorama is
// also the hood crop. Leave the lower center quiet for editable lettering.
export const flightNames = {
  starship: "Starship · Mars",
  falcon: "Falcon Heavy · Ascent",
  dragon: "Dragon · Orbit",
};

const width = 2048,
  height = 640;
const tau = Math.PI * 2;
function gradient(g, ...colors) {
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}
function fill(ctx, ink, shape) {
  ctx.fillStyle = ink;
  ctx.fill(new Path2D(shape));
}
function oval(ctx, x, y, rx, ry, ink) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, tau);
  ctx.fillStyle = ink;
  ctx.fill();
}
function stroke(ctx, ink, size, shape) {
  ctx.strokeStyle = ink;
  ctx.lineWidth = size;
  ctx.stroke(new Path2D(shape));
}
function glow(ctx, x, y, r, ink) {
  const g = gradient(ctx.createRadialGradient(x, y, 0, x, y, r), ink, ink + "44", ink + "00");
  oval(ctx, x, y, r, r, g);
}
function sky(ctx, rand, night, accent) {
  ctx.fillStyle = gradient(ctx.createLinearGradient(0, 0, 0, height), night, "#080e20", night);
  ctx.fillRect(0, 0, width, height);
  glow(ctx, 1100, 400, 620, accent);
  for (let i = 0; i < 1150; i++) {
    const x = rand() * width,
      y = rand() * height,
      r = 0.55 + rand() ** 6 * 2.3;
    ctx.globalAlpha = 0.24 + 0.75 * rand();
    oval(ctx, x, y, r, r, "#effaff");
    if (r > 2.65) {
      glow(ctx, x, y, 19, "#8ddcff");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x - 1, y - 10, 2, 20);
      ctx.fillRect(x - 9, y - 1, 18, 2);
    }
  }
  ctx.globalAlpha = 1;
}
function mars(ctx, rand, fire, light) {
  glow(ctx, 1320, 230, 267, fire);
  oval(
    ctx,
    1320,
    230,
    151,
    151,
    gradient(ctx.createLinearGradient(1260, 86, 1350, 375), light, fire, "#842b31", "#281932"),
  );
  ctx.save();
  ctx.clip();
  // Ragged albedo bands, clipped to the planetary disc.
  for (let j = 0; j < 48; j++) {
    const x = 1150 + rand() * 250,
      y = 115 + rand() * 250;
    for (let i = 0; i < 14; i++) {
      const t = i * 7;
      oval(
        ctx,
        x + t,
        y - t * 0.16 + rand() * 14,
        12 + rand() * 21,
        2 + rand() * 7,
        rand() > 0.6 ? "#ffd5a612" : "#68273a13",
      );
    }
  }
  ctx.restore();
  for (let j = 0; j < 5; j++) {
    const y0 = 334 + j * 62;
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let x = 0; x <= width + 8; x += 8) {
      const y =
        y0 +
        45 * Math.sin(x * 0.008 + 1.2 * j) +
        16 * Math.cos(x * 0.024 + j) +
        9 * Math.sin(x * 0.055) +
        10 * rand();
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = ["#ce5638", "#883040", "#4b1d36", "#29182e", "#120f24"][j];
    ctx.fill();
  }
  stroke(ctx, light + "b0", 2, "M 302 523 Q 1140 -85 1742 238");
  stroke(ctx, light + "50", 2, "M 312 544 Q 1140 -72 1744 245");
}
function earth(ctx, rand, blue, light, capsule) {
  ctx.save();
  ctx.translate(capsule ? 895 : 1250, capsule ? 390 : 352);
  ctx.rotate(capsule ? 0.17 : -0.18);
  const radius = 2150;
  const g = ctx.createRadialGradient(0, radius, 0, 0, radius, radius + 170);
  for (const [y, color] of [
    [-550, "#050a1b"],
    [-130, "#0b1c42"],
    [-38, blue],
    [0, light],
    [6, "#f5ffff"],
    [12, light],
    [38, blue + "76"],
    [170, blue + "00"],
  ]) {
    g.addColorStop((radius + y) / (radius + 170), color);
  }
  ctx.fillStyle = g;
  ctx.fillRect(-1500, -190, 3000, 900);
  for (let i = 0; i < 440; i++) {
    const x = rand() * 2740 - 1370;
    const y = radius - Math.sqrt(radius * radius - x * x) + rand() ** 1.8 * 235 + 18;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(x / radius);
    oval(ctx, 0, 0, 8 + rand() * 72, 0.7 + rand() * 4, "#d5faff27");
    ctx.restore();
  }
  ctx.restore();
  if (!capsule) {
    glow(ctx, 1280, 332, 225, "#ff9651");
    glow(ctx, 1280, 332, 118, "#ffdd92");
    oval(ctx, 1280, 332, 27, 27, "#fffacc");
  }
}
// Metal highlights run across each cylindrical body in craft-local space.
function metal(ctx, y, r) {
  return gradient(
    ctx.createLinearGradient(0, y - r, 0, y + r),
    "#97b1c6",
    "#ffffff",
    "#dce8ee",
    "#8ca0b4",
    "#374960",
  );
}
function jet(ctx, x, y, r, reach, ink) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(reach / 400, r / 28);
  const trail = gradient(ctx.createLinearGradient(-400, 0, 0, 0), ink + "00", ink + "88", ink, "#ffffd5");
  fill(ctx, trail, "M0 -23 Q-140 -28 -400 0 Q-170 26 0 23Z");
  fill(ctx, "#fffaf0", "M0 -14 L-156 0 L0 14Z");
  ctx.restore();
}
function starship(ctx) {
  ctx.save();
  ctx.translate(984, 261);
  ctx.rotate(-0.47);
  glow(ctx, -199, 0, 120, "#ff8044");
  jet(ctx, -174, -15, 29, 540, "#ff5e25");
  jet(ctx, -174, 15, 30, 510, "#ff9822");
  fill(ctx, "#172337", "M-180 -31H-150V31H-180Z");
  fill(ctx, metal(ctx, -53, 52), "M-174 -36L-166 -87H-107L-44 -36ZM78 -34L135 -61L163 -55L157 -24Z");
  fill(ctx, "#111729", "M-174 32L-166 85H-108L-42 32ZM84 33L139 62L161 56L155 26Z");
  fill(ctx, metal(ctx, 0, 41), "M-171 -40H95Q169 -39 211 0Q170 38 95 40H-171Z");
  fill(ctx, "#111827", "M-171 18H119Q164 19 211 0Q163 40 95 40H-171Z");
  stroke(ctx, "#e8f6ff", 3, "M-171 -40H95Q169 -39 211 0");
  for (let x = -156; x < 109; x += 14) stroke(ctx, "#23375248", 1.5, `M${x} -39V17`);
  for (const x of [-151, -59, 89]) stroke(ctx, "#121f30", 4, `M${x} -39V18`);
  for (let x = 120; x < 165; x += 11) oval(ctx, x, -5, 3.7, 5, "#0b1c33");
  fill(ctx, "#e0edf4", "M-154 -75H-115L-77 -46H-156Z");
  stroke(ctx, "#acbdcf", 3, "M-161 78L-112 78L-61 41");
  ctx.restore();
}
function heavy(ctx) {
  ctx.save();
  ctx.translate(1034, 257);
  ctx.rotate(-0.78);
  glow(ctx, -157, 0, 94, "#ff853d");
  for (const y of [-35, 0, 35]) {
    const top = y === 0 ? 106 : 23;
    jet(ctx, -138, y, 23, y ? 360 : 480, "#ff8623");
    ctx.fillStyle = "#202734";
    ctx.fillRect(-144, y - 15, 23, 30);
    ctx.fillStyle = metal(ctx, y, 16);
    ctx.fillRect(-127, y - 16, top + 127, 32);
    ctx.fillStyle = "#1d2632";
    ctx.fillRect(-119, y - 16, 10, 32);
    ctx.fillRect(top - 44, y - 16, 15, 32);
    if (y) {
      fill(ctx, metal(ctx, y, 16), `M23 ${y - 16}Q53 ${y - 13} 63 ${y}Q53 ${y + 13} 23 ${y + 16}Z`);
      stroke(ctx, "#192031", 4, `M-130 ${y + Math.sign(y) * 15}l71 ${-Math.sign(y) * 8}`);
    }
    ctx.fillStyle = "#335682";
    ctx.fillRect(-74, y - 5, 21, 10);
  }
  fill(ctx, metal(ctx, 0, 25), "M84 -16L99 -24H153 Q184 -24 204 0 Q184 24 153 24H99L84 16Z");
  stroke(ctx, "#536683", 2, "M106 -23V23M150 -23V23");
  ctx.restore();
}
function dragon(ctx) {
  ctx.save();
  ctx.translate(1028, 254);
  ctx.rotate(-0.29);
  fill(ctx, "#080d1b", "M-156 -81H-26V81H-156Z");
  ctx.fillStyle = metal(ctx, 0, 83);
  ctx.fillRect(-153, -81, 130, 162);
  ctx.fillStyle = "#102646";
  ctx.fillRect(-152, -24, 129, 91);
  ctx.beginPath();
  for (let x = -150; x <= -23; x += 12) {
    ctx.moveTo(x, -24);
    ctx.lineTo(x, 67);
  }
  for (let y = -20; y < 68; y += 12) {
    ctx.moveTo(-152, y);
    ctx.lineTo(-25, y);
  }
  ctx.strokeStyle = "#62b9d0";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  fill(ctx, "#dae6fa", "M-148 -80L-141 -115L-18 -84ZM-148 80L-141 112L-20 82Z");
  ctx.fillStyle = "#1c2731";
  ctx.fillRect(-28, -85, 16, 170);
  fill(ctx, metal(ctx, 0, 88), "M-12 -86Q86 -73 135 -39Q161 0 135 39Q86 73 -12 86Z");
  fill(ctx, "#122035", "M17 -71Q68 -60 105 -45L97 -24Q64 -38 25 -40ZM17 71Q68 60 105 45L97 24Q64 38 25 40Z");
  for (const y of [-15, 15]) {
    oval(ctx, 85, y, 12, 11, "#08131e");
    oval(ctx, 85, y, 8, 7, "#295797");
    oval(ctx, 29, 2 * y, 6, 5, "#20344f");
  }
  stroke(ctx, "#182335", 4, "M126 -44Q150 0 126 44M-6 -85V85");
  stroke(ctx, "#ffffff", 3, "M-12 -86Q86 -73 135 -39");
  ctx.restore();
}

export function flightArt(style, colors, rand) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const [night, accent, bright, halo] = colors;
  sky(ctx, rand, night, halo);
  if (style === "starship") {
    mars(ctx, rand, accent, bright);
    starship(ctx);
  } else {
    const capsule = style === "dragon";
    earth(ctx, rand, accent, bright, capsule);
    stroke(
      ctx,
      bright + "aa",
      2,
      capsule ? "M210 400Q1240 -50 1620 192T1990 260" : "M210 436Q1240 82 1830 145",
    );
    if (capsule) {
      glow(ctx, 739, 185, 120, "#91eaff");
      oval(
        ctx,
        739,
        185,
        59,
        59,
        gradient(ctx.createLinearGradient(697, 148, 780, 224), "#ecfeff", "#8aaad3", "#364569"),
      );
      oval(ctx, 757, 192, 55, 55, "#1e2451");
      dragon(ctx);
    } else heavy(ctx);
  }
  const fade = gradient(ctx.createLinearGradient(0, 370, 0, height), night + "00", night + "aa", night);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 370, width, height - 370);
  return canvas;
}
