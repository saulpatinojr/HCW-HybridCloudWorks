/**
 * A made-up style pack for tests: three plain shapes, grey colors and block
 * letters. It is nobody's style. It exists to exercise the reader, the engine
 * and the routes of src/lib/style-packs/, and it is small enough to read.
 */
import { createHash } from 'node:crypto';
import { makeZip } from './zip-fixture.js';

const BLOCK = 'M0 0H400V-700H0Z';
const letters = Object.fromEntries(Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)).map((char) => [char, [450, char === ' ' ? '' : BLOCK]]));
const FONT = 'block/plain';
const line = (stroke, width = 4) => ({ fill: 'none', stroke, width });
const words = (fill) => ({ font: FONT, fill });

const LOOK = {
  brush: {
    body: { fill: '@paper', stroke: '@ink', width: 4 },
    part: { fill: '@mid', stroke: '@ink', width: 4 },
    solid: { fill: '@ink' },
    limb: line('@ink'),
    line: line('@ink', 3),
    mark: line('@mid', 3),
    words: words('@ink'),
    wordsOnPart: words('@ink'),
    wordsOnSolid: words('@paper'),
  },
  ground: [{ kind: 'flat', fill: '@field' }],
  behind: { kind: 'shadow', color: '@mid', opacity: 0.4, x: 6, y: 8 },
  number: { font: '$title', spacing: 0, fill: '@ink' },
  head: { logo: 'light', gap: 16, tag: { font: '$tag', color: '@ink', stroke: '@ink', width: 2 } },
  title: { spacing: -50, fill: '@ink' },
  lastLine: { kind: 'color', fill: '@mid', spacing: -50, drop: 0, room: 0 },
  stamp: { font: FONT, fill: '@paper', color: '@ink', rim: '@field' },
  meter: { font: '$label', drop: 40, rest: '@paper', used: '@mid', valueColor: '@ink', limitColor: '@ink', edges: { kind: 'outline', color: '@ink', width: 2 } },
  siteLogo: { kind: 'on-dark' },
  cell: {},
  cellLines: { color: '@mid', width: 2 },
  arrowWidth: 6,
  moon: '@mid',
};

const RING = 'M0 -40L40 0L0 40L-40 0Z';

/** pack.json. */
export const PACK_JSON = Object.freeze({
  format: 1,
  id: 'plain',
  name: 'Plain',
  version: '1.0.0',
  use: 'A plain pack for tests.',
  set: { purpose: 'Tests', theme: 'Grey', primaryPrompt: 'Plain shapes', styleRules: 'Nothing fancy', negativePrompt: 'Color' },
  files: { objects: 'objects.json', prompt: 'prompt.md', samples: 'samples.json' },
  layouts: ['side', 'poster', 'number'],
  margin: 60,
  tilt: -5,
  plainObject: 'cube',
  marks: { loop: RING, again: RING, moon: RING },
  colors: { kind: 'fixed', palette: { field: '#eeeeee', paper: '#ffffff', mid: '#777777', ink: '#222222' } },
  fonts: { default: { title: FONT, tag: FONT, label: FONT, body: FONT } },
  look: LOOK,
});

const square = (extra = {}) => ({ box: [-50, -50, 50, 50], outline: 'M-50 -50H50V50H-50Z', draw: [{ op: 'body', d: 'M-50 -50H50V50H-50Z' }], ...extra });

export const OBJECTS_JSON = Object.freeze({
  format: 1,
  objects: {
    cube: square({ stands: 'a server, or anything that runs' }),
    disc: square({ stands: 'storage, a backup or a database', labelMax: 4, drawWithLabel: [{ op: 'part', d: 'M-50 -50H50V50H-50Z' }, { op: 'words', text: '{label}', x: 0, y: 10, size: 30, max: 80 }] }),
    wall: square({ stands: 'a limit, a budget or a rule', draw: [{ op: 'solid', d: 'M-50 -50H50V50H-50Z' }, { op: 'move', x: 5, y: 5, turn: 10, steps: [{ op: 'line', d: 'M0 0H20' }] }] }),
  },
});

const SAMPLE = Object.freeze({ provider: 'azure', tag: 'Test', title: ['A plain title', 'in two lines'], subtitle: 'What it says.', layout: 'side', object: 'disc', label: 'DB', minis: [{ after: 'a few words', object: 'wall', caption: 'A wall.' }] });

/** mascot.json, for the tests that need one: a plain dot with two faces. */
export const MASCOT_JSON = Object.freeze({
  format: 1,
  name: 'Dot',
  key: 'dot',
  is: 'a plain dot',
  box: [-50, -50, 50, 50],
  outline: 'M-50 -50H50V50H-50Z',
  layers: {
    legs: [{ op: 'limb', d: 'M-10 40V50' }],
    held: { arm: [{ op: 'limb', d: 'M30 0H45' }], x: 45, y: 0, scale: 0.3, turn: 0 },
    bodyPlain: [{ op: 'body', d: 'M-30 -30H30V30H-30Z' }],
    bodyShirt: [{ op: 'part', d: 'M-30 -30H30V30H-30Z' }],
    head: [{ op: 'body', d: 'M-20 -50H20V-20H-20Z' }],
  },
  faces: { calm: { when: 'most articles', draw: [{ op: 'solid', d: 'M-5 -40H5V-35H-5Z' }] }, glad: { when: 'something went well', draw: [{ op: 'line', d: 'M-5 -40H5' }] } },
  shirts: { azure: { draw: [{ op: 'mark', d: 'M-10 0H10' }] } },
});

const text = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** The pack's files by name, `pack.json` changed by `pack`, any file replaced or added by `files`; a file given as null is left out. */
export function packFiles({ pack = {}, files = {} } = {}) {
  const all = {
    'pack.json': { ...PACK_JSON, ...pack },
    'objects.json': OBJECTS_JSON,
    'prompt.md': 'Pick one object.\n\n{{form}}\n\n{{faces}}',
    'samples.json': { format: 1, forms: [SAMPLE, { ...SAMPLE, provider: 'none', layout: 'poster' }] },
    'fonts/block.json': { plain: { glyphs: letters } },
    ...files,
  };
  return Object.fromEntries(Object.entries(all).filter(([, value]) => value !== null).map(([name, value]) => [name, text(value)]));
}

/** The manifest that goes with `files`. */
export function manifestOf(files) {
  const { id, version } = JSON.parse(files['pack.json']);
  return JSON.stringify({ format: 1, id, version, files: Object.fromEntries(Object.entries(files).map(([name, value]) => [name, { bytes: Buffer.byteLength(value), sha256: sha256(value) }])) });
}

/** The pack as the zip an owner would upload. */
export function packZip(options) {
  const files = packFiles(options);
  return makeZip(Object.entries({ 'manifest.json': manifestOf(files), ...files }).map(([name, data]) => ({ name, data, deflate: true })));
}

/** What the site keeps once the pack is installed (index-doc.js), for tests that need the document and not the zip. */
export const INSTALLED = Object.freeze({
  id: 'style_packs',
  configScope: 'admin_config',
  defaultPack: '',
  packs: { plain: { id: 'plain', name: 'Plain', active: '1.0.0', on: true, versions: [{ version: '1.0.0', sha256: '0', bytes: 1, path: 'style-packs/plain/x.zip', set: PACK_JSON.set, use: PACK_JSON.use, layouts: PACK_JSON.layouts, objects: 3, mascot: '', samples: 2 }] } },
});
