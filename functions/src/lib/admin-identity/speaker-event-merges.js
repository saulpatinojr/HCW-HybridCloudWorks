/**
 * speaker-event-merges.js: the two lists a talk keeps about other entries
 * for the same event, so a duplicate is asked about once and not again.
 *
 * `mergedFrom`: the entries this talk stands for. Each names where the other
 * entry came from (`community-days`, the outside directory, or `talk`, one of
 * the owner's own entries that was deleted after its details were kept), its
 * id there, and its title and address as they were, so the page can say what
 * was merged. Future Events hides a directory event a talk stands for.
 *
 * `notDuplicateOf`: the entries the owner said are different events, as
 * `<source>:<id>`.
 *
 * Neither is published: the public snapshot has its own list of fields
 * (snapshots-speaker-event.js) and these are not on it.
 */
import { isHttpUrl } from './speaker-event-lists.js';

export const MERGE_SOURCES = Object.freeze(['community-days', 'talk']);
export const MERGED_FROM_MAX = 20;
export const NOT_DUPLICATE_MAX = 200;
const ID_MAX = 200;
const TITLE_MAX = 300;
const URL_MAX = 2048;

const isId = (value) => typeof value === 'string' && value.trim() !== '' && value.length <= ID_MAX;
const isMergeSource = (value) => MERGE_SOURCES.includes(value);

/** One entry of `mergedFrom`, built field by field, or null when it is not one. */
function mergedEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (!isMergeSource(entry.source) || !isId(entry.id)) return null;
  const url = isHttpUrl(entry.url) && entry.url.trim().length <= URL_MAX ? entry.url.trim() : null;
  return {
    source: entry.source,
    id: entry.id.trim(),
    title: typeof entry.title === 'string' ? entry.title.trim().slice(0, TITLE_MAX) : '',
    url,
  };
}

/** A `<source>:<id>` key, or null when it is not one. */
function duplicateKey(value) {
  if (typeof value !== 'string') return null;
  const at = value.indexOf(':');
  const id = value.slice(at + 1).trim();
  return at > 0 && isMergeSource(value.slice(0, at)) && isId(id) ? `${value.slice(0, at)}:${id}` : null;
}

/** Each key's list: how an entry is read, what makes two the same, and the most kept. */
const LISTS = {
  mergedFrom: { read: mergedEntry, keyOf: (entry) => `${entry.source}:${entry.id}`, max: MERGED_FROM_MAX },
  notDuplicateOf: { read: duplicateKey, keyOf: (key) => key, max: NOT_DUPLICATE_MAX },
};

/**
 * Clean both lists in place. An entry that cannot be read is refused, not
 * dropped: losing one quietly would bring a merged duplicate back. null
 * clears a list. The sentence never repeats what was sent.
 */
export function cleanSpeakerEventMerges(out) {
  for (const [field, { read, keyOf, max }] of Object.entries(LISTS)) {
    if (!Object.hasOwn(out, field)) continue;
    const sent = out[field] ?? [];
    if (!Array.isArray(sent)) return `${field} must be a list`;
    if (sent.length > max) return `${field} takes at most ${max} entries`;
    const kept = new Map();
    for (const value of sent) {
      const entry = read(value);
      if (!entry) return `${field} holds an entry that cannot be read`;
      kept.set(keyOf(entry), entry);
    }
    out[field] = [...kept.values()];
  }
  return null;
}
