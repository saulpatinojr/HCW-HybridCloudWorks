/**
 * The published corpus, projected to the fields the pre-render manifest keeps.
 *
 * ## Why this route exists (T-718)
 *
 * `scripts/build-content-manifest.mjs` used to query Cosmos directly from a
 * GitHub-hosted runner. That single workload is what held the `0.0.0.0`
 * sentinel open on the Cosmos firewall — the documented "accept connections
 * from within Azure datacenters" switch, which admits any workload in any Azure
 * tenant at the network layer.
 *
 * Every way of closing that while keeping the query in CI was worse than the
 * finding: the firewall has no narrower control-plane action than
 * `Microsoft.DocumentDb/databaseAccounts/*​/write`, which also sets
 * `disableLocalAuth`, and a per-run window cannot be isolated from the read
 * because separate jobs get separate runner IPs. See
 * `docs/decisions/0025-cosmos-firewall-datacenter-sentinel.md`.
 *
 * So the query moves in here, where it runs from the integration subnet the
 * Cosmos firewall already admits, and the runner fetches the result over HTTP
 * instead. CI stops needing Cosmos data-plane access at all.
 *
 * ## Why it is safe to serve anonymously
 *
 * It returns published documents only — asserted in the query rather than
 * filtered afterwards — projected to explicit allowlists: `ARTICLE_FIELDS`,
 * `INTERVIEW_FIELDS` and `DESIGN_FIELDS` below. Every one of those fields is
 * already served by the public routes (`public/content`, `public/interviews`)
 * and rendered on a public page. There is no field here the site does not already
 * publish, and no unpublished document can reach it.
 *
 * What it *is* is a bulk endpoint: one request instead of ~120. That is a
 * convenience difference rather than a confidentiality one, and it is the
 * reason the workflow reaches it through a per-run origin window rather than
 * over the public Cloudflare hostname.
 *
 * ## Why it does not rate-limit
 *
 * Deliberate, and it is what makes the origin window work. `anonymousKey()`
 * throws in production when a request did not arrive through Cloudflare — that
 * is the origin lock — so any route that rate-limits anonymously is
 * unreachable from a runner hitting the origin directly. `/api/health` is
 * reachable through `deploy-functions.yml`'s existing window for exactly this
 * reason. This route follows it.
 *
 * ## What else it carries
 *
 * `sections` — how many published items each `/<provider>/<section>` page has,
 * so the pre-render can leave an empty one out of `sitemap.xml` (issue #373).
 * It is computed here rather than in the builder because three of the five
 * sections read containers the builder cannot see; see
 * `public-section-counts.js`, which owns every rule.
 *
 * `interviews` and `designs` — the published interviews and architecture
 * designs, each sent apart from the articles because each has a page of its
 * own: `/azure/interviews/<slug>` (ADR 0040, D6) and
 * `/<provider>/architecture-designs/<slug>` (#1628).
 *
 * `moved` — the published pieces that used to be at another address, each with
 * its name, its type and those addresses (cms/former-addresses.js, ADR 0063),
 * for the redirects the site is built with. Every one of them was a public
 * address; a piece that is not published is not on the list.
 */
import {
  CONTENT_VISIBILITY_FIELDS,
  NEVER_PUBLIC_STATUSES,
  PUBLIC_CONTENT_DETAIL_FIELDS,
  PUBLIC_INTERVIEW_DETAIL_FIELDS,
  SQL_NOT_SOFT_DELETED,
  SQL_PUBLIC_CLAUSE,
  isPublicDocument,
  projectFields,
  projectInterview as projectPublicInterview,
} from './public-reads.js';
import { countSections } from './public-section-counts.js';
import { cleanFormerAddresses } from './cms/former-addresses.js';
import { errorFacts } from './http/error-response.js';

// The fields the manifest keeps for an article live in their own file, which
// scripts/build-content-manifest.mjs imports too (#1845: one list, not two).
import { ARTICLE_FIELDS } from './public-article-fields.js';

export { ARTICLE_FIELDS };


/**
 * Keep only the allowlisted fields, and only when present.
 *
 * Named rather than spread: a spread would carry every field the document
 * happens to hold, which is the whole thing this route must not do.
 */
