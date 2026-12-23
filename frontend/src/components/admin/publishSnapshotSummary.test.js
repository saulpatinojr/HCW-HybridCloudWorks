/** The line the Publish snapshot button shows after a publish. */
import { describe, expect, it } from 'vitest';
import { publishSummary } from './publishSnapshotSummary';

const base = { certifications: 12, speakerevents: 18 };

describe('publishSummary', () => {
  it('reads as it always did for an answer with no held-back count', () => {
    expect(publishSummary(base)).toBe('Certifications: 12 · Events: 18');
    expect(publishSummary({ ...base, legacyBadges: { repointed: 3, missing: ['a', 'b'] } })).toBe(
      'Certifications: 12 · Events: 18 · Badges re-pointed: 3 · still missing: 2'
    );
    expect(publishSummary({ ...base, legacyBadges: { repointed: 0, missing: [] } })).toBe(
      'Certifications: 12 · Events: 18 · Badges re-pointed: 0'
    );
  });

  it('says how many talks were held back by their status, once the server sends it', () => {
    expect(publishSummary({ ...base, heldBackByStatus: { speakerevents: 2 } })).toBe(
      'Certifications: 12 · Events: 18 · Not published (marked idea, proposed, declined or not going): 2 talks'
    );
    expect(publishSummary({ ...base, heldBackByStatus: { speakerevents: 1 } })).toContain(
      'not going): 1 talk'
    );
  });

  it.each([0, -1, 1.5, '2', null, undefined])('adds nothing for a count of %j', (value) => {
    expect(publishSummary({ ...base, heldBackByStatus: { speakerevents: value } })).toBe(
      'Certifications: 12 · Events: 18'
    );
    expect(publishSummary({ ...base, heldBackByStatus: value })).toBe(
      'Certifications: 12 · Events: 18'
    );
  });
});
