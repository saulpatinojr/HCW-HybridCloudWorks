/** color.js — shades worked out from one color, and how well one reads on another. */

const channels = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const toHex = (values) => `#${values.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;

/** `a` moved toward `b` by `part` of the way. */
export const mix = (a, b, part) => toHex(channels(a).map((value, index) => value + (channels(b)[index] - value) * part));

/** The relative luminance of WCAG 2.2. */
const luminance = (hex) => {
  const [r, g, b] = channels(hex)
    .map((value) => value / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** How well one color reads on another: 1 is not at all, 21 is black on white. */
export function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** The ink that reads best on a color. */
const inkFor = (field, { inks: [dark, light] }) => (contrast(field, dark) >= contrast(field, light) ? dark : light);

const STEP = 0.02;
const LEAST = 0.01;

/**
 * The colors that go with one field color, by a pack's own rule (`derive` in pack.json).
 *
 * @param {string} field
 * @param {{ inks: [string, string], echo: number, readable: number, darkSheet: number }} derive - the two inks (dark, light),
 *   how far the echo moves toward the ink, the contrast it must keep with it, and how much darker the sheet is under light ink
 */
export function shadesOf(field, derive) {
  const { inks: [dark, light], echo: most, readable, darkSheet } = derive;
  const ink = inkFor(field, derive);
  let echo = field;
  for (let part = most; part > LEAST && echo === field; part -= STEP) {
    const shade = mix(field, ink, part);
    if (contrast(shade, ink) >= readable) echo = shade;
  }
  return { field, ink, echo, sheet: ink === dark ? light : mix(field, dark, darkSheet) };
}

/**
 * `field` for a picture that stands on `page` instead: the ink has to read on
 * the page, so a field that this ink does not read on moves toward the page
 * until it does. A field it reads on stays as it is.
 */
export function fieldOn(page, field, derive) {
  const ink = inkFor(page, derive);
  const reads = (color) => inkFor(color, derive) === ink && contrast(color, ink) >= derive.readable;
  let shade = field;
  for (let part = STEP; part < 1 && !reads(shade); part += STEP) shade = mix(field, page, part);
  return shade;
}

const LEAST_SEEN = 1.5;
/** Can a shape in this color be seen on that one? */
export const isSeenOn = (page, color) => contrast(page, color) >= LEAST_SEEN;
