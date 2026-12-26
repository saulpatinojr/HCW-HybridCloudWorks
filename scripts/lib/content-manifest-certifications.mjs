/**
 * The Certifications page's list, for the content manifest.
 *
 * WHY THIS IS HERE. The public Certifications page (`/certifications`) is
 * built ahead of time, and it can have the list in its HTML only when the
 * build is handed the list. The deploy cannot fetch it: the public host
 * turns a GitHub runner away (HTTP 403, issue #175). This workflow already
 * reaches the app another way (see content-manifest-fetch.mjs), so it reads
 * the published list in the same visit and writes it into the manifest, the
 * way the Speaking page's talks travel (content-manifest-speaking.mjs).
 * Owner decision 2026-12-26.
 *
 * WHAT IS WRITTEN. The manifest is a file in a public repository, kept in
 * its history for good. So only what the list on the page shows is written:
 *
 *   - a row is written only when it is ticked for display and has a name;
 *   - of a row, only the fields the list reads (ROW_FIELDS), and only when
 *     the value is plain text, a number or true/false;
 *   - a badge picture as its address alone;
 *   - NOT a certification's evidence or its prerequisites. Those are shown
 *     in the certification's window, which is never part of the built page,
 *     and the owner can take an evidence item back from public view; a copy
 *     here could not be taken back. The page reads them from the live list
 *     right after its first draw (useCertifications.js).
 *
 * Never fails the manifest: a list that cannot be read is logged, and the
 * caller keeps the list the manifest already had.
 */

/** The key the Certifications page reads its list under (frontend/src/lib/certificationsPage.js). */
export const CERTIFICATIONS_KEY = 'certifications:snapshot';

/**
 * Field written → the spellings the published list has carried, in the
 * order the page tries them (FIELDS in
 * frontend/src/pages/shared/about/certifications.js).
 */
const ROW_FIELDS = [
  ['name', ['name', 'Name']],
  ['issueDate', ['issueDate', 'issue_date', 'IssueDate']],
  ['expDate', ['expDate', 'exp_date', 'ExpDate']],
  ['certState', ['certState', 'isValid', 'is_valid', 'cert_state']],
  ['code', ['code', 'Code']],
  ['verifyUrl', ['verifyUrl', 'verify_url', 'VerifyUrl']],
  ['displayOrder', ['displayOrder', 'display_order', 'DisplayOrder']],
  ['featured', ['featured', 'Featured']],
];
/** Where a badge's address is kept as plain text, in the page's order. */
const IMAGE_URL_KEYS = ['imageUrl', 'ImageUrl', 'image_url', 'credentialImage', 'CredentialImage'];
/** Where a badge is kept as an upload record, in the page's order. */
const IMAGE_OBJECT_KEYS = ['image', 'Image', 'badge', 'Badge'];
/** Where an upload record keeps its address, in the page's order. */
const UPLOAD_URL_KEYS = ['downloadURL', 'downloadUrl', 'url', 'src', 'link'];

/**
 * A picture on the storage host that was shut down (#518). The page refuses
 * such an address (`cleanUrl` in the page's certifications.js), so it is
 * never written: it would only put a dead link into the manifest.
 */
const DEAD_STORAGE_URL = /^https?:\/\/(storage|firebasestorage)\.googleapis\.com\//i;

/** Longer than any field the list shows; a longer value is not the field it claims to be. */
const LONGEST_TEXT = 2000;
/** More tags than any certification carries; a longer list is not a list of tags. */
const MOST_TAGS = 30;

const isRecord = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasText = (value) => typeof value === 'string' && value.trim() !== '';
const isShortText = (value) => typeof value === 'string' && value.length <= LONGEST_TEXT;
/** A picture's address that may be written: short text, and not on the host that is gone. */
const isLiveAddress = (value) =>
  hasText(value) && isShortText(value) && !DEAD_STORAGE_URL.test(value.trim());

/** True for a value that may be written: short text, a real number, or true/false. */
function isPlain(value) {
  if (typeof value === 'string') return value.length <= LONGEST_TEXT;
  if (typeof value === 'number') return Number.isFinite(value);
  return typeof value === 'boolean';
}

/** The first of `keys` the row carries with a value, as the page reads it. */
function firstDefined(row, keys) {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null) return row[key];
  }
  return undefined;
}

/** The issuer as text: the page takes the first of a list, or the text itself. */
function issuerOf(row) {
  const value = firstDefined(row, ['issuer', 'Issuer']);
  const issuer = Array.isArray(value) ? value[0] : value;
  return hasText(issuer) && isShortText(issuer) ? issuer : undefined;
}