export function projectArticle(item) {
  const out = {};
  for (const field of ARTICLE_FIELDS) {
    if (item?.[field] !== undefined) out[field] = item[field];
  }
  return out;
}

/**
 * Statuses the manifest never lists, whatever else a document says: archived
 * and rejected, which are off the site by definition, and the statuses
 * public-reads.js already never serves (NEVER_PUBLIC_STATUSES, the Drafts
 * stage).
 */
export const OFF_SITE_STATUSES = Object.freeze([
  'archived',
  'rejected',
  ...NEVER_PUBLIC_STATUSES,
]);

/**
 * `NOT IS_STRING` first: a document with no contentStatus, or a null one, is
 * not off the site on that account, and `IN` on a missing field is undefined
 * in Cosmos, which NOT would leave undefined and the WHERE would drop.
 */
const SQL_NOT_OFF_SITE =
  '(NOT IS_STRING(c.contentStatus) OR NOT (c.contentStatus IN ' +
  `(${OFF_SITE_STATUSES.map((s) => `"${s}"`).join(', ')})))`;

/**
 * The published-only predicate: the public API's own clauses, so the manifest
 * and the API agree by construction (AP-F13, #937), and nothing archived or
 * rejected. Asserted in the QUERY rather than filtered after, so an
 * unpublished article cannot reach a public URL through an oversight here.
 *
 * `SQL_PUBLIC_CLAUSE` and `SQL_NOT_SOFT_DELETED` are what the public list
 * route and the section counts query with, and they mirror isPublicDocument,
 * which the public detail route serves an article by. This predicate used to
 * be its own three words (`contentStatus = 'published' OR Status =
 * 'Published' OR status = 'published'`), and they disagreed with the API both
 * ways: a document archived from Live Pages that still carried a lowercase
 * `status: 'published'`, a soft-deleted one, or one saying only `Status:
 * 'Published'` was pre-rendered and listed in the sitemap while the API
 * answered 404 for it, and a live document in any other status was served
 * but never pre-rendered. A pre-rendered page is the article's whole body in
 * static HTML, so the first of those is the one that mattered.
 *
 * Narrower than the API by archived and rejected and by nothing else (the
 * API refuses drafting too). The archive and reject appliers
 * (cms/content-status.js) write `Live: false` and retire the legacy `Status`
 * word, so a page taken down since then fails `SQL_PUBLIC_CLAUSE` already;
 * an older one archived or rejected under a legacy `Status: 'Live'`, or
 * still flagged `Live: true`, does not, and is kept out here by its status.
 */
export const PUBLISHED_PREDICATE = `${SQL_PUBLIC_CLAUSE} AND ${SQL_NOT_SOFT_DELETED} AND ${SQL_NOT_OFF_SITE}`;

/**
 * PROJECTED IN SQL, not just in JavaScript.
 *
 * The first version selected `*` and relied on `projectArticle` to drop the
 * rest. That was correct and wasteful: Cosmos returned whole documents —
 * article bodies and every internal field — across the wire for a daily bulk
 * read, and the allowlist was enforced only after they had already arrived in
 * the app's memory. Projecting here means the fields never leave the database.
 *
 * `c["Published At"]`-style bracket quoting is what handles the spaced and
 * cased names in the list (`Published At`, `Cloud Provider`, `Source URL`,
 * `CD Url`); `public-reads.js` builds LIST_PROJECTION the same way, which is
 * the proven form in this repository rather than one invented here.
 *
 * Built FROM `ARTICLE_FIELDS` rather than written out, so the projection and
 * the allowlist cannot disagree — a field added to one is in the other by
 * construction.
 *
 * `projectArticle` still runs on the result and is not redundant: it is what
 * holds if this query is ever edited back to `*`, and it costs one pass over
 * an object whose keys are already correct.
 */
const ARTICLE_PROJECTION = ARTICLE_FIELDS.map((field) => `c["${field}"]`).join(', ');

