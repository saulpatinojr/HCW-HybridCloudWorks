/**
 * Download from a row of the vault's list, without opening the document
 * first. A stored file is saved exactly as it was stored; a text document is
 * saved as a Word file made in this browser from its text (docExport.js,
 * loaded only when asked for). Nothing is sent anywhere but the read.
 */
import { authedFetch, getJSON } from '@/lib/api';
import { attachmentRoute, attachmentsRoute } from './attachmentsModel';
import { docRoute } from './docVaultModel';
import { attachmentFileName, saveBlob } from './saveBlob';

export const ROW_DOWNLOAD_FAILED =
  'The download could not be made. Open the document and try there.';

/** The file a stored-file document holds: the one the list named, or the first the API lists. */
async function storedFile(doc, known) {
  if (known) return known;
  const answer = await getJSON(attachmentsRoute(doc.id));
  return answer?.attachments?.[0] ?? null;
}

/**
 * @param {object} doc a list row
 * @param {object|null} known the row's stored file, when the file list named it
 * @returns {Promise<void>} rejects with a sentence to show
 */
export async function downloadRow(doc, known = null) {
  try {
    if (doc.fileRecord) {
      const file = await storedFile(doc, known);
      if (!file) throw new Error('no file');
      const response = await authedFetch(attachmentRoute(doc.id, file.id), { method: 'GET' });
      saveBlob(await response.blob(), attachmentFileName(file));
      return;
    }
    const [{ downloadDocument }, answer] = await Promise.all([
      import('./docExport'),
      getJSON(docRoute(doc.id)),
    ]);
    await downloadDocument('docx', { title: answer.document.title, body: answer.document.body });
  } catch {
    throw new Error(ROW_DOWNLOAD_FAILED);
  }
}