/** The tags that are short text, or undefined when there are none. */
function tagsOf(row) {
  const value = firstDefined(row, ['tags', 'Tags']);
  if (!Array.isArray(value)) return undefined;
  const tags = value.filter((tag) => hasText(tag) && isShortText(tag)).slice(0, MOST_TAGS);
  return tags.length > 0 ? tags : undefined;
}

/**
 * The badge's upload record cut down to its address, under the key it was
 * stored under, so the page's own choice between it and the plain address
 * (and its refusal of an address on a host that is gone) still decides.
 */
function uploadOf(row) {
  for (const key of IMAGE_OBJECT_KEYS) {
    const value = row[key];
    const upload = Array.isArray(value) ? value[0] : value;
    if (!isRecord(upload)) continue;
    const address = UPLOAD_URL_KEYS.map((name) => upload[name]).find(Boolean);
    if (isLiveAddress(address)) return { [key]: [{ url: address }] };
  }
  return {};
}

/** One row as it is written. */
function rowAsWritten(row) {
  const out = { id: row.id, display: true };
  for (const [field, spellings] of ROW_FIELDS) {
    const value = firstDefined(row, spellings);
    if (isPlain(value)) out[field] = value;
  }
  const issuer = issuerOf(row);
  if (issuer) out.issuer = issuer;
  const tags = tagsOf(row);
  if (tags) out.tags = tags;
  for (const key of IMAGE_URL_KEYS) {
    if (isLiveAddress(row[key])) out[key] = row[key];
  }
  return { ...out, ...uploadOf(row) };
}

/** True for a row that may go into the manifest. */
function keepsRow(row) {
  if (!isRecord(row) || firstDefined(row, ['display', 'Display']) !== true) return false;
  return hasText(row.id) && isShortText(row.id) && hasText(firstDefined(row, ['name', 'Name']));
}

/** The first ten characters of a stamp when they have the shape of a day, else ''. */
function dayOf(value) {
  const day = typeof value === 'string' ? value.slice(0, 10) : '';
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
}

/**
 * The manifest's entry for the Certifications page, or null when the
 * snapshot is not usable (missing, or without a list of items).
 *
 * The entry's date is the day the list was published, not the full time:
 * the server stamps the list again each time anything is published, so the
 * full time would change the manifest (and redeploy the site) when no
 * certification had changed. Rows are written in the order of their ids for
 * the same reason; the page sorts them itself.
 *
 * @param {unknown} snapshot the published snapshot, `{ items, generatedAt }`
 */
export function certificationsSeed(snapshot) {
  if (!isRecord(snapshot) || !Array.isArray(snapshot.items)) return null;
  const items = snapshot.items
    .filter(keepsRow)
    .map(rowAsWritten)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const day = [snapshot.publishedAt, snapshot.generatedAt].map(dayOf).find(Boolean);
  return day ? { items, publishedAt: day } : { items };
}

/**
 * Read the published certification list from the app, or null when it
 * cannot be read. A failure is said in the log and never thrown: the
 * manifest's articles must not wait on this list.
 *
 * @param {string} origin the Function App origin, as content-manifest-fetch.mjs uses
 * @param {{ fetchImpl?: typeof fetch, log?: (line: string) => void }} [options]
 */
export async function fetchCertificationsSnapshot(
  origin,
  { fetchImpl = fetch, log = console.warn } = {}
) {
  const url = `${String(origin).replace(/\/+$/, '')}/api/public/snapshots/certifications`;
  const kept = 'the certifications already in the manifest are kept';
  try {
    // Bounded for the same reason as the manifest read: the workflow's
    // window on the origin closes only when this step ends.
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) {
      log(`[content-manifest] certifications not read: ${url} answered ${response.status}; ${kept}`);
      return null;
    }
    const body = await response.json();
    // A good status with no list in it is not a read: answering it as one
    // would write a manifest without certifications.
    if (!isRecord(body?.snapshot) || !Array.isArray(body.snapshot.items)) {
      log(`[content-manifest] certifications not read: the answer held no list; ${kept}`);
      return null;
    }
    return body.snapshot;
  } catch (error) {
    const why = error?.name === 'TimeoutError' ? 'no answer within 30s' : 'the request failed';
    log(`[content-manifest] certifications not read: ${why}; ${kept}`);
    return null;
  }
}

/**
 * The certifications entry of a manifest already on disk, for a run that
 * could not read the list: dropping it would change the manifest, open a
 * pull request and redeploy the site without the list, for one failed
 * request.
 *
 * @param {string|null} previousText the committed manifest's text, or null
 */
export function previousCertificationsEntry(previousText) {
  if (typeof previousText !== 'string') return null;
  try {
    const entry = JSON.parse(previousText)?.data?.[CERTIFICATIONS_KEY];
    return isRecord(entry) && Array.isArray(entry.items) ? entry : null;
  } catch {
    return null;
  }
}
