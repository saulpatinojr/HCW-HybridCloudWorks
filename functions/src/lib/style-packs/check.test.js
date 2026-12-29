/**
 * Reading an uploaded style pack. A pack is somebody's file, so what these pin
 * is mostly what is refused: with a sentence the owner can act on, before
 * anything is kept. The pack itself is a made-up one (test/style-pack-fixture.js).
 */
import { describe, expect, it } from 'vitest';
import { MASCOT_JSON, OBJECTS_JSON, PACK_JSON, manifestOf, packFiles, packZip } from '../../../test/style-pack-fixture.js';
import { makeZip } from '../../../test/zip-fixture.js';
import { provePack, readPack } from './check.js';
import { contrast } from './draw/color.js';
import { PROVIDERS } from './draw/logos.js';
import { lookFor } from './draw/look.js';
import { paletteFor } from './draw/palette.js';
import { StylePackRefused } from './refusal.js';
import { MAX_ZIP_BYTES, unzipPack } from './unzip.js';

const readZip = (zip) => {
  const pack = readPack(unzipPack(zip));
  provePack(pack);
  return pack;
};
const read = (options) => readZip(packZip(options));
/** A zip of `files`, with a manifest that is right for `listed`. */
const zipOf = (files, listed = files) => makeZip(Object.entries({ 'manifest.json': manifestOf(listed), ...files }).map(([name, data]) => ({ name, data })));
const objects = (change) => ({ files: { 'objects.json': { ...OBJECTS_JSON, objects: { ...OBJECTS_JSON.objects, ...change } } } });
const withMascot = (mascot) => ({ pack: { files: { ...PACK_JSON.files, mascot: 'mascot.json' } }, files: { 'mascot.json': { ...MASCOT_JSON, ...mascot } } });

function refusalOf(work) {
  try {
    work();
  } catch (error) {
    expect(error).toBeInstanceOf(StylePackRefused);
    return error.message;
  }
  throw new Error('It was not refused.');
}

describe('a style pack that is whole', () => {
  it('reads, and draws everything in it', () => {
    const pack = read();
    expect(pack).toMatchObject({ id: 'plain', name: 'Plain', version: '1.0.0', mascot: null, plainObject: 'cube' });
    expect(Object.keys(pack.library)).toEqual(['cube', 'disc', 'wall']);
    expect(pack.samples).toHaveLength(2);
  });

  it('may say which topics it is for, and is for none when it does not', () => {
    expect(read().topics).toEqual([]);
    expect(read({ pack: { topics: ['Azure Firewall', 'C#', 'gh-aw'] } }).topics).toEqual(['Azure Firewall', 'C#', 'gh-aw']);
  });

  it('may have a mascot, with faces and shirts', () => {
    expect(Object.keys(read(withMascot()).mascot.faces)).toEqual(['calm', 'glad']);
  });

  it('may have one color for each provider, with the rest worked out from it', () => {
    const colors = {
      kind: 'one-per-provider',
      providers: { ...Object.fromEntries(PROVIDERS.map((name) => [name, '#999999'])), azure: '#444444' },
      derive: { inks: ['#111111', '#fafafa'], echo: 0.3, readable: 3, darkSheet: 0.3 },
      grounds: { color: {}, white: { page: '#ffffff' }, night: { from: 'none', page: '@field' } },
    };
    const text = JSON.stringify(PACK_JSON.look).replaceAll('@paper', '@sheet').replaceAll('@mid', '@echo');
    const pack = read({ pack: { colors, look: JSON.parse(text) } });
    const inkOn = (provider) => lookFor(pack, provider).ink;
    // The ink that reads best: dark on the light field, light on the dark one.
    expect([inkOn('aws'), inkOn('azure')]).toEqual(['#111111', '#fafafa']);
    // On a white page the ink is dark for everyone, and a field too dark for it is made lighter.
    const onWhite = (provider) => paletteFor(pack.colors, provider, 'white', {}).roles;
    expect(['aws', 'azure'].map((provider) => onWhite(provider).ink)).toEqual(['#111111', '#111111']);
    expect(onWhite('aws').field).toBe('#999999');
    expect(contrast(onWhite('azure').field, '#111111')).toBeGreaterThanOrEqual(colors.derive.readable);
    // A moon nobody could see on its night is drawn in the ink.
    const moonOn = (night) => lookFor({ ...pack, look: { ...pack.look, moon: '#444444' }, colors: { ...pack.colors, providers: { ...pack.colors.providers, none: night } } }, 'azure', 'night').moon;
    expect([moonOn('#454545'), moonOn('#cccccc')]).toEqual(['#fafafa', '#444444']);
    const { azure: _missing, ...some } = colors.providers;
    expect(refusalOf(() => read({ pack: { colors: { ...colors, providers: some }, look: JSON.parse(text) } }))).toContain('azure');
  });

  it('may sit in one folder, with what a Mac adds beside it', () => {
    const files = packFiles();
    const inFolder = Object.entries({ 'manifest.json': manifestOf(files), ...files }).map(([name, data]) => ({ name: `plain-1.0.0/${name}`, data }));
    expect(readZip(makeZip(['plain-1.0.0/', ...inFolder, '__MACOSX/plain-1.0.0/._pack.json', 'plain-1.0.0/.DS_Store'])).id).toBe('plain');
  });
});

