/**
 * brain-capture/handlers.js — the two capture routes an agent key may call
 * once its "Send captures to the Second Brain" switch is on (#2476, Part A,
 * slice one):
 *
 *   POST brain/candidates               store one candidate, answer a receipt
 *   GET  brain/candidates/{receiptId}   where that candidate stands, and why
 *
 * The agent key guard and the switch are checked before these run
 * (agent-content/handlers.js). What these add:
 *
 *   - The Second Brain must be switched on for the site (BRAIN_ENABLED and
 *     the owner's ids), or both routes answer 404 and store nothing.
 *   - Its own limit: CANDIDATES_PER_HOUR per key, counted apart from the
 *     key's per-minute limit, under a counter key of its own.
 *   - "Not for the brain": a capture flagged so is answered and never stored.
 *     One whose words say so is kept out too (not-for-the-brain.js), as a
 *     safety net: the flag is the reliable way to say it.
 *   - A key reads back only the receipts it was given. A receipt another key
 *     holds answers the same 404 as one that does not exist.
 *
 * Nothing here reads a note, writes a note, sets a tag or publishes: the
 * only storage these routes reach is candidate-store.js, which can create
 * and read candidates and nothing else. The router that decides each
 * candidate's outcome runs as a platform job (route-job.js, router.js); the
 * route only writes that job and sends its message.
 *
 * Log lines carry no text, id, source or address (functions/** rule in
 * .claude/CLAUDE.md): only the fixed sentence errorResponse writes.
 */
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { authoredMessage, errorResponse } from '../http/error-response.js';
import { enforceSubmissionQuota } from '../submissions.js';
import {
  CANDIDATES_PER_HOUR,
  CandidateInputError,
  MAX_CANDIDATE_TEXT_BYTES,
  NOT_FOR_THE_BRAIN,
  buildCandidateDocument,
  candidateDocId,
  contentHash,
  isNotForTheBrain,
  isReceiptId,
  presentReceipt,
  receiptIdFor,
  validateCandidate,
} from './candidate.js';
import { createCandidateStore } from './candidate-store.js';

/** The largest request body read: the text's limit and room for the other fields. */
export const MAX_CANDIDATE_REQUEST_BYTES = MAX_CANDIDATE_TEXT_BYTES + 8 * 1024;

