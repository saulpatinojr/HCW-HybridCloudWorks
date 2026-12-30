/**
 * ai-routing-store.js — the one place the selection document
 * (`admin_settings/ai-routing`) is read and written, shared by the Tasks
 * tab's save (ai-routing.js), a preset being applied and an undo
 * (ai-presets.js). One reader and one writer, so the three cannot store the
 * document by different rules.
 *
 * EVERY WRITE IS GUARDED TWICE. The caller compares the `updatedAt` its page
 * read with the one in force (a 409 when they differ), and the write itself
 * carries the stored document's ETag (the version stamp the database puts on
 * a record), so a save that lands between this read and this write is
 * refused by the database (HTTP 412) and answered as the same 409.
 *
 * EVERY WRITE KEEPS THE DOCUMENT IT REPLACED. The earlier document goes to
 * the head of a short history in a second document of the same container
 * (`ai-routing-presets`, beside the saved presets), with when, who and what
 * replaced it, so the change can be undone. The history is bounded
 * (lib/ai/presets.js MAX_HISTORY) and holds only the choices: no key, no
 * prompt, no answer.
 *
 * WHICH COMES FIRST DEPENDS ON WHO ASKS. A preset and an undo change many
 * tasks at once, so they keep the earlier document FIRST (`keepFirst`) and
 * change nothing when it cannot be kept; a row left behind by a change that
 * then lost to another save is a spare copy and does no harm. The Tasks
 * tab's own save is as it was: the save comes first and stands, and the
 * answer says when the earlier document was not kept.
 */
import {
  FEATURES_DOC_ID,
  PROVIDERS_CONTAINER,
  ROUTING_DOC_ID,
  SETTINGS_CONTAINER,
  resolveProviderOrder,
  selectionFrom,
} from '../ai/ai-config.js';
import { SELECTION_VERSION } from '../ai/selection.js';
import { CLAUDE_FIRST_MARK } from '../ai/selection-normalize.js';
import { cleanHistoryRow, cleanStoredPreset, sameChoices, withHistoryRow } from '../ai/presets.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { readModelCatalog } from '../ai/model-catalog-doc.js';
import { actorName } from '../auth/actor-name.js';
import { errorFacts } from '../http/error-response.js';

/** The saved presets and the undo history: one document beside the selection document. */
export const PRESETS_DOC_ID = 'ai-routing-presets';

/**
 * The model catalogue as the router reads it, so what a save judges eligible
 * is what a call will. A catalogue that cannot be read is null, as in the
 * config loader: the save then judges every model by the code table.
 */
async function readCatalogOrNull(ctx, context) {
  try {
    return await readModelCatalog({ store: ctx.store, now: ctx.now });
  } catch (error) {
    context?.error?.('putAiRouting: could not read the model catalogue:', errorFacts(error));
    return null;
  }
}

/** The three documents the current selection is derived from (a v1 store migrates in memory), and the catalogue. */
export async function readCurrent(ctx, context) {
  const [stored, providers, features, catalog] = await Promise.all([
    ctx.store.readDoc(SETTINGS_CONTAINER, ROUTING_DOC_ID, ROUTING_DOC_ID),
    ctx.store.queryDocs(PROVIDERS_CONTAINER, 'SELECT * FROM c'),
    ctx.store.readDoc(SETTINGS_CONTAINER, FEATURES_DOC_ID, FEATURES_DOC_ID),
    readCatalogOrNull(ctx, context),
  ]);
  const cards = Array.isArray(providers) ? providers : [];
  return {
    stored,
    cards,
    catalog,
    selection: selectionFrom({ providers: cards, features: features || null, routing: stored || null }),
  };
}

/**
 * What holds a key and is switched on, for the "would have no model" rule
 * (§6): the chat providers with a key and a switch, joined by the media
 * providers with a key, which have no switch (ADR 0034 slice 5, #860) —
 * the same union the router resolves with.
 */
export function availabilityFor(ctx, cards) {
  const keyed = typeof ctx.availableProviders === 'function' ? ctx.availableProviders() : null;
  if (!Array.isArray(keyed)) return undefined;
  const media =
    typeof ctx.availableMediaProviders === 'function' ? ctx.availableMediaProviders() : [];
  return {
    keyed: [...keyed, ...media],
    enabled: [...resolveProviderOrder(cards, keyed).order, ...media],
  };
}

