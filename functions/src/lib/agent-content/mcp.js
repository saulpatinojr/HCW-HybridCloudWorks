/**
 * agent-content/mcp.js — the Agent Content API as an MCP server (ADR 0049).
 *
 * Claude adds a remote MCP server as a "custom connector": a URL, and a
 * credential sent in a request header on every call. Muse adds a REST API
 * the same way, which is why the Agent Content API (ADR 0037) works for Koda
 * and did not work for the Claude Publisher key: Claude speaks the Model
 * Context Protocol (JSON-RPC 2.0 over HTTP), not plain REST. This module is
 * that protocol, in front of the same routes. It adds no new credential, no
 * new switch and no new store write of its own.
 *
 * WHAT IS REUSED, UNCHANGED
 *
 *   - The key guard (guard.js): the same `hcwk_…` agent key, read from the
 *     Authorization header (Bearer or bare) or X-API-Key / X-Agent-Key, never
 *     from the address; matched against each key's hash; under the same 120
 *     calls a minute; refused with the same denial audit rows. Any agent key
 *     works here, and acts with its own switches: the Claude Publisher key is
 *     the one this was built for, and Koda's key is not changed by it.
 *   - The routes (handlers.js createAgentContentHandlers): every tool calls
 *     the same handler the matching /api/agent-content/v1/ route calls, so a
 *     draft written here gets the Drafts stage's field allow-list, size caps,
 *     etag protection, refusals and audit rows, with `claude (agent)` as its
 *     editor when the Claude Publisher key made it. There is no publish,
 *     schedule or delete tool, because there is no such route.
 *
 * ONE COUNT PER CALL
 *
 * The request is authenticated once, here, which counts it once against the
 * key's limit. The handlers are then given a guard that hands back that
 * identity and checks only the tool's capability, against the same record,
 * with the same 403 and the same capability-off denial row the key guard
 * writes. A tool call is therefore one count, as a v1 route call is.
 *
 * TRANSPORT
 *
 * Streamable HTTP, stateless: every request is a POST carrying one JSON-RPC
 * message (or a batch, which older clients send), answered with
 * `application/json`. A notification or a response from the client is
 * acknowledged with 202 and no body. No session id is issued and no event
 * stream is offered, so GET is answered 405 after the key check, as the
 * transport asks of a server without a stream. The Origin header is checked
 * by httpRoute's CORS evaluator before this runs (a browser page on another
 * site is refused there), which is the transport's DNS-rebinding defence.
 */
import { errorResponse } from '../http/error-response.js';
import { CAPABILITIES, enabledCapabilities } from './keys.js';

/** The path under /api/, beside the v1 routes. */
export const MCP_PATH = 'agent-content/mcp';

/** Protocol versions this server speaks, newest first. An unknown request is answered with the newest. */
export const PROTOCOL_VERSIONS = Object.freeze(['2025-11-25', '2025-06-18', '2025-03-26']);

export const SERVER_INFO = Object.freeze({
  name: 'hybridcloudworks-agent-content',
  title: 'HybridCloudWorks drafts',
  version: '1.0.0',
});

/** The largest request body read, in bytes: the drafts route's own cap plus room for the JSON-RPC envelope. */
export const MAX_MCP_REQUEST_BYTES = 300 * 1024;

const INSTRUCTIONS = [
  'This server works on the HybridCloudWorks website drafts desk with an agent key.',
  'Call get_status first: it says which agent this key is and which tools its switches allow.',
  'Drafts can be listed, read, created, saved and, where allowed, sent to review. Nothing here publishes, schedules or deletes.',
  'save_draft, send_to_review and back_to_drafts need the etag from the latest read of that draft; on a conflict, read it again.',
].join(' ');

