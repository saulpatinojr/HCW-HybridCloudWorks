/**
 * The contract (ADR 0034 "Validation", #858): on the documents of
 * 2026-10-04, migrated to version 2, the resolver returns for every task the
 * chain the pre-slice router produced — resolveProviderOrder →
 * applyFeaturePlacement → applyFeatureRoute → the card pin — provider for
 * provider, model for model. The fixture is representative
 * (fixtures/selection-2026-10-04.js says why); the "before" chain is
 * computed by the very functions the router called until this slice, which
 * stay importable for that reason.
 *
 * The change to Claude (claude-first.js, owner decision 2026-12-26) is applied
 * to every document once, so since then the chain is the old one changed by
 * that rule and by nothing else: Claude, then the task's backup, then the
 * providers the old chain had, in the old order and with the old models,
 * without Gemini. `changed` below writes the rule down a second time, on
 * purpose, from the old router's answer.
 *
 * One documented difference: a call that names no task was never given
 * NVIDIA or Foundry (placement answered 'off' for no feature); the resolver
 * keeps the trial tier off it (a policy lock) and lets Foundry, a paid
 * provider, serve it. ai-call-sites.test.js keeps every production call site
 * naming a task, so no production call is one.
 */
import { describe, it, expect } from 'vitest';
import {
  applyFeaturePlacement,
  applyFeatureRoute,
  configuredModelFor,
  normalizeRouting,
  resolveProviderOrder,
  routeFor,
} from './ai-config.js';
import { migrateSelection } from './migrate-selection.js';
import { selectChain } from './select.js';
import { seedModelsFor } from './model-catalog.js';
import { enrichmentFor } from './model-enrichment.js';
import { DEFAULT_PROVIDER_ORDER } from './provider-order.js';
import { AI_TASKS, TASK_NAMES, isMediaTask } from './tasks.js';

// Second Brain is new after this historical migration fixture. Its private
// provider lock is tested by select.test.js. The media tasks had no old chain: they are
// held by select.test.js and migrate-selection.test.js, not by this contract.
// brainAssistant and deepReview are `only` one provider by product rule and
// were added after the 2026-10-04 documents, so there is no "before" chain
// for them to keep (ADR 0051 for deepReview). documentScan (2026-12-24) is
// the same: Foundry only, and newer than the fixture. documentNotes
// (2026-12-24) is locked to the Claude API and Foundry, in that order, and is
// newer than the fixture too.
const AFTER_THE_FIXTURE = ['brainAssistant', 'deepReview', 'documentScan', 'documentNotes', 'draftWriter'];
const CHAT_TASKS = TASK_NAMES.filter(
  (task) => !isMediaTask(AI_TASKS[task]) && !AFTER_THE_FIXTURE.includes(task)
);
import {
  FEATURES,
  PROVIDERS,
  ROUTING_V1,
  ROUTING_V1_WITH_ROUTE,
  WITH_SEED_PINS,
} from './fixtures/selection-2026-10-04.js';

/** Every router default `live` for every provider, as a refreshed catalogue has them. */
function liveCatalogue() {
  const providers = {};
  for (const provider of DEFAULT_PROVIDER_ORDER) {
    const models = {};
    for (const id of seedModelsFor(provider)) {
      models[id] = { id, status: 'live', hidden: false, ...enrichmentFor(id), unpriced: false };
    }
    providers[provider] = { stale: false, seeded: false, models };
  }
  return { providers };
}

/** The chain the router produced before this slice, for one task. */
function before({ providers, features, routing }, keyed, task) {
  const resolved = resolveProviderOrder(providers, keyed);
  const placed = applyFeaturePlacement(resolved.order, features, task);
  const route = routeFor(normalizeRouting(routing), task);
  return applyFeatureRoute(placed.order, route).chain.map(({ provider, model }) => ({
    provider,
    model: model || configuredModelFor(providers, provider),
  }));
}

/** The old chain with the change to Claude applied (header). */
function changed(docs, keyed, task) {
  const old = before(docs, keyed, task);
  const { order: enabled } = resolveProviderOrder(docs.providers, keyed);
  const { defaultChain, only, public: isPublic } = AI_TASKS[task];
  // Only a step a v1 route or a placement named had a model for this task.
  const chosen = migrateSelection(docs).tasks[task].chain;
  const lead = defaultChain
    .filter(({ provider }) => enabled.includes(provider))
    .map(({ provider, model }) => ({
      provider,
      model: chosen.find((step) => step.provider === provider)?.model || model,
    }));
  const behind = only || isPublic
    ? []
    : old.filter(({ provider }) => provider !== 'gemini' && !lead.some((step) => step.provider === provider));
  return [...lead, ...behind].map(({ provider, model }) => ({ provider, model: SUCCESSOR[model] || model }));
}
const SUCCESSOR = { 'claude-sonnet-4-6': 'claude-sonnet-5-6', 'claude-haiku-4-5': 'claude-haiku-5-5' };

