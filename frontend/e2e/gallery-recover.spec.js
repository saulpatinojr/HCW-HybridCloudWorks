import { test, expect } from './fixtures/entra.js';

/**
 * "Bring back old pictures" on the Image Gallery, in a real browser: the
 * result box stays on a small phone's screen even when a picture's title is
 * one long word, as a file name is.
 */
test('the result of a run fits a small phone', async ({ page, identity }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  identity.answerApi('cms/images', { items: [], total: 0, hasMore: false, facets: {} });
  identity.answerApi('cms/images/recover', {
    total: 44,
    looked: 44,
    next: null,
    copied: 41,
    alreadyThere: 0,
    notFound: ['A made-up cover', `${'a-long-file-name_'.repeat(6)}.png`, 'x'.repeat(80)],
    notCopied: [],
  });
  await identity.signIn('/admin/image-gallery');
  await page.getByRole('button', { name: 'Bring back old pictures' }).click();
  const box = page.getByRole('dialog', { name: 'Bring back old pictures' });
  await box.getByRole('button', { name: 'Start' }).click();
  await expect(box.getByRole('status')).toHaveText(/41 brought back, 0 already there, 3 not found/);
  expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});
