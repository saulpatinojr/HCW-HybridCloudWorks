/**
 * Which routes prerender.mjs renders and advertises, what each one is seeded
 * with, and the file each is written to (moved out of prerender.mjs by
 * #1845, which re-exports all of it). Pure apart from staticSectionItems,
 * which imports each provider's architecture-blueprints.js to count it.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  SPEAKING_BUILT_ON_KEY,
  SPEAKING_SNAPSHOT_KEY,
  shownRows,
} from '../src/lib/speakingPage.js';
import { CERTIFICATIONS_SNAPSHOT_KEY } from '../src/lib/certificationsPage.js';
import { ARTICLES_BUILT_KEY, builtArticleRows } from '../src/lib/articlesPage.js';

/**
 * One render and one sitemap entry per route, whatever the inputs repeat.
 * The manifest carried one slug three times on 2026-09-06 (issue #373): the
 * same file was written three times and the sitemap advertised the URL three
 * times. Order is preserved, so the sitemap stays stable across builds.
 */
export function dedupeRoutes(list) {
  return [...new Set(list)];
}

/**
 * Items a route renders from the repository rather than from the API, keyed by
 * route (issue #373).
 *
 * WHY THIS EXISTS. `manifest.sections` counts what the content API returns, and
 * for six of the seven sections that is the whole page. `architecture-designs`
 * is the exception: each provider's ArchitecturePage merges the API documents
 * with a hardcoded blueprint list, so on 2026-09-07 an API count of zero was
 * true of all five architecture pages and wrong about four of them — only
 * `/vmware/architecture-designs` was actually empty. That is why the section was
 * left uncounted when the other six were wired up, and acting on its zero would
 * have unadvertised four working pages to fix one broken one.
 *
 * WHY IT IS DERIVED. The obvious fix — a list here naming the providers that
 * have static content — is wrong the first time someone adds or removes a
 * blueprint, and nothing would fail to say so. So each page's list moved to a
 * sibling `src/pages/<provider>/architecture-blueprints.js` and this reads them:
 * every directory under `src/pages` is checked for that file, the module is
 * imported, and its `staticBlueprints` array is counted. The count has exactly
 * one source, which is the array the page itself renders.
 *
 * The map is keyed by full route rather than by provider so that
 * `sitemapRoutes` needs no notion of which section has static content — a future
 * section that hardcodes items adds a module and a line to FILE_SECTION here,
 * and nothing downstream changes.
 *
 * A directory with no such module contributes no entry, which reads as zero. An
 * import that fails is not swallowed: this runs at build time, and a data module
 * that cannot be loaded means the page cannot render it either.
 */
const FILE_SECTION = Object.freeze({
  'architecture-blueprints.js': { section: 'architecture-designs', exported: 'staticBlueprints' },
});

export async function staticSectionItems(pagesDir) {
  const items = {};
  if (!existsSync(pagesDir)) return items;
  for (const provider of readdirSync(pagesDir, { withFileTypes: true })) {
    if (!provider.isDirectory()) continue;
    for (const [file, { section, exported }] of Object.entries(FILE_SECTION)) {
      const path = join(pagesDir, provider.name, file);
      if (!existsSync(path)) continue;
      const module = await import(pathToFileURL(path).href);
      const list = module[exported];
      if (!Array.isArray(list)) {
        throw new Error(`${path} does not export an array named ${exported}`);
      }
      items[`/${provider.name}/${section}`] = list.length;
    }
  }
  return items;
}

