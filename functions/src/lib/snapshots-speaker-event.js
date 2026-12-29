/**
 * snapshots-speaker-event.js: what the public list of talks publishes of one
 * talk. Moved out of snapshots-publish.js, which calls it; the rule for
 * which status is public is in admin-identity/speaker-event-statuses.js, and
 * a talk's sessions are in snapshots-speaker-sessions.js.
 */
import { isPublicTalk } from './admin-identity/speaker-event-statuses.js';
import { sanitizeSessions, withheldASession } from './snapshots-speaker-sessions.js';
import {
  compactObject,
  getFirst,
  sanitizeImageValue,
  serializeValue,
} from './snapshots-values.js';

/**
 * The speaker-events equivalent, and the reason it now exists.
 *
 * `SANITIZERS` had a `certifications` entry and no `speakerevents` one, so raw
 * rows were written wholesale into `_snapshots/speakerevents` and served
 * anonymously by `GET public/snapshots/speakerevents` (T-201). Two
 * things leaked:
 *
 *  - **Every admin's email address.** `upsertSpeakerEvent` stamps `createdBy`
 *    and `updatedBy` with `actor(user)`, which resolves to the admin's email.
 *    Both names are in `INTERNAL_FIELDS`, but `stripInternalFields` operates on
 *    the snapshot wrapper and never descends into `items[]`, so it never
 *    reached them.
 *  - **Hidden events.** `display: false` was filtered only client-side, in
 *    `CustomSessionizeWidget.jsx:451`, which is not a filter at all for anyone
 *    reading the endpoint directly.
 *
 * The allowlist below is positive, not a denylist, and that is the point. It
 * is a second list, separate from the one the save route checks
 * (`SPEAKER_EVENT_FIELDS` in admin-identity/speaker-event-rules.js, the fields
 * an editor may store). A field added to that write list is stored and is
 * still not published, because publishing reads this list and no other; the
 * talk's `technologies` is one such field. Only the fields the widget
 * actually renders are listed — derived from `mergeWithFirestore` and the
 * manual-entry path in `CustomSessionizeWidget.jsx`.
 *
 * Adding a field here publishes it to anonymous callers. That should be a
 * deliberate act, which is why the list is enumerated rather than computed.
 */
export function sanitizeSpeakerEvent(doc) {
  const sessionizeId = getFirst(doc, ['sessionizeId', 'sessionize_id', 'eventId']);
  const display = getFirst(doc, ['display', 'Display']);

  // A Sessionize-backed row the editor has unticked publishes a TOMBSTONE —
  // its join key and `display: false` and nothing else — so the public widget
  // can hide the event Sessionize still lists (ADR 0033, Spotlight slice).
  // Before this the widget rendered the Sessionize entry regardless, because
  // the row it would have matched had been dropped from the snapshot.
  //
  // A talk ticked for display whose own status is idea, proposed, declined or not_going
  // (heldBackByStatus) is hidden the same way and for the same reason: the
  // same marker when it has a join key, and nothing at all when it has none.
  // Its name, date, description and sessions are never published.
  const hidden = display === false || heldBackByStatus(doc);
  if (hidden && sessionizeId !== undefined) {
    return { id: doc.id, sessionizeId, display: false };
  }

  // Not `!== false`: a document with no `display` field is not published.
  // Failing closed matters more than showing an event whose author forgot the
  // flag, and it matches how sanitizeCertification treats the same field.
  if (display !== true || hidden) return null;

  const storedSessions = getFirst(doc, ['sessions']);

  return compactObject({
    id: doc.id,
    name: getFirst(doc, ['name', 'Name', 'title', 'Title']),
    date: getFirst(doc, ['date', 'Date']),
    // When on that day it is given, so a visitor's own calendar gets the hour.
    startTime: getFirst(doc, ['startTime']),
    endTime: getFirst(doc, ['endTime']),
    timeZone: getFirst(doc, ['timeZone']),
    location: getFirst(doc, ['location', 'Location']),
    location_coords: serializeValue(getFirst(doc, ['location_coords', 'locationCoords'])),
    description: getFirst(doc, ['description', 'Description']),
    eventUrl: getFirst(doc, ['eventUrl', 'event_url', 'website', 'Website']),
    // The talk's own slides link is left out when one of its sessions was
    // withheld (withheldASession says why).
    presentationUrl: withheldASession(storedSessions)
      ? undefined
      : getFirst(doc, ['presentationUrl', 'presentation_url']),
    image: sanitizeImageValue(getFirst(doc, ['image', 'Image'])),
    eventImageUrl: sanitizeImageValue(getFirst(doc, ['eventImageUrl', 'event_image_url'])),
    // The image-mirror trigger's copies (private blob, served through the
    // media route). Written server-side only — upsertSpeakerEvent's allowlist
    // refuses the key — so a mirrored image is always one the trigger made.
    images: sanitizeImageValue(getFirst(doc, ['images', 'Images'])),
    // The hub's status and sessions (ADR 0033 §4): a delivered session's
    // slides and recording are what the public page links.
    status: getFirst(doc, ['status']),
    sessions: sanitizeSessions(storedSessions),
    // The join key the widget matches Sessionize entries on. Not sensitive —
    // Sessionize ids are public — and omitting it would break the merge.
    sessionizeId,
    display: true,
  });
}

/**
 * True for a talk that is ticked for display but whose own status is idea,
 * proposed, declined or not_going, so it is kept out of the public list. A talk with no
 * status, or accepted or delivered, is never held back by this.
 */
export function heldBackByStatus(doc) {
  return getFirst(doc, ['display', 'Display']) === true && !isPublicTalk({ status: getFirst(doc, ['status']) });
}
