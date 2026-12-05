/**
 * Pure `sharp`-backed image manipulation for the Admin Image Gallery:
 * crop, rotate (90° steps), flip/flop, resize (maxWidth/maxHeight),
 * format conversion (WebP / PNG / JPEG), quality, and EXIF stripping.
 */
import sharp from 'sharp';
import { sha256Hex } from './measure.js';
import { refuse } from './shared.js';

export const MAX_TRANSFORM_BYTES = 15 * 1024 * 1024;
export const MAX_DIMENSION = 8192;

/**
 * The most pixels (width times height) the editor will open (#2030). A
 * compressed file of a few kilobytes can open into a picture of hundreds of
 * millions of pixels and take the memory of the whole function app, so the
 * size is read from the file's header first and refused before anything is
 * decoded. Fifty million is above a 48-megapixel phone photo (8064 x 6048)
 * and about 200 MB once opened. sharp's own `limitInputPixels` is set to the
 * same number as a second guard.
 * https://sharp.pixelplumbing.com/api-constructor
 */
export const MAX_INPUT_PIXELS = 50_000_000;

/**
 * How every picture is opened. `failOn: 'none'` is kept on purpose: a photo
 * with a small fault (a truncated end, a bad marker) still opens, as it did
 * before; the pixel limit, not `failOn`, is what stops a picture too large.
 */
const SHARP_INPUT = Object.freeze({ failOn: 'none', limitInputPixels: MAX_INPUT_PIXELS });

const TOO_MANY_PIXELS = `The picture is too large to edit: the editor opens pictures of up to ${MAX_INPUT_PIXELS} pixels (width times height).`;
const NOT_A_PICTURE = 'The file is not a picture the editor can open.';

export const TRANSFORM_FORMATS = Object.freeze({
  webp: { ext: 'webp', contentType: 'image/webp' },
  png: { ext: 'png', contentType: 'image/png' },
  jpeg: { ext: 'jpg', contentType: 'image/jpeg' },
});

const ALLOWED_ROTATIONS = new Set([0, 90, 180, 270]);

function intInRangeOrNull(value, min, max) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : Number.NaN;
}

function parseCrop(rawCrop) {
  if (rawCrop === undefined || rawCrop === null) return { ok: true, crop: null };
  if (typeof rawCrop !== 'object') return refuse(400, 'crop must be an object');
  const left = intInRangeOrNull(rawCrop.left, 0, MAX_DIMENSION);
  const top = intInRangeOrNull(rawCrop.top, 0, MAX_DIMENSION);
  const width = intInRangeOrNull(rawCrop.width, 1, MAX_DIMENSION);
  const height = intInRangeOrNull(rawCrop.height, 1, MAX_DIMENSION);
  const valid = [left, top, width, height].every((v) => v !== null && !Number.isNaN(v));
  return valid
    ? { ok: true, crop: { left, top, width, height } }
    : refuse(400, 'crop requires non-negative integer left/top and positive integer width/height');
}

function optionError({ rotate, maxWidth, maxHeight, format, quality }) {
  const checks = [
    [!ALLOWED_ROTATIONS.has(rotate), 'rotate must be 0, 90, 180, or 270'],
    [Number.isNaN(maxWidth), `maxWidth must be an integer between 1 and ${MAX_DIMENSION}`],
    [Number.isNaN(maxHeight), `maxHeight must be an integer between 1 and ${MAX_DIMENSION}`],
    [!Object.hasOwn(TRANSFORM_FORMATS, format), 'format must be webp, png, or jpeg'],
    [!Number.isFinite(quality) || quality < 1 || quality > 100, 'quality must be a number between 1 and 100'],
  ];
  return checks.find(([failed]) => failed)?.[1] ?? null;
}

/**
 * Validate and normalize a transform request body.
 * Returns `{ ok: true, options }` or `{ ok: false, status: 400, error }`.
 */
