/** When a Declined or Not going event comes off the owner's list. */
import { describe, it, expect } from 'vitest';
import { hasLeft, leavesOn, savedAsRow, splitClosed } from './closedEvents';

const CHANGED = '2099-01-01T09:00:00.000Z';
const listed = (status) => ({
  id: 'a',
  callCloses: '2099-01-10',
  note: { status, updatedAt: CHANGED },
});
const mine = (talkStatus, over = {}) => ({
  id: 'manual-b',
  manual: true,
  talkStatus,
  callCloses: '2099-01-10',
  changedAt: CHANGED,
  ...over,
});

describe('the 30 days', () => {
  it('run from the closing day of the call, on every kind of row', () => {
    const saved = savedAsRow({
      eventId: 'c',
      status: 'declined',
      updatedAt: CHANGED,
      event: { title: 'Closed Call Day', callCloses: '2099-01-10' },
    });
    for (const row of [listed('declined'), mine('not_going'), saved]) {
      expect(leavesOn(row)).toBe('2099-02-09');
      expect(hasLeft(row, '2099-02-08')).toBe(false);
      expect(hasLeft(row, '2099-02-09')).toBe(true);
    }
  });

  it('run from the last change when that is later, so a late answer never vanishes at once', () => {
    const row = mine('declined', { changedAt: '2099-03-01T09:00:00.000Z' });
    expect(leavesOn(row)).toBe('2099-03-31');
    expect(hasLeft(row, '2099-03-01')).toBe(false);
  });

  it('are as many as the owner chose, and 0 keeps the event for good', () => {
    const row = mine('declined');
    expect(leavesOn(row, 7)).toBe('2099-01-17');
    expect(hasLeft(row, '2099-01-17', 7)).toBe(true);
    expect(leavesOn(row, 0)).toBeNull();
    expect(splitClosed([row], '2199-01-01', 0)).toEqual({ current: [], closed: [row], left: [] });
  });

  it('never end when no date is known', () => {
    const row = mine('declined', { callCloses: null, changedAt: null });
    expect(leavesOn(row)).toBeNull();
    expect(hasLeft(row, '2199-01-01')).toBe(false);
  });

  it('are only for Declined and Not going, however old the event is', () => {
    const rows = ['idea', 'proposed', 'accepted', 'delivered'].map((status) => mine(status));
    const unmarked = { id: 'n', callCloses: '2020-01-01', note: null };
    const all = [...rows, unmarked, listed('applied')];
    expect(splitClosed(all, '2199-01-01')).toEqual({ current: all, closed: [], left: [] });
  });
});
