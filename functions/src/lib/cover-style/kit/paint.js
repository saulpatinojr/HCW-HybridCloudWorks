/**
 * paint.js — one drawing, two styles.
 *
 * Every object of the library (objects.js) and Bob (bob.js) say what a piece
 * of them IS: the body, a coloured part, a line. A brush says what that looks
 * like. Folio's brush draws white shapes in thick black line; Neo-flat's
 * fills them from emerald to blue, with gold parts and no outline. So an
 * object is drawn once and both styles have it.
 *
 * All shapes are SVG path data. The two helpers below write the usual ones.
 */
import { textShapes, textWidth } from '../outlines.js';

/** A box with round corners, as path data. */
export function box(x, y, width, height, radius = 0) {
  const r = Math.min(radius, width / 2, height / 2);
  const corner = (dx, dy) => (r ? `a${r} ${r} 0 0 1 ${dx} ${dy}` : '');
  return `M${x + r} ${y}h${width - 2 * r}${corner(r, r)}v${height - 2 * r}${corner(-r, r)}h${2 * r - width}${corner(-r, -r)}v${2 * r - height}${corner(r, -r)}Z`;
}

/** A circle, as path data. */
export const disc = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

const path = (d, look) => `<path d="${d}" ${look}/>`;
const stroke = (color, width) =>
  `fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;

/** Words on an object, made smaller until they fit `max`. */
function words(text, { x, y, size, max = Infinity, anchor = 'middle' }, font, fill) {
  const wide = textWidth(text, { font, size });
  const fitted = wide > max ? (size * max) / wide : size;
  return textShapes(text, { x, y: y - (size - fitted) * 0.36, size: fitted, font, fill, anchor });
}

/** The thickness of an outline, and of the lines inside it, in pixels at full size. */
export const LINE = Object.freeze({ outside: 13, inside: 8 });

/**
 * Folio: ink, one field colour and a sheet.
 *
 * @param {{ ink: string, field: string, sheet: string }} colors
 */
export const folioBrush = ({ ink, field, sheet }) => ({
  body: (d) => path(d, `${stroke(ink, LINE.outside).replace('fill="none"', `fill="${sheet}"`)}`),
  part: (d) => path(d, `${stroke(ink, LINE.inside).replace('fill="none"', `fill="${field}"`)}`),
  solid: (d) => path(d, `fill="${ink}"`),
  limb: (d, width = LINE.outside) => path(d, stroke(ink, width)),
  line: (d, width = LINE.inside) => path(d, stroke(ink, width)),
  mark: (d, width = 6) => path(d, stroke(ink, width)),
  words: (text, at) => words(text, at, 'folio/title', ink),
  wordsOnPart: (text, at) => words(text, at, 'folio/title', ink),
  wordsOnSolid: (text, at) => words(text, at, 'folio/heavy', field),
});

/** Neo-flat: the colours of the navy cover. The gradient itself is in the picture's <defs> (picture.js). */
export const neoBrush = ({ white, gold, goldLine, deep, limb, light }) => ({
  body: (d) => path(d, 'fill="url(#object)"'),
  part: (d) => path(d, `fill="${gold}"`),
  solid: (d) => path(d, `fill="${deep}"`),
  limb: (d, width = LINE.outside) => path(d, stroke(limb, width)),
  line: (d, width = LINE.inside) => path(d, `${stroke(white, width * 0.75)} opacity="0.9"`),
  mark: (d, width = 6) => path(d, stroke(goldLine, width * 0.75)),
  words: (text, at) => words(text, at, 'stamp/bold', white),
  wordsOnPart: (text, at) => words(text, at, 'stamp/bold', deep),
  wordsOnSolid: (text, at) => words(text, at, 'stamp/bold', light),
});
