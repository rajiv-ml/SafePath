/** Advisory thresholds only. Low texture can also produce a small Laplacian variance. */
export function qualityTips(source: HTMLCanvasElement): string[] {
  const tips: string[] = [];
  const long = Math.max(source.width, source.height);
  if (long < 640 || Math.min(source.width, source.height) < 480) {
    tips.push(
      "Low resolution. Try a photo at least 640 by 480 pixels in either orientation.",
    );
  }

  // Bound the pixel scan and use a consistent scale across camera resolutions.
  const scale = Math.min(1, 640 / long);
  const sample = document.createElement("canvas");
  const w = (sample.width = Math.max(1, Math.round(source.width * scale)));
  const h = (sample.height = Math.max(1, Math.round(source.height * scale)));
  const ctx = sample.getContext("2d");
  if (!ctx) return tips;
  ctx.drawImage(source, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const gray = new Float32Array(w * h);
  let dark = 0;
  let bright = 0;
  for (let i = 0; i < gray.length; i++) {
    const j = i * 4;
    const luma =
      0.299 * pixels[j] + 0.587 * pixels[j + 1] + 0.114 * pixels[j + 2];
    gray[i] = luma;
    if (luma < 45) dark++;
    if (luma > 240) bright++;
  }

  if (dark > gray.length * 0.75) {
    tips.push("The photo looks dark. Try brighter, even daylight.");
  } else if (bright > gray.length * 0.55) {
    tips.push("The photo looks washed out. Avoid glare or lower the exposure.");
  } else if (w >= 3 && h >= 3) {
    let sum = 0;
    let squares = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const edge =
          gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4 * gray[i];
        sum += edge;
        squares += edge * edge;
      }
    }
    const n = (w - 2) * (h - 2);
    if (squares / n - (sum / n) ** 2 < 35) {
      tips.push(
        "Road detail may be blurry. Hold the camera steady and tap the road to focus.",
      );
    }
  }
  return tips;
}
