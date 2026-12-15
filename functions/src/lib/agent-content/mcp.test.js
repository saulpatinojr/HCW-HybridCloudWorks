import { describe, expect, it, vi } from 'vitest';
import {
  INVALID_PARAMS,
  INVALID_REQUEST,
  MAX_MCP_REQUEST_BYTES,
  METHOD_NOT_FOUND,
  PARSE_ERROR,
  PROTOCOL_VERSIONS,
  TOOLS,
  argumentProblem,
  createAgentContentMcp,
  messageKind,
  negotiateVersion,
  toolRequest,
  toolResult,
  toolsFor,
  verifiedGuard,
} from './mcp.js';
import { MAX_REQUEST_BYTES as MAX_DRAFT_REQUEST_BYTES } from '../cms/drafts-markdown.js';
import { ENDPOINTS } from './handlers.js';
import { agentKeyById, agentUserOf } from './keys.js';

const CLAUDE = agentKeyById('claude');
const claudeAuth = (capabilities = undefined) => ({
  record: { id: CLAUDE.recordId, agent: 'claude', keyHash: 'h', ...(capabilities ? { capabilities } : {}) },
  user: { ...agentUserOf(CLAUDE), keyHint: 'hcwk_abcd' },
  error: null,
});

const headers = (values = {}) => ({
  get: (name) => values[String(name).toLowerCase()] ?? null,
});

const post = (message, extra = {}) => {
  const text = typeof message === 'string' ? message : JSON.stringify(message);
  return {
    method: 'POST',
    url: 'https://api.example.test/api/agent-content/mcp',
    headers: headers({ authorization: 'Bearer hcwk_x', 'user-agent': 'Claude-User', ...extra }),
    text: async () => text,
  };
};

