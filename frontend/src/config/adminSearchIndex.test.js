import { describe, it, expect } from 'vitest';
import { NAV_ITEMS, navItemById, visibleNavFor } from './adminNav';
import {
  ALL_SETTING_ENTRIES,
  PAGE_TABS,
  SETTING_ENTRIES,
  TAB_ENTRIES,
  UNPLACED_TAB_FOLDERS,
  entryPlace,
  filterEntries,
  findEntries,
  searchEntriesFor,
} from './adminSearchIndex';
import { SETTINGS_INDEX } from '@/components/admin/platform-settings/settingsIndex';

/**
 * Every `tabs.js` in the portal, found the way the tab-label test in
 * adminNav.test.js finds them: by looking, not from a list of names. The
 * index must hold every one of them.
 */
const TAB_FILES = Object.entries(
  import.meta.glob(['../components/admin/*/tabs.js', '../pages/admin/*/tabs.js'], { eager: true })
).map(([file, module]) => ({ folder: file.split('/').at(-2), tabs: module.TABS }));

/** The Pages `role` is shown, flat. */
const pagesFor = (role, capabilities) =>
  visibleNavFor(role, capabilities).flatMap((group) => group.items);

/** What a search for `query` finds for `role`, as "kind: name @ place". */
const found = (query, role = 'super_admin') =>
  filterEntries(query, searchEntriesFor(pagesFor(role), role)).map(
    (entry) => `${entry.kind}: ${entry.label} @ ${entryPlace(entry)}`
  );

describe('the Tab index', () => {
  it('places every tabs.js on a Page', () => {
    // A new Page's tabs.js is placed by a `…_PATH` it exports that is the
    // Page's route, or by a folder named for the Page's id.
    expect(UNPLACED_TAB_FOLDERS).toEqual([]);
    expect(TAB_FILES.length).toBeGreaterThan(15);
    expect(PAGE_TABS.map((entry) => entry.folder).sort()).toEqual(
      TAB_FILES.map((file) => file.folder).sort()
    );
  });

  it('holds every Tab of every Page, so a Tab added to a tabs.js is found with no second list', () => {
    for (const file of TAB_FILES) {
      const indexed = PAGE_TABS.find((entry) => entry.folder === file.folder);
      expect(
        indexed.tabs.map((tab) => [tab.id, tab.label]),
        file.folder
      ).toEqual(file.tabs.map((tab) => [tab.id, tab.label]));
    }
    expect(TAB_ENTRIES).toHaveLength(TAB_FILES.reduce((sum, file) => sum + file.tabs.length, 0));
  });

  it('puts no two tabs.js on one Page', () => {
    const pages = PAGE_TABS.map((entry) => entry.page.id);
    expect(new Set(pages).size).toBe(pages.length);
  });

  it('places the folders that keep an older name on the Page they belong to', () => {
    const pageOf = (folder) => PAGE_TABS.find((entry) => entry.folder === folder).page.id;
    expect(pageOf('cloudflare')).toBe('networking');
    expect(pageOf('linkie')).toBe('link-hub');
    expect(pageOf('search-console')).toBe('search-insights');
    expect(pageOf('newsletter')).toBe('newsletter-hub');
    expect(pageOf('social')).toBe('social-hub');
    expect(pageOf('speaking-events')).toBe('speaking');
    expect(pageOf('health')).toBe('health');
  });

  it('gives every Tab an address on its own Page that names the Tab', () => {
    for (const { page, tabs } of PAGE_TABS) {
      for (const tab of tabs) {
        const [route, query] = tab.to.split('?');
        expect(route, `${page.label}: ${tab.label}`).toBe(page.to);
        expect(new URLSearchParams(query).get('tab'), `${page.label}: ${tab.label}`).toBe(tab.id);
      }
    }
  });
});

