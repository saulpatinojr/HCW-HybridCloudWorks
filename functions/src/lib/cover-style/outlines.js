/**
 * outlines.js — words as shapes.
 *
 * The server has no fonts installed, so an SVG `<text>` would come out in a
 * stand-in font or not at all. Each letter is therefore kept as a drawn shape
 * (assets/fonts/, made by scripts/covers/build-cover-fonts.py), and a line of
 * text is its letters placed side by side. It also means nothing an
 * article says can reach the SVG as markup: a letter is looked up, never
 * pasted in.
 */
import { readFileSync } from 'node:fs';

/** The font units in one em; every shape is stored at this scale. */
const UNITS = 1000;

/**
 * The files in assets/fonts/. Named here one by one so that the check on the CI
 * filters (scripts/ci-filters.test.mjs) can see which files this module reads.
 */
const FONT_FILES = ['house', 'azure', 'gcp', 'github', 'stamp'];

let fonts = null;
/** Every font file by its name, read the first time a cover is drawn and then kept. */
function readFonts() {
  const read = {};
  for (const file of FONT_FILES) {
    read[file] = JSON.parse(readFileSync(new URL(`./assets/fonts/${file}.json`, import.meta.url), 'utf8'));
  }
  return read;
}

/** One of the site's own fonts by its name in style.js, `<file>/<weight>`. */
function face(name) {
  fonts ??= readFonts();
  const [file, weight] = name.split('/');
  return fonts[file][weight];
}

/** The letters of `text` the font has; one it lacks loses its accent, or is left out. */
function lettersOf(text, { glyphs }) {
  const letters = [];
  for (const char of String(text ?? '').normalize('NFC')) {
    if (Object.hasOwn(glyphs, char)) letters.push(char);
    else letters.push(...[...char.normalize('NFKD')].filter((part) => Object.hasOwn(glyphs, part)));
  }
  return letters;
}

/** Each letter with its distance from the start of the line, and the line's width, in pixels. */
function placeLetters(data, text, { size, spacing = 0 }) {
  const scale = size / UNITS;
  const letters = lettersOf(text, data);
  let x = 0;
  const placed = letters.map((char, index) => {
    const at = x;
    const pair = data.kern[char + (letters[index + 1] ?? '')] || 0;
    x += (data.glyphs[char][0] + pair) * scale + spacing;
    return { shape: data.glyphs[char][1], at };
  });
  return { placed, width: letters.length ? x - spacing : 0, scale };
}

const round = (value) => Math.round(value * 100) / 100;

/**
 * The two things a drawing needs to set words, for one collection of fonts.
 *
 * @param {(font: string) => { glyphs: Record<string, [number, string]>, kern: Record<string, number> }} faceOf - a font by its name
 */
export function lettersFrom(faceOf) {
  /** How wide a line of text is, in pixels. */
  const textWidth = (text, { font, ...type }) => placeLetters(faceOf(font), text, type).width;

  /**
   * A line of text as SVG shapes.
   *
   * @param {string} text
   * @param {{ x: number, y: number, font: string, size: number, spacing?: number, fill: string,
   *   opacity?: number, anchor?: 'start'|'middle'|'end' }} options - `y` is the baseline
   * @returns {string} SVG
   */
  function textShapes(text, { x, y, fill, opacity = 1, anchor = 'start', font, ...type }) {
    const { placed, width, scale } = placeLetters(faceOf(font), text, type);
    const start = x - width * ({ middle: 0.5, end: 1 }[anchor] ?? 0);
    const shapes = placed
      .filter(({ shape }) => shape)
      .map(
        ({ shape, at }) =>
          `<path transform="translate(${round(start + at)} ${round(y)}) scale(${scale})" d="${shape}"/>`
      );
    return `<g fill="${fill}" opacity="${opacity}">${shapes.join('')}</g>`;
  }

  return { textWidth, textShapes };
}

/** Words in the site's own fonts, the files above. */
export const { textWidth, textShapes } = lettersFrom(face);
