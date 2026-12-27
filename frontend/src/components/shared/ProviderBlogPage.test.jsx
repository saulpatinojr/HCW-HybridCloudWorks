/**
 * A provider's blog page when it has no articles: what it says, when it says
 * it, and when it asks search engines to leave the page out ("do not index").
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { HelmetProvider } from 'react-helmet-async';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProviderBlogPage from './ProviderBlogPage';

const blogData = vi.hoisted(() => ({ current: { posts: [], loading: false, error: null } }));
vi.mock('@/hooks/useBlogData', () => ({
  useBlogData: () => blogData.current,
}));

const POST = {
  id: 'p1',
  slug: 'a-made-up-article',
  title: 'A made-up article',
  description: 'Only here for the test.',
  date: '2026-01-02',
  tags: [],
};

function renderBlog(provider = 'docker') {
  return render(
    <HelmetProvider>
      <MemoryRouter>
        <ProviderBlogPage
          provider={provider}
          title="Example Blog"
          subtitle="An example."
          metaTitle="Example Blog | HCW"
          metaDesc="An example blog page."
        />
      </MemoryRouter>
    </HelmetProvider>
  );
}

/** The "do not index" tag in the page's head, or null when it has none. */
const noIndexTag = () => document.head.querySelector('meta[name="robots"][content="noindex"]');
const emptyState = () => screen.queryByTestId('no-articles-yet');

beforeEach(() => {
  blogData.current = { posts: [], loading: false, error: null };
});

describe('ProviderBlogPage with no articles', () => {
  it('does not say so while the list is still loading, and stays open to search engines', async () => {
    // The page as built ahead of time is this loading state, and it is what a
    // search engine reads first.
    blogData.current = { posts: [], loading: true, error: null };
    renderBlog();

    await waitFor(() => expect(document.title).toBe('Example Blog | HCW'));
    expect(emptyState()).toBeNull();
    expect(screen.queryByText(/I have not published/)).toBeNull();
    expect(noIndexTag()).toBeNull();
  });

  it('says so in plain words once the list is read and empty, and asks not to be indexed', async () => {
    renderBlog('docker');

    expect(emptyState()).toHaveTextContent(
      'I have not published Docker articles here yet. They are coming, and each one will be specific to Docker.'
    );
    expect(screen.getByRole('link', { name: /Read the Azure articles/ })).toHaveAttribute(
      'href',
      '/azure/blog'
    );
    // No heading over an empty grid, and no filter buttons with nothing to filter.
    expect(screen.queryByText('Latest articles')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Filter by category' })).toBeNull();
    await waitFor(() => expect(noIndexTag()).not.toBeNull());
  });

  it('uses the provider’s full name', () => {
    renderBlog('gcp');
    expect(emptyState()).toHaveTextContent('I have not published Google Cloud articles here yet.');
  });

  it('does not link Azure’s own page to itself', () => {
    renderBlog('azure');
    expect(emptyState()).toHaveTextContent('I have not published Azure articles here yet.');
    expect(screen.queryByRole('link', { name: /Read the Azure articles/ })).toBeNull();
  });

  it('does not claim there are none when the list could not be read', async () => {
    blogData.current = { posts: [], loading: false, error: new Error('offline') };
    renderBlog();

    await waitFor(() => expect(document.title).toBe('Example Blog | HCW'));
    expect(emptyState()).toBeNull();
    expect(noIndexTag()).toBeNull();
  });

  it('says the list could not be loaded, not that a category is empty', () => {
    blogData.current = { posts: [], loading: false, error: new Error('offline') };
    renderBlog();

    expect(screen.getByTestId('articles-not-read')).toHaveTextContent(
      'The articles could not be loaded.'
    );
    expect(screen.queryByText('No articles in this category yet.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'View all articles' })).toBeNull();
  });

  it('still shows the articles it has when a later read fails', () => {
    blogData.current = { posts: [POST], loading: false, error: new Error('offline') };
    renderBlog();

    expect(screen.queryByTestId('articles-not-read')).toBeNull();
    expect(screen.getAllByText('A made-up article').length).toBeGreaterThan(0);
  });
});

describe('ProviderBlogPage with articles', () => {
  it('shows the list, not the empty state, and can be indexed', async () => {
    blogData.current = { posts: [POST], loading: false, error: null };
    renderBlog();

    expect(screen.getByRole('heading', { name: /^Latest articles/ })).toBeInTheDocument();
    expect(screen.getAllByText('A made-up article').length).toBeGreaterThan(0);
    expect(emptyState()).toBeNull();
    await waitFor(() => expect(document.title).toBe('Example Blog | HCW'));
    expect(noIndexTag()).toBeNull();
  });

  it('keeps the category message, not the empty state, when only the filter is empty', () => {
    blogData.current = { posts: [{ ...POST, category: 'Security' }], loading: false, error: null };
    renderBlog();

    fireEvent.click(screen.getByRole('button', { name: 'AI' }));
    expect(screen.getByText('No articles in this category yet.')).toBeInTheDocument();
    expect(emptyState()).toBeNull();
  });
});

it('shows the article icon in place of a cover that fails to load', () => {
  blogData.current = {
    posts: [{ ...POST, imageUrl: '/m/gone.png' }],
    loading: false,
    error: null,
  };
  const { container } = renderBlog();
  const covers = [...container.querySelectorAll('img[src="/m/gone.png"]')];
  expect(covers.length).toBeGreaterThan(0);
  covers.forEach((cover) => fireEvent.error(cover));
  expect(container.querySelector('img[src="/m/gone.png"]')).toBeNull();
  expect(screen.getAllByText('article').length).toBeGreaterThanOrEqual(covers.length);
});
