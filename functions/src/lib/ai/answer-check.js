/**
 * answer-check.js — when a provider's answer may be used. One check for every
 * provider, wherever it sits in a task's chain (router-callers.js).
 *
 * AN ANSWER IS USED ONLY WHEN THE MODEL FINISHED IT. A refusal, a filtered
 * answer, an answer cut off at the length limit and an empty one all arrive
 * as an ordinary 200. Each becomes an AiAnswerError here. The router does not
 * retry it, and moves on to the next provider (`answerUnusable`,
 * router-transport.js); when none is left, the caller gets this error, with
 * its code, in place of a shortened text. The tokens are billed all the same,
 * so each caller notes usage before it asks here.
 *
 * Until 2026-12-30 only Claude and Gemini were checked. Microsoft Foundry,
 * OpenAI and NVIDIA share one caller, which used whatever text came back.
 *
 * Every task needs a whole answer: none streams, and none takes partial text
 * (tasks.js: "an answer that does not fit is thrown away, never cut short").
 * The one caller that accepts a cut-off answer is the portal's Test and
 * Playground, which cap the length themselves and say so with `allowCutOff`.
 */
import { AuthoredError } from '../http/error-response.js';

/** A provider answered, but there is nothing to use. The router tries the next provider. */
export class AiAnswerError extends AuthoredError {
  /**
   * @param {string} message - the authored sentence
   * @param {string} code
   * @param {string} [kind] - which row of UNUSABLE it was
   */
  constructor(message, code, kind = '') {
    super(message, { code, status: 502 });
    this.answerUnusable = true;
    this.answerKind = kind;
  }
}

/** The ways an answer is unusable: the code a caller reads, and the sentence. */
const UNUSABLE = Object.freeze({
  'cut-off': {
    code: 'AI_ANSWER_CUT_OFF',
    says: (name) => `${name} ran out of room before it finished its answer, so the answer was not used.`,
  },
  refused: { code: 'AI_ANSWER_REFUSED', says: (name) => `${name} declined to answer this request.` },
  blocked: {
    code: 'AI_ANSWER_REFUSED',
    says: (name) => `${name} stopped without a finished answer, so it was not used.`,
  },
  'bad-shape': {
    code: 'AI_ANSWER_BAD_SHAPE',
    says: (name) => `${name} could not give its answer in the shape asked for, so it was not used.`,
  },
  unfinished: {
    code: 'AI_ANSWER_UNFINISHED',
    says: (name) => `${name} stopped before it finished its answer, so it was not used.`,
  },
  empty: { code: 'AI_ANSWER_EMPTY', says: (name) => `${name} returned no answer.` },
});

/**
 * The chat-completions family (OpenAI, Microsoft Foundry, NVIDIA): the
 * `finish_reason` of the first choice. `stop` is a finished answer, `length`
 * one cut off at the token limit, `content_filter` one the filter withheld
 * (OpenAI's API reference and Microsoft Learn's content filtering page, both
 * read 2026-12-30). A value not listed is judged by the text alone: NVIDIA's
 * catalogue is many vendors' models and its reference does not list the
 * values, so an unknown one must not turn a good answer away.
 *
 * `capped: 'as-is'` keeps the Test and the Playground as they were on these
 * providers: a reasoning model can spend the Test's 16 tokens before its
 * first word, and that still proves the model answers.
 */
const CHAT_COMPLETIONS = Object.freeze({
  finished: ['stop'],
  'cut-off': ['length'],
  blocked: ['content_filter'],
  unlisted: 'finished',
  capped: 'as-is',
});

/**
 * What each provider's API says about why it stopped, by the kind it is here.
 * A new value is added to a row; no caller branches on a provider.
 *
 * Claude: `stop_reason` (Claude API documentation, "Handling stop reasons",
 * read 2026-12-30). `pause_turn` and `tool_use` never reach this table: only
 * the research path sends tools, and it handles them (claude-research.js).
 * Gemini: `finishReason` of the first candidate (Gemini API reference,
 * generateContent, read 2026-12-30). Every value but STOP and MAX_TOKENS is a
 * filter or a fault.
 */
export const STOP_REASONS = Object.freeze({
  anthropic: Object.freeze({
    name: 'Claude',
    finished: ['end_turn', 'stop_sequence'],
    'cut-off': ['max_tokens', 'model_context_window_exceeded', 'server_timeout'],
    refused: ['refusal'],
    'bad-shape': ['schema_enforcement_failed'],
    unlisted: 'unfinished',
  }),
  gemini: Object.freeze({
    name: 'Gemini',
    finished: ['STOP'],
    'cut-off': ['MAX_TOKENS'],
    unlisted: 'blocked',
  }),
  openai: Object.freeze({ name: 'OpenAI', ...CHAT_COMPLETIONS }),
  foundry: Object.freeze({ name: 'Microsoft Foundry', ...CHAT_COMPLETIONS }),
  nvidia: Object.freeze({ name: 'NVIDIA', ...CHAT_COMPLETIONS }),
});

const LISTED_KINDS = Object.freeze(['finished', 'cut-off', 'refused', 'blocked', 'bad-shape']);

/**
 * The kind of stop a provider's reason is: `finished`, or a row of UNUSABLE.
 * No reason at all is not something an API sends; the answer is then judged
 * by its text.
 *
 * @param {string} provider
 * @param {unknown} reason - the provider's own value
 * @returns {string}
 */
export function stopKind(provider, reason) {
  const row = STOP_REASONS[provider];
  if (!row || reason === undefined || reason === null || reason === '') return 'finished';
  return LISTED_KINDS.find((kind) => row[kind]?.includes(reason)) || row.unlisted;
}

/** The error for one kind of unusable answer, in the provider's name. */
export function answerError(provider, kind) {
  const { code, says } = UNUSABLE[kind];
  return new AiAnswerError(says(STOP_REASONS[provider]?.name || provider), code, kind);
}

/**
 * Throw unless the provider finished its answer.
 *
 * @param {string} provider
 * @param {unknown} reason - the provider's own stop reason
 * @param {{ allowCutOff?: boolean }} [options] - true only for plain text whose
 *   length the caller itself capped (the Test and the Playground)
 */
export function assertFinished(provider, reason, { allowCutOff = false } = {}) {
  const kind = stopKind(provider, reason);
  if (kind === 'finished' || (allowCutOff && kind === 'cut-off')) return;
  throw answerError(provider, kind);
}

/** An empty answer is no answer: thinking alone, or nothing. */
export function assertText(provider, text) {
  if (typeof text !== 'string' || !text.trim()) throw answerError(provider, 'empty');
  return text;
}

/**
 * The answer's text, once it is known to be whole: finished, and not empty.
 *
 * @param {string} provider
 * @param {{ reason: unknown, text: string, allowCutOff?: boolean }} answer
 * @returns {string}
 */
export function usableAnswer(provider, { reason, text, allowCutOff = false }) {
  if (allowCutOff && STOP_REASONS[provider]?.capped === 'as-is') return text;
  assertFinished(provider, reason, { allowCutOff });
  return assertText(provider, text);
}
