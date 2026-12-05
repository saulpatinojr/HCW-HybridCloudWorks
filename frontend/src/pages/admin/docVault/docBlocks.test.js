/**
 * parseBlocks and parseInline (docBlocks.js): what the Word and PDF downloads
 * read from a document's Markdown.
 */
import { describe, expect, it } from 'vitest';
import { isExportableLink, parseBlocks, parseInline, runsText } from './docBlocks';

describe('parseInline', () => {
  it('reads bold, italic, code and a link', () => {
    expect(
      parseInline('I am **very** keen, *really*, `npm ci` and [the role](https://e.com/r).')
    ).toEqual([
      { text: 'I am ' },
      { text: 'very', bold: true },
      { text: ' keen, ' },
      { text: 'really', italic: true },
      { text: ', ' },
      { text: 'npm ci', code: true },
      { text: ' and ' },
      { text: 'the role', link: 'https://e.com/r' },
      { text: '.' },
    ]);
  });

  it('reads emphasis inside a link and __ and _ as the same marks', () => {
    expect(parseInline('[**Apply** here](mailto:a@example.com) __b__ _i_')).toEqual([
      { text: 'Apply', bold: true, link: 'mailto:a@example.com' },
      { text: ' here', link: 'mailto:a@example.com' },
      { text: ' ' },
      { text: 'b', bold: true },
      { text: ' ' },
      { text: 'i', italic: true },
    ]);
  });

  it('keeps a marker that opens nothing, a word with underscores and an escaped mark', () => {
    expect(runsText(parseInline('5 * 3, snake_case_name, **not closed, \\*kept\\*'))).toBe(
      '5 * 3, snake_case_name, **not closed, *kept*'
    );
    expect(parseInline('snake_case_name')).toEqual([{ text: 'snake_case_name' }]);
  });

  it('keeps the text of a link to an address that is not http, https or mailto, but not the link', () => {
    expect(parseInline('[click](javascript:void)')).toEqual([{ text: 'click' }]);
    expect(isExportableLink('javascript:alert(1)')).toBe(false);
    expect(isExportableLink('data:text/html,x')).toBe(false);
    expect(isExportableLink('https://example.com/a')).toBe(true);
  });

  it('reads an address in angle brackets, and an image as its description', () => {
    expect(parseInline('<https://e.com> ![a chart](https://e.com/c.png)')).toEqual([
      { text: 'https://e.com', link: 'https://e.com' },
      { text: ' a chart' },
    ]);
  });
});

describe('parseBlocks', () => {
  it('closes a code fence only on at least as many marks as opened it', () => {
    const blocks = parseBlocks(['````', '```', 'inside', '````', 'after'].join('\n'));
    expect(blocks[0]).toEqual({ type: 'code', lines: ['```', 'inside'] });
    expect(blocks[1].type).toBe('paragraph');
    expect(parseBlocks(['~~~', 'a', '~~~~', 'b'].join('\n'))[0].lines).toEqual(['a']);
  });

  it('reads a list item with 20,000 lines under it in linear time', () => {
    const body = ['- item', ...Array.from({ length: 20000 }, (_, i) => `  more ${i}`)].join('\n');
    const started = performance.now();
    const [list] = parseBlocks(body);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(list.items).toHaveLength(1);
    expect(runsText(list.items[0].runs)).toContain('more 19999');
  });

  it('reads headings, paragraphs with their line breaks, lists, quotes, code and a rule', () => {
    const blocks = parseBlocks(
      [
        '# Dear team',
        '',
        'First line',
        'second line',
        '',
        '- one',
        '  - nested',
        '1. first',
        '2) second',
        '',
        '> quoted',
        '> more',
        '',
        '---',
        '',
        '```',
        '# not a heading',
        '```',
      ].join('\r\n')
    );
    expect(blocks).toEqual([
      { type: 'heading', level: 1, runs: [{ text: 'Dear team' }] },
      { type: 'paragraph', lines: [[{ text: 'First line' }], [{ text: 'second line' }]] },
      {
        type: 'list',
        items: [
          { ordered: false, level: 0, runs: [{ text: 'one' }] },
          { ordered: false, level: 1, runs: [{ text: 'nested' }] },
          { ordered: true, level: 0, runs: [{ text: 'first' }] },
          { ordered: true, level: 0, runs: [{ text: 'second' }] },
        ],
      },
      { type: 'quote', lines: [[{ text: 'quoted' }], [{ text: 'more' }]] },
      { type: 'rule' },
      { type: 'code', lines: ['# not a heading'] },
    ]);
  });

  it('carries a line under a list item on that item, and caps the list depth at three levels', () => {
    const [list] = parseBlocks('- one\ncarried on\n          - deep');
    expect(list.items).toEqual([
      { ordered: false, level: 0, runs: [{ text: 'one' }, { text: ' ' }, { text: 'carried on' }] },
      { ordered: false, level: 2, runs: [{ text: 'deep' }] },
    ]);
  });

  it('reads an empty text as no blocks, and a heading with closing marks without them', () => {
    expect(parseBlocks('')).toEqual([]);
    expect(parseBlocks(undefined)).toEqual([]);
    expect(parseBlocks('## Title ##')).toEqual([
      { type: 'heading', level: 2, runs: [{ text: 'Title' }] },
    ]);
  });

  it('reads a long run of marks in bounded time', () => {
    const odd = `${'*'.repeat(50000)}${'['.repeat(50000)}${'`'.repeat(50000)}\n${'_a'.repeat(50000)}`;
    const started = performance.now();
    const blocks = parseBlocks(odd);
    expect(blocks).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(5000);
  });
});
