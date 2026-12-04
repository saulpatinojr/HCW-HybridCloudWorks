/**
 * One piece of work is recorded once (#1983): how the evidence import
 * (evidence.js) stores a row for a record from another Page, or from a row
 * of a pasted file, and never a second one. Each record is stored under an
 * id derived from (sourceModule, sourceId), created atomically; a row typed
 * by hand for the same work is linked to the record instead of doubled; and
 * an imported row that was deleted is brought back. Every write that was
 * decided from a read is guarded by the row's version (`_etag`).
 */
import { createHash } from 'node:crypto';
import { CONTAINER } from './model.js';
import { KINDS, stamped } from './steps.js';
import { stillHandMade, workKey } from './hand-made-match.js';
import { isAlreadyExists, isPreconditionFailed } from '../cosmos-precondition.js';
import { satisfiesRole } from '../auth/roles.js';
import { isAgentUser } from '../agent-content/agent-keys.js';

/**
 * The id an imported row is stored under: one per (sourceModule, sourceId),
 * so two imports racing for the same source document collide on the store
 * instead of each persisting a row. Rows imported before this carry a UUID
 * id and are still recognised by their (sourceModule, sourceId).
 */
export const importedEvidenceId = (sourceModule, sourceId) =>
  `evidence-import-${createHash('sha1').update(`${sourceModule}:${sourceId}`).digest('hex')}`;

function importedEvidence(ctx, { seed, programIds, sourceModule, sourceId, stamp }, auth) {
  const doc = stamped(
    ctx,
    KINDS.evidence,
    {
      description: '',
      files: [],
      images: [],
      technology: [],
      qualificationPeriod: null,
      verificationStatus: 'unverified',
      notes: '',
      tags: [],
      ...seed,
      programIds,
      snapshot: { ...seed.snapshot, capturedAt: stamp },
      sourceModule,
      sourceId,
    },
    auth
  );
  return { ...doc, id: importedEvidenceId(sourceModule, sourceId) };
}

/** How many times a guarded write here reads again and retries after another write got in first. */
const WRITE_ATTEMPTS = 3;

/** A patch guarded by the row's version when the row carries one (rows in some tests do not). */
const patchRow = (ctx, row, updates) =>
  ctx.store.patchDoc(CONTAINER, row.id, updates, row._etag ? { ifMatch: row._etag } : {});

/** The same row read again, or null when it is gone or is not an evidence row. */
async function readAgain(ctx, id) {
  const doc = await ctx.store.readDoc(CONTAINER, id, id);
  return doc && doc.docType === KINDS.evidence.docType ? doc : null;
}

/**
 * The programs a linked row is filed under: its own, then those of the
 * import that are not there yet, in that order, each once. A row filed
 * under no program counts for every program (readiness.js
 * evidenceRelevant), so it is left as it is: naming programs would narrow
 * it. Null when nothing changes.
 */
function programIdsAfterLink(row, programIds) {
  const own = Array.isArray(row.programIds) ? row.programIds : [];
  if (own.length === 0) return null;
  const added = programIds.filter((id) => !own.includes(id));
  return added.length ? [...new Set([...own, ...added])].slice(0, 50) : null;
}

/**
 * Link a row entered by hand to the record it describes: it gains the
 * source id, a snapshot when it has none, and the programs of the import
 * (programIdsAfterLink), so a row filed from another program's page also
 * counts toward that program. Nothing else the owner wrote is changed. The write is guarded by the row's version; when another write
 * got in first the row is read again and, if it is still the same hand-made
 * row, linked then. Answers `{ linked }`, the row as linked now;
 * `{ already }`, when another import linked it to this record in the
 * meantime; or null when the row is no longer a match (deleted, or edited
 * to another piece of work).
 */
async function linkHandRow(ctx, hand, { key, seed, sourceId, stamp, programIds }) {
  let row = hand;
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
    const updates = { sourceId, updatedAt: stamp };
    if (!row.snapshot) updates.snapshot = { ...seed.snapshot, capturedAt: stamp };
    const filed = programIdsAfterLink(row, programIds);
    if (filed) updates.programIds = filed;
    try {
      return { linked: { ...row, ...((await patchRow(ctx, row, updates)) || updates) } };
    } catch (error) {
      if (!isPreconditionFailed(error)) throw error;
    }
    row = await readAgain(ctx, hand.id);
    if (row && !row.softDeletedAt && String(row.sourceId) === sourceId) return { already: row };
    if (!stillHandMade(row, key)) return null;
  }
  return null;
}

