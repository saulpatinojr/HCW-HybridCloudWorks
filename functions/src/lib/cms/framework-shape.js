/**
 * The shape of a framework record's parts (its pillars or concepts), said once.
 *
 * A framework is a `content` document with `type: 'framework'`. Its parts
 * have been stored under five field names and in two shapes: a plain line of
 * text per part, and an object per part. The admin board saved the first
 * shape while the publish check asked for the second, so a framework written
 * on the board could not be published. This file is the one definition both
 * now read:
 *
 *   - READ: the first field of FRAMEWORK_PART_FIELDS that holds a non-empty
 *     list. Older records keep working, whichever field and shape they used.
 *   - WRITE: FRAMEWORK_PARTS_FIELD, a list of objects, each with a `label`
 *     and a `summary` (and, when there is any, `details`, `recommendation`
 *     and `sources`). A part may also say what it is (`kind`), which part
 *     it sits under (`parentId`, another part's `id`) and which vendor
 *     pillar it is (`refId`); all three are optional, and a save checks
 *     them (framework-fields.js).
 *
 * The publish check (publish-contracts.js) uses this file. The website keeps
 * a copy, frontend/src/lib/frameworkShape.js, used by the admin board and the
 * public pages; frontend/src/lib/frameworkShapeMirror.test.js fails when the
 * two differ. This file imports nothing, so that test can read it.
 */

/** The field the admin board writes a framework's parts to. */
export const FRAMEWORK_PARTS_FIELD = 'frameworkConcepts';

/**
 * Every field a framework's parts have been stored under, in the order a
 * reader tries them. The public pages and the publish check use the same
 * order, so what is checked is what is shown.
 */
export const FRAMEWORK_PART_FIELDS = Object.freeze([
  FRAMEWORK_PARTS_FIELD,
  'frameworkNodes',
  'frameworkPillars',
  'keyPillars',
  'pillars',
]);

/** The keys a part's body text may be under; the first one set is its summary. */
export const PART_BODY_KEYS = Object.freeze(['summary', 'description', 'details', 'implementation']);

/** How many parts a framework needs before it can be published. */
export const MIN_FRAMEWORK_PARTS = 3;

/**
 * The optional field that says how a framework is organised. A record
 * without it reads as before; a save may set it to one of
 * FRAMEWORK_STRUCTURES and nothing else (framework-fields.js).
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
