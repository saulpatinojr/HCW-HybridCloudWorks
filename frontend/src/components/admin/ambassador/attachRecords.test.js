/**
 * Attaching records from other Pages to an application (#1951): the pure
 * rules. What must hold: a record whose evidence row is already attached is
 * known by its own id on its own Page; after the import answers, every row
 * it recorded and every row that was already recorded and is on the list
 * read again after the import is attached, each once; a row that has since
 * been removed is not; the message says what happened in plain words; and
 * an attached row the checklist does not list is found, with the reason.
 */
import { describe, expect, it } from 'vitest';
import { RECORD_SOURCES } from '@/lib/recordSources';
import { IMPORT_SOURCES } from './ambassadorModel';
import {
  ATTACHED_FULL,
  ATTACHED_MAX,
  ATTACH_SOURCES,
  ATTACH_WORDS,
  NOT_LISTED,
  attachAgainWords,
  attachRoom,
  attachSummary,
  attachedSourceIds,
  evidenceToAttach,
  notOnChecklist,
  overRoom,
  roomNote,
  roomRefusal,
  roomRule,
  withAttached,
  withToggled,
} from './attachRecords';

const PROGRAM = {
  id: 'program-example',
  requirements: [{ id: 'req-talks', label: 'Talks', evidenceTypes: ['speaking'], minCount: 1 }],
};

const EVIDENCE = [
  { id: 'evidence-1', title: 'Example Talk', sourceModule: 'speaking', sourceId: 'event-1' },
  { id: 'evidence-2', title: 'Second Example Talk', sourceModule: 'speaking', sourceId: 'event-2' },
  { id: 'evidence-3', title: 'Example Piece', sourceModule: 'content', sourceId: 'piece-1' },
  { id: 'evidence-4', title: 'Added by hand', sourceModule: 'manual' },
  {
    id: 'evidence-5',
    title: 'Other Program Talk',
    sourceModule: 'speaking',
    sourceId: 'event-5',
    programIds: ['program-other'],
  },
];
const APPLICATION = {
  id: 'application-1',
  evidenceIds: ['evidence-1', 'evidence-3', 'evidence-4'],
};

/** What the import answered, with the Evidence tab's rows as they were read again after it. */
const answered = (result, evidence = EVIDENCE) => ({ ...result, evidence });

describe('ATTACH_SOURCES', () => {
  it('are the Pages the evidence import reads', () => {
    expect(ATTACH_SOURCES).toEqual(IMPORT_SOURCES);
  });

  it('are each a record source the picker can list', () => {
    const listed = RECORD_SOURCES.map((source) => source.id);
    for (const source of ATTACH_SOURCES) expect(listed, source).toContain(source);
  });
});

describe('ATTACH_WORDS', () => {
  it('are the words of each message, said once', () => {
    expect(ATTACH_WORDS).toEqual({
      finished: 'Attach finished',
      notRecorded: 'Could not attach',
      notAttached: 'Recorded, but not attached yet',
      attachAgain: 'The items are on the Evidence tab. Press Attach again to attach them.',
      saving:
        'The application is being saved, so the items were not attached. They are on the Evidence tab. Press Attach again in a moment.',
      full: 'This application already has 500 items attached, the most it can have. Detach one first.',
      fullAfter:
        "The items are on the Evidence tab, but this application's attached list is full (500). Detach one, then press Attach again.",
      changed:
        'This application was changed in another tab or window, so nothing was saved here. The page now shows what is stored: tick or attach again.',
    });
  });

  it('put the server’s reason after what to do, and leave it out when there is none', () => {
    expect(attachAgainWords('the save was refused')).toBe(
      'The items are on the Evidence tab. Press Attach again to attach them. (the save was refused)'
    );
    expect(attachAgainWords(undefined)).toBe(ATTACH_WORDS.attachAgain);
    expect(attachAgainWords('')).toBe(ATTACH_WORDS.attachAgain);
  });
});

describe('attachedSourceIds', () => {
  it('answers, for one source, the ids of the records whose rows are attached', () => {
    expect(attachedSourceIds(APPLICATION, EVIDENCE, 'speaking')).toEqual(['event-1']);
    expect(attachedSourceIds(APPLICATION, EVIDENCE, 'content')).toEqual(['piece-1']);
    expect(attachedSourceIds(APPLICATION, EVIDENCE, 'certifications')).toEqual([]);
  });

  it('leaves out a row that is recorded but not attached, and a row added by hand', () => {
    expect(attachedSourceIds(APPLICATION, EVIDENCE, 'speaking')).not.toContain('event-2');
    expect(attachedSourceIds(APPLICATION, EVIDENCE, 'manual')).toEqual([]);
  });

  it('answers nothing for an application with nothing attached', () => {
    expect(attachedSourceIds({ id: 'application-2' }, EVIDENCE, 'speaking')).toEqual([]);
    expect(attachedSourceIds(null, EVIDENCE, 'speaking')).toEqual([]);
  });
});