/**
 * Whether this caller may bring back a deleted row: only one the delete
 * route itself would accept, a person signed in as publisher or above
 * (handlers.js deleteEvidence). Anyone else cannot undo a delete through
 * an import; the deleted row is answered as already recorded, as before.
 */
const mayUndoDelete = (auth) =>
  satisfiesRole(auth?.role, 'publisher') && !isAgentUser(auth?.user);

/**
 * Bring back an imported row that was deleted, as a fresh import of the
 * record: what the source says now, filed under the programs of this
 * import, with the deleted mark cleared. Its id and when it was first made
 * stay. The requirement it was filed against is cleared, because it named a
 * requirement of the programs it was filed under then, which this import
 * may not file it under. Guarded by the row's version, like linkHandRow. Answers
 * `{ restored }`, `{ existing }` when the row is live (another write brought
 * it back first, or it was never deleted), or null when it cannot be read.
 */
async function restoreDeleted(ctx, stored, doc) {
  const { id, createdAt: _createdAt, createdBy: _createdBy, ...fresh } = doc;
  const updates = Object.fromEntries(
    Object.entries({ ...fresh, requirementId: null, softDeletedAt: null }).filter(
      ([, value]) => value !== undefined
    )
  );
  let row = stored;
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
    if (!row) return null;
    if (!row.softDeletedAt) return { existing: row };
    try {
      return { restored: { ...row, ...((await patchRow(ctx, row, updates)) || updates) } };
    } catch (error) {
      if (!isPreconditionFailed(error)) throw error;
    }
    row = await readAgain(ctx, id);
  }
  return null;
}

/**
 * Persist an imported row atomically. A 409 means a row under the same
 * (sourceModule, sourceId) is already stored. When that row is live, it is
 * kept as it is, owner edits included. When it was deleted, it is brought
 * back (restoreDeleted), so a record removed from the Evidence tab can be
 * recorded again from its Page (#1983), when the caller may undo a delete
 * (mayUndoDelete); otherwise nothing is written. Answers `{ created }`,
 * `{ restored }` or `{ existing }`.
 */
async function createImported(ctx, doc, auth) {
  try {
    return { created: (await ctx.store.createDoc(CONTAINER, doc)) || doc };
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
  }
  const back = mayUndoDelete(auth)
    ? await restoreDeleted(ctx, await readAgain(ctx, doc.id), doc)
    : null;
  return back || { existing: { id: doc.id } };
}

/**
 * Record one piece of work from a source, at most once (#1983):
 *
 *   1. already recorded from this source: `existing`, nothing written;
 *   2. entered by hand under the same source, with the same date and title,
 *      and no source id: that row is linked to the record (`linked`, and
 *      also in `existing`, since the row was already there);
 *   3. recorded before and deleted: brought back (`restored`, and also in
 *      `created`, since it is on the Evidence tab again) when the caller may
 *      delete rows; for anyone else, `existing` with nothing written;
 *   4. otherwise: a new row (`created`).
 *
 * `outcome` collects the four lists; `recorded` is what recordedFrom read,
 * kept current as rows are written so a later id in the same import sees
 * the earlier ones.
 */
export async function recordOne(ctx, { recorded, outcome }, item, auth) {
  const before = recorded.bySource.get(item.sourceId);
  if (before) {
    outcome.existing.push(before.id);
    return;
  }
  const { linked, already } = (await linkByWork(ctx, recorded, item)) || {};
  const found = linked || already;
  if (found) {
    recorded.bySource.set(item.sourceId, found);
    outcome.existing.push(found.id);
    if (linked) outcome.linked.push(found.id);
    return;
  }
  const { created, restored, existing } = await createImported(
    ctx,
    importedEvidence(ctx, item, auth),
    auth
  );
  const stored = created || restored;
  if (!stored) {
    outcome.existing.push(existing.id);
    return;
  }
  recorded.bySource.set(item.sourceId, stored);
  outcome.created.push(stored);
  if (restored) outcome.restored.push(stored.id);
}

/** The hand-made row for the same work, linked to the record (linkHandRow), or null when there is none. */
async function linkByWork(ctx, recorded, { seed, sourceId, stamp, programIds }) {
  const key = workKey(seed.title, seed.date);
  const hand = key ? recorded.byWork.get(key) : null;
  if (!hand) return null;
  recorded.byWork.delete(key);
  return linkHandRow(ctx, hand, { key, seed, sourceId, stamp, programIds });
}

export const emptyOutcome = () => ({ created: [], existing: [], linked: [], restored: [] });
