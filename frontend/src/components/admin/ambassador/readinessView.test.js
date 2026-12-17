/**
 * What the readiness panel reads from the server's answer beyond the score.
 * Each reader must answer "nothing to show" for the answer the server gives
 * today, which has none of the newer fields. The program here is made up.
 */
import { describe, expect, it } from 'vitest';
import { LINK_PARAMS } from '@/lib/itemLinks';
import {
  FIELD,
  defaultScoredPeriod,
  evidenceRowHref,
  scoredPeriodText,
  unfiledRows,
  unverifiedNote,
  verifiedScoreOf,
} from './readinessView';
import { resolveTab } from './tabs';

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

describe('the rows that name no requirement', () => {
  it('are none for today’s answer and for anything that is not a list', () => {
    expect(unfiledRows(TODAY)).toEqual([]);
    expect(unfiledRows({ ...TODAY, unfiled: 'two' })).toEqual([]);
    expect(unfiledRows(null)).toEqual([]);
  });

  it('are read with an id, a title and a day, and a row with no id is passed over', () => {
    expect(
      unfiledRows({
        ...TODAY,
        unfiled: [
          { id: 'ev-1', title: ' Example Workshop ', date: '2026-05-04' },
          { id: 7, title: '', date: 'someday' },
          { title: 'No id' },
          null,
        ],
      })
    ).toEqual([
      { id: 'ev-1', title: 'Example Workshop', date: '2026-05-04' },
      { id: '7', title: 'Untitled', date: '' },
    ]);
  });
});

describe('the link to one evidence row', () => {
  it('opens the Evidence tab with the row named by the parameter the cards read', () => {
    const href = evidenceRowHref('ev 1');
    const url = new URL(href, 'https://example.com');
    expect(url.pathname).toBe('/admin/ambassador');
    expect(resolveTab(url.searchParams.get('tab'))).toBe('evidence');
    expect(url.searchParams.get(LINK_PARAMS.evidence)).toBe('ev 1');
  });
});
