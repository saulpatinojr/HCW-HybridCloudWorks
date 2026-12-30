/**
 * The shape of a framework record, for the website: its parts (pillars or
 * concepts) and its scores.
 *
 * PARTS. The first block below is the website's copy of the server's
 * functions/src/lib/cms/framework-shape.js, which the publish check uses.
 * frameworkShapeMirror.test.js fails when the two differ, so change the
 * server file first. The admin board writes parts in this shape and the
 * public pages read them through `frameworkPartsOf`, so what the board saves
 * is what the check accepts and what a visitor sees.
 *
 * SCORES. A score is a statement about a vendor's framework, so it is shown
 * only when the record says where it came from and when that was checked:
 * `maturityScores` is a list of `{ pillar, score, source, checkedOn }`, where
 * `pillar` is the id of a pillar the vendor defines
 * (config/wellArchitectedPillars.js). Nothing fills a score in by default.
 * Records saved before this rule hold `{ Security: 3, ... }`, numbers with no
 * source; they are read as no scores at all.
 */
import { getFramework } from '@/config/wellArchitectedPillars';

// ── The copy of the server's framework-shape.js ────────────────────────────

/** The field the admin board writes a framework's parts to. */
export const FRAMEWORK_PARTS_FIELD = 'frameworkConcepts';

/** Every field a framework's parts have been stored under, in reading order. */
export const FRAMEWORK_PART_FIELDS = Object.freeze([
  FRAMEWORK_PARTS_FIELD,
  'frameworkNodes',
  'frameworkPillars',
  'keyPillars',
  'pillars',
]);

/** The keys a part's body text may be under; the first one set is its summary. */
export const PART_BODY_KEYS = Object.freeze([
  'summary',
  'description',
  'details',
  'implementation',
]);

/** How many parts a framework needs before it can be published. */
export const MIN_FRAMEWORK_PARTS = 3;

/**
 * The optional field that says how a framework is organised. A record
 * without it reads as before; a save may set it to one of
 * FRAMEWORK_STRUCTURES and nothing else.
 */
export const FRAMEWORK_STRUCTURE_FIELD = 'structure';

/** The ways a framework may be organised. */
export const FRAMEWORK_STRUCTURES = Object.freeze([
  'pillars',
  'lifecycle',
  'domains',
  'layers',
  'perspectives',
  'maturity',
]);

/** What one part may say it is, in its optional `kind`. */
export const FRAMEWORK_PART_KINDS = Object.freeze([
  'pillar',
  'domain',
  'capability',
  'principle',
  'stage',
  'level',
]);

/**
 * A stored value as a list: a list as it is, text as one entry per non-empty
 * line. Anything else (an object, a number, nothing) holds no parts; it is
 * not turned into text, which would make a part named "[object Object]".
 */
