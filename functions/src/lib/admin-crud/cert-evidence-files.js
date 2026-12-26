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
 * not one of them. The one way out is a reference the owner ticked
 * (`public: true`): certifications/public-evidence.js names it in the public
 * list and serves the file for viewing, and nothing else of the vault.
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
  // The owner's tick that this document may be shown on the public site
  // (owner decision 2026-12-26). Kept only when sent exactly `true`: a
  // reference is private unless it says otherwise.
  return { name: name || 'Document', vault, ...(item.public === true ? { public: true } : {}) };
}

/** The key of every reference in a stored list that is ticked for the public site. */
const publicKeys = (list) =>
  new Set(
    cleanEvidenceFiles(list)
      .filter((entry) => entry.public === true)
      .map((entry) => vaultRefKey(entry.vault))
  );

/**
 * True when a save would tick a Doc Vault document for the public site that
 * is not ticked today. The vault is open to the publisher role only, so the
 * save route asks for that role before it lets a document out; an editor's
 * save that leaves the ticks as they are passes.
 */
export function makesDocumentPublic(next, stored) {
  const before = publicKeys(stored);
  return [...publicKeys(next)].some((key) => !before.has(key));
}

const isDisplayed = (cert) => cert?.display === true || cert?.Display === true;

/** The documents a visitor can open on a certification as it stands: its ticked ones, when it is displayed. */
const openKeys = (cert) => (isDisplayed(cert) ? publicKeys(cert?.evidenceFiles) : new Set());

/**
 * True when a save would let a visitor open a document they cannot open
 * today: a new tick on a displayed certification, or a hidden certification
 * with ticked documents being displayed. Both are the publisher's to do, for
 * the same reason as makesDocumentPublic. `next` is the certification as the
 * save would leave it, `stored` as it is now (none for a new one).
 */
export function opensDocument(next, stored) {
  const before = openKeys(stored);
  return [...openKeys(next)].some((key) => !before.has(key));
}

/** Does the certification hold a document ticked for the public site? */
export const hasPublicDocument = (cert) => publicKeys(cert?.evidenceFiles).size > 0;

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
