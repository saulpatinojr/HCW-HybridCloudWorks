/**
 * The tab registry joins each Page's own tab list to its nav id. These tests
 * hold it to the nav registry, and to the label length the admin design
 * system asks for (docs/standards/admin-design-system.md).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NAV_GROUPS, NAV_ITEMS, navItemById, navItemFor } from './adminNav';
import { PAGES_WITH_TABS, activeTabForPage, pageHasTabs, tabsForPage } from './adminTabs';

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

  /**
   * Which Page each admin page file is, read from App.jsx's routes: the
   * lazily loaded component's file, the route it is drawn on, and the nav
   * registry's Page for that route. Read as text, so no page is loaded.
   */
  const pagesFolder = path.join(here, '../pages/admin');
  const pageIdsByFile = () => {
    const app = fs.readFileSync(path.join(here, '../App.jsx'), 'utf8');
    const fileOf = new Map(
      [
        ...app.matchAll(/const (\w+) = lazyPage\(\(\) => import\('@\/pages\/admin\/(\w+)'\)\)/g),
      ].map((match) => [match[1], `${match[2]}.jsx`])
    );
    const ids = new Map();
    // Any spacing or line breaks inside the Route, so a wrapped one still reads.
    for (const match of app.matchAll(/<Route\s+path="([^"]+)"\s+element=\{\s*<(\w+)\s*\/>\s*\}/g)) {
      const file = fileOf.get(match[2]);
      const item = file ? navItemFor(`/admin/${match[1]}`) : null;
      if (item && !ids.has(file)) ids.set(file, item.id);
    }
    return ids;
  };

  it('lists every Page whose page file draws a tab bar, so none is left out', () => {
    // A page file that draws HubTabs has Tabs; the shell must list them, or
    // the Page keeps a tab bar on the desktop that no other Page has. The
    // last three to move were Platform Settings, Newsletter Hub and Search
    // Insights (#1951).
    const ids = pageIdsByFile();
    const withTabBar = fs
      .readdirSync(pagesFolder)
      .filter((name) => name.endsWith('Page.jsx'))
      .filter((name) => /<HubTabs/.test(fs.readFileSync(path.join(pagesFolder, name), 'utf8')));
    // If this stops finding them, the loop below would pass by reading nothing.
    expect(withTabBar).toEqual(
      expect.arrayContaining([
        'PlatformSettingsPage.jsx',
        'MailingListPage.jsx',
        'SearchConsolePage.jsx',
      ])
    );
    for (const file of withTabBar) {
      expect(ids.get(file), `${file} has no route in App.jsx`).toBeTypeOf('string');
      expect(pageHasTabs(ids.get(file)), `${file} (${ids.get(file)})`).toBe(true);
    }
    expect(PAGES_WITH_TABS.length).toBe(withTabBar.length);
  });

  it('reads Pages from App.jsx the way it writes them', () => {
    const ids = pageIdsByFile();
    expect(ids.get('PlatformSettingsPage.jsx')).toBe('platform-settings');
    expect(ids.get('MailingListPage.jsx')).toBe('newsletter-hub');
    expect(ids.get('SearchConsolePage.jsx')).toBe('search-insights');
    expect(ids.get('SocialHubPage.jsx')).toBe('social-hub');
  });

  it('keeps every tab list the shell imports free of page code', () => {
    // A tabs.js that imported a page or a screen would pull it into the
    // bundle every admin Page loads, which is why the lists live apart.
    const registry = fs.readFileSync(path.join(here, 'adminTabs.js'), 'utf8');
    const files = [...registry.matchAll(/from '@\/([^']+\/tabs)'/g)].map((match) =>
      path.join(here, '..', `${match[1]}.js`)
    );
    expect(files.length).toBe(PAGES_WITH_TABS.length);
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      // `import … from`, `export … from` and `import('…')` all pull code in.
      const specs = [
        ...source.matchAll(/^(?:import|export) [^;]*? from '([^']+)';/gm),
        ...source.matchAll(/\bimport\(\s*'([^']+)'\s*\)/g),
      ];
      for (const [, spec] of specs) {
        expect(spec, `${file} imports ${spec}`).not.toMatch(/Page$|\.jsx$/);
        const base = spec.startsWith('@/')
          ? path.join(here, '..', spec.slice(2))
          : path.join(path.dirname(file), spec);
        expect(fs.existsSync(`${base}.jsx`), `${file} imports a component, ${spec}`).toBe(false);
      }
    }
  });

  it('lists the last three Pages with the tab ids their links already use', () => {
    expect(tabsForPage('platform-settings').map((tab) => tab.id)).toEqual([
      'index',
      'platform',
      'content',
      'taxonomy',
      'social',
      'audio',
      'reminders',
      'schedules',
      'history',
    ]);
    expect(tabsForPage('newsletter-hub').map((tab) => tab.id)).toEqual([
      'newsletter',
      'drafts',
      'published',
      'audience',
      'settings',
    ]);
    expect(tabsForPage('search-insights').map((tab) => tab.id)).toEqual([
      'performance',
      'indexing',
      'sitemaps',
    ]);
    // The sidebar marks the tab an old address lands on, as the page does.
    expect(activeTabForPage('platform-settings', null)).toBe('index');
    expect(activeTabForPage('newsletter-hub', 'connection')).toBe('settings');
    expect(activeTabForPage('search-insights', 'queries')).toBe('performance');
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
