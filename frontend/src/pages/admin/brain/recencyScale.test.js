import { describe, expect, it } from 'vitest';
import {
  RECENCY_STOPS,
  UNDATED_COLOR,
  itemStamp,
  recencyRange,
  nodeRecency,
  recencyColor,
  formatDay,
  formatStamp,
} from './recencyScale';

describe('recency scale', () => {
  it('takes the first date that parses, preferring updatedAt', () => {
    expect(
      itemStamp({ updatedAt: '2026-03-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z' })
    ).toBe(Date.parse('2026-03-01T00:00:00Z'));
    expect(itemStamp({ datedAt: '2026-02-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z' })).toBe(
      Date.parse('2026-02-01T00:00:00Z')
    );
    expect(itemStamp({ createdAt: 'not a date' })).toBeNull();
    expect(itemStamp({})).toBeNull();
    expect(itemStamp(null)).toBeNull();
  });

  it('spans the loaded items and stays null when nothing is dated', () => {
    expect(recencyRange([])).toBeNull();
    expect(recencyRange([{ title: 'no date' }])).toBeNull();
    const range = recencyRange([
      { updatedAt: '2026-01-05T00:00:00Z' },
      { updatedAt: '2026-09-16T00:00:00Z' },
      { title: 'no date' },
    ]);
    expect(range).toEqual({
      min: Date.parse('2026-01-05T00:00:00Z'),
      max: Date.parse('2026-09-16T00:00:00Z'),
    });
  });

  it('places items on the scale, mid-scale for a one-day span and null when undated', () => {
    const range = { min: 0, max: 100 };
    expect(nodeRecency({ updatedAt: '1970-01-01T00:00:00Z' }, range)).toBe(0);
    expect(nodeRecency({ updatedAt: '1970-01-01T00:00:00.100Z' }, range)).toBe(1);
    expect(nodeRecency({ title: 'undated' }, range)).toBeNull();
    expect(nodeRecency({ updatedAt: '2026-01-05T00:00:00Z' }, null)).toBeNull();
    const sameDay = { min: 10, max: 10 };
    expect(nodeRecency({ updatedAt: '2026-01-05T00:00:00Z' }, sameDay)).toBe(0.5);
  });

  it('mixes the stops linearly and clamps out-of-range positions', () => {
    expect(recencyColor(0)).toBe(RECENCY_STOPS[0]);
    expect(recencyColor(1)).toBe(RECENCY_STOPS.at(-1));
    expect(recencyColor(-1)).toBe(RECENCY_STOPS[0]);
    expect(recencyColor(2)).toBe(RECENCY_STOPS.at(-1));
    expect(recencyColor(NaN)).toBe(RECENCY_STOPS[0]);
    // A quarter of the way between the first two stops is their channel average.
    const [a, b] = [RECENCY_STOPS[0], RECENCY_STOPS[1]].map((hex) =>
      [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    );
    const quarter = 0.5 / (RECENCY_STOPS.length - 1);
    const mid = recencyColor(quarter)
      .slice(1)
      .match(/../g)
      .map((part) => parseInt(part, 16));
    expect(mid).toEqual([0, 1, 2].map((i) => Math.round((a[i] + b[i]) / 2)));
    expect(UNDATED_COLOR).toMatch(/^#[\da-f]{6}$/i);
  });

  it('formats the legend days and the fact-card stamps in UTC', () => {
    expect(formatDay('2026-09-16T23:46:00Z')).toBe('2026-09-16');
    expect(formatDay(Date.parse('2026-01-05T00:00:00Z'))).toBe('2026-01-05');
    expect(formatDay('')).toBe('');
    expect(formatStamp('2026-02-02T23:46:00Z')).toBe('2026-02-02 23:46');
    expect(formatStamp('nonsense')).toBe('');
  });
});
