/**
 * The GitHub hub's code tutorials panel: a list that could not be read must
 * not look like a list with nothing in it.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { HelmetProvider } from 'react-helmet-async';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GitHubLandingPage from './LandingPage';

const codeData = vi.hoisted(() => ({ current: { items: [], loading: false, error: null } }));
vi.mock('@/hooks/useCoderCornerData', () => ({
  useCoderCornerData: () => codeData.current,
}));

const EMPTY = 'No code tutorials published yet.';
const FAILED = 'The code tutorials could not be loaded. Please try again shortly.';

function renderHub() {
  return render(
    <HelmetProvider>
      <MemoryRouter>
        <GitHubLandingPage />
      </MemoryRouter>
    </HelmetProvider>
  );
}

beforeEach(() => {
  codeData.current = { items: [], loading: false, error: null };
});

describe('GitHub hub code tutorials panel', () => {
  it('says nothing is published once the list is read and empty', () => {
    renderHub();
    expect(screen.getByText(EMPTY)).toBeInTheDocument();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('says the list could not be loaded when the read failed', () => {
    codeData.current = { items: [], loading: false, error: new Error('offline') };
    renderHub();
    expect(screen.getByText(FAILED)).toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).toBeNull();
  });

  it('links a tutorial at its Code address', () => {
    codeData.current = {
      items: [{ id: 'c1', slug: 'a-made-up-tutorial', title: 'A made-up tutorial' }],
      loading: false,
      error: null,
    };
    renderHub();
    expect(screen.getByRole('link', { name: /A made-up tutorial/ })).toHaveAttribute(
      'href',
      '/github/code/a-made-up-tutorial'
    );
  });
});
