/**
 * brain-capture/candidate.js — what a capture candidate is (#2476, Part A,
 * slice one). Nothing here does I/O.
 *
 * A candidate is one thing an agent key hands the Second Brain to consider:
 * an idea the owner said, a saved web address, a short note. The key that
 * sends it can only store it and later ask what became of it. It cannot
 * create a note, set a tag, publish, or read the brain back; the router
 * (router.js, run as a job by route-job.js) decides whether the candidate
 * becomes a note, waits as a proposed area, or is dropped.
 *
 * The candidate is kept in the brain's own container, under the owner's
 * partition, as a document of type `candidate` whose id starts with
 * `candidate_`. Every brain read filters by type (notes, topics, projects,
 * conflicts), so a candidate never appears in a list, a search, the graph,
 * the sync or a backlink; brain/model.js reserves the id prefix so no note
 * can take it.
 */
import { createHash } from 'node:crypto';
import { AuthoredError } from '../http/error-response.js';
import { saysNotForTheBrain } from './not-for-the-brain.js';

/** Type of the stored document, and the prefix of its id. */
export const CANDIDATE_TYPE = 'candidate';
export const CANDIDATE_ID_PREFIX = 'candidate_';

/** The longest text a candidate may carry (UTF-8 bytes). A capture is short; a long document goes through the Second Brain page. */
export const MAX_CANDIDATE_TEXT_BYTES = 16 * 1024;

/** Candidates an agent key may send in one hour, counted apart from the key's per-minute limit. */
export const CANDIDATES_PER_HOUR = 60;

/**
 * What kind of thing was captured. A saved web address must carry its
 * address; the others may.
 */
export const CANDIDATE_KINDS = Object.freeze(['idea', 'saved-url', 'note']);

/**
 * Whose words the text is, so a note that comes from it can say so. Only
 * the owner's own words, lightly cleaned or not, may later be written as
 * first-person experience. The sender must say which: there is no default,
 * so text an agent wrote is never kept as the owner's by omission.
 */
export const AUTHORSHIP = Object.freeze(['owner-words', 'lightly-cleaned', 'ai-written']);

/**
 * Where a candidate stands. `received` until the router has looked at it;
 * then one of the owner's three outcomes.
 */
export const CANDIDATE_STATUSES = Object.freeze(['received', 'admitted', 'proposed', 'dropped']);

/**
 * The reasons a receipt may give. A reason the router stores that is not on
 * this list is answered as null, so no router text (a note's name, a tag)
 * can reach the agent through it.
 */
export const DECISION_REASONS = Object.freeze([
  'fits-existing-tag',
  'duplicate-appended',
  'new-area',
  'middle-confidence',
  'not-useful',
  'rescued',
  'held-for-owner',
  'made-by-owner',
]);

/** Why a candidate was not stored at all: the owner said it is not for the brain. */
export const NOT_FOR_THE_BRAIN = 'not-for-the-brain';

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const EARLIEST_CAPTURE_MS = Date.UTC(2000, 0, 1);
const SOURCE_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;
const RECEIPT_ID = /^cap_[a-f0-9]{40}$/;

/** Thrown for input the caller can correct; answered 400 with the message. */
export class CandidateInputError extends AuthoredError {
  constructor(message) {
    super(message, { status: 400, code: 'INVALID' });
  }
}

const refuse = (message) => {
  throw new CandidateInputError(message);
};

const sha256 = (value) => createHash('sha256').update(value, 'utf8').digest('hex');

/**
 * The text a duplicate check compares: lower case, every run of spaces one
 * space, trimmed. Two captures of the same words that differ only in spacing
 * or capitals are the same capture.
 */
export function normalisedText(text) {
  return String(text).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The content hash of a candidate's text: what the router's duplicate check keys on, beside the source id. */
export function contentHash(text) {
  return sha256(normalisedText(text));
}

/**
 * The receipt id: the same for the same key, source id and text, so a
 * capture sent twice (a retry, a lost answer) is one candidate, not two.
 *
 * `url`, `kind` and `authorship` are left out on purpose. #2476 makes a
 * duplicate "source id + content hash", and a retry that words its address
 * or kind a little differently must not become a second candidate. The cost:
 * a second send with the same source id and text but another address is
 * answered `duplicate: true` and changes nothing. A correction needs a new
 * source id, which the runbook and the tool's description say.
 */
export function receiptIdFor(agentId, sourceId, hash) {
  return `cap_${sha256(`${agentId}\n${sourceId}\n${hash}`).slice(0, 40)}`;
}

export const isReceiptId = (value) => typeof value === 'string' && RECEIPT_ID.test(value);

export const candidateDocId = (receiptId) => `${CANDIDATE_ID_PREFIX}${receiptId}`;

/** True when the owner said, in a flag or in the words themselves, that this is not for the brain. */
export function isNotForTheBrain(body) {
  return body?.notForBrain === true || (typeof body?.text === 'string' && saysNotForTheBrain(body.text));
}

function webAddress(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 2000) refuse('url must be an http or https address of at most 2000 characters.');
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    refuse('url must be an http or https address of at most 2000 characters.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) refuse('url must be an http or https address of at most 2000 characters.');
  if (parsed.username || parsed.password) refuse('url must not carry a user name or password.');
  // Checked again once written out: percent-encoding can make an address longer than the one sent.
  const written = parsed.toString();
  if (written.length > 2000) refuse('url must be an http or https address of at most 2000 characters.');
  return written;
}

/** The capture time: given, or now; never more than a day ahead of now. */
function capturedAt(value, now) {
  if (value === undefined || value === null || value === '') return now.toISOString();
  const ms = typeof value === 'string' && ISO_DATE_TIME.test(value) ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms) || ms < EARLIEST_CAPTURE_MS) refuse('capturedAt must be an ISO 8601 date and time.');
  if (ms > now.getTime() + 24 * 60 * 60 * 1000) refuse('capturedAt cannot be in the future.');
  return new Date(ms).toISOString();
}

