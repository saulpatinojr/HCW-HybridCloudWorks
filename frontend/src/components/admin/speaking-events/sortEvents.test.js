/** The order of the rows of Events to apply to, and that every section follows it. */
import { describe, it, expect } from 'vitest';
import { sectionsFor } from './ApplyLists';
import { sortEvents } from './sortEvents';

const TODAY = '2099-01-10';
const ids = (rows) => rows.map((row) => row.id);

describe('sortEvents', () => {
  it('puts open calls first by closing day, then undated ones, then closed and cancelled ones', () => {
    const rows = [
      { id: 'closed-long-ago', callCloses: '2098-01-01' },
      { id: 'cancelled', callCloses: '2099-01-11', cancelled: true },
      { id: 'later', callCloses: '2099-03-01' },
      { id: 'no-date-1', callCloses: null },
      { id: 'today', callCloses: TODAY },
      { id: 'closed-yesterday', callCloses: '2099-01-09' },
      { id: 'no-date-2' },
      { id: 'today-too', callCloses: TODAY },
    ];
    expect(ids(sortEvents(rows, 'close', TODAY))).toEqual([
      'today',
      'today-too',
      'later',
      'no-date-1',
      'no-date-2',
      'cancelled',
      'closed-yesterday',
      'closed-long-ago',
    ]);
  });

  it('puts the soonest event first otherwise, and one with no date last', () => {
    const rows = [
      { id: 'none' },
      { id: 'november', startDate: '2099-11-01' },
      { id: 'march', startDate: '2099-03-01' },
    ];
    expect(ids(sortEvents(rows, 'event', TODAY))).toEqual(['march', 'november', 'none']);
  });
});

describe('the sections of the tab', () => {
  const saved = (eventId, status, startDate, callCloses) => ({
    eventId,
    status,
    updatedAt: `${TODAY}T10:00:00Z`,
    event: { title: eventId, startDate, callCloses },
  });
  const parts = (sort) =>
    sectionsFor({
      events: [],
      saved: [
        saved('s1', 'applied', '2099-11-01', '2099-02-01'),
        saved('s2', 'applied', '2099-03-01', '2099-02-20'),
        saved('d1', 'declined', '2099-11-01', '2099-02-01'),
        saved('d2', 'declined', '2099-03-01', '2099-02-20'),
      ],
      today: TODAY,
      search: '',
      status: 'all',
      sort,
      daysKept: 30,
    });

  it.each([
    ['event', ['s2', 's1'], ['d2', 'd1']],
    ['close', ['s1', 's2'], ['d1', 'd2']],
  ])('are each sorted by %s, saved events included', (sort, kept, closed) => {
    expect(ids(parts(sort).saved)).toEqual(kept);
    expect(ids(parts(sort).closed)).toEqual(closed);
  });
});
