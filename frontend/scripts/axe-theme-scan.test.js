/**
 * Which admin Pages the contrast scan opens (#1953). The scan itself needs a
 * running site and a browser, so it is not run here. What is held is its
 * list of admin Pages (e2e/fixtures/contrast-pages.js) against the nav
 * registry (src/config/adminNav.js), which is where the Blades (the groups
 * in the admin sidebar) and their Pages are written down.
 *
 * Node environment, because nothing here touches a page.
 *
 * @vitest-environment node
 */
import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { NAV_GROUPS, NAV_ITEMS } from '../src/config/adminNav.js';
import { SCANNED_ADMIN_PAGES, apiAnswersFor } from '../e2e/fixtures/contrast-pages.js';
import { STILL_BUSY, drawingProblems } from './axe-admin-page.mjs';

const scannedRoutes = SCANNED_ADMIN_PAGES.map((page) => page.route);

describe('the contrast scan’s admin Pages', () => {
  // Fails if: a Blade is added to adminNav.js, or the last scanned Page of a
  // Blade is taken off the list, without a Page of that Blade being scanned.
  it('include at least one Page from every Blade in the nav registry', () => {
    const unscanned = NAV_GROUPS.filter(
      (blade) => !blade.items.some((item) => scannedRoutes.includes(item.to))
    ).map((blade) => blade.label);
    expect(NAV_GROUPS.length).toBeGreaterThan(0);
    expect(unscanned).toEqual([]);
  });

  // Fails if: a route is misspelt, or a Page is renamed (its route is its
  // label) and the list is left behind. The scan would then open the "page
  // not found" screen and report its contrast as the Page's.
  it('are each a Page’s own address in the nav registry, listed once', () => {
    const known = NAV_ITEMS.map((item) => item.to);
    expect(scannedRoutes.filter((route) => !known.includes(route))).toEqual([]);
    expect(new Set(scannedRoutes).size).toBe(scannedRoutes.length);
  });

  // Fails if: a Page is given made-up records but nothing says how to tell
  // that they were drawn. The scan would then pass the Page while it still
  // showed "Loading…".
  it('name something to wait for whenever they are given records', () => {
    const noWait = SCANNED_ADMIN_PAGES.filter((page) => page.api && !page.ready?.length);
    expect(noWait.map((page) => page.route)).toEqual([]);
  });

  // Fails if: `ready` is written as one selector and not a list (the scan
  // would wait for each letter of it), or `notices` is not a count.
  it('write `ready` as a list of selectors and `notices` as a whole number', () => {
    for (const page of SCANNED_ADMIN_PAGES) {
      const ready = page.ready ?? [];
      expect(Array.isArray(ready), page.route).toBe(true);
      expect(ready.filter((entry) => typeof entry !== 'string' || !entry.trim())).toEqual([]);
      expect(Number.isInteger(page.notices ?? 0) && (page.notices ?? 0) >= 0, page.route).toBe(
        true
      );
    }
  });

  // Fails if: the scanner, or the file that opens one page for it, grows a
  // list of admin routes of its own, which this test would not see. Comments
  // are taken out first, so one may still name an address as an example.
  it('are the only admin addresses the scan scripts open', () => {
    const codeOf = (file) =>
      fs
        .readFileSync(new URL(file, import.meta.url), 'utf8')
        .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    const scanner = codeOf('./axe-theme-scan.mjs');
    expect(scanner).toContain("from '../e2e/fixtures/contrast-pages.js'");
    expect(scanner).toContain('of SCANNED_ADMIN_PAGES)');
    for (const code of [scanner, codeOf('./axe-theme-pages.mjs'), codeOf('./axe-admin-page.mjs')]) {
      expect(code).not.toMatch(/['"`]\/admin/);
    }
  });
});

describe('drawingProblems', () => {
  const asExpected = { spinners: 0, notices: [], hiddenAreas: [] };

  it('finds nothing wrong with a Page that is drawn, quiet and all on screen', () => {
    expect(drawingProblems(asExpected)).toEqual([]);
  });

  // Fails if: a Page is checked while part of it still says it is loading.
  it('refuses a Page with a spinner still turning', () => {
    expect(drawingProblems({ ...asExpected, spinners: 1 })).toEqual([STILL_BUSY]);
  });

  // Fails if: an error box that nobody planned is scanned as if it were the
  // Page, or a Page that says it shows one no longer does.
  it('refuses a Page that shows more messages, or fewer, than its entry expects', () => {
    const [unplanned] = drawingProblems({ ...asExpected, notices: ['Could not load'] });
    expect(unplanned).toContain('showed 1 message(s)');
    expect(unplanned).toContain('where 0 were expected: "Could not load"');

    const planned = { ...asExpected, expectedNotices: 1 };
    expect(drawingProblems({ ...planned, notices: ['Could not load'] })).toEqual([]);
    expect(drawingProblems(planned)[0]).toContain('showed 0 message(s)');
    expect(drawingProblems(planned)[0]).toContain('where 1 were expected: none');
  });

  // Fails if: a scrolling box inside the Page hides rows from the checker
  // and the Page is still counted clean.
  it('refuses a Page with a scrolling area that still hides content, and names it', () => {
    const [problem] = drawingProblems({ ...asExpected, hiddenAreas: ['<div class="max-h-48">'] });
    expect(problem).toContain('1 scrolling area(s)');
    expect(problem).toContain('<div class="max-h-48">');
  });

  it('lists every problem a Page has, not only the first', () => {
    const all = { spinners: 2, notices: ['a'], hiddenAreas: ['<ul class="">'] };
    expect(drawingProblems(all)).toHaveLength(3);
  });
});

describe('apiAnswersFor', () => {
  const shellRoute = 'cms/calendar-alerts';

  it('answers the shell’s calendar alerts read on every Page, with no alerts', () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const page of SCANNED_ADMIN_PAGES.filter((row) => !row.api?.[shellRoute])) {
      expect(apiAnswersFor(page)[shellRoute]()).toEqual({ today, alerts: [] });
    }
  });

  it('lets a Page’s own answer replace the shell’s', () => {
    const own = () => ({ today: '2026-01-01', alerts: [] });
    const answers = apiAnswersFor({ route: '/admin/example', api: { [shellRoute]: own } });
    expect(answers[shellRoute]).toBe(own);
  });

  // The sign-in pop-up lists open alerts due within 7 days and covers the
  // Page while it is open (src/lib/calendarAlerts.js, DUE_SOON_DAYS).
  it('gives no Page an open alert due within a week, which would open the sign-in pop-up', () => {
    const dueSoon = SCANNED_ADMIN_PAGES.flatMap((page) => apiAnswersFor(page)[shellRoute]().alerts)
      .filter((alert) => alert.state === 'open' && alert.daysUntilDue <= 7)
      .map((alert) => alert.title);
    expect(dueSoon).toEqual([]);
  });
});
