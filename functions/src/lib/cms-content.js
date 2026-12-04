/**
 * Content CRUD handler logic, ported from Site-Main cms-functions.js.
 *
 * Source semantics preserved (listContentItems :6622, getContentItem :3278):
 *   - list: optional contentStatus filter, limit clamped to LIST_MAX_LIMIT
 *     (500; default 25), NO ordering by default — the source query has no
 *     orderBy, and adding one would change which items appear under the
 *     limit. `?sort=` opts a caller in (LIST_SORT_FIELDS). Live Pages asked
 *     for `publishedAt` (ADR 0033 §1) until #1992; it now asks for
 *     `public=true` (liveClause, held to isPublicDocument after the query)
 *     ordered by `_ts`, which every document carries, because an ORDER BY
 *     on `publishedAt` leaves out a page with no publish date.
 *   - `?kind=` and `?ideaOrigin=` (ADR 0033 §4) match the stored field OR,
 *     for a record that predates the taxonomy, the value its `type` /
 *     `source` derives to — so the filter agrees with the chip the list shows.
 *   - `?search=` (or `?q=`, AP-F6 #930) matches a substring of the title or
 *     summary under either casing the ingestion paths write, case-
 *     insensitively and from the index; the term is bounded
 *     (LIST_SEARCH_MIN_CHARS..LIST_SEARCH_MAX_CHARS) as `sort` and `limit` are.
 *   - list returns the admin snapshot PROJECTION, not whole documents. Content
 *     bodies (postContent etc.) are large; the queue UI reads only these
 *     fields. Firestore `.select(...)` becomes a Cosmos SELECT projection.
 *   - get: accepts contentId via GET query or POST body, exactly as the
 *     source does; 400 without it, 404 when absent.
 *
 * Auth is the two-gate role guard (lib/auth/require-role.js), replacing the
 * stub-era requireAdminClaims middleware whose audience config (ENTRA_CLIENT_ID)
 * no longer exists in the infrastructure.
 */

import {
  derivedKindTypes,
  derivedOriginSources,
} from "./cms/taxonomy-fields.js";
import { errorFacts } from './http/error-response.js';
import { isPublicDocument, SQL_PUBLIC_DOCUMENT } from './public-read-rules.js';
import {
  answerWithoutHiddenOrigins,
  mayFilterByOrigin,
  originFilterClause,
} from './page-links/origin-ref.js';
import { isAgentUser } from './agent-content/keys.js';

/**
 * For an agent key, the piece's copy of a recording's title (#2096) as
 * `{ recordingTitle }`, to sit at the top of a versions answer: a version
 * row keeps the title the piece had when it was saved, and carries no copy
 * of its own, so the clean-up (page-links/origin-ref.js,
 * withoutHiddenOrigins) reads this one for every row under it and then
 * drops it. Nothing for a person, whose answer is not cleaned, so no read.
 */
async function copiedTitleForKey(store, user, contentId) {
  if (!isAgentUser(user)) return {};
  const piece = await store.readDoc("content", contentId, contentId);
  const copy = piece?.recordingTitle;
  return typeof copy === "string" && copy ? { recordingTitle: copy } : {};
}

/**
 * Ported verbatim from Site-Main cms-functions.js:2211
 * (ADMIN_CONTENT_SNAPSHOT_FIELDS). The duplicate casings and spaced names
 * ('CD Url', 'Created At', 'Published At', 'Cover Image') are real field names
 * written by different ingestion paths — project all of them or the queue UI
 * shows "Not provided" for data that exists.
 */
