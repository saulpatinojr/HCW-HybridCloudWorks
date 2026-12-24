/**
 * Readiness (ADR 0033 §4): how close the evidence on file is to a program's
 * requirements. Pure functions, so the test can pin the arithmetic; the
 * explanation says how the number was computed and that acceptance is the
 * program's decision, never this page's promise.
 */
import { programGate, toCalendarDate } from './model.js';

const DAY_MS = 86_400_000;

/** What `?period=` is sent as to ask for every date, with no bound at either end. */
export const ALL_TIME = 'all';

/**
 * `?period=` as `{ start, end }`: `2026`, `2026-01-01..2026-12-31`, or null
 * when it names no dates (empty, `all`, or text that is not a period). What
 * null then means is the caller's: the evidence list shows every date, and
 * readiness scores its default window (readinessPeriod).
 */
export function parsePeriod(text) {
  const value = String(text || '').trim();
  if (!value || isAllTime(value)) return null;
  if (/^\d{4}$/.test(value)) return { start: `${value}-01-01`, end: `${value}-12-31` };
  const [start, end] = value.split('..').map((part) => toCalendarDate(part));
  if (!start && !end) return null;
  return { start, end };
}

/**
 * The twelve months that end on `today`, as `{ start, end }`: from the same
 * day a year earlier (29 February reads as 28 February) to today. This is
 * what readiness scores when no period is asked for.
 */
export function trailingYear(today) {
  const end = toCalendarDate(today) || new Date().toISOString().slice(0, 10);
  const [year, month, day] = end.split('-').map(Number);
  const before = new Date(Date.UTC(year - 1, month - 1, day));
  // A day that does not exist a year earlier rolls into the next month; step back to the month's last day.
  if (before.getUTCMonth() !== month - 1) before.setUTCDate(0);
  return { start: before.toISOString().slice(0, 10), end };
}

/**
 * The period readiness scores for what `?period=` said: the dates it names;
 * `all` for every date, as readiness read before the default existed; and
 * otherwise (nothing sent, or text that names no dates) null, which
 * computeReadiness reads as the twelve months ending today.
 */
export function readinessPeriod(text) {
  return isAllTime(text) ? ALL_TIME : parsePeriod(text);
}

/** True for `all` in any letter case, with or without spaces around it (`ALL`, ` All `). */
function isAllTime(text) {
  return String(text || '').trim().toLowerCase() === ALL_TIME;
}

/** True when `day` falls inside `period`; no period means every day, no day means never. */
export function inPeriod(day, period) {
  if (!period) return true;
  if (!day) return false;
  if (period.start && day < period.start) return false;
  if (period.end && day > period.end) return false;
  return true;
}

/**
 * True for a row imported from the Certifications page. A certification is
 * something held, not a piece of work done on a day: its date is the day it
 * was issued, and it goes on counting after that day. So the period that is
 * scored does not bound it (owner decision 2026-12-24): it counts whatever
 * its date, and with no date at all, and it never reads as about to stop
 * counting. Every other row is held to the period by its date.
 */
export const countsAtAnyDate = (item) => item?.sourceModule === 'certifications';

/**
 * Does one evidence row count toward one program? When it names programs it
 * counts only for those; when it names none it is general evidence and counts
 * for every program.
 */
export function evidenceRelevant(item, programId, parentProgramId = null) {
  const ids = Array.isArray(item.programIds) ? item.programIds : [];
  return (
    ids.length === 0 ||
    ids.includes(programId) ||
    (Boolean(parentProgramId) && ids.includes(parentProgramId))
  );
}

