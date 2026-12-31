import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beeApi } from '@/lib/brainApi';
import { useBrainAccess } from '@/hooks/useBrainAccess';
import BeePage from './BeePage';

vi.mock('@/hooks/useBrainAccess', () => ({ useBrainAccess: vi.fn() }));
vi.mock('@/lib/brainApi', () => ({
  brainApi: {},
  beeApi: {
    overview: vi.fn(),
    waiting: vi.fn(),
    conversation: vi.fn(),
    decideConversation: vi.fn(),
  },
}));

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
}
// The page is drawn, asks how Bee is, is drawn again, and only then asks what
// is waiting. `act` runs all of those steps before the test goes on. A
// `findBy…` gives them one second instead, and on a busy machine that second
// can end between two of them.
const mount = () =>
  act(async () => {
    render(
      <MemoryRouter initialEntries={['/admin/bee']}>
        <Routes>
          <Route path="/admin/bee" element={<BeePage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    );
  });
const press = (name) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

// Everything said here is invented for the test.
beforeEach(() => {
  vi.resetAllMocks();
  useBrainAccess.mockReturnValue({ enabled: true, loading: false });
  beeApi.overview.mockResolvedValue({
    connected: true,
    timerOn: false,
    holdWords: ['Contoso'],
    lastRunAt: null,
    lastCounts: null,
    lastError: null,
    pending: 0,
  });
  beeApi.waiting.mockResolvedValue({
    conversations: [
      { id: '7', startedAt: '2026-12-29T10:00:00Z', minutes: 5, summary: 'Soup.', holdWords: [] },
    ],
    heldNotes: [],
    moreHeld: false,
    cursor: null,
  });
  beeApi.conversation.mockResolvedValue({
    id: '7',
    title: 'Lunch',
    summary: 'Two people chose soup.',
    transcript: [],
    holdWords: [],
  });
  beeApi.decideConversation.mockResolvedValue({ item: { id: 'bee-talk-7', title: 'Lunch' } });
});

describe('the Bee page', () => {
  it('has one page title, Bee, and names what is under it', async () => {
    await mount();
    expect(screen.getByRole('heading', { level: 1, name: 'Bee' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Voice notes and conversations' })
    ).toBeInTheDocument();
    expect(screen.getByText('Soup.')).toBeInTheDocument();
  });

  it('opens a conversation just kept in Second Brain', async () => {
    await mount();
    await press('Review');
    await press('Keep');
    await press('Open the note');
    expect(screen.getByTestId('where')).toHaveTextContent('/admin/second-brain?item=bee-talk-7');
  });

  it('asks Bee nothing for an account without Second Brain', async () => {
    useBrainAccess.mockReturnValue({ enabled: false, loading: false });
    await mount();
    expect(screen.getByRole('heading', { level: 1, name: 'Bee' })).toBeInTheDocument();
    expect(screen.getByText(/unavailable for this account/)).toBeInTheDocument();
    expect(beeApi.overview).not.toHaveBeenCalled();
  });

  it('asks Bee nothing while access is still being checked', async () => {
    useBrainAccess.mockReturnValue({ enabled: false, loading: true });
    await mount();
    expect(screen.getByRole('status')).toHaveTextContent('Checking workspace access');
    expect(beeApi.overview).not.toHaveBeenCalled();
  });
});
