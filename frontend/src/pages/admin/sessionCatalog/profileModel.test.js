/**
 * What the page does with a session profile (#2451): the checks it makes from
 * the entry's own text, the words of the tracker, the Based on link read
 * live, and the form and what it sends. Every value is a placeholder.
 */
import { describe, expect, it } from 'vitest';
import { PROFILE_CHECKLIST, TRACKER_STATUSES } from './catalogModel';
import {
  TRACKER_TONES,
  basedOnChoices,
  countsInWords,
  missingStandardItems,
  moveRow,
  profileFormFromItem,
  profilePayload,
  readBasedOn,
  sheetChecks,
  sheetWarnings,
  trackerLine,
  withNewRow,
  withOwnItem,
  wordCount,
} from './profileModel';

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const PROFILE = {
  yearCreated: 2026,
  sheetVersion: '2.0',
  basedOn: { catalogId: 'example-session-old', titleWhenLinked: 'Example Old', linkedAt: null },
  checklist: [
    { key: 'demo-tested', label: 'Demo tested end to end', done: true },
    { key: 'own-1', label: 'Placeholder item', done: false },
  ],
  tracker: [
    { venue: 'Example Conference', submittedOn: '2026-05-01', status: 'approved' },
    { venue: 'Example Meetup', submittedOn: '', status: 'planned' },
  ],
  sheet: { name: 'Example.pdf', bytes: 2048, addedAt: null },
};

describe('the checks the page makes from the entry', () => {
  it('counts words, not marks on their own', () => {
    expect(wordCount('  One, two\n- three • 4 ')).toBe(4);
    expect(wordCount('')).toBe(0);
    expect(wordCount(undefined)).toBe(0);
  });

  it('takes "about" as a fifth either way', () => {
    const short = (n) => sheetChecks({ shortDescription: words(n) })['short-abstract-length'];
    expect([79, 80, 120, 121].map((n) => short(n).ok)).toEqual([false, true, true, false]);
    expect(short(1000).says).toBe('The sheet expects about 100 words; this entry has 1000.');
    expect(sheetChecks({ abstract: words(300) })['full-description-length'].ok).toBe(true);
  });

  it('wants exactly three objectives', () => {
    const check = (n) =>
      sheetChecks({ learningObjectives: Array(n).fill('One') })['three-objectives'];
    expect([2, 3, 4].map((n) => check(n).ok)).toEqual([false, true, false]);
    expect(check(4).says).toBe(
      'The sheet expects exactly 3 learning objectives; this entry has 4.'
    );
  });

  it('works out only items that are on the standard checklist', () => {
    const keys = PROFILE_CHECKLIST.map((entry) => entry.key);
    for (const key of Object.keys(sheetChecks({}))) expect(keys).toContain(key);
  });

  it('says nothing about an entry with no profile', () => {
    expect(sheetWarnings({ shortDescription: 'Short.' })).toEqual({});
    expect(
      Object.keys(sheetWarnings({ shortDescription: 'Short.', profile: PROFILE })).sort()
    ).toEqual(['full-description-length', 'short-abstract-length', 'three-objectives']);
  });
});

describe('the tracker in words', () => {
  it('has a tone for every status, and no other', () => {
    expect(Object.keys(TRACKER_TONES)).toEqual([...TRACKER_STATUSES]);
  });

  it('counts only what is there', () => {
    expect(countsInWords({ planned: 0, submitted: 1, approved: 2, not_approved: 0 })).toBe(
      '2 approved, 1 waiting'
    );
    expect(countsInWords({ planned: 0, submitted: 0, approved: 0, not_approved: 0 })).toBe('');
    expect(countsInWords(undefined)).toBe('');
  });

  it('writes the line above the table', () => {
    expect(trackerLine(PROFILE.tracker)).toBe('2 places: 1 approved, 1 planned');
    expect(trackerLine([{ status: 'not_approved' }])).toBe('1 place: 1 not approved');
  });
});

