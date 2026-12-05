/**
 * The Newsletter Hub's tab list, which the page and the admin shell's Tabs
 * sidebar both read (#1951). Moving it out of the page must not move any
 * link: every `?tab=` value written anywhere still opens the same tab.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TAB, MOVED_TABS, TABS, resolveTab } from './tabs';

/**
 * Every `?tab=` value that links into this Page, where it is written, and
 * the tab it opened before the list moved (#1951).
 */
const LINKS = Object.freeze([
  // The Dashboard's newsletter card, and the server's issue link for an
  // issue still to keep or reject (with `&issue=`).
  ['newsletter', 'newsletter'],
  // The server's issue link for a kept issue, the weekly build's Telegram
  // message, and the Published tab's "Open Drafts" links.
  ['drafts', 'drafts'],
  // The Calendar's newsletter sends, and the server's Calendar entry for one
  // issue (with `&issue=`).
  ['published', 'published'],
  ['audience', 'audience'],
  // Platform Settings' index and Content defaults, the Health page's fix
  // link, and the Published tab's settings link.
  ['settings', 'settings'],
  // The connection check was its own tab before it joined Settings.
  ['connection', 'settings'],
  // Tabs from before Resend, which no longer exist, land on the newsletter.
  ['lists', 'newsletter'],
  ['campaigns', 'newsletter'],
  // No `?tab=` at all: a browser test, a runbook, and the old
  // `/admin/mailing-list` address, which redirects with its query.
  [null, 'newsletter'],
]);

describe('the Newsletter Hub tab list', () => {
  it('keeps every tab, in order, with its id and label', () => {
    expect(TABS.map((tab) => [tab.id, tab.label])).toEqual([
      ['newsletter', 'Newsletter'],
      ['drafts', 'Drafts'],
      ['published', 'Published'],
      ['audience', 'Audience'],
      ['settings', 'Settings'],
    ]);
    expect(Object.isFrozen(TABS)).toBe(true);
  });

  it.each(LINKS)('lands `?tab=%s` on %s, as before', (requested, lands) => {
    expect(resolveTab(requested)).toBe(lands);
  });

  it('lands an unknown, empty or prototype-named value on the newsletter', () => {
    for (const requested of ['nope', '', undefined, 'constructor', '__proto__', 'toString']) {
      expect(resolveTab(requested), String(requested)).toBe(DEFAULT_TAB);
    }
    expect(DEFAULT_TAB).toBe('newsletter');
  });

  it('sends every old id to a real tab, and never shadows one', () => {
    const ids = new Set(TABS.map((tab) => tab.id));
    for (const [from, to] of Object.entries(MOVED_TABS)) {
      expect(ids.has(to), `${from} to ${to}`).toBe(true);
      expect(ids.has(from), from).toBe(false);
    }
  });
});
