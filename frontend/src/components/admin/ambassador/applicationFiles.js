/**
 * The papers an application or an evidence item keeps: what each one is, how
 * it is named and grouped, and what identifies it.
 *
 * A stored entry is one of three things (functions/src/lib/ambassador/
 * fields.js cleanFiles): a reference to a file in the Doc Vault (`vault`,
 * since 2026-12-23), a private upload from before that (`container` and
 * `path`), or a link (`url`).
 */
import { refKey } from '@/components/admin/shared/vault-files/vaultFiles';
import { FILE_KINDS, kindFromName } from '@/pages/admin/docVault/attachmentsModel';

/**
 * What a paper can be, in the order the groups are drawn. `category` is the
 * Doc Vault category a new file of this type is filed under; `name` is what
 * its file name often says.
 */
export const DOCUMENT_TYPES = Object.freeze([
  { id: 'agreement', label: 'Agreement', category: 'Agreement', name: /agreement|contract|terms/i },
  { id: 'certificate', label: 'Certificate', category: 'Certificate', name: /certificat/i },
  {
    id: 'invoice',
    label: 'Invoice or receipt',
    category: 'Invoice',
    name: /invoice|receipt|order|payment/i,
  },
  { id: 'form', label: 'Application form', category: 'Application', name: /application|form\b/i },
  { id: 'letter', label: 'Letter or email', category: 'Letter', name: /letter|e-?mail/i },
  { id: 'proof', label: 'Proof of work', category: 'Evidence', name: /evidence|proof/i },
  { id: 'picture', label: 'Picture', category: 'Image', name: null },
  { id: 'other', label: 'Other', category: 'Other', name: null },
]);

const byId = new Map(DOCUMENT_TYPES.map((type) => [type.id, type]));
export const documentTypeOf = (entry) => byId.get(entry?.documentType) ?? byId.get('other');
export const categoryOfType = (id) => (byId.get(id) ?? byId.get('other')).category;

const isPicture = (name) => {
  const { show, contentType = '' } = FILE_KINDS[kindFromName(name)] ?? {};
  return show === 'image' || contentType.startsWith('image/');
};

/** A first guess at what a file is from its name; the owner can change it on its row. */
export function guessType(name) {
  // `_` and `-` count as word breaks, as they do in most file names.
  const words = String(name ?? '').replace(/[_-]+/g, ' ');
  const named = DOCUMENT_TYPES.find((type) => type.name?.test(words));
  if (named) return named.id;
  return isPicture(name) ? 'picture' : 'other';
}

/** What a file picked from the vault is: its category there says, unless that is a general one. */
export function typeOfVaultFile(file) {
  const type = DOCUMENT_TYPES.find((item) => item.category === file.category);
  return type && type.id !== 'other' ? type.id : guessType(file.name);
}

/** What identifies an entry: its private path, its address, or the vault file it points at. */
export const fileKey = (file) => file?.path || file?.url || refKey(file?.vault);

/** The entries by type, only the types that have any, in the order above. */
export function groupByType(files) {
  return DOCUMENT_TYPES.map((type) => ({
    type,
    files: (files ?? []).filter((file) => documentTypeOf(file).id === type.id),
  })).filter((group) => group.files.length > 0);
}

/** `files` with `added` after them, leaving out any that is there already. */
export function withFiles(files, added) {
  const keys = new Set((files ?? []).map(fileKey));
  return [...(files ?? []), ...added.filter((entry) => !keys.has(fileKey(entry)))];
}

/** The most files one record keeps (the server keeps the first 100 and drops the rest). */
export const FILES_MAX = 100;
