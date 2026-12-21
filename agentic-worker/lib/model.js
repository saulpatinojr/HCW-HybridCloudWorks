/**
 * The call to the local model (the job contract, section 6, step 4): one
 * OpenAI-compatible `POST {modelUrl}/chat/completions` request, to a server on the
 * worker's own computer (config.js refuses any other address).
 *
 * What is sent is the job's own request and nothing more: its messages, maxTokens,
 * temperature and answer format. **No tools are sent** (no `tools`, no
 * `tool_choice`, no functions), so whatever a job's text says, the model can only
 * answer with text; it cannot be made to search the web, read files or run code on
 * this computer (ADR 0052, sections 6 and 9). A message is passed on only when its
 * role is system, user or assistant and its content is plain text; any other job is
 * answered `unsupported-request` without calling the model.
 *
 * The answer is the first choice's text. A leading reasoning block
 * (`<think>...</think>`, which some local models write before the answer) is taken
 * off, so it does not end up in the draft. If the answer still starts with
 * `<think>` (the model ran out of room inside its reasoning, so no closing tag
 * came), or the model says it stopped at the length limit (`finish_reason:
 * "length"`, so the text, or a JSON answer, is cut off), it is `model-error`: the
 * cut-off text is never sent as a draft. Nothing else is changed: the site cleans
 * and checks the text itself.
 *
 * Every call goes to the checked address itself: before each one the address is
 * worked out again (config.js pinnedModelUrl), so `localhost` is looked up and held
 * to this computer each time, and the call connects to the address that was
 * checked. Calls go through directFetch (http.js), which ignores any proxy set in
 * the environment, and an answer is read only up to MAX_ANSWER_BYTES.
 *
 * The outcome is one of:
 *   { ok: true, output, usage: { inputTokens, outputTokens, durationMs } }
 *   { ok: false, code }  code from WORKER_ERROR_CODES
 *   { ok: false, aborted: true }  the caller stopped the call (lease lost, shutting down)
 */
import { lookup } from 'node:dns/promises';
import { performance } from 'node:perf_hooks';
import { pinnedModelUrl } from './config.js';
import { MAX_RESULT_BYTES } from './constants.js';
import { directFetch, readCapped } from './http.js';
import { failureCode } from './site.js';

const ROLES = new Set(['system', 'user', 'assistant']);
const MAX_MESSAGES = 50;
const MAX_ANSWER_BYTES = 2 * 1024 * 1024;
/** The list of models is small; a larger answer is not read. */
const MAX_LIST_BYTES = 256 * 1024;

/** The request body for the model, or null when the job asks for something this worker does not do. */
export function buildModelRequest(request, model) {
  if (!request || typeof request !== 'object' || !Array.isArray(request.messages)) return null;
  const { messages } = request;
  if (messages.length === 0 || messages.length > MAX_MESSAGES) return null;
  if (!messages.every((m) => m && ROLES.has(m.role) && typeof m.content === 'string')) return null;
  const format = request.responseFormat ?? 'text';
  if (format !== 'text' && format !== 'json') return null;
  const body = {
    model,
    messages: messages.map(({ role, content }) => ({ role, content })),
    stream: false,
  };
  if (Number.isInteger(request.maxTokens) && request.maxTokens > 0 && request.maxTokens <= 32_768) body.max_tokens = request.maxTokens;
  if (typeof request.temperature === 'number' && request.temperature >= 0 && request.temperature <= 2) body.temperature = request.temperature;
  if (format === 'json') body.response_format = { type: 'json_object' };
  return body;
}

/** The answer text without a leading `<think>...</think>` block. */
export function stripReasoning(text) {
  return text.replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, '');
}

/** True when what is left still opens a reasoning block that never closed. */
const unfinishedReasoning = (text) => /^\s*<think>/i.test(text);

