/**
 * The document notes task (tasks.js `documentNotes`, owner decision
 * 2026-12-24): the Claude API first, Microsoft Foundry second, and no other
 * provider, whatever the Priority list or the catalogue says.
 *
 * Two halves. The resolver (select.js) is asked for the chain under the
 * settings that could change the order. Then the real router is run against a
 * fake network, to show the file goes to the Claude API, and to Foundry when
 * the Claude API holds no key or cannot serve. No test reaches the network.
 */
import { describe, it, expect, vi } from 'vitest';
import { createAiRouter } from './router.js';
import { selectChain } from './select.js';
import { AI_TASKS, defaultEntryFor, defaultModeFor } from './tasks.js';
import { DEFAULT_PROVIDER_ORDER, KNOWN_PROVIDERS } from './provider-order.js';
import { COST_TABLE, isPriced } from './model-tables.js';
import { defaultSelection, migrateSelection } from './migrate-selection.js';

const pricingFor = (provider, model) => COST_TABLE[provider][model];

const ALL = [...KNOWN_PROVIDERS];
const everything = { keyed: ALL, enabled: ALL };
const without = (provider) => ALL.filter((name) => name !== provider);
const providersOf = (chain) => chain.map((step) => step.provider);

/** A stored selection whose Priority list is `order`, with optional task entries. */
const doc = (order, tasks = {}) => ({
  version: 2,
  global: { priority: order.map((provider) => ({ provider, model: null })) },
  tasks,
});

const FOUNDRY_FIRST = ['foundry', 'gemini', 'openai', 'nvidia', 'anthropic'];

describe('the task', () => {
  const task = AI_TASKS.documentNotes;

  it('is locked to the Claude API and Foundry, and carries its order', () => {
    expect(task.label).toBe('Document notes');
    expect(task.only).toEqual(['anthropic', 'foundry']);
    expect(task.public).toBe(false);
    expect(task.defaultChain).toEqual([
      { provider: 'anthropic', model: 'claude-haiku-4-5' },
      { provider: 'foundry', model: 'gpt-5-mini' },
    ]);
    expect(defaultModeFor(task)).toBe('custom');
    expect(defaultEntryFor(task)).toEqual({
      mode: 'custom',
      chain: [
        { provider: 'anthropic', model: 'claude-haiku-4-5' },
        { provider: 'foundry', model: 'gpt-5-mini' },
      ],
      thenGlobal: false,
    });
  });

  it('names models the cost table prices, and the cheapest Claude model it prices', () => {
    for (const { provider, model } of task.defaultChain) {
      expect(isPriced(provider, model), `${provider}/${model}`).toBe(true);
    }
    expect(task.recommended).toMatchObject({ provider: 'anthropic', model: 'claude-haiku-4-5' });
    const [input, output] = pricingFor('anthropic', 'claude-haiku-4-5');
    for (const other of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-opus-4-6', 'claude-sonnet-4-6']) {
      const [otherInput, otherOutput] = pricingFor('anthropic', other);
      expect(input, other).toBeLessThan(otherInput);
      expect(output, other).toBeLessThan(otherOutput);
    }
  });

  it('the settings a server starts with, and ones migrated from the older format, make no entry for it', () => {
    // Either would put Foundry first, as they do for the content tasks.
    expect(defaultSelection().tasks.forgeDrafting.chain[0].provider).toBe('foundry');
    expect(defaultSelection().tasks.documentNotes).toBeUndefined();
    expect(migrateSelection({ providers: [{ id: 'foundry', order: 1 }, { id: 'anthropic', order: 2 }] }).tasks.documentNotes).toBeUndefined();
  });

  it('leaves every other task with the default it had', () => {
    expect(defaultEntryFor(AI_TASKS.forgeDrafting)).toEqual({ mode: 'global' });
    expect(defaultEntryFor(AI_TASKS.documentScan)).toEqual({ mode: 'recommended' });
    expect(defaultEntryFor(undefined)).toEqual({ mode: 'global' });
    expect(AI_TASKS.documentScan.only).toEqual(['foundry']);
  });
});

