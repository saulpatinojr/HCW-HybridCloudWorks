import { describe, expect, it } from 'vitest';
import { articleHeadings, headingId, withoutRepeatedTitle } from './articleHeadings';

describe('articleHeadings', () => {
  it('lists the main headings in order, without their markdown marks', () => {
    const body =
      '# One **bold**\n\ntext\n\n## Two `code` and [a link](https://x.test)\n\n### Small';
    expect(articleHeadings(body)).toEqual([
      { id: 'part-one-bold', text: 'One bold' },
      { id: 'part-two-code-and-a-link', text: 'Two code and a link' },
    ]);
  });

  it('leaves out comments in a code block and a heading said twice', () => {
    const body = '## Setup\n```bash\n# not a heading\n```\n## Setup\n## Next';
    expect(articleHeadings(body).map((heading) => heading.text)).toEqual(['Setup', 'Next']);
  });

  it('gives a heading with no letters no anchor', () => {
    expect(headingId('***')).toBeUndefined();
    expect(articleHeadings(undefined)).toEqual([]);
  });
});

describe('withoutRepeatedTitle', () => {
  it('drops a first heading that is the title, and only that', () => {
    expect(withoutRepeatedTitle('# Zero Trust\n\nText', 'Zero trust')).toBe('Text');
    expect(withoutRepeatedTitle('# Other\n\nText', 'Zero trust')).toBe('# Other\n\nText');
    expect(withoutRepeatedTitle('Text\n\n# Zero trust', 'Zero trust')).toBe('Text\n\n# Zero trust');
  });
});
