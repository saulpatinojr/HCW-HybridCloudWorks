/**
 * doc-vault/scan.js — read one Doc Vault document for a form (owner request
 * 2026-12-24): when the owner adds a document to an evidence item or an
 * application, a model reads it and says which fields it can fill.
 *
 *   POST cms/doc-vault/{id}/scan
 *     { attachmentId?, target: 'evidence' | 'application', questions?: [{ id, label, help? }] }
 *
 * handlers.js registers it beside the vault's other routes, behind the same
 * publisher role. It is not in the list of routes an agent key may call
 * (agent-content/admin-access.js), so an agent key is refused.
 *
 * NOTHING IS SAVED. A scan writes no document, no evidence and no
 * application. It answers with suggestions; the form shows them, and nothing
 * is kept until the owner saves the form. The only things written are one
 * counter (the daily cap) and one audit row.
 *
 * THE DOCUMENT GOES TO MICROSOFT FOUNDRY AND NOWHERE ELSE. The model task is
 * `documentScan` (ai/tasks.js), which names Foundry as its only provider
 * (owner decision: a vault document read to fill a form never goes to a
 * fallback provider).
 * With Foundry off or not set up, the scan is refused; no other model is
 * tried. The AI Engine page's "Document reader" switch turns it off.
 * That rule is this route's. Writing notes about a stored file (notes.js) is
 * a different task, `documentNotes`, which the owner decided on 2026-12-24
 * goes to the Claude API first and to Foundry second.
 *
 * NO GUESSING. The model is told to fill a field only from what the document
 * states, to leave out what it does not state, and never to invent a date, a
 * link, a number or a name. Its answer is then checked here before anything
 * is returned: unknown fields are dropped, each value goes through the same
 * cleaners the evidence and application forms' own saves use
 * (ambassador/validate.js), a link that is not http or https and a date that
 * is not a real calendar day are dropped, and an application answer is kept
 * only for a question that was asked. An empty answer is a good answer: it
 * means the document says nothing the form asks.
 *
 * THE DOCUMENT IS SOMEONE'S WORDS, AND IT GOES INTO A PROMPT. A letter can
 * hold a sentence that reads like an instruction. The text, and the form's
 * question labels, are placed only between the fence markers
 * (ai/prompt-fence.js), which they cannot write themselves, and the
 * instructions say that everything inside a fence or in a picture is data.
 * Question ids never reach the model: the prompt numbers the questions
 * (Q1, Q2 ...) and the numbers are turned back into ids here.
 *
 * WHAT NEVER LEAVES. No log line and no audit row holds the document's text,
 * its title, a file name, a question or anything the model wrote. The audit
 * row (`doc_vault_scanned`) holds ids, the kind of source, the target, how
 * many fields or answers came back and whether the text was cut. It is
 * written once the document has been handed to the model, whether the model
 * answered or not, because that is the moment the text left the vault.
 *
 * A DAILY CAP. At most SCANS_PER_DAY model calls a day, counted in the same
 * kind of counter the other capped routes use (daily-cap.js), so a browser
 * stuck in a loop cannot run up a bill. A document that cannot be read is
 * refused before the count. A scan that is counted and then finds the
 * feature switched off, or the model not set up, has still used one of the
 * day's count: the model router is what knows, and it is asked after the
 * count so two requests at once cannot both pass the limit.
 *
 * TIME. The browser waits 60 s for this route (frontend lib/api.js). The
 * work here runs under SCAN_HTTP_BUDGET_MS and the model gets what is left of
 * it, at most SCAN_AI_BUDGET_MS; sync-budgets.test.js pins both.
 */
import { startBudgetClock } from '../ai/time-budget.js';
import { CACHE_CONTAINER, utcDay } from '../cloud-tools/history.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { errorCode } from '../http/error-response.js';
import { recordMutationAudit } from '../audit.js';
import { ATTACHMENT_CONTAINER } from './attachment-file.js';
import { listAttachmentItems } from './attachment-store.js';
import { readAttachment } from './attachments.js';
import { auditCategory } from './folders.js';
import { CONTAINER, DOCUMENT_ID_PATTERN } from './model.js';
import {
  BAD_ID,
  IN_TRASH,
  Refusal,
  SCAN_BAD_ANSWER,
  SCAN_DAILY_CAP,
  SCAN_EMPTY,
  SCAN_FILE_MISSING,
  SCAN_MODEL_FAILED,
  SCAN_NOT_CONFIGURED,
  SCAN_REQUEST_TOO_LARGE,
  SCAN_SWITCHED_OFF,
  SCAN_TIMED_OUT,
  SCAN_UNSUPPORTED_KIND,
  SCAN_WHICH_FILE,
  json,
  refuseIf,
} from './refusals.js';
import { readApplicationAnswer, readEvidenceAnswer } from './scan-answer.js';
import { SCAN_SYSTEM_PROMPT, buildScanPrompt } from './scan-prompt.js';
import { readScanRequest } from './scan-request.js';
import { readDocumentText, readFileForScan, scanKindOf } from './scan-text.js';