const ok = (body) => ({ status: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function harness({ auth = claudeAuth(), routes = {} } = {}) {
  const guard = { authenticate: vi.fn(async () => auth) };
  const seen = [];
  const handlersFor = vi.fn((innerGuard) =>
    new Proxy(
      {},
      {
        get: (_target, action) => async (request) => {
          seen.push({ action, request, innerGuard });
          return routes[action] ? routes[action](request, innerGuard) : ok({ ok: true, action });
        },
      },
    ),
  );
  const auditDenial = vi.fn();
  const mcp = createAgentContentMcp({ guard, handlersFor, auditDenial });
  return { mcp, guard, handlersFor, seen, auditDenial };
}

const body = (response) => JSON.parse(response.body);

describe('agent-content MCP: the tools match the v1 routes', () => {
  it('has one tool per v1 endpoint, with the same capability', () => {
    expect(TOOLS).toHaveLength(ENDPOINTS.length);
    const byCapability = (list) => list.map((capability) => capability ?? 'none').sort();
    expect(byCapability(TOOLS.map((tool) => tool.capability))).toEqual(
      byCapability(ENDPOINTS.map(([, , capability]) => capability)),
    );
  });

  it('offers no tool that deletes; scheduling and publishing sit behind their own switches', () => {
    for (const tool of TOOLS) {
      expect(tool.name).not.toMatch(/delete|remove|unpublish/);
    }
    const gated = TOOLS.filter((tool) => /publish(?!ed)|schedule/.test(tool.name));
    expect(gated.map((tool) => [tool.name, tool.capability])).toEqual([
      ['schedule_post', 'calendar.schedule'],
      ['unschedule_post', 'calendar.schedule'],
      ['publish_post', 'posts.publish'],
    ]);
  });

  it('offers the Claude Publisher key its starting tools: status and the draft reads and writes', () => {
    const names = toolsFor(claudeAuth().record).map((tool) => tool.name);
    expect(names).toEqual([
      'get_status',
      'list_drafts',
      'get_draft',
      'create_draft',
      'create_draft_from_markdown',
      'save_draft',
      'get_writing_guide',
      'check_readiness',
    ]);
  });

  it('adds the calendar and publish tools only when the owner turns those switches on', () => {
    const names = toolsFor(claudeAuth({ 'calendar.schedule': true, 'posts.publish': true }).record).map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(['list_calendar', 'schedule_post', 'unschedule_post', 'publish_post']));
  });

  it('follows the switches on the record: a switch turned off removes its tools', () => {
    const names = toolsFor(claudeAuth({ 'drafts.write': false }).record).map((tool) => tool.name);
    expect(names).toEqual(['get_status', 'list_drafts', 'get_draft', 'get_writing_guide', 'check_readiness']);
  });
});

describe('agent-content MCP: arguments', () => {
  const tool = (name) => TOOLS.find((entry) => entry.name === name);

  it('accepts the required arguments', () => {
    expect(argumentProblem(tool('get_draft'), { id: 'abc' })).toBeNull();
    expect(argumentProblem(tool('save_draft'), { id: 'a', etag: 'e', fields: { title: 't' } })).toBeNull();
  });

  it('refuses a missing argument, an unknown one, and a non-object', () => {
    expect(argumentProblem(tool('get_draft'), {})).toMatch(/id is required/);
    expect(argumentProblem(tool('get_draft'), { id: 'a', slug: 'b' })).toMatch(/Not an argument/);
    expect(argumentProblem(tool('create_draft'), { fields: 'x' })).toMatch(/fields is required/);
    expect(argumentProblem(tool('list_drafts'), null)).toMatch(/must be an object/);
  });
});

describe('agent-content MCP: the request a route reads', () => {
  it('carries the path parameters, the body as json(), and its true length', async () => {
    const original = post({});
    const request = toolRequest(original, 'PUT', { params: { id: 'd1' }, body: { etag: 'e', fields: { title: 'é' } } });
    expect(request.method).toBe('PUT');
    expect(request.params).toEqual({ id: 'd1' });
    expect(await request.json()).toEqual({ etag: 'e', fields: { title: 'é' } });
    const length = Buffer.byteLength(JSON.stringify({ etag: 'e', fields: { title: 'é' } }), 'utf8');
    expect(request.headers.get('Content-Length')).toBe(String(length));
    expect(request.headers.get('user-agent')).toBe('Claude-User');
  });

  it('has no body or length for a read', async () => {
    const request = toolRequest(post({}), 'GET', { params: { id: 'd1' } });
    expect(request.headers.get('content-length')).toBeNull();
    expect(await request.json()).toEqual({});
  });
});

describe('agent-content MCP: route answers as tool results', () => {
  it('passes a 2xx through as content and structured content', () => {
    const result = toolResult(ok({ ok: true, drafts: [] }));
    expect(result.isError).toBe(false);
    expect(result.structuredContent).toEqual({ ok: true, drafts: [] });
    expect(JSON.parse(result.content[0].text)).toEqual({ ok: true, drafts: [] });
  });

  it('turns a refusal into a tool error the model can read', () => {
    const result = toolResult({ status: 409, body: JSON.stringify({ ok: false, code: 'CONFLICT' }) });
    expect(result.isError).toBe(true);
    expect(result.structuredContent.code).toBe('CONFLICT');
  });
});

describe('agent-content MCP: the verified guard', () => {
  it('hands back the identity without counting again', async () => {
    const auth = claudeAuth();
    const guard = verifiedGuard(auth);
    expect(await guard.authenticate()).toBe(auth);
    expect(await guard.requireCapability({}, 'drafts.write')).toBe(auth);
  });

  it('refuses a capability that is off with the key guard\'s 403 and a denial row', async () => {
    const auditDenial = vi.fn();
    const answer = await verifiedGuard(claudeAuth(), { auditDenial }).requireCapability({}, 'drafts.review');
    expect(answer.error.status).toBe(403);
    expect(body(answer.error).code).toBe('FORBIDDEN');
    expect(auditDenial).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'agent-content-denial', reason: 'capability-off', agent: 'claude', surface: 'mcp' }),
    );
  });
});