const DRAFT_FIELD_PROPERTIES = Object.freeze({
  title: { type: 'string', description: 'The article title. Required.' },
  subtitle: { type: 'string' },
  date: { type: 'string', description: 'The article date, YYYY-MM-DD.' },
  track: { type: 'string' },
  part: { type: 'string' },
  tags: { type: 'array', items: { type: 'string' } },
  reading: { type: ['number', 'string'], description: 'Reading time in minutes.' },
  body: { type: 'string', description: 'The article body in Markdown.' },
  kind: { type: 'string', description: 'A kind id from the site taxonomy.' },
  ideaOrigin: { type: 'string', description: 'An idea origin id from the site taxonomy.' },
  topic: { type: 'string', description: 'The address topic; an empty string clears it.' },
});

const FIELDS_SCHEMA = Object.freeze({
  type: 'object',
  description: 'The draft fields. Only these names are accepted.',
  properties: DRAFT_FIELD_PROPERTIES,
  required: ['title'],
  additionalProperties: false,
});

const ID = Object.freeze({ type: 'string', description: 'The draft id, from list_drafts or create_draft.' });
const ETAG = Object.freeze({ type: 'string', description: 'The etag from the latest read of this draft.' });

const objectSchema = (properties = {}, required = []) =>
  Object.freeze({ type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false });

/**
 * The tools: name, the handler it calls, the capability it needs (null for
 * the status call, which every key may make), the route's HTTP method, how
 * the arguments become the route's path parameters and body, and the schema
 * Claude reads. The order and the capabilities are handlers.js ENDPOINTS',
 * one tool per route.
 */
export const TOOLS = Object.freeze([
  {
    name: 'get_status',
    title: 'Who am I and what may I do',
    action: 'status',
    method: 'GET',
    capability: null,
    readOnly: true,
    description:
      'Which agent key this is, which switches are on, the limits, and the routes. Call this first.',
    inputSchema: objectSchema(),
    toRequest: () => ({}),
  },
  {
    name: 'list_drafts',
    title: 'List drafts',
    action: 'listDrafts',
    method: 'GET',
    capability: 'drafts.read',
    readOnly: true,
    description: 'The drafts on the desk, newest first: id, title, stage, etag and links.',
    inputSchema: objectSchema(),
    toRequest: () => ({}),
  },
  {
    name: 'get_draft',
    title: 'Read a draft',
    action: 'getDraft',
    method: 'GET',
    capability: 'drafts.read',
    readOnly: true,
    description: 'One draft with all its fields and its current etag.',
    inputSchema: objectSchema({ id: ID }, ['id']),
    toRequest: ({ id }) => ({ params: { id } }),
  },
  {
    name: 'create_draft',
    title: 'Create a draft',
    action: 'createDraft',
    method: 'POST',
    capability: 'drafts.write',
    readOnly: false,
    description:
      'Create a new draft on the desk from fields. It stays a draft: the owner reviews and publishes on the site.',
    inputSchema: objectSchema({ fields: FIELDS_SCHEMA }, ['fields']),
    toRequest: ({ fields }) => ({ body: { fields } }),
  },
  {
    name: 'create_draft_from_markdown',
    title: 'Create a draft from a Markdown file',
    action: 'createDraftFromMarkdown',
    method: 'POST',
    capability: 'drafts.write',
    readOnly: false,
    description:
      'Create a draft from the whole text of a Markdown file, front matter included (title, subtitle, date, tags and the rest).',
    inputSchema: objectSchema(
      { markdown: { type: 'string', description: 'The whole file, front matter included.' } },
      ['markdown'],
    ),
    toRequest: ({ markdown }) => ({ body: { markdown } }),
  },
  {
    name: 'save_draft',
    title: 'Save a draft',
    action: 'saveDraft',
    method: 'PUT',
    capability: 'drafts.write',
    readOnly: false,
    description:
      'Replace a draft\'s fields. Needs the etag from the latest read; a stale etag is refused with the current draft.',
    inputSchema: objectSchema({ id: ID, etag: ETAG, fields: FIELDS_SCHEMA }, ['id', 'etag', 'fields']),
    toRequest: ({ id, etag, fields }) => ({ params: { id }, body: { etag, fields } }),
  },
  {
    name: 'send_to_review',
    title: 'Send a draft to review',
    action: 'sendToReview',
    method: 'POST',
    capability: 'drafts.review',
    readOnly: false,
    description: 'Move a draft to In Review for the owner. It is not published.',
    inputSchema: objectSchema({ id: ID, etag: ETAG }, ['id', 'etag']),
    toRequest: ({ id, etag }) => ({ params: { id }, body: { etag } }),
  },
  {
    name: 'back_to_drafts',
    title: 'Move an article back to Drafts',
    action: 'backToDrafts',
    method: 'POST',
    capability: 'drafts.review',
    readOnly: false,
    description: 'Move an article that is In Review back to Drafts.',
    inputSchema: objectSchema({ id: ID, etag: ETAG }, ['id', 'etag']),
    toRequest: ({ id, etag }) => ({ params: { id }, body: { etag } }),
  },
  {
    name: 'list_published',
    title: 'List published posts',
    action: 'listPublished',
    method: 'GET',
    capability: 'published.read',
    readOnly: true,
    description: 'The posts that are live on the site, as visitors read them.',
    inputSchema: objectSchema(),
    toRequest: () => ({}),
  },
  {
    name: 'get_published',
    title: 'Read a published post',
    action: 'getPublished',
    method: 'GET',
    capability: 'published.read',
    readOnly: true,
    description: 'One live post, by its slug or id.',
    inputSchema: objectSchema({ slugOrId: { type: 'string' } }, ['slugOrId']),
    toRequest: ({ slugOrId }) => ({ params: { slugOrId } }),
  },
]);

