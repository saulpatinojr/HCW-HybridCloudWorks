// @vitest-environment node
/**
 * Which list the Certifications page shows once it has read one in the
 * browser, given the cut-down list it was built with.
 */
import { describe, expect, it } from 'vitest';
import { CERTIFICATIONS_SNAPSHOT_KEY, listToShow } from './certificationsPage';

const built = { publishedAt: '2026-12-26', items: [{ id: 'a' }] };
const row = [{ id: 'a', evidence: [{ type: 'link' }] }];

describe('listToShow', () => {
  it('takes the list that was read when it is from the same day or later', () => {
    const sameDay = { publishedAt: '2026-12-26T05:01:07.538Z', items: row };
    expect(listToShow(built, sameDay)).toBe(sameDay);
    // Even at the very start of the day, where the two stamps are equal.
    const midnight = { publishedAt: '2026-12-26T00:00:00.000Z', items: row };
    expect(listToShow(built, midnight)).toBe(midnight);
    const later = { generatedAt: '2027-01-02T00:00:00.000Z', items: row };
    expect(listToShow(built, later)).toBe(later);
  });

  it('keeps the list the page was built with when what was read is older or empty', () => {
    expect(listToShow(built, { publishedAt: '2026-12-01T00:00:00.000Z', items: row })).toBe(built);
    expect(listToShow(built, { publishedAt: '2027-01-01', items: [] })).toBe(built);
    expect(listToShow(built, null)).toBe(built);
  });

  it('shows what was read on a page that was built without a list', () => {
    const read = { items: row };
    expect(listToShow(undefined, read)).toBe(read);
    expect(listToShow({ items: [] }, read)).toBe(read);
    expect(listToShow(undefined, null)).toBeNull();
  });

  it('names the key the build hands the list over under', () => {
    expect(CERTIFICATIONS_SNAPSHOT_KEY).toBe('certifications:snapshot');
  });
});