describe('a zip that is refused', () => {
  const files = packFiles();
  it.each([
    ['no zip at all', () => Buffer.from('a picture'), 'not a zip this site can read'],
    ['one that is too large', () => Buffer.alloc(MAX_ZIP_BYTES + 1), 'larger than 5 MB'],
    ['one with no manifest', () => makeZip(Object.entries(files).map(([name, data]) => ({ name, data }))), 'no manifest.json'],
    ['a file the manifest does not list', () => zipOf({ ...files, 'notes.md': 'hello' }, files), 'does not list'],
    ['a file the manifest lists that is not there', () => zipOf(files, { ...files, 'notes.md': 'hello' }), 'missing from the zip'],
    ['a file changed after the pack was made', () => zipOf({ ...files, 'prompt.md': `${files['prompt.md']} ` }, files), 'changed after it was made'],
    ['a script', () => zipOf({ ...files, 'run.js': 'process.exit()' }), 'does not belong in a style pack'],
    ['a web page', () => zipOf({ ...files, 'page.html': '<p>' }), 'does not belong in a style pack'],
    ['a name that climbs out of the pack', () => zipOf({ ...files, '../pack.json': '{}' }), 'does not belong in a style pack'],
    ['a password', () => makeZip([{ name: 'pack.json', data: '{}', encrypted: true }]), 'without a password'],
    ['one that opens to far more than it says', () => makeZip([{ name: 'pack.json', data: Buffer.alloc(16 * 1024 * 1024), deflate: true }]), 'too large once it is opened'],
    ['broken JSON', () => zipOf({ ...files, 'objects.json': '{' }), 'objects.json is not valid JSON'],
  ])('%s', (_name, zip, reason) => {
    const said = refusalOf(() => readZip(zip()));
    expect(said).toContain(reason);
    expect(said).toContain('Nothing was changed.');
  });
});

describe('a zip that was cut or made up', () => {
  it('is refused wherever it is cut, and never read past its end', () => {
    const zip = packZip();
    for (const at of [0, 21, 22, 100, Math.floor(zip.length / 2), zip.length - 1]) expect(refusalOf(() => unzipPack(zip.subarray(0, at)))).toContain('not a zip');
    // Every place the index names, sent out of the file.
    const lastEntry = zip.lastIndexOf(Buffer.from('PK\x01\x02', 'latin1'));
    for (const place of [zip.length - 6, lastEntry + 20, lastEntry + 42]) {
      const changed = Buffer.from(zip);
      changed.writeUInt32LE(0xfffffff0, place);
      expect(refusalOf(() => unzipPack(changed))).toContain('not a zip');
    }
  });
});

describe('a pack that is refused', () => {
  const look = (change) => ({ pack: { look: { ...PACK_JSON.look, ...change } } });
  it.each([
    ['another format', { pack: { format: 2 } }, 'format'],
    ['a field nobody knows', { pack: { script: 'x' } }, 'a field this site does not know'],
    ['markup in a color', { pack: { colors: { kind: 'fixed', palette: { ...PACK_JSON.colors.palette, ink: '"/><script>' } } } }, 'palette.ink'],
    ['a color that is used and never given', { pack: { colors: { kind: 'fixed', palette: { field: '#eeeeee', paper: '#ffffff', ink: '#222222' } } } }, 'mid'],
    ['markup in a drawing', objects({ cube: { ...OBJECTS_JSON.objects.cube, draw: [{ op: 'body', d: 'M0 0"/><image href="x"' }] } }), 'cube'],
    ['a brush stroke that does not exist', objects({ cube: { ...OBJECTS_JSON.objects.cube, draw: [{ op: 'constructor', d: 'M0 0' }] } }), 'cube'],
    ['an object with no size', objects({ cube: { ...OBJECTS_JSON.objects.cube, box: [0, 0, 0, 0] } }), 'cube'],
    ['a font that is not in the pack', look({ stamp: { ...PACK_JSON.look.stamp, font: 'other/bold' } }), 'other/bold'],
    ['a topic that is not a word or a name', { pack: { topics: ['<b>'] } }, 'topics[0]'],
    ['a measure that is not a number', { pack: { tilt: null } }, 'tilt'],
    ['a prompt that never asks for the form', { files: { 'prompt.md': 'Draw something.' } }, '{{form}}'],
    ['a file it names and does not hold', { files: { 'samples.json': null } }, 'samples.json'],
    ['a plain object that is not in the library', { pack: { plainObject: 'chair' } }, 'plainObject'],
    ['a mascot with the name of an object', withMascot({ key: 'cube' }), 'mascot.json'],
  ])('%s', (_name, options, where) => {
    const said = refusalOf(() => read(options));
    expect(said).toContain(where);
    expect(said).toContain('Nothing was changed.');
  });

  it('a name that JSON would put on every object', () => {
    const files = packFiles();
    const text = files['objects.json'].replace('"objects":{', '"objects":{"__proto__":{"stands":"x"},');
    expect(refusalOf(() => readZip(zipOf({ ...files, 'objects.json': text })))).toContain('objects.json');
    expect({}.stands).toBeUndefined();
  });
});
