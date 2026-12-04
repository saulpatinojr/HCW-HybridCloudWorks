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
import { isLostWriteRace } from '../cosmos-precondition.js';
import { parseIfMatch, satisfiesIfMatch } from '../platform-setting-versions.js';

/** True when the store refused a write because the record is gone (404). */
const isGone = (error) => error?.code === 404 || error?.statusCode === 404;

/**
 * The write itself. `merge === false` is `set(..., {merge:false})` — a full
 * replace, with creation stamps. A merge patches an existing document; a
 * merge that creates is still a creation, so it is stamped as one.
 */
async function writeSpeakerEvent(store, { docId, payload, merge, created }) {
  const existing = merge === false ? null : await store.readDoc('speakerevents', docId, docId);
  if (existing) {
    try {
      await store.patchDoc('speakerevents', docId, payload);
    } catch (error) {
      // Deleted between the read and the patch (#2016): "not found", not a fault.
      if (isGone(error)) return { existing, isNew: false, outcome: 'gone' };
      throw error;
    }
    return { existing, isNew: false };
  }
  await store.upsertDoc('speakerevents', { id: docId, ...payload, ...created });
  return { existing: null, isNew: true };
}

/**
 * A save that names the version of the talk it was made from (#2016): the
 * talk form sends the `_etag` of the record it opened (`ifMatch` in the body,
 * or an If-Match header), or `createOnly: true` when it opened a talk that
 * was not stored yet. Then the save is written only if the stored record is
 * still that version (or still missing), so empty boxes on a form opened
 * before another tab or a sync saved the talk never replace what was saved.
 * Answers the same shape as writeSpeakerEvent, with `outcome: 'changed'` and
 * nothing written when the talk is no longer the version the form opened.
 */
async function writeGuardedSpeakerEvent(store, { docId, payload, merge, created, tags }) {
  try {
    if (!tags) {
      await store.createDoc('speakerevents', { id: docId, ...payload, ...created });
      return { existing: null, isNew: true };
    }
    const existing = await store.readDoc('speakerevents', docId, docId);
    if (!satisfiesIfMatch(tags, existing)) return { existing, isNew: false, outcome: 'changed' };
    if (merge === false) {
      await store.replaceDocIfMatch('speakerevents', { id: docId, ...payload, ...created, _etag: existing._etag });
    } else {
      await store.patchDoc('speakerevents', docId, payload, { ifMatch: existing._etag });
    }
    return { existing, isNew: false };
  } catch (error) {
    // Created (409), changed (412) or deleted (404) since the form opened it.
    if (isLostWriteRace(error) || isGone(error)) {
      return { existing: null, isNew: false, outcome: 'changed' };
    }
    throw error;
  }
}

/** The entity-tags in an If-Match value that are quoted, as a stored `_etag` is; null for none. */
function quotedTags(value) {
  const tags = (parseIfMatch(typeof value === 'string' ? value : null) || []).filter(
    (tag) => tag.length > 2 && tag.startsWith('"') && tag.endsWith('"')
  );
  return tags.length ? tags : null;
}

/**
 * The version a save names: `{ tags }` from an If-Match header or the body's
 * `ifMatch` (the header wins), `{ tags: null }` for `createOnly: true`, or null
 * when the save names no version and is written as before. Only a quoted
 * entity-tag names a version (a stored `_etag` is always one); `*` names no
 * particular version, so it is read as no version at all, as the Ambassador
 * applications route reads it.
 */
function namedVersion(request, body) {
  const tags = quotedTags(request.headers?.get?.('if-match')) || quotedTags(body.ifMatch);
  if (tags) return { tags };
  if (body.createOnly === true) return { tags: null };
  return null;
}

/** How many times a sync reads and tries again when another save got there first. */
export const SYNC_WRITE_ATTEMPTS = 3;

/** What a sync is told when the talk changed under every one of its tries. */
const SYNC_CONFLICT = 'This talk was changed while the sync ran. Run Sync again.';

/** What the talk form is told when the talk is no longer the version it opened (#2016). */
const TALK_CHANGED =
  'This talk was changed or deleted somewhere else since you opened it, so nothing was saved. ' +
  'The page has read it again; check the form and save again.';

/** What a save is told when the talk was deleted while it was being written (#2016). */
const TALK_GONE = 'This talk was deleted while it was being saved, so nothing was saved.';

