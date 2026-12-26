import { describe, expect, it } from 'vitest';
import { CODE_NOTE, TABLE_NOTE, articleBodyFor, isReadableKind, spokenText } from './spoken-text.js';

const FENCE = '```';
const read = (content, extra = {}) => spokenText({ Title: 'A test article', content, ...extra });
const paragraphs = (content) => read(content).text.split('\n\n').slice(1);

describe('spokenText', () => {
  it('reads the title first, once, and every heading and list item as a sentence', () => {
    expect(read('# A test article\n\n## Why it matters\n\nBecause.\n\n- one\n- [ ] two\n\n1. first\n   more\n2) second').text).toBe(
      ['A test article.', 'Why it matters.', 'Because.', 'one.', 'two.', '1. first more.', '2. second.'].join('\n\n')
    );
  });

  it('puts one short note where code or a table stood, and reads none of it', () => {
    const { text, leftOut } = read(
      `Run this:\n\n${FENCE}hcl title="x"\nresource "secret" {} # [x]\n<module type="fact">no</module>\n${FENCE}\n\n${FENCE}bash\nls\n${FENCE}\n\nThen:\n\n| A | B |\n|---|:-:|\n| 1 | 2 |\n\nDone.`
    );
    expect(text).toBe(['A test article.', 'Run this:', CODE_NOTE, 'Then:', TABLE_NOTE, 'Done.'].join('\n\n'));
    expect(leftOut).toEqual({ codeBlocks: 2, tables: 1 });
  });

  it('takes a fence that never closes, a tilde fence and a longer fence whole', () => {
    expect(paragraphs(`~~~\n${FENCE}\nx\n~~~\n\nAfter.`)).toEqual([CODE_NOTE, 'After.']);
    expect(paragraphs(`${FENCE}${'`'}\n${FENCE}\ny\n${FENCE}${'`'}\n\nAfter.`)).toEqual([CODE_NOTE, 'After.']);
    expect(paragraphs(`Before.\n\n${FENCE}\nnever closed`)).toEqual(['Before.', CODE_NOTE]);
  });

  it('reads the blocks that hold sentences and leaves out the ones that do not', () => {
    const module = (type, body) => `<module type="${type}" align="left">${typeof body === 'string' ? body : JSON.stringify(body)}</module>`;
    expect(
      paragraphs(
        [
          module('callout', { title: 'Watch out', body: 'It costs more.' }),
          module('pull_quote', { text: 'Start small', attribution: 'A reader' }),
          module('stat_board', { stats: [{ label: 'Nodes', value: '3' }, { label: 'Zones', value: '2' }] }),
          module('timeline', { steps: [{ title: 'Plan', body: 'Write it down' }, { title: 'Build' }] }),
          module('comparison', { columns: ['a', 'b'], rows: [['1', '2']] }),
          module('fact', 'Water is **wet**.'),
          module('picture', { imageUrl: 'https://example.com/x.png' }),
          module('design', 'graph TD; A-->B'),
          module('video', 'https://example.com/v'),
          module('callout', '{broken'),
        ].join('\n\n')
      )
    ).toEqual([
      'Watch out. It costs more.',
      'Start small. That is from A reader.',
      'Nodes: 3. Zones: 2.',
      'Plan. Write it down.',
      'Build.',
      TABLE_NOTE,
      'Water is wet.',
    ]);
  });

  it('keeps a link’s words and drops addresses, pictures, footnotes and marks', () => {
    expect(
      paragraphs(
        '[![badge](b.png)](https://example.com) See [the guide](https://example.com/a_b) or <https://example.com>. Use `az aks` in snake_case_name, **now**.[^1]\n\n![alt](x.png)\n\n---\n\n[^1]: a note\n[ref]: https://example.com'
      )
    ).toEqual(['See the guide or. Use az aks in snake_case_name, now.']);
  });

  it('reads the names and marks this site’s articles really use', () => {
    const said = (body) => paragraphs(body).join(' | ');
    expect(said('## Using C#\n\n## Closed ##\n\nText')).toBe('Using C#. | Closed. | Text.');
    expect(said('> [!NOTE]\n> Careful here')).toBe('Careful here.');
    expect(said('An escaped \\*star\\* and\\\na new line')).toBe('An escaped *star* and a new line.');
    expect(said('See [wiki](https://e.org/Foo_(bar)) for it')).toBe('See wiki for it.');
    expect(said('Go to www.example.com/a now')).toBe('Go to now.');
    expect(said('A `List<string>` and `az --name <rg>` and `<pre>` stay')).toBe('A List<string> and az --name <rg> and <pre> stay.');
  });

  it('takes code marked by four spaces, but not a list item’s own text or indented HTML', () => {
    expect(paragraphs('Run this:\n\n    az login\n\n    az group list\n\nDone')).toEqual(['Run this:', CODE_NOTE, 'Done.']);
    expect(paragraphs('- One\n\n    more about one\n\nDone')).toEqual(['One.', 'more about one.', 'Done.']);
    expect(paragraphs('<div>\n\n    <p>Words</p>\n\n</div>')).toEqual(['Words.']);
  });

  it('reads what the page shows: the edited draft before what the article started as', () => {
    const doc = { Title: 'T', type: 'blog', postContent: 'Old text.', content: 'Older text.', blogDraft: 'New text.' };
    expect(spokenText(doc).text).toContain('New text.');
    expect(spokenText(doc).text).not.toContain('Old');
    expect(spokenText({ ...doc, blogDraft: 'Newer text.' }).textHash).not.toBe(spokenText(doc).textHash);
    expect(spokenText({ Title: 'T', type: 'blog', postContent: 'Only text.' }).text).toContain('Only text.');
  });

  it.each(['# a' + ' '.repeat(50_000) + 'b', '[a]('.repeat(12_000), '[['.repeat(25_000), '`<'.repeat(25_000), `a${' '.repeat(50_000)}#x`])(
    'stays quick on text written to be slow (%#)',
    (body) => {
      const started = performance.now();
      read(body);
      expect(performance.now() - started).toBeLessThan(1500);
    }
  );

  it('never lets a square bracket through, which the voice would act on', () => {
    expect(read('He said [whispering] nothing [0] {x}.\n\n[laughs]').text).not.toMatch(/[[\]{}]/);
  });

  it('reads HTML bodies, with tags split by tags and entities undone', () => {
    expect(
      paragraphs('<h2>Head</h2><p>One &amp; <b>two</b> &#39;x&#39;</p><ul><li>L1</li><li>L2</li></ul><pre>code</pre><scr<b>ipt>bad</p><script>evil()</script>')
    ).toEqual(['Head.', "One & two 'x'.", 'L1.', 'L2.', CODE_NOTE, 'bad.']);
  });

  it('gives nothing for an article with no words, and a different hash only when the words change', () => {
    expect(read('![x](y.png)')).toMatchObject({ text: '', characters: 0 });
    expect(read('Same words.').textHash).toBe(read('Same   words.\n\n![new](p.png)').textHash);
    expect(read('Same words.').textHash).not.toBe(read('Other words.').textHash);
  });

  it('finishes quickly on text made to be slow', () => {
    const started = Date.now();
    for (const nasty of ['|'.repeat(50_000), '<'.repeat(50_000), '['.repeat(50_000), '*'.repeat(50_000), '`'.repeat(50_000), ' '.repeat(50_000)]) {
      read(`x ${nasty}`);
    }
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe('what is read', () => {
  it('a framework reads the overview its page shows', () => {
    expect(articleBodyFor({ type: 'framework', content: 'a', overviewHtml: '<p>b</p>' })).toBe('<p>b</p>');
    expect(articleBodyFor({ type: 'blog', content: 'a', overviewHtml: '<p>b</p>' })).toBe('a');
  });

  it('not an interview or an architecture page, whichever field says so', () => {
    expect(isReadableKind({ type: 'blog' })).toBe(true);
    expect(isReadableKind({ type: 'coder_corner' })).toBe(true);
    expect(isReadableKind({ type: 'Interview' })).toBe(false);
    expect(isReadableKind({ type: 'blog', publishTarget: 'architecture' })).toBe(false);
  });
});
