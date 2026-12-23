/**
 * A draft beside the stored application: untouched fields follow what is
 * stored, a save sends only what was touched, and a field changed on both
 * sides is a question for the owner, never a silent overwrite.
 */
import { describe, expect, it } from 'vitest';
import { afterSave, conflicts, followStored, freshDraft, settle, touched } from './applicationForm';

const STORED = { id: 'a1', title: 'Example Program', notes: 'Old', startDate: '2026-01-01' };
const typed = (changes) => {
  const draft = freshDraft(STORED);
  return { ...draft, form: { ...draft.form, ...changes } };
};

describe('a draft of an application', () => {
  it('starts with nothing touched, and names what is typed', () => {
    expect(touched(freshDraft(STORED))).toEqual([]);
    expect(touched(typed({ notes: 'New' }))).toEqual(['notes']);
    expect(touched(typed({ links: [{ label: '', url: '' }] }))).toEqual([]);
  });

  it('follows a change elsewhere to a field nobody touched here', () => {
    const elsewhere = { ...STORED, startDate: '2026-02-02' };
    const draft = followStored(typed({ notes: 'New' }), elsewhere);
    expect(draft.form.startDate).toBe('2026-02-02');
    expect(touched(draft)).toEqual(['notes']);
    expect(conflicts(draft, elsewhere)).toEqual([]);
    // Settled: following again changes nothing, so a render cannot loop.
    expect(followStored(draft, elsewhere)).toBe(draft);
  });

  it('asks about a field changed on both sides, and does what is answered', () => {
    const elsewhere = { ...STORED, notes: 'From the phone' };
    const draft = followStored(typed({ notes: 'New' }), elsewhere);
    expect(conflicts(draft, elsewhere)).toEqual(['notes']);
    const mine = settle(draft, elsewhere, ['notes'], { keepMine: true });
    expect([mine.form.notes, touched(mine), conflicts(mine, elsewhere)]).toEqual([
      'New',
      ['notes'],
      [],
    ]);
    const theirs = settle(draft, elsewhere, ['notes'], { keepMine: false });
    expect([theirs.form.notes, touched(theirs)]).toEqual(['From the phone', []]);
  });

  it('counts a field as saved once what is stored is what was typed', () => {
    expect(touched(followStored(typed({ notes: 'New' }), { ...STORED, notes: 'New' }))).toEqual([]);
  });

  it('keeps what was typed while a save was out', () => {
    const sent = typed({ notes: 'New' });
    const later = { ...sent, form: { ...sent.form, notes: 'New and more' } };
    const after = afterSave(later, sent.form, ['notes']);
    expect(after.form.notes).toBe('New and more');
    expect(touched(after)).toEqual(['notes']);
  });
});
