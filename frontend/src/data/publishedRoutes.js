/**
 * The article pages the site builds, read from the content manifest the
 * build uses (#1613, part of #1616).
 *
 * `frontend/data/content-manifest.json` is written from the published content
 * by `scripts/build-content-manifest.mjs` and merged by a daily pull request;
 * the pre-render step writes one page per entry in its `routes`. Since #1613
 * an address with no page of its own answers 404, so a link to an article
 * that is not in this list leads to the not-found page.
 *
 * Only `routes` and `sections` are imported, by name, so the bundler can
 * leave the rest of the file (every article's full text, over half a
 * megabyte) out of the browser bundle. The import stays on one line
 * (hence `prettier-ignore`): a check on addresses that name `/data/….json`
 * (lib/publicData.test.js) reads line by line and lets by a line that starts
 * with `import`.
 */
// prettier-ignore
import { routes as manifestRoutes, sections as manifestSections } from '../../data/content-manifest.json';

/** Every content page in the manifest, e.g. `/azure/blog/<slug>`. */
export const PUBLISHED_ROUTES = new Set(manifestRoutes || []);

/**
 * How many published pieces could appear on a provider's section page, as of
 * the manifest, e.g. `publishedCount('azure', 'frameworks')`.
 *
 * It follows the rule the sitemap uses for an empty section page
 * (`sitemapRoutes` in scripts/prerender-routes.mjs): the provider's own count,
 * plus the pieces the manifest could not give to any provider, because the
 * blog, frameworks and architecture pages can show such a piece under any
 * provider. It differs from that rule in two places, both on purpose. A
 * manifest with no `sections` counts as zero here, where the sitemap keeps the
 * page: a link left out costs nothing, and a link to an empty page is the
 * fault this exists to prevent. And it counts published pieces only, so a
 * page that also shows items kept in the repository (the designs in
 * `architecture-blueprints.js`) needs those added by the caller.
 */
export function publishedCount(provider, section) {
  const own = Number(manifestSections?.[provider]?.[section]) || 0;
  const unattributed = Number(manifestSections?._unattributed?.[section]) || 0;
  return own + unattributed;
}
