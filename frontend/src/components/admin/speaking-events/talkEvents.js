/**
 * A talk and its event (#2228). A talk on Speaking is the speaking side of an
 * event on the owner's private Events page; the link is kept on the event,
 * never on the talk, because a talk can be published and an event never is.
 * Only the owner (super_admin) can read or make events, so everything here is
 * used only when the person signed in is the owner.
 *
 * The routes are the Events page's (functions/src/lib/attend-events/):
 * GET for-talk/{talkId} lists the events that hold a talk, and POST makes the
 * event from the talk, or finds the one already made, so pressing twice is
 * safe.
 */
import { getJSON, postJSON, sendJSON } from '@/lib/api';
import { routeMissing, sentence } from '@/lib/adminWrite';
import { eventRoute, fieldsWith, forTalkRoute } from '@/pages/admin/events/eventsModel';

export const EVENT_MADE_NOTE =
  'Event made on the Events page with what this talk holds. Open it to add the trip, costs and who pays.';

export const TALK_NEEDS_DETAILS_NOTE =
  'This talk was made from an event on the Events page with only its name, date and place. Fill in its sessions and description here, then press Done.';

export const SERVER_NOT_UPDATED =
  'The server has not been updated for Events yet, so the event for this talk cannot be shown or made here. It works once the server deploy has run.';

export const EVENT_CHANGED =
  'This event was changed somewhere else, so nothing was saved. The box now shows it as it is stored; press Done again.';

/** The events that hold this talk. */
export async function loadTalkEvents(talkId) {
  const answer = await getJSON(forTalkRoute(talkId));
  return answer?.events || [];
}

/** Make the event for this talk, or find the one already made. Answers `{ created, event }`. */
export async function makeEventForTalk(talkId) {
  const answer = await postJSON(forTalkRoute(talkId), {});
  return { created: answer?.created === true, event: answer?.event ?? null };
}

/** Save `event` with this talk marked as filled in. Answers the saved event. */
export async function markTalkDone(event, talkId) {
  const talks = (event.talks || []).map((talk) =>
    talk.id === talkId ? { ...talk, needsDetails: false } : talk
  );
  const answer = await sendJSON(eventRoute(event.id), 'PUT', {
    fields: fieldsWith(event, { talks }),
    etag: event.etag,
  });
  return answer?.event ?? null;
}

/** This talk's own entry on an event, or null. */
export const talkEntry = (event, talkId) =>
  (event?.talks || []).find((talk) => talk.id === talkId) || null;

/**
 * What the talk form says after a NEW talk was saved and its event was made
 * (or not). The talk is saved either way; this sentence only says what
 * happened to its event.
 */
export function autoEventNotice(result, error) {
  if (error) {
    if (routeMissing(error)) {
      return 'The talk was saved. Its event was not made, because the server has not been updated for Events yet. Open the talk again after the server deploy and press Make its event.';
    }
    const why = sentence(error, 'the request failed').replace(/\.?$/, '.');
    return `The talk was saved, but its event could not be made: ${why} Open the talk again and press Make its event.`;
  }
  if (result?.created) return `The talk was saved. ${EVENT_MADE_NOTE}`;
  return 'The talk was saved. It already had an event on the Events page.';
}
