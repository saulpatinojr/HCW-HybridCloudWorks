/**
 * Application routes (ADR 0033 §4): the one application record of a
 * program. lifecycle.js says how its state is worked out; this file is where
 * a save is checked against those rules and written.
 */
import { actorName } from '../auth/actor-name.js';
import { satisfiesRole } from '../auth/roles.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { parseIfMatch, satisfiesIfMatch } from '../platform-setting-versions.js';
import { CONTAINER } from './model.js';
import {
  DECIDED_STATES,
  HISTORY_MAX,
  OPEN_STATES,
  PAST_CYCLES_MAX,
  STATE_MODEL,
  applicationView,
  correctionsFrom,
  movesFrom,
  newCycleGate,
  programsWithState,
  storedState,
} from './lifecycle.js';
import { KINDS, byUpdatedDesc, json, loadCreate, loadPatch, stamped } from './steps.js';
import { str } from './fields.js';
import { applicationExists, createOnce, openProgram } from './one-application.js';

/**
 * What an application's state is worked out from: every program with its
 * own state (a program additional to another reads its parent's), and the
 * evidence on file.
 */
async function readSurroundings(ctx) {
  const [programs, applications, evidence] = await Promise.all([
    ctx.listPrograms(),
    ctx.listKind('application'),
    ctx.listKind('evidence'),
  ]);
  const today = ctx.today();
  const byId = new Map(programsWithState(programs, applications, today).map((p) => [p.id, p]));
  return { byId, applications, evidence, today };
}

/** One application as the routes answer it (lifecycle.js, applicationView). */
function viewOf(application, { byId, evidence, today }) {
  const program = byId.get(application.programId) || null;
  const parent = program?.parentProgramId ? byId.get(program.parentProgramId) || null : null;
  return applicationView(application, { program, evidence, today, parent });
}

/** GET cms/ambassador/applications?programId=&status= */
export async function listApplications(ctx, request) {
  const programId = str(request.query?.get?.('programId'), 200);
  const status = str(request.query?.get?.('status'), 40);
  const around = await readSurroundings(ctx);
  let items = around.applications.map((application) => viewOf(application, around));
  if (programId) items = items.filter((a) => a.programId === programId);
  if (status) items = items.filter((a) => a.status === status);
  items.sort(byUpdatedDesc);
  return json(200, { success: true, items, total: items.length });
}

const applicationDefaults = () => ({
  qualificationPeriod: null,
  applicationDate: null,
  decisionDate: null,
  startDate: null,
  expirationDate: null,
  renewalDate: null,
  notes: '',
  reviewerFeedback: '',
  responses: [],
  files: [],
  images: [],
  links: [],
  badgeImageUrl: null,
  evidenceIds: [],
  customValues: {},
  private: true,
});

/**
 * POST cms/ambassador/applications: the program's one application; 409 when
 * the program has one. It starts open (the platform works out Interested,
 * Preparing or Ready), or, for a program whose membership was set by hand
 * before the platform worked it out, in the state that membership meant.
 */
export async function createApplication(ctx, request, auth) {
  const loaded = await loadCreate(ctx, request, KINDS.application);
  if (loaded.error) return loaded.error;
  // Control fields for PATCH; on a create they would be stored as data.
  for (const control of ['statusOverride', 'newCycle']) {
    if (control in loaded.value) {
      return json(400, { error: `${control} is accepted only when updating an application` });
    }
  }
  const { refusal, program } = await openProgram(ctx, loaded.value.programId);
  if (refusal) return refusal;
  const stamp = ctx.nowIso();
  const carried = storedState({ status: 'interested' }, program);
  const status = carried === 'open' ? 'interested' : carried;
  const { statusNote, ...fields } = loaded.value;
  const doc = stamped(
    ctx,
    KINDS.application,
    {
      ...applicationDefaults(),
      title: program.name,
      submissionDeadline: program.applicationWindow?.closes || null,
      ...fields,
      status,
      stateModel: STATE_MODEL,
      history: [
        { at: stamp, by: actorName(auth.user), from: null, to: status, note: statusNote || 'Created' },
      ],
    },
    auth
  );
  const first = await createOnce(ctx, doc);
  if (first) return applicationExists(program.name, first);
  await ctx.audit('ambassador_application_created', auth, request, {
    applicationId: doc.id,
    programId: doc.programId,
    status,
  });
  return json(200, { success: true, id: doc.id, item: viewOf(doc, await readSurroundings(ctx)) });
}

