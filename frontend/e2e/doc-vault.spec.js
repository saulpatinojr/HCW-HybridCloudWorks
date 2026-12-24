import { test, expect } from './fixtures/entra.js';

/**
 * The Doc Vault's layout in a real browser (owner request 2026-12-23): the
 * categories as a rail, the documents as rows with their actions, and a
 * document that opens in place of the list and gives the list back.
 *
 * The unit tests (DocVaultPage.test.jsx) cover what each control does. Only a
 * browser shows what the layout is for: that a row's facts sit in columns on a
 * desktop and fold into one card on a phone without the page scrolling
 * sideways, and that the rail stays beside the list.
 *
 * Signed in through the credential-free identity in fixtures/entra.js, with
 * the API answered at the network boundary. Every title here is made up.
 */

const doc = (id, title, category, over = {}) => ({
  id,
  title,
  category,
  tags: ['example'],
  source: 'pasted',
  relatedLink: null,
  version: 1,
  bodyBytes: 1200,
  fileRecord: false,
  createdAt: '2026-10-01T09:00:00.000Z',
  updatedAt: '2026-10-01T09:00:00.000Z',
  deletedAt: null,
  purgeAt: null,
  etag: `"${id}"`,
  ...over,
});

const DOCUMENTS = [
  doc('doc-letter', 'Example cover letter', 'Letter', { updatedAt: '2026-10-20T09:00:00.000Z' }),
  doc('doc-notes', 'Example notes with a title long enough to wrap on a phone', 'Notes', {
    version: 4,
    tags: ['example', 'notes', 'azure'],
  }),
  doc('doc-invoice', 'Example invoice', 'Invoice', {
    fileRecord: true,
    bodyBytes: 0,
    source: 'uploaded',
    updatedAt: '2026-10-22T09:00:00.000Z',
  }),
];

const FILES = [
  {
    id: 'att-invoice',
    documentId: 'doc-invoice',
    name: 'example-invoice.pdf',
    kind: 'pdf',
    bytes: 345000,
    addedAt: '2026-10-22T09:00:00.000Z',
    title: 'Example invoice',
    category: 'Invoice',
    tags: ['example'],
    fileRecord: true,
  },
];

test.beforeEach(async ({ identity }) => {
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-10-27' });
  identity.answerApi('cms/doc-vault', {
    ok: true,
    view: 'active',
    documents: DOCUMENTS,
    total: DOCUMENTS.length,
    matching: DOCUMENTS.length,
    truncated: false,
    limit: 500,
    counts: { Template: 0, Application: 0, Letter: 1, Invoice: 1, Notes: 1, Other: 0 },
    tags: [{ tag: 'example', count: 3 }],
  });
  identity.answerApi('cms/doc-vault/files', {
    ok: true,
    files: FILES,
    truncated: false,
    maxBytes: 20 * 1024 * 1024,
  });
  identity.answerApi('cms/doc-vault/doc-letter', {
    ok: true,
    document: { ...DOCUMENTS[0], body: '# Example\n\nAn example letter.' },
    versions: [],
  });
  identity.answerApi('cms/doc-vault/doc-letter/attachments', {
    ok: true,
    attachments: [],
    limit: 10,
    maxBytes: 20 * 1024 * 1024,
  });
  await identity.signIn('/admin/doc-vault');
});

// Fails if the rail or the rows are taken out, or a row stops naming its kind and size.
test('lists the documents in rows beside the category rail', async ({ page }) => {
  const rail = page.getByRole('navigation', { name: 'Categories' });
  await expect(rail.getByRole('button', { name: 'All documents, 3 documents' })).toBeVisible();
  const rows = page.getByRole('list', { name: 'Documents' }).getByRole('listitem');
  await expect(rows).toHaveCount(3);
  // Newest first, and the stored file says what it is and how big.
  await expect(rows.first()).toContainText('Example invoice');
  await expect(rows.first()).toContainText('PDF');
  await expect(rows.first()).toContainText('337 KB');

  await rail.getByRole('button', { name: 'Letter, 1 document' }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole('heading', { name: /^Letter/ })).toBeVisible();
});

// Fails if a row, the toolbar or the rail is wider than the screen it is on.
test('fits the screen without scrolling sideways', async ({ page }) => {
  await expect(page.getByRole('list', { name: 'Documents' })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

// Fails if opening a document leaves the list on screen, or Back does not bring it back.
test('opens a document in place of the list and goes back', async ({ page }) => {
  await page
    .getByRole('list', { name: 'Documents' })
    .getByRole('button', { name: /^Example cover letter/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Example cover letter' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Documents' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to the list' }).click();
  await expect(page.getByRole('list', { name: 'Documents' })).toBeVisible();
});
