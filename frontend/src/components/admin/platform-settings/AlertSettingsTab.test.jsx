/**
 * Alerts and reminders, the one place every alert setting is found from
 * (audit finding ADM-02): each setting in the inventory below is drawn here
 * or linked from here, each is written by one route only, the addresses used
 * before still land, and nobody's role changed.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { NAV_ITEMS, navItemById } from '@/config/adminNav';
import { resolveTab as resolveCalendarTab } from '@/components/admin/calendar/tabs';
import { resolveTab as resolveCostTab } from '@/components/admin/cost/tabs';
import AlertSettingsLink from '@/components/admin/shared/AlertSettingsLink';
import { COST_SETTINGS_ROUTE } from '@/lib/cost';
import { runAxe } from '@/test-utils/axe';
import AlertSettingsTab from './AlertSettingsTab';
import { ALERT_PLACES, placeName } from './alertPlaces';
import { TELEGRAM_TEST_ROUTE } from './remindersModel';
import { settingRoute } from './settingShared';
import { ALERT_SETTINGS_HREF, TABS, resolveTab } from './tabs';

// The Radix Switch measures its thumb with ResizeObserver, which jsdom lacks.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const getJSON = vi.fn();
const sendJSON = vi.fn();
const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
  postJSON: (...args) => postJSON(...args),
}));
vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

/** Stored values that are not the defaults, so a value lost on the way shows. */
const COST = Object.freeze({
  aiMonthlyBudgetUsd: 42.5,
  renewalLeadDays: 21,
  telegram: false,
  monthlyDigest: true,
  refreshHours: 9,
  claudeBalance: { amountUsd: 10, date: '2026-12-01' },
});
const REMINDER = Object.freeze({
  id: 'r1',
  title: 'Renew the example certificate',
  dueDate: '2027-01-04',
  leadDays: 14,
  notes: '',
  url: '',
  done: false,
  notified: {},
});

beforeEach(() => {
  getJSON.mockReset().mockImplementation(async (route) => {
    if (route === COST_SETTINGS_ROUTE) return { ok: true, settings: COST };
    return { success: true, value: { reminders: [REMINDER] }, exists: true, etag: null };
  });
  sendJSON
    .mockReset()
    .mockImplementation(async (route, _method, body) =>
      route === COST_SETTINGS_ROUTE
        ? { ok: true, settings: body }
        : { success: true, value: body, exists: true }
    );
  postJSON.mockReset().mockResolvedValue({ ok: true, sent: true });
});

const renderTab = async (path = ALERT_SETTINGS_HREF) => {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <AlertSettingsTab />
    </MemoryRouter>
  );
  await screen.findByRole('form', { name: 'Alert settings' });
  await screen.findByText(REMINDER.title);
  return view;
};

const read = (path) => readFileSync(resolve(__dirname, path), 'utf8');

/** Every component file of the site, as `[path, text]`, without its tests. */
const SRC = resolve(__dirname, '../../..');
const SOURCES = readdirSync(SRC, { recursive: true })
  .filter((file) => file.endsWith('.jsx') && !file.endsWith('.test.jsx'))
  .map((file) => [file.replaceAll('\\', '/'), readFileSync(resolve(SRC, file), 'utf8')]);
const filesWith = (pattern) =>
  SOURCES.filter(([, text]) => pattern.test(text)).map(([file]) => file.split('/').at(-1));

describe('every alert setting is found here', () => {
  it.each([
    'Monthly AI budget (USD)',
    'Say a renewal is coming, days before (1 to 60)',
    'Re-read Azure every (hours, 1 to 24)',
    'Send new warnings and criticals to Telegram',
    "Send last month's closing figures on the 1st",
  ])('draws the cost setting "%s"', async (label) => {
    await renderTab();
    expect(screen.getByLabelText(label)).toBeInTheDocument();
  });

  it('draws the reminders sheet with its days before, the Telegram test and the bot', async () => {
    await renderTab();
    expect(screen.getByLabelText('Days before')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Reconnect steps' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Test Telegram' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith(TELEGRAM_TEST_ROUTE, {}));
  });

  it('links each alert setting another Page keeps, by that Page’s own names', async () => {
    await renderTab();
    const list = screen.getByRole('list', { name: 'Alert settings on other pages' });
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')])
    ).toEqual([
      ['Integrations → Keys', '/admin/integrations?tab=keys'],
      ['Integrations → Credentials', '/admin/integrations?tab=credentials'],
      ['Ambassador → Settings', '/admin/ambassador?tab=settings'],
      ['Calendar → Alerts', '/admin/calendar?tab=alerts'],
      ['Health → Alerts', '/admin/health?tab=alerts'],
    ]);
    for (const { says } of ALERT_PLACES) expect(within(list).getByText(says)).toBeInTheDocument();
  });

  it('names no place for an address that opens no Tab', () => {
    expect(placeName('/admin/health?tab=nope')).toBe('');
    expect(placeName('/admin/nope')).toBe('');
  });

  it('has no accessibility fault', async () => {
    const { container } = await renderTab();
    expect(await runAxe(container)).toHaveNoViolations();
  });
});

