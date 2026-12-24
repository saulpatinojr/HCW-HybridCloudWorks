/**
 * doc-vault/folder-rename.js — rename a folder of the owner's own (owner
 * request 2026-12-24). The plan for the folder record is in
 * folder-rename-plan.js; this file moves the documents and is the route.
 *
 *   POST cms/doc-vault/folders/rename   { name, newName }
 *
 * Publisher, like every vault route, and closed to every agent key. Both
 * names travel in the body, never in the address (folder-routes.js says
 * why). A built-in folder cannot be renamed. The new name follows the rules
 * a new folder's name does (folders.js cleanFolderName), and must not be
 * another folder's name; the same folder spelled with other capitals is
 * allowed. Unlike removing, renaming does not need the folder to be empty.
 *
 * A new name needs room in the folder record while the documents move, so
 * it is refused (FOLDER_LIMIT) when the vault already holds the most
 * folders it can; changing only the capitals needs no room. A folder that
 * an unfinished rename is still moving documents into is not renamed to
 * something else until that rename is finished (FOLDER_RENAME_UNFINISHED).
 *
 * THE ORDER OF WRITES, and what a failure at each point leaves:
 *   1. The folder record gains the new name beside the old one, under the
 *      record's etag (the stamp of the version that was read). A failure
 *      before or here changes nothing.
 *   2. Each document filed under the old name, in the vault or in Trash, is
 *      given the new name, one write per document under that document's own
 *      etag. A failure here leaves some documents in the old folder and
 *      some in the new one; both are folders, so every document is still
 *      listed, opens and saves.
 *   3. When no document is left under the old name, the record drops it,
 *      again under the record's etag. A failure here leaves an empty old
 *      folder beside the new one.
 * The same request sent again carries on from wherever it stopped: step 1
 * finds its own note and changes nothing, step 2 moves what is left, step 3
 * runs. So a second press finishes the job and never does it twice.
 *
 * THE NEW FOLDER CAN VANISH MEANWHILE. Another tab can remove the new
 * folder while it is still empty, between step 1 and the first move. Step 3
 * looks for it first: when it is gone it is put back with its note and the
 * answer is `done: false`, so the old name is never dropped while documents
 * sit under a name that is no folder.
 *
 * ONE REQUEST MOVES A BOUNDED NUMBER. At most RENAME_MOVES_PER_CALL
 * documents, and none started after RENAME_BUDGET_MS, so the request stays
 * well inside the Function host's time limit. When documents are left it
 * answers `done: false` with how many, and the page calls again. Every
 * query is bounded: one more document than a request may move is read (the
 * extra one says "there are more"), how many are left is a count, and a
 * title already taken in the new folder is looked up one key at a time.
 *
 * WHAT A MOVE CHANGES ON A DOCUMENT: its `category` and its `dedupeKey` (the
 * stored category-and-title key that stops two copies of one document), and
 * nothing else. It is not an edit of the document: no new version, and
 * `updatedAt` and `updatedBy` stay as they were, so the list keeps its order
 * and History does not fill with rows that changed no text. The document's
 * etag does change, as with any write, so a page that has it open reads it
 * again. Earlier versions are left as they were written: each remembers the
 * folder name of its day, and restoring one whose folder name is gone keeps
 * the document in the folder it is in now (handlers.js restoredFields).
 *
 * A DOCUMENT THAT CANNOT MOVE. If the new folder already holds a document
 * with the same title, moving a second one there would make two documents
 * with one key. That one stays where it is, its old folder stays a folder,
 * and the answer counts it in `left`.
 *
 * NOTHING HERE WRITES A NAME ANYWHERE BUT THE VAULT. The audit row carries
 * counts; no log line carries a folder name or a document id. A request
 * that fails after it wrote something still leaves its audit row, marked
 * `failed`, so a part-way rename is on record.
 */
import { CONTAINER, DOC_TYPES, adminIdOf, dedupeKeyOf } from './model.js';
import { cleanFolderName, ownFolderNames } from './folders.js';
import { changeFolders, folderHoldsDocuments, readFolders } from './folder-store.js';
import { FOLDER_NOT_FOUND, auditFolders, foldersAnswer, readFolderRequest } from './folder-routes.js';
import { finishedRows, planRename, restoredRows, rowNamed } from './folder-rename-plan.js';
import { Refusal, isChangedOrGone, json, refuseIf } from './refusals.js';
import { readStored } from './vault-store.js';

