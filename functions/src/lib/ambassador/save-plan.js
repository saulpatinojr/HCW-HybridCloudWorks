/**
 * save-plan.js: a save of an application, checked against the rules of
 * lifecycle.js before anything is written. Pure: applications.js reads the
 * records, asks planSave what to write, and writes it.
 */
import {
  DECIDED_STATES,
  OPEN_STATES,
  STATE_MODEL,
  correctionsFrom,
  movesFrom,
  newCycleGate,
  storedState,
} from './lifecycle.js';
import { DECISION_DATES, moveUpdates, newCycleUpdates, trimmedHistory } from './save-updates.js';
import { json } from './steps.js';
import { deadlineMarkFor } from './deadline.js';

/** The changes in profile mode that are written down as an event with its time. */
const PROFILE_EVENT_FIELDS = [...DECISION_DATES, 'files', 'images', 'links', 'badgeImageUrl'];

const refusal = (status, code, error, extra = {}) => ({ refusal: json(status, { code, error, ...extra }) });

/** The state a save asks for, or null when it asks for none (an open state is the platform's to set, so it is not a move). */
function askedMove(status, state) {
  if (!status || status === state) return null;
  if (!OPEN_STATES.includes(status)) return status;
  // From Submitted, Preparing reopens the application; any open state asked of an open application is not a move.
  return state === 'submitted' && status === 'preparing' ? 'open' : state === 'open' ? null : status;
}

/** Why a move is refused, or null. `override` is a super admin's correction from Settings. */
function moveRefusal(state, move, override) {
  const target = move === 'open' ? 'preparing' : move;
  if (movesFrom(state).includes(target)) return null;
  if (override && correctionsFrom(state).includes(target)) return null;
  return refusal(
    400,
    'MOVE_NOT_ALLOWED',
    DECIDED_STATES.includes(state)
      ? 'This record is a profile repository. Start a new application in it to apply again.'
      : `An application cannot go from ${state === 'open' ? 'its current state' : state} to ${target}`,
    { allowed: movesFrom(state) }
  );
}

/** A Submitted application is frozen: the only save it takes is a move, and a decision may carry its dates. */
function frozenRefusal(move, fields) {
  const allowed = DECIDED_STATES.includes(move) ? DECISION_DATES : [];
  const others = fields.filter((field) => field !== 'status' && !allowed.includes(field));
  if (move && others.length === 0) return null;
  return refusal(
    409,
    'FROZEN',
    'This application is submitted and frozen. Set it back to Preparing to change it, or record Accepted or Denied.'
  );
}

/** Starting a new application in a record that is Accepted or Denied: the refusal, or the updates and the history note. */
function planNewCycle({ existing, program, state, move, updates, override, stamp, today, statusNote }) {
  if (move || Object.keys(updates).length > 0) {
    return refusal(
      400,
      'ONE_CHANGE',
      'Starting a new application is a save of its own: send it with no other change'
    );
  }
  if (!DECIDED_STATES.includes(state)) {
    return refusal(400, 'NOT_DECIDED', 'A new application starts only after this one is Accepted or Denied');
  }
  const gate = newCycleGate(existing, state, today);
  if (!gate.allowed && !override) {
    return refusal(
      409,
      'WINDOW_CLOSED',
      gate.opens
        ? `A new application can start on ${gate.opens}, the end date recorded with the refusal.`
        : 'Record the end date of the refusal first: it is the day a new application can start.',
      { opens: gate.opens }
    );
  }
  return {
    updates: newCycleUpdates(existing, state, program, stamp),
    rows: [
      {
        to: 'interested',
        note: statusNote || 'Started a new application; the finished one was filed in this record',
      },
    ],
  };
}

/** A move the owner asked for: the refusal, or the updates and the history row. */
function planMove({ existing, program, state, move, updates, override, stamp, today, statusNote }) {
  const refused =
    moveRefusal(state, move, override) ||
    (state === 'submitted' ? frozenRefusal(move, Object.keys(updates)) : null);
  if (refused) return refused;
  const target = move === 'open' ? 'preparing' : move;
  const corrected = !movesFrom(state).includes(target);
  return {
    updates: { ...updates, ...moveUpdates(move, existing, updates, { stamp, today, program }) },
    rows: [{ to: target, note: statusNote || '', ...(corrected ? { override: true } : {}) }],
  };
}

/** A save that asks for no move: refused while frozen; in a profile repository, the time of what was saved is kept. */
function planPlainSave({ state, updates }) {
  const fields = Object.keys(updates);
  if (state === 'submitted' && fields.length > 0) return frozenRefusal(null, fields);
  const saved = DECIDED_STATES.includes(state)
    ? PROFILE_EVENT_FIELDS.filter((field) => field in updates)
    : [];
  return {
    updates,
    rows: saved.length ? [{ to: state, note: `Saved: ${saved.join(', ')}`, event: 'saved' }] : [],
  };
}

/** The plan for what the save asks: a new application, a move, or a plain save. */
function planAsked(asked) {
  if (asked.newCycle) return planNewCycle(asked);
  return asked.move ? planMove(asked) : planPlainSave(asked);
}

/**
 * A record from before this model is written in the current shape on its
 * first save: `stateModel`, its state, and what it said before
 * (`statusBefore`). Mutates the plan; adds a history row when nothing else
 * says the state changed.
 */
function carryOver(plan, { existing, state, shown }) {
  if (existing.stateModel === STATE_MODEL) return;
  const { updates, rows } = plan;
  updates.stateModel = STATE_MODEL;
  if (!('status' in updates)) updates.status = state === 'open' ? 'interested' : state;
  if (existing.status) updates.statusBefore = existing.status;
  if (existing.status !== updates.status && rows.length === 0) {
    rows.push({ to: shown, note: 'Carried over to the current states', event: 'converted' });
  }
}

/**
 * A save checked against the rules of lifecycle.js. `{ refusal }`, or
 * `{ updates, moved }` to write: the fields sent, what the move or the new
 * application adds, and the history rows that record it.
 *
 * @param {object} input
 * @param {object} input.existing the stored application
 * @param {object|null} input.program its program, with its state worked out
 * @param {string} input.shown the state the application reads as today
 * @param {object} input.sent the cleaned body, control fields included
 * @param {object|null} [input.deadlineProgram] the program a sent deadline is held against: the one the save moves the application to, when it moves it
 */
export function planSave({
  existing,
  program,
  deadlineProgram = program,
  shown,
  sent,
  override,
  stamp,
  today,
  actor,
}) {
  const { statusNote, statusOverride: _override, newCycle, status, ...fields } = sent;
  // A deadline sent with the save is the owner's from now on; an empty one,
  // or the program's own date, hands the box back to the program (deadline.js).
  const updates =
    'submissionDeadline' in fields
      ? { ...fields, ...deadlineMarkFor(fields.submissionDeadline, deadlineProgram) }
      : fields;
  const state = storedState(existing, program);
  const move = askedMove(status, state);
  const plan = planAsked({
    existing,
    program,
    state,
    move,
    updates,
    newCycle,
    override,
    stamp,
    today,
    statusNote,
  });
  if (plan.refusal) return plan;
  carryOver(plan, { existing, state, shown });
  if (plan.rows.length) {
    const history = Array.isArray(existing.history) ? existing.history : [];
    const rows = plan.rows.map((row) => ({ at: stamp, by: actor, from: shown, ...row }));
    plan.updates.history = trimmedHistory([...history, ...rows]);
  }
  return { updates: plan.updates, moved: move || (newCycle ? 'new-cycle' : null) };
}
