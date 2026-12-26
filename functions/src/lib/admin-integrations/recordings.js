/**
 * recordings.js — the recordings routes of the admin integrations surface
 * (RecordingsPage.jsx, the Recording Hub): list, create, read one for a
 * form that picked it, and the routing patch. The field rules are in
 * ./recording-rules.js.
 *
 * Each handler body is a module-level function over `ctx` (guard, store, now,
 * uuid); the factory at the bottom only wires them.
 */
import { json, LIST_WINDOW, validBody } from '../http/admin-handler.js';
import { recordMutationAudit } from '../audit.js';
import { errorFacts } from '../http/error-response.js';
import { hasTranscript, isReadableRecordingId, recordingSummary } from './recording-picks.js';
import { plaudToolCaller, readPlaudSummary } from '../podcast/plaud-note.js';
import { validateRecordingCreate, validateRecordingPatch } from './recording-rules.js';

/** A stamp as epoch ms for sorting, 0 when missing or unreadable. Also used by the usage list. */
export const dateValue = (v) => {
  if (!v) return 0;
  const parsed = new Date(v);
  return Number.isNaN(parsed.getTime()) ? 0 : parsed.getTime();
};

/** GET /api/cms/recordings — local library, newest first. */
async function listRecordings(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const limit = Math.min(Math.max(Number(request.query.get('limit')) || 100, 1), 500);
    const items = await ctx.store.queryDocs('recordings', `SELECT TOP ${LIST_WINDOW} * FROM c`, []);
    const sorted = items
      .sort((a, b) => dateValue(b.createdAt) - dateValue(a.createdAt))
      .slice(0, limit);
    return json(200, {
      success: true,
      items: sorted,
      total: sorted.length,
    });
  } catch (error) {
    context.error('listRecordings failed:', errorFacts(error));
    return json(500, { error: 'Failed to list recordings' });
  }
}

/**
 * The Plaud summary to keep with a new copy of a library recording (ADR
 * 0055): asked for only when the request names the Plaud recording and
 * brings no summary of its own. `{}` when there is none, which is fine.
 */
async function plaudSummaryFor(ctx, doc) {
  if (doc.source !== 'plaud_mcp' || !doc.plaudId || doc.summary) return {};
  const callTool = ctx.callPlaudTool || plaudToolCaller(ctx.store);
  const summary = await readPlaudSummary({ callTool, recordingId: doc.plaudId });
  return summary ? { summary } : {};
}

const lengthOf = (value) => (typeof value === 'string' ? value.length : 0);

/**
 * What the audit row keeps of a recording. The row outlives the recording and
 * is read by more people, so it holds facts and lengths and nobody's words:
 * no title, transcript, summary, speaker, topic or address.
 */
const auditFacts = (doc) => ({
  id: doc.id,
  source: doc.source ?? null,
  status: doc.status ?? null,
  recordedAt: doc.recordedAt ?? null,
  createdAt: doc.createdAt ?? null,
  duration: doc.duration ?? null,
  durationMs: doc.durationMs ?? null,
  transcriptChars: lengthOf(doc.transcript),
  summaryChars: lengthOf(doc.summary),
  segments: Array.isArray(doc.segments) ? doc.segments.length : 0,
});

/** POST /api/cms/recordings — both page paths require title + transcript. */
async function createRecording(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const body = validBody(await request.json().catch(() => null));
    if (!body) return json(400, { error: 'Body must be a JSON object' });
    const checked = validateRecordingCreate(body);
    if (checked.error) return json(400, { error: checked.error });
    const doc = {
      ...checked.doc,
      ...(await plaudSummaryFor(ctx, checked.doc)),
      id: ctx.uuid(),
      status: 'new',
      createdAt: ctx.now().toISOString(),
    };
    await ctx.store.upsertDoc('recordings', doc);
    await recordMutationAudit(ctx.store, {
      action: 'recording_created',
      actor: auth.user,
      resource: `recordings:${doc.id}`,
      before: null,
      after: auditFacts(doc),
      now: ctx.now,
      uuid: ctx.uuid,
      context,
    });
    return json(200, { success: true, id: doc.id, item: doc });
  } catch (error) {
    context.error('createRecording failed:', errorFacts(error));
    return json(500, { error: 'Failed to create recording' });
  }
}

