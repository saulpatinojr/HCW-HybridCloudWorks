/**
 * The frame at the top of every public page.
 *
 * - The side bar (the phone's tabs) holds the same five places on every page,
 *   in the same order, with search and the theme beside them.
 * - A provider page shows the hub's own menu and names no other provider: the
 *   logo is the way back to all nine (the owner's rule, 2026-12-27).
 *   `Labs` is left out for a provider with no lab (#1613).
 * - About, Speaking and Certifications are one group, and so are Learn and
 *   the labs, each with a row of links at the top.
 * - A hub's menu leaves out a section with nothing published. The published
 *   counts are fixed below, so these lists do not change when the daily
 *   content job rewrites the real ones; data/sectionContent.test.js holds the
 *   real counts to the menu.
 */
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Header from './Header';
import { placeFor } from './siteNavItems';
import { providersWithLabs } from '@/data/labs/catalogue';
import { VALID_PROVIDERS } from '@/context/ProviderContext';
import { ThemeProvider } from '@/context/ThemeContext';

// Articles for AWS and Azure and podcast episodes for every provider, and
// nothing else published: frameworks and code have none anywhere.
const PUBLISHED = vi.hoisted(() => ({ blog: { aws: 2, azure: 26 }, audio: 3 }));
vi.mock('@/data/publishedRoutes', async (original) => ({
  ...(await original()),
  publishedCount: (provider, section) => {
    const count = PUBLISHED[section];
    return typeof count === 'number' ? count : (count?.[provider] ?? 0);
  },
}));

function renderAt(pathname) {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[pathname]}>
        <Header />
      </MemoryRouter>
    </ThemeProvider>
  );
}

const nav = (name) => screen.getByRole('navigation', { name });
const linksIn = (name) => within(nav(name)).getAllByRole('link');
const labelsIn = (name) => linksIn(name).map((link) => link.textContent.trim());
const hrefsIn = (name) => linksIn(name).map((link) => link.getAttribute('href'));
const hubNav = () => nav(/ pages$/);
const hubLink = (name) => within(hubNav()).getByRole('link', { name });

const PUBLIC_PAGES = [
  '/',
  '/about',
  '/tools',
  '/education',
  ...VALID_PROVIDERS.map((p) => `/${p}`),
];

describe('the side bar', () => {
  it.each(PUBLIC_PAGES)('holds the same five places on %s', (pathname) => {
    renderAt(pathname);
    expect(hrefsIn('Main')).toEqual([
      '/',
      '/designs',
      '/education',
      '/articles',
      '/tools',
      '/about',
    ]);
    expect(labelsIn('Main').slice(1)).toEqual(['Designs', 'Learn', 'Articles', 'Tools', 'About']);
    expect(within(nav('Main')).getByRole('button', { name: 'Search' })).toBeInTheDocument();
  });

  it('names the logo, which has no words of its own', () => {
    renderAt('/');
    expect(
      within(nav('Main')).getByRole('link', { name: 'Hybrid Cloud Works home' })
    ).toHaveAttribute('aria-current', 'page');
  });

  it.each([
    ['/designs', null, 'designs'],
    ['/articles', null, 'articles'],
    ['/azure', 'azure', 'designs'],
    ['/azure/architecture-designs/hub', 'azure', 'designs'],
    ['/terraform/modules', 'terraform', 'designs'],
    ['/aws/blog/a-post', 'aws', 'articles'],
    ['/aws/news', 'aws', 'articles'],
    ['/ansible/audio', 'ansible', 'articles'],
    ['/gcp/education', 'gcp', 'learn'],
    ['/gcp/education/labs/a-lab', 'gcp', 'learn'],
    ['/docker/tools', 'docker', 'tools'],
    ['/education/labs', null, 'learn'],
    ['/tools/landing-zone', null, 'tools'],
    ['/speaking', null, 'about'],
    ['/certifications', null, 'about'],
    ['/', null, null],
    ['/toolshed', null, null],
  ])('puts %s (provider %s) under %s', (pathname, provider, place) => {
    expect(placeFor(pathname, provider)).toBe(place);
  });

  it('marks the open place: the page itself, or a page inside it', () => {
    const { unmount } = renderAt('/tools');
    const tools = () => within(nav('Main')).getByRole('link', { name: 'Tools' });
    expect(tools()).toHaveAttribute('aria-current', 'page');
    unmount();
    renderAt('/tools/landing-zone');
    expect(tools()).toHaveAttribute('aria-current', 'true');
  });
});

