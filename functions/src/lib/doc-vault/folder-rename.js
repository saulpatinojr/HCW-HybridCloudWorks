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
 * ONE REQUEST MOVES A BOUNDED NUMBER. At most RENAME_MOVES_PER_CALL
 * documents, and none started after RENAME_BUDGET_MS, so the request stays
 * well inside the Function host's time limit. When documents are left it
 * answers `done: false` with how many, and the page calls again.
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
 * counts; no log line carries a folder name or a document id.
 */
import { CONTAINER, DOC_TYPES, dedupeKeyOf } from './model.js';
import { cleanFolderName, folderList } from './folders.js';
import { changeOwnFolders, folderHoldsDocuments, readOwnFolders } from './folder-store.js';
import { FOLDER_NOT_FOUND, auditFolders, readFolderRequest } from './folder-routes.js';
import { finishedRows, planRename } from './folder-rename-plan.js';
import { isChangedOrGone, json, refuseIf } from './refusals.js';
import { readStored } from './vault-store.js';

/** The most documents one request moves. */
export const RENAME_MOVES_PER_CALL = 100;
/** No move is started later than this into a request. */
export const RENAME_BUDGET_MS = 20_000;

/** Every document filed under one exact name, Trash included: what a move needs of it, never its text. */
export const FOLDER_DOCUMENTS_QUERY =
  'SELECT c.id, c.title, c.dedupeKey, c._etag FROM c WHERE c.docType = @docType AND c.category = @category';
/** The keys already held under a folder name, whatever its capitals: a key starts with the name in small letters. */
export const KEYS_UNDER_FOLDER_QUERY =
  'SELECT c.id, c.dedupeKey FROM c WHERE c.docType = @docType AND STARTSWITH(c.dedupeKey, @prefix)';

const documentsIn = (deps, name) =>
  deps.store.queryDocs(CONTAINER, FOLDER_DOCUMENTS_QUERY, [
    { name: '@docType', value: DOC_TYPES.document },
    { name: '@category', value: name },
  ]);

/** The keys the new folder's documents hold now, so a move never makes a second document with one of them. */
async function takenKeys(deps, target) {
  const rows = await deps.store.queryDocs(CONTAINER, KEYS_UNDER_FOLDER_QUERY, [
    { name: '@docType', value: DOC_TYPES.document },
    { name: '@prefix', value: `${target.toLowerCase()}|` },
  ]);
  return new Set(rows.map((row) => row?.dedupeKey).filter((key) => typeof key === 'string'));
}

/**
 * Give one document the new folder name, under the etag it was read with.
 * @returns {Promise<'moved'|'left'|'changed'>} `left`: the new folder already
 *   has a document with this title; `changed`: the document was written
 *   somewhere else since it was read
 */
async function writeMove(deps, doc, { target, taken }) {
  const key = dedupeKeyOf(target, doc.title);
  // A rename that only changes capitals keeps the key, and a document does not collide with itself.
  if (key !== null && key !== doc.dedupeKey && taken.has(key)) return 'left';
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
  if (key !== null) taken.add(key);
  return 'moved';
}

/**
 * Move one document, reading it again once if another write got in first.
 * @returns {Promise<'moved'|'left'|'gone'|'later'>} `gone`: deleted, or filed
 *   somewhere else meanwhile, so there is nothing to move; `later`: changed
 *   twice in a row, left for the next request
 */
async function moveDocument(deps, row, move) {
  const first = await writeMove(deps, row, move);
  if (first !== 'changed') return first;
  const latest = await readStored(deps, row.id, DOC_TYPES.document);
  if (!latest || latest.category !== move.source) return 'gone';
  const second = await writeMove(deps, latest, move);
  return second === 'changed' ? 'later' : second;
}

const isMovable = (row) => typeof row?.id === 'string' && typeof row._etag === 'string';

/** Has this request moved all it may, by count or by the clock? */
const outOfRoom = (deps, tally) =>
  tally.moved >= RENAME_MOVES_PER_CALL ||
  deps.now().getTime() - tally.started > RENAME_BUDGET_MS;

/** Move the documents of one old name, as far as this request may. */
async function moveOutOf(deps, source, { target, taken, tally }) {
  for (const row of await documentsIn(deps, source)) {
    if (!isMovable(row) || outOfRoom(deps, tally)) {
      tally.remaining += 1;
      continue;
    }
    const outcome = await moveDocument(deps, row, { source, target, taken });
    if (outcome === 'moved') tally.moved += 1;
    if (outcome === 'later') tally.remaining += 1;
    if (outcome === 'left') tally.left.set(source, (tally.left.get(source) ?? 0) + 1);
  }
}

/**
 * Step 2: move the documents out of every old name.
 * @returns {Promise<{ moved: number, remaining: number, left: Map<string, number> }>}
 *   `remaining` are for the next request; `left` cannot move at all, by old name
 */
async function moveDocuments(deps, { sources, target }, started) {
  const tally = { started, moved: 0, remaining: 0, left: new Map() };
  if (sources.length === 0) return tally;
  const taken = await takenKeys(deps, target);
  for (const source of sources) await moveOutOf(deps, source, { target, taken, tally });
  return tally;
}

/** The old names that still hold a document, in the vault or in Trash. */
async function stillHolding(deps, names) {
  const held = [];
  for (const name of names) if (await folderHoldsDocuments(deps, name)) held.push(name);
  return held;
}

/**
 * Step 3: drop the old names from the record. Checked against what is stored
 * at that moment: a document filed under an old name since step 2 looked
 * means the rename is not done, and the record is left for the next request.
 * @returns {Promise<{ own: string[], done: boolean }>}
 */
async function finish(deps, plan, tally) {
  let late = false;
  const own = await changeOwnFolders(deps, async (_names, rows) => {
    const keep = await stillHolding(deps, plan.sources);
    late = keep.some((name) => !tally.left.has(name));
    return late ? rows : finishedRows(rows, { ...plan, keep });
  });
  return { own, done: !late };
}

const sum = (numbers) => [...numbers].reduce((total, each) => total + each, 0);

/** POST cms/doc-vault/folders/rename — { name, newName } */
async function renameFolder(deps, { request, context, user }) {
  const body = await readFolderRequest(request);
  const target = cleanFolderName(body?.newName);
  refuseIf(typeof body?.name !== 'string' && FOLDER_NOT_FOUND);
  const started = deps.now().getTime();
  let plan = null;
  await changeOwnFolders(deps, (_names, rows) => {
    plan = planRename(rows, body.name, target);
    return plan.rows;
  });
  const tally = await moveDocuments(deps, plan, started);
  const end =
    tally.remaining === 0
      ? await finish(deps, plan, tally)
      : { own: await readOwnFolders(deps), done: false };
  const counts = {
    done: end.done,
    moved: tally.moved,
    // At least one when it is not done: a document arrived under the old name while this ran.
    remaining: end.done ? 0 : Math.max(tally.remaining, 1),
    left: sum(tally.left.values()),
  };
  await auditFolders(deps, 'doc_vault_folder_renamed', {
    user,
    context,
    count: end.own.length,
    extra: counts,
  });
  return json(200, {
    ok: true,
    ...counts,
    folder: { name: plan.target, builtIn: false },
    folders: folderList(end.own),
  });
}

/** Handler name → what a failure says it was doing, the work (handlers.js ROUTES). */
export const FOLDER_RENAME_ROUTES = Object.freeze({
  renameFolder: ['rename the folder', renameFolder],
});
