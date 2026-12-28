/**
 * looks.js — how each style draws the parts around the object: the ground,
 * the tag, the title, the stamp, the meter and the logos. picture.js decides
 * where they go, the same way for both.
 */
import { readFileSync } from 'node:fs';
import { textShapes, textWidth } from '../outlines.js';
import { shadesOf } from './color.js';
import { folioBrush, neoBrush } from './paint.js';
import { FOLIO_FIELDS, FOLIO_FONTS, LOGOS, NEO_COLORS, TILT, knownProvider, neoFonts } from './values.js';

const rect = ([x, y, width, height], radius, look) => `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" ${look}/>`;
export const place = (x, y, { scale = 1, turn = 0 }, content) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${scale})">${content}</g>`;

/**
 * The logo files. Named here one by one so that the check on the CI filters
 * (scripts/ci-filters.test.mjs) can see which files this module reads.
 */
const LOGO_FILES = [
  'logo-wide-on-dark.svg', 'logo-wide-one-color-dark.svg', 'logo-wide-one-color-white.svg',
  'icons/azure.svg', 'icons/aws.png', 'icons/aws-on-light.svg', 'icons/gcp.png', 'icons/terraform.svg', 'icons/docker.svg', 'icons/finops-mark.svg',
  'icons/GitHub_Invertocat_Black_Clearspace.svg', 'icons/GitHub_Invertocat_White_Clearspace.svg',
  'icons/ansible.svg', 'icons/ansible-on-dark.svg', 'icons/vmware.svg', 'icons/vmware-on-dark.svg',
];

let files = null;
/** Every logo file by its name, read the first time a picture is drawn and then kept. */
function readLogos() {
  const read = {};
  for (const file of LOGO_FILES) read[file] = readFileSync(new URL(`../assets/${file}`, import.meta.url));
  return read;
}
const asset = (name) => {
  files ??= readLogos();
  return files[name];
};

/** The site's logo file, placed whole. Its artwork is 432.8 by 64. */
const siteLogo = (file, x, y, width) =>
  asset(file).toString('utf8').replace('<svg ', `<svg x="${x}" y="${y}" width="${width}" height="${(width * 64) / 432.8}" `);

/** A provider's logo, whole, as large as `width` by `height` allows and in the middle of that room. */
function providerLogo({ file, width: wide, height: high, ink, type }, x, y, width, height) {
  const [left, top, right, bottom] = ink;
  const data = asset(`icons/${file}`).toString('base64');
  return (
    `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${left} ${top} ${right - left} ${bottom - top}">` +
    `<image width="${wide}" height="${high}" xlink:href="data:${type};base64,${data}"/></svg>`
  );
}

/** A leaning label with a rim, so it stands clear of what is under it. */
function stampBox(text, x, y, { font, size, fill, color, rim, line = '' }) {
  const width = Math.round(textWidth(text, { font, size }) + size * 1.4);
  const height = size * 2.05;
  return (
    `<g transform="rotate(${TILT} ${x} ${y})">` +
    rect([x - width / 2 - 7, y - height / 2 - 7, width + 14, height + 14], size * 0.62, `fill="${rim}"`) +
    rect([x - width / 2, y - height / 2, width, height], size * 0.42, `fill="${fill}"${line}`) +
    `${textShapes(text, { x, y: y + size * 0.36, font, size, fill: color, anchor: 'middle' })}</g>`
  );
}

/** The bar with a mark at the article's threshold and an end at its limit. */
function meterBar({ value, valueLabel, limitLabel }, { x, y, width }, paint) {
  const height = 28;
  const mark = x + (width * value) / 100;
  const type = { font: paint.font, size: 20 };
  const labelEnd = Math.max(mark, x + textWidth(valueLabel, type));
  return (
    `<clipPath id="meter">${rect([x, y, width, height], height / 2, '')}</clipPath>` +
    rect([x, y, width, height], height / 2, `fill="${paint.rest}"`) +
    `<rect clip-path="url(#meter)" x="${x}" y="${y}" width="${mark - x}" height="${height}" fill="${paint.used}"/>` +
    paint.edges({ x, y, width, height, mark }) +
    textShapes(valueLabel, { ...type, x: labelEnd, y: y - 16, fill: paint.valueColor, anchor: 'end' }) +
    textShapes(limitLabel, { ...type, x: x + width, y: y + height + 28, fill: paint.limitColor, anchor: 'end' })
  );
}

