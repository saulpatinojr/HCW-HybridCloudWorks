/**
 * layout.js — everything on the cover that is drawn in code: the background,
 * and the layer of words, stamp and meter that goes over the object. The
 * positions are the hand-drawn cover's (style.js), and text that is longer
 * than that cover's is made smaller until it fits its half.
 */
import { readFileSync } from 'node:fs';
import { ART_ZONES, COLORS, COVER_HEIGHT, COVER_WIDTH, TILT, lookFor } from './style.js';
import { textShapes, textWidth } from './outlines.js';

const LEFT = 72;
/** The words stay left of this line, where the object's half begins. */
const TEXT_WIDTH = 490;

const TITLE = Object.freeze({ max: 78, min: 44, step: 2, fourLinesFrom: 56, firstBaseline: 212 });
const LINE_HEIGHT = 86 / 78;
/** The logo with the site's name, for dark backgrounds, and where it stands. Its artwork is 432.8 by 64. */
const LOGO = Object.freeze({ file: './assets/logo-wide-on-dark.svg', x: 70, y: 526, width: 300, height: 44.4 });
const METER = Object.freeze({ x: 610, y: 492, width: 440, height: 22 });

const svg = (content, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${COVER_WIDTH}" height="${COVER_HEIGHT}" viewBox="0 0 ${COVER_WIDTH} ${COVER_HEIGHT}">${defs}${content}</svg>`;

/** The navy that turns azure in the lower right, the faint dots and the bar along the top. */
export function backgroundSvg() {
  const dots = [];
  for (let x = 20; x < COVER_WIDTH; x += 40) {
    for (let y = 20; y < COVER_HEIGHT; y += 40) dots.push(`<circle cx="${x}" cy="${y}" r="1.2"/>`);
  }
  return svg(
    `<rect width="${COVER_WIDTH}" height="${COVER_HEIGHT}" fill="url(#bg)"/>` +
      `<g fill="${COLORS.white}" opacity="0.05">${dots.join('')}</g>` +
      `<rect width="${COVER_WIDTH}" height="6" fill="${COLORS.azure}"/>`,
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${COLORS.navy}"/><stop offset="0.6" stop-color="${COLORS.navy}"/><stop offset="1" stop-color="${COLORS.azureDeep}"/></linearGradient></defs>`
  );
}

const wordsOf = (text) => String(text || '').split(/\s+/).filter(Boolean);

/** Every way to cut `words` into `count` lines, as arrays of lines. */
function cuts(words, count) {
  if (count === 1) return [[words.join(' ')]];
  const all = [];
  for (let first = 1; first <= words.length - count + 1; first += 1) {
    for (const rest of cuts(words.slice(first), count - 1)) {
      all.push([words.slice(0, first).join(' '), ...rest]);
    }
  }
  return all;
}

/** The cut whose longest line is shortest. */
function evenLines(words, count, measure) {
  const widest = (lines) => Math.max(...lines.map(measure));
  return cuts(words, Math.min(count, words.length)).reduce((best, lines) =>
    widest(lines) < widest(best) ? lines : best
  );
}

const titleType = (font, size) => ({ font, size, spacing: (-2 * size) / TITLE.max });

/** The longest title that is set: about a hundred characters. */
const MAX_TITLE_WORDS = 18;

/**
 * The title's lines and size. The lines given are kept when they fit;
 * otherwise the words are cut into three even lines, then four once the
 * letters are small, and the size goes down until they fit.
 *
 * @param {string[]} lines
 * @param {string} font - a name from style.js
 * @returns {{ lines: string[], size: number }}
 */
export function fitTitle(lines, font) {
  const titleWidth = (size) => (line) => textWidth(line, titleType(font, size));
  const given = lines.filter(Boolean);
  const fits = (candidate, size) => candidate.every((line) => titleWidth(size)(line) <= TEXT_WIDTH);
  if (given.length > 1 && fits(given, TITLE.fourLinesFrom)) {
    let size = TITLE.max;
    while (!fits(given, size)) size -= TITLE.step;
    return { lines: given, size };
  }
  const words = wordsOf(given.join(' '));
  if (words.length > MAX_TITLE_WORDS) {
    words.length = MAX_TITLE_WORDS;
    words.push('\u2026');
  }
  let best = null;
  for (let size = TITLE.max; size >= TITLE.min; size -= TITLE.step) {
    best = { lines: evenLines(words, size > TITLE.fourLinesFrom ? 3 : 4, titleWidth(size)), size };
    if (fits(best.lines, size)) return best;
  }
  // One word too long for the column at the smallest size: squeeze to it.
  const widest = Math.max(...best.lines.map(titleWidth(best.size)));
  return { lines: best.lines, size: Math.floor((best.size * TEXT_WIDTH) / widest) };
}

/** The sentence under the title in at most two lines that fit, or none. */
function subtitleLines(text, font) {
  const words = wordsOf(text);
  const measure = (line) => textWidth(line, { font, size: 24 });
  for (const count of [1, 2]) {
    if (words.length < count) break;
    const lines = evenLines(words, count, measure);
    // One line only when it is short; two even lines read better beside the object.
    if (lines.every((line) => measure(line) <= (count === 1 ? 400 : TEXT_WIDTH))) return lines;
  }
  return [];
}

function tagPill(tag, font) {
  if (!tag) return '';
  const type = { font, size: 16, spacing: 2 };
  const width = Math.round(textWidth(tag, type)) + 58;
  return (
    `<rect x="${LEFT}" y="76" width="${width}" height="36" rx="18" fill="${COLORS.green}"/>` +
    textShapes(tag, { ...type, x: LEFT + width / 2, y: 100, fill: COLORS.greenInk, anchor: 'middle' })
  );
}

function titleBlock(titleLines, font) {
  const { lines, size } = fitTitle(titleLines, font);
  const first = TITLE.firstBaseline - (TITLE.max - size) * 0.73;
  const baselines = lines.map((_, index) => first + index * size * LINE_HEIGHT);
  const shapes = lines.map((line, index) =>
    textShapes(line, {
      ...titleType(font, size),
      x: LEFT - 2,
      y: baselines[index],
      fill: lines.length > 1 && index === lines.length - 1 ? COLORS.sky : COLORS.white,
    })
  );
  return { shapes: shapes.join(''), bottom: baselines.at(-1) };
}

const subtitleBlock = (text, top, font) =>
  subtitleLines(text, font)
    .map((line, index) =>
      textShapes(line, { font, size: 24, x: LEFT, y: top + 62 + index * 34, fill: COLORS.white, opacity: 0.9 })
    )
    .join('');

let logoArtwork = null;
/** The site's own logo file, placed whole: never redrawn, never recoloured. */
function logoMark() {
  logoArtwork ??= readFileSync(new URL(LOGO.file, import.meta.url), 'utf8');
  const { x, y, width, height } = LOGO;
  return logoArtwork.replace('<svg ', `<svg x="${x}" y="${y}" width="${width}" height="${height}" `);
}

/** How far right the stamp may reach. */
const STAMP_EDGE = 1060;

/**
 * The label over the object's lower right corner: the article's real result.
 * On a narrow object it hangs out to the right, so the object stays readable.
 */
function stampMark(stamp, { left, top, width, height }) {
  if (!stamp) return '';
  const type = { font: 'stamp/bold', size: 38 };
  const wide = Math.round(textWidth(stamp, type)) + 40;
  const right = Math.min(STAMP_EDGE, Math.max(left + width - 10, left + width / 2 + wide * 0.75));
  const middleX = right - wide / 2;
  const middleY = top + height - 50;
  return (
    `<g transform="rotate(${TILT} ${middleX} ${middleY})">` +
    `<rect x="${right - wide}" y="${middleY - 41}" width="${wide}" height="82" rx="12" fill="${COLORS.stampFill}" stroke="${COLORS.red}" stroke-width="5"/>` +
    `${textShapes(stamp, { ...type, x: middleX, y: middleY + 14, fill: COLORS.redText, anchor: 'middle' })}</g>`
  );
}

/** The bar under the object: azure up to the article's number, amber from there to its limit. */
function meterBar(meter, font) {
  if (!meter) return '';
  const { x, y, width, height } = METER;
  const mark = x + (width * meter.value) / 100;
  const label = { font, size: 19 };
  // The label stands to the left of its mark, or starts at the bar when it would not fit there.
  const labelEnd = Math.max(mark + 8, x + textWidth(meter.valueLabel, label));
  return (
    `<defs><clipPath id="bar"><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="11"/></clipPath></defs>` +
    `<g clip-path="url(#bar)"><rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${COLORS.amber}"/>` +
    `<rect x="${x}" y="${y}" width="${mark - x}" height="${height}" fill="${COLORS.azure}"/></g>` +
    `<rect x="${mark - 1.5}" y="${y - 9}" width="3" height="40" fill="${COLORS.white}"/>` +
    `<rect x="${x + width - 3}" y="${y - 9}" width="3" height="40" fill="${COLORS.red}"/>` +
    textShapes(meter.valueLabel, { ...label, x: labelEnd, y: y - 20, fill: COLORS.white, anchor: 'end' }) +
    textShapes(meter.limitLabel, { ...label, x: x + width, y: y + 58, fill: COLORS.redLabel, anchor: 'end' })
  );
}

/**
 * Where a picture of this shape goes: as large as the room allows, in its middle.
 *
 * @param {{ meter: object|null }} brief
 * @param {{ width: number, height: number }} shape - the picture's own size
 * @returns {{ left: number, top: number, width: number, height: number }} whole pixels
 */
export function placeArt(brief, shape) {
  const zone = brief.meter ? ART_ZONES.meter : ART_ZONES.plain;
  const scale = Math.min(zone.width / shape.width, zone.height / shape.height);
  const [width, height] = [shape.width, shape.height].map((side) => Math.max(1, Math.round(side * scale)));
  return {
    left: Math.round(zone.centerX - width / 2),
    top: Math.round(zone.centerY - height / 2),
    width,
    height,
  };
}

/**
 * The layer that goes over the object.
 *
 * @param {{ tag: string, titleLines: string[], subtitle: string, stamp: string,
 *   meter: null|{ value: number, valueLabel: string, limitLabel: string }, provider?: string }} brief - from brief.js
 * @param {ReturnType<typeof placeArt>} art - where the object is
 * @returns {string} SVG, 1200 by 630, transparent where the object shows
 */
export function overlaySvg(brief, art) {
  const { fonts } = lookFor(brief.provider);
  const title = titleBlock(brief.titleLines, fonts.title);
  return svg(
    tagPill(brief.tag, fonts.tag) +
      title.shapes +
      subtitleBlock(brief.subtitle, title.bottom, fonts.body) +
      logoMark() +
      stampMark(brief.stamp, art) +
      meterBar(brief.meter, fonts.label)
  );
}
