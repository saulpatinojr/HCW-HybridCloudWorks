/**
 * The draft writer is given the owner's private words, so these hold it to
 * Microsoft Foundry through the real resolver and router. No network.
 */
import { describe, expect, it, vi } from 'vitest';
import { createAiRouter } from '../../ai/router.js';
import { selectChain } from '../../ai/select.js';
import { KNOWN_PROVIDERS } from '../../ai/provider-order.js';
import { ARTICLE_CLOSE, ARTICLE_OPEN } from '../../ai/prompt-fence.js';
import { HOSTILE_FENCE_TEXT } from '../../ai/prompt-fence.test-helper.js';
import { writingGuide } from '../../agent-content/writing-guide.js';
import { NO_INVENTED_STORY, NOT_LIKE_AI, OWNER_VOICE } from '../owner-voice.js';
import { buildVoiceAndFormatBlock } from '../voice.js';
import { buildFixPrompt, buildWriterPrompt } from './prompt.js';
import { withoutUnchosenLinks } from './check.js';

const ALL = [...KNOWN_PROVIDERS];

describe('Foundry only', () => {
  it.each([
    [{ mode: 'global' }],
    [{ mode: 'custom', chain: [{ provider: 'gemini', model: null }], thenGlobal: true }],
    [undefined],
  ])('whatever the AI Engine page stores (%j)', (entry) => {
    const priority = ['gemini', 'openai', 'anthropic', 'nvidia', 'foundry'].map((provider) => ({ provider, model: null }));
    const selection = { version: 2, global: { priority }, tasks: entry ? { draftWriter: entry } : {} };
    const { chain } = selectChain({ task: 'draftWriter', catalog: null, availability: { keyed: ALL, enabled: ALL }, selection });
    expect([...new Set(chain.map((step) => step.provider))]).toEqual(['foundry']);
  });

  it('and with Foundry down, no other provider is asked', async () => {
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
    expect([...new Set(hosts)]).toEqual(['ais-test.openai.azure.com']);
  });

  it('a whole article gets longer than a chat reply, and other tasks keep the usual limit', async () => {
    vi.useFakeTimers();
    try {
      const limitOf = async (feature) => {
        let aborted = null;
        const started = Date.now();
        const router = createAiRouter({
          env: { FOUNDRY_ENDPOINT: 'https://ais-test.openai.azure.com/' },
          fetch: (_url, { signal }) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                aborted ??= Date.now() - started;
                reject(signal.reason);
              });
            }),
          sleep: async () => {},
          log: { warn: vi.fn() },
          getToken: async () => ({ token: 'tok', expiresOnTimestamp: Date.now() + 3_600_000 }),
          store: null,
        });
        const call = router.generateJsonResponse({ feature, prompt: 'x' }).catch(() => {});
        await vi.advanceTimersByTimeAsync(700_000);
        await call;
        return aborted;
      };
      expect(await limitOf('draftWriter')).toBe(200_000);
      expect(await limitOf('forgeDrafting')).toBe(60_000);
    } finally {
      vi.useRealTimers();
    }
  });
});

it.each(HOSTILE_FENCE_TEXT)('no source, answer or note can close the fence: %s', (_what, text) => {
  const count = (prompt, mark) => prompt.split(mark).length - 1;
  const prompt = buildWriterPrompt({ mode: 'write', source: { title: text, subtitle: text, body: text }, personal: text });
  expect([count(prompt, ARTICLE_OPEN), count(prompt, ARTICLE_CLOSE)]).toEqual([1, 1]);
  const fix = buildFixPrompt({ prompt, answer: { body: text }, issues: ['short'] });
  expect([count(fix, ARTICLE_OPEN), count(fix, ARTICLE_CLOSE)]).toEqual([2, 2]);
});

it('the writing guide, New Content and Forge Studio share one voice', () => {
  for (const text of [writingGuide(), buildVoiceAndFormatBlock('Azure', null)]) {
    for (const rules of [OWNER_VOICE, NO_INVENTED_STORY, NOT_LIKE_AI]) expect(text).toContain(rules);
  }
});

it('takes out links the owner did not choose, and leaves code samples alone', () => {
  const kept = 'https://learn.microsoft.com/a';
  const code = '```bash\ncurl [x](https://example.com/b)\n```';
  const body = `See [A](${kept}) and [B](https://example.com/b). ![pic](https://example.com/p.png)\n\n<module type="links">{"links":[{"title":"A","url":"${kept}"},{"title":"B","url":"https://example.com/b"}]}</module>\n\n${code}`;
  expect(withoutUnchosenLinks(body, [kept])).toBe(
    `See [A](${kept}) and B. \n\n<module type="links">{"links":[{"title":"A","url":"${kept}"}]}</module>\n\n${code}`
  );
  expect(withoutUnchosenLinks('<module type="links">{"links":[{"url":"https://example.com/b"}]}</module>', [])).toBe('');
});
