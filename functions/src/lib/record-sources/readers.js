/**
 * readers.js — how each record source (sources.js) is read from the database.
 *
 * A reader says six things (a reader of records kept as code says `docs`
 * in place of the first two; see "A SOURCE GETS ITS READER", way 1):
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
 *    makes the records pickable and nothing else. The stored recordings are
 *    read this way:
 *
 *      recordings      the Recording Hub's stored recordings that have a
 *                      transcript. The query that lists them and the three
 *                      things a row says (id, title, the day it was stored)
 *                      are the Recording Hub's own
 *                      (admin-integrations/recording-picks.js), so this row
 *                      and that Page's one-recording read cannot disagree.
 *                      "Has a transcript" is the query's WHERE clause, so
 *                      the reader has no rule of its own and no transcript
 *                      is sent here to decide. A row has no link (`url` is null:
 *                      the audio is not kept) and no technology (''), which
 *                      is how any row without one says so; the answer's
 *                      list of technologies is then empty. It has no extra
 *                      field, and must never get one that carries the
 *                      transcript or a part of it
 *
 *    Two more are written here and read from no database at all: `designs`
 *    and `labs`, the built-in reference designs and the labs, which are
 *    kept as code in the website's half of the repository. A reader of this
 *    kind names `docs`, a function that answers the records, in place of
 *    `container` and `listQuery`; list.js calls it and sends no query. The
 *    records are the short list a script writes (cms/built-in-records.js):
 *
 *      designs         one row for each built-in design: its title, the
 *                      address of its page on the site, and its provider as
 *                      the technology. No date. The picker's list leaves out
 *                      a built-in design whose page a published design now
 *                      stands on (`offered`, a rule a reader may name for
 *                      the picker's list alone; `designsNotPublishedOver`
 *                      below says how the two are told apart)
 *      labs            one row for each lab that is open (`available`). A
 *                      lab that is not open yet is refused by the reader's
 *                      rule, so it is never offered and never named as a
 *                      row. The technologies are the provider hubs the lab
 *                      is listed under. No date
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
 *      certifications  the vendor on file, or else the vendor the issuer
 *                      belongs to (admin-crud/cert-vendors.js), or else the
 *                      issuer's own name,
 *                      read by the import's own function (import-readers.js
 *                      certificationTechnology), so a certification filters
 *                      here under the technology it is recorded with there.
 *                      An issuer stored as a list reads as its first name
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
 *                      `studyGuideUrl`, the stored link to the exam's study
 *                      guide (the page that lists its weighted skill areas),
 *                      when it passes the one rule for that link
 *                      (admin-crud/cert-values.js studyGuideLink: a whole
 *                      `https://` address of a bounded length), otherwise
 *                      ''. Saving a certification holds the field to the
 *                      same rule, so '' is what a certification saved before
 *                      the field existed answers, and what a value written
 *                      some other way answers when the study guide run would
 *                      refuse it. It has one spelling. No second query
 *
 * A certification's `learnUrl` is not on offer. It is the provider's page
 * about the certification, which is another page: the study guide run reads
 * the link it is given as a study guide, and stops with an error when that
 * page lists no weighted skill areas (listen-and-learn/studyguide-learn.js).
 * The row's own `url` stays the verify link.
 *
 * The two lists are separate on purpose. An entry in IMPORT_READERS makes a
 * kind of record importable as evidence through the import route. A source
 * that should only be picked from must not gain that as a side effect, so it
 * is written in OWN_READERS and never added there.
 */
import { studyGuideLink } from '../admin-crud/cert-values.js';
import { PICKABLE_RECORDINGS_QUERY, recordingSummary } from '../admin-integrations/recording-picks.js';
import {
  IMPORT_READERS,
  LIVE_CONTENT_QUERY,
  LIVE_CONTENT_QUERY_WITH_SUMMARY,
  isLiveContent,
  certificationCode,
  certificationTechnology,
  talkTechnologies,
} from '../ambassador/import-readers.js';
import { BUILT_IN_DESIGNS, BUILT_IN_LABS } from '../cms/built-in-records.js';
import { pieceAddress, siteAddress } from '../cms/piece-address.js';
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
 * not file from. The stored recordings are the one such source today; the
 * header of this file says how they are read. Talks, certifications and
 * live pieces are read through the import's readers.
 */
