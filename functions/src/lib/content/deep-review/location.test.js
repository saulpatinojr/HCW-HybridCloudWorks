import { describe, it, expect } from 'vitest';
import { blocksOf, findQuote, locate, locateOffset } from './location.js';

const BODY = [
  'Opening line of the post.',
  '',
  '## Alerts',
  '',
  'First paragraph about alerts.',
  '',
  'Second paragraph says every request fires an alert.',
  '',
  '```json',
  '{ "a": 1 }',
  '```',
  '',
  '- a list item',
  '',
  '<module type="fact" align="left">A fact.</module>',
  '',
  '## TL;DR :)',
  '',
  'The end.',
].join('\n');

describe('location', () => {
  it('names the section and the block for a quote', () => {
    expect(locate(BODY, 'every request fires an alert')).toBe('Section “Alerts”, paragraph 2');
    expect(locate(BODY, 'Opening line')).toBe('Opening, paragraph 1');
    expect(locate(BODY, '"a": 1')).toBe('Section “Alerts”, code block 1');
    expect(locate(BODY, 'a list item')).toBe('Section “Alerts”, list 1');
    expect(locate(BODY, 'A fact.')).toBe('Section “Alerts”, module 1');
  });

  it('finds a quote across line breaks, case and curly quotes, and says null when it is not there', () => {
    expect(findQuote(BODY, 'SECOND   paragraph\nsays')).toBeGreaterThan(0);
    expect(locate('It’s here.', "It's here")).toBe('Opening, paragraph 1');
    expect(locate(BODY, 'a sentence the draft never had')).toBeNull();
    expect(findQuote(BODY, 'ab')).toBe(-1);
  });

  it('keeps a heading inside a code block from opening a section', () => {
    const body = '## Real\n\n```md\n## Not a heading\n```\n\nAfter.';
    expect(blocksOf(body).filter((b) => b.kind === 'heading').map((b) => b.heading)).toEqual(['Real']);
    expect(locate(body, 'After.')).toBe('Section “Real”, paragraph 1');
  });

  it('locates an offset', () => {
    expect(locateOffset(BODY, BODY.indexOf('The end.'))).toBe('Section “TL;DR :)”, paragraph 1');
  });
});
