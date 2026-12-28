/**
 * picture.js — where everything goes: the three cover layouts, the square and
 * the mini pictures. It is the same for both styles; looks.js draws the parts.
 *
 * A picture is made from a form (form.js), and nothing here calls a model or
 * the network: the same form always gives the same picture.
 */
import { textShapes, textWidth } from '../outlines.js';
import { BOB_BOX, BOB_OUTLINE, drawBob } from './bob.js';
import { folioLook, neoLook, place } from './looks.js';
import { OBJECTS } from './objects.js';
import { fitTitle, sentenceLines } from './type.js';
import { MARGIN, SIZES, STYLES, TILT } from './values.js';

const lookFor = (style, provider, ground) => (style === STYLES.neo ? neoLook(provider) : folioLook(provider, ground));

const svg = ({ width, height }, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${content}</svg>`;

/** What stands on the picture: a library object, or Bob. */
function subject(form, look) {
  if (form.object === 'bob') {
    const { face, shirt } = form.bob || {};
    return { box: BOB_BOX, outline: BOB_OUTLINE, art: drawBob(look.brush, { face, shirt: shirt ? form.provider : '' }), turn: 0 };
  }
  const object = OBJECTS[form.object];
  return object && { box: object.box, outline: object.outline, art: object.draw(look.brush, { label: form.label || '' }), turn: TILT };
}

/** The room a leaning box takes. */
function leaning([left, top, right, bottom], turn) {
  const [sin, cos] = [Math.sin, Math.cos].map((of) => Math.abs(of((turn * Math.PI) / 180)));
  const [width, height] = [right - left, bottom - top];
  return { width: width * cos + height * sin, height: height * cos + width * sin };
}

/** Puts a subject in the middle of a room, as large as it allows. */
function fit(it, { x, y, width, height, most = 1.9 }) {
  const size = leaning(it.box, it.turn);
  const scale = Math.min(width / size.width, height / size.height, most);
  const [left, top, right, bottom] = it.box;
  const [middleX, middleY] = [((left + right) / 2) * scale, ((top + bottom) / 2) * scale];
  return { x: x - middleX, y: y - middleY, middle: { x, y }, scale, turn: it.turn, width: size.width * scale, height: size.height * scale };
}

const draw = (it, at) => place(at.x, at.y, at, it.art);

/** The stamp over the object's lower right corner, kept inside `right`. */
function stampOn(look, text, at, { right, size = 34, foot = 0.8 }) {
  if (!text) return '';
  const wide = look.stampWidth(text, size);
  const x = Math.min(right - wide / 2, at.middle.x + Math.max(0, at.width / 2 - wide * 0.38));
  return look.stamp(text, x, at.middle.y + (at.height / 2) * foot, size);
}

const HEAD = 64;

/** The title from `top` down, and the foot of its last line. */
function titleBlock(form, look, { x, top, room }) {
  const { lines, size, widthOf } = fitTitle(form.title, { font: look.fonts.title, spacing: look.titleSpacing, lastRoom: look.lastLineRoom, ...room });
  const first = top(lines.length, size);
  const shapes = lines.map((line, index) => {
    const y = first + index * size * 1.04;
    const type = { font: look.fonts.title, size };
    if (lines.length > 1 && index === lines.length - 1) return look.lastLine(line, x - 2, y, { ...type, width: widthOf(line) });
    return textShapes(line, { ...type, x: x - 4, y, spacing: look.titleSpacing(size), fill: look.ink });
  });
  return { art: shapes.join(''), foot: first + (lines.length - 1) * size * 1.04 + size * 0.39 };
}

function subtitle(form, look, { x, y, width, bottom }) {
  const type = { font: look.fonts.body, size: 24 };
  const lines = sentenceLines(form.subtitle, { ...type, width });
  if (y + 40 + (lines.length - 1) * 33 > bottom) return '';
  return lines.map((line, index) => textShapes(line, { ...type, x, y: y + 40 + index * 33, fill: look.ink })).join('');
}

const SIDE_ROOM = Object.freeze({ width: 540, max: 88, keep: 50, min: 40, counts: [3, 4] });
const sideTop = (count, size) => MARGIN + HEAD + 12 + size + (count < 3 ? 34 : 0);
const LOGO_WIDTH = 286;

const coverFrame = (look, form) => look.head(form.tag, MARGIN, MARGIN) + look.logo(MARGIN - 1, 534, LOGO_WIDTH);

/** Side, the default: a short title, and the whole object beside it. */
function side(form, look) {
  const words = titleBlock(form, look, { x: MARGIN, top: sideTop, room: SIDE_ROOM });
  const it = subject(form, look);
  const at = fit(it, form.meter ? { x: 884, y: 262, width: 476, height: 350 } : { x: 884, y: 300, width: 476, height: 440 });
  return (
    look.behind(it.outline, at.x, at.y, at) + coverFrame(look, form) + words.art +
    subtitle(form, look, { x: MARGIN, y: words.foot, width: 460, bottom: 512 }) + draw(it, at) +
    stampOn(look, form.stamp, at, { right: 1128 }) + (form.meter ? look.meter(form.meter, { x: 640, y: 488, width: 488 }) : '')
  );
}

/** Poster: a long title across, and the object rising from the bottom edge. */
function poster(form, look) {
  const words = titleBlock(form, look, { x: MARGIN, top: (count, size) => MARGIN + HEAD + 8 + size, room: { width: 1050, max: 96, keep: 60, min: 44, counts: [2, 3] } });
  const it = subject(form, look);
  const { height } = SIZES.cover;
  const top = words.foot + 26;
  const size = fit(it, { x: 900, y: 0, width: 400, height: (height - top) / 0.88, most: 1.5 });
  const at = { ...size, y: size.y + top + size.height / 2, middle: { x: 900, y: top + size.height / 2 } };
  const wide = form.stamp ? look.stampWidth(form.stamp, 32) : 0;
  return (
    look.behind(it.outline, at.x, at.y, at) + coverFrame(look, form) + words.art +
    subtitle(form, look, { x: MARGIN, y: words.foot, width: 540, bottom: 512 }) + draw(it, at) +
    (form.stamp ? look.stamp(form.stamp, Math.min(1128 - wide / 2, 1000), 582, 32) : '')
  );
}

/** Number: one figure from the article takes the object's place. */
function number(form, look) {
  const words = titleBlock(form, look, { x: MARGIN, top: sideTop, room: { ...SIDE_ROOM, max: 80 } });
  const font = look.numberFont;
  const size = Math.min(360, (360 * 440) / textWidth(form.number, { font, size: 360 }));
  const baseline = 300 + size * 0.36;
  const wide = form.stamp ? look.stampWidth(form.stamp, 32) : 0;
  return (
    look.behindNumber(form.number, 890, baseline, size) + coverFrame(look, form) + words.art +
    subtitle(form, look, { x: MARGIN, y: words.foot, width: 460, bottom: 512 }) + look.number(form.number, 890, baseline, size) +
    (form.stamp ? look.stamp(form.stamp, Math.min(1140 - wide / 2, 890), baseline + 78, 32) : '')
  );
}

const LAYOUTS = Object.freeze({ side, poster, number });
export const LAYOUT_NAMES = Object.freeze(Object.keys(LAYOUTS));

/** The cover, 1200 by 630. */
export function drawCover(form) {
  const look = lookFor(form.style, form.provider);
  const { width, height } = SIZES.cover;
  return svg(SIZES.cover, look.ground(width, height) + LAYOUTS[form.layout](form, look));
}

/** The square, for social posts and the tiles in lists: the same parts, stacked. */
export function drawSquare(form) {
  const look = lookFor(form.style, form.provider);
  const { width, height } = SIZES.square;
  const words = titleBlock(form, look, { x: MARGIN, top: (count, size) => 192 + size * 0.95, room: { width: 930, max: 128, keep: 100, min: 52, counts: [3, 4] } });
  const top = words.foot + 24;
  const foot = 1024;
  const middle = { x: 716, y: (top + foot) / 2 };
  let art;
  if (form.layout === 'number') {
    const size = Math.min(380, (foot - top - 110) / 0.72, (360 * 560) / textWidth(form.number, { font: look.numberFont, size: 360 }));
    art = look.number(form.number, middle.x, top + 20 + size * 0.72, size) + (form.stamp ? look.stamp(form.stamp, Math.min(1010 - look.stampWidth(form.stamp, 38) / 2, middle.x), top + 80 + size * 0.72, 38) : '');
  } else {
    const it = subject(form, look);
    const at = fit(it, { ...middle, width: 520, height: foot - top - 20 });
    art = look.behind(it.outline, at.x, at.y, { ...at, wide: 1.45, shift: 2 }) + draw(it, at) + stampOn(look, form.stamp, at, { right: 1016, size: 44 });
  }
  return svg(SIZES.square, look.ground(width, height) + art + place(MARGIN, MARGIN, { scale: 1.5 }, look.head(form.tag, 0, 0)) + words.art + look.logo(MARGIN - 1, 972, 320));
}

const LOOP = 'M-186 186A263 263 0 1 1 186 186M258 173L186 186L199 114';
const AGAIN = 'M-320 -150A350 350 0 0 0 -320 110M-376 50L-320 114L-274 42M320 110A350 350 0 0 0 320 -150M376 -90L320 -154L274 -82';
const MOON = 'M0 -84a84 84 0 1 0 84 84a64 64 0 0 1 -84 -84Z';

/** Bob, with something in his hand when the form says so. */
function bobFor(form, bob, look) {
  const held = OBJECTS[bob.holding];
  const reach = held ? look.brush.limb('M46 14L92 -20') + place(118, -44, { scale: 0.3, turn: -20 }, held.draw(look.brush, { label: '' })) : '';
  return { box: BOB_BOX, outline: BOB_OUTLINE, turn: 0, art: drawBob(look.brush, { face: bob.face, shirt: bob.shirt ? form.provider : '', holding: reach }) };
}

/** Bob beside the object he is dealing with. */
function pair(form, mini, look) {
  const it = subject(mini, look);
  const at = fit(it, { x: 640, y: 320, width: 330, height: 470 });
  const bob = bobFor(form, mini.bob, look);
  const his = fit(bob, { x: 236, y: 430, width: 300, height: 370, most: 1.7 });
  return look.behind(it.outline, at.x, at.y, { ...at, wide: 1.5 }) + draw(it, at) + draw(bob, his) + stampFoot(look, mini.stamp, 640);
}

function stampFoot(look, text, x) {
  if (!text) return '';
  const size = Math.min(42, (42 * 600) / look.stampWidth(text, 42));
  const wide = look.stampWidth(text, size);
  return look.stamp(text, Math.min(924 - wide / 2, Math.max(36 + wide / 2, x)), 604, size);
}

/** One thing in the middle: an object or Bob, with what goes on around it. */
function solo(form, mini, look) {
  const around = { loop: LOOP, again: AGAIN }[mini.around] || '';
  const night = mini.ground === 'night';
  const x = night ? 440 : 480;
  const y = mini.words || mini.stamp ? 330 : 360;
  const it = mini.object ? subject({ ...mini, provider: form.provider }, look) : bobFor(form, mini.bob, look);
  const room = around ? { width: mini.around === 'loop' ? 300 : 480, height: mini.around === 'loop' ? 350 : 440 } : { width: 620, height: 460 };
  const at = fit(it, { x, y, ...room });
  return (
    (around ? '' : look.behind(it.outline, at.x, at.y, { ...at, wide: 1.45 })) + (around ? place(x, y, {}, look.arrow(around)) : '') + draw(it, at) +
    (night ? place(818, 130, {}, `<path d="${MOON}" fill="${look.moon}"/>`) : '') +
    (mini.words ? textShapes(mini.words, { x, y: 676, font: look.fonts.title, size: 52, spacing: -1, fill: look.ink, anchor: 'middle' }) : stampFoot(look, mini.stamp, x))
  );
}

/** Four things side by side, two by two, so the words still read on a phone. */
function grid(form, cells, look) {
  const [width, height] = [600, 450];
  // The last cell carries the colour, so its stamp is cut out of the colour too.
  const colored = lookFor(form.style, form.provider);
  const one = (cell, index) => {
    const [x, y] = [(index % 2) * width, Math.floor(index / 2) * height];
    const last = index === cells.length - 1;
    const it = subject(cell, look);
    const at = fit(it, { x: x + 300, y: y + 178, width: 400, height: 280, most: 1.2 });
    const middle = { x: x + 300, fill: look.ink, anchor: 'middle' };
    return (
      look.cell(x, y, width, height, last) + draw(it, at) + stampOn(last ? colored : look, cell.stamp, at, { right: x + 570, size: 32 }) +
      textShapes(cell.name, { ...middle, y: y + 384, font: look.fonts.title, size: 38 }) + textShapes(cell.says, { ...middle, y: y + 421, font: look.fonts.body, size: 27 })
    );
  };
  return cells.map(one).join('') + look.cellLines(`M${width} 0V${2 * height}M0 ${height}H${2 * width}`);
}

/** One mini picture for inside the article: 960 by 720, or 1200 by 900 for four cells. */
export function drawMini(form, mini) {
  const look = lookFor(form.style, form.provider, mini.ground || 'color');
  const size = mini.cells ? SIZES.grid : SIZES.mini;
  const content = mini.cells ? grid(form, mini.cells, look) : mini.object && mini.object !== 'bob' && mini.bob ? pair(form, mini, look) : solo(form, mini, look);
  return svg(size, look.ground(size.width, size.height) + content);
}

/**
 * Everything one article gets, from one form.
 *
 * @param {import('./form.js').PictureForm} form - checked by form.js
 * @returns {{ name: string, svg: string, width: number, height: number, mini?: object }[]}
 */
export function drawSet(form) {
  return [
    { name: 'cover', svg: drawCover(form), ...SIZES.cover },
    { name: 'square', svg: drawSquare(form), ...SIZES.square },
    ...form.minis.map((mini, index) => ({ name: `mini-${index + 1}`, svg: drawMini(form, mini), ...(mini.cells ? SIZES.grid : SIZES.mini), mini })),
  ];
}