/** A built-in record's page as a whole web address, or null when it has no path. */
const pageOf = (entry) => siteAddress(entry.path) || null;

/**
 * The built-in designs a picker offers: the rows given, without any whose
 * page a published design now stands on. A design written in the admin and
 * published at a built-in design's address is laid over it on the site, so
 * the two are one page; it is picked from the live pieces, and offering the
 * built-in one as well would put the same page in two lists. Told apart by
 * address: a live piece whose address (cms/piece-address.js) is the built-in
 * design's page. One read of the live pieces. When that read fails every
 * row is offered: a design shown twice is better than a picker that cannot
 * be used. Only the picker's list is narrowed. A relation that already
 * names such a built-in design is still named (list.js readRecordRows).
 */
async function designsNotPublishedOver(store, rows) {
  try {
    const live = await store.queryDocs('content', LIVE_CONTENT_QUERY, []);
    const taken = new Set((live || []).filter(isLiveContent).map(pieceAddress).filter(Boolean));
    return rows.filter((row) => !taken.has(row.url));
  } catch {
    return rows;
  }
}

/** Whether a lab is open to visitors today. A lab that is not is never a row. */
export const isOpenLab = (lab) => lab?.status === 'available';

const OWN_READERS = Object.freeze({
  recordings: Object.freeze({
    container: 'recordings',
    listQuery: PICKABLE_RECORDINGS_QUERY,
    toRow: (doc) => ({ ...recordingSummary(doc), url: null, technology: '' }),
  }),
  designs: Object.freeze({
    docs: () => BUILT_IN_DESIGNS,
    offered: designsNotPublishedOver,
    toRow: (design) => ({
      id: design.id,
      title: design.title,
      date: null,
      url: pageOf(design),
      technology: design.provider,
    }),
  }),
  labs: Object.freeze({
    docs: () => BUILT_IN_LABS,
    accepts: isOpenLab,
    toRow: (lab) => ({
      id: lab.id,
      title: lab.title,
      date: null,
      url: pageOf(lab),
      ...technologyOfRow([...lab.providers]),
    }),
  }),
});

/**
 * The technology of a record read through the import's reader, by source id:
 * one name, or a list where a record may name several (technologyOfRow).
 */
const IMPORTED_TECHNOLOGY = Object.freeze({
  speaking: talkTechnologies,
  certifications: certificationTechnology,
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
    studyGuideUrl: (doc) => studyGuideLink(doc.studyGuideUrl),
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

/** Whether a reader says where its records come from: a database query, or a function that answers them. */
const namesItsRecords = (reader) =>
  typeof reader?.docs === 'function' ||
  (typeof reader?.container === 'string' && typeof reader?.listQuery === 'string');

/** A reader written for a source, checked and frozen; null when a part is missing. */
function ownReader(reader) {
  if (!namesItsRecords(reader) || typeof reader.toRow !== 'function') return null;
  return Object.freeze({
    // A reader of records kept as code names `docs` and no container.
    ...(typeof reader.docs === 'function' ? { docs: reader.docs } : {}),
    // A rule for the picker's list alone, over the rows already read.
    ...(typeof reader.offered === 'function' ? { offered: reader.offered } : {}),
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
 * `added` is a parameter so a test can add a made-up source, or put a
 * reader of its own in a real source's place; the app passes nothing. What
 * a test adds is laid over OWN_READERS, never in its place, so the sources
 * written there keep their readers in that test too.
 *
 * @param {readonly string[]} sourceIds
 * @param {Record<string, { container: string, listQuery: string, accepts?: Function, toRow: Function, fields?: Record<string, Function>, fieldsQuery?: string }>} [added]
 */
export function buildRecordReaders(sourceIds, added = {}) {
  const own = { ...OWN_READERS, ...added };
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
