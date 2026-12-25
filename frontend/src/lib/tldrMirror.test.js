/**
 * The TL;DR section is moved to the end of an article twice: in the browser
 * when the Editor loads and saves, and on the server when it stores the save.
 * Both must read code samples the same way, or a save undoes what the Editor
 * showed.
 */
import { describe, expect, it } from 'vitest';
import { moveTldrSectionToEnd as serverMove } from '../../../functions/src/lib/cms/tldr-section.js';
import { moveTldrSectionToEnd } from './contentDraft';

const TICKS = '```';
const PIECES = {
  'no code': 'Text.',
  'a fence': `${TICKS}bash\n# note\n${TICKS}`,
  'a tilde fence': '~~~yaml\n# note\n\n# more\n~~~',
  'a longer fence': `${TICKS}${TICKS}md\n${TICKS}\n# note\n${TICKS}\n# note\n${TICKS}${TICKS}`,
  'a fence on a list line': `- ${TICKS}bash\n# note\n  ${TICKS}`,
  'a fence under a step': `1. Step\n\n    ${TICKS}bash\n# note\n   ${TICKS}`,
  'inline code': `${TICKS}az login${TICKS} signs in.`,
  'a code block': '<module type="code" align="left">az login\n# note</module>',
  'a framed fence': `<module type="text" align="left">${TICKS}bash\n# note\n${TICKS}</module>`,
  'an opening tag shown in a sample': `${TICKS}html\n<module type="code">\n# note\n${TICKS}`,
  'a closing tag shown in a sample': `${TICKS}html\n# note\n</module>\n${TICKS}`,
  'a tag over two lines': '<module\n type="callout">Text.</module>',
  'marks in indented text': `Text:\n\n    ${TICKS}\n\nMore.`,
  'a block tag in a sentence': 'Use `<module type="code">` here.',
};

// Left open, a sample runs on to the end for the server and stops early in the
// Editor, so only the second test below holds for it.
const OPEN = { 'a fence left open': `${TICKS}bash\n# note` };

const articlesOf = (pieces) =>
  Object.entries(pieces).flatMap(([first, a]) =>
    Object.entries(pieces).flatMap(([second, b]) => {
      const text = `## TL;DR\n\n${a}\n\n## Next\n\n${b}\n\n## End\n\nText.`;
      return [
        [`${first}, then ${second}`, text],
        [`${first}, then ${second}, Windows line endings`, text.replaceAll('\n', '\r\n')],
      ];
    })
  );

describe('the browser and the server move the TL;DR section the same way', () => {
  it.each(articlesOf(PIECES))('%s', (_name, text) => {
    expect(serverMove(text)).toBe(moveTldrSectionToEnd(text));
  });

  it.each(articlesOf({ ...PIECES, ...OPEN }))(
    'the server leaves what the Editor sent: %s',
    (_name, text) => {
      const sent = moveTldrSectionToEnd(text);
      expect(serverMove(sent)).toBe(sent);
    }
  );
});
