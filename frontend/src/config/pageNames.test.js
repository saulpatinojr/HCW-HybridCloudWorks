/**
 * Page names typed by hand stay the nav registry's names (#2022).
 *
 * A Page's name is written once, in the nav registry (adminNav.js), and code
 * that shows it reads `navItemById(id).label`. Three files cannot do that,
 * because they are sentences a person reads, typed by hand: the list of
 * scheduled tasks (scheduledTasks.js, which a test under scripts/ loads in
 * plain Node, so it imports nothing), the integrations directory and the
 * agent key descriptions. A rename could leave an old name in any of them and
 * nothing would say so. This reads each file's text, comments included, and
 * fails on:
 *
 *   - a name that ends in "page" or "Hub" and is not a Page in the registry
 *     ("the Search Console page" after that Page became Search insights);
 *   - any name a Page has had and lost (RETIRED below), in any letter case.
 *
 * It also holds every admin Page's tab bar to the registry: the tab bar's
 * accessible name is `navItemById(...).label`, never a string typed beside it
 * (ten were typed until #2022, and seven of those once ended in "Hub").
 *
 * Source text, not the exported objects, on purpose, as no-window-confirm.test.js
 * does: a comment that names an old Page misleads the next reader as much as a
 * sentence on screen does.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NAV_ITEMS, navItemById } from './adminNav';

const SRC = join(import.meta.dirname, '..');

/** The three hand-typed files the ticket names, relative to src/. */
const HAND_TYPED = [
  'components/admin/platform-settings/scheduledTasks.js',
  'config/integrationsDirectory.js',
  'components/admin/ai-engine/agentKeys.js',
];

/**
 * Names a Page has had and no longer has. The "Hub" family went when page
 * headings began to come from the registry; the next three when #1951 took
 * vendor names off Pages; Content queue when labels became routes (#937).
 */
const RETIRED = [
  'Health Hub',
  'Integrations Hub',
  'Labs Hub',
  'Certifications Hub',
  'Speaking Events Hub',
  'Speaking Hub',
  'Listen & Learn Hub',
  'Platform settings Hub',
  'Ambassador Hub',
  'Cloudflare page',
  'Search Console page',
  'Linkie Hub',
  'Content queue',
];

/** Names ending in "Hub" or "page" that are not admin Pages: other products, and public pages. */
const NOT_ADMIN_PAGES = new Set([
  'Docker hub', // the image registry
  'Microsoft Skills hub', // a Microsoft blog
  'Skills hub', // the same, short
  'Migration hub', // the public tool under Tools, not an admin Page
]);

const LABELS = new Set(NAV_ITEMS.map((item) => item.label));

/** A Page's label, or a run of capitalised words (or "&"), followed by "page" or "hub". */
const NAMED = new RegExp(
  `(${[...LABELS].filter((label) => !label.endsWith(' hub')).join('|')}|(?:[A-Z][\\w’']*|&)(?: (?:[A-Z][\\w’']*|&))*) (page|Page|Hub|hub)\\b`,
  'g'
);

/** The file's text with each line break, and a comment's leading `*` or `//`, read as one space. */
function readFlat(relativePath) {
  return readFileSync(join(SRC, relativePath), 'utf8').replace(
    /\s*\n\s*(?:\*(?!\/)\s*|\/\/\s*)?/g,
    ' '
  );
}

/** Every "<Name> page" or "<Name> Hub" a text names, as the Page name it means. */
function pageNamesIn(text) {
  return [...text.matchAll(NAMED)].map(([, words, suffix]) => {
    const name = words.replace(/^(?:The|A|An) /, '');
    return /^hub$/i.test(suffix) ? `${name} hub` : name;
  });
}

describe('pageNamesIn', () => {
  it('reads the Page a phrase names', () => {
    expect(pageNamesIn('records it on the Health page and the Recording hub’s tab')).toEqual([
      'Health',
      'Recording hub',
    ]);
    expect(pageNamesIn('The Search insights page and the AI engine page')).toEqual([
      'Search insights',
      'AI engine',
    ]);
  });

  it('reads nothing from a lower-case mention or a code name', () => {
    expect(pageNamesIn('the labs page, PageHeader, a page')).toEqual([]);
  });
});

describe.each(HAND_TYPED)('%s', (file) => {
  const text = readFlat(file);

  it('names only Pages the nav registry has', () => {
    const unknown = pageNamesIn(text).filter(
      (name) => !LABELS.has(name) && !NOT_ADMIN_PAGES.has(name)
    );
    expect(unknown, `not a Page in config/adminNav.js; use its label there`).toEqual([]);
  });

  it('names no retired Page', () => {
    const lower = text.toLowerCase();
    expect(RETIRED.filter((name) => lower.includes(name.toLowerCase()))).toEqual([]);
  });
});

describe('the retired names', () => {
  it('are none of the registry’s labels', () => {
    expect(RETIRED.filter((name) => LABELS.has(name))).toEqual([]);
  });
});

describe('each admin Page’s tab bar', () => {
  const dir = join(SRC, 'pages/admin');
  const pages = readdirSync(dir).filter((name) => /\.jsx$/.test(name) && !/\.test\./.test(name));
  const withTabs = pages
    .map((name) => [name, readFileSync(join(dir, name), 'utf8')])
    .filter(([, source]) => source.includes('<HubTabs'));

  it('is found on the Pages that have one', () => {
    expect(withTabs.length).toBeGreaterThanOrEqual(18);
  });

  it.each(withTabs)('%s takes its name from the nav registry', (name, source) => {
    // Every tab bar is counted, so one that loses its label fails too (#2099 review).
    const bars = source.match(/<HubTabs\b/g) ?? [];
    const named =
      source.match(/<HubTabs\b[\s\S]*?\slabel=\{navItemById\('[a-z-]+'\)\.label\}/g) ?? [];
    expect(
      named.length,
      `${name}: every <HubTabs> needs label={navItemById('<page id>').label}`
    ).toBe(bars.length);
    for (const [block] of source.matchAll(/<HubTabs\b[\s\S]*?\slabel=(?:"[^"]*"|\{[^}]*\})/g)) {
      const id = /label=\{navItemById\('([a-z-]+)'\)\.label\}$/.exec(block)?.[1];
      expect(id, `${name}: label={navItemById('<page id>').label}`).toBeTruthy();
      expect(navItemById(id), `${name}: '${id}' is not a nav registry id`).not.toBeNull();
    }
  });
});
