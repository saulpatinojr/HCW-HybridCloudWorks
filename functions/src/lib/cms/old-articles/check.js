/**
 * check.js: is anything in the older article store worth keeping? (ADR 0064,
 * step 3.) It reads every record of the older store, compares each with the
 * current store, its kept versions and the owner's Second Brain notes, and
 * answers which group each record is in. It writes nothing.
 *
 * What it does not read, and says so in its answer: the yearly archive files
 * and the nightly backups. Both are large files in storage and would have to
 * be read whole.
 */
import { GROUPS, compareRecord, isCopy, sortRecord } from './sort-record.js';
import {
  fieldsToAskFor,
  readArticleTexts,
  readArticles,
  readOldRecords,
  readVersionTexts,
} from './read-steps.js';
import { LIMITS, createProgress } from './progress.js';
import { readNoteText, readNoteTitles } from './read-notes.js';

/** Copies that were not looked at. The page says it in words. */
export const NOT_READ = Object.freeze(['yearly-archive', 'nightly-backup']);

/** Adds `value` to the list kept under `key`. */
const addTo = (map, key, value) => (map.has(key) ? map.get(key).push(value) : map.set(key, [value]));

function indexArticles(articles) {
  const index = { byId: new Map(), byOldId: new Map(), bySlug: new Map(), byTitle: new Map() };
  for (const article of articles) {
    index.byId.set(article.id, [article]);
    if (article.oldId) addTo(index.byOldId, article.oldId, article);
    article.slugs.forEach((slug) => addTo(index.bySlug, slug, article));
    article.titles.forEach((title) => addTo(index.byTitle, title, article));
  }
  return index;
}

/** The articles one old record may be a copy of, each once, by its strongest tie. */
function likesOf(record, index) {
  const ties = [
    ...[record.id, ...record.names].map((id) => ['link', index.byId.get(id)]),
    ['link', index.byOldId.get(record.id)],
    ...record.slugs.map((slug) => ['slug', index.bySlug.get(slug)]),
    ['title', record.titleKey && index.byTitle.get(record.titleKey)],
  ];
  const likes = new Map();
  for (const [by, articles] of ties) {
    for (const article of articles || []) {
      if (!likes.has(article.id)) likes.set(article.id, { id: article.id, by, place: article.place });
    }
  }
  return [...likes.values()];
}

/** Where a kept article can be. */
const KEPT = ['current', 'archived'];

/** For each article id, the records waiting to be compared with it. */
function waitingFor(entries) {
  const waiting = new Map();
  for (const entry of entries) {
    for (const like of entry.likes) if (KEPT.includes(like.place)) addTo(waiting, like.id, { entry, like });
  }
  return waiting;
}

const isSettled = (entry) => entry.results.some(({ result }) => isCopy(result));

async function compareWithArticles(store, progress, entries) {
  const waiting = waitingFor(entries);
  const read = await readArticleTexts(store, progress, {
    ids: [...waiting.keys()],
    fields: fieldsToAskFor(entries.map((entry) => entry.record)),
    each: (id, text) => {
      for (const { entry, like } of waiting.get(id) || []) {
        entry.results.push({ by: like.by, place: like.place, result: compareRecord(entry.record, text) });
      }
    },
  });
  for (const [id, pairs] of waiting) {
    if (read.has(id)) continue;
    // Listed a moment ago and not answered now: it was not compared.
    progress.note('article-texts');
    for (const { entry } of pairs) entry.comparedAll = false;
  }
}

/** Kept versions are read only for records that are not a copy of an article as it is now. */
async function compareWithVersions(store, progress, entries) {
  const waiting = waitingFor(entries.filter((entry) => !isSettled(entry)));
  await readVersionTexts(store, progress, {
    ids: [...waiting.keys()],
    each: (id, text) => {
      for (const { entry, like } of waiting.get(id) || []) {
        const result = compareRecord(entry.record, text);
        // A version that differs says nothing the article itself did not.
        if (isCopy(result)) entry.results.push({ by: like.by, place: 'version', result });
      }
    },
  });
}

