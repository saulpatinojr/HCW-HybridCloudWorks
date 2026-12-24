/**
 * A document added to an evidence item is read and fills the form
 * (2026-12-24). Two servers are modelled: one that lists text documents and
 * has the scan route, and the older one that is live until the next server
 * deploy, against which the form must stay usable. Every name is made up.
 */
import { test, expect } from './fixtures/entra.js';
import { openTab } from './fixtures/tabs.js';

const EXAMPLE_PROGRAM = {
  id: 'program-example',
  name: 'Example Program',
  provider: 'Example Vendor',
  category: 'community-expert',
  enabled: true,
  order: 1,
  membershipStatus: 'none',
  requirements: [],
  evidenceTypes: [],
  technologies: ['Azure'],
};

const STORED = {
  id: '0_att-1',
  documentId: 'doc-certificate',
  name: 'Example certificate.pdf',
  title: 'Example certificate',
  kind: 'pdf',
  category: 'Certificate',
  tags: [],
  bytes: 48_000,
  addedAt: '2026-11-02T09:00:00.000Z',
};
const WRITTEN = {
  id: 'doc-notes',
  title: 'Example talk notes',
  category: 'Other',
  tags: ['Example'],
  bodyBytes: 900,
  updatedAt: '2026-11-03T09:00:00.000Z',
};

function answerAmbassador(identity) {
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
  identity.answerApi('cms/ambassador/programs', { items: [EXAMPLE_PROGRAM] });
  identity.answerApi('cms/ambassador/applications', { items: [] });
  identity.answerApi('cms/ambassador/evidence', { items: [] });
}

async function openEditor(page, identity) {
  await identity.signIn('/admin/ambassador');
  await openTab(page, 'Evidence');
  await page.getByRole('button', { name: 'Add evidence', exact: true }).first().click();
  const editor = page.getByRole('dialog', { name: 'Add evidence' });
  await expect(editor).toBeVisible();
  return editor;
}

const fitsThePage = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('a text document chosen from the vault is read, fills the form and marks what is left', async ({
  page,
  identity,
}, testInfo) => {
  answerAmbassador(identity);
  identity.answerApi('cms/doc-vault/files', {
    ok: true,
    truncated: false,
    maxBytes: 20 * 1024 * 1024,
    files: [STORED],
    documents: [WRITTEN],
  });
  const asked = [];
  identity.answerApi('cms/doc-vault/doc-notes/scan', (request) => {
    asked.push(request.postDataJSON());
    return {
      ok: true,
      target: 'evidence',
      source: { documentId: 'doc-notes', attachmentId: null, kind: 'text' },
      truncated: false,
      fields: {
        title: 'Example Talk',
        date: '2026-04-02',
        technology: ['Azure'],
        metrics: { attendees: 120 },
      },
    };
  });
  const editor = await openEditor(page, identity);

  await editor.getByRole('button', { name: 'Choose from the vault' }).click();
  const picker = page.getByRole('dialog', { name: /vault/i }).last();
  await expect(picker.getByRole('checkbox', { name: /Example certificate/ })).toBeVisible();
  await picker.getByLabel('Type').selectOption('text');
  await expect(picker.getByRole('checkbox', { name: /Example certificate/ })).toHaveCount(0);
  await picker.getByRole('checkbox', { name: /Example talk notes/ }).check();
  await page.screenshot({ path: testInfo.outputPath('picker-with-documents.png') });
  await picker.getByRole('button', { name: 'Add 1 file' }).click();

  await expect(editor.getByLabel('Title *')).toHaveValue('Example Talk');
  await expect(editor.getByLabel('Date *')).toHaveValue('2026-04-02');
  await expect(editor.getByLabel('Attendees')).toHaveValue('120');
  await expect(
    editor.getByText('Filled from this document: Title, Date, Technology, Attendees.')
  ).toBeVisible();
  expect(asked).toEqual([{ target: 'evidence' }]);

  // What the reading did not give is marked, in words as well as colour.
  await expect(editor.getByLabel('URL')).toHaveAccessibleDescription('Still needed');
  await expect(editor.getByLabel('Title *')).not.toHaveAccessibleDescription('Still needed');
  const [filled, empty] = await Promise.all(
    ['Title *', 'URL'].map((label) =>
      editor.getByLabel(label).evaluate((box) => getComputedStyle(box).backgroundColor)
    )
  );
  expect(empty).not.toBe(filled);
  await editor.getByLabel('Title *').scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('filled-and-still-needed.png') });
  expect(await fitsThePage(page)).toBe(true);
});

test('against the server that is live before the deploy, the form still works by hand', async ({
  page,
  identity,
}, testInfo) => {
  answerAmbassador(identity);
  // No `documents`, and no scan route: what the older server answers.
  identity.answerApi('cms/doc-vault/files', {
    ok: true,
    truncated: false,
    maxBytes: 20 * 1024 * 1024,
    files: [STORED],
  });
  identity.answerApi('cms/doc-vault/doc-certificate/scan', {}, { status: 404 });
  const editor = await openEditor(page, identity);

  await editor.getByRole('button', { name: 'Choose from the vault' }).click();
  const picker = page.getByRole('dialog', { name: /vault/i }).last();
  await expect(picker.getByRole('note')).toContainText('after the next server deploy');
  await picker.getByRole('checkbox', { name: /Example certificate/ }).check();
  await picker.getByRole('button', { name: 'Add 1 file' }).click();

  await expect(
    editor.getByText('Reading a document arrives with the next server deploy.', { exact: false })
  ).toBeVisible();
  await expect(editor.getByText('Still needed')).toHaveCount(0);
  await editor.getByLabel('Title *').fill('Typed by hand');
  await expect(editor.getByLabel('Title *')).toHaveValue('Typed by hand');
  await page.screenshot({ path: testInfo.outputPath('older-server.png') });
});
