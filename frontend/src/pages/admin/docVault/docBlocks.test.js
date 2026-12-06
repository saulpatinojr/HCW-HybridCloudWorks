/**
 * parseBlocks and parseInline (docBlocks.js): what the Word and PDF downloads
 * read from a document's Markdown.
 */
import { describe, expect, it } from 'vitest';
import {
  closesFence,
  headingText,
  isExportableLink,
  listNumbers,
  parseBlocks,
  parseInline,
  runsText,
} from './docBlocks';

describe('parseInline', () => {
  it('closes a code span only on as many backticks as opened it', () => {
    expect(parseInline('``a ` b``')).toEqual([{ text: 'a ` b', code: true }]);
    expect(parseInline('`` `tick` ``')).toEqual([{ text: '`tick`', code: true }]);
    expect(parseInline('a `` b')).toEqual([{ text: 'a `` b' }]);
    expect(parseInline('``x`')).toEqual([{ text: '``x`' }]);
  });

  it('keeps the parentheses inside a link address', () => {
    expect(parseInline('[site](https://example.com/a_(b))!')).toEqual([
      { text: 'site', link: 'https://example.com/a_(b)' },
      { text: '!' },
    ]);
    expect(parseInline('[s](https://example.com/a\\)b)')).toEqual([
      { text: 's', link: 'https://example.com/a\\)b' },
    ]);
  });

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
          { ordered: true, level: 0, runs: [{ text: 'second' }], start: 2 },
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

  it("keeps a numbered item's own number as its start, and counts from it", () => {
    const [list] = parseBlocks('5. first\n6. second');
    expect(list.items[0].start).toBe(5);
    expect(listNumbers(list)).toEqual([5, 6]);
    expect(parseBlocks('1. one\n2. two')[0].items[0].start).toBeUndefined();
    expect(listNumbers(parseBlocks('- a\n3. b')[0])).toEqual([null, 3]);
  });

  it('keeps the start of a nested numbered list', () => {
    const [list] = parseBlocks('- parent\n  5. child\n  6. child');
    expect(listNumbers(list)).toEqual([null, 5, 6]);
  });

  it('counts a nested list again after a bullet, without restarting the list around it', () => {
    const [list] = parseBlocks('1. parent\n  1. child\n  - bullet\n  1. child again\n2. next');
    expect(listNumbers(list)).toEqual([1, 1, null, 1, 2]);
  });

  it('counts only numbered items, and a bullet starts its level again', () => {
    const [list] = parseBlocks(
      '- a\n- b\n1. first\n2. second\n- c\n1. again\n  1. inner\n  - x\n  1. inner again'
    );
    expect(listNumbers(list)).toEqual([null, null, 1, 2, null, 1, 1, null, 1]);
  });

  it('closes a fence only on the same mark, as long or longer, with nothing after it', () => {
    const [code] = parseBlocks('```\n```js\n~~~\n``\n``` x\n````\nafter');
    expect(code).toEqual({ type: 'code', lines: ['```js', '~~~', '``', '``` x'] });
    expect(closesFence('```  ', '```')).toBe(true);
    expect(closesFence('   ~~~~', '~~~')).toBe(true);
    expect(closesFence('    ```', '```')).toBe(false);
    expect(closesFence('```', '````')).toBe(false);
    expect(closesFence('~~~', '```')).toBe(false);
  });

  it('reads a heading with a long run of spaces inside it in bounded time', () => {
    const line = `# a${' '.repeat(50000)}b`;
    const started = performance.now();
    const blocks = parseBlocks(line);
    expect(performance.now() - started).toBeLessThan(200);
    expect(blocks).toHaveLength(1);
    expect(runsText(blocks[0].runs)).toBe(`a${' '.repeat(50000)}b`);
  });

  it('cuts only the closing marks and the spaces around them from a heading', () => {
    expect(parseBlocks('# Title #   ')[0].runs).toEqual([{ text: 'Title' }]);
    expect(parseBlocks('### C# notes')[0].runs).toEqual([{ text: 'C# notes' }]);
    expect(parseBlocks('# C#')[0].runs).toEqual([{ text: 'C#' }]);
    expect(parseBlocks('# C# ##')[0].runs).toEqual([{ text: 'C#' }]);
    expect(parseBlocks('# ###')).toEqual([{ type: 'heading', level: 1, runs: [] }]);
    expect(parseBlocks('#\t Tabbed')[0].runs).toEqual([{ text: 'Tabbed' }]);
    expect(parseBlocks('##')).toEqual([{ type: 'heading', level: 2, runs: [] }]);
    expect(headingText(`a${' '.repeat(10)}#####`)).toBe('a');
    expect(headingText(undefined)).toBe('');
  });

  it('reads a long run of marks in bounded time', () => {
    const odd = `${'*'.repeat(50000)}${'['.repeat(50000)}${'`'.repeat(50000)}\n${'_a'.repeat(50000)}`;
    const started = performance.now();
    const blocks = parseBlocks(odd);
    expect(blocks).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(5000);
  });
});