const count = (n) => (Number.isInteger(n) && n >= 0 && n <= 10_000_000 ? n : 0);
const fail = (code) => ({ ok: false, code });
const authHeaders = (key) => (key ? { Authorization: `Bearer ${key}` } : {});

function safeJson(text) {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The models the server lists (`GET {modelUrl}/models`). Throws when the server cannot be reached. */
async function listModels(client, { timeoutMs = 10_000 } = {}) {
  const base = await pinnedModelUrl(client.modelUrl, client.resolve);
  const key = await client.getKey();
  const signal = AbortSignal.timeout(timeoutMs);
  const response = await client.fetchFn(`${base}/models`, { redirect: 'error', headers: authHeaders(key), signal });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return { status: response.status, ids: [] };
  }
  const body = safeJson(await readCapped(response, MAX_LIST_BYTES));
  const ids = Array.isArray(body?.data) ? body.data.map((m) => m?.id).filter((id) => typeof id === 'string') : [];
  return { status: response.status, ids };
}

/** What a call that got no answer means: stopped by the worker, too slow, or the server was not reached. */
function transportFailure(error, signal, timeout) {
  if (signal?.aborted) return { ok: false, aborted: true };
  const timedOut = timeout.aborted || failureCode(error) === 'timeout';
  return fail(timedOut ? 'model-timeout' : 'model-unreachable');
}

/**
 * The reply in an answer, or null when the answer is not a usable chat completion:
 * not 2xx, too large (`text` is null), not JSON, cut off at the length limit, or
 * still inside an unfinished reasoning block.
 */
function replyOf(response, text) {
  if (!response.ok) return null;
  const parsed = safeJson(text);
  const choice = parsed?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== 'string' || choice.finish_reason === 'length') return null;
  const output = stripReasoning(content).trim();
  return unfinishedReasoning(output) ? null : { usage: parsed.usage, output };
}

/** The outcome for a reply: the text and what it cost, or why it cannot be used. */
function outcomeOf(reply, durationMs) {
  if (!reply || reply.output === '') return fail('model-error');
  if (Buffer.byteLength(reply.output, 'utf8') > MAX_RESULT_BYTES) return fail('output-too-large');
  return {
    ok: true,
    output: reply.output,
    usage: {
      inputTokens: count(reply.usage?.prompt_tokens),
      outputTokens: count(reply.usage?.completion_tokens),
      durationMs: count(Math.round(durationMs)),
    },
  };
}

/** Run one job's request on the model. */
async function complete(client, request, { signal, timeoutMs }) {
  const body = buildModelRequest(request, client.model);
  if (!body) return fail('unsupported-request');
  let base;
  try {
    base = await pinnedModelUrl(client.modelUrl, client.resolve);
  } catch {
    // localhost no longer points only at this computer: do not call it.
    return fail('model-unreachable');
  }
  const key = await client.getKey();
  const timeout = AbortSignal.timeout(timeoutMs);
  const started = client.now();
  let response;
  let text;
  try {
    response = await client.fetchFn(`${base}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', ...authHeaders(key) },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    text = await readCapped(response, MAX_ANSWER_BYTES);
  } catch (error) {
    return transportFailure(error, signal, timeout);
  }
  return outcomeOf(replyOf(response, text), client.now() - started);
}

/**
 * @param {{ modelUrl: string, model: string, getKey: () => Promise<string|null>, fetchFn?: typeof fetch, now?: () => number, resolve?: typeof lookup }} options
 */
export function createModelClient({ modelUrl, model, getKey, fetchFn = directFetch, now = () => performance.now(), resolve = lookup }) {
  const client = { modelUrl, model, getKey, fetchFn, now, resolve };
  return {
    /** The models the server lists, for `check` and to pick the model when none is set. */
    listModels: (options) => listModels(client, options),
    /**
     * Run one job's request.
     * @param {object} request the job's `request`
     * @param {{ signal?: AbortSignal, timeoutMs: number }} options
     */
    complete: (request, options) => complete(client, request, options),
  };
}
