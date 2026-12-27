/** The share links carry the page's own public address, also in a page built ahead of time. */
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ShareVia from './ShareVia';

const PAGE = '/azure/blog/hybrid-example';
const ADDRESS = `https://hybridcloudworks.com${PAGE}`;

const page = (
  <MemoryRouter initialEntries={[PAGE]}>
    <ShareVia title="Hybrid example" summary="One line." />
  </MemoryRouter>
);

const shared = (name) =>
  new URL(screen.getByRole('link', { name }).getAttribute('href')).searchParams;

describe('the share links', () => {
  it('share the page they are on', () => {
    render(page);
    expect(shared('Share on LinkedIn').get('url')).toBe(ADDRESS);
    expect(shared('Share on X').get('url')).toBe(ADDRESS);
    expect(shared('Share on X').get('text')).toBe('Hybrid example - One line.');
  });

  it('hold the same address in the page as built, which a reader keeps', () => {
    const built = renderToString(page);
    expect(built.split(encodeURIComponent(ADDRESS))).toHaveLength(3);
    expect(built).not.toContain('about%3Ablank');
  });
});
