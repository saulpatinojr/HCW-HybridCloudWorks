/**
 * check.js — reads a style pack and proves that it draws.
 *
 * `readPack` turns a pack's files into the object the engine draws with, and
 * refuses the pack with the place of the first mistake. `provePack` then draws
 * everything in it once: every object, face, shirt, layout, provider and
 * sample. A pack that gets through both cannot fail later on an article.
 */
import { lettersFrom } from '../cover-style/outlines.js';
import { PROVIDERS } from './draw/logos.js';
import { GROUNDS } from './draw/palette.js';
import { drawSet } from './draw/picture.js';
import { checkForm } from './form.js';
import { fontFile, mascotFile, objectsFile, packFile, samplesFile } from './format.js';
import { StylePackRefused } from './refusal.js';

const MAX_PROMPT = 20_000;
const refuse = (why) => {
  throw new StylePackRefused(`${why} Nothing was changed.`);
};

/** The pack's fonts, and a way to find one by `file/weight`. */
function lettersOf(files) {
  const names = files.names.filter((name) => /^fonts\/.*\.json$/.test(name));
  const fonts = Object.fromEntries(names.map((name) => [name.slice('fonts/'.length, -'.json'.length), fontFile(files.json(name), name)]));
  return lettersFrom((font) => {
    const [file, weight] = font.split('/');
    const found = Object.hasOwn(fonts, file) && Object.hasOwn(fonts[file], weight) ? fonts[file][weight] : null;
    return found ?? refuse(`pack.json uses the font ${font}, which is not in fonts/.`);
  });
}

/** The pack's words for the text model. The site puts the form and the faces where they are asked for. */
function promptOf(files, { files: { prompt } }) {
  const text = files.text(prompt).trim();
  if (text.length > MAX_PROMPT) refuse(`${prompt} is longer than ${MAX_PROMPT} characters.`);
  if (!text.includes('{{form}}')) refuse(`${prompt} never says {{form}}, so the text model would not know what to fill in.`);
  return text;
}

/** The names of the pack's things agree with each other and with a form's own fields. */
function checkNames({ library, mascot, plainObject }) {
  if (plainObject && !Object.hasOwn(library, plainObject)) refuse('pack.json: plainObject is not an object of the library.');
  if (mascot && Object.hasOwn(library, mascot.key)) refuse('mascot.json: key is also the name of an object.');
}

/**
 * @param {ReturnType<typeof import('./unzip.js').unzipPack>} files
 * @returns {object} the pack: what pack.json says, with `library`, `mascot`, `letters`, `prompt` and `samples`
 */
export function readPack(files) {
  const { set, ...pack } = packFile(files.json('pack.json'), 'pack.json');
  if (pack.id !== files.manifest.id || pack.version !== files.manifest.version) refuse('pack.json and manifest.json name a different pack or version.');
  const { objects: library } = objectsFile(files.json(pack.files.objects), pack.files.objects);
  const mascot = pack.files.mascot ? mascotFile(files.json(pack.files.mascot), pack.files.mascot) : null;
  checkNames({ library, mascot, plainObject: pack.plainObject });
  const read = {
    ...pack,
    set,
    library,
    mascot,
    plainObject: pack.plainObject ?? Object.keys(library)[0],
    letters: lettersOf(files),
    prompt: promptOf(files, pack),
  };
  const samples = pack.files.samples ? samplesFile(files.json(pack.files.samples), pack.files.samples).forms : [];
  return { ...read, samples: samples.map((form) => checkForm(read, form)) };
}

const EXAMPLE = Object.freeze({ tag: 'Example', title: ['One line', 'and a last one'], subtitle: 'A plain sentence.', stamp: 'OK 200', number: '42' });
const EXAMPLE_METER = Object.freeze({ value: 75, valueLabel: '45 min', limitLabel: '60 min' });

/** What has to draw: every layout and ground for every provider, and every object, face and shirt. */
function* everything(pack) {
  const objects = Object.keys(pack.library);
  const mascots = pack.mascot ? Object.keys(pack.mascot.faces) : [];
  const cells = Array.from({ length: 4 }, (_, index) => ({ object: objects[index % objects.length], name: 'Name', says: 'says', stamp: 'OK' }));
  const around = ['', 'loop', 'again'];
  for (const provider of PROVIDERS) {
    const form = (more) => checkForm(pack, { ...EXAMPLE, provider, ...more });
    for (const layout of pack.layouts) yield form({ layout, meter: EXAMPLE_METER, object: objects[0] });
    yield form({ minis: GROUNDS.map((ground, index) => ({ object: objects[0], ground, around: around[index], stamp: 'OK' })).concat({ cells }) });
    if (mascots.length) yield form({ object: pack.mascot.key, minis: [{ object: objects[0], mascot: { shirt: true, holding: objects[0] } }] });
  }
  for (const object of objects) yield checkForm(pack, { ...EXAMPLE, object, minis: [{ object, label: 'W'.repeat(pack.library[object].labelMax) }] });
  for (const face of mascots) yield checkForm(pack, { ...EXAMPLE, object: pack.mascot.key, mascot: { face } });
}

/** Where the largest picture still makes sense: a pack whose pictures are larger was not made for a website. */
const MAX_SVG_CHARS = 4_000_000;

/** Draws all of a pack once, and refuses it when anything does not come out. */
export function provePack(pack) {
  for (const form of [...everything(pack), ...pack.samples]) {
    for (const { svg } of drawSet(pack, form)) {
      if (/NaN|undefined|Infinity/.test(svg.replace(/base64,[^"]*/g, ''))) refuse('A picture of this pack does not come out: a measure in pack.json or objects.json does not work.');
      if (svg.length > MAX_SVG_CHARS) refuse('A picture of this pack is too large.');
    }
  }
}
