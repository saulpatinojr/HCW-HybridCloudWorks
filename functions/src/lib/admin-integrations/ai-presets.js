/**
 * ai-presets.js — presets for the AI choices, and undo (lib/ai/presets.js).
 *
 *   GET    cms/ai-routing/presets                  the presets (built-in and
 *          saved) and the history of earlier documents, by name only.
 *   POST   cms/ai-routing/presets  { name }        save the choices in force
 *          as a named preset.
 *   DELETE cms/ai-routing/presets/{id}             delete a saved preset.
 *   POST   cms/ai-routing/presets/{id}/preview     what applying it would
 *          change: for each task the order today and the order after.
 *   POST   cms/ai-routing/presets/{id}/apply  { updatedAt }
 *   POST   cms/ai-routing/history/{id}/preview     the same, for an undo.
 *   POST   cms/ai-routing/history/{id}/restore  { updatedAt }
 *
 * A PREVIEW WRITES NOTHING. It runs the resolver over the document in force
 * and over the document the change would store, and answers both.
 *
 * AN APPLY AND AN UNDO ARE SAVES OF THE SELECTION DOCUMENT, and nothing
 * else: the same check as the Tasks tab's save (validateSelection, with the
 * "would have no model" rule), the same writer and the same two guards
 * against a change made elsewhere (ai-routing-store.js). `updatedAt` must be
 * the one the preview answered, so what is stored is what was previewed. The
 * earlier version is kept for undo BEFORE the change is written, and a
 * change whose earlier version cannot be kept is refused with nothing
 * changed. No deploy is involved: the router reads the new document on its
 * next call.
 *
 * The role is `editor`, the role the Tasks tab's save asks for, so nobody
 * can change here what they could not change there. No agent key reaches
 * these routes: like `cms/ai-routing` they are not in the key table
 * (agent-content/admin-access.js).
 */
import { validateSelection } from '../ai/selection.js';
import {
  applyPreset,
  BUILT_IN_PRESETS,
  cleanName,
  findPreset,
  historyView,
  nameError,
  presetFromSelection,
  presetView,
  previewChange,
  restoredSelection,
} from '../ai/presets.js';
import { actorName } from '../auth/actor-name.js';
import { json, validBody } from '../http/admin-handler.js';
import { errorFacts } from '../http/error-response.js';
import {
  availabilityFor,
  changeKept,
  changedElsewhere,
  commitSelection,
  readCurrent,
  readKept,
} from './ai-routing-store.js';

const refuse = (status, error, extra = {}) => ({ status, body: { error, ...extra } });

/** GET cms/ai-routing/presets — the two lists, by name, and the date of the document in force. */
async function listPresets(ctx, request, context) {
  const [{ selection }, kept] = await Promise.all([readCurrent(ctx, context), readKept(ctx)]);
  return {
    status: 200,
    body: {
      success: true,
      presets: [...BUILT_IN_PRESETS, ...kept.presets].map(presetView),
      history: kept.history.map(historyView),
      updatedAt: selection.updatedAt ?? null,
    },
  };
}

/** POST cms/ai-routing/presets — keep the choices in force under a name. */
async function savePreset(ctx, request, context, user) {
  const body = validBody(await request.json().catch(() => null));
  const name = cleanName(body?.name);
  const [{ selection }, kept] = await Promise.all([readCurrent(ctx, context), readKept(ctx)]);
  const problem = nameError(name, kept.presets);
  if (problem) return refuse(400, problem);
  const preset = presetFromSelection(selection, {
    id: ctx.uuid(),
    name,
    at: ctx.now().toISOString(),
    by: actorName(user),
  });
  // Checked again inside the write, in case another window saved one meanwhile.
  let late = null;
  const written = await changeKept(ctx, (now) => {
    late = nameError(name, now.presets);
    return late ? now : { ...now, presets: [...now.presets, preset] };
  });
  if (late) return refuse(400, late);
  if (!written) return refuse(409, 'The presets changed in another window. Reload and save it again.');
  return { status: 201, body: { success: true, preset: presetView(preset) } };
}

/** DELETE cms/ai-routing/presets/{id} — a saved preset only; a built-in one stays. */
async function deletePreset(ctx, request) {
  const id = String(request.params?.id || '');
  if (BUILT_IN_PRESETS.some((preset) => preset.id === id)) {
    return refuse(400, 'A built-in preset cannot be deleted.');
  }
  let found = false;
  const written = await changeKept(ctx, (now) => {
    found = now.presets.some((preset) => preset.id === id);
    return { ...now, presets: now.presets.filter((preset) => preset.id !== id) };
  });
  if (!found) return refuse(404, 'That preset is not there any more.');
  if (!written) return refuse(409, 'The presets changed in another window. Reload and delete it again.');
  return { status: 200, body: { success: true } };
}