export * from './scan-answer.js';
export * from './scan-prompt.js';
export * from './scan-request.js';
import { readDocument } from './vault-store.js';

/** The whole route's time, and the most of it the model call may take (sync-budgets.test.js). */
export const SCAN_HTTP_BUDGET_MS = 50_000;
export const SCAN_AI_BUDGET_MS = 45_000;
/** Left after the model answers: the answer check, the audit row and the response. */
const AFTER_MODEL_MS = 2_000;
/** Below this the model is not called at all: it could not finish. */
const MIN_AI_MS = 6_000;

/** Sixty questions at their longest are about 62 KB; the rest is room for the JSON around them. */
export const MAX_SCAN_REQUEST_BYTES = 128 * 1024;

/** Model calls a day, across every admin. */
export const SCANS_PER_DAY = 200;
export const SCAN_CAP_TTL_SECONDS = 2 * 24 * 60 * 60;
export const scanCapId = (day) => `document-scan-cap:${day}`;


// ── the source ─────────────────────────────────────────────────────────────

/** The file to read: the one named, or a file record's only file; null for a text document. */
async function fileToRead(deps, doc, attachmentId) {
  if (attachmentId) return readAttachment(deps, doc.id, attachmentId);
  if (doc.fileRecord !== true) return null;
  const items = await listAttachmentItems(deps, doc.id);
  refuseIf(items.length === 0 && SCAN_EMPTY);
  refuseIf(items.length > 1 && SCAN_WHICH_FILE);
  return items[0];
}

/**
 * One stored file as a model is given it: `{ attachmentId, kind, text | image,
 * truncated }`. Exported for the notes route (notes.js), which reads a file
 * the same way, under the same size caps and protections.
 */
export async function readStoredFile(deps, item) {
  // Refused by its kind before its bytes are fetched.
  refuseIf(!scanKindOf(item.kind) && SCAN_UNSUPPORTED_KIND);
  const blob = await deps.blobs.readBlobForDelivery(ATTACHMENT_CONTAINER, item.blobPath);
  refuseIf(!blob && SCAN_FILE_MISSING);
  const read = await readFileForScan(item.kind, blob.body, { now: () => deps.now().getTime() });
  return { attachmentId: item.attachmentId, ...read };
}

/** What the model is given: `{ attachmentId, kind, text | image, truncated }`. */
async function readSource(deps, doc, attachmentId) {
  const item = await fileToRead(deps, doc, attachmentId);
  if (!item) return { attachmentId: null, ...readDocumentText(doc.body) };
  return readStoredFile(deps, item);
}

// ── the model call ─────────────────────────────────────────────────────────

/** The refusal a failed model call answers with. None repeats what the model or the provider said. */
function refusalForModelError(error) {
  if (error instanceof Refusal) return error;
  if (error?.code === 'AI_FEATURE_DISABLED') return new Refusal(SCAN_SWITCHED_OFF);
  if (error?.code === 'AI_NOT_CONFIGURED') return new Refusal(SCAN_NOT_CONFIGURED);
  if (error?.code === 'AI_BUDGET_EXHAUSTED') return new Refusal(SCAN_TIMED_OUT);
  // The model answered, but not with JSON, even after the router's one repair.
  const unparsed = error instanceof SyntaxError || (error?.status === undefined && /parseable JSON/.test(String(error?.message)));
  return new Refusal(unparsed ? SCAN_BAD_ANSWER : SCAN_MODEL_FAILED);
}

/** The refusals that mean the router sent the document nowhere: the switch is off, or Foundry is not set up. */
const NOT_SENT = Object.freeze([SCAN_SWITCHED_OFF.code, SCAN_NOT_CONFIGURED.code]);

