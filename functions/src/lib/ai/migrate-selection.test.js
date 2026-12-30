/**
 * The migration (ADR 0034 §6, #858): today's three documents become the v2
 * selection document, and nothing an administrator chose is lost. The last
 * step of every migration is the change to Claude; its own rules are in
 * claude-first.test.js, so the expectations here are read with it applied.
 */
import { describe, it, expect } from 'vitest';
import { defaultSelection, migrateSelection, taskEntryFor } from './migrate-selection.js';
import { resolveProviderOrder } from './ai-config.js';
import { PROVIDER_PLACEMENT_DEFAULTS } from './features-catalogue.js';
import { AI_TASKS, TASK_NAMES, isMediaTask } from './tasks.js';

const CONTENT = [
  'inspector',
  'critique',
  'forgeDrafting',
  'forgeGrading',
  'voiceCalibration',
  'socialCaption',
  'listenAndLearn',
  'podcastScript',
  'telegram',
  'forgeAssist',
];

const SONNET = { provider: 'anthropic', model: 'claude-sonnet-5-6' };
const HAIKU = { provider: 'anthropic', model: 'claude-haiku-5-5' };
const MINI = { provider: 'foundry', model: 'gpt-5-mini' };

describe('provider order → the Priority list', () => {
  it('lists Claude and Foundry first, then the rest in card order, each card\'s pin as its model', () => {
    const { global } = migrateSelection({
      providers: [
        { id: 'anthropic', order: 2, defaultModel: ' claude-sonnet-4-6 ' },
        { id: 'Foundry', order: 1, defaultModel: null },
        { id: 'gemini', order: 3, defaultModel: '' },
        { id: 'nvidia', order: 4, defaultModel: '' },
        { id: 'vertex', order: 0, enabled: true },
      ],
    });
    expect(global.priority).toEqual([
      // The old shipped default moves to its successor; any other pin stays.
      { provider: 'anthropic', model: 'claude-sonnet-5-6' },
      { provider: 'foundry', model: null },
      { provider: 'nvidia', model: null },
      // Card-less providers follow, in the default order.
      { provider: 'openai', model: null },
    ]);
  });

  it('keeps a disabled provider in the list: the card\'s switch still decides, and the resolver reads it', () => {
    const { global } = migrateSelection({ providers: [{ id: 'anthropic', order: 1, enabled: false }] });
    expect(global.priority[0]).toEqual({ provider: 'anthropic', model: null });
  });

  it('orders the providers behind the two leaders as resolveProviderOrder does', () => {
    const providers = [
      { id: 'nvidia', order: 1 },
      { id: 'foundry', order: 2 },
      { id: 'gemini', order: 3 },
      { id: 'openai', order: 4 },
      { id: 'anthropic', order: 5 },
    ];
    const { global } = migrateSelection({ providers });
    for (const keyed of [['openai', 'nvidia'], ['nvidia', 'openai'], ['nvidia']]) {
      const listed = global.priority.map((s) => s.provider).filter((p) => keyed.includes(p));
      expect(listed, keyed.join()).toEqual(resolveProviderOrder(providers, keyed).order);
    }
  });
});

