/**
 * Import readers (ADR 0033 §4): how a document in another module becomes an
 * evidence row. One reader per source module — the container to read, the
 * query the import picker lists, and `toEvidence`, the snapshot of what the
 * source said at link time.
 */
import { isHttpUrl, toCalendarDate } from './model.js';
import { pieceAddress } from '../cms/piece-address.js';
import { namedTechnologies } from '../cms/stored-technologies.js';
import { SQL_PUBLIC_DOCUMENT, isPublicDocument } from '../public-read-rules.js';
import { parseCsv } from './csv.js';
import { pointsToEvidence } from './points-reader.js';
import { vendorForIssuer } from '../admin-crud/cert-vendors.js';
import { cleanLinkList } from '../admin-crud/cert-values.js';
import { cleanEvidenceFiles } from '../admin-crud/cert-evidence-files.js';

export { parseCsv } from './csv.js';

const firstString = (doc, keys) => {
  for (const key of keys) {
    const value = doc?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
};

const firstUrl = (doc, keys) => {
  const value = firstString(doc, keys);
  return isHttpUrl(value) ? value : null;
};

const NO_METRICS = () => ({ reach: null, attendees: null, views: null, credits: null });

/**
 * The fields of a stored piece the live content query asks the database
 * for, in the order the query names them. This is the one list both
 * queries below are built from.
 */
const LIVE_CONTENT_FIELDS = Object.freeze([
  'id',
  'title',
  'Title',
  'publishedAt',
  'publishedDate',
  'cp_sortDate',
  'publishedUrl',
  'publicUrl',
  'slugPageUrl',
  'curatedSubpagePath',
  // `Cloud Provider` is the older spelling of cloudProvider; the shared record
  // picker reads either as the piece's technology (record-sources/readers.js).
  'cloudProvider',
  'Cloud Provider',
  'type',
  // The rest of what the address rule reads (cms/piece-address.js
  // ADDRESS_READS; the lines above already have the others), so a row's
  // address is the one the whole record gives (#1976).
  'blogUrl',
  'provider',
  'slug',
  'Slug',
  'publishTarget',
  'contentType',
  // What isPublicDocument reads, so the picker can hold each row to it (evidence.js listImportSources).
  'Live',
  'Status',
  'contentStatus',
  'softDeletedAt',
  'softDeleteExpiresAt',
]);

/**
 * The two spellings of a piece's summary. They are not in the list above,
 * on purpose: a piece may store 10,000 characters in each
 * (cms/content-update-validation.js), and neither the import nor an
 * ordinary picker reads them, so they are fetched only by the second query
 * below.
 */
const LIVE_CONTENT_SUMMARY_FIELDS = Object.freeze(['Summary', 'summary']);

/** A field as a query names it: `c.title`, or `c["Cloud Provider"]` for a name that is not one word. */
const selectedAs = (field) => (/^\w+$/.test(field) ? `c.${field}` : `c["${field}"]`);

/**
 * The live-content predicate public-reads.js uses, so an import offers only
 * what visitors can see, over the fields given. What visitors can open is
 * what can be recorded (#1897): the WHERE is the public site's own clauses,
 * not a copy of them.
 */
const liveContentQuery = (fields) =>
  `SELECT TOP 500 ${fields.map(selectedAs).join(', ')} FROM c ` +
  `WHERE ${SQL_PUBLIC_DOCUMENT}`;

/**
 * The query that lists live pieces: what the evidence import's list reads,
 * and what the shared record picker reads for a caller that asks for no
 * extra field. It selects no summary.
 */
export const LIVE_CONTENT_QUERY = liveContentQuery(LIVE_CONTENT_FIELDS);

/**
 * The same query with the piece's summary as well, in both spellings of the
 * field. Only the shared record picker uses it, and only for a form that
 * asked for the summary (record-sources/readers.js, #1984). The cut to a
 * short plain text happens after the read, by the newsletter's own
 * function, not in the query: the markup is taken out before the text is
 * cut, which a query cannot do.
 */
export const LIVE_CONTENT_QUERY_WITH_SUMMARY = liveContentQuery([
  ...LIVE_CONTENT_FIELDS,
  ...LIVE_CONTENT_SUMMARY_FIELDS,
]);

/**
 * The live pieces that name one record as something they cover: the same
 * query with each piece's `relations`, kept to the pieces whose list holds
 * the reference given as `@ref` (`{ source, id }`). The third argument of
 * ARRAY_CONTAINS lets an entry match when it carries more than those two
 * words. Read by cms/relations-backlinks.js, which checks each row again.
 */
export const LIVE_CONTENT_RELATED_QUERY =
  `SELECT TOP 500 ${[...LIVE_CONTENT_FIELDS, 'relations'].map(selectedAs).join(', ')} FROM c ` +
  `WHERE (${SQL_PUBLIC_DOCUMENT}) AND ARRAY_CONTAINS(c.relations, @ref, true)`;

/**
 * LIVE_CONTENT_QUERY's test, for one document read by id: the import may
 * file only what the picker could have offered (review of #1890: a request
 * naming an unpublished id was filed as evidence).
 */
export function isLiveContent(doc) {
  // The public site's rule (public-read-rules.js), so a piece can be recorded
  // exactly when a visitor can open it (#1897).
  return isPublicDocument(doc || null);
}

/**
 * The technologies a talk names: the ones chosen on its edit form and stored
 * in `technologies` (checked against the provider list when the talk is
 * saved, admin-identity/speaker-event-rules.js). Each once, in the stored
 * order; empty for a talk that names none, which is every talk saved before
 * the field existed.
 *
 * This is the one place that reads the field. The shared record picker
 * (record-sources/readers.js) lists and filters talks by what this answers,
 * and the import below records the same list, so the two cannot disagree
 * about a talk that names its technologies.
 *
 * How the stored list is read (text only, trimmed, each once) is written
 * once, in cms/stored-technologies.js, because a program's stored list is
 * read the same way.
 */
export function talkTechnologies(doc) {
  return namedTechnologies(doc);
}

function speakingToEvidence(doc) {
  const title =
    firstString(doc, ['eventName', 'name', 'title', 'Title']) || `Speaking event ${doc.id}`;
  const date = toCalendarDate(doc.date);
  const url = firstUrl(doc, ['eventUrl', 'website', 'presentationUrl']);
  const attendance = Number(doc.attendance);
  // The technologies chosen for the talk come first. A talk that names none
  // keeps what the import has always recorded for it: its free-text topic.
  const chosen = talkTechnologies(doc);
  return {
    title,
    date,
    url,
    snapshot: { title, date, url },
    metrics: { ...NO_METRICS(), attendees: Number.isFinite(attendance) ? attendance : null },
    technology: chosen.length > 0 ? chosen : topicList(doc.topic),
    description: typeof doc.description === 'string' ? doc.description.slice(0, 8000) : '',
  };
}

function topicList(topic) {
  if (Array.isArray(topic)) return topic;
  return topic ? [String(topic)] : [];
}

/**
 * A certification's exam code ("EX-100"), without the spaces around it, or
 * '' when it has none. A certification may store it as `code` or, in the
 * older spelling, as `Code` (admin-crud/certification-rules.js allows
 * both); `code` is read first.
 *
 * This is the one place that reads the field. The import below records it,
 * and the shared record picker (record-sources/readers.js) offers it as a
 * row's exam code, so the two cannot disagree about a certification.
 */
export function certificationCode(doc) {
  return firstString(doc, ['code', 'Code']);
}

/** A stored value as one name: text without the spaces around it, or the first such text of a list; '' otherwise. */
const firstName = (value) => {
  for (const entry of Array.isArray(value) ? value : [value]) {
    if (typeof entry === 'string' && entry.trim()) return entry.trim();
  }
  return '';
};

/**
 * The technology a certification is recorded under; '' when it has neither
 * a vendor nor an issuer. In order:
 *
 *   1. its `vendor`, when one is on file;
 *   2. the vendor its issuer belongs to (admin-crud/cert-vendors.js), which
 *      is the vendor the Certifications page shows it under. Most
 *      certifications have no vendor on file, and without this step the same
 *      vendor's certifications were split between two names in the
 *      technology filter: the vendor's short key for the few that have one
 *      on file, and the issuer's full name for the rest;
 *   3. the issuer's own name, for an issuer that belongs to no vendor on
 *      that list.
 *
 * Older certifications store the issuer as a list holding one name, and
 * newer ones as text; the first name of a list is read, as the
 * Certifications page does.
 *
 * This is the one place that reads the two fields. The import below records
 * the name, and the shared record picker (record-sources/readers.js) lists
 * and filters a certification by it, so the two cannot disagree.
 */
export function certificationTechnology(doc) {
  const vendor = firstName(doc?.vendor);
  if (vendor) return vendor;
  const issuer = firstName(doc?.issuer);
  const known = vendorForIssuer(issuer);
  return known === 'other' ? issuer : known;
}

function certificationToEvidence(doc) {
  const title = firstString(doc, ['name', 'Name']) || `Certification ${doc.id}`;
  const date = toCalendarDate(doc.issueDate || doc.issue_date);
  const url = firstUrl(doc, ['verifyUrl', 'verify_url']);
  const code = certificationCode(doc);
  return {
    title,
    date,
    url,
    snapshot: { title, date, url },
    metrics: NO_METRICS(),
    technology: [certificationTechnology(doc)].filter(Boolean),
    description: code ? `Exam ${code}` : '',
  };
}

/**
 * What a certification keeps as its own evidence: its links (a transcript, a
 * badge page) and its documents kept in the Doc Vault, each a reference and
 * never a copy. A linked evidence row shows these read from the
 * certification each time (live-source.js); the import never stores them on
 * the row, so there is one list, on the certification.
 */
export function certificationAttachments(doc) {
  return { links: cleanLinkList(doc?.evidence), files: cleanEvidenceFiles(doc?.evidenceFiles) };
}

function contentToEvidence(doc) {
  const title = firstString(doc, ['title', 'Title']) || `Article ${doc.id}`;
  const date = toCalendarDate(doc.publishedAt || doc.publishedDate || doc.cp_sortDate);
  // The piece's address by the one rule (cms/piece-address.js), which the
  // browser's Live Pages and Link Hub follow too, so a piece has the same
  // link here as there (#1976).
  const url = pieceAddress(doc) || null;
  const type = firstString(doc, ['type']);
  return {
    title,
    date,
    url,
    snapshot: { title, date, url },
    metrics: NO_METRICS(),
    // Either spelling of the field, the newer first: the shared record
    // picker filters a piece by the same two (record-sources/readers.js), so
    // a piece is recorded under the technology it was picked by.
    technology: [firstString(doc, ['cloudProvider', 'Cloud Provider'])].filter(Boolean),
    description: type ? `Published ${type}` : '',
  };
}

// ── CSV readers: a file the owner exports, pasted or uploaded ────────────────

/**
 * The most CSV text one import takes, in characters. The API answers 413
 * past it and the import dialog refuses the file or paste before sending;
 * frontend/src/components/admin/ambassador/ambassadorModel.js mirrors it.
 */
export const CSV_IMPORT_MAX_CHARS = 1_000_000;

/**
 * The most records one import from a source takes, by id. The API answers
 * 400 past it, so a longer list is never cut short without saying so; the
 * import dialog stops choosing at the same number
 * (frontend/src/components/admin/ambassador/ambassadorModel.js mirrors it).
 */
export const IMPORT_IDS_MAX = 200;

/** Why a CSV row was not imported, as the import summary counts them. */
export const SKIP_REASONS = Object.freeze({
  classId: 'missing-class-id',
  courseOrDate: 'missing-course-or-date',
});

/** "MTM Class ID" → "mtmclassid", so a header matches however the export spells it. */
const headerKey = (header) =>
  String(header || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** The Metrics That Matter columns the reader uses, by the header keys each may carry. */
const MTM_COLUMNS = {
  classId: ['mtmclassid', 'classid', 'id'],
  course: ['coursename', 'course', 'coursetitle', 'title'],
  method: ['learningmethod', 'deliverymethod', 'method'],
  instructor: ['instructor', 'instructorname', 'trainer'],
  start: ['startdate', 'classstartdate', 'start'],
  end: ['enddate', 'classenddate', 'end'],
  location: ['location', 'city', 'country'],
  attendees: ['attendees', 'students', 'studentcount', 'numberofstudents', 'enrolled', 'learners'],
};

/** Each column's index in the header row, by the first matching key. */
function mtmColumnIndexes(header) {
  const keys = header.map(headerKey);
  return Object.fromEntries(
    Object.entries(MTM_COLUMNS).map(([column, names]) => [
      column,
      names.map((name) => keys.indexOf(name)).find((index) => index >= 0) ?? -1,
    ])
  );
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "4-Mar-2026", "4 March 26" or "March 4, 2026" as an ISO day, or null. */
function wordedDate(text) {
  const dayFirst = text.match(/^(\d{1,2})[ -]([a-z]{3,9})\.?,?[ -](\d{4}|\d{2})(?!\d)/i);
  const monthFirst = text.match(/^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})(?!\d)/i);
  if (!dayFirst && !monthFirst) return null;
  const [day, word, year] = dayFirst
    ? [dayFirst[1], dayFirst[2], dayFirst[3]]
    : [monthFirst[2], monthFirst[1], monthFirst[3]];
  const month = MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;
  return month ? isoDay(year, month, day) : null;
}

/** The parts as an ISO day, or null when they are no real day. A two-digit year is this century's. */
const isoDay = (year, month, day) =>
  toCalendarDate(
    `${year.length === 2 ? `20${year}` : year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  );

/**
 * An ISO day, a date with its month in words, or a slash date (M/D/YYYY, or
 * D/M/YYYY when the first part cannot be a month). A date with dots is read
 * day first, as the places that write it that way do.
 */
export function csvDate(value) {
  const text = String(value || '').trim();
  const iso = toCalendarDate(text);
  if (iso) return iso;
  const match = text.match(/^(\d{1,2})([/.-])(\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/);
  if (!match) return wordedDate(text);
  const [, a, mark, b, year] = match;
  const dayFirst = Number(a) > 12 || (mark === '.' && Number(b) <= 12);
  return dayFirst ? isoDay(year, b, a) : isoDay(year, a, b);
}

/**
 * The Metrics That Matter classes-delivered export as evidence seeds: one
 * row per class, titled by the course, dated by the start date, the method,
 * instructor, dates and location in the description, attendees when the
 * export carries a count. `sourceId` is the MTM class id, which keeps the
 * import idempotent; a row without one is skipped (`missing-class-id`)
 * rather than keyed on course and date, which would merge two classes of
 * the same course on the same day. A row without a course name or start
 * date is skipped too (`missing-course-or-date`). `skipped` counts them and
 * `reasons` says why.
 */
export function mctClassesToEvidence(text) {
  const [header, ...lines] = parseCsv(text);
  if (!header) return { items: [], skipped: 0, reasons: {} };
  const at = mtmColumnIndexes(header);
  const items = [];
  const reasons = {};
  let skipped = 0;
  for (const cells of lines) {
    const read = (column) => (at[column] >= 0 ? String(cells[at[column]] ?? '').trim() : '');
    const row = mctRowToEvidence(read);
    if (row.skip) {
      skipped += 1;
      reasons[row.skip] = (reasons[row.skip] || 0) + 1;
    } else {
      items.push(row.item);
    }
  }
  return { items, skipped, reasons };
}

/** One class row, read through `read(column)`: `{ item }`, or `{ skip }` naming why it was left out. */
function mctRowToEvidence(read) {
  const classId = read('classId');
  const title = read('course').slice(0, 300);
  const date = csvDate(read('start'));
  if (!classId) return { skip: SKIP_REASONS.classId };
  if (!title || !date) return { skip: SKIP_REASONS.courseOrDate };
  const end = csvDate(read('end'));
  const attendees = Number(read('attendees'));
  const facts = [
    read('method'),
    read('instructor') && `Instructor ${read('instructor')}`,
    end && end !== date ? `${date} to ${end}` : date,
    read('location'),
  ].filter(Boolean);
  return {
    item: {
      sourceId: `mct-class:${classId}`,
      title,
      date,
      url: null,
      snapshot: { title, date, url: null },
      metrics: {
        ...NO_METRICS(),
        attendees: Number.isFinite(attendees) && attendees > 0 ? attendees : null,
      },
      technology: [],
      description: `MCT class delivered: ${facts.join(' · ')}`.slice(0, 8000),
    },
  };
}

/**
 * Readers for a file the owner exports and pastes into the import dialog;
 * each names the evidence source its rows are stored under and turns the
 * text into seeds with a `sourceId` the import can stay idempotent on.
 */
export const CSV_READERS = Object.freeze({
  'mct-classes': {
    label: 'Delivered classes (Metrics That Matter CSV)',
    sourceModule: 'manual',
    toEvidence: mctClassesToEvidence,
  },
  // One program's own points sheet: it names exactly one program, scored in
  // credits, and a row already here takes the sheet's points (evidence.js).
  'program-points': {
    label: 'Points from a program (spreadsheet)',
    sourceModule: 'manual',
    oneProgram: true,
    toEvidence: (text, { programId }) => pointsToEvidence(text, { programId, dateOf: csvDate }),
  },
});

/**
 * One reader per source module the import can file from. Where each source
 * lives (`container`), the query that lists it (`listQuery`) and the rule a
 * row must pass (`accepts`) are written here and nowhere else: the shared
 * record picker (record-sources/readers.js) reads them from this list.
 */
export const IMPORT_READERS = Object.freeze({
  speaking: {
    container: 'speakerevents',
    listQuery: 'SELECT TOP 500 * FROM c',
    toEvidence: speakingToEvidence,
  },
  certifications: {
    container: 'certifications',
    listQuery: 'SELECT TOP 500 * FROM c',
    toEvidence: certificationToEvidence,
    // What the record keeps beside its facts, shown on a linked row and never stored there.
    attachments: certificationAttachments,
  },
  content: {
    container: 'content',
    listQuery: LIVE_CONTENT_QUERY,
    // A reader whose list is filtered says so here too, so an id sent to the
    // import is held to the same rule as the list (evidence.js importFromSource).
    accepts: isLiveContent,
    toEvidence: contentToEvidence,
  },
});
