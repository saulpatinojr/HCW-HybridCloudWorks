/**
 * render.js — an article's pictures as PNG files, from its form.
 *
 * kit/picture.js draws them as SVG. Every letter and logo in that SVG is
 * already a shape or an embedded picture, so nothing here needs a font or the
 * network, and the same form gives the same bytes every time.
 */
import { drawCover, drawSet } from './kit/picture.js';
import { SIZES } from './kit/values.js';

let sharpModule = null;
async function loadSharp() {
  sharpModule ??= (await import('sharp')).default;
  return sharpModule;
}

const pngOf = (lib, svg) => lib(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();

/** The slot a picture is stored under: `hero`, `square`, `mini1`… */
const slotOf = (name) => (name === 'cover' ? 'hero' : name.replace('-', ''));

/**
 * @param {{ form: import('./kit/form.js').PictureForm, only?: 'cover'|null, sharp?: Function|null }} input -
 *   `only: 'cover'` leaves out the square and the mini pictures; `sharp` is injectable for tests
 * @returns {Promise<{ slot: string, buffer: Buffer, contentType: 'image/png', width: number, height: number, mini?: object }[]>} the cover first
 */
export async function renderPictures({ form, only = null, sharp = null }) {
  const lib = sharp || (await loadSharp());
  const drawn = only === 'cover' ? [{ name: 'cover', svg: drawCover(form), ...SIZES.cover }] : drawSet(form);
  const pictures = [];
  // One after the other: a set is six pictures at most, and the server has little memory.
  for (const { name, svg, ...rest } of drawn) {
    pictures.push({ slot: slotOf(name), buffer: await pngOf(lib, svg), contentType: 'image/png', ...rest });
  }
  return pictures;
}