/**
 * Does one evidence row count toward one requirement of a program it is
 * already relevant to? The requirement must accept the row's source (a
 * requirement that lists no types accepts any). A row that also names a
 * requirement (`requirementId`) counts toward that one only, so a naming row
 * can narrow where it counts and never widen it: the monthly audience rows are
 * `manual` and filed under `reach`, and must not also read as community
 * leadership or hands-on material because those accept `manual` too (#1313).
 * A row from another Page (a talk, a certification, a published piece) that
 * names none counts toward every requirement that accepts its source, as
 * every row did before the field existed. So does a `manual` row an import
 * made (it carries a `sourceId`: a class from a pasted file, say). A row
 * entered by hand, which is a `manual` row with no `sourceId`, that names
 * none counts toward no requirement (isUnfiled): nothing says what it is, so
 * it waits in the answer's `unfiled` list until it is filed under one.
 *
 * `unit` is the program's (readinessUnit). A program scored in credits is
 * the one exception to both rules. Every requirement there is a threshold on
 * the same running total, so a row counts toward all of them: a named
 * requirement does not narrow it, and a row entered by hand is never unfiled
 * (isUnfiled says why).
 */
export function evidenceCountsToward(item, req, unit = 'items') {
  const types = Array.isArray(req.evidenceTypes) ? req.evidenceTypes : [];
  if (types.length > 0 && !types.includes(item.sourceModule)) return false;
  // Credits: every requirement is a threshold on one running total, so a row
  // counts toward all of them whatever requirement it names.
  if (unit === 'credits') return true;
  const named = namedRequirement(item);
  return named ? named === req.id : !isUnfiled(item, unit);
}

/** The requirement a row names, without the spaces around it; '' when it names none (only spaces is none). */
function namedRequirement(item) {
  return typeof item?.requirementId === 'string' ? item.requirementId.trim() : '';
}

/**
 * True for a row entered by hand that names no requirement, in a program
 * that counts items. "Entered by hand" means exactly: stored under the
 * `manual` source with no `sourceId`. An import stamps every row it makes
 * with a `sourceId` (record-once.js), the monthly audience rows carry one
 * too, and a hand row gains one when an import links it to its record, so a
 * `manual` row with a `sourceId` is not hand-entered and is never unfiled.
 * An unfiled row counts toward nothing until it is filed; stored rows are
 * never rewritten, so an older one simply shows up as unfiled.
 *
 * Never true in a program scored in credits. There every requirement is a
 * threshold on the same running total of credits, so a row has to count
 * toward all of them, and filing it under one threshold would take its
 * credits away from the others.
 */
export function isUnfiled(item, unit = 'items') {
  return unit !== 'credits' && isHandEntered(item) && !namedRequirement(item);
}

/** The most rows the answer's `unfiled` list carries; `unfiledMore` counts the rest. */
export const UNFILED_MAX = 100;

const acceptsHandEntered = (req) => {
  const types = Array.isArray(req.evidenceTypes) ? req.evidenceTypes : [];
  return types.length === 0 || types.includes('manual');
};

/**
 * Why a row entered by hand counts toward nothing in this program, or null
 * when it counts somewhere or is not this list's business:
 *
 *   'none'     it names no requirement (isUnfiled);
 *   'unknown'  it names one it cannot count toward: a requirement this
 *              program does not have, or one that does not take items
 *              entered by hand. Without this such a row would count nowhere
 *              and be shown nowhere.
 *
 * Null for a program scored in credits (isUnfiled says why), for a row an
 * import made, and for a program with no requirement that takes items
 * entered by hand at all: a general row could never count there, so listing
 * it on that program would only be noise.
 */
export function unfiledReason(item, requirements, unit = 'items') {
  if (unit === 'credits' || !isHandEntered(item)) return null;
  const takers = (requirements || []).filter(acceptsHandEntered);
  if (takers.length === 0) return null;
  const named = namedRequirement(item);
  if (!named) return 'none';
  return takers.some((req) => req.id === named) ? null : 'unknown';
}

const newestFirst = (a, b) =>
  String(b.date || '').localeCompare(String(a.date || '')) ||
  String(a.id || '').localeCompare(String(b.id || ''));

/** The unfiled rows of a program, newest first, at most UNFILED_MAX of them, and how many more there are. */
function unfiledRows(relevant, requirements, unit) {
  const all = relevant
    .map((item) => ({ item, reason: unfiledReason(item, requirements, unit) }))
    .filter((entry) => entry.reason)
    .map(({ item, reason }) => ({ id: item.id, title: item.title, date: item.date, reason }))
    .sort(newestFirst);
  const unfiled = all.slice(0, UNFILED_MAX);
  return { unfiled, unfiledMore: all.length - unfiled.length, unfiledTotal: all.length };
}