const TOOL_BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

// JSON-RPC 2.0 error codes.
export const PARSE_ERROR = -32700;
export const INVALID_REQUEST = -32600;
export const METHOD_NOT_FOUND = -32601;
export const INVALID_PARAMS = -32602;

const http = (status, body, headers = {}) => ({
  status,
  headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** A tool is offered when its capability is on for the key (the status tool always). */
export function toolsFor(record) {
  const on = new Set(enabledCapabilities(record || {}));
  return TOOLS.filter((tool) => tool.capability === null || on.has(tool.capability));
}

/** What tools/list answers for one tool. */
export function describeTool(tool) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: {
      title: tool.title,
      readOnlyHint: tool.readOnly,
      destructiveHint: false,
      idempotentHint: tool.readOnly,
      openWorldHint: false,
    },
  };
}

/** The protocol version to answer with: the client's when this server speaks it, else the newest. */
export function negotiateVersion(requested) {
  return PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0];
}

/**
 * The arguments, checked against the tool's schema: an object, every
 * required name present as a non-empty string (or object, for `fields`), and
 * no name the schema does not list. Deeper checks are the route's own.
 * Returns an error message, or null when the arguments may go on.
 */
export function argumentProblem(tool, args) {
  if (!isObject(args)) return 'arguments must be an object';
  const { properties = {}, required = [] } = tool.inputSchema;
  const unknown = Object.keys(args).filter((name) => !Object.hasOwn(properties, name));
  if (unknown.length) return `Not an argument of ${tool.name}: ${unknown.join(', ')}`;
  for (const name of required) {
    const value = args[name];
    const expectsObject = properties[name]?.type === 'object';
    const present = expectsObject ? isObject(value) : typeof value === 'string' && value.length > 0;
    if (!present) return `${name} is required${expectsObject ? ' (an object)' : ''}`;
  }
  return null;
}

/**
 * The request a route handler reads, built from a tool call: the caller's
 * own headers (the user agent the audit row records), the path parameters,
 * and the body as `json()`, with its true Content-Length so the routes' size
 * limits read it as they read any request. No stream, so the bounded reader
 * takes the `json()` path (bounded-body.js).
 */