export function validateTransformOptions(body = {}) {
  const rotate = body.rotate === undefined || body.rotate === null ? 0 : Number(body.rotate);
  const maxWidth = intInRangeOrNull(body.maxWidth, 1, MAX_DIMENSION);
  const maxHeight = intInRangeOrNull(body.maxHeight, 1, MAX_DIMENSION);
  const format = String(body.format || 'webp')
    .trim()
    .toLowerCase()
    .replace(/^jpg$/, 'jpeg');
  const quality = body.quality === undefined || body.quality === null ? 85 : Number(body.quality);

  const err = optionError({ rotate, maxWidth, maxHeight, format, quality });
  if (err) return refuse(400, err);

  const cropRes = parseCrop(body.crop);
  if (!cropRes.ok) return cropRes;

  return {
    ok: true,
    options: {
      crop: cropRes.crop,
      rotate,
      flip: Boolean(body.flip),
      flop: Boolean(body.flop),
      maxWidth,
      maxHeight,
      format,
      quality: Math.round(quality),
    },
  };
}

function encodePipeline(pipeline, format, quality) {
  if (format === 'webp') return pipeline.webp({ quality });
  if (format === 'jpeg') return pipeline.jpeg({ quality, mozjpeg: true });
  return pipeline.png({ compressionLevel: 9 });
}

async function applyCropStage(stage, crop) {
  if (!crop) return { ok: true, pipeline: stage };
  const oriented = await stage.toBuffer({ resolveWithObject: true });
  const { width: imgW, height: imgH } = oriented.info;
  if (crop.left + crop.width > imgW || crop.top + crop.height > imgH) {
    return refuse(
      400,
      `crop (${crop.left},${crop.top} ${crop.width}x${crop.height}) exceeds image bounds (${imgW}x${imgH})`
    );
  }
  return { ok: true, pipeline: sharp(oriented.data, SHARP_INPUT).extract(crop) };
}

function inputBufferProblem(inputBuffer) {
  if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length === 0) {
    return refuse(400, 'Image bytes are required');
  }
  if (inputBuffer.length > MAX_TRANSFORM_BYTES) {
    return refuse(413, `Image exceeds the ${MAX_TRANSFORM_BYTES} byte limit`);
  }
  return null;
}

/**
 * Whether the picture may be opened, read from its header alone: 400 when it
 * is not a picture sharp can read, 413 when it has more than
 * `MAX_INPUT_PIXELS`; null when it may.
 */
async function pictureSizeProblem(inputBuffer) {
  let meta;
  try {
    // Only the header is read here, so sharp's own limit is lifted for this
    // one call: the number is compared below, with a sentence for a person.
    meta = await sharp(inputBuffer, { failOn: 'none', limitInputPixels: false }).metadata();
  } catch {
    return refuse(400, NOT_A_PICTURE);
  }
  if (!meta.width || !meta.height) return refuse(400, NOT_A_PICTURE);
  return meta.width * meta.height > MAX_INPUT_PIXELS ? refuse(413, TOO_MANY_PIXELS) : null;
}

/**
 * Apply orientation/EXIF strip, rotate/flip/flop, optional crop, optional
 * max-dimension resize, and format encoding to `inputBuffer`.
 */
export async function transformImageBuffer(inputBuffer, rawOptions = {}) {
  const precheck = inputBufferProblem(inputBuffer) || validateTransformOptions(rawOptions);
  if (precheck && precheck.ok === false) return precheck;
  const { crop, rotate, flip, flop, maxWidth, maxHeight, format, quality } = precheck.options;
  const sizeProblem = await pictureSizeProblem(inputBuffer);
  if (sizeProblem) return sizeProblem;

  let stage = sharp(inputBuffer, SHARP_INPUT).rotate();
  if (rotate) stage = stage.rotate(rotate);
  if (flip) stage = stage.flip();
  if (flop) stage = stage.flop();

  const cropped = await applyCropStage(stage, crop);
  if (!cropped.ok) return cropped;

  let pipeline = cropped.pipeline;
  if (maxWidth || maxHeight) {
    pipeline = pipeline.resize({
      width: maxWidth || undefined,
      height: maxHeight || undefined,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  const { data: buffer, info } = await encodePipeline(pipeline, format, quality).toBuffer({
    resolveWithObject: true,
  });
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
