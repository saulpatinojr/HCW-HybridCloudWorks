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
 *   - "Not for the brain" is always obeyed: a capture flagged so, or whose
 *     words say so, is answered and never stored.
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

/**
 * @param {object} deps
 * @param {{ readDoc: Function, createDoc: Function, incrementIf: Function, replaceDocIfMatch: Function }} deps.store
 * @param {Record<string, string | undefined>} [deps.env]
 * @param {() => Date} [deps.now]
 * @param {(candidate: object, context?: object) => Promise<unknown> | unknown} [deps.queueRouting]
 *   hands a stored candidate to the router (route-job.js createRoutingQueuer)
 */
export function createCaptureHandlers({ store, env = process.env, now = () => new Date(), queueRouting = null }) {
  const candidatesFor = () => {
    const ownerId = brainOwnerOf(env);
    return ownerId ? createCandidateStore(store, ownerId) : null;
  };

  /** The hour's limit for this key: a 429 answer when over it, null when not. */
  async function overLimit(agentId, nowMs) {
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
   * capture: it stays `received`, and the router picks up what was not
   * handed over. The log line is a fixed sentence.
   */
  async function handToRouter(doc, context) {
    if (!queueRouting) return;
    try {
      await queueRouting(doc, context);
    } catch {
      context?.warn?.('brain-capture: a stored capture could not be queued for routing; it stays received.');
    }
  }

  /** The repository's content-free 500, never kept by a browser or a proxy. */
  const failure = (context, sentence, error) => {
    const result = errorResponse(context, sentence, error, 500);
    return { ...result, headers: { ...result.headers, ...PRIVATE } };
  };

  return {
    /** POST brain/candidates */
    async submit(request, context, auth) {
      try {
        const candidates = candidatesFor();
        if (!candidates) return UNAVAILABLE();
        const read = await readJsonBodyWithin(request, MAX_CANDIDATE_REQUEST_BYTES);
        if (read.tooLarge)
          return refusal(413, 'TOO_LARGE', `A capture may be at most ${MAX_CANDIDATE_TEXT_BYTES} bytes of text.`);
        // Obeyed before anything is checked, counted or stored.
        if (isNotForTheBrain(read.body)) return answer(200, { ok: true, stored: false, reason: NOT_FOR_THE_BRAIN });
        const at = now();
        const candidate = validateCandidate(read.body, { now: at });
        const hash = contentHash(candidate.text);
        const receiptId = receiptIdFor(auth.user.agent, candidate.sourceId, hash);
        // A retry is answered before the hour's count, so it costs nothing.
        const already = await candidates.read(candidateDocId(receiptId));
        if (already) return stored(already, false);
        const limited = await overLimit(auth.user.agent, at.getTime());
        if (limited) return limited;
        const doc = buildCandidateDocument(candidate, { agentId: auth.user.agent, receiptId, hash, now: at });
        const saved = await candidates.create(doc);
        if (saved.created) await handToRouter(saved.doc, context);
        return stored(saved.doc, saved.created);
      } catch (error) {
        if (error instanceof CandidateInputError) return refusal(400, 'INVALID', authoredMessage(error, 'The capture is not valid.'));
        return failure(context, 'Failed to store the capture', error);
      }
    },

    /** GET brain/candidates/{receiptId} */
    async status(request, context, auth) {
      try {
        const candidates = candidatesFor();
        if (!candidates) return UNAVAILABLE();
        const receiptId = request.params?.receiptId;
        if (!isReceiptId(receiptId)) return NOT_FOUND();
        const doc = await candidates.read(candidateDocId(receiptId));
        if (!doc || doc.agent !== auth.user.agent || doc.receiptId !== receiptId) return NOT_FOUND();
        return answer(200, { ok: true, ...presentReceipt(doc) });
      } catch (error) {
        return failure(context, 'Failed to read the capture receipt', error);
      }
    },
  };
}
