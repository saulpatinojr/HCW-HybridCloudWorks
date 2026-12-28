/**
 * The form of a style pack: what may stand in it, and what an article has to
 * back up before it is drawn. The checks are the site's; no pack switches them off.
 */
import { describe, expect, it, vi } from 'vitest';
import { MASCOT_JSON, PACK_JSON, packZip } from '../../../test/style-pack-fixture.js';
import { readPack } from './check.js';
import { drawCover, drawSet } from './draw/picture.js';
import { renderPictures } from './draw/render.js';
import { checkForm } from './form.js';
import { PACK_PLAN_BUDGET_MS, checkedForm, fallbackForm, planPictures, planPrompt } from './plan.js';
import { unzipPack } from './unzip.js';

const pack = readPack(unzipPack(packZip()));
const withMascot = readPack(unzipPack(packZip({ pack: { files: { ...PACK_JSON.files, mascot: 'mascot.json' } }, files: { 'mascot.json': MASCOT_JSON } })));

const ARTICLE = Object.freeze({
  title: 'Move a database: keep the backup',
  summary: 'What a restore needs.',
  topics: ['databases'],
  provider: 'Azure',
  category: 'Data',
  slug: 'azure',
  scene: '',
  body: 'The nightly backup took 45 minutes of a 60 minute window.\n\nThen the restore failed with error 1205, and nobody noticed until morning.',
});

describe('checkForm', () => {
  it('puts right what does not fit, from anywhere', () => {
    expect(checkForm(pack, null)).toMatchObject({ style: 'Plain', provider: 'none', layout: 'side', object: 'cube', title: [], minis: [] });
    const form = checkForm(pack, { provider: 'azure', layout: 'spiral', object: 'dragon', label: 'TOO LONG', stamp: 'x'.repeat(40), minis: [{ object: 'dragon' }, { object: 'wall', ground: 'pink', align: 'up' }] });
    expect(form).toMatchObject({ provider: 'azure', layout: 'side', object: 'cube', label: '', stamp: '' });
    expect(form.minis).toEqual([expect.objectContaining({ object: 'wall', ground: 'color', align: 'right' })]);
  });

  it('keeps the number layout only when there is a number', () => {
    expect(checkForm(pack, { layout: 'number' }).layout).toBe('side');
    expect(checkForm(pack, { layout: 'number', number: '45' })).toMatchObject({ layout: 'number', number: '45' });
  });

  it('knows a mascot only when the pack has one', () => {
    const form = { object: 'dot', dot: { face: 'glad', holding: 'disc' } };
    expect(checkForm(pack, form)).toMatchObject({ object: 'cube', mascot: null });
    expect(checkForm(withMascot, form)).toMatchObject({ object: 'dot', mascot: { face: 'glad', shirt: false, holding: 'disc' } });
    expect(checkForm(withMascot, { object: 'dot' }).mascot.face).toBe('calm');
  });
});

describe('checkedForm', () => {
  it('keeps what the article says', () => {
    const suggested = {
      title: ['Move a database:', 'keep the backup'],
      object: 'disc',
      label: 'DB',
      stamp: 'ERROR 1205',
      meter: { value: 75, valueLabel: '45 min', limitLabel: '60 min' },
      minis: [{ after: 'the restore failed with error 1205', object: 'wall', stamp: 'Error 1205', caption: 'A failed restore.' }],
    };
    const form = checkedForm(pack, suggested, ARTICLE);
    expect(form).toMatchObject({ title: suggested.title, object: 'disc', label: 'DB', stamp: 'ERROR 1205', meter: suggested.meter });
    expect(form.minis).toEqual([expect.objectContaining({ stamp: 'Error 1205', caption: 'A failed restore.' })]);
  });

  it('takes out what the article does not', () => {
    const suggested = {
      title: ['Ten ways to lose', 'your data'],
      subtitle: 'Save 90% today',
      layout: 'number',
      number: '99',
      stamp: 'HTTP 500',
      meter: { value: 20, valueLabel: '45 min', limitLabel: '60 min' },
      minis: [{ after: 'a sentence that is not there', object: 'wall' }, { after: 'The nightly backup took 45 minutes', object: 'disc', stamp: '46 min', caption: 'It took 46 minutes.' }],
    };
    const form = checkedForm(pack, suggested, ARTICLE);
    expect(form).toMatchObject({ title: ['Move a database'], subtitle: 'keep the backup', number: '', stamp: '', meter: null });
    expect(form.layout).not.toBe('number');
    expect(form.minis).toEqual([expect.objectContaining({ object: 'disc', stamp: '', caption: '' })]);
  });
});

