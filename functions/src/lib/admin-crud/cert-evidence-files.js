/**
 * A certification's evidence kept in the Doc Vault (`evidenceFiles`): a
 * transcript, a score report, a certificate. The certification keeps a
 * REFERENCE to each, the vault's ids and the name it had when it was chosen,
 * never a copy of the file, so there is one file however many records point
 * at it. Only the shape is checked here: the vault's own routes decide who
 * may read a file, and answer 404 for one that is gone.
 *
 * The field is private. The public certification list is built from a fixed
 * list of fields (snapshots-publish.js sanitizeCertification) and this is
 * not one of them.
 */
import { cleanVaultRef, vaultRefKey } from '../vault-ref.js';

/** How many vault references one certification keeps. */
export const EVIDENCE_FILES_MAX = 50;

const NAME_MAX_CHARS = 300;

/** One entry as `{ name, vault }`, or null for one that names nothing in the vault. */
function cleanEvidenceFile(item) {
  const vault = cleanVaultRef(item?.vault);
  if (!vault) return null;
  const name = typeof item.name === 'string' ? item.name.trim().slice(0, NAME_MAX_CHARS) : '';
  return { name: name || 'Document', vault };
}

/** The references a certification may keep: each once, in the order sent, at most EVIDENCE_FILES_MAX. */
export function cleanEvidenceFiles(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const kept = [];
  for (const item of value) {
    const entry = cleanEvidenceFile(item);
    const key = entry && vaultRefKey(entry.vault);
    if (!entry || seen.has(key)) continue;
    seen.add(key);
    kept.push(entry);
  }
  return kept.slice(0, EVIDENCE_FILES_MAX);
}

/** A step of the certification save rules: the field cleaned in place when the body sends it. */
export function cleanCertEvidenceFiles(out) {
  if ('evidenceFiles' in out) out.evidenceFiles = cleanEvidenceFiles(out.evidenceFiles);
  return null;
}
