import { expect, test } from '@playwright/test';

/**
 * Whether the parts stacked on one page line up: the same left edge, the same
 * right edge, and one start for every second column (docs/standards/
 * site-design-system.md, "Alignment"). Only a browser can say, so it measures
 * built pages at the owner's screen sizes and on a phone, in both themes.
 *
 * With the trailing slash, as in frame.spec.js.
 */
const PAGES = [
  '/',
  '/about/',
  '/speaking/',
  '/certifications/',
  '/education/',
  '/education/labs/',
  '/tools/',
  '/tools/landing-zone/',
  '/azure/',
  '/aws/',
  '/gcp/',
  '/vmware/',
  '/github/',
  '/finops/',
  '/terraform/',
  '/docker/',
  '/ansible/',
  '/azure/news/',
  '/azure/blog/',
  '/azure/audio/',
  '/azure/frameworks/',
  '/azure/architecture-designs/',
  '/azure/education/',
  '/azure/education/az-900/',
  '/aws/education/',
  '/gcp/education/',
  '/github/workflows/',
  '/terraform/modules/',
  '/docker/desktop/',
  '/docker/sandboxes/',
];

const SIZES = [
  { width: 390, height: 844 },
  { width: 1280, height: 900 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1080 },
];

/** What is out of line on the open page, in words; an empty list when nothing is. */
const outOfLine = (page) =>
  page.evaluate(() => {
    const found = [];
    const near = (a, b) => Math.abs(a - b) <= 1;
    const name = (el) =>
      `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').slice(0, 50)}`;
    const inner = (el) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        left: box.left + parseFloat(style.paddingLeft),
        right: box.right - parseFloat(style.paddingRight),
      };
    };
    const drawn = (el) => {
      const { width, height } = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return width > 1 && height > 1 && !['absolute', 'fixed'].includes(style.position);
    };

    const shell = document.querySelector('main .page-shell');
    if (!shell) return found;
    const edge = inner(shell);

    // The menu row above and the footer below have the page's own edges.
    for (const band of document.querySelectorAll('header .page-width, footer.page-width')) {
      const { left, right } = inner(band);
      if (!near(left, edge.left) || !near(right, edge.right)) found.push(`band ${name(band)}`);
    }
    // Every part starts at the left edge, and none runs past the right one.
    for (const part of [...shell.children].filter(drawn)) {
      const box = part.getBoundingClientRect();
      if (!near(box.left, edge.left)) found.push(`left of ${name(part)}: ${box.left - edge.left}`);
      if (box.right > edge.right + 1)
        found.push(`right of ${name(part)}: ${box.right - edge.right}`);
    }
    // Parts side by side end at the right edge, and share one start for the second.
    for (const kind of ['page-split', 'page-split-wide', 'page-aside', 'article-body-toc']) {
      const starts = new Set();
      for (const row of shell.querySelectorAll(`.${kind}`)) {
        const box = row.getBoundingClientRect();
        if (!near(box.left, edge.left) || !near(box.right, edge.right)) continue;
        const columns = [...row.children].filter(drawn).map((el) => el.getBoundingClientRect());
        const last = Math.max(...columns.map((column) => column.right));
        if (!near(last, edge.right)) found.push(`${kind} ends ${edge.right - last} short`);
        for (const { left } of columns) if (!near(left, edge.left)) starts.add(Math.round(left));
      }
      if (starts.size > 1) found.push(`${kind} starts at ${[...starts].join(', ')}`);
    }
    return found;
  });

test.describe('alignment', () => {
  test.skip(({ isMobile }) => isMobile, 'measured at set sizes, once');

  for (const theme of ['light', 'dark']) {
    test(`the parts of every page share their edges and columns: ${theme}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.addInitScript((value) => window.localStorage.setItem('hcw-theme', value), theme);
      const faults = {};
      for (const path of PAGES) {
        await page.goto(path);
        await page.evaluate(() => document.fonts.ready);
        for (const size of SIZES) {
          await page.setViewportSize(size);
          const found = await outOfLine(page);
          if (found.length > 0) faults[`${path} at ${size.width}`] = found;
        }
      }
      expect(faults).toEqual({});
    });
  }

  test('both halves of About stand on one pair of columns, and neither leaves a gap', async ({
    page,
  }) => {
    await page.goto('/about/');
    await page.evaluate(() => document.fonts.ready);
    const box = (locator) => locator.boundingBox();
    for (const size of SIZES.slice(1)) {
      await page.setViewportSize(size);
      const photo = await box(page.locator('main .page-split').first().locator('> div').first());
      const words = await box(page.locator('main .page-split').first().locator('> div').last());
      const links = await box(page.locator('#contact ul'));
      const form = await box(page.locator('#contact form').locator('..'));
      expect.soft(links.x, `left edge at ${size.width}`).toBeCloseTo(photo.x, 0);
      expect.soft(form.x, `second column at ${size.width}`).toBeCloseTo(words.x, 0);
      expect
        .soft(form.x + form.width, `right edge at ${size.width}`)
        .toBeCloseTo(words.x + words.width, 0);
      expect
        .soft(links.y + links.height, `foot of the links at ${size.width}`)
        .toBeCloseTo(form.y + form.height, 0);
      // The portrait is as tall as the words or taller, and never by much.
      const gap = photo.y + photo.height - (words.y + words.height);
      expect.soft(Math.abs(gap), `foot of the portrait at ${size.width}`).toBeLessThanOrEqual(1);
      const text = await box(page.locator('main .page-split').first().locator('p').last());
      expect
        .soft(photo.y + photo.height - (text.y + text.height), `space under the words`)
        .toBeLessThan(120);
    }
  });

  test('a section’s sentence is under its heading and its link at the right edge', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const part = page.getByTestId('tools-strip');
    const heading = await part.getByRole('heading', { level: 2 }).boundingBox();
    const line = await part.getByText('Upload an export, read the findings.').boundingBox();
    const link = await part.getByRole('link', { name: 'All tools' }).boundingBox();
    const cards = await part.locator('ul').boundingBox();
    expect(line.x).toBeCloseTo(heading.x, 0);
    expect(line.y).toBeGreaterThanOrEqual(heading.y + heading.height);
    expect(link.x + link.width).toBeCloseTo(cards.x + cards.width, 0);
  });
});
