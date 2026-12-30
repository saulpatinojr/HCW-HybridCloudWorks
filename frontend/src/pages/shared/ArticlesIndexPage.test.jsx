/**
 * The Articles page: the published articles as rows, newest first; the
 * provider filter; and its three other states (still reading, nothing
 * published, could not be read). Every article here is made up.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('react-helmet-async', () => ({
  Helmet: ({ children }) => <>{children}</>,
}));

const live = vi.hoisted(() => ({ read: null }));
vi.mock('@/lib/publicApi', () => ({
  PUBLIC_CORPUS_LIMIT: 1000,
  fetchPublicContentList: vi.fn((options) => live.read(options)),
}));

const { default: ArticlesIndexPage, ARTICLES_WORDS } = await import('./ArticlesIndexPage');

const DOCS = [
  {
    id: 'older',
    slug: 'example-older-article',
    title: 'Example older article',
    summary: 'A made-up summary of the older one.',
    cloudProvider: 'AWS',
    publishedAt: '2026-01-05T00:00:00.000Z',
  },
  {
    id: 'newer',
    slug: 'example-newer-article',
    title: 'Example newer article',
    summary: 'A made-up summary of the newer one.',
    cloudProvider: 'Azure',
    publishedAt: '2026-02-05T00:00:00.000Z',
  },
  {
    id: 'a-design',
    slug: 'example-design',
    title: 'Example design, not an article',
    type: 'architecture',
    cloudProvider: 'Azure',
    publishedAt: '2026-03-05T00:00:00.000Z',
  },
];

function open(read) {
  live.read = vi.fn(read);
  return render(
    <MemoryRouter initialEntries={['/articles']}>
      <ArticlesIndexPage />
    </MemoryRouter>
  );
}

const rows = () =>
  within(screen.getByRole('list'))
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the Articles page', () => {
  it('says it is reading the list until it has been read', async () => {
    open(() => new Promise(() => {}));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(ARTICLES_WORDS.title);
    expect(screen.getByTestId('articles-loading')).toHaveTextContent(ARTICLES_WORDS.loading);
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows the articles newest first, each opening its own page, with its own summary', async () => {
    open(async () => DOCS);
    expect(await screen.findByText('Example newer article')).toBeInTheDocument();
    expect(rows()).toEqual([
      '/azure/blog/example-newer-article',
      '/aws/blog/example-older-article',
    ]);
    expect(screen.getByText('A made-up summary of the newer one.')).toBeInTheDocument();
    expect(screen.getByText(ARTICLES_WORDS.order)).toBeInTheDocument();
    // A design is not an article: the blog pages leave it out, and so does this.
    expect(screen.queryByText('Example design, not an article')).toBeNull();
  });

  it('narrows to one provider and back', async () => {
    open(async () => DOCS);
    await screen.findByText('Example newer article');
    const filter = screen.getByRole('group', { name: ARTICLES_WORDS.providerFilter });
    expect(
      within(filter)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual([ARTICLES_WORDS.allProviders, 'Azure', 'AWS']);
    fireEvent.click(within(filter).getByRole('button', { name: 'AWS' }));
    expect(rows()).toEqual(['/aws/blog/example-older-article']);
    fireEvent.click(within(filter).getByRole('button', { name: ARTICLES_WORDS.allProviders }));
    expect(rows()).toHaveLength(2);
  });

  it('reads the older collection when the current one holds no article', async () => {
    open(async ({ source }) => (source === 'blogs' ? DOCS : []));
    expect(await screen.findByText('Example newer article')).toBeInTheDocument();
    expect(live.read.mock.calls.map(([options]) => options.source)).toEqual([undefined, 'blogs']);
  });

  it('says plainly that nothing is published when both lists are empty', async () => {
    open(async () => []);
    expect(await screen.findByTestId('articles-empty')).toHaveTextContent(ARTICLES_WORDS.none);
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByTestId('articles-failed')).toBeNull();
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  });

  it('says the list could not be read, and does not call that empty', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    open(async () => {
      throw new Error('unreachable');
    });
    const state = await screen.findByTestId('articles-failed');
    expect(state).toHaveTextContent(ARTICLES_WORDS.notRead);
    expect(state).toHaveAttribute('role', 'alert');
    expect(screen.queryByTestId('articles-empty')).toBeNull();
    expect(document.querySelector('meta[name="robots"]')).toBeNull();
    // The page is still usable: its heading is there and nothing threw.
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });
});