describe('planPictures', () => {
  it('tells the model the form, the library and the rules, and never the article as instructions', async () => {
    const ai = { budgetMs: 1, generateJsonResponse: vi.fn(async () => ({ object: 'disc' })) };
    const form = await planPictures({ ai }, pack, ARTICLE, ['Plain shapes']);
    expect(form.object).toBe('disc');
    const [asked] = ai.generateJsonResponse.mock.calls[0];
    expect(asked).toMatchObject({ feature: 'coverBrief', budgetMs: PACK_PLAN_BUDGET_MS });
    expect(asked.systemPrompt).toBe(planPrompt(pack));
    expect(asked.systemPrompt).toContain('- disc: storage, a backup or a database (label: up to 4 characters)');
    expect(asked.systemPrompt).not.toContain('{{');
    expect(asked.prompt).toContain('Plain shapes');
    expect(asked.prompt).toContain('error 1205');
  });

  it('still gives a cover when the model is off, fails or answers nonsense', async () => {
    const plain = fallbackForm(pack, ARTICLE);
    // The object whose meaning shares most words with the title.
    expect(plain).toMatchObject({ provider: 'azure', title: ['Move a database'], object: 'disc', minis: [] });
    const log = { warn: vi.fn() };
    expect(await planPictures({}, pack, ARTICLE)).toEqual(plain);
    expect(await planPictures({ ai: { generateJsonResponse: async () => { throw new Error('down'); } }, log }, pack, ARTICLE)).toEqual(plain);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect((await planPictures({ ai: { generateJsonResponse: async () => 'no' } }, pack, ARTICLE)).title).toEqual(plain.title);
  });

  it('lists the mascot and its faces when the pack has one', () => {
    expect(planPrompt(withMascot)).toContain('- glad: something went well');
    expect(planPrompt(withMascot)).toContain('"dot": null');
  });
});

describe('the drawing', () => {
  const form = checkForm(pack, { provider: 'azure', title: ['A <b>title</b>', 'of two lines'], object: 'disc', label: 'DB', minis: [{ object: 'wall', after: 'a few words' }] });

  it('is the same every time, and holds none of the words as markup', () => {
    expect(drawCover(pack, form)).toBe(drawCover(pack, form));
    expect(drawCover(pack, form)).not.toContain('<b>');
    expect(drawCover(pack, form)).not.toContain('<text');
  });

  it('is a cover, a square and the mini pictures, each in its size', () => {
    expect(drawSet(pack, form).map(({ name, width, height }) => [name, width, height])).toEqual([['cover', 1200, 630], ['square', 1080, 1080], ['mini-1', 960, 720]]);
  });

  it('comes out as PNG files, under the slots they are stored in', async () => {
    const pictures = await renderPictures({ pack, form });
    expect(pictures.map(({ slot }) => slot)).toEqual(['hero', 'square', 'mini1']);
    for (const { buffer, contentType } of pictures) {
      expect(contentType).toBe('image/png');
      expect(buffer.subarray(1, 4).toString()).toBe('PNG');
    }
    expect(await renderPictures({ pack, form, only: 'cover' })).toHaveLength(1);
  });
});
