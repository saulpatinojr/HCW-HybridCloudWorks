/**
 * Application routes (ADR 0033 §4): the one application record of a
 * program. lifecycle.js says how its state is worked out; this file is where
 * a save is written, once save-plan.js has checked it against those rules.
 */
import { actorName } from '../auth/actor-name.js';
import { satisfiesRole } from '../auth/roles.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { parseIfMatch, satisfiesIfMatch } from '../platform-setting-versions.js';
import { CONTAINER } from './model.js';
import { STATE_MODEL, applicationView, programsWithState, storedState } from './lifecycle.js';
import { planSave } from './save-plan.js';
import { KINDS, byUpdatedDesc, json, loadCreate, loadPatch, stamped } from './steps.js';
import { str } from './fields.js';
import { applicationExists, createOnce, openProgram } from './one-application.js';
import { withLiveSource } from './live-source.js';
import { deadlineMarkFor, startingDeadline } from './deadline.js';

/**
 * What an application's state is worked out from: every program with its
 * own state (a program additional to another reads its parent's), and the
 * evidence on file.
 */
async function readSurroundings(ctx, user) {
  const [programs, applications, stored] = await Promise.all([
    ctx.listPrograms(),
    ctx.listKind('application'),
    ctx.listKind('evidence'),
  ]);
  // Each linked row as its record reads now (live-source.js).
  const evidence = await withLiveSource(ctx, stored, user);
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
export async function listApplications(ctx, request, auth) {
  const programId = str(request.query?.get?.('programId'), 200);
  const status = str(request.query?.get?.('status'), 40);
  const around = await readSurroundings(ctx, auth.user);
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
      // The program's closing date, followed until the owner types their own
      // (deadline.js). A date sent with the create is the owner's already.
      ...startingDeadline(program),
      ...fields,
      ...('submissionDeadline' in fields ? deadlineMarkFor(fields.submissionDeadline, program) : {}),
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
  return json(200, { success: true, id: doc.id, item: viewOf(doc, await readSurroundings(ctx, auth.user)) });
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
  const around = await readSurroundings(ctx, auth.user);
  const stamp = ctx.nowIso();
  const plan = planSave({
    existing,
    program: around.byId.get(existing.programId) || null,
    // A save that moves the application to another program: a deadline sent
    // with it is held against that program's closing date.
    deadlineProgram: around.byId.get(loaded.updates.programId ?? existing.programId) || null,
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
