/**
 * style-sheet.mjs — draws the pages that show the two cover styles, from the
 * kit itself, so a page never says something the kit does not do.
 *
 *   node scripts/covers/style-sheet.mjs <folder>
 *
 * writes bob.svg, folio.svg, neo-flat.svg, and the whole set of one post in
 * each style. Run it after adding an object or a face, and show the owner the
 * page before the new part is merged.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { textShapes } from '../../functions/src/lib/cover-style/outlines.js';
import { FACES, MASCOT_NAME, SHIRTS, drawBob } from '../../functions/src/lib/cover-style/kit/bob.js';
import { shadesOf } from '../../functions/src/lib/cover-style/kit/color.js';
import { neoLook } from '../../functions/src/lib/cover-style/kit/looks.js';
import { OBJECTS } from '../../functions/src/lib/cover-style/kit/objects.js';
import { folioBrush } from '../../functions/src/lib/cover-style/kit/paint.js';
import { drawCover, drawSet } from '../../functions/src/lib/cover-style/kit/picture.js';
import { FOLIO_FIELDS, NEO_COLORS, STYLES } from '../../functions/src/lib/cover-style/kit/values.js';
import { EXAMPLES } from './style-sheet-examples.mjs';

const INK = '#000000';
const GRAY = '#45443f';
const WIDTH = 1600;
const FONTS = { title: 'folio/title', label: 'folio/label', body: 'folio/body' };
const PROVIDER_NAMES = { azure: 'Azure', aws: 'AWS', gcp: 'Google Cloud', github: 'GitHub', terraform: 'Terraform', docker: 'Docker', finops: 'FinOps', ansible: 'Ansible', vmware: 'VMware', none: 'no provider' };

const say = (text, x, y, size, { kind = 'body', fill = INK, anchor = 'start' } = {}) => textShapes(text, { x, y, size, font: FONTS[kind], fill, anchor });
const lines = (list, x, y, { size = 20, gap = 29, fill = GRAY } = {}) => list.map((text, index) => say(text, x, y + index * gap, size, { fill })).join('');
const heading = (text, x, y, under = []) => say(text, x, y, 34, { kind: 'title' }) + lines(under, x, y + 34);
const block = ([x, y, width, height], fill, radius = 24) => `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}"/>`;
const move = (x, y, scale, content, turn = 0) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${scale})">${content}</g>`;
/** A finished picture on the page. As an image of its own, so its ids stay its own. */
const show = (svg, x, y, width, height) => `<image x="${x}" y="${y}" width="${width}" height="${height}" xlink:href="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"/>`;
const cover = (form, x, y, width) => show(drawCover(form), x, y, width, (width * 630) / 1200);
const page = (height, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}"><rect width="${WIDTH}" height="${height}" fill="#ffffff"/>${content}</svg>`;

const folio = (field, sheet) => folioBrush({ ...shadesOf(field), ...(sheet ? { sheet } : {}) });
const YELLOW = FOLIO_FIELDS.none;
const banner = (title, sub, fill = YELLOW, color = INK) => `<rect width="${WIDTH}" height="220" fill="${fill}"/>${say(title, 56, 116, 72, { kind: 'title', fill: color })}${say(sub, 60, 168, 25, { fill: color })}`;

