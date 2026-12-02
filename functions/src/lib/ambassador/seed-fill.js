/**
 * ambassador/seed-fill.js — the one write that gives a stored built-in program
 * the fields it is missing, and what happens when that write loses a race
 * (#2040). seeding.js decides WHAT to fill in (seedBackfillFor); this file only
 * writes it.
 *
 * The write is guarded: it carries the ETag (the version stamp the database
 * puts on a record) of the program as it was read, so the database refuses it
 * with HTTP 412 ("precondition failed") when someone else changed the record
 * in between. That refusal is a lost race, not a failure. Whoever got there
 * first wrote the record that should be shown, so it is read again and
 * answered as stored. The write is not tried again here: the next read of the
 * list fills in whatever is still missing, on the record as it then is.
 */
import { CONTAINER } from './model.js';

/**
 * Did the database refuse a guarded write because the record had changed
 * (HTTP 412)? The same test applications.js makes on its own guarded write.
 */
const isPreconditionFailed = (error) => error?.code === 412 || error?.statusCode === 412;

/**
 * The program as stored now, after a lost race. Null when the other write
 * deleted it, so the list leaves it out as it leaves out any deleted program
 * (the same rule insertSeed in seeding.js follows after its own lost race).
 */
async function storedAfterLostRace(ctx, id) {
  const fresh = await ctx.store.readDoc(CONTAINER, id, id);
  return fresh && !fresh.softDeletedAt ? fresh : null;
}

/**
 * Write `patch` (the missing fields) onto the stored program `stored`, only if
 * the record is still the version that was read, and answer the program as it
 * is stored afterwards. A lost race answers the record the other write left,
 * or null when that write deleted it. Any other error is thrown as it came.
 *
 * @param {object} ctx the handlers' context (steps.js createContext)
 * @param {object} stored the program as this read found it
 * @param {object} patch field name to value, from seedBackfillFor
 * @returns {Promise<object|null>}
 */
export async function fillInSeed(ctx, stored, patch) {
  let patched;
  try {
    patched = await ctx.store.patchDoc(
      CONTAINER,
      stored.id,
      { ...patch, updatedAt: ctx.nowIso() },
      stored._etag ? { ifMatch: stored._etag } : {}
    );
  } catch (error) {
    if (!isPreconditionFailed(error)) throw error;
    // A fixed sentence: telemetry carries no document id.
    ctx.log.info?.('[ambassador] seed backfill lost a race; the stored record was read again');
    return storedAfterLostRace(ctx, stored.id);
  }
  // Field names only: telemetry carries no document id (CodeRabbit on #1077).
  ctx.log.info?.(`[ambassador] seed backfill: ${Object.keys(patch).join(', ')}`);
  return patched || { ...stored, ...patch };
}
