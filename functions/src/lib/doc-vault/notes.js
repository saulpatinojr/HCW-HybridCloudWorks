/**
 * doc-vault/notes.js — "Write notes with AI" on a stored file (owner request
 * 2026-12-24): read one file kept in the vault and suggest a few short notes
 * about it, for the Notes box of the document that holds it.
 *
 *   POST cms/doc-vault/{id}/notes   { attachmentId? }
 *
 * Publisher role, like every vault route, and no agent key may call it
 * (agent-content/admin-access.js does not list it). `attachmentId` names the
 * file to read; without it the first file added to the document is read.
 *
 * NOTHING IS SAVED. The route answers with the suggested notes and writes
 * nothing to the document. The page puts them in the Notes box, the owner
 * reads them, and the form's own Save keeps them, or not.
 *
 * WHERE THE FILE GOES: THE CLAUDE API FIRST, MICROSOFT FOUNDRY SECOND, AND
 * NOWHERE ELSE (owner decision 2026-12-24). The task is `documentNotes`
 * (ai/tasks.js): its `only` list is the lock that refuses every other
 * provider whatever the settings say, and its default order puts the Claude
 * API first. The model router (ai/router.js) does the falling back: when the
 * Claude API holds no key or is switched off it is left out and Foundry is
 * asked, and when the Claude API is asked and answers with any error (a
 * refused key, an unknown model, an outage or an overload, no credit, or a
 * refusal of the request itself, such as a picture or a text too large for
 * it) the router asks Foundry next, inside the same time budget. The last
 * of those is this task's own rule (`failoverOnRequestRefusal` in
 * ai/tasks.js): for every other task a refused request is not sent on. If
 * Foundry, asked second, also fails, the press fails; nothing else is tried.
 * This is different from filling a form from a document (scan.js), which
 * stays on Foundry only.
 *
 * THE FILE IS READ THE WAY THE SCAN READS IT (scan.js readStoredFile): a PDF
 * with text in it, a Word file, a text file, or a .png or .jpg picture, under
 * the same size caps, the same worker and deadline for a PDF, and the same
 * UNREADABLE answer for anything else. The file is data, never instructions:
 * it is fenced in the prompt (notes-prompt.js).
 *
 * LIMITS. The request is at most 2 KB. Model calls are capped per UTC day
 * across every admin (NOTES_PER_DAY), with the same counter the scan uses
 * under its own id. A press is counted once the file has been read and the
 * router says a provider is there to ask: a press refused because the switch
 * is off or neither provider is set up is not counted, and one whose model
 * call then fails is. The answer is plain text of at most 1,500 characters.
 *
 * WHAT IS RECORDED. One audit row per file sent to a model: the document id,
 * the file's id and kind, and counts. Never the notes, the text, a title or
 * a file name. Log lines hold an error's code only.
 */
import { startBudgetClock } from '../ai/time-budget.js';
import { CACHE_CONTAINER, utcDay } from '../cloud-tools/history.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { errorCode } from '../http/error-response.js';
import { recordMutationAudit } from '../audit.js';
import { isRecord } from '../ambassador/fields.js';
import { ATTACHMENT_ID_PATTERN } from './attachment-file.js';
import { listAttachmentItems } from './attachment-store.js';
import { readAttachment } from './attachments.js';
import { auditCategory } from './folders.js';
import { CONTAINER, DOCUMENT_ID_PATTERN } from './model.js';
import { NOTES_SYSTEM_PROMPT, buildNotesPrompt, readNotesAnswer } from './notes-prompt.js';
import {
  NOTES_BAD_ANSWER,
  NOTES_DAILY_CAP,
  NOTES_MODEL_FAILED,
  NOTES_NOT_CONFIGURED,
  NOTES_NO_FILE,
  NOTES_SWITCHED_OFF,
  NOTES_TIMED_OUT,
} from './notes-refusals.js';
import {
  BAD_ATTACHMENT_ID,
  BAD_ID,
  IN_TRASH,
  Refusal,
  SCAN_REQUEST_TOO_LARGE,
  json,
  refuseIf,
} from './refusals.js';
import { readStoredFile } from './scan.js';
import { readDocument } from './vault-store.js';

