/**
 * The Documents section of the application window with its real parts: a file
 * is chosen from the Doc Vault or uploaded into it, and the application keeps
 * a reference with what the file is. Only the requests are stand-ins. What
 * must hold besides:
 *
 *   - against a live server without the vault's file routes, or for an admin
 *     who may not open the vault, an upload goes where it went before;
 *   - a file that has left the vault is said to be gone, not offered;
 *   - several uploads are one save, made against the copy on screen.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const api = { getJSON: vi.fn(), postJSON: vi.fn(), authedFetch: vi.fn() };
const toast = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => api.getJSON(...args),
  postJSON: (...args) => api.postJSON(...args),
  authedFetch: (...args) => api.authedFetch(...args),
  sendJSON: vi.fn(),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const { AdminRoleProvider } = await import('@/hooks/useAdminRole');
const { FilesSection } = await import('./WorkspaceSections');
const { default: useApplicationUpload } = await import('./useApplicationUpload');

const listed = (n, over = {}) => ({
  id: `0_att-${n}`,
  documentId: `doc-${n}`,
  name: `Paper ${n}.pdf`,
  title: `Paper ${n}`,
  kind: 'pdf',
  category: 'Other',
  tags: [],
  bytes: 2048,
  addedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});
const AGREEMENT = listed(1, { name: 'Example agreement.pdf', category: 'Agreement' });
const BADGE = listed(2, { name: 'Badge.png', kind: 'png', category: 'Image', tags: ['Example'] });
const AGREEMENT_ENTRY = {
  name: 'Example agreement.pdf',
  vault: { documentId: 'doc-1', attachmentId: '0_att-1' },
};
const pdf = (name) => new File(['%PDF-1.7\n%stub'], name, { type: 'application/pdf' });
const refusal = (status, code) => Object.assign(new Error('refused'), { status, code });

let patchApplication;

function Window({ application }) {
  const files = useApplicationUpload(
    application,
    { writes: { patchApplication } },
    { program: { name: 'Example Program, Inc' } }
  );
  return (
    <FilesSection
      application={application}
      files={files}
      form={{ links: [], badgeImageUrl: '' }}
      set={() => () => {}}
      busy={false}
      technology={[]}
    />
  );
}
const draw = (files = []) =>
  render(<Window application={{ id: 'application-1', files, _etag: '"e1"' }} />);
const uploadFiles = (files) =>
  fireEvent.change(screen.getByLabelText('Upload files'), { target: { files } });

beforeEach(() => {
  patchApplication = vi.fn(async () => ({ id: 'application-1' }));
  toast.mockReset();
  api.getJSON
    .mockReset()
    .mockResolvedValue({ files: [AGREEMENT, BADGE], truncated: false, maxBytes: 20971520 });
  api.postJSON.mockReset();
  api.authedFetch.mockReset().mockResolvedValue({ blob: async () => new Blob(['x']) });
});

describe('choosing from the vault', () => {
  it('reads the vault only when asked, and adds what is ticked as a reference with its type', async () => {
    draw();
    expect(api.getJSON).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Choose from the vault' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(await dialog.findByRole('checkbox', { name: /Example agreement\.pdf/ }));
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Add 1 file' }));
    });
    expect(patchApplication).toHaveBeenCalledWith(
      'application-1',
      {
        files: [
          {
            name: 'Example agreement.pdf',
            bytes: 2048,
            uploadedAt: AGREEMENT.addedAt,
            vault: { documentId: 'doc-1', attachmentId: '0_att-1' },
            documentType: 'agreement',
          },
        ],
      },
      { quiet: true, etag: '"e1"' }
    );
  });

  it('searches, shows a picture before it is ticked, and marks what is there already', async () => {
    draw([
      { name: 'Example agreement.pdf', vault: { documentId: 'doc-1', attachmentId: '0_att-1' } },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Choose from the vault' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect((await dialog.findByLabelText(/already added/)).disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText('Search the vault'), {
      target: { value: 'badge exam' },
    });
    expect(dialog.queryByText('Example agreement.pdf')).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Preview Badge.png' }));
    expect(await dialog.findByRole('img', { name: 'Preview of Badge.png' })).toBeInTheDocument();
    expect(api.authedFetch).toHaveBeenCalledWith('cms/doc-vault/doc-2/attachments/0_att-2', {
      method: 'GET',
    });
  });

  it.each([
    [refusal(404, 'NOT_FOUND'), /server has not been updated/],
    [refusal(403), /needs the publisher role/],
  ])('says why there is no list', async (error, words) => {
    api.getJSON.mockRejectedValue(error);
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'Choose from the vault' }));
    expect(await screen.findByText(words)).toBeInTheDocument();
  });
});

describe('uploading', () => {
  it('stores each file in the vault, tagged with the program, and saves them once', async () => {
    api.postJSON
      .mockResolvedValueOnce({ outcome: 'created', file: listed(3, { name: 'Invoice_7.pdf' }) })
      .mockResolvedValueOnce({ outcome: 'created', file: listed(4, { name: 'Scan.pdf' }) });
    draw();
    uploadFiles([pdf('Invoice_7.pdf'), pdf('Scan.pdf')]);
    await waitFor(() => expect(patchApplication).toHaveBeenCalledTimes(1));
    expect(api.postJSON.mock.calls[0]).toEqual([
      'cms/doc-vault/files',
      {
        filename: 'Invoice_7.pdf',
        dataBase64: btoa('%PDF-1.7\n%stub'),
        category: 'Invoice',
        tags: ['Example Program Inc'],
      },
    ]);
    expect(patchApplication.mock.calls[0][1].files.map((f) => f.documentType)).toEqual([
      'invoice',
      'other',
    ]);
  });

  it('keeps the files that were stored when one is refused, and names the other', async () => {
    api.postJSON
      .mockRejectedValueOnce(refusal(413, 'TOO_LARGE'))
      .mockResolvedValueOnce({ outcome: 'created', file: listed(4) });
    draw();
    uploadFiles([pdf('Big.pdf'), pdf('Paper 4.pdf')]);
    await waitFor(() => expect(patchApplication).toHaveBeenCalledTimes(1));
    expect(patchApplication.mock.calls[0][1].files).toHaveLength(1);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Big.pdf: refused', variant: 'destructive' })
      )
    );
  });

  it.each([[405], [404], [403]])(
    'goes where it went before when the vault answers %i',
    async (status) => {
      api.postJSON.mockRejectedValueOnce(refusal(status)).mockResolvedValueOnce({
        container: 'speakerevents',
        path: 'ambassador/application-1/x.pdf',
      });
      draw();
      uploadFiles([pdf('Agreement.pdf')]);
      await waitFor(() => expect(patchApplication).toHaveBeenCalled());
      expect(api.postJSON.mock.calls[1][0]).toBe('cms/uploads/speakerevents');
      expect(patchApplication.mock.calls[0][1].files[0]).toMatchObject({
        path: 'ambassador/application-1/x.pdf',
        documentType: 'agreement',
      });
    }
  );
});

describe('a file stored and then not added', () => {
  it('waits on the page, and Add now adds it without a second upload', async () => {
    patchApplication.mockResolvedValueOnce(null);
    api.postJSON.mockResolvedValueOnce({ outcome: 'created', file: listed(3) });
    draw();
    uploadFiles([pdf('Paper 3.pdf')]);
    expect(await screen.findByText(/Stored, but not added here yet: Paper 3\.pdf/)).toBeVisible();
    expect(toast).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add now' }));
    });
    expect(patchApplication).toHaveBeenCalledTimes(2);
    expect(patchApplication.mock.calls[1][1].files).toHaveLength(1);
    expect(api.postJSON).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/not added here yet/)).toBeNull();
  });

  it('says so when an older server saves a file and drops its type', async () => {
    const file = { name: 'old.pdf', container: 'speakerevents', path: 'ambassador/a/old.pdf' };
    patchApplication.mockResolvedValueOnce({ id: 'application-1', files: [file] });
    draw([file]);
    fireEvent.change(screen.getByLabelText('What old.pdf is'), { target: { value: 'letter' } });
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'The type was not kept' })
      )
    );
  });
});

describe('the files kept', () => {
  const OLD = {
    name: 'old.pdf',
    container: 'speakerevents',
    path: 'ambassador/application-1/old.pdf',
  };

  it('are grouped by what they are, which can be changed, and removed one at a time', async () => {
    draw([
      { ...OLD, documentType: 'invoice' },
      { name: 'Page', url: 'https://example.com/a' },
    ]);
    expect(screen.getByRole('list', { name: 'Invoice or receipt' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('What old.pdf is'), { target: { value: 'letter' } });
    await waitFor(() => expect(patchApplication).toHaveBeenCalledTimes(1));
    expect(patchApplication.mock.calls[0][1].files[0].documentType).toBe('letter');
    fireEvent.click(screen.getByRole('button', { name: 'Remove file old.pdf' }));
    await waitFor(() => expect(patchApplication).toHaveBeenCalledTimes(2));
    expect(patchApplication.mock.calls[1][1]).toEqual({
      files: [{ name: 'Page', url: 'https://example.com/a' }],
    });
  });

  it('link a vault file to its document in the Doc Vault, in a new tab', async () => {
    draw([
      { name: 'Example agreement.pdf', vault: { documentId: 'doc 1', attachmentId: '0_att-1' } },
    ]);
    const link = await screen.findByRole('link', { name: /^Example agreement\.pdf/ });
    expect(link.getAttribute('href')).toBe('/admin/doc-vault?document=doc%201');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.textContent).toMatch(/opens its document in the Doc Vault/);
  });

  it('leave the name plain for a reader whose role cannot open the vault', () => {
    render(
      <AdminRoleProvider value="editor">
        <Window
          application={{
            id: 'application-1',
            _etag: '"e1"',
            files: [{ name: 'Example agreement.pdf', vault: { documentId: 'doc-1' } }],
          }}
        />
      </AdminRoleProvider>
    );
    expect(screen.getByText('Example agreement.pdf')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Example agreement/ })).toBeNull();
  });

  describe('a text document renamed in the vault', () => {
    const KEPT = { name: 'Cover note', documentType: 'letter', vault: { documentId: 'doc-7' } };
    const NOW = 'Cover note, second draft';
    let clicked;
    let spies;

    const renamedTo = (title) =>
      api.getJSON.mockImplementation(async (route) =>
        route === 'cms/doc-vault/doc-7'
          ? { document: { body: 'Hello from the note' } }
          : { files: [AGREEMENT], documents: [{ id: 'doc-7', title, category: 'Letter' }] }
      );

    beforeEach(() => {
      clicked = [];
      spies = [
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x'),
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function note() {
          clicked.push(this.download);
        }),
      ];
    });
    afterEach(() => spies.forEach((spy) => spy.mockRestore()));

    it('is shown under its name today, everywhere the row names it', async () => {
      renamedTo(NOW);
      draw([KEPT]);
      // Until the vault's list lands, the name kept on the record is shown.
      expect(screen.getByText('Cover note')).toBeInTheDocument();
      const link = await screen.findByRole('link', { name: /^Cover note, second draft/ });
      expect(link.getAttribute('href')).toBe('/admin/doc-vault?document=doc-7');
      expect(screen.getByLabelText(`What ${NOW} is`)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: `Remove file ${NOW}` })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: `Download file ${NOW}` }));
      await waitFor(() => expect(clicked).toEqual(['Cover note, second draft.md']));
    });

    it('is previewed under that name, as the text it is', async () => {
      renamedTo(NOW);
      draw([KEPT]);
      // Opened before the vault's list has landed: the dialog still gets the live name.
      fireEvent.click(screen.getByRole('button', { name: 'View Cover note' }));
      const dialog = await screen.findByRole('dialog', { name: NOW });
      expect(await within(dialog).findByDisplayValue('Hello from the note')).toBeInTheDocument();
    });

    it('keeps its kind when the new name ends like another kind of file', async () => {
      renamedTo('Notes.pdf');
      draw([KEPT]);
      fireEvent.click(await screen.findByRole('button', { name: 'Download file Notes.pdf' }));
      await waitFor(() => expect(clicked).toEqual(['Notes.pdf.md']));
    });

    it('is saved as the record keeps it: the name kept, and nothing added', async () => {
      renamedTo(NOW);
      draw([KEPT]);
      fireEvent.change(await screen.findByLabelText(`What ${NOW} is`), {
        target: { value: 'agreement' },
      });
      await waitFor(() => expect(patchApplication).toHaveBeenCalledTimes(1));
      expect(patchApplication.mock.calls[0][1]).toEqual({
        files: [{ ...KEPT, documentType: 'agreement' }],
      });
    });
  });

  it('keep showing the name kept when the server lists no text documents', async () => {
    draw([
      AGREEMENT_ENTRY,
      { name: 'Cover note', documentType: 'letter', vault: { documentId: 'doc-7' } },
    ]);
    await screen.findByRole('link', { name: /^Example agreement\.pdf/ });
    expect(screen.getByRole('link', { name: /^Cover note/ })).toBeInTheDocument();
    expect(screen.queryByText('Not in the vault')).toBeNull();
  });

  it('leave the name plain when the file is gone from the vault', async () => {
    draw([{ name: 'Lost.pdf', vault: { documentId: 'doc-9', attachmentId: 'x' } }]);
    expect(await screen.findByText('Not in the vault')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Lost\.pdf/ })).toBeNull();
  });

  it('say when the vault no longer has one, and still open an older upload', async () => {
    draw([OLD, { name: 'Lost.pdf', vault: { documentId: 'doc-9', attachmentId: 'x' } }]);
    expect(await screen.findByText('Not in the vault')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View Lost.pdf' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'View old.pdf' }));
    await waitFor(() =>
      expect(api.authedFetch).toHaveBeenCalledWith(
        'cms/ambassador/files/speakerevents/ambassador/application-1/old.pdf',
        { method: 'GET' }
      )
    );
  });
});
