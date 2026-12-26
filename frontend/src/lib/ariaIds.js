/**
 * Lists of element ids, as `aria-describedby` and `aria-labelledby` take them
 * (ids with spaces between), joined into one list: no id twice, in the order
 * given, and nothing at all for an empty list, so the attribute is left off.
 *
 * Used where a component adds a line to what a control already names (the
 * shared admin field's hint, a role gate's reason) without dropping the rest.
 */
export function joinIds(...lists) {
  const ids = lists.flatMap((list) => String(list || '').split(/\s+/)).filter(Boolean);
  return [...new Set(ids)].join(' ') || undefined;
}