/** A row typed into the evidence form: the `manual` source, and no `sourceId` (null, missing or empty). */
export function isHandEntered(item) {
  const sourceId = item?.sourceId;
  const imported = sourceId !== null && sourceId !== undefined && sourceId !== '';
  return item?.sourceModule === 'manual' && !imported;
}

/** The one status that means a row has been checked (model.js VERIFICATION_STATUSES); anything else, or none, is not yet verified. */
const isVerified = (item) => item.verificationStatus === 'verified';

/** The unit a program's requirements count in: evidence items, or their `metrics.credits` summed. */
export const readinessUnit = (program) =>
  program?.scoring?.unit === 'credits' ? 'credits' : 'items';

const creditsOf = (item) => Math.max(0, Number(item.metrics?.credits) || 0);

/**
 * One requirement scored against the relevant evidence. `count` is the
 * number of matching items, or — for a program scored in credits, where a
 * minimum is a credit threshold rather than an item count — the sum of their
 * `metrics.credits`.
 */
function scoreRequirement(req, relevant, unit) {
  const items = relevant
    .filter((item) => evidenceCountsToward(item, req, unit))
    .map((item) => ({
      id: item.id,
      title: item.title,
      date: item.date,
      sourceModule: item.sourceModule,
      verificationStatus: item.verificationStatus || 'unverified',
      ...(unit === 'credits' ? { credits: creditsOf(item) } : {}),
    }));
  const minCount = Math.max(0, Number(req.minCount) || 0);
  const total = (rows) =>
    unit === 'credits' ? rows.reduce((sum, item) => sum + item.credits, 0) : rows.length;
  const count = total(items);
  // The same count over the rows that are verified, so the answer can say
  // what holds on checked rows alone. `count` and `met` are unchanged by it.
  const verifiedCount = total(items.filter(isVerified));
  return {
    id: req.id,
    label: req.label,
    minCount,
    unit,
    weight: Number(req.weight) || 0,
    count,
    met: count >= minCount,
    verifiedCount,
    verifiedMet: verifiedCount >= minCount,
    items,
  };
}

const MET_RULE = {
  items:
    'A requirement is met when the number of relevant evidence items of its types reaches its minimum count; evidence that names no program counts for every program, and an item filed under a requirement counts toward that requirement only. An item entered by hand (not one an import made) counts only once it is filed under a requirement.',
  credits:
    'This program is scored in credits: a requirement is met when the credits recorded on relevant evidence of its types add up to its threshold; evidence that names no program counts for every program. The thresholds share one running total, so an item counts toward every threshold whichever requirement it is filed under.',
};

/**
 * Evidence that will leave the rolling twelve-month window within sixty days,
 * so a renewal reads what is about to stop counting: the rows dated in the
 * window's first sixty days. Only for the default window (`rolling`): a
 * period that was asked for, and every date, have no rolling edge.
 */
function expiringSoon(relevant, { rolling }) {
  if (!rolling) return [];
  const edge = Date.parse(`${rolling.start}T00:00:00Z`);
  const soon = new Date(edge + 60 * DAY_MS).toISOString().slice(0, 10);
  return relevant
    .filter(
      (item) =>
        !countsAtAnyDate(item) && item.date && item.date >= rolling.start && item.date <= soon
    )
    .map((item) => ({ id: item.id, title: item.title, date: item.date, agesOutAfter: soon }));
}

/** The percentage of the total weight that the given rows carry; 0 when nothing is weighted. */
const weightShare = (rows, totalWeight) =>
  totalWeight > 0
    ? Math.round((rows.reduce((sum, row) => sum + row.weight, 0) / totalWeight) * 100)
    : 0;

/** The opening words of the explanation: which dates were scored. */
function periodWords(scored, rolling) {
  if (rolling)
    return `in the twelve months from ${rolling.start} to ${rolling.end} (the default when no period is chosen)`;
  if (!scored) return 'with no date bound';
  return `between ${scored.start || 'the beginning'} and ${scored.end || 'today'}`;
}

