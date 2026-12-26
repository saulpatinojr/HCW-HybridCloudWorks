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
        .map((row) => ({
          name: String(row.name || 'Document'),
          vault: row.vault,
          // The owner's tick that a visitor may see this document; kept only when it is exactly true.
          ...(row.public === true ? { public: true } : {}),
        }))
    : [];

/**
 * The kinds of file a browser shows inside a page: the server's
 * VIEWABLE_KINDS (functions/src/lib/certifications/public-evidence.js). Only
 * a stored file of one of these can be ticked for the public site.
 */
export const VIEWABLE_KINDS = Object.freeze(['pdf', 'png', 'jpg', 'gif', 'webp', 'txt']);

/** Why a row cannot be shown on the public site, in words for its tick; '' when it can. */
export function notViewableReason(row, kind) {
  if (!row?.vault?.attachmentId) {
    return 'A text document cannot be shown publicly. Attach it to a vault document as a PDF.';
  }
  return VIEWABLE_KINDS.includes(kind)
    ? ''
    : 'A browser cannot show this kind of file. Save it as a PDF to show it publicly.';
}

/** The list with one row's public tick set or taken off. */
export const withPublic = (rows, key, on) =>
  rows.map((row) => {
    if (refKey(row.vault) !== key) return row;
    const { public: _was, ...rest } = row;
    return on ? { ...rest, public: true } : rest;
  });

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

/** A list as one text: each reference, and whether it is ticked for the public site. */
const keysOf = (rows) =>
  rows.map((row) => `${refKey(row.vault)}${row.public === true ? '+public' : ''}`).join('|');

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

/**
 * The prerequisites as a save names them, and only when the owner changed
 * them: `{ prerequisites }` with the new list of ids, or `{}` when the form
 * holds what the certification stores. Sent only when changed for the same
 * reason as the vault evidence above.
 */
export function prerequisitesChange(form, cert) {
  const ids = (value) => (Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []);
  const now = ids(form.prerequisites);
  return now.join('|') === ids(cert?.prerequisites).join('|') ? {} : { prerequisites: now };
}

/** Did the server refuse the save because it does not know the prerequisites field yet? */
export const prerequisitesRefused = (error) =>
  /Unknown field\(s\).*\bprerequisites\b/.test(String(error?.message || ''));

export const PREREQUISITES_NOT_YET =
  'The server has not been updated to keep prerequisites on a certification yet. ' +
  'It can after its next deploy. To save the rest now, put the prerequisites back as they were, then save.';

/**
 * Did the server refuse the save because letting a vault document out needs
 * a higher role? Only a 403 on a save whose form has a document ticked: any
 * other 403 (a role that may not save at all) keeps the server's own words.
 */
export const publishRoleRefused = (error, form) =>
  Number(error?.status) === 403 && docRows(form?.evidenceFiles).some((row) => row.public === true);

export const PUBLISH_ROLE_NEEDED =
  'Showing a Doc Vault document on the public site needs the publisher role: ticking Public on a ' +
  'document, or showing a certification on the Certifications page while one of its documents is ticked. ' +
  'Untick the documents, then save; a link can be ticked by an editor.';

const tickCount = (rows) =>
  Array.isArray(rows) ? rows.filter((row) => row?.public === true).length : 0;
/** The two evidence lists a save can carry a Public tick in. */
const TICK_LISTS = ['evidence', 'evidenceFiles'];

/**
 * Did the server keep fewer Public ticks than the save sent? A server from
 * before the tick existed accepts the save and drops the tick without a
 * word, so the answer is compared with what was sent. False when the answer
 * carries no certification to compare with.
 */
export function publicTicksDropped(payload, item) {
  if (!item || typeof item !== 'object') return false;
  return TICK_LISTS.some((key) => key in payload && tickCount(payload[key]) > tickCount(item[key]));
}

/** What was saved, as the page should hold it after the server dropped the ticks: the same rows, none ticked. */
export function withoutPublicTicks(payload) {
  const out = { ...payload };
  for (const key of TICK_LISTS) {
    if (Array.isArray(out[key])) out[key] = out[key].map(({ public: _dropped, ...row }) => row);
  }
  return out;
}

export const PUBLIC_TICKS_NOT_YET =
  'The rest was saved, but the Public ticks were not: the server has not been updated to keep ' +
  'them yet. It can after its next deploy. Tick them again then.';

export const EVIDENCE_FILES_NOT_YET =
  'The server has not been updated to keep Doc Vault evidence on a certification yet. ' +
  'It can after its next deploy. To save the rest now, put the documents under Evidence back as ' +
  'they were (remove the ones you added), then save.';
