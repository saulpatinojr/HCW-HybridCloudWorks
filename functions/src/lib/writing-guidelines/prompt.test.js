/**
 * The owner's guidelines reach the model: through the real AI router, for the
 * tasks that read them and no other, and the newest text within a minute.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAiRouter } from '../ai/router.js';
import { AI_TASKS } from '../ai/tasks.js';
import { NO_INVENTED_STORY, OWNER_VOICE } from '../content/owner-voice.js';
import { CACHE_TTL_MS, createGuidelinesLoader } from './library.js';
import { guidelinesFor } from './prompt.js';

const inUse = (text) => ({ active: 1, versions: [{ version: 1, text }] });
let docs;
let now;
let sent;
let router;
beforeEach(() => {
  docs = {};
  now = 0;
  sent = [];
  router = createAiRouter({
    env: { ANTHROPIC_API_KEY: 'k' },
    store: { readDoc: async (_container, id) => docs[id] ?? null, queryDocs: async () => [] },
    log: { warn: vi.fn(), log: vi.fn() },
    now: () => now,
    sleep: async () => {},
    fetch: async (_url, { body }) => {
      sent.push(JSON.parse(body));
      throw new Error('no network in a test');
    },
  });
});

/** The system text the first provider was sent for one call. */
async function systemOf(feature, systemPrompt = 'TASK RULES') {
  sent = [];
  await router.generateTextResponse({ feature, prompt: 'x', systemPrompt }).catch(() => {});
  return (sent[0].system || []).map(({ text }) => text).join('\n');
}

describe('through the router', () => {
  it('a caption gets all three files in front of its own rules, and is told which wins', async () => {
    docs.writing_guideline_voice = inUse('# Voice words');
    docs.writing_guideline_tone = inUse('# Tone words');
    docs.writing_guideline_content = inUse('# Content words');
    const system = await systemOf('socialCaption');
    const order = ['decide how the words sound', '# Voice words', '# Tone words', '# Content words', 'TASK RULES'].map((part) => system.indexOf(part));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(system).toMatch(/never copy them into your answer/);
  });

  it('the owner\'s voice.md replaces the built-in voice, never stands beside it', async () => {
    expect(await systemOf('forgeDrafting')).toContain(OWNER_VOICE);
    now += CACHE_TTL_MS;
    docs.writing_guideline_voice = inUse('# Voice words');
    const system = await systemOf('forgeDrafting');
    expect(system).toContain('# Voice words');
    expect(system).not.toContain(OWNER_VOICE);
  });

  it('the rule against a made-up story goes with every voice, built in or the owner\'s, except where two characters speak', () => {
    const none = { voice: null, tone: null, content: null };
    for (const files of [none, { ...none, voice: { name: 'voice.md', version: 1, text: '# Voice words' } }]) {
      for (const [id, { writing }] of Object.entries(AI_TASKS)) {
        const block = guidelinesFor(id, files);
        expect(block.includes(NO_INVENTED_STORY), id).toBe(block !== '' && !writing.twoHosts);
      }
    }
  });

  it('a call that only lists or sorts is sent its own rules, and a review keeps its note without a file', async () => {
    docs.writing_guideline_voice = inUse('# Voice words');
    await router.generateJsonResponse({ feature: 'deepReview', prompt: 'x', systemPrompt: 'LIST', writesWords: false }).catch(() => {});
    expect(JSON.stringify(sent[0].system)).not.toContain('Voice words');
    docs = {};
    now += CACHE_TTL_MS;
    expect(await systemOf('deepReview')).toMatch(/you are reviewing, not writing/);
  });

  it('two hosts take the style and not the author', async () => {
    docs.writing_guideline_voice = inUse('# Voice words');
    expect(await systemOf('podcastScript')).toMatch(/the hosts are two characters, not the author/);
  });

  it('a public or private-tool task is sent its own rules and nothing of the owner\'s', async () => {
    docs.writing_guideline_voice = inUse('# Voice words');
    for (const task of ['pricingExplain', 'landingZoneExplain', 'telegram']) expect(await systemOf(task)).toBe('TASK RULES');
  });

  it('a task that never had a voice is sent only its own rules until a file is in use', async () => {
    expect(await systemOf('socialCaption')).toBe('TASK RULES');
  });
});

describe('the short cache', () => {
  it('reads again after a minute, and keeps the last text when a read fails', async () => {
    const readDoc = vi.fn(async (_container, id) => (id === 'writing_guideline_voice' ? inUse('# One') : null));
    const warn = vi.fn();
    const load = createGuidelinesLoader({ store: { readDoc }, now: () => now, log: { warn } });
    expect((await load()).voice).toEqual({ name: 'voice.md', version: 1, text: '# One' });
    await load();
    expect(readDoc).toHaveBeenCalledTimes(3);
    now += CACHE_TTL_MS;
    readDoc.mockRejectedValue(new Error('down'));
    expect((await load()).voice.text).toBe('# One');
    expect(warn).toHaveBeenCalled();
    // A failed read is tried again at once, and the reader of the moment hears of it.
    const say = { warn: vi.fn() };
    readDoc.mockResolvedValueOnce(inUse('# Two')).mockRejectedValueOnce(new Error('down'));
    expect((await load(say)).voice.text).toBe('# Two');
    expect(say.warn).toHaveBeenCalled();
  });

  it('answers nothing without a store', async () => {
    expect(await createGuidelinesLoader()()).toEqual({ voice: null, tone: null, content: null });
  });
});
