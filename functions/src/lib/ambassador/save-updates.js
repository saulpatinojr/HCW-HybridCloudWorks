/**
 * save-updates.js: what a checked save writes. save-plan.js decides whether
 * a save is allowed; these say which fields a move, or a new application in
 * the same record, sets, and how the history is kept to its limit.
 */
import { HISTORY_MAX, PAST_CYCLES_MAX } from './lifecycle.js';
import { deadlineAtSubmission, startingDeadline } from './deadline.js';

/** The dates a decision carries; the only fields a frozen application takes, and only with the decision. */
export const DECISION_DATES = ['decisionDate', 'startDate', 'expirationDate', 'renewalDate'];

/** What a finished cycle keeps when a new application starts in the same record. */
const CYCLE_FIELDS = [
  'customValues',
  'badgeImageUrl',
  'submittedAt',
  'applicationDate',
  'submissionDeadline',
  ...DECISION_DATES,
  'qualificationPeriod',
  'responses',
  'evidenceIds',
  'files',
  'images',
  'links',
  'notes',
  'reviewerFeedback',
];

/** The updates that file the finished cycle inside the record and reopen it as an application. */
export function newCycleUpdates(existing, state, program, stamp) {
  const cycle = { state, closedAt: stamp };
  for (const field of CYCLE_FIELDS) cycle[field] = existing[field] ?? null;
  const past = Array.isArray(existing.pastCycles) ? existing.pastCycles : [];
  return {
    pastCycles: [...past, cycle].slice(-PAST_CYCLES_MAX),
    // The membership's dates. A refused renewal does not replace an accepted
    // cycle's dates: that membership runs to its own end (lifecycle.js).
    standing:
      state === 'denied' && existing.standing?.state === 'accepted'
        ? existing.standing
        : {
            state,
            startDate: existing.startDate || null,
            expirationDate: existing.expirationDate || null,
            renewalDate: existing.renewalDate || null,
          },
    status: 'interested',
    submittedAt: null,
    applicationDate: null,
    // The program's closing date as it is now, followed from here (deadline.js).
    ...startingDeadline(program),
    decisionDate: null,
    startDate: null,
    expirationDate: null,
    renewalDate: null,
    qualificationPeriod: null,
    responses: [],
    evidenceIds: [],
    files: [],
    images: [],
    links: [],
    notes: '',
    reviewerFeedback: '',
    customValues: {},
  };
}

/** What a move writes besides the state itself. */
export function moveUpdates(move, existing, updates, { stamp, today, program = null }) {
  if (move === 'open') return { status: 'interested', submittedAt: null };
  const unset = (field) => !updates[field] && !existing[field];
  if (move === 'submitted') {
    return {
      status: 'submitted',
      submittedAt: stamp,
      ...(unset('applicationDate') ? { applicationDate: today } : {}),
      // The deadline that applied today is written down; a date sent with the move wins.
      ...(updates.submissionDeadline ? {} : deadlineAtSubmission(existing, program, today)),
    };
  }
  return { status: move, ...(unset('decisionDate') ? { decisionDate: today } : {}) };
}

/**
 * History held to HISTORY_MAX rows. The oldest "saved into the repository"
 * events go first, so a move (Submitted, Accepted) is never pushed out by them.
 */
export function trimmedHistory(rows) {
  let extra = rows.length - HISTORY_MAX;
  if (extra <= 0) return rows;
  const kept = rows.filter((row) => {
    if (extra > 0 && row.event === 'saved') {
      extra -= 1;
      return false;
    }
    return true;
  });
  return kept.slice(-HISTORY_MAX);
}