export const ADMIN_CONTENT_SNAPSHOT_FIELDS = [
  "Title",
  "title",
  "Summary",
  "summary",
  "sourceUrl",
  "sourceUrls",
  "sourceFeed",
  "CD Url",
  "type",
  "contentType",
  "publishTarget",
  "targetLandingZone",
  "Cloud Provider",
  "cloudProvider",
  "contentStatus",
  "Live",
  "fetchedAt",
  "createdAt",
  "Created At",
  "updatedAt",
  "reviewedAt",
  "publishedAt",
  "Published At",
  "publishedDate",
  "datePublished",
  "pubDate",
  "keyTopics",
  "Tags",
  "aiTags",
  "forgeGrade",
  "forgeMeta",
  "slug",
  "Slug",
  "category",
  "wordCount",
  "readTime",
  "source",
  "altCoverImage",
  "coverImage",
  "Cover Image",
  "heroImageUrl",
  "contentImageUrl",
  "secondaryImageUrls",
  "aiImageUrls",
  "slugPageUrl",
  "publishedUrl",
  "publicUrl",
  "curatedSubpagePath",
  "format",
  // Workflow-page fields (EditorList/LivePages/Calendar/Published read these
  // from list rows; they came for free when the pages fetched whole docs):
  "Status",
  "scheduledPublishDate",
  "softDeletedAt",
  "softDeleteExpiresAt",
  "archivedAt",
  "blogEditedAt",
  "blogPublishedAt",
  "blogUrl",
  "publishedContentId",
  "sourceContentId",
  "provider",
  "critiqueVerdict",
  "critiqueGenericityScore",
  "critiqueSpecificityScore",
  "critiqueIssues",
  "draftRevised",
  // When Drafts' Send to In Review moved it into the Review Queue: an article
  // written on the page has no fetchedAt, so the queue orders it by this
  // (admin-snapshots.js reviewWaitingSince).
  "sentToReviewAt",
  // Taxonomy (ADR 0033 §4): what the item becomes, how it became an idea.
  "kind",
  "ideaOrigin",
  // The admin Page that sent it into the Pipeline (#1886, page-links/origin-ref.js).
  "originRef",
  // A title an AI draft copied from a recording (#2096): listed so the
  // answer to an agent key can show a neutral title in its place
  // (page-links/origin-ref.js, withoutHiddenOrigins, which then drops it).
  "recordingTitle",
];

export const LIST_DEFAULT_LIMIT = 25;
// 500 matches the workflow pages' fetch windows (EditorList/LivePages/
// Calendar asked Firestore for 500-doc windows); RPC callers pass no limit
// and keep the source default of 25.
export const LIST_MAX_LIMIT = 500;

/** `c["Cover Image"]` quoting handles the spaced/cased field names. */
const PROJECTION = [
  "c.id",
  ...ADMIN_CONTENT_SNAPSHOT_FIELDS.map((f) => `c["${f}"]`),
].join(", ");

/**
 * The fields a caller may order by, newest first. Each is a timestamp the
 * pipeline writes on the documents the caller is listing; a document missing
 * the field is excluded by Cosmos ORDER BY, which is why the default stays
 * unordered and the choice is the caller's.
 */
export const LIST_SORT_FIELDS = Object.freeze([
  "publishedAt",
  "updatedAt",
  "fetchedAt",
  "createdAt",
  // The time Cosmos last wrote the document. Cosmos sets it on every
  // document and the container's `/*` index covers it, so ordering by it
  // leaves nothing out; Live Pages and the Link Hub ask for it (#1992).
  "_ts",
]);

/**
 * The bounds on a `?search=` term. `sort` is allowlisted and `limit` is
 * clamped; before these the term alone was unbounded, so one character
 * matched most of the container and a multi-kilobyte needle was carried
 * into the query (AP-F6, #930). Outside them the list answers the 400 the
 * sort path answers. Measured on the trimmed term; a blank term is no
 * search at all, not a short one. A page that sends the term mirrors
 * these, so a keystroke below the minimum never becomes a request.
 */
export const LIST_SEARCH_MIN_CHARS = 2;
export const LIST_SEARCH_MAX_CHARS = 100;

/** The version rows a History dialog lists: everything but the body itself. */
const VERSION_LIST_PROJECTION = [
  "c.id",
  "c.contentId",
  "c.title",
  "c.summary",
  "c.versionCreatedAt",
  "c.versionCreatedBy",
  "c.versionReason",
  "c.updatedFields",
  "c.tags",
  "c.authorName",
  "c.publishedDate",
  "LENGTH(c.draft) AS draftChars",
].join(", ");
export const VERSIONS_LIST_LIMIT = 50;

/** `kind` filter: stored, or derived from `type` when nothing is stored. */
export function kindFilterClause(kind, parameters) {
  const types = derivedKindTypes(kind);
  parameters.push({ name: "@kind", value: kind });
  if (types.length === 0) return "c.kind = @kind";
  parameters.push({ name: "@kindTypes", value: types });
  return (
    '(c.kind = @kind OR ((NOT IS_DEFINED(c.kind) OR c.kind = null OR c.kind = "") ' +
    "AND ARRAY_CONTAINS(@kindTypes, LOWER(c.type))))"
  );
}

