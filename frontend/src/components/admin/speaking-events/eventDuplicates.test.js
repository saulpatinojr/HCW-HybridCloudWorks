/** Which pairs the Speaking page asks "are these the same event?" about. */
import { describe, it, expect } from 'vitest';
import {
  NAME_MATCH,
  duplicatePairs,
  mergedDirectoryIds,
  nameSimilarity,
  pairKey,
} from './eventDuplicates';

const talk = (id, eventName, over = {}) => ({
  _docId: id,
  _etag: `"${id}"`,
  eventName,
  date: '2099-03-06',
  status: 'idea',
  ...over,
});
const listed = (id, title, over = {}) => ({
  id,
  title,
  startDate: '2099-03-06',
  endDate: '2099-03-06',
  city: 'Exampleville',
  note: null,
  ...over,
});
const keys = (rows) => duplicatePairs(rows).map((pair) => pair.key);

describe('nameSimilarity', () => {
  it('ignores case, accents, punctuation and the year', () => {
    expect(nameSimilarity('Éxample Conf 2099', 'example-conf')).toBe(1);
  });
  it('puts a longer form of a name over the bar and another name under it', () => {
    expect(nameSimilarity('Example Cloud Conf', 'Example Cloud Conference 2099')).toBeGreaterThan(
      NAME_MATCH
    );
    expect(nameSimilarity('Example Cloud Conf', 'Harbour Data Night')).toBeLessThan(0.3);
  });
  it('copes with empty, one-letter and year-only names', () => {
    expect(nameSimilarity('', '')).toBe(0);
    expect(nameSimilarity(null, 'Example')).toBe(0);
    expect(nameSimilarity('X', 'x')).toBe(1);
    expect(nameSimilarity('2099', '2099')).toBe(1);
  });
});

describe('duplicatePairs', () => {
  it('asks about closer names only, or none, when the owner says so', () => {
    const rows = {
      talks: [talk('t1', 'Example Cloud Conf')],
      events: [listed('d1', 'Example Cloud Conference 2099')],
    };
    expect(keys({ ...rows, percent: 60 })).toHaveLength(1);
    expect(keys({ ...rows, percent: 90 })).toEqual([]);
    expect(keys({ ...rows, percent: 0 })).toEqual([]);
  });

  it('finds an own entry and a directory event, with the own entry first', () => {
    const [pair] = duplicatePairs({
      talks: [talk('t1', 'Example Conf')],
      events: [listed('d1', 'Example Conf 2099')],
    });
    expect([pair.a.key, pair.b.key]).toEqual(['talk:t1', 'community-days:d1']);
    expect(pair.key).toBe(pairKey(pair.b, pair.a));
  });

  it('finds two entries added by hand', () => {
    expect(keys({ talks: [talk('t1', 'Example Conf'), talk('t2', 'Example Conf Day')] })).toEqual([
      'talk:t1|talk:t2',
    ]);
  });

  it('allows a week between the dates and no more', () => {
    const at = (date) =>
      keys({ talks: [talk('t1', 'Example Conf'), talk('t2', 'Example Conf', { date })] });
    expect(at('2099-03-13')).toHaveLength(1);
    expect(at('2099-03-14')).toHaveLength(0);
  });

  it('asks about an undated entry once, against the most alike name', () => {
    const pairs = duplicatePairs({
      talks: [talk('t1', 'Example Conf Oslo', { date: null })],
      events: [
        listed('d1', 'Example Conf Osla', { startDate: '2099-05-01', endDate: '2099-05-01' }),
        listed('d2', 'Example Conf Oslo', { startDate: '2099-09-01', endDate: '2099-09-01' }),
      ],
    });
    expect(pairs.map((pair) => pair.b.id)).toEqual(['d2']);
  });

  it('stops asking about an undated entry once it was kept apart from one', () => {
    const talks = [
      talk('t1', 'Example Conf Oslo', { date: null, notDuplicateOf: ['community-days:d2'] }),
    ];
    expect(keys({ talks, events: [listed('d1', 'Example Conf Osla')] })).toEqual([]);
  });

  it('keeps the entry a calendar file made as the first of two', () => {
    const [pair] = duplicatePairs({
      talks: [talk('t1', 'Example Conf'), talk('ics-1', 'Example Conf')],
    });
    expect([pair.a.id, pair.b.id]).toEqual(['ics-1', 't1']);
  });

  it('holds two directory events to a shared day and the same city', () => {
    const with2 = (over) =>
      keys({ events: [listed('d1', 'Example Day'), listed('d2', 'Example Day', over)] });
    expect(with2({ city: 'exampleville' })).toHaveLength(1);
    expect(with2({ city: 'Elsewhere' })).toHaveLength(0);
    expect(with2({ startDate: '2099-03-07', endDate: '2099-03-07' })).toHaveLength(0);
  });

  it('leaves out Sessionize talks, past ones, dropped and merged events, and pairs kept apart', () => {
    const d1 = listed('d1', 'Example Conf');
    const today = '2099-01-01';
    expect(
      keys({ talks: [talk('t1', 'Example Conf', { sessionizeId: 7 })], events: [d1] })
    ).toEqual([]);
    expect(
      keys({
        talks: [talk('t1', 'Example Conf', { date: '2098-12-31' })],
        events: [listed('d1', 'Example Conf', { startDate: '2099-01-02', endDate: '2099-01-02' })],
        today,
      })
    ).toEqual([]);
    expect(
      keys({
        talks: [talk('t1', 'Example Conf')],
        events: [{ ...d1, note: { status: 'not_going' } }],
      })
    ).toEqual([]);
    const mergedFrom = [{ source: 'community-days', id: 'd1' }];
    expect(keys({ talks: [talk('t1', 'Example Conf', { mergedFrom })], events: [d1] })).toEqual([]);
    const notDuplicateOf = ['community-days:d1'];
    expect(keys({ talks: [talk('t1', 'Example Conf', { notDuplicateOf })], events: [d1] })).toEqual(
      []
    );
    expect(
      keys({
        talks: [
          talk('t1', 'Example Conf'),
          talk('t2', 'Example Conf', { notDuplicateOf: ['talk:t1'] }),
        ],
      })
    ).toEqual([]);
    const events = [d1, listed('d2', 'Example Conf')];
    expect(keys({ events, keptApart: new Set(['community-days:d1|community-days:d2']) })).toEqual(
      []
    );
  });

  it('compares a saved event the directory no longer lists', () => {
    const saved = [
      {
        eventId: 'd9',
        status: 'interested',
        event: { title: 'Example Conf', startDate: '2099-03-06' },
      },
    ];
    expect(keys({ talks: [talk('t1', 'Example Conf')], saved })).toEqual([
      'community-days:d9|talk:t1',
    ]);
  });

  it('reads nothing from a merge list that is not one', () => {
    expect(mergedDirectoryIds([{ mergedFrom: 'd1' }, { mergedFrom: [null] }, null]).size).toBe(0);
  });
});
