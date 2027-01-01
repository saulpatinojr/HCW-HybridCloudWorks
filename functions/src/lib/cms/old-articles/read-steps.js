/**
 * read-steps.js: how the check of the older article store reads the
 * database. Every read has a row limit and shares one time limit, and none
 * of these functions can write: the store they are given holds three read
 * functions only (functions/old-articles-http.js).
 *
 * A read that fails or runs out of time is noted by a fixed code and the
 * check goes on without it. The caller then answers "not complete".
 */
import { isSoftDeleted } from '../../public-read-rules.js';
import { nameKey } from './compare-text.js';
import { LIMITS } from './progress.js';
import { readyToCompare } from './sort-record.js';
import { BODY_FIELDS, SHORT_TEXT_FIELDS, oldRecordFacts, slugKey, textFieldsOf } from './old-record.js';

/** Old records read side by side, each by its own id. */
const SIDE_BY_SIDE = 8;
/** Articles whose text is asked for in one query. */
const TEXTS_AT_ONCE = 10;

const chunksOf = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, at) => list.slice(at * size, (at + 1) * size));

/** `ids` as query parameters: the text for `IN (...)` and the values. */
const inList = (ids) => ({
  names: ids.map((_, at) => `@id${at}`).join(', '),
  parameters: ids.map((value, at) => ({ name: `@id${at}`, value })),
});

/**
 * Every old record, as facts. Each is read whole, by its id: the names of
 * the fields that hold its text are not known until it is read.
 */
export async function readOldRecords(store, progress) {
  const total = await progress.step('old-count', () => store.countDocs('blogs'));
  const found = await progress.step('old-list', () => store.queryDocs('blogs', `SELECT TOP ${LIMITS.oldRecords + 1} c.id FROM c`));
  const ids = (found || []).map((row) => row.id);
  if (ids.length > LIMITS.oldRecords) progress.note('old-too-many');
  const records = [];
  let unread = 0;
  let size = 0;
  for (const group of chunksOf(ids.slice(0, LIMITS.oldRecords), SIDE_BY_SIDE)) {
    if (size > LIMITS.oldText) {
      progress.note('old-too-large');
      unread += group.length;
      continue;
    }
    const docs = await Promise.all(group.map((id) => progress.step('old-read', () => store.readDoc('blogs', id, id))));
    for (const doc of docs) {
      if (!doc) {
        unread += 1;
        continue;
      }
      const facts = oldRecordFacts(doc);
      size += facts.size;
      records.push(facts);
    }
  }
  // Fewer or more than the store says it holds: something was missed, or changed meanwhile.
  if (total !== null && total !== records.length) progress.note('old-count-differs');
  return { total, records, unread };
}

/** Names are short, so many fit in one answer from the database. */
const NAMES_PER_PAGE = 1000;

const ARTICLE_QUERY = `SELECT TOP ${LIMITS.articles + 1} c.id, c.publishedBlogId, c.slug, c.Slug, c.title, c.Title, c.contentStatus, c.Status, c.softDeletedAt, c.softDeleteExpiresAt FROM c`;

const hasStatus = (row, wanted) => [row.contentStatus, row.Status].some((status) => String(status || '').toLowerCase() === wanted);

/** Where an article is. One in the trash or rejected is not kept: the clean-up timers delete both in time. */
function placeOf(row) {
  if (isSoftDeleted(row)) return 'trash';
  if (hasStatus(row, 'rejected')) return 'rejected';
  return hasStatus(row, 'archived') ? 'archived' : 'current';
}

/** The names of every article of the current store, with no text. `whole` is false when some are missing. */
export async function readArticles(store, progress) {
  const rows = await progress.step('articles-list', () => store.queryDocs('content', ARTICLE_QUERY, [], { maxItemCount: NAMES_PER_PAGE }));
  if (rows && rows.length > LIMITS.articles) progress.note('articles-too-many');
  return {
    whole: Boolean(rows) && rows.length <= LIMITS.articles,
    articles: (rows || []).map((row) => ({
      id: row.id,
      oldId: row.publishedBlogId || null,
      slugs: [slugKey(row.slug), slugKey(row.Slug)].filter(Boolean),
      titles: [nameKey(row.Title), nameKey(row.title)].filter(Boolean),
      place: placeOf(row),
    })),
  };
}

/** A field name that is safe to write in a query. The rest are left out, so their text counts as not found. */
const PLAIN_NAME = /^[A-Za-z_][\w -]{0,80}$/;

/** The fields to ask an article for: the known ones, and any other that holds text in an old record. */
export function fieldsToAskFor(records) {
  const inOldRecords = records.flatMap((record) => record.fields.map((field) => field.name));
  return [...new Set([...BODY_FIELDS, ...SHORT_TEXT_FIELDS, ...inOldRecords])].filter((name) => PLAIN_NAME.test(name));
}

/** A record's text, ready to compare. */
export const readyOf = (doc) => readyToCompare(textFieldsOf(doc));

/**
 * The text of some articles, a few at a time. `each` gets one article's id
 * and its text, ready to compare, and nothing is kept afterwards.
 *
 * @returns {Promise<Set<string>>} the ids whose text was read
 */
export async function readArticleTexts(store, progress, { ids, fields, each }) {
  const read = new Set();
  const columns = fields.map((name) => `c["${name}"]`).join(', ');
  for (const group of chunksOf(ids, TEXTS_AT_ONCE)) {
    const { names, parameters } = inList(group);
    const docs = await progress.step('article-texts', () =>
      store.queryDocs('content', `SELECT c.id, ${columns} FROM c WHERE c.id IN (${names})`, parameters)
    );
    for (const doc of docs || []) {
      if (progress.isOver()) return read;
      read.add(doc.id);
      each(doc.id, readyOf(doc));
    }
  }
  return read;
}

/** The kept versions of some articles, handed on like the articles' own text. */
export async function readVersionTexts(store, progress, { ids, each }) {
  for (const group of chunksOf(ids, TEXTS_AT_ONCE)) {
    const { names, parameters } = inList(group);
    const docs = await progress.step('versions', () =>
      store.queryDocs(
        'content_versions',
        `SELECT TOP ${LIMITS.versions + 1} c.contentId, c.draft, c.summary, c.sidebarContent FROM c WHERE c.contentId IN (${names})`,
        parameters
      )
    );
    if (docs && docs.length > LIMITS.versions) progress.note('versions-too-many');
    for (const doc of docs || []) {
      if (progress.isOver()) return;
      each(doc.contentId, readyOf({ draft: doc.draft, summary: doc.summary, sidebarContent: doc.sidebarContent }));
    }
  }
}