/** `ideaOrigin` filter: stored, or derived from `source` when nothing is stored. */
export function ideaOriginFilterClause(ideaOrigin, parameters) {
  const { sources, includesUnknownSource, knownSources } =
    derivedOriginSources(ideaOrigin);
  parameters.push({ name: "@ideaOrigin", value: ideaOrigin });
  const unset =
    '(NOT IS_DEFINED(c.ideaOrigin) OR c.ideaOrigin = null OR c.ideaOrigin = "")';
  const derived = [];
  if (sources.length) {
    parameters.push({ name: "@originSources", value: sources });
    derived.push("ARRAY_CONTAINS(@originSources, c.source)");
  }
  if (includesUnknownSource) {
    parameters.push({ name: "@knownSources", value: knownSources });
    derived.push("NOT ARRAY_CONTAINS(@knownSources, c.source)");
  }
  if (derived.length === 0) return "c.ideaOrigin = @ideaOrigin";
  return `(c.ideaOrigin = @ideaOrigin OR (${unset} AND (${derived.join(" OR ")})))`;
}

const json = (status, body) => ({
  status,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

// ── the list query ──────────────────────────────────────────────────────────

const queryText = (query, key) => String(query.get(key) || "").trim();
const queryLower = (query, key) => queryText(query, key).toLowerCase();

/** `?status=a,b`: one status is an equality, several an ARRAY_CONTAINS. */
function statusClause(statusParam, parameters) {
  const statuses = statusParam
    ? statusParam
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  if (statuses.length === 1) {
    parameters.push({ name: "@status", value: statuses[0] });
    return "c.contentStatus = @status";
  }
  if (statuses.length > 1) {
    parameters.push({ name: "@statuses", value: statuses });
    return "ARRAY_CONTAINS(@statuses, c.contentStatus)";
  }
  return null;
}

/** `?type=`: case-insensitive (Frameworks/CoderCorner boards). */
function typeClause(type, parameters) {
  if (!type) return null;
  parameters.push({ name: "@type", value: type });
  return "LOWER(c.type) = @type";
}

/**
 * `?search=`: a substring of the title or summary, under both casings the
 * module header names, compared case-insensitively by CONTAINS's third
 * argument. The form this replaces, `CONTAINS(LOWER(field), @lowered)`, is
 * the one Cosmos DB documents as not using the index at all (a full scan:
 * every item of the container loaded, ~70k here across every partition;
 * query advisor QA1006), where CONTAINS on the field itself is a full
 * index scan: the path's distinct indexed values are read and only the
 * matches are loaded.
 *   https://learn.microsoft.com/azure/cosmos-db/index-overview#index-usage
 *   https://learn.microsoft.com/azure/cosmos-db/nosql/query/contains
 *   https://learn.microsoft.com/azure/cosmos-db/nosql/query/lower
 * The parameter keeps the caller's casing: the comparison ignores it, and
 * lowering it here would only suggest the predicate needed it.
 */
function searchClause(search, parameters) {
  if (!search) return null;
  parameters.push({ name: "@search", value: search });
  return (
    "(CONTAINS(c.title, @search, true) OR " +
    'CONTAINS(c["Title"], @search, true) OR ' +
    "CONTAINS(c.summary, @search, true) OR " +
    'CONTAINS(c["Summary"], @search, true))'
  );
}

/**
 * `?live=true` lists the documents whose Live flag is set (the Editor's live
 * board reads that). `?public=true` lists what a visitor can open instead,
 * the public site's own rule in SQL (SQL_PUBLIC_DOCUMENT, #1992), and takes
 * the place of `live=true` when both are sent. Live Pages and the Link Hub
 * send `public=true&sort=_ts` (publicPieces.js). A server from before #1992
 * refuses `sort=_ts` with 400, and the browser then reads `live=true` and the
 * published statuses separately and merges them, so the pages work against
 * either server.
 */
function isPublicQuery(query) {
  return query.get("public") === "true";
}

function liveClause(query) {
  if (isPublicQuery(query)) return `(${SQL_PUBLIC_DOCUMENT})`;
  return query.get("live") === "true" ? "c.Live = true" : null;
}

/**
 * GET /api/cms/content's query string as the Cosmos query and its
 * parameters, or `{ error }` for a sort field the list does not offer or
 * a search term outside LIST_SEARCH_MIN_CHARS..LIST_SEARCH_MAX_CHARS.
 */
export function buildListQuery(query) {
  const sort = queryText(query, "sort");
  if (sort && !LIST_SORT_FIELDS.includes(sort)) {
    return { error: `sort must be one of: ${LIST_SORT_FIELDS.join(", ")}` };
  }
  const search = queryText(query, "search") || queryText(query, "q");
  if (
    search &&
    (search.length < LIST_SEARCH_MIN_CHARS ||
      search.length > LIST_SEARCH_MAX_CHARS)
  ) {
    return {
      error: `search must be ${LIST_SEARCH_MIN_CHARS} to ${LIST_SEARCH_MAX_CHARS} characters`,
    };
  }
  // `?limit=abc` produced `TOP NaN` (a 500 carrying raw Cosmos error
  // text) and `?limit=0` produced `TOP 0` (a silently empty list). Same
  // clamp the four sibling handlers use (T-310).
  const max = Math.min(
    Math.max(Number(query.get("limit")) || LIST_DEFAULT_LIMIT, 1),
    LIST_MAX_LIMIT,
  );
  const parameters = [{ name: "@limit", value: max }];
  const kind = queryLower(query, "kind");
  const ideaOrigin = queryLower(query, "ideaOrigin");
  // `?originPage=ambassador&originId=<program id>`: the pieces one Page sent (#1886).
  const origin = originFilterClause(
    queryText(query, "originPage"),
    queryText(query, "originId"),
    parameters,
  );
  if (origin.error) return { error: origin.error };
  // Each clause pushes its own parameters; Cosmos binds them by name, so the
  // order they are pushed in does not matter.
  const clauses = [
    statusClause(queryText(query, "status"), parameters),
    liveClause(query),
    typeClause(queryLower(query, "type"), parameters),
    kind ? kindFilterClause(kind, parameters) : null,
    ideaOrigin ? ideaOriginFilterClause(ideaOrigin, parameters) : null,
    origin.clause,
    searchClause(search, parameters),
  ].filter(Boolean);

  let text = `SELECT TOP @limit ${PROJECTION} FROM c`;
  if (clauses.length > 0) text += ` WHERE ${clauses.join(" AND ")}`;
  if (sort) text += ` ORDER BY c["${sort}"] DESC`;
  return { query: text, parameters };
}

// ── the handlers ────────────────────────────────────────────────────────────

/**
 * Every handler: the editor role, then the body, then one place a failure
 * is logged under `name` and answered as `failure` — never error.message,
 * which is raw Cosmos text on these paths and can carry query structure.
 */
function guarded(guard, { name, failure }, fn, store = null) {
  return async (request, context) => {
    const auth = await guard.requireRole(request, "editor");
    if (auth.error) return auth.error;
    try {
      const response = await fn(request, context, auth);
      // The agent key never sees where a piece came from for a Page its key may not
      // read (page-links/origin-ref.js, review of #1890).
      return store ? await answerWithoutHiddenOrigins(store, auth.user, response) : response;
    } catch (error) {
      context.error(`${name} failed:`, errorFacts(error));
      return json(500, { error: failure });
    }
  };
}

/** The content id of a get: the query on GET, the JSON body otherwise. */
async function contentIdOf(request) {
  if (String(request.method).toUpperCase() === "GET") {
    return request.query.get("contentId");
  }
  const body = await request.json().catch(() => null);
  return body?.contentId;
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard role guard (default-guard.js in prod)
 * @param {{ queryDocs: Function, readDoc: Function, deleteDoc: Function }} deps.store
 */
export function createCmsContentHandlers({
  guard,
  store,
  onContentDeleted = null,
}) {
  const guardedHere = (options, fn) => guarded(guard, options, fn, store);
  return {
    /**
     * GET /api/cms/content — source: listContentItems.
     * status accepts a comma-separated list (the workflow pages query
     * multi-status windows); live=true filters to c.Live = true, and
     * public=true to what a visitor can open (liveClause); type
     * filters case-insensitively (Frameworks/CoderCorner boards); kind and
     * ideaOrigin filter on the taxonomy (stored or derived); sort orders by
     * one of LIST_SORT_FIELDS, newest first; search (or q) finds a title or
     * summary substring, case-insensitively, LIST_SEARCH_MIN_CHARS to
     * LIST_SEARCH_MAX_CHARS long.
     */
    list: guardedHere(
      { name: "listContentItems", failure: "Failed to list content items" },
      async (request, context, auth) => {
        const built = buildListQuery(request.query);
        if (built.error) return json(400, { error: built.error });
        // Filtering by a Page the agent key may not read would tell it which pieces
        // that Page sent, so the filter is refused rather than emptied.
        const originPage = queryText(request.query, "originPage");
        if (!(await mayFilterByOrigin(store, auth.user, originPage))) {
          return json(403, { error: "This key may not list by that Page." });
        }
        const rows = await store.queryDocs(
          "content",
          built.query,
          built.parameters,
        );
        // `public=true` is answered by the rule itself: the SQL is a wide
        // first pass (SQL_PUBLIC_DOCUMENT), so a page may hold fewer rows than
        // `limit` after this, and a short page does not mean the list ended.
        const items = isPublicQuery(request.query)
          ? rows.filter(isPublicDocument)
          : rows;
        return json(200, { success: true, items, total: items.length });
      },
    ),

    /** GET|POST /api/cms/content/item — source: getContentItem */
    get: guardedHere(
      { name: "getContentItem", failure: "Failed to get content item" },
      async (request) => {
        const contentId = await contentIdOf(request);
        if (!contentId) return json(400, { error: "contentId required" });
        const item = await store.readDoc("content", contentId, contentId);
        if (!item)
          return json(404, { error: `content ${contentId} not found` });
        return json(200, { success: true, item });
      },
    ),

    /**
     * GET /api/cms/content/{id}/versions — the saved versions of one record,
     * newest first, without bodies (ADR 0033 §1: content_versions was written
     * on every save and read by nothing). Editor role: the same role that
     * writes them.
     */
    listVersions: guardedHere(
      {
        name: "listContentVersions",
        failure: "Failed to list content versions",
      },
      async (request, context, auth) => {
        const contentId = request.params?.id;
        if (!contentId) return json(400, { error: "id required" });
        const versions = await store.queryDocs(
          "content_versions",
          `SELECT TOP ${VERSIONS_LIST_LIMIT} ${VERSION_LIST_PROJECTION} FROM c WHERE c.contentId = @contentId ORDER BY c.versionCreatedAt DESC`,
          [{ name: "@contentId", value: contentId }],
        );
        return json(200, {
          success: true,
          contentId,
          versions,
          limit: VERSIONS_LIST_LIMIT,
          ...(await copiedTitleForKey(store, auth.user, contentId)),
        });
      },
    ),

    /** GET /api/cms/content/{id}/versions/{versionId} — one version, body included. */
    getVersion: guardedHere(
      { name: "getContentVersion", failure: "Failed to read content version" },
      async (request, context, auth) => {
        const contentId = request.params?.id;
        const versionId = request.params?.versionId;
        if (!contentId || !versionId)
          return json(400, { error: "id and versionId required" });
        // Partitioned by /contentId (the manifest's one non-/id container).
        const version = await store.readDoc(
          "content_versions",
          versionId,
          contentId,
        );
        if (!version || version.contentId !== contentId) {
          return json(404, { error: `version ${versionId} not found` });
        }
        return json(200, {
          success: true,
          version,
          ...(await copiedTitleForKey(store, auth.user, contentId)),
        });
      },
    ),

    // Creation lives in cms/content-create.js (full source semantics: dedup,
    // quality gate). The interim raw-upsert `save` placeholder is retired —
    // a validation-free write path must not coexist with the real one.

    /** DELETE /api/cms/content/{id} — blob cleanup still pending, as before. */
    remove: guardedHere(
      { name: "cmsDeleteContent", failure: "Failed to delete content" },
      async (request, context) => {
        const id = request.params.id;
        if (!id) return json(400, { error: "id required" });
        await store.deleteDoc("content", id);
        // The change feed never delivers a delete (T-324): the dashboard
        // counters are moved here, best-effort.
        if (onContentDeleted) {
          await onContentDeleted(id).catch((err) =>
            context.warn?.(
              `cmsDeleteContent: counters not updated after a delete: ${errorFacts(err)}`,
            ),
          );
        }
        return json(200, { success: true });
      },
    ),
  };
}
