import { test, expect } from './fixtures/entra.js';
import { SCANNED_ADMIN_PAGES } from './fixtures/contrast-pages.js';

/**
 * Health's Overview in a real browser (owner request 2026-12-23): each item of
 * the strip shows only its own cards, Reset shows them all, "See its check"
 * lands on that check, and nothing reaches past the screen on a small phone.
 *
 * Signed in through the credential-free identity in fixtures/entra.js. The
 * answers are the made-up ones the contrast scan uses, with one alert added.
 */
const HEALTH = SCANNED_ADMIN_PAGES.find((page) => page.route === '/admin/health');
const ALERT = {
  id: 'alert-example-1',
  alertType: 'link_rot_detected',
  status: 'open',
  severity: 'warning',
  updatedAt: '2026-12-21T06:00:00.000Z',
  brokenCount: 1,
  checkedCount: 40,
  sampleBroken: [{ url: `https://example.com/${'a-long-address-'.repeat(8)}`, status: 404 }],
};

async function openHealth(page, identity) {
  const snapshot = { ...HEALTH.api.getOpsHealthSnapshot(), alerts: [ALERT] };
  identity.answerApi('getOpsHealthSnapshot', snapshot);
  identity.answerApi('cms/health/probe-results', HEALTH.api['cms/health/probe-results']());
  identity.answerApi('cms/content-archive', HEALTH.api['cms/content-archive']());
  await identity.signIn('/admin/health');
  await expect(page.getByTestId('archive-switch')).toBeVisible();
}

const strip = (page) => page.getByRole('group', { name: 'Health at a glance' });
const heading = (page, name) => page.getByRole('heading', { name, exact: true });
/** How far the page's own content reaches past the screen. */
const overflow = (page) =>
  page.evaluate(() => {
    const main = document.getElementById('admin-main');
    return Math.max(
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
      main.scrollWidth - main.clientWidth
    );
  });

for (const [size, viewport] of [
  ['a desktop', { width: 1280, height: 900 }],
  ['a small phone', { width: 360, height: 740 }],
]) {
  test(`each item of the strip filters the cards and Reset shows them all, on ${size}`, async ({
    page,
    identity,
  }) => {
    await page.setViewportSize(viewport);
    await openHealth(page, identity);
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    // Five radio buttons of one size, each with one of the three words.
    const items = strip(page).locator('label');
    await expect(items).toHaveCount(5);
    await expect(items.filter({ hasText: /Healthy|Degraded|Critical/ })).toHaveCount(5);
    const sizes = await items.evaluateAll((labels) =>
      labels.map((label) => {
        const box = label.getBoundingClientRect();
        return `${Math.round(box.width)}x${Math.round(box.height)}`;
      })
    );
    expect(new Set(sizes).size, sizes.join(' ')).toBe(1);

    for (const [item, shown] of [
      [/^Runtime config/, 'Pipeline Readiness'],
      [/^Open alerts/, 'Workflow Alerts'],
      [/^Publish failures/, 'Publishing Operations'],
      [/^Identity/, 'Token claims'],
      [/^Labs probe/, 'Labs no-op probe'],
    ]) {
      const radio = strip(page).getByRole('radio', { name: item });
      await radio.click();
      await expect(radio).toBeChecked();
      await expect(heading(page, shown)).toBeVisible();
      await expect(heading(page, 'Archive')).toHaveCount(0);
      await expect(page.getByRole('group', { name: /^How to resolve/ }).first()).toBeVisible();
      expect(await overflow(page), `${item}`).toBeLessThanOrEqual(0);
    }

    // The arrow keys move the choice, as on any radio button.
    await page.keyboard.press('ArrowLeft');
    await expect(heading(page, 'Token claims')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(heading(page, 'Labs no-op probe')).toBeVisible();

    // The choice is in the address, so a reload keeps it.
    await page.reload();
    await expect(heading(page, 'Labs no-op probe')).toBeVisible();
    await strip(page).getByRole('button', { name: 'Reset' }).click();
    await expect(heading(page, 'Pipeline Readiness')).toBeVisible();
    await expect(heading(page, 'Labs no-op probe')).toHaveCount(0);
  });
}

test('a cause of the Hub’s word and "See its check" both land on that check, marked', async ({
  page,
  identity,
}) => {
  await openHealth(page, identity);
  await page.getByTestId('hub-causes').getByRole('link', { name: 'RSS fetch job' }).click();
  const rss = page.locator('[data-probe="rss-fetch"]');
  await expect(rss).toHaveAttribute('data-linked', 'true');
  await expect(rss).toBeInViewport();

  await page.goBack();
  await page
    .locator('[data-guide="queue-sla"]')
    .getByRole('link', { name: 'See its check' })
    .click();
  await expect(page.locator('[data-probe="queue-sla"]')).toHaveAttribute('data-linked', 'true');
  await expect(rss).not.toHaveAttribute('data-linked', 'true');
});
