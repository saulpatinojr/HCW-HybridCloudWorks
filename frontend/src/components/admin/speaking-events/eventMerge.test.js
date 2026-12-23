/** The details a merge shows, and the one save it makes. */
import { describe, it, expect } from 'vitest';
import { directoryEntry, talkEntry } from './eventDuplicates';
import {
  firstPicks,
  lostLastDay,
  mergeRows,
  mergeSave,
  missingStatus,
  separateFrom,
} from './eventMerge';

const own = (over = {}) =>
  talkEntry({
    _docId: 't1',
    _etag: '"e1"',
    eventName: 'Example Conf',
    date: '2099-03-06',
    status: 'idea',
    display: false,
    description: 'Mine',
    ...over,
  });
const listed = (over = {}) =>
  directoryEntry({
    id: 'd1',
    title: 'Example Conf 2099',
    url: 'https://example.org/d1',
    startDate: '2099-03-07',
    endDate: '2099-03-07',
    city: 'Exampleville',
    country: 'CA',
    callCloses: '2099-01-15',
    note: { status: 'applied', notes: 'Theirs' },
    ...over,
  });
const ref1 = {
  source: 'community-days',
  id: 'd1',
  title: 'Example Conf 2099',
  url: 'https://example.org/d1',
};
const row = (rows, id) => rows.find((entry) => entry.id === id);

describe('merging into the owner’s entry', () => {
  const pair = { a: own(), b: listed() };
  const rows = mergeRows(pair);

  it('starts on the owner’s value, or on the only one there is', () => {
    const picks = firstPicks(rows);
    expect(picks.eventName).toBe('a');
    expect(picks.location).toBe('b');
    expect(row(rows, 'status').shown).toEqual({ a: 'Idea', b: 'Proposed' });
    expect(row(rows, 'topic')).toBeUndefined();
  });

  it('sends only what changed, with the reference and the version read', () => {
    expect(mergeSave(pair, rows, firstPicks(rows))).toEqual({
      docId: 't1',
      etag: '"e1"',
      data: {
        location: 'Exampleville, CA',
        eventUrl: 'https://example.org/d1',
        cfpDeadline: '2099-01-15',
        mergedFrom: [ref1],
      },
    });
  });

  it('never offers or copies the private notes saved for the directory event', () => {
    const bare = { a: own({ description: '', display: true, status: 'accepted' }), b: listed() };
    const bareRows = mergeRows(bare);
    expect(row(bareRows, 'description')).toBeUndefined();
    expect(JSON.stringify([bareRows, mergeSave(bare, bareRows, {})])).not.toContain('Theirs');
  });

  it('stores the shown status with a hidden entry that has none, and never with a shown one', () => {
    expect(missingStatus({ date: '2099-03-06', display: false })).toEqual({ status: 'idea' });
    expect(missingStatus({ date: '2099-03-06', display: true })).toEqual({});
    expect(missingStatus({ date: '2099-03-06' })).toEqual({});
    expect(missingStatus({ status: 'accepted', display: false })).toEqual({});
  });

  it('separates one directory event and leaves the other references', () => {
    const talkRef = { source: 'talk', id: 'd1' };
    expect(separateFrom({ mergedFrom: [ref1, talkRef] }, 'd1')).toEqual({ mergedFrom: [talkRef] });
  });

  it('writes a picked name to both name fields, and clears with null', () => {
    const { data } = mergeSave(pair, rows, {
      ...firstPicks(rows),
      eventName: 'b',
    });
    expect(data).toMatchObject({
      eventName: 'Example Conf 2099',
      name: 'Example Conf 2099',
    });
    const cleared = { a: own({ location: 'Here' }), b: listed({ city: null, country: null }) };
    const clearedRows = mergeRows(cleared);
    expect(mergeSave(cleared, clearedRows, { location: 'b' }).data.location).toBeNull();
  });

  it('drops the old map pin when the place changes, and only then', () => {
    const pinned = {
      a: own({ location: 'Here', location_coords: { lat: 1, lng: 2 } }),
      b: listed(),
    };
    const pinnedRows = mergeRows(pinned);
    expect(mergeSave(pinned, pinnedRows, { location: 'b' }).data.location_coords).toBeNull();
    expect(mergeSave(pinned, pinnedRows, {}).data).not.toHaveProperty('location_coords');
  });
});

describe('two entries of the owner’s', () => {
  it('keeps the references and "different event" answers of both', () => {
    const other = { source: 'community-days', id: 'd2', title: 'Other', url: null };
    const pair = {
      a: own({ mergedFrom: [ref1], notDuplicateOf: ['talk:x'] }),
      b: talkEntry({
        _docId: 't2',
        eventName: 'Example Conf',
        date: '2099-03-06',
        status: 'idea',
        mergedFrom: [ref1, other],
        notDuplicateOf: ['talk:x', 'talk:y'],
      }),
    };
    const { docId, data } = mergeSave(pair, mergeRows(pair), {});
    expect(docId).toBe('t1');
    expect(data.mergedFrom).toEqual([
      ref1,
      other,
      { source: 'talk', id: 't2', title: 'Example Conf', url: null },
    ]);
    expect(data.notDuplicateOf).toEqual(['talk:x', 'talk:y']);
  });
});

describe('what fits', () => {
  const second = (over) =>
    talkEntry({ _docId: 't2', eventName: 'Example Conf', date: '2099-03-06', ...over });
  const links = (from, count) =>
    Array.from({ length: count }, (_, i) => ({
      label: `L${from + i}`,
      url: 'https://example.org',
    }));

  it('joins two descriptions, and offers "Keep both" only while it can be stored whole', () => {
    const joined = mergeRows({ a: own(), b: second({ description: 'Yours' }) });
    expect(row(joined, 'description').values.both).toBe('Mine\n\nYours');
    const long = mergeRows({ a: own(), b: second({ description: 'x'.repeat(9_999) }) });
    expect(row(long, 'description').options).not.toContain('both');
    const many = mergeRows({
      a: own({ evidence: links(0, 30) }),
      b: second({ evidence: links(30, 30) }),
    });
    expect(row(many, 'evidence').options).toEqual(['a', 'b']);
  });

  it('names a last day that would go with the deleted entry', () => {
    expect(lostLastDay({ a: own(), b: second({ endDate: '2099-03-08' }) })).toMatch(/Mar 8/);
    expect(lostLastDay({ a: own(), b: second({ endDate: '2099-03-06' }) })).toBeNull();
    expect(lostLastDay({ a: own(), b: listed() })).toBeNull();
  });
});

describe('two directory events', () => {
  it('make a new hidden idea with the same id whichever way round they are', () => {
    const a = listed({ note: null });
    const b = listed({ id: 'd0', note: null });
    const save = mergeSave({ a, b }, mergeRows({ a, b }), {});
    expect(save).toMatchObject({ docId: 'event-d0', etag: null });
    expect(save.data).toMatchObject({
      status: 'idea',
      display: false,
      eventName: 'Example Conf 2099',
    });
    expect(save.data.mergedFrom.map((ref) => ref.id)).toEqual(['d1', 'd0']);
    expect(mergeSave({ a: b, b: a }, [], {}).docId).toBe('event-d0');
  });
});
