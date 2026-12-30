import { expect, test } from '@playwright/test';

/**
 * The site's frame, measured in a browser: the side bar from 768px, the tabs
 * at the foot of a phone's screen, and the page beside them.
 *
 * src/components/shared/Header.test.jsx holds what the menus contain. This
 * holds where they are, which only a browser can say: that the menu covers
 * nothing, that the last line of a page can be read above the tabs, and that
 * no page is wider than the screen. It reads built pages and makes no request
 * for live content, so it needs no server behind it.
 *
 * With the trailing slash: `vite preview` serves another page's file without
 * it (see hydration.spec.js).
 */
const PAGES = [
  '/',
  '/about/',
  '/certifications/',
  '/education/',
  '/education/labs/',
  '/tools/',
  '/tools/landing-zone/',
  '/tools/comparison/',
  '/azure/',
  '/aws/',
  '/gcp/',
  '/vmware/',
  '/github/',
  '/finops/',
  '/terraform/',
  '/docker/',
  '/ansible/',
  '/azure/architecture-designs/',
  '/aws/architecture-designs/',
  '/gcp/education/',
  '/vmware/frameworks/',
  '/github/workflows/',
  '/finops/focus/',
  '/terraform/modules/',
  '/docker/blog/',
  '/ansible/news/',
  '/azure/education/',
  '/azure/education/az-900/',
  '/azure/architecture-designs/secure-2-tier-azure/',
  '/azure/audio/',
  '/azure/frameworks/',
  '/docker/desktop/',
  '/docker/sandboxes/',
  '/speaking/',
];

const HUBS = [
  'azure',
  'aws',
  'gcp',
  'vmware',
  'github',
  'finops',
  'terraform',
  'docker',
  'ansible',
];

const PHONE = { width: 390, height: 844 };
const SMALL_PHONE = { width: 320, height: 640 };
const TABLET = { width: 768, height: 1024 };
const LAPTOP = { width: 1280, height: 720 };

/**
 * What sticks out past the right edge of the screen, as "tag.class: pixels".
 * `body` clips sideways (index.css), so the page's own width does not show it.
 * Something inside a box that scrolls or clips sideways is meant to be there.
 */
const pastTheEdge = (page) =>
  page.evaluate(() => {
    const boxed = (el) => {
      for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
        if (getComputedStyle(up).overflowX !== 'visible') return true;
      }
      return false;
    };
    return [...document.querySelectorAll('main *, header *, footer *')]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return false;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.position === 'fixed') return false;
        return (
          box.right > window.innerWidth + 1 && !el.closest('[aria-hidden="true"]') && !boxed(el)
        );
      })
      .slice(0, 5)
      .map((el) => {
        const by = Math.round(el.getBoundingClientRect().right - window.innerWidth);
        return `${el.tagName.toLowerCase()}.${String(el.getAttribute('class')).slice(0, 60)}: ${by}px`;
      });
  });

const menu = (page) => page.getByRole('navigation', { name: 'Main' });

test.describe('the frame', () => {
  test.skip(({ isMobile }) => isMobile, 'measured at set sizes, once');

  for (const [name, size] of Object.entries({ PHONE, SMALL_PHONE, TABLET, LAPTOP })) {
    test(`no page is wider than the screen: ${name}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(size);
      const wide = {};
      for (const path of PAGES) {
        await page.goto(path);
        await page.evaluate(() => document.fonts.ready);
        const found = await pastTheEdge(page);
        if (found.length > 0) wide[path] = found;
      }
      expect(wide).toEqual({});
    });
  }

  test('a phone has five tabs along the foot, and the page ends above them', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/tools/');
    const box = await menu(page).boundingBox();
    expect(box.y + box.height).toBeLessThanOrEqual(PHONE.height);
    expect(box.y).toBeGreaterThan(PHONE.height - 120);
    await expect(menu(page).getByRole('link')).toHaveCount(5);
    for (const tab of await menu(page).getByRole('link').all()) {
      const { width, height } = await tab.boundingBox();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    }

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const foot = await page.locator('.site-foot').boundingBox();
    expect(foot.y + foot.height).toBeLessThanOrEqual(box.y);
  });

  test('from 768px the menu stands beside the page and covers none of it', async ({ page }) => {
    for (const size of [TABLET, LAPTOP]) {
      await page.setViewportSize(size);
      await page.goto('/azure/');
      const bar = await menu(page).boundingBox();
      const main = await page.locator('#main-content').boundingBox();
      expect(bar.x).toBeGreaterThanOrEqual(0);
      expect(bar.x + bar.width).toBeLessThanOrEqual(main.x);
      // Its places stand in the middle of it.
      const first = await menu(page).getByRole('link', { name: 'Designs' }).boundingBox();
      expect(Math.abs(first.x + first.width / 2 - (bar.x + bar.width / 2))).toBeLessThanOrEqual(1);
      // Everything in it can be reached without scrolling the bar.
      const last = await menu(page)
        .getByRole('button', { name: /theme$/ })
        .boundingBox();
      expect(last.y + last.height).toBeLessThanOrEqual(bar.y + bar.height);
    }
  });

  test('the phone tabs are solid, so the page never shows through their names', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    for (const hub of ['azure', 'vmware', 'terraform', 'docker']) {
      await page.goto(`/${hub}/`);
      const color = await menu(page).evaluate((bar) => getComputedStyle(bar).backgroundColor);
      expect(color).toMatch(/^rgb\(/);
    }
  });

  test('a provider page names no other provider in its frame, and the logo leads home', async ({
    page,
  }) => {
    // Fails if: a row or a list of the other platforms comes back at the top
    // or the foot of a provider's page, or the logo is hidden at some size.
    for (const size of [PHONE, TABLET, LAPTOP]) {
      await page.setViewportSize(size);
      for (const path of ['/azure/', '/aws/news/', '/docker/']) {
        await page.goto(path);
        const [, own] = path.split('/');
        const others = await page
          .locator('header a[href], footer a[href]')
          .evaluateAll(
            (links, [mine, all]) =>
              links
                .map((link) => link.getAttribute('href').split('/')[1])
                .filter((first) => all.includes(first) && first !== mine),
            [own, HUBS]
          );
        expect(others).toEqual([]);
      }
      const logo = page.locator('header').getByRole('link', { name: /^Hybrid Cloud Works/ });
      await logo.filter({ visible: true }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.locator('h1')).toHaveCount(1);
      expect(new URL(page.url()).pathname).toBe('/');
    }
  });

  test('Designs and Articles each open a page of their own from another page', async ({ page }) => {
    await page.setViewportSize(LAPTOP);
    await page.goto('/tools/');
    await menu(page).getByRole('link', { name: 'Designs' }).click();
    await expect(page).toHaveURL(/\/designs\/?$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Designs' })).toBeVisible();
    await menu(page).getByRole('link', { name: 'Articles' }).click();
    await expect(page).toHaveURL(/\/articles\/?$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Articles' })).toBeVisible();
  });

  test('the theme button changes the page and keeps the choice', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize(LAPTOP);
    await page.goto('/tools/');
    const background = () =>
      page.evaluate(() => getComputedStyle(document.querySelector('.site-frame')).backgroundColor);
    const light = await background();
    await menu(page).getByRole('button', { name: 'Dark theme' }).click();
    await expect.poll(background).not.toBe(light);
    await page.reload();
    await expect(menu(page).getByRole('button', { name: 'Light theme' })).toBeVisible();
  });
});
