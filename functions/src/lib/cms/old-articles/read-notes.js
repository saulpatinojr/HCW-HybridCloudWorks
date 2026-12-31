/**
 * read-notes.js: the Second Brain half of the old article store's reads. The
 * same rules as read-steps.js: row limits, one time limit, and no writes.
 */
import { RECORDS } from '../../brain/model.js';
import { nameKey } from './compare-text.js';
import { LIMITS } from './progress.js';
import { readyOf } from './read-steps.js';

const NOTE_QUERY = `SELECT TOP ${LIMITS.notes + 1} c.id, c.title FROM c WHERE c.ownerId = @owner AND ARRAY_CONTAINS(["note", "topic", "project", "conflict"], c.type)`;

/**
 * The titles of the Second Brain notes of the person who asked, and of no
 * one else: notes are private to the account that wrote them.
 */
export async function readNoteTitles(store, progress, owner) {
  if (!owner) {
    progress.note('notes');
    return [];
  }
  const rows = await progress.step('notes', () =>
    store.queryDocs(RECORDS, NOTE_QUERY, [{ name: '@owner', value: owner }], { partitionKey: owner })
  );
  if (rows && rows.length > LIMITS.notes) progress.note('notes-too-many');
  return (rows || []).map((row) => ({ id: row.id, titleKey: nameKey(row.title) }));
}

/** The text of one note, ready to compare, or null when it could not be read. */
export async function readNoteText(store, progress, { id, owner }) {
  const doc = await progress.step('notes', () => store.readDoc(RECORDS, id, owner));
  return doc ? readyOf({ body: doc.body }) : null;
}
