/**
 * The Editor cuts an article into sections at its headings. A line that starts
 * with `#` inside a code sample is a comment, not a heading, and joining the
 * sections again gives back exactly the text that was cut.
 */
import { useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { joinSectionsToDraft, splitDraftIntoSections, useSections } from './useSections';

const titles = (text) => splitDraftIntoSections(text).map((section) => section.title);

const BASH = '```bash\n# note\naz login\n```';

// Each holds a `# note` line inside code, under the heading "Run" and before
// the heading "Next".
const CODE_CASES = {
  'a fence of backticks': BASH,
  'a fence of tildes': '~~~yaml\n# note\nkey: 1\n~~~',
  'a fence indented by one space': ' ```bash\n# note\n ```',
  'a fence indented by three spaces': '   ```bash\n# note\n   ```',
  'a fence opened on a bullet line': '- ```bash\n  # note\n# note\n  ```',
  'a fence opened on a numbered line': '1. ```bash\n   # note\n# note\n   ```',
  'a fence opened on a wide numbered line': '10. ```bash\n# note\n    ```',
  'a fence opened on a nested list line': '- 1. ```bash\n# note\n     ```',
  'a longer fence around a shorter one': '````md\n```bash\n# note\n```\n# note\n````',
  'a tilde line inside a backtick fence': '```bash\n~~~\n# note\n```',
  'a closing fence longer than the opening one': '```bash\n# note\n`````',
  'a blank line inside the sample': '```bash\naz login\n\n# note\n```',
  'a code block on several lines': '<module type="code" align="left">az login\n# note\n</module>',
  'a code block with no align': '<module type="code">\n# note\n\n# note</module>',
  'a code block that shows a fence': '<module type="code">\n```\n# note\n</module>',
  'a block tag shown inside a fence': '```html\n<module type="code">\n# note\n```',
  'a framed section that ends in a fence':
    '<module type="text" align="left">Do this:\n\n```bash\n# note\n```</module>',
  'a framed section that is only a fence':
    '<module type="text" align="left">```bash\n# note\n```</module>',
  'a fence that is not closed yet': '```bash\n# note',
  'a fence not closed before another one': '```bash\n# note\n\nText.\n\n```yaml\n# note\n```',
};

// Code that holds no `#` line, but could hide the heading after it.
const PLAIN_CASES = {
  'inline code in three backticks': '```az login``` signs in.',
  'a code block on one line': '<module type="code" align="left">az login</module>',
  'a code block tag with no end': '<module type="code">az login',
  'a code sample indented under a step': '1. Step\n\n    ```bash\n    # note\n    ```',
};

const article = (code) => `## Run\n\n${code}\n\n## Next\n\nAfter.`;

describe('splitDraftIntoSections', () => {
  it('keeps a bash sample with a comment in one section', () => {
    expect(titles(`## Run\n\n${BASH}\n\nAfter.`)).toEqual(['Run']);
  });

  it.each(Object.entries({ ...CODE_CASES, ...PLAIN_CASES }))(
    'cuts only at the real headings around %s',
    (_name, code) => {
      expect(titles(article(code))).toEqual(['Run', 'Next']);
      expect(titles(article(code).replaceAll('\n', '\r\n'))).toEqual(['Run', 'Next']);
    }
  );

  it('gives one Body section when the only # line is in a sample', () => {
    expect(splitDraftIntoSections(BASH)).toMatchObject([
      { title: 'Body', level: 0, content: BASH },
    ]);
  });
});

describe('while a fence is being typed', () => {
  it.each(['## Run\n```\n## Next', '## Run\n```bash\n# note\n## Next'])(
    'the section below stays a section of its own: %j',
    (text) => {
      expect(titles(text)).toEqual(['Run', 'Next']);
    }
  );
});

describe('a fence that could pair with the wrong mark', () => {
  const PLAIN = '```\nplain\n```';

  it('leaves the sections below alone while one is typed above a plain sample', () => {
    const text = `## Run\n\n\`\`\`\n\n## Mid\n\ntext\n\n## Next\n\n${PLAIN}\n\n## End`;
    expect(titles(text)).toEqual(['Run', 'Mid', 'Next', 'End']);
  });

  it.each([1, 2])('reads a sample under a step closed at a smaller indent, times %i', (times) => {
    const step = '1. Step\n\n    ```bash\n# note\n   ```\n\n## Mid\n\n';
    const text = `## Run\n\n${step.repeat(times)}${PLAIN}\n\n## End`;
    expect(titles(text)).toEqual(['Run', ...Array(times).fill('Mid'), 'End']);
  });

  it('takes a block tag named in a sentence as text', () => {
    const fact = '<module type="fact">x</module>';
    const text = `## Run\n\nUse \`<module type="code">\` here.\n\n## Next\n\n${fact}\n\n## End`;
    expect(titles(text)).toEqual(['Run', 'Next', 'End']);
  });
});

describe('joinSectionsToDraft', () => {
  const texts = [
    ...Object.values({ ...CODE_CASES, ...PLAIN_CASES }).map(article),
    article(BASH).replaceAll('\n', '\r\n'),
    'a\n## B',
    'a\n\n\n\n## B\n### C\ntext  \n\n\n## D\n',
    '    code\n\n## B\n',
    '\n\n## B\n\n',
    '\n  Only text, no heading. \n\n',
    BASH,
    '',
  ];

  it.each(texts)('gives back exactly the text that was cut: %j', (text) => {
    expect(joinSectionsToDraft(splitDraftIntoSections(text))).toBe(text);
  });

  it('puts an empty line between sections that were not neighbours', () => {
    const [intro, b, c] = splitDraftIntoSections('intro\n## B\n## C');
    expect(joinSectionsToDraft([c, intro, b])).toBe('## C\n\nintro\n## B');
    expect(joinSectionsToDraft([intro, c])).toBe('intro\n\n## C');
  });

  it('shows the indent of the first line, and does not add it to new text', () => {
    const [intro, b] = splitDraftIntoSections('\n    code\n\n## B');
    expect(intro.content).toBe('    code');
    expect(joinSectionsToDraft([{ ...intro, content: 'Hello' }, b])).toBe('\nHello\n\n## B');
  });

  it('puts an empty line before a section that lost its heading', () => {
    const [b, c] = splitDraftIntoSections('## B\ntext\n## C\nmore');
    expect(joinSectionsToDraft([b, { ...c, content: 'more' }])).toBe('## B\ntext\n\nmore');
  });
});

describe('useSections', () => {
  const TEXT = `intro\n## A\none\n\n\n## B\n\n${BASH}\n## C\nthree\n`;
  const setup = (text = TEXT) =>
    renderHook(() => {
      const [draft, setDraft] = useState(text);
      return { draft, ...useSections(draft, setDraft) };
    });

  it('changes only the section that was edited', () => {
    const { result } = setup();
    act(() => result.current.updateSectionAtIndex(1, '## A\nchanged'));
    expect(result.current.draft).toBe(TEXT.replace('one', 'changed'));
  });

  it('moves a section with its whole sample', () => {
    const { result } = setup();
    act(() => result.current.reorderSections(2, 3));
    expect(result.current.draft).toBe(`intro\n## A\none\n\n## C\nthree\n\n## B\n\n${BASH}`);
  });

  it.each([
    ['deleted', 'restored', 'removeSelectedSection', 'restoreDeletedSection'],
    ['hidden', 'shown again', 'disableSectionAtIndex', 'enableDisabledSection'],
  ])('a section %s and %s stands on its own', (_out, _back, takeOut, putBack) => {
    const { result } = setup();
    act(() => result.current.handleSectionSelect(0));
    act(() => result.current[takeOut](0));
    expect(result.current.draft).toBe(TEXT.slice('intro\n'.length));
    act(() => result.current[putBack](0));
    expect(result.current.draft).toBe(`${TEXT.slice('intro\n'.length).trimEnd()}\n\nintro`);
  });

  it('empties the draft when its only section is emptied', () => {
    const { result } = setup('\n Only text. \n');
    act(() => result.current.updateSectionAtIndex(0, ''));
    expect(result.current.draft).toBe('');
  });
});
