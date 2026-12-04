/**
 * Search Insights' tab list, which the page and the admin shell's Tabs
 * sidebar both read (#1951). Moving it out of lib/searchConsole.js must not
 * move any link: every `?tab=` value still opens the same tab, and the
 * library still passes the same list on.
 */
import { describe, expect, it } from 'vitest';
import * as library from '@/lib/searchConsole';
import { DEFAULT_TAB, MOVED_TABS, TABS, resolveTab } from './tabs';

/**
 * Every `?tab=` value this Page answers, and the tab it opened before the
 * list moved (#1951). Nothing in the repository links a tab of this Page
 * today; the runbook links the bare address, and the old
 * `/admin/search-console` address redirects with its query.
 */
const LINKS = Object.freeze([
  ['performance', 'performance'],
  ['indexing', 'indexing'],
  ['sitemaps', 'sitemaps'],
  ['pages', 'indexing'],
  ['coverage', 'indexing'],
  ['inspection', 'indexing'],
  ['traffic', 'performance'],
  ['queries', 'performance'],
  ['sitemap', 'sitemaps'],
  [null, 'performance'],
]);

describe('the Search Insights tab list', () => {
  it('keeps every tab, in order, with its id and label', () => {
    expect(TABS.map((tab) => [tab.id, tab.label])).toEqual([
      ['performance', 'Performance'],
      ['indexing', 'Indexing'],
      ['sitemaps', 'Sitemaps'],
    ]);
    expect(Object.isFrozen(TABS)).toBe(true);
  });

  it.each(LINKS)('lands `?tab=%s` on %s, as before', (requested, lands) => {
    expect(resolveTab(requested)).toBe(lands);
  });

  it('lands an unknown, empty or prototype-named value on Performance', () => {
    for (const requested of ['nope', '', undefined, 'constructor', '__proto__', 'toString']) {
      expect(resolveTab(requested), String(requested)).toBe(DEFAULT_TAB);
    }
    expect(DEFAULT_TAB).toBe('performance');
  });

  it('is the same list lib/searchConsole.js passes on, not a copy', () => {
    expect(library.TABS).toBe(TABS);
    expect(library.MOVED_TABS).toBe(MOVED_TABS);
    expect(library.resolveTab).toBe(resolveTab);
    expect(library.DEFAULT_TAB).toBe(DEFAULT_TAB);
  });
});