describe('agent-content MCP: POST', () => {
  it('refuses a request without a usable key with 401 and a challenge, reading nothing else', async () => {
    const refused = { status: 401, headers: { 'Content-Type': 'application/json' }, body: '{"ok":false}' };
    const { mcp, handlersFor } = harness({ auth: { record: null, user: null, error: refused } });
    const response = await mcp.post(post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), {});
    expect(response.status).toBe(401);
    expect(response.headers['WWW-Authenticate']).toMatch(/^Bearer /);
    expect(response.headers['Cache-Control']).toBe('private, no-store');
    expect(handlersFor).not.toHaveBeenCalled();
  });

  it('marks the shared 500 no-store too, when something throws', async () => {
    const guard = { authenticate: vi.fn(async () => { throw new Error('store down'); }) };
    const mcp = createAgentContentMcp({ guard, handlersFor: vi.fn() });
    const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
    for (const route of [mcp.post, mcp.get]) {
      const response = await route(post({ jsonrpc: '2.0', id: 1, method: 'ping' }), context);
      expect(response.status).toBe(500);
      expect(response.headers['Cache-Control']).toBe('private, no-store');
      expect(response.body).not.toContain('store down');
    }
  });

  it('answers initialize with the negotiated version, the tools capability and the server', async () => {
    const { mcp } = harness();
    const response = await mcp.post(
      post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {} } }),
      {},
    );
    expect(response.status).toBe(200);
    const { result } = body(response);
    expect(result.protocolVersion).toBe('2025-06-18');
    expect(result.capabilities).toEqual({ tools: { listChanged: false } });
    expect(result.serverInfo.name).toBe('hybridcloudworks-agent-content');
    expect(response.headers['Cache-Control']).toBe('private, no-store');
  });

  it('answers a version it does not speak with its newest', () => {
    expect(negotiateVersion('1999-01-01')).toBe(PROTOCOL_VERSIONS[0]);
  });

  it('acknowledges a notification with 202 and no body', async () => {
    const { mcp } = harness();
    const response = await mcp.post(post({ jsonrpc: '2.0', method: 'notifications/initialized' }), {});
    expect(response.status).toBe(202);
    expect(response.body).toBeUndefined();
  });

  it('acknowledges a client response with 202, and refuses a request whose method is not a string', async () => {
    const { mcp } = harness();
    for (const message of [
      { jsonrpc: '2.0', id: 7, result: {} },
      { jsonrpc: '2.0', id: 7, error: { code: -1, message: 'no' } },
    ]) {
      expect((await mcp.post(post(message), {})).status).toBe(202);
    }
    for (const message of [
      { jsonrpc: '2.0', id: 3, method: 5 },
      { jsonrpc: '2.0', id: 4, method: null },
      { jsonrpc: '2.0', method: { name: 'x' } },
      { jsonrpc: '2.0', id: 5 },
    ]) {
      const response = await mcp.post(post(message), {});
      expect(response.status).toBe(200);
      expect(body(response).error.code).toBe(INVALID_REQUEST);
      expect(body(response).id).toBe(message.id ?? null);
    }
    expect(messageKind({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBe('notification');
    expect(messageKind({ jsonrpc: '2.0', id: 1, method: 'ping' })).toBe('request');
  });

  it('lists the tools the key may use', async () => {
    const { mcp } = harness();
    const response = await mcp.post(post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), {});
    const names = body(response).result.tools.map((tool) => tool.name);
    expect(names).toContain('create_draft');
    expect(names).not.toContain('send_to_review');
  });

  it('calls the matching route with the verified identity, once', async () => {
    const { mcp, guard, seen } = harness();
    const response = await mcp.post(
      post({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'save_draft', arguments: { id: 'd1', etag: 'e1', fields: { title: 'Hello' } } } }),
      {},
    );
    expect(guard.authenticate).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(1);
    expect(seen[0].action).toBe('saveDraft');
    expect(seen[0].request.method).toBe('PUT');
    expect(seen[0].request.params).toEqual({ id: 'd1' });
    expect(await seen[0].request.json()).toEqual({ etag: 'e1', fields: { title: 'Hello' } });
    const { result } = body(response);
    expect(result.isError).toBe(false);
    expect(result.structuredContent).toEqual({ ok: true, action: 'saveDraft' });
  });

  it('lets the route refuse a switched-off capability as a tool error', async () => {
    const { mcp } = harness({
      routes: {
        sendToReview: async (request, innerGuard) => (await innerGuard.requireCapability(request, 'drafts.review')).error,
      },
    });
    const response = await mcp.post(
      post({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'send_to_review', arguments: { id: 'd1', etag: 'e' } } }),
      {},
    );
    const { result } = body(response);
    expect(result.isError).toBe(true);
    expect(result.structuredContent.code).toBe('FORBIDDEN');
  });

  it('refuses an unknown tool and bad arguments with invalid params', async () => {
    const { mcp, seen } = harness();
    const unknown = await mcp.post(post({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'publish' } }), {});
    expect(body(unknown).error.code).toBe(INVALID_PARAMS);
    const bad = await mcp.post(post({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'get_draft', arguments: {} } }), {});
    expect(body(bad).error.code).toBe(INVALID_PARAMS);
    expect(seen).toHaveLength(0);
  });

  it('answers an unknown method, a non-JSON body, a non-message and an oversized body', async () => {
    const { mcp } = harness();
    expect(body(await mcp.post(post({ jsonrpc: '2.0', id: 7, method: 'sampling/create' }), {})).error.code).toBe(METHOD_NOT_FOUND);
    const parse = await mcp.post(post('{not json'), {});
    expect(parse.status).toBe(400);
    expect(body(parse).error.code).toBe(PARSE_ERROR);
    expect(body(await mcp.post(post({ id: 8, method: 'ping' }), {})).error.code).toBe(INVALID_REQUEST);
    const large = await mcp.post(post({}, { 'content-length': String(MAX_MCP_REQUEST_BYTES + 1) }), {});
    expect(large.status).toBe(413);
  });

  it('refuses a batch before any message in it runs, so one request is one call', async () => {
    const { mcp, seen } = harness();
    const response = await mcp.post(
      post([
        { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_draft', arguments: { fields: { title: 'A' } } } },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'create_draft', arguments: { fields: { title: 'B' } } } },
      ]),
      {},
    );
    expect(response.status).toBe(400);
    expect(body(response).error.code).toBe(INVALID_REQUEST);
    expect(seen).toHaveLength(0);
  });

  it('takes any body the drafts route takes, and no more', () => {
    expect(MAX_MCP_REQUEST_BYTES).toBeGreaterThan(MAX_DRAFT_REQUEST_BYTES);
    expect(MAX_MCP_REQUEST_BYTES - MAX_DRAFT_REQUEST_BYTES).toBeLessThanOrEqual(16 * 1024);
  });

  it('stops reading a streamed body the moment it passes the cap, whatever Content-Length says', async () => {
    const { mcp } = harness();
    const chunk = new Uint8Array(64 * 1024);
    let reads = 0;
    const cancel = vi.fn(async () => {});
    const streamed = {
      method: 'POST',
      headers: { get: (name) => (String(name).toLowerCase() === 'content-length' ? '10' : null) },
      body: { getReader: () => ({ read: async () => { reads += 1; return { done: false, value: chunk }; }, cancel }) },
    };
    const response = await mcp.post(streamed, {});
    expect(response.status).toBe(413);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(reads).toBe(Math.floor(MAX_MCP_REQUEST_BYTES / chunk.byteLength) + 1);
  });
});