/**
 * The routes the sitemap advertises: every published route except a section
 * page known to be empty (issue #373).
 *
 * The page is still rendered and still served — a visitor who types the URL
 * gets the honest empty state — it is just not offered to search engines as a
 * page worth indexing. A route `/<provider>/<section>` is dropped only when all
 * three of these hold:
 *
 *   - `manifest.sections[provider][section]` is exactly 0, so the API puts
 *     nothing on the page;
 *   - the manifest counts no unattributed item for that section, because the
 *     blog and frameworks pages infer a provider from titles and URLs as a last
 *     resort and the architecture pages default an unattributed document to
 *     their own provider — so such an item could appear on any provider's page
 *     and a zero is not trusted while one exists;
 *   - `staticItems[route]` is not positive, so the page renders nothing from the
 *     repository either. This is the half `manifest.sections` cannot see, and
 *     without it the four architecture pages that render hardcoded blueprints
 *     would be dropped on an API zero that says nothing about them.
 *
 * A manifest without `sections` (the route predates the field) drops nothing.
 * Returns the kept routes and the dropped ones, so the build log can say what
 * left and why.
 */
export function sitemapRoutes(routes, manifest, staticItems = {}) {
  const sections = manifest?.sections;
  if (!sections || typeof sections !== 'object') return { kept: routes, dropped: [] };
  const unattributed = sections._unattributed || {};
  const kept = [];
  const dropped = [];
  for (const route of routes) {
    const [, provider, section, ...rest] = route.split('/');
    const count = sections[provider]?.[section];
    const empty =
      rest.length === 0 && count === 0 && !(unattributed[section] > 0) && !(staticItems[route] > 0);
    if (empty) {
      dropped.push(route);
    } else {
      kept.push(route);
    }
  }
  return { kept, dropped };
}

/**
 * Pages that are built and can be opened, but are not offered to search
 * engines. Each carries a "do not index" tag (`<meta name="robots"
 * content="noindex">`, which asks a search engine to leave the page out of
 * its results), set by the page itself through the `NoIndex` component, and
 * each is left out of the sitemap (the list of addresses the site hands to
 * search engines). The two must agree: a sitemap that lists a page marked
 * "do not index" tells a search engine two opposite things.
 *
 * `exact` rows match one address; `under` rows match every address below
 * that folder.
 *
 *   - `/tools/resources` and `/tools/decisions` are placeholders that say the
 *     section is being built.
 *   - `/templates/*` are the five forms for sending in a piece. They are for
 *     a visitor who already means to send one, not something to search for.
 */
export const NOT_IN_SITEMAP = Object.freeze({
  exact: Object.freeze(['/tools/resources', '/tools/decisions']),
  under: Object.freeze(['/templates/']),
});

/** True for a route `NOT_IN_SITEMAP` names. */
export function isLeftOutOfSitemap(route) {
  return (
    NOT_IN_SITEMAP.exact.includes(route) ||
    NOT_IN_SITEMAP.under.some((folder) => route.startsWith(folder))
  );
}

/**
 * Addresses the sitemap lists that the pre-render does not build, because
 * they are finished files in `public/`: the privacy policy and the terms of
 * service. Written the way the footer links them (Footer.jsx): no `.html`
 * and no closing slash, which is the address the host serves the file at
 * (`trailingSlash: "never"` in staticwebapp.config.json).
 */
export const FIXED_SITEMAP_ROUTES = Object.freeze(['/privacy-policy', '/terms-of-service']);

/**
 * Every address the sitemap lists, in order, and what was left out and why.
 *
 * Starts from the routes that were written to disk, takes out the pages
 * `NOT_IN_SITEMAP` names (`hidden`), then the second addresses of a page
 * (`second`: the keys of `mainRoutes`, which maps each to its main address,
 * see `mainRouteFor` in prerender-html.mjs), then the section pages known to
 * be empty (`dropped`, see `sitemapRoutes`), and adds the fixed rows at the
 * end. `kept` is what the sitemap prints.
 */
