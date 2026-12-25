/**
 * A certification's evidence kept in the Doc Vault: what the editor holds in
 * its form (`evidenceFiles`) and what a save sends. Each entry is a
 * REFERENCE, `{ name, vault: { documentId, attachmentId? } }`; the file stays
 * in the vault (shared/vault-files/vaultFiles.js). The server's rule is
 * functions/src/lib/admin-crud/cert-evidence-files.js.
 */
import { refKey, refOf } from '@/components/admin/shared/vault-files/vaultFiles';

/** How many references one certification keeps: the server's EVIDENCE_FILES_MAX. */
export const EVIDENCE_DOCS_MAX = 50;

/** The stored list as the form holds it: only entries that name something in the vault. */
export const docRows = (value) =>
  Array.isArray(value)
    ? value
        .filter((row) => row?.vault?.documentId)
        .map((row) => ({ name: String(row.name || 'Document'), vault: row.vault }))
    : [];

/** What the form keeps for a row ticked in the vault's list. */
export const docFor = (file) => ({
  name: file.name || file.title || 'Document',
  vault: refOf(file),
});

/** The list with the picked rows added: each reference once, at most `max` (EVIDENCE_DOCS_MAX unless told otherwise). */
export function withDocs(rows, picked, max = EVIDENCE_DOCS_MAX) {
  const held = new Set(rows.map((row) => refKey(row.vault)));
  const fresh = picked.map(docFor).filter((row) => {
    const key = refKey(row.vault);
    if (held.has(key)) return false;
    held.add(key);
    return true;
  });
  return [...rows, ...fresh].slice(0, max);
}

const keysOf = (rows) => rows.map((row) => refKey(row.vault)).join('|');

/**
 * The vault evidence as a save names it, and only when the owner changed it:
 * `{ evidenceFiles }` with the new list, or `{}` when the form holds what the
 * certification stores. A save that did not touch the list leaves the field
 * out, so the server keeps what it stores, and a server that does not know
 * the field yet is never sent it by such a save.
 *
 * @param {object} form the editor's form
 * @param {object} [cert] the certification as it is stored; none for a new one
 */
export function evidenceFilesChange(form, cert) {
  const now = docRows(form.evidenceFiles);
  return keysOf(now) === keysOf(docRows(cert?.evidenceFiles)) ? {} : { evidenceFiles: now };
}

/** Did the server refuse the save because it does not know the field yet? */
export const evidenceFilesRefused = (error) =>
  /Unknown field\(s\).*\bevidenceFiles\b/.test(String(error?.message || ''));

export const EVIDENCE_FILES_NOT_YET =
  'The server has not been updated to keep Doc Vault evidence on a certification yet. ' +
  'It can after its next deploy. To save the rest now, put the documents under Evidence back as ' +
  'they were (remove the ones you added), then save.';
