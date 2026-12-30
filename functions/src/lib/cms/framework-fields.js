/**
 * framework-fields.js: the check a save goes through for a framework's own
 * optional fields. Called for a document of type `framework` only
 * (content-typed-updates.js), after the generic rules have run.
 *
 * WHAT IS CHECKED, AND ONLY WHEN THE SAVE NAMES IT:
 *
 *   - `structure`, how the framework is organised: one of
 *     FRAMEWORK_STRUCTURES. A null clears it.
 *   - on each part of the parts field (`frameworkConcepts`), three optional
 *     keys: `kind` is one of FRAMEWORK_PART_KINDS; `parentId` is the `id` of
 *     one other part of the same list; `refId` is shaped like an id.
 *
 * EVERYTHING HERE IS OPTIONAL. A save that names none of these passes
 * untouched, so a record written before they existed saves as it always
 * did. The publish check (publish-contracts.js) does not read them and is
 * no stricter or looser for them.
 *
 * `refId` names a pillar in the website's vendor pillar file
 * (frontend/src/config/wellArchitectedPillars.js), which the server does not
 * hold. So only its shape is checked here; the pages show a vendor's pillar
 * for it only when that file has the id for the record's provider.
 *
 * Pure: it reads the updates and answers a sentence, or '' when all is well.
 */
import {
  FRAMEWORK_PARTS_FIELD,
  FRAMEWORK_PART_KINDS,
  FRAMEWORK_STRUCTURE_FIELD,
  FRAMEWORK_STRUCTURES,
} from './framework-shape.js';

/** An id as the pillar file writes them: a letter, then letters, digits or hyphens. */
const REF_ID = /^[A-Za-z][A-Za-z0-9-]{0,59}$/;

const isSet = (value) => value !== undefined && value !== null && value !== '';

/** What is wrong with the `structure` a save names; '' when nothing is. */
function structureProblem(updates) {
  if (!Object.hasOwn(updates, FRAMEWORK_STRUCTURE_FIELD)) return '';
  const value = updates[FRAMEWORK_STRUCTURE_FIELD];
  if (value === null || FRAMEWORK_STRUCTURES.includes(value)) return '';
  return `${FRAMEWORK_STRUCTURE_FIELD} must be one of: ${FRAMEWORK_STRUCTURES.join(', ')}`;
}

/** The parts that are objects, each with its place in the list (from 1). */
function objectParts(updates) {
  const list = updates[FRAMEWORK_PARTS_FIELD];
  if (!Array.isArray(list)) return [];
  return list
    .map((part, index) => ({ part, place: index + 1 }))
    .filter(({ part }) => part && typeof part === 'object' && !Array.isArray(part));
}

/** How many parts carry each id. */
function idCounts(parts) {
  const counts = new Map();
  for (const { part } of parts) {
    if (typeof part.id === 'string' && part.id) counts.set(part.id, (counts.get(part.id) || 0) + 1);
  }
  return counts;
}

const kindProblem = ({ part, place }) =>
  isSet(part.kind) && !FRAMEWORK_PART_KINDS.includes(part.kind)
    ? `part ${place}: kind must be one of: ${FRAMEWORK_PART_KINDS.join(', ')}`
    : '';

const refProblem = ({ part, place }) =>
  isSet(part.refId) && !(typeof part.refId === 'string' && REF_ID.test(part.refId))
    ? `part ${place}: refId must be the id of a vendor pillar, such as costOptimization`
    : '';

/** A part may sit under one other part of the same list, named by that part's id. */
function parentProblem({ part, place }, counts) {
  if (!isSet(part.parentId)) return '';
  if (part.parentId === part.id) return `part ${place}: parentId cannot be the part's own id`;
  return counts.get(part.parentId) === 1
    ? ''
    : `part ${place}: parentId must be the id of one other part of this framework`;
}

/** The first thing wrong with the parts a save names; '' when nothing is. */
function partsProblem(updates) {
  const parts = objectParts(updates);
  const counts = idCounts(parts);
  for (const entry of parts) {
    const problem = kindProblem(entry) || refProblem(entry) || parentProblem(entry, counts);
    if (problem) return problem;
  }
  return '';
}

/**
 * What is wrong with a framework's optional fields in a save, as one
 * sentence for the editor; '' when nothing is.
 *
 * @param {object} [updates] the save's fields, after the generic rules
 * @returns {string}
 */
export function frameworkFieldProblem(updates = {}) {
  return structureProblem(updates) || partsProblem(updates);
}
