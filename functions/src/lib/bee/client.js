/**
 * bee/client.js — the calls this site makes to Bee (ADR 0058).
 *
 *   changes(cursor)          GET /v1/changes            what changed since last time, as ids
 *   voiceNotes(cursor)       GET /v1/journals           the newest voice notes
 *   voiceNote(id)            GET /v1/journals/{id}
 *   conversations(cursor)    GET /v1/conversations      the newest conversations
 *   conversation(id)         GET /v1/conversations/{id}
 *
 * THE TOKEN CAN DO FAR MORE THAN THIS FILE DOES. It opens the owner's whole
 * Bee account and can change and delete, and Bee offers no narrower one. So
 * the rule is kept here, in code: every request goes through `call()`, which
 * sends GET and nothing else and refuses a path that is not listed in api.js
 * before anything is sent, and only-read-calls.test.js reads the source and
 * fails if another method, path or caller appears. Photos, places, calendar
 * and mail briefs, facts and insights are never asked for.
 *
 * WHAT NEVER LEAVES THIS FILE. The token goes in the Authorization header and
 * nowhere else. Bee's answer is parsed here and cut down to the few fields
 * the site uses, so a conversation's address and coordinates, which Bee sends
 * with it, stop here. No answer is ever copied into an error or a log line.
 *
 * Requests go through guardedFetch: one deadline, a size limit, https only,
 * and no redirects, because the token must never be sent on to another
 * address. Nothing is retried here; the timer comes round again.
 */
import { AuthoredError, withUpstreamStatus } from '../http/error-response.js';
import { guardedFetch } from '../http/guarded-fetch.js';
import { readSetting } from '../http/read-setting.js';
import {
  ALLOWED_ITEM_PATHS,
  ALLOWED_PATHS,
  API_BASE,
  CHANGES_PATH,
  CONVERSATIONS_PATH,
  TOKEN_SETTING,
  VOICE_NOTES_PATH,
  sentenceForStatus,
} from './api.js';

/** One request may take this long, answer included. */
export const CALL_TIMEOUT_MS = 10_000;
/** The largest answer read: one long conversation with its transcript. */
export const MAX_ANSWER_BYTES = 8 * 1024 * 1024;
export const VOICE_NOTES_PER_PAGE = 50;
export const CONVERSATIONS_PER_PAGE = 20;

/** The shape of an id Bee gives: letters, digits, dash and underscore. */
export const BEE_ID = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * A failed Bee call. `code` is BEE_HTTP_<status>, BEE_UNREADABLE (an answer
 * that was not the expected JSON), BEE_UNREACHABLE (no answer),
 * BEE_CURSOR (Bee no longer knows the saved place in its list of changes)
 * or BEE_PATH_REFUSED.
 */
export class BeeError extends AuthoredError {
  constructor(status, reason) {
    const answered = Number.isInteger(status);
    const [sentence, code] = REASONS[reason] ?? [sentenceForStatus(status), answered ? `BEE_HTTP_${status}` : 'BEE_UNREACHABLE'];
    super(`${sentence}${answered && !reason ? ` (HTTP ${status})` : ''}.`, { code });
    if (answered) withUpstreamStatus(this, status);
  }
}
const REASONS = {
  unreadable: ['The answer from Bee could not be read', 'BEE_UNREADABLE'],
  refused: ['This site only reads voice notes and conversations from Bee', 'BEE_PATH_REFUSED'],
  cursor: ['Bee no longer has the saved place in its list of changes', 'BEE_CURSOR'],
};

/** The token as set, or '' when the setting is empty or its Key Vault secret does not exist yet. */
export const readToken = (env = process.env) => readSetting(env, TOKEN_SETTING);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');
const cursorOf = (value) => (typeof value === 'string' && value && value.length <= 2000 ? value : null);

