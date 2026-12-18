/**
 * The Events store (#2228): which ids it accepts, the span each event carries
 * for the Calendar, and the Calendar's read being bounded to its window.
 * Every value is made up.
 */
import { describe, expect, it, vi } from 'vitest';
import { PER_SOURCE_LIMIT } from '../calendar/items.js';
import {
  CALENDAR_FIELDS,
  EVENT_DOC_TYPE,
  EVENT_ID_PREFIX,
  eventSpan,
  isEventId,
  listEventsInWindow,
  readEventDoc,
} from './store.js';

const UUID = '00000000-0000-0000-0000-0000000000ab';
const ID = `${EVENT_ID_PREFIX}${UUID}`;

describe('isEventId', () => {
  it('accepts exactly the prefix and one lower-case UUID', () => {
    expect(isEventId(ID)).toBe(true);
  });

  it('refuses anything before, after or instead of the whole UUID', () => {
    for (const bad of [
      `${ID}evil`,
      `${ID}0`,
      `${ID}\n`,
      `${ID}/x`,
      `${ID} `,
      ` ${ID}`,
      `x${ID}`,
      `${EVENT_ID_PREFIX}${UUID.toUpperCase()}`,
      `${EVENT_ID_PREFIX}${UUID.slice(0, -1)}`,
      EVENT_ID_PREFIX,
      UUID,
      '',
      null,
      42,
    ]) {
      expect(isEventId(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('a refused id never reaches the store', async () => {
    const store = { readDoc: vi.fn() };
    expect(await readEventDoc(store, `${ID}evil`)).toBeNull();
    expect(store.readDoc).not.toHaveBeenCalled();
  });
});

describe('eventSpan', () => {
  it('runs from the earliest to the latest day of the event, its dates, price windows and trip', () => {
    const span = eventSpan(
      {
        startDate: '2031-05-12',
        endDate: '2031-05-14',
        keyDates: [{ label: 'Registration closes', date: '2031-04-30' }],
        priceWindows: [{ label: 'Early', amount: 100, endsOn: '2031-02-01' }, { label: 'Late', amount: 200 }],
      },
      [{ id: 'trip-1', date: '2031-05-20' }]
    );
    expect(span).toEqual({ spanFirst: '2031-02-01', spanLast: '2031-05-20' });
  });

  it('is null at both ends when the event holds no day', () => {
    expect(eventSpan({}, [])).toEqual({ spanFirst: null, spanLast: null });
  });
});

describe('listEventsInWindow', () => {
  const FROM = new Date('2031-05-01T00:00:00.000Z');
  const TO = new Date('2031-06-01T00:00:00.000Z');

  it('asks only for events whose span overlaps the window, Calendar fields only, at most the source limit', async () => {
    const store = { queryDocs: vi.fn(async () => []) };
    await listEventsInWindow(store, { from: FROM, to: TO });
    const [container, query, params, options] = store.queryDocs.mock.calls[0];
    expect(container).toBe('admin_config');
    expect(query).toContain(`SELECT TOP ${PER_SOURCE_LIMIT} `);
    expect(query).toContain('c.spanFirst < @toDay AND c.spanLast >= @fromDay');
    expect(query).not.toContain('*');
    // The two lists give only the parts a Calendar item uses: no price, no trip notes or link.
    expect(query).not.toMatch(/c\.(priceWindows|tripItems)\s*(,|FROM)/);
    expect(query).toContain('ARRAY(SELECT VALUE { label: x.label, endsOn: x.endsOn } FROM x IN c.priceWindows) AS priceWindows');
    expect(query).toContain(
      'ARRAY(SELECT VALUE { id: x.id, title: x.title, date: x.date, time: x.time, type: x.type } FROM x IN c.tripItems) AS tripItems'
    );
    for (const part of ['amount', 'notes', 'url']) expect(query).not.toContain(`x.${part}`);
    for (const field of ['costs', 'payer', 'notes', 'reimbursementNotes', 'approval', 'venueAddress']) {
      expect(CALENDAR_FIELDS).not.toContain(field);
      expect(query).not.toContain(`c.${field}`);
    }
    expect(Object.fromEntries(params.map((p) => [p.name, p.value]))).toMatchObject({
      '@type': EVENT_DOC_TYPE,
      '@fromDay': '2031-05-01',
      '@toDay': '2031-06-02',
    });
    expect(options).toMatchObject({ partitionKey: 'admin_config' });
  });

  it('keeps only rows that are events with ids this code made', async () => {
    const store = {
      queryDocs: vi.fn(async () => [
        { id: ID, docType: EVENT_DOC_TYPE },
        { id: `${ID}evil`, docType: EVENT_DOC_TYPE },
        { id: ID, docType: 'something_else' },
      ]),
    };
    expect(await listEventsInWindow(store, { from: FROM, to: TO })).toEqual([{ id: ID, docType: EVENT_DOC_TYPE }]);
  });
});
