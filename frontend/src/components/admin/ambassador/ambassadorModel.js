/**
 * The Ambassador hub's pure rules (ADR 0033 §4): the state vocabulary (the
 * API's lifecycle.js works the states out and is the authority), what the
 * Dashboard surfaces, and the application export. No React,
 * no fetching; tested in ambassadorModel.test.js.
 */

import { statusTable } from '@/lib/status';

/**
 * StatusBadge input per application state (the API's lifecycle.js is the
 * authority). The first three are set by the platform from a completion
 * percentage; Submitted, Accepted and Denied are the owner's to confirm.
 */
export const AMBASSADOR_STATUS = statusTable({
  interested: ['Interested', 'muted', 'The starting state: under 25% complete.'],
  preparing: ['Preparing', 'warn', 'At least 25% complete: evidence on file and answers written.'],
  ready: ['Ready', 'ok', 'At least 90% complete; confirm it once it is sent.'],
  submitted: ['Submitted', 'warn', 'Sent to the program and frozen as it was sent.'],
  accepted: ['Accepted', 'ok', 'Accepted: this record is now the program’s profile repository.'],
  denied: ['Denied', 'bad', 'Refused: kept as a profile repository until the window opens again.'],
});

/** The states in the order an application meets them: the table's key order. */
export const APPLICATION_STATUSES = Object.freeze(Object.keys(AMBASSADOR_STATUS));

/** The states the platform sets from the completion percentage. */
export const OPEN_STATES = Object.freeze(['interested', 'preparing', 'ready']);

/**
 * How a state from before the current six reads, for a server that has not
 * been deployed with them yet and for old history rows.
 */
const EARLIER_STATES = Object.freeze({
  under_review: 'submitted',
  active: 'accepted',
  renewal_due: 'accepted',
  renewed: 'accepted',
  expired: 'accepted',
  withdrawn: 'interested',
});

/** A state as one of the current six. */
export const currentState = (status) =>
  APPLICATION_STATUSES.includes(status) ? status : EARLIER_STATES[status] || 'interested';

/**
 * A program's state: where the owner stands with it. Never set by hand; the
 * API works it out from the application's state and dates and answers it as
 * `membership` (mirrors PROGRAM_STATES in the API's lifecycle.js).
 */
export const MEMBERSHIP_STATUS = statusTable({
  none: ['Not a member', 'muted', 'Not held: no application has been Accepted.'],
  active: ['Active', 'ok', 'Held: the application was Accepted.'],
  renewal_due: ['Renewal due', 'warn', 'Held, and the end or renewal date is within 60 days.'],
  expired: ['Expired', 'off', 'The end or renewal date passed with no new application submitted.'],
  denied: ['Denied', 'bad', 'Refused; a new application can start when the window opens again.'],
});
export const MEMBERSHIP_STATUSES = Object.freeze(Object.keys(MEMBERSHIP_STATUS));

/** The program states in which the membership is held today. */
export const HELD_MEMBERSHIPS = Object.freeze(['active', 'renewal_due']);

/**
 * A program's state. From the API's `membership` when it sends one; from a
 * server that does not yet, the membership stored on the program, read as
 * the nearest current state.
 */
export function membershipOf(program) {
  const state = program?.membership?.state ?? program?.membershipStatus;
  return MEMBERSHIP_STATUSES.includes(state) ? state : 'none';
}

/** Whether the membership is held today (Active, or Renewal due). */
export const isHeld = (program) => HELD_MEMBERSHIPS.includes(membershipOf(program));

/**
 * Whether the server works the states out (it answers `lifecycle` on an
 * application and `membership` on a program). Until the server deploy that
 * carries them, the page shows states and offers no state change.
 */
export const hasLifecycle = (application) => application?.lifecycle?.model === 2;
export const serverWorksStates = (programs) =>
  (programs || []).length > 0 && (programs || []).every((p) => Boolean(p.membership));

/**
 * The record's mode: an application, or (once Accepted or Denied) the
 * program's profile repository. Only the server says so: against a server
 * that does not work the states out yet, every record keeps the full
 * application workspace it had, so nothing is hidden while the deploy waits.
 */
export const isProfile = (application) => application?.lifecycle?.mode === 'profile';

/** A Submitted application is frozen: only its state can change. */
export const isFrozen = (application) => Boolean(application?.lifecycle?.frozen);

