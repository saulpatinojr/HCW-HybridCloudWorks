/**
 * The one rule for a box of a form that a pick may fill (#1984). What must
 * hold: a pick never replaces what the owner typed; it fills an empty box;
 * it replaces what an earlier pick wrote, and empties that box when the new
 * record has nothing for it; the answer is always text; the sentence a form
 * shows says which boxes were filled and which were left as typed; and one
 * pick into several boxes (`pickIntoBoxes`) judges each box by that same
 * rule and touches no box it was not given.
 */
import { describe, expect, it } from 'vitest';
import {
  isOwnText,
  pickIntoBoxes,
  pickNoteWords,
  pickOutcome,
  textAfterPick,
  wroteAfterPick,
} from './pickedText';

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

describe('pickIntoBoxes, one pick into several boxes', () => {
  const BOXES = [
    ['code', 'exam code'],
    ['name', 'title'],
    ['link', 'link'],
  ];
  const NOTHING = { code: '', name: '', link: '' };
  const PICKED = { code: 'EX-100', name: 'Example Certification', link: '' };

  it('fills empty boxes, and says what it did to each, in the boxes’ order', () => {
    expect(pickIntoBoxes(NOTHING, NOTHING, PICKED, BOXES)).toEqual({
      patch: { code: 'EX-100', name: 'Example Certification', link: '' },
      wrote: { code: 'EX-100', name: 'Example Certification', link: '' },
      did: { code: 'filled', name: 'filled', link: 'empty' },
      outcomes: [
        ['exam code', 'filled'],
        ['title', 'filled'],
        ['link', 'empty'],
      ],
    });
  });

  it('judges each box on its own: the owner’s text is kept, an earlier pick’s is replaced or emptied', () => {
    const form = {
      code: 'MY-001',
      name: 'An Earlier Certification',
      link: 'https://example.com/a',
    };
    const wrote = { code: '', name: 'An Earlier Certification', link: 'https://example.com/a' };
    const after = pickIntoBoxes(form, wrote, PICKED, BOXES);
    expect(after.patch).toEqual({ code: 'MY-001', name: 'Example Certification', link: '' });
    expect(after.wrote).toEqual({ code: '', name: 'Example Certification', link: '' });
    expect(after.did).toEqual({ code: 'kept', name: 'filled', link: 'empty' });
  });

  it('is each single-box rule, box by box', () => {
    const form = { code: 'MY-001', name: '', link: 'https://example.com/a' };
    const wrote = { code: '', name: '', link: 'https://example.com/a' };
    const after = pickIntoBoxes(form, wrote, PICKED, BOXES);
    for (const [name] of BOXES) {
      const args = [form[name], wrote[name], PICKED[name]];
      expect(after.patch[name], name).toBe(textAfterPick(...args));
      expect(after.wrote[name], name).toBe(wroteAfterPick(...args));
      expect(after.did[name], name).toBe(pickOutcome(...args));
    }
  });

  it('touches only the boxes it was given, and gives the sentence its words in that order', () => {
    const form = { code: '', name: 'My own title', link: '', other: 'left alone' };
    const two = [
      ['name', 'title'],
      ['code', 'exam code'],
    ];
    const after = pickIntoBoxes(form, NOTHING, PICKED, two);
    expect(Object.keys(after.patch)).toEqual(['name', 'code']);
    expect(Object.keys(after.wrote)).toEqual(['name', 'code']);
    expect(after.outcomes).toEqual([
      ['title', 'kept'],
      ['exam code', 'filled'],
    ]);
    expect(pickNoteWords('the certification', after.outcomes)).toBe(
      'Filled from the certification: exam code. Left as you had it: title.'
    );
  });

  it('answers text for every box, never "undefined", when a value is missing', () => {
    const after = pickIntoBoxes({}, {}, {}, BOXES);
    expect(after.patch).toEqual(NOTHING);
    expect(after.wrote).toEqual(NOTHING);
    expect(after.did).toEqual({ code: 'empty', name: 'empty', link: 'empty' });
    expect(JSON.stringify(after)).not.toContain('undefined');
  });

  it('answers nothing for no boxes', () => {
    expect(pickIntoBoxes(NOTHING, NOTHING, PICKED, [])).toEqual({
      patch: {},
      wrote: {},
      did: {},
      outcomes: [],
    });
  });
});
