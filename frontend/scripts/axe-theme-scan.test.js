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
    const noWait = SCANNED_ADMIN_PAGES.filter((page) => page.api && !page.ready);
    expect(noWait.map((page) => page.route)).toEqual([]);
  });

  // Fails if: the scan script grows a second list of admin routes of its own,
  // which this test would not see.
  it('are the only admin addresses the scan script opens', () => {
    const script = fs.readFileSync(new URL('./axe-theme-scan.mjs', import.meta.url), 'utf8');
    expect(script).toContain("from '../e2e/fixtures/contrast-pages.js'");
    expect(script).toContain('of SCANNED_ADMIN_PAGES)');
    expect(script).not.toMatch(/['"]\/admin/);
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
