/**
 * ResourceLinks draws a list of `{ label, url }` links: a page on this site
 * in the same tab, anything else in a new tab that says so, an unsafe
 * address left out, and nothing at all for an empty list.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import ResourceLinks from './ResourceLinks';

/** Render the list inside a router, as a page would. */
function renderLinks(items) {
  return render(
    <MemoryRouter>
      <ResourceLinks items={items} testId="links" />
    </MemoryRouter>
  );
}

describe('ResourceLinks', () => {
  it('opens a page on this site in the same tab', () => {
    renderLinks([{ label: 'Example hub', url: '/example' }]);
    const link = screen.getByRole('link', { name: 'Example hub' });
    expect(link).toHaveAttribute('href', '/example');
    expect(link).not.toHaveAttribute('target');
  });

  it('opens any other address in a new tab, says so, and cuts the way back', () => {
    renderLinks([{ label: 'Example guide', url: 'https://docs.example.com/guide/' }]);
    const link = screen.getByRole('link', { name: /^Example guide ?\(opens in a new tab\)$/ });
    expect(link).toHaveTextContent('Example guide (opens in a new tab)');
    expect(link).toHaveAttribute('href', 'https://docs.example.com/guide/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('treats an address that starts with two slashes as another site', () => {
    renderLinks([{ label: 'Elsewhere', url: '//elsewhere.example/page' }]);
    expect(screen.getByRole('link', { name: /Elsewhere/ })).toHaveAttribute('target', '_blank');
  });

  it('leaves out an address that is not safe to follow', () => {
    renderLinks([
      { label: 'Unsafe', url: 'javascript:alert(1)' },
      { label: 'Example hub', url: '/example' },
    ]);
    expect(screen.queryByText('Unsafe')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('draws nothing for an empty list, a missing one, or one with no safe address', () => {
    for (const items of [[], undefined, [{ label: 'Unsafe', url: 'javascript:alert(1)' }]]) {
      const { container, unmount } = renderLinks(items);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
});
