/**
 * "Draft with AI" from a stored recording (#1951 phase 4). What must hold:
 * it is a real dialog; it asks the server for one draft by the recording's id
 * alone (no transcript, no provider); a second press while the first is out
 * makes no second draft; a refusal is shown in the dialog in the server's own
 * words; and nothing is written back to the recording.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

import { Toaster } from '@/components/ui/toaster';
import DraftFromRecordingButton, { AI_CONTENT_TYPES, editorPath } from './DraftFromRecordingButton';

const postJSON = vi.fn();
const sendJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));

beforeEach(() => {
  postJSON.mockReset();
  sendJSON.mockReset();
});

const recording = { id: 'rec-example', title: 'Example recording' };

function draw() {
  return render(
    <MemoryRouter initialEntries={['/admin/recording-hub?tab=recordings']}>
      <Routes>
        <Route
          path="/admin/recording-hub"
          element={
            <DraftFromRecordingButton recording={recording} recordLabel="Example recording" />
          }
        />
        <Route path="/admin/editor/:id" element={<p>Editor page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

const openDialog = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Draft with AI from Example recording' }));

describe('DraftFromRecordingButton', () => {
  it('opens a labelled dialog with the content types the server knows', () => {
    draw();
    openDialog();
    expect(
      screen.getByRole('dialog', { name: 'Draft with AI from Example recording' })
    ).toBeInTheDocument();
    const select = screen.getByLabelText('Content type');
    expect([...select.options].map((option) => option.value)).toEqual(
      AI_CONTENT_TYPES.map((type) => type.value)
    );
  });

  it('asks for one draft by recording id, then opens it in the Editor', async () => {
    postJSON.mockResolvedValue({ ok: true, contentId: 'content-9', linked: true });
    draw();
    openDialog();
    fireEvent.change(screen.getByLabelText('Content type'), {
      target: { value: 'meeting_summary' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));

    expect(await screen.findByText('Editor page')).toBeInTheDocument();
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(postJSON).toHaveBeenCalledWith('createContentFromRecording', {
      recordingId: 'rec-example',
      contentType: 'meeting_summary',
    });
    expect(sendJSON).not.toHaveBeenCalled();
    expect(editorPath('a b')).toBe('/admin/editor/a%20b');
  });

  it('says so when the transcript was too long to read whole', async () => {
    postJSON.mockResolvedValue({ contentId: 'draft-1', shortened: true });
    draw();
    render(<Toaster />);
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findByText(/covers the first part only/)).toBeInTheDocument();
  });

  it('makes one draft when Create draft is pressed twice while the first request is out', async () => {
    let answer;
    postJSON.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    draw();
    openDialog();
    const create = screen.getByRole('button', { name: 'Create draft' });
    fireEvent.click(create);
    fireEvent.click(create);
    fireEvent.submit(create.closest('form'));
    await waitFor(() => expect(create).toBeDisabled());
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent(/Writing the draft/);
    answer({ ok: true, contentId: 'content-9' });
    expect(await screen.findByText('Editor page')).toBeInTheDocument();
    expect(postJSON).toHaveBeenCalledTimes(1);
  });

  it('shows the server refusal in the dialog and stays on the Page', async () => {
    postJSON.mockRejectedValue(
      new Error('The transcript has 12 characters; at least 200 are needed to draft from.')
    );
    draw();
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 200 are needed');
    expect(screen.queryByText('Editor page')).toBeNull();
    expect(screen.getByRole('button', { name: 'Create draft' })).not.toBeDisabled();
  });

  it('cannot be closed while the draft is being written', async () => {
    postJSON.mockReturnValue(new Promise(() => {}));
    draw();
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(1));
    const dialog = screen.getByRole('dialog', { name: 'Draft with AI from Example recording' });
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(
      screen.getByRole('dialog', { name: 'Draft with AI from Example recording' })
    ).toBeInTheDocument();
  });
});
