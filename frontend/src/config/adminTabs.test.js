/**
 * The tab registry joins each Page's own tab list to its nav id. These tests
 * hold it to the nav registry, and to the label length the admin design
 * system asks for (docs/standards/admin-design-system.md).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NAV_GROUPS, NAV_ITEMS, navItemById } from './adminNav';
import {
  PAGES_WITH_TABS,
  activeTabForPage,
  pageHasTabs,
  tabSearch,
  tabsForPage,
} from './adminTabs';

const here = path.dirname(fileURLToPath(import.meta.url));
const words = (label) =>
  String(label)
    .trim()
    .split(/\s+/)
    .filter((word) => word !== '&');

describe('the tab registry', () => {
  it('lists only Pages the nav registry names', () => {
    for (const id of PAGES_WITH_TABS) expect(navItemById(id), id).not.toBeNull();
  });

  it('gives every listed Page at least two tabs, each with an id and a label', () => {
    for (const id of PAGES_WITH_TABS) {
      const tabs = tabsForPage(id);
      expect(tabs.length, id).toBeGreaterThanOrEqual(2);
      for (const tab of tabs) {
        expect(tab.id, id).toBeTypeOf('string');
        expect(String(tab.label).length, `${id}/${tab.id}`).toBeGreaterThan(0);
      }
      expect(new Set(tabs.map((tab) => tab.id)).size, id).toBe(tabs.length);
    }
  });

  it('lands a missing or unknown `?tab=` on one of the Page’s own tabs', () => {
    for (const id of PAGES_WITH_TABS) {
      const ids = tabsForPage(id).map((tab) => tab.id);
      for (const requested of [null, undefined, '', 'nope', 'constructor']) {
        expect(ids, `${id} ${requested}`).toContain(activeTabForPage(id, requested));
      }
      expect(activeTabForPage(id, ids.at(-1))).toBe(ids.at(-1));
    }
  });

  it('answers a Page without tabs with nothing, never an error', () => {
    for (const id of ['drafts', 'dashboard', 'nope', '', undefined, null, 'constructor']) {
      expect(pageHasTabs(id)).toBe(false);
      expect(tabsForPage(id)).toEqual([]);
      expect(activeTabForPage(id, 'overview')).toBeNull();
    }
  });

  it('names the Pages whose tab list still lives in the page module', () => {
    // Each keeps its in-page tab bar until its list moves into a tabs.js the
    // shell can import without loading the page. When one moves, add it to
    // the registry and take it off this list.
    const inPage = ['PlatformSettingsPage.jsx', 'MailingListPage.jsx', 'SearchConsolePage.jsx'];
    for (const file of inPage) {
      const source = fs.readFileSync(path.join(here, '../pages/admin', file), 'utf8');
      expect(source, file).toMatch(/<HubTabs/);
    }
    for (const id of ['platform-settings', 'newsletter-hub', 'search-console']) {
      expect(navItemById(id), id).not.toBeNull();
      expect(pageHasTabs(id), id).toBe(false);
    }
  });
});

describe('tabSearch', () => {
  it('sets the tab and keeps the Page’s other parameters', () => {
    expect(tabSearch('', 'dns')).toBe('?tab=dns');
    expect(tabSearch('?zone=lab&tab=overview', 'dns')).toBe('?zone=lab&tab=dns');
  });

  it('encodes the value rather than pasting it into the query string', () => {
    expect(tabSearch('', 'a b&c')).toBe('?tab=a+b%26c');
  });
});

describe('label length (admin design system)', () => {
  it('keeps every Blade, Page and Tab label to three words at most', () => {
    const labels = [
      ...NAV_GROUPS.map((group) => group.label),
      ...NAV_ITEMS.map((item) => item.label),
      ...PAGES_WITH_TABS.flatMap((id) => tabsForPage(id).map((tab) => tab.label)),
    ];
    for (const label of labels) expect(words(label).length, label).toBeLessThanOrEqual(3);
  });

  it('gives every Blade an icon for the rail', () => {
    for (const group of NAV_GROUPS) expect(group.icon, group.label).toBeTypeOf('object');
  });
});