describe('the chain the resolver gives', () => {
  const chainFor = (params) => selectChain({ task: 'documentNotes', catalog: null, availability: everything, ...params });

  it('is the Claude API then Foundry with no stored settings', () => {
    const { mode, chain } = chainFor({ selection: null });
    expect(mode).toBe('custom');
    expect(chain.map(({ provider, model }) => [provider, model])).toEqual([
      ['anthropic', 'claude-haiku-4-5'],
      ['foundry', 'gpt-5-mini'],
    ]);
  });

  it('stays the Claude API first when the Priority list puts Foundry first and the catalogue lists no model', () => {
    for (const order of [FOUNDRY_FIRST, DEFAULT_PROVIDER_ORDER, ['gemini', 'openai']]) {
      const { chain } = chainFor({ selection: doc(order), catalog: { providers: {} } });
      expect(providersOf(chain), order.join()).toEqual(['anthropic', 'foundry']);
    }
  });

  it('is Foundry alone when the Claude API holds no key or is switched off', () => {
    const noKey = chainFor({ selection: null, availability: { keyed: without('anthropic'), enabled: ALL } });
    expect(providersOf(noKey.chain)).toEqual(['foundry']);
    expect(noKey.rejected.find((r) => r.provider === 'anthropic')?.code).toBe('no-key');
    const off = chainFor({ selection: null, availability: { keyed: ALL, enabled: without('anthropic') } });
    expect(providersOf(off.chain)).toEqual(['foundry']);
  });

  it('is the Claude API alone when Foundry is not set up', () => {
    const { chain } = chainFor({ selection: null, availability: { keyed: without('foundry'), enabled: ALL } });
    expect(providersOf(chain)).toEqual(['anthropic']);
  });

  it('is empty, and never another provider, when neither is available', () => {
    const neither = ALL.filter((name) => !['anthropic', 'foundry'].includes(name));
    const { chain } = chainFor({ selection: doc(FOUNDRY_FIRST), availability: { keyed: neither, enabled: neither } });
    expect(chain).toEqual([]);
  });

  it('no stored setting can send it to another provider: the lock is in code', () => {
    const entries = [
      { mode: 'global' },
      { mode: 'recommended' },
      { mode: 'custom', chain: [{ provider: 'gemini', model: null }, { provider: 'openai', model: null }], thenGlobal: true },
      { mode: 'custom', chain: [{ provider: 'nvidia', model: null }], thenGlobal: false },
    ];
    for (const entry of entries) {
      const { chain } = chainFor({ selection: doc(['gemini', 'openai', 'nvidia', 'foundry', 'anthropic'], { documentNotes: entry }) });
      expect(chain.length, JSON.stringify(entry)).toBeGreaterThan(0);
      for (const step of chain) expect(['anthropic', 'foundry'], JSON.stringify(entry)).toContain(step.provider);
    }
  });
});