const TAG = Object.freeze({ size: 18, spacing: 1.5, height: 40 });
/** The tag in its pill, its middle at `middle`. */
function pill(text, x, middle, { font, look, color }) {
  const type = { font, size: TAG.size, spacing: TAG.spacing };
  const width = Math.round(textWidth(text, type)) + 44;
  return rect([x + 1.5, middle - TAG.height / 2, width, TAG.height], TAG.height / 2, look) + textShapes(text, { ...type, x: x + 23.5, y: middle + 6.5, fill: color });
}

const TILE = 64;

/** Folio. `ground` is `color`, `white` or `night`. */
export function folioLook(provider, ground = 'color') {
  const slug = knownProvider(provider);
  const color = FOLIO_FIELDS[slug];
  const night = FOLIO_FIELDS.github;
  const shades = { color: () => shadesOf(color), white: () => ({ ...shadesOf(color), page: '#ffffff', echo: '#ffffff' }), night: () => ({ ...shadesOf(night), field: color, page: night, sheet: night, echo: night }) }[ground]();
  const { ink, field, echo, sheet, page = field } = shades;
  const brush = folioBrush({ ink, field, sheet });
  return {
    brush,
    ink,
    accent: field,
    fonts: FOLIO_FONTS,
    numberFont: 'folio/heavy',
    ground: (width, height) => `<rect width="${width}" height="${height}" fill="${page}"/>`,
    /** The object's own outline, larger and a shade apart. */
    behind: (outline, x, y, { scale, wide = 1.6, shift = 1 }) =>
      place(x + 40 * shift, y - 30 * shift, { scale: scale * wide, turn: TILT }, `<path d="${outline}" fill="none" stroke="${echo}" stroke-width="13" stroke-linejoin="round"/>`),
    behindNumber: (text, x, y, size) => textShapes(text, { x, y: y + size * 0.36, font: 'folio/heavy', size: size * 1.7, fill: echo, anchor: 'middle' }),
    number: (text, x, y, size) => textShapes(text, { x, y, font: 'folio/heavy', size, spacing: -size / 30, fill: ink, anchor: 'middle' }),
    head: (tag, x, y) => {
      const has = slug !== 'none';
      const logos = has ? rect([x, y, TILE, TILE], 16, 'fill="#ffffff"') + providerLogo(LOGOS[slug].light, x + 9, y + 10, TILE - 18, TILE - 20) : '';
      return logos + (tag ? pill(tag, has ? x + TILE + 16 : x, y + TILE / 2, { font: 'folio/label', look: `fill="none" stroke="${ink}" stroke-width="3"`, color: ink }) : '');
    },
    titleSpacing: (size) => -size / 50,
    /** The last line sits in a bar: it holds the payoff. */
    lastLine: (line, x, y, { font, size, width }) =>
      rect([x - 4, y - size * 0.73, width + size * 0.36, size * 1.12], size * 0.16, `fill="${ink}"`) +
      textShapes(line, { x: x + size * 0.12, y: y + size * 0.11, font, size, spacing: -size / 50, fill: page }),
    lastLineRoom: 0.36,
    stamp: (text, x, y, size = 34) => stampBox(text, x, y, { font: 'folio/heavy', size, fill: ink, color: page, rim: page }),
    stampWidth: (text, size) => textWidth(text, { font: 'folio/heavy', size }) + size * 1.4,
    meter: (meter, at) =>
      meterBar(meter, at, {
        font: 'folio/label', rest: sheet, used: ink, valueColor: ink, limitColor: ink,
        edges: ({ x, y, width, height }) => rect([x, y, width, height], height / 2, `fill="none" stroke="${ink}" stroke-width="5"`),
      }),
    logo: (x, y, width) => siteLogo(ink === '#000000' ? 'logo-wide-one-color-dark.svg' : 'logo-wide-one-color-white.svg', x, y, width),
    cell: (x, y, width, height, last) => rect([x, y, width, height], 0, `fill="${last ? color : '#ffffff'}"`),
    cellLines: (d) => brush.limb(d, 9),
    arrow: (d) => brush.limb(d, 18),
    moon: field,
  };
}

