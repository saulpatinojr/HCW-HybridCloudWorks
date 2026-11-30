/**
 * readers.js — how each record source (sources.js) is read from the database.
 *
 * A reader says six things:
 *
 *   container    the database container the records live in
 *   listQuery    the query that lists them: 500 records at most, in no
 *                promised order (list.js sorts what comes back)
 *   accepts      a rule each row must pass, or null when every row may be
 *                listed
 *   toRow        a stored record as the one row shape every source answers,
 *                `{ id, title, date, url, technology }`, with `technologies`
 *                as well for a kind of record that may name several
 *   fields       the extra fields a row can carry when a caller asks for
 *                them (sources.js, "EXTRA FIELDS"): for each name, how the
 *                field is read from a stored record. Empty for a source
 *                with none
 *   fieldsQuery  the query to list with when a caller asked for an extra
 *                field, or null when `listQuery` already answers everything
 *                the extra fields are read from. A reader names one when an
 *                extra field is too large to read for every caller: list.js
 *                then reads it only for a caller that asked
 *
 * `technology` is the product or vendor a record is about, as one string, or
 * '' when the record does not say. It is what the picker's filter offers.
 *
 * A talk may name several. Its row then also carries `technologies`, the
 * whole list, and `technology` is the first of them, so anything that reads
 * only `technology` still gets one name. list.js filters on the list when a
 * row has one. A certification or a live piece names one at most, so its row
 * is unchanged and carries no list.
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
 *                      `Cloud Provider` spelling). Its link (`url`) is the
 *                      import's too, and the import takes it from the one
 *                      rule for a live piece's address
 *                      (cms/piece-address.js), which the browser's Live
 *                      Pages and Link Hub follow as well
 *      certifications  the vendor, or the issuer when no vendor is on file:
 *                      the same order the import reads them in
 *                      (import-readers.js certificationToEvidence), so a
 *                      certification filters here under the technology it
 *                      is recorded with there
 *      speaking        the technologies chosen on the talk's edit form, read
 *                      by the import's own function (import-readers.js
 *                      talkTechnologies); none for a talk that has not
 *                      chosen any. The talk's free-text topic is not read
 *                      here: it is a sentence, not a name from the list
 *
 * EXTRA FIELDS are written here for all three (IMPORTED_FIELDS below), the
 * same way their technology is: the import's readers answer evidence, which
 * has no such fields.
 *
 *      content         `summary`, from `Summary` or else `summary`, as plain
 *                      text of 280 characters at most. Those are the two
 *                      stored fields, in the order, and the limit, that the
 *                      newsletter uses for a piece (newsletter/sections.js
 *                      articlesSection), through the newsletter's own
 *                      function, so a block filled from a row says what the
 *                      weekly issue would have said. A piece may store up
 *                      to 10,000 characters in each spelling
 *                      (cms/content-update-validation.js). That is why a
 *                      row never carries the field whole, and why the two
 *                      are read from the database only for a caller that
 *                      asked: the reader's `fieldsQuery` is the import's
 *                      second query (LIVE_CONTENT_QUERY_WITH_SUMMARY), and
 *                      its `listQuery` selects no summary
 *      certifications  `examCode`, the stored `code` or, in the older
 *                      spelling, `Code`, read by the import's own function
 *                      (import-readers.js certificationCode), so a row's
 *                      exam code is the one the import records. Nothing
 *                      limits its length where it is saved, so it is cut to
 *                      40 characters here. It needs no second query: the
 *                      certifications query answers whole records
 *
 * A certification stores no link to its study guide. Its `learnUrl` is the
 * provider's page about the certification, which is another page: the study
 * guide run reads the link it is given as a study guide, and stops with an
 * error when that page lists no weighted skill areas
 * (listen-and-learn/studyguide-learn.js). So no link is on offer as an extra
 * field, and the row's own `url` stays the verify link.
 *
 * The two lists are separate on purpose. An entry in IMPORT_READERS makes a
 * kind of record importable as evidence through the import route. A source
 * that should only be picked from must not gain that as a side effect, so it
 * is written in OWN_READERS and never added there.
 */