/**
 * The change a route names, worked out against the document in force:
 * `{ current, next, kept, change }`, or the refusal to answer with.
 */
const PLANS = {
  presets: async (ctx, id, current) => {
    const preset = findPreset(id, (await readKept(ctx)).presets);
    if (!preset) return refuse(404, 'That preset is not there any more.');
    const { next, kept } = applyPreset(preset, current.selection);
    return { current, next, kept, change: { kind: 'preset', label: preset.name } };
  },
  history: async (ctx, id, current) => {
    const row = (await readKept(ctx)).history.find((entry) => entry.id === id);
    if (!row) return refuse(404, 'That earlier version is not kept any more.');
    return { current, next: restoredSelection(row), kept: {}, change: { kind: 'undo', label: row.label } };
  },
};

/** What the save would be judged against: the keys, the switches and the model catalogue. */
const eligibilityOf = (ctx, current) => ({
  availability: availabilityFor(ctx, current.cards),
  catalog: current.catalog,
});

/** POST …/preview — nothing is written. */
function previewOf(ctx, plan) {
  const preview = previewChange({ ...plan, ...eligibilityOf(ctx, plan.current) });
  return {
    status: 200,
    body: { success: true, updatedAt: plan.current.selection.updatedAt ?? null, label: plan.change.label, ...preview },
  };
}

/**
 * Why a change may not be stored, as the answer to send, or null: the date
 * the page read is not the one in force (the date is compared first, as in
 * the Tasks tab's save), or the document would be refused.
 */
function refusal(ctx, plan, body) {
  const inForce = plan.current.selection.updatedAt ?? null;
  if ((body.updatedAt ?? null) !== inForce) return changedElsewhere(inForce);
  const errors = validateSelection({ ...plan.next, updatedAt: null }, eligibilityOf(ctx, plan.current));
  return errors.length ? refuse(400, errors[0], { errors }) : null;
}

/** The answer when the earlier version could not be kept: nothing was changed. */
const NOT_KEPT = refuse(
  503,
  'The earlier version could not be kept for undo, so nothing was changed. Try again in a moment.'
);

/** POST …/apply or …/restore — one save of the selection document. */
async function storeChange(ctx, plan, { request, context, user }) {
  const body = validBody(await request.json().catch(() => null)) || {};
  const refused = refusal(ctx, plan, body);
  if (refused) return refused;
  const selection = { global: plan.next.global, tasks: plan.next.tasks };
  // The earlier version is kept before anything is changed (ai-routing-store.js).
  const saved = await commitSelection(
    ctx,
    { current: plan.current, selection, user, change: plan.change, keepFirst: true },
    context
  );
  const failed = saved.notKept ? NOT_KEPT : saved.conflict && changedElsewhere(null);
  if (failed) return failed;
  return {
    status: 200,
    body: { success: true, selection: saved.selection, updatedAt: saved.selection.updatedAt, kept: saved.kept },
  };
}

/** The last word of each change route, and what it does with the plan. */
const ACTIONS = {
  presets: { preview: previewOf, apply: storeChange },
  history: { preview: previewOf, restore: storeChange },
};

/** POST cms/ai-routing/{presets|history}/{id}/{action}. */
async function changeAction(ctx, source, request, context, user) {
  const act = ACTIONS[source][String(request.params?.action || '')];
  if (!act) return refuse(404, 'Unknown action.');
  const current = await readCurrent(ctx, context);
  const plan = await PLANS[source](ctx, String(request.params?.id || ''), current);
  if (plan.status) return plan;
  return act(ctx, plan, { request, context, user });
}

/** Every route here: the editor role first, then the work, with one sentence for a failure. */
const guarded = (ctx, name, work) => async (request, context) => {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const { status, body } = await work(ctx, request, context, auth.user);
    return json(status, body);
  } catch (error) {
    context.error(`${name} failed:`, errorFacts(error));
    return json(500, { error: 'The AI presets could not be read or changed.' });
  }
};

/**
 * @param {{ guard: object, store: object, now: () => Date, uuid: () => string,
 *           aiConfigChanged: () => void, availableProviders?: () => string[] }} ctx
 */
export function createAiPresetHandlers(ctx) {
  return {
    getAiPresets: guarded(ctx, 'getAiPresets', listPresets),
    saveAiPreset: guarded(ctx, 'saveAiPreset', savePreset),
    deleteAiPreset: guarded(ctx, 'deleteAiPreset', deletePreset),
    aiPresetAction: guarded(ctx, 'aiPresetAction', (c, request, context, user) =>
      changeAction(c, 'presets', request, context, user)
    ),
    aiHistoryAction: guarded(ctx, 'aiHistoryAction', (c, request, context, user) =>
      changeAction(c, 'history', request, context, user)
    ),
  };
}