export function partListOf(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/** True when a part is an object with body text, not a bare label. */
export function partHasBody(entry) {
  if (!entry || typeof entry !== 'object') return false;
  return PART_BODY_KEYS.some((key) => String(entry[key] || '').trim() !== '');
}

/** True when there is at least one part and every part has body text. */
export function everyPartHasBody(value) {
  const list = partListOf(value);
  return list.length > 0 && list.every(partHasBody);
}

// ── Reading parts ──────────────────────────────────────────────────────────

/** The first value that is not undefined, null or ''; null when none is. */
export const firstPresent = (...values) => {
  for (const value of values) {
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return null;
};

/** A list of trimmed, non-empty strings from a list, or from text split on lines, commas and semicolons. */
export const textList = (value) => {
  if (Array.isArray(value)) {
    return value.map((item) => String(item || '').trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(/\n|,|;/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
};

export const toSlug = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);

/** A part that was stored as a bare line of text: a name and nothing else. */
function textPart(label, index) {
  return {
    id: toSlug(label) || `concept-${index + 1}`,
    label,
    summary: '',
    details: '',
    recommendation: '',
    sources: [],
  };
}

/** The first of an object's `keys` that is set, as it is; '' when none is. */
const firstOf = (entry, keys) => firstPresent(...keys.map((key) => entry[key])) ?? '';

/** One stored part, a line of text or an object in any older spelling, in the one shape pages read. */
export function normalizePart(entry, index = 0) {
  if (typeof entry === 'string') return textPart(entry.trim(), index);

  const part = entry && typeof entry === 'object' ? entry : {};
  const label = firstOf(part, ['label', 'title', 'name']) || `Concept ${index + 1}`;
  return {
    id: String(firstOf(part, ['id', 'key']) || toSlug(label) || `concept-${index + 1}`),
    label,
    summary: firstOf(part, ['summary', 'description']),
    details: firstOf(part, ['details', 'implementation', 'guidance']),
    recommendation: firstOf(part, ['recommendation', 'architectureRecommendation']),
    sources: textList(firstOf(part, ['sources', 'sourceUrls', 'references'])),
    ...optionalPartKeys(part),
  };
}

const filledText = (value) => (typeof value === 'string' && value.trim() ? value.trim() : '');

/**
 * A part's three optional keys, each only when the record sets it: what the
 * part is (`kind`, one of FRAMEWORK_PART_KINDS), the part it sits under
 * (`parentId`) and the vendor pillar it is (`refId`). A part without them
 * reads exactly as it did before they existed.
 */
function optionalPartKeys(part) {
  const keys = {};
  if (FRAMEWORK_PART_KINDS.includes(part.kind)) keys.kind = part.kind;
  for (const name of ['parentId', 'refId']) {
    if (filledText(part[name])) keys[name] = filledText(part[name]);
  }
  return keys;
}

/**
 * How a framework record says it is organised: one of FRAMEWORK_STRUCTURES,
 * or '' when it does not say (every record written before the field
 * existed) or says something this build does not know.
 */
export function structureOf(doc = {}) {
  const value = doc?.[FRAMEWORK_STRUCTURE_FIELD];
  return FRAMEWORK_STRUCTURES.includes(value) ? value : '';
}

/**
 * The text the admin board used to put in the code box of every framework,
 * and so stored on any framework saved from it. It was never the owner's
 * code, so it reads as no code at all.
 */
export const OLD_CODE_PLACEHOLDER = '# IaC example';

/** A framework's infrastructure code as the owner typed it; '' when there is none. */
export function frameworkCodeOf(doc = {}) {
  const code = typeof doc?.terraformCode === 'string' ? doc.terraformCode : '';
  return code.trim() === '' || code.trim() === OLD_CODE_PLACEHOLDER ? '' : code;
}

/**
 * The stored list of a record's parts, as stored: the first of `fields` that
 * holds a non-empty list (or non-empty text, read one part per line).
 */
export function storedPartsOf(doc = {}, fields = FRAMEWORK_PART_FIELDS) {
  for (const field of fields) {
    const list = partListOf(doc?.[field]);
    if (list.length > 0) return list;
  }
  return [];
}

/** A framework record's parts in the one shape pages read; [] when it has none. */
export function frameworkPartsOf(doc = {}) {
  return storedPartsOf(doc).map(normalizePart);
}

// ── Scores ─────────────────────────────────────────────────────────────────

/** The field a framework's scores are stored in. */
export const FRAMEWORK_SCORES_FIELD = 'maturityScores';

/** A score is a whole number from SCORE_MIN to SCORE_MAX. */
export const SCORE_MIN = 1;
export const SCORE_MAX = 5;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar day written YYYY-MM-DD. */
export function isDay(value) {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** True for a web address that starts http:// or https://. */
export function isWebLink(value) {
  try {
    return ['http:', 'https:'].includes(new URL(String(value || '').trim()).protocol);
  } catch {
    return false;
  }
}

const isScoreNumber = (value) =>
  Number.isInteger(value) && value >= SCORE_MIN && value <= SCORE_MAX;

/** The provider a record is filed under, as a route key ('aws', 'azure'); `fallback` when it names none. */
export function providerKeyOf(doc = {}, fallback = '') {
  return String(firstPresent(doc?.cloudProvider, doc?.['Cloud Provider'], fallback) || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** The vendor's pillars for a provider, each `{ id, label, docUrl }`; [] when none is on file. */
export function vendorPillarsOf(provider) {
  return getFramework(provider)?.pillars || [];
}

/**
 * The score rows a record stores, as stored: a list of objects. The older
 * shape, an object of numbers with no source, has no rows.
 */
export function scoreRowsOf(doc = {}) {
  const stored = doc?.[FRAMEWORK_SCORES_FIELD];
  if (!Array.isArray(stored)) return [];
  return stored.filter((row) => row && typeof row === 'object');
}

/** How many older scores, numbers with no source, a record still holds. */
export function legacyScoreCountOf(doc = {}) {
  const stored = doc?.[FRAMEWORK_SCORES_FIELD];
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return 0;
  return Object.keys(stored).length;
}

/**
 * What a score row still needs before it may be shown, as short phrases; []
 * when it is complete. `pillars` is the vendor's set for the record's provider.
 */
export function scoreRowGaps(row = {}, pillars = []) {
  const gaps = [];
  if (!pillars.some((pillar) => pillar.id === row.pillar)) gaps.push('a pillar the vendor defines');
  if (!isScoreNumber(row.score)) gaps.push(`a score from ${SCORE_MIN} to ${SCORE_MAX}`);
  if (!isWebLink(row.source)) gaps.push('a source link');
  if (!isDay(row.checkedOn)) gaps.push('the date it was checked');
  return gaps;
}

/**
 * The scores a page may show: only rows with a pillar the vendor defines for
 * the record's provider, a score, a source link and the date it was checked,
 * one per pillar, in the vendor's order. [] means show no score at all.
 */
export function sourcedScoresOf(doc = {}, fallbackProvider = '') {
  const pillars = vendorPillarsOf(providerKeyOf(doc, fallbackProvider));
  const rows = scoreRowsOf(doc).filter((row) => scoreRowGaps(row, pillars).length === 0);
  return pillars.flatMap((pillar) => {
    const row = rows.find((candidate) => candidate.pillar === pillar.id);
    if (!row) return [];
    return [
      {
        pillar: pillar.id,
        label: pillar.label,
        score: row.score,
        source: String(row.source).trim(),
        checkedOn: row.checkedOn,
      },
    ];
  });
}
