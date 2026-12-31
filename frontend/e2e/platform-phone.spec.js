import { test, expect } from './fixtures/entra.js';
import { VAULT } from '../src/components/admin/agent-vault/fixture.js';
import { SETTINGS, SERVICES_ANSWER, SUMMARY } from '../src/components/admin/cost/fixture.js';

/**
 * Platform settings, Agents and Cost on a small phone, 360 wide and 740 tall
 * (#2054, item 10). The other four Platform Pages were measured at this size
 * in the spacing pass; these three were not. Every Tab of each is opened and
 * checked for three things:
 *
 * - nothing on the Page reaches past the screen;
 * - every button, link and field on it can be seen without scrolling
 *   sideways, including inside a table that scrolls sideways in its card;
 * - every question-mark explanation beside a card's heading opens and fits
 *   without scrolling inside itself (admin design system, "An explanation
 *   fits its card on a small phone").
 *
 * What was found, before the fixes: on Agents the explanation of agent keys
 * needed 502 px where 360 were free, Claude Publisher's key 374 and Claude
 * Network Guy's key 469; on Platform settings the All settings table's Open
 * links sat at 644 to 691 px and the Administrators table's role pull-down
 * and Deactivate button at 582 to 776 px, behind a sideways scroll.
 *
 * Not checked here: the long "How this works" card beside each Page's title.
 * It scrolls on all seven Platform Pages at this size, and is left for a
 * decision on #2054.
 *
 * Signed in through the credential-free identity in fixtures/entra.js, with
 * the API answered at the network boundary. Every name, address and id is
 * made up; the ids are placeholders.
 */

const PHONE = { width: 360, height: 740 };

const stored = (setting, value) => ({
  success: true,
  setting,
  value,
  exists: true,
  stored: 'valid',
  updatedAt: '2026-11-30T12:00:00.000Z',
});

/** The switch catalogue, by the labels the server gives (functions/src/lib/agent-content/keys.js). */
const CATALOGUE = [
  ['drafts.read', 'Read drafts'],
  ['drafts.write', 'Create and edit drafts'],
  ['drafts.review', 'Send to review and back'],
  ['published.read', 'Read published posts'],
  ['admin.pipeline', 'Pipeline (Review queue, Editor, Live pages), with New content and Drafts from Creative'],
  ['admin.enhanced', 'Enhanced (Listen & Learn, Labs), with Blogs from Creative'],
  ['admin.brain', 'Second Brain'],
  ['admin.spotlight', 'Spotlight (Speaking, Certifications, Ambassador, Doc vault)'],
  ['admin.platform', 'Platform (Platform settings, Health, Integrations, Cost, Search insights) and alerts'],
  ['admin.cloudflare', 'Cloudflare: read'],
  ['admin.cloudflare.settings', 'Cloudflare: change zone settings and purge the cache'],
  ['admin.cloudflare.dns', 'Cloudflare: add and edit DNS records'],
  ['admin.cloudflare.rules', 'Cloudflare: edit rules'],
].map(([id, label]) => ({ id, label, description: 'A made-up line about this switch.' }));

const keyAnswer = (agent) => ({
  ok: true,
  agent,
  key: {
    present: true,
    active: true,
    keyHint: 'hcwk_made0up1',
    createdAt: '2026-10-31T17:00:00.000Z',
    createdBy: 'someone.with.a.long.address@example.com',
    rotatedAt: null,
    lastUsedAt: '2026-12-01T09:00:00.000Z',
    revokedAt: null,
    capabilities: { 'drafts.read': true, 'drafts.write': true },
  },
  capabilities: CATALOGUE,
  limits: { requestsPerMinute: 120 },
  basePath: '/api/agent-content/v1',
  endpoints: [
    { method: 'GET', path: 'status', capability: null },
    { method: 'GET', path: 'drafts', capability: 'drafts.read' },
    { method: 'POST', path: 'drafts/{id}/send-to-review', capability: 'drafts.review' },
  ],
  adminAccess: [
    {
      id: 'admin.pipeline',
      label: 'Pipeline',
      on: true,
      routes: [{ method: 'GET', path: '/api/cms/content' }],
    },
  ],
});

/** Made-up answers for every route the three Pages read, so their tables and cards are drawn. */
function answerEveryRoute(identity) {
  identity.answerApi('cms/admins', {
    admins: [
      {
        id: '00000000-0000-0000-0000-000000000011',
        email: 'first.owner.with.a.long.address@example.com',
        role: 'super_admin',
        active: true,
      },
      {
        id: '00000000-0000-0000-0000-000000000012',
        email: 'editor@example.com',
        role: 'editor',
        active: true,
      },
      {
        id: '00000000-0000-0000-0000-000000000013',
        email: 'former.viewer@example.com',
        role: 'viewer',
        active: false,
      },
    ],
  });
  identity.answerApi(
    'cms/platform-settings/reminders',
    stored('reminders', {
      reminders: [
        {
          id: 'r1',
          title: 'Renew the made-up example certificate for the lab host',
          dueDate: '2027-01-04',
          leadDays: 7,
          notes: 'A made-up note.',
          url: 'https://example.com/renew',
          done: false,
          notified: {},
        },
      ],
    })
  );
  identity.answerApi('cms/platform-settings/history', {
    success: true,
    nextAfter: null,
    entries: [
      {
        id: 'a1',
        at: '2026-11-14T10:00:00.000Z',
        actor: 'An Example Administrator With A Long Name',
        setting: 'social-autopost',
        summary: { enabled: true, accounts: 2, scheduleDelayMinutes: 60 },
      },
    ],
  });
  identity.answerApi(
    'cms/platform-settings/social-autopost',
    stored('social-autopost', {
      enabled: true,
      accountIds: ['acc-1', 'acc-2'],
      scheduleDelayMinutes: 60,
    })
  );
  identity.answerApi('publerProxy', {
    ok: true,
    status: 200,
    data: [
      { id: 'acc-1', name: 'Example account with a long made-up name', provider: 'linkedin' },
      { id: 'acc-2', name: 'Example account', provider: 'twitter' },
    ],
  });
  identity.answerApi(
    'cms/platform-settings/podcast-feeds',
    stored('podcast-feeds', {
      feeds: [{ provider: 'azure', url: 'https://feeds.example.com/a-made-up-feed.rss' }],
    })
  );
  identity.answerApi('cms/agent-content/key', (request) =>
    keyAnswer(new URL(request.url()).searchParams.get('agent') || 'koda')
  );
  // No alerts: the notice the shell shows when it cannot read them covers what is checked here.
  identity.answerApi('cms/calendar-alerts', { today: '2026-12-01', alerts: [] });
  identity.answerApi('cms/agent-notes', VAULT);
  identity.answerApi('cms/cost/summary', SUMMARY);
  identity.answerApi('cms/cost/services', SERVICES_ANSWER);
  identity.answerApi('cms/cost/settings', { ok: true, settings: SETTINGS });
}

