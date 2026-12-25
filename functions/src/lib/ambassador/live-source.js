/**
 * A linked evidence row reads its record live.
 *
 * An evidence row filed from another Page (a certification, a talk, a
 * published piece) is a LINK to that record: it stores the record's Page
 * (`sourceModule`) and id (`sourceId`). The record owns its facts, so they
 * are read from the record each time and never trusted from the copy the
 * row was given when it was filed:
 *
 *   - title, date, link, technology and description (RECORD_OWNED), each
 *     where the record has a value; where it has none, the row's own stays;
 *   - the record's own evidence links and its documents kept in the Doc
 *     Vault (a reader's `attachments`), which are never copied to the row.
 *
 * The row owns the filing: its programs, requirement, verification, notes,
 * metrics and the files added on the row itself. Its `snapshot` (what the
 * record said when it was filed) is never changed here; `changedSinceFiled`
 * says when the record now reads differently.
 *
 * Nothing is written. A record that is gone, or that its Page's rule no
 * longer accepts (a piece taken down), leaves the row as it is stored, with
 * `source.found` false. A row typed by hand, or imported from a pasted
 * file, has no record and is answered exactly as stored.
 */
import { IMPORT_READERS } from './import-readers.js';
import { agentKeyMayRead } from '../record-sources/agent-access.js';
import { errorFacts } from '../http/error-response.js';

/** The fields of a linked row that belong to its record. */
export const RECORD_OWNED = Object.freeze(['title', 'date', 'url', 'technology', 'description']);

/** A source's list reads at most this many records (import-readers.js, `TOP 500`). */
const LIST_LIMIT = 500;

/**
 * Up to this many records of one source are read one by one, by id, which
 * costs less than listing the whole source: the answer to one saved row
 * reads one record, not five hundred.
 */
const READ_BY_ID_MAX = 5;

/** The longest title a snapshot keeps (validate.js cleanSnapshot). */
const SNAPSHOT_TITLE_MAX = 300;

const readerOf = (sourceModule) =>
  Object.hasOwn(IMPORT_READERS, sourceModule) ? IMPORT_READERS[sourceModule] : null;

/** Whether a row is a link to a record on another Page. */
export const isLinked = (row) => Boolean(row?.sourceId && readerOf(row.sourceModule));

const hasValue = (value) =>
  Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== '';

/** What the record says now, for each record-owned field it has a value for. */
function liveFields(seed) {
  return Object.fromEntries(
    RECORD_OWNED.filter((key) => hasValue(seed[key])).map((key) => [key, seed[key]])
  );
}

/** Whether the record's title, date or link now differs from the row's snapshot. A row with no snapshot has nothing to differ from. */
function changedSinceFiled(row, seed) {
  const filed = row.snapshot;
  if (!filed || typeof filed !== 'object') return false;
  // A snapshot keeps at most SNAPSHOT_TITLE_MAX characters of a title, so a
  // longer title is compared over the same length and never reads as changed.
  const now = { ...seed.snapshot, title: String(seed.snapshot.title || '').slice(0, SNAPSHOT_TITLE_MAX) };
  return ['title', 'date', 'url'].some((key) => (filed[key] ?? null) !== (now[key] ?? null));
}

/** The block of a row whose record is not there; fresh lists each time, so no two rows share one. */
const notFound = () => ({ found: false, owned: [], changedSinceFiled: false, links: [], files: [] });

/** One linked row with what its record says now, or as stored when the record is gone. */
function overlay(row, reader, record) {
  if (!record) return { ...row, source: notFound() };
  const seed = reader.toEvidence(record);
  const { links = [], files = [] } = reader.attachments?.(record) || {};
  const live = liveFields(seed);
  return {
    ...row,
    ...live,
    // `owned` names the fields answered from the record, so a form knows
    // which boxes are the record's and which are still the row's own.
    source: {
      found: true,
      owned: Object.keys(live),
      changedSinceFiled: changedSinceFiled(row, seed),
      links,
      files,
    },
  };
}

/** Read each of these ids on its own, into `byId`, leaving out the ones already there. */
async function readEach(store, reader, ids, byId) {
  for (const id of ids) {
    if (byId.has(id)) continue;
    const doc = await store.readDoc(reader.container, id, id);
    if (doc) byId.set(id, doc);
  }
}

