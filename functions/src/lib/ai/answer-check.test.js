/**
 * One check for every provider's answer (answer-check.js), first or backup.
 *
 * The rule under test: an answer cut off at the length limit, withheld by a
 * filter or empty is never used. The router asks the next provider, and when
 * none is left the caller gets an error with a code, never a shortened text.
 * Every answer here is a stand-in; no test calls a provider.
 */
import { describe, expect, it, vi } from 'vitest';
import { createAiRouter } from './router.js';
import { AI_TASKS } from './tasks.js';
import { STOP_REASONS, AiAnswerError, assertFinished, stopKind, usableAnswer } from './answer-check.js';
import { ClaudeAnswerError } from './claude-messages.js';
import { GeminiAnswerError } from './gemini-answer.js';

const quiet = { warn: vi.fn() };
const noSleep = vi.fn(async () => {});

const KEYS = {
  ANTHROPIC_API_KEY: 'a',
  OPENAI_API_KEY: 'o',
  GEMINI_API_KEY: 'g',
  NVIDIA_API_KEY: 'n',
  FOUNDRY_ENDPOINT: 'https://ais-test.openai.azure.com/',
};

const HOSTS = {
  'api.anthropic.com': 'anthropic',
  'api.openai.com': 'openai',
  'generativelanguage.googleapis.com': 'gemini',
  'integrate.api.nvidia.com': 'nvidia',
  'ais-test.openai.azure.com': 'foundry',
};

