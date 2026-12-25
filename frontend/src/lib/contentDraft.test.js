import { describe, expect, it } from 'vitest';
import { ensureTldrSectionAtEnd, moveTldrSectionToEnd } from './contentDraft';

const SAMPLE = '```bash\naz login\n# note\naz logout\n```';
const BLOCK = '<module type="code" align="left">az login\n# note\naz logout</module>';

describe('moveTldrSectionToEnd', () => {
  it.each([SAMPLE, BLOCK])('keeps code with a # comment whole in the section: %j', (code) => {
    const tldr = `## TL;DR\n\n${code}\n\nDone.`;
    expect(moveTldrSectionToEnd(`Intro.\n\n${tldr}`)).toBe(`Intro.\n\n${tldr}`);
    expect(moveTldrSectionToEnd(`${tldr}\n\n## Next\n\nText.`)).toBe(`## Next\n\nText.\n\n${tldr}`);
  });

  it('does not take a TL;DR line inside a sample for the section', () => {
    const text = '## Template\n\n```md\n## TL;DR\n\nYour summary.\n```\n\n## End\n\nText.';
    expect(moveTldrSectionToEnd(text)).toBe(text);
  });

  it('moves the section up to the next heading of its level, smaller ones included', () => {
    expect(moveTldrSectionToEnd('## TL;DR\na\n### More\nb\n## Next\nc')).toBe(
      '## Next\nc\n\n## TL;DR\na\n### More\nb'
    );
  });
});

describe('ensureTldrSectionAtEnd', () => {
  it('adds the section when the only TL;DR line is in a sample', () => {
    const text = '```md\n## TL;DR\n```';
    expect(ensureTldrSectionAtEnd(text)).toMatch(/^```md\n## TL;DR\n```\n\n## TL;DR :\)\n/);
  });

  it('changes nothing the second time', () => {
    const once = ensureTldrSectionAtEnd(`## TL;DR\n\n${SAMPLE}\n\n## Next\n\nText.`);
    expect(ensureTldrSectionAtEnd(once)).toBe(once);
  });
});
