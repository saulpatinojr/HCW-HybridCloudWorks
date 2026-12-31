/**
 * The public reads of published content: the list, its count and one piece.
 *
 * Split out of publicApi.js, which re-exports them, so callers and tests keep
 * importing from there.
 */
import { publicGet } from './publicApiGet';

/**
 * Rows requested when a caller wants "the published corpus" (T-716).
 *
 * The three hooks that do this asked for 200, 250 and 150 — three DIFFERENT
 * urls for one intent, which defeats any sharing between them. One constant
 * means one url, so the dedupe below actually applies; 250 is the largest of
 * the previous values, so no caller loses rows. The dedupe is `publicGet`'s
 * cache, in publicApiGet.js.
 */
export const PUBLIC_CORPUS_LIMIT = 250;

/**
 * GET public/content — published documents, newest first.
 * @param {object} [options]
 * @param {string} [options.type] - canonical content type (e.g. 'architecture')
 * @param {string} [options.provider] - provider key; the server expands the
 *   spelling aliases ('gcp' matches 'Google Cloud', etc.)
 * @param {number} [options.limit]
 * @param {number} [options.offset]
 * @param {string} [options.source] - 'blogs', the older store, which only the
 *   admin pages ask for; a server since ADR 0064 answers it with an empty list
 * @returns {Promise<object[]>} published documents, each projected by the
 *   server to an allowlist of fields (PUBLIC_CONTENT_LIST_FIELDS in
 *   functions/src/lib/public-reads.js); a field not on it is never sent
 */
export async function fetchPublicContentList(options = {}) {
  return (await fetchPublicContentPage(options)).items;
}

/**
 * GET public/content, keeping the count beside the rows: `{ items, total }`.
 *
 * `total` is how many published documents match, not how many came back
 * (T-407), counted over the server's newest-1,000 window, so it is exact for
 * any corpus smaller than that. The home page shows it as its article count.
 * It is null when the response carries none: the page size is not a count,
 * and passing it off as one is the kind of number the home page just lost.
 * Same options, same url and so the same shared request as
 * `fetchPublicContentList`.
 */
export async function fetchPublicContentPage({ type, provider, limit, offset, source } = {}) {
  const params = new URLSearchParams();
  if (type) params.set('type', type);
  if (provider) params.set('provider', provider);
  if (limit) params.set('limit', String(limit));
  if (offset) params.set('offset', String(offset));
  if (source) params.set('source', source);
  const qs = params.toString();
  const body = await publicGet(`public/content${qs ? `?${qs}` : ''}`);
  // The list route always exists, so "not found" (which arrives here as
  // null) means the server is restarting or mid-deploy, not that the list
  // is empty. Reading it as empty would tell a visitor, and a search
  // engine, that nothing is published.
  if (body === null) throw new Error('The content list could not be read.');
  const items = body?.items || [];
  return { items, total: Number.isInteger(body?.total) ? body.total : null };
}

/**
 * GET public/content/{slugOrId} — the server folds the whole client-side
 * fallback chain (id → slug → Slug) and 404s
 * anything non-public. Returns null when not found. The item is projected to
 * an allowlist (PUBLIC_CONTENT_DETAIL_FIELDS in functions/src/lib/
 * public-reads.js), so a field a detail template starts reading must be added
 * there first.
 *
 * An answer from the older `blogs` store counts as not found: it still holds
 * copies of articles the owner has taken down. A server since ADR 0064 never
 * answers one; the check is for a server deployed before it.
 */
export async function fetchPublicContentItem(slugOrId) {
  if (!slugOrId) return null;
  const body = await publicGet(`public/content/${encodeURIComponent(slugOrId)}`);
  if (body?.source === 'blogs') return null;
  return body?.item || null;
}
