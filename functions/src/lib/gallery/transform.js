/**
 * Pure `sharp`-backed image manipulation for the Admin Image Gallery:
 * crop, rotate (90° steps), flip/flop, resize (maxWidth/maxHeight),
 * format conversion (WebP / PNG / JPEG), quality, and EXIF stripping.
 *
 * Reuses `sharp` already depended on by `functions/package.json` for
 * certification badge normalization (`badge-image.js`).
 */
import sharp from 'sharp';
import { sha256Hex } from './measure.js';
import { refuse } from './shared.js';

export const MAX_TRANSFORM_BYTES = 15 * 1024 * 1024;
export const MAX_DIMENSION = 8192;

export const TRANSFORM_FORMATS = Object.freeze({
  webp: { ext: 'webp', contentType: 'image/webp' },
  png: { ext: 'png', contentType: 'image/png' },
  jpeg: { ext: 'jpg', contentType: 'image/jpeg' },
});

const ALLOWED_ROTATIONS = new Set([0, 90, 180, 270]);

function positiveIntOrNull(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) return Number.NaN;
  return n;
}

function nonNegativeIntOrNull(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) return Number.NaN;
  return n;
}

/**
 * Validate and normalize a transform request body.
 * Returns `{ ok: true, options }` or `{ ok: false, status: 400, error }`.
 */
export function validateTransformOptions(body = {}) {
  const rotate = body.rotate === undefined || body.rotate === null ? 0 : Number(body.rotate);
  if (!ALLOWED_ROTATIONS.has(rotate)) {
    return refuse(400, 'rotate must be 0, 90, 180, or 270');
  }

  const flip = Boolean(body.flip);
  const flop = Boolean(body.flop);

  const maxWidth = positiveIntOrNull(body.maxWidth);
  if (Number.isNaN(maxWidth) || (maxWidth !== null && maxWidth > MAX_DIMENSION)) {
    return refuse(400, `maxWidth must be an integer between 1 and ${MAX_DIMENSION}`);
  }

  const maxHeight = positiveIntOrNull(body.maxHeight);
  if (Number.isNaN(maxHeight) || (maxHeight !== null && maxHeight > MAX_DIMENSION)) {
    return refuse(400, `maxHeight must be an integer between 1 and ${MAX_DIMENSION}`);
  }

  const rawFormat = String(body.format || 'webp')
    .trim()
    .toLowerCase()
    .replace(/^jpg$/, 'jpeg');
  if (!Object.hasOwn(TRANSFORM_FORMATS, rawFormat)) {
    return refuse(400, 'format must be webp, png, or jpeg');
  }

  const qualityRaw = body.quality === undefined || body.quality === null ? 85 : Number(body.quality);
  if (!Number.isFinite(qualityRaw) || qualityRaw < 1 || qualityRaw > 100) {
    return refuse(400, 'quality must be a number between 1 and 100');
  }
  const quality = Math.round(qualityRaw);

  let crop = null;
  if (body.crop !== undefined && body.crop !== null) {
    if (typeof body.crop !== 'object') return refuse(400, 'crop must be an object');
    const left = nonNegativeIntOrNull(body.crop.left);
    const top = nonNegativeIntOrNull(body.crop.top);
    const width = positiveIntOrNull(body.crop.width);
    const height = positiveIntOrNull(body.crop.height);
    if ([left, top, width, height].some((v) => v === null || Number.isNaN(v))) {
      return refuse(400, 'crop requires non-negative integer left/top and positive integer width/height');
    }
    crop = { left, top, width, height };
  }

  return {
    ok: true,
    options: { crop, rotate, flip, flop, maxWidth, maxHeight, format: rawFormat, quality },
  };
}

/**
 * Apply orientation/EXIF strip, rotate/flip/flop, optional crop, optional
 * max-dimension resize, and format encoding to `inputBuffer`.
 */
export async function transformImageBuffer(inputBuffer, rawOptions = {}) {
  if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length === 0) {
    return refuse(400, 'Image bytes are required');
  }
  if (inputBuffer.length > MAX_TRANSFORM_BYTES) {
    return refuse(413, `Image exceeds the ${MAX_TRANSFORM_BYTES} byte limit`);
  }

  const validated = validateTransformOptions(rawOptions);
  if (!validated.ok) return validated;
  const { crop, rotate, flip, flop, maxWidth, maxHeight, format, quality } = validated.options;

  // Step 1: auto-orient (strips EXIF orientation) and apply user rotate/flip/flop
  // so crop bounds match the visual orientation shown in the editor.
  let stage = sharp(inputBuffer, { failOn: 'none' }).rotate();
  if (rotate) stage = stage.rotate(rotate);
  if (flip) stage = stage.flip();
  if (flop) stage = stage.flop();

  let pipeline;
  if (crop) {
    const oriented = await stage.toBuffer({ resolveWithObject: true });
    const imgW = oriented.info.width;
    const imgH = oriented.info.height;
    if (crop.left + crop.width > imgW || crop.top + crop.height > imgH) {
      return refuse(
        400,
        `crop (${crop.left},${crop.top} ${crop.width}x${crop.height}) exceeds image bounds (${imgW}x${imgH})`
      );
    }
    pipeline = sharp(oriented.data).extract(crop);
  } else {
    pipeline = stage;
  }

  if (maxWidth || maxHeight) {
    pipeline = pipeline.resize({
      width: maxWidth || undefined,
      height: maxHeight || undefined,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  if (format === 'webp') {
    pipeline = pipeline.webp({ quality });
  } else if (format === 'jpeg') {
    pipeline = pipeline.jpeg({ quality, mozjpeg: true });
  } else {
    pipeline = pipeline.png({ compressionLevel: 9 });
  }

  const { data: buffer, info } = await pipeline.toBuffer({ resolveWithObject: true });
  if (buffer.length > MAX_TRANSFORM_BYTES) {
    return refuse(413, `Transformed image exceeds the ${MAX_TRANSFORM_BYTES} byte limit`);
  }

  const spec = TRANSFORM_FORMATS[format];
  return {
    ok: true,
    buffer,
    width: info.width,
    height: info.height,
    bytes: buffer.length,
    format,
    ext: spec.ext,
    contentType: spec.contentType,
    sha256: sha256Hex(buffer),
  };
}
