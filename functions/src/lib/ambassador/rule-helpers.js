/**
 * rule-helpers.js: two small helpers for the field rules in validate.js.
 *
 * They live here, and not in validate.js, so that file does not grow: it
 * holds the rules for every field of three kinds of record and is already
 * long. This file imports nothing.
 */

/**
 * A check written in another file, as a rule. The check answers `{ value }`
 * or `{ error }`; the rule answers the value, or refuses with the check's own
 * sentence. That sentence is sent to the caller as it is, so it must be one
 * the check's file wrote, never text taken from the request.
 *
 * @param {(value: unknown) => { value?: unknown, error?: string }} check
 * @param {(message: string) => never} refuse the validator's own refusal
 */
export const checkedBy = (check, refuse) => (value) => {
  const checked = check(value);
  return checked.error ? refuse(checked.error) : checked.value;
};

/**
 * The cleaned fields without any whose value is `undefined`. The store reads
 * an `undefined` in an update as "delete this field", so no update built
 * from a request carries one.
 */
export function withoutUnsent(cleaned) {
  return Object.fromEntries(Object.entries(cleaned).filter(([, value]) => value !== undefined));
}
