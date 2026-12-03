import sharp from "sharp";

export type ImageArea = { left: number; top: number; right: number; bottom: number };

const MARGIN = 0.3;
const MIN_MARGIN = 0.05;
const MAX_SIDE_PIXELS = 1568;

export async function cropImage(image: Uint8Array, area: ImageArea): Promise<Uint8Array> {
  const { width = 0, height = 0 } = await sharp(image).rotate().metadata();
  const marginX = Math.max((area.right - area.left) * MARGIN, MIN_MARGIN);
  const marginY = Math.max((area.bottom - area.top) * MARGIN, MIN_MARGIN);
  const left = Math.max(0, Math.round((area.left - marginX) * width));
  const top = Math.max(0, Math.round((area.top - marginY) * height));
  const right = Math.min(width, Math.round((area.right + marginX) * width));
  const bottom = Math.min(height, Math.round((area.bottom + marginY) * height));
  const cropped = await sharp(image)
    .rotate()
    .extract({ left, top, width: right - left, height: bottom - top })
    .resize({
      width: MAX_SIDE_PIXELS,
      height: MAX_SIDE_PIXELS,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 90 })
    .toBuffer();
  return new Uint8Array(cropped);
}

const MIN_SIDE_PIXELS = 400;
const MIN_AREA_PIXELS = 400_000;

export async function readableImage(image: Uint8Array): Promise<Uint8Array | undefined> {
  try {
    const { width = 0, height = 0 } = await sharp(image).rotate().metadata();
    if (Math.min(width, height) < MIN_SIDE_PIXELS || width * height < MIN_AREA_PIXELS) {
      return undefined;
    }
    const resized = await sharp(image)
      .rotate()
      .resize({
        width: MAX_SIDE_PIXELS,
        height: MAX_SIDE_PIXELS,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 90 })
      .toBuffer();
    return new Uint8Array(resized);
  } catch {
    return undefined;
  }
}
