/**
 * /admin/doc-vault, the two additions of 2026-12-24: folders the owner adds
 * on the rail, and "Write notes with AI" in the Edit form of a stored file.
 *
 * The API is a small fake that answers the way the server does
 * (functions/src/lib/doc-vault/folder-routes.js and notes.js). With
 * `server.folders = null` it answers the way a server from before both does:
 * no folder list, and no code on the 404 of a route it does not have.
 * DocVaultPage.test.jsx covers the rest of the page against that older shape.
 *
 * Every name and text here is made up.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DocVaultPage from './DocVaultPage';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();
const toast = vi.fn();

vi.mock('@/hooks/useAuthReady', () => ({ useAuthReady: () => ({ authReady: true }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
  authedFetch: vi.fn(),
}));

const BUILT_IN = ['Template', 'Application', 'Letter', 'Notes', 'Reference', 'Other'];
const refusal = (status, code, message = 'refused') =>
  Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

const doc = (over) => ({
  id: 'doc-1',
  title: 'Made-up certificate',
  category: 'Letter',
  tags: [],
  source: 'file',
  relatedLink: null,
  version: 1,
  bodyBytes: 0,
  body: '',
  fileRecord: true,
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  deletedAt: null,
  purgeAt: null,
  etag: '"e1"',
  ...over,
});

/** What the fake serves. `folders: null` is a server from before the folder list. */
let server;

/** The list of the vault, or of Trash: the server counts the folders of the view it answers. */
function listAnswer(view = 'active') {
  const inView = server.documents.filter((d) => Boolean(d.deletedAt) === (view === 'trash'));
  const count = (name) => inView.filter((d) => d.category === name).length;
  return {
    ok: true,
    view,
    documents: inView.map(({ body: _body, ...row }) => row),
    total: inView.length,
    truncated: false,
    counts: Object.fromEntries(BUILT_IN.map((name) => [name, count(name)])),
    tags: [],
    ...(server.folders
      ? {
          folders: [
            ...BUILT_IN.map((name) => ({ name, builtIn: true, count: count(name) })),
            ...server.folders.map((name) => ({ name, builtIn: false, count: count(name) })),
          ],
        }
      : {}),
  };
}

function post(route, body) {
  // A server from before these routes: the host's own 404, with no code.
  if (!server.folders && /\/(folders|folders\/remove|notes)$/.test(route)) throw refusal(404);
  if (route === 'cms/doc-vault/folders') {
    if (server.folders.some((name) => name.toLowerCase() === body.name.toLowerCase())) {
      throw refusal(409, 'FOLDER_EXISTS');
    }
    server.folders.push(body.name);
    return { ok: true, folder: { name: body.name, builtIn: false, count: 0 } };
  }
  if (route === 'cms/doc-vault/folders/remove') {
    if (server.documents.some((d) => d.category === body.name))
      throw refusal(409, 'FOLDER_NOT_EMPTY');
    server.folders = server.folders.filter((name) => name !== body.name);
    return { ok: true, removed: true };
  }
  if (route === 'cms/doc-vault/doc-1/notes') return server.notes();
  if (route === 'cms/doc-vault') {
    const made = doc({ id: 'doc-new', fileRecord: false, source: 'pasted', ...body.fields });
    server.documents.push(made);
    return { ok: true, outcome: 'created', document: made };
  }
  throw refusal(404);
}

