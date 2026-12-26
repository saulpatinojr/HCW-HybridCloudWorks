/**
 * doc-vault/current-names.js — what a text document is called today, for a
 * Page that keeps a reference to it.
 *
 * Another Page's record keeps a reference to a vault document and a copy of
 * the name it had when it was chosen (vault-ref.js). The vault owns the
 * name: a text document's name is its title, which can be edited here, so
 * the kept copy goes stale. This reads the titles of the documents asked
 * for, in ONE query however many are asked for, and nothing else of them:
 * never the text, the folder (a folder's name is the owner's private text),
 * the tags or a link.
 *
 * A document is left out of the answer, so the caller shows the name it
 * kept, when it is in Trash, deleted, a file record (its reference names a
 * file, not a text document), or has no title.
 *
 * ONLY TEXT DOCUMENTS. No route renames a stored file, so the name kept
 * with a file's reference cannot go stale and reading it would cost a read
 * for nothing. A route that renames a stored file must add the file's name
 * here.
 *
 * WHO MAY ASK is the caller's to decide (the vault's routes need
 * DOC_VAULT_ROLE, model.js). Nothing is written and nothing is logged here.
 */
import { CONTAINER, DOC_TYPES } from './model.js';

/** Titles read in one answer; ids past this keep the name the record kept. */
export const MAX_NAMED_DOCUMENTS = 500;

/** The fields the rule below needs and the title: nothing else of a document. */
export const TITLES_BY_ID_QUERY =
  'SELECT c.id, c.docType, c.title, c.fileRecord, c.deletedAt FROM c WHERE c.docType = @docType AND ARRAY_CONTAINS(@ids, c.id)';

const inTrash = (doc) => doc.deletedAt !== undefined && doc.deletedAt !== null;

const hasTitle = (doc) => typeof doc.title === 'string' && doc.title.trim() !== '';

/** A document outside Trash that is not a file record. */
const isTextDocument = (doc) =>
  doc?.docType === DOC_TYPES.document && !inTrash(doc) && doc.fileRecord !== true;

/** A text document outside Trash that has a title. Checked here as well as in the query. */
const isNamedTextDocument = (doc) => isTextDocument(doc) && hasTitle(doc);

/**
 * The current title of each text document asked for, by document id. An id
 * that is not in the answer has no current name to give.
 *
 * @param {{ queryDocs: Function }} store
 * @param {Iterable<string>} documentIds
 * @returns {Promise<Map<string, string>>}
 */
export async function currentTitles(store, documentIds) {
  const ids = [...new Set(documentIds)].slice(0, MAX_NAMED_DOCUMENTS);
  if (ids.length === 0) return new Map();
  const wanted = new Set(ids);
  const docs = await store.queryDocs(CONTAINER, TITLES_BY_ID_QUERY, [
    { name: '@docType', value: DOC_TYPES.document },
    { name: '@ids', value: ids },
  ]);
  return new Map(
    (docs || [])
      .filter((doc) => wanted.has(doc?.id) && isNamedTextDocument(doc))
      .map((doc) => [doc.id, doc.title.trim()])
  );
}