const PRIVATE = {
  'Content-Type': 'application/json',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

const answer = (status, body, headers = {}) => ({
  status,
  headers: { ...PRIVATE, ...headers },
  body: JSON.stringify(body),
});

const refusal = (status, code, error, headers) => answer(status, { ok: false, code, error }, headers);

const UNAVAILABLE = () =>
  refusal(404, 'UNAVAILABLE', 'The Second Brain is not switched on for this site, so it takes no captures.');
const NOT_FOUND = () => refusal(404, 'NOT_FOUND', 'No capture with that receipt id was sent with this key.');

/** The counter key for this key's hour (submission_quota expires the counters). */
export const captureQuotaKey = (agentId) => `brain-capture:${agentId}`;

/** The brain's owner partition, or null when the Second Brain is not switched on for the site. */
export function brainOwnerOf(env) {
  if (env.BRAIN_ENABLED !== 'true') return null;
  if (!env.BRAIN_OWNER_OID || !env.BRAIN_OWNER_TENANT_ID) return null;
  return env.BRAIN_OWNER_OID;
}

/** The candidate store, or null while the Second Brain is not switched on for the site. */
const candidatesFor = ({ store, env }) => {
  const ownerId = brainOwnerOf(env);
  return ownerId ? createCandidateStore(store, ownerId) : null;
};

/** The hour's limit for this key: a 429 answer when over it, null when not. */
async function overLimit(store, agentId, nowMs) {
  try {
    await enforceSubmissionQuota(store, captureQuotaKey(agentId), { now: nowMs, limit: CANDIDATES_PER_HOUR });
    return null;
  } catch (error) {
    if (error?.code !== 'SUBMISSION_RATE_LIMIT') throw error;
    return refusal(
      429,
      'RATE_LIMITED',
      `This key may send at most ${CANDIDATES_PER_HOUR} captures an hour. Try again later.`,
      { 'Retry-After': '600' },
    );
  }
}

const stored = (doc, created) =>
  answer(created ? 202 : 200, { ok: true, stored: true, duplicate: !created, ...presentReceipt(doc) });

/**
 * Hand a stored candidate to the router. A failure here does not undo the
 * capture: it stays `received` until its key sends it again (handOverAgain).
 * The log line is a fixed sentence.
 */
async function handToRouter(queueRouting, doc, context) {
  if (!queueRouting) return;
  try {
    await queueRouting(doc);
  } catch {
    context?.warn?.('brain-capture: a stored capture could not be queued for routing; it stays received.');
  }
}

/** A capture still `received` this long after it came has no job left: its job was lost, gave up, or ended while the router was paused. */
export const HAND_OVER_AGAIN_AFTER_MS = 30 * 60 * 1000;

/**
 * A capture sent again that nothing has decided yet is handed to the router
 * once more. It is counted against the key's hour, so a loop cannot fill the
 * queue; over the limit it is only answered. Routing the same capture twice
 * is safe: it is decided once.
 */
async function handOverAgain({ store, queueRouting }, doc, { agentId, nowMs, context }) {
  if (doc.status !== 'received' || nowMs - Date.parse(doc.receivedAt) < HAND_OVER_AGAIN_AFTER_MS) return;
  if (await overLimit(store, agentId, nowMs)) return;
  await handToRouter(queueRouting, doc, context);
}

/** The repository's content-free 500, never kept by a browser or a proxy. */
const failure = (context, sentence, error) => {
  const result = errorResponse(context, sentence, error, 500);
  return { ...result, headers: { ...result.headers, ...PRIVATE } };
};

/** Check, count and store one capture, and answer its receipt. */
async function storeCapture({ store, now, queueRouting }, candidates, { body, agentId, context }) {
  const at = now();
  const candidate = validateCandidate(body, { now: at });
  const hash = contentHash(candidate.text);
  const receiptId = receiptIdFor(agentId, candidate.sourceId, hash);
  // A retry is answered before the hour's count, so it costs nothing.
  const already = await candidates.read(candidateDocId(receiptId));
  if (already) {
    await handOverAgain({ store, queueRouting }, already, { agentId, nowMs: at.getTime(), context });
    return stored(already, false);
  }
  const limited = await overLimit(store, agentId, at.getTime());
  if (limited) return limited;
  const saved = await candidates.create(buildCandidateDocument(candidate, { agentId, receiptId, hash, now: at }));
  if (saved.created) await handToRouter(queueRouting, saved.doc, context);
  return stored(saved.doc, saved.created);
}

/** POST brain/candidates: read the body, obey "not for the brain", then store. */
async function takeCapture(deps, request, context, auth) {
  const candidates = candidatesFor(deps);
  if (!candidates) return UNAVAILABLE();
  const read = await readJsonBodyWithin(request, MAX_CANDIDATE_REQUEST_BYTES);
  if (read.tooLarge) return refusal(413, 'TOO_LARGE', `A capture may be at most ${MAX_CANDIDATE_TEXT_BYTES} bytes of text.`);
  // Obeyed before anything is checked, counted or stored.
  if (isNotForTheBrain(read.body)) return answer(200, { ok: true, stored: false, reason: NOT_FOR_THE_BRAIN });
  return storeCapture(deps, candidates, { body: read.body, agentId: auth.user.agent, context });
}

/** GET brain/candidates/{receiptId}: one of this key's own receipts, or 404. */
async function readReceipt(deps, request, auth) {
  const candidates = candidatesFor(deps);
  if (!candidates) return UNAVAILABLE();
  const receiptId = request.params?.receiptId;
  if (!isReceiptId(receiptId)) return NOT_FOUND();
  const doc = await candidates.read(candidateDocId(receiptId));
  if (!doc || doc.agent !== auth.user.agent || doc.receiptId !== receiptId) return NOT_FOUND();
  return answer(200, { ok: true, ...presentReceipt(doc) });
}

/**
 * @param {object} deps
 * @param {{ readDoc: Function, createDoc: Function, incrementIf: Function, replaceDocIfMatch: Function }} deps.store
 * @param {Record<string, string | undefined>} [deps.env]
 * @param {() => Date} [deps.now]
 * @param {(candidate: object) => Promise<unknown> | unknown} [deps.queueRouting]
 *   hands a stored candidate to the router (route-job.js createRoutingQueuer)
 */
export function createCaptureHandlers({ store, env = process.env, now = () => new Date(), queueRouting = null }) {
  const deps = { store, env, now, queueRouting };
  return {
    /** POST brain/candidates */
    async submit(request, context, auth) {
      try {
        return await takeCapture(deps, request, context, auth);
      } catch (error) {
        if (error instanceof CandidateInputError) return refusal(400, 'INVALID', authoredMessage(error, 'The capture is not valid.'));
        return failure(context, 'Failed to store the capture', error);
      }
    },

    /** GET brain/candidates/{receiptId} */
    async status(request, context, auth) {
      try {
        return await readReceipt(deps, request, auth);
      } catch (error) {
        return failure(context, 'Failed to read the capture receipt', error);
      }
    },
  };
}
