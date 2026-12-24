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

/** The second box of a permanent delete: which pictures are still in use, and by what (2026-12-24). */
test('deleting several pictures asks about the ones still in use, on a small phone too', async ({
  page,
  identity,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const items = Array.from({ length: 21 }, (_, i) => ({
    id: `p${i}`,
    galleryCollection: 'curated_article_images',
    title: i === 0 ? `${'a-long-file-name_'.repeat(6)}.png` : `Made-up cover ${i}`,
    imageUrl: '',
    customTags: [],
  }));
  const sent = [];
  identity.answerApi('cms/images', { items, total: 21, hasMore: false, facets: {} });
  identity.answerApi('cms/images/bulk', (request) => {
    const body = request.postDataJSON();
    sent.push(body);
    return {
      results: body.items.map(({ id }) =>
        body.force
          ? { id, ok: true }
          : { id, ok: false, inUse: true, usedBy: [{ id: `page-${id}`, title: `Article ${id}` }] }
      ),
    };
  });
  await identity.signIn('/admin/image-gallery');
  await page.getByLabel('Select Made-up cover 1', { exact: true }).check();
  await page.getByRole('button', { name: /^select all/i }).click();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete permanently' }).click();

  const box = page.getByRole('dialog', { name: '21 pictures are still in use' });
  await expect(box).toContainText('Used by: Article p20');
  expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await expect(box.getByRole('button', { name: 'Keep them' })).toBeInViewport();
  await box.getByRole('button', { name: 'Delete these too' }).click();
  await expect(page.getByText('21 images deleted permanently.')).toBeVisible();
  expect(sent.filter((body) => body.force).flatMap((body) => body.items)).toHaveLength(21);
});
