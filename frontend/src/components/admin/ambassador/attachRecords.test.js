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
  ATTACH_SOURCES,
  ATTACH_WORDS,
  NOT_LISTED,
  attachAgainWords,
  attachSummary,
  attachedSourceIds,
  evidenceToAttach,
  notOnChecklist,
  withAttached,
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
      ['evidence-4', NOT_LISTED.unlisted],
    ]);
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

  it('lists a row with a requirement that takes any kind', () => {
    const any = { id: 'program-example', requirements: [{ id: 'req-any', evidenceTypes: [] }] };
    expect(notOnChecklist(APPLICATION, any, EVIDENCE)).toEqual([]);
  });
});
