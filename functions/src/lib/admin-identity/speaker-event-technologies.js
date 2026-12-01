/**
 * speaker-event-technologies.js: the technologies a talk names. Split out of
 * speaker-event-rules.js, which re-exports the public names, so callers and
 * tests are unchanged.
 */
import { STORED_PROVIDER_VALUES, normalizeProviderName } from '../cms/content-update-validation.js';

/**
 * The most entries one save may send in `technologies`, repeats included. A
 * talk cannot keep more than the provider list holds, because repeats are
 * dropped; this only stops a very long list before it is read.
 */
export const SPEAKER_EVENT_TECHNOLOGIES_MAX = 20;

/**
 * The longest text one entry of `technologies` may be. Every name on the
 * provider list is far shorter; a longer entry is refused before it is read.
 */
export const SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS = 40;

/**
 * One entry as the provider list stores it ('aws' becomes 'Aws'), or '' when
 * it is not on the list: not text, too long, or a name the list does not hold.
 */
const storedTechnology = (entry) =>
  typeof entry === 'string' && entry.length <= SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS
    ? normalizeProviderName(entry)
    : '';

/** The list sent, checked: `{ value }` with each technology once, in the order sent, or `{ error }`. */
function checkTechnologies(sent) {
  if (!Array.isArray(sent)) return { error: 'technologies must be a list' };
  if (sent.length > SPEAKER_EVENT_TECHNOLOGIES_MAX) {
    return { error: `technologies takes at most ${SPEAKER_EVENT_TECHNOLOGIES_MAX} entries` };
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

/**
 * `technologies`: the technologies a talk is about, each one from the site's
 * provider list. It is the same list a live piece's `cloudProvider` is chosen
 * from (normalizeProviderName, cms/content-update-validation.js), so a talk
 * and a piece name a technology the same way. A save that does not send the
 * field adds nothing here, so a merge (the default) leaves the stored list
 * alone; a whole replace (`merge: false`) replaces the record, this field
 * included. A sync (`fromSync`) never writes it on a stored talk. null
 * clears it.
 *
 * A key that is there with the value `undefined` was already taken out by
 * validateSpeakerEventData, as for every field, and so counts as not sent.
 */
export function cleanSpeakerEventTechnologies(out) {
  if (!Object.hasOwn(out, 'technologies')) return null;
  const checked = checkTechnologies(out.technologies ?? []);
  if (checked.error) return checked.error;
  out.technologies = checked.value;
  return null;
}
