/**
 * Attached files (AttachmentsPanel.jsx with useDocAttachments.js): the list,
 * attaching a file (checked first in the browser), downloading and removing
 * one, Trash, and the server that has no attachments route yet.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AttachmentsPanel, { NOT_AVAILABLE_YET } from './AttachmentsPanel';

const getJSON = vi.fn();
const postJSON = vi.fn();
const sendJSON = vi.fn();
const authedFetch = vi.fn();

vi.mock('@/lib/api', () => ({
  getJSON: (...args) => getJSON(...args),
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
  authedFetch: (...args) => authedFetch(...args),
}));

const LIST_ROUTE = 'cms/doc-vault/doc-1/attachments';
const LETTER = {
  id: '0_att-1',
  name: 'Signed letter.pdf',
  kind: 'pdf',
  contentType: 'application/pdf',
  bytes: 2048,
  addedAt: '2026-12-05T09:00:00.000Z',
};
const PDF_BYTES = new TextEncoder().encode('%PDF-1.7\n%stub');

const refusal = (status, code, message) => Object.assign(new Error(message), { status, code });
const listed = (attachments = [LETTER]) => ({
  ok: true,
  attachments,
  limit: 10,
  maxBytes: 10 * 1024 * 1024,
});

beforeEach(() => {
  getJSON.mockReset().mockResolvedValue(listed());
  postJSON.mockReset();
  sendJSON.mockReset();
  authedFetch.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const renderPanel = (props = {}) =>
  render(<AttachmentsPanel documentId="doc-1" inTrash={false} toast={vi.fn()} {...props} />);

const choose = (file) =>
  fireEvent.change(screen.getByLabelText('Choose a file to attach'), {
    target: { files: [file] },
  });

describe('AttachmentsPanel', () => {
  it('lists the attached files with their kind and size', async () => {
    renderPanel();
    const list = await screen.findByRole('list', { name: 'Attached files' });
    expect(getJSON).toHaveBeenCalledWith(LIST_ROUTE);
    expect(within(list).getByText('Signed letter.pdf')).toBeTruthy();
    expect(within(list).getByText(/PDF · 2\.0 KB/)).toBeTruthy();
  });

  it('says attached files are not available yet when the server has no such route', async () => {
    getJSON.mockRejectedValue(refusal(404, undefined, 'cms/doc-vault/doc-1/attachments failed'));
    renderPanel();
    expect(await screen.findByText(NOT_AVAILABLE_YET)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Attach a file' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("shows the server's own refusal, with a way to try again", async () => {
    getJSON.mockRejectedValueOnce(refusal(404, 'NOT_FOUND', 'No such document.'));
    renderPanel();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No such document.');
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Signed letter.pdf')).toBeTruthy();
  });

  it('attaches a PDF as base64 and adds it to the list', async () => {
    getJSON.mockResolvedValue(listed([]));
    const added = { ...LETTER, id: '1_att-2', name: 'Form.pdf' };
    postJSON.mockResolvedValue({ ok: true, attachment: added });
    renderPanel();
    await screen.findByText('No files attached yet.');
    choose(new File([PDF_BYTES], 'Form.pdf', { type: 'application/pdf' }));
    await screen.findByText('Form.pdf');
    expect(postJSON).toHaveBeenCalledWith(LIST_ROUTE, {
      filename: 'Form.pdf',
      dataBase64: btoa('%PDF-1.7\n%stub'),
    });
  });

  it('refuses a file that is not what its name says before sending it', async () => {
    renderPanel();
    await screen.findByText('Signed letter.pdf');
    choose(new File(['<html>'], 'Page.pdf'));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/says it is a PDF file, but it is not/)
    );
    choose(new File(['x'], 'Old.doc'));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/This file is another kind/)
    );
    expect(postJSON).not.toHaveBeenCalled();
  });

  it('says a file could not be read when the browser cannot read its first bytes', async () => {
    renderPanel();
    await screen.findByText('Signed letter.pdf');
    const unreadable = new File([PDF_BYTES], 'Moved.pdf');
    unreadable.slice = () => {
      throw new Error('NotReadableError');
    };
    choose(unreadable);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/This file could not be read\./)
    );
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("shows the server's refusal of an upload", async () => {
    postJSON.mockRejectedValue(
      refusal(415, 'WRONG_TYPE', 'Only Word (.docx) and PDF (.pdf) files can be attached.')
    );
    renderPanel();
    await screen.findByText('Signed letter.pdf');
    choose(new File([PDF_BYTES], 'Form.pdf'));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        'Only Word (.docx) and PDF (.pdf) files can be attached.'
      )
    );
  });

  it('holds the Attach button when the document already has ten files', async () => {
    getJSON.mockResolvedValue(
      listed(Array.from({ length: 10 }, (_, i) => ({ ...LETTER, id: `a${i}`, name: `F${i}.pdf` })))
    );
    renderPanel();
    await screen.findByText('F9.pdf');
    expect(screen.getByRole('button', { name: 'Attach a file' }).disabled).toBe(true);
    expect(screen.getByText(/holds 10 files, the most it can/)).toBeTruthy();
  });

  it('reads why Attach is switched off with the button, and names nothing when it is not', async () => {
    getJSON.mockResolvedValue(
      listed(Array.from({ length: 10 }, (_, i) => ({ ...LETTER, id: `a${i}`, name: `F${i}.pdf` })))
    );
    const { unmount } = renderPanel();
    await screen.findByText('F9.pdf');
    expect(screen.getByRole('button', { name: 'Attach a file' })).toHaveAccessibleDescription(
      /^This document holds 10 files, the most it can\./
    );
    unmount();
    getJSON.mockResolvedValue(listed([LETTER]));
    renderPanel();
    await screen.findByText('Signed letter.pdf');
    expect(screen.getByRole('button', { name: 'Attach a file' })).not.toHaveAttribute(
      'aria-describedby'
    );
  });

  it('downloads a file under its own name', async () => {
    const blob = new Blob([PDF_BYTES], { type: 'application/pdf' });
    authedFetch.mockResolvedValue({ blob: async () => blob });
    URL.createObjectURL = vi.fn(() => 'blob:local/9');
    URL.revokeObjectURL = vi.fn();
    const names = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function save() {
      names.push(this.download);
    });
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Download Signed letter.pdf' }));
    await waitFor(() => expect(names).toEqual(['Signed letter.pdf']));
    expect(authedFetch).toHaveBeenCalledWith('cms/doc-vault/doc-1/attachments/0_att-1', {
      method: 'GET',
    });
    expect(URL.createObjectURL).toHaveBeenCalledWith(blob);
  });

  it('shows a picture on the page, typed by its kind and not by what the answer says', async () => {
    getJSON.mockResolvedValue(listed([{ ...LETTER, name: 'Badge.png', kind: 'png' }]));
    authedFetch.mockResolvedValue({ blob: async () => new Blob(['x'], { type: 'text/html' }) });
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'View Badge.png' }));
    const picture = await screen.findByRole('img', { name: 'Preview of Badge.png' });
    expect(picture.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
  });

  it('offers no View for a kind the page cannot draw', async () => {
    getJSON.mockResolvedValue(listed([{ ...LETTER, name: 'Form.docx', kind: 'docx' }]));
    renderPanel();
    await screen.findByText('Form.docx');
    expect(screen.queryByRole('button', { name: 'View Form.docx' })).toBeNull();
  });

  it('cleans the stored name before saving, and keeps the extension of its kind', async () => {
    getJSON.mockResolvedValue(
      listed([{ ...LETTER, name: 'invoice\u202efdp.docx\u0007 copy.pdf' }])
    );
    authedFetch.mockResolvedValue({
      blob: async () => new Blob([PDF_BYTES]),
      headers: new Headers({ 'Content-Disposition': 'attachment; filename="other.exe"' }),
    });
    URL.createObjectURL = vi.fn(() => 'blob:local/10');
    URL.revokeObjectURL = vi.fn();
    const names = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function save() {
      names.push(this.download);
    });
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: /^Download invoice/ }));
    await waitFor(() => expect(names).toEqual(['invoice fdp.docx copy.pdf']));
  });

  it('does not show the limits while the server cannot answer', async () => {
    getJSON.mockRejectedValue(refusal(404, undefined, 'cms/doc-vault/doc-1/attachments failed'));
    renderPanel();
    await screen.findByText(NOT_AVAILABLE_YET);
    expect(screen.queryByText(/up to .* files of up to/)).toBeNull();
  });

  it('removes a file only after asking', async () => {
    sendJSON.mockResolvedValue({ ok: true, removed: '0_att-1' });
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Signed letter.pdf' }));
    expect(sendJSON).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Remove this file?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove the file' }));
    await waitFor(() =>
      expect(sendJSON).toHaveBeenCalledWith('cms/doc-vault/doc-1/attachments/0_att-1', 'DELETE')
    );
    await waitFor(() => expect(screen.queryByText('Signed letter.pdf')).toBeNull());
    expect(screen.getByText('No files attached yet.')).toBeTruthy();
  });

  it('in Trash, offers downloads but no attaching or removing', async () => {
    renderPanel({ inTrash: true });
    await screen.findByText('Signed letter.pdf');
    expect(screen.getByRole('button', { name: 'Download Signed letter.pdf' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove Signed letter.pdf' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Attach a file' })).toBeNull();
    expect(screen.getByText(/its files can be downloaded, not changed/)).toBeTruthy();
  });

  it('reads the list again for another document, and drops an answer for the one before', async () => {
    let answerFirst;
    getJSON.mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)));
    getJSON.mockResolvedValueOnce(listed([{ ...LETTER, id: 'b', name: 'Other.pdf' }]));
    const { rerender } = renderPanel();
    rerender(<AttachmentsPanel documentId="doc-2" inTrash={false} />);
    expect(await screen.findByText('Other.pdf')).toBeTruthy();
    answerFirst(listed());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('Signed letter.pdf')).toBeNull();
    expect(getJSON).toHaveBeenLastCalledWith('cms/doc-vault/doc-2/attachments');
  });
});
