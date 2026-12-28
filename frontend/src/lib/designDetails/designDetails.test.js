import { describe, expect, it } from 'vitest';
import { scoreChecklist } from './checklistScore';
import { formatIsoDay } from './isoDay';
import { inDollars, monthlyTotal, roundedTotal, unitPriceInDollars } from './monthlyCost';

const line = (pillar, result) => ({ pillar, result });

describe('scoreChecklist', () => {
  it('is the share of the lines the design meets, a half for partly', () => {
    const { pillars, overall } = scoreChecklist({
      provider: 'azure',
      checklist: [
        line('security', 'met'),
        line('security', 'partly'),
        line('security', 'open'),
        line('reliability', 'met'),
      ],
    });
    // The vendor's order, not the order they were written in.
    expect(pillars.map(({ id, score }) => [id, score])).toEqual([
      ['reliability', 100],
      ['security', 50],
    ]);
    expect(overall).toBe(75);
  });

  it('counts a mark it does not know as nothing', () => {
    const { overall } = scoreChecklist({
      provider: 'azure',
      checklist: [line('security', 'met'), line('security', 'excellent')],
    });
    expect(overall).toBe(50);
  });

  it('is null with no lines, no such provider, or only pillars the vendor does not have', () => {
    expect(scoreChecklist(null)).toBeNull();
    expect(scoreChecklist({ provider: 'azure', checklist: [] })).toBeNull();
    expect(scoreChecklist({ provider: 'nobody', checklist: [line('security', 'met')] })).toBeNull();
    expect(
      scoreChecklist({ provider: 'azure', checklist: [line('sustainability', 'met')] })
    ).toBeNull();
  });
});

describe('the monthly cost', () => {
  const lines = [
    { quantity: 730, unitPrice: 0.36 },
    { quantity: 14600, unitPrice: 0.0144 },
  ];

  it('is added up from its lines, and rounded to the nearest ten for the headline', () => {
    expect(inDollars(monthlyTotal(lines))).toBe('$473.04');
    expect(roundedTotal(lines)).toBe('$470');
  });

  it('keeps the digits of a small price', () => {
    expect(unitPriceInDollars(0.0144)).toBe('$0.0144');
    expect(unitPriceInDollars(4.8)).toBe('$4.80');
  });
});

describe('formatIsoDay', () => {
  it('is the same day everywhere', () => {
    expect(formatIsoDay('2026-12-28')).toBe('December 28, 2026');
  });
});