describe('evidenceToAttach', () => {
  const NOTHING = { attach: [], recorded: 0, gone: 0, missing: 0, elsewhere: 0 };

  it('attaches each row recorded just now and each row that was already recorded', () => {
    const result = answered({
      created: [{ id: 'evidence-9', title: 'Third Example Talk' }],
      existing: ['evidence-2'],
      missing: [],
    });
    expect(evidenceToAttach(result, PROGRAM)).toEqual({
      ...NOTHING,
      attach: ['evidence-9', 'evidence-2'],
      recorded: 1,
    });
  });

  it('does not attach a row that was recorded before and is no longer on the list', () => {
    const result = answered({ created: [], existing: ['evidence-2', 'evidence-removed'] });
    expect(evidenceToAttach(result, PROGRAM)).toEqual({
      ...NOTHING,
      attach: ['evidence-2'],
      gone: 1,
    });
  });

  it('judges "no longer on the list" against the rows read after the import, not the ones on the page before it', () => {
    // evidence-new was recorded somewhere else a moment ago: the page's own
    // list does not have it yet, the list read after the import does.
    const fresh = [...EVIDENCE, { id: 'evidence-new', title: 'Recorded Elsewhere' }];
    const result = answered({ created: [], existing: ['evidence-new'] }, fresh);
    expect(evidenceToAttach(result, PROGRAM)).toEqual({ ...NOTHING, attach: ['evidence-new'] });
  });

  it('attaches every row the import named when the list could not be read again', () => {
    const result = answered({ created: [], existing: ['evidence-2', 'evidence-unknown'] }, null);
    expect(evidenceToAttach(result, PROGRAM)).toEqual({
      ...NOTHING,
      attach: ['evidence-2', 'evidence-unknown'],
    });
    // The same when the answer carries no list at all.
    expect(evidenceToAttach({ existing: ['evidence-2'] }, PROGRAM).attach).toEqual(['evidence-2']);
  });

  it('counts the rows attached that are filed under another program only', () => {
    const result = answered({ created: [], existing: ['evidence-2', 'evidence-5'] });
    expect(evidenceToAttach(result, PROGRAM)).toEqual({
      ...NOTHING,
      attach: ['evidence-2', 'evidence-5'],
      elsewhere: 1,
    });
    // A row filed under the program this one is additional to is filed here.
    const child = { id: 'program-child', parentProgramId: 'program-other' };
    expect(evidenceToAttach(result, child).elsewhere).toBe(0);
  });

  it('counts the records the import could not find, and attaches nothing for them', () => {
    const result = answered({ created: [], existing: [], missing: ['event-7', 'event-8'] });
    expect(evidenceToAttach(result, PROGRAM)).toEqual({ ...NOTHING, missing: 2 });
  });

  it('attaches a row once when the answer names it twice', () => {
    const result = answered({ created: [{ id: 'evidence-2' }], existing: ['evidence-2'] });
    expect(evidenceToAttach(result, PROGRAM).attach).toEqual(['evidence-2']);
  });

  it('reads an answer with parts missing as nothing to attach', () => {
    for (const result of [null, undefined, {}, { created: 'no', existing: null }]) {
      expect(evidenceToAttach(result, PROGRAM)).toEqual(NOTHING);
    }
  });
});

describe('withAttached', () => {
  it('adds the rows after the ones already attached, each once', () => {
    expect(withAttached(APPLICATION, ['evidence-2', 'evidence-1'])).toEqual([
      'evidence-1',
      'evidence-3',
      'evidence-4',
      'evidence-2',
    ]);
  });

  it('starts the list for an application with none, and never changes the one it was given', () => {
    expect(withAttached({ id: 'application-2' }, ['evidence-2'])).toEqual(['evidence-2']);
    withAttached(APPLICATION, ['evidence-2']);
    expect(APPLICATION.evidenceIds).toEqual(['evidence-1', 'evidence-3', 'evidence-4']);
  });
});

