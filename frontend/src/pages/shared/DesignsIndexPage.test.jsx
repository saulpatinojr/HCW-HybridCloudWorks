/**
 * The Designs page: every built-in design as a card under its provider, the
 * published ones added when they are read, the two filters, and what the
 * page says when the published designs cannot be read. Published designs
 * here are made up.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import { linkHasContent } from '@/data/sectionContent';
import { providerLabel } from '@/lib/providerRegistry';

vi.mock('react-helmet-async', () => ({
  Helmet: ({ children }) => <>{children}</>,
}));

const live = vi.hoisted(() => ({ read: null }));
vi.mock('@/lib/publicApi', () => ({
  fetchPublicContentList: vi.fn((options) => live.read(options)),
}));

const { default: DesignsIndexPage, DESIGNS_WORDS } = await import('./DesignsIndexPage');

const PUBLISHED = {
  cloudProvider: 'aws',
  slug: 'example-published-design',
  title: 'Example published design',
  summary: 'A made-up design.',
  category: 'Example kind',
};

function open(read = async () => []) {
  live.read = vi.fn(read);
  return render(
    <MemoryRouter initialEntries={['/designs']}>
      <DesignsIndexPage />
    </MemoryRouter>
  );
}

const builtIn = Object.entries(BLUEPRINTS_BY_PROVIDER).flatMap(([provider, designs]) =>
  designs.map((design) => ({ ...design, provider }))
);
const providersWithDesigns = Object.keys(BLUEPRINTS_BY_PROVIDER).filter(
  (provider) => BLUEPRINTS_BY_PROVIDER[provider].length > 0
);

afterEach(cleanup);

describe('the Designs page', () => {
  it('has one heading for the page and one for each provider that has a design', () => {
    open();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(DESIGNS_WORDS.title);
    const sections = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect([...sections].sort()).toEqual(providersWithDesigns.map(providerLabel).sort());
  });

  it('shows every built-in design as a card that opens its own page', () => {
    open();
    expect(builtIn.length).toBeGreaterThan(0);
    for (const design of builtIn) {
      const section = screen.getByRole('region', { name: providerLabel(design.provider) });
      const card = within(section).getByRole('heading', { level: 3, name: design.title });
      expect(card.closest('a')).toHaveAttribute(
        'href',
        `/${design.provider}/architecture-designs/${design.slug}`
      );
    }
  });

  it('links a provider’s own designs page only when that page has something on it', () => {
    open();
    for (const provider of providersWithDesigns) {
      const page = `/${provider}/architecture-designs`;
      const link = screen.queryByRole('link', { name: `${providerLabel(provider)} designs` });
      if (linkHasContent(page)) expect(link).toHaveAttribute('href', page);
      else expect(link).toBeNull();
    }
  });

  it('adds a published design under its provider once the list is read', async () => {
    open(async ({ source }) => (source ? [] : [PUBLISHED]));
    const section = screen.getByRole('region', { name: 'AWS' });
    const card = await within(section).findByRole('heading', { name: PUBLISHED.title });
    expect(card.closest('a')).toHaveAttribute(
      'href',
      '/aws/architecture-designs/example-published-design'
    );
    expect(screen.queryByTestId('designs-not-read')).toBeNull();
  });

  it('reads the older collection when the current one has nothing for AWS or Azure, as their pages do', async () => {
    open(async ({ source }) => (source === 'blogs' ? [PUBLISHED] : []));
    expect(await screen.findByRole('heading', { name: PUBLISHED.title })).toBeInTheDocument();
    expect(live.read.mock.calls.map(([options]) => options.source)).toEqual([undefined, 'blogs']);
  });

  it('shows a design that is both built in and published as one card', async () => {
    const [builtInAws] = BLUEPRINTS_BY_PROVIDER.aws;
    const copy = { cloudProvider: 'aws', slug: builtInAws.slug, title: 'Example published copy' };
    open(async ({ source }) => (source ? [] : [copy]));
    const section = screen.getByRole('region', { name: 'AWS' });
    expect(await within(section).findByRole('heading', { name: copy.title })).toBeInTheDocument();
    const address = `/aws/architecture-designs/${builtInAws.slug}`;
    expect(
      within(section)
        .getAllByRole('link')
        .filter((link) => link.getAttribute('href') === address)
    ).toHaveLength(1);
    expect(within(section).getAllByRole('heading', { level: 3 })).toHaveLength(
      BLUEPRINTS_BY_PROVIDER.aws.length
    );
  });

  it('leaves out a published design that names no provider', async () => {
    const unfiled = { slug: 'example-unfiled', title: 'Example design that names no provider' };
    const azure = { ...PUBLISHED, cloudProvider: 'azure', slug: 'example-published-azure' };
    open(async ({ source }) => (source ? [] : [unfiled, PUBLISHED, azure]));
    expect(await screen.findAllByRole('heading', { name: PUBLISHED.title })).toHaveLength(2);
    expect(screen.queryByRole('heading', { name: unfiled.title })).toBeNull();
  });

  it('does not read the older collection once AWS and Azure each have a current design', async () => {
    const azure = { ...PUBLISHED, cloudProvider: 'azure', slug: 'example-published-azure' };
    open(async ({ source }) => (source ? [] : [PUBLISHED, azure]));
    expect(await screen.findAllByRole('heading', { name: PUBLISHED.title })).toHaveLength(2);
    expect(live.read.mock.calls.map(([options]) => options.source)).toEqual([undefined]);
  });

  it('still reads the older collection after the current one could not be read, as the AWS and Azure pages do', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    open(async ({ source }) => {
      if (source === 'blogs') return [PUBLISHED];
      throw new Error('unreachable');
    });
    expect(await screen.findByRole('heading', { name: PUBLISHED.title })).toBeInTheDocument();
    expect(screen.getByTestId('designs-not-read')).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('shows a Google Cloud design that has only `Slug`, under the kind and level its own page gives it', async () => {
    const gcp = {
      'Cloud Provider': 'gcp',
      Slug: 'example-published-gcp',
      Title: 'Example published Google Cloud design',
      Category: 'A kind the page does not have',
    };
    open(async ({ source }) => (source ? [] : [gcp]));
    const section = screen.getByRole('region', { name: 'Google Cloud' });
    const card = await within(section).findByRole('heading', { name: gcp.Title });
    expect(card.closest('a')).toHaveAttribute(
      'href',
      '/gcp/architecture-designs/example-published-gcp'
    );
    expect(within(card.closest('a')).getByText('Production')).toBeInTheDocument();
    // Its kind is the Google Cloud page's first, so that filter finds it.
    fireEvent.click(
      within(screen.getByRole('group', { name: DESIGNS_WORDS.providerFilter })).getByRole(
        'button',
        { name: 'Google Cloud' }
      )
    );
    const kinds = screen.getByRole('group', { name: DESIGNS_WORDS.kindFilter });
    expect(within(kinds).queryByRole('button', { name: gcp.Category })).toBeNull();
  });

  it('says the published designs could not be read, and keeps showing the rest', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    open(async () => {
      throw new Error('unreachable');
    });
    expect(await screen.findByTestId('designs-not-read')).toHaveTextContent(DESIGNS_WORDS.notRead);
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(builtIn.length);
    expect(screen.queryByTestId('no-designs')).toBeNull();
    vi.restoreAllMocks();
  });

  it('narrows to one provider, and to one kind within it', () => {
    open();
    const [first, second] = providersWithDesigns;
    const providers = screen.getByRole('group', { name: DESIGNS_WORDS.providerFilter });
    expect(
      within(providers).getByRole('button', { name: DESIGNS_WORDS.allProviders })
    ).toHaveAttribute('aria-pressed', 'true');
    // The kinds are offered once one provider is chosen.
    expect(screen.queryByRole('group', { name: DESIGNS_WORDS.kindFilter })).toBeNull();

    fireEvent.click(within(providers).getByRole('button', { name: providerLabel(first) }));
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      providerLabel(first),
    ]);
    expect(screen.queryByRole('region', { name: providerLabel(second) })).toBeNull();

    const kind = BLUEPRINTS_BY_PROVIDER[first][0].category;
    const expected = BLUEPRINTS_BY_PROVIDER[first].filter((design) => design.category === kind);
    const kinds = screen.getByRole('group', { name: DESIGNS_WORDS.kindFilter });
    fireEvent.click(within(kinds).getByRole('button', { name: kind }));
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(
      expected.map((design) => design.title)
    );
  });

  it('starts again from every kind when another provider is chosen', async () => {
    open();
    const [first, second] = providersWithDesigns;
    const providers = screen.getByRole('group', { name: DESIGNS_WORDS.providerFilter });
    fireEvent.click(within(providers).getByRole('button', { name: providerLabel(first) }));
    const kind = BLUEPRINTS_BY_PROVIDER[first][0].category;
    fireEvent.click(
      within(screen.getByRole('group', { name: DESIGNS_WORDS.kindFilter })).getByRole('button', {
        name: kind,
      })
    );
    fireEvent.click(within(providers).getByRole('button', { name: providerLabel(second) }));
    await waitFor(() =>
      expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(
        BLUEPRINTS_BY_PROVIDER[second].length
      )
    );
  });
});
