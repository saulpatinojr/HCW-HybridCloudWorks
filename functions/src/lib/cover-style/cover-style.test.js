/**
 * The HCW cover style: what a cover may say, where it goes, and the finished
 * picture. The picture tests use a made-up object drawn here, so no image
 * model is called and nothing is paid for.
 */
import { describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';
import { checkedBrief, coverArticle, fallbackBrief, planCover } from './brief.js';
import { composeCover, cutOut } from './compose.js';
import { fitTitle, overlaySvg, placeArt } from './layout.js';
import { textShapes, textWidth } from './outlines.js';
import { BUILTIN_COVER_SET, COLORS, ICON_BOX, lookFor } from './style.js';
import { providerSlugFor } from '../cms/image-prompts/pages.js';
import { buildSetSaveFields } from '../cms/image-prompts/sets.js';

const ARTICLE = coverArticle({
  Title: 'Put a meter on admin access: roles that end by themselves',
  summary: 'Give an administrator a role for 60 minutes, warn at 45, and let it end.',
  'Cloud Provider': 'Azure',
  keyTopics: ['Entra PIM'],
  postContent: 'After the hour the portal answers HTTP 403. The warning comes at 75% of the time.',
});
const SUGGESTED = {
  tag: 'Entra PIM',
  titleLines: ['Put a meter', 'on admin', 'access'],
  subtitle: 'Privileged roles that end after 60 minutes',
  object: 'a parking meter',
  detail: 'Its needle has reached the end, with a golden coin slot.',
  stamp: 'HTTP 403',
  meter: { value: 75, valueLabel: '45 min', limitLabel: '60 min' },
  summary: 'A parking meter that has run out.',
  altText: 'A parking meter stamped HTTP 403.',
};
const FONT = 'house/800';
const PLAIN = { tag: 'TAG', titleLines: ['One line', 'or two'], subtitle: '', stamp: '', meter: null };

describe('the brief', () => {
  it('keeps what the article backs up', () => {
    expect(checkedBrief(SUGGESTED, ARTICLE)).toEqual({ ...SUGGESTED, tag: 'ENTRA PIM' });
  });

  it('leaves off a stamp, a number or a meter that the article does not contain', () => {
    const brief = checkedBrief(
      {
        ...SUGGESTED,
        stamp: 'HTTP 500',
        subtitle: 'Cuts standing access by 90%',
        meter: { value: 80, valueLabel: '80% alert', limitLabel: '100% block' },
      },
      ARTICLE
    );
    expect(brief).toMatchObject({ stamp: '', subtitle: 'roles that end by themselves', meter: null });
    // Part of a longer code is not that code.
    expect(checkedBrief({ ...SUGGESTED, stamp: 'TTP 403' }, ARTICLE).stamp).toBe('');
  });

  it('accepts a mark that the two labels work out to, and refuses one they do not', () => {
    const article = { ...ARTICLE, body: '' };
    expect(checkedBrief(SUGGESTED, article).meter).toMatchObject({ value: 75 });
    const moved = { ...SUGGESTED, meter: { ...SUGGESTED.meter, value: 50 } };
    expect(checkedBrief(moved, article).meter).toBeNull();
  });

  it("holds the title to the article's own words, in order", () => {
    const lines = (titleLines) => checkedBrief({ ...SUGGESTED, titleLines }, ARTICLE).titleLines;
    expect(lines(['Stop standing', 'admin access'])).toEqual(['Put a meter on admin access']);
    expect(lines('not a list')).toEqual(['Put a meter on admin access']);
    expect(lines(['Put a', 'meter', 'on admin', 'access'])).toEqual(['Put a meter on admin access']);
  });

  it('drops text that is too long or not text at all', () => {
    const brief = checkedBrief({ tag: 'x'.repeat(40), object: 7, detail: 'kept only with an object', stamp: null }, ARTICLE);
    expect(brief).toMatchObject({ tag: 'AZURE', object: '', detail: '', stamp: '' });
    expect(checkedBrief(null, ARTICLE)).toMatchObject({ tag: 'AZURE', meter: null });
  });

  it('makes a cover from the title alone when there is no model, or it fails', async () => {
    const fallback = fallbackBrief(ARTICLE);
    expect(await planCover({}, ARTICLE)).toEqual(fallback);
    const log = { warn: vi.fn() };
    const ai = { generateJsonResponse: vi.fn(async () => { throw new Error('off'); }) };
    expect(await planCover({ ai, log }, ARTICLE)).toEqual(fallback);
    expect(log.warn).toHaveBeenCalledTimes(1);
    // Not a word of the article in the log line.
    expect(log.warn.mock.calls[0][0]).not.toContain('admin');
  });

  it('sends the article as material and takes the checked answer', async () => {
    const ai = { generateJsonResponse: vi.fn(async () => SUGGESTED), budgetMs: 1000 };
    expect(await planCover({ ai }, ARTICLE, ['Use brass.'])).toMatchObject({ object: 'a parking meter' });
    const [call] = ai.generateJsonResponse.mock.calls[0];
    expect(call).toMatchObject({ feature: 'coverBrief', budgetMs: 1000 });
    expect(call.prompt).toContain('HTTP 403');
    expect(call.prompt).toContain('Use brass.');
  });

  it("uses the object the inspector noted, but not one from the toy-brick covers", () => {
    const from = (visualTheme) => fallbackBrief(coverArticle({ title: 'A title', visualTheme })).object;
    expect(from('A fuse box with one switch down')).toBe('A fuse box with one switch down');
    expect(from('A Lego architect stacking blocks')).toBe('');
    expect(coverArticle({}).title).toBe('Untitled');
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
    const type = { font: 'house/500', size: 24 };
    expect(textWidth('Qué', type)).toBeGreaterThan(textWidth('Qu', type));
    expect(textWidth('Vi\u1ec7t', type)).toBeCloseTo(textWidth('Vi\u00eat', type), 0);
    expect(textWidth('a\u{1F680}', type)).toBeCloseTo(textWidth('a', type));
  });

  it('never puts the words themselves in the SVG', () => {
    const svg = overlaySvg({ ...PLAIN, titleLines: ['<script>alert(1)</script>'] }, placeArt(PLAIN, { width: 1, height: 1 }));
    expect(svg).not.toContain('script');
    expect(svg).not.toContain('<text');
  });
});

describe('the layout', () => {
  it('keeps short lines at full size, and cuts one line into three even ones', () => {
    const lines = ['Put a meter', 'on admin', 'access'];
    expect(fitTitle(lines, FONT)).toEqual({ lines, size: 78 });
    expect(fitTitle([lines.join(' ')], FONT)).toEqual({ lines, size: 78 });
    expect(fitTitle(['Kubernetes'], FONT)).toEqual({ lines: ['Kubernetes'], size: 78 });
  });

  it('makes a long title smaller on four lines, and always fits the column', () => {
    const long = fitTitle(['Migrating a hub and spoke network to Azure Virtual WAN without losing your on-premises routes'], FONT);
    expect(long.lines).toHaveLength(4);
    for (const title of [
      long.lines.join(' '),
      'Internationalizationalizationalization',
      Array.from({ length: 40 }, () => 'architecture').join(' '),
    ]) {
      const { lines, size } = fitTitle([title], FONT);
      for (const line of lines) {
        expect(textWidth(line, { font: FONT, size, spacing: (-2 * size) / 78 }), title).toBeLessThanOrEqual(492);
      }
    }
  });

  it('gives the object less height when a meter sits under it', () => {
    const tall = { width: 100, height: 200 };
    const meter = { value: 75, valueLabel: '45 min', limitLabel: '60 min' };
    expect(placeArt({ ...PLAIN, meter }, tall).height).toBeLessThan(placeArt(PLAIN, tall).height);
  });

  it('draws the stamp and the meter only when there are any', () => {
    const at = placeArt(PLAIN, { width: 300, height: 100 });
    expect(overlaySvg(PLAIN, at)).not.toContain(COLORS.red);
    expect(overlaySvg({ ...PLAIN, tag: '' }, at)).not.toContain(COLORS.green);
    const full = overlaySvg({ ...PLAIN, stamp: 'HTTP 403', meter: { value: 6, valueLabel: '6% used', limitLabel: '100% full' } }, at);
    expect(full).toContain(COLORS.redText);
    expect(full).toContain(COLORS.amber);
  });
});

/** A green bar on a flat navy that is not quite the cover's own. */
const objectOnNavy = () =>
  sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#0b2f52' } })
    .composite([
      { input: { create: { width: 300, height: 600, channels: 3, background: '#00bf8f' } }, left: 362, top: 212 },
    ])
    .jpeg()
    .toBuffer();

const pixelsOf = async (buffer) => {
  const { data, info } = await sharp(buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return (x, y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
};

describe('the picture', () => {
  it('cuts the object out of a flat background, and keeps a scene whole', () => {
    const size = 100;
    const rgb = Buffer.alloc(size * size * 3, 40);
    for (let y = 30; y < 60; y += 1) rgb.fill(220, (y * size + 20) * 3, (y * size + 70) * 3);
    const { rgba, bounds } = cutOut(rgb, size);
    expect(bounds).toEqual({ left: 20, top: 30, width: 50, height: 30 });
    expect(rgba[(10 * size + 50) * 4 + 3]).toBe(0);
    expect(rgba[(45 * size + 45) * 4 + 3]).toBe(255);

    // Corners that disagree: nothing is made see-through but the faded edges.
    const scene = Buffer.from(rgb);
    for (let y = 0; y < 50; y += 1) scene.fill(230, y * size * 3, (y + 1) * size * 3);
    expect(cutOut(scene, size).rgba[(80 * size + 50) * 4 + 3]).toBe(255);
    // Nothing on the background at all: the whole picture, not an empty box.
    expect(cutOut(Buffer.alloc(size * size * 3, 40), size).bounds).toEqual({ left: 0, top: 0, width: size, height: size });
  });

  it('is a 1200 by 630 PNG with the object, the words and the site name on the house background', async () => {
    const brief = checkedBrief(SUGGESTED, ARTICLE);
    const { buffer, contentType } = await composeCover({ art: await objectOnNavy(), brief });
    expect(contentType).toBe('image/png');
    expect(await sharp(buffer).metadata()).toMatchObject({ format: 'png', width: 1200, height: 630 });

    const at = await pixelsOf(buffer);
    const near = (actual, expected) => actual.every((value, index) => Math.abs(value - expected[index]) <= 12);
    // The bar along the top, the tag, the object, and navy where the picture's own background was.
    expect(near(at(600, 3), [0, 168, 255]), at(600, 3).join()).toBe(true);
    expect(near(at(84, 94), [0, 201, 138]), at(84, 94).join()).toBe(true);
    expect(near(at(832, 200), [0, 191, 143]), at(832, 200).join()).toBe(true);
    expect(near(at(620, 100), [7, 41, 71]), at(620, 100).join()).toBe(true);
    // The logo's name and the title are there: some white pixels in each place.
    const white = (left, top, width, height) => {
      let count = 0;
      for (let y = top; y < top + height; y += 1) {
        for (let x = left; x < left + width; x += 1) if (Math.min(...at(x, y)) > 200) count += 1;
      }
      return count;
    };
    expect(white(120, 530, 250, 40)).toBeGreaterThan(300);
    expect(white(72, 140, 500, 80)).toBeGreaterThan(500);
  });
});

describe("the provider's font and logo", () => {
  const PROVIDERS = ['azure', 'aws', 'gcp', 'github', 'docker', 'finops', 'terraform', 'ansible', 'vmware'];

  it('gives every provider theme of the site an icon, and its own font where the licence allows', () => {
    for (const provider of PROVIDERS) expect(lookFor(provider).icon, provider).not.toBe('');
    expect(PROVIDERS.filter((provider) => !lookFor(provider).fonts.title.startsWith('house/'))).toEqual([
      'azure',
      'gcp',
      'github',
    ]);
    expect(lookFor(providerSlugFor({ 'Cloud Provider': 'Microsoft Azure' })).fonts.title).toBe('azure/bold');
    for (const none of ['', undefined, 'constructor']) {
      expect(lookFor(none)).toMatchObject({ icon: '', fonts: { title: 'house/800' } });
    }
  });

  it('can draw every font it names', () => {
    for (const provider of [...PROVIDERS, '']) {
      for (const font of Object.values(lookFor(provider).fonts)) {
        expect(textWidth('Hybrid', { font, size: 100 }), font).toBeGreaterThan(200);
      }
    }
  });

  it('puts the logo as far from the top as from the right edge, and nothing there without a provider', async () => {
    const art = await objectOnNavy();
    const pixels = async (provider) => pixelsOf((await composeCover({ art, brief: { ...PLAIN, provider } })).buffer);
    const without = await pixels('');
    for (const provider of PROVIDERS) {
      const at = await pixels(provider);
      const [xs, ys] = [[], []];
      for (let y = 8; y < 200; y += 1) {
        for (let x = 1000; x < 1200; x += 1) {
          if (!at(x, y).some((value, index) => Math.abs(value - without(x, y)[index]) > 24)) continue;
          xs.push(x);
          ys.push(y);
        }
      }
      // Two pixels of give, for the soft edge of a letter or a curve.
      expect(Math.abs(Math.min(...ys) - ICON_BOX.top), `${provider}, from the top`).toBeLessThanOrEqual(2);
      expect(Math.abs(Math.max(...xs) + 1 - ICON_BOX.right), `${provider}, from the right`).toBeLessThanOrEqual(2);
      expect(Math.min(...xs), `${provider}, its left side`).toBeGreaterThanOrEqual(
        ICON_BOX.right - (lookFor(provider).iconWidth ?? ICON_BOX.width) - 1
      );
      expect(Math.max(...ys), `${provider}, its foot`).toBeLessThanOrEqual(ICON_BOX.top + ICON_BOX.height);
    }
    expect(1200 - ICON_BOX.right).toBe(ICON_BOX.top);
  });

  it("uses the website's own logo files, unchanged", () => {
    const here = new URL('./assets/', import.meta.url);
    const site = new URL('../../../../frontend/public/icons/', import.meta.url);
    const pairs = readdirSync(new URL('icons/', here))
      // The website has Azure's logo as a picture only (style.js).
      .filter((file) => file !== 'azure.svg')
      .map((file) => [`icons/${file}`, `providers/${file}`]);
    // The site's logo reaches the website with its redesign (#2421); from then on the two are held equal.
    const logo = ['logo-wide-on-dark.svg', 'hcw/logo-wide-on-dark.svg'];
    if (existsSync(new URL(logo[1], site))) pairs.push(logo);
    for (const [ours, theirs] of pairs) {
      // Line endings aside: Git may write them differently on Windows.
      const read = (url) => readFileSync(url, 'latin1').replaceAll('\r\n', '\n');
      expect(read(new URL(ours, here)) === read(new URL(theirs, site)), ours).toBe(true);
    }
  });
});

describe('the built-in set', () => {
  it('can be saved from Image Prompts as it is: every field is inside the limits there', () => {
    const stamps = { nowIso: '2026-12-27T00:00:00.000Z', updatedBy: 'owner' };
    expect(() => buildSetSaveFields(BUILTIN_COVER_SET, BUILTIN_COVER_SET, stamps)).not.toThrow();
  });
});
