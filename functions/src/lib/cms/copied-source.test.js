/**
 * copied-source.js: the two signs that a text is a copy of somebody else's
 * web page. The texts here are made up; they follow the shape of the nine
 * live pieces found on 2026-12-17 without quoting any of them.
 */
import { describe, it, expect } from 'vitest';
import {
  PAGE_FURNITURE_MINIMUM,
  PAGE_FURNITURE_PHRASES,
  describeCopiedSourceSign,
  findCopiedSourceSigns,
  findCopiedSourceSignsIn,
  hasPageFurniture,
} from './copied-source.js';
import { buildContentQualityReport } from './content-quality.js';

const PAGE_FRAME = [
  '# Example Updates',
  'Get the latest updates on Example products.',
  'Filter',
  'Save filters',
  'Clear filters',
  'Apply filters',
  '*   Newest to oldest',
  '*   Oldest to newest',
  '0 Updates found',
  'Please update your selections',
].join('\n\n');

const SYNDICATED =
  '<p>A long post about an example service, as its vendor wrote it.</p>' +
  '<p>The post <a href="https://example.com/post">An example post</a> appeared first on ' +
  '<a href="https://example.com">Example Blog</a>.</p>';

const ARTICLE = [
  '## What I tested',
  'I deployed the example landing zone twice and compared the plans. The second run',
  'showed no changes, which is what a repeatable module should do.',
  '## What surprised me',
  'The portal lets you sort by name, and the list said "12 results". Neither is a',
  'reason to trust the plan; the plan output is.',
].join('\n\n');

const kinds = (text) => findCopiedSourceSigns(text).map((sign) => sign.kind);

describe('a page frame', () => {
  it('is found by several different controls, each on a line of its own', () => {
    const signs = findCopiedSourceSigns(PAGE_FRAME);
    expect(signs.map((s) => s.kind)).toEqual(['page-furniture']);
    expect(signs[0].detail).toContain('save filters');
  });

  it('is found through HTML, where each control is its own element', () => {
    const html =
      '<ul><li><a href="#">Save&nbsp;filters</a></li><li>Clear&#xA0;filters</li></ul>' +
      '<div><BUTTON class="x">Apply filters</BUTTON></div>';
    expect(kinds(html)).toEqual(['page-furniture']);
  });

  it.each([
    ['buttons side by side with nothing between them',
      '<button>Save filters</button><button>Clear filters</button><button>Apply filters</button>'],
    ['links side by side in one paragraph',
      '<p><a href="#a">Save filters</a> <a href="#b">Clear filters</a> <a href="#c">Apply filters</a></p>'],
  ])('is found in a row of controls: %s', (_label, html) => {
    expect(kinds(html)).toEqual(['page-furniture']);
  });

  it('needs three different controls: the same one three times is not a frame', () => {
    expect(PAGE_FURNITURE_MINIMUM).toBe(3);
    expect(kinds('Save filters\nSave filters\nSave filters\nClear filters')).toEqual([]);
  });

  it.each([
    ['a tutorial that names the buttons in its sentences',
      'Apply and save filters. Apply filters to query objects. Clear filters when done.'],
    ['prose that happens to hold the words',
      'No updates found their way in. Skip to main content of this post: manage cookies carefully.'],
    ['a sentence in HTML that names three buttons',
      '<p>Press <button>Save filters</button>, then <button>Clear filters</button> and <button>Apply filters</button>.</p>'],
    ['a sentence that compares with "<" and ">"',
      'Save filters < 3 > Clear filters < 4 > Apply filters'],
    ['an article that quotes three labels in one line',
      `${ARTICLE}\n\nPress "Save filters", then "Clear filters", then "Apply filters" to start again.`],
  ])('is not found in %s', (_label, text) => {
    expect(kinds(text)).toEqual([]);
  });

  it('still reads a closing tag and a comment as markup', () => {
    expect(kinds('<div>Save filters</div><!-- x --><div>Clear filters</div><DIV>Apply filters</DIV>')).toEqual([
      'page-furniture',
    ]);
  });

  it('keeps a stray "<" in prose as text and still reads the lines after it', () => {
    expect(kinds('When a < b the plan differs.\nSave filters\nClear filters\nApply filters')).toEqual([
      'page-furniture',
    ]);
  });
});

