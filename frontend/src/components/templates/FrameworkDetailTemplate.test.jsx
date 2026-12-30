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

  it('has no parts tab, and no sentence in its place, when there are none', async () => {
    await renderPage(framework({ frameworkConcepts: [] }));
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Overview',
      'Resources',
    ]);
    expect(document.body.textContent).not.toMatch(/coming soon/i);
  });
});

describe('only what the record holds is shown (FWK-04, FWK-06)', () => {
  const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

  it('has no Implementation tab and no code button when the record has no command and no code', async () => {
    await renderPage(framework());
    expect(tabNames()).toEqual(['Overview', 'Pillars', 'Resources']);
    expect(screen.queryByRole('button', { name: /IaC/ })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/coming soon/i);
  });

  it('shows the summary and nothing made up when the record has no overview', async () => {
    await renderPage(framework());
    for (const invented of ['Framework Overview', 'What It Covers', 'Target Audience']) {
      expect(screen.queryByText(invented)).not.toBeInTheDocument();
    }
    expect(document.body.textContent).not.toMatch(/Cloud architects|Operational best practices/);
    // The summary: once under the title and once on the Overview tab.
    expect(screen.getAllByText('A made-up framework for tests.')).toHaveLength(2);
  });

  it('has no button that does nothing: no "View IaC Example", no "Assessment Checklist"', async () => {
    await renderPage(framework({ terraformCode: 'resource "example" "mine" {}' }));
    expect(screen.queryByRole('button', { name: /IaC|Checklist/ })).not.toBeInTheDocument();
  });

  it('reads the filler text the admin board used to save as no code', async () => {
    await renderPage(framework({ terraformCode: '# IaC example' }));
    expect(tabNames()).toEqual(['Overview', 'Pillars', 'Resources']);
    expect(document.body.textContent).not.toContain('# IaC example');
  });

  it('shows the code the owner typed, and only that', async () => {
    await renderPage(framework({ terraformCode: 'resource "example" "mine" {}' }));
    expect(tabNames()).toEqual(['Overview', 'Pillars', 'Implementation', 'Resources']);
    openTab('Implementation');
    expect(screen.getByText('resource "example" "mine" {}')).toBeInTheDocument();
    expect(screen.queryByText('CLI Command Reference')).not.toBeInTheDocument();
  });

  it('shows a command without making up code to go with it', async () => {
    await renderPage(framework({ commandExample: 'example list --all' }));
    openTab('Implementation');
    expect(screen.getByText('CLI Command Reference')).toBeInTheDocument();
    expect(screen.queryByText('IaC Example')).not.toBeInTheDocument();
  });

  it.each([
    ['pillars', 'Pillars'],
    ['lifecycle', 'Stages'],
    ['domains', 'Domains'],
    ['layers', 'Layers'],
    ['perspectives', 'Perspectives'],
    ['maturity', 'Levels'],
  ])('names the parts tab for a %s framework', async (structure, name) => {
    await renderPage(framework({ structure }));
    expect(tabNames()[1]).toBe(name);
    openTab(name);
    expect(screen.getByText('Discover')).toBeInTheDocument();
  });

  it('keeps "Pillars" for a record that does not say, or says something unknown', async () => {
    await renderPage(framework({ structure: 'matrix' }));
    expect(tabNames()[1]).toBe('Pillars');
  });
});
