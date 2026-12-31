/**
 * public-read-content.js — the content list and detail reads, and the published snapshots. Each read takes the store and the
 * request; public-reads.js wires them into createPublicReadHandlers.
 */
import { errorFacts } from './http/error-response.js';
import {
  CONTENT_DETAIL_PROJECTION,
  FETCH_WINDOW,
  LIST_DEFAULT_LIMIT,
  LIST_MAX_LIMIT,
  LIST_PROJECTION,
  LIST_SOURCE,
  PROVIDER_ALIASES,
  PUBLIC_CONTENT_DETAIL_FIELDS,
  PUBLIC_CONTENT_LIST_FIELDS,
  RETIRED_LIST_SOURCE,
  SLUG_CANDIDATES,
  SQL_NOT_SOFT_DELETED,
  SQL_PUBLIC_CLAUSE,
  isPublicDocument,
  json,
  projectFields,
  resolvePublishedDateValue,
  stripInternalFields,
} from './public-read-rules.js';

/**
 * GET /api/public/content?type=&provider=&limit=&offset=&source=
 * Returns each document projected to PUBLIC_CONTENT_LIST_FIELDS — in SQL,
 * and again in code — which is far more than card fields
 * (frameworkConcepts, featured, altCoverImageVariants, curatedSubpagePath,
 * costAnalysis, …) because the list consumers read them.
 *
 * Articles are read from `content` only. `source=blogs`, the older store, is
 * answered as an empty list without a read (ADR 0064); any other source is
 * refused.
 *
 * @param {object} request the Functions HTTP request
 * @param {object} context the invocation context, for error logging
 */
export async function listContent(store, request, context) {
  try {
    const type = String(request.query.get('type') || '')
      .trim()
      .toLowerCase();
    const provider = String(request.query.get('provider') || '')
      .trim()
      .toLowerCase();
    const requestedSource = String(request.query.get('source') || 'content').trim();
    if (requestedSource === RETIRED_LIST_SOURCE) {
      return json(200, { success: true, items: [], total: 0 }, 300);
    }
    if (requestedSource !== LIST_SOURCE) {
      return json(400, { error: 'Invalid source' });
    }
    const limit = Math.min(
      Math.max(Number(request.query.get('limit')) || LIST_DEFAULT_LIMIT, 1),
      LIST_MAX_LIMIT
    );
    const offset = Math.max(Number(request.query.get('offset')) || 0, 0);

    // The public filter runs in SQL so the TOP window counts published
    // documents rather than all documents, and the projection replaces
    // `SELECT *` so a list request stops transferring article bodies —
    // both halves of T-206. `isPublicDocument` still re-filters
    // every row below; see SQL_PUBLIC_CLAUSE for why both layers exist.
    const clauses = [SQL_PUBLIC_CLAUSE, SQL_NOT_SOFT_DELETED];
    const parameters = [];
    if (type) {
      clauses.push('LOWER(c.type) = @type');
      parameters.push({ name: '@type', value: type });
    }
    if (provider) {
      const labels = PROVIDER_ALIASES[provider] || [provider, provider.toUpperCase()];
      clauses.push(
        '(ARRAY_CONTAINS(@providers, c["Cloud Provider"]) OR ARRAY_CONTAINS(@providers, c["cloudProvider"]))'
      );
      parameters.push({ name: '@providers', value: labels });
    }
    // T-206 step 3, behind a flag so deploy order is safe in either
    // direction. With PUBLIC_LIST_SQL_ORDER=1 the window becomes the
    // NEWEST N documents instead of an arbitrary N — the last part of the
    // finding. `cp_sortDate` is a COMPUTED property (defined on every
    // document, '' when no date alias is present), which is what makes
    // this exempt from rule 2's "never ORDER BY a possibly-missing field":
    // it cannot be missing.
    //
    // Three preconditions, all three required, learned the hard way on
    // 2026-08-21 when the flag went live and every list call failed with
    // "The index path corresponding to the specified order-by item is
    // excluded": (1) apply-computed-sortdate.mjs --inspect clean;
    // (2) the property exists, which the Terraform apply now guarantees
    // (azapi_update_resource.cosmos_computed_properties, #816); (3) `/cp_sortDate/?` is
    // an INCLUDED PATH in the container's indexing policy — computed
    // properties are not covered by the `/*` wildcard (Cosmos docs), and an
    // ORDER BY on an unindexed property is an error, not a slow query.
    // infra/cosmos-containers.json carries the path for content.
    // The in-memory sort below stays either way — it is the authority on
    // order exactly as isPublicDocument is on visibility.
    const orderBy =
      process.env.PUBLIC_LIST_SQL_ORDER === '1' ? ' ORDER BY c.cp_sortDate DESC' : '';
    const query = `SELECT TOP ${FETCH_WINDOW} ${LIST_PROJECTION} FROM c WHERE ${clauses.join(' AND ')}${orderBy}`;

    const rows = await store.queryDocs(LIST_SOURCE, query, parameters);
    const matching = rows
      .filter(isPublicDocument)
      .sort((a, b) => resolvePublishedDateValue(b) - resolvePublishedDateValue(a));
    const items = matching
      .slice(offset, offset + limit)
      .map((doc) => projectFields(doc, PUBLIC_CONTENT_LIST_FIELDS));

    // `total` is the number of matching documents, not the size of this
    // page — it was measured after the slice, so it always equalled
    // `items.length` and any paginating consumer would have concluded there
    // was exactly one page (T-407).
    //
    // It is still bounded by FETCH_WINDOW, so on a collection larger than
    // that it under-reports. That is a smaller lie than the page size and
    // it is the honest one available without a second COUNT query; a
    // consumer that needs an exact total needs the cursor API tracked in
    // T-206.
    return json(200, { success: true, items, total: matching.length }, 300);
  } catch (error) {
    context.error('publicListContent failed:', errorFacts(error));
    return json(500, { error: 'Failed to list content' });
  }
}

