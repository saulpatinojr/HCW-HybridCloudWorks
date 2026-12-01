/**
 * textAfterPick, the one rule for a box of a form that a pick may have
 * nothing for (#1984). What must hold: a pick that has something writes it;
 * one that has nothing leaves the owner's own typing alone, and takes away
 * what an earlier pick wrote; and the answer is always text.
 */
import { describe, expect, it } from 'vitest';
import { textAfterPick } from './pickedText';

describe('textAfterPick', () => {
  it('writes what the pick has, over whatever the box held', () => {
    expect(textAfterPick('', '', 'Picked words')).toBe('Picked words');
    expect(textAfterPick('My own words', '', 'Picked words')).toBe('Picked words');
    expect(textAfterPick('An earlier pick', 'An earlier pick', 'Picked words')).toBe(
      'Picked words'
    );
  });

  it('leaves the owner’s own typing when the pick has nothing for the box', () => {
    expect(textAfterPick('My own words', '', '')).toBe('My own words');
    // Typed after an earlier pick, so no longer that pick's words.
    expect(textAfterPick('An earlier pick, reworded', 'An earlier pick', '')).toBe(
      'An earlier pick, reworded'
    );
  });

  it('empties a box that still holds exactly what an earlier pick wrote', () => {
    expect(textAfterPick('An earlier pick', 'An earlier pick', '')).toBe('');
  });

  it('leaves an empty box empty', () => {
    expect(textAfterPick('', '', '')).toBe('');
  });

  it('always answers text, whatever it is handed', () => {
    for (const nothing of [undefined, null, '']) {
      expect(textAfterPick('', '', nothing)).toBe('');
      expect(textAfterPick('My own words', undefined, nothing)).toBe('My own words');
      expect(textAfterPick(undefined, undefined, nothing)).toBe('');
    }
  });
});
