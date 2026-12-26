/**
 * claude-messages.js — how this site talks to Claude (platform.claude.com):
 * the request each model accepts, the reading of its answer, and what a call
 * cost. router-callers.js (one question, one answer) and claude-research.js
 * (web search and page reading) both send through here, so the rules about a
 * cut-off or refused answer are written once.
 *
 * AN ANSWER IS USED ONLY WHEN CLAUDE FINISHED IT. A refusal, a cut-off and an
 * answer in the wrong shape all arrive as an ordinary 200. Each becomes a
 * ClaudeAnswerError here, which the router moves on from to the next provider
 * (`answerUnusable`, router-transport.js). The tokens are billed all the same,
 * so usage is noted before the answer is judged.
 */
import { AuthoredError } from '../http/error-response.js';
import { claudeModelRules } from './claude-models.js';
import { CLAUDE_CACHE_RATES, CLAUDE_WEB_SEARCH_USD, isPriced, modelRatesFor } from './model-tables.js';
import { JSON_ONLY, KEY_ENV, readKey } from './router-base.js';
import { postJson } from './router-transport.js';

export const CLAUDE_MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
const CLAUDE_API_VERSION = '2023-06-01';

/** Where the owner adds credit, and where web search is switched on (both named in Claude's own documentation, 2026-12-26). */
export const CLAUDE_BILLING_URL = 'https://platform.claude.com/spending/billing';
export const CLAUDE_CAPABILITIES_URL = 'https://platform.claude.com/settings/capabilities';

/**
 * The least a model that thinks is given to answer in. Thinking counts toward
 * `max_tokens`, so the Test button's 16 tokens would be spent before the first
 * word and a working key would look broken.
 */
export const CLAUDE_MIN_OUTPUT = 1024;

/** Claude answered, but there is nothing to use. The router tries the next provider. */
export class ClaudeAnswerError extends AuthoredError {
  /**
   * @param {string} message - the authored sentence
   * @param {string} code
   */
  constructor(message, code) {
    super(message, { code, status: 502 });
    this.answerUnusable = true;
  }
}

/** The account has no credit left, or web search is switched off in it. */
export class ClaudeAccountError extends AuthoredError {}

const cutOff = () =>
  new ClaudeAnswerError('Claude ran out of room before it finished its answer, so the answer was not used.', 'AI_ANSWER_CUT_OFF');

/** How each unfinished end reads. Anything not listed, and not a finished end, is "unfinished". */
const STOP_ERRORS = Object.freeze({
  refusal: () => new ClaudeAnswerError('Claude declined to answer this request.', 'AI_ANSWER_REFUSED'),
  schema_enforcement_failed: () =>
    new ClaudeAnswerError('Claude could not give its answer in the shape asked for, so it was not used.', 'AI_ANSWER_BAD_SHAPE'),
  max_tokens: cutOff,
  model_context_window_exceeded: cutOff,
});

const FINISHED = Object.freeze(['end_turn', 'stop_sequence']);

/**
 * Throw unless Claude finished its answer.
 *
 * @param {object} data - the response
 * @param {{ allowCutOff?: boolean }} [options] - true only for plain text whose
 *   length the caller itself capped (the Playground)
 */
export function assertClaudeFinished(data, { allowCutOff = false } = {}) {
  const stop = data?.stop_reason;
  // A response with no stop reason is not one the API sends; it is judged by its text.
  if (stop === undefined || stop === null || FINISHED.includes(stop)) return;
  if (allowCutOff && stop === 'max_tokens') return;
  const known = STOP_ERRORS[stop];
  throw known ? known() : new ClaudeAnswerError('Claude stopped before it finished its answer, so it was not used.', 'AI_ANSWER_UNFINISHED');
}

/** The text blocks among `blocks`, joined. Thinking and tool blocks are never part of an answer. */
export function claudeText(blocks) {
  return (Array.isArray(blocks) ? blocks : [])
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('');
}

/** An empty answer is no answer: thinking alone, or nothing. */
export function assertClaudeText(text) {
  if (!text.trim()) throw new ClaudeAnswerError('Claude returned no answer.', 'AI_ANSWER_EMPTY');
  return text;
}

/**
 * The request body for a model: what it accepts and nothing else.
 *
 * `effort` is always written where the model takes it, because each model has
 * its own default. `temperature` goes only to the models that still take one.
 *
 * @param {{ model: string, messages: object[], systemPrompt?: string, expectJson?: boolean,
 *   effort?: 'low'|'medium'|'high', maxTokens?: number|null, tools?: object[] }} args
 */
export function claudeBody({ model, messages, systemPrompt = '', expectJson = false, effort = 'medium', maxTokens = null, tools = [] }) {
  const rules = claudeModelRules(model);
  const asked = maxTokens ?? rules.output;
  const system = systemBlocks(systemPrompt, expectJson);
  return {
    model,
    max_tokens: Math.min(rules.temperature ? asked : Math.max(asked, CLAUDE_MIN_OUTPUT), rules.maxOutput),
    ...(rules.temperature ? { temperature: 0.2 } : {}),
    ...(rules.effort ? { output_config: { effort } } : {}),
    ...(system ? { system } : {}),
    ...(tools.length ? { tools } : {}),
    messages,
  };
}

