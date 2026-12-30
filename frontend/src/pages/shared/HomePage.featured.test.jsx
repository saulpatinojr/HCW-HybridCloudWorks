/**
 * The home page's featured items come from the owner's choice, read from
 * GET public/home/featured, and from the default list when there is no
 * choice to read: nothing saved, a server from before the route existed, or
 * a read that failed. In each of those three the page is the same as with
 * no server at all.
 */
import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-helmet-async', () => ({ Helmet: ({ children }) => <>{children}</> }));
vi.mock('@/lib/publicApi', () => ({
  fetchPublicContentPage: vi.fn(() => Promise.resolve({ items: [], total: 0 })),
}));
vi.mock('@/lib/functionsBase', () => ({ getFunctionsBase: () => '' }));

const answer = vi.hoisted(() => ({ current: null }));
vi.mock('@/lib/publicApiHome', () => ({ fetchHomeFeatured: vi.fn(() => answer.current()) }));

import { fetchHomeFeatured } from '@/lib/publicApiHome';
import { assessmentTools } from '@/data/tools/toolsIndex';
import { DEFAULT_HOME_ITEMS } from '@/components/home/homeFeatured';
import { resetHomeFeatured } from '@/hooks/useHomeFeatured';
import HomePage from './HomePage';

let warn;
beforeEach(() => {
  resetHomeFeatured();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
  vi.clearAllMocks();
});

function renderHome() {
  return render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>
  );
}

/** The addresses of the design cards and the tools, in the order shown. */
function shown(container) {
  const designs = within(container.querySelector('#designs'))
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'))
    .filter((href) => href.split('/').length === 4);
  const tools = [...screen.getByTestId('tools-strip').querySelectorAll('li a')].map((link) =>
    link.getAttribute('href')
  );
  return { designs, tools };
}

const DEFAULT_SHOWN = {
  designs: DEFAULT_HOME_ITEMS.designs.map((design) => design.to),
  tools: DEFAULT_HOME_ITEMS.tools.map((tool) => tool.path),
};

/** The page once the read has settled, as HTML, for comparing two cases. */
async function settledHtml() {
  const { container } = renderHome();
  await waitFor(() => expect(fetchHomeFeatured).toHaveBeenCalledTimes(1));
  await screen.findByText(/Nothing has been published yet/);
  return container.innerHTML;
}

describe('the home page with a choice saved', () => {
  it('shows the chosen designs and tools, in the chosen order', async () => {
    const [first, second] = assessmentTools;
    answer.current = () =>
      Promise.resolve({
        designs: [
          { provider: 'finops', slug: 'chargeback-allocation' },
          { provider: 'aws', slug: 'serverless-api' },
          { provider: 'azure', slug: 'secure-2-tier-azure' },
        ],
        tools: [{ id: second.id }, { id: first.id }],
      });
    const { container } = renderHome();
    // The first drawing is the default, as the built page has it.
    expect(shown(container)).toEqual(DEFAULT_SHOWN);
    await waitFor(() =>
      expect(shown(container)).toEqual({
        designs: [
          '/finops/architecture-designs/chargeback-allocation',
          '/aws/architecture-designs/serverless-api',
          '/azure/architecture-designs/secure-2-tier-azure',
        ],
        tools: [second.path, first.path],
      })
    );
    // The link beside the heading is the same whatever is chosen.
    expect(screen.getByRole('link', { name: 'All designs' })).toHaveAttribute('href', '/designs');
    expect(screen.getAllByRole('img', { name: /^Plan of Secure 2-Tier/ }).length).toBeGreaterThan(
      0
    );
  });

  it('leaves out what a reference cannot find, and never draws an empty card', async () => {
    answer.current = () =>
      Promise.resolve({
        designs: [
          { provider: 'azure', slug: 'no-such-design' },
          { provider: 'gcp', slug: 'vertex-ai-pipeline' },
        ],
        tools: [{ id: 'no-such-tool' }],
      });
    const { container } = renderHome();
    await waitFor(() =>
      expect(shown(container).designs[0]).toBe('/gcp/architecture-designs/vertex-ai-pipeline')
    );
    const after = shown(container);
    expect(after.designs).toHaveLength(3);
    expect(after.tools).toEqual(DEFAULT_SHOWN.tools);
    for (const card of container.querySelectorAll('#designs a[href*="/architecture-designs/"]')) {
      expect(card.querySelector('svg, img')).not.toBeNull();
      expect(card.textContent.trim()).not.toBe('');
    }
  });
});

describe('the home page with no choice to read', () => {
  it('is the same page for nothing saved, a server without the route and a failed read', async () => {
    const cases = {
      'nothing saved': () => Promise.resolve({ designs: [], tools: [] }),
      'a server from before the route existed': () => Promise.resolve(null),
      'a failed read': () => Promise.reject(new Error('HTTP 503')),
      'an answer that is not the lists': () => Promise.resolve('<!doctype html>'),
    };
    const pages = {};
    for (const [name, respond] of Object.entries(cases)) {
      resetHomeFeatured();
      vi.clearAllMocks();
      answer.current = respond;
      pages[name] = await settledHtml();
      expect(shown(document.body), name).toEqual(DEFAULT_SHOWN);
      document.body.innerHTML = '';
    }
    const [first, ...others] = Object.values(pages);
    for (const page of others) expect(page).toBe(first);
  });

  it('says why in the console only when the read failed, and never as an error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    answer.current = () => Promise.reject(new Error('HTTP 503'));
    renderHome();
    await waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('asks once for a page load, however many times the page is drawn', async () => {
    answer.current = () => Promise.resolve({ designs: [], tools: [] });
    const first = renderHome();
    await waitFor(() => expect(fetchHomeFeatured).toHaveBeenCalledTimes(1));
    first.unmount();
    renderHome();
    await screen.findByText(/Nothing has been published yet/);
    expect(fetchHomeFeatured).toHaveBeenCalledTimes(1);
  });
});
