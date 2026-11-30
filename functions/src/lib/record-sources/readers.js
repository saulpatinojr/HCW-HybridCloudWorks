/**
 * readers.js — how each record source (sources.js) is read from the database.
 *
 * A reader says four things:
 *
 *   container  the database container the records live in
 *   listQuery  the query that lists them: 500 records at most, in no
 *              promised order (list.js sorts what comes back)
 *   accepts    a rule each row must pass, or null when every row may be listed
 *   toRow      a stored record as the one row shape every source answers,
 *              `{ id, title, date, url, technology }`
 *
 * `technology` is the product or vendor a record is about, as one string, or
 * '' when the record does not say. It is what the picker's filter offers.
 *
 * A SOURCE GETS ITS READER IN ONE OF TWO WAYS.
 *
 * 1. Written here, in OWN_READERS. This is the way for a new source. It
 *    makes the records pickable and nothing else.
 *
 * 2. Taken from the evidence import (ambassador/import-readers.js
 *    IMPORT_READERS), for a source the import already files from. Talks,
 *    certifications and live pieces are read this way: where they live, the
 *    query and the rule are the import's own, by reference, so there is one
 *    copy of each. The picker can then never offer a row the import would
 *    refuse, and the rule "what visitors can open is what can be recorded"
 *    keeps applying to content. This file adds only each one's technology:
 *
 *      content         the piece's provider (`cloudProvider`, or the older
 *                      `Cloud Provider` spelling)
 *      certifications  the vendor, or the issuer when no vendor is on file:
 *                      the same order the import reads them in
 *                      (import-readers.js certificationToEvidence), so a
 *                      certification filters here under the technology it
 *                      is recorded with there
 *      speaking        '' today: a talk has no technology field yet
 *
 * The two lists are separate on purpose. An entry in IMPORT_READERS makes a
 * kind of record importable as evidence through the import route. A source
 * that should only be picked from must not gain that as a side effect, so it
 * is written in OWN_READERS and never added there.
 */
import { IMPORT_READERS } from '../ambassador/import-readers.js';
import { RECORD_SOURCE_IDS } from './sources.js';

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * Readers written here, by source id, for sources the evidence import does
 * not file from. None yet: the three sources of today are all read through
 * the import's readers.
 */
const OWN_READERS = Object.freeze({});

/** The technology of a record read through the import's reader, by source id. */
const IMPORTED_TECHNOLOGY = Object.freeze({
  speaking: () => '',
  certifications: (doc) => text(doc.vendor) || text(doc.issuer),
  content: (doc) => text(doc.cloudProvider) || text(doc['Cloud Provider']),
});

/** A reader written for a source, checked and frozen; null when a part is missing. */
function ownReader(reader) {
  const complete =
    typeof reader?.container === 'string' &&
    typeof reader?.listQuery === 'string' &&
    typeof reader?.toRow === 'function';
  if (!complete) return null;
  return Object.freeze({
    container: reader.container,
    listQuery: reader.listQuery,
    accepts: typeof reader.accepts === 'function' ? reader.accepts : null,
    toRow: reader.toRow,
  });
}

/** A reader built on the import's reader for the same id; null when the import has none. */
function importedReader(id) {
  const source = Object.hasOwn(IMPORT_READERS, id) ? IMPORT_READERS[id] : null;
  const technologyOf = Object.hasOwn(IMPORTED_TECHNOLOGY, id) ? IMPORTED_TECHNOLOGY[id] : null;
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
 * The reader of each source id given: its own when one is written for it,
 * otherwise the import's. An id with neither is left out, and
 * readers.test.js fails when a source on the list has no reader.
 *
 * `own` is a parameter so a test can add a made-up source; the app passes
 * nothing and gets OWN_READERS.
 *
 * @param {readonly string[]} sourceIds
 * @param {Record<string, { container: string, listQuery: string, accepts?: Function, toRow: Function }>} [own]
 */
export function buildRecordReaders(sourceIds, own = OWN_READERS) {
  return Object.freeze(
    Object.fromEntries(
      sourceIds
        .map((id) => [id, Object.hasOwn(own, id) ? ownReader(own[id]) : importedReader(id)])
        .filter(([, reader]) => reader)
    )
  );
}

/** The reader of each source on the list, by id. */
export const RECORD_READERS = buildRecordReaders(RECORD_SOURCE_IDS);