/**
 * What the slug lookups select: the detail projection, and the piece's
 * stored `relations` beside it. The stored list is read only to work out
 * the public one (cms/relations-public.js); it is not on the response
 * allowlist, so `projectFields` never lets it through as stored.
 */
const DETAIL_SELECT = `${CONTENT_DETAIL_PROJECTION}, c["relations"]`;

/** What a piece covers when no reader of it was given: nothing. */
const noRelations = async () => [];

/**
 * The 200 for one public document: its allowlisted fields, and what it
 * covers as a visitor may be told it, `relations`, each with the related
 * record's name and link and only for a record that is itself public. The
 * field is left out when there is none to show.
 *
 * `relationsOf(store, doc)` works that list out. It is handed in by the
 * route's registration (cms/relations-public.js publicRelationsOf) and not
 * imported here: the build scripts and the website's tests load this file,
 * and that reader brings in the record sources and the publish rules, which
 * they have no use for. With none handed in, no relation is answered.
 */
async function detailAnswer({ store, relationsOf = noRelations }, doc) {
  const item = projectFields(doc, PUBLIC_CONTENT_DETAIL_FIELDS);
  const relations = await relationsOf(store, doc);
  if (relations.length > 0) item.relations = relations;
  // `source` is kept for a website built before ADR 0064: it reads the field
  // to leave out a copy from the older store.
  return json(200, { success: true, item, source: LIST_SOURCE }, 300);
}

/**
 * GET /api/public/content/{slugOrId} — id, then slug, then Slug, in
 * `content` and nowhere else. The older `blogs` store held copies of
 * articles that were taken down, and was read here until ADR 0064.
 *
 * The item is projected to PUBLIC_CONTENT_DETAIL_FIELDS: in SQL for the
 * slug lookups, and in code for both paths, since a point read by id
 * always returns the whole document. A piece that names related records
 * also carries `relations`, built by `detailAnswer` above.
 *
 * @param {object} request the Functions HTTP request
 * @param {object} context the invocation context, for error logging
 * @param {(store: object, doc: object) => Promise<object[]>} [relationsOf] what a piece covers, as a visitor may be told it (`detailAnswer`)
 */
export async function getContent(store, request, context, relationsOf) {
  try {
    const slugOrId = String(request.params.slugOrId || '').trim();
    if (!slugOrId) return json(400, { error: 'slugOrId required' });

    const byId = await store.readDoc(LIST_SOURCE, slugOrId, slugOrId);
    if (byId && isPublicDocument(byId)) {
      return await detailAnswer({ store, relationsOf }, byId);
    }
    for (const field of ['slug', 'Slug']) {
      const rows = await store.queryDocs(
        LIST_SOURCE,
        `SELECT TOP ${SLUG_CANDIDATES} ${DETAIL_SELECT} FROM c WHERE c["${field}"] = @slug ORDER BY c._ts DESC`,
        [{ name: '@slug', value: slugOrId }]
      );
      // `find`, not `rows[0] && isPublicDocument(...)`. Filtering after
      // taking one row meant a published article 404'd whenever an
      // unpublished document happened to share its slug and win the
      // arbitrary pick (T-305).
      const match = rows.find(isPublicDocument);
      if (match) return await detailAnswer({ store, relationsOf }, match);
    }
    // Non-public and missing answer identically — see header rule 1.
    return json(404, { error: 'Content not found' });
  } catch (error) {
    context.error('publicGetContent failed:', errorFacts(error));
    return json(500, { error: 'Failed to get content' });
  }
}

/**
 * GET /api/public/snapshots/{id} — the build-time projections that
 * PublishSnapshotButton writes. Allowlisted to the two snapshots public
 * pages consume; this endpoint must not become a generic container read.
 */
export async function getSnapshot(store, request, context) {
  const PUBLIC_SNAPSHOTS = new Set(['certifications', 'speakerevents']);
  try {
    const id = String(request.params.id || '').trim();
    if (!PUBLIC_SNAPSHOTS.has(id)) return json(404, { error: 'Snapshot not found' });
    const doc = await store.readDoc('_snapshots', id, id);
    if (!doc) return json(404, { error: 'Snapshot not found' });

    // Defence in depth. The publish-side sanitizers
    // (lib/snapshots-publish.js) are the real boundary — they decide which
    // fields exist in the stored snapshot at all. But stripInternalFields
    // used to be applied to the wrapper only, so `createdBy` and
    // `updatedBy` inside items[] were never reached, and a collection with
    // no sanitizer leaked wholesale (T-201).
    //
    // Descending here means a future snapshot collection added without a
    // sanitizer still cannot publish admin emails. It is not a substitute
    // for the sanitizer: a missing one still leaks every non-internal
    // field, and display:false rows.
    const snapshot = stripInternalFields(doc);
    if (Array.isArray(snapshot.items)) {
      snapshot.items = snapshot.items.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? stripInternalFields(item)
          : item
      );
    }
    return json(200, { success: true, snapshot }, 600);
  } catch (error) {
    context.error('publicGetSnapshot failed:', errorFacts(error));
    return json(500, { error: 'Failed to get snapshot' });
  }
}
