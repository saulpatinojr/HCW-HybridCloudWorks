/**
 * ai-routing.js — the selection document, `admin_settings/ai-routing`
 * (lib/ai/selection.js, ADR 0034 §2, #858): the Priority list and each
 * task's mode and chain.
 *
 *   GET answers the version 2 document — a stored v1 document (ADR 0033 §4,
 *   `{ routes }`) migrated in memory from the three documents, nothing
 *   written, `migrated: true` saying so — beside the task catalogue and the
 *   provider list the page renders from.
 *
 *   PUT takes the v2 document `{ version: 2, global, tasks, updatedAt }`,
 *   validated whole (selection.js validateSelection, §6's "would have no
 *   model" rule judged over the catalogue the router reads), normalised and
 *   written; an `updatedAt` that is not the one the page read is a 409 and
 *   nothing is written (§6). Every save is marked as changed to Claude
 *   (ai/claude-first.js), whatever the page sent, so that change never runs
 *   on it again. The stored document is version 2 from the
 *   first save, after which the "Where AI is used" placements and the card
 *   pins no longer reach the router: they were migrated into this document
 *   at that moment, and the document is what the router reads.
 *
 *   Every save keeps the document it replaced, for undo, and is written
 *   over the stored document's version stamp as well (ai-routing-store.js,
 *   which a preset and an undo share: ai-presets.js). The body may carry
 *   `change: { kind, label }`, the page's note of what the save was; it goes
 *   on the kept row and nowhere else. The answer's `kept` says whether the
 *   earlier document was kept: true, false (the save still stands), or null
 *   when no choice changed.
 *
 * The v1 `{ routes }` body the Routing tab sent, and the `routes` view GET
 * answered for it, left with that tab (ADR 0034 slice 4, #859): the Tasks
 * tab reads and writes the v2 document and nothing else sends the v1 shape.
 *
 * Each handler body is a module-level function over `ctx` (guard, store, now,
 * aiConfigChanged, availableProviders); the factory at the bottom only
 * wires them. The resolver's answer per task is a separate read, ai-tasks.js.
 */
import { AI_FEATURES, DEFAULT_PROVIDER_ORDER } from '../ai/ai-config.js';
import { isSelectionV2, normalizeSelection, validateSelection } from '../ai/selection.js';
import { savedSelection } from '../ai/claude-first.js';
import { json, validBody } from '../http/admin-handler.js';
import { errorFacts } from '../http/error-response.js';
import { availabilityFor, changedElsewhere, commitSelection, readCurrent } from './ai-routing-store.js';

const BODY_SHAPE =
  'Body must be a version 2 selection document { version: 2, global: { priority: [{ provider, model? }] }, tasks, updatedAt }';

/** The answer both verbs send: the v2 document. */
function answer(selection, extra = {}) {
  return { success: true, selection, updatedAt: selection.updatedAt, ...extra };
}

/**
 * GET /api/cms/ai-routing — the selection document (version 2). `migrated`
 * says the stored document is still v1 (or absent) and what is returned
 * was derived in memory. The task catalogue travels with the answer for the
 * same reason getAiFeatures sends it: one list, the server's.
 */
async function getAiRouting(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const { stored, selection } = await readCurrent(ctx, context);
    return json(
      200,
      answer(selection, {
        migrated: !isSelectionV2(stored),
        catalogue: AI_FEATURES,
        providers: DEFAULT_PROVIDER_ORDER,
      })
    );
  } catch (error) {
    context.error('getAiRouting failed:', errorFacts(error));
    return json(500, { error: 'Failed to read AI routing' });
  }
}

/**
 * The next document for a PUT body, or `{ status, body }` to answer with:
 * validated whole (§6) over the catalogue the router reads, so a save never
 * accepts a chain a call would turn away, and its `updatedAt` must be the
 * one the page read. The date is compared before the choices are judged: a
 * page left open over a change would otherwise be told its old choices are
 * wrong (a model that has since gone, say) when the answer is to reload. Only
 * a body that is not such a document at all is refused before that.
 */
function nextSelection(ctx, body, current) {
  const malformed = validateSelection(body);
  if (malformed.length) return { status: 400, body: { error: malformed[0], errors: malformed } };
  if ((body.updatedAt ?? null) !== (current.selection.updatedAt ?? null)) {
    return changedElsewhere(current.selection.updatedAt);
  }
  const eligibility = { availability: availabilityFor(ctx, current.cards), catalog: current.catalog };
  const errors = validateSelection(body, eligibility);
  if (errors.length) return { status: 400, body: { error: errors[0], errors } };
  return { selection: savedSelection(normalizeSelection(body), current.selection) };
}

/**
 * PUT /api/cms/ai-routing — the v2 document (header). Same role as the
 * feature switches.
 */
async function putAiRouting(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const body = validBody(await request.json().catch(() => null));
    if (!body) return json(400, { error: BODY_SHAPE });

    const current = await readCurrent(ctx, context);
    const next = nextSelection(ctx, body, current);
    if (next.status) return json(next.status, next.body);

    // `change` is the page's note of what the save was (one task, a whole
    // group); it goes on the history row and nowhere else.
    const saved = await commitSelection(
      ctx,
      { current, selection: next.selection, user: auth.user, change: body.change },
      context
    );
    const result = saved.conflict
      ? changedElsewhere(null)
      : { status: 200, body: answer(saved.selection, { kept: saved.kept }) };
    return json(result.status, result.body);
  } catch (error) {
    context.error('putAiRouting failed:', errorFacts(error));
    return json(500, { error: 'Failed to save AI routing' });
  }
}

/**
 * @param {{ guard: object, store: object, now: () => Date, aiConfigChanged: () => void,
 *           availableProviders?: () => string[] }} ctx
 */
export function createAiRoutingHandlers(ctx) {
  return {
    getAiRouting: (request, context) => getAiRouting(ctx, request, context),
    putAiRouting: (request, context) => putAiRouting(ctx, request, context),
  };
}
