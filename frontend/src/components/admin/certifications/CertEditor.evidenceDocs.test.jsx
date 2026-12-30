/**
 * The certification editor's Evidence box has two ways in: "From URL" (a
 * label and a link) and "From docs" (a document kept in the Doc vault). What
 * must hold:
 *
 *   - both buttons are there, and "From URL" still adds a link row;
 *   - "From docs" opens the vault's list, and what is ticked there becomes a
 *     row that links to the document in the Doc vault;
 *   - the certification keeps a reference, never a copy, each once;
 *   - a save names the list only when the owner changed it, so a server that
 *     does not know the field yet is never sent it by a save that left the
 *     list alone, and when that server refuses a save that did change it the
 *     editor says so in plain words;
 *   - what the editor sends is what the server's own check accepts.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import CertEditor, { buildPayload, initialForm } from './CertEditor';
import {
  EVIDENCE_DOCS_MAX,
  EVIDENCE_FILES_NOT_YET,
  docRows,
  evidenceFilesChange,
  withDocs,
} from './evidenceDocsModel';
import { validateCertification } from '../../../../../functions/src/lib/admin-crud/certification-rules.js';
import { EVIDENCE_FILES_MAX } from '../../../../../functions/src/lib/admin-crud/cert-evidence-files.js';

const postJSON = vi.fn();
const sendJSON = vi.fn();
const getJSON = vi.fn();
const toast = vi.fn();
vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
  getJSON: (...args) => getJSON(...args),
  authedFetch: vi.fn(),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('./CertPipeline', () => ({ default: () => null }));

const REPORT = {
  id: 'att-1',
  documentId: 'doc-1',
  name: 'Score report.pdf',
  title: 'Score report',
  category: 'Other',
  kind: 'pdf',
  bytes: 2048,
  addedAt: '2026-12-01T00:00:00Z',
  tags: [],
};
const NOTE = {
  id: 'doc-2',
  title: 'Cover note',
  category: 'Letter',
  tags: [],
  bodyBytes: 120,
  updatedAt: '2026-12-02T00:00:00Z',
};
const REPORT_REF = { documentId: 'doc-1', attachmentId: 'att-1' };

const STORED = {
  _docId: 'cert-1',
  name: 'Example Certification One',
  code: 'EX-100',
  issuer: 'Example Vendor',
  display: true,
  certState: true,
  featured: false,
  display_order: 2,
};

beforeEach(() => {
  postJSON.mockReset().mockResolvedValue({ id: 'new-id' });
  sendJSON.mockReset().mockResolvedValue({ success: true });
  getJSON.mockReset().mockResolvedValue({ files: [REPORT], documents: [NOTE], truncated: false });
  toast.mockReset();
});

const openEditor = (cert) =>
  render(<CertEditor cert={cert} allCerts={[]} onClose={vi.fn()} onSaved={vi.fn()} />);
const evidence = () => screen.getByRole('group', { name: 'Evidence' });
const pressSave = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  });
const patched = () => {
  expect(sendJSON).toHaveBeenCalledTimes(1);
  return sendJSON.mock.calls[0][2];
};
/** Open the vault's list from the editor and tick the rows named. */
async function pickFromDocs(...names) {
  await act(async () => {
    fireEvent.click(within(evidence()).getByRole('button', { name: /From docs/ }));
  });
  const picker = await screen.findByRole('dialog', { name: 'Choose from the vault' });
  for (const name of names)
    fireEvent.click(within(picker).getByRole('checkbox', { name: new RegExp(name) }));
  await act(async () => {
    fireEvent.click(within(picker).getByRole('button', { name: /^Add \d+ files?$/ }));
  });
}

