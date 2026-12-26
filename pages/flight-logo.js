// SpaceX header wordmark. Source and provenance in docs/spaceflight-assets.md.
// Keep all subpaths together so the counter in the P stays transparent.
const pathData = [
  "M33.4556 7.10059C35.9425 7.10059 37.5024 8.14389 37.5024 9.99707V11.2383C37.5024 13.2081 36.1594 14.0693 33.6704 14.0693H24.7524V18.4062H21.3345V7.10059H33.4556Z",
  "M146.805 0.544922V0.561523C141.398 1.00137 120.15 3.63015 105.414 18.4062H99.9458L100.557 17.7988C103.641 14.8268 117.282 2.23051 146.803 0.542969L146.805 0.544922Z",
  "M56.2397 18.4043H52.1655L50.3599 15.9287H39.8169L41.6274 14H48.9526L45.4292 9.17285L47.5093 6.62012L56.2397 18.4043Z",
  "M72.1841 7.09863C74.0086 7.09865 75.3021 7.72865 75.6343 9.07031H62.8081V16.2803H75.6343C75.2694 17.7734 74.4885 18.4042 72.2827 18.4043H62.5786C60.9037 18.4043 59.3268 17.7248 59.3267 15.9209V9.58203C59.3267 7.778 60.9037 7.09868 62.5786 7.09863H72.1841Z",
  "M90.7222 12.834H83.8247V16.2803H95.6489V18.4043H80.3481V10.8975H90.7222V12.834Z",
  "M120.998 18.4043H115.584L110.775 14.9082H110.777C111.663 14.2168 112.602 13.5232 113.51 12.9014L120.998 18.4043Z",
  "M12.9351 7.09863C14.8252 7.09865 15.9037 8.0272 16.2358 9.07031H3.59424V11.5049H13.3979V11.5029C15.3722 11.6154 16.5677 12.4597 16.5679 14.0488V15.8535C16.5677 17.6083 15.5242 18.4014 13.4331 18.4014H3.43018C1.52352 18.4014 0.428522 17.6897 0.112793 16.2783H13.4849V13.6934H3.54541C1.70432 13.7036 0.459473 12.8582 0.459473 11.3691V9.58203C0.459473 7.87612 1.66924 7.09863 3.77686 7.09863H12.9351Z",
  "M24.7524 12H33.0435C34.3863 12 34.5356 11.5512 34.5356 10.7412V10.2979C34.5356 9.50218 34.3371 9.07228 32.8774 9.07227H24.7729L24.7524 12Z",
  "M109.604 9.87891C108.627 10.4554 107.562 11.1202 106.646 11.7334L100.298 7.09863H105.705L109.604 9.87891Z",
  "M109.607 9.88086L109.604 9.87891L109.607 9.87793V9.88086Z",
  "M95.811 9.07031H80.3481V7.09863H95.811V9.07031Z",
].join("");

export const wordmarkAspect = 147 / 19;

export function drawWordmark(ctx, width, height, inkWidth = width) {
  const scale = Math.min(inkWidth / 147, height / 19);
  ctx.save();
  ctx.translate((width - 147 * scale) / 2, (height - 19 * scale) / 2);
  ctx.scale(scale, scale);
  ctx.fillStyle = "#fff";
  ctx.fill(new Path2D(pathData));
  ctx.restore();
}

// Space around the vector lets a soft shadow follow the logo over sunlit
// clouds and exhaust. Use the artwork height, excluding padding, for scale.
export const paddedMark = { width: 1290, height: 410, inkWidth: 980 };

export function drawBackedMark(ctx) {
  const { width, height, inkWidth } = paddedMark;
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.filter = "blur(37px)";
  ctx.fillStyle = "rgba(2, 6, 14, .81)";
  ctx.beginPath();
  ctx.roundRect(-inkWidth / 2 - 34, -76, inkWidth + 40, 172, 80);
  ctx.fill();
  ctx.restore();
  drawWordmark(ctx, width, height, inkWidth);
}
