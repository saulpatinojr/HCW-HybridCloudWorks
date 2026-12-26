/**
 * The documents a linked evidence row shows from its record, under the name
 * each has today.
 *
 * A linked row's `source.files` (live-source.js) are the references its
 * record keeps to documents in the private document store, each with the
 * name the document had when it was chosen. That store owns the name, and a
 * text document's name is its title, which can be edited there. So the name
 * is read from the store each time an evidence row is answered, and the
 * kept name is what is shown when it cannot be: the document is in Trash or
 * deleted, the read failed, or the caller may not read the store.
 *
 * ONE READ for a whole answer, and none when no row names a text document.
 * A stored file's name is answered as kept: nothing can rename a stored
 * file (doc-vault/current-names.js says so, and where to change that).
 *
 * NOTHING IS WRITTEN. The record keeps the name it kept, and the row's
 * dated snapshot is not touched; only the answer carries the current name.
 *
 * WHO GETS THE CURRENT NAME. A signed-in person whose role may open the
 * store itself (DOC_VAULT_ROLE, publisher). An editor reads evidence but
 * not the store, so an editor is shown the kept name, as before: a title
 * typed after the document was chosen was never shown to them, and a
 * hand-off never shows a lower role what the owning Page would refuse it.
 * An agent key is answered the kept name too, whatever its switches; it
 * already gets no `source` block at all when its switch for the record's
 * Page is off (live-source.js withLiveSource).
 */
import { currentTitles } from '../doc-vault/current-names.js';
import { DOC_VAULT_ROLE } from '../doc-vault/model.js';
import { isAgentUser } from '../agent-content/keys.js';
import { satisfiesRole } from '../auth/roles.js';
import { errorFacts } from '../http/error-response.js';

/** Whether this caller is shown a document's current name. */
export const mayReadCurrentNames = (auth) =>
  Boolean(auth?.user) && !isAgentUser(auth.user) && satisfiesRole(auth.role, DOC_VAULT_ROLE);

const filesOf = (row) => (Array.isArray(row?.source?.files) ? row.source.files : []);

/** A reference to a text document: a document id and no file id (vault-ref.js). */
const isTextDocument = (file) => Boolean(file?.vault?.documentId) && !file.vault.attachmentId;

/** One row with each text document under its current title, where one was read. */
function renamed(row, titles) {
  const files = filesOf(row);
  if (!files.some((file) => isTextDocument(file) && titles.has(file.vault.documentId))) return row;
  return {
    ...row,
    source: {
      ...row.source,
      files: files.map((file) =>
        isTextDocument(file) && titles.has(file.vault.documentId)
          ? { ...file, name: titles.get(file.vault.documentId) }
          : file
      ),
    },
  };
}

/**
 * Evidence rows as answered by live-source.js, each record's text documents
 * under the name they have today. The rows come back in the same order, and
 * exactly as given when there is nothing to read, the caller may not read
 * it, or the read fails (which is logged, without what was asked for).
 *
 * @param {{ store: { queryDocs: Function }, log?: object|null }} ctx
 * @param {object[]} rows
 * @param {{ user?: object, role?: string }} auth the caller, from the guard
 */
export async function withCurrentFileNames({ store, log = null }, rows, auth) {
  if (!mayReadCurrentNames(auth)) return rows;
  const ids = rows.flatMap((row) =>
    filesOf(row)
      .filter(isTextDocument)
      .map((file) => file.vault.documentId)
  );
  if (ids.length === 0) return rows;
  let titles;
  try {
    titles = await currentTitles(store, ids);
  } catch (error) {
    log?.warn?.('[ambassador] document names could not be read', errorFacts(error));
    return rows;
  }
  return titles.size === 0 ? rows : rows.map((row) => renamed(row, titles));
}
