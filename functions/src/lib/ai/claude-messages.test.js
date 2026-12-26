/**
 * How this site talks to Claude (claude-messages.js, claude-models.js): the
 * request each model accepts, an unfinished answer never used, what a call
 * cost, and every kind of failure moving on to the next provider.
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { createAiRouter, getCostEstimate } from './router.js';
import { claudeBody, claudeUsage } from './claude-messages.js';
import { claudeModelRules } from './claude-models.js';

const ok = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
const fail = (status, error = {}) => ({ ok: false, status, text: async () => JSON.stringify({ error }) });
const quiet = { warn: vi.fn() };
const USAGE = { input_tokens: 1000, output_tokens: 100 };
const claudeSays = (content, extra = {}) => ok({ stop_reason: 'end_turn', content, usage: USAGE, ...extra });
const text = (value) => ({ type: 'text', text: value });
const isClaude = (url) => new URL(url).host === 'api.anthropic.com';

const ENV = { ANTHROPIC_API_KEY: 'a', FOUNDRY_ENDPOINT: 'https://ais-test.openai.azure.com/' };

/** A router whose Claude answers `claude()` and whose Foundry always answers. */
function routerWith(claude, { store = null, env = ENV } = {}) {
  const hosts = [];
  const fetchImpl = vi.fn(async (url, init) => {
    hosts.push(isClaude(url) ? 'anthropic' : 'foundry');
    if (isClaude(url)) return claude(init);
    return ok({ choices: [{ message: { content: '{"from":"foundry"}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  });
  const router = createAiRouter({
    env,
    fetch: fetchImpl,
    sleep: vi.fn(async () => {}),
    log: quiet,
    getToken: async () => ({ token: 'tok', expiresOnTimestamp: Date.now() + 3_600_000 }),
    store,
  });
  return { router, hosts, fetchImpl, body: (n = 0) => JSON.parse(fetchImpl.mock.calls[n][1].body) };
}

describe('the request, per model', () => {
  const shape = (model, extra) => claudeBody({ model, messages: [], ...extra });

  it.each(['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6', 'claude-opus-5', 'claude-opus-4-8'])(
    '%s: no temperature, an effort, and room for thinking',
    (model) => {
      const body = shape(model, { effort: 'low' });
      expect(body).not.toHaveProperty('temperature');
      expect(body.output_config).toEqual({ effort: 'low' });
      expect(body.max_tokens).toBe(16_000);
      // Thinking counts toward the limit, so a tiny one would leave no answer.
      expect(shape(model, { maxTokens: 16 }).max_tokens).toBe(1024);
    }
  );

  it('older models an owner may have saved keep the request they accept', () => {
    expect(shape('claude-sonnet-4-6')).toMatchObject({ temperature: 0.2, output_config: { effort: 'medium' } });
    for (const model of ['claude-haiku-4-5', 'claude-haiku-4-5-20251001', 'claude-sonnet-4-5']) {
      expect(shape(model).temperature, model).toBe(0.2);
      expect(shape(model), model).not.toHaveProperty('output_config');
      expect(shape(model, { maxTokens: 16 }).max_tokens, model).toBe(16);
    }
    expect(shape('claude-3-haiku-20240307').max_tokens).toBe(4096);
  });

  it('never asks for more than an answer that is not streamed can finish', () => {
    expect(shape('claude-sonnet-5-6', { maxTokens: 200_000 }).max_tokens).toBe(32_000);
  });

  it('only 4.6 and later can use the web tools', () => {
    expect(claudeModelRules('claude-sonnet-5-6').webTools).toBe(true);
    expect(claudeModelRules('claude-haiku-4-5').webTools).toBe(false);
    // A model nobody listed is read by its number.
    expect(claudeModelRules('claude-sonnet-6')).toMatchObject({ temperature: false, effort: true, webTools: true });
  });
});

describe('the task decides how hard Claude works', () => {
  it('a background draft is medium; the same call under a time budget is low', async () => {
    const { router, body } = routerWith(() => claudeSays([text('ok')]));
    await router.generateTextResponse({ prompt: 'p', feature: 'forgeDrafting' });
    await router.generateTextResponse({ prompt: 'p', feature: 'forgeDrafting', budgetMs: 60_000 });
    expect(body(0)).toMatchObject({ model: 'claude-sonnet-5-6', output_config: { effort: 'medium' } });
    expect(body(1).output_config).toEqual({ effort: 'low' });
  });

  it('a short answer runs on Haiku with a small ceiling', async () => {
    const { router, body } = routerWith(() => claudeSays([text('ok')]));
    await router.generateTextResponse({ prompt: 'p', feature: 'telegram' });
    expect(body()).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 4096, output_config: { effort: 'low' } });
  });

  it('the Test button asks for 16 tokens and still gets an answer', async () => {
    const { router, body } = routerWith(() => claudeSays([text('OK')], { stop_reason: 'max_tokens' }));
    const out = await router.callProvider({ provider: 'anthropic', prompt: 'Say OK', maxTokens: 16 });
    expect(out.text).toBe('OK');
    expect(body().max_tokens).toBe(1024);
  });
});

describe('the answer', () => {
  it('is read by block type: thinking first, then the text', async () => {
    const { router } = routerWith(() => claudeSays([{ type: 'thinking', thinking: 'hmm {"no":1}' }, text('{"a"'), text(':1}')]));
    expect(await router.generateJsonResponse({ prompt: 'p', feature: 'inspector' })).toEqual({ a: 1 });
  });
});

describe('Foundry takes over on every kind of failure', () => {
  afterEach(() => vi.useRealTimers());
  const answer = (router, usageOut) => router.generateJsonResponse({ prompt: 'p', feature: 'inspector', usageOut });

  it.each([
    ['401 rejected key', () => fail(401, { type: 'authentication_error', message: 'x' }), 1],
    ['402 billing', () => fail(402, { type: 'billing_error', message: 'x' }), 1],
    ['400 with an empty balance', () => fail(400, { type: 'invalid_request_error', message: 'Your credit balance is too low' }), 1],
    ['403 not allowed', () => fail(403, { message: 'x' }), 1],
    ['404 unknown model', () => fail(404, { message: 'x' }), 1],
    ['429 busy', () => fail(429, { message: 'x' }), 3],
    ['500 fault', () => fail(500, { message: 'x' }), 3],
    ['529 overloaded', () => fail(529, { message: 'x' }), 3],
    ['a refusal', () => claudeSays([], { stop_reason: 'refusal' }), 1],
    // Whole and parseable, and still not finished: it must not be used.
    ['a cut-off', () => claudeSays([text('{"from":"claude"}')], { stop_reason: 'max_tokens' }), 1],
    ['a full context window', () => claudeSays([text('{"from":"claude"}')], { stop_reason: 'model_context_window_exceeded' }), 1],
    ['the wrong shape', () => claudeSays([text('{"from":"claude"}')], { stop_reason: 'schema_enforcement_failed' }), 1],
    ['an end nobody listed', () => claudeSays([text('{"from":"claude"}')], { stop_reason: 'pause_turn' }), 1],
    ['thinking and no answer', () => claudeSays([{ type: 'thinking', thinking: 'hmm' }]), 1],
  ])('%s', async (_label, claude, tries) => {
    const { router, hosts } = routerWith(claude);
    expect(await answer(router)).toEqual({ from: 'foundry' });
    expect(hosts).toEqual([...Array(tries).fill('anthropic'), 'foundry']);
  });

  it('a timeout: Foundry is asked at once, with no second wait on Claude', async () => {
    vi.useFakeTimers();
    const { router, hosts } = routerWith(
      (init) =>
        new Promise((_, reject) => {
          init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        })
    );
    const call = answer(router);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(await call).toEqual({ from: 'foundry' });
    expect(hosts).toEqual(['anthropic', 'foundry']);
  });

  it('a request that is bad in itself is not sent to Foundry too', async () => {
    const { router, hosts } = routerWith(() => fail(400, { type: 'invalid_request_error', message: 'bad field' }));
    await expect(answer(router)).rejects.toMatchObject({ status: 400 });
    expect(hosts).toEqual(['anthropic']);
  });

  it('a refused answer is still in the bill, beside the one that served', async () => {
    const { router } = routerWith(() => claudeSays([], { stop_reason: 'refusal' }));
    const usageOut = [];
    await answer(router, usageOut);
    expect(usageOut.map((row) => [row.provider, row.promptTokens])).toEqual([['anthropic', 1000], ['foundry', 1]]);
  });

  it('when nothing served, the spend is recorded and the reason is a sentence of ours', async () => {
    const rows = [];
    const store = { queryDocs: async () => [], readDoc: async () => null, upsertDoc: async (_c, row) => rows.push(row) && row };
    const { router } = routerWith(() => claudeSays([text('{"half":')], { stop_reason: 'max_tokens' }), { store, env: { ANTHROPIC_API_KEY: 'a' } });
    await expect(answer(router)).rejects.toMatchObject({ code: 'AI_ANSWER_CUT_OFF', status: 502 });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ provider: 'anthropic', source: 'ai:inspector', promptTokens: 1000 });
  });

  it('an empty account names the page that fixes it, and never what the API said', async () => {
    const { router } = routerWith(() => fail(400, { message: 'Your credit balance is too low, org 123' }), { env: { ANTHROPIC_API_KEY: 'a' } });
    const error = await answer(router).catch((e) => e);
    expect(error).toMatchObject({ code: 'AI_OUT_OF_CREDIT', status: 402 });
    expect(error.message).toContain('https://platform.claude.com/spending/billing');
    expect(error.message).not.toContain('org 123');
  });
});

describe('what a call cost', () => {
  it('Haiku 5.5 costs five times more once the prompt passes 100,000 tokens', () => {
    expect(getCostEstimate('anthropic', 'claude-haiku-5-5', 100_000, 1_000)).toBeCloseTo(0.0105, 8);
    expect(getCostEstimate('anthropic', 'claude-haiku-5-5', 100_001, 1_000)).toBeCloseTo(0.0525005, 8);
    // Cached tokens are part of the prompt, so they count toward the step.
    expect(claudeUsage('claude-haiku-5-5', { input_tokens: 1, cache_read_input_tokens: 100_000, output_tokens: 1_000_000 }).costUsd).toBeGreaterThan(2.5);
  });

  it('cached tokens have their own rates, and are counted in the prompt', () => {
    const usage = claudeUsage('claude-sonnet-5-6', {
      input_tokens: 1_000_000,
      cache_creation_input_tokens: 1_000_000,
      cache_read_input_tokens: 1_000_000,
      output_tokens: 1_000_000,
    });
    expect(usage.promptTokens).toBe(3_000_000);
    expect(usage.costUsd).toBeCloseTo(2 + 2.5 + 0.1 + 10, 6);
  });

  it('a web search costs one cent', () => {
    expect(claudeUsage('claude-sonnet-5-6', { server_tool_use: { web_search_requests: 3 } })).toMatchObject({ webSearches: 3, costUsd: 0.03 });
  });

  it('rows written on the old models keep their rates', () => {
    expect(getCostEstimate('anthropic', 'claude-sonnet-4-6', 1_000_000, 1_000_000)).toBeCloseTo(18, 6);
    expect(getCostEstimate('anthropic', 'claude-haiku-4-5', 1_000_000, 1_000_000)).toBeCloseTo(6, 6);
  });
});

describe('a request we stop waiting for', () => {
  const store = () => ({ upsertDoc: vi.fn(async (_c, row) => row), queryDocs: vi.fn(async () => []), readDoc: vi.fn(async () => null) });
  const hangs = (init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    });

  it('leaves a row that is counted and not priced, and the backup is still named as the one that served', async () => {
    vi.useFakeTimers();
    const kept = store();
    const { router } = routerWith(hangs, { store: kept });
    const usageOut = [];
    const pending = router.generateTextResponse({ prompt: 'x'.repeat(400), feature: 'telegram', usageOut });
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
    const rows = kept.upsertDoc.mock.calls.map(([, row]) => row);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      promptTokens: 100,
      completionTokens: 0,
      estimatedCostUsd: 0,
      estimatedTokens: true,
      unpriced: true,
      timedOut: true,
    });
    expect(rows[1]).toMatchObject({ provider: 'foundry' });
    expect(rows[1]).not.toHaveProperty('timedOut');
    expect(usageOut.at(-1).provider).toBe('foundry');
  });

  it('a job that is stopped leaves one too, and a call that was never sent leaves none', async () => {
    const kept = store();
    const { router, fetchImpl } = routerWith(hangs, { store: kept });
    const stop = new AbortController();
    const pending = router.generateTextResponse({ prompt: 'x', feature: 'telegram', signal: stop.signal });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    stop.abort();
    await expect(pending).rejects.toBeTruthy();
    expect(kept.upsertDoc.mock.calls.map(([, row]) => row.timedOut)).toEqual([true]);

    await expect(router.generateTextResponse({ prompt: 'x', feature: 'telegram', signal: stop.signal })).rejects.toBeTruthy();
    expect(kept.upsertDoc).toHaveBeenCalledTimes(1);
  });

  it('a failure Claude answered with leaves none', async () => {
    const kept = store();
    const { router } = routerWith(() => fail(401, { message: 'x' }), { store: kept });
    await router.generateTextResponse({ prompt: 'x', feature: 'telegram' });
    expect(kept.upsertDoc.mock.calls.map(([, row]) => row.provider)).toEqual(['foundry']);
  });
});
