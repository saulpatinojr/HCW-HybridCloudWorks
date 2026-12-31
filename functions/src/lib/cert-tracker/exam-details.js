/**
 * cert-tracker/exam-details.js: when and where a record's exam is (#2436):
 * its hours, their time zone, its place, and whether it also goes to the
 * owner's Outlook calendar. The day stays in `dates.examDate`.
 *
 * A time is kept as it was booked, in the test center's own zone, never as an
 * instant (lib/wall-time.js), so it stays right when the clocks change. The
 * Calendar, the calendar file and the Telegram rows each work out the instant
 * from here, so they cannot disagree.
 *
 * `planId` names the exam on the Dates tab of Certifications that this record
 * took over (carry-over.js). Only that action writes it. The Calendar then
 * shows the exam once, from the tracker. `earlierPlanIds` names the ones it
 * took over before, for exams that were retaken, so they never come back.
 */
import { DEFAULT_TIME_ZONE, instantOf, timedSpan, timesProblem } from '../wall-time.js';
import { fail, missing, onlyKnown, plainText, same } from './checks.js';
import { LIMITS } from './lists.js';

/** What a record holds with nothing filled in, and the shape every answer has. */
export const NO_EXAM = Object.freeze({ startTime: '', endTime: '', timeZone: '', place: '', onOutlook: false, planId: null, earlierPlanIds: Object.freeze([]) });

const FIELDS = Object.freeze(Object.keys(NO_EXAM));

const textIn = (value) => (typeof value === 'string' ? value : '');

/** A stored record's exam details, every field there: a record from before them has none. */
export function storedExam(record) {
  const exam = record?.exam ?? {};
  return {
    startTime: textIn(exam.startTime),
    endTime: textIn(exam.endTime),
    timeZone: textIn(exam.timeZone),
    place: textIn(exam.place),
    onOutlook: exam.onOutlook === true,
    planId: textIn(exam.planId) || null,
    earlierPlanIds: (Array.isArray(exam.earlierPlanIds) ? exam.earlierPlanIds : []).filter((id) => textIn(id) !== ''),
  };
}

/** The hours checked together: none at all, or a start with its zone and perhaps an end. */
export function hoursOf(value, examDate) {
  const problem = timesProblem(value);
  if (problem) fail(problem);
  if (missing(value.startTime)) return { startTime: '', endTime: '', timeZone: '' };
  if (!examDate) fail('An exam time needs an exam day.');
  return {
    startTime: value.startTime,
    endTime: value.endTime || '',
    timeZone: value.timeZone || DEFAULT_TIME_ZONE,
  };
}

/**
 * The details a save sends. One that leaves them out keeps the stored ones, so
 * a page that was open since before they existed clears nothing. Without an
 * exam day its hours mean nothing, so they go with the day.
 */
export function examOf(value, { current = null, examDate }) {
  const stored = storedExam(current);
  if (value === undefined) return examDate ? stored : { ...stored, startTime: '', endTime: '', timeZone: '' };
  const sent = value ?? {};
  onlyKnown(sent, FIELDS, 'The exam');
  if (['planId', 'earlierPlanIds'].some((key) => sent[key] !== undefined && !same(sent[key], stored[key]))) {
    fail('Which exam on the Dates tab this record took over is set only by Move it here, so nothing was saved.');
  }
  if (sent.onOutlook !== undefined && typeof sent.onOutlook !== 'boolean') fail('Outlook must be ticked or not.');
  return {
    ...hoursOf(sent, examDate),
    place: plainText(sent.place, 'Where', LIMITS.place),
    onOutlook: sent.onOutlook === true,
    planId: stored.planId,
    earlierPlanIds: stored.earlierPlanIds,
  };
}

/** The exam as `{ start, end }` instants, or null when it has a day and no hours. */
export function examSpan(record) {
  return timedSpan({ ...storedExam(record), day: record?.dates?.examDate });
}

// ── the Telegram row ──────────────────────────────────────────────────────

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** The hour, in UTC, the daily check says reminders at (functions/schedulers.js `sendReminders`). */
export const CHECK_HOUR_UTC = 13;
/** A reminder that comes later than this before the start is of no use, so the day before is used instead. */
const NOTICE_MS = HOUR_MS;

/** The day of the last daily check that is at least an hour before `start`. */
function lastCheckBefore(start) {
  const latest = Date.parse(start) - NOTICE_MS - CHECK_HOUR_UTC * HOUR_MS;
  return new Date(Math.floor(latest / DAY_MS) * DAY_MS).toISOString().slice(0, 10);
}

/** The words of `options` for an instant, on the clock of `timeZone`. */
const onClock = (iso, timeZone, options) => new Intl.DateTimeFormat('en-US', { timeZone, ...options }).format(new Date(iso));

const DAY_WORDS = Object.freeze({ month: 'short', day: 'numeric' });
const TIME_WORDS = Object.freeze({ hour: 'numeric', minute: '2-digit' });
const WITH_ZONE = Object.freeze({ ...TIME_WORDS, timeZoneName: 'short' });

/** "Feb 11, 9:00 AM PST (11:00 AM CST)": the test center's clock, then the owner's when it reads another time. */
function whenWords(start, timeZone) {
  const at = (zone, options) => onClock(start, zone, options);
  const there = at(timeZone, { ...DAY_WORDS, ...WITH_ZONE });
  const sameDay = at(timeZone, DAY_WORDS) === at(DEFAULT_TIME_ZONE, DAY_WORDS);
  if (sameDay && at(timeZone, TIME_WORDS) === at(DEFAULT_TIME_ZONE, TIME_WORDS)) return there;
  return `${there} (${at(DEFAULT_TIME_ZONE, sameDay ? WITH_ZONE : { ...DAY_WORDS, ...WITH_ZONE })})`;
}

/**
 * What the reminder of an exam with hours says, or null for one with only a
 * day. `due` is the day the last useful reminder goes out: the exam's own day,
 * or the day before when it starts before that morning's check.
 *
 * @returns {{ when: string, due: string } | null}
 */
export function examReminder(record) {
  const { startTime, timeZone } = storedExam(record);
  const start = instantOf(record?.dates?.examDate, startTime, timeZone);
  if (!start) return null;
  return { when: whenWords(start, timeZone || DEFAULT_TIME_ZONE), due: lastCheckBefore(start) };
}