const ALLOWED_FIELDS = new Set(['text', 'sourceId', 'kind', 'url', 'capturedAt', 'authorship', 'notForBrain']);

/**
 * The candidate a request asks to store, checked field by field. Only the
 * names above are accepted, so nothing else (a tag, a note id, a status)
 * can be smuggled into the stored document.
 *
 * @param {unknown} body
 * @param {{ now: Date }} options
 */
export function validateCandidate(body, { now }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) refuse('A JSON object is required.');
  const unknown = Object.keys(body).filter((name) => !ALLOWED_FIELDS.has(name));
  if (unknown.length) {
    const named = unknown.slice(0, 5).map((name) => name.slice(0, 40));
    refuse(`Not a candidate field: ${named.join(', ')}${unknown.length > 5 ? ', …' : ''}`);
  }
  if (typeof body.text !== 'string' || !body.text.trim()) refuse('text is required.');
  if (Buffer.byteLength(body.text, 'utf8') > MAX_CANDIDATE_TEXT_BYTES)
    refuse(`text may be at most ${MAX_CANDIDATE_TEXT_BYTES} bytes.`);
  if (typeof body.sourceId !== 'string' || !SOURCE_ID.test(body.sourceId))
    refuse('sourceId is required: up to 200 letters, digits and . _ : / - characters, starting with a letter or digit.');
  const kind = body.kind ?? 'idea';
  if (!CANDIDATE_KINDS.includes(kind)) refuse(`kind must be one of: ${CANDIDATE_KINDS.join(', ')}.`);
  const { authorship } = body;
  if (authorship === undefined || authorship === null)
    refuse(`authorship is required: whose words the text is, one of: ${AUTHORSHIP.join(', ')}.`);
  if (!AUTHORSHIP.includes(authorship)) refuse(`authorship must be one of: ${AUTHORSHIP.join(', ')}.`);
  if (body.notForBrain !== undefined && typeof body.notForBrain !== 'boolean') refuse('notForBrain must be true or false.');
  const url = webAddress(body.url);
  if (kind === 'saved-url' && !url) refuse('A saved-url candidate needs its url.');
  return {
    text: body.text.trim(),
    sourceId: body.sourceId,
    kind,
    authorship,
    url,
    capturedAt: capturedAt(body.capturedAt, now),
  };
}

/**
 * The document stored for a candidate. `inlet` names the agent key that
 * sent it; the router fills `decision` later.
 */
export function buildCandidateDocument(candidate, { agentId, receiptId, hash, now }) {
  return {
    id: candidateDocId(receiptId),
    type: CANDIDATE_TYPE,
    receiptId,
    agent: agentId,
    inlet: `agent:${agentId}`,
    kind: candidate.kind,
    authorship: candidate.authorship,
    sourceId: candidate.sourceId,
    contentHash: hash,
    text: candidate.text,
    url: candidate.url,
    capturedAt: candidate.capturedAt,
    receivedAt: now.toISOString(),
    status: 'received',
    decision: null,
  };
}

/**
 * What the caller is told about a candidate: where it stands and why, and
 * nothing of the brain. Built field by field from the stored document, so a
 * field the router adds later (the note it joined, its tags) never reaches
 * the agent by accident.
 */
export function presentReceipt(doc) {
  const status = CANDIDATE_STATUSES.includes(doc?.status) ? doc.status : 'received';
  const reason = DECISION_REASONS.includes(doc?.decision?.reason) ? doc.decision.reason : null;
  return {
    receiptId: doc.receiptId,
    status,
    reason: status === 'received' ? null : reason,
    receivedAt: doc.receivedAt || null,
    decidedAt: status === 'received' ? null : doc?.decision?.decidedAt || null,
  };
}
