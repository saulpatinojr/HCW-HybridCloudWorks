/**
 * The certification rows the Certifications page renders, normalised from whatever
 * shape the snapshot carries. The published snapshot and the build-time
 * JSON spell the same field three ways (`issueDate`, `issue_date`,
 * `IssueDate`), store a date as a Firestore Timestamp, an ISO day, a full
 * timestamp or epoch milliseconds, and keep the badge image as an upload
 * object, an array of them, or a bare URL. Each of those is one table entry
 * here, so a new spelling is a new row and not a new branch.
 */

// By its path and not `@/`: a server test reads this file without the site's
// build (functions/src/lib/triggers/image-mirror.own-media.test.js).
import { recoverLegacyImageUrl } from '../../../lib/legacyImageUrl.js';

/** The first of `keys` that `obj` carries with a value. */
export function firstDefined(obj, keys) {
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null) return obj[key];
  }
  return undefined;
}

// ── Dates ────────────────────────────────────────────────────────────────────

/**
 * A stored date is a calendar day (`YYYY-MM-DD`, or a timestamp whose
 * leading day is the one meant). Anchored at local noon so the day shown is
 * the day named — `new Date('2026-10-01')` is midnight UTC and read as
 * 30 September everywhere west of Greenwich (ADR 0033 §1). Anything else
 * goes through `Date` itself, and an unparseable string is no date at all.
 */
function parseDateString(value) {
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/** Accepted date shapes, in the order they are tried: [accepts, parse]. */
const DATE_SHAPES = [
  [(v) => typeof v?.toDate === 'function', (v) => v.toDate()],
  [(v) => typeof v === 'string', parseDateString],
  [(v) => typeof v === 'number', (v) => new Date(v)],
];

export function toDate(value) {
  if (!value) return undefined;
  const shape = DATE_SHAPES.find(([accepts]) => accepts(value));
  return shape ? shape[1](value) : undefined;
}

// ── Booleans ─────────────────────────────────────────────────────────────────

/** How each primitive type reads as a flag. Any other type is no flag. */
const BOOL_BY_TYPE = new Map([
  ['boolean', (v) => v],
  ['string', (v) => v.toLowerCase() === 'true'],
  ['number', (v) => v !== 0],
]);

export function toBool(value) {
  if (value === undefined || value === null) return undefined;
  const parse = BOOL_BY_TYPE.get(typeof value);
  return parse ? parse(value) : undefined;
}

// ── Issuer ───────────────────────────────────────────────────────────────────

/**
 * Issuer spellings the data has carried, case-folded, and the name shown
 * for each. `Microsft` is a typo that shipped and still sits in old rows.
 */
const ISSUER_ALIASES = new Map([
  ['microsft', 'Microsoft'],
  ['google cloud partners', 'Google Cloud Partners'],
  ['google cloud partner', 'Google Cloud Partners'],
  ['google cloud', 'Google Cloud'],
]);

export function normalizeIssuer(value) {
  if (Array.isArray(value)) return value[0] ?? 'Other';
  if (!value) return 'Other';
  if (typeof value !== 'string') return value;
  return ISSUER_ALIASES.get(value.trim().toLowerCase()) ?? value;
}

// ── Image ────────────────────────────────────────────────────────────────────

/** Upload-object fields (Rowy image fields), in preference order. */
const IMAGE_OBJECT_KEYS = [
  'image',
  'Image',
  'badge',
  'Badge',
  'credentialImage',
  'CredentialImage',
];
/** Plain string URL fields, in preference order. */
const IMAGE_URL_KEYS = ['imageUrl', 'ImageUrl', 'image_url', 'credentialImage', 'CredentialImage'];
/** Where an upload object keeps its URL, in preference order. */
const UPLOAD_URL_KEYS = ['downloadURL', 'downloadUrl', 'url', 'src', 'link'];

// The Firebase Storage bucket is gone (#518). This used to rewrite the GCS
// form into the Firebase REST form "so storage rules apply"; both point at
// the same decommissioned project, so the rewrite produced one dead URL
// from another. Undefined, so the caller's existing falsy branch omits the
// image rather than rendering a broken frame. The server points a badge at its
// copy in Azure when it publishes, once it has checked the file is there
// (functions/src/lib/snapshot-badges.js), but not a badge that also names a
// picture elsewhere: that one is what the page draws, and the copy is what it
// falls back to (`resolveImageCopyUrl` below). `http` and case-insensitive, to
// catch every spelling.
const DEAD_STORAGE_URL = /^https?:\/\/(storage|firebasestorage)\.googleapis\.com\//i;
// Case-insensitive: `startsWith('http')` treated `HTTPS://example.com/x` as
// a relative path and prefixed it with `/`, producing a URL that resolves
// nowhere.
const ABSOLUTE_OR_ROOTED = /^(https?:\/\/|\/|data:)/i;

/** A usable URL from a stored value, or undefined. */
export function cleanUrl(value) {
  if (typeof value !== 'string') return undefined;
  const key = value.trim();
  if (key === '' || DEAD_STORAGE_URL.test(key)) return undefined;
  return ABSOLUTE_OR_ROOTED.test(key) ? key : `/${key}`;
}

/** The address inside an upload object, or the first of an array of them, as it is stored. */
function storedUploadUrl(value) {
  const upload = Array.isArray(value) ? value[0] : value;
  if (!upload || typeof upload !== 'object') return undefined;
  return UPLOAD_URL_KEYS.map((key) => upload[key]).find(Boolean);
}

/** The upload object wins over a plain URL field when it yields a URL. */
export function resolveImageUrl(raw) {
  return (
    cleanUrl(storedUploadUrl(firstDefined(raw, IMAGE_OBJECT_KEYS))) ??
    cleanUrl(firstDefined(raw, IMAGE_URL_KEYS))
  );
}

/**
 * The site's own copy of the badge, for when the picture above does not load.
 *
 * An older certification names two pictures: an upload in the retired Google
 * storage, and the issuer's own address. The page draws the second, and the
 * issuer can take it down. The upload was copied to Azure, so its old address
 * still says where the site's copy is. Undefined when no old upload is named.
 */
export function resolveImageCopyUrl(raw) {
  return recoverLegacyImageUrl(storedUploadUrl(firstDefined(raw, IMAGE_OBJECT_KEYS))) ?? undefined;
}

// ── The row ──────────────────────────────────────────────────────────────────

const identity = (v) => v;

/**
 * Output field → the source spellings tried in order → how the value read
 * is normalised. `id` and the two pictures sit outside the table: the first
 * is taken as is, the others read several fields at once.
 */
const FIELDS = [
  ['name', ['name', 'Name'], identity],
  ['issuer', ['issuer', 'Issuer'], normalizeIssuer],
  ['issue_date', ['issueDate', 'issue_date', 'IssueDate'], toDate],
  ['exp_date', ['expDate', 'exp_date', 'ExpDate'], toDate],
  ['certState', ['certState', 'isValid', 'is_valid', 'cert_state'], toBool],
  ['code', ['code', 'Code'], identity],
  ['verify_url', ['verifyUrl', 'verify_url', 'VerifyUrl'], identity],
  ['display_order', ['displayOrder', 'display_order', 'DisplayOrder'], (v) => v ?? 999],
  ['tags', ['tags', 'Tags'], (v) => v || []],
  ['display', ['display', 'Display'], (v) => v === true],
  // "Feature in Spotlight" in the admin: featured certs lead the page.
  ['featured', ['featured', 'Featured'], (v) => v === true],
];

// ── What a certification links to ──────────────────────────────

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** The ids of the certifications that come before this one: text, each once, never its own. */
export function normalizePrerequisites(value, ownId) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(text).filter((id) => id && id !== ownId))];
}

