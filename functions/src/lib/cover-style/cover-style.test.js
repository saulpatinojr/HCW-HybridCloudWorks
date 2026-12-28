/**
 * The two house styles: what a form may say, and the pictures drawn from it.
 * No model is called and nothing is paid for.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';
import { checkedBrief, coverArticle, coverBriefPrompt, fallbackForm, planCover } from './brief.js';
import { renderPictures } from './render.js';
import { textShapes, textWidth } from './outlines.js';
import { BUILTIN_SETS, FOLIO_SET, NEO_FLAT_SET, styleOf } from './style.js';
import { FACES, SHIRTS } from './kit/bob.js';
import { contrast, shadesOf } from './kit/color.js';
import { checkForm } from './kit/form.js';
import { OBJECTS, OBJECT_NAMES } from './kit/objects.js';
import { LINE } from './kit/paint.js';
import { drawCover, drawMini, drawSet, drawSquare } from './kit/picture.js';
import { fitTitle } from './kit/type.js';
import { FOLIO_FIELDS, FOLIO_FONTS, LOGOS, MARGIN, NEO_COLORS, STYLES, TILT, neoFonts } from './kit/values.js';
import { providerSlugFor } from '../cms/image-prompts/pages.js';
import { buildSetSaveFields } from '../cms/image-prompts/sets.js';

const DATA = {
  Title: 'Put a meter on admin access: roles that end by themselves',
  summary: 'Give an administrator a role for 60 minutes, warn at 45, and let it end.',
  'Cloud Provider': 'Azure',
  keyTopics: ['Entra PIM'],
  postContent: 'After the hour the portal answers HTTP 403.\n\nThe warning comes at 75% of\nthe time, and the role expires.',
};
const ARTICLE = { ...coverArticle(DATA), slug: providerSlugFor(DATA) };
const SUGGESTED = {
  tag: 'Entra PIM',
  title: ['Put a meter', 'on admin', 'access'],
  subtitle: 'Privileged roles that end after 60 minutes',
  layout: 'side',
  object: 'ticket',
  label: '60 min',
  stamp: 'HTTP 403',
  meter: { value: 75, valueLabel: '45 min', limitLabel: '60 min' },
  summary: 'A pass that has run out.',
  altText: 'A pass stamped HTTP 403.',
  minis: [{ after: 'warning comes at 75% of the time', align: 'left', object: 'stopwatch', stamp: 'EXPIRED', caption: 'The clock at 75%.' }],
};
const FORM = checkForm({ ...SUGGESTED, provider: 'azure' });
const PROVIDERS = Object.keys(LOGOS);
const BOTH = Object.values(STYLES);

describe('the fixed values', () => {
  // The owner approved these on 2026-12-28. A change here changes every new picture on the site.
  it('are the ones the owner approved', () => {
    expect({ MARGIN, TILT, LINE, FOLIO_FIELDS, FOLIO_FONTS }).toEqual({
      MARGIN: 72,
      TILT: -7,
      LINE: { outside: 13, inside: 8 },
      FOLIO_FIELDS: {
        azure: '#5cc8ff', aws: '#ff9d2e', gcp: '#ff7a66', github: '#1c1c1c', terraform: '#7a3ff2',
        docker: '#2456e6', finops: '#61e3d8', ansible: '#c8202f', vmware: '#b7e541', none: '#ffd624',
      },
      FOLIO_FONTS: { title: 'folio/title', tag: 'folio/label', label: 'folio/label', body: 'folio/body' },
    });
    expect(NEO_COLORS).toMatchObject({ navy: '#072947', navyEnd: '#00589c', objectFrom: '#00bf8f', objectTo: '#0a7bff', gold: '#ffc958', sky: '#29bdff', green: '#00c98a' });
    expect(neoFonts('azure').title).toBe('azure/bold');
    expect(neoFonts('aws')).toEqual(neoFonts('none'));
  });

  it('keep words readable on every colour, and on the outline behind the object', () => {
    for (const [provider, field] of Object.entries(FOLIO_FIELDS)) {
      const { ink, echo } = shadesOf(field);
      expect(contrast(ink, field), provider).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ink, echo), provider).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('puts no colour in a Folio picture but the article’s own, its shade, black and white', () => {
    const { echo } = shadesOf(FOLIO_FIELDS.aws);
    const svg = drawCover({ ...FORM, provider: 'none' }) + drawMini({ ...FORM, provider: 'none' }, FORM.minis[0]);
    const colors = new Set(svg.replace(/<svg x=[\s\S]*?<\/svg>/g, '').match(/#[0-9a-f]{6}/g));
    const own = shadesOf(FOLIO_FIELDS.none);
    expect([...colors].sort()).toEqual([own.field, own.echo, '#000000', '#ffffff'].sort());
    expect(colors.has(echo)).toBe(false);
  });
});

describe('the form', () => {
  it('gives a picture in the style whatever it is given', () => {
    for (const value of [null, 7, [], {}, { style: 'Other', object: 'dragon', layout: 'collage', minis: 'x', meter: 3, bob: { face: '__proto__' } }]) {
      const form = checkForm(value);
      expect(form).toMatchObject({ style: STYLES.folio, provider: 'none', layout: 'side', object: 'checklist', bob: null, meter: null, minis: [] });
      expect(drawCover(form)).toContain('<svg');
    }
  });

  it('holds each field to its limits, and a label to what the object can carry', () => {
    const form = checkForm({ tag: 'x'.repeat(40), object: 'calendar', label: '31 December', stamp: 7, title: ['a', 'b', 'c', 'd'] });
    expect(form).toMatchObject({ tag: '', label: '', stamp: '', title: ['a b c d'] });
    expect(checkForm({ object: 'calendar', label: '31' }).label).toBe('31');
    expect(checkForm({ object: 'key', label: '31' }).label).toBe('');
  });

  it('keeps Bob in Folio', () => {
    const asked = { object: 'bob', bob: { face: 'money', shirt: true }, minis: [{ after: 'x', bob: { face: 'tired' } }] };
    expect(checkForm({ ...asked, style: STYLES.folio })).toMatchObject({ object: 'bob', bob: { face: 'money', shirt: true }, minis: [{ bob: { face: 'tired' } }] });
    expect(checkForm({ ...asked, style: STYLES.neo })).toMatchObject({ object: 'checklist', bob: null, minis: [] });
  });

  it('takes four cells or none, and four mini pictures at most', () => {
    const cell = { object: 'key', name: 'Key', says: 'opens it' };
    const minis = (cells) => checkForm({ minis: [{ after: 'x', cells, object: 'key' }] }).minis[0];
    expect(minis([cell, cell, cell, cell])).toMatchObject({ align: 'all', cells: [cell, cell, cell, cell] });
    expect(minis([cell])).not.toHaveProperty('cells');
    expect(checkForm({ minis: Array(9).fill({ object: 'key' }) }).minis).toHaveLength(4);
  });
});

describe('the form filled in from an article', () => {
  it('keeps what the article backs up', () => {
    expect(checkedBrief(SUGGESTED, ARTICLE)).toEqual({ ...FORM, minis: FORM.minis });
  });

  it('leaves off a stamp, a number or a meter that the article does not contain', () => {
    const form = checkedBrief(
      { ...SUGGESTED, stamp: 'HTTP 500', label: '90 min', subtitle: 'Cuts standing access by 90%', meter: { value: 80, valueLabel: '80% alert', limitLabel: '100% block' } },
      ARTICLE
    );
    expect(form).toMatchObject({ stamp: '', label: '', subtitle: 'roles that end by themselves', meter: null });
    // Part of a longer code is not that code, and words are the article's own.
    expect(checkedBrief({ ...SUGGESTED, stamp: 'TTP 403' }, ARTICLE).stamp).toBe('');
    expect(checkedBrief({ ...SUGGESTED, stamp: 'GUARANTEED' }, ARTICLE).stamp).toBe('');
    expect(checkedBrief({ ...SUGGESTED, layout: 'number', number: '99' }, ARTICLE)).toMatchObject({ layout: 'side', number: '' });
    expect(checkedBrief({ ...SUGGESTED, layout: 'number', number: '60' }, ARTICLE)).toMatchObject({ layout: 'number', number: '60' });
  });

  it('accepts a mark that the two labels work out to, and refuses one they do not', () => {
    const article = { ...ARTICLE, body: '' };
    expect(checkedBrief(SUGGESTED, article).meter).toMatchObject({ value: 75 });
    expect(checkedBrief({ ...SUGGESTED, meter: { ...SUGGESTED.meter, value: 50 } }, article).meter).toBeNull();
  });

  it("holds the title to the article's own words, in order", () => {
    const title = (lines) => checkedBrief({ ...SUGGESTED, title: lines }, ARTICLE).title;
    expect(title(['Stop standing', 'admin access'])).toEqual(['Put a meter on admin access']);
    expect(title(7)).toEqual(['Put a meter on admin access']);
    expect(title(['Put a meter', 'on admin access'])).toEqual(['Put a meter', 'on admin access']);
  });

  it('leaves out a mini picture whose paragraph is not there, and finds one across a line break', () => {
    const mini = (after) => checkedBrief({ ...SUGGESTED, minis: [{ ...SUGGESTED.minis[0], after }] }, ARTICLE).minis.length;
    expect(mini('75% of the time, and the role')).toBe(1);
    expect(mini('words the article never says')).toBe(0);
    expect(mini('')).toBe(0);
  });

  it('makes a cover from the title alone when there is no model, or it fails', async () => {
    const fallback = fallbackForm(ARTICLE);
    expect(fallback).toMatchObject({ title: ['Put a meter on admin access'], subtitle: 'roles that end by themselves', object: 'key', provider: 'azure', minis: [] });
    expect(await planCover({}, ARTICLE)).toEqual(fallback);
    const log = { warn: vi.fn() };
    const ai = { generateJsonResponse: vi.fn(async () => { throw new Error('off'); }) };
    expect(await planCover({ ai, log }, ARTICLE)).toEqual(fallback);
    // Not a word of the article in the log line.
    expect(log.warn.mock.calls[0][0]).not.toContain('admin');
    expect(fallbackForm({ ...coverArticle({}), slug: '' })).toMatchObject({ title: ['Untitled'], provider: 'none' });
  });

  it('sends the article as material, with the library, and Bob for Folio only', async () => {
    const ai = { generateJsonResponse: vi.fn(async () => SUGGESTED), budgetMs: 1000 };
    expect(await planCover({ ai }, ARTICLE, { style: STYLES.neo, notes: ['Use brass.'] })).toMatchObject({ object: 'ticket', style: STYLES.neo });
    const [call] = ai.generateJsonResponse.mock.calls[0];
    expect(call).toMatchObject({ feature: 'coverBrief', budgetMs: 1000 });
    expect(call.prompt).toContain('HTTP 403');
    expect(call.prompt).toContain('Use brass.');
    expect(call.systemPrompt).toContain('- toll-booth: ');
    expect(call.systemPrompt).not.toContain('Bob');
    expect(coverBriefPrompt(STYLES.folio)).toContain('- money: ');
  });
});

describe('the letters', () => {
  it('measures, spaces and anchors a line', () => {
    const type = { font: 'house/800', size: 100 };
    expect(textWidth('AV', type)).toBeLessThan(textWidth('A', type) + textWidth('V', type));
    expect(textWidth('AB', { ...type, spacing: 10 })).toBeCloseTo(textWidth('AB', type) + 10);
    expect(textWidth('', type)).toBe(0);
    const end = textShapes('I', { ...type, x: 500, y: 0, fill: '#fff', anchor: 'end' });
    expect(end).toContain(`translate(${Math.round((500 - textWidth('I', type)) * 100) / 100} 0)`);
  });

  it('draws accents, and leaves out what the font does not have instead of a stand-in', () => {
    const type = { font: 'folio/title', size: 24 };
    expect(textWidth('Qué', type)).toBeGreaterThan(textWidth('Qu', type));
    expect(textWidth('Vi\u1ec7t', type)).toBeCloseTo(textWidth('Vi\u00eat', type), 0);
    expect(textWidth('a\u{1F680}', type)).toBeCloseTo(textWidth('a', type));
  });

  it('can draw every font the styles name', () => {
    for (const font of [...Object.values(FOLIO_FONTS), 'folio/heavy', 'stamp/bold', ...PROVIDERS.flatMap((provider) => Object.values(neoFonts(provider)))]) {
      expect(textWidth('Hybrid', { font, size: 100 }), font).toBeGreaterThan(200);
    }
  });
});

describe('the title', () => {
  const room = { font: 'folio/title', spacing: () => 0, lastRoom: 0.36, width: 540, max: 88, keep: 50, min: 40, counts: [3, 4] };
  it('keeps lines that fit, and always fits the room', () => {
    const kept = fitTitle(['Put a timer', 'on admin', 'access'], room);
    expect(kept.lines).toEqual(['Put a timer', 'on admin', 'access']);
    expect(kept.size).toBeGreaterThanOrEqual(room.keep);
    for (const title of ['Migrating a hub and spoke network to Azure Virtual WAN without losing your on-premises routes', 'Internationalizationalizationalization', Array(40).fill('architecture').join(' ')]) {
      const { lines, size, widthOf } = fitTitle([title], room);
      expect(lines.length).toBeLessThanOrEqual(4);
      for (const line of lines) expect(widthOf(line), title).toBeLessThanOrEqual(room.width + size * 0.4);
    }
    expect(fitTitle([], room).lines).toEqual(['']);
  });
});

describe('the pictures', () => {
  it('draws every object, face and shirt, in both styles, without a gap in the numbers', () => {
    const all = BOTH.flatMap((style) => OBJECT_NAMES.map((object) => drawMini({ ...FORM, style }, { object, label: '' })));
    const bobs = [...Object.keys(FACES).map((face) => ({ face })), { face: 'happy', shirt: true }].map((bob) => drawMini(FORM, { object: '', bob }));
    const shirts = Object.keys(SHIRTS).map((provider) => drawMini({ ...FORM, provider }, { object: 'terminal', bob: { face: 'happy', shirt: true, holding: 'card' } }));
    for (const svg of [...all, ...bobs, ...shirts]) expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    expect(Object.keys(SHIRTS).sort()).toEqual([...PROVIDERS].sort());
    for (const [name, { stands, box: [left, top, right, bottom], outline }] of Object.entries(OBJECTS)) {
      expect(stands.length, name).toBeGreaterThan(20);
      expect(outline, name).toMatch(/^M/);
      expect(right > left && bottom > top, name).toBe(true);
    }
  });

  it('draws every layout, ground and provider in both styles', () => {
    for (const style of BOTH) {
      for (const provider of [...PROVIDERS, 'none']) {
        for (const layout of ['side', 'poster', 'number']) {
          const form = checkForm({ ...SUGGESTED, style, provider, layout, number: '74' });
          expect(drawCover(form) + drawSquare(form), `${style} ${provider} ${layout}`).not.toMatch(/NaN|undefined/);
        }
      }
      for (const ground of ['color', 'white', 'night']) {
        for (const around of ['', 'loop', 'again']) expect(drawMini({ ...FORM, style }, { object: 'key', ground, around, words: 'all night' })).not.toMatch(/NaN|undefined/);
      }
    }
  });

  it('never puts the words themselves in the SVG, so an article cannot add markup', () => {
    const svg = drawSet({ ...FORM, tag: '<b>', title: ['<script>alert(1)</script>'], stamp: '"/><image>' }).map((picture) => picture.svg).join('');
    expect(svg).not.toContain('script');
    expect(svg).not.toContain('<text');
    expect(svg).not.toContain('<b>');
  });

  it('gives the same picture for the same form', () => {
    expect(drawCover(FORM)).toBe(drawCover(structuredClone(FORM)));
  });

  it('renders the whole set as PNG files, with the ground in the corner and the logo on its tile', async () => {
    for (const [style, corner] of [[STYLES.folio, [92, 200, 255]], [STYLES.neo, [7, 41, 71]]]) {
      const pictures = await renderPictures({ form: { ...FORM, style } });
      expect(pictures.map(({ slot, width, height }) => [slot, width, height])).toEqual([['hero', 1200, 630], ['square', 1080, 1080], ['mini1', 960, 720]]);
      const { data, info } = await sharp(pictures[0].buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      expect([info.width, info.height]).toEqual([1200, 630]);
      const at = (x, y) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
      expect(at(10, 300).every((value, index) => Math.abs(value - corner[index]) <= 6), `${style} ${at(10, 300)}`).toBe(true);
      // Azure's logo is blue, and only a renderer that reads the embedded file draws it.
      let blue = 0;
      for (let y = 76; y < 132; y += 1) for (let x = 76; x < 132; x += 1) if (at(x, y)[2] > 150 && at(x, y)[0] < 60 && at(x, y)[1] < 160) blue += 1;
      expect(blue, style).toBeGreaterThan(100);
      expect((await sharp(pictures[2].buffer).metadata()).format).toBe('png');
    }
    expect(await renderPictures({ form: FORM, only: 'cover' })).toHaveLength(1);
  });

  it("uses the website's own provider logos, unchanged", () => {
    const here = new URL('./assets/icons/', import.meta.url);
    const site = new URL('../../../../frontend/public/icons/providers/', import.meta.url);
    // Line endings aside: Git may write them differently on Windows.
    const read = (url) => readFileSync(url, 'latin1').replaceAll('\r\n', '\n');
    const named = new Set(PROVIDERS.flatMap((provider) => [LOGOS[provider].light.file, LOGOS[provider].dark.file]));
    expect(readdirSync(here).sort()).toEqual([...named].sort());
    // The website has Azure's logo as a picture only (kit/values.js).
    for (const file of readdirSync(here).filter((name) => name !== 'azure.svg')) {
      expect(read(new URL(file, here)) === read(new URL(file, site)), file).toBe(true);
    }
  });
});

describe('the built-in sets', () => {
  it('can be saved from Image Prompts as they are: every field is inside the limits there', () => {
    const stamps = { nowIso: '2026-12-28T00:00:00.000Z', updatedBy: 'owner' };
    for (const set of BUILTIN_SETS) expect(() => buildSetSaveFields(set, set, stamps)).not.toThrow();
  });

  it('name their style, Folio first', () => {
    expect(BUILTIN_SETS.map(styleOf)).toEqual([STYLES.folio, STYLES.neo]);
    expect([styleOf(FOLIO_SET), styleOf(NEO_FLAT_SET), styleOf({ layout: 'constructor' }), styleOf(null)]).toEqual(['Folio', 'Neo-flat', '', '']);
  });
});
