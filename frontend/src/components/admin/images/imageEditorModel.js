/**
 * Pure geometry and canvas-rendering helpers for ImageEditorModal.
 */

/**
 * How a file is read into pixels everywhere in the editor and the upload
 * panel: turned the way its orientation tag says, as lib/imageUpload.js does
 * when it removes camera details. Without it a phone photo is shown, cropped
 * and saved sideways once the tag is gone.
 */
export const UPRIGHT = Object.freeze({ imageOrientation: 'from-image' });

export const ASPECT_PRESETS = Object.freeze([
  { key: 'free', label: 'Free', ratio: null },
  { key: '16:9', label: '16:9 Hero', ratio: 16 / 9 },
  { key: '4:3', label: '4:3 Card', ratio: 4 / 3 },
  { key: '1:1', label: '1:1 Square', ratio: 1 },
]);

export const MAX_WIDTH_PRESETS = Object.freeze([
  { value: '', label: 'Original' },
  { value: '1920', label: '1920 px' },
  { value: '1280', label: '1280 px' },
  { value: '800', label: '800 px' },
]);

export const FORMAT_OPTIONS = Object.freeze([
  { value: 'webp', label: 'WebP', mime: 'image/webp', ext: 'webp' },
  { value: 'png', label: 'PNG', mime: 'image/png', ext: 'png' },
  { value: 'jpeg', label: 'JPEG', mime: 'image/jpeg', ext: 'jpg' },
]);

/** Visual dimensions after 90°/270° rotation swaps width and height. */
export function orientedDimensions(width, height, rotate) {
  if (!width || !height) return { width: 0, height: 0 };
  return rotate === 90 || rotate === 270 ? { width: height, height: width } : { width, height };
}

/** Largest centered crop rectangle fitting `ratio` inside `width × height`. */
export function computeCropForAspect(width, height, ratio) {
  if (!width || !height || !ratio) return null;
  const current = width / height;
  if (Math.abs(current - ratio) < 0.005) {
    return { left: 0, top: 0, width, height };
  }
  if (current > ratio) {
    const cropW = Math.max(1, Math.round(height * ratio));
    return { left: Math.floor((width - cropW) / 2), top: 0, width: cropW, height };
  }
  const cropH = Math.max(1, Math.round(width / ratio));
  return { left: 0, top: Math.floor((height - cropH) / 2), width, height: cropH };
}

/** Compute final output pixel dimensions after crop + maxWidth resize. */
export function computeOutputDimensions(
  naturalWidth,
  naturalHeight,
  { rotate, aspectKey, maxWidth }
) {
  const oriented = orientedDimensions(naturalWidth, naturalHeight, rotate);
  if (!oriented.width || !oriented.height) return { width: 0, height: 0, crop: null };
  const preset = ASPECT_PRESETS.find((p) => p.key === aspectKey);
  const crop = preset?.ratio
    ? computeCropForAspect(oriented.width, oriented.height, preset.ratio)
    : null;
  const baseW = crop ? crop.width : oriented.width;
  const baseH = crop ? crop.height : oriented.height;
  const cap = maxWidth ? Number(maxWidth) : 0;
  if (cap > 0 && baseW > cap) {
    return { width: cap, height: Math.max(1, Math.round((baseH * cap) / baseW)), crop };
  }
  return { width: baseW, height: baseH, crop };
}

export async function renderFileWithCanvas(
  file,
  { rotate, flip, flop, crop, width, height, format, quality }
) {
  const spec = FORMAT_OPTIONS.find((f) => f.value === format) || FORMAT_OPTIONS[0];
  const bitmap = await createImageBitmap(file, UPRIGHT);
  try {
    const oriented = orientedDimensions(bitmap.width, bitmap.height, rotate);
    const stage = document.createElement('canvas');
    stage.width = oriented.width;
    stage.height = oriented.height;
    const sctx = stage.getContext('2d');
    sctx.translate(stage.width / 2, stage.height / 2);
    if (rotate) sctx.rotate((rotate * Math.PI) / 180);
    sctx.scale(flop ? -1 : 1, flip ? -1 : 1);
    sctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);

    const sx = crop ? crop.left : 0;
    const sy = crop ? crop.top : 0;
    const sw = crop ? crop.width : stage.width;
    const sh = crop ? crop.height : stage.height;
    const out = document.createElement('canvas');
    out.width = width || sw;
    out.height = height || sh;
    out.getContext('2d').drawImage(stage, sx, sy, sw, sh, 0, 0, out.width, out.height);

    const q = format === 'png' ? undefined : quality / 100;
    const blob = await new Promise((resolve) => out.toBlob(resolve, spec.mime, q));
    if (!blob) throw new Error('Browser could not encode the edited image');
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'edited-image';
    return new File([blob], `${baseName}.${spec.ext}`, {
      type: spec.mime,
      lastModified: Date.now(),
    });
  } finally {
    bitmap.close?.();
  }
}