export function sitemapEntries(publishedRoutes, manifest, staticItems = {}, mainRoutes = {}) {
  const hidden = publishedRoutes.filter(isLeftOutOfSitemap);
  const shown = publishedRoutes.filter((route) => !isLeftOutOfSitemap(route));
  const second = shown.filter((route) => Object.hasOwn(mainRoutes, route));
  const offered = shown.filter((route) => !Object.hasOwn(mainRoutes, route));
  const { kept, dropped } = sitemapRoutes(offered, manifest, staticItems);
  return { kept: dedupeRoutes([...kept, ...FIXED_SITEMAP_ROUTES]), dropped, hidden, second };
}

/** Routes whose seed key does not depend on a name in the address. */
const FIXED_SEED_KEYS = Object.freeze({
  '/azure': 'interviews:list',
  '/azure/interviews': 'interviews:list',
  '/speaking': SPEAKING_SNAPSHOT_KEY,
  // The certification list, as the daily content job cut it down for the
  // manifest (scripts/lib/content-manifest-certifications.mjs at the root).
  '/certifications': CERTIFICATIONS_SNAPSHOT_KEY,
  // The Articles page: the articles the build is about to write a page for
  // (`readArticlesSeed`).
  '/articles': ARTICLES_BUILT_KEY,
});

/**
 * The query key a route's page reads, as `usePublicData` keys it, or null
 * for a route that needs no seed. `/azure` is the landing page, whose
 * Interviews card reads the interview list (ADR 0040, D6). A design page
 * reads `architecture:<slug>` whatever its provider (#1628); a built-in
 * design with no seed in the manifest gets null back and fetches in the
 * browser, as before.
 */
export function seedKeyFor(route) {
  const article = /\/blog\/([^/]+)$/.exec(route)?.[1];
  if (article) return `article:${article}`;
  const design = /^\/[a-z]+\/architecture-designs\/([^/]+)$/.exec(route)?.[1];
  if (design) return `architecture:${design}`;
  const interview = /^\/azure\/interviews\/([^/]+)$/.exec(route)?.[1];
  if (interview) return `interview:${interview}`;
  return FIXED_SEED_KEYS[route] ?? null;
}

/**
 * A seed key that travels with another: a route handed the first is handed
 * these too, when they exist. The Speaking page's list comes with the day it
 * was built, so the browser's first render sorts talks into past and coming
 * up exactly as the build did.
 */
const SEED_COMPANIONS = Object.freeze({
  [SPEAKING_SNAPSHOT_KEY]: [SPEAKING_BUILT_ON_KEY],
});

/**
 * The Speaking page's seed, read from the file the deploy writes before the
 * build (`npm run build:data` writes `public/data/speakerevents.json`), or
 * null when there is none to use.
 *
 * NO FILE IS NORMAL. A local build and a pull request's build have no data
 * file; the page is then built in its loading state and reads the list in
 * the browser. A file that is not JSON, or has no `items` list, is treated
 * the same way and never stops the build.
 *
 * The seed is cut down from the document the page's own loader answers in
 * the browser: only the rows the page shows on the day of the build
 * (`shownRows`, the page's own rule), only the fields of each that the page
 * reads, and the date the list was published. So the page renders the same
 * from a seed as from a fetch, and neither a row it does not show (a
 * proposal, an idea, a hidden row) nor a field it does not show (a
 * description, the speaker's profile) is in the page's source, where the
 * seed is also written for the browser to pick up. What is kept is part of
 * the public snapshot the server already publishes to everyone.
 *
 * TWO PLACES THE LIST CAN COME FROM. The data file is used when it is
 * there. The deploy has none today: its "Generate public data" step asks
 * the public API and is turned away (HTTP 403, issue #175: the edge
 * challenges a GitHub runner). So the list also travels in the content
 * manifest, written by the workflow that can reach the app
 * (scripts/lib/content-manifest-speaking.mjs), and that copy is used when
 * there is no file. Either way the list goes through `shownRows` here, with
 * the day of the build, and is handed to `seedFor` as its third argument,
 * where it wins over the manifest's own unfiltered entry.
 *
 * A page that arrives with a seed does not read the list again
 * (`seededKeyRef` in src/hooks/usePublicData.js), so the built page shows
 * the talks as of the last deploy.
 *
 * @param {string} dataDir the folder that holds `speakerevents.json`
 * @param {Date} [now] the time of the build
 * @param {object|null} [manifest] the content manifest, used when there is no file
 * @returns {Record<string, unknown> | null}
 */
