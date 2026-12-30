import { test, expect } from './fixtures/entra.js';
import { openTab } from './fixtures/tabs.js';

/**
 * The admin portal is drawn at 90%, and the public site is not (owner
 * request, 2026-12-29; docs/standards/admin-design-system.md, "Size").
 *
 * One line in index.css does it, `font-size: 90%` on `html[data-admin]`, and
 * every size in rem follows. This file measures what a browser makes of it.
 */

/** The size of every box a Page draws, in the order they are drawn. */
const boxSizes = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('#admin-main *, .site-nav, .site-nav *')]
      // A drawing's own parts follow the drawing. Code-style letters are set to
      // whole pixels on Linux, so their width moves in steps.
      .filter((el) => !el.closest('.sr-only, .font-mono, code') && !el.parentElement.closest('svg'))
      .map((el) => {
        const { width, height } = el.getBoundingClientRect();
        return { name: `${el.tagName} ${el.getAttribute('class')}`, width, height };
      })
  );

const GUIDELINE = {
  id: 'example',
  name: 'example.md',
  purpose: 'An example guideline.',
  etag: '"e1"',
  active: 1,
  text: '# Example',
  versions: [{ version: 1, label: '1.0', savedAt: '2026-12-30T12:00:00.000Z' }],
};

/** What the three Pages ask for before they draw. */
const ANSWERS = {
  'cms/brain/status': { enabled: true },
  'cms/brain/bee': { connected: false, holdWords: [], pending: 0 },
  'cms/writing-guidelines': {
    success: true,
    files: [GUIDELINE],
    readers: [{ id: 'example', label: 'Example tool', reads: true, why: '' }],
    maxChars: 1000,
  },
  getForgeConfig: {
    profile: { wordSoup: '', interestAreas: [], certifications: [], speakingTopics: [] },
    prompts: {
      masterPrompt: 'Example.',
      extraBannedPhrases: [],
      styleRules: { noEmDash: true, noHyphenTells: true, custom: [] },
      publishThreshold: 80,
      autoForge: { enabled: false, dailyLimit: 5 },
    },
  },
};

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

for (const { route, tab, shows } of [
  { route: '/admin/calendar', shows: 'Calendar' },
  { route: '/admin/forge-studio', tab: 'Voice & profile', shows: 'example.md' },
  { route: '/admin/bee', shows: 'Bee' },
]) {
  test(`${route}${tab ? `, ${tab},` : ''} is what a browser at 90% would draw`, async ({
    page,
    identity,
    isMobile,
  }) => {
    test.skip(isMobile, 'a phone keeps its buttons and fields at full size');
    // Fails if: a size is written in pixels, so it stays big while what is
    // around it shrinks.
    for (const [name, body] of Object.entries(ANSWERS)) identity.answerApi(name, body);
    await identity.signIn(route);
    if (tab) await openTab(page, tab);
    await expect(page.getByRole('heading', { name: shows, exact: true }).first()).toBeVisible();
    await page.waitForTimeout(500);
    const portal = await boxSizes(page);

    // The site's own size, in a window as much larger as a browser at 90% has.
    const { width, height } = page.viewportSize();
    await page.addStyleTag({ content: 'html[data-admin] { font-size: 100% !important; }' });
    await page.setViewportSize({
      width: Math.round(width / 0.9),
      height: Math.round(height / 0.9),
    });
    await page.waitForTimeout(500);
    const zoomed = await boxSizes(page);

    expect(portal.length).toBe(zoomed.length);
    const near = (size, full) => Math.abs(size - full * 0.9) <= Math.max(6, full * 0.04);
    const off = portal.filter(
      (box, i) => !near(box.width, zoomed[i].width) || !near(box.height, zoomed[i].height)
    );
    expect(off).toEqual([]);
  });
}
