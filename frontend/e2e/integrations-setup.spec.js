import { test, expect } from './fixtures/entra.js';

/**
 * Admin → Integrations → Setup in a real browser: connect, the way back from
 * a sign-in on another site, paste a key, turn a switch, and the page against
 * a server that does not have its new routes yet. On a desktop and on a small
 * phone nothing may reach past the screen.
 *
 * Signed in through the credential-free identity in fixtures/entra.js. Every
 * account, date and answer below is made up. The company's own sign-in page
 * is stood in for by the address it would send the browser back to.
 */

const AT = '2026-12-01T10:00:00.000Z';
const APP = '00000000-0000-0000-0000-000000000001';
const SETUP = '/admin/integrations?tab=setup';

const key = (secret, label, state = 'live', extra = {}) => ({
  secret,
  setting: secret.replaceAll('-', '_'),
  section: 'content',
  label,
  help: 'What this key is for, in one made-up sentence.',
  state,
  generatable: false,
  hasLivenessCheck: true,
  lastWriteAt: AT,
  lastWriteBy: 'owner@example.com',
  lastOkAt: AT,
  lastFailAt: null,
  activation: { available: true, unavailableReason: null, checkedWith: [], last: null },
  ...extra,
});

const secrets = (bee) => ({
  success: true,
  activation: { enabled: true, updatedAt: AT },
  sections: [],
  secrets: [
    key('RESEND-API-KEY', 'Resend'),
    key('TELEGRAM-BOT-TOKEN', 'Telegram — bot token'),
    key('TELEGRAM-CHAT-ID', 'Telegram — chat id'),
    key('PUBLER-API-KEY', 'Publer — API key'),
    key('PUBLER-WORKSPACE-ID', 'Publer — workspace id'),
    key('LINKIE-API-KEY', 'Linkie'),
    key('PODBEAN-CLIENT-ID', 'Podbean — client ID'),
    key('PODBEAN-CLIENT-SECRET', 'Podbean — client secret', 'failing'),
    key('ANTHROPIC-API-KEY', 'Anthropic'),
    key('ELEVENLABS-API-KEY', 'ElevenLabs', 'pending'),
    key('COMMUNITY-DAYS-API-KEY', 'Community Days'),
    key('PLAUD-EMBEDDED-CLIENT-ID', 'Plaud Embedded — client id'),
    key('PLAUD-EMBEDDED-API-KEY', 'Plaud Embedded — API key'),
    key('BEE-API-TOKEN', 'Bee', bee, { lastWriteAt: null }),
  ],
});

const tools = (connected) => ({
  items: ['replicate', 'hostinger'].map((id) => ({
    id: `${id}-mcp`,
    name: id,
    authType: 'oauth',
    enabled: id === 'replicate',
    hasOauthToken: connected.includes(id),
    oauth: { status: connected.includes(id) ? 'connected' : 'not_connected' },
  })),
});

const SWITCHES = [
  ['COLLECT_BEE_NOTES', 'Collect Bee voice notes', 'Every 30 minutes', false],
  ['SYNC_SEARCH_CONSOLE', 'Ask Google how the site is doing', 'Twice a day', true],
];

/** The server this page was made with, holding what the test changes. */
function newServer(identity) {
  const site = { bee: 'never', business: 'off', telegram: 'off', on: {}, connected: ['replicate'] };
  const bookings = () => ({
    ok: true,
    bookings: {
      enabled: true,
      mailbox: 'you@example.org',
      clientId: APP,
      names: ['Intro call'],
      status: site.business,
      account: site.business === 'connected' ? 'you@example.org' : '',
      connectedAt: site.business === 'connected' ? AT : null,
    },
  });
  const switches = () => ({
    held: false,
    switches: SWITCHES.map(([id, name, every, on]) => ({
      id,
      name,
      every,
      about: 'A made-up line about it.',
      on: site.on[id] ?? on,
      changedAt: null,
    })),
  });
  identity.answerApi('cms/calendar-alerts', { today: '2026-12-01', alerts: [] });
  identity.answerApi('cms/integration-status', { statuses: {} });
  identity.answerApi('cms/credentials', {
    credentials: [
      { name: 'COMMUNITY-DAYS-API-KEY', state: 'due-soon', expiresAt: '2026-12-07T00:00:00Z' },
    ],
  });
  identity.answerApi('cms/secrets', (request) => {
    if (request.method() === 'PUT') site.bee = 'pending';
    return secrets(site.bee);
  });
  identity.answerApi('cms/secrets/activation', () => {
    site.bee = 'live';
    return { success: true, activated: true, result: 'active', message: 'Bee accepted the key.' };
  });
  identity.answerApi('cms/outlook-calendar', {
    connection: {
      status: 'connected',
      clientId: APP,
      account: 'you@example.com',
      send: {},
      invite: { enabled: false, address: '' },
      last: { at: AT, count: 14 },
      waiting: null,
    },
  });
  identity.answerApi('cms/work-bookings', bookings);
  identity.answerApi('cms/work-bookings/connect', {
    ok: true,
    address: '/admin/calendar/oauth/callback?state=made-up&code=made-up',
  });
  identity.answerApi('cms/work-bookings/finish', () => {
    site.business = 'connected';
    return bookings();
  });
  identity.answerApi('cms/config/mcp-servers', () => tools(site.connected));
  identity.answerApi('cms/setup/telegram', () => ({
    telegram: { status: site.telegram, failedAt: null },
  }));
  identity.answerApi('cms/setup/telegram/connect', () => {
    site.telegram = 'connected';
    return { telegram: { status: 'connected', failedAt: null, told: true } };
  });
  identity.answerApi('cms/setup/switches', (request) => {
    if (request.method() === 'PUT') {
      const { id, on } = request.postDataJSON();
      site.on[id] = on;
    }
    return switches();
  });
}

