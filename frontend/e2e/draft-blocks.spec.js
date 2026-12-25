import { test, expect } from './fixtures/entra.js';

/**
 * "Add a block" on Drafts, in a real browser and at both sizes the owner uses.
 * The unit tests cover what is written into the body; only a browser shows
 * that the cursor's place survives the press on the button (the press takes
 * focus away from the body first), that focus comes back to the body after
 * the block, and that the dialog and the drawn block fit a phone. The article
 * is made up.
 */

const FIELDS = {
  title: 'An example article',
  subtitle: 'What the example shows.',
  date: '2026-12-01',
  track: 'build-log',
  part: '',
  tags: ['example'],
  reading: 5,
  body: '## The first part\n\nThe first example paragraph.\n\nThe second example paragraph.',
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

test('a table goes in at the cursor and is drawn in the preview', async ({ page, identity }) => {
  // Answered so its "could not be loaded" notice does not cover the list.
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-12-02' });
  identity.answerApi('cms/drafts', { ok: true, drafts: [DRAFT] });
  identity.answerApi('cms/drafts/d1', { ok: true, draft: { ...DRAFT, fields: FIELDS } });
  await identity.signIn('/admin/drafts');
  await page.getByRole('list', { name: 'Drafts' }).getByRole('button').first().click();

  const body = page.getByLabel('Body (markdown)');
  await expect(body).toHaveValue(FIELDS.body);
  await body.focus();
  const at = FIELDS.body.indexOf('first example');
  await body.evaluate((box, place) => box.setSelectionRange(place, place), at);

  await page.getByRole('button', { name: 'Add a block' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a block' });
  const add = dialog.getByRole('button', { name: 'Add to draft' });
  await expect(add).toBeDisabled();
  await dialog.getByRole('button', { name: 'Table' }).click();
  await dialog
    .getByLabel('Comparison table')
    .fill('Dimension | Option A | Option B\nSetup | one hour | one day');
  await expect(dialog.getByRole('region', { name: 'Block preview' })).toContainText('one hour');

  // The dialog stays inside the screen.
  const box = await dialog.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);

  await add.click();
  await expect(dialog).toBeHidden();
  await expect(body).toBeFocused();
  await expect(body).toHaveValue(
    /first example paragraph\.\n\n<module type="comparison" align="all">.*<\/module>\n\nThe second/
  );
  await expect(page.getByRole('region', { name: 'Preview', exact: true })).toContainText('one day');

  // Nothing on the page is wider than the screen.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