/** The 409 for a page that did not have the latest document. */
export const changedElsewhere = (updatedAt) => ({
  status: 409,
  body: {
    error: 'The selection document changed since it was read; reload and apply the change again.',
    updatedAt,
  },
});

/** Write a document over the one that was read; false when someone else wrote it in between. */
async function writeIfUnchanged({ store }, stored, document) {
  if (!stored?._etag || typeof store.replaceDocIfMatch !== 'function') {
    await store.upsertDoc(SETTINGS_CONTAINER, document);
    return true;
  }
  try {
    await store.replaceDocIfMatch(SETTINGS_CONTAINER, document);
    return true;
  } catch (error) {
    if (isPreconditionFailed(error)) return false;
    throw error;
  }
}

/** The presets document as it is stored, and its two lists read back clean. */
export async function readKept(ctx) {
  const stored = await ctx.store.readDoc(SETTINGS_CONTAINER, PRESETS_DOC_ID, PRESETS_DOC_ID);
  const list = (raw, clean) => (Array.isArray(raw) ? raw.map(clean).filter(Boolean) : []);
  return {
    stored: stored || null,
    presets: list(stored?.presets, cleanStoredPreset),
    history: list(stored?.history, cleanHistoryRow),
  };
}

/**
 * Change the presets document: read it, apply `change` to its two lists and
 * write it back over what was read. A write that loses to another one is
 * read and applied once more. False when it lost twice.
 *
 * @param {object} ctx
 * @param {(kept: { presets: object[], history: object[] }) => { presets: object[], history: object[] }} change
 */
export async function changeKept(ctx, change) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const kept = await readKept(ctx);
    const next = change({ presets: kept.presets, history: kept.history });
    const written = await writeIfUnchanged(ctx, kept.stored, {
      ...(kept.stored || {}),
      id: PRESETS_DOC_ID,
      presets: next.presets,
      history: next.history,
      updatedAt: ctx.now().toISOString(),
    });
    if (written) return true;
  }
  return false;
}

/** Keep the document a save replaced. Never throws: the save has already happened. */
async function keepPrevious(ctx, row, context) {
  try {
    return await changeKept(ctx, (kept) => ({ ...kept, history: withHistoryRow(kept.history, row) }));
  } catch (error) {
    context?.warn?.('The AI choices were saved, but the earlier ones could not be kept for undo:', errorFacts(error));
    return false;
  }
}

/**
 * Store a checked selection over the one that was read, and keep the one it
 * replaced. Answers `{ notKept: true }` when `keepFirst` was asked for and
 * the earlier document could not be kept (nothing was changed),
 * `{ conflict: true }` when the stored document changed in between, and
 * otherwise the stored selection with whether the earlier one was kept
 * (`null` when the choices did not change, so there was nothing to keep).
 *
 * @param {object} ctx
 * @param {{ current: object, selection: object, user: object, keepFirst?: boolean,
 *           change?: { kind?: string, label?: string } }} save
 *   `current` as readCurrent answered; `selection` normalised and validated.
 */
export async function commitSelection(ctx, { current, selection, user, change, keepFirst = false }, context) {
  const at = ctx.now().toISOString();
  const by = actorName(user);
  const next = { ...selection, claudeFirst: CLAUDE_FIRST_MARK, updatedAt: at, updatedBy: by };
  const changes = !sameChoices(current.selection, next);
  const keep = () => keepPrevious(ctx, { id: ctx.uuid(), at, by, change, previous: current.selection }, context);
  if (keepFirst && changes && !(await keep())) return { notKept: true };
  // A full replace rather than a patch: the stored v1 `routes` map has to
  // leave the document, not linger beside the v2 fields; the Cosmos
  // system fields of the stored document are kept.
  const base = { ...(current.stored || {}) };
  delete base.routes;
  const written = await writeIfUnchanged(ctx, current.stored, {
    ...base,
    id: ROUTING_DOC_ID,
    version: SELECTION_VERSION,
    ...next,
  });
  if (!written) return { conflict: true };
  ctx.aiConfigChanged();
  if (!changes) return { selection: next, kept: null };
  return { selection: next, kept: keepFirst ? true : await keep() };
}
