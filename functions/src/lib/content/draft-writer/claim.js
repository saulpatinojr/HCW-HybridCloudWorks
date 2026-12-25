/**
 * claim.js — which run owns a draft, and the writes only the owner may make.
 */
import { isPreconditionFailed } from '../../cosmos-precondition.js';
import { JobFailedError } from '../../job-model.js';
import { saveRefusal } from '../../cms/drafts.js';
import { isWriterBusy } from './model.js';

const MAX_WRITE_TRIES = 4;

const ownedBy = (record, jobId) => record?.status === 'running' && record.jobId === jobId;

/** Why the record on this draft may not be run by this job, or null. */
function recordRefusal(record, { jobId, now }) {
  if (ownedBy(record, jobId)) return null;
  if (isWriterBusy(record, now().getTime())) return 'The writer is already working on this draft. Wait for it to finish.';
  // A request is used once. Whether its notes may be read was settled for the
  // person who made it, so nobody can run it again later.
  const waiting = record?.status === 'requested' && record.request;
  return waiting ? null : 'Nothing was asked of the writer. Start again from the Drafts page.';
}

/** Why this draft may not be written now, or null. */
export function writeDraftRefusal(doc, run) {
  if (!doc) return 'That draft no longer exists.';
  return saveRefusal(doc)?.error || recordRefusal(doc.draftWriter, run);
}

/**
 * Read the draft, write what `plan(doc)` says, and read it again when a save
 * landed in the same instant. A plan of null writes nothing.
 *
 * @returns {Promise<{ doc: object, record: object, etag?: string } | null>}
 */
async function writeRecord({ store, contentId }, plan, gaveUp) {
  for (let attempt = 0; attempt < MAX_WRITE_TRIES; attempt += 1) {
    const doc = await store.readDoc('content', contentId, contentId);
    const record = plan(doc);
    if (!record) return null;
    try {
      const written = await store.patchDoc('content', contentId, { draftWriter: record }, { ifMatch: doc._etag });
      return { doc, record, etag: written?._etag };
    } catch (error) {
      if (!isPreconditionFailed(error)) throw error;
    }
  }
  throw new JobFailedError(gaveUp);
}

/** Take the request: mark it running for this job. */
export function start(deps) {
  const { jobId, now } = deps;
  const plan = (doc) => {
    const refusal = writeDraftRefusal(doc, { jobId, now });
    if (refusal) throw new JobFailedError(refusal);
    return { ...doc.draftWriter, status: 'running', jobId, startedAt: now().toISOString(), error: null };
  };
  return writeRecord(deps, plan, 'The draft kept changing, so the writer did not start. Save it and try again.');
}

/**
 * Write the record alone, and only while this run still owns it. A draft that
 * went to review, was deleted, or was asked something new since then is left as
 * it is, so private words never come back onto a draft that had them removed.
 *
 * @returns {Promise<boolean>} whether it was written
 */
export async function keep(deps, record) {
  const owned = (doc) => doc && !saveRefusal(doc) && ownedBy(doc.draftWriter, deps.jobId);
  const gaveUp = 'The draft kept changing while the writer finished. Your draft was not changed. Try again.';
  return Boolean(await writeRecord(deps, (doc) => (owned(doc) ? record : null), gaveUp));
}

/** keep(), for a finished result: a run that lost its draft says so and does not report success. */
export async function finish(deps, record) {
  if (await keep(deps, record)) return;
  throw new JobFailedError('The draft moved on while the writer was working, so its result was not saved. The draft was not changed.');
}
