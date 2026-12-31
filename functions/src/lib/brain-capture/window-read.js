/**
 * brain-capture/window-read.js — what the captures window shows (#2476,
 * Part A, slice one, step 4). Reads only.
 *
 * Every query stays in the brain's own container and the owner's partition,
 * as brain/repository.js does, and asks for captures by type. Each list is
 * the newest few of one status. The counts are of the captures received in
 * the last WINDOW_DAYS days and in the same number of days before that, so a
 * change in how much is admitted shows.
 */
import { RECORDS } from '../brain/model.js';
import { agentKeyById } from '../agent-content/agent-keys.js';
import { CANDIDATE_STATUSES, CANDIDATE_TYPE, presentReceipt } from './candidate.js';
import { MADE_BY_OWNER } from './make-note.js';

/** Captures shown in each list. */
export const LIST_LENGTH = 10;

/** Days counted for the admission rate, and again for the days before them. */
export const WINDOW_DAYS = 30;

/** Characters of a capture's text shown in a list. */
export const SHOWN_CHARACTERS = 600;

const DAY_MS = 24 * 60 * 60 * 1000;

const CAPTURES = `FROM c WHERE c.ownerId = @owner AND c.type = "${CANDIDATE_TYPE}"`;

/** One more than is shown, so the window can say there are more. */
const listSql = (order) => `SELECT TOP ${LIST_LENGTH + 1} * ${CAPTURES} AND c.status = @status ORDER BY ${order} DESC`;

/** A capture not decided yet has no decision time, so those are listed by when they came. */
const NEWEST_RECEIVED = listSql('c.receivedAt');
const NEWEST_DECIDED = listSql('c.decision.decidedAt');

const RECEIVED_IN = `${CAPTURES} AND c.receivedAt > @from AND c.receivedAt <= @until`;

const COUNTS = `SELECT c.status, COUNT(1) AS n ${RECEIVED_IN} GROUP BY c.status`;

const COUNT_BY_OWNER = `SELECT VALUE COUNT(1) ${RECEIVED_IN} AND c.decision.reason = "${MADE_BY_OWNER}"`;

/** One query in the brain's own container and the owner's partition: the only way the captures window reads a list. */
export const askOwner = ({ store, ownerId }, sql, parameters) =>
  store.queryDocs(RECORDS, sql, [{ name: '@owner', value: ownerId }, ...parameters], { partitionKey: ownerId });

/** The start of a text, never ending in half a character (one that takes two units, such as an emoji). */
const shownText = (text) => Array.from(String(text || '').slice(0, SHOWN_CHARACTERS * 2)).slice(0, SHOWN_CHARACTERS).join('');

const listOf = (value) => (Array.isArray(value) ? value : []);

/** The router's decision in the parts the owner is shown; empty for a capture nothing decided. */
const shownDecision = ({ tags, proposedTerms, why, noteId, relatedNoteId }) => ({
  tags: listOf(tags),
  proposedTerms: listOf(proposedTerms),
  why: why || {},
  noteId: noteId || null,
  relatedNoteId: relatedNoteId || null,
});

/**
 * One capture as the owner sees it, built field by field: what was said and
 * by whom, which key sent it, where it stands and why. The hash, the source
 * id and the rest of the stored record stay out.
 */
export function presentCapture(doc) {
  const text = shownText(doc.text);
  return {
    ...presentReceipt(doc),
    kind: doc.kind,
    authorship: doc.authorship,
    sentBy: agentKeyById(doc.agent)?.displayName || 'A key that is no longer listed',
    text,
    cut: text.length < String(doc.text || '').length,
    url: doc.url || null,
    ...shownDecision(doc.decision || {}),
  };
}

async function newest(deps, status) {
  const sql = status === 'received' ? NEWEST_RECEIVED : NEWEST_DECIDED;
  const found = await askOwner(deps, sql, [{ name: '@status', value: status }]);
  return { items: found.slice(0, LIST_LENGTH).map(presentCapture), more: found.length > LIST_LENGTH };
}

/**
 * How many of each status, how many were decided, and the share of those the
 * router admitted (null when none was). A capture the owner made a note was
 * held by the router, so it counts as decided and not as admitted by it.
 */
async function counted(deps, fromMs, untilMs) {
  const window = [
    { name: '@from', value: new Date(fromMs).toISOString() },
    { name: '@until', value: new Date(untilMs).toISOString() },
  ];
  const [rows, [madeByOwner = 0]] = await Promise.all([askOwner(deps, COUNTS, window), askOwner(deps, COUNT_BY_OWNER, window)]);
  const counts = Object.fromEntries(
    CANDIDATE_STATUSES.map((status) => [status, rows.find((row) => row.status === status)?.n || 0]),
  );
  const decided = counts.admitted + counts.proposed + counts.dropped;
  const byRouter = counts.admitted - madeByOwner;
  return { counts, decided, madeByOwner, admissionRate: decided ? Math.round((100 * byRouter) / decided) : null };
}

/** The lists and the counts. @param {{ store: { queryDocs: Function }, ownerId: string, now: () => Date }} deps */
export async function readCaptures(deps) {
  const until = deps.now().getTime();
  const from = until - WINDOW_DAYS * DAY_MS;
  const [recent, before, ...lists] = await Promise.all([
    counted(deps, from, until),
    counted(deps, from - WINDOW_DAYS * DAY_MS, from),
    ...CANDIDATE_STATUSES.map((status) => newest(deps, status)),
  ]);
  return {
    windowDays: WINDOW_DAYS,
    recent,
    before,
    lists: Object.fromEntries(CANDIDATE_STATUSES.map((status, index) => [status, lists[index]])),
  };
}
