/**
 * When and where a record's exam is, as the form holds it, as a save sends it
 * and as the page says it (#2436). The server's rules are
 * functions/src/lib/cert-tracker/exam-details.js.
 *
 * A time is the test center's own, in the zone picked beside it. The Calendar,
 * the calendar file and the Telegram message work out what it is for you.
 */
import { DEFAULT_TIME_ZONE, hoursWords, timedSpan } from '@/lib/wallTime';

const text = (value) => (typeof value === 'string' ? value : '');

export const emptyExam = () => ({
  startTime: '',
  endTime: '',
  timeZone: DEFAULT_TIME_ZONE,
  place: '',
  onOutlook: false,
});

/** A stored record's exam details as the form holds them. */
export function examForm(stored) {
  const exam = stored || {};
  return {
    startTime: text(exam.startTime),
    endTime: text(exam.endTime),
    timeZone: text(exam.timeZone) || DEFAULT_TIME_ZONE,
    place: text(exam.place),
    onOutlook: exam.onOutlook === true,
  };
}

/** The details as sent. With no start there is no zone to name, so none is. */
export function examPayload({ exam }) {
  const { startTime, endTime, timeZone, place, onOutlook } = exam;
  return {
    startTime,
    endTime,
    timeZone: startTime ? timeZone : '',
    place: place.trim(),
    onOutlook,
  };
}

/** "9:00 AM to 11:00 AM Central", or '' for an exam with only a day. */
export const examHours = (exam) => hoursWords(exam || {});

/** An exam's part of its row in the calendar file: its UTC day and time, how long it takes, and where it is. */
export function examIcsPart(record) {
  const { place, ...hours } = examForm(record.exam);
  const note = place ? { note: `Where: ${place}` } : {};
  const span = timedSpan({ ...hours, day: record.dates?.examDate });
  if (!span) return note;
  return {
    ...note,
    dueDate: span.start.slice(0, 10),
    dueTime: span.start.slice(11, 16),
    minutes: (Date.parse(span.end) - Date.parse(span.start)) / 60_000,
  };
}