describe('through the router', () => {
  const ENDPOINT = 'https://ais-test.openai.azure.com';
  const KEYS = {
    GEMINI_API_KEY: 'g',
    OPENAI_API_KEY: 'o',
    ANTHROPIC_API_KEY: 'a',
    NVIDIA_API_KEY: 'n',
    FOUNDRY_ENDPOINT: `${ENDPOINT}/`,
  };
  const HOSTS = {
    'generativelanguage.googleapis.com': 'gemini',
    'api.openai.com': 'openai',
    'api.anthropic.com': 'anthropic',
    'integrate.api.nvidia.com': 'nvidia',
    'ais-test.openai.azure.com': 'foundry',
  };
  const answerOf = (text) =>
    JSON.stringify({
      content: [{ type: 'text', text }],
      choices: [{ message: { content: text } }],
      usage: { prompt_tokens: 10, completion_tokens: 5, input_tokens: 10, output_tokens: 5 },
    });

  /** A network where each provider answers its own name, or fails with the status given for it. */
  function network(failing = {}) {
    const calls = [];
    const impl = vi.fn(async (url, init) => {
      const provider = HOSTS[new URL(url).host] ?? 'unknown';
      calls.push({ provider, body: JSON.parse(init.body) });
      if (failing[provider]) {
        return { ok: false, status: failing[provider], text: async () => '{"error":{"message":"refused"}}' };
      }
      return { ok: true, status: 200, text: async () => answerOf(`- notes from ${provider}`) };
    });
    impl.providers = () => calls.map((call) => call.provider);
    impl.calls = calls;
    return impl;
  }

  const router = (fetchImpl, env = KEYS) =>
    createAiRouter({
      env,
      fetch: fetchImpl,
      sleep: vi.fn(async () => {}),
      log: { warn: vi.fn() },
      getToken: async () => ({ token: 'tok', expiresOnTimestamp: Date.now() + 3_600_000 }),
      store: null,
    });

  const ask = (fetchImpl, env, extra = {}) =>
    router(fetchImpl, env).generateTextResponse({
      feature: 'documentNotes',
      purpose: 'analysis',
      systemPrompt: 'Write notes.',
      prompt: 'A made-up file.',
      ...extra,
    });

  it('asks the Claude API first, with the cheapest Claude model, and nobody else when it answers', async () => {
    const fetchImpl = network();
    expect(await ask(fetchImpl)).toBe('- notes from anthropic');
    expect(fetchImpl.providers()).toEqual(['anthropic']);
    expect(fetchImpl.calls[0].body.model).toBe('claude-haiku-4-5');
  });

  it('falls back to Foundry when the Claude API holds no key', async () => {
    const { ANTHROPIC_API_KEY: _omit, ...noClaude } = KEYS;
    const fetchImpl = network();
    expect(await ask(fetchImpl, noClaude)).toBe('- notes from foundry');
    expect(fetchImpl.providers()).toEqual(['foundry']);
    expect(fetchImpl.calls[0].body.model).toBe('gpt-5-mini');
  });

  it.each([401, 403, 404, 429, 500, 503])(
    'falls back to Foundry when the Claude API answers %i',
    async (status) => {
      const fetchImpl = network({ anthropic: status });
      expect(await ask(fetchImpl)).toBe('- notes from foundry');
      const order = fetchImpl.providers();
      expect(order[0]).toBe('anthropic');
      expect(order.at(-1)).toBe('foundry');
      expect(new Set(order)).toEqual(new Set(['anthropic', 'foundry']));
    }
  );

  it('sends a picture to the Claude API, and to Foundry when the Claude API cannot serve', async () => {
    const parts = [{ text: 'The file is the attached picture.' }, { inlineData: { mimeType: 'image/png', data: 'AAAA' } }];
    const first = network();
    await ask(first, KEYS, { parts });
    expect(first.providers()).toEqual(['anthropic']);
    expect(JSON.stringify(first.calls[0].body)).toContain('AAAA');
    const second = network({ anthropic: 401 });
    expect(await ask(second, KEYS, { parts })).toBe('- notes from foundry');
    expect(JSON.stringify(second.calls.at(-1).body)).toContain('data:image/png;base64,AAAA');
  });

  it('fails without trying a third provider when both fail, or when neither is set up', async () => {
    const both = network({ anthropic: 401, foundry: 401 });
    await expect(ask(both)).rejects.toBeTruthy();
    expect(new Set(both.providers())).toEqual(new Set(['anthropic', 'foundry']));

    const { ANTHROPIC_API_KEY: _a, FOUNDRY_ENDPOINT: _f, ...neither } = KEYS;
    const none = network();
    await expect(ask(none, neither)).rejects.toMatchObject({ code: 'AI_NOT_CONFIGURED' });
    expect(none.calls).toEqual([]);
  });
});
