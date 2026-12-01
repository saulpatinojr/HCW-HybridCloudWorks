/**
 * The one rule for a box of a form that a pick may fill (#1984). What must
 * hold: a pick never replaces what the owner typed; it fills an empty box;
 * it replaces what an earlier pick wrote, and empties that box when the new
 * record has nothing for it; the answer is always text; and the sentence a
 * form shows says which boxes were filled and which were left as typed.
 */
import { describe, expect, it } from 'vitest';
import { isOwnText, pickNoteWords, pickOutcome, textAfterPick, wroteAfterPick } from './pickedText';

describe('textAfterPick', () => {
  it('never replaces what the owner typed, whatever the picked record has', () => {
    expect(textAfterPick('My own words', '', 'Picked words')).toBe('My own words');
    expect(textAfterPick('My own words', '', '')).toBe('My own words');
    // Typed after an earlier pick, so no longer that pick's words.
    expect(textAfterPick('An earlier pick, reworded', 'An earlier pick', 'Picked words')).toBe(
      'An earlier pick, reworded'
    );
  });

  it('fills an empty box, and one that holds only spaces', () => {
    expect(textAfterPick('', '', 'Picked words')).toBe('Picked words');
    expect(textAfterPick('   ', '', 'Picked words')).toBe('Picked words');
  });

  it('replaces what an earlier pick wrote with what this one has', () => {
    expect(textAfterPick('An earlier pick', 'An earlier pick', 'Picked words')).toBe(
      'Picked words'
    );
  });

  it('empties a box that still holds an earlier pick’s words when this record has nothing for it', () => {
    expect(textAfterPick('An earlier pick', 'An earlier pick', '')).toBe('');
  });

  it('leaves an empty box empty when the record has nothing for it', () => {
    expect(textAfterPick('', '', '')).toBe('');
  });

  it('always answers text, whatever it is handed', () => {
    for (const nothing of [undefined, null, '']) {
      expect(textAfterPick('', '', nothing)).toBe('');
      expect(textAfterPick(undefined, undefined, nothing)).toBe('');
      expect(textAfterPick('An earlier pick', 'An earlier pick', nothing)).toBe('');
      expect(textAfterPick('My own words', undefined, nothing)).toBe('My own words');
    }
  });
});

describe('isOwnText and pickOutcome', () => {
  it('call text the owner’s own when something is there that no pick wrote', () => {
    expect(isOwnText('My own words', '')).toBe(true);
    expect(isOwnText('My own words', 'An earlier pick')).toBe(true);
    expect(isOwnText('An earlier pick', 'An earlier pick')).toBe(false);
    expect(isOwnText('', '')).toBe(false);
    expect(isOwnText(undefined, undefined)).toBe(false);
  });

  it('say what a pick did to a box in one word', () => {
    expect(pickOutcome('My own words', '', 'Picked words')).toBe('kept');
    expect(pickOutcome('', '', 'Picked words')).toBe('filled');
    expect(pickOutcome('An earlier pick', 'An earlier pick', 'Picked words')).toBe('filled');
    expect(pickOutcome('', '', '')).toBe('empty');
    expect(pickOutcome('An earlier pick', 'An earlier pick', '')).toBe('empty');
  });
});

describe('wroteAfterPick', () => {
  it('notes what the pick wrote, and nothing for a box whose typing was kept', () => {
    expect(wroteAfterPick('', '', 'Picked words')).toBe('Picked words');
    expect(wroteAfterPick('An earlier pick', 'An earlier pick', 'Picked words')).toBe(
      'Picked words'
    );
    expect(wroteAfterPick('My own words', '', 'Picked words')).toBe('');
    expect(wroteAfterPick('My own words', 'An earlier pick', 'Picked words')).toBe('');
    expect(wroteAfterPick('', '', undefined)).toBe('');
  });
});

describe('pickNoteWords', () => {
  it('names the boxes that were filled', () => {
    expect(
      pickNoteWords('the certification', [
        ['exam code', 'filled'],
        ['title', 'filled'],
      ])
    ).toBe('Filled from the certification: exam code, title.');
  });

  it('names the boxes that were left as the owner had them, after the ones that were filled', () => {
    expect(
      pickNoteWords('a live piece', [
        ['link', 'filled'],
        ['title', 'kept'],
        ['summary', 'kept'],
      ])
    ).toBe('Filled from a live piece: link. Left as you had it: title, summary.');
  });

  it('says nothing about a box the record had nothing for', () => {
    expect(
      pickNoteWords('a live piece', [
        ['link', 'filled'],
        ['summary', 'empty'],
      ])
    ).toBe('Filled from a live piece: link.');
  });

  it('says so when nothing at all was filled', () => {
    expect(
      pickNoteWords('the certification', [
        ['exam code', 'kept'],
        ['title', 'empty'],
      ])
    ).toBe('Nothing was filled from the certification. Left as you had it: exam code.');
  });
});
