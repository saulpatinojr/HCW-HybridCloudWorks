/**
 * agent-notes/handlers.js — the Agent Vault page's routes (ADR 0057): the
 * notes the owner's two agents share on the lab host.
 *
 *   GET cms/agent-notes           the switches, what was written or refused, both agents' Now notes, every path
 *   GET cms/agent-notes/note      one note (?path=)
 *   PUT cms/agent-notes/note      { path, body, version } — From Owner/ only; version null makes a new note
 *   PUT cms/agent-notes/switches  { agent, paused?, writes? } — one agent
 *
 * Every route needs super_admin, reads included, and none is in an agent
 * key's POLICY (agent-content/admin-access.js), so an agent can neither read
 * the notes this way nor lift its own pause.
 *
 * The notes are read live each time and nothing of them is kept here. A
 * switch or a save writes one audit row, without the note's name or text. Log
 * lines carry a code only.
 *
 * Saving over a note compares versions first. The notes server has no "only
 * if unchanged" write, so two saves within a few seconds can still cross. The
 * lab host takes a snapshot every five minutes, so the earlier text can be in
 * none of them.
 */
import { readSetting } from '../http/read-setting.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { authoredMessage, errorCode, errorResponse } from '../http/error-response.js';
import { recordMutationAudit } from '../audit.js';
import { KEY_SETTING, NotesError, createNotesClient } from './client.js';
import { AGENTS, MAX_NOTE_CHARS, OWNER_FOLDER, SWITCHES, cleanPath, presentControl, presentNote } from './notes.js';

export const AGENT_NOTES_ROLE = 'super_admin';
const MAX_REQUEST_BYTES = 512 * 1024;
const RECENT_LIMIT = 60;

const json = (status, body) => ({
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  body: JSON.stringify(body),
});

const bad = (message) => new NotesError(message, 400, 'BAD_REQUEST');

/** A tool's answer that should be a JSON list. */
function listOf(text) {
  try {
    const value = JSON.parse(text);
    if (Array.isArray(value)) return value;
  } catch {
    // Falls through to the one sentence for both.
  }
  throw new NotesError('The notes service gave a list this page cannot read.', 502, 'NOTES_UNREADABLE');
}

const readNote = async (call, path) => presentNote(path, await call('vault_read_note', { path }));

const missingIsNull = (error) => {
  if (error?.code === 'NOTE_NOT_FOUND') return null;
  throw error;
};

async function bodyOf(request) {
  const read = await readJsonBodyWithin(request, MAX_REQUEST_BYTES);
  if (read.tooLarge) throw new NotesError('That note is too long to save here.', 413, 'TOO_LARGE');
  return read.body;
}

/** Both agents' Now notes, every path, and the notes changed last. */
const readVault = (client) =>
  client.withNotes(async (call) => {
    const [paths, recent, ...now] = await Promise.all([
      call('vault_list_notes', {}).then(listOf),
      call('vault_recent_notes', { limit: RECENT_LIMIT }).then(listOf),
      ...AGENTS.map((agent) => readNote(call, `${agent}/Now.md`).catch(missingIsNull)),
    ]);
    return {
      paths: paths.filter((path) => typeof path === 'string'),
      changed: recent.filter((note) => typeof note?.path === 'string').map(({ path, modified }) => ({ path, modified: modified ?? null })),
      now: AGENTS.map((agent, index) => ({ agent, note: now[index] })),
    };
  });

/**
 * The page's first read. The switches come from the guard and the notes from
 * the server behind it, so when only the notes fail the switches still show.
 */
async function overview({ client }) {
  const [control, vault] = await Promise.all([
    client.readControl().then(presentControl),
    readVault(client).catch((error) => ({ notesError: authoredMessage(error, 'The notes could not be read.') })),
  ]);
  return { control, notesError: null, paths: [], changed: [], now: [], ...vault };
}

async function getNote({ client, request }) {
  const path = cleanPath(request.query?.get?.('path'));
  if (!path) throw bad('That is not the name of a note.');
  return { note: await client.withNotes((call) => readNote(call, path)) };
}