/** One sentence on how much of the score rests on rows nobody has verified yet. */
function verifiedWords(restsOnUnverified, verifiedScore) {
  if (restsOnUnverified === 0)
    return 'No requirement is met only because of evidence that is not yet verified.';
  const subject = restsOnUnverified === 1 ? '1 requirement is' : `${restsOnUnverified} requirements are`;
  return `${subject} met only because of evidence that is not yet verified; counting verified evidence alone, the score is ${verifiedScore}.`;
}

/** One sentence on rows entered by hand that count toward nothing yet, or none when there are no such rows. */
function unfiledWords(howMany) {
  if (howMany === 0) return [];
  return [
    howMany === 1
      ? '1 item entered by hand is not filed under a requirement of this program and counts toward none yet.'
      : `${howMany} items entered by hand are not filed under a requirement of this program and count toward none yet.`,
  ];
}

/**
 * Score a program's requirements against the evidence. A requirement is met
 * when the count of relevant evidence of its evidence types in the period
 * reaches `minCount`; the score is the met weight over the total weight, as
 * a percentage; the explanation says so in words.
 *
 * `period` is `{ start, end }` for the dates asked for, `'all'` for every
 * date, and null or absent for the default: the twelve months ending on
 * `today` (trailingYear). The answer's `period` says what was scored: the
 * dates, with `default: true` when they are the default window, or null
 * when every date was read. A certification is not held to the period
 * (countsAtAnyDate); the explanation says so when one was counted.
 */
export function computeReadiness(
  program,
  evidence,
  { period = null, today = null, parent = null } = {}
) {
  const requirements = Array.isArray(program?.requirements) ? program.requirements : [];
  const rolling = period ? null : trailingYear(today);
  const scored = period === ALL_TIME ? null : period || rolling;
  // Evidence filed under the parent program counts for the child too: the
  // work recorded for the parent membership is the child role's record as well.
  const parentId = program?.parentProgramId || null;
  const relevant = (evidence || []).filter(
    (item) =>
      !item.softDeletedAt &&
      evidenceRelevant(item, program.id, parentId) &&
      (countsAtAnyDate(item) || inPeriod(item.date, scored))
  );
  const unit = readinessUnit(program);
  const rows = requirements.map((req) => scoreRequirement(req, relevant, unit));
  const totalWeight = rows.reduce((sum, row) => sum + row.weight, 0);
  const metRows = rows.filter((row) => row.met);
  const metWeight = metRows.reduce((sum, row) => sum + row.weight, 0);
  const score = weightShare(metRows, totalWeight);
  const verifiedScore = weightShare(
    rows.filter((row) => row.verifiedMet),
    totalWeight
  );
  const restsOnUnverified = metRows.filter((row) => !row.verifiedMet).length;
  const missing = rows
    .filter((row) => !row.met)
    .map((row) => ({ id: row.id, label: row.label, shortfall: row.minCount - row.count }));
  const { unfiled, unfiledMore, unfiledTotal } = unfiledRows(relevant, requirements, unit);

  const explanation = [
    `${metRows.length} of ${rows.length} requirements met ${periodWords(scored, rolling)}.`,
    ...(scored && relevant.some(countsAtAnyDate)
      ? ['A certification counts whatever its issue date.']
      : []),
    `Score is the weight of met requirements (${metWeight}) over the total weight (${totalWeight}), as a percentage.`,
    verifiedWords(restsOnUnverified, verifiedScore),
    ...unfiledWords(unfiledTotal),
    MET_RULE[unit],
    'This is a readiness estimate from your own records. Acceptance is decided by the program against its current published criteria, which this page does not promise.',
  ].join(' ');

  return {
    programId: program.id,
    period: rolling ? { ...rolling, default: true } : scored,
    unit,
    gate: programGate(program, parent),
    requirements: rows,
    score,
    verifiedScore,
    explanation,
    missing,
    unfiled,
    unfiledMore,
    expiring: expiringSoon(relevant, { rolling }),
  };
}
