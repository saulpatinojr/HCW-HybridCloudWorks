import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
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
const mount = () =>
  render(
    <MemoryRouter initialEntries={['/admin/bee']}>
      <Routes>
        <Route path="/admin/bee" element={<BeePage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );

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
    mount();
    expect(screen.getByRole('heading', { level: 1, name: 'Bee' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Voice notes and conversations' })
    ).toBeInTheDocument();
    expect(await screen.findByText('Soup.')).toBeInTheDocument();
  });

  it('opens a conversation just kept in Second Brain', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open the note' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/admin/second-brain?item=bee-talk-7');
  });

  it('asks Bee nothing for an account without Second Brain', () => {
    useBrainAccess.mockReturnValue({ enabled: false, loading: false });
    mount();
    expect(screen.getByRole('heading', { level: 1, name: 'Bee' })).toBeInTheDocument();
    expect(screen.getByText(/unavailable for this account/)).toBeInTheDocument();
    expect(beeApi.overview).not.toHaveBeenCalled();
  });

  it('asks Bee nothing while access is still being checked', () => {
    useBrainAccess.mockReturnValue({ enabled: false, loading: true });
    mount();
    expect(screen.getByRole('status')).toHaveTextContent('Checking workspace access');
    expect(beeApi.overview).not.toHaveBeenCalled();
  });
});
