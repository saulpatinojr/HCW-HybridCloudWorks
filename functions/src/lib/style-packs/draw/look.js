/**
 * look.js — draws the parts of a picture the way a pack says: the ground, the
 * brush, the row with the logo and the tag, the title, the stamp and the
 * meter. picture.js decides where each one goes.
 *
 * Every color, font and measure of a style is read from pack.json. A value
 * that makes one style look like itself does not belong in this file.
 */
import { providerLogo, siteLogo } from './logos.js';
import { isSeenOn } from './color.js';
import { paletteFor } from './palette.js';

const rect = ({ x, y, width, height, radius = 0 }, look) => `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" ${look}/>`;
const path = (d, look) => `<path d="${d}" ${look}/>`;

/** Content moved, turned and scaled, in that order. */
export const place = (x, y, { scale = 1, turn = 0 }, content) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${scale})">${content}</g>`;

/** A stroke or a filled shape, as one entry of `look.brush` says. */
const shapeWith = ({ colorOf }, stroke) => (d, width = stroke.width) => {
  if (!stroke.stroke) return path(d, `fill="${colorOf(stroke.fill)}"`);
  const seen = stroke.opacity === null ? '' : ` opacity="${stroke.opacity}"`;
  return path(d, `fill="${colorOf(stroke.fill)}" stroke="${colorOf(stroke.stroke)}" stroke-width="${width * (stroke.thinner ?? 1)}" stroke-linecap="round" stroke-linejoin="round"${seen}`);
};

/** How much a word that was made smaller to fit moves up, as a part of what it lost: it stays in the middle of its line. */
const RISE = 0.36;

/** Words on an object, made smaller when they would run past `max`. */
const wordsWith = ({ colorOf, fontOf, letters }, stroke) => (text, { x, y, size, max, anchor = 'middle' }) => {
  const font = fontOf(stroke.font);
  const wide = letters.textWidth(text, { font, size });
  const fitted = max && wide > max ? (size * max) / wide : size;
  return letters.textShapes(text, { x, y: y - (size - fitted) * RISE, size: fitted, font, fill: colorOf(stroke.fill), anchor });
};

