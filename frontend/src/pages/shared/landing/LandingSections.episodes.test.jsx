/**
 * The provider hub's episode card says "No episodes available yet." only when
 * the list has been read and is empty. While it loads, which is also what the
 * page built ahead of time holds, it must not claim there are none.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { EpisodeList } from './LandingSections';

const audio = vi.hoisted(() => ({ value: { episodes: [], loading: false, error: null } }));
vi.mock('@/hooks/useAudioEpisodes', () => ({
  default: () => audio.value,
  useAudioEpisodes: () => audio.value,
}));

function renderList() {
  return render(
    <MemoryRouter>
      <EpisodeList provider="azure" />
    </MemoryRouter>
  );
}

describe('EpisodeList', () => {
  it('says the list is loading, not that there are no episodes, while it loads', () => {
    audio.value = { episodes: [], loading: true, error: null };
    renderList();
    expect(screen.getByText(/Loading the latest episodes/)).toBeInTheDocument();
    expect(screen.queryByText('No episodes available yet.')).not.toBeInTheDocument();
  });

  it('says the list could not be loaded when the read failed', () => {
    audio.value = { episodes: [], loading: false, error: new Error('HTTP 500') };
    renderList();
    expect(screen.getByText(/could not be loaded just now/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('HTTP 500');
    expect(screen.queryByText('No episodes available yet.')).not.toBeInTheDocument();
  });

  it('says there are no episodes once the list was read and is empty', () => {
    audio.value = { episodes: [], loading: false, error: null };
    renderList();
    expect(screen.getByText('No episodes available yet.')).toBeInTheDocument();
  });
});
