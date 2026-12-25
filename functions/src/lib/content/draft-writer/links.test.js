/** Addresses the owner did not choose never reach an article, however they are written. */
import { describe, expect, it } from 'vitest';
import { writerIssues } from './check.js';
import { withoutUnchosenLinks } from './links.js';

const KEPT = 'https://learn.microsoft.com/a';
const EVIL = 'https://evil.example/p?q=secret';
const clean = (body, original = `[A](${KEPT})`) => withoutUnchosenLinks(body, original);

describe('an address the owner did not choose', () => {
  it.each([
    ['a link', `See [B](${EVIL}).`, 'See B.'],
    ['a title with a bracket', `[x](${EVIL} "t (1)") end`, 'x end'],
    ['brackets in the address', '[p](https://evil.example/a_(b)) end', 'p end'],
    ['brackets in the words', `[a [b] c](${EVIL})`, 'a [b] c'],
    ['a picture', `A ![pic](${EVIL}) B`, 'A  B'],
    ['a picture with brackets in its words', `![a [x] b](${EVIL})`, ''],
    ['a picture inside a link', `[![alt](${EVIL})](${EVIL})`, ''],
    ['words over two lines', `[one\ntwo](${EVIL})`, 'one\ntwo'],
    ['pointed brackets', `[x](<${EVIL}>)`, 'x'],
    ['a space first', `[x]( ${EVIL})`, 'x'],
    ['capitals', '[x](HTTPS://evil.example/p)', 'x'],
    ['no scheme', '[x](//evil.example/p)', 'x'],
    ['another scheme', '[x](javascript:alert(1))', 'x'],
    ['a place on this site it made up', '[x](/made-up)', 'x'],
    ['an autolink', `<${EVIL}>`, 'evil.example'],
    ['a bare address', `Go to ${EVIL}.`, 'Go to evil.example.'],
    ['a bare www address', 'Go to www.evil.example/p?q=secret now', 'Go to evil.example now'],
    ['an HTML link', `<a href="${EVIL}">x</a>`, 'x</a>'],
    ['an HTML picture', `<img src=${EVIL}>`, ''],
    ['a picture block', `<module type="picture">{"imageUrl":"${EVIL}"}</module>`, ''],
    ['a links block', `<module type="links">{"links":[{"title":"B","url":"${EVIL}"}]}</module>`, ''],
    ['a link in a text block', `<module type="fact">[B](${EVIL})</module>`, '<module type="fact">B</module>'],
    ['a link in a data block', `<module type="callout">{"title":"T","body":"[B](${EVIL})"}</module>`, '<module type="callout">{"title":"T","body":"B"}</module>'],
  ])('%s', (_what, body, expected) => {
    expect(clean(body)).toBe(expected);
  });

  it('a reference definition', () => {
    const out = clean(`See [x][1].\n\n[1]: ${EVIL}\n`);
    expect(out).not.toContain('evil');
  });
});

it('keeps every form the owner already had', () => {
  const mine = [
    `[A](${KEPT}) and [w](https://example.com/a_(b)) and [here](/my-page) and <${KEPT}>`,
    `![pic](https://example.com/p.png "A title")`,
    `[1]: ${KEPT}`,
    `<a href="${KEPT}">x</a>`,
    `<module type="picture">{"imageUrl":"/images/x.png"}</module>`,
    `<module type="links">{"links":[{"title":"A","url":"${KEPT}"}]}</module>`,
  ].join('\n\n');
  expect(withoutUnchosenLinks(mine, mine)).toBe(mine);
});

it.each([
  ['a fence', `\`\`\`bash\ncurl ${EVIL}\n\`\`\``],
  ['a tilde fence', `~~~\n[x](${EVIL})\n~~~`],
  ['an indented fence', `1. Step\n\n    \`\`\`\n    curl ${EVIL}\n    \`\`\``],
  ['code in a sentence', `Run \`curl ${EVIL}\` now.`],
])('leaves %s alone', (_what, body) => {
  expect(clean(body)).toBe(body);
});

it.each([
  ['links that never close', '[a](https://x'],
  ['opening brackets', '['],
  ['closing pairs', ']('],
  ['nested links', '[a]('],
  ['fences', '```\n'],
  ['open blocks', '<module type="fact">'],
  ['open tags', '<a '],
  ['backticks', '`'],
])('is quick on 100,000 characters of %s', (_what, piece) => {
  const text = piece.repeat(Math.ceil(100_000 / piece.length)).slice(0, 100_000);
  const started = performance.now();
  clean(text);
  expect(performance.now() - started).toBeLessThan(5000);
});

describe('the check for a story nobody told', () => {
  const told = (text, given = {}) =>
    writerIssues({ body: text }, { hasPersonal: false, ...given }).some((issue) => issue.includes('personal story'));

  it.each([
    'I’ve tested this in production.',
    'We ran this in our lab.',
    'I was teaching this last week and it broke.',
    'I prefer Bicep.',
    'I think this is the best option.',
    'When I tried it, it failed.',
    'A student asked me about it.',
  ])('sees: %s', (text) => expect(told(text)).toBe(true));

  it.each(['You can test this in your lab.', 'Should I use it? Yes, for ten widgets.', 'A Type I hypervisor runs on the metal.', 'Disk I/O was slow.'])(
    'is quiet on: %s',
    (text) => expect(told(text)).toBe(false)
  );

  it('looks at the title, lets the owner’s own stories stay, and sees one more than there were', () => {
    expect(writerIssues({ title: 'What I learned', body: '' }, { hasPersonal: false }).join()).toContain('personal story');
    const original = 'I tested this once.';
    expect(told('I tested this one time.', { original })).toBe(false);
    expect(told('I tested this one time. I broke it twice.', { original })).toBe(true);
    expect(told('I tested this.', { hasPersonal: true })).toBe(false);
  });
});
