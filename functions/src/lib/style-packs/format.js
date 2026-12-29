/**
 * format.js — what each file of a style pack may hold, as readers of shape.js.
 * docs/content/style-packs.md explains the format to a person. FORMAT goes up
 * when an older pack could no longer be read.
 */
import { GROUNDS } from './draw/palette.js';
import { LAYOUT_NAMES } from './draw/picture.js';
import { PROVIDERS } from './draw/logos.js';
import { fields, kindOf, listOf, mapOf, matching, maybe, number, oneOf, tuple, words } from './shape.js';

export const FORMAT = 1;

const NAME = /^[a-z][a-z0-9-]{0,39}$/;
const slug = matching(NAME, 'a short name of small letters, digits and hyphens');
/** Three numbers with dots, none of them longer than four digits. */
export const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

const measure = number(-2000, 2000);
const size = number(0, 2000);
const part = number(0, 1);
const spacing = number(-2000, 2000);
const file = matching(/^[a-z0-9-]{1,60}\.(?:json|md)$/, 'the name of a file in the pack');

const HEX = /^#[0-9a-f]{6}$/;
const hex = matching(HEX, 'a color such as #1a2b3c, in small letters');
/** A color, a role (`@ink`), a gradient of the pack (`gradient:object`) or none. */
const color = matching(/^(?:#[0-9a-f]{6}|@[a-z][A-Za-z0-9]{0,29}|gradient:[a-z][a-z0-9-]{0,29}|none)$/, 'a color such as #1a2b3c, or the name of one such as @ink');
/** `file/weight`, or `$title` for the provider's own title font. */
const ownFont = matching(/^[a-z0-9-]{1,40}\/[a-z0-9-]{1,20}$/, 'a font of the pack, as file/weight');
const font = matching(/^(?:\$(?:title|tag|label|body)|[a-z0-9-]{1,40}\/[a-z0-9-]{1,20})$/, 'a font of the pack, as file/weight, or one such as $title');
/** The commands of an SVG path and its numbers; no other character can be in one. */
const path = matching(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/, 'the shape of a drawing (SVG path commands and numbers only)', 6000);

const stroke = fields({ fill: color, stroke: maybe(color), width: maybe(size), thinner: maybe(part), opacity: maybe(part) });
const lettering = fields({ font, fill: color });
const byProvider = (reader) => mapOf(new RegExp(`^(?:${PROVIDERS.join('|')})$`), reader, { most: PROVIDERS.length });
const everyProvider = (reader) => fields(Object.fromEntries(PROVIDERS.map((provider) => [provider, reader])));

const ground = fields({ page: maybe(color, '@field'), field: maybe(color, '@field'), echo: maybe(color, '@echo'), sheet: maybe(color, '@sheet'), from: maybe(oneOf(...PROVIDERS)) });
const colors = kindOf('kind', {
  fixed: fields({ kind: oneOf('fixed'), palette: mapOf(/^[a-z][A-Za-z0-9]{0,29}$/, hex, { least: 1, most: 60 }) }),
  'one-per-provider': fields({
    kind: oneOf('one-per-provider'),
    providers: everyProvider(hex),
    derive: fields({ inks: tuple(hex, hex), echo: part, readable: number(1, 21), darkSheet: part }),
    grounds: fields(Object.fromEntries(GROUNDS.map((name) => [name, ground]))),
  }),
});

const fontSet = fields({ title: ownFont, tag: ownFont, label: ownFont, body: ownFont, number: maybe(ownFont) });
const edges = kindOf('kind', {
  outline: fields({ kind: oneOf('outline'), color, width: size }),
  ticks: fields({ kind: oneOf('ticks'), mark: color, end: color }),
});

/** What a pack is for: a word or a name an article's title may have in it. */
const topic = matching(/^[\p{L}\p{N}](?:[\p{L}\p{N} .+#&-]{0,38}[\p{L}\p{N}+#])?$/u, 'a word or a name of at most 40 letters, digits and spaces');

const look = fields({
  gradients: maybe(mapOf(/^(?!ground$|meter$)[a-z][a-z0-9-]{0,29}$/, fields({ from: color, to: color }), { most: 8 }), {}),
  brush: fields({ body: stroke, part: stroke, solid: stroke, limb: stroke, line: stroke, mark: stroke, words: lettering, wordsOnPart: lettering, wordsOnSolid: lettering }),
  ground: listOf(
    kindOf('kind', {
      flat: fields({ kind: oneOf('flat'), fill: color }),
      gradient: fields({ kind: oneOf('gradient'), stops: listOf(tuple(part, color), { least: 2, most: 8 }) }),
      dots: fields({ kind: oneOf('dots'), every: number(20, 400), from: size, radius: number(0, 40), fill: color, opacity: part }),
      bar: fields({ kind: oneOf('bar'), height: size, fill: color }),
    }),
    { least: 1, most: 6 }
  ),
  behind: kindOf('kind', {
    echo: fields({ kind: oneOf('echo'), color, width: size, x: measure, y: measure }),
    shadow: fields({ kind: oneOf('shadow'), color, opacity: part, x: measure, y: measure }),
  }),
  behindNumber: maybe(fields({ kind: oneOf('echo'), font: ownFont, scale: number(0.1, 4), drop: number(-2, 2), color })),
  number: fields({ font, spacing, fill: color, shadow: maybe(fields({ x: measure, y: measure, color, opacity: part })) }),
  head: fields({
    logo: oneOf('light', 'dark'),
    tile: maybe(fields({ size: number(20, 120), radius: size, fill: color, padX: number(0, 20), padY: number(0, 20) })),
    width: maybe(size, 60),
    wideFor: maybe(byProvider(size), {}),
    height: maybe(size, 56),
    drop: maybe(measure, 0),
    gap: size,
    tag: fields({ font, color, fill: maybe(color), stroke: maybe(color), width: maybe(size) }),
  }),
  title: fields({ spacing: number(-2000, -5), fill: color }),
  lastLine: kindOf('kind', {
    color: fields({ kind: oneOf('color'), fill: color, spacing: number(-2000, -5), drop: number(-2, 2), room: number(0, 4) }),
    bar: fields({
      kind: oneOf('bar'), bar: color, fill: color, spacing: number(-2000, -5), drop: number(-2, 2), room: number(0, 4),
      rise: number(0, 4), wide: number(0, 4), high: number(0, 4), radius: number(0, 4), padX: number(0, 4),
    }),
  }),
  stamp: fields({ font: ownFont, fill: color, color, rim: color, stroke: maybe(color), width: maybe(size) }),
  meter: fields({ font, drop: measure, rest: color, used: color, valueColor: color, limitColor: color, edges }),
  siteLogo: kindOf('kind', { 'on-dark': fields({ kind: oneOf('on-dark') }), 'one-color': fields({ kind: oneOf('one-color'), dark: hex, light: hex }) }),
  cell: fields({ fill: maybe(color), last: maybe(color) }),
  cellLines: fields({ color, width: size, round: maybe(oneOf(true, false), false), opacity: maybe(part) }),
  arrowWidth: size,
  moon: color,
});

/** pack.json. */
export const packFile = fields({
  format: oneOf(FORMAT),
  id: slug,
  name: matching(/^[A-Za-z0-9][A-Za-z0-9 -]{0,39}$/, 'a name of letters, digits, spaces and hyphens, at most 40'),
  version: matching(VERSION, 'a version such as 1.0.0'),
  use: words(300),
  topics: maybe(listOf(topic, { most: 12 }), []),
  set: fields({ purpose: words(600), theme: words(600), primaryPrompt: words(2000), styleRules: words(2000), negativePrompt: words(1000) }),
  files: fields({ objects: file, mascot: maybe(file), prompt: file, guide: maybe(file), samples: maybe(file) }),
  layouts: listOf(oneOf(...LAYOUT_NAMES), { least: 1, most: LAYOUT_NAMES.length }),
  margin: number(20, 160),
  tilt: number(-30, 30),
  plainObject: maybe(slug),
  marks: fields({ loop: path, again: path, moon: path }),
  colors,
  fonts: (value, at) => {
    const { default: usual, ...own } = mapOf(new RegExp(`^(?:default|${PROVIDERS.join('|')})$`), fontSet, { least: 1, most: PROVIDERS.length + 1 })(value, at);
    return { default: usual ?? fontSet(usual, `${at}.default`), ...own };
  },
  look,
});

const shapes = ['body', 'part', 'solid', 'limb', 'line', 'mark'];
const lettered = ['words', 'wordsOnPart', 'wordsOnSolid'];
const shapeStep = (op) => fields({ op: oneOf(op), d: path, width: maybe(size) });
const textStep = (op) => fields({ op: oneOf(op), text: words(40), x: measure, y: measure, size: number(4, 400), max: maybe(size), anchor: maybe(oneOf('start', 'middle', 'end'), 'middle') });
const strokes = Object.fromEntries([...shapes.map((op) => [op, shapeStep(op)]), ...lettered.map((op) => [op, textStep(op)])]);
const MOST_STEPS = 80;
/** A drawing: its steps, and one level of steps that are moved together. */
const steps = listOf(
  kindOf('op', { ...strokes, move: fields({ op: oneOf('move'), x: measure, y: measure, turn: number(-360, 360), steps: listOf(kindOf('op', strokes), { least: 1, most: MOST_STEPS }) }) }),
  { most: MOST_STEPS }
);

const box = (value, at) => {
  const [left, top, right, bottom] = tuple(measure, measure, measure, measure)(value, at);
  number(1, 4000)(right - left, `${at} (its width)`);
  number(1, 4000)(bottom - top, `${at} (its height)`);
  return [left, top, right, bottom];
};

/** objects.json. */
export const objectsFile = fields({
  format: oneOf(FORMAT),
  library: maybe(words(60), ''),
  version: maybe(words(20), ''),
  objects: mapOf(NAME, fields({ stands: words(200), box, outline: path, labelMax: maybe(number(1, 24), 0), draw: steps, drawWithLabel: maybe(steps) }), { least: 1, most: 200 }),
});

/** mascot.json. */
export const mascotFile = fields({
  format: oneOf(FORMAT),
  name: words(40),
  key: slug,
  is: words(100),
  rules: maybe(listOf(words(300), { most: 20 }), []),
  box,
  outline: path,
  layers: fields({
    legs: steps,
    held: fields({ arm: steps, x: measure, y: measure, scale: number(0.05, 2), turn: number(-360, 360) }),
    bodyPlain: steps,
    bodyShirt: steps,
    head: steps,
  }),
  faces: mapOf(NAME, fields({ when: words(200), kind: maybe(words(20), ''), draw: steps }), { least: 1, most: 60 }),
  shirts: byProvider(fields({ shows: maybe(words(200), ''), draw: steps })),
});

/** A glyph's width and shape; a space has no shape. */
const glyph = tuple(number(0, 5000), (value, at) => (value === '' ? '' : path(value, at)));
/** A file in fonts/: letters as shapes, by weight. */
export const fontFile = mapOf(
  /^[a-z0-9-]{1,20}$/,
  fields({ glyphs: mapOf(/^.$/su, glyph, { least: 1, most: 1500 }), kern: maybe(mapOf(/^..$/su, number(-2000, 2000), { most: 60_000 }), {}) }),
  { least: 1, most: 12 }
);

/** manifest.json: every other file, with its size and fingerprint. */
export const manifestFile = fields({
  format: oneOf(FORMAT),
  status: maybe(words(200), ''),
  id: slug,
  version: matching(VERSION, 'a version such as 1.0.0'),
  made: maybe(words(40), ''),
  from: maybe(words(200), ''),
  files: mapOf(/^[A-Za-z0-9._/-]{1,120}$/, fields({ bytes: number(0, 20_000_000), sha256: matching(/^[0-9a-f]{64}$/, 'a SHA-256 fingerprint') }), { least: 1, most: 80 }),
});

/** samples.json: made-up forms to preview the pack with. form.js puts right what is in them. */
export const samplesFile = fields({
  format: oneOf(FORMAT),
  note: maybe(words(400), ''),
  forms: listOf((value) => value, { least: 1, most: 12 }),
});