function checkedNote({ path: rawPath, body, version }) {
  const path = cleanPath(rawPath);
  if (!path) throw bad('Give the note a plain name: letters and numbers first, ending in .md.');
  if (!path.startsWith(OWNER_FOLDER)) throw new NotesError('This page writes only in From Owner.', 403, 'NOT_OWNER_FOLDER');
  if (typeof body !== 'string' || !body.trim()) throw bad('The note is empty.');
  if (body.length > MAX_NOTE_CHARS) throw new NotesError('That note is too long to save here.', 413, 'TOO_LARGE');
  if (body.trimStart().startsWith('---')) throw bad('Start with words: a line of dashes at the very top is read as the note’s settings.');
  if (version !== null && typeof version !== 'string') throw bad('Load the note again, then save.');
  return { path, body, version };
}

/** No answer to a write is not a "no": the note may have been saved. */
const saveUnconfirmed = (error) => {
  if (!['NOTES_UNREACHABLE', 'NOTES_UNREADABLE', 'NOTES_FAILED'].includes(error?.code)) throw error;
  throw new NotesError('The lab host did not confirm the save. Copy your text, then open the note again to see whether it is there.', 502, 'SAVE_NOT_CONFIRMED');
};

/** Answers the note as saved, or `note: null` when it was saved but could not be read back. */
async function putNote({ client, request, audit }) {
  const { path, body, version } = checkedNote(await bodyOf(request));
  const note = await client.withNotes(async (call) => {
    if (version !== null && (await readNote(call, path)).version !== version) {
      throw new NotesError('This note changed after you opened it, so nothing was saved. Copy your text, load the note again and add it.', 409, 'NOTE_CHANGED');
    }
    // Before the write, as a request: a save whose answer is lost still leaves its row.
    await audit('agent_notes_save_requested', { created: version === null });
    await call('vault_write_note', { path, body, overwrite: version !== null }).catch(saveUnconfirmed);
    return readNote(call, path).catch(() => null);
  });
  return { note };
}

async function putSwitches({ client, request, audit }) {
  const { agent, ...wanted } = await bodyOf(request);
  const names = Object.keys(wanted);
  if (!AGENTS.includes(agent) || !names.length || !names.every((name) => SWITCHES.includes(name) && typeof wanted[name] === 'boolean')) {
    throw bad('Name one agent and the switch to change.');
  }
  // Before the switch, as a request: a pause the guard could not save still holds.
  await audit('agent_notes_switch_requested', { agent, ...wanted });
  return { control: presentControl(await client.setSwitches({ agent, ...wanted })) };
}

const NOT_CONFIGURED = Object.freeze({
  ok: false,
  code: 'AGENT_NOTES_NOT_CONFIGURED',
  error: 'This site has no key for the agents’ notes yet. Paste it on Integrations → Keys.',
});

/** What a failure answers: this module's own sentence, or the fixed one for anything else. */
function failed(error, { label, request, context }) {
  if (!(error instanceof NotesError)) return errorResponse(context, 'The Agent Vault request failed.', error, 500, request);
  context?.warn?.(`[agent-notes] ${label}: ${errorCode(error)}`);
  return json(error.status, { ok: false, code: error.code, error: authoredMessage(error, 'The Agent Vault request failed.') });
}

/** One route: the role, then the key, then the work. */
const route = ({ guard, store, env, fetch }, label, work) => async (request, context) => {
  const auth = await guard.requireRole(request, AGENT_NOTES_ROLE);
  if (auth.error) return auth.error;
  const key = readSetting(env, KEY_SETTING);
  if (!key) return json(503, NOT_CONFIGURED);
  const audit = (action, details) =>
    recordMutationAudit(store, { action, actor: auth.user, resource: 'agent-notes', details, context });
  try {
    return json(200, { ok: true, ...(await work({ client: createNotesClient({ key, fetch }), request, audit })) });
  } catch (error) {
    return failed(error, { label, request, context });
  }
};

/**
 * @param {object} options
 * @param {{ requireRole: Function }} options.guard
 * @param {{ upsertDoc: Function }} options.store for the audit rows
 * @param {Record<string, string|undefined>} [options.env]
 * @param {typeof fetch} [options.fetch]
 */
export function createAgentNotesHandlers({ guard, store, env = process.env, fetch }) {
  const deps = { guard, store, env, fetch };
  return {
    overview: route(deps, 'overview', overview),
    getNote: route(deps, 'note', getNote),
    putNote: route(deps, 'note-save', putNote),
    putSwitches: route(deps, 'switches', putSwitches),
  };
}
