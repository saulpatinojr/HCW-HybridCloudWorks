/**
 * What the Certifications page and the build share about the page's list.
 *
 * The page is built ahead of time. The build hands it the certification
 * list under one key (scripts/prerender-routes.mjs), from the content
 * manifest, where the daily content job writes it
 * (scripts/lib/content-manifest-certifications.mjs at the repository root,
 * which names the same key; a test holds the two together). A plain module
 * with no imports, so the build scripts can read it.
 */

/** The key the page's list is handed over under. */
export const CERTIFICATIONS_SNAPSHOT_KEY = 'certifications:snapshot';

const stampOf = (doc) => Date.parse(doc?.publishedAt || doc?.generatedAt || '') || 0;
const hasRows = (doc) => Array.isArray(doc?.items) && doc.items.length > 0;

/**
 * Which list the page shows once it has read the newer of the build-time
 * file and the live list (`read`), given the list it was built with
 * (`built`, from the manifest; undefined on a page that was not built with
 * one).
 *
 * `read` replaces `built` unless it is older or empty. Not "only when
 * newer": the list the page is built with is cut down (it carries no
 * evidence and no prerequisites, see the manifest helper), and its date is
 * the day alone, so a full list of the same day must still take its place.
 */
export function listToShow(built, read) {
  if (!hasRows(read)) return hasRows(built) ? built : read || built || null;
  if (!hasRows(built)) return read;
  return stampOf(read) >= stampOf(built) ? read : built;
}
