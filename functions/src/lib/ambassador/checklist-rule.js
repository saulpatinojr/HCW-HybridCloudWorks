/**
 * checklist-rule.js: the rule for a program's `checklist` field.
 *
 * A checklist is the list of steps a program asks for, each marked done or
 * still open: `[{ id, label, done }]`. It is a plain list the owner ticks by
 * hand on Settings. It is separate from `requirements`, which are counted
 * from evidence, and it changes no score and no state.
 *
 * The rule lives here, and not in validate.js, so that file does not grow.
 * validate.js wires it in with `checkedBy` (rule-helpers.js), so the
 * sentences below are sent to the caller as they are. Each is written here;
 * none is text taken from the request.
 */
import { isBlank, isRecord, str } from './fields.js';

/** The most items one checklist holds. */
export const CHECKLIST_MAX = 50;

/** The most characters one label holds. */
export const LABEL_MAX = 200;

/** One item as sent, trimmed; `done` is true only when it was sent as true. */
const readItem = (item) => ({
  id: str(item.id, 80),
  label: str(item.label, LABEL_MAX + 1),
  done: item.done === true,
});

/** The items, each one sent without an id given the first `item-<n>` not in use. */
function withIds(items) {
  const used = new Set(items.map((item) => item.id));
  let n = 0;
  return items.map((item) => {
    if (item.id) return item;
    do n += 1;
    while (used.has(`item-${n}`));
    return { ...item, id: `item-${n}` };
  });
}

/** The first thing wrong with the items, as a sentence, or null. */
function problemIn(items) {
  const seen = new Set();
  for (const [index, { id, label }] of items.entries()) {
    if (!label) return `checklist[${index}].label is required`;
    if (label.length > LABEL_MAX) {
      return `checklist[${index}].label must be at most ${LABEL_MAX} characters`;
    }
    if (id && seen.has(id)) return `checklist[${index}].id repeats an earlier one`;
    seen.add(id);
  }
  return null;
}

/**
 * `checklist` as a program save sent it, checked: `{ value }` or `{ error }`.
 * Null, or an empty value, clears it. A list or a label that is too long is
 * refused, not cut, so a save never loses text without saying so.
 */
export function checkChecklist(sent) {
  if (isBlank(sent)) return { value: [] };
  if (!Array.isArray(sent)) return { error: 'checklist must be an array' };
  if (sent.length > CHECKLIST_MAX) {
    return { error: `checklist must hold at most ${CHECKLIST_MAX} items` };
  }
  const odd = sent.findIndex((item) => !isRecord(item));
  if (odd !== -1) return { error: `checklist[${odd}] must be an object` };
  const items = sent.map(readItem);
  const error = problemIn(items);
  return error ? { error } : { value: withIds(items) };
}
