/**
 * The order of the rows on Speaking → Events to apply to, picked under Sort by.
 *
 * `event` puts the soonest event first and one with no date last. It is
 * sorted here, not taken as given: the saved events Community Days no longer
 * lists arrive in no order.
 *
 * `close` puts the call for speakers that closes soonest first, so what needs
 * answering is on top; then the calls with no closing date, which may still
 * be open; then the closed ones, latest first. A cancelled event is last with
 * those, because its call needs no answer.
 *
 * Rows that tie keep the order they came in.
 */
import { isDay } from './applyModel';

const LABELS = Object.freeze({ event: 'Event date', close: 'Call closing first' });
export const sortLabel = (sort) => LABELS[sort];

const byEventDay = (a, b) => {
  const [first, second] = [a.startDate, b.startDate].map((day) => (isDay(day) ? day : '9999'));
  return first.localeCompare(second);
};

const OPEN = 0;
const NO_DATE = 1;
const OVER = 2;

function callGroup({ callCloses, cancelled }, today) {
  if (cancelled) return OVER;
  if (!isDay(callCloses)) return NO_DATE;
  return callCloses >= today ? OPEN : OVER;
}

const byCallDay = (today) => (a, b) => {
  const group = callGroup(a, today);
  const apart = group - callGroup(b, today);
  if (apart !== 0 || group === NO_DATE) return apart;
  const days = (a.callCloses ?? '').localeCompare(b.callCloses ?? '');
  return group === OVER ? -days : days;
};

/** The rows in the order picked, as a new list. */
export function sortEvents(events, sort, today) {
  return [...events].sort(sort === 'close' ? byCallDay(today) : byEventDay);
}