function bobSheet() {
  const names = Object.keys(FACES);
  const topics = names.slice(names.indexOf('money'));
  const moods = names.slice(0, names.indexOf('money'));
  const row = (list, y, perRow, field) =>
    list.map((face, index) => {
      const [x, top] = [56 + (index % perRow) * (1488 / perRow), y + Math.floor(index / perRow) * 262];
      const middle = x + 1488 / perRow / 2;
      return move(middle, top + 146, 0.92, drawBob(folio(field), { face })) + say(face, middle, top + 238, 20, { kind: 'label', anchor: 'middle' }) + say(FACES[face].when, middle, top + 260, 15.5, { fill: GRAY, anchor: 'middle' });
    }).join('');
  let y = 280;
  let out = banner(`Meet ${MASCOT_NAME}`, 'The Folio mascot: one drawing, with a face and a shirt that change') + move(1420, 142, 0.98, drawBob(folio(YELLOW), { face: 'laughing' }));
  out += heading('Moods', 56, y, ['For what happens in the story.']) + row(moods, y + 40, 5, YELLOW);
  y += 640;
  out += heading('Topic faces', 56, y, ['These tie him to the article. FinOps gets dollar signs for eyes.']) + row(topics, y + 40, 4, FOLIO_FIELDS.finops);
  y += 640;
  out += heading('Shirts', 56, y, ["In the provider's color, with a cloud's name in plain letters or our own simple symbol for a tool. No vendor logos: their rules don't allow it."]);
  Object.keys(SHIRTS).forEach((shirt, index) => {
    const x = 56 + index * 166;
    const field = FOLIO_FIELDS[shirt];
    out += block([x, y + 62, 156, 196], field, 20) + move(x + 78, y + 192, 0.8, drawBob(folio(field), { face: { finops: 'money', terraform: 'code', docker: 'proud', aws: 'laughing', github: 'approved' }[shirt] || 'happy', shirt }));
    out += say(PROVIDER_NAMES[shirt], x + 78, y + 286, 18, { kind: 'label', anchor: 'middle' }) + say(SHIRTS[shirt].shows, x + 78, y + 308, 15, { fill: GRAY, anchor: 'middle' });
  });
  y += 390;
  out += heading('Where he shows up', 56, y, ['Sometimes: in one or two mini pictures of a post, or on the cover when the post is about agents. Never in every picture.']);
  const [scene, night] = [drawSet(EXAMPLES.folio)[4], drawSet(EXAMPLES.folio)[2]];
  out += show(scene.svg, 56, y + 62, 480, 360) + show(night.svg, 560, y + 62, 480, 360) + cover(EXAMPLES.bobCover, 1064, y + 62, 480) + lines(['A cover with him on it looks like this.'], 1064, y + 342, { size: 18 });
  return page(y + 470, out);
}

function objectsStrip(names, y, style) {
  const neo = style === STYLES.neo;
  const brush = neo ? neoLook('none').brush : folio(YELLOW);
  const per = 10;
  return names.map((name, index) => {
    const { box: [left, top, right, bottom], draw } = OBJECTS[name];
    const scale = Math.min(112 / (right - left), 112 / (bottom - top));
    const [x, middle] = [56 + (index % per) * 148.8 + 74.4, y + Math.floor(index / per) * 146 + 80];
    return move(x - ((left + right) / 2) * scale, middle - ((top + bottom) / 2) * scale, scale, draw(brush, { label: '' }));
  }).join('');
}

const NEO_DEFS = `<defs><linearGradient id="object" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${NEO_COLORS.objectFrom}"/><stop offset="1" stop-color="${NEO_COLORS.objectTo}"/></linearGradient></defs>`;

function layouts(y, style) {
  const pick = [['Side: the default', 'A short title, with the whole object beside it', EXAMPLES.side], ['Poster: a long title', 'It runs across, and the object rises from the edge', EXAMPLES.poster], ['Number: one figure is the story', "The figure takes the object's place", EXAMPLES.number]];
  return heading('Three layouts', 56, y, ['The logo and the tag share one row, top left. Raincloud is always bottom left.']) +
    pick.map(([name, what, form], index) => cover({ ...form, style }, 56 + index * 504, y + 62, 480) + say(name, 56 + index * 504, y + 344, 20, { kind: 'label' }) + say(what, 56 + index * 504, y + 370, 17, { fill: GRAY })).join('');
}

const rules = (y, dos, donts) => say('Do', 56, y, 28, { kind: 'title' }) + lines(dos, 56, y + 36) + say("Don't", 820, y, 28, { kind: 'title' }) + lines(donts, 820, y + 36);

