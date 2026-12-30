/**
 * The draft writer is given the owner's private words, so these hold it to
 * Claude through the real resolver and router. No network.
 */
import { describe, expect, it, vi } from 'vitest';
import { createAiRouter } from '../../ai/router.js';
import { selectChain } from '../../ai/select.js';
import { KNOWN_PROVIDERS } from '../../ai/provider-order.js';
import { ARTICLE_CLOSE, ARTICLE_OPEN } from '../../ai/prompt-fence.js';
import { HOSTILE_FENCE_TEXT } from '../../ai/prompt-fence.test-helper.js';
import { writingGuide } from '../../agent-content/writing-guide.js';
import { NO_INVENTED_STORY, NOT_LIKE_AI, OWNER_VOICE } from '../owner-voice.js';
import { guidelinesFor } from '../../writing-guidelines/prompt.js';
import { buildVoiceAndFormatBlock } from '../voice.js';
import { buildFixPrompt, buildWriterPrompt } from './prompt.js';

const ALL = [...KNOWN_PROVIDERS];

describe('Claude only', () => {
  it.each([
    [{ mode: 'global' }],
    [{ mode: 'recommended' }],
    [{ mode: 'custom', chain: [{ provider: 'gemini', model: null }], thenGlobal: true }],
    // What a page saved while the writer was Foundry's: it must not leave the writer with no model.
    [{ mode: 'custom', chain: [{ provider: 'foundry', model: null }], thenGlobal: true, exclude: ['nvidia'] }],
    [{ mode: 'custom', chain: [{ provider: 'foundry', model: 'gpt-5-mini' }], thenGlobal: false }],
    [undefined],
  ])('whatever the AI Engine page stores (%j)', (entry) => {
    const priority = ['gemini', 'openai', 'anthropic', 'nvidia', 'foundry'].map((provider) => ({ provider, model: null }));
    const selection = { version: 2, global: { priority }, tasks: entry ? { draftWriter: entry } : {} };
    const { chain } = selectChain({ task: 'draftWriter', catalog: null, availability: { keyed: ALL, enabled: ALL }, selection });
    expect([...new Set(chain.map((step) => step.provider))]).toEqual(['anthropic']);
  });

  it('and with Claude down, no other provider is asked', async () => {
    const hosts = [];
    const fetch = vi.fn(async (url) => {
      hosts.push(new URL(url).host);
      return { ok: false, status: 500, text: async () => '{}' };
    });
    const router = createAiRouter({
      env: { GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o', ANTHROPIC_API_KEY: 'a', FOUNDRY_ENDPOINT: 'https://ais-test.openai.azure.com/' },
      fetch,
      sleep: async () => {},
      log: { warn: vi.fn() },
      getToken: async () => ({ token: 'tok', expiresOnTimestamp: Date.now() + 3_600_000 }),
      store: null,
    });
    await expect(router.generateJsonResponse({ feature: 'draftWriter', prompt: 'x' })).rejects.toThrow();
    expect([...new Set(hosts)]).toEqual(['api.anthropic.com']);
  });

  it('a whole article gets longer than a chat reply, and other tasks keep the usual limit', async () => {
    vi.useFakeTimers();
    try {
      const limitOf = async (feature) => {
        let aborted = null;
        const started = Date.now();
        const router = createAiRouter({
          env: { ANTHROPIC_API_KEY: 'a' },
          fetch: (_url, { signal }) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                aborted ??= Date.now() - started;
                reject(signal.reason);
              });
            }),
          sleep: async () => {},
          log: { warn: vi.fn() },
          store: null,
        });
        const call = router.generateJsonResponse({ feature, prompt: 'x' }).catch(() => {});
        await vi.advanceTimersByTimeAsync(700_000);
        await call;
        return aborted;
      };
      expect(await limitOf('draftWriter')).toBe(280_000);
      expect(await limitOf('telegram')).toBe(60_000);
    } finally {
      vi.useRealTimers();
    }
  });
});

it.each(HOSTILE_FENCE_TEXT)('no source, answer or note can close the fence: %s', (_what, text) => {
  const count = (prompt, mark) => prompt.split(mark).length - 1;
  const prompt = buildWriterPrompt({ mode: 'write', source: { title: text, subtitle: text, body: text }, personal: text });
  expect([count(prompt, ARTICLE_OPEN), count(prompt, ARTICLE_CLOSE)]).toEqual([2, 2]);
  const fix = buildFixPrompt({ prompt, answer: { body: text }, issues: ['short'] });
  expect([count(fix, ARTICLE_OPEN), count(fix, ARTICLE_CLOSE)]).toEqual([3, 3]);
});

it('the writing guide, New Content, Forge Studio and the draft writer share one voice, said once', () => {
  const nothingSaved = { voice: null, tone: null, content: null };
  const block = buildVoiceAndFormatBlock('Azure', null);
  // The router puts the voice in front (ai/router.js), so the block does not say it a second time.
  for (const rules of [OWNER_VOICE, NOT_LIKE_AI, NO_INVENTED_STORY]) {
    expect(writingGuide()).toContain(rules);
    for (const task of ['forgeDrafting', 'draftWriter', 'inspector', 'forgeAssist', 'deepReview']) expect(guidelinesFor(task, nothingSaved)).toContain(rules);
    expect(block).not.toContain(rules);
  }
});

