/**
 * doc-vault/delete-quietly.js — remove an item of the `doc_vault` container
 * that may already be gone, without complaint: a retry meets a half-finished
 * delete. Its own module so vault-store.js and attachment-store.js share it
 * without importing each other (vault-store.js already imports
 * attachment-store.js for Delete forever).
 */
import { CONTAINER } from './model.js';

export async function deleteQuietly(deps, id) {
  try {
    await deps.store.deleteDoc(CONTAINER, id, id);
  } catch (error) {
    if (error?.code !== 404) throw error;
  }
}