const gradient = (id, stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${stops.map(([at, color]) => `<stop offset="${at}" stop-color="${color}"/>`).join('')}</linearGradient>`;

function dots({ from, every, radius, fill, opacity }, { colorOf, width, height }) {
  let marks = '';
  for (let x = from; x < width; x += every) for (let y = from; y < height; y += every) marks += `<circle cx="${x}" cy="${y}" r="${radius}"/>`;
  return `<g fill="${colorOf(fill)}" opacity="${opacity}">${marks}</g>`;
}

/** What a ground can be made of, one on top of the other: `[definitions, shapes]`. */
const GROUND_LAYERS = Object.freeze({
  flat: ({ fill }, { colorOf, width, height }) => ['', `<rect width="${width}" height="${height}" fill="${colorOf(fill)}"/>`],
  gradient: ({ stops }, { colorOf, width, height }) => [
    gradient('ground', stops.map(([at, color]) => [at, colorOf(color)])),
    `<rect width="${width}" height="${height}" fill="url(#ground)"/>`,
  ],
  dots: (layer, room) => ['', dots(layer, room)],
  bar: ({ height, fill }, { colorOf, width }) => ['', `<rect width="${width}" height="${height}" fill="${colorOf(fill)}"/>`],
});

function groundOf({ look, colorOf }, width, height) {
  const layers = look.ground.map((layer) => GROUND_LAYERS[layer.kind](layer, { colorOf, width, height }));
  const definitions = layers.map(([defs]) => defs).join('') + Object.entries(look.gradients).map(([id, { from, to }]) => gradient(id, [[0, colorOf(from)], [1, colorOf(to)]])).join('');
  return (definitions && `<defs>${definitions}</defs>`) + layers.map(([, shapes]) => shapes).join('');
}

/** The outline again behind an object: larger, or as a soft shadow. */
function behindObject({ look: { behind }, colorOf, tilt }, outline, { x, y, scale, wide = 1.6, shift = 1 }) {
  const color = colorOf(behind.color);
  if (behind.kind === 'shadow') return place(x + behind.x, y + behind.y, { scale, turn: tilt }, `<path d="${outline}" fill="${color}" opacity="${behind.opacity}"/>`);
  return place(x + behind.x * shift, y + behind.y * shift, { scale: scale * wide, turn: tilt }, `<path d="${outline}" fill="none" stroke="${color}" stroke-width="${behind.width}" stroke-linejoin="round"/>`);
}

/** The large number of the number layout, with its shadow when the pack has one. */
function numberOf({ look: { number }, colorOf, fontOf, letters }, text, { x, y, size }) {
  const type = { font: fontOf(number.font), size, anchor: 'middle' };
  const { shadow } = number;
  return (
    (shadow ? letters.textShapes(text, { ...type, x: x + shadow.x, y: y + shadow.y, fill: colorOf(shadow.color), opacity: shadow.opacity }) : '') +
    letters.textShapes(text, { ...type, x, y, spacing: number.spacing ? size / number.spacing : 0, fill: colorOf(number.fill) })
  );
}

const TAG = Object.freeze({ size: 18, spacing: 1.5, height: 40, middle: 32 });

/** The provider's logo as wide as it stands, and where the tag after it starts. */
function headLogo({ look: { head }, colorOf, provider }, x, y) {
  if (provider === 'none') return { art: '', next: x };
  const { tile } = head;
  if (!tile) {
    const width = head.wideFor[provider] ?? head.width;
    return { art: providerLogo(provider, head.logo, { x, y: y + head.drop, width, height: head.height }), next: x + width + head.gap };
  }
  const { size, radius, padX, padY } = tile;
  const logo = providerLogo(provider, head.logo, { x: x + padX, y: y + padY, width: size - 2 * padX, height: size - 2 * padY });
  return { art: rect({ x, y, width: size, height: size, radius }, `fill="${colorOf(tile.fill)}"`) + logo, next: x + size + head.gap };
}

/** The row at the top: the provider's logo and the tag. */
function headOf(context, tag, x, y) {
  const { look: { head }, colorOf, fontOf, letters } = context;
  const { art, next } = headLogo(context, x, y);
  if (!tag) return art;
  const type = { font: fontOf(head.tag.font), size: TAG.size, spacing: TAG.spacing };
  const middle = y + TAG.middle;
  const pill = { x: next + 1.5, y: middle - TAG.height / 2, width: Math.round(letters.textWidth(tag, type)) + 44, height: TAG.height, radius: TAG.height / 2 };
  const look = head.tag.fill ? `fill="${colorOf(head.tag.fill)}"` : `fill="none" stroke="${colorOf(head.tag.stroke)}" stroke-width="${head.tag.width}"`;
  return art + rect(pill, look) + letters.textShapes(tag, { ...type, x: next + 23.5, y: middle + 6.5, fill: colorOf(head.tag.color) });
}

/** The title's last line, its payoff: on a bar, or in a color of its own. */
function lastLineOf({ look: { lastLine }, colorOf, letters }, line, { x, y, font, size, width }) {
  const type = { font, size, spacing: size / lastLine.spacing, y: y + size * lastLine.drop, fill: colorOf(lastLine.fill) };
  if (lastLine.kind === 'color') return letters.textShapes(line, { ...type, x });
  const bar = { x: x - 4, y: y - size * lastLine.rise, width: width + size * lastLine.wide, height: size * lastLine.high, radius: size * lastLine.radius };
  return rect(bar, `fill="${colorOf(lastLine.bar)}"`) + letters.textShapes(line, { ...type, x: x + size * lastLine.padX });
}

/** The stamp with a rim of the ground around it, leaning like the objects. */
function stampOf(context, text, { x, y, size }) {
  const { look: { stamp }, colorOf, letters, tilt, stampWidth } = context;
  const width = Math.round(stampWidth(text, size));
  const height = size * 2.05;
  const box = { x: x - width / 2, y: y - height / 2, width, height, radius: size * 0.42 };
  const rim = { x: box.x - 7, y: box.y - 7, width: width + 14, height: height + 14, radius: size * 0.62 };
  const line = stamp.stroke ? ` stroke="${colorOf(stamp.stroke)}" stroke-width="${stamp.width}"` : '';
  const words = letters.textShapes(text, { x, y: y + size * 0.36, font: stamp.font, size, fill: colorOf(stamp.color), anchor: 'middle' });
  return `<g transform="rotate(${tilt} ${x} ${y})">${rect(rim, `fill="${colorOf(stamp.rim)}"`)}${rect(box, `fill="${colorOf(stamp.fill)}"${line}`)}${words}</g>`;
}

const METER = Object.freeze({ height: 28, size: 20 });

/** What marks the meter's ends: a line around it, or a tick at the mark and one at the limit. */
function meterEdges({ look: { meter: { edges } }, colorOf }, bar, mark) {
  if (edges.kind === 'outline') return rect(bar, `fill="none" stroke="${colorOf(edges.color)}" stroke-width="${edges.width}"`);
  const tick = (x, color) => rect({ x, y: bar.y - 8, width: 3, height: bar.height + 16 }, `fill="${colorOf(color)}"`);
  return tick(mark - 1.5, edges.mark) + tick(bar.x + bar.width - 3, edges.end);
}

/** A bar with a mark below its limit, and both labels. */
function meterOf(context, { value, valueLabel, limitLabel }, { x, y: top, width }) {
  const { look: { meter }, colorOf, fontOf, letters } = context;
  const bar = { x, y: top + meter.drop, width, height: METER.height, radius: METER.height / 2 };
  const mark = x + (width * value) / 100;
  const type = { font: fontOf(meter.font), size: METER.size, anchor: 'end' };
  return (
    `<clipPath id="meter">${rect(bar, '')}</clipPath>${rect(bar, `fill="${colorOf(meter.rest)}"`)}<rect clip-path="url(#meter)" x="${x}" y="${bar.y}" width="${mark - x}" height="${METER.height}" fill="${colorOf(meter.used)}"/>` +
    meterEdges(context, bar, mark) +
    letters.textShapes(valueLabel, { ...type, x: Math.max(mark, x + letters.textWidth(valueLabel, type)), y: bar.y - 16, fill: colorOf(meter.valueColor) }) +
    letters.textShapes(limitLabel, { ...type, x: x + width, y: bar.y + METER.height + 28, fill: colorOf(meter.limitColor) })
  );
}

/** The ink the site's own logo is drawn in, or nothing for its own colors. */
const logoInk = ({ look: { siteLogo: logo }, colors, roles }) => {
  if (logo.kind === 'on-dark') return '';
  return roles.ink === colors.derive?.inks[0] ? logo.dark : logo.light;
};

/** The moon in its own color, or in the ink where the page has that color too. */
function moonOf({ look, roles, colorOf }) {
  const moon = colorOf(look.moon);
  const { page } = roles;
  return page && !moon.startsWith('url') && !isSeenOn(page, moon) ? colorOf(look.title.fill) : moon;
}

/**
 * How one pack draws, for one provider and one ground.
 *
 * @param {object} pack - read by check.js
 * @param {string} provider
 * @param {string} [ground]
 */
export function lookFor(pack, provider, ground = 'color') {
  const { look, letters, tilt, colors } = pack;
  const { roles, colorOf } = paletteFor(colors, provider, ground, look.gradients);
  const fonts = pack.fonts[provider] ?? pack.fonts.default;
  const fontOf = (name) => (name.startsWith('$') ? fonts[name.slice(1)] : name);
  const stampWidth = (text, size) => letters.textWidth(text, { font: look.stamp.font, size }) + size * 1.4;
  const context = { look, letters, tilt, colors, provider, roles, colorOf, fontOf, stampWidth };
  const brush = Object.fromEntries(Object.entries(look.brush).map(([name, stroke]) => [name, stroke.font ? wordsWith(context, stroke) : shapeWith(context, stroke)]));
  return {
    brush,
    fonts,
    letters,
    stampWidth,
    ink: colorOf(look.title.fill),
    moon: moonOf(context),
    numberFont: fontOf(look.number.font),
    titleSpacing: (size) => size / look.title.spacing,
    lastLineRoom: look.lastLine.room,
    ground: (width, height) => groundOf(context, width, height),
    behind: (outline, at) => behindObject(context, outline, at),
    behindNumber: (text, { x, y, size }) => {
      const echo = look.behindNumber;
      return echo ? letters.textShapes(text, { x, y: y + size * echo.drop, font: echo.font, size: size * echo.scale, fill: colorOf(echo.color), anchor: 'middle' }) : '';
    },
    number: (text, at) => numberOf(context, text, at),
    head: (tag, x, y) => headOf(context, tag, x, y),
    lastLine: (line, at) => lastLineOf(context, line, at),
    stamp: (text, x, y, size) => stampOf(context, text, { x, y, size }),
    meter: (meter, at) => meterOf(context, meter, at),
    logo: (x, y, width) => siteLogo({ x, y, width }, logoInk(context)),
    cell: (x, y, width, height, last) => {
      const fill = last ? look.cell.last : look.cell.fill;
      return fill ? rect({ x, y, width, height }, `fill="${colorOf(fill)}"`) : '';
    },
    cellLines: (d) => {
      const { round, color, width, opacity } = look.cellLines;
      return round ? brush.limb(d, width) : path(d, `fill="none" stroke="${colorOf(color)}" stroke-width="${width}" opacity="${opacity ?? 1}"`);
    },
    arrow: (d) => brush.limb(d, look.arrowWidth),
  };
}