/**
 * The stored recording a request names by id, when it is one a form could
 * have picked: it exists and it has a transcript. Null for anything else.
 * The picker lists only recordings with a transcript (./recording-picks.js),
 * and a request can name any id, so the id is held to the same rule here.
 * An id the database could not hold is no recording, and is not looked up.
 */
async function pickedRecording(store, request) {
  const id = String(request.params.id || '').trim();
  const doc = isReadableRecordingId(id) ? await store.readDoc('recordings', id, id) : null;
  return hasTranscript(doc) ? doc : null;
}

/**
 * A response with `Cache-Control: private, no-store` added, its body and
 * other headers kept: an answer no browser or go-between may keep a copy of.
 */
const neverCached = (response) => ({
  ...response,
  headers: { ...response.headers, 'Cache-Control': 'private, no-store' },
});

/** The answer for one recording a signed-in editor asked for: found, not found, or the fixed failure sentence. */
async function recordingAnswer(store, request, context) {
  try {
    const doc = await pickedRecording(store, request);
    if (!doc) return json(404, { error: 'Recording not found' });
    return json(200, { success: true, item: { ...recordingSummary(doc), transcript: doc.transcript } });
  } catch (error) {
    context.error('getRecording failed:', errorFacts(error));
    return json(500, { error: 'Failed to read recording' });
  }
}

/**
 * GET /api/cms/recordings/{id} — one stored recording with its transcript,
 * for a form that fills its transcript box from a pick (#1984). The answer
 * is the title and day a picker row shows, and the transcript as stored:
 * no transcript is cut here, so a form that has a limit of its own counts
 * the characters and says so.
 *
 * The answer carries somebody's own words, so it is never cached: every
 * answer after the role check says `Cache-Control: private, no-store`.
 *
 * A recording cannot be deleted through this API, so "not found" covers one
 * that is not there (or is no longer), one with no transcript to give, and
 * an id the database could not hold.
 */
async function getRecording(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  return neverCached(await recordingAnswer(ctx.store, request, context));
}

/** Route id, non-empty body and the stored recording of a PATCH: `{ id, updates }` or `{ error }` holding the response. */
async function prepareRecordingPatch(store, request) {
  const id = String(request.params.id || '').trim();
  if (!id) return { error: json(400, { error: 'id required' }) };
  const body = validBody(await request.json().catch(() => null));
  if (!body || Object.keys(body).length === 0) {
    return { error: json(400, { error: 'Body must be a non-empty JSON object' }) };
  }
  const existing = await store.readDoc('recordings', id, id);
  if (!existing) return { error: json(404, { error: `recording ${id} not found` }) };
  const checked = validateRecordingPatch(body);
  if (checked.error) return { error: json(400, { error: checked.error }) };
  return { id, updates: checked.updates, existing };
}

/** PATCH /api/cms/recordings/{id} — routing updates (status, contentId). */
async function patchRecording(ctx, request, context) {
  const auth = await ctx.guard.requireRole(request, 'editor');
  if (auth.error) return auth.error;
  try {
    const prepared = await prepareRecordingPatch(ctx.store, request);
    if (prepared.error) return prepared.error;
    const updated = await ctx.store.patchDoc('recordings', prepared.id, prepared.updates);
    await recordMutationAudit(ctx.store, {
      action: 'recording_updated',
      actor: auth.user,
      resource: `recordings:${prepared.id}`,
      before: auditFacts(prepared.existing),
      after: auditFacts(updated),
      details: { changedFields: Object.keys(prepared.updates) },
      now: ctx.now,
      uuid: ctx.uuid,
      context,
    });
    return json(200, { success: true, item: updated });
  } catch (error) {
    context.error('patchRecording failed:', errorFacts(error));
    return json(500, { error: 'Failed to update recording' });
  }
}

/** The recordings routes, over the shared `ctx`. */
export function createRecordingHandlers(ctx) {
  return {
    listRecordings: (request, context) => listRecordings(ctx, request, context),
    createRecording: (request, context) => createRecording(ctx, request, context),
    getRecording: (request, context) => getRecording(ctx, request, context),
    patchRecording: (request, context) => patchRecording(ctx, request, context),
  };
}