export function toolRequest(original, method, { params = {}, body } = {}) {
  const text = body === undefined ? '' : JSON.stringify(body);
  const length = String(Buffer.byteLength(text, 'utf8'));
  return {
    method,
    url: original?.url || '',
    params,
    query: new URLSearchParams(),
    headers: {
      get(name) {
        const key = String(name).toLowerCase();
        if (key === 'content-length') return body === undefined ? null : length;
        if (key === 'content-type') return body === undefined ? null : 'application/json';
        return original?.headers?.get?.(name) ?? null;
      },
    },
    json: async () => (body === undefined ? {} : JSON.parse(text)),
    text: async () => text,
  };
}

/** A route's HTTP answer as an MCP tool result. A refusal is a tool error the model can read and act on. */
export function toolResult(response) {
  const status = Number(response?.status) || 500;
  const raw = typeof response?.body === 'string' ? response.body : '';
  let parsed = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  const ok = status >= 200 && status < 300;
  const text = raw || JSON.stringify({ ok, status });
  return {
    content: [{ type: 'text', text }],
    ...(isObject(parsed) ? { structuredContent: parsed } : {}),
    isError: !ok,
  };
}

const labelOf = (capability) =>
  CAPABILITIES.find((entry) => entry.id === capability)?.label || capability;

/**
 * The guard the route handlers are given for one MCP request: the identity
 * this request was authenticated as, and the capability check, with the key
 * guard's 403 and its capability-off denial row. Nothing is counted again.
 */
export function verifiedGuard(auth, { auditDenial = null } = {}) {
  const forbidden = (capability) => {
    try {
      const result = auditDenial?.({
        kind: 'agent-content-denial',
        outcome: 'denied',
        reason: 'capability-off',
        capability,
        agent: auth.user.agent,
        surface: 'mcp',
      });
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      // The refusal is unchanged when the audit sink fails.
    }
    const name = auth.user.name;
    return {
      record: null,
      user: null,
      error: http(403, {
        ok: false,
        code: 'FORBIDDEN',
        error: `${name}'s key does not allow this: "${labelOf(capability)}" is switched off on the Agents page's ${name} tab.`,
      }),
    };
  };
  return {
    authenticate: async () => auth,
    requireCapability: async (_request, capability) =>
      enabledCapabilities(auth.record).includes(capability) ? auth : forbidden(capability),
  };
}

/**
 * @param {object} deps
 * @param {{ authenticate: Function }} deps.guard the key guard (guard.js)
 * @param {(guard: object, context: object) => object} [deps.handlersFor] builds the route
 *   handlers over a guard; production passes the same composition agent-content-http.js uses
 * @param {(entry: object) => unknown} [deps.auditDenial] the denial sink, for capability-off
 */
