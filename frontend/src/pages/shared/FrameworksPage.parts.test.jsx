/**
 * The framework explorer shows what a framework's record holds and nothing
 * else (FWK-06). It used to make up a "Problem Statement" part for a
 * framework with none, and to fill an empty summary, detail or
 * recommendation with a sentence of its own.
 */
import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { HelmetProvider } from 'react-helmet-async';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FrameworksPage from './FrameworksPage';

const mockList = vi.fn();
vi.mock('@/lib/publicApi', () => ({
  fetchPublicContentList: (...args) => mockList(...args),
  PUBLIC_CORPUS_LIMIT: 500,
}));

// A made-up framework, as the public list returns one.
const framework = (over = {}) => ({
  id: 'f1',
  type: 'framework',
  slug: 'example-framework',
  title: 'Example Readiness Framework',
  summary: 'A made-up framework for tests.',
  cloudProvider: 'Azure',
  ...over,
});

const renderPage = async (docs) => {
  mockList.mockResolvedValue(docs);
  render(
    <HelmetProvider>
      <MemoryRouter>
        <FrameworksPage provider="azure" />
      </MemoryRouter>
    </HelmetProvider>
  );
  await screen.findByRole('heading', { name: 'Framework Map' });
};

/** The map of the framework's parts; the page's own filter buttons are outside it. */
const map = () => within(screen.getByRole('heading', { name: 'Framework Map' }).closest('section'));

const INVENTED =
  /Problem Statement|coming soon|No summary yet|Click to inspect|Define the challenge/i;

beforeEach(() => mockList.mockReset());

describe('the framework explorer', () => {
  it('makes up no part for a framework that has none', async () => {
    await renderPage([framework()]);
    expect(screen.getByText('A made-up framework for tests.')).toBeInTheDocument();
    expect(map().queryAllByRole('button')).toEqual([]);
    expect(document.body.textContent).not.toMatch(INVENTED);
    expect(screen.queryByRole('heading', { name: 'Architecture Recommendation' })).toBeNull();
  });

  it('shows a part that is a name alone as its name alone', async () => {
    await renderPage([framework({ keyPillars: ['Discover', 'Assess'] })]);
    await waitFor(() => expect(map().getAllByRole('button')).toHaveLength(2));
    expect(
      map()
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Discover', 'Assess']);
    expect(document.body.textContent).not.toMatch(INVENTED);
  });

  it('shows the summary, detail, recommendation and sources the record gives', async () => {
    await renderPage([
      framework({
        frameworkConcepts: [
          {
            label: 'Discover',
            summary: 'List what the estate holds today.',
            details: 'Start from the inventory.',
          },
        ],
        architectureRecommendation: 'Begin with one workload.',
        officialSources: ['https://example.com/framework'],
      }),
    ]);
    await waitFor(() =>
      expect(screen.getAllByText('Start from the inventory.').length).toBeGreaterThan(0)
    );
    expect(screen.getAllByText('List what the estate holds today.').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('heading', { name: 'Architecture Recommendation' })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'https://example.com/framework' })).toBeInTheDocument();
  });
});
