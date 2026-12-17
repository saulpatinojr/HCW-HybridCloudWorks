/**
 * What the readiness panel reads from the server's answer beyond the score.
 * Each reader must answer "nothing to show" for the answer the server gives
 * today, which has none of the newer fields. The program here is made up.
 */
import { describe, expect, it } from 'vitest';
import {
  FIELD,
  defaultScoredPeriod,
  scoredPeriodText,
  unfiledMoreCount,
  unfiledRows,
  unverifiedNote,
  verifiedScoreOf,
} from './readinessView';

/** The answer as the live server gives it today, for a page that asked for no period. */
const TODAY = {
  programId: 'program-example',
  period: null,
  unit: 'items',
  requirements: [{ id: 'talks', label: 'Talks', minCount: 2, weight: 1, count: 2, met: true }],
  score: 100,
  explanation: 'One of one requirements met with no date bound.',
  missing: [],
  expiring: [],
};

const PERIOD = { start: '2025-12-18', end: '2026-12-17' };

describe('the field names', () => {
  it('are the ones this page reads, written once', () => {
    expect(FIELD).toEqual({
      verifiedScore: 'verifiedScore',
      unfiled: 'unfiled',
      unfiledMore: 'unfiledMore',
      unfiledReason: 'reason',
      verifiedCount: 'verifiedCount',
      verifiedMet: 'verifiedMet',
      periodIsDefault: 'default',
    });
  });
});

describe('the scored period', () => {
  it('says nothing for today’s answer', () => {
    expect(scoredPeriodText(TODAY, '')).toBe('');
    expect(defaultScoredPeriod(TODAY, '')).toBeNull();
  });

  it('says nothing for a period the page asked for itself, which today’s server already sends back', () => {
    const asked = { ...TODAY, period: { start: '2026-10-01', end: '2026-12-31' } };
    expect(scoredPeriodText(asked, '2026-10-01..2026-12-31')).toBe('');
    // A panel that was not told what the page asked says nothing either.
    expect(scoredPeriodText(asked, undefined)).toBe('');
  });

  it('names the period the server chose when the page asked for none', () => {
    expect(scoredPeriodText({ ...TODAY, period: PERIOD }, '')).toBe(
      'Scored on the last twelve months, 2025-12-18 to 2026-12-17'
    );
  });

  it('names a period the server marks as its default, whatever the page was told', () => {
    const marked = { ...TODAY, period: { ...PERIOD, default: true } };
    expect(defaultScoredPeriod(marked, undefined)).toEqual(PERIOD);
  });

  it('says nothing for a period with a missing or malformed day, or no answer at all', () => {
    expect(scoredPeriodText({ ...TODAY, period: { start: '2025-12-18', end: null } }, '')).toBe('');
    expect(scoredPeriodText({ ...TODAY, period: { start: 'soon', end: 'later' } }, '')).toBe('');
    expect(scoredPeriodText({ ...TODAY, period: 'all' }, '')).toBe('');
    expect(scoredPeriodText(null, '')).toBe('');
  });
});

describe('the verified score', () => {
  it('is null for today’s answer and for anything that is not a number', () => {
    expect(verifiedScoreOf(TODAY)).toBeNull();
    expect(verifiedScoreOf({ ...TODAY, verifiedScore: '50' })).toBeNull();
    expect(verifiedScoreOf({ ...TODAY, verifiedScore: Number.NaN })).toBeNull();
    expect(verifiedScoreOf(undefined)).toBeNull();
  });

  it('is the number the server sent, zero included', () => {
    expect(verifiedScoreOf({ ...TODAY, verifiedScore: 50 })).toBe(50);
    expect(verifiedScoreOf({ ...TODAY, verifiedScore: 0 })).toBe(0);
  });
});

describe('the note under a requirement', () => {
  const [requirement] = TODAY.requirements;

  it('is empty for today’s requirement, which does not say', () => {
    expect(unverifiedNote(requirement)).toBe('');
  });

  it('is empty for a requirement met on verified evidence, and for one that is not met', () => {
    expect(unverifiedNote({ ...requirement, verifiedMet: true, verifiedCount: 2 })).toBe('');
    expect(unverifiedNote({ ...requirement, met: false, verifiedMet: false })).toBe('');
  });

  it('says a requirement is met only with evidence not verified yet, with the verified count when sent', () => {
    expect(unverifiedNote({ ...requirement, verifiedMet: false, verifiedCount: 1 })).toBe(
      'Met only with evidence that is not verified yet. Verified so far: 1 of 2.'
    );
    expect(unverifiedNote({ ...requirement, verifiedMet: false })).toBe(
      'Met only with evidence that is not verified yet.'
    );
  });
});

describe('the rows that count toward no requirement', () => {
  it('are none for today’s answer and for anything that is not a list', () => {
    expect(unfiledRows(TODAY)).toEqual([]);
    expect(unfiledRows({ ...TODAY, unfiled: 'two' })).toEqual([]);
    expect(unfiledRows(null)).toEqual([]);
  });

  it('are read with an id, a title, a day and why, and a row with no id is passed over', () => {
    expect(
      unfiledRows({
        ...TODAY,
        unfiled: [
          { id: 'ev-1', title: ' Example Workshop ', date: '2026-05-04', reason: 'none' },
          { id: 7, title: '', date: 'someday', reason: 'unknown' },
          { id: 'ev-3', title: 'Example Lab', date: '2026-01-01' },
          { id: 'ev-4', title: 'Example Meetup', date: '2026-01-02', reason: 'other' },
          { title: 'No id' },
          null,
        ],
      })
    ).toEqual([
      { id: 'ev-1', title: 'Example Workshop', date: '2026-05-04', reason: 'none' },
      { id: '7', title: 'Untitled', date: '', reason: 'unknown' },
      // No reason, or one this page does not know, reads as "names no requirement".
      { id: 'ev-3', title: 'Example Lab', date: '2026-01-01', reason: 'none' },
      { id: 'ev-4', title: 'Example Meetup', date: '2026-01-02', reason: 'none' },
    ]);
  });

  it('count how many more the server did not list, and nothing for an answer that does not say', () => {
    expect(unfiledMoreCount({ ...TODAY, unfiledMore: 12 })).toBe(12);
    expect(unfiledMoreCount({ ...TODAY, unfiledMore: 0 })).toBe(0);
    expect(unfiledMoreCount({ ...TODAY, unfiledMore: -3 })).toBe(0);
    expect(unfiledMoreCount({ ...TODAY, unfiledMore: '12' })).toBe(0);
    expect(unfiledMoreCount(TODAY)).toBe(0);
    expect(unfiledMoreCount(null)).toBe(0);
  });
});