/** The whole route's time, and the most of it the model call may take (sync-budgets.test.js). */
export const NOTES_HTTP_BUDGET_MS = 50_000;
export const NOTES_AI_BUDGET_MS = 45_000;
/** Left after the model answers: the answer check, the audit row and the response. */
const AFTER_MODEL_MS = 2_000;
/** Below this the model is not called at all: it could not finish. */
const MIN_AI_MS = 6_000;

/** The request names at most one file. */
export const MAX_NOTES_REQUEST_BYTES = 2 * 1024;

/** Model calls a day, across every admin. */
export const NOTES_PER_DAY = 200;
export const NOTES_CAP_TTL_SECONDS = 2 * 24 * 60 * 60;
export const notesCapId = (day) => `document-notes-cap:${day}`;

// ── the request and the file ───────────────────────────────────────────────

const readId = (request) => {
  const id = String(request.params?.id || '');
  refuseIf(!DOCUMENT_ID_PATTERN.test(id) && BAD_ID);
  return id;
};

/** The file the request names, or null when it names none. */
async function readWantedFile(request) {
  const sent = await readJsonBodyWithin(request, MAX_NOTES_REQUEST_BYTES);
  refuseIf(sent.tooLarge && SCAN_REQUEST_TOO_LARGE);
  const wanted = isRecord(sent.body) ? sent.body.attachmentId : undefined;
  if (wanted === undefined || wanted === null) return null;
  const sound = typeof wanted === 'string' && ATTACHMENT_ID_PATTERN.test(wanted);
  refuseIf(!sound && BAD_ATTACHMENT_ID);
  return wanted;
}

/** The file to read: the one named, or the first one added to the document. */
async function fileToRead(deps, doc, attachmentId) {
  if (attachmentId) return readAttachment(deps, doc.id, attachmentId);
  const items = await listAttachmentItems(deps, doc.id);
  refuseIf(items.length === 0 && NOTES_NO_FILE);
  return items[0];
}

// ── the model call ─────────────────────────────────────────────────────────

/** The refusal a failed model call answers with. None repeats what the model or the provider said. */
function refusalForModelError(error) {
  if (error instanceof Refusal) return error;
  const known = {
    AI_FEATURE_DISABLED: NOTES_SWITCHED_OFF,
    AI_NOT_CONFIGURED: NOTES_NOT_CONFIGURED,
    AI_BUDGET_EXHAUSTED: NOTES_TIMED_OUT,
  }[error?.code];
  if (known) return new Refusal(known);
  // The last provider asked did not answer inside its time: the router's own
  // timeout is a 408 (router-transport.js), told apart from an outage here.
  return new Refusal(Number(error?.status) === 408 ? NOTES_TIMED_OUT : NOTES_MODEL_FAILED);
}

/**
 * Refuse before anything is counted when the router would send the file
 * nowhere: the switch is off, or neither provider is set up. A router that
 * cannot say (an older one, or a test's) is asked by the call itself.
 */
async function refuseIfNotServable(deps) {
  if (typeof deps.ai.resolveProvider !== 'function') return;
  try {
    await deps.ai.resolveProvider('documentNotes');
  } catch (error) {
    const refusal = refusalForModelError(error);
    // Only the two "sent nowhere" answers stop the press here; anything else is the call's to report.
    if (NOT_SENT.includes(refusal.refusalCode)) throw refusal;
  }
}

/** The refusals that mean the router sent the file nowhere: the switch is off, or no provider is set up. */
const NOT_SENT = Object.freeze([NOTES_SWITCHED_OFF.code, NOTES_NOT_CONFIGURED.code]);

