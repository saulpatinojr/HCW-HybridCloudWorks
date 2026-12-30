/**
 * Reading a framework record: its parts from any older field or shape, and
 * its scores, which count only with a vendor pillar, a source and a date.
 */
import { describe, it, expect } from 'vitest';
import {
  frameworkPartsOf,
  isDay,
  isWebLink,
  legacyScoreCountOf,
  scoreRowGaps,
  scoreRowsOf,
  sourcedScoresOf,
  vendorPillarsOf,
} from './frameworkShape';

const score = (over = {}) => ({
  pillar: 'security',
  score: 4,
  source: 'https://example.com/source',
  checkedOn: '2026-12-30',
  ...over,
});

describe('frameworkPartsOf', () => {
  it('reads objects, and plain lines as parts with no summary', () => {
    expect(frameworkPartsOf({ frameworkConcepts: [{ label: 'One', summary: 'Text.' }] })).toEqual([
      { id: 'one', label: 'One', summary: 'Text.', details: '', recommendation: '', sources: [] },
    ]);
    expect(frameworkPartsOf({ keyPillars: ['One'] })[0]).toMatchObject({
      label: 'One',
      summary: '',
    });
    expect(frameworkPartsOf({ keyPillars: 'One\nTwo' }).map((part) => part.label)).toEqual([
      'One',
      'Two',
    ]);
  });

  it('takes the first field that holds anything, passing over an empty list', () => {
    const doc = { frameworkConcepts: [], frameworkNodes: [{ title: 'Node' }], keyPillars: ['Old'] };
    expect(frameworkPartsOf(doc).map((part) => part.label)).toEqual(['Node']);
    expect(frameworkPartsOf({})).toEqual([]);
  });
});

describe('scores', () => {
  it('has no rows for the older shape, numbers with no source, and counts them', () => {
    const old = { maturityScores: { Security: 3, Reliability: 3 } };
    expect(scoreRowsOf(old)).toEqual([]);
    expect(legacyScoreCountOf(old)).toBe(2);
    expect(sourcedScoresOf({ ...old, cloudProvider: 'AWS' })).toEqual([]);
    expect(legacyScoreCountOf({ maturityScores: [score()] })).toBe(0);
    expect(legacyScoreCountOf({})).toBe(0);
  });

  it('shows a score that has a vendor pillar, a source and a date', () => {
    const doc = { cloudProvider: 'Aws', maturityScores: [score()] };
    expect(sourcedScoresOf(doc)).toEqual([
      {
        pillar: 'security',
        label: 'Security',
        score: 4,
        source: 'https://example.com/source',
        checkedOn: '2026-12-30',
      },
    ]);
  });

  it.each([
    ['no source', score({ source: '' })],
    ['a source that is not a web link', score({ source: 'trust me' })],
    ['no date', score({ checkedOn: '' })],
    ['a date that does not exist', score({ checkedOn: '2026-02-31' })],
    ['a score of 0', score({ score: 0 })],
    ['a score above the scale', score({ score: 6 })],
    ['a score typed as text', score({ score: '4' })],
    ['a pillar the vendor does not define', score({ pillar: 'sustainability' })],
  ])('does not show a score with %s', (_name, row) => {
    // Azure defines no Sustainability pillar.
    expect(sourcedScoresOf({ cloudProvider: 'Azure', maturityScores: [row] })).toEqual([]);
  });

  it('uses the page provider when the record names none, and shows nothing for a provider with no pillar set', () => {
    expect(sourcedScoresOf({ maturityScores: [score()] }, 'azure')).toHaveLength(1);
    expect(sourcedScoresOf({ maturityScores: [score()] }, 'docker')).toEqual([]);
    expect(vendorPillarsOf('docker')).toEqual([]);
  });

  it('shows one score for a pillar, in the vendor order', () => {
    const doc = {
      cloudProvider: 'Azure',
      maturityScores: [score({ score: 2 }), score({ pillar: 'reliability' }), score({ score: 5 })],
    };
    expect(sourcedScoresOf(doc).map((entry) => [entry.pillar, entry.score])).toEqual([
      ['reliability', 4],
      ['security', 2],
    ]);
  });

  it('says what a row still needs', () => {
    const pillars = vendorPillarsOf('azure');
    expect(scoreRowGaps(score(), pillars)).toEqual([]);
    expect(scoreRowGaps({ pillar: '', score: null, source: '', checkedOn: '' }, pillars)).toEqual([
      'a pillar the vendor defines',
      'a score from 1 to 5',
      'a source link',
      'the date it was checked',
    ]);
  });

  it('knows a day and a web link', () => {
    expect(isDay('2026-12-30')).toBe(true);
    expect(isDay('30/12/2026')).toBe(false);
    expect(isWebLink('https://example.com')).toBe(true);
    expect(isWebLink('javascript:alert(1)')).toBe(false);
  });
});
