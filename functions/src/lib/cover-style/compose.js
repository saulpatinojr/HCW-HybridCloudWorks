/**
 * compose.js — puts the finished cover together: the background, the object
 * the image model drew, then the words, stamp, meter and logo on top.
 *
 * The image model is asked for its object on one flat navy. That navy is never
 * exactly the background's, and pasted as it is it would show as a square. So
 * the flat colour is read from the picture's corners and made see-through, the
 * empty space around the object is cut away, and the picture's edges fade out.
 */
import { readFileSync } from 'node:fs';
import { backgroundSvg, overlaySvg, placeArt } from './layout.js';
import { ICON_BOX, lookFor } from './style.js';

/** How far a colour may be from the corners' (0 to 441) and still be background; and from where it is object. */
const KEY = Object.freeze({ clear: 16, solid: 52 });
/** Corners that differ by more than this are a scene, not a flat background: nothing is made see-through. */
const FLAT_LIMIT = 40;
/** The part of each side over which the picture fades out. */
const FADE = 0.07;
const CORNER = 0.05;
/** The side the picture is worked on at, in pixels. */
const WORK_SIZE = 768;
/** A pixel fainter than this (of 255) is not part of the object when its outline is measured. */
const VISIBLE = 40;

let sharpModule = null;
async function loadSharp() {
  sharpModule ??= (await import('sharp')).default;
  return sharpModule;
}

const smooth = (from, to, value) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The mean colour of the square of `side` pixels whose corner is at `left`, `top`. */
function meanColor(rgb, size, { left, top, side }) {
  const sum = [0, 0, 0];
  for (let y = top; y < top + side; y += 1) {
    for (let x = left; x < left + side; x += 1) {
      const at = (y * size + x) * 3;
      for (let channel = 0; channel < 3; channel += 1) sum[channel] += rgb[at + channel];
    }
  }
  return sum.map((value) => value / side ** 2);
}

/** The flat colour behind the object, or null when the corners do not agree on one. */
function flatColor(rgb, size) {
  const side = Math.max(1, Math.round(size * CORNER));
  const far = size - side;
  const corners = [[0, 0], [far, 0], [0, far], [far, far]].map(([left, top]) =>
    meanColor(rgb, size, { left, top, side })
  );
  const mean = [0, 1, 2].map((channel) => corners.reduce((sum, corner) => sum + corner[channel], 0) / 4);
  return corners.every((corner) => distance(corner, mean) <= FLAT_LIMIT) ? mean : null;
}

/** The smallest box around the visible pixels; the whole picture when there are none. */
function boundsOf(rgba, size) {
  let [left, top, right, bottom] = [size, size, -1, -1];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (rgba[(y * size + x) * 4 + 3] < VISIBLE) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  if (right < 0) return { left: 0, top: 0, width: size, height: size };
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * The object without its background.
 *
 * @param {Uint8Array} rgb - a square picture, three bytes a pixel
 * @param {number} size - its side in pixels
 * @returns {{ rgba: Buffer, bounds: { left: number, top: number, width: number, height: number } }}
 *   the same picture with four bytes a pixel, and the box the object fills
 */
export function cutOut(rgb, size) {
  const flat = flatColor(rgb, size);
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const from = (y * size + x) * 3;
      const color = [rgb[from], rgb[from + 1], rgb[from + 2]];
      const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
      const solid = flat ? smooth(KEY.clear, KEY.solid, distance(color, flat)) : 1;
      const to = (y * size + x) * 4;
      rgba.set(color, to);
      rgba[to + 3] = Math.round(255 * solid * smooth(0, size * FADE, edge));
    }
  }
  return { rgba, bounds: boundsOf(rgba, size) };
}

/**
 * The provider's logo in the top right corner, whole and in its own colours, as
 * a layer; none without a provider. The empty space around the drawing is cut
 * away first, so that every logo keeps the same distance from the two edges.
 */
async function iconLayers(lib, provider) {
  const { icon, iconWidth } = lookFor(provider);
  if (!icon) return [];
  const { right, top, width, height, opacity } = ICON_BOX;
  const veil = Buffer.from([0, 0, 0, Math.round(255 * opacity)]);
  // The SVG logos are drawn small: read at a higher density they stay sharp.
  const options = icon.endsWith('.svg') ? { density: 300 } : {};
  const { data, info } = await lib(readFileSync(new URL(`./assets/icons/${icon}`, import.meta.url)), options)
    .trim()
    .resize(iconWidth ?? width, height, { fit: 'inside' })
    .ensureAlpha()
    .composite([{ input: veil, raw: { width: 1, height: 1, channels: 4 }, tile: true, blend: 'dest-in' }])
    .png()
    .toBuffer({ resolveWithObject: true });
  return [{ input: data, left: right - info.width, top }];
}

/**
 * The finished cover as a 1200 by 630 PNG.
 *
 * @param {{ art: Buffer, brief: object, sharp?: Function }} input - `art` is the image model's picture;
 *   `sharp` is injectable for tests
 * @returns {Promise<{ buffer: Buffer, contentType: 'image/png' }>}
 */
export async function composeCover({ art, brief, sharp = null }) {
  const lib = sharp || (await loadSharp());
  const { data } = await lib(art)
    .resize(WORK_SIZE, WORK_SIZE, { fit: 'cover' })
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { rgba, bounds } = cutOut(data, WORK_SIZE);
  const place = placeArt(brief, bounds);
  const object = await lib(rgba, { raw: { width: WORK_SIZE, height: WORK_SIZE, channels: 4 } })
    .extract(bounds)
    .resize(place.width, place.height, { fit: 'fill' })
    .png()
    .toBuffer();
  const buffer = await lib(Buffer.from(backgroundSvg()))
    .composite([
      { input: object, left: place.left, top: place.top },
      { input: Buffer.from(overlaySvg(brief, place)), left: 0, top: 0 },
      ...(await iconLayers(lib, brief.provider)),
    ])
    .png({ compressionLevel: 9 })
    .toBuffer();
  return { buffer, contentType: 'image/png' };
}
