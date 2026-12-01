/**
 * What a box of a form holds after a pick (#1984).
 *
 * Some forms fill several boxes from one picked record: a newsletter block
 * takes a live piece's title, link and summary; the study guide form takes a
 * certification's exam code and title. The record does not always have
 * something for every box (a piece with no summary, a certification with no
 * exam code, or a server too old to send the field). This is the one rule
 * for such a box, so every form answers it the same way:
 *
 *   - The record has something for the box: the box takes it.
 *   - The record has nothing, and the box still holds exactly what an
 *     earlier pick wrote: the box is emptied. Those words belong to the
 *     record picked before, and would otherwise sit beside this one's.
 *   - The record has nothing, and the box holds anything else: it is left as
 *     it is. That is the owner's own typing, and a pick never throws it away
 *     for nothing.
 *
 * The form keeps a note of what the last pick wrote in each box (`wrote`),
 * beside the box's value, and hands both here.
 *
 * @param {string} now what the box holds
 * @param {string} wrote what the last pick wrote in it, '' when no pick has
 * @param {string} picked what this pick has for it, '' when it has nothing
 * @returns {string} what the box holds after the pick, always text
 */
export function textAfterPick(now, wrote, picked) {
  if (picked) return String(picked);
  const held = String(now ?? '');
  return wrote && held === wrote ? '' : held;
}