describe('the Evidence box: From URL and From Docs', () => {
  it('has both buttons, and From URL adds a link row', () => {
    openEditor(STORED);
    const box = evidence();
    expect(within(box).queryByRole('button', { name: /Add evidence/ })).toBeNull();
    fireEvent.click(within(box).getByRole('button', { name: 'From URL' }));
    expect(within(box).getByLabelText('URL')).toBeInTheDocument();
    expect(within(box).getByRole('button', { name: /From docs/ })).toBeEnabled();
    // The other list keeps its own button.
    expect(screen.getByRole('button', { name: 'Add related learning' })).toBeInTheDocument();
  });

  it('adds what is ticked in the vault as rows that link to the Doc vault, and saves references', async () => {
    openEditor(STORED);
    await pickFromDocs('Score report.pdf', 'Cover note');
    const list = within(evidence()).getByRole('list', { name: 'Evidence from the Doc vault' });
    const link = within(list).getByRole('link', { name: /Score report\.pdf/ });
    expect(link).toHaveAttribute('href', '/admin/doc-vault?document=doc-1');
    expect(within(list).getByRole('link', { name: /Cover note/ })).toBeInTheDocument();

    await pressSave();
    const body = patched();
    // In the order the vault lists them: newest first.
    expect(body.evidenceFiles).toEqual([
      { name: 'Cover note', vault: { documentId: 'doc-2' } },
      { name: 'Score report.pdf', vault: REPORT_REF },
    ]);
    expect(validateCertification(body).value.evidenceFiles).toEqual(body.evidenceFiles);
  });

  it('opens on the documents the certification stores, and removes one from this certification only', async () => {
    await act(async () => {
      openEditor({ ...STORED, evidenceFiles: [{ name: 'Score report.pdf', vault: REPORT_REF }] });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove document Score report.pdf' }));
    expect(screen.queryByRole('list', { name: 'Evidence from the Doc vault' })).toBeNull();
    await pressSave();
    expect(patched().evidenceFiles).toEqual([]);
    expect(sendJSON.mock.calls.every(([, method]) => method === 'PATCH')).toBe(true);
  });

  it('shows the name the vault gives a document today, and saves nothing for it', async () => {
    const kept = [{ name: 'Old cover note', vault: { documentId: 'doc-2' } }];
    openEditor({ ...STORED, evidenceFiles: kept });
    const list = within(evidence()).getByRole('list', { name: 'Evidence from the Doc vault' });
    // Until the vault's list lands, the name kept on the certification is shown.
    expect(within(list).getByRole('link', { name: /Old cover note/ })).toBeInTheDocument();
    const link = await within(list).findByRole('link', { name: /^Cover note/ });
    expect(link).toHaveAttribute('href', '/admin/doc-vault?document=doc-2');
    expect(within(list).queryByText(/Old cover note/)).toBeNull();
    expect(
      within(list).getByRole('button', { name: 'Remove document Cover note' })
    ).toBeInTheDocument();
    // The name kept is not rewritten: a save that left the list alone does not name it.
    await pressSave();
    expect(patched()).not.toHaveProperty('evidenceFiles');
  });

  it('keeps the name kept for a text document when the server lists none', async () => {
    getJSON.mockResolvedValue({ files: [REPORT], truncated: false });
    openEditor({
      ...STORED,
      evidenceFiles: [
        { name: 'Score report.pdf', vault: REPORT_REF },
        { name: 'Old cover note', vault: { documentId: 'doc-2' } },
      ],
    });
    const list = within(evidence()).getByRole('list', { name: 'Evidence from the Doc vault' });
    await act(async () => {});
    expect(within(list).getByRole('link', { name: /Old cover note/ })).toBeInTheDocument();
    expect(within(list).queryByText(/Not in the vault/)).toBeNull();
  });

  it('says so when a stored document is no longer in the vault', async () => {
    getJSON.mockResolvedValue({ files: [], documents: [], truncated: false });
    await act(async () => {
      openEditor({ ...STORED, evidenceFiles: [{ name: 'Score report.pdf', vault: REPORT_REF }] });
    });
    expect(await screen.findByText(/Not in the vault/)).toBeInTheDocument();
  });

  it('leaves the list out of a save that did not change it', async () => {
    openEditor(STORED);
    await pressSave();
    expect(patched()).not.toHaveProperty('evidenceFiles');
  });

  it('says in plain words when the server does not keep the field yet', async () => {
    sendJSON.mockRejectedValue(new Error('Unknown field(s) for certification: evidenceFiles'));
    openEditor(STORED);
    await pickFromDocs('Score report.pdf');
    await pressSave();
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Save failed', description: EVIDENCE_FILES_NOT_YET })
    );
  });
});

describe('evidenceDocsModel.js', () => {
  const row = { name: 'Score report.pdf', vault: REPORT_REF };

  it('names the list only when it changed', () => {
    expect(evidenceFilesChange({ evidenceFiles: [] }, undefined)).toEqual({});
    expect(evidenceFilesChange({ evidenceFiles: [row] }, { evidenceFiles: [row] })).toEqual({});
    expect(evidenceFilesChange({ evidenceFiles: [row] }, {})).toEqual({ evidenceFiles: [row] });
    expect(evidenceFilesChange({ evidenceFiles: [] }, { evidenceFiles: [row] })).toEqual({
      evidenceFiles: [],
    });
    expect(buildPayload(initialForm({}), undefined)).not.toHaveProperty('evidenceFiles');
  });

  it('keeps each reference once and reads only entries that name something in the vault', () => {
    expect(withDocs([row], [REPORT])).toEqual([row]);
    expect(docRows([row, { name: 'No reference' }, null, 'x'])).toEqual([row]);
    expect(docRows(undefined)).toEqual([]);
  });

  it('keeps as many as the server does', () => {
    expect(EVIDENCE_DOCS_MAX).toBe(EVIDENCE_FILES_MAX);
  });
});

describe('From Docs on a form with no Upload files button', () => {
  it('does not send an editor without vault access to a button that is not there', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    openEditor(STORED);
    await act(async () => {
      fireEvent.click(within(evidence()).getByRole('button', { name: /From docs/ }));
    });
    const picker = await screen.findByRole('dialog', { name: 'Choose from the vault' });
    const note = await within(picker).findByRole('note');
    expect(note).toHaveTextContent('needs the publisher role');
    expect(note).toHaveTextContent('From URL');
    expect(note).not.toHaveTextContent('Upload files');
  });

  it('says where to add a file when the vault is empty', async () => {
    getJSON.mockResolvedValue({ files: [], documents: [], truncated: false });
    openEditor(STORED);
    await act(async () => {
      fireEvent.click(within(evidence()).getByRole('button', { name: /From docs/ }));
    });
    const picker = await screen.findByRole('dialog', { name: 'Choose from the vault' });
    expect(await within(picker).findByText(/Add a file on the Doc vault page first/)).toBeTruthy();
    expect(within(picker).queryByText(/press Upload files/)).toBeNull();
  });

  it('says so in words on the page when the list is full', () => {
    const full = Array.from({ length: EVIDENCE_DOCS_MAX }, (_, i) => ({
      name: `Document ${i}`,
      vault: { documentId: `doc-full-${i}` },
    }));
    openEditor({ ...STORED, evidenceFiles: full });
    const button = within(evidence()).getByRole('button', { name: /From docs/ });
    expect(button).toBeDisabled();
    expect(within(evidence()).getByText(/keeps at most 50 documents/)).toBeTruthy();
    expect(button).toHaveAccessibleDescription(/keeps at most 50 documents/);
  });

  it('counts what would not fit, so the editor can say it', () => {
    const held = Array.from({ length: EVIDENCE_DOCS_MAX - 1 }, (_, i) => ({
      name: `Document ${i}`,
      vault: { documentId: `doc-held-${i}` },
    }));
    const picked = [REPORT, { ...REPORT, id: 'att-2', name: 'Second.pdf' }];
    expect(withDocs(held, picked)).toHaveLength(EVIDENCE_DOCS_MAX);
    expect(withDocs(held, picked, Infinity)).toHaveLength(EVIDENCE_DOCS_MAX + 1);
  });
});
