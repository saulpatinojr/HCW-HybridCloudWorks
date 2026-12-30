import { describe, expect, it } from 'vitest';
import { saysNotForTheBrain } from './not-for-the-brain.js';

describe('the words that keep a capture out of the brain', () => {
  it.each([
    'Dinner plans for Friday. Not for the brain.',
    'This is not for the second brain',
    'not for my brain',
    'not for my second brain, please',
    'Not for our 2nd brain',
    'not for this brain',
    'not for brain',
    'not for the **brain**',
    'not for the "brain"',
    '*Not* for the `second brain`',
    'not for the <b>brain</b>',
    'not&nbsp;for&nbsp;the&nbsp;brain',
    'NOT_FOR_THE_BRAIN example',
    '#NotForTheBrain example',
    'not\u00a0for\u00a0the\u00a0brain',
    'not\u2011for\u2011the\u2011brain',
    'not \u2013 for the brain',
    'not\u200b for the br\u00adain',
    'not for\nthe brain',
    "This isn't for the brain",
    'This isn\u2019t really for my second brain',
    'This is not meant for the brain',
    'do not put this in the brain',
    "Don't put it in my second brain",
    'don\u2019t save this idea about dinner to the brain',
    'Please never store this in the second brain',
    'This should not go into the brain',
    'This must not be saved to the brain',
    "This doesn't belong in the second brain",
    'Keep this out of the brain',
    'leave this one out of my second brain',
  ])('keeps out: %s', (text) => {
    expect(saysNotForTheBrain(text)).toBe(true);
  });

  it.each([
    'This one is for the second brain',
    'Put this in the brain: landing zones for a made-up company.',
    'Why a second brain works for consultants',
    'Not every team needs a second brain',
    'Not only for the brain: a talk about note taking',
    'Why not? For the brain: an example idea about backups',
    'Do not forget to add this to the brain',
    'The brainstorm is not for the board',
    'Hiking this route is not for the faint of heart',
    'Not for brainstorming, but a finished outline',
    'I noticed this is not in the brain yet',
    'Do not put secrets in a pipeline variable',
    'Keep the hub out of the spoke route table',
  ])('still stores: %s', (text) => {
    expect(saysNotForTheBrain(text)).toBe(false);
  });

  it('answers quickly on the longest text a capture may carry', () => {
    const started = performance.now();
    for (const piece of ['not ', 'dont put ', 'keep ', '<', 'not for the ', '. ', '.', '&', ' ']) {
      expect(saysNotForTheBrain(piece.repeat(Math.floor((16 * 1024) / piece.length)))).toBe(false);
    }
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