/**
 * Interviews and architecture designs are not articles, so the article corpus
 * leaves both out and a query of their own below carries each.
 *
 * - An interview has its own page at /azure/interviews/<slug> and its own
 *   public routes (ADR 0040, D6).
 * - A design has its own page at /<provider>/architecture-designs/<slug>
 *   (#1628). As an article it was pre-built at /<provider>/blog/<slug>, a
 *   page the blog list never links to (useBlogData leaves designs out),
 *   while its real address had no page at all.
 *
 * A document with no `type` is a blog post and stays in the articles.
 */
const SQL_NOT_OWN_PAGE =
  '(NOT IS_STRING(c.type) OR LOWER(c.type) != "interview") AND ' +
  '(NOT IS_STRING(c.type) OR LOWER(c.type) != "architecture")';
const SQL_IS_INTERVIEW = 'LOWER(c.type) = "interview"';
const SQL_IS_DESIGN = 'LOWER(c.type) = "architecture"';

export const PUBLISHED_QUERY = `SELECT ${ARTICLE_PROJECTION} FROM c WHERE ${PUBLISHED_PREDICATE} AND ${SQL_NOT_OWN_PAGE}`;

/**
 * The fields the manifest keeps per interview: exactly the public detail
 * route's allowlist, so the pre-rendered page and the live page read the
 * same shape. `scripts/build-content-manifest.mjs` imports the same list
 * (PUBLIC_INTERVIEW_DETAIL_FIELDS) rather than keeping a copy (#1845).
 */
export const INTERVIEW_FIELDS = PUBLIC_INTERVIEW_DETAIL_FIELDS;

/**
 * Projected with the visibility fields as well, so `isPublicDocument` can
 * re-check every row in code the way the public route does; the visibility
 * fields are dropped again by `projectInterview`.
 */
const INTERVIEW_PROJECTION = [...INTERVIEW_FIELDS, ...CONTENT_VISIBILITY_FIELDS]
  .map((field) => `c["${field}"]`)
  .join(', ');

export const PUBLISHED_INTERVIEW_QUERY = `SELECT ${INTERVIEW_PROJECTION} FROM c WHERE ${PUBLISHED_PREDICATE} AND ${SQL_IS_INTERVIEW}`;

/**
 * Keep only the interview allowlist, nested shapes included: the same
 * projection the public detail route answers with, so the pre-rendered page
 * carries exactly what the live page would (and no editorial flag an item
 * of `qa` may hold).
 */
export function projectInterview(item) {
  return projectPublicInterview(item, INTERVIEW_FIELDS);
}

/**
 * The fields the manifest keeps per design: exactly what `public/content`
 * answers for one item (PUBLIC_CONTENT_DETAIL_FIELDS), so the pre-built
 * design page holds what the design page fetches in the browser (#1628).
 *
 * The SAME LIST, not a narrower one, and that is the point. A page built
 * from a seed does not fetch again in the browser (usePublicData), so a seed
 * that kept fewer fields would show readers less than they see today: no
 * diagram, no Well-Architected review, no costs. And it exposes nothing new:
 * every field here is already served anonymously by `public/content`.
 *
 * Not duplicated in `scripts/build-content-manifest.mjs`, unlike the article
 * and interview lists: the builder keeps a design as this route sends it,
 * because a second copy of the list would be one more place for the seed to
 * differ from the API's answer.
 */
export const DESIGN_FIELDS = PUBLIC_CONTENT_DETAIL_FIELDS;

/**
 * Projected with the visibility fields as well, so `isPublicDocument` can
 * re-check every row in code the way the public route does; the visibility
 * fields that are not on the detail list are dropped again by `projectDesign`.
 */
const DESIGN_PROJECTION = [...new Set([...DESIGN_FIELDS, ...CONTENT_VISIBILITY_FIELDS])]
  .map((field) => `c["${field}"]`)
  .join(', ');

/**
 * Newest first, as `public/content` picks among documents sharing a slug
 * (`ORDER BY c._ts DESC` in getContent): the builder keeps the first design
 * per slug, so the built page and the live page show the same one.
 *
 * `content` ONLY, although `public/content` also falls back to the legacy
 * `blogs` container. Deliberate, and the same trade as the articles above:
 * nothing creates documents in `blogs` any more (its only writes are patches
 * to documents already there), and the section counts, which do read both
 * containers (public-section-counts.js), counted no design in `blogs`, on
 * 2026-09-07 and in the manifest of 2026-11-07. A design found there one day
 * would get no built page and answer 404 to a crawler, as every design did
 * before #1628; it would not break the build.
 */