/** An ISO time from Bee's epoch value (seconds or milliseconds), or null. */
export function timeOf(value) {
  if (!Number.isFinite(value) || value <= 0) return null;
  const date = new Date(value < 1e12 ? value * 1000 : value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** One read: a listed path, or one item of a listed path. Answers the parsed JSON object. */
async function call(conn, path, { id = null, query = {} } = {}) {
  const allowed = id === null ? ALLOWED_PATHS.includes(path) : ALLOWED_ITEM_PATHS.includes(path) && BEE_ID.test(id);
  if (!allowed) throw new BeeError(undefined, 'refused');
  const target = new URL(`${API_BASE}${path}${id === null ? '' : `/${id}`}`);
  for (const [name, value] of Object.entries(query)) if (value) target.searchParams.set(name, String(value));
  const fetched = await fetchAnswer(conn, target);
  if (!fetched.response.ok) throw refusalOf(fetched);
  return parsed(fetched);
}

async function fetchAnswer({ token, fetchImpl, resolve, dispatcherFor, timeoutMs }, target) {
  try {
    return await guardedFetch(target.toString(), {
      fetch: fetchImpl,
      ...(resolve ? { resolve } : {}),
      ...(dispatcherFor ? { dispatcherFor } : {}),
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      httpsOnly: true,
      maxRedirects: 0,
      timeoutMs,
      maxBytes: MAX_ANSWER_BYTES,
    });
  } catch (error) {
    // A redirect is an answer, and it is refused on purpose (see the header).
    throw new BeeError(Number.isInteger(error?.status) ? error.status : undefined);
  }
}

/** A refusal: Bee's two words for a stale cursor are matched, never passed on. */
function refusalOf(fetched) {
  const { status } = fetched.response;
  if (status === 400 || status === 410) {
    let word = null;
    try {
      word = JSON.parse(fetched.text())?.error;
    } catch {
      // Not JSON: an ordinary refusal.
    }
    if (word === 'cursor_too_old' || word === 'invalid_cursor') return new BeeError(status, 'cursor');
  }
  return new BeeError(status);
}

function parsed(fetched) {
  let answer = null;
  try {
    answer = JSON.parse(fetched.text());
  } catch {
    // Handled below with everything else that is not an object.
  }
  if (!isObject(answer)) throw unreadable(fetched.response.status);
  return answer;
}
const unreadable = (status = 200) => new BeeError(status, 'unreadable');

/** A list field of an answer; its absence means the answer was not the expected one. */
function listOf(answer, field) {
  if (!Array.isArray(answer[field])) throw unreadable();
  return answer[field];
}

/** The fields of a voice note the site uses. */
function voiceNoteOf(raw) {
  const id = String(raw?.id ?? '');
  if (!isObject(raw) || !BEE_ID.test(id)) return null;
  return {
    id,
    text: textOf(raw.text),
    // Bee names two states before the text is final; anything else is final.
    ready: !['PREPARING', 'ANALYZING'].includes(raw.state),
    recordedAt: timeOf(raw.created_at),
    updatedAt: timeOf(raw.updated_at) ?? timeOf(raw.created_at),
  };
}

/** The fields of a conversation the site uses; its place and everything else stop here. */
function conversationOf(raw) {
  const id = String(raw?.id ?? '');
  if (!isObject(raw) || !BEE_ID.test(id)) return null;
  return {
    id,
    startedAt: timeOf(raw.start_time) ?? timeOf(raw.created_at),
    endedAt: timeOf(raw.end_time),
    summary: textOf(raw.summary) || textOf(raw.short_summary),
    shortSummary: textOf(raw.short_summary),
  };
}

/**
 * What was said, in order, as `{ speaker, text }`. Bee's own name or number
 * for a speaker is replaced with "Speaker 1", "Speaker 2" in the order they
 * first speak. Names spoken aloud stay in the text.
 */
export function transcriptOf(raw) {
  const all = Array.isArray(raw?.transcriptions) ? raw.transcriptions.filter(isObject) : [];
  // Bee keeps a live transcription and a better one made afterwards.
  const best = all.find((one) => one.realtime !== true) ?? all[0];
  const said = (Array.isArray(best?.utterances) ? best.utterances : []).filter((one) => isObject(one) && textOf(one.text));
  const at = (one) => (Number.isFinite(one.spoken_at) ? one.spoken_at : Number(one.start) || 0);
  const speakers = new Map();
  return [...said]
    .sort((a, b) => at(a) - at(b))
    .map((one) => {
      const who = String(one.speaker ?? '');
      if (!speakers.has(who)) speakers.set(who, `Speaker ${speakers.size + 1}`);
      return { speaker: speakers.get(who), text: textOf(one.text) };
    });
}

/**
 * @param {object} deps
 * @param {string} deps.token - never logged, never put in a URL
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {Function} [deps.resolve] - DNS lookup, for tests (guardedFetch)
 * @param {Function} [deps.dispatcherFor] - connection pinning, for tests (guardedFetch)
 * @param {number} [deps.timeoutMs]
 */
export function createBeeClient({ token, fetchImpl = globalThis.fetch, resolve, dispatcherFor, timeoutMs = CALL_TIMEOUT_MS }) {
  const conn = { token, fetchImpl, resolve, dispatcherFor, timeoutMs };
  return {
    /** The voice notes that changed since `cursor`, and the next cursor. */
    async changes(cursor = null) {
      const answer = await call(conn, CHANGES_PATH, { query: { cursor } });
      const ids = (Array.isArray(answer.journals) ? answer.journals : []).map(String).filter((id) => BEE_ID.test(id));
      return { voiceNoteIds: ids, cursor: cursorOf(answer.next_cursor) };
    },
    async voiceNotes(cursor = null) {
      const answer = await call(conn, VOICE_NOTES_PATH, { query: { limit: VOICE_NOTES_PER_PAGE, cursor } });
      return { items: listOf(answer, 'journals').map(voiceNoteOf).filter(Boolean), cursor: cursorOf(answer.next_cursor) };
    },
    async voiceNote(id) {
      const answer = await call(conn, VOICE_NOTES_PATH, { id });
      const note = voiceNoteOf(isObject(answer.journal) ? answer.journal : answer);
      if (!note) throw unreadable();
      return note;
    },
    async conversations(cursor = null) {
      const answer = await call(conn, CONVERSATIONS_PATH, { query: { limit: CONVERSATIONS_PER_PAGE, cursor } });
      return { items: listOf(answer, 'conversations').map(conversationOf).filter(Boolean), cursor: cursorOf(answer.next_cursor) };
    },
    /** One conversation, with its transcript. */
    async conversation(id) {
      const answer = await call(conn, CONVERSATIONS_PATH, { id });
      const raw = isObject(answer.conversation) ? answer.conversation : answer;
      const conversation = conversationOf(raw);
      if (!conversation) throw unreadable();
      return { ...conversation, transcript: transcriptOf(raw) };
    },
  };
}
