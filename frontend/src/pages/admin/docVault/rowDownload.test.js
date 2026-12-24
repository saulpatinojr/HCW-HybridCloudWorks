/**
 * Download from a row of the vault's list (rowDownload.js): a stored file is
 * saved as it was stored, by the file the list named or the first the document
 * lists, and a text document is made into a Word file in the browser.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getJSON = vi.fn();
const authedFetch = vi.fn();
const saveBlob = vi.fn();
const downloadDocument = vi.fn();

vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  authedFetch: (...args) => authedFetch(...args),
}));
vi.mock('./saveBlob', async (original) => ({
  ...(await original()),
  saveBlob: (...args) => saveBlob(...args),
}));
vi.mock('./docExport', () => ({ downloadDocument: (...args) => downloadDocument(...args) }));

const { ROW_DOWNLOAD_FAILED, downloadRow } = await import('./rowDownload');

const BYTES = { size: 3 };
const FILE = { id: 'att-1', name: 'example agreement.pdf', kind: 'pdf' };
const STORED = { id: 'doc-9', title: 'Example agreement', fileRecord: true };

beforeEach(() => {
  getJSON.mockReset();
  authedFetch.mockReset().mockResolvedValue({ blob: async () => BYTES });
  saveBlob.mockReset();
  downloadDocument.mockReset().mockResolvedValue(undefined);
});

describe('downloadRow', () => {
  it('saves the stored file the list named, under its own name, with one read', async () => {
    await downloadRow(STORED, FILE);
    expect(getJSON).not.toHaveBeenCalled();
    expect(authedFetch).toHaveBeenCalledWith('cms/doc-vault/doc-9/attachments/att-1', {
      method: 'GET',
    });
    expect(saveBlob).toHaveBeenCalledWith(BYTES, 'example agreement.pdf');
  });

  it('asks the document for its files when the list named none, and saves the first', async () => {
    getJSON.mockResolvedValue({
      attachments: [FILE, { id: 'att-2', name: 'later.png', kind: 'png' }],
    });
    await downloadRow(STORED);
    expect(getJSON).toHaveBeenCalledWith('cms/doc-vault/doc-9/attachments');
    expect(authedFetch).toHaveBeenCalledWith('cms/doc-vault/doc-9/attachments/att-1', {
      method: 'GET',
    });
  });

  it('makes a Word file of a text document from its saved text', async () => {
    getJSON.mockResolvedValue({ document: { title: 'Example letter', body: 'Some text' } });
    await downloadRow({ id: 'doc-1', title: 'Example letter', fileRecord: false });
    expect(getJSON).toHaveBeenCalledWith('cms/doc-vault/doc-1');
    expect(downloadDocument).toHaveBeenCalledWith('docx', {
      title: 'Example letter',
      body: 'Some text',
    });
    expect(authedFetch).not.toHaveBeenCalled();
  });

  it('answers one plain sentence whatever went wrong, and saves nothing', async () => {
    getJSON.mockResolvedValue({ attachments: [] });
    await expect(downloadRow(STORED)).rejects.toThrow(ROW_DOWNLOAD_FAILED);
    authedFetch.mockRejectedValue(new Error('HTTP 500 with details'));
    await expect(downloadRow(STORED, FILE)).rejects.toThrow(ROW_DOWNLOAD_FAILED);
    expect(saveBlob).not.toHaveBeenCalled();
  });
});
