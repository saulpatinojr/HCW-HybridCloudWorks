/**
 * read.js: everything that links to one piece, read from the records that
 * hold the link. Nothing is stored on the piece, so the answer cannot go out
 * of date, and nothing is written.
 *
 * All the places are read at once, each with its own time limit. One that
 * fails or is too slow is answered `{ id, read: false }` and never as an
 * empty list: "could not look" and "nothing there" are different answers when
 * the owner is about to delete the piece.
 */
import { within } from '../relation-targets.js';
import { OUTPUT_READERS, outputQuery } from './readers.js';
import { OUTPUT_ROWS_MAX, OUTPUT_SOURCE_IDS } from './sources.js';

/** How long one place, or the piece itself, is waited for. */
export const OUTPUT_READ_MS = 3000;

/** Newest first, so what is still to come (a scheduled post) is at the top; a row with no date is last. */
const newestFirst = (a, b) => String(b.date || '').localeCompare(String(a.date || ''));

/** Each record once (a query that looks inside a list can answer one twice). */
const eachOnce = (rows) => [...new Map(rows.map((row) => [row.id, row])).values()];

/** One place's answer: `{ id, read: true, rows, more }`, or `{ id, read: false }`. */
async function readSource(store, id, piece) {
  const reader = OUTPUT_READERS[id];
  try {
    const { container, query, parameters } = outputQuery(reader, piece);
    const found = await within(OUTPUT_READ_MS, store.queryDocs(container, query, parameters));
    return {
      id,
      read: true,
      rows: eachOnce(found.slice(0, OUTPUT_ROWS_MAX)).map(reader.toRow).sort(newestFirst),
      more: found.length > OUTPUT_ROWS_MAX,
    };
  } catch {
    return { id, read: false };
  }
}

/** Every place's answer for a stored piece, in the order of the list. */
export const readOutputs = (store, piece) =>
  Promise.all(OUTPUT_SOURCE_IDS.map((id) => readSource(store, id, piece)));
