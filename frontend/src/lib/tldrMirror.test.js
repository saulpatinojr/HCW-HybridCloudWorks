/**
 * The TL;DR section is moved to the end of an article twice: in the browser
 * when the Editor loads and saves, and on the server when it stores the save.
 * Both must read code samples the same way, or a save undoes what the Editor
 * showed.
 */
import { describe, expect, it } from 'vitest';
import { codeLineFlags as serverFlags } from '../../../functions/src/lib/cms/code-lines.js';
import { moveTldrSectionToEnd as serverMove } from '../../../functions/src/lib/cms/tldr-section.js';
import { codeLineFlags } from './codeLines';
import { moveTldrSectionToEnd } from './contentDraft';

const TICKS = '```';
const PIECES = {
  'no code': 'Text.',
  'a fence': `${TICKS}bash\n# note\n${TICKS}`,
  'a tilde fence': '~~~yaml\n# note\n\n# more\n~~~',
  'a longer fence': `${TICKS}${TICKS}md\n${TICKS}\n# note\n${TICKS}\n# note\n${TICKS}${TICKS}`,
  'a fence on a list line': `- ${TICKS}bash\n# note\n  ${TICKS}`,
  'a fence under a step': `1. Step\n\n    ${TICKS}bash\n# note\n   ${TICKS}`,
  'a fence left open': `${TICKS}bash\n# note`,
  'inline code': `${TICKS}az login${TICKS} signs in.`,
  'a code block': '<module type="code" align="left">az login\n# note</module>',
  'a framed fence': `<module type="text" align="left">${TICKS}bash\n# note\n${TICKS}</module>`,
  'a block tag in a sentence': 'Use `<module type="code">` here.',
};

const ARTICLES = Object.entries(PIECES).flatMap(([first, a]) =>
  Object.entries(PIECES).flatMap(([second, b]) => {
    const text = `## TL;DR\n\n${a}\n\n## Next\n\n${b}\n\n## End\n\nText.`;
    return [
      [`${first}, then ${second}`, text],
      [`${first}, then ${second}, Windows line endings`, text.replaceAll('\n', '\r\n')],
    ];
  })
);

describe('the browser and the server read an article the same way', () => {
  it.each(ARTICLES)('%s', (_name, text) => {
    const lines = text.split('\n');
    expect(serverFlags(lines)).toEqual(codeLineFlags(lines));
    expect(serverMove(text)).toBe(moveTldrSectionToEnd(text));
  });
});