/** The most recently updated application for a program, or null. */
export function latestApplicationFor(applications, programId) {
  return (
    (applications || [])
      .filter((a) => a.programId === programId)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0] || null
  );
}

/**
 * A program's place in the catalogue, for the Settings table. Both are grey:
 * whether a program is offered is a switch the owner sets, a setting and not
 * a state, so neither takes a state colour (#1951).
 */
export const PROGRAM_STATE = statusTable({
  enabled: ['Enabled', 'muted', 'Offered on the Programs tab.'],
  disabled: ['Disabled', 'off', 'Hidden from new applications.'],
});

/** Whether a reviewer could confirm an evidence item, for the Evidence tab. */
export const VERIFICATION_STATUS = statusTable({
  verified: ['Verified', 'ok', 'A reviewer could confirm it from the URL or files.'],
  unverified: ['Unverified', 'muted', 'Recorded, not yet confirmed.'],
});

export function ambassadorStatusInfo(status) {
  return AMBASSADOR_STATUS[currentState(status)];
}

/** The moves the owner may make from where an application stands (the API lists them). */
export function allowedTransitions(application) {
  return application?.lifecycle?.moves || [];
}

/** Moves that only correct a decision; a super admin makes them from Settings. */
export function allowedCorrections(application) {
  return application?.lifecycle?.corrections || [];
}

/** States that mean an application is being worked on or is waiting for an answer. */
export const PURSUING_STATUSES = Object.freeze([...OPEN_STATES, 'submitted']);
/** The state that means the membership was won. */
export const HOLDING_STATUSES = Object.freeze(['accepted']);

export const EVIDENCE_SOURCES = Object.freeze([
  'speaking',
  'certifications',
  'content',
  'listen-and-learn',
  'labs',
  'newsletter',
  'manual',
]);

export const SOURCE_LABELS = Object.freeze({
  speaking: 'Speaking',
  certifications: 'Certifications',
  content: 'Published content',
  'listen-and-learn': 'Listen & Learn',
  labs: 'Labs',
  newsletter: 'Newsletter',
  manual: 'Manual',
});

/** The three sources the import picker offers (the API reads these containers). */
export const IMPORT_SOURCES = Object.freeze(['speaking', 'certifications', 'content']);

/**
 * The most records one import from a source takes: the API's IMPORT_IDS_MAX
 * (functions/src/lib/ambassador/import-readers.js), which answers 400 past
 * it. The import dialog stops choosing at this number, so the API never has
 * a longer list to refuse. csvReadersMirror.test.js holds the two together.
 */
export const IMPORT_IDS_MAX = 200;

/**
 * The most CSV text one import takes, in characters — the API's
 * CSV_IMPORT_MAX_CHARS (functions/src/lib/ambassador/import-readers.js),
 * which answers 413 past it. The dialog refuses an oversized file or paste
 * before sending, so nothing is ever clipped on the way.
 */
export const CSV_IMPORT_MAX_CHARS = 1_000_000;

/** The files the import can read (the API's CSV_READERS): the reader id, its label, the source its rows land under. */
export const CSV_IMPORTS = Object.freeze([
  {
    reader: 'mct-classes',
    label: 'Delivered classes (Metrics That Matter CSV)',
    sourceModule: 'manual',
    hint: 'The classes-delivered export: class id, course, learning method, instructor, start and end date, location. One evidence row per class, once per class id.',
  },
]);

/** How a program's official application question is answered (mirrors the API's QUESTION_KINDS). */
export const QUESTION_KINDS = Object.freeze([
  'profile',
  'text',
  'choice',
  'yesno',
  'url',
  'scale',
  'links',
  'activities',
]);

export const sourceLabel = (source) => SOURCE_LABELS[source] || source || 'Manual';

const DAY_MS = 86_400_000;

