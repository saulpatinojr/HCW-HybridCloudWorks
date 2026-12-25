import { test, expect } from './fixtures/entra.js';

/**
 * The AI writer on Drafts (ADR 0053), in a real browser and at both sizes the
 * owner uses: New draft shows the link box, and the compare screen fits and
 * can be read. The unit tests cover what is sent. The article is made up.
 */
const FIELDS = {
  title: 'An example article',
  subtitle: 'What the example shows.',
  tags: ['example'],
  body: '## The first part\n\nThe first example paragraph.',
};
const DRAFT = {
  id: 'd1',
  title: FIELDS.title,
  stage: 'draft',
  contentStatus: 'drafting',
  etag: '"e1"',
  actions: { edit: true, save: true, sendToReview: true, backToDrafts: false, delete: true },
};
const REFERENCES = [
  { url: 'https://example.com/a', title: 'An example page', origin: 'source', works: true },
];
const SUGGESTION = {
  title: 'Ten widgets is the limit',
  subtitle: 'What to do at ten.',
  tags: [],
  issues: [],
  body: '## One\n\nThe suggested paragraph.\n\n<module type="comparison" align="all">{"columns":["Dimension","One","Two"],"rows":[["Setup","an hour","a day"]]}</module>',
};

async function fits(page, dialog) {
  // A dialog slides in; it is measured once it has stopped.
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((move) => move.finished)));
  const box = await dialog.boundingBox();
  const { width } = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
}

test('New draft shows the link box, and the two versions can be compared', async ({
  page,
  identity,
}) => {
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-12-02' });
  identity.answerApi('cms/drafts', { ok: true, drafts: [DRAFT] });
  const draftWriter = { status: 'complete', suggestion: SUGGESTION, references: REFERENCES };
  identity.answerApi('cms/drafts/d1', {
    ok: true,
    draft: { ...DRAFT, fields: FIELDS, draftWriter },
  });
  await identity.signIn('/admin/drafts');

  await page.getByRole('button', { name: 'New draft' }).click();
  const start = page.getByRole('dialog', { name: 'New draft' });
  await expect(start.getByLabel('Web link')).toBeInViewport();
  await expect(start.getByRole('button', { name: 'Start blank' })).toBeVisible();
  await fits(page, start);
  await page.keyboard.press('Escape');

  await page.getByRole('list', { name: 'Drafts' }).getByRole('button').first().click();
  await page.getByRole('button', { name: 'Compare versions' }).click();
  const compare = page.getByRole('dialog', { name: 'Compare versions' });
  await expect(compare.getByRole('region', { name: 'Suggested version' })).toContainText('an hour');
  await fits(page, compare);
  await page.keyboard.press('Escape');

  await page.getByRole('checkbox', { name: 'An example page' }).check();
  await page.getByRole('button', { name: 'Add 1 to article' }).click();
  await expect(page.getByLabel('Body (markdown)')).toHaveValue(/## Further reading/);
  await expect(page.getByRole('checkbox', { name: 'An example page' })).toBeDisabled();
});
