import { downloadFile } from "./projects.js";
const $ = (id) => document.getElementById(id);
function label() {
  return $("vehicle").textContent + " · " + $("variant").textContent;
}
// Render only the preview sheet to a new canvas. The export map has its own
// alpha channel and must stay independent of preview lighting and labels.
export function saveSheet(views, slug, series = "views") {
  const sheet = document.createElement("canvas");
  const w = 960,
    h = series === "views" ? 640 : 480,
    gap = 24,
    head = 132;
  sheet.width = w * 2 + gap * 3;
  sheet.height = head + (h + gap) * Math.ceil(views.length / 2) + 78;
  const ctx = sheet.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.fillStyle = "#1b2d48";
  ctx.font = "bold 48px system-ui";
  ctx.fillText(label(), gap, 78, sheet.width - 480);
  ctx.textAlign = "right";
  ctx.font = "600 30px system-ui";
  ctx.fillStyle = "#2153dc";
  ctx.fillText("Wrap Studio", sheet.width - gap, 76);
  ctx.textAlign = "left";
  views.forEach(({ name, canvas }, i) => {
    const x = gap + (i % 2) * (w + gap),
      y = head + Math.floor(i / 2) * (h + gap);
    const ratio = Math.min(w / canvas.width, h / canvas.height);
    const cw = canvas.width * ratio,
      ch = canvas.height * ratio;
    ctx.drawImage(canvas, x + (w - cw) / 2, y + (h - ch) / 2, cw, ch);
    ctx.fillStyle = "#304465";
    ctx.font = "600 24px system-ui";
    ctx.fillText(name, x + 24, y + 42);
  });
  ctx.fillStyle = "#526074";
  ctx.font = "25px system-ui";
  ctx.fillText("3D preview  /  Use Download wrap PNG for Tesla Paint Shop", gap, sheet.height - 33);
  sheet.toBlob((blob) => {
    if (blob) downloadFile(blob, slug + "-" + series + ".png");
  });
}
export function reviewSheet(views, slug) {
  const dialog = $("proofDialog"),
    grid = $("proofGrid");
  $("proofModel").textContent = label() + " · Select a view to inspect it on the car.";
  const angles = ["iso", "side", "right", "front", "rear", "top"];
  grid.replaceChildren(
    ...views.map(({ name, canvas }, i) => {
      const b = document.createElement("button"),
        tag = document.createElement("span");
      tag.textContent = name;
      b.append(canvas, tag);
      b.onclick = () => {
        dialog.close();
        document.querySelector('[data-view="' + angles[i] + '"]').click();
      };
      return b;
    }),
  );
  $("saveProof").onclick = () => saveSheet(views, slug);
  dialog.onclose = () => {
    grid.replaceChildren();
    $("saveProof").onclick = null;
  };
  dialog.showModal();
}