function folioSheet() {
  let y = 280;
  let out = banner('Folio', 'One flat color, thick black line, one object that tells the story') + move(1420, 142, 0.98, drawBob(folio(YELLOW), {}));
  out += heading('One article, one color', 56, y, ['The provider picks it. Black and white are always allowed, nothing else is. Words turn white by themselves on a dark color.']);
  Object.entries(FOLIO_FIELDS).forEach(([slug, field], index) => {
    const x = 56 + index * 149.5;
    const { ink, echo } = shadesOf(field);
    out += block([x, y + 58, 138, 120], field, 16) + `<path d="M${x + 98} ${y + 178}V${y + 112}a16 16 0 0 1 16 -16H${x + 138}V${y + 162}a16 16 0 0 1 -16 16Z" fill="${echo}"/>` + say(field, x + 14, y + 90, 17, { kind: 'label', fill: ink }) + say(PROVIDER_NAMES[slug], x + 2, y + 204, 17, { kind: 'label' });
  });
  y += 276;
  out += heading('One font: Archivo', 56, y) + say('Titles, wide and heavy', 56, y + 72, 54, { kind: 'title' }) + say('TAGS AND LABELS', 56, y + 114, 21, { kind: 'label' }) + lines(['Everything else, in plain sentences.', 'The last line of a title sits in a black bar. It holds the payoff.'], 56, y + 150, { fill: INK });
  out += heading('One line', 860, y) + `<path d="M868 ${y + 44}H1120" stroke="${INK}" stroke-width="13" stroke-linecap="round"/><path d="M868 ${y + 84}H1120" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>` + say('13 px around an object', 1146, y + 51, 20) + say('8 px for what is inside it', 1146, y + 91, 20) + lines(['White inside, black outside, round ends. Objects lean 7 degrees left.', 'Behind it, the same outline again, bigger and a shade apart.'], 862, y + 130);
  y += 250;
  out += heading(`The library: ${Object.keys(OBJECTS).length} drawn objects`, 56, y, ['Drawn once, used by both styles. A new one joins only after you approve it.']) + block([56, y + 56, 1488, 452], YELLOW) + objectsStrip(Object.keys(OBJECTS), y + 62, STYLES.folio);
  y += 570;
  out += layouts(y, STYLES.folio);
  y += 440;
  out += rules(y, ['Tell the story with one object', 'Use only numbers and codes from the article', `Bring ${MASCOT_NAME} in sometimes, with a face that fits`, 'Say three words or fewer in a mini picture'], ['Ask AI to draw the whole picture', 'Mix two colors in one article', 'Let words touch the object', 'Put a vendor logo on an object or a shirt']);
  return page(y + 170, out);
}

