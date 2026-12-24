/**
 * How a document's reading fills a form (2026-12-24), written once for every
 * form that is filled this way. A reading writes a box only when
 *
 *   - the box is empty, or
 *   - the box still holds exactly what an earlier reading of the SAME
 *     document wrote (so "read again" can correct its own answer).
 *
 * It never replaces what the owner typed, and it never replaces what another
 * document filled. A box the reading has nothing for is left alone. Nothing
 * here saves: the form's own Save keeps what the owner accepts.
 *
 * No React; scanFill.test.js pins it.
 */

const text = (value) => String(value ?? '');
const isBlank = (value) => text(value).trim() === '';

/**
 * @param {Record<string, string>} boxes each box's text as the form holds it now
 * @param {Record<string, { text: string, from: string }>} wrote what earlier readings wrote
 * @param {Record<string, string>} found what this reading has for each box ('' for nothing)
 * @param {string} from the document read (its reference key)
 * @returns {{ patch: Record<string, string>, wrote: object, filled: string[], kept: string[] }}
 *   `patch` holds only the boxes to write; `filled` and `kept` name boxes, in `found`'s order
 */
export function fillBoxes(boxes, wrote, found, from) {
  const patch = {};
  const nextWrote = { ...wrote };
  const filled = [];
  const kept = [];
  for (const [name, value] of Object.entries(found)) {
    if (isBlank(value)) continue;
    const now = text(boxes[name]);
    const mine = wrote[name]?.from === from && wrote[name].text === now;
    if (isBlank(now) || mine) {
      patch[name] = text(value);
      nextWrote[name] = { text: text(value), from };
      filled.push(name);
    } else {
      kept.push(name);
    }
  }
  return { patch, wrote: nextWrote, filled, kept };
}

/** The sentence a file's row shows after a reading: what it filled and what it left. */
export function fillWords(filled, kept) {
  const first = filled.length
    ? `Filled from this document: ${filled.join(', ')}.`
    : 'Nothing new was filled from this document.';
  return kept.length ? `${first} Already filled, left as it was: ${kept.join(', ')}.` : first;
}