/** The most documents one request moves. */
export const RENAME_MOVES_PER_CALL = 100;
/** No move is started later than this into a request. */
export const RENAME_BUDGET_MS = 20_000;

/**
 * The documents filed under one exact name, Trash included: what a move
 * needs of each, never its text. One more than a request may move, so a
 * full answer says there are more.
 */
export const FOLDER_DOCUMENTS_QUERY = `SELECT TOP ${RENAME_MOVES_PER_CALL + 1} c.id, c.title, c.dedupeKey, c._etag FROM c WHERE c.docType = @docType AND c.category = @category`;
/** How many documents are filed under one exact name, Trash included. One row: a count. */
export const FOLDER_COUNT_QUERY =
  'SELECT VALUE COUNT(1) FROM c WHERE c.docType = @docType AND c.category = @category';
/** Is this category-and-title key held by a document already? One row is enough to know. */
export const KEY_HELD_QUERY =
  'SELECT TOP 1 c.id FROM c WHERE c.docType = @docType AND c.dedupeKey = @key';

const underName = (name) => [
  { name: '@docType', value: DOC_TYPES.document },
  { name: '@category', value: name },
];

const documentsIn = (deps, name) =>
  deps.store.queryDocs(CONTAINER, FOLDER_DOCUMENTS_QUERY, underName(name));

async function countIn(deps, name) {
  const [count] = await deps.store.queryDocs(CONTAINER, FOLDER_COUNT_QUERY, underName(name));
  return Number.isFinite(count) ? count : 0;
}

/** Does a document hold this key already? Moving a second one there would make two documents with one key. */
async function keyHeld(deps, key) {
  const rows = await deps.store.queryDocs(CONTAINER, KEY_HELD_QUERY, [
    { name: '@docType', value: DOC_TYPES.document },
    { name: '@key', value: key },
  ]);
  return rows.length > 0;
}

/**
 * Give one document the new folder name, under the etag it was read with.
 * @returns {Promise<'moved'|'left'|'changed'>} `left`: the new folder already
 *   has a document with this title; `changed`: the document was written
 *   somewhere else since it was read
 */
async function writeMove(deps, doc, target) {
  const key = dedupeKeyOf(target, doc.title);
  // A rename that only changes capitals keeps the key, and a document does not collide with itself.
  if (key !== null && key !== doc.dedupeKey && (await keyHeld(deps, key))) return 'left';
  try {
    await deps.store.patchDoc(
      CONTAINER,
      doc.id,
      { category: target, dedupeKey: key },
      { ifMatch: doc._etag }
    );
  } catch (error) {
    if (!isChangedOrGone(error)) throw error;
    return 'changed';
  }
  return 'moved';
}

/**
 * Move one document, reading it again once if another write got in first.
 * @returns {Promise<'moved'|'left'|'gone'|'later'>} `gone`: deleted, or filed
 *   somewhere else meanwhile, so there is nothing to move; `later`: changed
 *   twice in a row, left for the next request
 */
async function moveDocument(deps, row, { source, target }) {
  const first = await writeMove(deps, row, target);
  if (first !== 'changed') return first;
  const latest = await readStored(deps, row.id, DOC_TYPES.document);
  if (!latest || latest.category !== source) return 'gone';
  const second = await writeMove(deps, latest, target);
  return second === 'changed' ? 'later' : second;
}

const isMovable = (row) => typeof row?.id === 'string' && typeof row._etag === 'string';

/** Has this request moved all it may, by count or by the clock? */
const outOfRoom = (deps, tally) =>
  tally.moved >= RENAME_MOVES_PER_CALL ||
  deps.now().getTime() - tally.started > RENAME_BUDGET_MS;

/** What one request has done so far. `more`: documents are left for the next request. */
const newTally = (started) => ({ started, moved: 0, more: false, left: new Map() });

/** Move the documents of one old name, as far as this request may. */
async function moveOutOf(deps, source, { target, tally }) {
  const rows = await documentsIn(deps, source);
  // One more than a request may move came back: there are more than this request can take.
  if (rows.length > RENAME_MOVES_PER_CALL) tally.more = true;
  for (const row of rows) {
    if (!isMovable(row) || outOfRoom(deps, tally)) {
      tally.more = true;
      continue;
    }
    const outcome = await moveDocument(deps, row, { source, target });
    if (outcome === 'moved') tally.moved += 1;
    if (outcome === 'later') tally.more = true;
    if (outcome === 'left') tally.left.set(source, (tally.left.get(source) ?? 0) + 1);
  }
}

