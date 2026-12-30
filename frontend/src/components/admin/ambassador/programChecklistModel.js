/**
 * A program's checklist: the steps it asks for, each ticked by hand. The
 * rules the card, the details dialog and the Settings editor share.
 *
 * The server's rule is functions/src/lib/ambassador/checklist-rule.js. A
 * program from a server older than the field has no `checklist`; it reads as
 * none here, so nothing is drawn for it.
 */

/** The stored items as `{ id, label, done }`; none for a value that is not a list. */
export function checklistOf(program) {
  return (Array.isArray(program?.checklist) ? program.checklist : [])
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      id: String(item.id || ''),
      label: String(item.label || ''),
      done: item.done === true,
    }));
}

/** How many items are done, of how many. */
export function checklistProgress(items) {
  return { done: items.filter((item) => item.done).length, total: items.length };
}

/**
 * The `checklist` part of a save: the whole list, and only when it differs
 * from the one the program was opened with. Left out otherwise, because a
 * server from before the field refuses a save that names it
 * (lib/technologies.js explains the same rule). `{ error }` names the first
 * item with no label.
 */
export function checklistChange(form, opened) {
  const items = checklistOf(form).map((item) => ({ ...item, label: item.label.trim() }));
  if (JSON.stringify(items) === JSON.stringify(checklistOf(opened))) return { value: {} };
  const blank = items.findIndex((item) => !item.label);
  if (blank !== -1) return { error: `Checklist item ${blank + 1} needs a label.` };
  return { value: { checklist: items } };
}
