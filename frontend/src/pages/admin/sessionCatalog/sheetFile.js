/**
 * The sheet PDF in the browser (#2451): the check before one is sent, and
 * saving one that was downloaded. The server's rules are in
 * functions/src/lib/session-catalog/sheet.js and are the ones that count;
 * the check here only spares an upload the server would refuse.
 *
 * The Doc vault's file helpers are used as they are, so the admin has one way
 * of telling a PDF from its first bytes and one way of saving a file. This is
 * the only file of the catalog that imports them. Nothing goes to the vault
 * and nothing is read from it.
 */
import {
  attachmentProblem,
  fileToBase64,
  formatFileSize,
  kindFromName,
} from '../docVault/attachmentsModel';
import { attachmentFileName, saveBlob } from '../docVault/saveBlob';
import { PROFILE_LIMITS } from './catalogModel';

export { fileToBase64, formatFileSize };

export const NOT_A_PDF = 'A session sheet must be a PDF (.pdf).';
export const UNREADABLE = 'This file could not be read.';

/** Why this file cannot be the sheet, as a sentence, or null when it can. */
export async function sheetProblem(file) {
  if (kindFromName(file?.name) !== 'pdf') return NOT_A_PDF;
  // Reading the first bytes can fail (the file moved, or the browser refused it).
  return attachmentProblem(file, { maxBytes: PROFILE_LIMITS.sheetBytes }).catch(() => UNREADABLE);
}

/** Hand a downloaded sheet to the browser's own download, under its stored name. */
export const saveSheet = (blob, name) => saveBlob(blob, attachmentFileName({ name, kind: 'pdf' }));