function neoSheet() {
  const N = NEO_COLORS;
  let y = 280;
  let out = NEO_DEFS + banner('Neo-flat', 'Deep navy, emerald to blue, one golden detail, a little dry humor', N.navy, '#ffffff') + `<rect width="${WIDTH}" height="6" fill="${N.azure}"/>` + move(1330, 118, 0.62, OBJECTS.card.draw(neoLook('none').brush, { label: '' }), -7);
  out += heading('The same colors on every post', 56, y, ['The provider shows in the logo and the font, not in the color.']);
  const swatches = [['Ground', `${N.navy}`, N.navy, '#fff'], ['Ground, end', N.navyEnd, N.navyEnd, '#fff'], ['Object, from', N.objectFrom, N.objectFrom, INK], ['Object, to', N.objectTo, N.objectTo, '#fff'], ['Payoff line', N.sky, N.sky, INK], ['Tag', N.green, N.green, INK], ['One detail', N.gold, N.gold, INK], ['Meter, rest', N.amber, N.amber, INK], ['Result', N.redText, N.redText, INK]];
  swatches.forEach(([name, code, fill, ink], index) => {
    const x = 56 + index * 166;
    out += block([x, y + 58, 156, 100], fill, 16) + say(code, x + 14, y + 90, 17, { kind: 'label', fill: ink }) + say(name, x + 2, y + 184, 17, { kind: 'label' });
  });
  y += 256;
  out += heading("The provider's font", 56, y, ['Segoe UI may not be shared, so Microsoft posts use Selawik, its free stand-in.']);
  [['azure/bold', 'Azure: Selawik'], ['gcp/bold', 'Google: Google Sans'], ['github/bold', 'GitHub: Mona Sans'], ['house/800', 'All others: Figtree']].forEach(([font, text], index) => { out += textShapes(text, { x: 56 + index * 378, y: y + 92, font, size: 34, fill: INK }); });
  y += 160;
  out += heading('How things are drawn', 56, y, ['Flat shapes that shade from emerald to blue, white lines inside, one golden part and one soft shadow. No outlines. Objects lean 7 degrees left.', 'The last title line is light blue. The stamp is a red frame with the real result in code letters.']);
  y += 136;
  out += heading('The same library as Folio', 56, y) + block([56, y + 24, 1488, 452], N.navy) + objectsStrip(Object.keys(OBJECTS), y + 30, STYLES.neo);
  y += 540;
  out += layouts(y, STYLES.neo);
  y += 440;
  out += rules(y, ['Tell the story with one object', 'Use only numbers and codes from the article', 'Keep one golden part, for the eye to land on', 'Say three words or fewer in a mini picture'], ['Ask AI to draw the whole picture', `Add ${MASCOT_NAME}: he belongs to Folio`, 'Use red for anything but the result', 'Put a vendor logo on an object']);
  return page(y + 170, out);
}

/** Everything one article gets, with the place of each mini picture. */
function setSheet(form, title) {
  const [main, square, ...minis] = drawSet(form);
  let out = heading(title, 56, 76, ['One run makes all of these from one short form.']);
  out += say('Main picture', 56, 158, 21, { kind: 'label' }) + show(main.svg, 56, 174, 970, 509) + say('Square, for lists and social posts', 1050, 158, 21, { kind: 'label' }) + show(square.svg, 1050, 174, 494, 494);
  const [wide, small] = [minis.filter(({ mini }) => mini.cells), minis.filter(({ mini }) => !mini.cells)];
  small.forEach((picture, index) => {
    const x = 56 + index * 504;
    out += say(`Mini ${minis.indexOf(picture) + 1}`, x, 742, 21, { kind: 'label' }) + say(`beside "${picture.mini.after}"`, x, 768, 17, { fill: GRAY }) + show(picture.svg, x, 782, 480, 360);
  });
  wide.forEach((picture) => {
    out += say(`Mini ${minis.indexOf(picture) + 1}`, 56, 1200, 21, { kind: 'label' }) + say(`full width, under "${picture.mini.after}"`, 56, 1226, 17, { fill: GRAY }) + show(picture.svg, 56, 1240, 720, 540);
  });
  return page(1830, out);
}

const folder = process.argv[2] || 'style-sheets';
mkdirSync(folder, { recursive: true });
const sheets = { bob: bobSheet(), folio: folioSheet(), 'neo-flat': neoSheet(), 'set-folio': setSheet(EXAMPLES.folio, 'One post in Folio'), 'set-neo-flat': setSheet(EXAMPLES.neo, 'One post in Neo-flat') };
for (const [name, svg] of Object.entries(sheets)) writeFileSync(join(folder, `${name}.svg`), svg);
for (const [name, form] of Object.entries({ folio: EXAMPLES.folio, 'neo-flat': EXAMPLES.neo })) for (const { name: part, svg } of drawSet(form)) writeFileSync(join(folder, `${name}-${part}.svg`), svg);
console.log(`Wrote ${Object.keys(sheets).length} pages and two sets to ${folder}`);
