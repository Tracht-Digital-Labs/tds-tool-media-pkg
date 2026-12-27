/**
 * Error level analysis: saves the JPEG once more and shows how much each pixel
 * changes. A viewing aid only; its picture never feeds the findings.
 */

/** A multiple of 16, so tile borders fall on the JPEG's own block grid. */
const TILE = 1024;
const QUALITY = 0.9;
/** Differences are a few steps out of 255; without gain the picture is black. */
const GAIN = 30;
/** The longer side of the picture shown. */
const MAX_SHOWN = 1600;

/** Replaces `after` with the amplified difference to `before`, opaque. */
export function amplifyDifference(before: Uint8ClampedArray, after: Uint8ClampedArray): void {
  for (let i = 0; i < after.length; i++) after[i] = i % 4 === 3 ? 255 : Math.abs(after[i]! - before[i]!) * GAIN;
}

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("no canvas");
  return { canvas, context };
}

const encode = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no image"))), type, quality));

/** Turned upright like the preview, but without colour conversion, which would hide the signal. */
const decode = (blob: Blob) => createImageBitmap(blob, { imageOrientation: "from-image", colorSpaceConversion: "none" });

export async function errorLevels(file: Blob): Promise<Blob> {
  const image = await decode(file);
  try {
    const scale = Math.min(1, MAX_SHOWN / Math.max(image.width, image.height));
    const shown = canvasOf(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));

    // Tile by tile at full resolution: scaling first would average the signal away.
    for (let y = 0; y < image.height; y += TILE) {
      for (let x = 0; x < image.width; x += TILE) {
        const w = Math.min(TILE, image.width - x);
        const h = Math.min(TILE, image.height - y);
        const tile = canvasOf(w, h);
        tile.context.drawImage(image, -x, -y);
        const before = tile.context.getImageData(0, 0, w, h);
        const again = await decode(await encode(tile.canvas, "image/jpeg", QUALITY));
        tile.context.drawImage(again, 0, 0);
        again.close();
        const after = tile.context.getImageData(0, 0, w, h);
        amplifyDifference(before.data, after.data);
        tile.context.putImageData(after, 0, 0);
        shown.context.drawImage(tile.canvas, x * scale, y * scale, w * scale, h * scale);
      }
    }
    return await encode(shown.canvas, "image/png");
  } finally {
    image.close();
  }
}