/** The answer for each outcome that is not a success. */
const REFUSALS = {
  conflict: () => json(409, { error: SYNC_CONFLICT }),
  changed: () => json(412, { code: 'CONFLICT', error: TALK_CHANGED }),
  gone: () => json(404, { code: 'NOT_FOUND', error: TALK_GONE }),
};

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
 * A sync that meant to fill a talk it loaded (`merge` not false) never
 * creates one: when the talk has been deleted since the page loaded, the
 * answer is `unchanged`, because a record made from the few fields a fill
 * sends would stay hidden and without a status (#2016). A talk deleted
 * between the read and the fill answers `gone` (404), not a failure.
 * Answers `{ existing, isNew, written, outcome }`. `written` is null when
 * nothing was written: there was nothing to fill (`unchanged`), the record
 * changed under every try (`conflict`), or it was deleted (`gone`).
 */
async function writeSyncedSpeakerEvent(store, { docId, sent, stamps, created, mayCreate }) {
  for (let attempt = 0; attempt < SYNC_WRITE_ATTEMPTS; attempt += 1) {
    const existing = await store.readDoc('speakerevents', docId, docId);
    if (!existing && !mayCreate) {
      return { existing: null, isNew: false, written: null, outcome: 'unchanged' };
    }
    try {
      if (!existing) {
        await store.createDoc('speakerevents', { id: docId, ...sent, ...stamps, ...created });
        return { existing: null, isNew: true, written: sent, outcome: 'created' };
      }
      const fill = syncFillFor(existing, sent);
      if (Object.keys(fill).length === 0) {
        return { existing, isNew: false, written: null, outcome: 'unchanged' };
      }
      await store.patchDoc('speakerevents', docId, { ...fill, ...stamps }, { ifMatch: existing._etag });
      return { existing, isNew: false, written: fill, outcome: 'filled' };
    } catch (error) {
      if (isGone(error)) return { existing, isNew: false, written: null, outcome: 'gone' };
      if (!isLostWriteRace(error)) throw error;
    }
  }
  return { existing: null, isNew: false, written: null, outcome: 'conflict' };
}

/**
 * The checked save, written and recorded: a sync's create-or-fill, or the
 * ordinary merge or replace. Answers the write's result; the change is
 * recorded only when something was written.
 */
async function saveSpeakerEvent(ctx, checked, user, context, version) {
  const nowIso = ctx.now().toISOString();
  const by = ctx.actor(user);
  const stamps = { updatedAt: nowIso, updatedBy: by };
  const created = { createdAt: nowIso, createdBy: by };
  const { docId, fromSync } = checked;
  const write = fromSync
    ? await writeSyncedSpeakerEvent(ctx.store, {
        docId,
        sent: checked.value,
        stamps,
        created,
        mayCreate: checked.merge === false,
      })
    : await writeFormSave(ctx.store, checked, { stamps, created, version });
  if (!write.written) return write;

  await recordMutationAudit(ctx.store, {
    action: 'speaker_event_upserted',
    actor: user,
    resource: `speakerevents:${docId}`,
    before: write.existing,
    after: { id: docId, ...write.written, ...stamps },
    details: { docId, merge: fromSync ? true : checked.merge, isNew: write.isNew, fromSync },
    now: ctx.now,
    uuid: ctx.uuid,
    context,
  });
  return write;
}

/** An ordinary save: guarded when it names a version, written as before when not. */
async function writeFormSave(store, checked, { stamps, created, version }) {
  const spec = {
    docId: checked.docId,
    merge: checked.merge,
    payload: { ...checked.value, ...stamps },
    created,
  };
  const write = version
    ? await writeGuardedSpeakerEvent(store, { ...spec, tags: version.tags })
    : await writeSpeakerEvent(store, spec);
  return { ...write, written: write.outcome ? null : checked.value };
}

/** POST /api/upsertSpeakerEvent — merge by default, replace on merge:false, create-or-fill on fromSync. */
async function upsertSpeakerEvent(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;

  try {
    const body = (await request.json().catch(() => null)) || {};
    const checked = checkSpeakerEventUpsert(body);
    if (checked.error) return json(400, { error: checked.error });

    // Only a sync's own "kept changing" is answered 409, and only a save that
    // named a version is answered 412. A 409 or 412 the store gives any other
    // save is an ordinary failure, and takes the catch below.
    const version = checked.fromSync ? null : namedVersion(request, body);
    const { outcome } = await saveSpeakerEvent(ctx, checked, auth.user, context, version);
    const refusal = REFUSALS[outcome];
    return refusal ? refusal() : json(200, { success: true, docId: checked.docId, outcome });
  } catch (error) {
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
