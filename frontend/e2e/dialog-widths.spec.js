import { test, expect } from './fixtures/entra.js';
import { openTab } from './fixtures/tabs.js';

/**
 * Admin dialogs that ask for `sm:max-w-2xl` are 672px wide at most on a
 * desktop screen (#1975).
 *
 * `max-w-2xl` is Tailwind's 42rem (672px). While `src/index.css` set
 * `--container-2xl: 1400px`, the same class gave these dialogs 1400px, almost
 * the whole width of a desktop screen. The unit test
 * (src/index-css-container.test.js) holds the stylesheet; this one measures
 * the result in a browser, on three dialogs that use the class.
 *
 * Signed in through the credential-free identity in fixtures/entra.js, with
 * the API answered at the network boundary. Each dialog opens empty.
 *
 * Fails if `--container-2xl` (or any wider size) comes back for `max-w-2xl`,
 * or if one of these dialogs moves to a wider class.
 */

const DESKTOP = { width: 1440, height: 900 };
const MOST = 672;

async function dialogWidth(page, name) {
  const dialog = page.getByRole('dialog', { name });
  await expect(dialog).toBeVisible();
  // The open animation scales the box; wait for it to settle.
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return box ? Math.round(box.width) : 0;
    })
    .toBeGreaterThan(0);
  await page.waitForTimeout(300);
  const box = await dialog.boundingBox();
  return Math.round(box.width);
}

test.describe('admin dialogs are no wider than max-w-2xl on a desktop (#1975)', () => {
  test.skip(({ isMobile }) => isMobile, 'measured at a desktop width only');
  test.use({ viewport: DESKTOP });

  test.beforeEach(({ identity }) => {
    identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
  });

  test('the certification editor', async ({ page, identity }) => {
    await identity.signIn('/admin/certifications');
    await page.getByRole('button', { name: 'Add cert' }).click();
    const width = await dialogWidth(page, 'Add Certification');
    expect(width).toBeLessThanOrEqual(MOST);
    expect(width).toBeGreaterThan(560);
  });

  test('the evidence import dialog', async ({ page, identity }) => {
    identity.answerApi('cms/ambassador/programs', { items: [] });
    identity.answerApi('cms/ambassador/applications', { items: [] });
    identity.answerApi('cms/ambassador/evidence', { items: [] });
    await identity.signIn('/admin/ambassador');
    await openTab(page, 'Evidence');
    await page.getByRole('button', { name: 'Import from Speaking' }).click();
    const width = await dialogWidth(page, 'Import from Speaking');
    expect(width).toBeLessThanOrEqual(MOST);
    expect(width).toBeGreaterThan(560);
  });

  test('the Listen & Learn book dialog', async ({ page, identity }) => {
    await identity.signIn('/admin/listen-and-learn');
    await page.getByRole('button', { name: 'New book or course' }).first().click();
    const width = await dialogWidth(page, 'New book or course');
    expect(width).toBeLessThanOrEqual(MOST);
    expect(width).toBeGreaterThan(560);
  });
});