/**
 * The records of one source that these ids name, by id, each held to the
 * reader's own rule (so a record counts exactly when the import would take
 * it). A few ids are read one by one. More are read with one list query,
 * the reader's own; that query reads at most LIST_LIMIT records in no
 * promised order, so when it came back full, an id it did not hold is read
 * on its own: a record must not be reported gone only because the list was
 * cut.
 */
async function recordsById(store, reader, ids) {
  const wanted = [...new Set(ids)];
  const byId = new Map();
  if (wanted.length <= READ_BY_ID_MAX) {
    await readEach(store, reader, wanted, byId);
  } else {
    const docs = (await store.queryDocs(reader.container, reader.listQuery, [])) || [];
    for (const doc of docs) byId.set(String(doc.id), doc);
    if (docs.length >= LIST_LIMIT) await readEach(store, reader, wanted, byId);
  }
  const accepted = (doc) => doc && (!reader.accepts || reader.accepts(doc));
  return new Map([...byId].filter(([, doc]) => accepted(doc)));
}

/** Linked rows grouped by the Page their record is on. */
function bySource(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!isLinked(row)) continue;
    const group = groups.get(row.sourceModule) || [];
    group.push(row);
    groups.set(row.sourceModule, group);
  }
  return groups;
}

/**
 * Each linked row with what its record says now; every other row as stored,
 * in the same order. One read per source that has linked rows.
 *
 * `mayRead(sourceModule)` says whether this caller may read a source at
 * all; a source it may not read leaves its rows as stored, with no `source`
 * block. A source that cannot be read just now (its read failed) does the
 * same and is logged, so one Page being unreachable never fails the
 * evidence list.
 *
 * @param {{ store: { queryDocs: Function, readDoc: Function }, log?: object }} deps
 * @param {object[]} rows evidence rows
 * @param {(sourceModule: string) => boolean|Promise<boolean>} [mayRead]
 */
export async function overlayLiveSource({ store, log = null }, rows, mayRead = () => true) {
  const live = new Map();
  for (const [sourceModule, group] of bySource(rows)) {
    if (!(await mayRead(sourceModule))) continue;
    const reader = readerOf(sourceModule);
    try {
      const ids = group.map((row) => String(row.sourceId));
      const records = await recordsById(store, reader, ids);
      for (const row of group) {
        live.set(row, overlay(row, reader, records.get(String(row.sourceId)) || null));
      }
    } catch (error) {
      log?.warn?.('[ambassador] a linked source could not be read', errorFacts(error));
    }
  }
  return rows.map((row) => live.get(row) || row);
}

/**
 * overlayLiveSource for a signed-in caller. A person reads every source. An
 * agent key reads a source only when its switch for the Page that owns
 * those records is on (record-sources/agent-access.js); otherwise it gets
 * the rows as stored, as it did before rows were read live. Nothing is
 * written down for that: the key asked for evidence, not for the source.
 */
export function withLiveSource(ctx, rows, user) {
  return overlayLiveSource(ctx, rows, (sourceModule) =>
    agentKeyMayRead(ctx.store, user, sourceModule)
  );
}

/**
 * A step of the evidence save: on a linked row, the fields its record has a
 * value for are the record's, so they are taken out of the save. They are
 * not refused, because a page from before this still sends the whole form.
 * A field the record has no value for (a talk with no date) still saves.
 * When the record is gone, or cannot be read, everything saves as before.
 * The fields taken out are noted as `passedOver`, so the answer can name
 * them (steps.js patchHandler). Always answers null: this step never
 * refuses a save. It keeps a row and its record from disagreeing; it is not
 * an access check.
 */
export async function dropRecordOwned(ctx, loaded) {
  const { existing, updates } = loaded;
  if (!isLinked(existing) || !RECORD_OWNED.some((key) => key in updates)) return null;
  const reader = readerOf(existing.sourceModule);
  const id = String(existing.sourceId);
  let record = null;
  try {
    record = await ctx.store.readDoc(reader.container, id, id);
  } catch (error) {
    ctx.log?.warn?.('[ambassador] a linked source could not be read', errorFacts(error));
  }
  if (!record || (reader.accepts && !reader.accepts(record))) return null;
  const owned = Object.keys(liveFields(reader.toEvidence(record))).filter((key) => key in updates);
  for (const key of owned) delete updates[key];
  if (owned.length > 0) loaded.passedOver = owned;
  return null;
}
