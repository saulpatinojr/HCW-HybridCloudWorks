/**
 * The three rules from ai-config.js's header, as tests.
 *
 * Each of them is the answer to "what happens when stored configuration and
 * reality disagree", and each fails in a quiet, expensive way if it is ever
 * inverted: a provider enabled without a key 401s every call; a Cosmos blip
 * that read as "everything disabled" would silently switch the site's AI off;
 * a feature that defaulted to off would ship dark and look like a bug.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  AI_FEATURES,
  DEFAULT_PROVIDER_ORDER,
  FEATURE_NAMES,
  PER_FEATURE_PROVIDERS,
  PLACEMENTS,
  PROVIDER_PLACEMENT_DEFAULTS,
  applyFeaturePlacement,
  configuredModelFor,
  createAiConfigLoader,
  isPlacementConfigurable,
  placementFor,
  isFeatureEnabled,
  resolveProviderOrder,
  normalizeRoute,
  normalizeRouting,
  routeFor,
  applyFeatureRoute,
  MAX_ROUTE_FALLBACKS,
} from './ai-config.js';
import { PROVIDERS } from './router.js';

const quiet = { warn: vi.fn() };
const doc = (id, extra = {}) => ({ id, enabled: true, ...extra });

describe('rule 1 — a key is authoritative, configuration is advisory', () => {
  it('never returns a provider whose key is absent, however enabled it looks', () => {
    const docs = [doc('anthropic', { order: 1 }), doc('gemini', { order: 2 })];
    const { order } = resolveProviderOrder(docs, ['gemini']);
    expect(order).toEqual(['gemini']);
  });

  it('lets configuration disable a provider that does have a key', () => {
    const docs = [doc('gemini', { enabled: false }), doc('openai')];
    const { order, disabled } = resolveProviderOrder(docs, ['gemini', 'openai']);
    expect(order).toEqual(['openai']);
    expect(disabled).toEqual(['gemini']);
  });

  it('reports every provider disabled, which the router turns into a distinct error', () => {
    // "All switched off" is a legitimate instruction and must not be confused
    // with "no keys seeded" — they need different fixes.
    const docs = [doc('gemini', { enabled: false }), doc('openai', { enabled: false })];
    const { order, disabled } = resolveProviderOrder(docs, ['gemini', 'openai']);
    expect(order).toEqual([]);
    expect(disabled).toEqual(['gemini', 'openai']);
  });
});

describe('rule 2 — unreadable configuration is not empty configuration', () => {
  it('null docs fall back to the default order over the available keys', () => {
    const { order, disabled } = resolveProviderOrder(null, ['openai', 'anthropic']);
    expect(order).toEqual(['anthropic', 'openai']);
    expect(disabled).toEqual([]);
  });

  it('an EMPTY container is different: no document means no opinion, so all stay on', () => {
    const { order } = resolveProviderOrder([], ['openai', 'anthropic']);
    expect(order).toEqual(['anthropic', 'openai']);
  });

  it('a read failure with no cache reports null rather than "all off"', async () => {
    const store = {
      queryDocs: vi.fn().mockRejectedValue(new Error('cosmos down')),
      readDoc: vi.fn().mockRejectedValue(new Error('cosmos down')),
    };
    const loader = createAiConfigLoader({ store, log: quiet });
    await expect(loader.load()).resolves.toEqual({
      providers: null,
      features: null,
      routing: null,
      selection: null,
      catalog: null,
    });
  });

  it('a read failure with a warm cache keeps serving the last known configuration', async () => {
    // The alternative — dropping to "no configuration" — would quietly re-enable
    // a provider an administrator had switched off, during an outage, with no
    // trace of why.
    let now = 1_000;
    const store = {
      queryDocs: vi.fn().mockResolvedValue([doc('openai', { enabled: false })]),
      readDoc: vi.fn().mockResolvedValue({ features: { critique: false } }),
    };
    const loader = createAiConfigLoader({
      store,
      ttlMs: 100,
      now: () => now,
      log: quiet,
    });

    const first = await loader.load();
    expect(first.providers).toHaveLength(1);

    now += 500; // past the TTL, so the next load refreshes
    store.queryDocs.mockRejectedValue(new Error('cosmos down'));
    store.readDoc.mockRejectedValue(new Error('cosmos down'));

    const second = await loader.load();
    expect(second).toEqual(first);
  });
});

describe('rule 3 — absent means on', () => {
  it('enables a feature with no settings document at all', () => {
    for (const name of FEATURE_NAMES) expect(isFeatureEnabled(null, name)).toBe(true);
  });

  it('enables a feature the settings document does not mention', () => {
    expect(isFeatureEnabled({ features: { inspector: false } }, 'telegram')).toBe(true);
  });

  it('only an explicit false disables — not 0, not "", not "false"', () => {
    expect(isFeatureEnabled({ features: { inspector: false } }, 'inspector')).toBe(false);
    for (const value of [0, '', 'false', null, undefined]) {
      expect(isFeatureEnabled({ features: { inspector: value } }, 'inspector')).toBe(true);
    }
  });
});

describe('ordering', () => {
  it('sorts by the configured order field', () => {
    const docs = [
      doc('gemini', { order: 3 }),
      doc('openai', { order: 1 }),
      doc('anthropic', { order: 2 }),
    ];
    const { order } = resolveProviderOrder(docs, ['gemini', 'openai', 'anthropic']);
    expect(order).toEqual(['openai', 'anthropic', 'gemini']);
  });

  it('sorts a provider with no order after every provider that has one', () => {
    const docs = [doc('gemini'), doc('anthropic', { order: 5 })];
    const { order } = resolveProviderOrder(docs, ['gemini', 'anthropic']);
    expect(order).toEqual(['anthropic', 'gemini']);
  });

  it('breaks an order tie by the default order, so the choice is not instance-dependent', () => {
    const docs = [doc('openai', { order: 1 }), doc('anthropic', { order: 1 })];
    const { order } = resolveProviderOrder(docs, ['openai', 'anthropic']);
    expect(order).toEqual(['anthropic', 'openai']);
  });

  it('ignores documents for providers this platform does not implement', () => {
    // vertex, perplexity, bedrock and replicate are real rows in the shared
    // container, left over from Site-Main. They are read past, not deleted.
    const docs = [doc('vertex', { order: 0 }), doc('perplexity', { order: 0 }), doc('gemini')];
    const { order } = resolveProviderOrder(docs, ['gemini']);
    expect(order).toEqual(['gemini']);
  });
});

describe('configured model', () => {
  it('returns the administrator pin, and null when there is none', () => {
    const docs = [doc('gemini', { defaultModel: 'gemini-3.6-flash' }), doc('openai')];
    expect(configuredModelFor(docs, 'gemini')).toBe('gemini-3.6-flash');
    expect(configuredModelFor(docs, 'openai')).toBeNull();
    expect(configuredModelFor(null, 'gemini')).toBeNull();
  });

  it('treats a blank pin as no pin', () => {
    expect(configuredModelFor([doc('gemini', { defaultModel: '   ' })], 'gemini')).toBeNull();
  });
});

describe('the catalogue and the provider list stay in step', () => {
  it('PROVIDERS is exactly DEFAULT_PROVIDER_ORDER', () => {
    // One constant, deliberately: no implemented provider without a place in
    // the order, no place in the order for a provider that is not implemented.
    expect([...PROVIDERS]).toEqual([...DEFAULT_PROVIDER_ORDER]);
  });

  it('every feature carries the three things a toggle has to explain', () => {
    for (const [name, entry] of Object.entries(AI_FEATURES)) {
      expect(entry.label, name).toBeTruthy();
      expect(entry.description, name).toBeTruthy();
      // "What will I notice if I turn this off?" is the question someone is
      // actually holding, and it is the one a bare label never answers.
      expect(entry.route, name).toBeTruthy();
    }
  });
});

describe('caching', () => {
  it('reads once inside the TTL and again after it', async () => {
    let now = 0;
    const store = {
      queryDocs: vi.fn().mockResolvedValue([]),
      readDoc: vi.fn().mockResolvedValue(null),
    };
    const loader = createAiConfigLoader({
      store,
      ttlMs: 1000,
      now: () => now,
      log: quiet,
    });

    await loader.load();
    await loader.load();
    expect(store.queryDocs).toHaveBeenCalledTimes(1);

    now = 1001;
    await loader.load();
    expect(store.queryDocs).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight read between concurrent callers', async () => {
    const store = {
      queryDocs: vi.fn().mockResolvedValue([]),
      readDoc: vi.fn().mockResolvedValue(null),
    };
    const loader = createAiConfigLoader({ store, log: quiet });

    await Promise.all([loader.load(), loader.load(), loader.load()]);
    expect(store.queryDocs).toHaveBeenCalledTimes(1);
  });

  it('with no store, reports no configuration and never throws', async () => {
    // This is what keeps every existing unit test — and any caller that does
    // not hand over a Cosmos client — on the pre-configuration behaviour.
    const loader = createAiConfigLoader({});
    await expect(loader.load()).resolves.toEqual({
      providers: null,
      features: null,
      routing: null,
      selection: null,
      catalog: null,
    });
  });
});

describe('per-feature placement (#701)', () => {
  it('has a default for every feature in the catalogue, and no stray ones', () => {
    for (const provider of PER_FEATURE_PROVIDERS) {
      expect(Object.keys(PROVIDER_PLACEMENT_DEFAULTS[provider]).sort()).toEqual(
        [...FEATURE_NAMES].sort()
      );
      for (const value of Object.values(PROVIDER_PLACEMENT_DEFAULTS[provider])) {
        expect(PLACEMENTS).toContain(value);
      }
    }
  });

  it('locks the anonymous public features off for nvidia', () => {
    for (const feature of ['pricingExplain', 'landingZoneExplain']) {
      expect(placementFor(null, 'nvidia', feature)).toBe('off');
      expect(isPlacementConfigurable('nvidia', feature)).toBe(false);
      // Configuration can disable, never enable: the lock holds against a stored 'first'.
      expect(
        placementFor({ placement: { nvidia: { [feature]: 'first' } } }, 'nvidia', feature)
      ).toBe('off');
    }
  });

  it("is the backup ('order') for every content feature by default, and 'first' only when placed there", () => {
    // Owner decision 2026-09-29: the trial tier queued for a minute or more.
    for (const feature of [
      'inspector',
      'critique',
      'forgeDrafting',
      'forgeGrading',
      'voiceCalibration',
      'socialCaption',
      'listenAndLearn',
      'podcastScript',
      'telegram',
    ]) {
      expect(PROVIDER_PLACEMENT_DEFAULTS.nvidia[feature], feature).toBe('order');
      expect(placementFor(null, 'nvidia', feature), feature).toBe('order');
      expect(isPlacementConfigurable('nvidia', feature), feature).toBe(true);
    }
    const settings = {
      placement: { nvidia: { forgeDrafting: 'first', podcastScript: 'off' } },
    };
    expect(placementFor(settings, 'nvidia', 'forgeDrafting')).toBe('first');
    expect(placementFor(settings, 'nvidia', 'podcastScript')).toBe('off');
    expect(placementFor(settings, 'nvidia', 'inspector')).toBe('order');
  });

  it('ignores a stored value that is not a placement', () => {
    const settings = {
      placement: { nvidia: { forgeDrafting: 'always', critique: true } },
    };
    expect(placementFor(settings, 'nvidia', 'forgeDrafting')).toBe('order');
    expect(placementFor(settings, 'nvidia', 'critique')).toBe('order');
  });

  it('a call with no feature, or an unknown one, gets off', () => {
    expect(placementFor(null, 'nvidia', null)).toBe('off');
    expect(placementFor(null, 'nvidia', 'notAFeature')).toBe('off');
    expect(placementFor(null, 'gemini', 'forgeDrafting')).toBe('off');
  });

  it('applyFeaturePlacement moves or removes, never adds', () => {
    const order = ['gemini', 'openai', 'nvidia'];
    // By default the order stands: NVIDIA is the backup.
    expect(applyFeaturePlacement(order, null, 'forgeDrafting')).toEqual({
      order,
      excluded: [],
    });
    const placedFirst = { placement: { nvidia: { forgeDrafting: 'first' } } };
    expect(applyFeaturePlacement(order, placedFirst, 'forgeDrafting')).toEqual({
      order: ['nvidia', 'gemini', 'openai'],
      excluded: [],
    });
    expect(applyFeaturePlacement(order, placedFirst, 'telegram').order).toEqual(order);
    expect(applyFeaturePlacement(order, null, 'pricingExplain')).toEqual({
      order: ['gemini', 'openai'],
      excluded: ['nvidia'],
    });
    // Not in the resolved order (no key, or disabled): placement cannot add it.
    expect(applyFeaturePlacement(['gemini'], placedFirst, 'forgeDrafting').order).toEqual([
      'gemini',
    ]);
  });
});

describe('per-task routing (ADR 0033 §4)', () => {
  it('normalizes a route: known providers only, trimmed model, deduplicated capped fallbacks', () => {
    expect(
      normalizeRoute({
        provider: ' Anthropic ',
        model: ' claude-opus-4-6 ',
        fallbacks: [
          { provider: 'gemini', model: '' },
          { provider: 'anthropic' },
          { provider: 'gemini' },
          { provider: 'openai' },
          { provider: 'nvidia' },
          { provider: 'vertex' },
        ],
      })
    ).toEqual({
      provider: 'anthropic',
      model: 'claude-opus-4-6',
      fallbacks: [
        { provider: 'gemini', model: null },
        { provider: 'openai', model: null },
        { provider: 'nvidia', model: null },
      ].slice(0, MAX_ROUTE_FALLBACKS),
    });
    expect(normalizeRoute({ provider: 'vertex' })).toBeNull();
    expect(normalizeRoute(null)).toBeNull();
    expect(normalizeRoute('gemini')).toBeNull();
  });

  it('normalizes the document to known features and ignores the rest', () => {
    const routing = normalizeRouting({
      routes: {
        forgeDrafting: { provider: 'anthropic' },
        notAFeature: { provider: 'gemini' },
        inspector: { provider: 'nobody' },
      },
    });
    expect(Object.keys(routing.routes)).toEqual(['forgeDrafting']);
    expect(routeFor(routing, 'forgeDrafting')).toMatchObject({
      provider: 'anthropic',
    });
    expect(routeFor(routing, 'inspector')).toBeNull();
    expect(routeFor(routing, null)).toBeNull();
    expect(routeFor(null, 'forgeDrafting')).toBeNull();
    expect(normalizeRouting(null)).toEqual({ routes: {} });
    expect(normalizeRouting({ routes: 'x' })).toEqual({ routes: {} });
  });

  it('applyFeatureRoute puts the primary and fallbacks first, keeps the rest of the order, and never adds a provider', () => {
    const order = ['gemini', 'openai', 'anthropic'];
    const route = normalizeRoute({
      provider: 'anthropic',
      model: 'claude-sonnet-4-6',
      fallbacks: [{ provider: 'nvidia' }, { provider: 'openai', model: 'gpt-5-mini' }],
    });
    const { chain, skipped } = applyFeatureRoute(order, route);
    expect(chain).toEqual([
      { provider: 'anthropic', model: 'claude-sonnet-4-6' },
      { provider: 'openai', model: 'gpt-5-mini' },
      { provider: 'gemini', model: null },
    ]);
    // nvidia holds no key / is disabled / is placed off: skipped, not added.
    expect(skipped).toEqual(['nvidia']);
  });

  it('with no route the chain is the order, unchanged, with no model pinned', () => {
    expect(applyFeatureRoute(['gemini', 'openai'], null)).toEqual({
      chain: [
        { provider: 'gemini', model: null },
        { provider: 'openai', model: null },
      ],
      skipped: [],
    });
  });

  it('the loader reads the routing document beside providers and features', async () => {
    const readDoc = vi.fn(async (_c, id) =>
      id === 'ai-routing' ? { id, routes: { telegram: { provider: 'openai' } } } : null
    );
    const loader = createAiConfigLoader({
      store: { queryDocs: vi.fn(async () => []), readDoc },
      log: quiet,
    });
    const value = await loader.load();
    expect(value.routing.routes.telegram).toMatchObject({ provider: 'openai' });
    expect(readDoc).toHaveBeenCalledWith('admin_settings', 'ai-routing', 'ai-routing');
  });
});
