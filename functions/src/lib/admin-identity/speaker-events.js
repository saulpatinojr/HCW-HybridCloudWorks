/**
 * speaker-events.js — the speaker-event write RPCs (upsertSpeakerEvent /
 * deleteSpeakerEvent), ported from Site-Main cms-functions.js (:6171,
 * :6236). Each handler body is a module-level function over `ctx` (guard,
 * store, now, actor); the factory at the bottom only wires them.
 */
import { json } from '../http/admin-handler.js';
import { errorResponse } from '../http/error-response.js';
import { checkSpeakerEventUpsert, syncFillFor } from './speaker-event-rules.js';
import { recordMutationAudit } from '../audit.js';

/**
 * The write itself. `merge === false` is `set(..., {merge:false})` — a full
 * replace, with creation stamps. A merge patches an existing document; a
 * merge that creates is still a creation, so it is stamped as one.
 */
async function writeSpeakerEvent(store, { docId, payload, merge, created }) {
  const existing = merge === false ? null : await store.readDoc('speakerevents', docId, docId);
  if (existing) {
    await store.patchDoc('speakerevents', docId, payload);
    return { existing, isNew: false };
  }
  await store.upsertDoc('speakerevents', { id: docId, ...payload, ...created });
  return { existing: null, isNew: true };
}

/** How many times a sync reads and tries again when another save got there first. */
export const SYNC_WRITE_ATTEMPTS = 3;

/**
 * A sync's write (#1966). The decision is made from the record as it is
 * stored now, not from the list the browser loaded, so a talk saved in
 * another tab after the page opened is never replaced:
 * - no stored record: create it, with `createDoc`, which fails (409) when
 *   another save has just created it, instead of replacing that save;
 * - a stored record: fill only the empty fields the service owns
 *   (syncFillFor), with `ifMatch` on the version that was read, so a save
 *   that lands in between makes this write fail (412) rather than be undone.
 * Either failure reads the record again and decides again, a few times.
 * Answers `{ existing, isNew, written, outcome }`, or throws `{ code: 409 }`
 * when the record kept changing.
 */
async function writeSyncedSpeakerEvent(store, { docId, sent, stamps, created }) {
  for (let attempt = 0; attempt < SYNC_WRITE_ATTEMPTS; attempt += 1) {
    const existing = await store.readDoc('speakerevents', docId, docId);
    try {
      if (!existing) {
        await store.createDoc('speakerevents', { id: docId, ...sent, ...stamps, ...created });
        return { existing: null, isNew: true, written: sent, outcome: 'created' };
      }
      const fill = syncFillFor(existing, sent);
      if (Object.keys(fill).length === 0) {
        return { existing, isNew: false, written: {}, outcome: 'unchanged' };
      }
      await store.patchDoc('speakerevents', docId, { ...fill, ...stamps }, { ifMatch: existing._etag });
      return { existing, isNew: false, written: fill, outcome: 'filled' };
    } catch (error) {
      if (error?.code !== 409 && error?.code !== 412) throw error;
    }
  }
  throw Object.assign(new Error('speaker event kept changing during a sync'), { code: 409 });
}

/** POST /api/upsertSpeakerEvent — merge by default, replace on merge:false, create-or-fill on fromSync. */
async function upsertSpeakerEvent(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;

  try {
    const body = (await request.json().catch(() => null)) || {};
    const checked = checkSpeakerEventUpsert(body);
    if (checked.error) return json(400, { error: checked.error });

    const nowIso = ctx.now().toISOString();
    const by = ctx.actor(auth.user);
    const stamps = { updatedAt: nowIso, updatedBy: by };
    const created = { createdAt: nowIso, createdBy: by };
    const writeResult = checked.fromSync
      ? await writeSyncedSpeakerEvent(ctx.store, {
          docId: checked.docId,
          sent: checked.value,
          stamps,
          created,
        })
      : {
          ...(await writeSpeakerEvent(ctx.store, {
            docId: checked.docId,
            merge: checked.merge,
            payload: { ...checked.value, ...stamps },
            created,
          })),
          written: checked.value,
        };
    if (writeResult.outcome === 'unchanged') {
      return json(200, { success: true, docId: checked.docId, outcome: 'unchanged' });
    }

    await recordMutationAudit(ctx.store, {
      action: 'speaker_event_upserted',
      actor: auth.user,
      resource: `speakerevents:${checked.docId}`,
      before: writeResult.existing,
      after: { id: checked.docId, ...writeResult.written, ...stamps },
      details: {
        docId: checked.docId,
        merge: checked.fromSync ? true : checked.merge,
        isNew: writeResult.isNew,
        fromSync: checked.fromSync,
      },
      now: ctx.now,
      uuid: ctx.uuid,
      context,
    });

    return json(200, { success: true, docId: checked.docId, outcome: writeResult.outcome });
  } catch (error) {
    if (error?.code === 409) {
      return json(409, { error: 'This talk was changed while the sync ran. Run Sync again.' });
    }
    return errorResponse(context, 'Failed to save speaker event', error, 500, request);
  }
}

/** POST /api/deleteSpeakerEvent */
async function deleteSpeakerEvent(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;

  try {
    const body = (await request.json().catch(() => null)) || {};
    const { docId } = body;
    if (!docId || typeof docId !== 'string') {
      return json(400, { error: 'docId required' });
    }

    const existing = await ctx.store.readDoc('speakerevents', docId, docId);
    if (!existing) {
      return json(404, { error: `speakerevents/${docId} not found` });
    }

    await ctx.store.deleteDoc('speakerevents', docId);
    await recordMutationAudit(ctx.store, {
      action: 'speaker_event_deleted',
      actor: auth.user,
      resource: `speakerevents:${docId}`,
      before: existing,
      after: null,
      details: { docId },
      now: ctx.now,
      uuid: ctx.uuid,
      context,
    });
    return json(200, { success: true, docId, deletedBy: ctx.actor(auth.user) });
  } catch (error) {
    return errorResponse(context, 'Failed to delete speaker event', error, 500, request);
  }
}

/** @param {{ guard: object, store: object, now: () => Date, actor: (user: object) => string }} ctx */
export function createSpeakerEventHandlers(ctx) {
  return {
    upsertSpeakerEvent: (request, context) => upsertSpeakerEvent(ctx, request, context),
    deleteSpeakerEvent: (request, context) => deleteSpeakerEvent(ctx, request, context),
  };
}