export function todayIso(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Whole calendar days from `today` to `day`, both `YYYY-MM-DD`; null when either is missing. */
export function daysUntil(day, today) {
  if (!day || !today) return null;
  const parse = (iso) => {
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((parse(day) - parse(today)) / DAY_MS);
}

export const programById = (programs) => new Map((programs || []).map((p) => [p.id, p]));

/**
 * Whether a program's application window is open on `today`: 'open',
 * 'closed', or 'rolling' when it declares no dates.
 */
export function windowState(program, today) {
  const w = program?.applicationWindow || {};
  if (!w.opens && !w.closes) return 'rolling';
  if (w.opens && today < w.opens) return 'closed';
  if (w.closes && today > w.closes) return 'closed';
  return 'open';
}

/**
 * Everything dated that is coming up within `days`: application submission
 * deadlines and renewals, and program windows opening or closing. Sorted
 * soonest first. The Calendar slice reads the same dates from the API; this
 * is the hub's own view of them.
 */
export function upcomingDeadlines(applications, programs, { today, days = 120 } = {}) {
  const now = today || todayIso();
  const byId = programById(programs);
  const out = [];
  const push = (date, kind, label, href) => {
    const left = daysUntil(date, now);
    if (left === null || left < 0 || left > days) return;
    out.push({ date, kind, label, daysLeft: left, href });
  };
  for (const app of applications || []) {
    const name = byId.get(app.programId)?.name || app.title || 'Application';
    push(app.submissionDeadline, 'deadline', `${name}: submission deadline`, app.id);
    push(app.renewalDate, 'renewal', `${name}: renewal`, app.id);
    push(app.expirationDate, 'expiry', `${name}: award expires`, app.id);
  }
  for (const program of programs || []) {
    if (program.enabled === false) continue;
    push(program.applicationWindow?.opens, 'window', `${program.name}: window opens`, program.id);
    push(program.applicationWindow?.closes, 'window', `${program.name}: window closes`, program.id);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Evidence about to leave a rolling twelve-month window: dated between ten
 * and twelve months ago. A renewal reads this as "what stops counting soon".
 */
export function expiringEvidence(evidence, { today } = {}) {
  const now = today || todayIso();
  return (evidence || [])
    .filter((item) => {
      const age = item.date ? -daysUntil(item.date, now) : null;
      return age !== null && age >= 305 && age <= 365;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function recentEvidence(evidence, count = 6) {
  return [...(evidence || [])]
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    .slice(0, count);
}

export function statusCounts(applications) {
  const counts = Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, 0]));
  for (const app of applications || []) {
    counts[currentState(app.status)] += 1;
  }
  return counts;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A deadline within the next thirty days, today included. */
const closingSoon = (daysLeft) => daysLeft !== null && daysLeft >= 0 && daysLeft <= 30;

/**
 * What one pursued application may need next, one rule per entry: `when`
 * reads the application's facts, `say` words the action. Evaluated in order,
 * so the shortfall comes before the attach reminder before the deadline.
 */
const APPLICATION_ACTIONS = Object.freeze([
  {
    when: ({ readiness }) => Boolean(readiness?.missing?.length),
    say: ({ name, readiness }) => {
      const [first] = readiness.missing;
      return `${name}: ${first.shortfall} more ${first.label.toLowerCase()} needed.`;
    },
  },
  {
    when: ({ app }) => (app.evidenceIds || []).length === 0,
    say: ({ name }) => `${name}: attach evidence from the Evidence tab.`,
  },
  {
    when: ({ app, daysLeft }) => closingSoon(daysLeft) && currentState(app.status) !== 'submitted',
    say: ({ name, daysLeft }) => `${name}: submission closes in ${plural(daysLeft, 'day')}.`,
  },
]);

/** The facts the action rules read for one application. */
function applicationFacts(app, { byId, readinessById, now }) {
  return {
    app,
    name: byId.get(app.programId)?.name || app.title,
    readiness: readinessById?.[app.programId],
    daysLeft: daysUntil(app.submissionDeadline, now),
  };
}

const isUnverified = (item) => (item.verificationStatus || 'unverified') !== 'verified';

/**
 * The next things worth doing, in words, from what the hub knows: unmet
 * requirements on readiness, applications with no evidence attached, windows
 * closing soon, and evidence awaiting verification.
 */
export function recommendedActions({ applications, programs, evidence, readinessById, today }) {
  const context = { byId: programById(programs), readinessById, now: today || todayIso() };
  const actions = (applications || [])
    .filter((app) => PURSUING_STATUSES.includes(currentState(app.status)))
    .map((app) => applicationFacts(app, context))
    .flatMap((facts) =>
      APPLICATION_ACTIONS.filter((rule) => rule.when(facts)).map((rule) => rule.say(facts))
    );
  const unverified = (evidence || []).filter(isUnverified).length;
  if (unverified > 0) actions.push(`${plural(unverified, 'evidence item')} still unverified.`);
  return actions.slice(0, 8);
}

/** The evidence rows an application has attached. */
export function evidenceForApplication(application, evidence) {
  const ids = new Set(application?.evidenceIds || []);
  return (evidence || []).filter((item) => ids.has(item.id));
}

/**
 * Evidence relevant to a program: names it, names no program at all, or —
 * for a program additional to another — names the parent (the parent
 * membership's record is the child role's record too; the API's
 * readiness.js agrees).
 */
export function evidenceRelevant(item, programId, parentProgramId = null) {
  const ids = Array.isArray(item.programIds) ? item.programIds : [];
  return (
    ids.length === 0 ||
    ids.includes(programId) ||
    (Boolean(parentProgramId) && ids.includes(parentProgramId))
  );
}

/** The unit a program's requirements count in: evidence items, or credits added up. */
export const readinessUnit = (program) =>
  program?.scoring?.unit === 'credits' ? 'credits' : 'items';

const namedRequirement = (item) =>
  typeof item?.requirementId === 'string' ? item.requirementId.trim() : '';

/** A row the owner typed in: stored under the `manual` source, and made by no import. */
export const isHandEnteredRow = (item) => item?.sourceModule === 'manual' && !item?.sourceId;

/**
 * True for a hand-entered row that names no requirement, in a program that
 * counts items. Nothing says what such a row is, so it counts toward no
 * requirement until it is filed under one. Never true in a program scored in
 * credits: there every requirement is a threshold on one running total, so a
 * row has to count toward all of them. Mirrors the API's `isUnfiled`.
 */
export function isUnfiled(item, unit = 'items') {
  return unit !== 'credits' && isHandEnteredRow(item) && !namedRequirement(item);
}

/**
 * Does one evidence row count toward one requirement? Mirrors the API's
 * `evidenceCountsToward` (functions/src/lib/ambassador/readiness.js): the
 * requirement must accept the row's source (none listed accepts any); a row
 * that names a requirement (`requirementId`) counts toward that one only, so
 * naming can narrow where a row counts and never widen it (#1313); and a
 * hand-entered row that names none counts toward nothing (isUnfiled), except
 * in a program scored in credits. `unit` is the program's (readinessUnit).
 *
 * The two copies are held together by their case tables: the cases in
 * ambassadorModel.test.js are the ones the API's own test runs.
 */
export function evidenceCountsToward(item, requirement, unit = 'items') {
  const types = Array.isArray(requirement?.evidenceTypes) ? requirement.evidenceTypes : [];
  if (types.length > 0 && !types.includes(item?.sourceModule)) return false;
  // Credits: one running total, so a named requirement does not narrow the row.
  if (unit === 'credits') return true;
  const named = namedRequirement(item);
  return named ? named === requirement?.id : !isUnfiled(item, unit);
}

/**
 * A program additional to another (`parentProgramId`; a role open only to
 * the parent's members, owner request 2026-10-05) is shown, and may start
 * an application, only while the parent's membership is held. The
 * API refuses the application otherwise (409 PARENT_NOT_ACTIVE); the tabs
 * hide the card and disable the controls so the refusal is never the first
 * thing seen.
 */
export const UNLOCKING_MEMBERSHIPS = HELD_MEMBERSHIPS;

/** `{ gated, unlocked, parent }` for a program, given the catalogue as `programById` holds it. */
export function programGate(program, byId) {
  if (!program?.parentProgramId) return { gated: false, unlocked: true, parent: null };
  const parent = byId?.get?.(program.parentProgramId) || null;
  const membershipStatus = membershipOf(parent);
  return {
    gated: true,
    unlocked: Boolean(parent) && UNLOCKING_MEMBERSHIPS.includes(membershipStatus),
    parent: { id: program.parentProgramId, name: parent?.name || null, membershipStatus },
  };
}

/** The programs additional to `parentId`, in catalogue order. */
export function childProgramsOf(programs, parentId) {
  return (programs || [])
    .filter((p) => p.parentProgramId === parentId)
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}

/**
 * The programs in play: every top-level program, each followed by the
 * additional programs its membership has unlocked. A locked child is not
 * listed — it appears the day the parent membership is held.
 */
export function programsInPlay(programs) {
  const byId = programById(programs);
  // Top level is also where a program lands when the one-level rule is
  // broken around it — its parent is itself parented, or it has a parent AND
  // children of its own (a chain or a cycle the API's rule did not catch in
  // a race): shown, not hidden, so the catalogue can be repaired on Settings.
  const hasChildren = (p) => (programs || []).some((c) => c.parentProgramId === p.id);
  const topLevel = (p) =>
    !p.parentProgramId || Boolean(byId.get(p.parentProgramId)?.parentProgramId) || hasChildren(p);
  const top = (programs || []).filter(topLevel);
  return top.flatMap((parent) => [
    parent,
    ...childProgramsOf(programs, parent.id)
      .filter((child) => !topLevel(child))
      .filter((child) => programGate(child, byId).unlocked),
  ]);
}

/**
 * The JSON an export downloads: the application, its program's name and
 * requirements, and the attached evidence with snapshots. Private records,
 * so the export is a file the owner keeps — never a public page.
 */
// ── upkeep: a held membership's activity requirement ─────────────────────────────

/** The periods an upkeep rule counts in, as the API's UPKEEP_PERIODS. */
export const UPKEEP_PERIODS = Object.freeze(['quarter', 'year']);

/**
 * The calendar quarter or year holding `day` (YYYY-MM-DD), as the days it
 * spans and its name, e.g. `{ start: '2026-10-01', end: '2026-12-31', label:
 * 'Q4 2026' }`. `offset` -1 is the period before it.
 */
export function upkeepWindow(day, period, offset = 0) {
  const year = Number(String(day).slice(0, 4));
  if (period === 'year') {
    const y = year + offset;
    return { start: `${y}-01-01`, end: `${y}-12-31`, label: String(y) };
  }
  const month = Number(String(day).slice(5, 7));
  const index = year * 4 + Math.floor((month - 1) / 3) + offset;
  const y = Math.floor(index / 4);
  const quarter = index - y * 4;
  const first = quarter * 3 + 1;
  const last = first + 2;
  const pad = (n) => String(n).padStart(2, '0');
  const lastDay = new Date(Date.UTC(y, last, 0)).getUTCDate();
  return {
    start: `${y}-${pad(first)}-01`,
    end: `${y}-${pad(last)}-${pad(lastDay)}`,
    label: `Q${quarter + 1} ${y}`,
  };
}

/** Saved qualification dates win; a recurring program otherwise uses its current period. */
export function readinessPeriodFor(program, application = null, today = todayIso()) {
  const qualification = application?.qualificationPeriod;
  if (qualification?.start || qualification?.end) {
    return `${qualification.start || ''}..${qualification.end || ''}`;
  }
  if (UPKEEP_PERIODS.includes(program?.upkeep?.period)) {
    const window = upkeepWindow(today, program.upkeep.period);
    return `${window.start}..${window.end}`;
  }
  return '';
}

/**
 * How a membership stands against its program's upkeep rule: the evidence
 * filed under this program by name, dated in the current period and in the
 * one before. General evidence (filed under no program) is not counted: it
 * says nothing about this program, which is what an upkeep rule asks about.
 * Null when the program has no rule.
 */
export function upkeepProgress(program, evidence, today) {
  const upkeep = program?.upkeep;
  if (!upkeep || !UPKEEP_PERIODS.includes(upkeep.period)) return null;
  const types = upkeep.evidenceTypes || [];
  const filed = (evidence || []).filter(
    (item) =>
      !item.softDeletedAt &&
      Array.isArray(item.programIds) &&
      item.programIds.includes(program.id) &&
      (types.length === 0 || types.includes(item.sourceModule))
  );
  const tally = (window) => {
    const count = filed.filter(
      (item) => item.date && item.date >= window.start && item.date <= window.end
    ).length;
    return { ...window, count, met: count >= upkeep.minCount };
  };
  const current = tally(upkeepWindow(today, upkeep.period));
  return {
    period: upkeep.period,
    minCount: upkeep.minCount,
    note: upkeep.note || '',
    current: { ...current, daysLeft: daysUntil(current.end, today) },
    previous: tally(upkeepWindow(today, upkeep.period, -1)),
  };
}

export function applicationExport(application, program, evidence) {
  return {
    exportedAt: new Date().toISOString(),
    application,
    program: program
      ? {
          id: program.id,
          name: program.name,
          provider: program.provider,
          requirements: program.requirements,
        }
      : null,
    evidence: evidenceForApplication(application, evidence),
  };
}

/** Trigger a JSON download in the browser; a no-op where object URLs do not exist (tests). */
export function downloadJson(filename, data) {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return true;
}
