/**
 * framework-fields.js: the check of a framework's one optional field of its
 * own, `structure`, which says how the framework is organised.
 *
 * It is one of FRAMEWORK_STRUCTURES (framework-shape.js), or null to clear
 * it. The check runs in two places, so a bad value is refused however the
 * record is written:
 *
 *   - a save of a document of type `framework` (content-typed-updates.js);
 *   - a create that asks for the type `framework` (content-create.js).
 *
 * IT IS OPTIONAL. A save or a create that does not name `structure` passes
 * untouched, so a record written before the field existed saves as it
 * always did. The publish check (publish-contracts.js) does not read it and
 * is no stricter or looser for it. Any other type is left alone, whatever it
 * keeps under that name.
 *
 * Pure: it reads the fields and answers a sentence, or '' when all is well.
 */
import { FRAMEWORK_STRUCTURE_FIELD, FRAMEWORK_STRUCTURES } from './framework-shape.js';

/**
 * What is wrong with the `structure` a framework's save or create names, as
 * one sentence for the editor; '' when nothing is.
 *
 * @param {object} [fields] the fields sent
 * @returns {string}
 */
export function frameworkFieldProblem(fields = {}) {
  if (!Object.hasOwn(fields, FRAMEWORK_STRUCTURE_FIELD)) return '';
  const value = fields[FRAMEWORK_STRUCTURE_FIELD];
  if (value === null || FRAMEWORK_STRUCTURES.includes(value)) return '';
  return `${FRAMEWORK_STRUCTURE_FIELD} must be one of: ${FRAMEWORK_STRUCTURES.join(', ')}`;
}
