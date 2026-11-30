/**
 * readers.js — how each record source (sources.js) is read from the database.
 *
 * Where a source lives, the query that lists it and the rule a row must pass
 * are NOT written here. They are the ones the evidence import already uses
 * (ambassador/import-readers.js), so there is one copy of each: the picker
 * can never offer a row the import would refuse, and the rule "what visitors
 * can open is what can be recorded" keeps applying to content.
 *
 * What this file adds is `toRow`: every source answers rows of one shape,
 *
 *   { id, title, date, url, technology }
 *
 * `title`, `date` and `url` are the ones the import records. `technology` is
 * the product or vendor a record is about, as one string, or '' when the
 * record does not say. It is what the picker's filter offers:
 *
 *   content         the piece's provider (`cloudProvider`, or the older
 *                   `Cloud Provider` spelling)
 *   certifications  the issuer
 *   speaking        '' today: a talk has no technology field yet
 */
import { IMPORT_READERS } from '../ambassador/import-readers.js';
import { RECORD_SOURCE_IDS } from './sources.js';

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** A record's technology, per source. A source with no entry here has no reader. */
const TECHNOLOGY_OF = Object.freeze({
  speaking: () => '',
  certifications: (doc) => text(doc.issuer),
  content: (doc) => text(doc.cloudProvider) || text(doc['Cloud Provider']),
});

/** One source's reader, built on the import's reader for the same id; null when either half is missing. */
function readerFor(id) {
  const source = Object.hasOwn(IMPORT_READERS, id) ? IMPORT_READERS[id] : null;
  const technologyOf = Object.hasOwn(TECHNOLOGY_OF, id) ? TECHNOLOGY_OF[id] : null;
  if (!source || !technologyOf) return null;
  return Object.freeze({
    container: source.container,
    listQuery: source.listQuery,
    accepts: source.accepts || null,
    toRow(doc) {
      const { title, date, url } = source.toEvidence(doc);
      return { id: doc.id, title, date, url, technology: technologyOf(doc) };
    },
  });
}

/**
 * The reader of each source on the list, by id:
 *
 *   container  the database container the records live in
 *   listQuery  the query that lists them (the newest 500 at most)
 *   accepts    a rule each row must pass, or null when every row may be listed
 *   toRow      a stored record as the row above
 *
 * readers.test.js fails when a source on the list has no reader.
 */
export const RECORD_READERS = Object.freeze(
  Object.fromEntries(
    RECORD_SOURCE_IDS.map((id) => [id, readerFor(id)]).filter(([, reader]) => reader)
  )
);