async function compareWithNotes(store, progress, entries, owner) {
  const notes = await readNoteTitles(store, progress, owner);
  const ids = new Set(notes.map((note) => note.id));
  const byTitle = new Map(notes.filter((note) => note.titleKey).map((note) => [note.titleKey, note.id]));
  for (const entry of entries) {
    const { id, titleKey } = entry.record;
    const noteId = ids.has(id) ? id : byTitle.get(titleKey);
    if (!noteId || isSettled(entry)) continue;
    const text = await readNoteText(store, progress, { id: noteId, owner });
    entry.note = { by: ids.has(id) ? 'id' : 'title', result: text ? compareRecord(entry.record, text) : null };
  }
  return notes.length;
}

// ----------------------------------------------------------------- answer

const rowDate = ({ dates }) => dates.published || dates.created || dates.changed;

function rowOf({ record, linked, sorted }) {
  return {
    // Which record a row is, and the version that was read: the delete route takes both (delete.js).
    id: record.id,
    version: record.version,
    title: record.title,
    date: rowDate(record),
    reason: sorted.reason,
    public: record.isPublic,
    picture: record.picture,
    linked,
    ...(sorted.match === undefined ? {} : { match: sorted.match }),
  };
}

/** The least alike first, then the newest. */
const byNeed = (a, b) => (a.match ?? 0) - (b.match ?? 0) || String(b.date || '').localeCompare(String(a.date || ''));

const groupsOf = (entries) =>
  GROUPS.map((id) => {
    const records = entries.filter((entry) => entry.sorted.group === id).map(rowOf).sort(byNeed);
    return { id, count: records.length, records };
  });

function rangeOf(records, name) {
  const dates = records.map((record) => record.dates[name]).filter(Boolean).sort();
  return { oldest: dates[0] || null, newest: dates.at(-1) || null, without: records.length - dates.length };
}

const countOf = (list, test) => list.filter(test).length;

/**
 * Run the check.
 *
 * @param {object} deps
 * @param {{ countDocs: Function, queryDocs: Function, readDoc: Function }} deps.store read functions only
 * @param {string|null} deps.owner the account that asked, for its own notes
 * @param {{ warn?: Function }} deps.log
 * @param {() => number} [deps.now] milliseconds
 * @param {number} [deps.milliseconds] the time limit
 */
export async function checkOldArticles({ store, owner, log, now = Date.now, milliseconds = LIMITS.milliseconds }) {
  const progress = createProgress({ now, log, milliseconds });
  const { total, records, unread } = await readOldRecords(store, progress);
  const { whole, articles } = await readArticles(store, progress);
  const index = indexArticles(articles);
  const entries = records.map((record) => ({
    record,
    likes: likesOf(record, index),
    linked: index.byOldId.has(record.id),
    results: [],
    note: null,
    comparedAll: whole,
  }));
  await compareWithArticles(store, progress, entries);
  await compareWithVersions(store, progress, entries);
  const notes = await compareWithNotes(store, progress, entries, owner);
  for (const entry of entries) entry.sorted = sortRecord(entry.record, entry);

  const problems = progress.problems();
  return {
    complete: problems.length === 0 && unread === 0 && total === records.length,
    problems,
    checkedAt: new Date(now()).toISOString(),
    total,
    read: records.length,
    unread,
    compared: { articles: articles.length, notes },
    notRead: [...NOT_READ],
    dates: {
      created: rangeOf(records, 'created'),
      changed: rangeOf(records, 'changed'),
      written: rangeOf(records, 'written'),
    },
    counts: {
      public: countOf(records, (record) => record.isPublic),
      published: countOf(records, (record) => record.wasPublished),
      picture: countOf(records, (record) => record.picture),
      linked: countOf(entries, (entry) => entry.linked),
    },
    groups: groupsOf(entries),
  };
}
