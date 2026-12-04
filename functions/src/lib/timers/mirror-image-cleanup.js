/**
 * mirror-image-cleanup.js — `cleanupUnusedMirrorImages`, daily (#1977).
 *
 * The image mirror (triggers/image-mirror.js) downloads an outside picture
 * for a talk (`speakerevents`) or an older blog (`blogs`) into
 * `{id}/images/<name>-<hash>.<ext>`, one file per source address. A file the
 * record no longer names is left behind when:
 *   - the record was saved again while the download ran, so the guarded
 *     write was refused (a 412) and the new file was never made its picture;
 *   - the record moved on to another outside picture (a new hash, a new file);
 *   - a talk switched from a downloaded copy to a link to a gallery picture
 *     (the field then holds the gallery address, and the copy is named by
 *     nothing).
 * Certifications have their own clean-up (cert-image-cleanup.js); this one
 * covers the other two containers the mirror writes to. Which files are the
 * mirror's, and which a record names, is mirror-image-names.js.
 *
 * WHAT IT MAY DELETE. Only a file that passes every one of these:
 *   1. its name is the mirror's own pattern, `{id}/images/<name>.<ext>` or
 *      `{id}/images/<name>-<12 hex>.<ext>`, with `<name>` the container's
 *      mirror name (`event-image`, `cover`). A generated blog cover, an
 *      inline image or anything else in the container is never looked at;
 *   2. it was last written at least `MIN_AGE_DAYS` ago, so a download that is
 *      still being recorded is never touched;
 *   3. no record of its own container names it anywhere: every string in
 *      every document is read (an address, a `ref`, a storage path), not a
 *      fixed list of fields;
 *   4. no page, older record, gallery row, or record a Pick button writes to
 *      names it by any of its addresses (the gallery's own checks,
 *      gallery/usage.js, legacy-blogs.js, picked-image-stores.js). These fail
 *      closed: a read that cannot be made keeps the file;
 *   5. storage still holds the same version of it (its etag) just before the
 *      delete, so a download that rewrote it since the list is kept.
 * At most `MAX_CHECKED` files are checked per run; the rest wait a day.
 *
 * DRY-RUN BY DEFAULT: it reports what it would delete and deletes nothing
 * until `MIRROR_IMAGE_CLEANUP_DELETE=true`, the rule for anything that
 * deletes blobs (T-302). Log lines are counts only: no id, name or address.
 */
import { errorFacts } from '../http/error-response.js';
import { SWEPT_CONTAINERS, collectNamedBlobs, isMirrorBlobName, namedElsewhere } from './mirror-image-names.js';

export { SWEPT_CONTAINERS, collectNamedBlobs, isMirrorBlobName, mirrorNamePattern } from './mirror-image-names.js';

const TAG = '[cleanupUnusedMirrorImages]';

/** A file must be at least this old before it can be deleted. */
export const MIN_AGE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The most files one run checks against the other records; the rest wait for the next run. */
export const MAX_CHECKED = 50;

/** The mirror's files that are old enough and named by no record of their own container. */
function pickCandidates(container, blobs, named, cutoff) {
  const candidates = [];
  let skipped = 0;
  for (const blob of blobs) {
    const modified = blob.lastModified ? new Date(blob.lastModified).getTime() : Number.NaN;
    if (!Number.isFinite(modified) || modified > cutoff || named.has(blob.name)) {
      skipped += 1;
      continue;
    }
    candidates.push(blob);
  }
  return { candidates, skipped };
}

/** Whether storage still holds the version of the file the list saw; fails closed. */
async function unchangedSinceList(storage, container, blob) {
  if (typeof storage.headBlobForDelivery !== 'function' || !blob.etag) return true;
  try {
    const head = await storage.headBlobForDelivery(container, blob.name);
    return Boolean(head) && head.etag === blob.etag;
  } catch {
    return false;
  }
}

/** Delete one file; a failure is logged and the run goes on. */
async function deleteOne(d, container, blob) {
  if (!(await unchangedSinceList(d.storage, container, blob))) return false;
  try {
    await d.storage.deleteBlob(container, blob.name);
    d.log.log?.(`${TAG} Deleted an unused mirrored image in ${container}`);
    return true;
  } catch (err) {
    d.log.error?.(`${TAG} Failed to delete a mirrored image in ${container}: ${errorFacts(err)}`);
    return false;
  }
}

/** One container swept, within the run's remaining check budget. */
async function sweepContainer(d, container, cutoff, budget) {
  const docs = await d.store.queryDocs(container, 'SELECT * FROM c', []);
  const named = collectNamedBlobs(container, docs);
  const blobs = ((await d.storage.listBlobs(container, '')) || []).filter((blob) =>
    isMirrorBlobName(container, blob.name)
  );
  const { candidates, skipped } = pickCandidates(container, blobs, named, cutoff);
  const result = { examined: blobs.length, skipped, checked: 0, keptForOtherRecord: 0, candidates: 0, deleted: 0 };
  for (const blob of candidates.slice(0, budget)) {
    result.checked += 1;
    if (await namedElsewhere(d, container, blob.name)) {
      result.keptForOtherRecord += 1;
      continue;
    }
    result.candidates += 1;
    if (d.deleteEnabled && (await deleteOne(d, container, blob))) result.deleted += 1;
  }
  result.deferred = Math.max(0, candidates.length - result.checked);
  return result;
}

/**
 * @param {object} deps
 * @param {{ queryDocs: Function }} deps.store
 * @param {{ listBlobs: Function, deleteBlob: Function, headBlobForDelivery?: Function, getBlobUrl?: Function }} deps.storage
 * @param {Record<string,string|undefined>} [deps.env]
 */
export function createMirrorImageCleanup({ store, storage, env = process.env, now = () => new Date(), log = {} }) {
  async function run() {
    const deleteEnabled = env.MIRROR_IMAGE_CLEANUP_DELETE === 'true';
    const d = { store, storage, env, log, deleteEnabled };
    const cutoff = now().getTime() - MIN_AGE_DAYS * DAY_MS;
    const totals = { examined: 0, skipped: 0, checked: 0, keptForOtherRecord: 0, candidates: 0, deleted: 0, deferred: 0 };
    for (const container of SWEPT_CONTAINERS) {
      const result = await sweepContainer(d, container, cutoff, MAX_CHECKED - totals.checked);
      for (const key of Object.keys(totals)) totals[key] += result[key];
    }
    log.log?.(
      `${TAG} ${deleteEnabled ? 'deleted' : 'DRY RUN — would delete'} ${deleteEnabled ? totals.deleted : totals.candidates}, ` +
        `kept for another record ${totals.keptForOtherRecord}, skipped (recent or named) ${totals.skipped}, left for the next run ${totals.deferred}`
    );
    return { dryRun: !deleteEnabled, ...totals };
  }
  return { run };
}
