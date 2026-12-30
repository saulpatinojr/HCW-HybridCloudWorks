/**
 * Whether a provider's section has anything in it, so that a menu, the home
 * page and the site search offer a link to it only when it does.
 *
 * THE SAME RULE AS THE SITEMAP. The build leaves a section page with nothing
 * on it out of the sitemap (the list of addresses handed to search engines):
 * `sitemapRoutes` in scripts/prerender-routes.mjs. This file answers the same
 * question from the same two sources, and sectionContent.test.js holds the
 * two answers together for every provider and section:
 *
 *   - the published counts in the content manifest (`publishedCount`, which
 *     also counts the pieces the manifest could not file under a provider,
 *     because a section page may show one of those);
 *   - for designs, the provider's built-in reference designs as well.
 *
 * The counts are as fresh as the manifest, which a daily job rewrites. A
 * section's link comes back on the first build after its first piece is in
 * the manifest.
 *
 * Only the sections named in `COUNTS` are counted. Any other page (a hub, its
 * News feed, its Learn page, a guide) is a page in its own right and is
 * always offered; the labs link has its own rule, `providersWithLabs`.
 */
import { BLUEPRINTS_BY_PROVIDER } from './blueprintCatalogue';
import { publishedCount } from './publishedRoutes';

const builtInDesigns = (provider) => BLUEPRINTS_BY_PROVIDER[provider]?.length ?? 0;

/** How many things each counted section shows, by the last part of its address. */
const COUNTS = Object.freeze({
  blog: (provider) => publishedCount(provider, 'blog'),
  frameworks: (provider) => publishedCount(provider, 'frameworks'),
  code: (provider) => publishedCount(provider, 'code'),
  audio: (provider) => publishedCount(provider, 'audio'),
  'architecture-designs': (provider) =>
    publishedCount(provider, 'architecture-designs') + builtInDesigns(provider),
});

/** The sections this file counts, as the last part of their address. */
export const COUNTED_SECTIONS = Object.freeze(Object.keys(COUNTS));

/**
 * How many things `/<provider>/<section>` shows, or null for a section that
 * is not counted.
 */
export function sectionCount(provider, section) {
  return Object.hasOwn(COUNTS, section) ? COUNTS[section](provider) : null;
}

/**
 * False only for the address of a counted section's list page that shows
 * nothing, such as `/aws/frameworks` today. True for every other address: a
 * section with content, a page that is not a counted section, one piece's
 * own page, and an address on another site.
 */
export function linkHasContent(path) {
  const [page] = String(path).split(/[?#]/);
  const [, provider, section, ...rest] = page.split('/');
  if (!section || rest.length > 0) return true;
  const count = sectionCount(provider, section);
  return count === null || count > 0;
}

/** The entries of a list of links whose `key` address has content. */
export function withContent(links, key = 'path') {
  return links.filter((link) => linkHasContent(link[key]));
}