/**
 * The system prompt, marked for Claude's prompt cache. The JSON-only
 * instruction trails it uncached, so the cache boundary stays on the long,
 * repeated part.
 */
function systemBlocks(systemPrompt, expectJson) {
  if (!systemPrompt) return expectJson ? JSON_ONLY : null;
  return [
    { type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } },
    ...(expectJson ? [{ type: 'text', text: JSON_ONLY }] : []),
  ];
}

/** The words of a request: its instructions and text parts, not pictures. */
const wordsIn = (value) => {
  if (typeof value === 'string') return value.length;
  if (Array.isArray(value)) return value.reduce((sum, part) => sum + wordsIn(part), 0);
  return value && typeof value === 'object' ? wordsIn(value.text ?? value.content ?? '') : 0;
};

/**
 * The usage entry of a request we stopped waiting for, or null when the
 * failure was another one. Claude goes on and bills it, and nothing says how
 * much, so the entry has no price: a count to add to the known spend, and never
 * a figure. The prompt is estimated at four characters a token.
 */
export function timedOutUsage(body, error, signal) {
  if (Number(error?.status) !== 408 && !signal?.aborted) return null;
  return {
    provider: 'anthropic',
    model: body.model,
    promptTokens: Math.ceil((wordsIn(body.system) + wordsIn(body.messages)) / 4),
    completionTokens: 0,
    costUsd: 0,
    estimatedTokens: true,
    unpriced: true,
    timedOut: true,
  };
}

/**
 * Send one request. `onTimedOut` is told of one that was sent and given up
 * (timedOutUsage). An empty account is named as that, with the page that
 * fixes it.
 */
export async function postToClaude(ctx, body, { timeoutMs, signal, onTimedOut } = {}) {
  // Already stopped: postJson sends nothing, so there is nothing to note.
  const neverSent = signal?.aborted === true;
  try {
    return await postJson(ctx.fetchImpl, CLAUDE_MESSAGES_URL, {
      headers: {
        'x-api-key': readKey(ctx.env, KEY_ENV.anthropic),
        'anthropic-version': CLAUDE_API_VERSION,
      },
      body,
      // Undefined keeps postJson's CHAT_TIMEOUT_MS.
      timeoutMs,
      signal,
    });
  } catch (error) {
    const gaveUp = neverSent ? null : timedOutUsage(body, error, signal);
    if (gaveUp) onTimedOut?.(gaveUp);
    throw outOfCredit(error) ? outOfCreditError(error) : error;
  }
}

/** 402, or the 400 the API answers when the balance is too low (its message is all that says so). */
function outOfCredit(error) {
  const status = Number(error?.status);
  if (status === 402 || error?.providerErrorType === 'billing_error') return true;
  return status === 400 && /credit balance/i.test(String(error?.message || ''));
}

const outOfCreditError = (cause) =>
  new ClaudeAccountError(
    `The Claude account has no credit left, so Claude did not answer. Add credit at ${CLAUDE_BILLING_URL} and try again.`,
    { code: 'AI_OUT_OF_CREDIT', status: 402, cause }
  );

const count = (value) => Math.max(0, Number(value) || 0);

/**
 * What one response used and cost. `input_tokens` is only the part that was
 * not cached, so the prompt is the sum of three counts, and that sum decides
 * the rate of a model priced by prompt length.
 *
 * @param {string} model
 * @param {object} usage - the response's `usage`
 * @param {number} [at]
 */
export function claudeUsage(model, usage = {}, at = Date.now()) {
  const plain = count(usage?.input_tokens);
  const written = count(usage?.cache_creation_input_tokens);
  const readBack = count(usage?.cache_read_input_tokens);
  const promptTokens = plain + written + readBack;
  const completionTokens = count(usage?.output_tokens);
  const webSearches = count(usage?.server_tool_use?.web_search_requests);
  const rates = isPriced('anthropic', model) ? modelRatesFor('anthropic', model, at, promptTokens) : null;
  const [inRate, outRate] = rates || [0, 0];
  const readRate = CLAUDE_CACHE_RATES.readUsdPer1M[model] ?? inRate * CLAUDE_CACHE_RATES.read;
  const tokensUsd =
    (plain * inRate + written * inRate * CLAUDE_CACHE_RATES.write + readBack * (rates ? readRate : 0) + completionTokens * outRate) /
    1_000_000;
  return {
    promptTokens,
    completionTokens,
    webSearches,
    costUsd: parseFloat((tokensUsd + webSearches * CLAUDE_WEB_SEARCH_USD).toFixed(8)),
  };
}
