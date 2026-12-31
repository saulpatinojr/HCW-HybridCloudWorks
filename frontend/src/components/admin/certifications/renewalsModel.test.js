/** The certifications that run out: soonest first, in plain words, on a track of twelve months. */
import { describe, expect, it } from 'vitest';
import { endWords, renewalRows, trackAt, trackMonths } from './renewalsModel';

const TODAY = '2027-02-09';

describe('renewalRows', () => {
  it('has only what runs out, soonest first', () => {
    const certs = [
      { id: 'far', name: 'Far', endsOn: '2027-11-30' },
      { id: 'never', name: 'Never', endsOn: '' },
      { id: 'over', name: 'Over', endsOn: '2027-01-01' },
      { id: 'soon', name: 'Soon', endsOn: '2027-02-20' },
    ];
    expect(renewalRows(certs).map(({ id }) => id)).toEqual(['over', 'soon', 'far']);
  });

  it('warns of one that ran out or soon will', () => {
    expect(endWords('2027-01-01', TODAY)).toEqual({ words: 'Ran out January 1, 2027', warn: true });
    expect(endWords('2027-02-20', TODAY)).toEqual({
      words: 'Runs out February 20, 2027',
      warn: true,
    });
    expect(endWords('2027-11-30', TODAY)).toMatchObject({ warn: false });
  });
});

describe('the twelve months', () => {
  it('start with this one, and place a day between 0 and 100', () => {
    expect(trackMonths(TODAY)).toHaveLength(12);
    expect(trackMonths(TODAY)[0].toISOString()).toBe('2027-02-01T00:00:00.000Z');
    expect(trackAt('2027-02-01', TODAY)).toBe(0);
    expect(trackAt('2020-01-01', TODAY)).toBe(0);
    expect(trackAt('2029-01-01', TODAY)).toBe(100);
    expect(Math.round(trackAt('2027-08-02', TODAY))).toBe(50);
  });
});