describe('agent-content MCP: GET', () => {
  it('checks the key, then says there is no event stream', async () => {
    const { mcp, guard } = harness();
    const response = await mcp.get(post({}), {});
    expect(guard.authenticate).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(405);
    expect(response.headers.Allow).toBe('POST');
    expect(response.headers['Cache-Control']).toBe('private, no-store');
  });
});

describe('agent-content MCP: end to end through the real drafts routes', () => {
  // The same handler set agent-content-http.js builds, over a small store:
  // proves the request this module builds is one the Drafts routes read.
  function memoryStore() {
    let etag = 1;
    const docs = new Map();
    const audits = [];
    return {
      docs,
      audits,
      queryDocs: vi.fn(async () => [...docs.values()].map((doc) => structuredClone(doc))),
      readDoc: vi.fn(async (container, id) => (docs.has(id) ? structuredClone(docs.get(id)) : null)),
      createDoc: vi.fn(async (container, doc) => {
        const stored = { ...structuredClone(doc), _etag: `"e${etag++}"` };
        docs.set(doc.id, stored);
        return structuredClone(stored);
      }),
      patchDoc: vi.fn(),
      deleteDocIfMatch: vi.fn(),
      upsertDoc: vi.fn(async (container, doc) => {
        audits.push({ container, ...doc });
        return doc;
      }),
    };
  }

  it('creates a draft as claude (agent), then reads it back', async () => {
    const { createAgentContentHandlers } = await import('./handlers.js');
    const store = memoryStore();
    let n = 0;
    const auth = claudeAuth();
    const mcp = createAgentContentMcp({
      guard: { authenticate: vi.fn(async () => auth) },
      handlersFor: (guard) =>
        createAgentContentHandlers({
          guard,
          store,
          publicStore: store,
          now: () => new Date('2026-12-12T12:00:00.000Z'),
          uuid: () => `id-${++n}`,
          log: {},
        }),
    });

    const created = body(
      await mcp.post(
        post({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'create_draft', arguments: { fields: { title: 'Claude can draft here now', body: '## Hello' } } },
        }),
        {},
      ),
    ).result;
    expect(created.isError).toBe(false);
    const draft = created.structuredContent.draft;
    expect(draft.title).toBe('Claude can draft here now');
    const stored = store.docs.get(draft.id);
    expect(stored.createdBy).toMatch(/claude \(agent\)/);
    expect(stored.draftOrigin).toBe('agent');

    const read = body(
      await mcp.post(
        post({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_draft', arguments: { id: draft.id } } }),
        {},
      ),
    ).result;
    expect(read.isError).toBe(false);
    expect(read.structuredContent.draft.id).toBe(draft.id);
  });
});
