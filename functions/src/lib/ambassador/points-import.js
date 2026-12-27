/**
 * points-import.js: storing one program's points sheet (points-reader.js
 * reads it, evidence.js serves the route). The sheet is imported again each
 * time the program updates it, so this says what a repeat does: nothing is
 * added twice, changed points are taken, and what the owner deleted or typed
 * by hand is left as it is and counted in the answer.
 */
import { POINTS_ID_PREFIX, takePoints } from './points-reader.js';
import { evidenceRelevant, readinessUnit } from './readiness.js';
import { recordOne } from './record-once.js';
import { json } from './steps.js';

/** The 400 for a points sheet that does not name exactly one stored program scored in credits, or null. */
export async function pointsProgramRefusal(ctx, programIds) {
  if (programIds.length !== 1) return json(400, { error: 'programIds must name exactly one program' });
  const program = await ctx.readKind('program', programIds[0]);
  if (!program) return json(400, { error: 'programIds names a program that does not exist' });
  if (readinessUnit(program) === 'credits') return null;
  return json(400, { error: 'That program does not count points. Add its tiers on Settings first.' });
}

/**
 * How many rows an earlier points sheet made for this program that this one
 * does not have. They are counted for the owner to look at, never deleted: a
 * sheet may cover only part of the year.
 */
function leftOut(recorded, items, programIds) {
  const inFile = new Set(items.map((item) => item.sourceId));
  return [...recorded.bySource.values()]
    .filter((row) => String(row.sourceId).startsWith(POINTS_ID_PREFIX))
    .filter((row) => (row.programIds || []).includes(programIds[0]))
    .filter((row) => !inFile.has(String(row.sourceId)))
    .filter(inYearsOf(items)).length;
}

/** Whether a row is dated in a year the sheet has: a new year's sheet says nothing of the last one. */
function inYearsOf(items) {
  const years = new Set(items.map((item) => item.date.slice(0, 4)));
  return (row) => years.has(String(row.date).slice(0, 4));
}

/**
 * How many rows typed by hand still add points to this program and matched no
 * activity of the sheet. One of them may be an activity the sheet words
 * differently, counted twice; only the owner can tell, so they are counted.
 */
function typedBeside(recorded, items, programId) {
  const inYears = inYearsOf(items);
  return [...recorded.byWork.values()]
    .filter((row) => Number(row.metrics?.credits) > 0)
    .filter((row) => evidenceRelevant(row, programId))
    .filter(inYears).length;
}

/**
 * Record each activity of a points sheet, and give a row already here the
 * points the sheet says now. A row the owner deleted stays deleted (counted
 * in `leftDeleted`), and one that other writes kept busy is passed over
 * (`busy`), so the rest of the sheet is still imported.
 */
export async function importPoints(ctx, { recorded, outcome }, rows, auth) {
  const counts = { updated: [], leftDeleted: 0, busy: 0 };
  for (const row of rows) {
    await recordOne(ctx, { recorded, outcome }, { ...row, leaveDeleted: true }, auth);
    const stored = recorded.bySource.get(row.sourceId);
    const taken = stored ? await takePoints(ctx, stored, row.seed.metrics.credits) : 'deleted';
    if (taken === 'changed') counts.updated.push(stored.id);
    if (taken === 'deleted') counts.leftDeleted += 1;
    if (taken === 'busy') counts.busy += 1;
  }
  const items = rows.map(({ seed, sourceId }) => ({ date: seed.date, sourceId }));
  const { programIds } = rows[0] || { programIds: [] };
  return {
    ...counts,
    notInFile: leftOut(recorded, items, programIds),
    byHand: typedBeside(recorded, items, programIds[0]),
  };
}