/**
 * How far the Page reaches past the screen, and every control on it that
 * does: a button, link or field whose box ends past the right edge or starts
 * before the left one, wherever it is (a table scrolled sideways included).
 * A field the page hides from everyone (a switch's own hidden checkbox) is
 * left out.
 */
const measurePage = (page) =>
  page.evaluate(() => {
    let box = document.querySelector('h1');
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    const scroller = box || document.documentElement;
    const overflow = Math.max(
      scroller.scrollWidth - scroller.clientWidth,
      document.documentElement.scrollWidth - window.innerWidth
    );
    const offScreen = [];
    for (const control of scroller.querySelectorAll('button, a[href], input, select, textarea')) {
      if (control.closest('[aria-hidden="true"]')) continue;
      const rect = control.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.right > window.innerWidth + 0.5 || rect.left < -0.5) {
        const name = control.getAttribute('aria-label') || control.textContent.trim();
        offScreen.push(
          `${name.slice(0, 60)} at ${Math.round(rect.left)}..${Math.round(rect.right)}`
        );
      }
    }
    return { overflow, offScreen };
  });

/**
 * Opens each question mark beside a card's heading, one at a time, with its
 * button where the tab leaves it (scrolled into view only when it is below
 * the screen), and returns the ones whose text scrolls inside the card.
 */
async function explanationsThatScroll(page) {
  const buttons = page.locator('main div.relative.inline-flex > button[aria-expanded][aria-label]');
  const scrolling = [];
  const count = await buttons.count();
  for (let index = 0; index < count; index += 1) {
    const button = buttons.nth(index);
    const label = await button.getAttribute('aria-label');
    // The Page's own guide; see the header.
    if (label.startsWith('How this works:') || !(await button.isVisible())) continue;
    await button.evaluate((element) => {
      let box = element.parentElement;
      while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
      if (box) box.scrollTop = 0;
      const rect = element.getBoundingClientRect();
      if (rect.bottom > window.innerHeight || rect.top < 0)
        element.scrollIntoView({ block: 'nearest' });
    });
    await button.click();
    const card = page.getByRole('group', { name: label });
    await expect(card).toBeVisible();
    const { wants, shows, left, right } = await card.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        wants: element.scrollHeight,
        shows: element.clientHeight,
        left: rect.left,
        right: rect.right,
      };
    });
    if (wants > shows + 1) scrolling.push(`${label}: ${wants} px of text in ${shows} px`);
    expect(left, `${label} starts on the screen`).toBeGreaterThanOrEqual(0);
    expect(right, `${label} ends on the screen`).toBeLessThanOrEqual(PHONE.width);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
  }
  return scrolling;
}

const PAGES = [
  [
    '/admin/platform-settings',
    [
      'index',
      'platform',
      'content',
      'taxonomy',
      'social',
      'audio',
      'reminders',
      'schedules',
      'history',
    ],
  ],
  ['/admin/agents', ['overview', 'koda', 'claude', 'claude-network', 'hermes']],
  ['/admin/agent-vault', ['now', 'activity', 'direction', 'controls']],
  ['/admin/cost', ['overview', 'azure', 'ai', 'services', 'alerts']],
];

test.describe('Platform Pages on a 360 by 740 phone (#2054)', () => {
  test.skip(({ isMobile }) => isMobile, 'measured at one set phone size');
  test.use({ viewport: PHONE });
  test.setTimeout(120 * 1000);

  for (const [path, tabs] of PAGES) {
    test(`every Tab of ${path} fits the screen and its explanations open without scrolling`, async ({
      page,
      identity,
    }) => {
      answerEveryRoute(identity);
      await identity.signIn(path);
      for (const tab of tabs) {
        await page.goto(`${path}?tab=${tab}`);
        await expect(page.locator('h1').first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        const { overflow, offScreen } = await measurePage(page);
        expect.soft(overflow, `${tab}: past the screen`).toBeLessThanOrEqual(0);
        expect.soft(offScreen, `${tab}: controls off the screen`).toEqual([]);
        expect
          .soft(await explanationsThatScroll(page), `${tab}: explanations that scroll`)
          .toEqual([]);
      }
    });
  }
});
