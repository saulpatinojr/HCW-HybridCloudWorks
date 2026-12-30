/**
 * No menu, home-page block or search result offers a link to a section with
 * nothing in it, and "nothing in it" means what the sitemap means by it.
 *
 * WHY. Until 2026-12-30 every hub menu had Blogs and Frameworks, the home
 * page linked four Frameworks pages and the search offered all of them,
 * while seven providers had no article and none had a framework: the reader
 * landed on a page that said nothing was published. The sitemap already left
 * those pages out. These tests hold the links to the same rule, read from the
 * real content manifest, so they stay true when the daily job rewrites it.
 *
 * sectionContent.gating.test.js checks the same thing with fixed counts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { routes as prerenderedRoutes } from '../../scripts/prerender-entry.jsx';
import { sitemapRoutes, staticSectionItems } from '../../scripts/prerender-routes.mjs';
import { CAPABILITIES } from '@/components/home/CapabilityLinks';
import { getHubNavItems } from '@/components/shared/siteNavItems';
import { VALID_PROVIDERS } from '@/context/ProviderContext';
import { STATIC_SEARCH_ITEMS } from './searchIndex';
import { COUNTED_SECTIONS, linkHasContent, sectionCount } from './sectionContent';

const manifest = JSON.parse(
  readFileSync(join(process.cwd(), 'data', 'content-manifest.json'), 'utf8')
);
const staticItems = await staticSectionItems(join(process.cwd(), 'src', 'pages'));

/** True when the sitemap would list this section page, by its own rule. */
const inSitemap = (route) => sitemapRoutes([route], manifest, staticItems).dropped.length === 0;

/** Every link the three places offer, as `[where, address]`. */
const OFFERED = [
  ...VALID_PROVIDERS.flatMap((provider) =>
    getHubNavItems(provider).map((item) => [`the ${provider} menu`, item.path])
  ),
  ...CAPABILITIES.flatMap((capability) =>
    capability.links.map((link) => [`the home page's "${capability.title}"`, link.to])
  ),
  ...STATIC_SEARCH_ITEMS.map((item) => [`search (${item.id})`, item.path]),
];

describe('whether a section has content', () => {
  it('reads counts from the manifest, so the checks below are not empty', () => {
    expect(Object.keys(manifest.sections).length).toBeGreaterThan(VALID_PROVIDERS.length - 1);
    expect(COUNTED_SECTIONS).toEqual([
      'blog',
      'frameworks',
      'code',
      'audio',
      'architecture-designs',
    ]);
    expect(OFFERED.length).toBeGreaterThan(100);
  });

  it.each(VALID_PROVIDERS)(
    'agrees with the sitemap for every counted section of %s',
    (provider) => {
      for (const section of COUNTED_SECTIONS) {
        const route = `/${provider}/${section}`;
        expect(linkHasContent(route), route).toBe(inSitemap(route));
        expect(sectionCount(provider, section) > 0, route).toBe(inSitemap(route));
      }
    }
  );

  it('counts only a section list page: any other address is always offered', () => {
    expect(sectionCount('azure', 'news')).toBeNull();
    for (const path of [
      '/',
      '/tools',
      '/tools#planned',
      '/azure',
      '/azure/news',
      '/finops/focus',
    ]) {
      expect(linkHasContent(path), path).toBe(true);
    }
    // One piece's own page is not the list page, even under an empty section.
    expect(linkHasContent('/vmware/frameworks/a-piece')).toBe(true);
  });
});

describe('every link the menus, the home page and the search offer', () => {
  const built = new Set(prerenderedRoutes(manifest));

  it.each(OFFERED)('%s: %s has content', (_where, path) => {
    expect(linkHasContent(path)).toBe(true);
    expect(inSitemap(path.split('#')[0])).toBe(true);
  });

  it.each(OFFERED)('%s: %s is a page the site builds', (_where, path) => {
    const page = path.split('#')[0] || '/';
    expect(built.has(page)).toBe(true);
  });
});