/** The data file's content, or null when it is missing or is not a list of talks. */
function speakingFile(dataDir) {
  const file = join(dataDir, 'speakerevents.json');
  if (!existsSync(file)) return null;
  try {
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    return doc && Array.isArray(doc.items) ? doc : null;
  } catch {
    return null;
  }
}

/**
 * The Articles page's seed: one row for each article page the manifest
 * names, cut down to what a row shows (src/lib/articlesPage.js), or null
 * when the manifest names none. The page draws these until the browser has
 * read the live list, so it is never built as a page that only says
 * "loading", which the build refuses.
 */
export function readArticlesSeed(manifest) {
  const rows = builtArticleRows(manifest);
  return rows.length > 0 ? { [ARTICLES_BUILT_KEY]: rows } : null;
}

export function readSpeakingSeed(dataDir, now = new Date(), manifest = null) {
  const doc = speakingFile(dataDir) ?? manifest?.data?.[SPEAKING_SNAPSHOT_KEY];
  if (!doc || !Array.isArray(doc.items)) return null;
  const builtOn = now.toISOString().slice(0, 10);
  return {
    [SPEAKING_SNAPSHOT_KEY]: {
      items: shownRows(doc.items, builtOn),
      ...(typeof doc.publishedAt === 'string' ? { publishedAt: doc.publishedAt } : {}),
      ...(typeof doc.generatedAt === 'string' ? { generatedAt: doc.generatedAt } : {}),
    },
    [SPEAKING_BUILT_ON_KEY]: builtOn,
  };
}

/**
 * The data a route needs, keyed as `usePublicData` keys it.
 *
 * Only the entry for THIS route is handed over, not the whole manifest: a page
 * that reads a key it was not given should fall through to its normal fetch,
 * and passing everything would hide that. `fileSeeds` is data read from files
 * other than the manifest, keyed the same way (see `readSpeakingSeed`).
 */
export function seedFor(manifest, route, fileSeeds = null) {
  const key = seedKeyFor(route);
  if (!key) return null;
  // Seeds prepared by the build itself (the Speaking page's, which
  // `readSpeakingSeed` has already cut down to what the page shows today)
  // are looked up the same way. The manifest's own entry for that key is
  // never handed over: it has not been through that filter, so with no
  // prepared seed the page gets none and reads its list in the browser.
  const { [SPEAKING_SNAPSHOT_KEY]: _unfiltered, ...fromManifest } = manifest?.data ?? {};
  const data = { ...fromManifest, ...fileSeeds };
  const has = (name) => Object.prototype.hasOwnProperty.call(data, name);
  if (!has(key)) return null;
  const seed = { [key]: data[key] };
  for (const companion of SEED_COMPANIONS[key] || []) {
    if (has(companion)) seed[companion] = data[companion];
  }
  return seed;
}

/**
 * The file a route is written to, under `dist`.
 *
 * Refuses a route whose file would land outside `dist` (a `..` segment, for
 * example). Routes from the content manifest come from published content,
 * and the builder already skips an unsafe slug; this is the second layer, so
 * that no route, whatever produced it, can write anywhere but the build.
 */
export function outputPathFor(dist, route) {
  const clean = route.replace(/^\/+|\/+$/g, '');
  const out = clean ? join(dist, clean, 'index.html') : join(dist, 'index.html');
  const inside = relative(resolve(dist), resolve(out));
  // A `..` path segment, not any name that starts with two dots.
  if (!inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new Error(`route ${JSON.stringify(route)} would be written outside the build folder`);
  }
  return out;
}
