/**
 * wall-time.js: a time as a person writes it ("10:30 in Austin on the 17th")
 * and the instant it is. A talk and an exam are stored as a day, a start, an
 * end and a time zone, never as an instant: that is what the organizer sends,
 * and it stays right when the clocks change. The Calendar works out the
 * instant each time it reads one.
 *
 * The server's copy is functions/src/lib/wall-time.js; wallTime.test.js holds
 * the two to the same answers.
 */

/** The zone used when a time was saved with none: the owner's own. */
export const DEFAULT_TIME_ZONE = 'America/Chicago';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** True for a 24-hour `HH:MM`. */
export const isTime = (value) => typeof value === 'string' && TIME.test(value);

/** True for a time zone name this runtime knows, such as `America/Chicago`. */
export function isTimeZone(value) {
  if (typeof value !== 'string' || !value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** What the clock on the wall in `timeZone` shows at `ms`, as if it were UTC. */
function wallClock(ms, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(new Date(ms))
      .map(({ type, value }) => [type, Number(value)])
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

/**
 * The instant at which the clock in `timeZone` shows `time` on `day`, as an
 * ISO string, or null when any part cannot be read. A time the clocks skip in
 * spring is read as an hour earlier.
 */
export function instantOf(day, time, timeZone = DEFAULT_TIME_ZONE) {
  if (typeof day !== 'string' || !DAY.test(day) || !isTime(time)) return null;
  const zone = isTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
  const asUtc = Date.parse(`${day}T${time}:00.000Z`);
  if (Number.isNaN(asUtc)) return null;
  // The offset is asked for twice: the first answer is the offset at a moment
  // up to a day away, which differs from the right one beside a clock change.
  const before = asUtc - (wallClock(asUtc, zone) - asUtc);
  const settled = asUtc - (wallClock(before, zone) - before);
  return new Date(settled).toISOString();
}

/**
 * A day with a start and an end as `{ start, end }` instants, or null when it
 * has no start. An end that is missing, or not after the start, is an hour
 * after it, so nothing is ever drawn as taking no time.
 */
export function timedSpan({ day, startTime, endTime, timeZone }) {
  const start = instantOf(day, startTime, timeZone);
  if (!start) return null;
  const end = instantOf(day, endTime, timeZone);
  const hourLater = new Date(Date.parse(start) + 60 * 60 * 1000).toISOString();
  return { start, end: end && Date.parse(end) > Date.parse(start) ? end : hourLater };
}

/**
 * What is wrong with a start, an end and a zone taken together, as a sentence,
 * or null. Each may be empty (null or ''); an end needs a start.
 */
export function timesProblem({ startTime, endTime, timeZone }) {
  const given = (value) => value !== undefined && value !== null && value !== '';
  if (given(startTime) && !isTime(startTime))
    return 'The start must be a time written HH:MM (24-hour).';
  if (given(endTime) && !isTime(endTime)) return 'The end must be a time written HH:MM (24-hour).';
  if (given(endTime) && !given(startTime)) return 'An end time needs a start time.';
  if (given(endTime) && endTime <= startTime) return 'The end must be after the start.';
  if (given(timeZone) && !isTimeZone(timeZone)) return 'That time zone is not one this site knows.';
  return null;
}

/** The zones offered in a form, the owner's own first. */
export const ZONE_CHOICES = Object.freeze([
  { id: 'America/Chicago', label: 'Central' },
  { id: 'America/New_York', label: 'Eastern' },
  { id: 'America/Denver', label: 'Mountain' },
  { id: 'America/Phoenix', label: 'Arizona' },
  { id: 'America/Los_Angeles', label: 'Pacific' },
  { id: 'America/Sao_Paulo', label: 'São Paulo' },
  { id: 'Europe/London', label: 'London' },
  { id: 'Europe/Paris', label: 'Central Europe' },
  { id: 'Asia/Dubai', label: 'Dubai' },
  { id: 'Asia/Kolkata', label: 'India' },
  { id: 'Asia/Singapore', label: 'Singapore' },
  { id: 'Asia/Tokyo', label: 'Tokyo' },
  { id: 'Australia/Sydney', label: 'Sydney' },
  { id: 'UTC', label: 'UTC' },
]);

/** A zone in words: the form's own word for it, else its city. */
export const zoneLabel = (zone) =>
  ZONE_CHOICES.find(({ id }) => id === zone)?.label ||
  String(zone || '')
    .split('/')
    .pop()
    .replace(/_/g, ' ');

/** "10:30 AM" from a 24-hour `HH:MM`, or ''. */
export function clockWords(time) {
  if (!isTime(time)) return '';
  const [hour, minute] = time.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** "10:30 AM to 11:15 AM Central" for a talk or an exam, or '' when it has no start. */
export function hoursWords({ startTime, endTime, timeZone } = {}) {
  const start = clockWords(startTime);
  if (!start) return '';
  const end = clockWords(endTime);
  return `${end ? `${start} to ${end}` : start} ${zoneLabel(timeZone || DEFAULT_TIME_ZONE)}`;
}
