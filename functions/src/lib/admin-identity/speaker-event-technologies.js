/**
 * speaker-event-technologies.js: the technologies a talk names. Split out of
 * speaker-event-rules.js, which re-exports the public names, so callers and
 * tests are unchanged.
 *
 * The check itself is shared (cms/technology-list.js): a program on the
 * Ambassador Page names technologies by the same rules, and the rules are
 * written once there. This file says when a talk's save runs the check.
 */
import {
  TECHNOLOGIES_MAX,
  TECHNOLOGY_MAX_CHARS,
  checkTechnologies,
} from '../cms/technology-list.js';

/**
 * The most entries one save may send in `technologies`, repeats included.
 * The shared limit (cms/technology-list.js), under the name a talk's callers
 * and tests already use.
 */
export const SPEAKER_EVENT_TECHNOLOGIES_MAX = TECHNOLOGIES_MAX;

/** The longest text one entry of `technologies` may be: the shared limit, under the talk's name. */
export const SPEAKER_EVENT_TECHNOLOGY_MAX_CHARS = TECHNOLOGY_MAX_CHARS;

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