/** One provider's reply in its own shape, stopped for `stop` (its own word for it). */
const REPLY = {
  anthropic: (text, stop) => ({
    content: [{ type: 'text', text }],
    stop_reason: stop,
    usage: { input_tokens: 10, output_tokens: 5 },
  }),
  gemini: (text, stop) => ({
    candidates: [{ content: { parts: [{ text }] }, finishReason: stop }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
  }),
  chat: (text, stop) => ({
    choices: [{ message: { content: text }, finish_reason: stop }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  }),
};
const replyFor = (provider, text, stop) => (REPLY[provider] || REPLY.chat)(text, stop);

/** Each provider's word for a finished answer and for one cut off at the length limit. */
const WORDS = {
  anthropic: { finished: 'end_turn', cutOff: 'max_tokens' },
  gemini: { finished: 'STOP', cutOff: 'MAX_TOKENS' },
  openai: { finished: 'stop', cutOff: 'length' },
  foundry: { finished: 'stop', cutOff: 'length' },
  nvidia: { finished: 'stop', cutOff: 'length' },
};

/**
 * A fetch that answers each provider from `script`: `{ provider: [text, stop] }`,
 * or a function returning a response. A provider not in the script finishes
 * the answer "whole". `providers()` lists who was asked, in order.
 */
function scripted(script = {}) {
  const asked = [];
  const impl = vi.fn(async (url) => {
    const provider = HOSTS[new URL(url).host];
    asked.push(provider);
    const entry = script[provider];
    if (typeof entry === 'function') return entry();
    const [text, stop] = entry || ['whole', WORDS[provider].finished];
    return { ok: true, status: 200, text: async () => JSON.stringify(replyFor(provider, text, stop)) };
  });
  impl.providers = () => asked;
  return impl;
}

const failing = (status) => () => ({
  ok: false,
  status,
  text: async () => JSON.stringify({ error: { message: 'stand-in failure' } }),
});

const router = (fetchImpl, { env = KEYS, store = null } = {}) =>
  createAiRouter({
    env,
    fetch: fetchImpl,
    sleep: noSleep,
    log: quiet,
    getToken: async () => ({ token: 'stand-in', expiresOnTimestamp: Date.now() + 3_600_000 }),
    store,
  });

/** Stored settings that give one task an order of its own, as the Tasks tab saves it. */
const chainStore = (task, providers) => ({
  queryDocs: vi.fn(async () => []),
  readDoc: vi.fn(async (_c, id) =>
    id === 'ai-routing'
      ? {
          version: 2,
          claudeFirst: '2026-12-26',
          global: { priority: Object.keys(WORDS).map((provider) => ({ provider, model: null })) },
          tasks: { [task]: { mode: 'custom', chain: providers.map((provider) => ({ provider, model: null })), thenGlobal: false } },
        }
      : null
  ),
});

describe('the table of stop reasons', () => {
  it('has a row for every provider the router calls, and each names a cut-off', () => {
    expect(Object.keys(STOP_REASONS).sort()).toEqual(Object.keys(WORDS).sort());
    for (const [provider, words] of Object.entries(WORDS)) {
      expect(stopKind(provider, words.finished), provider).toBe('finished');
      expect(stopKind(provider, words.cutOff), provider).toBe('cut-off');
    }
  });

  it('reads the context-window stop of Claude as cut off, and a filtered chat answer as blocked', () => {
    expect(stopKind('anthropic', 'model_context_window_exceeded')).toBe('cut-off');
    expect(stopKind('anthropic', 'refusal')).toBe('refused');
    expect(stopKind('gemini', 'SAFETY')).toBe('blocked');
    for (const provider of ['openai', 'foundry', 'nvidia']) {
      expect(stopKind(provider, 'content_filter'), provider).toBe('blocked');
    }
  });

  it('judges a reason it does not list by the text for the chat family, and refuses it for Claude and Gemini', () => {
    for (const provider of ['openai', 'foundry', 'nvidia']) {
      expect(usableAnswer(provider, { reason: 'a_new_value', text: 'whole' }), provider).toBe('whole');
    }
    expect(() => assertFinished('anthropic', 'a_new_value')).toThrow(AiAnswerError);
    expect(() => assertFinished('gemini', 'A_NEW_VALUE')).toThrow(AiAnswerError);
  });

  it('judges an answer with no stop reason by its text', () => {
    for (const provider of Object.keys(STOP_REASONS)) {
      expect(usableAnswer(provider, { reason: undefined, text: 'whole' }), provider).toBe('whole');
      expect(() => usableAnswer(provider, { reason: undefined, text: '  ' }), provider).toThrow(AiAnswerError);
    }
  });

  it('is one error for every provider, with a code, a status and no retry', () => {
    expect(ClaudeAnswerError).toBe(AiAnswerError);
    expect(GeminiAnswerError).toBe(AiAnswerError);
    for (const provider of Object.keys(STOP_REASONS)) {
      let caught;
      try {
        assertFinished(provider, WORDS[provider].cutOff);
      } catch (error) {
        caught = error;
      }
      expect(caught, provider).toMatchObject({
        code: 'AI_ANSWER_CUT_OFF',
        status: 502,
        answerUnusable: true,
        answerKind: 'cut-off',
      });
      expect(caught.message, provider).toContain(STOP_REASONS[provider].name);
    }
  });
});

describe('a complete answer is accepted from every adapter', () => {
  for (const provider of Object.keys(WORDS)) {
    it(`${provider}: a finished answer is the text`, async () => {
      const fetchImpl = scripted();
      const { text } = await router(fetchImpl).callProvider({ provider, prompt: 'x' });
      expect(text).toBe('whole');
      expect(fetchImpl.providers()).toEqual([provider]);
    });
  }
});

describe('a cut-off answer is refused, and the chain goes on', () => {
  it('a cut-off BACKUP answer is refused: Foundry cut off after Claude failed, so the caller gets an error, not the short text', async () => {
    // forgeDrafting: Claude first, Microsoft Foundry second (tasks.js).
    const fetchImpl = scripted({ anthropic: failing(503), foundry: ['half an arti', 'length'] });
    await expect(
      router(fetchImpl, { env: { ANTHROPIC_API_KEY: 'a', FOUNDRY_ENDPOINT: KEYS.FOUNDRY_ENDPOINT } }).generateTextResponse({
        prompt: 'x',
        feature: 'forgeDrafting',
      })
    ).rejects.toMatchObject({ code: 'AI_ANSWER_CUT_OFF', status: 502 });
    expect(fetchImpl.providers().at(-1)).toBe('foundry');
    // Not asked again: the same question earns the same end and is billed twice.
    expect(fetchImpl.providers().filter((p) => p === 'foundry')).toHaveLength(1);
  });

  it('a cut-off backup in the middle of a chain hands the call to the provider after it', async () => {
    const fetchImpl = scripted({ anthropic: failing(503), foundry: ['half', 'length'] });
    const text = await router(fetchImpl).generateTextResponse({ prompt: 'x' });
    expect(text).toBe('whole');
    const asked = fetchImpl.providers();
    expect(asked.indexOf('foundry')).toBeGreaterThan(asked.lastIndexOf('anthropic'));
    expect(asked.length).toBeGreaterThan(asked.indexOf('foundry') + 1);
  });

  it('a cut-off PRIMARY answer is refused and the backup answers', async () => {
    const fetchImpl = scripted({ anthropic: ['half', 'max_tokens'] });
    const text = await router(fetchImpl).generateTextResponse({ prompt: 'x', feature: 'forgeDrafting' });
    expect(text).toBe('whole');
    expect(fetchImpl.providers()).toEqual(['anthropic', 'foundry']);
  });

  for (const [provider, backup] of [['openai', 'foundry'], ['foundry', 'openai'], ['nvidia', 'openai']]) {
    it(`${provider} first and cut off: the next provider is asked`, async () => {
      const fetchImpl = scripted({ [provider]: ['half', 'length'] });
      const text = await router(fetchImpl, { store: chainStore('podcastScript', [provider, backup]) }).generateTextResponse({
        prompt: 'x',
        feature: 'podcastScript',
      });
      expect(text).toBe('whole');
      expect(fetchImpl.providers()).toEqual([provider, backup]);
    });
  }

  it('a task with one provider and no backup ends in the error, with its code', async () => {
    // brainAssistant is Microsoft Foundry and nothing else (tasks.js `only`).
    expect(AI_TASKS.brainAssistant.only).toEqual(['foundry']);
    const fetchImpl = scripted({ foundry: ['{"answer":"half', 'length'] });
    await expect(
      router(fetchImpl).generateJsonResponse({ prompt: 'x', feature: 'brainAssistant' })
    ).rejects.toMatchObject({ code: 'AI_ANSWER_CUT_OFF', status: 502 });
    expect(fetchImpl.providers()).toEqual(['foundry']);
  });

  it('a filtered or empty answer from the shared chat caller is refused the same way', async () => {
    for (const [reply, code] of [
      [['', 'content_filter'], 'AI_ANSWER_REFUSED'],
      [['', 'stop'], 'AI_ANSWER_EMPTY'],
    ]) {
      const fetchImpl = scripted({ anthropic: failing(503), foundry: reply });
      await expect(
        router(fetchImpl, { env: { ANTHROPIC_API_KEY: 'a', FOUNDRY_ENDPOINT: KEYS.FOUNDRY_ENDPOINT } }).generateTextResponse({
          prompt: 'x',
          feature: 'forgeDrafting',
        })
      ).rejects.toMatchObject({ code, answerUnusable: true });
    }
  });
});

describe('a caller that capped the length itself still gets what fitted', () => {
  // The portal's Test and Playground (router.js callNamedProvider): the only
  // callers that accept partial text. No task does.
  for (const provider of Object.keys(WORDS)) {
    it(`${provider}: a cut-off answer is returned to the Test and the Playground`, async () => {
      const fetchImpl = scripted({ [provider]: ['OK so f', WORDS[provider].cutOff] });
      const { text } = await router(fetchImpl).callProvider({ provider, prompt: 'x', maxTokens: 16 });
      expect(text).toBe('OK so f');
    });
  }

  it('the chat family keeps answering the Test when a thinking model spent the cap before its first word', async () => {
    for (const provider of ['openai', 'foundry', 'nvidia']) {
      const fetchImpl = scripted({ [provider]: ['', 'length'] });
      await expect(router(fetchImpl).callProvider({ provider, prompt: 'x', maxTokens: 16 }), provider).resolves.toMatchObject({
        text: '',
      });
    }
  });

  it('no task says it takes partial text: the flag belongs to the named-provider call alone', () => {
    for (const [id, task] of Object.entries(AI_TASKS)) {
      expect(task.allowCutOff, id).toBeUndefined();
    }
  });
});

describe('the locks and the refusal rule hold as before', () => {
  it('documentNotes still moves on from a refused request, and now from a cut-off backup to the error', async () => {
    expect(AI_TASKS.documentNotes.failoverOnRequestRefusal).toBe(true);
    expect(AI_TASKS.documentNotes.only).toEqual(['anthropic', 'foundry']);
    const moved = scripted({ anthropic: failing(413) });
    await expect(router(moved).generateTextResponse({ prompt: 'x', feature: 'documentNotes' })).resolves.toBe('whole');
    expect(moved.providers()).toEqual(['anthropic', 'foundry']);

    const cut = scripted({ anthropic: failing(413), foundry: ['half', 'length'] });
    await expect(router(cut).generateTextResponse({ prompt: 'x', feature: 'documentNotes' })).rejects.toMatchObject({
      code: 'AI_ANSWER_CUT_OFF',
    });
    // The lock holds: no provider outside the task's two is asked.
    expect(cut.providers()).toEqual(['anthropic', 'foundry']);
  });

  it('a task without the refusal rule still stops at a refused request', async () => {
    expect(AI_TASKS.forgeDrafting.failoverOnRequestRefusal).toBeUndefined();
    const fetchImpl = scripted({ anthropic: failing(400) });
    await expect(router(fetchImpl).generateTextResponse({ prompt: 'x', feature: 'forgeDrafting' })).rejects.toMatchObject({
      status: 400,
    });
    expect(fetchImpl.providers()).toEqual(['anthropic']);
  });

  it('a locked task never leaves its provider, cut off or not', async () => {
    const fetchImpl = scripted({ foundry: ['half', 'length'] });
    await expect(router(fetchImpl).generateJsonResponse({ prompt: 'x', feature: 'documentScan' })).rejects.toMatchObject({
      code: 'AI_ANSWER_CUT_OFF',
    });
    expect(fetchImpl.providers()).toEqual(['foundry']);
  });
});

describe('what the usage rows say about a call that fell back', () => {
  const storeWithUsage = () => ({
    queryDocs: vi.fn(async () => []),
    readDoc: vi.fn(async () => null),
    upsertDoc: vi.fn(async (_c, row) => row),
  });
  const rowsOf = (store) => store.upsertDoc.mock.calls.map(([, row]) => row);

  it('a first provider that answers: position 1, a time, and no backup mark', async () => {
    const store = storeWithUsage();
    await router(scripted(), { store }).generateTextResponse({ prompt: 'x', feature: 'forgeDrafting' });
    const [row] = rowsOf(store);
    expect(row).toMatchObject({ provider: 'anthropic', chainPosition: 1 });
    expect(Number.isInteger(row.elapsedMs) && row.elapsedMs >= 0).toBe(true);
    for (const absent of ['fallback', 'fallbackReason', 'failure']) expect(row, absent).not.toHaveProperty(absent);
  });

  it('a cut-off first answer is billed and marked, and the backup row says why it was needed', async () => {
    const store = storeWithUsage();
    const usageOut = [];
    await router(scripted({ anthropic: ['half', 'max_tokens'] }), { store }).generateTextResponse({
      prompt: 'x',
      feature: 'forgeDrafting',
      usageOut,
    });
    const [first, second] = rowsOf(store);
    expect(first).toMatchObject({ provider: 'anthropic', chainPosition: 1, failure: 'cut-off' });
    expect(first).not.toHaveProperty('fallback');
    expect(second).toMatchObject({ provider: 'foundry', chainPosition: 2, fallback: true, fallbackReason: 'cut-off' });
    expect(second).not.toHaveProperty('failure');
    // The caller's entries carry the same facts, so a caller that records the
    // row again under its own source keeps them.
    expect(usageOut.map((entry) => entry.chainPosition)).toEqual([1, 2]);
    expect(usageOut[1]).toMatchObject({ fallback: true, fallbackReason: 'cut-off' });
  });

  it('names an earlier failure as one of four words, never as the provider’s message', async () => {
    const cases = [
      [failing(503), 'error'],
      [failing(401), 'error'],
      [failing(408), 'timeout'],
    ];
    for (const [first, word] of cases) {
      const store = storeWithUsage();
      await router(scripted({ anthropic: first }), { store }).generateTextResponse({ prompt: 'x', feature: 'forgeDrafting' });
      const row = rowsOf(store).find((entry) => entry.provider === 'foundry');
      expect(row, word).toMatchObject({ chainPosition: 2, fallback: true, fallbackReason: word });
      expect(JSON.stringify(rowsOf(store))).not.toContain('stand-in failure');
    }
    // A Claude request we stopped waiting for is billed, so it has a row of
    // its own (claude-messages.js timedOutUsage), and that row says it failed.
    const waited = storeWithUsage();
    await router(scripted({ anthropic: failing(408) }), { store: waited }).generateTextResponse({ prompt: 'x', feature: 'forgeDrafting' });
    expect(rowsOf(waited)[0]).toMatchObject({ provider: 'anthropic', timedOut: true, chainPosition: 1, failure: 'timeout' });
    const store = storeWithUsage();
    await router(scripted({ anthropic: failing(413) }), { store }).generateTextResponse({ prompt: 'x', feature: 'documentNotes' });
    expect(rowsOf(store)[0]).toMatchObject({ fallbackReason: 'refused' });
  });
});