describe('Based on', () => {
  const items = [
    { catalogId: 'example-session-a', title: 'Example Session A', status: 'primary' },
    { catalogId: 'example-session-old', title: 'Example Old, Renamed', status: 'retired' },
  ];

  it("shows the earlier session's title as it is today, and that it is retired", () => {
    expect(readBasedOn(PROFILE.basedOn, items)).toMatchObject({
      title: 'Example Old, Renamed',
      retired: true,
      gone: false,
    });
  });

  it('falls back to the kept title when the earlier session is gone', () => {
    expect(readBasedOn(PROFILE.basedOn, items.slice(0, 1))).toMatchObject({
      title: 'Example Old',
      row: null,
      gone: true,
    });
  });

  it('does not say it is gone while the list has not been read', () => {
    expect(readBasedOn(PROFILE.basedOn, [])).toMatchObject({ title: 'Example Old', gone: false });
    expect(readBasedOn(null, items)).toBeNull();
  });

  it('offers every other session, never the session itself', () => {
    expect(basedOnChoices(items, 'example-session-a', null)).toEqual([
      { id: 'example-session-old', label: 'Example Old, Renamed (retired)' },
    ]);
  });

  it('keeps a link to a deleted session on offer, so a save does not lose it', () => {
    expect(basedOnChoices(items.slice(0, 1), 'example-session-a', PROFILE.basedOn)).toEqual([
      { id: 'example-session-old', label: 'Example Old (no longer in the catalog)' },
    ]);
  });
});

describe('the form', () => {
  it('starts a new profile with the standard checklist, none ticked', () => {
    const form = profileFormFromItem({ catalogId: 'example-session-a' });
    expect(form).toMatchObject({ yearCreated: '', sheetVersion: '', basedOnId: '', tracker: [] });
    expect(form.checklist).toEqual(PROFILE_CHECKLIST.map((e) => ({ ...e, done: false })));
  });

  it('turns a stored profile into the form and back without losing a value', () => {
    const { basedOn, sheet, ...rest } = PROFILE;
    const sent = profilePayload(profileFormFromItem({ profile: PROFILE }));
    expect(sent).toEqual({
      ...rest,
      yearCreated: '2026',
      basedOn: { catalogId: basedOn.catalogId },
    });
    // The PDF has routes of its own, and a row's place on the page is not sent.
    expect(sheet).toBeDefined();
    expect(sent).not.toHaveProperty('sheet');
    expect(Object.keys(sent.tracker[0])).toEqual(['venue', 'submittedOn', 'status']);
  });

  it('keeps a checklist the owner emptied empty', () => {
    const form = profileFormFromItem({ profile: { ...PROFILE, checklist: [] } });
    expect(form.checklist).toEqual([]);
    expect(missingStandardItems(form.checklist)).toHaveLength(PROFILE_CHECKLIST.length);
  });

  it('sends an item that was typed and not added, and nothing for an empty box', () => {
    const form = profileFormFromItem({ profile: { ...PROFILE, checklist: [] } });
    expect(profilePayload({ ...form, ownItem: ' Placeholder item ' }).checklist).toEqual([
      { key: 'own-1', label: 'Placeholder item', done: false },
    ]);
    expect(profilePayload({ ...form, ownItem: '  ' }).checklist).toEqual([]);
  });

  it("gives an item of the owner's own a key of its own", () => {
    const list = withOwnItem(PROFILE.checklist, '  Another placeholder ');
    expect(list.at(-1)).toEqual({ key: 'own-3', label: 'Another placeholder', done: false });
    const again = withOwnItem([list.at(-1), { key: 'own-2' }], 'More');
    expect(new Set(again.map((entry) => entry.key)).size).toBe(3);
  });

  it('adds and moves tracker rows, and never moves one past an end', () => {
    const { tracker } = profileFormFromItem({ profile: PROFILE });
    const three = withNewRow(tracker);
    expect(three[2]).toEqual({ rowId: 'row-3', venue: '', submittedOn: '', status: 'planned' });
    expect(moveRow(three, 2, -1).map((r) => r.rowId)).toEqual(['row-1', 'row-3', 'row-2']);
    expect(moveRow(three, 0, -1)).toBe(three);
    expect(moveRow(three, 2, 1)).toBe(three);
    expect(new Set(withNewRow(three.slice(1)).map((r) => r.rowId)).size).toBe(3);
  });
});
