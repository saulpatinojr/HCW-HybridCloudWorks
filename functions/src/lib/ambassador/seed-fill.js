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
 * answered. Fields that fresh record still lacks are laid over it for this one
 * answer, in memory only, so a listed built-in program always carries its
 * fill-in, as it did before this file existed (the check that a program is
 * not made additional to its own child, parentRefusal in steps.js, relies on
 * that). The write is not tried again here: the next read of the list writes
 * whatever is still missing, on the record as it then is.
 */
import { CONTAINER } from './model.js';

/**
 * Did the database refuse a guarded write because the record had changed
 * (HTTP 412)? The same test applications.js makes on its own guarded write.
 */
const isPreconditionFailed = (error) => error?.code === 412 || error?.statusCode === 412;

/**
 * The program as stored now, after a lost race, with the fields it still
 * lacks laid over it (`stillMissing` answers them, or null for none). Null
 * when the other write deleted it, so the list leaves it out as it leaves out
 * any deleted program (the same rule insertSeed in seeding.js follows after
 * its own lost race).
 */
async function storedAfterLostRace(ctx, id, stillMissing) {
  const fresh = await ctx.store.readDoc(CONTAINER, id, id);
  if (!fresh || fresh.softDeletedAt) return null;
  return { ...fresh, ...stillMissing(fresh) };
}

/**
 * Write `patch` (the missing fields) onto the stored program `stored`, only if
 * the record is still the version that was read, and answer the program as it
 * is stored afterwards. A lost race answers the record the other write left
 * with its still-missing fields laid over it and nothing written, or null
 * when that write deleted it. Any other error is thrown as it came.
 *
 * @param {object} ctx the handlers' context (steps.js createContext)
 * @param {object} stored the program as this read found it
 * @param {object} patch field name to value, from seedBackfillFor
 * @param {(fresh: object) => object|null} stillMissing the fields a record
 *   read again still lacks, worked out the same way as `patch`
 * @returns {Promise<object|null>}
 */
export async function fillInSeed(ctx, stored, patch, stillMissing) {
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
    return storedAfterLostRace(ctx, stored.id, stillMissing);
  }
  // Field names only: telemetry carries no document id (CodeRabbit on #1077).
  ctx.log.info?.(`[ambassador] seed backfill: ${Object.keys(patch).join(', ')}`);
  return patched || { ...stored, ...patch };
}
