/**
 * Create Content on a Plaud recording (#1951 phase 4). What must hold: it
 * stores a copy of the recording with its transcript and hands back only the
 * copy's id, so the tab can open that copy where its pieces are started. It
 * no longer routes anything itself: no AI draft is asked for and nothing is
 * PATCHed to `routed` (the routing box that did both is gone).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import { PlaudRecordingCard } from './recordingCards';

const postJSON = vi.fn();
const sendJSON = vi.fn();
const mcpTool = vi.fn();
const toast = vi.fn();
vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  sendJSON: (...args) => sendJSON(...args),
}));
vi.mock('@/lib/aiEngine', () => ({ aiEngine: { mcpTool: (...args) => mcpTool(...args) } }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }));

const recording = {
  id: 'plaud-1',
  name: 'Example recording',
  duration: 60000,
  start_at: '2026-11-01T10:00:00.000Z',
};

beforeEach(() => {
  postJSON.mockReset();
  sendJSON.mockReset();
  mcpTool.mockReset();
  toast.mockReset();
});

const draw = (props = {}) =>
  render(
    <PlaudRecordingCard
      recording={recording}
      onCreateContent={vi.fn()}
      onScriptThis={vi.fn()}
      scripting=""
      {...props}
    />
  );

describe('PlaudRecordingCard: Create Content', () => {
  it('stores a copy with the transcript and hands back its id and the Plaud id', async () => {
    mcpTool.mockResolvedValue({ ok: true, result: 'Made-up transcript words.' });
    postJSON.mockResolvedValue({ success: true, id: 'stored-7' });
    const onCreateContent = vi.fn();
    draw({ onCreateContent });

    fireEvent.click(screen.getByRole('button', { name: /Create Content/ }));

    await waitFor(() =>
      expect(onCreateContent).toHaveBeenCalledWith({ id: 'stored-7', plaudId: 'plaud-1' })
    );
    expect(postJSON).toHaveBeenCalledTimes(1);
    expect(postJSON).toHaveBeenCalledWith(
      'cms/recordings',
      expect.objectContaining({
        title: 'Example recording',
        transcript: 'Made-up transcript words.',
        source: 'plaud_mcp',
        plaudId: 'plaud-1',
      })
    );
    // No AI draft from here, and the recording is never marked routed.
    expect(postJSON).not.toHaveBeenCalledWith('createContentFromRecording', expect.anything());
    expect(sendJSON).not.toHaveBeenCalled();
  });

  it('opens the copy already stored for this recording instead of storing another', async () => {
    const onCreateContent = vi.fn();
    const findStoredCopy = vi.fn((plaudId) => (plaudId === 'plaud-1' ? { id: 'stored-3' } : null));
    draw({ onCreateContent, findStoredCopy });

    fireEvent.click(screen.getByRole('button', { name: /Create Content/ }));

    await waitFor(() => expect(onCreateContent).toHaveBeenCalledWith({ id: 'stored-3' }));
    expect(findStoredCopy).toHaveBeenCalledWith('plaud-1');
    expect(postJSON).not.toHaveBeenCalled();
    expect(mcpTool).not.toHaveBeenCalled();
    // Said on screen, since a link that already names the copy changes nothing else.
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Opened the stored copy' })
    );
  });

  it('reports a refused store and hands nothing back', async () => {
    mcpTool.mockResolvedValue({ ok: true, result: 'Made-up transcript words.' });
    postJSON.mockRejectedValue(new Error('Title is required'));
    const onCreateContent = vi.fn();
    draw({ onCreateContent });

    fireEvent.click(screen.getByRole('button', { name: /Create Content/ }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Title is required', variant: 'destructive' })
      )
    );
    expect(onCreateContent).not.toHaveBeenCalled();
  });
});