const sum = (numbers) => [...numbers].reduce((total, each) => total + each, 0);

/** How many documents are still to move: those under the old names, less the ones that cannot move. */
async function countRemaining(deps, sources, tally) {
  let under = 0;
  for (const source of sources) under += await countIn(deps, source);
  // At least one: something is left, even when it is a document this request could not read as one.
  return Math.max(under - sum(tally.left.values()), 1);
}

/** The old names that still hold a document, in the vault or in Trash. */
async function stillHolding(deps, names) {
  const held = [];
  for (const name of names) if (await folderHoldsDocuments(deps, name)) held.push(name);
  return held;
}

/**
 * Step 3: drop the old names from the record. Checked against what is stored
 * at that moment. The new folder gone from the record is put back, and a
 * document filed under an old name since step 2 looked means the rename is
 * not done; either way the old names stay for the next request. So does a
 * record that keeps changing under this write: the documents have moved, and
 * only the tidying is left.
 * @returns {Promise<{ folders: { own: string[], notes: Map }, done: boolean }>}
 */
async function finish(deps, plan, { tally, stamp }) {
  let late = false;
  const change = async (_names, rows) => {
    late = !rowNamed(rows, plan.target);
    if (late) return restoredRows(rows, plan, stamp);
    const keep = await stillHolding(deps, plan.sources);
    late = keep.some((name) => !tally.left.has(name));
    return late ? rows : finishedRows(rows, { ...plan, keep });
  };
  try {
    return { folders: await changeFolders(deps, change), done: !late };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return { folders: await readFolders(deps), done: false };
  }
}

/** Steps 2 and 3, and the counts the answer and the audit row carry. */
async function moveAndFinish(deps, plan, run) {
  const { tally } = run;
  for (const source of plan.sources) await moveOutOf(deps, source, { target: plan.target, tally });
  const end = tally.more
    ? { folders: await readFolders(deps), done: false }
    : await finish(deps, plan, run);
  const remaining = end.done ? 0 : await countRemaining(deps, plan.sources, tally);
  return { end, counts: { done: end.done, moved: tally.moved, remaining, left: sum(tally.left.values()) } };
}

/** Step 1: the record learns the new name. `wrote` says whether anything was written. */
async function begin(deps, body, target) {
  let plan = null;
  let wrote = false;
  await changeFolders(deps, (_names, rows) => {
    plan = planRename(rows, body.name, target);
    wrote = plan.rows !== rows;
    return plan.rows;
  });
  return { plan, wrote };
}

/** POST cms/doc-vault/folders/rename — { name, newName } */
async function renameFolder(deps, { request, context, user }) {
  const body = await readFolderRequest(request);
  const target = cleanFolderName(body?.newName);
  refuseIf(typeof body?.name !== 'string' && FOLDER_NOT_FOUND);
  const run = {
    tally: newTally(deps.now().getTime()),
    stamp: { addedAt: deps.now().toISOString(), addedBy: adminIdOf(user) },
  };
  const { plan, wrote } = await begin(deps, body, target);
  const audit = (count, extra) =>
    auditFolders(deps, 'doc_vault_folder_renamed', { user, context, count, extra });
  let outcome;
  try {
    outcome = await moveAndFinish(deps, plan, run);
  } catch (error) {
    // Something was written before the failure: the part-way rename goes on record, by counts only.
    if (wrote || run.tally.moved > 0) {
      await audit(ownFolderNames({ folders: plan.rows }).length, {
        failed: true,
        done: false,
        moved: run.tally.moved,
      });
    }
    throw error;
  }
  const { end, counts } = outcome;
  await audit(end.folders.own.length, counts);
  return json(200, {
    ok: true,
    ...counts,
    folder: { name: plan.target, builtIn: false },
    // The names documents were moved out of, so a page that holds one of them can follow.
    movedFrom: plan.sources,
    folders: foldersAnswer(end.folders),
  });
}

/** Handler name → what a failure says it was doing, the work (handlers.js ROUTES). */
export const FOLDER_RENAME_ROUTES = Object.freeze({
  renameFolder: ['rename the folder', renameFolder],
});