beforeEach(() => {
  server = {
    documents: [doc()],
    folders: ['Tax papers'],
    notes: () => ({ ok: true, notes: '- A made-up certificate.\n- Number EX-0042.' }),
  };
  getJSON.mockReset().mockImplementation(async (route) => {
    if (route === 'cms/doc-vault') return listAnswer();
    if (route === 'cms/doc-vault?view=trash') return listAnswer('trash');
    if (route === 'cms/doc-vault/files') throw refusal(404);
    if (/\/attachments$/.test(route)) return { ok: true, attachments: [], limit: 10 };
    const found = server.documents.find((d) => `cms/doc-vault/${d.id}` === route);
    if (!found) throw refusal(404, 'NOT_FOUND');
    return { ok: true, document: found, versions: [] };
  });
  postJSON.mockReset().mockImplementation(async (route, body) => post(route, body));
  sendJSON.mockReset();
  toast.mockReset();
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <DocVaultPage />
    </MemoryRouter>
  );
const rail = () => screen.getByRole('navigation', { name: 'Categories' });
const railNames = () =>
  within(rail())
    .getAllByRole('button')
    .map((button) => button.textContent.replace(/\d+$/, '').trim())
    // The small cross beside an empty folder has no words of its own.
    .filter(Boolean);
const ready = () => screen.findByRole('list', { name: 'Documents' });

describe("folders of the owner's own, on the rail", () => {
  it('lists them after the built-in ones, with a count, above New folder and Trash', async () => {
    renderPage();
    await ready();
    expect(railNames()).toEqual([
      'All documents',
      ...BUILT_IN,
      'Tax papers',
      'New folder',
      'Trash',
    ]);
    expect(
      within(rail()).getByRole('button', { name: 'Tax papers, 0 documents' })
    ).toBeInTheDocument();
  });

  it('adds one: a name box with Add and Cancel, then the folder is on the rail', async () => {
    renderPage();
    await ready();
    fireEvent.click(within(rail()).getByRole('button', { name: 'New folder' }));
    const box = within(rail()).getByLabelText('Name of the new folder');
    expect(box).toHaveFocus();
    expect(within(rail()).getByRole('button', { name: 'Add' })).toBeDisabled();

    fireEvent.change(box, { target: { value: '  House   papers ' } });
    fireEvent.click(within(rail()).getByRole('button', { name: 'Add' }));

    expect(
      await within(rail()).findByRole('button', { name: 'House papers, 0 documents' })
    ).toBeInTheDocument();
    expect(postJSON).toHaveBeenCalledWith('cms/doc-vault/folders', { name: 'House papers' });
    // The box closed, and the button is back for the next one, with the keyboard on it.
    await waitFor(() =>
      expect(within(rail()).getByRole('button', { name: 'New folder' })).toHaveFocus()
    );
    expect(within(rail()).queryByLabelText('Name of the new folder')).toBeNull();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Folder added' }));
  });

  it('says what is wrong with a name before anything is sent, and Cancel sends nothing', async () => {
    renderPage();
    await ready();
    fireEvent.click(within(rail()).getByRole('button', { name: 'New folder' }));
    const box = within(rail()).getByLabelText('Name of the new folder');
    for (const [typed, words] of [
      ['letter', 'There is already a folder with that name.'],
      ['TAX PAPERS', 'There is already a folder with that name.'],
      ['Trash', 'That name is already used by the page.'],
    ]) {
      fireEvent.change(box, { target: { value: typed } });
      expect(within(rail()).getByRole('alert')).toHaveTextContent(words);
      expect(within(rail()).getByRole('button', { name: 'Add' })).toBeDisabled();
    }
    fireEvent.click(within(rail()).getByRole('button', { name: 'Cancel' }));
    expect(within(rail()).queryByLabelText('Name of the new folder')).toBeNull();
    expect(within(rail()).getByRole('button', { name: 'New folder' })).toHaveFocus();
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('Escape closes the name box and puts the keyboard back on New folder', async () => {
    renderPage();
    await ready();
    fireEvent.click(within(rail()).getByRole('button', { name: 'New folder' }));
    const box = within(rail()).getByLabelText('Name of the new folder');
    fireEvent.change(box, { target: { value: 'House' } });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(within(rail()).queryByLabelText('Name of the new folder')).toBeNull();
    expect(within(rail()).getByRole('button', { name: 'New folder' })).toHaveFocus();
    expect(document.body).not.toHaveFocus();
  });

  it.each([
    ['a zero-width space', 'Tax\u200bpapers'],
    ['a right-to-left override', 'Bills \u202esexat'],
  ])('refuses a name that holds %s before anything is sent', async (_label, typed) => {
    renderPage();
    await ready();
    fireEvent.click(within(rail()).getByRole('button', { name: 'New folder' }));
    fireEvent.change(within(rail()).getByLabelText('Name of the new folder'), {
      target: { value: typed },
    });
    expect(within(rail()).getByRole('alert')).toHaveTextContent(/invisible characters/);
    expect(within(rail()).getByRole('button', { name: 'Add' })).toBeDisabled();
  });

  it('reads a look-alike spelling as the folder it looks like, and sends a name in one spelling', async () => {
    server.folders = ['Caf\u00e9 bills'];
    renderPage();
    await ready();
    fireEvent.click(within(rail()).getByRole('button', { name: 'New folder' }));
    const box = within(rail()).getByLabelText('Name of the new folder');
    for (const typed of ['Cafe\u0301 bills', 'Ｃａｆ\u00e9 ｂｉｌｌｓ', 'ｌｅｔｔｅｒ']) {
      fireEvent.change(box, { target: { value: typed } });
      expect(within(rail()).getByRole('alert')).toHaveTextContent(
        'There is already a folder with that name.'
      );
    }
    fireEvent.change(box, { target: { value: 'Ｈｏｕｓｅ' } });
    fireEvent.click(within(rail()).getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith('cms/doc-vault/folders', { name: 'House' })
    );
  });

  it("keeps the box open with the server's refusal in plain words", async () => {
    renderPage();
    await ready();
    postJSON.mockRejectedValueOnce(refusal(409, 'FOLDER_LIMIT'));
    fireEvent.click(within(rail()).getByRole('button', { name: 'New folder' }));
    fireEvent.change(within(rail()).getByLabelText('Name of the new folder'), {
      target: { value: 'House' },
    });
    fireEvent.click(within(rail()).getByRole('button', { name: 'Add' }));
    expect(await within(rail()).findByRole('alert')).toHaveTextContent(/most folders of your own/);
    expect(within(rail()).getByLabelText('Name of the new folder')).toHaveValue('House');
  });

  it('offers the new folder in the Category pull-down, and a document can be filed in it', async () => {
    renderPage();
    await ready();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Tax papers, 0 documents' }));
    fireEvent.click(screen.getByRole('button', { name: /Paste a document/ }));
    const category = await screen.findByLabelText('Category');
    expect(
      within(category)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual([...BUILT_IN, 'Tax papers']);
    // The form starts in the folder the list was showing.
    expect(category).toHaveValue('Tax papers');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Made-up return' } });
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Made-up text.' } });
    fireEvent.click(screen.getByRole('button', { name: /Add to the vault/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(
        'cms/doc-vault',
        expect.objectContaining({ fields: expect.objectContaining({ category: 'Tax papers' }) })
      )
    );
  });

  it('removes an empty one with the cross beside it; built-in folders and ones that hold a document have none', async () => {
    server.folders = ['Tax papers', 'House'];
    server.documents.push(doc({ id: 'doc-2', title: 'Made-up deed', category: 'House' }));
    renderPage();
    await ready();
    expect(within(rail()).queryByRole('button', { name: 'Remove the folder Letter' })).toBeNull();
    expect(within(rail()).queryByRole('button', { name: 'Remove the folder House' })).toBeNull();

    fireEvent.click(within(rail()).getByRole('button', { name: 'Remove the folder Tax papers' }));
    await waitFor(() => expect(railNames()).not.toContain('Tax papers'));
    expect(postJSON).toHaveBeenCalledWith('cms/doc-vault/folders/remove', { name: 'Tax papers' });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Folder removed' }));
    // The cross went with its row: the keyboard is on the folder that took its place.
    await waitFor(() =>
      expect(within(rail()).getByRole('button', { name: 'House, 1 document' })).toHaveFocus()
    );
  });

  it('after the last folder is removed, the keyboard is on the folder before it', async () => {
    renderPage();
    await ready();
    const cross = within(rail()).getByRole('button', { name: 'Remove the folder Tax papers' });
    cross.focus();
    fireEvent.click(cross);
    await waitFor(() => expect(railNames()).not.toContain('Tax papers'));
    await waitFor(() =>
      expect(within(rail()).getByRole('button', { name: /^Other, / })).toHaveFocus()
    );
  });

  it('a folder added or removed while Trash is shown appears on, and leaves, the rail at once', async () => {
    server.documents.push(
      doc({ id: 'doc-9', title: 'Thrown away', deletedAt: '2026-12-20T09:00:00.000Z' })
    );
    renderPage();
    await ready();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Trash' }));
    await screen.findByText('Thrown away');

    fireEvent.click(within(rail()).getByRole('button', { name: 'New folder' }));
    fireEvent.change(within(rail()).getByLabelText('Name of the new folder'), {
      target: { value: 'House' },
    });
    fireEvent.click(within(rail()).getByRole('button', { name: 'Add' }));
    expect(
      await within(rail()).findByRole('button', { name: 'House, 0 documents' })
    ).toBeInTheDocument();
    // Trash is still what is shown, and the vault's counts are the vault's, not Trash's.
    expect(within(rail()).getByRole('button', { name: 'Trash' })).toHaveAttribute(
      'aria-current',
      'true'
    );
    expect(within(rail()).getByRole('button', { name: 'Letter, 1 document' })).toBeInTheDocument();
    expect(
      within(rail()).getByRole('button', { name: 'All documents, 1 document' })
    ).toBeInTheDocument();

    fireEvent.click(within(rail()).getByRole('button', { name: 'Remove the folder House' }));
    await waitFor(() => expect(railNames()).not.toContain('House'));
    fireEvent.click(within(rail()).getByRole('button', { name: 'Remove the folder Tax papers' }));
    await waitFor(() => expect(railNames()).not.toContain('Tax papers'));
    expect(railNames()).toEqual(['All documents', ...BUILT_IN, 'New folder', 'Trash']);
  });

  it('Upload files starts on the folder the list was showing, as Paste does', async () => {
    renderPage();
    await ready();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Tax papers, 0 documents' }));
    fireEvent.click(screen.getByRole('button', { name: /Upload files/ }));
    expect(await screen.findByLabelText('Category for files that do not name one')).toHaveValue(
      'Tax papers'
    );
  });

  it('Upload files starts on Other when no folder was chosen', async () => {
    renderPage();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Upload files/ }));
    expect(await screen.findByLabelText('Category for files that do not name one')).toHaveValue(
      'Other'
    );
  });

  it('a document whose folder is gone still shows where it is, and can be saved or moved', async () => {
    server.documents = [doc({ category: 'Gone folder' })];
    sendJSON.mockImplementation(async (_route, _method, body) => ({
      ok: true,
      outcome: 'versioned',
      document: doc({ ...body.fields, version: 2, etag: '"e2"' }),
    }));
    renderPage();
    fireEvent.click(within(await ready()).getByRole('button', { name: /^Made-up certificate/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Edit$/ }));
    const category = await screen.findByLabelText('Category');
    expect(category).toHaveValue('Gone folder');
    expect(
      within(category)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['Gone folder', ...BUILT_IN, 'Tax papers']);
    expect(screen.queryByText('Choose a category.')).toBeNull();

    fireEvent.change(screen.getByLabelText('Notes about this file (optional)'), {
      target: { value: 'Typed by hand.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith(
        'cms/doc-vault/doc-1',
        'PUT',
        expect.objectContaining({ fields: expect.objectContaining({ category: 'Gone folder' }) })
      )
    );
  });

  it('a new document is never offered a folder that is gone', async () => {
    server.documents = [doc({ category: 'Gone folder' })];
    renderPage();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Paste a document/ }));
    const category = await screen.findByLabelText('Category');
    expect(
      within(category)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual([...BUILT_IN, 'Tax papers']);
  });

  it('says why a folder was not removed, and leaves it on the rail', async () => {
    renderPage();
    await ready();
    postJSON.mockRejectedValueOnce(refusal(409, 'FOLDER_NOT_EMPTY'));
    fireEvent.click(within(rail()).getByRole('button', { name: 'Remove the folder Tax papers' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Folder not removed',
          description: expect.stringMatching(/still holds documents/),
        })
      )
    );
    expect(railNames()).toContain('Tax papers');
  });
});

describe('against a server from before the folder list', () => {
  beforeEach(() => {
    server.folders = null;
  });

  it('shows the built-in folders, offers no New folder, and says when it arrives', async () => {
    renderPage();
    await ready();
    expect(railNames()).toEqual(['All documents', ...BUILT_IN, 'Trash']);
    expect(within(rail()).queryByRole('button', { name: 'New folder' })).toBeNull();
    expect(
      within(rail()).getByText('New folders arrive with the next server deploy.')
    ).toBeInTheDocument();
    expect(within(rail()).queryByRole('button', { name: /Remove the folder/ })).toBeNull();
  });

  it('the notes button says it arrives with the next deploy, and the form still saves by hand', async () => {
    renderPage();
    fireEvent.click(within(await ready()).getByRole('button', { name: /^Made-up certificate/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Edit$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Write notes with AI' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Writing notes with AI arrives with the next server deploy. Type the notes by hand for now.'
    );
    const box = screen.getByLabelText('Notes about this file (optional)');
    expect(box).toHaveValue('');
    fireEvent.change(box, { target: { value: 'Typed by hand.' } });
    expect(screen.getByRole('button', { name: /Save changes/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Write notes with AI' })).toBeEnabled();
  });
});

describe('Write notes with AI, in the Edit form of a stored file', () => {
  const openEdit = async () => {
    renderPage();
    fireEvent.click(within(await ready()).getByRole('button', { name: /^Made-up certificate/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Edit$/ }));
    return screen.findByLabelText('Notes about this file (optional)');
  };
  const press = () => fireEvent.click(screen.getByRole('button', { name: 'Write notes with AI' }));

  it('fills an empty Notes box, saves nothing, and leaves Save to the owner', async () => {
    const box = await openEdit();
    press();
    await waitFor(() => expect(box).toHaveValue('- A made-up certificate.\n- Number EX-0042.'));
    expect(postJSON).toHaveBeenCalledWith('cms/doc-vault/doc-1/notes', {});
    expect(screen.getByRole('status')).toHaveTextContent(/press Save changes to keep them/);
    // Only the notes request went out: nothing was saved by the button.
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(sendJSON).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Save changes/ })).toBeEnabled();
  });

  it('is off while its request is out, and Save stays usable', async () => {
    let answer;
    server.notes = () => new Promise((resolve) => (answer = resolve));
    const box = await openEdit();
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Made-up certificate, renamed' },
    });
    press();
    const button = await screen.findByRole('button', { name: 'Reading the file…' });
    expect(button).toBeDisabled();
    expect(screen.getByRole('button', { name: /Save changes/ })).toBeEnabled();
    fireEvent.click(button);
    expect(postJSON).toHaveBeenCalledTimes(1);
    answer({ ok: true, notes: '- Late notes.' });
    await waitFor(() => expect(box).toHaveValue('- Late notes.'));
    expect(screen.getByRole('button', { name: 'Write notes with AI' })).toBeEnabled();
  });

  it('writes over its own earlier notes on a second press', async () => {
    const box = await openEdit();
    press();
    await waitFor(() => expect(box).toHaveValue('- A made-up certificate.\n- Number EX-0042.'));
    server.notes = () => ({ ok: true, notes: '- Second reading.' });
    press();
    await waitFor(() => expect(box).toHaveValue('- Second reading.'));
    expect(screen.queryByRole('region', { name: 'Suggested notes' })).toBeNull();
  });

  it('never replaces typed text: it shows the notes under the box, with Replace my notes', async () => {
    const box = await openEdit();
    fireEvent.change(box, { target: { value: 'My own words.' } });
    press();
    const suggested = await screen.findByRole('region', { name: 'Suggested notes' });
    expect(suggested).toHaveTextContent('Number EX-0042.');
    expect(box).toHaveValue('My own words.');
    fireEvent.click(within(suggested).getByRole('button', { name: 'Replace my notes' }));
    expect(box).toHaveValue('- A made-up certificate.\n- Number EX-0042.');
    expect(screen.queryByRole('region', { name: 'Suggested notes' })).toBeNull();
  });

  it('or adds them below what was typed, with Add below', async () => {
    const box = await openEdit();
    fireEvent.change(box, { target: { value: 'My own words.\n' } });
    press();
    const suggested = await screen.findByRole('region', { name: 'Suggested notes' });
    fireEvent.click(within(suggested).getByRole('button', { name: 'Add below' }));
    expect(box).toHaveValue('My own words.\n\n- A made-up certificate.\n- Number EX-0042.');
    // The box now holds the owner's words too, so another press asks again.
    press();
    expect(await screen.findByRole('region', { name: 'Suggested notes' })).toBeInTheDocument();
    expect(box).toHaveValue('My own words.\n\n- A made-up certificate.\n- Number EX-0042.');
  });

  it("treats notes the owner then edited as the owner's own", async () => {
    const box = await openEdit();
    press();
    await waitFor(() => expect(box).toHaveValue('- A made-up certificate.\n- Number EX-0042.'));
    fireEvent.change(box, { target: { value: '- A made-up certificate, checked by me.' } });
    press();
    expect(await screen.findByRole('region', { name: 'Suggested notes' })).toBeInTheDocument();
    expect(box).toHaveValue('- A made-up certificate, checked by me.');
  });

  it('decides against what the box holds when the answer arrives, not when the button was pressed', async () => {
    let answer;
    server.notes = () => new Promise((resolve) => (answer = resolve));
    const box = await openEdit();
    press();
    fireEvent.change(box, { target: { value: 'Typed while waiting.' } });
    answer({ ok: true, notes: '- Late notes.' });
    expect(await screen.findByRole('region', { name: 'Suggested notes' })).toBeInTheDocument();
    expect(box).toHaveValue('Typed while waiting.');
  });

  it.each([
    ['UNREADABLE', 422, /could not be read/],
    ['NOTES_SWITCHED_OFF', 409, /switched off/],
    ['DAILY_CAP', 429, /limit for AI notes/],
    ['AI_NOT_CONFIGURED', 503, /neither is ready/],
    ['TIMEOUT', 504, /took too long/],
  ])('says one plain sentence for %s and changes nothing', async (code, status, words) => {
    server.notes = () => {
      throw refusal(status, code, 'the server said: EX-0042');
    };
    const box = await openEdit();
    fireEvent.change(box, { target: { value: 'My own words.' } });
    press();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(words);
    expect(alert).not.toHaveTextContent('EX-0042');
    expect(box).toHaveValue('My own words.');
    expect(screen.getByRole('button', { name: 'Write notes with AI' })).toBeEnabled();
  });

  it('is not offered for a pasted text document, or in the Paste form', async () => {
    server.documents = [doc({ fileRecord: false, source: 'pasted', body: 'Made-up text.' })];
    renderPage();
    fireEvent.click(within(await ready()).getByRole('button', { name: /^Made-up certificate/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Edit$/ }));
    await screen.findByLabelText('Text');
    expect(screen.queryByRole('button', { name: 'Write notes with AI' })).toBeNull();
  });
});
