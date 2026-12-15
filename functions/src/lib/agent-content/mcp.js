/**
 * agent-content/mcp.js — the Agent Content API as an MCP server (ADR 0049).
 *
 * Claude adds a remote MCP server as a "custom connector": a URL, and a
 * credential sent in a request header on every call. Muse adds a REST API
 * the same way, which is why the Agent Content API (ADR 0037) works for Koda
 * and did not work for the Claude Publisher key: Claude speaks the Model
 * Context Protocol (JSON-RPC 2.0 over HTTP), not plain REST. This module is
 * that protocol, in front of the same routes (the tools are in
 * mcp-tools.js). It adds no new credential, no new switch and no new store
 * write of its own.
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
 *     editor when the Claude Publisher key made it. The calendar and publish
 *     tools (ADR 0050) are routes too, each behind its own switch, off for
 *     every key until the owner turns it on. There is no delete or unpublish
 *     tool, because there is no such route.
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
 * message, answered with `application/json`. A batch (a JSON array, which
 * only the 2025-03-26 revision allowed) is refused: each request is counted
 * once against the key's limit, so one request must be one call. A notification or a response from the client is
 * acknowledged with 202 and no body; any other message, such as one whose
 * method is not a string, is an Invalid Request. No session id is issued and no event
 * stream is offered, so GET is answered 405 after the key check, as the
 * transport asks of a server without a stream. The Origin header is checked
 * by httpRoute's CORS evaluator before this runs (a browser page on another
 * site is refused there), which is the transport's DNS-rebinding defence.
 */
import { MAX_REQUEST_BYTES as MAX_DRAFT_REQUEST_BYTES } from '../cms/drafts-markdown.js';
import { readTextWithin } from '../http/bounded-body.js';
import { errorResponse } from '../http/error-response.js';
import { CAPABILITIES, enabledCapabilities } from './keys.js';
import {
  TOOLS,
  TOOL_BY_NAME,
  argumentProblem,
  describeTool,
  isObject,
  toolRequest,
  toolResult,
  toolsFor,
} from './mcp-tools.js';

export { TOOLS, argumentProblem, describeTool, toolRequest, toolResult, toolsFor };

/** The path under /api/, beside the v1 routes. */
export const MCP_PATH = 'agent-content/mcp';

/** Protocol versions this server speaks, newest first. An unknown request is answered with the newest. */
export const PROTOCOL_VERSIONS = Object.freeze(['2025-11-25', '2025-06-18', '2025-03-26']);

export const SERVER_INFO = Object.freeze({
  name: 'hybridcloudworks-agent-content',
  title: 'HybridCloudWorks drafts',
  version: '1.0.0',
});

/**
 * The largest request body read, in bytes: the drafts route's own whole-request
 * cap (a Markdown file whose every character doubled when escaped, drafts-markdown.js)
 * plus room for the JSON-RPC envelope, so any body the v1 route accepts fits here.
 */
export const MAX_MCP_REQUEST_BYTES = MAX_DRAFT_REQUEST_BYTES + 16 * 1024;

const INSTRUCTIONS = [
  'This server works on the HybridCloudWorks website drafts desk with an agent key.',
  'Call get_status first: it says which agent this key is and which tools its switches allow.',
  'Before drafting or rewriting a post, call get_writing_guide and follow it: the owner\'s voice, a different layout each time, and the checks the site runs.',
  'Drafts can be listed, read, created, saved and, where allowed, sent to review, scheduled on the content calendar or published. Nothing here deletes.',
  'Schedule or publish only when the owner asks in the conversation, after check_readiness passes, and say the title, date and time zone first.',
  'save_draft, send_to_review and back_to_drafts need the etag from the latest read of that draft; on a conflict, read it again.',
].join(' ');

// JSON-RPC 2.0 error codes.
export const PARSE_ERROR = -32700;
export const INVALID_REQUEST = -32600;
export const METHOD_NOT_FOUND = -32601;
export const INVALID_PARAMS = -32602;

