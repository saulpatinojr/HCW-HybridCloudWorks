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
 *   5. storage still holds the same version of it (its etag): a head read
 *      just before the delete must give the etag the list gave, and the
 *      delete itself is conditional on that etag (blob-storage.js
 *      `deleteBlobIfMatch`), so a download that rewrote the file since the
 *      list is kept. A storage object without a head read, a conditional
 *      delete, or a listed etag deletes nothing (fails closed).
 * Just before the delete, the record the file belongs to (the id before
 * `/images/`) is read again and the file is kept if it names it now, so a
 * record saved since the run's first read is seen. A reference the image
 * mirror makes cannot slip past the etag either: it uploads the file (a new
 * etag) before it writes the record.
 * At most `MAX_CHECKED` files of each container are checked per run, and a
 * run stops checking once it has run `MAX_RUN_MS`; what is left waits. The
 * run starts at a different place in the list each day (`rotated`), so files
 * kept for another record cannot use up every run's checks and leave the
 * files after them, or the next container, never reached.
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

/** The most files of one container a run checks against the other records; the rest wait for a later run. */
export const MAX_CHECKED = 50;

/** A run stops checking files after this long, so one large container cannot hold it past its time. */
export const MAX_RUN_MS = 4 * 60 * 1000;

/** The query that reads one record again just before its file is deleted. */
export const OWNER_QUERY = 'SELECT * FROM c WHERE c.id = @id';

/**
 * Whether the record the file belongs to names it now. Fails closed: a
 * failed read or an answer that is not a list counts as "named".
 */
async function ownerNamesNow(d, container, name) {
  try {
    const docs = await d.store.queryDocs(container, OWNER_QUERY, [{ name: '@id', value: name.split('/')[0] }]);
    return !Array.isArray(docs) || collectNamedBlobs(container, docs).has(name);
  } catch {
    return true;
  }
}

/**
 * The storage functions this job needs, taken from blob-storage.js (or a
 * stand-in with the same names): the list, the head read and the
 * conditional delete for the etag check, and the account address so the
 * other records are asked about the storage account's own address too.
 * schedulers.js builds the job's storage with this.
 */
export function mirrorCleanupStorage(blobStorage) {
  return {
    listBlobs: blobStorage.listBlobs,
    headBlobForDelivery: blobStorage.headBlobForDelivery,
    deleteBlobIfMatch: blobStorage.deleteBlobIfMatch,
    getBlobUrl: blobStorage.getBlobUrl,
  };
}

/**
 * `list` starting at a place that moves by `budget` each day (wrapping
 * round), so a run that stops after `budget` files picks up where the
 * previous day's stopped.
 */
export function rotated(list, budget, dayNumber) {
  if (list.length <= budget) return list;
  const start = (dayNumber * budget) % list.length;
  return [...list.slice(start), ...list.slice(0, start)];
}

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

/**
 * Whether storage still holds the version of the file the list saw. Fails
 * closed: no head read, no conditional delete, no listed etag, a missing
 * file or a failed read all answer "no".
 */
async function unchangedSinceList(storage, container, blob) {
  const usable =
    typeof storage.headBlobForDelivery === 'function' &&
    typeof storage.deleteBlobIfMatch === 'function' &&
    typeof blob.etag === 'string' &&
    blob.etag !== '';
  if (!usable) return false;
  try {
    const head = await storage.headBlobForDelivery(container, blob.name);
    return Boolean(head) && head.etag === blob.etag;
  } catch {
    return false;
  }
}

/** Delete one file, only while it is the version listed; a failure is logged and the run goes on. */
async function deleteOne(d, container, blob) {
  if (await ownerNamesNow(d, container, blob.name)) {
    d.log.log?.(`${TAG} Kept a mirrored image in ${container}: its record names it now`);
    return false;
  }
  if (!(await unchangedSinceList(d.storage, container, blob))) {
    d.log.log?.(`${TAG} Kept a mirrored image in ${container}: its version could not be confirmed`);
    return false;
  }
  try {
    const outcome = await d.storage.deleteBlobIfMatch(container, blob.name, blob.etag);
    if (outcome !== 'deleted') {
      d.log.log?.(`${TAG} Kept a mirrored image in ${container}: it changed or went before the delete`);
      return false;
    }
    d.log.log?.(`${TAG} Deleted an unused mirrored image in ${container}`);
    return true;
  } catch (err) {
    d.log.error?.(`${TAG} Failed to delete a mirrored image in ${container}: ${errorFacts(err)}`);
    return false;
  }
}

/** One container swept, checking at most `MAX_CHECKED` of its candidates. */
async function sweepContainer(d, container, cutoff, dayNumber, deadline) {
  const docs = await d.store.queryDocs(container, 'SELECT * FROM c', []);
  // Anything but a list is not "no records": nothing could be read, so
  // nothing may be deleted.
  if (!Array.isArray(docs)) throw new Error('The records read for the clean-up were not a list');
  const named = collectNamedBlobs(container, docs);
  const blobs = ((await d.storage.listBlobs(container, '')) || []).filter((blob) =>
    isMirrorBlobName(container, blob.name)
  );
  const { candidates, skipped } = pickCandidates(container, blobs, named, cutoff);
  const result = { examined: blobs.length, skipped, checked: 0, keptForOtherRecord: 0, candidates: 0, deleted: 0 };
  for (const blob of rotated(candidates, MAX_CHECKED, dayNumber).slice(0, MAX_CHECKED)) {
    if (d.now().getTime() > deadline) break;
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
 * @param {{ listBlobs: Function, deleteBlobIfMatch: Function, headBlobForDelivery: Function, getBlobUrl?: Function }} deps.storage
 *   from `mirrorCleanupStorage`
 * @param {Record<string,string|undefined>} [deps.env]
 */
export function createMirrorImageCleanup({ store, storage, env = process.env, now = () => new Date(), log = {} }) {
  async function run() {
    const deleteEnabled = env.MIRROR_IMAGE_CLEANUP_DELETE === 'true';
    const d = { store, storage, env, log, deleteEnabled, now };
    const nowMs = now().getTime();
    const deadline = nowMs + MAX_RUN_MS;
    const cutoff = nowMs - MIN_AGE_DAYS * DAY_MS;
    const dayNumber = Math.floor(nowMs / DAY_MS);
    const totals = { examined: 0, skipped: 0, checked: 0, keptForOtherRecord: 0, candidates: 0, deleted: 0, deferred: 0 };
    for (const container of SWEPT_CONTAINERS) {
      const result = await sweepContainer(d, container, cutoff, dayNumber, deadline);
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
