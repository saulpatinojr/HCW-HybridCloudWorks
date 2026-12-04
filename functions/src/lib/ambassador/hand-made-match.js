/**
 * What the evidence import compares against before it records a row
 * (#1983, record-once.js): the rows already recorded from one source, by
 * source id, and the rows typed by hand under that source with no source
 * id, by date and title, so the same piece of work is recognised either way.
 */
import { isBlank, str } from './fields.js';

/** A title as two rows are compared by: no case, and runs of spaces as one. */
const titleWords = (title) => str(title, 300).replace(/\s+/g, ' ').toLowerCase();

/**
 * What one piece of work is recognised by when a row has no source id: its
 * kind (the source it is filed under, compared by the caller), its date and
 * its title. Null when the row has no date or no title, which never matches.
 */
export const workKey = (title, date) => {
  const words = titleWords(title);
  return date && words ? `${date}|${words}` : null;
};

const hasSourceId = (row) => !isBlank(row.sourceId);

/** True while `row` is still a hand-made row, not deleted, for the same piece of work. */
export const stillHandMade = (row, key) =>
  Boolean(row) && !row.softDeletedAt && !hasSourceId(row) && workKey(row.title, row.date) === key;

/**
 * What an import of one source compares against (#1983): the rows already
 * recorded from it, by source id (UUID-era rows and deterministic ones
 * alike), and the rows entered by hand under the same source with no source
 * id, by date and title. When two hand-made rows match, the older is used.
 * Deleted rows are in neither.
 */
export async function recordedFrom(ctx, sourceModule) {
  const rows = (await ctx.listKind('evidence')).filter((e) => e.sourceModule === sourceModule);
  rows.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const bySource = new Map();
  const byWork = new Map();
  for (const row of rows) {
    if (hasSourceId(row)) bySource.set(String(row.sourceId), row);
    else {
      const key = workKey(row.title, row.date);
      if (key && !byWork.has(key)) byWork.set(key, row);
    }
  }
  return { bySource, byWork };
}