export const PUBLISHED_DESIGN_QUERY = `SELECT ${DESIGN_PROJECTION} FROM c WHERE ${PUBLISHED_PREDICATE} AND ${SQL_IS_DESIGN} ORDER BY c._ts DESC`;

/**
 * The published pieces that carry former addresses. `ARRAY_LENGTH` of a
 * missing field is undefined in Cosmos, which leaves the piece out.
 */
export const MOVED_QUERY =
  `SELECT ${['slug', 'Slug', 'type', 'formerAddresses', ...CONTENT_VISIBILITY_FIELDS].map((field) => `c["${field}"]`).join(', ')} ` +
  `FROM c WHERE ${PUBLISHED_PREDICATE} AND ARRAY_LENGTH(c.formerAddresses) > 0`;

/** One moved piece: its name, its type and where it used to be. */
const projectMoved = (item) => ({
  slug: item.slug || item.Slug || '',
  type: item.type || '',
  formerAddresses: cleanFormerAddresses(item.formerAddresses),
});

/** The moved pieces out of the query's rows, held to the public rule again. */
const movedPieces = (rows) =>
  (Array.isArray(rows) ? rows : [])
    .filter(isPublicDocument)
    .map(projectMoved)
    .filter((piece) => piece.slug && piece.formerAddresses.length > 0);

/** Keep only the design allowlist: the projection `public/content` answers with. */
export function projectDesign(item) {
  return projectFields(item, DESIGN_FIELDS);
}

export function createPublicContentManifestHandlers({ store }) {
  return {
    /** GET /api/public/content-manifest */
    async getManifest(_request, context) {
      try {
        // Side by side: the corpus and the section counts read different
        // containers and neither waits on the other.
        //
        // ONE try/catch over both, so a failure counting sections fails the
        // whole route. That is deliberate. The alternative — answer 200 with
        // the corpus and no counts — is a quiet degradation whose visible
        // effect is thirty-three empty pages returning to the sitemap on the
        // next frontend deploy. A 500 fails `publish-content-manifest.yml`
        // loudly, leaves the committed manifest and its counts in place, and
        // is fixed by re-running.
        const [rows, interviewRows, designRows, movedRows, sections] = await Promise.all([
          store.queryDocs('content', PUBLISHED_QUERY, []),
          store.queryDocs('content', PUBLISHED_INTERVIEW_QUERY, []),
          store.queryDocs('content', PUBLISHED_DESIGN_QUERY, []),
          store.queryDocs('content', MOVED_QUERY, []),
          countSections({ store }),
        ]);
        const items = (Array.isArray(rows) ? rows : []).map(projectArticle);
        const interviews = (Array.isArray(interviewRows) ? interviewRows : [])
          .filter(isPublicDocument)
          .map(projectInterview);
        const designs = (Array.isArray(designRows) ? designRows : [])
          .filter(isPublicDocument)
          .map(projectDesign);
        return {
          status: 200,
          // `sections` is null when a counting read filled its window; the
          // builder treats anything but an object as "no counts from the
          // route" and falls back, which drops no route it would not have
          // dropped before. `interviews` are the published interviews
          // (ADR 0040, D6), for the /azure/interviews routes and seeds.
          // `designs` are the published architecture designs (#1628), for
          // the /<provider>/architecture-designs routes and seeds.
          jsonBody: {
            success: true,
            items,
            count: items.length,
            interviews,
            designs,
            moved: movedPieces(movedRows),
            sections,
          },
          // The build reads this once a day and commits the result; a cached
          // copy would silently pre-render yesterday's corpus.
          headers: { 'Cache-Control': 'no-store' },
        };
      } catch (error) {
        context?.error?.('public content manifest failed', errorFacts(error));
        return { status: 500, jsonBody: { success: false, error: 'manifest_unavailable' } };
      }
    },
  };
}
