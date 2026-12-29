/**
 * agent-notes/client.js — how this server talks to the agents' shared notes
 * on the lab host (ADR 0057).
 *
 * Two addresses, one key (AGENT_NOTES_SITE_KEY), both on the lab host's own
 * guard (lab-host/ansible/roles/agent_notes): `/control` for the switches and
 * what was refused, and `/mcp` for the notes. The address is a constant here,
 * not a setting, so the key can only ever go to that host, and a redirect is
 * never followed.
 *
 * The guard decides what the key may do: read every note, write in
 * From Owner/ and nowhere else, delete nothing.
 *
 * What the far end says when something fails never reaches an answer: its
 * refusals are matched to the sentences below. Nothing here logs.
 */
import { AuthoredError } from '../http/error-response.js';
import { readTextWithin } from '../http/bounded-body.js';

export const NOTES_ORIGIN = 'https://agent-notes.lab.hybridcloudworks.com';
export const KEY_SETTING = 'AGENT_NOTES_SITE_KEY';
export const REQUEST_TIMEOUT_MS = 15_000;
const MAX_ANSWER_BYTES = 4 * 1024 * 1024;
const PROTOCOL_VERSION = '2025-06-18';

/** A failure with its own sentence, status and code. */
export class NotesError extends AuthoredError {
  constructor(message, status, code) {
    super(message, { status, code });
  }
}

const unreachable = () =>
  new NotesError('The notes service on the lab host did not answer. Try again in a minute; if it stays down, look at the lab host.', 502, 'NOTES_UNREACHABLE');
const unreadable = () => new NotesError('The notes service gave an answer this page cannot read.', 502, 'NOTES_UNREADABLE');

/** The sentence for an HTTP status that is not a success, from either address. */
function refusedStatus(status) {
  if (status === 401) {
    return new NotesError('The notes service did not accept this site’s key. The key on Integrations → Keys and the one on the lab host must be the same.', 502, 'NOTES_KEY_REFUSED');
  }
  if (status === 404) return new NotesError('The lab host has no key for this site yet, so the notes are closed to it.', 502, 'NOTES_SITE_KEY_UNSET');
  return new NotesError('The notes service had a problem and could not do this.', 502, 'NOTES_FAILED');
}

/** What a tool can refuse, by words the guard and the vault server write themselves. */
const TOOL_REFUSALS = [
  [/^\W*(?:\w*error\w*\W+)?note not found/i, 'That note is not in the vault. It may have been moved or renamed.', 404, 'NOTE_NOT_FOUND'],
  [/note already exists/i, 'A note with that name is already there. Choose another name.', 409, 'NOTE_EXISTS'],
  [/read-only for now/i, 'Writing is turned off for the whole vault, so nothing was saved.', 409, 'WRITES_OFF'],
  [/looks like it holds a key/i, 'This looks like it holds a key, a token or an ID number, so nothing was saved. Take it out and save again.', 400, 'LOOKS_LIKE_A_SECRET'],
  [/concurrent write/i, 'The note is being changed right now. Wait a moment, load it again and save.', 409, 'NOTE_BUSY'],
];

function toolRefusal(text) {
  const known = TOOL_REFUSALS.find(([pattern]) => pattern.test(text));
  if (known) return new NotesError(...known.slice(1));
  return new NotesError('The notes service refused this, so nothing was changed.', 502, 'NOTES_REFUSED');
}

const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** The answer to one JSON-RPC call: plain JSON, or the matching `data:` line of an event stream. */
export function rpcAnswer(text, id) {
  const isAnswer = (message) => message?.id === id && ('result' in message || 'error' in message);
  const whole = parse(text);
  if (isAnswer(whole)) return whole;
  const lines = text.split(/\r?\n/).filter((line) => line.startsWith('data:'));
  return lines.map((line) => parse(line.slice(5).trim())).find(isAnswer) ?? null;
}

const isOk = (status) => status >= 200 && status < 300;

/**
 * The one way out: `send(path, method, { body, headers })` answers
 * `{ status, text, header }` for any status, and throws a NotesError when
 * nothing readable came back.
 */
const createSend = (key, fetchImpl) => async (path, method, { body, headers = {} } = {}) => {
  const hasBody = body !== undefined;
  let response;
  let read;
  try {
    response = await fetchImpl(`${NOTES_ORIGIN}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json, text/event-stream',
        ...(hasBody && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: hasBody ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    read = await readTextWithin(response, MAX_ANSWER_BYTES);
  } catch {
    throw unreachable();
  }
  if (read.tooLarge) throw unreadable();
  return { status: response.status, text: read.text, header: (name) => response.headers.get(name) };
};

const isObject = (value) => value !== null && typeof value === 'object';

/** The switches from a `/control` answer, or the reason there are none. */
function controlState({ status, text }) {
  if (!isOk(status)) throw refusedStatus(status);
  const state = parse(text);
  if (typeof state?.writes !== 'boolean' || !isObject(state.agents)) throw unreadable();
  return state;
}

/** Sets one agent's switches. The guard keeps a pause it could not save until it restarts, and says so with 500. */
async function changeSwitches(send, change) {
  const answer = await send('/control', 'PUT', { body: change });
  if (answer.status === 500) {
    throw new NotesError('The switch could not be saved on the lab host. A pause or a stop still holds until the notes service restarts; anything else did not change.', 502, 'SWITCH_NOT_SAVED');
  }
  return controlState(answer);
}

/** A tool's text, or its refusal thrown. */
function toolText({ content, isError }) {
  const parts = Array.isArray(content) ? content : [];
  const text = parts.filter((part) => part?.type === 'text').map((part) => part.text).join('\n');
  if (isError) throw toolRefusal(text);
  return text;
}

/** Opens a session with the notes server: `{ post, rpc, end }`. */
async function openSession(send) {
  let lastId = 0;
  let headers = {};
  const post = (message) => send('/mcp', 'POST', { headers, body: { jsonrpc: '2.0', ...message } });

  async function rpc(method, params) {
    lastId += 1;
    const id = lastId;
    const answer = await post({ id, method, params });
    if (!isOk(answer.status)) throw refusedStatus(answer.status);
    const message = rpcAnswer(answer.text, id);
    if (!message?.result) throw unreadable();
    return { result: message.result, header: answer.header };
  }

  const opened = await rpc('initialize', {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'hcw-admin-portal', version: '1' },
  });
  const sessionId = opened.header('mcp-session-id');
  headers = { 'MCP-Protocol-Version': PROTOCOL_VERSION, ...(sessionId && { 'Mcp-Session-Id': sessionId }) };
  // The server also ends an idle session by itself, so a failure to end one is nothing.
  const end = async () => {
    if (sessionId) await send('/mcp', 'DELETE', { headers }).catch(() => {});
  };
  return { post, rpc, end };
}

/** Runs `work(call)` in one session and ends it. `call(tool, args)` answers the tool's text. */
async function withNotes(send, work) {
  const { post, rpc, end } = await openSession(send);
  try {
    await post({ method: 'notifications/initialized' });
    return await work(async (name, args) => toolText((await rpc('tools/call', { name, arguments: args })).result));
  } finally {
    await end();
  }
}

/**
 * @param {object} options
 * @param {string} options.key the site's key
 * @param {typeof fetch} [options.fetch]
 */
export function createNotesClient({ key, fetch: fetchImpl = globalThis.fetch }) {
  const send = createSend(key, fetchImpl);
  return {
    withNotes: (work) => withNotes(send, work),
    readControl: async () => controlState(await send('/control', 'GET')),
    setSwitches: (change) => changeSwitches(send, change),
  };
}
