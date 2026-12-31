/**
 * The Agent Vault page's routes (ADR 0057), against a stand-in for the lab
 * host's guard that keeps the same rules.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POLICY } from '../agent-content/admin-access.js';
import { AGENT_NOTES_PROBE } from '../integrations/connection-probe.js';
import { AGENT_NOTES_ROLE, createAgentNotesHandlers } from './handlers.js';
import { KEY_SETTING, NOTES_ORIGIN, rpcAnswer } from './client.js';
import { cleanPath, presentNote } from './notes.js';

const KEY = 'k'.repeat(48);
const NOW = '---\ntype: now\nagent: "Koda"\ntags:\n  - x\n---\n\n**Working on:** a page\n';

let notes;
let host;
let rows;
let sent;

const reply = (status, body, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
const stream = (message) => reply(200, `event: message\ndata: ${JSON.stringify(message)}\n\n`, { 'mcp-session-id': 's1' });

function tool({ name, arguments: args }) {
  if (name === 'vault_list_notes') return JSON.stringify(Object.keys(notes));
  if (name === 'vault_recent_notes') return JSON.stringify([{ path: 'Koda/Now.md', modified: '2027-01-02T03:04:05.000Z', bytes: 9 }]);
  if (name === 'vault_read_note') {
    if (!(args.path in notes)) throw new Error(`[Error]: note not found: "${args.path}"`);
    return notes[args.path];
  }
  if (host.writeRefusal) throw new Error(host.writeRefusal);
  if (args.path in notes && !args.overwrite) throw new Error(`[Error]: note already exists: "${args.path}"`);
  notes[args.path] = `---\nvia: Admin portal\n---\n${args.body}`;
  return `Wrote ${args.path}`;
}

function mcp({ id, method, params }) {
  if (host.notesStatus) return reply(host.notesStatus, { error: 'secret words from the far end' });
  if (id === undefined) return reply(202, '');
  const writing = params?.name === 'vault_write_note';
  if (host.failWrite && writing) return reply(502, '');
  if (host.failAfterWrite && params?.name === 'vault_read_note') return reply(502, '');
  if (method === 'initialize') return stream({ jsonrpc: '2.0', id, result: { serverInfo: {} } });
  try {
    return stream({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: tool(params) }] } });
  } catch (error) {
    return stream({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: error.message }] } });
  }
}

const fetchDouble = vi.fn(async (url, { method, headers, body, redirect }) => {
  sent.push({ url, method, auth: headers.Authorization, redirect });
  if (host.down) throw new TypeError('fetch failed');
  const message = body ? JSON.parse(body) : null;
  if (url === `${NOTES_ORIGIN}/mcp`) return message ? mcp(message) : reply(200, '');
  if (host.controlStatus) return reply(host.controlStatus, { error: 'secret words from the far end' });
  if (method === 'PUT') Object.assign(host.state.agents[message.agent], { ...message, agent: undefined });
  return reply(200, host.state);
});

const guard = { requireRole: vi.fn(async () => ({ user: { oid: 'owner' } })) };
const context = { warn: vi.fn(), error: vi.fn() };

async function run(name, { path, body, env = { [KEY_SETTING]: KEY } } = {}) {
  const handlers = createAgentNotesHandlers({ guard, env, fetch: fetchDouble, store: { upsertDoc: async (_, row) => rows.push(row) } });
  const request = { query: new URLSearchParams(path ? { path } : {}), headers: new Headers(), json: async () => body };
  const answer = await handlers[name](request, context);
  return { status: answer.status, headers: answer.headers, ...JSON.parse(answer.body) };
}

beforeEach(() => {
  vi.clearAllMocks();
  rows = [];
  sent = [];
  notes = { 'Koda/Now.md': NOW, 'Claude/Now.md': 'Plain', 'From Owner/Direction.md': '---\ntype: direction\n---\nGo left' };
  host = {
    state: {
      writes: true,
      switchesKnown: true,
      startedAt: '2027-01-01T00:00:00.000Z',
      agents: { Koda: { paused: false, writes: true }, Claude: { paused: false, writes: true } },
      recent: [{ at: '2027-01-01T00:00:00.000Z', agent: 'Koda', outcome: 'refused', path: 'Rules.md', reason: 'Koda may read it', extra: 'x' }],
    },
  };
});

describe('who may use it', () => {
  it('asks for the owner’s role on every route, reads included, before anything is sent', async () => {
    guard.requireRole.mockResolvedValue({ error: { status: 403, body: '{}' } });
    for (const name of ['overview', 'getNote', 'putNote', 'putSwitches']) expect((await run(name)).status, name).toBe(403);
    guard.requireRole.mockResolvedValue({ user: { oid: 'owner' } });
    expect(new Set(guard.requireRole.mock.calls.map(([, role]) => role))).toEqual(new Set([AGENT_NOTES_ROLE]));
    expect(AGENT_NOTES_ROLE).toBe('super_admin');
    expect(sent).toEqual([]);
  });

  it('is in no agent key’s list, so no agent can lift its own pause', () => {
    for (const path of ['cms/agent-notes', 'cms/agent-notes/note', 'cms/agent-notes/switches']) {
      expect(POLICY.filter((row) => row.pattern.test(path)), path).toEqual([]);
    }
  });

  it('sends the key to the lab host only, and follows no redirect', async () => {
    await run('overview');
    expect(sent.length).toBeGreaterThan(5);
    for (const call of sent) expect(call).toMatchObject({ url: expect.stringMatching(/^https:\/\/agent-notes\.lab\.hybridcloudworks\.com\/(?:mcp|control)$/), auth: `Bearer ${KEY}`, redirect: 'manual' });
    expect(AGENT_NOTES_PROBE).toEqual({ origin: NOTES_ORIGIN, setting: KEY_SETTING });
  });

  it('says there is no key, for one that is unset or unresolved', async () => {
    for (const value of [undefined, '@Microsoft.KeyVault(SecretUri=https://example.invalid/x)']) {
      expect(await run('overview', { env: { [KEY_SETTING]: value } })).toMatchObject({ status: 503, code: 'AGENT_NOTES_NOT_CONFIGURED' });
    }
    expect(sent).toEqual([]);
  });
});

describe('the first read', () => {
  it('answers the switches, both Now notes, every path and what changed last, and is never cached', async () => {
    const answer = await run('overview');
    expect(answer.headers['Cache-Control']).toBe('private, no-store');
    expect(answer.control).toMatchObject({ writesOn: true, agents: [{ agent: 'Koda', paused: false, writes: true }, { agent: 'Claude' }] });
    expect(answer.control.recent[0]).toMatchObject({ outcome: 'refused', path: 'Rules.md' });
    expect(answer.control.recent[0]).not.toHaveProperty('extra');
    expect(answer.now[0].note).toMatchObject({ properties: { type: 'now', agent: 'Koda' }, body: '**Working on:** a page\n' });
    expect(answer.paths).toContain('From Owner/Direction.md');
    expect(answer.changed).toEqual([{ path: 'Koda/Now.md', modified: '2027-01-02T03:04:05.000Z' }]);
    expect(sent.at(-1).method).toBe('DELETE');
  });

  it('answers null for a Now note that isn’t there', async () => {
    delete notes['Claude/Now.md'];
    expect((await run('overview')).now[1]).toEqual({ agent: 'Claude', note: null });
  });

  it('still answers the switches when only the notes server is down', async () => {
    host.notesStatus = 502;
    const answer = await run('overview');
    expect(answer).toMatchObject({ status: 200, paths: [], now: [], notesError: expect.stringContaining('had a problem') });
    expect(answer.control.agents).toHaveLength(2);
  });

  it.each([
    [{ down: true }, 'NOTES_UNREACHABLE'],
    [{ controlStatus: 401 }, 'NOTES_KEY_REFUSED'],
    [{ controlStatus: 404 }, 'NOTES_SITE_KEY_UNSET'],
    [{ controlStatus: 503 }, 'NOTES_FAILED'],
    [{ state: { hello: 1 } }, 'NOTES_UNREADABLE'],
  ])('says what is wrong in its own words (%o)', async (change, code) => {
    Object.assign(host, change);
    const answer = await run('overview');
    expect(answer).toMatchObject({ status: 502, code });
    expect(JSON.stringify([answer, context.warn.mock.calls])).not.toContain('secret words');
    expect(context.warn).toHaveBeenCalledWith(`[agent-notes] overview: ${code}`);
  });
});

describe('one note', () => {
  it('reads it, and answers 404 for one that isn’t there and 400 for a name that isn’t one', async () => {
    expect((await run('getNote', { path: 'From Owner/Direction.md' })).note.body).toBe('Go left');
    expect(await run('getNote', { path: 'Koda/Gone.md' })).toMatchObject({ status: 404, code: 'NOTE_NOT_FOUND' });
    sent = [];
    expect((await run('getNote', { path: '../etc/passwd' })).status).toBe(400);
    expect(sent).toEqual([]);
  });

  it('saves over the version that was opened, and refuses an older one without writing', async () => {
    const path = 'From Owner/Direction.md';
    const { version } = (await run('getNote', { path })).note;
    const saved = await run('putNote', { body: { path, body: 'Go right', version } });
    expect(saved).toMatchObject({ status: 200, note: { body: 'Go right', properties: { via: 'Admin portal' } } });
    expect(await run('putNote', { body: { path, body: 'From an old tab', version } })).toMatchObject({ status: 409, code: 'NOTE_CHANGED' });
    expect(notes[path]).toContain('Go right');
  });

  it('answers saved when only the read-back fails, and never calls an unanswered write a refusal', async () => {
    const body = { path: 'From Owner/Plan.md', body: 'Hello', version: null };
    host.failAfterWrite = true;
    expect(await run('putNote', { body })).toMatchObject({ status: 200, ok: true, note: null });
    expect(notes['From Owner/Plan.md']).toContain('Hello');
    expect(rows).toHaveLength(1);
    host.failAfterWrite = false;
    host.failWrite = true;
    expect(await run('putNote', { body: { ...body, path: 'From Owner/Two.md' } })).toMatchObject({ status: 502, code: 'SAVE_NOT_CONFIRMED' });
    expect(rows).toHaveLength(2);
  });

  it('makes a new note, never over one that is there', async () => {
    const body = { path: 'From Owner/Plan.md', body: 'Hello', version: null };
    expect((await run('putNote', { body })).status).toBe(200);
    expect(await run('putNote', { body })).toMatchObject({ status: 409, code: 'NOTE_EXISTS' });
  });

  it.each([
    [{ path: 'Koda/Now.md' }, 403],
    [{ path: 'From Owner/../Rules.md' }, 400],
    [{ path: 'From Owner/note.txt' }, 400],
    [{ body: '  ' }, 400],
    [{ body: '---\nagent: Koda\n---\nx' }, 400],
    [{ body: 'x'.repeat(100_001) }, 413],
    [{ version: undefined }, 400],
  ])('refuses %o before anything is sent', async (change, status) => {
    const answer = await run('putNote', { body: { path: 'From Owner/New.md', body: 'x', version: null, ...change } });
    expect(answer.status).toBe(status);
    expect(sent).toEqual([]);
  });

  it.each([
    ['This vault is read-only for now. The owner turns writing on.', 409, 'WRITES_OFF'],
    ['This looks like it holds a key, token or ID number. Nothing was saved.', 400, 'LOOKS_LIKE_A_SECRET'],
    ['concurrent write in progress', 409, 'NOTE_BUSY'],
    ['something about /srv/private', 502, 'NOTES_REFUSED'],
  ])('puts the refusal %j in its own words', async (refusal, status, code) => {
    host.writeRefusal = refusal;
    const answer = await run('putNote', { body: { path: 'From Owner/New.md', body: 'x', version: null } });
    expect(answer).toMatchObject({ status, code });
    expect(answer.error).not.toContain(refusal);
    expect(rows.map((row) => row.action)).toEqual(['agent_notes_save_requested']);
  });
});

describe('the switches', () => {
  it('sets one agent’s and answers the new state', async () => {
    const answer = await run('putSwitches', { body: { agent: 'Koda', paused: true } });
    expect(answer.control.agents).toEqual([{ agent: 'Koda', paused: true, writes: true }, { agent: 'Claude', paused: false, writes: true }]);
  });

  it('shows Gemini once the lab host names it, always as reading only, with a pause and nothing else', async () => {
    expect((await run('overview')).control.agents.map(({ agent }) => agent)).toEqual(['Koda', 'Claude']);
    host.state.agents.Gemini = { paused: false, writes: true };
    const answer = await run('overview');
    expect(answer.control.agents[2]).toEqual({ agent: 'Gemini', paused: false, writes: false, readsOnly: true });
    expect(answer.now.map(({ agent }) => agent)).toEqual(['Koda', 'Claude']);
    expect((await run('putSwitches', { body: { agent: 'Gemini', paused: true } })).control.agents[2].paused).toBe(true);
    sent = [];
    expect((await run('putSwitches', { body: { agent: 'Gemini', writes: true } })).status).toBe(400);
    expect(sent).toEqual([]);
  });

  it.each([[{}], [{ agent: '__proto__', paused: true }], [{ agent: 'Koda' }], [{ agent: 'Site', paused: true }], [{ agent: 'Koda', paused: 'yes' }], [{ agent: 'Koda', master: true }]])('refuses %o', async (body) => {
    expect((await run('putSwitches', { body })).status).toBe(400);
    expect(sent).toEqual([]);
    expect(rows).toEqual([]);
  });

  it('says that an unsaved pause still holds, and keeps the audit row', async () => {
    host.controlStatus = 500;
    expect(await run('putSwitches', { body: { agent: 'Koda', paused: true } })).toMatchObject({ status: 502, code: 'SWITCH_NOT_SAVED' });
    expect(rows).toHaveLength(1);
  });
});

it('leaves an audit row without a note’s name or text', async () => {
  await run('putNote', { body: { path: 'From Owner/Private plan.md', body: 'Private words', version: null } });
  await run('putSwitches', { body: { agent: 'Claude', writes: false } });
  expect(rows.map(({ action, details }) => [action, details])).toEqual([
    ['agent_notes_save_requested', { created: true }],
    ['agent_notes_switch_requested', { agent: 'Claude', writes: false }],
  ]);
  expect(JSON.stringify(rows)).not.toContain('Private');
});

describe('small parts', () => {
  it('reads an answer as JSON or as a stream, and only the one it asked for', () => {
    const answer = { id: 2, result: {} };
    expect(rpcAnswer(JSON.stringify(answer), 2)).toEqual(answer);
    expect(rpcAnswer(`data: {"method":"notifications/message"}\n\ndata: ${JSON.stringify(answer)}\n`, 2)).toEqual(answer);
    expect(rpcAnswer(JSON.stringify(answer), 3)).toBeNull();
    expect(rpcAnswer('<html>', 2)).toBeNull();
  });

  it('takes only a plain path to a note', () => {
    expect(cleanPath('Koda/Log/2027-01-05 0930 Title.md')).toBeTruthy();
    for (const path of ['/a.md', 'a//b.md', '.a/b.md', 'a/ b.md', 'a\\b.md', 'a\u202eb.md', 'a', null]) expect(cleanPath(path), String(path)).toBeNull();
  });

  it('hides no line that a save would drop: an odd first or last dash line makes it all text', () => {
    for (const raw of ['---  \nMy first line\n\n---\nrest', '---\na: b\n---x\nmore\n---\nrest']) expect(presentNote('A.md', raw).body).toBe(raw);
    expect(presentNote('A.md', '---\n---\nkept\n---\nrest').body).toBe('kept\n---\nrest');
  });

  it('leaves a note with no properties, or an unclosed block, as it is', () => {
    expect(presentNote('a.md', 'Text\n---\nmore')).toMatchObject({ properties: {}, body: 'Text\n---\nmore' });
    expect(presentNote('a.md', '---\nagent: x\n')).toMatchObject({ properties: {}, body: '---\nagent: x\n' });
  });
});
