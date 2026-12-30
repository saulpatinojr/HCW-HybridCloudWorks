/**
 * The public framework page: its parts with their summaries, read from any
 * older shape, and its scores, shown only with a source and a date. A
 * framework with no such score shows no score at all: no chart, no "0".
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { HelmetProvider } from 'react-helmet-async';
import FrameworkDetailTemplate from './FrameworkDetailTemplate';

const mockFetchPublicContentItem = vi.fn();
vi.mock('@/lib/publicApi', () => ({
  fetchPublicContentItem: (...args) => mockFetchPublicContentItem(...args),
}));

const framework = (over = {}) => ({
  id: 'f1',
  type: 'framework',
  slug: 'example-framework',
  title: 'Example Readiness Framework',
  summary: 'A made-up framework for tests.',
  cloudProvider: 'Azure',
  frameworkConcepts: [
    { label: 'Discover', summary: 'List what the estate holds today.' },
    { label: 'Assess', summary: 'Say how ready each workload is.' },
  ],
  ...over,
});

const score = (over = {}) => ({
  pillar: 'security',
  score: 4,
  source: 'https://example.com/source',
  checkedOn: '2026-12-30',
  ...over,
});

async function renderPage(doc) {
  mockFetchPublicContentItem.mockResolvedValue(doc);
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={['/azure/frameworks/example-framework']}>
        <Routes>
          <Route
            path="/azure/frameworks/:slug"
            element={<FrameworkDetailTemplate provider="azure" />}
          />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>
  );
  await screen.findByRole('heading', { name: 'Example Readiness Framework' });
}

/** Radix tabs switch on a mouse press, which jsdom does not send for a click. */
const openTab = (name) =>
  fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0, ctrlKey: false });

beforeEach(() => mockFetchPublicContentItem.mockReset());

describe('scores on the framework page (FWK-02)', () => {
  it('shows no score, no chart and no number when the record has none', async () => {
    await renderPage(framework());
    expect(screen.queryByText('Scores')).not.toBeInTheDocument();
    expect(screen.queryByText(/of 5/)).not.toBeInTheDocument();
    expect(document.querySelector('canvas')).toBeNull();
  });

  it('shows nothing for older scores, numbers with no source', async () => {
    await renderPage(framework({ maturityScores: { Security: 3, Sustainability: 3 } }));
    expect(screen.queryByText('Scores')).not.toBeInTheDocument();
    expect(screen.queryByText(/of 5/)).not.toBeInTheDocument();
  });

  it('shows a score with its source link and the date it was checked', async () => {
    await renderPage(
      framework({ maturityScores: [score(), score({ pillar: 'reliability', source: '' })] })
    );
    expect(screen.getByText('Security: 4 of 5')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Source' })).toHaveAttribute(
      'href',
      'https://example.com/source'
    );
    expect(screen.getByText('2026-12-30')).toBeInTheDocument();
    // The row with no source is not shown.
    expect(screen.queryByText(/Reliability/)).not.toBeInTheDocument();
  });
});

describe('parts on the framework page (FWK-01)', () => {
  it('shows each part with its summary, as the admin board saves them', async () => {
    await renderPage(framework());
    openTab('Pillars');
    expect(screen.getByText('Discover')).toBeInTheDocument();
    expect(screen.getByText('List what the estate holds today.')).toBeInTheDocument();
  });

  it('still shows a record whose parts are plain lines', async () => {
    await renderPage(framework({ frameworkConcepts: undefined, keyPillars: ['One', 'Two'] }));
    openTab('Pillars');
    expect(screen.getByText('One')).toBeInTheDocument();
    expect(screen.getByText('Two')).toBeInTheDocument();
  });

  it('says so when there are none', async () => {
    await renderPage(framework({ frameworkConcepts: [] }));
    openTab('Pillars');
    expect(screen.getByText('Framework pillars are coming soon.')).toBeInTheDocument();
  });
});
