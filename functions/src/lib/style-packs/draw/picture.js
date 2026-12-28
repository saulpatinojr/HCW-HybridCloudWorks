/**
 * picture.js — where everything goes: the three cover layouts, the square and
 * the mini pictures. It is the same for every pack; look.js draws the parts
 * the way the pack says.
 *
 * A picture is made from a form (../form.js), and nothing here calls a model
 * or the network: the same pack and form always give the same picture.
 */
import { lookFor, place } from './look.js';
import { play } from './play.js';
import { fitTitle, sentenceLines } from './type.js';

/** The pictures of one article, in pixels. */
export const SIZES = Object.freeze({
  cover: Object.freeze({ width: 1200, height: 630 }),
  square: Object.freeze({ width: 1080, height: 1080 }),
  mini: Object.freeze({ width: 960, height: 720 }),
  grid: Object.freeze({ width: 1200, height: 900 }),
});

const svg = ({ width, height }, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${content}</svg>`;

/** One object of the pack's library, drawn with a label when it takes one. */
const drawObject = ({ draw, drawWithLabel }, brush, label) => play(label && drawWithLabel ? drawWithLabel : draw, brush, label);

/** What the mascot has in its hand. */
const heldArt = ({ held }, object, brush) => play(held.arm, brush) + place(held.x, held.y, { scale: held.scale, turn: held.turn }, drawObject(object, brush, ''));

/** The mascot: its face, the provider's shirt when it wears one, and what it holds. */
function mascotSubject(pack, look, { face, shirt, holding }, provider) {
  const { mascot, library } = pack;
  const { brush } = look;
  const worn = shirt && Object.hasOwn(mascot.shirts, provider) ? mascot.shirts[provider] : null;
  const { legs, bodyShirt, bodyPlain, head } = mascot.layers;
  const art =
    play(legs, brush) + (holding ? heldArt(mascot.layers, library[holding], brush) : '') +
    (worn ? play(bodyShirt, brush) + play(worn.draw, brush) : play(bodyPlain, brush)) + play(head, brush) + play(mascot.faces[face].draw, brush);
  return { box: mascot.box, outline: mascot.outline, art, turn: 0 };
}

/** What stands on the picture: a library object, or the mascot alone. */
function subject({ pack, look, provider }, { object, label = '', mascot }) {
  if (object === pack.mascot?.key) return mascotSubject(pack, look, { ...mascot, holding: '' }, provider);
  const { box, outline, ...drawing } = pack.library[object];
  return { box, outline, art: drawObject(drawing, look.brush, label), turn: pack.tilt };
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
function titleBlock({ look, pack: { letters } }, form, { x, top, room }) {
  const { lines, size, widthOf } = fitTitle(letters.textWidth, form.title, { font: look.fonts.title, spacing: look.titleSpacing, lastRoom: look.lastLineRoom, ...room });
  const first = top(lines.length, size);
  const shapes = lines.map((line, index) => {
    const y = first + index * size * 1.04;
    const type = { font: look.fonts.title, size };
    if (lines.length > 1 && index === lines.length - 1) return look.lastLine(line, { ...type, x: x - 2, y, width: widthOf(line) });
    return letters.textShapes(line, { ...type, x: x - 4, y, spacing: look.titleSpacing(size), fill: look.ink });
  });
  return { art: shapes.join(''), foot: first + (lines.length - 1) * size * 1.04 + size * 0.39 };
}

function subtitle({ look, pack: { letters } }, form, { x, y, width, bottom }) {
  const type = { font: look.fonts.body, size: 24 };
  const lines = sentenceLines(letters.textWidth, form.subtitle, { ...type, width });
  if (y + 40 + (lines.length - 1) * 33 > bottom) return '';
  return lines.map((line, index) => letters.textShapes(line, { ...type, x, y: y + 40 + index * 33, fill: look.ink })).join('');
}

const SIDE_ROOM = Object.freeze({ width: 540, max: 88, keep: 50, min: 40, counts: [3, 4] });
const sideTop = (margin) => (count, size) => margin + HEAD + 12 + size + (count < 3 ? 34 : 0);
const LOGO_WIDTH = 286;

const coverFrame = ({ look, pack: { margin } }, form) => look.head(form.tag, margin, margin) + look.logo(margin - 1, 534, LOGO_WIDTH);

/** Side, the default: a short title, and the whole object beside it. */
function side(stage, form) {
  const { look, pack: { margin } } = stage;
  const words = titleBlock(stage, form, { x: margin, top: sideTop(margin), room: SIDE_ROOM });
  const it = subject(stage, form);
  const at = fit(it, form.meter ? { x: 884, y: 262, width: 476, height: 350 } : { x: 884, y: 300, width: 476, height: 440 });
  return (
    look.behind(it.outline, at) + coverFrame(stage, form) + words.art +
    subtitle(stage, form, { x: margin, y: words.foot, width: 460, bottom: 512 }) + draw(it, at) +
    stampOn(look, form.stamp, at, { right: 1128 }) + (form.meter ? look.meter(form.meter, { x: 640, y: 488, width: 488 }) : '')
  );
}

/** Poster: a long title across, and the object rising from the bottom edge. */
function poster(stage, form) {
  const { look, pack: { margin } } = stage;
  const words = titleBlock(stage, form, { x: margin, top: (count, size) => margin + HEAD + 8 + size, room: { width: 1050, max: 96, keep: 60, min: 44, counts: [2, 3] } });
  const it = subject(stage, form);
  const { height } = SIZES.cover;
  const top = words.foot + 26;
  const size = fit(it, { x: 900, y: 0, width: 400, height: (height - top) / 0.88, most: 1.5 });
  const at = { ...size, y: size.y + top + size.height / 2, middle: { x: 900, y: top + size.height / 2 } };
  const wide = form.stamp ? look.stampWidth(form.stamp, 32) : 0;
  return (
    look.behind(it.outline, at) + coverFrame(stage, form) + words.art +
    subtitle(stage, form, { x: margin, y: words.foot, width: 540, bottom: 512 }) + draw(it, at) +
    (form.stamp ? look.stamp(form.stamp, Math.min(1128 - wide / 2, 1000), 582, 32) : '')
  );
}

/** Number: one figure from the article takes the object's place. */
function number(stage, form) {
  const { look, pack: { margin, letters } } = stage;
  const words = titleBlock(stage, form, { x: margin, top: sideTop(margin), room: { ...SIDE_ROOM, max: 80 } });
  const size = Math.min(360, (360 * 440) / letters.textWidth(form.number, { font: look.numberFont, size: 360 }));
  const at = { x: 890, y: 300 + size * 0.36, size };
  const wide = form.stamp ? look.stampWidth(form.stamp, 32) : 0;
  return (
    look.behindNumber(form.number, at) + coverFrame(stage, form) + words.art +
    subtitle(stage, form, { x: margin, y: words.foot, width: 460, bottom: 512 }) + look.number(form.number, at) +
    (form.stamp ? look.stamp(form.stamp, Math.min(1140 - wide / 2, at.x), at.y + 78, 32) : '')
  );
}

const LAYOUTS = Object.freeze({ side, poster, number });
export const LAYOUT_NAMES = Object.freeze(Object.keys(LAYOUTS));

const stageFor = (pack, provider, ground) => ({ pack, provider, look: lookFor(pack, provider, ground) });

/** The cover, 1200 by 630. */
export function drawCover(pack, form) {
  const stage = stageFor(pack, form.provider);
  const { width, height } = SIZES.cover;
  return svg(SIZES.cover, stage.look.ground(width, height) + LAYOUTS[form.layout](stage, form));
}

const SQUARE_FOOT = 1024;

/** The figure of the number layout in the square, with its stamp under it. */
function squareNumber({ look, pack: { letters } }, form, { top, x }) {
  const size = Math.min(380, (SQUARE_FOOT - top - 110) / 0.72, (360 * 560) / letters.textWidth(form.number, { font: look.numberFont, size: 360 }));
  const stamp = form.stamp && look.stamp(form.stamp, Math.min(1010 - look.stampWidth(form.stamp, 38) / 2, x), top + 80 + size * 0.72, 38);
  return look.number(form.number, { x, y: top + 20 + size * 0.72, size }) + stamp;
}

function squareObject(stage, form, { top, x }) {
  const { look } = stage;
  const it = subject(stage, form);
  const at = fit(it, { x, y: (top + SQUARE_FOOT) / 2, width: 520, height: SQUARE_FOOT - top - 20 });
  return look.behind(it.outline, { ...at, wide: 1.45, shift: 2 }) + draw(it, at) + stampOn(look, form.stamp, at, { right: 1016, size: 44 });
}

/** The square, for social posts and the tiles in lists: the same parts, stacked. */
export function drawSquare(pack, form) {
  const stage = stageFor(pack, form.provider);
  const { look } = stage;
  const { margin } = pack;
  const { width, height } = SIZES.square;
  const words = titleBlock(stage, form, { x: margin, top: (count, size) => 192 + size * 0.95, room: { width: 930, max: 128, keep: 100, min: 52, counts: [3, 4] } });
  const art = (form.layout === 'number' ? squareNumber : squareObject)(stage, form, { top: words.foot + 24, x: 716 });
  return svg(SIZES.square, look.ground(width, height) + art + place(margin, margin, { scale: 1.5 }, look.head(form.tag, 0, 0)) + words.art + look.logo(margin - 1, 972, 320));
}

/** The room of an object with something around it: what goes round needs more of it than what stands beside. */
const AROUND_ROOM = Object.freeze({ loop: { width: 300, height: 350 }, again: { width: 480, height: 440 } });
const PLAIN_ROOM = Object.freeze({ width: 620, height: 460 });

/** The mascot beside the object it is dealing with. */
function pair(stage, form, mini) {
  const { look, pack } = stage;
  const it = subject(stage, mini);
  const at = fit(it, { x: 640, y: 320, width: 330, height: 470 });
  const mascot = mascotSubject(pack, look, mini.mascot, form.provider);
  const beside = fit(mascot, { x: 236, y: 430, width: 300, height: 370, most: 1.7 });
  return look.behind(it.outline, { ...at, wide: 1.5 }) + draw(it, at) + draw(mascot, beside) + stampFoot(look, mini.stamp, 640);
}

function stampFoot(look, text, x) {
  if (!text) return '';
  const size = Math.min(42, (42 * 600) / look.stampWidth(text, 42));
  const wide = look.stampWidth(text, size);
  return look.stamp(text, Math.min(924 - wide / 2, Math.max(36 + wide / 2, x)), 604, size);
}

/** One thing in the middle: an object or the mascot, with what goes on around it. */
function solo(stage, form, mini) {
  const { look, pack } = stage;
  const night = mini.ground === 'night';
  const x = night ? 440 : 480;
  const y = mini.words || mini.stamp ? 330 : 360;
  const it = mini.object ? subject(stage, mini) : mascotSubject(pack, look, mini.mascot, form.provider);
  const at = fit(it, { x, y, ...(AROUND_ROOM[mini.around] ?? PLAIN_ROOM) });
  const around = mini.around ? place(x, y, {}, look.arrow(pack.marks[mini.around])) : look.behind(it.outline, { ...at, wide: 1.45 });
  const words = mini.words && pack.letters.textShapes(mini.words, { x, y: 676, font: look.fonts.title, size: 52, spacing: -1, fill: look.ink, anchor: 'middle' });
  return around + draw(it, at) + (night ? place(818, 130, {}, `<path d="${pack.marks.moon}" fill="${look.moon}"/>`) : '') + (words || stampFoot(look, mini.stamp, x));
}

/** Four things side by side, two by two, so the words still read on a phone. */
function grid(stage, form, { cells }) {
  const { look, pack } = stage;
  const { letters } = pack;
  const [width, height] = [600, 450];
  // The last cell carries the color, so its stamp is cut out of the color too.
  const colored = lookFor(pack, form.provider);
  const one = (cell, index) => {
    const [x, y] = [(index % 2) * width, Math.floor(index / 2) * height];
    const last = index === cells.length - 1;
    const it = subject(stage, cell);
    const at = fit(it, { x: x + 300, y: y + 178, width: 400, height: 280, most: 1.2 });
    const middle = { x: x + 300, fill: look.ink, anchor: 'middle' };
    return (
      look.cell(x, y, width, height, last) + draw(it, at) + stampOn(last ? colored : look, cell.stamp, at, { right: x + 570, size: 32 }) +
      letters.textShapes(cell.name, { ...middle, y: y + 384, font: look.fonts.title, size: 38 }) + letters.textShapes(cell.says, { ...middle, y: y + 421, font: look.fonts.body, size: 27 })
    );
  };
  return cells.map(one).join('') + look.cellLines(`M${width} 0V${2 * height}M0 ${height}H${2 * width}`);
}

/** What a mini picture shows: four things, the mascot at work, or one thing. */
function sceneFor(mini) {
  if (mini.cells) return grid;
  return mini.object && mini.mascot ? pair : solo;
}

/** One mini picture for inside the article: 960 by 720, or 1200 by 900 for four cells. */
export function drawMini(pack, form, mini) {
  const stage = stageFor(pack, form.provider, mini.ground);
  const size = mini.cells ? SIZES.grid : SIZES.mini;
  return svg(size, stage.look.ground(size.width, size.height) + sceneFor(mini)(stage, form, mini));
}

/**
 * Everything one article gets, from one form.
 *
 * @param {object} pack - read by ../check.js
 * @param {import('../form.js').PictureForm} form - checked by ../form.js
 * @returns {{ name: string, svg: string, width: number, height: number, mini?: object }[]}
 */
export function drawSet(pack, form) {
  return [
    { name: 'cover', svg: drawCover(pack, form), ...SIZES.cover },
    { name: 'square', svg: drawSquare(pack, form), ...SIZES.square },
    ...form.minis.map((mini, index) => ({ name: `mini-${index + 1}`, svg: drawMini(pack, form, mini), ...(mini.cells ? SIZES.grid : SIZES.mini), mini })),
  ];
}
