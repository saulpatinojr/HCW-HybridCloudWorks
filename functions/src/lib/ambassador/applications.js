/**
 * Application routes (ADR 0033 §4): one pursuit of one program, with the
 * status machine. A status in a patch is a transition, checked against
 * APPLICATION_TRANSITIONS and appended to history[]; every other field is a
 * plain patch.
 */
import { actorName } from '../auth/actor-name.js';
import { satisfiesRole } from '../auth/roles.js';
import { isAlreadyExists, isPreconditionFailed } from '../cosmos-precondition.js';
import { parseIfMatch, satisfiesIfMatch } from '../platform-setting-versions.js';
import { APPLICATION_TRANSITIONS, canTransition, CONTAINER, programGate } from './model.js';
import { KINDS, byUpdatedDesc, json, loadCreate, loadPatch, stamped } from './steps.js';
import { str } from './fields.js';

/**
 * An application for a program additional to another (a role open only to
 * the parent's members) may start only while the parent's membership is
 * Active: the 409 to answer otherwise, naming the Settings step that opens
 * it, or null.
 */
async function parentLocked(ctx, program) {
  if (!program.parentProgramId) return null;
  const parent = await ctx.readKind('program', program.parentProgramId);
  const gate = programGate(program, parent);
  if (gate.unlocked) return null;
  const parentName = gate.parent.name || program.parentProgramId;
  return json(409, {
    code: 'PARENT_NOT_ACTIVE',
    error: `${program.name} is additional to ${parentName}: set that membership to Active on Settings before starting this application.`,
    parentProgramId: program.parentProgramId,
  });
}

/** How many deleted applications of one program are stepped over to find a free id. */
const MAX_ID_TRIES = 100;

/**
 * ONE APPLICATION PER PROGRAM (owner instruction 2026-12-23): the 409 for a
 * second one, naming the first so the page can open it. One application
 * carries a program through every cycle (renewal, a refusal and a new try),
 * so a second would only split its papers and history.
 */
const applicationExists = (programName, applicationId) =>
  json(409, {
    code: 'APPLICATION_EXISTS',
    error: `${programName} already has an application. Open that one: a program has one application, and it carries on through every renewal.`,
    applicationId,
  });

/** The stored application of a program, other than `exceptId`, or null. */
async function applicationOf(ctx, programId, exceptId = null) {
  const rows = await ctx.listKind('application');
  return (
    rows.filter((a) => a.programId === programId && a.id !== exceptId).sort(byUpdatedDesc)[0] ??
    null
  );
}

/**
 * Write a new application under an id made from its program, create-only, so
 * two requests at the same instant meet at the same id and one is refused by
 * the database. An id held by a deleted application, or by one since moved to
 * another program, is passed over for the next number. Answers the id of the
 * application that was there first, or null when this one was written.
 */
async function createOnce(ctx, doc) {
  const base = `application-for-${doc.programId.replace(/[^A-Za-z0-9_-]/g, '-')}`;
  for (let n = 1; n <= MAX_ID_TRIES; n += 1) {
    doc.id = n === 1 ? base : `${base}-${n}`;
    try {
      await ctx.store.createDoc(CONTAINER, doc);
      return null;
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
    }
    const holder = await ctx.readKind('application', doc.id);
    if (holder?.programId === doc.programId) return holder.id;
  }
  throw new Error('no free application id');
}

