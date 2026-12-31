import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beeApi } from '@/lib/brainApi';
import BeePanel, { lastRunSentence } from './BeePanel';
import EraseBeeNote, { isBeeNote } from './EraseBeeNote';

vi.mock('@/lib/brainApi', () => ({
  brainApi: {},
  beeApi: {
    overview: vi.fn(),
    waiting: vi.fn(),
    conversation: vi.fn(),
    decideConversation: vi.fn(),
    decideVoiceNote: vi.fn(),
    saveHoldWords: vi.fn(),
    collect: vi.fn(),
    erase: vi.fn(),
  },
}));

// Everything said here is invented for the test.
const overview = {
  connected: true,
  timerOn: true,
  holdWords: ['Acme'],
  lastRunAt: '2026-12-29T12:00:00Z',
  lastCounts: { saved: 2, updated: 0, held: 1 },
  lastError: null,
  pending: 0,
};
const waiting = {
  conversations: [
    {
      id: '7',
      startedAt: '2026-12-29T10:00:00Z',
      minutes: 12,
      summary: 'A chat about lunch.',
      holdWords: [],
    },
  ],
  heldNotes: [
    { id: 'v1', recordedAt: '2026-12-29T09:00:00Z', text: 'Acme said yes.', holdWords: ['Acme'] },
  ],
  moreHeld: false,
  cursor: null,
};
const opened = {
  id: '7',
  title: 'Lunch',
  summary: 'Two people chose soup.',
  transcript: [
    { speaker: 'Speaker 1', text: 'Soup?' },
    { speaker: 'Speaker 2', text: 'Soup.' },
  ],
  holdWords: ['Acme'],
};
// The panel is drawn, asks how Bee is, is drawn again, and only then asks what
// is waiting; a press starts steps like these too. `act` runs all of them before
// the test goes on. A `findBy…` gives them one second instead, and on a busy
// machine that second can end between two of them.
const mount = async () => {
  const props = { onOpen: vi.fn(), onSaved: vi.fn() };
  await act(async () => {
    render(
      <MemoryRouter>
        <BeePanel {...props} />
      </MemoryRouter>
    );
  });
  return props;
};
const press = (name, inside = screen) =>
  act(async () => {
    fireEvent.click(inside.getByRole('button', { name }));
  });

beforeEach(() => {
  vi.resetAllMocks();
  beeApi.overview.mockResolvedValue(overview);
  beeApi.waiting.mockResolvedValue(waiting);
  beeApi.conversation.mockResolvedValue(opened);
  beeApi.decideConversation.mockResolvedValue({ item: { id: 'bee-talk-1', title: 'My lunch' } });
  beeApi.decideVoiceNote.mockResolvedValue({ ok: true });
});

