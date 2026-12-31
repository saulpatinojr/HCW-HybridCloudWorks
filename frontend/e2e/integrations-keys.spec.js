import { test, expect } from './fixtures/entra.js';

/**
 * Admin → Integrations → Keys: the filters, a row that opens, and "Activate
 * now", in a real browser. On a desktop and on a small phone nothing may
 * reach past the screen, open filter lists included.
 *
 * Signed in through the credential-free identity in fixtures/entra.js. The
 * key names are the catalogue's; every state, date and answer is made up.
 */

const AT = '2026-12-01T10:00:00.000Z';
const READY = { available: true, unavailableReason: null, checkedWith: [], last: null };

const key = (secret, label, section, state, extra = {}) => ({
  secret,
  setting: secret.replaceAll('-', '_'),
  section,
  label,
  help: 'What this key is for, in one made-up sentence.',
  state,
  generatable: false,
  hasLivenessCheck: true,
  lastWriteAt: AT,
  lastWriteBy: 'owner@example.com',
  lastOkAt: state === 'live' ? AT : null,
  lastFailAt: state === 'failing' ? AT : null,
  lastFailStatus: state === 'failing' ? 401 : null,
  lastFailDetail:
    state === 'failing' ? 'The made-up service says this key was withdrawn last week.' : null,
  activation: READY,
  ...extra,
});

const answer = (openai = 'pending') => ({
  success: true,
  activation: { enabled: true, updatedAt: AT },
  sections: [],
  secrets: [
    key('GEMINI-API-KEY', 'Google Gemini', 'gen-ai', 'live'),
    key('OPENAI-API-KEY', 'OpenAI', 'gen-ai', openai),
    key('YOUTUBE-API-KEY', 'YouTube Data API', 'content', 'failing'),
    key('TELEGRAM-CHAT-ID', 'Telegram — chat id', 'communication', 'never', { lastWriteAt: null }),
    key('AGENT-NOTES-SITE-KEY', 'Agent Vault — site key', 'platform', 'live'),
  ],
});

/** Inside the tab only: the menu's row of Pages above it scrolls sideways on a phone by design. */
const pastTheScreen = (page) =>
  page.evaluate(() => {
    const wide = [...document.querySelectorAll('[role="tabpanel"] *')].filter((node) => {
      const { width, right, left } = node.getBoundingClientRect();
      return width > 1 && (right > window.innerWidth + 0.5 || left < -0.5);
    });
    return wide.map((node) => `${node.tagName} ${node.textContent.trim().slice(0, 40)}`);
  });

const SIZES = [
  ['a desktop', { width: 1280, height: 900 }],
  ['a small phone', { width: 360, height: 740 }],
];

test.describe('the Keys tab', () => {
  test.skip(({ isMobile }) => isMobile, 'measured at two set sizes');

  for (const [name, viewport] of SIZES) {
    test.describe(`on ${name}`, () => {
      test.use({ viewport });

      test('filters, opens a row and activates a key', async ({ page, identity }) => {
        let openai = 'pending';
        identity.answerApi('cms/calendar-alerts', { today: '2026-12-01', alerts: [] });
        identity.answerApi('cms/integration-status', { statuses: {} });
        identity.answerApi('cms/secrets', () => answer(openai));
        identity.answerApi('cms/secrets/activation', () => {
          openai = 'live';
          return {
            success: true,
            activated: true,
            result: 'active',
            message: 'OpenAI accepted the key. In use now.',
          };
        });
        await identity.signIn('/admin/integrations');
        // The sign-in's own way back to the page must be over first, or it undoes the next step.
        await expect(page.getByRole('heading', { level: 1, name: 'Integrations' })).toBeVisible();
        await page.goto('/admin/integrations?tab=keys');
        await expect(page.getByText('Showing 9 of 9 keys')).toBeVisible();
        expect(await pastTheScreen(page)).toEqual([]);

        for (const menu of ['Type', 'Vendor', 'Service', 'Status']) {
          const button = page.getByRole('button', { name: menu, exact: true });
          await button.click();
          await expect(button).toHaveAttribute('aria-expanded', 'true');
          expect(await pastTheScreen(page), `the ${menu} list`).toEqual([]);
          await page.keyboard.press('Escape');
        }

        await page.getByRole('button', { name: 'Pending 1' }).click();
        await expect(page.getByText('Showing 1 of 9 keys')).toBeVisible();
        await page.getByRole('button', { name: 'Activate OpenAI now' }).click();
        await expect(page.getByText('OpenAI accepted the key. In use now.').first()).toBeVisible();
        await expect(page.getByRole('button', { name: 'Active 3' })).toBeVisible();
        await page.getByRole('button', { name: 'Clear all filters' }).click();

        for (const label of ['OpenAI', 'Agent Vault Meta Koda Key']) {
          await page.getByRole('button', { name: `Details of ${label}` }).click();
        }
        await expect(page.getByLabel('New value for OpenAI')).toBeVisible();
        await expect(page.getByText(/hcw-vault-set vault_agent_notes_koda_key/)).toBeVisible();
        expect(await pastTheScreen(page), 'with rows open').toEqual([]);
        if (process.env.KEYS_SHOTS) {
          await page.setViewportSize({ width: viewport.width, height: 3200 });
          await page.screenshot({ path: `${process.env.KEYS_SHOTS}/${viewport.width}.png` });
        }
      });
    });
  }
});