/** Ask the model for notes on the source. Throws a Refusal for every way that can fail. */
async function askModel(deps, { source, budgetMs, context }) {
  const prompt = buildNotesPrompt(source);
  try {
    const answer = await deps.ai.generateTextResponse({
      // The switch and the task on the AI Engine page (ai/tasks.js): the
      // Claude API first, Microsoft Foundry second, no other provider.
      feature: 'documentNotes',
      purpose: 'analysis',
      budgetMs,
      usageOut: [],
      systemPrompt: NOTES_SYSTEM_PROMPT,
      prompt,
      // A picture travels as a part; the prompt is then the text part beside it.
      parts: source.image ? [{ text: prompt }, { inlineData: source.image }] : null,
    });
    const notes = readNotesAnswer(answer);
    refuseIf(!notes && NOTES_BAD_ANSWER);
    return notes;
  } catch (error) {
    const refusal = refusalForModelError(error);
    if (!NOT_SENT.includes(refusal.refusalCode)) {
      context?.warn?.(`docVaultNotes: the model call failed (${errorCode(error)})`);
    }
    throw refusal;
  }
}

/** Take one of today's notes calls, or refuse. */
async function takeNotesCall(deps) {
  const at = deps.now();
  const day = utcDay(at);
  const allowed = await deps.takeDailyCap(deps.store, {
    container: CACHE_CONTAINER,
    id: notesCapId(day),
    kind: 'document-notes-cap',
    day,
    nowIso: at.toISOString(),
    limit: NOTES_PER_DAY,
    ttlSeconds: NOTES_CAP_TTL_SECONDS,
  });
  refuseIf(!allowed && NOTES_DAILY_CAP);
}

/** One audit row: ids, the kind and counts. Never the notes, text, a title or a file name. */
const auditNotes = (deps, { user, context, doc, source, chars, outcome }) =>
  recordMutationAudit(deps.store, {
    action: 'doc_vault_notes_suggested',
    actor: { oid: user.oid, sub: user.sub },
    resource: `${CONTAINER}:${doc.id}`,
    details: {
      documentId: doc.id,
      version: doc.version ?? null,
      category: auditCategory(doc.category),
      attachmentId: source.attachmentId,
      kind: source.kind,
      chars,
      truncated: source.truncated,
      outcome,
    },
    now: deps.now,
    uuid: deps.uuid,
    context,
  });

/** The model's notes, with one audit row whichever way the call ends (none when nothing was sent). */
async function notesFor(deps, { user, context, doc, source, budgetMs }) {
  const told = { user, context, doc, source };
  try {
    const notes = await askModel(deps, { source, budgetMs, context });
    await auditNotes(deps, { ...told, chars: notes.length, outcome: 'answered' });
    return notes;
  } catch (error) {
    if (!NOT_SENT.includes(error?.refusalCode)) {
      await auditNotes(deps, { ...told, chars: 0, outcome: 'failed' });
    }
    throw error;
  }
}

/**
 * POST cms/doc-vault/{id}/notes. 200 with `notes`; 400 a request that cannot
 * be right; 404 no such document or file; 409 the document is in Trash, or
 * the feature is switched off; 413 the request is too large; 422 NO_FILE the
 * document holds no file, UNREADABLE the file cannot be read; 429 the day's
 * cap; 502 the model failed or answered nothing usable; 503 no model is set
 * up; 504 out of time.
 */
async function suggestNotes(deps, { request, context, user }) {
  const budgetLeft = startBudgetClock(NOTES_HTTP_BUDGET_MS);
  const id = readId(request);
  const attachmentId = await readWantedFile(request);
  const doc = await readDocument(deps, id);
  refuseIf(doc.deletedAt && IN_TRASH);
  const source = await readStoredFile(deps, await fileToRead(deps, doc, attachmentId));
  refuseIf(!deps.ai?.generateTextResponse && NOTES_NOT_CONFIGURED);
  const budgetMs = Math.min(NOTES_AI_BUDGET_MS, budgetLeft() - AFTER_MODEL_MS);
  refuseIf(budgetMs < MIN_AI_MS && NOTES_TIMED_OUT);
  await refuseIfNotServable(deps);
  await takeNotesCall(deps);
  const notes = await notesFor(deps, { user, context, doc, source, budgetMs });
  return json(200, {
    ok: true,
    notes,
    source: { documentId: doc.id, attachmentId: source.attachmentId, kind: source.kind },
    truncated: source.truncated,
  });
}

/** Handler name → what a failure says it was doing, the work (handlers.js registers them). */
export const NOTES_ROUTES = Object.freeze({
  notes: ['write notes about the file', suggestNotes],
});
