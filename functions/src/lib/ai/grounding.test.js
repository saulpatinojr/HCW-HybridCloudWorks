/**
 * grounding.js — the pure half of source grounding. The source-list rules
 * are pinned through router.test.js (which imports them from router.js);
 * this covers the sentence for a chain without Claude, and the transcripts.
 */
import { describe, it, expect } from 'vitest';
import { GROUNDING_LIMITS, TRANSCRIPT_MAX_CHARS, groundingUnavailable, validateTranscripts } from './grounding.js';

describe('groundingUnavailable', () => {
  it('names the fix for each reason Claude is not in the chain, in that order', () => {
    expect(groundingUnavailable({ available: [], disabled: [], pinned: '' })).toMatch(
      /ANTHROPIC_API_KEY is not set/
    );
    expect(
      groundingUnavailable({ available: ['anthropic'], disabled: ['anthropic'], pinned: '' })
    ).toMatch(/disabled in the admin portal/);
    expect(
      groundingUnavailable({ available: ['anthropic', 'openai'], disabled: [], pinned: 'openai' })
    ).toMatch(/pins openai/);
    expect(groundingUnavailable({ available: ['anthropic'], disabled: [], pinned: '' })).toMatch(
      /not in the provider chain/
    );
  });
});

describe('validateTranscripts', () => {
  const one = { url: ' https://youtu.be/abc ', text: ' Hello. ' };

  it('trims each transcript and keeps its address', () => {
    expect(validateTranscripts([one])).toEqual([{ url: 'https://youtu.be/abc', text: 'Hello.' }]);
    expect(validateTranscripts(undefined)).toEqual([]);
  });

  it.each([
    [[{ text: 'x' }], /Transcript 1 has no url/],
    [[{ url: 'nope', text: 'x' }], /not a valid URL/],
    [[one, { url: 'https://youtu.be/b', text: '  ' }], /Transcript 2 has no text/],
    [[{ url: 'https://youtu.be/b', text: 'x'.repeat(TRANSCRIPT_MAX_CHARS + 1) }], /longer than 400000 characters/],
    [Array(GROUNDING_LIMITS.videos + 1).fill(one), /at most 10 transcripts/],
  ])('refuses a bad list in a sentence', (list, message) => {
    expect(() => validateTranscripts(list)).toThrow(message);
  });
});
