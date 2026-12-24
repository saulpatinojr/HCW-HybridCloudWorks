import { test, expect } from './fixtures/entra.js';

/**
 * The Doc Vault's two additions of 2026-12-24, in a real browser: a folder
 * the owner adds on the rail and files a document in, and "Write notes with
 * AI" in the Edit form of a stored file. Then the same page against a server
 * from before both (no folder list in its answer, a bare 404 on the new
 * routes), which must stay usable.
 *
 * The unit tests (DocVaultFolders.test.jsx) cover each control and each
 * refusal. Only a browser shows the whole path: the name box takes the
 * keyboard, the new folder is in the form's Category pull-down, and the
 * notes land in the box the owner then saves.
 *
 * Signed in through the credential-free identity in fixtures/entra.js, with
 * the API answered at the network boundary. Every title here is made up.
 */

const BUILT_IN = ['Template', 'Application', 'Letter', 'Invoice', 'Notes', 'Other'];

const doc = (id, title, category, over = {}) => ({
  id,
  title,
  category,
  tags: [],
  source: 'pasted',
  relatedLink: null,
  version: 1,
  bodyBytes: 0,
  fileRecord: false,
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  deletedAt: null,
  purgeAt: null,
  etag: `"${id}"`,
  ...over,
});

const CERTIFICATE = doc('doc-cert', 'Example certificate', 'Other', {
  fileRecord: true,
  source: 'uploaded',
});
const NOTES = '- An example certificate of completion.\n- Number EX-0042, issued 14 March 2026.';

/** A small vault the routes below answer from, so an added folder is there on the next read. */
function vault({ folders }) {
  const state = { documents: [CERTIFICATE], own: folders ? [...folders] : null, posts: [] };
  const count = (name) => state.documents.filter((d) => d.category === name).length;
  state.list = () => ({
    ok: true,
    view: 'active',
    documents: state.documents,
    total: state.documents.length,
    truncated: false,
    counts: Object.fromEntries(BUILT_IN.map((name) => [name, count(name)])),
    tags: [],
    // A server from before the owner's own folders sends no folder list at all.
    ...(state.own
      ? {
          folders: [
            ...BUILT_IN.map((name) => ({ name, builtIn: true, count: count(name) })),
            ...state.own.map((name) => ({ name, builtIn: false, count: count(name) })),
          ],
        }
      : {}),
  });
  return state;
}

async function open(identity, state) {
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-12-24' });
  identity.answerApi('cms/doc-vault', (request) => {
    if (request.method() !== 'POST') return state.list();
    const { fields } = request.postDataJSON();
    const made = doc('doc-new', fields.title, fields.category);
    state.documents.push(made);
    state.posts.push(fields);
    return { ok: true, outcome: 'created', document: { ...made, body: fields.body } };
  });
  identity.answerApi('cms/doc-vault/files', { ok: true, files: [], truncated: false });
  identity.answerApi('cms/doc-vault/doc-cert', {
    ok: true,
    document: { ...CERTIFICATE, body: '' },
    versions: [],
  });
  identity.answerApi('cms/doc-vault/doc-new', (request) => ({
    ok: true,
    document: { ...state.documents.at(-1), body: 'Example text.' },
    versions: [],
    method: request.method(),
  }));
  for (const id of ['doc-cert', 'doc-new']) {
    identity.answerApi(`cms/doc-vault/${id}/attachments`, { ok: true, attachments: [], limit: 10 });
  }
  if (state.own) {
    identity.answerApi('cms/doc-vault/folders', (request) => {
      const { name } = request.postDataJSON();
      state.own.push(name);
      return { ok: true, folder: { name, builtIn: false, count: 0 } };
    });
    identity.answerApi('cms/doc-vault/doc-cert/notes', { ok: true, notes: NOTES });
  } else {
    // What the host answers for a route the server does not have: no code of its own.
    for (const route of ['cms/doc-vault/folders', 'cms/doc-vault/doc-cert/notes']) {
      identity.answerApi(route, {}, { status: 404 });
    }
  }
  await identity.signIn('/admin/doc-vault');
}

const rail = (page) => page.getByRole('navigation', { name: 'Categories' });

// Fails if "New folder" is gone, the folder does not reach the rail or the
// form's Category pull-down, or the document is sent without it.
test('adds a folder and files a document in it', async ({ page, identity }) => {
  const state = vault({ folders: [] });
  await open(identity, state);

  await rail(page).getByRole('button', { name: 'New folder' }).click();
  const box = rail(page).getByLabel('Name of the new folder');
  await expect(box).toBeFocused();
  await box.fill('Example papers');
  await box.press('Enter');

  const folder = rail(page).getByRole('button', { name: 'Example papers, 0 documents' });
  await expect(folder).toBeVisible();
  // An empty folder of the owner's own can be removed; a built-in one cannot.
  await expect(
    rail(page).getByRole('button', { name: 'Remove the folder Example papers' })
  ).toBeVisible();
  await expect(rail(page).getByRole('button', { name: 'Remove the folder Other' })).toHaveCount(0);

  await folder.click();
  await page.getByRole('button', { name: 'Paste a document' }).click();
  await expect(page.getByLabel('Category')).toHaveValue('Example papers');
  await page.getByLabel('Title').fill('Example return');
  await page.getByLabel('Text', { exact: true }).fill('Example text.');
  await page.getByRole('button', { name: 'Add to the vault' }).click();

  await expect.poll(() => state.posts.length).toBe(1);
  expect(state.posts[0]).toMatchObject({ title: 'Example return', category: 'Example papers' });
});

// Fails if the button is gone, the notes do not reach the Notes box, or the
// button saves something by itself.
test('writes notes about a stored file into the Notes box', async ({ page, identity }) => {
  const state = vault({ folders: [] });
  await open(identity, state);

  await page
    .getByRole('list', { name: 'Documents' })
    .getByRole('button', { name: /^Example certificate/ })
    .click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const notes = page.getByLabel('Notes about this file (optional)');
  await expect(notes).toHaveValue('');

  await page.getByRole('button', { name: 'Write notes with AI' }).click();
  await expect(notes).toHaveValue(NOTES);
  await expect(page.getByText(/press Save changes to keep them/)).toBeVisible();
  // The form is still open and unsaved: keeping the notes is the owner's press.
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
});

// Fails if the page breaks, offers a control the server cannot serve, or
// loses the form when the new routes answer 404.
test('stays usable against a server from before folders and notes', async ({ page, identity }) => {
  const state = vault({ folders: null });
  await open(identity, state);

  await expect(rail(page).getByRole('button', { name: 'Other, 1 document' })).toBeVisible();
  await expect(rail(page).getByRole('button', { name: 'New folder' })).toHaveCount(0);
  await expect(
    rail(page).getByText('New folders arrive with the next server deploy.')
  ).toBeVisible();

  await page
    .getByRole('list', { name: 'Documents' })
    .getByRole('button', { name: /^Example certificate/ })
    .click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Write notes with AI' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Writing notes with AI arrives with the next server deploy.'
  );

  const notes = page.getByLabel('Notes about this file (optional)');
  await notes.fill('Typed by hand.');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  // The Category pull-down offers the built-in folders the server counts.
  await expect(page.getByLabel('Category').getByRole('option')).toHaveCount(BUILT_IN.length);
});
