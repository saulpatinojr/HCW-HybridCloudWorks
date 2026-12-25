import { describe, expect, it } from 'vitest';
import {
  addFurtherReading,
  filledAnswers,
  isIn,
  linksIn,
  pastedLinks,
  placeholderTitle,
  webLink,
} from './writerModel';

const A = { url: 'https://example.com/a', title: 'Page A' };
const B = { url: 'https://example.com/b', title: '' };
const BLOCK_A =
  '<module type="links" align="all">{"links":[{"title":"Page A","url":"https://example.com/a"}]}</module>';

it('knows a web link from anything else', () => {
  expect(webLink(' https://example.com/a ')).toBe('https://example.com/a');
  for (const bad of [
    '',
    'example.com',
    'javascript:alert(1)',
    'https://user:pass@example.com',
    `https://example.com/${'a'.repeat(2000)}`,
  ]) {
    expect(webLink(bad), bad).toBeNull();
  }
  expect(placeholderTitle('https://www.example.com/a')).toBe('Article from example.com');
});

it('sends only the answers with something in them', () => {
  expect(filledAnswers({ happened: ' It broke. ', opinion: '  ', other: 'x' })).toEqual({
    happened: 'It broke.',
  });
});

it('reads pasted links one a line, once each, and names the first that is not one', () => {
  expect(pastedLinks(`${A.url}\n${A.url}\n${B.url}`)).toEqual({
    links: [A.url, B.url],
    problem: '',
  });
  expect(pastedLinks('nonsense').problem).toContain('"nonsense"');
  const many = Array.from({ length: 11 }, (_, i) => `https://example.com/${i}`).join('\n');
  expect(pastedLinks(many).problem).toContain('at most 10');
});

it('sees a page already in the article, and not one whose address only starts the same', () => {
  const links = linksIn(`See [A](${A.url}/) and "https://example.com/bigger".`);
  expect(isIn(links, A.url)).toBe(true);
  expect(isIn(links, B.url)).toBe(false);
});

it.each([
  'https://example.com/Foo_(bar)',
  'https://example.com/caf\u00e9',
  "https://example.com/it's",
  'https://EXAMPLE.com/a?x=1#y',
  'https://archive.example.org/web/2026/https://example.com/a',
])('sees %s once it has been added', (url) => {
  const { body } = addFurtherReading('Text.', [{ url, title: 'x' }]);
  expect(isIn(linksIn(body), url)).toBe(true);
});

it('reads an address at the end of a sentence, and keeps capitals in a path apart', () => {
  expect(isIn(linksIn('See https://example.com/a.'), 'https://example.com/a')).toBe(true);
  expect(isIn(linksIn('[x](https://example.com/w_(a)) then'), 'https://example.com/w_(a)')).toBe(
    true
  );
  expect(isIn(linksIn('https://example.com/A'), 'https://example.com/a')).toBe(false);
  expect(isIn(linksIn('https://example.com/a.b'), 'https://example.com/a')).toBe(false);
});

describe('Further reading', () => {
  it('goes under a heading that is there with a plain list, not under a second one', () => {
    const body = 'Text.\n\n## Further reading\n\n- [Mine](https://example.com/mine)';
    expect(addFurtherReading(body, [A]).body).toBe(
      `Text.\n\n## Further reading\n\n${BLOCK_A}\n\n- [Mine](https://example.com/mine)`
    );
  });

  it('goes at the end, with a page with no title named by its site', () => {
    expect(addFurtherReading('Text.\n', [A])).toEqual({
      body: `Text.\n\n## Further reading\n\n${BLOCK_A}\n`,
    });
    expect(addFurtherReading('Text.', [B]).body).toContain('"title":"example.com"');
  });

  it('adds to the list that is there, and leaves what follows it alone', () => {
    const body = `Text.\n\n## Further reading\n\n${BLOCK_A}\n\n## After\n\nMore.`;
    const next = addFurtherReading(body, [B]).body;
    expect(next.match(/## Further reading/g)).toHaveLength(1);
    expect(next).toContain('"url":"https://example.com/a"},{"title":"example.com"');
    expect(next.endsWith('</module>\n\n## After\n\nMore.')).toBe(true);
  });

  it('cannot be cut short by a page title, and says when the article is full of blocks', () => {
    const sly = { url: A.url, title: 'x</module><script>' };
    expect(addFurtherReading('', [sly]).body.match(/<\/module>/g)).toHaveLength(1);
    const full = Array.from({ length: 14 }, () => '<module type="fact">F</module>').join('\n\n');
    expect(addFurtherReading(full, [A]).problem).toContain('at most 14 blocks');
  });
});
