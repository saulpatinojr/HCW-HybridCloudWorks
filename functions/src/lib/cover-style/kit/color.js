/** color.js — the shades of a Folio picture, worked out from its one colour. */

const channels = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const toHex = (values) => `#${values.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;

/** `a` moved toward `b` by `part` of the way. */
export const mix = (a, b, part) => toHex(channels(a).map((value, index) => value + (channels(b)[index] - value) * part));

const luminance = (hex) => {
  const [r, g, b] = channels(hex).map((value) => value / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** How well one colour reads on another: 1 is not at all, 21 is black on white. */
export function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const BLACK = '#000000';
const WHITE = '#ffffff';
/** How much darker (or lighter) the outline behind the object is, unless words would stop reading on it. */
const ECHO = 0.14;
const READABLE = 4.5;

/** The ink, the outline behind the object and the sheet that go with one field colour. */
export function shadesOf(field) {
  const ink = contrast(field, BLACK) >= contrast(field, WHITE) ? BLACK : WHITE;
  let echo = field;
  for (let part = ECHO; part > 0.01 && echo === field; part -= 0.02) {
    const shade = mix(field, ink, part);
    if (contrast(shade, ink) >= READABLE) echo = shade;
  }
  return { field, ink, echo, sheet: ink === BLACK ? WHITE : mix(field, BLACK, 0.32) };
}
