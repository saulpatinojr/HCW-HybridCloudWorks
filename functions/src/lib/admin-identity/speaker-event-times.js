/**
 * speaker-event-times.js: the hours a talk is given. A talk is stored as a
 * day (speaker-event-dates.js); these three say when on that day, as the
 * organizer writes it: a start, an end and the time zone they are in. The
 * Calendar works out the instant (wall-time.js).
 *
 * A save names the three together or none of them, so the start of one save
 * is never held against the end of another. An empty box is stored as null;
 * a talk with no start takes the whole day, as every talk did before this.
 */
import { DEFAULT_TIME_ZONE, timesProblem } from '../wall-time.js';

const FIELDS = ['startTime', 'endTime', 'timeZone'];
const isBlank = (value) => value === undefined || value === null || value === '';

/** Cleans the three in place: an error sentence, or null. */
export function cleanSpeakerEventTimes(out) {
  const sent = FIELDS.filter((key) => Object.hasOwn(out, key));
  if (sent.length === 0) return null;
  if (sent.length < FIELDS.length) return 'startTime, endTime and timeZone are saved together';
  const problem = timesProblem(out);
  if (problem) return problem;
  const timed = !isBlank(out.startTime);
  out.startTime = timed ? out.startTime : null;
  out.endTime = isBlank(out.endTime) ? null : out.endTime;
  // A zone with no time means nothing, so it is not kept.
  out.timeZone = timed ? out.timeZone || DEFAULT_TIME_ZONE : null;
  return null;
}