/** The dates a decision carries; the only fields a frozen application takes, and only with the decision. */
const DECISION_DATES = ['decisionDate', 'startDate', 'expirationDate', 'renewalDate'];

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

/** The updates that file the finished cycle inside the record and reopen it as an application. */
function newCycleUpdates(existing, state, program, stamp) {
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
    submissionDeadline: program?.applicationWindow?.closes || null,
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
function moveUpdates(move, existing, updates, { stamp, today }) {
  if (move === 'open') return { status: 'interested', submittedAt: null };
  const unset = (field) => !updates[field] && !existing[field];
  if (move === 'submitted') {
    return {
      status: 'submitted',
      submittedAt: stamp,
      ...(unset('applicationDate') ? { applicationDate: today } : {}),
    };
  }
  return { status: move, ...(unset('decisionDate') ? { decisionDate: today } : {}) };
}

/**
 * History held to HISTORY_MAX rows. The oldest "saved into the repository"
 * events go first, so a move (Submitted, Accepted) is never pushed out by them.
 */
function trimmedHistory(rows) {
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

/**
 * A save checked against the rules of lifecycle.js. `{ refusal }`, or
 * `{ updates }` to write: the fields sent, what the move or the new cycle
 * adds, and the history rows that record it.
 *
 * @param {object} input
 * @param {object} input.existing the stored application
 * @param {object|null} input.program its program, with its state worked out
 * @param {string} input.shown the state the application reads as today
 * @param {object} input.sent the cleaned body, control fields included
 */
export function planSave({ existing, program, shown, sent, override, stamp, today, actor }) {
  const { statusNote, statusOverride: _override, newCycle, ...updates } = sent;
  const state = storedState(existing, program);
  const move = askedMove(updates.status, state);
  delete updates.status;
  const rows = [];
  const row = (to, note, extra = {}) =>
    rows.push({ at: stamp, by: actor, from: shown, to, note, ...extra });

  if (newCycle) {
    if (move || Object.keys(updates).length > 0) {
      return refusal(
        400,
        'ONE_CHANGE',
        'Starting a new application is a save of its own: send it with no other change'
      );
    }
    const gate = newCycleGate(existing, state, today);
    if (!DECIDED_STATES.includes(state)) {
      return refusal(400, 'NOT_DECIDED', 'A new application starts only after this one is Accepted or Denied');
    }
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
    Object.assign(updates, newCycleUpdates(existing, state, program, stamp));
    row('interested', statusNote || 'Started a new application; the finished one was filed in this record');
  } else if (move) {
    const refused = moveRefusal(state, move, override);
    if (refused) return refused;
    if (state === 'submitted') {
      const frozen = frozenRefusal(move, Object.keys(updates));
      if (frozen) return frozen;
    }
    Object.assign(updates, moveUpdates(move, existing, updates, { stamp, today }));
    const corrected = !movesFrom(state).includes(move === 'open' ? 'preparing' : move);
    row(move === 'open' ? 'preparing' : move, statusNote || '', corrected ? { override: true } : {});
  } else if (state === 'submitted' && Object.keys(updates).length > 0) {
    return frozenRefusal(null, Object.keys(updates));
  } else if (DECIDED_STATES.includes(state)) {
    // A profile repository keeps the time of what is saved into it.
    const saved = PROFILE_EVENT_FIELDS.filter((field) => field in updates);
    if (saved.length) row(state, `Saved: ${saved.join(', ')}`, { event: 'saved' });
  }

  // A record from before this model is written in the current shape on its first save.
  if (existing.stateModel !== STATE_MODEL) {
    updates.stateModel = STATE_MODEL;
    if (!('status' in updates)) updates.status = state === 'open' ? 'interested' : state;
    // What the record said before, kept so the carry-over can be checked or undone by hand.
    if (existing.status) updates.statusBefore = existing.status;
    if (existing.status !== updates.status && rows.length === 0) {
      row(shown, 'Carried over to the current states', { event: 'converted' });
    }
  }
  if (rows.length) {
    const history = Array.isArray(existing.history) ? existing.history : [];
    updates.history = trimmedHistory([...history, ...rows]);
  }
  return { updates, moved: move || (newCycle ? 'new-cycle' : null) };
}

/**
 * What refuses a patch before anything is written: an override from below
 * super_admin, or a move to a program that does not exist, is locked or has
 * an application already. The response, or null.
 */
async function patchRefusal(ctx, { auth, updates, existing }) {
  if (updates.statusOverride && !satisfiesRole(auth.role, 'super_admin')) {
    return json(403, { error: 'Correcting a state outside the usual moves needs super_admin' });
  }
  if (!updates.programId || updates.programId === existing.programId) return null;
  return (await openProgram(ctx, updates.programId, existing.id)).refusal ?? null;
}

/** The 409 for a save made from a copy of the application that is no longer the stored one. Nothing was written. */
const changedSinceRead = () =>
  json(409, {
    error: 'The application changed since it was read; reload and try again',
    code: 'CONFLICT',
  });

/**
 * The 409 when the save names the version it was made from (an If-Match
 * header with the `_etag` the page read) and that is no longer the stored
 * version, or null. The page sends one with a change to `evidenceIds`,
 * which is saved whole: without it, a tick in a tab holding an older copy
 * would drop what another tab attached since (#1983). `*` and no header
 * name no version.
 */
function olderCopyRefusal(request, existing) {
  const tags = parseIfMatch(request.headers?.get?.('if-match'));
  if (!tags || tags.includes('*') || satisfiesIfMatch(tags, existing)) return null;
  return changedSinceRead();
}

/**
 * PATCH cms/ambassador/applications/{id}: a save, checked by planSave.
 *
 * `status` in the body is a move the owner confirms: Submitted (which
 * freezes the application), from Submitted back to Preparing or on to
 * Accepted or Denied, each written to history[] with its note. Interested,
 * Preparing and Ready are the platform's and are never set here. With
 * `statusOverride: true` (super_admin only, the Settings tab) a decision can
 * be corrected. `newCycle: true` starts a new application in a record that
 * is Accepted or Denied. With an If-Match header naming a version that is
 * no longer stored, the save is a 409 and nothing is written.
 */
export async function patchApplication(ctx, request, auth) {
  const loaded = await loadPatch(ctx, request, KINDS.application);
  if (loaded.error) return loaded.error;
  const { id, existing } = loaded;
  const refused =
    olderCopyRefusal(request, existing) ||
    (await patchRefusal(ctx, { auth, updates: loaded.updates, existing }));
  if (refused) return refused;
  const around = await readSurroundings(ctx);
  const stamp = ctx.nowIso();
  const plan = planSave({
    existing,
    program: around.byId.get(existing.programId) || null,
    shown: viewOf(existing, around).status,
    sent: loaded.updates,
    override: Boolean(loaded.updates.statusOverride),
    stamp,
    today: around.today,
    actor: actorName(auth.user),
  });
  if (plan.refusal) return plan.refusal;
  // The history rows were derived from `existing`: write only if that is
  // still what is stored, so two saves at once cannot each append to the
  // same old history and the later one erase the first.
  let updated;
  try {
    updated = await ctx.store.patchDoc(
      CONTAINER,
      id,
      { ...plan.updates, updatedAt: stamp },
      existing._etag ? { ifMatch: existing._etag } : {}
    );
  } catch (error) {
    if (isPreconditionFailed(error)) return changedSinceRead();
    throw error;
  }
  await ctx.audit('ambassador_application_updated', auth, request, {
    applicationId: id,
    fields: Object.keys(plan.updates),
    transition: plan.moved ? { from: existing.status, to: plan.moved } : null,
  });
  // The saved record's state is read with itself in place of the copy the surroundings held.
  const applications = around.applications.map((a) => (a.id === id ? updated : a));
  const byId = new Map(
    programsWithState([...around.byId.values()], applications, around.today).map((p) => [p.id, p])
  );
  return json(200, { success: true, item: viewOf(updated, { ...around, byId }) });
}
