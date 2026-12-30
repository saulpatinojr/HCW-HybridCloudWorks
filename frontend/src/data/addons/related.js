/**
 * Where a tool page links onward: one list for a catalogue row, made from
 * what the row already says.
 *
 * A tool page (`/tools/<id>`, pages/tools/AddOnPanePage.jsx) used to end at
 * its pane, with no way on to the rest of what the site holds about the
 * tool. This file turns a row of the AddOn catalogue (catalogue.js) into the
 * links the page draws, in this order:
 *
 *   1. the row's `resources`: the tool's page and user guide on the
 *      documentation site and the page of its App, each under that page's
 *      own heading;
 *   2. one link for each hub in the row's `providers`, under the name the
 *      site already gives that hub (lib/providerRegistry.js);
 *   3. the row's `articleSlugs` that are published, under each article's
 *      own title.
 *
 * NO WORDS ARE WRITTEN HERE. Every label comes from the catalogue row or
 * the provider list, so this file adds no copy of its own.
 *
 * ONLY WHAT EXISTS. An article is kept only when the site builds a page for
 * it (`PUBLISHED_ROUTES`, the content manifest the build reads): since #1613
 * an address with no page answers "not found", so an article written into a
 * row before it is published is left out until it is. A row with nothing to
 * link gives an empty list, and the page then draws no section at all.
 *
 * It lives outside catalogue.js because that file must stay free of imports
 * (the add-on repositories load it as it is).
 */
import { PUBLISHED_ROUTES } from '@/data/publishedRoutes';
import { providerLabel } from '@/lib/providerRegistry';
import { routes } from '@/lib/routeFactory';

/** The site address of an article entry: `/<provider>/blog/<slug>`, as the labs catalogue writes it. */
export function addonArticlePath(entry) {
  return `/${entry.provider}/blog/${encodeURIComponent(entry.slug)}`;
}

/** One link for each hub the row names, under the hub's own name. */
function hubLinks(addon) {
  return addon.providers.map((provider) => ({
    label: providerLabel(provider),
    url: routes.landing(provider),
  }));
}

/** One link for each of the row's articles the site has a page for. */
function articleLinks(addon, published) {
  return addon.articleSlugs
    .map((entry) => ({ label: entry.title, url: addonArticlePath(entry) }))
    .filter((link) => published.has(link.url));
}

/**
 * Every link a tool page draws for one row, as `{ label, url }`: `url` is a
 * site path (starts with `/`) or an https address. `published` is a
 * parameter so a test can name its own set of article pages.
 */
export function addonRelatedLinks(addon, published = PUBLISHED_ROUTES) {
  return [...addon.resources, ...hubLinks(addon), ...articleLinks(addon, published)];
}
