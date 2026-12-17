/**
 * A provider's Frameworks page when it has no frameworks: it says so in plain
 * words and asks search engines to leave the page out ("do not index"), but
 * only once the list has been read.
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { HelmetProvider } from 'react-helmet-async';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FrameworksPage from './FrameworksPage';

const frameworkData = vi.hoisted(() => ({
  current: { frameworks: [], loading: false, error: null },
}));
vi.mock('@/hooks/useFrameworkData', () => ({
  useFrameworkData: () => frameworkData.current,
}));

const renderPage = () =>
  render(
    <HelmetProvider>
      <MemoryRouter>
        <FrameworksPage provider="azure" />
      </MemoryRouter>
    </HelmetProvider>
  );

const noIndexTag = () => document.head.querySelector('meta[name="robots"][content="noindex"]');
const titleIsSet = () =>
  waitFor(() => expect(document.title).toBe('Azure Frameworks | Hybrid Cloud Works'));
const SENTENCE = 'I have not published Azure frameworks here yet.';

beforeEach(() => {
  frameworkData.current = { frameworks: [], loading: false, error: null };
});

describe('FrameworksPage with no frameworks', () => {
  it('says so once the list is read and empty, and asks not to be indexed', async () => {
    renderPage();

    expect(screen.getByText(SENTENCE)).toBeInTheDocument();
    await waitFor(() => expect(noIndexTag()).not.toBeNull());
  });

  it('does not say so while loading, and stays open to search engines', async () => {
    frameworkData.current = { frameworks: [], loading: true, error: null };
    renderPage();

    await titleIsSet();
    expect(screen.getByText('Loading frameworks...')).toBeInTheDocument();
    expect(screen.queryByText(SENTENCE)).toBeNull();
    expect(noIndexTag()).toBeNull();
  });

  it('does not claim there are none when the list could not be read', async () => {
    frameworkData.current = { frameworks: [], loading: false, error: new Error('offline') };
    renderPage();

    await titleIsSet();
    expect(screen.queryByText(SENTENCE)).toBeNull();
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
    expect(noIndexTag()).toBeNull();
  });
});
