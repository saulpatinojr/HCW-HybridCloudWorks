import { test, expect } from './fixtures/entra.js';

/**
 * The admin portal is drawn at 90%, and the public site is not (owner
 * request, 2026-12-29; docs/standards/admin-design-system.md, "Size").
 *
 * One line in index.css does it, `font-size: 90%` on `html[data-admin]`, and
 * every size in rem follows. This file measures what a browser makes of it.
 */

/** The page's own text size in pixels, which every size in rem is a share of. */
const rootSize = (page) =>
  page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));

test('the portal is at 90%, and the site is back at 100% after it', async ({
  page,
  identity,
  isMobile,
}) => {
  // Fails if: the size is dropped, is set where the public site gets it too,
  // or stays on the page after the portal closes.
  await page.goto('/about');
  expect(await rootSize(page)).toBe(16);
  await identity.signIn('/admin');
  await expect(page.locator('#admin-main')).toBeVisible();
  expect(await rootSize(page)).toBeCloseTo(14.4, 2);
  // Through the menu, not a fresh load: the mark on <html> has to come off.
  if (isMobile) await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'Your site' }).click();
  await expect(page.locator('#admin-main')).toHaveCount(0);
  expect(await rootSize(page)).toBe(16);
});

test('the smaller portal still fills the window', async ({ page, identity }) => {
  // Fails if: the size is made with a scale or `zoom`, which shrinks a
  // full-height frame with everything else and leaves a gap at the foot.
  await identity.signIn('/admin');
  const main = page.locator('#admin-main');
  await expect(main).toBeVisible();
  const box = await main.boundingBox();
  const screen = page.viewportSize();
  expect(Math.round(box.y + box.height)).toBe(screen.height);
  expect(Math.round(box.x + box.width)).toBe(screen.width);
});

test('a dialog, drawn outside the portal’s own box, is at 90% too', async ({
  page,
  identity,
  isMobile,
}) => {
  test.skip(isMobile, 'a phone’s dialog takes the width of the screen');
  // Fails if: the size is set on the portal's box and not on the page, which
  // dialogs, menus and messages are drawn at the end of.
  await identity.signIn('/admin/certifications');
  await page.getByRole('button', { name: 'Add cert' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add certification' });
  await expect(dialog).toBeVisible();
  // `max-w-2xl` is 672px on the site.
  await expect.poll(async () => Math.round((await dialog.boundingBox()).width)).toBe(605);
});

test('under a finger, buttons stay 44px and a field’s text 16px', async ({
  page,
  identity,
  isMobile,
}) => {
  test.skip(!isMobile, 'a mouse needs no such room');
  // Fails if: the 90% reaches what a finger presses, or a field's text falls
  // under 16px, at which a phone zooms the page in.
  await identity.signIn('/admin/certifications');
  const add = page.getByRole('button', { name: 'Add cert' });
  await expect(add).toBeVisible();
  expect((await add.boundingBox()).height).toBeGreaterThanOrEqual(44);
  const field = page.locator('#admin-main input').first();
  await expect(field).toBeVisible();
  const text = await field.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(text).toBeGreaterThanOrEqual(16);
});