/** GET cms/ambassador/applications?programId=&status= */
export async function listApplications(ctx, request) {
  const programId = str(request.query?.get?.('programId'), 200);
  const status = str(request.query?.get?.('status'), 40);
  let items = await ctx.listKind('application');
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
 * What refuses a create before anything is written: a control field, a program
 * that does not exist or is locked, or one that has its application already.
 * `{ refusal }`, or `{ program }` when it may go ahead.
 */
async function programForCreate(ctx, value) {
  // A control field for PATCH (patchApplication checks the role); on a
  // create it would be stored as data.
  if ('statusOverride' in value) {
    const error = 'statusOverride is accepted only when updating an application';
    return { refusal: json(400, { error }) };
  }
  const program = await ctx.readKind('program', value.programId);
  if (!program) return { refusal: json(400, { error: `Unknown programId ${value.programId}` }) };
  const locked = await parentLocked(ctx, program);
  if (locked) return { refusal: locked };
  const held = await applicationOf(ctx, program.id);
  return held ? { refusal: applicationExists(program.name, held.id) } : { program };
}

/** POST cms/ambassador/applications — starts as `interested` unless told otherwise; 409 when the program has one. */
export async function createApplication(ctx, request, auth) {
  const loaded = await loadCreate(ctx, request, KINDS.application);
  if (loaded.error) return loaded.error;
  const { refusal, program } = await programForCreate(ctx, loaded.value);
  if (refusal) return refusal;
  const stamp = ctx.nowIso();
  const status = loaded.value.status || 'interested';
  const doc = stamped(
    ctx,
    KINDS.application,
    {
      ...applicationDefaults(),
      title: program.name,
      submissionDeadline: program.applicationWindow?.closes || null,
      ...loaded.value,
      status,
      history: [
        {
          at: stamp,
          by: actorName(auth.user),
          from: null,
          to: status,
          note: loaded.value.statusNote || 'Created',
        },
      ],
    },
    auth
  );
  delete doc.statusNote;
  const first = await createOnce(ctx, doc);
  if (first) return applicationExists(program.name, first);
  await ctx.audit('ambassador_application_created', auth, request, {
    applicationId: doc.id,
    programId: doc.programId,
    status,
  });
  return json(200, { success: true, id: doc.id, item: doc });
}

const TRANSITION_DATES = [
  ['applicationDate', ['submitted']],
  ['decisionDate', ['accepted', 'denied']],
];

/**
 * A status in a patch is a transition: refused when APPLICATION_TRANSITIONS
 * does not list it, otherwise appended to history[] with its note and, for
 * the moves that imply a date, the date defaulted to today. A patch that
 * repeats the current status is a plain patch with the status dropped.
 * Mutates `updates`; answers the refusal to send, or null.
 */
function applyTransition(updates, { existing, statusNote, stamp, actor, today, override }) {
  if (!updates.status || updates.status === existing.status) {
    delete updates.status;
    return null;
  }
  if (!override && !canTransition(existing.status, updates.status)) {
    return json(400, {
      error: `Cannot move an application from ${existing.status} to ${updates.status}`,
      allowed: APPLICATION_TRANSITIONS[existing.status] || [],
    });
  }
  const history = Array.isArray(existing.history) ? existing.history : [];
  updates.history = [
    ...history,
    {
      at: stamp,
      by: actor,
      from: existing.status,
      to: updates.status,
      note: statusNote || '',
      ...(override ? { override: true } : {}),
    },
  ];
  for (const [field, statuses] of TRANSITION_DATES) {
    const unset = !updates[field] && !existing[field];
    if (statuses.includes(updates.status) && unset) updates[field] = today;
  }
  return null;
}

/**
 * What refuses a patch before anything is written: a status override from
 * below super_admin, or a move to a program that does not exist, is locked
 * or has an application already. The response, or null.
 */
async function patchRefusal(ctx, { auth, updates, existing, statusOverride }) {
  if (statusOverride && !satisfiesRole(auth.role, 'super_admin')) {
    return json(403, { error: 'Setting a status outside the transition table needs super_admin' });
  }
  if (!updates.programId || updates.programId === existing.programId) return null;
  const program = await ctx.readKind('program', updates.programId);
  if (!program) return json(400, { error: `Unknown programId ${updates.programId}` });
  const locked = await parentLocked(ctx, program);
  if (locked) return locked;
  const held = await applicationOf(ctx, program.id, existing.id);
  return held ? applicationExists(program.name, held.id) : null;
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
 * PATCH cms/ambassador/applications/{id} — a status in the body is a
 * transition, checked against APPLICATION_TRANSITIONS and appended to
 * history[] with its note; every other field is a plain patch. With
 * `statusOverride: true` (super_admin only — the Settings tab's state
 * select, owner request 2026-10-05) any status is accepted and the history
 * row says so, so a record can be corrected without walking the funnel.
 * With an If-Match header naming a version that is no longer stored, the
 * save is a 409 and nothing is written (olderCopyRefusal).
 */
export async function patchApplication(ctx, request, auth) {
  const loaded = await loadPatch(ctx, request, KINDS.application);
  if (loaded.error) return loaded.error;
  const { id, existing } = loaded;
  const { statusNote, statusOverride, ...updates } = loaded.updates;
  const refusal =
    olderCopyRefusal(request, existing) ||
    (await patchRefusal(ctx, { auth, updates, existing, statusOverride }));
  if (refusal) return refusal;
  const stamp = ctx.nowIso();
  const refused = applyTransition(updates, {
    existing,
    statusNote,
    stamp,
    actor: actorName(auth.user),
    today: ctx.today(),
    override: Boolean(statusOverride),
  });
  if (refused) return refused;
  // The history row above was derived from `existing`: write only if that
  // is still what is stored, so two Settings changes at once cannot each
  // append to the same old history and the later one erase the first.
  let updated;
  try {
    updated = await ctx.store.patchDoc(
      CONTAINER,
      id,
      { ...updates, updatedAt: stamp },
      existing._etag ? { ifMatch: existing._etag } : {}
    );
  } catch (error) {
    if (isPreconditionFailed(error)) return changedSinceRead();
    throw error;
  }
  await ctx.audit('ambassador_application_updated', auth, request, {
    applicationId: id,
    fields: Object.keys(updates),
    transition: updates.status ? { from: existing.status, to: updates.status } : null,
  });
  return json(200, { success: true, item: updated });
}
