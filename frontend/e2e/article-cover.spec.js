import { test, expect } from './fixtures/entra.js';

/**
 * The newest article at the top of a provider's list: its picture keeps to its
 * own half, however tall the words beside it make the card. With a long title
 * the picture grew to the card's height, took the width its shape asked for,
 * and ran under the words. Only a browser can say, so it measures one.
 */
const LONG =
  'Public preview: an example service moves its example capabilities to another example license this example year';

test('the newest article’s picture never runs under its words', async ({ page, identity }) => {
  identity.answerApi('public/content', {
    items: [
      {
        id: 'content-1',
        type: 'blog',
        provider: 'azure',
        slug: 'example-article',
        Title: LONG,
        Summary: `${LONG}. ${LONG}. ${LONG}.`,
        publishedDate: '2026-12-01',
      },
    ],
    total: 1,
  });
  await page.goto('/azure/blog/');
  const lead = page.locator('main article').first();
  await expect(lead.getByRole('link', { name: 'Read this article' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [390, 768, 1024, 1280, 1440, 1600, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const card = await lead.boundingBox();
    const picture = await lead.locator('[data-cover-art]').boundingBox();
    const words = await lead.getByText('Newest, ').boundingBox();
    const right = picture.x + picture.width;
    if (width >= 1024) {
      expect.soft(right, `right edge of the picture at ${width}`).toBeLessThanOrEqual(words.x);
      expect.soft(picture.height, `height at ${width}`).toBeGreaterThan(card.height - 4);
    } else {
      expect
        .soft(picture.y + picture.height, `foot of the picture at ${width}`)
        .toBeLessThanOrEqual(words.y);
      expect.soft(picture.width, `width at ${width}`).toBeGreaterThan(card.width - 4);
    }
  }
});
