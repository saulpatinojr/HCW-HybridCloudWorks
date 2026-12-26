import { test, expect } from './fixtures/entra.js';

/**
 * The AI button beside Title and the body and preview carets on Drafts, in a
 * real browser and at both sizes the owner uses: only a browser shows that a
 * column shown alone takes the whole width, and that nothing is wider than a
 * phone. The article is made up.
 */

const FIELDS = {
  title: 'An example article',
  subtitle: 'What the example shows.',
  date: '',
  track: '',
  part: '',
  tags: [],
  reading: null,
  body: '## The first part\n\nThe first example paragraph.',
};
const DRAFT = {
  id: 'd1',
  title: FIELDS.title,
  subtitle: FIELDS.subtitle,
  contentStatus: 'drafting',
  stage: 'draft',
  live: false,
  origin: 'drafts',
  updatedAt: '2026-12-02T10:00:00.000Z',
  etag: '"e1"',
  actions: { edit: true, save: true, sendToReview: true, backToDrafts: false, delete: true },
};

test('a suggested title is picked, and each column can stand alone', async ({
  page,
  identity,
}, testInfo) => {
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-12-02' });
  identity.answerApi('cms/drafts', { ok: true, drafts: [DRAFT] });
  identity.answerApi('cms/drafts/d1', { ok: true, draft: { ...DRAFT, fields: FIELDS } });
  identity.answerApi('cms/drafts/suggest', {
    ok: true,
    field: 'title',
    options: ['Your example ships itself now', 'One file runs the whole example'],
  });
  await identity.signIn('/admin/drafts');
  await page.getByRole('list', { name: 'Drafts' }).getByRole('button').first().click();

  await page.getByRole('button', { name: 'AI: suggest a new title' }).click();
  await page.getByRole('button', { name: 'Your example ships itself now' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(
    'Your example ships itself now'
  );
  await page.screenshot({ path: testInfo.outputPath('suggestions.png'), fullPage: true });

  const body = page.getByLabel('Body (markdown)');
  const preview = page.getByRole('region', { name: 'Preview', exact: true });
  const both = (await body.boundingBox()).width;
  await page.getByRole('button', { name: 'Show only the body' }).click();
  await expect(preview).toBeHidden();
  expect((await body.boundingBox()).width).toBeGreaterThanOrEqual(both);
  await page.screenshot({ path: testInfo.outputPath('body.png'), fullPage: true });
  await page.getByRole('button', { name: 'Show the body and the preview' }).click();
  await page.getByRole('button', { name: 'Show only the preview' }).click();
  await expect(body).toBeHidden();
  await expect(preview).toContainText('Your example ships itself now');

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