describe('search and the theme', () => {
  // Two buttons each: the side bar's and the phone's top bar's. The
  // stylesheet shows one of them at a time.
  it.each([0, 1])('opens search from button %i', (index) => {
    renderAt('/');
    const dialog = () => screen.queryByRole('dialog', { name: /command search palette/i });
    const buttons = screen.getAllByRole('button', { name: 'Search' });
    expect(buttons).toHaveLength(2);
    expect(dialog()).not.toBeInTheDocument();
    fireEvent.click(buttons[index]);
    expect(dialog()).toBeInTheDocument();
  });

  beforeEach(() => window.localStorage.clear());

  it('changes the theme, and keeps the choice', () => {
    renderAt('/');
    const before = document.documentElement.classList.contains('dark');
    const [button] = within(nav('Main')).getAllByRole('button', { name: /theme$/ });
    fireEvent.click(button);
    expect(document.documentElement.classList.contains('dark')).toBe(!before);
    expect(window.localStorage.getItem('hcw-theme')).toBe(before ? 'light' : 'dark');
  });

  it('has the words for both themes in the page, so the pre-rendered page matches', () => {
    renderAt('/');
    const [button] = within(nav('Main')).getAllByRole('button', { name: /theme$/ });
    expect(within(button).getByText('Dark')).toHaveClass('dark:hidden');
    expect(within(button).getByText('Light')).toHaveClass('hidden', 'dark:inline');
  });
});