describe('attachSummary', () => {
  const found = (over) => ({ attach: [], recorded: 0, gone: 0, missing: 0, elsewhere: 0, ...over });

  it('says how many were attached, and leaves out every part that is zero', () => {
    expect(attachSummary(found({ attach: ['a', 'b'] }))).toBe('2 attached');
  });

  it('says what was recorded first, what was not found and what had been removed', () => {
    expect(attachSummary(found({ attach: ['a', 'b'], recorded: 1, gone: 1, missing: 2 }))).toBe(
      '2 attached · 1 recorded on the Evidence tab first · 2 not found any more · 1 not attached: recorded before, then removed from the Evidence tab'
    );
  });

  it('says what to do about a row filed under another program, for one and for several', () => {
    expect(attachSummary(found({ attach: ['a'], elsewhere: 1 }))).toBe(
      "1 attached · 1 is filed under another program: add this program to it on the Evidence tab to list it with this program's items"
    );
    expect(attachSummary(found({ attach: ['a', 'b'], elsewhere: 2 }))).toBe(
      "2 attached · 2 are filed under another program: add this program to them on the Evidence tab to list them with this program's items"
    );
  });

  it('still says "0 attached" when nothing could be', () => {
    expect(attachSummary(found({ missing: 1 }))).toBe('0 attached · 1 not found any more');
  });
});

describe('notOnChecklist', () => {
  it('finds nothing when every attached row is listed under a requirement', () => {
    expect(
      notOnChecklist({ evidenceIds: ['evidence-1', 'evidence-2'] }, PROGRAM, EVIDENCE)
    ).toEqual([]);
    expect(notOnChecklist({ id: 'application-2' }, PROGRAM, EVIDENCE)).toEqual([]);
  });

  it('finds a row filed under another program only, and says so', () => {
    const [row] = notOnChecklist({ evidenceIds: ['evidence-1', 'evidence-5'] }, PROGRAM, EVIDENCE);
    expect(row).toEqual({ id: 'evidence-5', item: EVIDENCE[4], reason: NOT_LISTED.elsewhere });
    expect(NOT_LISTED.elsewhere).toBe('filed under another program');
  });

  it('finds a row no requirement lists, in the order the rows were attached', () => {
    // The one requirement takes talks: a piece and a row added by hand are not listed.
    const rows = notOnChecklist(APPLICATION, PROGRAM, EVIDENCE);
    expect(rows.map((row) => [row.id, row.reason])).toEqual([
      ['evidence-3', NOT_LISTED.unlisted],
      // Entered by hand and filed under no requirement: said in its own words.
      ['evidence-4', NOT_LISTED.unfiled],
    ]);
    expect(NOT_LISTED.unfiled).toBe('entered by hand and not filed under a requirement');
    expect(NOT_LISTED.unlisted).toBe('no requirement here lists it');
  });

  it('finds a talk that names a requirement this program does not have', () => {
    const named = [{ ...EVIDENCE[0], requirementId: 'req-of-long-ago' }];
    const [row] = notOnChecklist({ evidenceIds: ['evidence-1'] }, PROGRAM, named);
    expect(row.reason).toBe(NOT_LISTED.unlisted);
  });

  it('finds every attached row of a program with no requirements', () => {
    const bare = { id: 'program-example', requirements: [] };
    const ids = notOnChecklist(APPLICATION, bare, EVIDENCE).map((row) => row.id);
    expect(ids).toEqual(APPLICATION.evidenceIds);
  });

  it('finds an attached id whose row is no longer on the Evidence tab, so it can be detached', () => {
    const [row] = notOnChecklist({ evidenceIds: ['evidence-removed'] }, PROGRAM, EVIDENCE);
    expect(row).toEqual({ id: 'evidence-removed', item: null, reason: NOT_LISTED.gone });
    expect(NOT_LISTED.gone).toBe('no longer on the Evidence tab');
  });

  it('lists a row with a requirement that takes any kind, except one entered by hand and not filed', () => {
    const any = { id: 'program-example', requirements: [{ id: 'req-any', evidenceTypes: [] }] };
    expect(notOnChecklist(APPLICATION, any, EVIDENCE).map((row) => [row.id, row.reason])).toEqual([
      ['evidence-4', NOT_LISTED.unfiled],
    ]);
    // Filed under that requirement, it is listed like the rest.
    const filed = EVIDENCE.map((item) =>
      item.id === 'evidence-4' ? { ...item, requirementId: 'req-any' } : item
    );
    expect(notOnChecklist(APPLICATION, any, filed)).toEqual([]);
    // A program scored in credits counts it toward every threshold as it is.
    const credits = { ...any, scoring: { unit: 'credits' } };
    expect(notOnChecklist(APPLICATION, credits, EVIDENCE)).toEqual([]);
  });
});