describe('the settings in the search', () => {
  it('finds a Page for every row of the settings index', () => {
    expect(ALL_SETTING_ENTRIES).toHaveLength(SETTINGS_INDEX.length);
    for (const entry of ALL_SETTING_ENTRIES) {
      expect(entry.page, entry.label).not.toBeNull();
    }
  });

  it('finds a real Tab for every row that names one', () => {
    for (const entry of ALL_SETTING_ENTRIES.filter((e) => e.tabId)) {
      expect(entry.tabLabel, `${entry.label} names ?tab=${entry.tabId}`).not.toBe('');
    }
  });

  it('names a Tab on every row whose Page has Tabs, so no row opens a Page on the wrong Tab', () => {
    const withTabs = new Set(PAGE_TABS.map((entry) => entry.page));
    // The record every connection test writes is not edited on any one Tab.
    const NO_ONE_TAB = ['integration-status'];
    for (const entry of ALL_SETTING_ENTRIES.filter((e) => withTabs.has(e.page))) {
      if (NO_ONE_TAB.includes(entry.id.replace('setting-', ''))) continue;
      expect(entry.tabId, entry.label).not.toBe('');
    }
  });

  it('says the Tab as it is called today, read from the address and not from the row’s sentence', () => {
    const mcp = ALL_SETTING_ENTRIES.find((entry) => entry.id === 'setting-mcp-servers');
    expect(entryPlace(mcp)).toBe('AI engine → MCP servers');
    expect(mcp.to).toBe('/admin/ai-engine?tab=mcp');
  });

  it('leaves out a row that is only its Tab’s own name, which the Tab already answers', () => {
    for (const entry of SETTING_ENTRIES) expect(entry.label).not.toBe(entry.tabLabel);
  });

  it('finds the alert settings by what they are called, before and since they shared a Tab', () => {
    const tab = 'tab: Alerts and reminders @ Platform settings → Alerts and reminders';
    expect(found('reminders')).toEqual([
      tab,
      'setting: Reminders @ Platform settings → Alerts and reminders',
    ]);
    expect(found('alert settings')).toEqual([
      tab,
      'setting: Cost alert settings @ Platform settings → Alerts and reminders',
    ]);
  });
});

describe('searching Tabs and settings by name', () => {
  it('finds nothing until two characters are typed, the content search’s own floor', () => {
    expect(filterEntries('', TAB_ENTRIES)).toEqual([]);
    expect(filterEntries('   ', TAB_ENTRIES)).toEqual([]);
    // One letter, padded or not, would match most of the list.
    expect(filterEntries('d', TAB_ENTRIES)).toEqual([]);
    expect(filterEntries('  d  ', TAB_ENTRIES)).toEqual([]);
    expect(filterEntries('dn', TAB_ENTRIES).map((entry) => entry.label)).toEqual(['DNS']);
  });

  it('hands the palette each match with the place it is on', () => {
    expect(
      findEntries('dns', pagesFor('super_admin'), 'super_admin').map((e) => [e.label, e.place])
    ).toEqual([['DNS', 'Networking → DNS']]);
    expect(findEntries('dns', pagesFor('viewer'), 'viewer')).toEqual([]);
  });

  it('finds a Tab by its name, with the Page it is on', () => {
    expect(found('dns')).toEqual(['tab: DNS @ Networking → DNS']);
    expect(found('credentials')).toEqual(['tab: Credentials @ Integrations → Credentials']);
  });

  it('finds a setting by its name, with the Page and Tab that hold it', () => {
    expect(found('voices')).toEqual(['setting: Podcast voices @ Platform settings → Audio']);
    expect(found('gallery folders')).toEqual(['setting: Gallery folders @ Image gallery']);
  });

  it('tells Tabs of one name apart by their Page, and narrows to one with the Page’s name', () => {
    expect(found('alerts')).toEqual([
      'tab: Alerts @ Calendar → Alerts',
      'tab: Cost alerts @ Cost → Cost alerts',
      'tab: Alerts and reminders @ Platform settings → Alerts and reminders',
      'tab: Alerts @ Health → Alerts',
    ]);
    expect(found('cost alerts')).toEqual([
      'tab: Cost alerts @ Cost → Cost alerts',
      'setting: Cost alert settings @ Platform settings → Alerts and reminders',
    ]);
    expect(found('ALERTS  health')).toEqual(['tab: Alerts @ Health → Alerts']);
  });

  it('finds every Tab named Settings, each with its Page', () => {
    const settingsTabs = PAGE_TABS.filter(({ tabs }) =>
      tabs.some((tab) => tab.label === 'Settings')
    );
    expect(settingsTabs.length).toBeGreaterThan(5);
    for (const { page } of settingsTabs) {
      expect(found(`${page.label} settings`), page.label).toContain(
        `tab: Settings @ ${page.label} → Settings`
      );
    }
  });

  it('does not list every Tab of a Page when only the Page’s name is typed', () => {
    // "health" is in no Tab's own name, so the Page alone answers it.
    expect(found('health')).toEqual([]);
    expect(found('zzzz')).toEqual([]);
  });
});