/** Ask the model about the source. Throws a Refusal for every way that can fail. */
async function askModel(deps, { ask, source, budgetMs, context }) {
  const prompt = buildScanPrompt({ target: ask.target, questions: ask.questions, source });
  try {
    return await deps.ai.generateJsonResponse({
      // The switch and the task on the AI Engine page (ai/tasks.js): Microsoft Foundry only.
      feature: 'documentScan',
      purpose: 'analysis',
      budgetMs,
      usageOut: [],
      systemPrompt: SCAN_SYSTEM_PROMPT,
      prompt,
      // A picture travels as a part; the prompt is then the text part beside it.
      parts: source.image ? [{ text: prompt }, { inlineData: source.image }] : null,
    });
  } catch (error) {
    const refusal = refusalForModelError(error);
    if (!NOT_SENT.includes(refusal.refusalCode)) {
      context?.warn?.(`docVaultScan: the model call failed (${errorCode(error)})`);
    }
    throw refusal;
  }
}

/** Take one of today's scans, or refuse. */
async function takeScan(deps) {
  const at = deps.now();
  const day = utcDay(at);
  const allowed = await deps.takeDailyCap(deps.store, {
    container: CACHE_CONTAINER,
    id: scanCapId(day),
    kind: 'document-scan-cap',
    day,
    nowIso: at.toISOString(),
    limit: SCANS_PER_DAY,
    ttlSeconds: SCAN_CAP_TTL_SECONDS,
  });
  refuseIf(!allowed && SCAN_DAILY_CAP);
}

/** One audit row: ids, the kind, the target and counts. Never text, a title, a label or a file name. */
const auditScan = (deps, { user, context, doc, ask, source, found, outcome }) =>
  recordMutationAudit(deps.store, {
    action: 'doc_vault_scanned',
    actor: { oid: user.oid, sub: user.sub },
    resource: `${CONTAINER}:${doc.id}`,
    details: {
      documentId: doc.id,
      version: doc.version ?? null,
      category: auditCategory(doc.category),
      attachmentId: source.attachmentId,
      kind: source.kind,
      target: ask.target,
      asked: ask.target === 'application' ? ask.questions.length : null,
      found,
      truncated: source.truncated,
      outcome,
    },
    now: deps.now,
    uuid: deps.uuid,
    context,
  });

const readId = (request) => {
  const id = String(request.params?.id || '');
  refuseIf(!DOCUMENT_ID_PATTERN.test(id) && BAD_ID);
  return id;
};

/**
 * POST cms/doc-vault/{id}/scan. 200 with `fields` (evidence) or `answers`
 * (application), either of which may be empty; 400 a request that cannot be
 * right; 404 no such document or file; 409 the document is in Trash, or the
 * feature is switched off; 413 the request is too large; 422 UNREADABLE the
 * document cannot be read; 429 the day's cap; 502 the model failed or its
 * answer could not be checked; 503 no model is set up; 504 out of time.
 */
async function scanDocument(deps, { request, context, user }) {
  const budgetLeft = startBudgetClock(SCAN_HTTP_BUDGET_MS);
  const id = readId(request);
  const sent = await readJsonBodyWithin(request, MAX_SCAN_REQUEST_BYTES);
  refuseIf(sent.tooLarge && SCAN_REQUEST_TOO_LARGE);
  const ask = readScanRequest(sent.body);
  const doc = await readDocument(deps, id);
  refuseIf(doc.deletedAt && IN_TRASH);
  const source = await readSource(deps, doc, ask.attachmentId);
  refuseIf(!deps.ai?.generateJsonResponse && SCAN_NOT_CONFIGURED);
  const budgetMs = Math.min(SCAN_AI_BUDGET_MS, budgetLeft() - AFTER_MODEL_MS);
  refuseIf(budgetMs < MIN_AI_MS && SCAN_TIMED_OUT);
  await takeScan(deps);

  const told = { user, context, doc, ask, source };
  let result;
  try {
    const answer = await askModel(deps, { ask, source, budgetMs, context });
    result =
      ask.target === 'application'
        ? { answers: readApplicationAnswer(answer, ask.questions) }
        : { fields: readEvidenceAnswer(answer) };
  } catch (error) {
    // No row when the router sent the document nowhere.
    if (!NOT_SENT.includes(error?.refusalCode)) {
      await auditScan(deps, { ...told, found: 0, outcome: 'failed' });
    }
    throw error;
  }
  const found = result.answers ? result.answers.length : Object.keys(result.fields).length;
  await auditScan(deps, { ...told, found, outcome: 'answered' });
  return json(200, {
    ok: true,
    target: ask.target,
    source: { documentId: doc.id, attachmentId: source.attachmentId, kind: source.kind },
    truncated: source.truncated,
    ...result,
  });
}

/** Handler name → what a failure says it was doing, the work (handlers.js registers them). */
export const SCAN_ROUTES = Object.freeze({
  scan: ['read the document', scanDocument],
});