/** The kinds of document the page can show in place; the server sends no other. */
export const VIEWABLE_KINDS = Object.freeze(['pdf', 'png', 'jpg', 'gif', 'webp', 'txt']);

const WEB_ADDRESS = /^https?:\/\//i;
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** One evidence item as the page draws it, or null for anything it cannot show safely. */
function evidenceItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.type === 'link') {
    const url = text(raw.url);
    // Only a web address: a `javascript:` link from bad data must never be drawn.
    return WEB_ADDRESS.test(url) ? { type: 'link', label: text(raw.label) || url, url } : null;
  }
  if (raw.type !== 'document' || !VIEWABLE_KINDS.includes(raw.kind)) return null;
  const documentId = text(raw.documentId);
  const attachmentId = text(raw.attachmentId);
  if (!SAFE_ID.test(documentId) || !SAFE_ID.test(attachmentId)) return null;
  return {
    type: 'document',
    name: text(raw.name) || 'Document',
    kind: raw.kind,
    documentId,
    attachmentId,
  };
}

/** The evidence the owner made public for this certification; none on an older published list. */
export function normalizeEvidence(value) {
  return Array.isArray(value) ? value.map(evidenceItem).filter(Boolean) : [];
}

export function normalizeCertification(raw) {
  const normalized = { id: raw.id };
  for (const [field, sources, normalise] of FIELDS) {
    normalized[field] = normalise(firstDefined(raw, sources));
  }
  normalized.image_url = resolveImageUrl(raw);
  // Only behind a picture: with none, the server has already looked for the
  // copy when it published the list and found that it is not there.
  normalized.image_copy_url = normalized.image_url ? resolveImageCopyUrl(raw) : undefined;
  normalized.prerequisites = normalizePrerequisites(raw.prerequisites, raw.id);
  normalized.evidence = normalizeEvidence(raw.evidence);
  return normalized;
}