const pastTheScreen = (page) =>
  page.evaluate(() => {
    const wide = [...document.querySelectorAll('[role="tabpanel"] *, [role="dialog"] *')].filter(
      (node) => {
        const { width, right, left } = node.getBoundingClientRect();
        return width > 1 && (right > window.innerWidth + 0.5 || left < -0.5);
      }
    );
    return wide.map((node) => `${node.tagName} ${node.textContent.trim().slice(0, 40)}`);
  });

async function openSetup(page, identity) {
  await identity.signIn('/admin/integrations');
  // The sign-in's own way back to the page must be over first, or it undoes the next step.
  await expect(page.getByRole('heading', { level: 1, name: 'Integrations' })).toBeVisible();
  await page.goto(SETUP);
}

const card = (page, name) => page.getByRole('region', { name, exact: true });

/** A picture of the whole tab, for looking at by hand: SETUP_SHOTS names a folder. */
async function picture(page, viewport, name) {
  if (!process.env.SETUP_SHOTS) return;
  await page.setViewportSize({ width: viewport.width, height: 4200 });
  await page.screenshot({ path: `${process.env.SETUP_SHOTS}/${viewport.width}-${name}.png` });
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  // The colours fade over.
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${process.env.SETUP_SHOTS}/${viewport.width}-${name}-dark.png` });
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  await page.setViewportSize(viewport);
}

const SIZES = [
  ['a desktop', { width: 1360, height: 900 }],
  ['a phone', { width: 390, height: 844 }],
  ['a small phone', { width: 360, height: 740 }],
];

test.describe('the Setup tab', () => {
  test.skip(({ isMobile }) => isMobile, 'measured at three set sizes');

  for (const [size, viewport] of SIZES) {
    test.describe(`on ${size}`, () => {
      test.use({ viewport });

      test('connects, takes a key and turns a switch', async ({ page, identity }) => {
        newServer(identity);
        await openSetup(page, identity);
        await expect(page.getByRole('heading', { name: '3 of 6 are connected' })).toBeVisible();
        await expect(card(page, 'Personal calendar')).toContainText('14 dates are on it.');
        expect(await pastTheScreen(page)).toEqual([]);
        await picture(page, viewport, 'before');

        // Away to the company's page, and back to this tab and not to the Calendar.
        await page.getByRole('button', { name: 'Connect, Business calendar' }).click();
        await expect(card(page, 'Business calendar')).toContainText(
          'Connected as you@example.org.'
        );
        expect(new URL(page.url()).search).toBe('?tab=setup');

        await page.getByRole('button', { name: 'Connect, Messages to you' }).click();
        await expect(card(page, 'Messages to you')).toContainText('Telegram has a message for you');
        await expect(page.getByRole('heading', { name: '5 of 6 are connected' })).toBeVisible();

        await page.getByRole('button', { name: 'Add the Bee key' }).click();
        const box = page.getByRole('dialog');
        await expect(box.getByLabel('Key')).toBeVisible();
        // Once it has slid in.
        await expect.poll(() => pastTheScreen(page), { message: 'the open box' }).toEqual([]);
        if (process.env.SETUP_SHOTS) {
          await page.screenshot({ path: `${process.env.SETUP_SHOTS}/${viewport.width}-key.png` });
        }
        await box.getByLabel('Key').fill('a-made-up-value');
        await box.getByRole('button', { name: 'Save and check' }).click();
        await expect(box).toBeHidden();
        await expect(page.getByRole('button', { name: 'Replace the Bee key' })).toBeVisible();

        const bee = page.getByRole('switch', { name: 'Collect Bee voice notes' });
        await expect(bee).not.toBeChecked();
        await bee.click();
        await expect(bee).toBeChecked();

        await page.getByRole('button', { name: 'What it can do, Replicate' }).click();
        await expect(card(page, 'Replicate')).toContainText('Use the image tools');
        expect(await pastTheScreen(page), 'at the end').toEqual([]);
        await picture(page, viewport, 'after');
      });

      test('says what waits for the server, and keeps the rest', async ({ page, identity }) => {
        newServer(identity);
        for (const route of ['cms/setup/telegram', 'cms/setup/switches']) {
          identity.answerApi(route, {}, { status: 404 });
        }
        await openSetup(page, identity);
        await expect(card(page, 'Messages to you')).toContainText(
          'This starts after the next server deploy.'
        );
        await expect(
          page.getByText('The timers’ switches start after the next server deploy')
        ).toBeVisible();
        await expect(card(page, 'Personal calendar')).toContainText('Connected as');
        await expect(page.getByRole('switch', { name: 'Use a new key at once' })).toBeChecked();
        expect(await pastTheScreen(page)).toEqual([]);
        await picture(page, viewport, 'older-server');
      });
    });
  }
});
