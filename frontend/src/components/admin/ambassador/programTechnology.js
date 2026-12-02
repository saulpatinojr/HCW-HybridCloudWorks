/**
 * The technologies a program hands to a list opened from one of its
 * applications (#1985).
 *
 * An application has two such lists: "Attach from Pages" on the checklist,
 * and "Pick a link" on its Links. Each is the shared record picker, which
 * can start its Technology filter on a name the form prefers. This file
 * says which names a program prefers, in order; the picker then starts on
 * the first of them that the chosen source names, and on "All technologies"
 * when it names none (lib/recordTechnology.js `startTechnology`).
 *
 *   The program names technologies   those, in the order the program stores
 *   (its Technologies tick boxes)    them. Nothing else is tried: if no
 *                                    source uses any of them, the list
 *                                    starts on "All technologies".
 *   The program names none           its `provider` (the organisation that
 *                                    runs it), as before this field
 *                                    existed. That only ever matches when
 *                                    the organisation's name is also a
 *                                    technology a source uses, so most
 *                                    programs start on "All technologies".
 *
 * A program read from a server older than the field has no `technologies`
 * at all. That is read as "names none", so such a program behaves exactly
 * as it did before.
 *
 * WHY THE PROVIDER IS KEPT FOR A PROGRAM THAT NAMES NONE. Dropping it would
 * take a working start away from a program whose boxes have not been ticked
 * yet. It is not added after a program's own technologies, because the
 * owner's ticks say what the program is about and the organisation's name
 * should not override them.
 */

/** The names in a stored list that are text with something in them, in the stored order. */
const namesIn = (list) =>
  (Array.isArray(list) ? list : []).filter((name) => typeof name === 'string' && name.trim());

/**
 * @param {object|null|undefined} program a program as the Page holds it; none when it is gone
 * @returns {string[]} the technologies to start a picker's filter on, in order of preference; empty for none
 */
export function pickerTechnologies(program) {
  const named = namesIn(program?.technologies);
  return named.length > 0 ? named : namesIn([program?.provider]);
}