describe('placements and routes → tasks', () => {
  it('with no documents at all: each task\'s own order, and the locks as exclude', () => {
    const { tasks } = migrateSelection({});
    for (const task of CONTENT) {
      const own = AI_TASKS[task].defaultChain;
      expect(tasks[task], task).toEqual({ mode: 'custom', chain: [...own], thenGlobal: true });
    }
    expect(tasks.forgeDrafting.chain).toEqual([SONNET, MINI]);
    expect(tasks.telegram.chain).toEqual([HAIKU, MINI]);
    expect(tasks.altText).toMatchObject({ mode: 'custom', thenGlobal: true, exclude: ['nvidia'] });
    for (const task of ['pricingExplain', 'landingZoneExplain']) {
      expect(tasks[task], task).toEqual({
        mode: 'custom',
        chain: [HAIKU, { provider: 'openai', model: 'gpt-5-nano' }],
        thenGlobal: false,
        exclude: ['foundry', 'nvidia'],
      });
    }
    expect(tasks.sourceGrounding).toMatchObject({ mode: 'custom', chain: [SONNET], thenGlobal: false });
    expect(tasks.draftWriter).toMatchObject({ mode: 'custom', chain: [SONNET], thenGlobal: false });
    // The media tasks had no placement and no route: no entry. The private ones name Foundry alone.
    for (const task of TASK_NAMES.filter((id) => isMediaTask(AI_TASKS[id]))) expect(tasks[task], task).toBeUndefined();
    for (const task of ['brainAssistant', 'documentScan']) {
      expect((tasks[task]?.chain || []).every(({ provider }) => provider === 'foundry'), task).toBe(true);
    }
    expect(defaultSelection()).toEqual(migrateSelection({}));
    expect(defaultSelection()).toBe(defaultSelection());
  });

  it("'first' prepends, 'order' does nothing, 'off' excludes — the stored value where it may be set", () => {
    const features = {
      placement: {
        nvidia: { forgeDrafting: 'first', inspector: 'order', critique: 'off', pricingExplain: 'first' },
        foundry: { forgeDrafting: 'order', critique: 'off' },
      },
    };
    const { tasks } = migrateSelection({ features });
    // Behind the two leaders, because Claude comes first now.
    expect(tasks.forgeDrafting.chain).toEqual([SONNET, MINI, { provider: 'nvidia', model: null }]);
    expect(tasks.inspector.chain).toEqual([SONNET, MINI]);
    expect(tasks.inspector.exclude).toBeUndefined();
    // Off stays off: an excluded provider is not used, whatever the chain names.
    expect(tasks.critique.exclude).toEqual(['foundry', 'nvidia']);
    // The lock holds: a stored 'first' on the public route is still 'off'.
    expect(tasks.pricingExplain.exclude).toEqual(['foundry', 'nvidia']);
  });

  it('a v1 route becomes a custom chain, primary then fallbacks with their models, then the list', () => {
    const routing = {
      routes: {
        telegram: {
          provider: 'anthropic',
          model: 'claude-opus-4-6',
          fallbacks: [{ provider: 'gemini' }, { provider: 'vertex' }],
        },
        junk: { provider: 'gemini' },
      },
      updatedAt: '2026-10-03T00:00:00Z',
    };
    const { tasks, updatedAt, updatedBy } = migrateSelection({
      routing,
      features: { placement: { foundry: { telegram: 'order' } } },
    });
    expect(tasks.telegram).toEqual({
      mode: 'custom',
      chain: [
        // The model the owner picked stays; Gemini goes; the backup comes in.
        { provider: 'anthropic', model: 'claude-opus-4-6' },
        MINI,
      ],
      thenGlobal: true,
    });
    expect(tasks.junk).toBeUndefined();
    // One millisecond later, so a page that still holds the old order is refused.
    expect(updatedAt).toBe('2026-10-03T00:00:00.001Z');
    expect(updatedBy).toBe('migration');
  });

  it('a route on Foundry becomes the backup, with the model the owner picked for it', () => {
    const { tasks } = migrateSelection({
      routing: { routes: { forgeDrafting: { provider: 'foundry', model: 'gpt-5-nano', fallbacks: [{ provider: 'gemini' }] } } },
    });
    expect(tasks.forgeDrafting.chain).toEqual([SONNET, { provider: 'foundry', model: 'gpt-5-nano' }]);
  });

  it('a chain step with no model takes the card\'s pin, as configuredModelFor gave it at call time', () => {
    const { tasks } = migrateSelection({
      providers: [{ id: 'foundry', defaultModel: 'gpt-5-nano' }, { id: 'gemini', defaultModel: 'gemini-2.5-pro' }],
      routing: { routes: { telegram: { provider: 'gemini', fallbacks: [{ provider: 'openai', model: 'gpt-4o' }] } } },
    });
    expect(tasks.telegram.chain).toEqual([
      HAIKU,
      MINI,
      { provider: 'openai', model: 'gpt-4o' },
    ]);
  });

  it('taskEntryFor answers null for a task its placements and route leave on the list', () => {
    const features = { placement: { foundry: { telegram: 'order' } } };
    expect(taskEntryFor({ task: 'telegram', route: null, features, providers: [] })).toBeNull();
    expect(PROVIDER_PLACEMENT_DEFAULTS.nvidia.telegram).toBe('order');
  });
});

describe('versioning', () => {
  it('returns a changed version 2 document unchanged, so running it twice is running it once', () => {
    const v2 = {
      version: 2,
      claudeFirst: '2026-12-26',
      global: { priority: [{ provider: 'gemini', model: null }] },
      tasks: { telegram: { mode: 'recommended' } },
      updatedAt: 'x',
      updatedBy: 'owner',
    };
    expect(migrateSelection({ routing: v2 })).toBe(v2);
    const once = migrateSelection({ routing: { routes: { telegram: { provider: 'openai' } } } });
    expect(migrateSelection({ routing: once })).toBe(once);
  });
});