import {
  IMPORT_READERS,
  LIVE_CONTENT_QUERY_WITH_SUMMARY,
  certificationCode,
  talkTechnologies,
} from '../ambassador/import-readers.js';
import { plainText } from '../newsletter/section-text.js';
import { RECORD_SOURCE_IDS } from './sources.js';

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * What a row says about technology, from what its source named: one name
 * (a string), or a list for a kind of record that may name several. A list
 * is kept whole as `technologies`, with its first name as `technology`.
 */
function technologyOfRow(named) {
  if (!Array.isArray(named)) return { technology: named };
  return { technology: named[0] || '', technologies: named };
}

/**
 * Readers written here, by source id, for sources the evidence import does
 * not file from. None yet: the three sources of today are all read through
 * the import's readers.
 */
const OWN_READERS = Object.freeze({});

/**
 * The technology of a record read through the import's reader, by source id:
 * one name, or a list where a record may name several (technologyOfRow).
 */
const IMPORTED_TECHNOLOGY = Object.freeze({
  speaking: talkTechnologies,
  certifications: (doc) => text(doc.vendor) || text(doc.issuer),
  content: (doc) => text(doc.cloudProvider) || text(doc['Cloud Provider']),
});

/** The most characters of an exam code a row carries. */
export const EXAM_CODE_MAX_CHARS = 40;

/**
 * A certification's exam code for a row: the stored code as it is, without
 * the spaces around it, cut to EXAM_CODE_MAX_CHARS. It is a code, not prose,
 * so nothing inside it is tidied: a newsletter-style clean-up would drop
 * anything between `<` and `>` and join up spaces, and a code such as
 * `EX <100>` would come back as `EX`. Whoever shows it draws it as text.
 */
function examCodeOf(doc) {
  return certificationCode(doc).slice(0, EXAM_CODE_MAX_CHARS).trimEnd();
}

/**
 * A live piece's summary for a row: `Summary` first, then `summary`, as the
 * newsletter reads them, made plain text and cut to the newsletter's own
 * length by the newsletter's own function. '' for a piece with no summary,
 * and for a stored value that is not text.
 */
function pieceSummary(doc) {
  const stored = doc.Summary || doc.summary;
  return typeof stored === 'string' ? plainText(stored) : '';
}

/**
 * The extra fields of a record read through the import's reader, by source
 * id and then by field name. Each answers text, '' when the record has none.
 * The names are the ones sources.js lists for the source.
 */
const IMPORTED_FIELDS = Object.freeze({
  content: Object.freeze({ summary: pieceSummary }),
  certifications: Object.freeze({
    examCode: examCodeOf,
  }),
});

/**
 * The query a source read through the import's reader lists with when a
 * caller asked for an extra field, by source id. Only a source whose
 * ordinary query does not select what its extra fields read has one.
 */
const IMPORTED_FIELDS_QUERY = Object.freeze({
  content: LIVE_CONTENT_QUERY_WITH_SUMMARY,
});

const NO_FIELDS = Object.freeze({});

/** The extra fields a reader names, each with the function that reads it; anything else is left out. */
function readableFields(fields) {
  const named = fields && typeof fields === 'object' ? Object.entries(fields) : [];
  return Object.freeze(Object.fromEntries(named.filter(([, read]) => typeof read === 'function')));
}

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
    fields: readableFields(reader.fields),
    fieldsQuery: typeof reader.fieldsQuery === 'string' && reader.fieldsQuery ? reader.fieldsQuery : null,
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
      return { id: doc.id, title, date, url, ...technologyOfRow(technologyOf(doc)) };
    },
    fields: Object.hasOwn(IMPORTED_FIELDS, id) ? IMPORTED_FIELDS[id] : NO_FIELDS,
    fieldsQuery: Object.hasOwn(IMPORTED_FIELDS_QUERY, id) ? IMPORTED_FIELDS_QUERY[id] : null,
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
 * @param {Record<string, { container: string, listQuery: string, accepts?: Function, toRow: Function, fields?: Record<string, Function>, fieldsQuery?: string }>} [own]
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