describe('the other providers', () => {
  it.each(VALID_PROVIDERS.flatMap((p) => [`/${p}`, `/${p}/news`, `/${p}/blog`]))(
    'are nowhere at the top of %s, and the logo leads home',
    (pathname) => {
      const { container } = renderAt(pathname);
      const [, own] = pathname.split('/');
      const hrefs = [...container.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
      const others = VALID_PROVIDERS.filter((provider) => provider !== own);
      expect(hrefs.filter((href) => others.includes(href.split('/')[1]))).toEqual([]);
      // The side bar's logo, and the phone's logo with the site's name.
      const home = screen.getAllByRole('link', { name: /^Hybrid Cloud Works/ });
      expect(home.map((link) => link.getAttribute('href'))).toEqual(['/', '/']);
      for (const link of home) expect(link.querySelector('svg')).not.toBeNull();
    }
  );
});

describe('a hub’s own menu', () => {
  it.each([
    [
      '/azure',
      ['Overview', 'News', 'Blogs', 'Architecture', 'Podcast', 'Learn', 'Labs'],
      [
        '/azure',
        '/azure/news',
        '/azure/blog',
        '/azure/architecture-designs',
        '/azure/audio',
        '/azure/education',
        '/azure/education/labs',
      ],
    ],
    [
      '/aws',
      ['Overview', 'News', 'Blogs', 'Architecture', 'Podcast', 'Learn'],
      [
        '/aws',
        '/aws/news',
        '/aws/blog',
        '/aws/architecture-designs',
        '/aws/audio',
        '/aws/education',
      ],
    ],
    [
      '/gcp',
      // No articles yet, so no Blogs.
      ['Overview', 'News', 'Architecture', 'Podcast', 'Learn'],
      ['/gcp', '/gcp/news', '/gcp/architecture-designs', '/gcp/audio', '/gcp/education'],
    ],
    [
      '/vmware',
      // No articles and no designs yet, so neither Blogs nor Architecture.
      ['Overview', 'News', 'Podcast', 'Learn'],
      ['/vmware', '/vmware/news', '/vmware/audio', '/vmware/education'],
    ],
    // FinOps and GitHub have no lab, so no Labs link (#1613). Nor do AWS,
    // Google Cloud, VMware and Docker while their one lab is held back.
    [
      '/finops',
      ['Overview', 'News', 'Architecture', 'FOCUS', 'Learn'],
      [
        '/finops',
        '/finops/news',
        '/finops/architecture-designs',
        '/finops/focus',
        '/finops/education',
      ],
    ],
    [
      '/github',
      // GitHub's tools are planned, not built, so it has no Tools link.
      ['Overview', 'News', 'Workflows', 'Learn'],
      ['/github', '/github/news', '/github/workflows', '/github/education'],
    ],
    [
      '/terraform',
      ['Overview', 'News', 'Modules', 'Tools', 'Learn', 'Labs'],
      [
        '/terraform',
        '/terraform/news',
        '/terraform/modules',
        '/terraform/tools',
        '/terraform/education',
        '/terraform/education/labs',
      ],
    ],
    [
      '/docker',
      // Docker's tools page only says a guide is coming, so it has no link.
      ['Overview', 'News', 'Sandboxes', 'Learn'],
      ['/docker', '/docker/news', '/docker/sandboxes', '/docker/education'],
    ],
    [
      '/ansible',
      ['Overview', 'News', 'Podcast', 'Tools', 'Learn', 'Labs'],
      [
        '/ansible',
        '/ansible/news',
        '/ansible/audio',
        '/ansible/tools',
        '/ansible/education',
        '/ansible/education/labs',
      ],
    ],
  ])('on %s', (pathname, expectedLabels, expectedHrefs) => {
    renderAt(pathname);
    expect(labelsIn(/ pages$/)).toEqual(expectedLabels);
    expect(hrefsIn(/ pages$/)).toEqual(expectedHrefs);
  });

  it.each([
    '/docker/sandboxes',
    '/docker/building-images',
    '/docker/desktop',
    '/azure/interviews',
    '/azure/interviews/a-conversation-about-landing-zones',
  ])('stays on %s, a page outside the provider layout or without a link of its own', (pathname) => {
    renderAt(pathname);
    expect(hrefsIn(/ pages$/)[0]).toBe(`/${pathname.split('/')[1]}`);
  });

  it.each(VALID_PROVIDERS)(
    'shows Labs on /%s only when that provider has a labs page the site builds (#1613)',
    (provider) => {
      renderAt(`/${provider}`);
      const labs = within(hubNav()).queryByRole('link', { name: 'Labs' });
      if (providersWithLabs().includes(provider)) {
        expect(labs).toHaveAttribute('href', `/${provider}/education/labs`);
      } else {
        expect(labs).toBeNull();
      }
    }
  );

  it('has providers without labs, so the hidden case above is exercised', () => {
    const without = VALID_PROVIDERS.filter((p) => !providersWithLabs().includes(p));
    expect([...without].sort()).toEqual(['aws', 'docker', 'finops', 'gcp', 'github', 'vmware']);
  });

  it('marks Labs and not Learn on a labs page, and the other way round', () => {
    const { unmount } = renderAt('/azure/education/labs');
    expect(hubLink('Labs')).toHaveAttribute('aria-current', 'page');
    expect(hubLink('Learn')).not.toHaveAttribute('aria-current');
    unmount();
    renderAt('/azure/education');
    expect(hubLink('Learn')).toHaveAttribute('aria-current', 'page');
    expect(hubLink('Labs')).not.toHaveAttribute('aria-current');
  });

  // The News and Podcast links point at the one address each page keeps, and
  // are marked there.
  it.each(VALID_PROVIDERS)('marks News on /%s/news and on one news item', (provider) => {
    const { unmount } = renderAt(`/${provider}/news`);
    expect(hubLink('News')).toHaveAttribute('href', `/${provider}/news`);
    expect(hubLink('News')).toHaveAttribute('aria-current', 'page');
    unmount();
    renderAt(`/${provider}/news/an-item`);
    expect(hubLink('News')).toHaveAttribute('aria-current', 'true');
  });

  it.each(['azure', 'aws', 'gcp', 'vmware', 'ansible'])(
    'marks Podcast on /%s/audio',
    (provider) => {
      renderAt(`/${provider}/audio`);
      expect(hubLink('Podcast')).toHaveAttribute('href', `/${provider}/audio`);
      expect(hubLink('Podcast')).toHaveAttribute('aria-current', 'page');
    }
  );
});

describe('the pages that belong together outside a provider', () => {
  it('are About, Speaking and Certifications', () => {
    renderAt('/certifications');
    expect(hrefsIn('About pages')).toEqual(['/about', '/speaking', '/certifications']);
    const links = within(nav('About pages'));
    expect(links.getByRole('link', { name: 'Certifications' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(links.getByRole('link', { name: 'About' })).not.toHaveAttribute('aria-current');
  });

  it('are Learn and the browser labs', () => {
    renderAt('/education/labs');
    expect(hrefsIn('Learn pages')).toEqual(['/education', '/education/labs']);
    const links = within(nav('Learn pages'));
    expect(links.getByRole('link', { name: 'Browser labs' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(links.getByRole('link', { name: 'Learn any cloud' })).not.toHaveAttribute(
      'aria-current'
    );
  });
});