export function createAgentContentMcp({ guard, handlersFor, auditDenial = null }) {
  if (!guard) throw new Error('createAgentContentMcp requires the key guard');
  if (typeof handlersFor !== 'function') throw new Error('createAgentContentMcp requires handlersFor');

  async function callTool(auth, request, context, id, params) {
    const name = params?.name;
    const tool = typeof name === 'string' ? TOOL_BY_NAME.get(name) : undefined;
    if (!tool) return rpcError(id, INVALID_PARAMS, `There is no tool named ${JSON.stringify(name ?? null)}.`);
    const args = params.arguments === undefined ? {} : params.arguments;
    const problem = argumentProblem(tool, args);
    if (problem) return rpcError(id, INVALID_PARAMS, problem);
    const shaped = tool.toRequest(args);
    const handlers = handlersFor(verifiedGuard(auth, { auditDenial }), context);
    const response = await handlers[tool.action](toolRequest(request, tool.method, shaped), context);
    return rpcResult(id, toolResult(response));
  }

  /** One JSON-RPC message: the response object, or null for a notification or a client response. */
  async function handleMessage(auth, request, context, message) {
    if (!isObject(message) || message.jsonrpc !== '2.0') {
      return rpcError(isObject(message) ? message.id : null, INVALID_REQUEST, 'Not a JSON-RPC 2.0 message.');
    }
    const isRequest = typeof message.method === 'string' && Object.hasOwn(message, 'id');
    // A notification (no id) or the client's response to us: acknowledged, nothing to answer.
    if (!isRequest) return null;
    const { id, method, params } = message;
    switch (method) {
      case 'initialize':
        return rpcResult(id, {
          protocolVersion: negotiateVersion(params?.protocolVersion),
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS,
        });
      case 'ping':
        return rpcResult(id, {});
      case 'tools/list':
        return rpcResult(id, { tools: toolsFor(auth.record).map(describeTool) });
      case 'tools/call':
        return callTool(auth, request, context, id, params);
      case 'resources/list':
        return rpcResult(id, { resources: [] });
      case 'prompts/list':
        return rpcResult(id, { prompts: [] });
      default:
        return rpcError(id, METHOD_NOT_FOUND, `Method not found: ${method}`);
    }
  }

  /** The 401 a missing, wrong or revoked key gets, with the challenge the transport expects. */
  const withChallenge = (error) =>
    error?.status === 401
      ? { ...error, headers: { ...(error.headers || {}), 'WWW-Authenticate': 'Bearer realm="hybridcloudworks-agent-content"' } }
      : error;

  async function readMessage(request) {
    const declared = Number(request.headers?.get?.('content-length'));
    if (Number.isFinite(declared) && declared > MAX_MCP_REQUEST_BYTES) return { tooLarge: true };
    const text = typeof request.text === 'function' ? await request.text() : '';
    if (Buffer.byteLength(text, 'utf8') > MAX_MCP_REQUEST_BYTES) return { tooLarge: true };
    try {
      return { parsed: JSON.parse(text) };
    } catch {
      return { parseError: true };
    }
  }

  return {
    /** POST agent-content/mcp — one JSON-RPC message or a batch. */
    async post(request, context) {
      try {
        const auth = await guard.authenticate(request, { surface: 'mcp' });
        if (auth.error) return withChallenge(auth.error);

        const read = await readMessage(request);
        if (read.tooLarge) {
          return http(413, rpcError(null, INVALID_REQUEST, `The request is larger than ${MAX_MCP_REQUEST_BYTES} bytes.`));
        }
        if (read.parseError) return http(400, rpcError(null, PARSE_ERROR, 'The body is not JSON.'));

        // `parsed`, not `message`: the error-text scan (#945) reads any
        // destructured `message` as an error's text.
        const { parsed } = read;
        if (Array.isArray(parsed)) {
          if (parsed.length === 0) return http(400, rpcError(null, INVALID_REQUEST, 'An empty batch.'));
          const answers = [];
          // In order, one at a time: a batch is rare, and a write that depends
          // on an earlier one in the same batch should see it.
          for (const item of parsed) {
            const answer = await handleMessage(auth, request, context, item);
            if (answer) answers.push(answer);
          }
          return answers.length ? http(200, answers) : http(202);
        }
        const answer = await handleMessage(auth, request, context, parsed);
        return answer ? http(200, answer) : http(202);
      } catch (error) {
        return errorResponse(context, 'Failed to answer the MCP request', error, 500);
      }
    },

    /** GET agent-content/mcp — no event stream is offered: 405 after the key check. */
    async get(request, context) {
      try {
        const auth = await guard.authenticate(request, { surface: 'mcp' });
        if (auth.error) return withChallenge(auth.error);
        return http(
          405,
          { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'This MCP server does not offer an event stream. Send JSON-RPC messages with POST.' },
          { Allow: 'POST' },
        );
      } catch (error) {
        return errorResponse(context, 'Failed to answer the MCP request', error, 500);
      }
    },
  };
}
