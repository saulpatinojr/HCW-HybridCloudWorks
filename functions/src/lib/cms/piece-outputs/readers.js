/**
 * readers.js: how each place that links to a piece is read (sources.js names
 * them). One query for each, by the piece's id, bounded, and without any long
 * text: a caption or a title is cut short, and a transcript is never read.
 *
 * Every place asks for the editor role on its own Page, the role this read
 * asks for, so nothing is shown here that its Page would refuse.
 *
 * A newsletter is also matched by address. The weekly build collects new
 * pieces by itself and stores each one's web address and no id
 * (newsletter/sections.js), so an id alone would say "in no newsletter" about
 * a piece that went out in one.
 */
import { absoluteUrl, plainText } from '../../newsletter/section-text.js';
import { pieceAddress } from '../piece-address.js';
import { OUTPUT_ROWS_MAX } from './sources.js';

const MAX_TITLE = 120;
const NOT_DELETED = '(NOT IS_DEFINED(c.softDeletedAt) OR IS_NULL(c.softDeletedAt))';

const firstOf = (row, keys) => keys.map((key) => row[key]).find(Boolean) || null;

/** The fields every row has. `titles` and `dates` are the fields to read each from, the first filled in. */
const rowOf = (titles, dates) => (row) => ({
  id: row.id,
  title: plainText(firstOf(row, titles), MAX_TITLE),
  status: String(row.status || ''),
  date: firstOf(row, dates),
});

/** A failed send leaves `status` as it was and says so in `syncStatus`. */
function socialRow(row) {
  const shown = rowOf(['caption'], ['scheduledAt', 'publishedAt', 'createdAt'])(row);
  return row.syncStatus === 'failed' ? { ...shown, status: 'failed' } : shown;
}

/** `kept` says which tab lists a draft issue: one saved to Drafts is on that tab. */
const newsletterRow = (row) => ({
  ...rowOf(['subject'], ['sentAt', 'scheduledAt', 'createdAt'])(row),
  kept: Boolean(row.savedAt),
});

/** An audio book, and a lesson in it, open by the book's provider and exam code. */
const audioRow = (titles, dates) => (row) => ({
  ...rowOf(titles, dates)(row),
  provider: String(row.provider || ''),
  examCode: String(row.examCode || ''),
});

/** A piece carries what the pipeline's stage table reads, so it is labelled and linked as it is everywhere else. */
const pieceRow = (row) => ({
  ...rowOf(['Title', 'title'], ['updatedAt'])(row),
  contentStatus: String(row.contentStatus || ''),
  Live: row.Live === true,
});

const byId = (where) => (piece) => ({
  where,
  parameters: [{ name: '@id', value: piece.id }],
});

/**
 * An issue's items sit two lists deep, reached with JOIN as the image
 * gallery's own check does (gallery/picked-image-stores.js). An issue that
 * lists the piece twice comes back twice; read.js keeps each record once.
 */
const ISSUE_ITEMS = 'c JOIN s IN c.sections JOIN i IN s.items';
const IN_AN_ISSUE =
  "c.kind = 'weekly_issue' AND c.status != 'deleted' " +
  'AND (i.contentId = @id OR ARRAY_CONTAINS(@addresses, i.url))';

/** By id for a block the owner added, by address for a piece the build collected. */
function newsletterMatch(piece) {
  const address = absoluteUrl(pieceAddress(piece));
  return {
    where: IN_AN_ISSUE,
    parameters: [
      { name: '@id', value: piece.id },
      { name: '@addresses', value: address ? [address] : [] },
    ],
  };
}

/** Any piece, live or not, whose related records name this one. */
const relatedMatch = (piece) => ({
  where: `${NOT_DELETED} AND c.id != @id AND ARRAY_CONTAINS(c.relations, @ref, true)`,
  parameters: [
    { name: '@id', value: piece.id },
    { name: '@ref', value: { source: 'content', id: piece.id } },
  ],
});

/** Each place: its container, the fields read, which records match, and a record as a row. */
export const OUTPUT_READERS = Object.freeze({
  social: {
    container: 'social_posts',
    fields: ['caption', 'status', 'syncStatus', 'scheduledAt', 'publishedAt', 'createdAt'],
    match: byId('c.contentId = @id'),
    toRow: socialRow,
  },
  newsletter: {
    container: 'newsletters',
    from: ISSUE_ITEMS,
    fields: ['subject', 'status', 'savedAt', 'sentAt', 'scheduledAt', 'createdAt'],
    match: newsletterMatch,
    toRow: newsletterRow,
  },
  lessons: {
    container: 'listen_and_learn_episodes',
    fields: ['title', 'areaName', 'status', 'provider', 'examCode', 'approvedAt', 'generatedAt'],
    match: byId(`c.sourceContentId = @id AND ${NOT_DELETED}`),
    toRow: audioRow(['title', 'areaName'], ['approvedAt', 'generatedAt']),
  },
  books: {
    container: 'listen_and_learn',
    fields: ['title', 'certTitle', 'provider', 'examCode', 'updatedAt'],
    match: byId(`ARRAY_CONTAINS(c.sourceContentIds, @id) AND ${NOT_DELETED}`),
    toRow: audioRow(['title', 'certTitle', 'examCode'], ['updatedAt']),
  },
  podcast: {
    container: 'podcast_transcripts',
    fields: ['title', 'sourceTitle', 'status', 'approvedAt', 'generatedAt'],
    match: byId("c.sourceKind = 'article' AND c.sourceId = @id"),
    toRow: rowOf(['title', 'sourceTitle'], ['approvedAt', 'generatedAt']),
  },
  evidence: {
    container: 'ambassador',
    fields: ['title', 'date'],
    match: byId(
      `c.docType = 'evidence' AND c.sourceModule = 'content' AND c.sourceId = @id AND ${NOT_DELETED}`
    ),
    toRow: rowOf(['title'], ['date']),
  },
  pieces: {
    container: 'content',
    fields: ['Title', 'title', 'contentStatus', 'Live', 'updatedAt'],
    match: relatedMatch,
    toRow: pieceRow,
  },
  recordings: {
    container: 'recordings',
    fields: ['title', 'status', 'recordedAt', 'createdAt'],
    match: byId('c.contentId = @id'),
    toRow: rowOf(['title'], ['recordedAt', 'createdAt']),
  },
  images: {
    container: 'generated_content_images',
    fields: ['title', 'slot', 'createdAt'],
    match: byId(`(c.contentId = @id OR c.articleId = @id) AND ${NOT_DELETED}`),
    toRow: rowOf(['title', 'slot'], ['createdAt']),
  },
  older: {
    container: 'blogs',
    fields: ['Title', 'title', 'publishedAt'],
    match: byId(`(c.sourceContentId = @id OR c.publishedContentId = @id) AND ${NOT_DELETED}`),
    toRow: rowOf(['Title', 'title'], ['publishedAt']),
  },
});

/** One place's query for one piece: `{ container, query, parameters }`. */
export function outputQuery(reader, piece) {
  const { where, parameters } = reader.match(piece);
  const fields = ['id', ...reader.fields].map((field) => `c.${field}`).join(', ');
  return {
    container: reader.container,
    query: `SELECT TOP ${OUTPUT_ROWS_MAX + 1} ${fields} FROM ${reader.from || 'c'} WHERE ${where}`,
    parameters,
  };
}
