/** type.js — cutting words into lines and finding the size at which they fit. `textWidth` measures in the pack's fonts. */

const wordsOf = (text) => String(text || '').split(/\s+/).filter(Boolean);

/** Every way to cut `words` into `count` lines, as arrays of lines. */
function cuts(words, count) {
  if (count === 1) return [[words.join(' ')]];
  const all = [];
  for (let first = 1; first <= words.length - count + 1; first += 1) {
    for (const rest of cuts(words.slice(first), count - 1)) all.push([words.slice(0, first).join(' '), ...rest]);
  }
  return all;
}

/** The cut whose longest line is shortest. */
function evenLines(words, count, measure) {
  const widest = (lines) => Math.max(...lines.map(measure));
  return cuts(words, Math.min(count, words.length)).reduce((best, lines) => (widest(lines) < widest(best) ? lines : best));
}

/** The longest title that is set: about a hundred characters. */
const MAX_WORDS = 18;
const STEP = 2;

/**
 * A title's lines and size. The lines given are kept when they fit at `keep`
 * or larger; otherwise the words are cut into `counts` lines, more of them as
 * the letters get smaller.
 *
 * @param {Function} textWidth
 * @param {string[]} given
 * @param {{ font: string, spacing: (size: number) => number, lastRoom: number, width: number, max: number, keep: number, min: number, counts: number[] }} room -
 *   `lastRoom` is what the last line needs beside its words, as a part of the size
 * @returns {{ lines: string[], size: number, widthOf: (line: string) => number }}
 */
export function fitTitle(textWidth, given, { font, spacing, lastRoom, width, max, keep, min, counts }) {
  const measure = (size) => (line) => textWidth(line, { font, size, spacing: spacing(size) });
  const widest = (lines, size) => Math.max(...lines.map((line, index) => measure(size)(line) + (index === lines.length - 1 ? size * lastRoom : 0)));
  const done = (lines, size) => ({ lines, size, widthOf: measure(size) });
  const own = given.filter(Boolean);
  for (let size = max; own.length > 1 && size >= keep; size -= STEP) if (widest(own, size) <= width) return done(own, size);
  const words = wordsOf(own.join(' '));
  if (words.length > MAX_WORDS) words.splice(MAX_WORDS, words.length, '\u2026');
  let lines = [''];
  for (let size = max; words.length && size >= min; size -= STEP) {
    lines = evenLines(words, size > keep ? counts[0] : counts[1], measure(size));
    if (widest(lines, size) <= width) return done(lines, size);
  }
  // One word too long for the room at the smallest size: squeeze to it.
  return done(lines, Math.floor((min * width) / Math.max(width, widest(lines, min))));
}

/** A sentence in at most two lines that fit `width`, or none. */
export function sentenceLines(textWidth, text, { font, size, width }) {
  const words = wordsOf(text);
  const measure = (line) => textWidth(line, { font, size });
  for (const count of [1, 2]) {
    if (words.length < count) break;
    const lines = evenLines(words, count, measure);
    if (lines.every((line) => measure(line) <= width)) return lines;
  }
  return [];
}
