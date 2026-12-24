/**
 * Choosing a text document from the vault, and a form filled from a
 * document's reading (2026-12-24): the picker lists stored files and text
 * documents together, a text document is kept by its document id alone, an
 * added document is read and fills the boxes that are empty, what is still
 * empty is marked "Still needed", and a server without the scan route leaves
 * the form usable. Every name here is made up.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const api = { getJSON: vi.fn(), postJSON: vi.fn(), authedFetch: vi.fn() };
const toast = vi.fn();
vi.mock('@/lib/api', () => ({
  getJSON: (...args) => api.getJSON(...args),
  postJSON: (...args) => api.postJSON(...args),
  authedFetch: (...args) => api.authedFetch(...args),
}));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const { default: EvidenceEditor } = await import('./EvidenceEditor');
const { default: GuidedResponses } = await import('./GuidedResponses');
const { SCAN_NOT_AVAILABLE_YET } =
  await import('@/components/admin/shared/vault-files/documentScan');

const STORED = {
  id: '0_att-1',
  documentId: 'doc-1',
  name: 'Example certificate.pdf',
  title: 'Example certificate',
  kind: 'pdf',
  category: 'Certificate',
  tags: [],
  bytes: 2048,
  addedAt: '2026-12-01T00:00:00.000Z',
};
const WRITTEN = {
  id: 'doc-2',
  title: 'Example talk notes',
  category: 'Other',
  tags: ['Example'],
  bodyBytes: 512,
  updatedAt: '2026-12-02T00:00:00.000Z',
};
const PROGRAMS = [{ id: 'program-example', name: 'Example Program', requirements: [] }];
const refusal = (status, code, message = 'refused') =>
  Object.assign(new Error(message), { status, code });

const vaultAnswers = (answer) =>
  api.getJSON.mockImplementation(async (route) =>
    route === 'cms/doc-vault/doc-2'
      ? { document: { id: 'doc-2', body: '# Example talk notes' } }
      : answer
  );

function drawEditor() {
  const onSave = vi.fn(async () => true);
  render(
    <EvidenceEditor
      item={null}
      programs={PROGRAMS}
      onSave={onSave}
      onClose={() => {}}
      saving={false}
    />
  );
  return { onSave };
}

async function openPicker() {
  fireEvent.click(screen.getByRole('button', { name: 'Choose from the vault' }));
  const dialog = within(await screen.findByRole('dialog', { name: /vault/i }));
  await dialog.findByRole('checkbox', { name: /Example certificate\.pdf/ });
  return dialog;
}

async function addWritten() {
  const dialog = await openPicker();
  fireEvent.click(dialog.getByRole('checkbox', { name: /Example talk notes/ }));
  await act(async () => {
    fireEvent.click(dialog.getByRole('button', { name: 'Add 1 file' }));
  });
}

beforeEach(() => {
  toast.mockReset();
  api.getJSON.mockReset();
  api.postJSON.mockReset();
  api.authedFetch.mockReset().mockResolvedValue({ blob: async () => new Blob(['x']) });
  vaultAnswers({ files: [STORED], documents: [WRITTEN], truncated: false, maxBytes: 20971520 });
});

describe('the picker', () => {
  it('lists stored files and text documents together, and filters by type', async () => {
    drawEditor();
    const dialog = await openPicker();
    expect(dialog.getByRole('checkbox', { name: /Example talk notes/ })).toBeInTheDocument();
    expect(dialog.getAllByText(/Text document/).length).toBeGreaterThan(1);
    fireEvent.change(dialog.getByLabelText('Type'), { target: { value: 'text' } });
    expect(dialog.queryByRole('checkbox', { name: /Example certificate\.pdf/ })).toBeNull();
    expect(dialog.getByRole('checkbox', { name: /Example talk notes/ })).toBeInTheDocument();
    expect(dialog.queryByRole('note')).toBeNull();
  });

  it('says so when the server does not list text documents yet, and still lists the files', async () => {
    vaultAnswers({ files: [STORED], truncated: false, maxBytes: 20971520 });
    drawEditor();
    const dialog = await openPicker();
    expect(dialog.getByRole('note')).toHaveTextContent(/after the next server deploy/);
    expect(dialog.queryByRole('checkbox', { name: /Example talk notes/ })).toBeNull();
  });

  it('shows a text document from its own route before it is ticked', async () => {
    drawEditor();
    const dialog = await openPicker();
    fireEvent.click(dialog.getByRole('button', { name: 'Preview Example talk notes' }));
    await waitFor(() => expect(api.getJSON).toHaveBeenCalledWith('cms/doc-vault/doc-2'));
    expect(api.authedFetch).not.toHaveBeenCalled();
  });
});

describe('an evidence item filled from a document', () => {
  it('reads an added text document, fills the empty boxes and marks the rest', async () => {
    api.postJSON.mockResolvedValue({
      ok: true,
      target: 'evidence',
      fields: { title: 'Example Talk', date: '2026-04-02', technology: ['Azure'] },
    });
    const { onSave } = drawEditor();
    expect(screen.queryByText('Still needed')).toBeNull();
    await addWritten();

    await waitFor(() => expect(screen.getByLabelText('Title *')).toHaveValue('Example Talk'));
    expect(api.postJSON).toHaveBeenCalledWith('cms/doc-vault/doc-2/scan', { target: 'evidence' });
    expect(screen.getByLabelText('Date *')).toHaveValue('2026-04-02');
    expect(screen.getByLabelText('Technology')).toHaveValue('Azure');
    expect(
      screen.getByText('Filled from this document: Title, Date, Technology.')
    ).toBeInTheDocument();

    // Filled boxes are not marked; the empty ones a reading can fill are, in words too.
    expect(screen.getByLabelText('Title *')).not.toHaveAccessibleDescription();
    expect(screen.getByLabelText('URL')).toHaveAccessibleDescription('Still needed');
    expect(screen.getByLabelText('Description')).toHaveAccessibleDescription('Still needed');
    // Typing in a marked box takes its mark away.
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: 'https://example.com' } });
    expect(screen.getByLabelText('URL')).not.toHaveAccessibleDescription();

    // Nothing was saved by the reading; Add keeps the document by its id alone.
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    });
    const [[saved]] = onSave.mock.calls;
    expect(saved.title).toBe('Example Talk');
    expect(saved.files[0].vault).toEqual({ documentId: 'doc-2' });
  });

  it('does not replace what was typed before the reading came back', async () => {
    api.postJSON.mockResolvedValue({ ok: true, fields: { title: 'Example Talk' } });
    drawEditor();
    fireEvent.change(screen.getByLabelText('Title *'), { target: { value: 'My own title' } });
    await addWritten();
    await screen.findByText(/Already filled, left as it was: Title\./);
    expect(screen.getByLabelText('Title *')).toHaveValue('My own title');
  });

  it('reads the document again from its row', async () => {
    api.postJSON
      .mockResolvedValueOnce({ ok: true, fields: { title: 'First' } })
      .mockResolvedValueOnce({ ok: true, fields: { title: 'Second' } });
    drawEditor();
    await addWritten();
    await waitFor(() => expect(screen.getByLabelText('Title *')).toHaveValue('First'));
    fireEvent.click(screen.getByRole('button', { name: 'Read Example talk notes again' }));
    await waitFor(() => expect(screen.getByLabelText('Title *')).toHaveValue('Second'));
  });

  it('stays usable against a server without the scan route, and marks nothing', async () => {
    api.postJSON.mockRejectedValue(refusal(404));
    drawEditor();
    await addWritten();
    expect(await screen.findByText(SCAN_NOT_AVAILABLE_YET)).toBeInTheDocument();
    expect(screen.queryByText('Still needed')).toBeNull();
    fireEvent.change(screen.getByLabelText('Title *'), { target: { value: 'Typed by hand' } });
    expect(screen.getByLabelText('Title *')).toHaveValue('Typed by hand');
  });

  it('says why a document could not be read, and marks what is left to type', async () => {
    api.postJSON.mockRejectedValue(
      refusal(422, 'UNREADABLE', 'This document has no text that can be read.')
    );
    drawEditor();
    await addWritten();
    expect(
      await screen.findByText('This document has no text that can be read.')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Title *')).toHaveAccessibleDescription('Still needed');
  });
});

describe('the guided questions after a reading', () => {
  const QUESTIONS = [
    { id: 'why', prompt: 'Why do you want to join?', kind: 'text' },
    { id: 'work', prompt: 'Describe your work.', kind: 'text' },
    { id: 'agree', prompt: 'Do you agree?', kind: 'yesno' },
  ];
  const draw = (needed) =>
    render(
      <GuidedResponses
        questions={QUESTIONS}
        responses={[{ questionId: 'why', text: 'Because.' }]}
        onChange={() => {}}
        evidence={[]}
        needed={needed}
      />
    );

  it('marks every question still without an answer, of any kind', () => {
    draw(true);
    expect(screen.getAllByText('Still needed')).toHaveLength(2);
    expect(screen.getByLabelText('Describe your work.').className).toMatch(/bg-warn-soft/);
    // Read out with the box, not only shown beside it.
    expect(screen.getByLabelText('Describe your work.')).toHaveAccessibleDescription(
      'Still needed'
    );
    expect(screen.getByLabelText('Why do you want to join?').className).not.toMatch(/bg-warn-soft/);
  });

  it('marks nothing before a document has been read', () => {
    draw(false);
    expect(screen.queryByText('Still needed')).toBeNull();
  });
});