// Tool results carry one key's drafts, readiness and calendar, so no answer
// here is kept by a browser or a proxy, as the v1 routes ADR 0050 added.
const http = (status, body, headers = {}) => ({
  status,
  headers: {
    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    'Cache-Control': 'private, no-store',
    ...headers,
  },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

/** A response from a shared helper, with this module's no-store rule added. */
const noStore = (response) => ({
  ...response,
  headers: { ...(response?.headers || {}), 'Cache-Control': 'private, no-store' },
});

const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** The protocol version to answer with: the client's when this server speaks it, else the newest. */
export function negotiateVersion(requested) {
  return PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0];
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


/** The 401 a missing, wrong or revoked key gets, with the challenge the transport expects. */
const withChallenge = (error) =>
  error?.status === 401
    ? { ...error, headers: { ...(error.headers || {}), 'WWW-Authenticate': 'Bearer realm="hybridcloudworks-agent-content"' } }
    : error;

/**
 * The request body as parsed JSON, or what was wrong with it, read under the
 * cap as it arrives (bounded-body.js). `parsed`, not `message`: the
 * error-text scan (#945) reads any destructured `message` as an error's text.
 */
async function readBody(request) {
  const read = await readTextWithin(request, MAX_MCP_REQUEST_BYTES);
  if (read.tooLarge) return { tooLarge: true };
  try {
    return { parsed: JSON.parse(read.text) };
  } catch {
    return { parseError: true };
  }
}

/** A refusal for a body that cannot be answered message by message, or null when it can. */
function bodyRefusal(read) {
  if (read.tooLarge) {
    return http(413, rpcError(null, INVALID_REQUEST, `The request is larger than ${MAX_MCP_REQUEST_BYTES} bytes.`));
  }
  if (read.parseError) return http(400, rpcError(null, PARSE_ERROR, 'The body is not JSON.'));
  // One request, one call, one count against the key's limit: a batch would
  // run many tool calls on one count.
  return Array.isArray(read.parsed)
    ? http(400, rpcError(null, INVALID_REQUEST, 'Batches are not accepted. Send one JSON-RPC message per request.'))
    : null;
}

/** tools/call: the named tool's route handler, over a guard that does not count the call again. */
async function callTool(deps, call) {
  const { auth, request, context, id, params } = call;
  const name = params?.name;
  const tool = typeof name === 'string' ? TOOL_BY_NAME.get(name) : undefined;
  const args = params?.arguments === undefined ? {} : params.arguments;
  const problem = tool
    ? argumentProblem(tool, args)
    : `There is no tool named ${JSON.stringify(name ?? null)}.`;
  if (problem) return rpcError(id, INVALID_PARAMS, problem);
  const handlers = deps.handlersFor(verifiedGuard(auth, { auditDenial: deps.auditDenial }), context);
  const response = await handlers[tool.action](toolRequest(request, tool.method, tool.toRequest(args)), context);
  return rpcResult(id, toolResult(response));
}

/** The result of each other JSON-RPC method this server knows, by name. */
const METHODS = Object.freeze({
  initialize: ({ params }) => ({
    protocolVersion: negotiateVersion(params?.protocolVersion),
    capabilities: { tools: { listChanged: false } },
    serverInfo: SERVER_INFO,
    instructions: INSTRUCTIONS,
  }),
  ping: () => ({}),
  'tools/list': ({ auth }) => ({ tools: toolsFor(auth.record).map(describeTool) }),
  'resources/list': () => ({ resources: [] }),
  'prompts/list': () => ({ prompts: [] }),
});

/** One JSON-RPC request (it has an id and a method): its response object. */
async function answerRequest(deps, call, method) {
  if (method === 'tools/call') return callTool(deps, call);
  const result = Object.hasOwn(METHODS, method) ? METHODS[method] : null;
  return result
    ? rpcResult(call.id, result(call))
    : rpcError(call.id, METHOD_NOT_FOUND, `Method not found: ${method}`);
}

/**
 * What kind of JSON-RPC 2.0 message this is: a request (a method name and an
 * id), a notification (a method name, no id), the client's response to us (a
 * result or an error, no method), or invalid (anything else, such as a
 * method that is not a string).
 */
export function messageKind(item) {
  if (!isObject(item) || item.jsonrpc !== '2.0') return 'invalid';
  if (Object.hasOwn(item, 'method')) {
    if (typeof item.method !== 'string') return 'invalid';
    return Object.hasOwn(item, 'id') ? 'request' : 'notification';
  }
  const isResponse = Object.hasOwn(item, 'id') && (Object.hasOwn(item, 'result') || Object.hasOwn(item, 'error'));
  return isResponse ? 'response' : 'invalid';
}

/** One JSON-RPC message: the response object, or null for a notification or a client response. */
async function handleMessage(deps, auth, request, context, item) {
  const kind = messageKind(item);
  if (kind === 'invalid') return rpcError(isObject(item) ? item.id : null, INVALID_REQUEST, 'Not a JSON-RPC 2.0 message.');
  // A notification or the client's response to us: acknowledged, nothing to answer.
  return kind === 'request'
    ? answerRequest(deps, { auth, request, context, id: item.id, params: item.params }, item.method)
    : null;
}

/** The one message of the body: its answer, or 202 for a notification or a client response. */
async function answerBody(deps, auth, request, context, parsed) {
  const answer = await handleMessage(deps, auth, request, context, parsed);
  return answer ? http(200, answer) : http(202);
}

/** The 405 a GET gets once its key is good: no event stream is offered. */
const NO_STREAM = () =>
  http(
    405,
    { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'This MCP server does not offer an event stream. Send JSON-RPC messages with POST.' },
    { Allow: 'POST' },
  );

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
  const deps = { handlersFor, auditDenial };

  /**
   * The key check first, then `answer(auth)`; a thrown error is the shared
   * 500. Every answer, the key guard's refusals and the 500 included, is
   * marked no-store here, without changing the shared helpers for other routes.
   */
  const guarded = (answer) => async (request, context) => {
    try {
      const auth = await guard.authenticate(request, { surface: 'mcp' });
      return noStore(auth.error ? withChallenge(auth.error) : await answer(auth, request, context));
    } catch (error) {
      return noStore(errorResponse(context, 'Failed to answer the MCP request', error, 500));
    }
  };

  return {
    /** POST agent-content/mcp — one JSON-RPC message. */
    post: guarded(async (auth, request, context) => {
      const read = await readBody(request);
      return bodyRefusal(read) || answerBody(deps, auth, request, context, read.parsed);
    }),
    /** GET agent-content/mcp — 405 after the key check. */
    get: guarded(async () => NO_STREAM()),
  };
}
