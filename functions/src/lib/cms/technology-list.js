/**
 * technology-list.js: the technologies a record names, checked one way.
 *
 * A talk, and a program on the Ambassador Page, can each name technologies.
 * Both choose from the site's provider list, the same list a live piece's
 * `cloudProvider` is chosen from (normalizeProviderName,
 * content-update-validation.js), so every kind of record names a technology
 * the same way and a filter by technology can match across them.
 *
 * This file holds the rules of a save once. The talk's check
 * (admin-identity/speaker-event-technologies.js) and the program's
 * (ambassador/program-technologies.js) both call it; neither keeps a copy.
 * The check was the talk's own until a program gained the field (#1985).
 *
 * How a stored list is read back is in stored-technologies.js, a file of its
 * own because it must import nothing (it says why).
 */
import { STORED_PROVIDER_VALUES, normalizeProviderName } from './content-update-validation.js';

/**
 * The most entries one save may send in `technologies`, repeats included. A
 * record cannot keep more than the provider list holds, because repeats are
 * dropped; this only stops a very long list before it is read.
 */
export const TECHNOLOGIES_MAX = 20;

/**
 * The longest text one entry of `technologies` may be. Every name on the
 * provider list is far shorter; a longer entry is refused before it is read.
 */
export const TECHNOLOGY_MAX_CHARS = 40;

/**
 * One entry as the provider list stores it ('aws' becomes 'Aws'), or '' when
 * it is not on the list: not text, too long, or a name the list does not hold.
 */
const storedTechnology = (entry) =>
  typeof entry === 'string' && entry.length <= TECHNOLOGY_MAX_CHARS
    ? normalizeProviderName(entry)
    : '';

/**
 * The list a save sent, checked: `{ value }` with each technology once,
 * spelled as the provider list stores it, in the order sent, or `{ error }`
 * with the sentence to answer. A name that is not on the list refuses the
 * whole save; it is never dropped quietly. The sentence lists what is
 * allowed and never repeats what was sent.
 */
export function checkTechnologies(sent) {
  if (!Array.isArray(sent)) return { error: 'technologies must be a list' };
  if (sent.length > TECHNOLOGIES_MAX) {
    return { error: `technologies takes at most ${TECHNOLOGIES_MAX} entries` };
  }
  // Array.from, not `map`: `map` skips a gap in a list (`[ , 'Azure']`) and
  // would leave the gap in what is stored. Array.from reads a gap as an
  // entry that is not text, so the list is refused.
  const stored = Array.from(sent, storedTechnology);
  if (stored.includes('')) {
    const allowed = Object.values(STORED_PROVIDER_VALUES).join(', ');
    return { error: `technologies must each be one of: ${allowed}` };
  }
  return { value: [...new Set(stored)] };
}
