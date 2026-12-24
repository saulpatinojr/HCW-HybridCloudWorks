/**
 * /admin/doc-vault: renaming a folder of the owner's own from the rail
 * (owner request 2026-12-24). The pencil beside a folder turns its row into
 * a name box; the page then shows the new name everywhere it held the old
 * one, with no reload by hand.
 *
 * The API is a small fake that answers the way the server does
 * (functions/src/lib/doc-vault/folder-rename.js). With `server.rename = null`
 * it answers the way a server from before the route does: the host's own 404
 * with no code. DocVaultFolders.test.jsx covers adding and removing.
 *
 * Every name and text here is made up.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const RENAME = 'cms/doc-vault/folders/rename';
const BUILT_IN = ['Template', 'Application', 'Letter', 'Notes', 'Reference', 'Other'];
const refusal = (status, code, message = 'refused') =>
  Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

const doc = (over) => ({
  id: 'doc-1',
  title: 'Made-up return',
  category: 'Tax papers',
  tags: [],
  source: 'pasted',
  relatedLink: null,
  version: 1,
  bodyBytes: 13,
  body: 'Made-up text.',
  fileRecord: false,
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  deletedAt: null,
  purgeAt: null,
  etag: '"e1"',
  ...over,
});

/** What the fake serves. `folders: null` is a server from before the folder list. */
let server;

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
            ...server.folders.map((name) => ({
              name,
              builtIn: false,
              count: count(name),
              ...(server.unfinished.includes(name) ? { renaming: true } : {}),
            })),
          ],
        }
      : {}),
  };
}

/** The whole rename in one request, as the server does it for a folder with few documents. */
function renameAtOnce({ name, newName }) {
  const taken = [...BUILT_IN, ...server.folders.filter((each) => each !== name)];
  if (taken.some((each) => each.toLowerCase() === newName.toLowerCase())) {
    throw refusal(409, 'FOLDER_EXISTS');
  }
  if (!server.folders.includes(name)) throw refusal(404, 'FOLDER_NOT_FOUND');
  server.folders = server.folders.map((each) => (each === name ? newName : each));
  let moved = 0;
  server.documents = server.documents.map((d) => {
    if (d.category !== name) return d;
    moved += 1;
    // A moved document was written: it has a new etag.
    return { ...d, category: newName, etag: `${d.etag}-moved` };
  });
  return { ok: true, done: true, moved, remaining: 0, left: 0, folder: { name: newName } };
}

