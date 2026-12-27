/**
 * What the readiness panel shows beyond the score, read from the server's
 * answer in ONE place.
 *
 * The server's answer is growing: the period it scored, a score on verified
 * evidence only, per requirement whether it is met on verified evidence
 * alone, and the hand-entered rows that name no requirement. The website is
 * live before the server that sends them, so every one of these is optional
 * here: each function answers "nothing to show" (null, '' or an empty list)
 * when its field is absent, and the panel then looks exactly as it did.
 *
 * The server's field names are written once, in FIELD below. If a name
 * changes on the server, change it there and nowhere else.
 */

/** The names the server's answer uses for the new fields. */
export const FIELD = Object.freeze({
  /** On the answer: the score counting verified evidence only, a number beside `score`. */
  verifiedScore: 'verifiedScore',
  /** On the answer: the hand-entered rows that count toward no requirement, `[{ id, title, date, reason }]`. */
  unfiled: 'unfiled',
  /** On each requirement: how much of its count is verified evidence. */
  verifiedCount: 'verifiedCount',
  /** On each requirement: true when it is met on verified evidence alone. */
  verifiedMet: 'verifiedMet',
  /** On the answer: how many more such rows exist than `unfiled` lists (it holds at most 100). */
  unfiledMore: 'unfiledMore',
  /** On each `unfiled` row: why it counts toward nothing (UNFILED_REASON). */
  unfiledReason: 'reason',
  /** On `period`: true when the server chose the period itself (the last twelve months). */
  periodIsDefault: 'default',
});

/** The values of an unfiled row's reason. */
export const UNFILED_REASON = Object.freeze({
  /** It names no requirement. */
  none: 'none',
  /** It names a requirement it cannot count toward in this program. */
  unknown: 'unknown',
});

const isDay = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/**
 * The period the server scored BY DEFAULT (the twelve months ending today),
 * as `{ start, end }`, or null.
 *
 * `askedPeriod` is what this page asked for (`''` for nothing). A period the
 * page asked for itself comes back in the answer too, and is not news, so it
 * is left out: only a period the server chose is said. The server marks that
 * with `default: true` on the period; a period that came back when the page
 * asked for none is read the same way. `null` means every date was read.
 *
 * The readiness panel does not use this: it prints the server's explanation,
 * which names the dates itself. It is for a place that shows counts without
 * that sentence (the Evidence tab's "Needs by program" guide).
 */
export function defaultScoredPeriod(readiness, askedPeriod) {
  const period = readiness?.period;
  if (!period || !isDay(period.start) || !isDay(period.end)) return null;
  const chosenByServer = askedPeriod === '' || period[FIELD.periodIsDefault] === true;
  return chosenByServer ? { start: period.start, end: period.end } : null;
}

/** "Scored on the last twelve months, 2025-12-18 to 2026-12-17", or '' when there is nothing to say. */
export function scoredPeriodText(readiness, askedPeriod) {
  const period = defaultScoredPeriod(readiness, askedPeriod);
  if (!period) return '';
  const year = period.start.slice(0, 4);
  if (period.start === `${year}-01-01` && period.end === `${year}-12-31`) {
    return `Scored on the calendar year ${year}`;
  }
  return `Scored on the last twelve months, ${period.start} to ${period.end}`;
}

/** The score on verified evidence only, or null when the server did not send one. */
export function verifiedScoreOf(readiness) {
  const value = readiness?.[FIELD.verifiedScore];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * The note under a requirement that is met only because of evidence nobody
 * has verified yet, or '' (not met, met on verified evidence, or a server
 * that does not say).
 */
export function unverifiedNote(requirement) {
  if (requirement?.met !== true || requirement[FIELD.verifiedMet] !== false) return '';
  const verified = requirement[FIELD.verifiedCount];
  const counted =
    typeof verified === 'number' && Number.isFinite(verified)
      ? ` Verified so far: ${verified} of ${requirement.minCount}.`
      : '';
  return `Met only with evidence that is not verified yet.${counted}`;
}

/** A row the page can link to: it has an id. */
const hasId = (row) => row?.id !== undefined && row?.id !== null;

/**
 * The rows entered by hand that count toward no requirement of the program,
 * as `{ id, title, date, reason }`; empty when none or not sent. The server
 * sends the newest first and at most a hundred (`unfiledMoreCount` says how
 * many it left out). `reason` is `none` (the row names no requirement) or
 * `unknown` (it names one it cannot count toward here); anything else, or
 * nothing, reads as `none`.
 */
export function unfiledRows(readiness) {
  const rows = readiness?.[FIELD.unfiled];
  if (!Array.isArray(rows)) return [];
  return rows.filter(hasId).map((row) => ({
    id: String(row.id),
    title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : 'Untitled',
    date: isDay(row.date) ? row.date : '',
    reason: row[FIELD.unfiledReason] === UNFILED_REASON.unknown ? 'unknown' : 'none',
  }));
}

/** How many such rows the server did not list, or 0. */
export function unfiledMoreCount(readiness) {
  const more = readiness?.[FIELD.unfiledMore];
  return Number.isInteger(more) && more > 0 ? more : 0;
}