describe('the most an application keeps attached', () => {
  const attachedTo = (count) => ({
    evidenceIds: Array.from({ length: count }, (_, index) => `evidence-${index + 1}`),
  });

  it('is the 500 ids the server keeps', () => {
    expect(ATTACHED_MAX).toBe(500);
  });

  it('leaves room for the difference, and none past it', () => {
    expect(attachRoom(attachedTo(498))).toBe(2);
    expect(attachRoom(attachedTo(500))).toBe(0);
    expect(attachRoom(attachedTo(503))).toBe(0);
    expect(attachRoom({ id: 'application-2' })).toBe(500);
    expect(attachRoom(null)).toBe(500);
  });

  it('counts the ids as the server keeps them: repeats and blanks take no room', () => {
    const full = attachedTo(500);
    const withRepeats = { ...full, evidenceIds: [...full.evidenceIds, 'evidence-1', '', '  '] };
    expect(attachRoom(withRepeats)).toBe(0);
    const older = { id: 'application-3', evidenceIds: ['a', 'a', ' a ', '', 'b'] };
    expect(attachRoom(older)).toBe(498);
    expect(withToggled(older, 'c')).toEqual(['a', 'b', 'c']);
    expect(withAttached(older, ['b', 'd'])).toEqual(['a', 'b', 'd']);
  });

  it('allows 2 chosen with 498 attached, and refuses 2 with 499 and 1 with 500, saying why', () => {
    expect(roomRefusal(attachRoom(attachedTo(498)), 2)).toBe('');
    expect(roomRefusal(attachRoom(attachedTo(499)), 2)).toBe(
      'This application has room for 1 more item, and 2 were chosen. It can have 500 attached: choose fewer, or detach some first.'
    );
    expect(roomRefusal(attachRoom(attachedTo(497)), 4)).toBe(
      'This application has room for 3 more items, and 4 were chosen. It can have 500 attached: choose fewer, or detach some first.'
    );
    expect(roomRefusal(attachRoom(attachedTo(500)), 1)).toBe(ATTACH_WORDS.full);
    expect(roomRefusal(attachRoom(attachedTo(499)), 1)).toBe('');
  });

  it('says how much room there is only when that is what stops the choosing', () => {
    // One import takes 200: with that much room or more, the room is not the limit.
    expect(roomNote(200)).toBe('');
    expect(roomNote(500)).toBe('');
    expect(roomNote(199)).toBe(
      'This application has room for 199 more items: it can have 500 attached.'
    );
    expect(roomNote(1)).toBe(
      'This application has room for 1 more item: it can have 500 attached.'
    );
    expect(roomNote(0)).toBe(ATTACH_WORDS.full);
  });

  it('tells the list to stop the ticks at the room left, or at the most one import takes', () => {
    expect(roomRule(2)).toEqual({ maxSelected: 2 });
    expect(roomRule(199)).toEqual({ maxSelected: 199 });
    expect(roomRule(350)).toEqual({ maxSelected: 200 });
  });

  it('tells the list that no record can be chosen when there is no room', () => {
    const rule = roomRule(0);
    expect(rule).not.toHaveProperty('maxSelected');
    expect(rule.blockedReason({ id: 'event-1' })).toBe(ATTACHED_FULL);
    expect(ATTACHED_FULL).toBe('cannot be attached (list is full)');
  });

  it('finds, as the last check, a save that would pass 500', () => {
    expect(overRoom(attachedTo(498), ['evidence-new-1', 'evidence-new-2'])).toBe(false);
    expect(overRoom(attachedTo(499), ['evidence-new-1', 'evidence-new-2'])).toBe(true);
    expect(overRoom(attachedTo(500), ['evidence-new-1'])).toBe(true);
    // A row that is attached already takes no room.
    expect(overRoom(attachedTo(500), ['evidence-7'])).toBe(false);
  });
});

describe('withToggled', () => {
  const full = {
    evidenceIds: Array.from({ length: ATTACHED_MAX }, (_, index) => `evidence-${index + 1}`),
  };

  it('adds a row that was not attached and takes off one that was', () => {
    expect(withToggled(APPLICATION, 'evidence-2')).toEqual([
      'evidence-1',
      'evidence-3',
      'evidence-4',
      'evidence-2',
    ]);
    expect(withToggled(APPLICATION, 'evidence-3')).toEqual(['evidence-1', 'evidence-4']);
    expect(withToggled({ id: 'application-2' }, 'evidence-2')).toEqual(['evidence-2']);
  });

  it('answers an empty list, not a refusal, when the last row is taken off', () => {
    expect(withToggled({ evidenceIds: ['evidence-1'] }, 'evidence-1')).toEqual([]);
  });

  it('refuses a 501st row, and still takes one off a full list', () => {
    expect(withToggled(full, 'evidence-new')).toBeNull();
    expect(withToggled(full, 'evidence-7')).toHaveLength(ATTACHED_MAX - 1);
    const oneShort = { evidenceIds: full.evidenceIds.slice(1) };
    expect(withToggled(oneShort, 'evidence-new')).toHaveLength(ATTACHED_MAX);
  });
});
