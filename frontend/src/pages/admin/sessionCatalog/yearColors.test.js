/**
 * The year box's colours (#2451, owner decision 2026-12-28): exactly the
 * three years the owner has sessions from, each with the colour chosen.
 */
import { describe, expect, it } from 'vitest';
import { YEAR_COLORS, yearColor } from './yearColors';

describe('the year box', () => {
  it('has exactly the three years and their colours', () => {
    expect(Object.fromEntries(Object.entries(YEAR_COLORS).map(([y, c]) => [y, c.name]))).toEqual({
      2025: 'red',
      2026: 'green',
      2027: 'yellow',
    });
  });

  it.each(Object.entries(YEAR_COLORS))('draws %s in the colour it names', (year, { name }) => {
    expect(yearColor(Number(year)).className).toMatch(new RegExp(`\\bbg-${name}-\\d+`));
    expect(yearColor(year)).toBe(YEAR_COLORS[year]);
  });

  it('writes dark words on the yellow box', () => {
    expect(yearColor(2027).className).toContain('text-yellow-950');
  });

  it('has no colour for a year nobody has chosen one for', () => {
    for (const year of [2024, 2028, null, undefined, '', 'toString']) {
      expect(yearColor(year)).toBeNull();
    }
  });
});