describe('cut to the role', () => {
  it('offers only the Tabs and settings of Pages the role is shown', () => {
    for (const [role, capabilities] of [
      ['viewer', {}],
      ['editor', {}],
      ['publisher', {}],
      ['super_admin', { brain: true }],
    ]) {
      const pages = pagesFor(role, capabilities);
      const entries = searchEntriesFor(pages, role);
      expect(entries.length, role).toBeGreaterThan(0);
      for (const entry of entries) expect(pages, `${role}: ${entry.label}`).toContain(entry.page);
    }
  });

  it('offers a viewer Health’s Tabs and nothing of a Page above the viewer', () => {
    const viewer = searchEntriesFor(pagesFor('viewer'), 'viewer');
    expect(new Set(viewer.map((entry) => entry.page.id))).toEqual(new Set(['health']));
    expect(found('dns', 'viewer')).toEqual([]);
    expect(found('voices', 'viewer')).toEqual([]);
    expect(found('checks', 'viewer')).toEqual(['tab: Checks @ Health → Checks']);
  });

  it('keeps the owner’s own Pages’ Tabs from an editor', () => {
    expect(navItemById('agent-vault').minRole).toBe('super_admin');
    const editor = searchEntriesFor(pagesFor('editor'), 'editor').map((entry) => entry.page.id);
    expect(editor).not.toContain('agent-vault');
    expect(editor).not.toContain('cert-tracker');
    const owner = searchEntriesFor(NAV_ITEMS, 'super_admin').map((entry) => entry.page.id);
    expect(owner).toContain('agent-vault');
  });

  /**
   * A Page may hide one of its Tabs below a role (the Calendar hides the
   * owner's other calendars from everyone but the owner). The Tab's name is
   * then not offered below that role either: a name in the search would tell
   * an editor about a Tab the Page itself never shows them.
   */
  it('keeps a Tab its Page hides below a role out of that role’s search', () => {
    // An editor is shown the Calendar, so only the Tab's own role keeps it out.
    expect(pagesFor('editor').map((page) => page.id)).toContain('calendar');
    expect(found('calendars', 'editor')).toEqual([]);
    expect(found('calendars', 'publisher')).toEqual([]);
    expect(found('calendars', 'super_admin')).toEqual([
      'tab: Your other calendars @ Calendar → Your other calendars',
    ]);
    // The Calendar's other Tabs are an editor's.
    expect(found('waiting', 'editor')).toEqual([
      'tab: Waiting for a date @ Calendar → Waiting for a date',
    ]);
  });

  it('reads a missing or unknown role as meeting no Tab’s role, never as more', () => {
    const limited = TAB_ENTRIES.filter((entry) => entry.minRole);
    expect(limited.length).toBeGreaterThan(0);
    for (const role of [null, undefined, 'owner']) {
      const offered = searchEntriesFor(NAV_ITEMS, role);
      for (const entry of limited) expect(offered, `${role}: ${entry.label}`).not.toContain(entry);
    }
  });

  it('carries every role a tabs.js names, so a Tab limited there is limited here', () => {
    for (const file of TAB_FILES) {
      const indexed = PAGE_TABS.find((entry) => entry.folder === file.folder);
      expect(
        indexed.tabs.map((tab) => [tab.id, tab.minRole]),
        file.folder
      ).toEqual(file.tabs.map((tab) => [tab.id, tab.minRole]));
    }
  });
});