describe('a syndicated post', () => {
  it("is found by the feed's closing line at the end of the text", () => {
    expect(kinds(SYNDICATED)).toEqual(['syndicated-post']);
  });

  it('is not found when the words are in the middle of an article', () => {
    const middle = `The post I wrote about landing zones appeared first on my own feed.\n\n${ARTICLE}\n\n${'A closing paragraph of ordinary length. '.repeat(20)}`;
    expect(kinds(middle)).toEqual([]);
  });

  it('is not found when "the post" and "appeared first on" are far apart', () => {
    const far = `The post office opened in 1901. ${'Filler sentence. '.repeat(40)} The comet appeared first on a Tuesday.`;
    expect(kinds(far)).toEqual([]);
  });
});

describe('findCopiedSourceSigns', () => {
  it('finds nothing in an ordinary article, an empty text or a missing one', () => {
    expect(findCopiedSourceSigns(ARTICLE)).toEqual([]);
    expect(findCopiedSourceSigns('')).toEqual([]);
    expect(findCopiedSourceSigns(undefined)).toEqual([]);
  });

  it('keeps its phrases lower case, because the text is compared in lower case', () => {
    for (const phrase of PAGE_FURNITURE_PHRASES) expect(phrase).toBe(phrase.toLowerCase());
  });

  it.each([
    ['unclosed "<" characters', '<'.repeat(250_000)],
    ['"< " pairs', '< '.repeat(125_000)],
    ['"](" pairs', ']('.repeat(125_000)],
    ['repeats of "the post "', 'the post '.repeat(28_000)],
    ['one very long line', 'save filters '.repeat(20_000)],
  ])('stays fast on a text built to be slow: %s', (_label, text) => {
    const started = performance.now();
    findCopiedSourceSigns(text);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('findCopiedSourceSignsIn', () => {
  it('reads every text handed in and names each sign once', () => {
    const signs = findCopiedSourceSignsIn([ARTICLE, undefined, 42, PAGE_FRAME, PAGE_FRAME, SYNDICATED]);
    expect(signs.map((s) => s.kind)).toEqual(['page-furniture', 'syndicated-post']);
    expect(findCopiedSourceSignsIn([ARTICLE, null])).toEqual([]);
  });
});

describe('hasPageFurniture', () => {
  it('reads a report\'s list of signs, and a report without one', () => {
    expect(hasPageFurniture(['syndicated-post', 'page-furniture'])).toBe(true);
    expect(hasPageFurniture(['syndicated-post'])).toBe(false);
    expect(hasPageFurniture(undefined)).toBe(false);
  });
});

describe('describeCopiedSourceSign', () => {
  it('says what was found and what to do, one sentence per sign', () => {
    const [frame] = findCopiedSourceSigns(PAGE_FRAME);
    expect(describeCopiedSourceSign(frame)).toMatch(/copy of a web page's controls/);
    const [post] = findCopiedSourceSigns(SYNDICATED);
    expect(describeCopiedSourceSign(post)).toMatch(/another site's post copied whole/);
  });
});

describe('the quality report', () => {
  it('lists a copied text first and is not ready', () => {
    const report = buildContentQualityReport({ Content: PAGE_FRAME, Title: 'Example' }, null, 'blog');
    expect(report.ready).toBe(false);
    expect(report.copiedSourceSigns).toEqual(['page-furniture']);
    expect(report.issues[0]).toMatch(/copy of a web page's controls/);
  });

  it("finds a copy inside an interview's questions and answers", () => {
    const report = buildContentQualityReport(
      {
        type: 'interview',
        qa: [
          { q: 'What did you build?', a: 'A lab.' },
          { q: 'And then?', a: SYNDICATED },
        ],
      },
      null,
      'interview'
    );
    expect(report.copiedSourceSigns).toEqual(['syndicated-post']);
  });

  it('finds a copy in a field the word count does not read', () => {
    const report = buildContentQualityReport(
      { postContent: ARTICLE, Content: PAGE_FRAME, Title: 'Example' },
      null,
      'blog'
    );
    expect(report.copiedSourceSigns).toEqual(['page-furniture']);
  });

  it('reports no sign for an ordinary article', () => {
    const report = buildContentQualityReport({ Content: ARTICLE, Title: 'Example' }, null, 'blog');
    expect(report.copiedSourceSigns).toEqual([]);
  });
});
