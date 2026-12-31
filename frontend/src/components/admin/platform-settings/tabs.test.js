/**
 * Platform settings' tab list, which the page and the admin shell's Tabs
 * sidebar both read (#1951). Moving it out of the page must not move any
 * link: every `?tab=` value written anywhere still opens the same tab.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TAB, TABS, resolveTab } from './tabs';

/**
 * Every `?tab=` value that links into this Page, where it is written, and
 * the tab it opened before the list moved (#1951).
 */
const LINKS = Object.freeze([
  // The Dashboard's reminders card, the line that links here from Cost, Health and the Calendar, the
  // server's reminder link (with `&reminder=`), and four runbooks.
  ['reminders', 'reminders'],
  // A runbook's link to the list of jobs on a clock.
  ['schedules', 'schedules'],
  // The Recording hub's settings, the server's voice picker link, a runbook.
  ['audio', 'audio'],
  // The Health page's fix link for the content defaults probe.
  ['content', 'content'],
  // The All settings index links each of its rows to its tab.
  ['taxonomy', 'taxonomy'],
  ['social', 'social'],
  ['platform', 'platform'],
  ['history', 'history'],
  ['index', 'index'],
  // No `?tab=` at all: the browser tests, a runbook, and the old
  // `/admin/platform` address, which redirects with its query.
  [null, 'index'],
]);

describe('the Platform settings tab list', () => {
  it('keeps every tab, in order, with its id and label', () => {
    expect(TABS.map((tab) => [tab.id, tab.label])).toEqual([
      ['index', 'All settings'],
      ['platform', 'Platform'],
      ['content', 'Content defaults'],
      ['taxonomy', 'Content types & origins'],
      ['social', 'Social automation'],
      ['audio', 'Audio'],
      ['reminders', 'Alerts and reminders'],
      ['schedules', 'Scheduled tasks'],
      ['history', 'Change history'],
    ]);
    expect(Object.isFrozen(TABS)).toBe(true);
  });

  it.each(LINKS)('lands `?tab=%s` on %s, as before', (requested, lands) => {
    expect(resolveTab(requested)).toBe(lands);
  });

  it('lands an unknown, empty or prototype-named value on the index', () => {
    for (const requested of ['nope', 'covers', '', undefined, 'constructor', '__proto__']) {
      expect(resolveTab(requested), String(requested)).toBe(DEFAULT_TAB);
    }
    expect(DEFAULT_TAB).toBe('index');
  });
});
