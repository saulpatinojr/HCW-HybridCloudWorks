/**
 * Attaching records from other Pages to an application (#1951): the pure
 * rules. What must hold: a record whose evidence row is already attached is
 * known by its own id on its own Page; after the import answers, every row
 * it recorded and every row that was already recorded and is still listed
 * is attached, each once; a row that has since been removed is not; and the
 * message says what happened in plain words.
 */
import { describe, expect, it } from 'vitest';
import { RECORD_SOURCES } from '@/lib/recordSources';
import { IMPORT_SOURCES } from './ambassadorModel';
import {
  ATTACH_SOURCES,
  attachSummary,
  attachedSourceIds,
  evidenceToAttach,
  withAttached,
} from './attachRecords';

const EVIDENCE = [
  { id: 'evidence-1', title: 'Example Talk', sourceModule: 'speaking', sourceId: 'event-1' },
  { id: 'evidence-2', title: 'Second Example Talk', sourceModule: 'speaking', sourceId: 'event-2' },
  { id: 'evidence-3', title: 'Example Piece', sourceModule: 'content', sourceId: 'piece-1' },
  { id: 'evidence-4', title: 'Added by hand', sourceModule: 'manual' },
];
const APPLICATION = {
  id: 'application-1',
  evidenceIds: ['evidence-1', 'evidence-3', 'evidence-4'],
};

describe('ATTACH_SOURCES', () => {
  it('are the Pages the evidence import reads', () => {
    expect(ATTACH_SOURCES).toEqual(IMPORT_SOURCES);
  });

  it('are each a record source the picker can list', () => {
    const listed = RECORD_SOURCES.map((source) => source.id);
    for (const source of ATTACH_SOURCES) expect(listed, source).toContain(source);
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
  it('attaches each row recorded just now and each row that was already recorded', () => {
    const result = {
      created: [{ id: 'evidence-9', title: 'Third Example Talk' }],
      existing: ['evidence-2'],
      missing: [],
    };
    expect(evidenceToAttach(result, EVIDENCE)).toEqual({
      attach: ['evidence-9', 'evidence-2'],
      recorded: 1,
      gone: 0,
      missing: 0,
    });
  });

  it('does not attach a row that was recorded before and is no longer on the list', () => {
    const result = { created: [], existing: ['evidence-2', 'evidence-removed'], missing: [] };
    expect(evidenceToAttach(result, EVIDENCE)).toEqual({
      attach: ['evidence-2'],
      recorded: 0,
      gone: 1,
      missing: 0,
    });
  });

  it('counts the records the import could not find, and attaches nothing for them', () => {
    const result = { created: [], existing: [], missing: ['event-7', 'event-8'] };
    expect(evidenceToAttach(result, EVIDENCE)).toEqual({
      attach: [],
      recorded: 0,
      gone: 0,
      missing: 2,
    });
  });

  it('attaches a row once when the answer names it twice', () => {
    const result = { created: [{ id: 'evidence-2' }], existing: ['evidence-2'] };
    expect(evidenceToAttach(result, EVIDENCE).attach).toEqual(['evidence-2']);
  });

  it('reads an answer with parts missing as nothing to attach', () => {
    for (const result of [null, undefined, {}, { created: 'no', existing: null }]) {
      expect(evidenceToAttach(result, EVIDENCE)).toEqual({
        attach: [],
        recorded: 0,
        gone: 0,
        missing: 0,
      });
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
  it('says how many were attached, and leaves out every part that is zero', () => {
    expect(attachSummary({ attach: ['a', 'b'], recorded: 0, gone: 0, missing: 0 })).toBe(
      '2 attached'
    );
  });

  it('says what was recorded first, what was not found and what had been removed', () => {
    expect(attachSummary({ attach: ['a', 'b'], recorded: 1, gone: 1, missing: 2 })).toBe(
      '2 attached · 1 recorded on the Evidence tab first · 2 not found any more · 1 not attached: recorded before, then removed from the Evidence tab'
    );
  });

  it('still says "0 attached" when nothing could be', () => {
    expect(attachSummary({ attach: [], recorded: 0, gone: 0, missing: 1 })).toBe(
      '0 attached · 1 not found any more'
    );
  });
});