beforeEach(() => {
  server = {
    documents: [doc(), doc({ id: 'doc-2', title: 'Made-up letter', category: 'Letter' })],
    folders: ['Tax papers', 'House'],
    // The folders the server says have a rename that is not finished.
    unfinished: [],
    rename: renameAtOnce,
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
  postJSON.mockReset().mockImplementation(async (route, body) => {
    // A server from before the route: the host's own 404, with no code.
    if (route === RENAME && server.rename) return server.rename(body);
    throw refusal(404);
  });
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
const inRail = () => within(rail());
const ready = () => screen.findByRole('list', { name: 'Documents' });
const pencil = (name) => inRail().getByRole('button', { name: `Rename the folder ${name}` });
const nameBox = (name) => inRail().getByLabelText(`New name for the folder ${name}`);
const renames = () => postJSON.mock.calls.filter(([route]) => route === RENAME);

/** Press the pencil beside a folder, type a name and press Save. */
function renameTo(name, typed) {
  fireEvent.click(pencil(name));
  fireEvent.change(nameBox(name), { target: { value: typed } });
  fireEvent.click(inRail().getByRole('button', { name: 'Save' }));
}

describe('the pencil beside a folder of the owner’s own', () => {
  it('is offered whether or not the folder holds documents, and never for a built-in one', async () => {
    renderPage();
    await ready();
    expect(pencil('Tax papers')).toBeEnabled();
    expect(pencil('House')).toBeEnabled();
    expect(inRail().queryByRole('button', { name: 'Rename the folder Letter' })).toBeNull();
    // Only the empty one has the cross as well; both can be reached with the keyboard.
    expect(inRail().queryByRole('button', { name: 'Remove the folder Tax papers' })).toBeNull();
    expect(inRail().getByRole('button', { name: 'Remove the folder House' })).toBeEnabled();
  });

  it('turns the row into a name box holding the name, with Save and Cancel', async () => {
    renderPage();
    await ready();
    fireEvent.click(pencil('Tax papers'));
    const box = nameBox('Tax papers');
    expect(box).toHaveFocus();
    expect(box).toHaveValue('Tax papers');
    expect(inRail().queryByRole('button', { name: /^Tax papers, / })).toBeNull();
    expect(inRail().getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(inRail().getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  it('renames: the rail shows the new name with its count, and the keyboard is on that folder', async () => {
    renderPage();
    await ready();
    renameTo('Tax papers', '  Bills   and rent ');
    const row = await inRail().findByRole('button', { name: 'Bills and rent, 1 document' });
    expect(renames()).toEqual([[RENAME, { name: 'Tax papers', newName: 'Bills and rent' }]]);
    expect(inRail().queryByRole('button', { name: /^Tax papers, / })).toBeNull();
    await waitFor(() => expect(row).toHaveFocus());
    expect(toast).toHaveBeenCalledWith({ title: 'Folder renamed' });
    // The folder kept its place: before House.
    const names = inRail()
      .getAllByRole('button')
      .map((button) => button.textContent.replace(/\d+$/, '').trim())
      .filter(Boolean);
    expect(names.slice(-4)).toEqual(['Bills and rent', 'House', 'New folder', 'Trash']);
  });

  it('Enter saves', async () => {
    renderPage();
    await ready();
    fireEvent.click(pencil('House'));
    fireEvent.change(nameBox('House'), { target: { value: 'Home' } });
    fireEvent.submit(nameBox('House').closest('form'));
    expect(await inRail().findByRole('button', { name: 'Home, 0 documents' })).toBeInTheDocument();
    expect(renames()).toHaveLength(1);
  });

  it('Cancel and Escape send nothing and put the keyboard back on the folder', async () => {
    renderPage();
    await ready();
    fireEvent.click(pencil('Tax papers'));
    fireEvent.change(nameBox('Tax papers'), { target: { value: 'Something else' } });
    fireEvent.click(inRail().getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(inRail().getByRole('button', { name: 'Tax papers, 1 document' })).toHaveFocus()
    );

    fireEvent.click(pencil('House'));
    fireEvent.keyDown(nameBox('House'), { key: 'Escape' });
    await waitFor(() =>
      expect(inRail().getByRole('button', { name: 'House, 0 documents' })).toHaveFocus()
    );
    expect(renames()).toHaveLength(0);
    // The box starts from the folder's own name again the next time.
    fireEvent.click(pencil('Tax papers'));
    expect(nameBox('Tax papers')).toHaveValue('Tax papers');
  });

  it('says what is wrong with a name before anything is sent', async () => {
    renderPage();
    await ready();
    fireEvent.click(pencil('Tax papers'));
    const box = nameBox('Tax papers');
    const save = inRail().getByRole('button', { name: 'Save' });
    for (const [typed, words] of [
      ['letter', 'There is already a folder with that name.'],
      ['Trash', 'That name is already used by the page.'],
      ['Tax\u200bpapers', /invisible characters/],
    ]) {
      fireEvent.change(box, { target: { value: typed } });
      expect(inRail().getByRole('alert')).toHaveTextContent(words);
      expect(save).toBeDisabled();
    }
    fireEvent.change(box, { target: { value: '   ' } });
    expect(save).toBeDisabled();
    fireEvent.submit(box.closest('form'));
    expect(renames()).toHaveLength(0);
  });

  it('keeps the box open with the server’s refusal in plain words', async () => {
    renderPage();
    await ready();
    renameTo('Tax papers', 'house');
    expect(await inRail().findByRole('alert')).toHaveTextContent(
      'There is already a folder with that name.'
    );
    expect(nameBox('Tax papers')).toHaveValue('house');
    expect(inRail().getByRole('button', { name: 'House, 0 documents' })).toBeInTheDocument();
    // Typing again clears the refusal.
    fireEvent.change(nameBox('Tax papers'), { target: { value: 'Bills' } });
    expect(inRail().queryByRole('alert')).toBeNull();
  });

  it.each([
    [403, undefined, 'Renaming a folder needs the publisher role.'],
    [409, 'FOLDER_BUILT_IN', 'A built-in folder cannot be renamed.'],
    [404, 'FOLDER_NOT_FOUND', /no longer there/],
    [412, 'CONFLICT', /changed somewhere else/],
    [409, 'FOLDER_LIMIT', /Remove an empty folder first/],
    [409, 'FOLDER_RENAME_UNFINISHED', /Press Save with the name as it is/],
  ])('says a %s %s refusal in a sentence of its own', async (status, code, words) => {
    server.rename = () => {
      throw refusal(status, code);
    };
    renderPage();
    await ready();
    renameTo('Tax papers', 'Bills');
    const alert = await inRail().findByRole('alert');
    expect(alert).toHaveTextContent(words);
    // The server refused before it wrote anything: no part-way sentence.
    expect(alert).not.toHaveTextContent('part-way');
  });

  it.each([
    ['a 500 with no code', () => refusal(500)],
    ['a lost connection', () => new TypeError('Failed to fetch')],
    ['a timeout', () => Object.assign(new Error('timed out'), { name: 'AbortError' })],
  ])(
    'the first request failing with %s may have begun: the folders are read again and the box says how to finish',
    async (_what, failure) => {
      server.rename = () => {
        // The server wrote the new name, and then the answer was lost.
        server.folders = ['Tax papers', 'Bills', 'House'];
        server.unfinished = ['Bills'];
        throw failure();
      };
      renderPage();
      await ready();
      renameTo('Tax papers', 'Bills');
      const alert = await inRail().findByRole('alert');
      expect(alert).toHaveTextContent('The folder could not be renamed this time.');
      expect(alert).toHaveTextContent('The rename may have stopped part-way; nothing is lost.');
      expect(alert).not.toHaveTextContent('Nothing was changed');
      // The rail shows what the server has, with no reload by hand.
      const row = await inRail().findByRole('button', { name: 'Bills, 0 documents' });
      expect(row).toHaveAccessibleDescription(
        'Rename not finished: press rename and Save to finish.'
      );
    }
  );

  it('an answer that does not say whether it finished is not taken for success', async () => {
    server.rename = () => ({ ok: true });
    renderPage();
    await ready();
    renameTo('Tax papers', 'Bills');
    const alert = await inRail().findByRole('alert');
    expect(alert).toHaveTextContent('The server did not say whether the rename finished.');
    expect(alert).toHaveTextContent('The rename may have stopped part-way');
    expect(toast).not.toHaveBeenCalled();
    expect(renames()).toHaveLength(1);
  });

  it('a second press while the first is out sends nothing more', async () => {
    let finish;
    server.rename = (body) =>
      new Promise((resolve) => {
        finish = () => resolve(renameAtOnce(body));
      });
    renderPage();
    await ready();
    fireEvent.click(pencil('Tax papers'));
    const box = nameBox('Tax papers');
    fireEvent.change(box, { target: { value: 'Bills' } });
    const form = box.closest('form');
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(await inRail().findByRole('status')).toHaveTextContent('Renaming…');
    expect(inRail().getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(inRail().getByRole('button', { name: 'Cancel' })).toBeDisabled();
    // The other folders' buttons wait too, and Escape does not close the box.
    expect(pencil('House')).toBeDisabled();
    expect(inRail().getByRole('button', { name: 'Remove the folder House' })).toBeDisabled();
    fireEvent.keyDown(box, { key: 'Escape' });
    fireEvent.submit(form);
    expect(renames()).toHaveLength(1);
    await act(async () => finish());
    expect(await inRail().findByRole('button', { name: 'Bills, 1 document' })).toBeInTheDocument();
  });
});

describe('a folder with more documents than one request moves', () => {
  it('asks again until the server says it is done, and says how many are left meanwhile', async () => {
    let finish;
    const answers = [
      () => ({ ok: true, done: false, moved: 100, remaining: 5 }),
      (body) =>
        new Promise((resolve) => {
          finish = () => resolve(renameAtOnce(body));
        }),
    ];
    server.rename = (body) => answers.shift()(body);
    renderPage();
    await ready();
    renameTo('Tax papers', 'Bills');
    expect(await inRail().findByText('Renaming… 5 left')).toBeInTheDocument();
    await act(async () => finish());
    expect(await inRail().findByRole('button', { name: 'Bills, 1 document' })).toBeInTheDocument();
    expect(renames()).toEqual([
      [RENAME, { name: 'Tax papers', newName: 'Bills' }],
      [RENAME, { name: 'Tax papers', newName: 'Bills' }],
    ]);
  });

  it('a failure part-way says so, says how to finish, and shows both folders as the server has them', async () => {
    const answers = [
      () => {
        // The server has both names now, with documents in each.
        server.folders = ['Tax papers', 'Bills', 'House'];
        return { ok: true, done: false, moved: 100, remaining: 5 };
      },
      () => {
        throw refusal(500);
      },
    ];
    server.rename = (body) => answers.shift()(body);
    renderPage();
    await ready();
    renameTo('Tax papers', 'Bills');
    const alert = await inRail().findByRole('alert');
    expect(alert).toHaveTextContent('The folder could not be renamed this time.');
    expect(alert).toHaveTextContent('rename it to the same name again to finish.');
    expect(await inRail().findByRole('button', { name: 'Bills, 0 documents' })).toBeInTheDocument();
    // Finishing it: the same new name is sent, though a folder of that name is on the rail.
    server.rename = renameAtOnce;
    server.folders = ['Tax papers', 'House'];
    fireEvent.click(inRail().getByRole('button', { name: 'Save' }));
    expect(await inRail().findByRole('button', { name: 'Bills, 1 document' })).toBeInTheDocument();
  });

  it('stops asking when the server keeps moving nothing', async () => {
    server.rename = () => ({ ok: true, done: false, moved: 0, remaining: 1 });
    renderPage();
    await ready();
    renameTo('Tax papers', 'Bills');
    expect(await inRail().findByRole('alert')).toHaveTextContent(
      'The documents could not all be moved this time.'
    );
    expect(renames()).toHaveLength(3);
  });

  it('says when some documents stayed behind', async () => {
    server.rename = (body) => ({ ...renameAtOnce(body), left: 2 });
    renderPage();
    await ready();
    renameTo('Tax papers', 'Bills');
    await inRail().findByRole('button', { name: 'Bills, 1 document' });
    expect(toast).toHaveBeenCalledWith({
      title: 'Folder renamed',
      description: expect.stringMatching(/^2 documents stayed in the old folder/),
    });
  });
});

describe('a folder whose rename the server says is not finished', () => {
  it('says so in one plain line under its row, and pressing rename and Save finishes it', async () => {
    // A change of capitals that stopped: one name, its documents still under the old spelling.
    server.unfinished = ['Tax papers'];
    renderPage();
    await ready();
    const row = inRail().getByRole('button', { name: 'Tax papers, 1 document' });
    expect(row).toHaveAccessibleDescription(
      'Rename not finished: press rename and Save to finish.'
    );
    expect(
      inRail().getAllByText('Rename not finished: press rename and Save to finish.')
    ).toHaveLength(1);
    expect(
      inRail().getByRole('button', { name: 'House, 0 documents' })
    ).not.toHaveAccessibleDescription();

    server.rename = (body) => {
      server.unfinished = [];
      return {
        ok: true,
        done: true,
        moved: 1,
        remaining: 0,
        left: 0,
        folder: { name: body.newName },
      };
    };
    fireEvent.click(pencil('Tax papers'));
    fireEvent.click(inRail().getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(
        inRail().queryByText('Rename not finished: press rename and Save to finish.')
      ).toBeNull()
    );
    expect(renames()).toEqual([[RENAME, { name: 'Tax papers', newName: 'Tax papers' }]]);
  });
});

describe('what the page holds under the old name follows the rename', () => {
  it('the list that was showing the folder shows it under its new name', async () => {
    renderPage();
    await ready();
    fireEvent.click(inRail().getByRole('button', { name: 'Tax papers, 1 document' }));
    expect(screen.getByRole('heading', { name: /^Tax papers/ })).toBeInTheDocument();
    renameTo('Tax papers', 'Bills');
    const row = await inRail().findByRole('button', { name: 'Bills, 1 document' });
    expect(row).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('heading', { name: /^Bills/ })).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Documents' })).getByRole('button', {
        name: /^Made-up return/,
      })
    ).toBeInTheDocument();
  });

  it('a list showing another folder stays where it is', async () => {
    renderPage();
    await ready();
    fireEvent.click(inRail().getByRole('button', { name: 'Letter, 1 document' }));
    renameTo('Tax papers', 'Bills');
    await inRail().findByRole('button', { name: 'Bills, 1 document' });
    expect(inRail().getByRole('button', { name: 'Letter, 1 document' })).toHaveAttribute(
      'aria-current',
      'true'
    );
  });

  it('the Category pull-down of a new document offers the new name, not the old one', async () => {
    renderPage();
    await ready();
    renameTo('Tax papers', 'Bills');
    await inRail().findByRole('button', { name: 'Bills, 1 document' });
    fireEvent.click(screen.getByRole('button', { name: /Paste a document/ }));
    const category = await screen.findByLabelText('Category');
    expect(
      within(category)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual([...BUILT_IN, 'Bills', 'House']);
  });

  it('an open document shows the new name, and is read again so its next save is not refused', async () => {
    renderPage();
    fireEvent.click(within(await ready()).getByRole('button', { name: /^Made-up return/ }));
    await screen.findByRole('button', { name: /^Edit$/ });
    getJSON.mockClear();
    renameTo('Tax papers', 'Bills');
    await inRail().findByRole('button', { name: 'Bills, 1 document' });
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith('cms/doc-vault/doc-1'));
    await waitFor(() => expect(screen.queryByText('Tax papers')).toBeNull());
  });

  it('an open document under a name an earlier try was moving from is read again too', async () => {
    // The rename is finished from the new folder's row: the name typed is not the one the document carries.
    server.folders = ['Tax papers', 'Bills', 'House'];
    server.unfinished = ['Bills'];
    server.rename = () => {
      server.folders = ['Bills', 'House'];
      server.unfinished = [];
      server.documents = server.documents.map((d) =>
        d.category === 'Tax papers' ? { ...d, category: 'Bills', etag: '"e1"-moved' } : d
      );
      return {
        ok: true,
        done: true,
        moved: 1,
        remaining: 0,
        left: 0,
        folder: { name: 'Bills' },
        movedFrom: ['Tax papers'],
      };
    };
    renderPage();
    await ready();
    fireEvent.click(inRail().getByRole('button', { name: 'Tax papers, 1 document' }));
    fireEvent.click(within(await ready()).getByRole('button', { name: /^Made-up return/ }));
    await screen.findByRole('button', { name: /^Edit$/ });
    getJSON.mockClear();
    fireEvent.click(pencil('Bills'));
    fireEvent.click(inRail().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith('cms/doc-vault/doc-1'));
    // The list's filter was on the old name: it follows as well.
    await waitFor(() =>
      expect(inRail().getByRole('button', { name: 'Bills, 1 document' })).toHaveAttribute(
        'aria-current',
        'true'
      )
    );
  });

  it('an open Edit form follows: its Category is the new name and it saves under the new etag', async () => {
    sendJSON.mockImplementation(async (_route, _method, body) => ({
      ok: true,
      outcome: 'versioned',
      document: doc({ ...body.fields, version: 2, etag: '"e2"' }),
    }));
    renderPage();
    fireEvent.click(within(await ready()).getByRole('button', { name: /^Made-up return/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Edit$/ }));
    fireEvent.change(await screen.findByLabelText('Text'), { target: { value: 'Typed since.' } });
    renameTo('Tax papers', 'Bills');
    await inRail().findByRole('button', { name: 'Bills, 1 document' });
    const category = screen.getByLabelText('Category');
    await waitFor(() => expect(category).toHaveValue('Bills'));
    expect(
      within(category)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual([...BUILT_IN, 'Bills', 'House']);
    // What was typed is still there.
    expect(screen.getByLabelText('Text')).toHaveValue('Typed since.');
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith('cms/doc-vault/doc-1'));
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith('cms/doc-vault/doc-1', 'PUT', {
        fields: expect.objectContaining({ category: 'Bills', body: 'Typed since.' }),
        etag: '"e1"-moved',
      })
    );
  });

  it('Upload files, open on the folder, is on its new name afterwards', async () => {
    renderPage();
    await ready();
    fireEvent.click(inRail().getByRole('button', { name: 'Tax papers, 1 document' }));
    fireEvent.click(screen.getByRole('button', { name: /Upload files/ }));
    const category = await screen.findByLabelText('Category for files that do not name one');
    expect(category).toHaveValue('Tax papers');
    renameTo('Tax papers', 'Bills');
    await inRail().findByRole('button', { name: 'Bills, 1 document' });
    await waitFor(() => expect(category).toHaveValue('Bills'));
  });

  it('while Trash is shown the renamed folder keeps the count it had', async () => {
    server.documents.push(
      doc({ id: 'doc-9', title: 'Thrown away', deletedAt: '2026-12-20T09:00:00.000Z' })
    );
    renderPage();
    await ready();
    fireEvent.click(inRail().getByRole('button', { name: 'Trash' }));
    await screen.findByText('Thrown away');
    renameTo('Tax papers', 'Bills');
    expect(await inRail().findByRole('button', { name: 'Bills, 1 document' })).toBeInTheDocument();
    expect(inRail().getByRole('button', { name: 'Trash' })).toHaveAttribute('aria-current', 'true');
    // It holds a document, so it has no cross.
    expect(inRail().queryByRole('button', { name: 'Remove the folder Bills' })).toBeNull();
  });
});

describe('against a server from before the rename route', () => {
  it('says renaming arrives with the next server deploy, changes nothing, and leaves the rail usable', async () => {
    server.rename = null;
    renderPage();
    await ready();
    renameTo('Tax papers', 'Bills');
    expect(await inRail().findByRole('alert')).toHaveTextContent(
      'Renaming a folder arrives with the next server deploy. Nothing was changed.'
    );
    fireEvent.click(inRail().getByRole('button', { name: 'Cancel' }));
    const row = inRail().getByRole('button', { name: 'Tax papers, 1 document' });
    await waitFor(() => expect(row).toHaveFocus());
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('heading', { name: /^Tax papers/ })).toBeInTheDocument();
  });

  it('a server that sends no folder list is offered no pencil at all', async () => {
    server.folders = null;
    renderPage();
    await ready();
    expect(inRail().queryByRole('button', { name: /^Rename the folder/ })).toBeNull();
  });
});