const N = NEO_COLORS;

/** Neo-flat: always on navy, whatever the ground asked for. */
export function neoLook(provider) {
  const slug = knownProvider(provider);
  const fonts = neoFonts(slug);
  const brush = neoBrush({ white: N.white, gold: N.gold, goldLine: N.goldLine, deep: N.deep, limb: N.sky, light: N.sky });
  return {
    brush,
    ink: N.white,
    accent: N.sky,
    fonts,
    numberFont: fonts.title,
    ground: (width, height) => {
      const dots = [];
      for (let x = 20; x < width; x += 40) for (let y = 20; y < height; y += 40) dots.push(`<circle cx="${x}" cy="${y}" r="1.2"/>`);
      return (
        `<defs><linearGradient id="ground" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${N.navy}"/><stop offset="0.6" stop-color="${N.navy}"/><stop offset="1" stop-color="${N.navyEnd}"/></linearGradient>` +
        `<linearGradient id="object" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${N.objectFrom}"/><stop offset="1" stop-color="${N.objectTo}"/></linearGradient></defs>` +
        `<rect width="${width}" height="${height}" fill="url(#ground)"/><g fill="${N.white}" opacity="0.05">${dots.join('')}</g><rect width="${width}" height="6" fill="${N.azure}"/>`
      );
    },
    /** One offset shadow. */
    behind: (outline, x, y, { scale }) => place(x + 12, y + 16, { scale, turn: TILT }, `<path d="${outline}" fill="#000000" opacity="0.28"/>`),
    behindNumber: () => '',
    number: (text, x, y, size) =>
      textShapes(text, { x: x + 10, y: y + 12, font: fonts.title, size, fill: '#000000', opacity: 0.28, anchor: 'middle' }) + textShapes(text, { x, y, font: fonts.title, size, fill: 'url(#object)', anchor: 'middle' }),
    head: (tag, x, y) => {
      const has = slug !== 'none';
      const wide = slug === 'vmware' ? 108 : 60;
      const icon = has ? providerLogo(LOGOS[slug].dark, x, y + 4, wide, 56) : '';
      return icon + (tag ? pill(tag, has ? x + wide + 18 : x, y + 32, { font: fonts.tag, look: `fill="${N.green}"`, color: N.greenInk }) : '');
    },
    titleSpacing: (size) => -size / 39,
    /** The last line is blue: it holds the payoff. */
    lastLine: (line, x, y, { font, size }) => textShapes(line, { x, y: y + size * 0.04, font, size, spacing: -size / 39, fill: N.sky }),
    lastLineRoom: 0,
    stamp: (text, x, y, size = 34) => stampBox(text, x, y, { font: 'stamp/bold', size, fill: N.deep, color: N.redText, rim: 'none', line: ` stroke="${N.red}" stroke-width="5"` }),
    stampWidth: (text, size) => textWidth(text, { font: 'stamp/bold', size }) + size * 1.4,
    meter: (meter, at) =>
      meterBar(meter, { ...at, y: at.y + 2 }, {
        font: fonts.label, rest: N.amber, used: N.azure, valueColor: N.white, limitColor: N.redLabel,
        edges: ({ x, y, width, height, mark }) => rect([mark - 1.5, y - 8, 3, height + 16], 0, `fill="${N.white}"`) + rect([x + width - 3, y - 8, 3, height + 16], 0, `fill="${N.red}"`),
      }),
    logo: (x, y, width) => siteLogo('logo-wide-on-dark.svg', x, y, width),
    cell: (x, y, width, height, last) => (last ? rect([x, y, width, height], 0, `fill="${N.panel}"`) : ''),
    cellLines: (d) => `<path d="${d}" fill="none" stroke="${N.azure}" stroke-width="4" opacity="0.6"/>`,
    arrow: (d) => brush.limb(d, 15),
    moon: N.gold,
  };
}
