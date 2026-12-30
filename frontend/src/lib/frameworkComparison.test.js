// @vitest-environment node
/**
 * The Frameworks page's rows (lib/frameworkComparison.js): they come from
 * the pillar file alone, a set is shown only with its source and the day it
 * was checked, and with nothing to show the page is not built.
 */
import { describe, expect, it } from 'vitest';
import { WELL_ARCHITECTED } from '@/config/wellArchitectedPillars';
import {
  FRAMEWORKS_COMPARE_PATH,
  comparedFrameworks,
  comparisonRoutes,
} from './frameworkComparison';

// Made-up sets, in the pillar file's shape.
const example = (over = {}) => ({
  provider: 'azure',
  frameworkName: 'Example Framework',
  frameworkUrl: 'https://example.com/framework',
  sourceUrl: 'https://example.com/framework/pillars',
  checkedOn: '2026-12-30',
  pillars: [
    { id: 'one', label: 'One', docUrl: 'https://example.com/framework/one' },
    { id: 'two', label: 'Two', docUrl: 'https://example.com/framework/two' },
  ],
  ...over,
});

describe('the sets the Frameworks page shows', () => {
  it('are the three clouds’ sets from the pillar file, word for word', () => {
    const shown = comparedFrameworks();
    expect(shown.map((set) => set.provider).sort()).toEqual(['aws', 'azure', 'gcp']);
    for (const set of shown) {
      const filed = WELL_ARCHITECTED[set.provider];
      expect(set.frameworkName).toBe(filed.frameworkName);
      expect(set.frameworkUrl).toBe(filed.frameworkUrl);
      expect(set.sourceUrl).toBe(filed.sourceUrl);
      expect(set.checkedOn).toBe(filed.checkedOn);
      // The vendor's own order and wording: nothing is sorted or renamed.
      expect(set.pillars).toEqual(filed.pillars);
    }
  });

  it('come in the order the site lists its providers', () => {
    expect(comparedFrameworks().map((set) => set.provider)).toEqual(['azure', 'aws', 'gcp']);
    const shown = comparedFrameworks({
      gcp: example({ provider: 'gcp' }),
      azure: example(),
    });
    expect(shown.map((set) => set.provider)).toEqual(['azure', 'gcp']);
  });

  it.each([
    ['no source address', { sourceUrl: '' }],
    ['a source that is not a web address', { sourceUrl: 'the vendor’s site' }],
    ['no date', { checkedOn: undefined }],
    ['a date in another shape', { checkedOn: '30/12/2026' }],
    ['a day that does not exist', { checkedOn: '2026-02-31' }],
    ['no pillars', { pillars: [] }],
    ['no name', { frameworkName: '  ' }],
  ])('leave out a set with %s', (_why, over) => {
    expect(comparedFrameworks({ azure: example(over) })).toEqual([]);
    // The others are still shown.
    const shown = comparedFrameworks({ azure: example(over), aws: example({ provider: 'aws' }) });
    expect(shown.map((set) => set.provider)).toEqual(['aws']);
  });

  it('show a pillar with no address as its name alone, and leave out one with no name', () => {
    const [set] = comparedFrameworks({
      azure: example({
        pillars: [
          { id: 'one', label: 'One', docUrl: 'not a link' },
          { id: 'two', label: '' },
          null,
        ],
      }),
    });
    expect(set.pillars).toEqual([{ id: 'one', label: 'One', docUrl: '' }]);
  });
});

describe('the page in the build', () => {
  it('is built while the pillar file has a sourced set', () => {
    expect(comparisonRoutes()).toEqual([FRAMEWORKS_COMPARE_PATH]);
    expect(comparisonRoutes({ azure: example() })).toEqual(['/frameworks']);
  });

  it('is not built from an empty file, or from one with no sourced set', () => {
    expect(comparisonRoutes({})).toEqual([]);
    expect(comparisonRoutes(null)).toEqual([]);
    expect(comparisonRoutes({ azure: example({ sourceUrl: '' }) })).toEqual([]);
  });
});
