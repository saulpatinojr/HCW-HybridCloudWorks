/**
 * points-reader.js: a program's own points sheet, as evidence.
 *
 * A program with tiers usually keeps the points itself and lets a member
 * download them as a spreadsheet. The browser turns that spreadsheet into
 * CSV text, and this reader turns each row into one evidence row that carries
 * the points (`metrics.credits`), so the tier is worked out from what the
 * program recorded.
 *
 * Two things differ from the other pasted file (import-readers.js):
 *
 *   - The columns are not fixed. Each is found by any of the names below, and
 *     lines above the header (a title, a date) are passed over.
 *   - A sheet rarely gives a row an id, so a row is recognised by its date and
 *     activity within the one program it is imported for. The same sheet can
 *     then be imported again later: a row already here is not added twice, and
 *     when the program has changed its points, the row takes the new number.
 */
import { createHash } from 'node:crypto';
import { CONTAINER } from './model.js';
import { parseCsv } from './csv.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';

/** Column names that mean each thing, as headerKey spells them; the first that is there is used. */
const COLUMNS = Object.freeze({
  points: [
    'points', 'credits', 'pointsearned', 'creditsearned', 'pointsawarded', 'creditsawarded',
    'point', 'credit',
  ],
  date: [
    'date', 'activitydate', 'eventdate', 'dateearned', 'earneddate', 'completeddate',
    'completiondate', 'dateawarded', 'awardeddate', 'creditdate', 'pointsdate',
  ],
  activity: [
    'activity', 'activityname', 'activitytitle', 'event', 'eventname', 'engagement',
    'engagementname', 'contribution', 'title', 'description', 'activitytype', 'type',
  ],
  kind: ['activitytype', 'type', 'category'],
  id: ['activityid', 'entryid', 'recordid', 'submissionid', 'transactionid'],
});

/** How far down the header may be. */
const HEADER_WITHIN = 25;

export const POINTS_SKIP_REASONS = Object.freeze({
  activityOrDate: 'missing-activity-or-date',
  points: 'missing-points',
});

const NO_HEADER =
  'No header row with a date, an activity and a points (or credits) column was found. Check the sheet you chose.';

const headerKey = (header) =>
  String(header || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Each column's index in a row of cells, or -1. */
function columnsOf(cells) {
  const keys = cells.map(headerKey);
  return Object.fromEntries(
    Object.entries(COLUMNS).map(([column, names]) => [
      column,
      names.map((name) => keys.indexOf(name)).find((index) => index >= 0) ?? -1,
    ])
  );
}

/** The header row's place and columns, or null when no row near the top has all three. */
function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, HEADER_WITHIN); i += 1) {
    const at = columnsOf(rows[i]);
    if (at.points >= 0 && at.date >= 0 && at.activity >= 0) return { at, first: i + 1 };
  }
  return null;
}

/** A points cell as a number of zero or more ("1,250" and "12.5" too), or null. */
function pointsOf(text) {
  const plain = text.replace(/,(?=\d{3}(\D|$))/g, '');
  return /^\d+(\.\d+)?$/.test(plain) ? Number(plain) : null;
}

/** What the id of every row from a points sheet starts with. */
export const POINTS_ID_PREFIX = 'points:';

/** The id a row is stored on: the program, then what the sheet says the row is, then its turn among equal rows. */
const sourceIdOf = (programId, key, turn) =>
  `${POINTS_ID_PREFIX}${createHash('sha1').update(JSON.stringify([programId, key, turn])).digest('hex')}`;

/** One row, read through `read(column)`: `{ facts }`, or `{ skip }` naming why it was left out. */
function rowFacts(read, dateOf) {
  const title = read('activity').slice(0, 300);
  const date = dateOf(read('date'));
  if (!title || !date) return { skip: POINTS_SKIP_REASONS.activityOrDate };
  const credits = pointsOf(read('points'));
  if (credits === null) return { skip: POINTS_SKIP_REASONS.points };
  return { facts: { title, date, credits, kind: read('kind').slice(0, 200), id: read('id') } };
}

/**
 * The sheet as evidence seeds for one program: `{ items, skipped, reasons }`,
 * or `{ error }` when it has no header this can read. `dateOf` reads a date
 * cell (import-readers.js csvDate).
 */
export function pointsToEvidence(text, { programId, dateOf }) {
  const rows = parseCsv(text);
  const header = findHeader(rows);
  if (!header) return { error: NO_HEADER };
  const turns = new Map();
  const items = [];
  const reasons = {};
  let skipped = 0;
  for (const cells of rows.slice(header.first)) {
    const read = (column) => String(cells[header.at[column]] ?? '').trim();
    const { facts, skip } = rowFacts(read, dateOf);
    if (skip) {
      skipped += 1;
      reasons[skip] = (reasons[skip] || 0) + 1;
      continue;
    }
    const { title, date, credits, kind, id } = facts;
    const key = id || `${date}|${title.replace(/\s+/g, ' ').toLowerCase()}`;
    const turn = (turns.get(key) || 0) + 1;
    turns.set(key, turn);
    items.push({
      sourceId: sourceIdOf(programId, key, turn),
      title,
      date,
      url: null,
      snapshot: { title, date, url: null },
      metrics: { reach: null, attendees: null, views: null, credits },
      technology: [],
      description: kind && kind !== title ? kind : '',
    });
  }
  return { items, skipped, reasons };
}

const WRITE_ATTEMPTS = 3;

/**
 * Give an evidence row the points the program's sheet says now. Answers
 * 'changed', 'same', 'deleted' (it was deleted meanwhile) or 'busy' (every
 * try lost to another save; the next import takes the points). Only the points change: the owner's notes and
 * programs stay. Guarded by the row's version, so a save made in between is
 * read again and kept.
 */
export async function takePoints(ctx, stored, credits) {
  let row = stored;
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
    if (!row || row.softDeletedAt) return 'deleted';
    if (row.metrics?.credits === credits) return 'same';
    try {
      await ctx.store.patchDoc(
        CONTAINER,
        row.id,
        { metrics: { ...row.metrics, credits }, updatedAt: ctx.nowIso() },
        row._etag ? { ifMatch: row._etag } : {}
      );
      return 'changed';
    } catch (error) {
      if (!isPreconditionFailed(error)) throw error;
    }
    row = await ctx.store.readDoc(CONTAINER, stored.id, stored.id);
  }
  return 'busy';
}
