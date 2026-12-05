/**
 * speaker-event-versions.js: a talk save that names the version it was made
 * from (#2016). Split out of speaker-events.js so each file stays small.
 */
import { isLostWriteRace } from '../cosmos-precondition.js';
import { parseIfMatch, satisfiesIfMatch } from '../platform-setting-versions.js';

/** True when the store refused a write because the record is gone (404). */
export const isGone = (error) => error?.code === 404 || error?.statusCode === 404;

/**
 * A save that names the version of the talk it was made from (#2016): the
 * talk form sends the `_etag` of the record it opened (`ifMatch` in the body,
 * or an If-Match header), or `createOnly: true` when it opened a talk that
 * was not stored yet. Then the save is written only if the stored record is
 * still that version (or still missing), so empty boxes on a form opened
 * before another tab or a sync saved the talk never replace what was saved.
 * Answers the same shape as writeSpeakerEvent, with `outcome: 'changed'` and
 * nothing written when the talk is no longer the version the form opened.
 */
export async function writeGuardedSpeakerEvent(store, { docId, payload, merge, created, tags }) {
  try {
    if (!tags) {
      await store.createDoc('speakerevents', { id: docId, ...payload, ...created });
      return { existing: null, isNew: true };
    }
    const existing = await store.readDoc('speakerevents', docId, docId);
    if (!satisfiesIfMatch(tags, existing)) return { existing, isNew: false, outcome: 'changed' };
    if (merge === false) {
      await store.replaceDocIfMatch('speakerevents', { id: docId, ...payload, ...created, _etag: existing._etag });
    } else {
      await store.patchDoc('speakerevents', docId, payload, { ifMatch: existing._etag });
    }
    return { existing, isNew: false };
  } catch (error) {
    // Created (409), changed (412) or deleted (404) since the form opened it.
    if (isLostWriteRace(error) || isGone(error)) {
      return { existing: null, isNew: false, outcome: 'changed' };
    }
    throw error;
  }
}

/** The entity-tags in an If-Match value that are quoted, as a stored `_etag` is; null for none. */
function quotedTags(value) {
  const tags = (parseIfMatch(typeof value === 'string' ? value : null) || []).filter(
    (tag) => tag.length > 2 && tag.startsWith('"') && tag.endsWith('"')
  );
  return tags.length ? tags : null;
}

/**
 * The version a save names: `{ tags }` from an If-Match header or the body's
 * `ifMatch` (a header that is sent wins, even `*`, and the body is then not
 * read), `{ tags: null }` for `createOnly: true`, or null
 * when the save names no version and is written as before. Only a quoted
 * entity-tag names a version (a stored `_etag` is always one); `*` names no
 * particular version, so it is read as no version at all, as the Ambassador
 * applications route reads it.
 */
export function namedVersion(request, body) {
  const header = request.headers?.get?.('if-match');
  const sent = typeof header === 'string' && header.trim() ? header : body.ifMatch;
  const tags = quotedTags(sent);
  if (tags) return { tags };
  if (body.createOnly === true) return { tags: null };
  return null;
}

