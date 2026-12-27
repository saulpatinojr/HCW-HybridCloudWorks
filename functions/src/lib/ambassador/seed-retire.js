/**
 * ambassador/seed-retire.js: a built-in program that left the catalogue is
 * taken off the page too.
 *
 * Dropping an entry from programs.js stops it being added again, but the copy
 * already stored would stay on the page for ever. So a stored built-in program
 * whose id is on the list below is marked deleted, the same mark the Delete
 * button sets, on the next read of the list. It is left alone when the owner
 * has an application for it, or when it is a program the owner made.
 */
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { CONTAINER } from './model.js';

/** The ids that left the catalogue. The owner asked for this one to go on 2026-12-27. */
export const RETIRED_SEED_IDS = Object.freeze(['program-microsoft-mct-regional-lead']);

const isRetired = (row) => row.seeded === true && RETIRED_SEED_IDS.includes(row.id);

/** The rows still on offer, with every retired one marked deleted. */
export async function withoutRetiredSeeds(ctx, rows) {
  const retired = rows.filter(isRetired);
  if (retired.length === 0) return rows;
  const applied = new Set((await ctx.listKind('application')).map((a) => a.programId));
  const gone = new Set();
  for (const row of retired) {
    if (!applied.has(row.id) && (await markDeleted(ctx, row))) gone.add(row.id);
  }
  return rows.filter((row) => !gone.has(row.id));
}

/** True when the mark was set. A save made in between wins; the next read tries again. */
async function markDeleted(ctx, row) {
  const stamp = ctx.nowIso();
  try {
    await ctx.store.patchDoc(
      CONTAINER,
      row.id,
      { softDeletedAt: stamp, enabled: false, updatedAt: stamp },
      row._etag ? { ifMatch: row._etag } : {}
    );
    // On the audit list like the Delete button's, and marked as the page's own doing.
    await ctx.audit('ambassador_program_retired', { user: null }, {}, { programId: row.id, automatic: true });
    // A fixed sentence: telemetry carries no document id.
    ctx.log.info?.('[ambassador] a built-in program that left the catalogue was marked deleted');
    return true;
  } catch (error) {
    if (!isPreconditionFailed(error)) throw error;
    return false;
  }
}