/** The chain the resolver produces on the migrated document, for one task. */
function after(docs, keyed, task, catalog = liveCatalogue()) {
  const { order: enabled } = resolveProviderOrder(docs.providers, keyed);
  return selectChain({
    task,
    selection: migrateSelection(docs),
    catalog,
    availability: { keyed, enabled },
  }).chain.map(({ provider, model }) => ({ provider, model }));
}

const KEY_SETS = {
  'every provider keyed': DEFAULT_PROVIDER_ORDER,
  'the three original keys only': ['gemini', 'openai', 'anthropic'],
  'NVIDIA and Foundry only': ['nvidia', 'foundry'],
  'Foundry and Gemini': ['foundry', 'gemini'],
};

const DOCS = {
  'no routes, no pins (the owner\'s order of 2026-10-04)': {
    providers: PROVIDERS,
    features: FEATURES,
    routing: ROUTING_V1,
  },
  'no routes, the seed\'s pins': { providers: WITH_SEED_PINS, features: FEATURES, routing: ROUTING_V1 },
  'two routes, no pins': { providers: PROVIDERS, features: FEATURES, routing: ROUTING_V1_WITH_ROUTE },
  'two routes, the seed\'s pins': {
    providers: WITH_SEED_PINS,
    features: FEATURES,
    routing: ROUTING_V1_WITH_ROUTE,
  },
  'Claude switched off, as the ADR\'s context lists it': {
    providers: PROVIDERS.map((c) => (c.id === 'anthropic' ? { ...c, enabled: false } : c)),
    features: FEATURES,
    routing: ROUTING_V1,
  },
};

describe('the resolver returns the old chain with Claude put first, for every task', () => {
  for (const [docsLabel, docs] of Object.entries(DOCS)) {
    for (const [keysLabel, keyed] of Object.entries(KEY_SETS)) {
      it(`${docsLabel}; ${keysLabel}`, () => {
        for (const task of CHAT_TASKS) {
          expect(after(docs, keyed, task), task).toEqual(changed(docs, keyed, task));
        }
      });
    }
  }

  it('written out: Claude first, Foundry second, and a closed list where visitors are served', () => {
    const docs = DOCS['no routes, no pins (the owner\'s order of 2026-10-04)'];
    const chain = (task) => after(docs, DEFAULT_PROVIDER_ORDER, task).map((s) => s.provider);
    expect(chain('forgeDrafting')).toEqual(['anthropic', 'foundry', 'nvidia', 'openai']);
    expect(chain('altText')).toEqual(['anthropic', 'foundry', 'openai']);
    expect(chain('pricingExplain')).toEqual(['anthropic', 'openai']);
    expect(chain('landingZoneExplain')).toEqual(['anthropic', 'openai']);
    expect(chain('sourceGrounding')).toEqual(['anthropic']);
    // A model the owner had picked in a v1 route stays; Gemini in it goes.
    expect(after(DOCS['two routes, no pins'], DEFAULT_PROVIDER_ORDER, 'forgeDrafting')).toEqual([
      { provider: 'anthropic', model: 'claude-opus-4-6' },
      { provider: 'foundry', model: 'gpt-5-mini' },
      { provider: 'nvidia', model: null },
      { provider: 'openai', model: null },
    ]);
  });

  it('holds before the first catalogue refresh too, when every default is still unknown', () => {
    const docs = DOCS['no routes, the seed\'s pins'];
    const unknown = liveCatalogue();
    for (const entry of Object.values(unknown.providers)) {
      for (const model of Object.values(entry.models)) model.status = 'unknown';
    }
    for (const task of CHAT_TASKS) {
      expect(after(docs, DEFAULT_PROVIDER_ORDER, task, unknown), task).toEqual(
        changed(docs, DEFAULT_PROVIDER_ORDER, task)
      );
      expect(after(docs, DEFAULT_PROVIDER_ORDER, task, null), task).toEqual(
        changed(docs, DEFAULT_PROVIDER_ORDER, task)
      );
    }
  });

  it('documented difference: a call that names no task may use Foundry, never the trial tier', () => {
    const docs = DOCS['no routes, no pins (the owner\'s order of 2026-10-04)'];
    expect(before(docs, DEFAULT_PROVIDER_ORDER, null).map((s) => s.provider)).toEqual([
      'gemini',
      'openai',
      'anthropic',
    ]);
    expect(after(docs, DEFAULT_PROVIDER_ORDER, null).map((s) => s.provider)).toEqual([
      'anthropic',
      'foundry',
      'openai',
    ]);
  });
});
