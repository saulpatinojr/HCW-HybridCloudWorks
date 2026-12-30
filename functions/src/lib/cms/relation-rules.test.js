/**
 * What a piece may say it covers (relation-rules.js). What must hold: only
 * a well-formed reference to a source on the list is kept; nothing of the
 * record is ever kept beside it; a reference named twice is kept once; a
 * read never fails on what is stored; and a save is refused, not cut short,
 * when it names too many.
 */
import { describe, it, expect } from 'vitest';
import { RECORD_SOURCES, recordSourceById } from '../record-sources/sources.js';
import {
  RELATIONS_MAX,
  RELATIONS_SENT_MAX,
  RELATIONS_STORED_MAX,
  RELATION_ID_MAX_CHARS,
  RELATION_SOURCE_IDS,
  checkRelations,
  cleanRelationRef,
  cleanRelations,
  relationKey,
} from './relation-rules.js';

const many = (count) =>
  Array.from({ length: count }, (_, index) => ({ source: 'labs', id: `example-lab-${index}` }));

describe('the relation sources', () => {
  it('are record sources, each once, and never the stored recordings', () => {
    expect(RELATION_SOURCE_IDS).toEqual(['content', 'designs', 'labs', 'certifications', 'speaking']);
    for (const id of RELATION_SOURCE_IDS) expect(recordSourceById(id), id).not.toBeNull();
    expect(new Set(RELATION_SOURCE_IDS).size).toBe(RELATION_SOURCE_IDS.length);
    expect(RELATION_SOURCE_IDS).not.toContain('recordings');
  });

  it('each ask for the editor role, the lowest an admin content route asks for', () => {
    // relations-live.js names a relation to any person who reached the route.
    // A source that asked for more than an editor would need a role check there.
    const roles = RECORD_SOURCES.filter((source) => RELATION_SOURCE_IDS.includes(source.id)).map(
      (source) => source.minRole
    );
    expect(roles).toEqual(RELATION_SOURCE_IDS.map(() => 'editor'));
  });
});

describe('cleanRelationRef', () => {
  it('keeps the source and the id, and nothing else the value carried', () => {
    const sent = {
      source: 'designs',
      id: ' example:three-tier ',
      title: 'Example design',
      url: 'https://example.com/design',
      found: true,
    };
    expect(cleanRelationRef(sent)).toEqual({ source: 'designs', id: 'example:three-tier' });
  });

  it('answers null for a source that is not on the list, the recordings included', () => {
    for (const source of ['recordings', 'workshops', 'Content', '', 'constructor', '__proto__', undefined, 7]) {
      expect(cleanRelationRef({ source, id: 'example-1' }), String(source)).toBeNull();
    }
  });

  it('answers null for an id that is not a record id', () => {
    const tooLong = 'x'.repeat(RELATION_ID_MAX_CHARS + 1);
    for (const id of ['', '   ', 'a b', 'a/b', 'a\\b', 'a?b', 'a#b', 'a\nb', tooLong, 7, null, undefined, {}]) {
      expect(cleanRelationRef({ source: 'labs', id }), JSON.stringify(id)).toBeNull();
    }
    expect(cleanRelationRef({ source: 'labs', id: 'x'.repeat(RELATION_ID_MAX_CHARS) })).not.toBeNull();
  });

  it('answers null for anything that is not an object', () => {
    for (const value of [null, undefined, 'labs example-1', 7, ['labs', 'example-1'], true]) {
      expect(cleanRelationRef(value), JSON.stringify(value)).toBeNull();
    }
  });
});

describe('cleanRelations, for a read', () => {
  it('keeps each well-formed reference once, in the order given', () => {
    const stored = [
      { source: 'labs', id: 'example-lab' },
      { source: 'workshops', id: 'example-1' },
      'not a reference',
      { source: 'labs', id: 'example-lab', title: 'Example lab' },
      { source: 'content', id: 'example-piece' },
    ];
    expect(cleanRelations(stored)).toEqual([
      { source: 'labs', id: 'example-lab' },
      { source: 'content', id: 'example-piece' },
    ]);
  });

  it('reads anything that is not a list as no relations, and never throws', () => {
    for (const value of [undefined, null, '', 'labs', 7, {}, { source: 'labs', id: 'x' }]) {
      expect(cleanRelations(value), JSON.stringify(value)).toEqual([]);
    }
  });

  it('answers at most the most a piece ever stores, whatever is stored', () => {
    expect(RELATIONS_STORED_MAX).toBe(2 * RELATIONS_MAX);
    expect(cleanRelations(many(RELATIONS_MAX + 5))).toHaveLength(RELATIONS_MAX + 5);
    expect(cleanRelations(many(RELATIONS_STORED_MAX + 5))).toHaveLength(RELATIONS_STORED_MAX);
  });

  it('tells the same record in two sources apart', () => {
    const refs = [
      { source: 'content', id: 'example-1' },
      { source: 'labs', id: 'example-1' },
    ];
    expect(cleanRelations(refs)).toEqual(refs);
    expect(relationKey(refs[0])).not.toBe(relationKey(refs[1]));
  });
});

describe('checkRelations, for a save', () => {
  it('answers the clean references', () => {
    const sent = [
      { source: 'certifications', id: 'example-cert', title: 'Example certification' },
      { source: 'certifications', id: 'example-cert' },
      { source: 'nowhere', id: 'example-1' },
    ];
    expect(checkRelations(sent)).toEqual({ value: [{ source: 'certifications', id: 'example-cert' }] });
    expect(checkRelations([])).toEqual({ value: [] });
  });

  it('refuses a value that is not a list', () => {
    for (const value of ['labs', 7, {}, { source: 'labs', id: 'x' }, true]) {
      expect(checkRelations(value).error, JSON.stringify(value)).toMatch(/must be a list/);
    }
  });

  it('refuses more references than a piece may keep, and says how many that is', () => {
    expect(checkRelations(many(RELATIONS_MAX)).value).toHaveLength(RELATIONS_MAX);
    expect(checkRelations(many(RELATIONS_MAX + 1)).error).toContain(String(RELATIONS_MAX));
  });

  it('refuses a list too long to read before it reads any of it', () => {
    const repeated = Array.from({ length: RELATIONS_SENT_MAX + 1 }, () => ({ source: 'labs', id: 'x' }));
    expect(checkRelations(repeated).error).toContain(String(RELATIONS_SENT_MAX));
  });
});