describe('the Bee view', () => {
  it('says how to connect, and asks Bee nothing, until there is a token', async () => {
    beeApi.overview.mockResolvedValue({ ...overview, connected: false, holdWords: [] });
    await mount();
    expect(screen.getByText('Bee is not connected yet.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Keys' }).getAttribute('href')).toBe(
      '/admin/integrations?tab=keys'
    );
    expect(beeApi.waiting).not.toHaveBeenCalled();
  });

  it('says it waits for the server deploy when the live server is older', async () => {
    beeApi.overview.mockRejectedValue(Object.assign(new Error('failed'), { status: 404 }));
    await mount();
    expect(screen.getByText(/works after the next server deploy/)).toBeTruthy();
  });

  it('asks for the hold words first, and collects only once there is one', async () => {
    beeApi.overview.mockResolvedValue({ ...overview, holdWords: [] });
    beeApi.saveHoldWords.mockResolvedValue({ holdWords: ['Acme', 'Contoso'] });
    beeApi.collect.mockResolvedValue({ ...overview, holdWords: ['Acme', 'Contoso'] });
    const { onSaved } = await mount();
    const box = screen.getByLabelText('Hold words, one on each line');
    expect(screen.getByRole('button', { name: 'Collect now' })).toBeDisabled();
    fireEvent.change(box, { target: { value: ' Acme \n\nContoso' } });
    await press('Save hold words');
    expect(beeApi.saveHoldWords).toHaveBeenCalledWith(['Acme', 'Contoso']);
    expect(screen.getByRole('button', { name: 'Collect now' })).toBeEnabled();
    // The box stays open around its own confirmation.
    expect(screen.getByText(/^Saved\. Notes already/).closest('details').open).toBe(true);
    await press('Collect now');
    expect(onSaved).toHaveBeenCalled();
  });

  it('shows Bee’s refusal in the sentence the server wrote', async () => {
    beeApi.overview.mockResolvedValue({
      ...overview,
      timerOn: false,
      lastError: { message: 'Bee did not accept the token.' },
    });
    await mount();
    expect(screen.getByText('Bee did not accept the token.')).toBeTruthy();
    expect(screen.getByText(/timer is off/)).toBeTruthy();
  });

  it('keeps the edited summary, without the transcript unless it is ticked', async () => {
    const { onSaved, onOpen } = await mount();
    await press('Review');
    const summary = screen.getByLabelText('What to save');
    expect(screen.getByText('Speaker 2:')).toBeTruthy();
    fireEvent.change(summary, { target: { value: 'We had soup.' } });
    await press('Keep');
    expect(beeApi.decideConversation).toHaveBeenCalledWith('7', 'keep', {
      title: 'Lunch',
      summary: 'We had soup.',
      includeTranscript: false,
      mutationId: expect.any(String),
    });
    expect(screen.getByText('Saved in your Inbox: My lunch.')).toBeTruthy();
    expect(onSaved).toHaveBeenCalled();
    await press('Open the note');
    expect(onOpen).toHaveBeenCalledWith('bee-talk-1');
    expect(screen.getByText('No conversations are waiting for you.')).toBeTruthy();
  });

  it('says so when an earlier press had saved it, so the new edits are not taken for saved', async () => {
    beeApi.decideConversation.mockResolvedValue({
      item: { id: 'bee-talk-1', title: 'My lunch' },
      already: true,
    });
    await mount();
    await press('Review');
    await press('Keep');
    expect(screen.getByText(/changes you made just now are not in it/)).toBeTruthy();
  });

  it('leaves the conversation where it is, with the same save, when Keep fails', async () => {
    beeApi.decideConversation.mockRejectedValueOnce(new Error('Bee could not be reached.'));
    await mount();
    await press('Review');
    fireEvent.click(screen.getByRole('checkbox'));
    await press('Keep');
    expect(screen.getByText('Bee could not be reached.')).toBeTruthy();
    await press('Keep');
    expect(screen.getByText(/Saved in your Inbox/)).toBeTruthy();
    const [first, second] = beeApi.decideConversation.mock.calls.map(([, , fields]) => fields);
    expect(first).toEqual(second);
    expect(first.includeTranscript).toBe(true);
  });

  it('dismisses a conversation, and brings it back with Undo', async () => {
    await mount();
    const list = screen.getByRole('region', { name: 'Conversations' });
    await press('Dismiss', within(list));
    await press('Undo');
    expect(beeApi.decideConversation).toHaveBeenCalledWith('7', 'restore');
    expect(screen.getByText('A chat about lunch.')).toBeTruthy();
  });

  it('shows a held voice note with its word, and saves it only when told to', async () => {
    const { onSaved } = await mount();
    const list = screen.getByRole('region', { name: 'Held voice notes' });
    expect(within(list).getByText(/Hold word found: Acme/)).toBeTruthy();
    await press('Save it anyway', within(list));
    expect(beeApi.decideVoiceNote).toHaveBeenCalledWith('v1', 'keep');
    expect(screen.getByText('Saved in your Inbox.')).toBeTruthy();
    expect(onSaved).toHaveBeenCalled();
  });

  it('loads older conversations under the ones already there', async () => {
    beeApi.waiting.mockResolvedValueOnce({ ...waiting, cursor: 'next' }).mockResolvedValueOnce({
      conversations: [{ ...waiting.conversations[0], id: '8', summary: 'An older chat.' }],
      cursor: null,
    });
    await mount();
    await press('Load older conversations');
    expect(screen.getByText('An older chat.')).toBeTruthy();
    expect(screen.getByText('A chat about lunch.')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Held voice notes' })).toBeTruthy();
    expect(beeApi.waiting).toHaveBeenLastCalledWith('next');
  });

  it('says how the last run went', () => {
    expect(lastRunSentence({})).toBe('No voice notes have been collected yet.');
    expect(lastRunSentence(overview)).toMatch(/: 2 new, 1 held back\.$/);
    expect(lastRunSentence({ ...overview, lastCounts: null, pending: 3 })).toMatch(
      /nothing new\. 3 more to look at next time\.$/
    );
  });
});

describe('Delete for good', () => {
  const id = `bee-voice-${'a'.repeat(40)}`;

  it('is only for a note that came from Bee', () => {
    expect(isBeeNote(id)).toBe(true);
    for (const other of ['note-1', 'bee-voice-1', undefined, `x${id}`])
      expect(isBeeNote(other)).toBe(false);
  });

  it('asks first, deletes on yes, and says what to do when it fails halfway', async () => {
    const onErased = vi.fn();
    beeApi.erase.mockRejectedValueOnce(new Error('Could not complete the action.'));
    beeApi.erase.mockResolvedValueOnce({ ok: true });
    render(<EraseBeeNote id={id} onErased={onErased} />);
    const press = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent(/You can’t undo this/);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete for good' }));
    };
    await press();
    expect(await screen.findByText(/again to finish/)).toBeTruthy();
    expect(onErased).not.toHaveBeenCalled();
    await press();
    await waitFor(() => expect(onErased).toHaveBeenCalled());
    expect(beeApi.erase).toHaveBeenCalledWith(id);
  });
});