describe('each setting is written in one way', () => {
  it('saves the cost settings through their one route, every stored value kept', async () => {
    await renderTab();
    fireEvent.submit(screen.getByRole('form', { name: 'Alert settings' }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    // The Claude balance is another setting on the same document, typed on
    // Cost → AI. The server keeps what is not sent, so it is not sent.
    const { claudeBalance: _kept, ...own } = COST;
    expect(sendJSON).toHaveBeenCalledWith(COST_SETTINGS_ROUTE, 'PUT', own);
  });

  it('saves a reminder through its one route, the row kept as stored', async () => {
    await renderTab();
    fireEvent.click(screen.getByRole('checkbox', { name: `Done: ${REMINDER.title}` }));
    await waitFor(() => expect(sendJSON).toHaveBeenCalledTimes(1));
    expect(sendJSON).toHaveBeenCalledWith(settingRoute('reminders'), 'PUT', {
      reminders: [{ ...REMINDER, done: true }],
    });
  });

  it('draws each form in one place in the whole site', () => {
    expect(SOURCES.length).toBeGreaterThan(300);
    expect(filesWith(/<SettingsForm\b/)).toEqual(['AlertSettingsTab.jsx']);
    expect(filesWith(/<RemindersTab\b/)).toEqual(['AlertSettingsTab.jsx']);
    expect(filesWith(/<RemindersCard\b/)).toEqual(['RemindersTab.jsx']);
    expect(filesWith(/<CalendarAlertsPanel\b/)).toEqual(['CalendarPage.jsx']);
  });
});

describe('a setting that cannot be read', () => {
  it('says so in its own card, draws no cost form to save blanks from, and tries again', async () => {
    getJSON.mockImplementation(async (route) => {
      if (route === COST_SETTINGS_ROUTE) throw new Error('HTTP 503');
      return { success: true, value: { reminders: [REMINDER] }, exists: true };
    });
    render(
      <MemoryRouter>
        <AlertSettingsTab />
      </MemoryRouter>
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 503');
    expect(screen.queryByRole('form', { name: 'Alert settings' })).toBeNull();
    // The reminders are not held up by it.
    expect(await screen.findByText(REMINDER.title)).toBeInTheDocument();
    getJSON.mockResolvedValue({ ok: true, settings: COST });
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByRole('form', { name: 'Alert settings' })).toBeInTheDocument();
  });
});

describe('the addresses used before', () => {
  it('still land: the reminders Tab, one reminder, and the old alert Tabs', async () => {
    expect(ALERT_SETTINGS_HREF).toBe('/admin/platform-settings?tab=reminders');
    expect(resolveTab('reminders')).toBe('reminders');
    expect(resolveCostTab('alerts')).toBe('alerts');
    expect(resolveCostTab('settings')).toBe('alerts');
    expect(resolveCalendarTab(null, '#alerts')).toBe('alerts');
    // A row reads the address bar itself (useLinkedItem), not the router.
    window.history.pushState({}, '', `${ALERT_SETTINGS_HREF}&reminder=${REMINDER.id}`);
    try {
      await renderTab();
      expect(screen.getByText(REMINDER.title).closest('li')).toHaveAttribute(
        'aria-current',
        'true'
      );
    } finally {
      window.history.pushState({}, '', '/');
    }
  });

  it('leaves a link here on each Page the settings were found on', () => {
    expect(filesWith(/<AlertSettingsLink\b/).sort()).toEqual([
      'AlertsTab.jsx',
      'CalendarAlertsPanel.jsx',
      'SentAlertsCard.jsx',
    ]);
    render(<AlertSettingsLink />);
    const { label } = TABS.find((tab) => tab.id === 'reminders');
    expect(screen.getByRole('link')).toHaveTextContent(`Platform settings → ${label}`);
    expect(screen.getByRole('link')).toHaveAttribute('href', ALERT_SETTINGS_HREF);
  });
});

describe('roles', () => {
  it('are the same on the Page the cost settings left and the one they are on now', () => {
    expect(navItemById('cost').minRole).toBe('editor');
    expect(navItemById('platform-settings').minRole).toBe('editor');
    expect(TABS.find((tab) => tab.id === 'reminders').minRole).toBeUndefined();
    // And what the server asks for on each route the Tab calls.
    const server = '../../../../../functions/src/lib/';
    expect(read(`${server}cost/handlers.js`)).toContain("COST_ROLE = 'editor'");
    expect(read(`${server}platform-settings.js`)).toContain("spec?.saveRole ?? 'editor'");
  });

  it('links only to Pages the menu has', () => {
    const routes = NAV_ITEMS.map((item) => item.to);
    for (const { href } of ALERT_PLACES) expect(routes).toContain(href.split('?')[0]);
  });
});
