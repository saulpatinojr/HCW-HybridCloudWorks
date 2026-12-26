/**
 * The resolver (ADR 0034 §3, #858): precedence, rule 5's filters, the policy
 * locks in both directions, and what a chain says about itself.
 */
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PRIORITY,
  GROUNDING_PROVIDERS,
  SELECTION_SOURCES,
  TRIAL_TIER_PROVIDERS,
  UNDECLARED_TASK,
  selectChain,
} from './select.js';
import { defaultSelection } from './migrate-selection.js';
import { AI_TASKS, PUBLIC_TASKS, TASK_NAMES } from './tasks.js';
import { AUTOMATIC_PROVIDER_ORDER, DEFAULT_PROVIDER_ORDER, KNOWN_PROVIDERS } from './provider-order.js';
import { RECOMMENDED_BY_MODALITY, recommendedModelFor } from './provider-recommendations.js';
import { seedModelsFor } from './model-catalog.js';
import { enrichmentFor } from './model-enrichment.js';

const ALL = [...DEFAULT_PROVIDER_ORDER];
const everything = { keyed: ALL, enabled: ALL };
/** The providers a call may meet with nothing saved: every one but Gemini, which is used only when named. */
const TEXT = [...AUTOMATIC_PROVIDER_ORDER];

/** A catalogue where every router default is `live`, with per-model overrides. */
function catalogue(overrides = {}, providerOverrides = {}) {
  const providers = {};
  for (const provider of ALL) {
    const models = {};
    for (const id of seedModelsFor(provider)) {
      models[id] = {
        id,
        status: 'live',
        hidden: false,
        ...enrichmentFor(id),
        unpriced: false,
        ...(overrides[`${provider}/${id}`] || {}),
      };
    }
    providers[provider] = { stale: false, seeded: false, models, ...(providerOverrides[provider] || {}) };
  }
  return { providers };
}

const steps = (chain) => chain.map((c) => `${c.provider}:${c.model ?? '-'}`);
const providersOf = (chain) => chain.map((c) => c.provider);

describe('Second Brain private provider policy', () => {
  it.each(['brainAssistant', 'draftWriter', 'documentScan'])('%s stays on Microsoft Foundry whatever is saved', (task) => {
    const chain = ALL.map((provider) => ({ provider, model: null }));
    const entries = [
      { mode: 'global' },
      { mode: 'recommended' },
      { mode: 'custom', chain, thenGlobal: true },
      { mode: 'custom', chain: [{ provider: 'anthropic', model: 'claude-sonnet-5-6' }], thenGlobal: true },
      { mode: 'global', exclude: ['foundry'] },
      undefined,
    ];
    const withoutFoundry = ALL.filter((provider) => provider !== 'foundry');
    for (const entry of entries) {
      const selection = doc(ALL, entry ? { [task]: entry } : {});
      const served = selectChain({ task, selection, catalog: catalogue(), availability: everything }).chain;
      expect(served.every(({ provider }) => provider === 'foundry'), JSON.stringify(entry)).toBe(true);
      const off = { keyed: withoutFoundry, enabled: withoutFoundry };
      expect(selectChain({ task, selection, catalog: catalogue(), availability: off }).chain, JSON.stringify(entry)).toEqual([]);
    }
  });

  it('uses Foundry alone even when a custom chain and global fallback include every provider', () => {
    const selection = doc(ALL, { brainAssistant: { mode: 'custom', chain: ALL.map((provider) => ({ provider, model: null })), thenGlobal: true } });
    const result = selectChain({ task: 'brainAssistant', selection, catalog: catalogue(), availability: everything });
    expect(providersOf(result.chain)).toEqual(['foundry']);
    const unavailable = selectChain({ task: 'brainAssistant', selection, catalog: catalogue(), availability: { keyed: ALL.filter((p) => p !== 'foundry'), enabled: ALL } });
    expect(unavailable.chain).toEqual([]);
  });
});

const doc = (global, tasks = {}) => ({
  version: 2,
  global: { priority: global.map((p) => (typeof p === 'string' ? { provider: p, model: null } : p)) },
  // A task with an order of its own follows the list only when it is told to.
  tasks: { ...Object.fromEntries(TASK_NAMES.map((id) => [id, { mode: 'global' }])), ...tasks },
});

describe('the default: no document', () => {
  it('a call that names no task walks the default order, one entry per provider, without the trial tier', () => {
    const { mode, chain, flags } = selectChain({
      task: null,
      selection: null,
      catalog: catalogue(),
      availability: everything,
    });
    expect(mode).toBe('global');
    expect(providersOf(chain)).toEqual(['anthropic', 'foundry', 'openai']);
    expect(chain.every((c) => c.model === null && c.selection === 'global')).toBe(true);
    // A null model is judged on the provider's modality recommendation.
    expect(chain.map((c) => c.modalityModel)).toEqual(providersOf(chain).map((p) => recommendedModelFor(p, 'text').model));
    expect(chain[0].why).toMatch(/Priority 1/);
    expect(chain[0].why).toMatch(/the provider's default for the call's purpose/);
    expect(flags).toEqual([]);
  });

  it('a content task starts with Claude and then Foundry, on the models it ships with', () => {
    const { mode, chain } = selectChain({ task: 'forgeDrafting', selection: null, catalog: catalogue(), availability: everything });
    expect(mode).toBe('custom');
    expect(steps(chain).slice(0, 2)).toEqual(['anthropic:claude-sonnet-5-6', 'foundry:gpt-5-mini']);
  });

  it('Gemini is never used by itself: no task reaches it until the owner names it', () => {
    for (const task of [null, ...TASK_NAMES]) {
      for (const selection of [null, defaultSelection(), doc([])]) {
        const { chain } = selectChain({ task, selection, catalog: catalogue(), availability: everything });
        expect(providersOf(chain), String(task)).not.toContain('gemini');
      }
    }
  });

  it('Gemini writes where the owner names it, in one task or in the Priority list', () => {
    const chosen = { mode: 'custom', chain: [{ provider: 'gemini', model: 'gemini-3.6-flash' }], thenGlobal: true };
    const one = selectChain({ task: 'forgeDrafting', selection: doc(['anthropic'], { forgeDrafting: chosen }), catalog: catalogue(), availability: everything });
    expect(steps(one.chain)).toEqual(['gemini:gemini-3.6-flash', 'anthropic:-']);
    const listed = selectChain({ task: 'telegram', selection: doc(['anthropic', 'gemini'], { telegram: { mode: 'global' } }), catalog: catalogue(), availability: everything });
    expect(providersOf(listed.chain)).toEqual(['anthropic', 'gemini']);
  });

  it('no choice brings Gemini to web research or the private tools', () => {
    const chosen = { mode: 'custom', chain: [{ provider: 'gemini', model: 'gemini-3.6-flash' }], thenGlobal: true };
    const closed = ['sourceGrounding', 'deepReviewSources', 'brainAssistant', 'draftWriter', 'documentScan'];
    for (const task of closed) {
      const { chain } = selectChain({ task, selection: doc(['gemini'], { [task]: chosen }), catalog: catalogue(), availability: everything });
      expect(providersOf(chain), task).not.toContain('gemini');
    }
  });

  it('DEFAULT_PRIORITY is the automatic order and a document with an empty list reads as it, flagged', () => {
    expect(DEFAULT_PRIORITY.map((s) => s.provider)).toEqual(AUTOMATIC_PROVIDER_ORDER);
    const { chain, flags } = selectChain({
      task: 'telegram',
      selection: doc([]),
      catalog: catalogue(),
      availability: everything,
    });
    expect(providersOf(chain)).toEqual(TEXT);
    expect(flags).toEqual(['the Priority list is empty; using the default provider order']);
  });

  it('works with no catalogue at all: every model is judged by the code table and allowed with a note', () => {
    const { chain } = selectChain({
      task: 'inspector',
      selection: doc([{ provider: 'anthropic', model: 'claude-sonnet-9' }, 'openai']),
      catalog: null,
      availability: everything,
    });
    expect(steps(chain)).toEqual(['anthropic:claude-sonnet-9', 'openai:-']);
    expect(chain[0].why).toMatch(/not in the catalogue yet/);
    expect(chain[1].why).toMatch(/not in the catalogue yet/);
  });
});

describe('rule 5 — every candidate, whatever named it', () => {
  it('a provider with no key is never in the chain, from the list or a chain, and says so', () => {
    const availability = { keyed: ['foundry'], enabled: ['foundry'] };
    const fromList = selectChain({
      task: 'telegram',
      selection: doc(['anthropic', 'foundry']),
      catalog: catalogue(),
      availability,
    });
    expect(providersOf(fromList.chain)).toEqual(['foundry']);
    expect(fromList.rejected).toEqual([
      {
        provider: 'anthropic',
        model: null,
        selection: 'global',
        code: 'no-key',
        why: 'not available: anthropic holds no key',
      },
    ]);
    const fromChain = selectChain({
      task: 'telegram',
      selection: doc(['foundry'], {
        telegram: { mode: 'custom', chain: [{ provider: 'openai', model: 'gpt-5-mini' }], thenGlobal: true },
      }),
      catalog: catalogue(),
      availability,
    });
    expect(providersOf(fromChain.chain)).toEqual(['foundry']);
    expect(fromChain.rejected[0]).toMatchObject({ provider: 'openai', selection: 'custom', code: 'no-key' });
  });

  it('a provider switched off on its card is rejected as disabled', () => {
    const { chain, rejected } = selectChain({
      task: 'telegram',
      selection: doc(['openai', 'foundry']),
      catalog: catalogue(),
      availability: { keyed: ALL, enabled: ['foundry'] },
    });
    expect(providersOf(chain)).toEqual(['foundry']);
    expect(rejected).toEqual([
      {
        provider: 'openai',
        model: null,
        selection: 'global',
        code: 'disabled',
        why: 'not available: openai is switched off in the admin portal',
      },
    ]);
  });

  it('a provider turned away for its own sake is judged once; a model-level rejection leaves a later step its chance', () => {
    const { chain, rejected } = selectChain({
      task: 'telegram',
      selection: doc(['foundry', 'openai'], {
        telegram: {
          mode: 'custom',
          chain: [{ provider: 'foundry', model: null }, { provider: 'openai', model: 'gpt-5-mini' }],
          thenGlobal: true,
        },
      }),
      catalog: catalogue({ 'openai/gpt-5-mini': { status: 'retired' } }),
      availability: { keyed: ['openai'], enabled: ['openai'] },
    });
    expect(steps(chain)).toEqual(['openai:-']);
    expect(rejected.map((r) => [r.provider, r.selection, r.code])).toEqual([
      ['foundry', 'custom', 'no-key'],
      ['openai', 'custom', 'retired'],
    ]);
  });

  it("a task's exclude list turns a provider away whatever the mode", () => {
    for (const mode of ['global', 'custom', 'recommended']) {
      const tasks = {
        forgeDrafting: {
          mode,
          exclude: ['foundry'],
          ...(mode === 'custom' ? { chain: [{ provider: 'foundry', model: null }], thenGlobal: true } : {}),
        },
      };
      const { chain, rejected } = selectChain({
        task: 'forgeDrafting',
        selection: doc(['foundry', 'openai'], tasks),
        catalog: catalogue(),
        availability: everything,
      });
      // Recommended leads with the task's own model, which is Claude's.
      expect(providersOf(chain), mode).toEqual(mode === 'recommended' ? ['anthropic', 'openai'] : ['openai']);
      expect(rejected.some((r) => r.provider === 'foundry' && r.code === 'excluded'), mode).toBe(true);
    }
  });

  it('a retired model is turned away; an unknown one and a stale list are allowed with a note', () => {
    const catalog = catalogue(
      {
        'foundry/gpt-5-nano': { status: 'retired' },
        'openai/gpt-5-nano': { status: 'unknown' },
      },
      { anthropic: { stale: true } }
    );
    const { chain, rejected } = selectChain({
      task: 'telegram',
      selection: doc(['foundry', 'openai', 'anthropic']),
      catalog,
      availability: everything,
    });
    expect(providersOf(chain)).toEqual(['openai', 'anthropic']);
    expect(rejected[0]).toMatchObject({ provider: 'foundry', code: 'retired' });
    expect(chain[0].why).toMatch(/has not been confirmed by a catalogue refresh yet/);
  });

  it('a model must carry the task\'s needs: a vision task skips a provider whose text model cannot read images', () => {
    const { chain, rejected } = selectChain({
      task: 'altText',
      selection: doc(['nvidia', 'openai', { provider: 'anthropic', model: 'claude-haiku-5-5' }]),
      catalog: catalogue({ 'anthropic/claude-haiku-5-5': { capabilities: ['text', 'json'] } }),
      availability: everything,
    });
    expect(providersOf(chain)).toEqual(['openai']);
    // No vision recommendation for the trial tier at all; a named model that lacks it.
    expect(rejected).toEqual([
      expect.objectContaining({ provider: 'nvidia', code: 'no-model' }),
      expect.objectContaining({
        provider: 'anthropic',
        code: 'capability',
        why: 'not eligible: claude-haiku-5-5 on anthropic does not carry vision',
      }),
    ]);
  });

  it('a named model wins over the modality recommendation and is judged as itself', () => {
    const { chain } = selectChain({
      task: 'inspector',
      selection: doc([{ provider: 'foundry', model: 'gpt-5-nano' }]),
      catalog: catalogue(),
      availability: everything,
    });
    expect(chain[0]).toMatchObject({ provider: 'foundry', model: 'gpt-5-nano', modalityModel: 'gpt-5-nano' });
    expect(chain[0].why).toBe('Priority 1 · model gpt-5-nano');
  });
});

describe('the policy locks, in both directions (ADR 0034 §6)', () => {
  const nvidiaFirst = ['nvidia', 'openai', 'anthropic', 'foundry'];

  it('names the trial tier and the grounding provider', () => {
    expect(TRIAL_TIER_PROVIDERS).toEqual(['nvidia']);
    expect(GROUNDING_PROVIDERS).toEqual(['anthropic']);
    expect(PUBLIC_TASKS).toEqual(['pricingExplain', 'landingZoneExplain']);
  });

  it('a public task cannot be given the trial tier by the Priority list', () => {
    for (const task of PUBLIC_TASKS) {
      const { chain, rejected } = selectChain({
        task,
        selection: doc(nvidiaFirst),
        catalog: catalogue(),
        availability: everything,
      });
      expect(providersOf(chain), task).not.toContain('nvidia');
      expect(chain[0].provider, task).toBe('openai');
      expect(rejected, task).toContainEqual({
        provider: 'nvidia',
        model: null,
        selection: 'global',
        code: 'policy',
        why: 'not eligible: trial tier on a public route',
      });
    }
  });

  it('nor by a custom chain, even one that does not fall through to the list', () => {
    for (const task of PUBLIC_TASKS) {
      const { mode, chain, rejected, flags } = selectChain({
        task,
        selection: doc(['openai'], {
          [task]: { mode: 'custom', chain: [{ provider: 'nvidia', model: 'z-ai/glm-5.3' }], thenGlobal: false },
        }),
        catalog: catalogue(),
        availability: everything,
      });
      expect(providersOf(chain), task).toEqual(['openai']);
      expect(mode, task).toBe('global');
      expect(rejected[0], task).toMatchObject({ provider: 'nvidia', selection: 'custom', code: 'policy' });
      expect(flags[0], task).toMatch(/no entry of the custom chain is eligible/);
    }
  });

  it('nor by a recommendation that pointed at it', () => {
    for (const id of PUBLIC_TASKS) {
      const task = { id, ...AI_TASKS[id], recommended: { provider: 'nvidia', model: 'z-ai/glm-5.3', reason: 'free' } };
      const { mode, chain, rejected, flags } = selectChain({
        task,
        selection: doc(['openai'], { [id]: { mode: 'recommended' } }),
        catalog: catalogue(),
        availability: everything,
      });
      expect(providersOf(chain), id).toEqual(['openai']);
      expect(mode, id).toBe('global');
      expect(rejected[0], id).toMatchObject({ provider: 'nvidia', selection: 'recommended', code: 'policy' });
      expect(flags[0], id).toMatch(/the recommended model is not eligible/);
    }
  });

  it('a public task cannot be given Foundry, by the list, a custom chain or a recommendation (ADR 0055)', () => {
    const entries = [
      undefined,
      { mode: 'custom', chain: [{ provider: 'foundry', model: 'gpt-5-mini' }], thenGlobal: false },
      { mode: 'recommended' },
    ];
    for (const id of PUBLIC_TASKS) {
      for (const entry of entries) {
        const task = { id, ...AI_TASKS[id], recommended: { provider: 'foundry', model: 'gpt-5-mini', reason: 'x' } };
        const { chain, rejected } = selectChain({
          task,
          selection: doc(['foundry', 'openai'], entry ? { [id]: entry } : {}),
          catalog: catalogue(),
          availability: everything,
        });
        expect(providersOf(chain), JSON.stringify([id, entry])).not.toContain('foundry');
        expect(providersOf(chain), JSON.stringify([id, entry])).toContain('openai');
        expect(rejected, JSON.stringify([id, entry])).toContainEqual(
          expect.objectContaining({ provider: 'foundry', code: 'policy', why: 'not eligible: Microsoft Foundry does not serve public pages' })
        );
      }
    }
  });

  it('nor by a call that names no task, or an unknown one', () => {
    for (const task of [null, undefined, 'notATask']) {
      const { chain, rejected } = selectChain({
        task,
        selection: doc(nvidiaFirst),
        catalog: catalogue(),
        availability: everything,
      });
      expect(providersOf(chain), String(task)).toEqual(['openai', 'anthropic', 'foundry']);
      expect(rejected[0], String(task)).toMatchObject({ provider: 'nvidia', code: 'policy' });
    }
    expect(UNDECLARED_TASK.public).toBe(true);
  });

  it('the other direction: the trial tier does serve every non-public task, placed wherever the list puts it', () => {
    for (const task of TASK_NAMES.filter((id) => !AI_TASKS[id].public)) {
      const { chain, rejected } = selectChain({
        task,
        selection: doc(nvidiaFirst),
        catalog: catalogue(),
        availability: everything,
      });
      const { needs } = AI_TASKS[task];
      // A task locked to named providers that do not include the trial tier:
      // a text one, and documentScan and documentNotes, which also read a picture.
      const lockedAway = AI_TASKS[task].only && !AI_TASKS[task].only.includes('nvidia');
      const readsPictures = ['documentScan', 'documentNotes'].includes(task);
      if (lockedAway && (readsPictures || !needs.some((n) => !['text', 'json'].includes(n)))) {
        expect(providersOf(chain), task).not.toContain('nvidia');
        expect(chain.every((step) => AI_TASKS[task].only.includes(step.provider)), task).toBe(true);
      } else if (needs.includes('grounding')) {
        // The other lock, not the trial-tier one.
        expect(rejected.find((r) => r.provider === 'nvidia')?.why, task).toBe(
          'not eligible: only Claude searches the web and reads pages'
        );
      } else if (needs.some((n) => !['text', 'json'].includes(n))) {
        expect(providersOf(chain), task).not.toContain('nvidia');
        expect(rejected.find((r) => r.provider === 'nvidia')?.code, task).not.toBe('policy');
      } else {
        expect(chain[0].provider, task).toBe('nvidia');
      }
    }
  });

  it('only Claude reads the web: every other provider is turned away for the grounded tasks, and Claude serves', () => {
    for (const task of ['sourceGrounding', 'deepReviewSources']) {
      const { chain, rejected } = selectChain({
        task,
        selection: doc(['foundry', 'openai', 'nvidia', 'gemini', 'anthropic'], {
          [task]: { mode: 'custom', chain: [{ provider: 'foundry', model: 'gpt-5-mini' }], thenGlobal: true },
        }),
        catalog: catalogue(),
        availability: everything,
      });
      expect(providersOf(chain), task).toEqual(['anthropic']);
      expect(rejected.map((r) => r.provider), task).toEqual(['foundry', 'openai', 'nvidia', 'gemini']);
      for (const r of rejected) expect(r, task).toMatchObject({ code: 'policy' });
    }
  });

  it('a catalogue list made before Claude read the web does not stop the source checks', () => {
    const { chain } = selectChain({
      task: 'deepReviewSources',
      selection: null,
      catalog: catalogue({ 'anthropic/claude-sonnet-5-6': { capabilities: ['text', 'json', 'vision'] } }),
      availability: everything,
    });
    expect(steps(chain)).toEqual(['anthropic:claude-sonnet-5-6']);
    // An older model that cannot is still turned away.
    const old = selectChain({
      task: 'deepReviewSources',
      selection: doc([], { deepReviewSources: { mode: 'custom', chain: [{ provider: 'anthropic', model: 'claude-haiku-4-5' }], thenGlobal: false } }),
      catalog: catalogue({ 'anthropic/claude-haiku-4-5': { capabilities: ['text', 'json', 'vision'] } }),
      availability: everything,
    });
    expect(old.rejected[0]).toMatchObject({ provider: 'anthropic', code: 'capability' });
  });

  it('the private tasks are served by Foundry alone, whatever is stored and in every mode', () => {
    const everyone = [...KNOWN_PROVIDERS].map((provider) => ({ provider, model: null }));
    for (const task of ['brainAssistant', 'draftWriter', 'documentScan']) {
      for (const entry of [
        { mode: 'global' },
        { mode: 'recommended' },
        { mode: 'custom', chain: everyone, thenGlobal: true },
        { mode: 'custom', chain: [{ provider: 'anthropic', model: 'claude-sonnet-5-6' }], thenGlobal: true },
      ]) {
        for (const claudeFirst of [undefined, '2026-12-26']) {
          const { chain } = selectChain({
            task,
            selection: { ...doc(ALL, { [task]: entry }), claudeFirst },
            catalog: catalogue(),
            availability: everything,
          });
          expect(new Set(providersOf(chain)), `${task} ${entry.mode}`).toEqual(new Set(['foundry']));
        }
        const without = selectChain({
          task,
          selection: doc(ALL, { [task]: entry }),
          catalog: catalogue(),
          availability: { keyed: TEXT.filter((p) => p !== 'foundry'), enabled: ALL },
        });
        expect(without.chain, `${task} ${entry.mode}, Foundry missing`).toEqual([]);
      }
    }
  });

  it('a document cannot enable a provider that holds no key, in any mode', () => {
    const availability = { keyed: ['openai'], enabled: ['openai'] };
    const named = (mode) => ({
      mode,
      ...(mode === 'custom' ? { chain: [{ provider: 'foundry', model: 'gpt-5-mini' }], thenGlobal: true } : {}),
    });
    for (const mode of ['global', 'custom', 'recommended']) {
      const { chain, rejected } = selectChain({
        task: 'forgeDrafting',
        selection: doc(['foundry', 'openai'], { forgeDrafting: named(mode) }),
        catalog: catalogue(),
        availability,
      });
      expect(providersOf(chain), mode).toEqual(['openai']);
      expect(rejected.every((r) => ['foundry', 'anthropic'].includes(r.provider) && r.code === 'no-key'), mode).toBe(true);
    }
  });
});

describe('precedence (ADR 0034 §3)', () => {
  it('1. an explicit model from the call site is carried by every candidate, recorded as explicit', () => {
    const { chain } = selectChain({
      task: 'forgeDrafting',
      selection: doc(['foundry', 'openai'], { forgeDrafting: { mode: 'recommended' } }),
      catalog: catalogue(),
      availability: everything,
      explicitModel: 'gpt-5-nano',
    });
    expect(chain.map((c) => [c.provider, c.model, c.selection])).toEqual([
      ['foundry', 'gpt-5-nano', 'explicit'],
      ['openai', 'gpt-5-nano', 'explicit'],
    ]);
    expect(chain[0].why).toMatch(/explicit model from the call site/);
  });

  it('1. an explicit model is still held to rule 5: retired is turned away, and settles the provider', () => {
    const { chain, rejected } = selectChain({
      task: 'telegram',
      selection: doc(['anthropic', 'openai'], {
        telegram: { mode: 'custom', chain: [{ provider: 'anthropic', model: null }], thenGlobal: true },
      }),
      catalog: catalogue({ 'anthropic/claude-sonnet-5-6': { status: 'retired' } }),
      availability: everything,
      explicitModel: 'claude-sonnet-5-6',
    });
    expect(chain.map((c) => [c.provider, c.model, c.selection])).toEqual([['openai', 'claude-sonnet-5-6', 'explicit']]);
    expect(rejected).toEqual([
      {
        provider: 'anthropic',
        model: 'claude-sonnet-5-6',
        selection: 'custom',
        code: 'retired',
        why: 'not eligible: claude-sonnet-5-6 is retired on anthropic',
      },
    ]);
  });

  it('1. an explicit model that does not carry the task\'s needs is turned away', () => {
    const { chain, rejected } = selectChain({
      task: 'altText',
      selection: doc(['anthropic', 'openai']),
      catalog: catalogue({ 'anthropic/claude-haiku-5-5': { capabilities: ['text', 'json'] } }),
      availability: everything,
      explicitModel: 'claude-haiku-5-5',
    });
    expect(chain.map((c) => c.provider)).toEqual(['openai']);
    expect(rejected[0]).toMatchObject({
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      code: 'capability',
      why: 'not eligible: claude-haiku-5-5 on anthropic does not carry vision',
    });
  });

  it('1. an explicit model the catalogue does not list is accepted, with the note', () => {
    const { chain, rejected } = selectChain({
      task: 'telegram',
      selection: doc(['foundry']),
      catalog: catalogue(),
      availability: everything,
      explicitModel: 'gpt-5.4-nano',
    });
    expect(rejected).toEqual([]);
    expect(chain[0]).toMatchObject({ provider: 'foundry', model: 'gpt-5.4-nano', selection: 'explicit' });
    expect(chain[0].why).toBe(
      'explicit model from the call site; Priority 1 · gpt-5.4-nano on foundry is not in the catalogue yet; allowed until a refresh says otherwise'
    );
  });

  it('2. recommended: the registry model leads when live, priced, keyed, enabled and able; the list follows', () => {
    const { mode, chain, flags } = selectChain({
      task: 'forgeDrafting',
      selection: doc(['openai', 'foundry'], { forgeDrafting: { mode: 'recommended' } }),
      catalog: catalogue(),
      availability: everything,
    });
    expect(mode).toBe('recommended');
    expect(steps(chain)).toEqual(['anthropic:claude-sonnet-5-6', 'openai:-', 'foundry:-']);
    expect(chain[0].selection).toBe('recommended');
    expect(chain[0].why).toMatch(/^recommended for this task: /);
    expect(chain[1].selection).toBe('global');
    expect(flags).toEqual([]);
  });

  it.each([
    ['not yet confirmed (unknown)', { status: 'unknown' }, /is unknown in the catalogue/],
    ['retired', { status: 'retired' }, /is retired on anthropic/],
    ['unpriced', { unpriced: true }, /is unpriced/],
    ['missing a need', { capabilities: ['text'] }, /does not carry json/],
  ])('2. a recommendation that is %s falls through to the list, flagged', (_label, override, why) => {
    const { mode, chain, rejected, flags } = selectChain({
      task: 'inspector',
      selection: doc(['openai', 'foundry'], { inspector: { mode: 'recommended' } }),
      catalog: catalogue({ 'anthropic/claude-sonnet-5-6': override }),
      availability: everything,
    });
    expect(mode).toBe('global');
    expect(chain[0].provider).toBe('openai');
    expect(rejected[0]).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-6', selection: 'recommended' });
    expect(rejected[0].why).toMatch(why);
    expect(flags[0]).toMatch(/the recommended model is not eligible/);
  });

  it('2. a recommendation whose provider list is stale still leads, with a note', () => {
    const { chain } = selectChain({
      task: 'forgeDrafting',
      selection: doc(['openai'], { forgeDrafting: { mode: 'recommended' } }),
      catalog: catalogue({}, { anthropic: { stale: true } }),
      availability: everything,
    });
    expect(chain[0]).toMatchObject({ provider: 'anthropic', selection: 'recommended' });
    expect(chain[0].why).toMatch(/catalogue list is stale/);
  });

  it('2. a recommendation that is not in the catalogue at all does not lead', () => {
    const { chain, rejected } = selectChain({
      task: 'forgeDrafting',
      selection: doc(['openai'], { forgeDrafting: { mode: 'recommended' } }),
      catalog: { providers: {} },
      availability: everything,
    });
    expect(chain[0].provider).toBe('openai');
    expect(rejected[0]).toMatchObject({ code: 'not-listed' });
  });

  it('3. custom: the chain in order, then the list without repeating a provider', () => {
    const { mode, chain } = selectChain({
      task: 'forgeDrafting',
      selection: doc(['nvidia', 'openai', 'foundry'], {
        forgeDrafting: {
          mode: 'custom',
          chain: [{ provider: 'foundry', model: 'gpt-5-nano' }, { provider: 'anthropic', model: null }],
          thenGlobal: true,
        },
      }),
      catalog: catalogue(),
      availability: everything,
    });
    expect(mode).toBe('custom');
    expect(steps(chain)).toEqual(['foundry:gpt-5-nano', 'anthropic:-', 'nvidia:-', 'openai:-']);
    expect(chain.map((c) => c.selection)).toEqual(['custom', 'custom', 'global', 'global']);
    expect(chain[0].why).toBe('custom chain, step 1 · model gpt-5-nano');
  });

  it('3. custom with thenGlobal off stops at the chain', () => {
    const { chain } = selectChain({
      task: 'forgeDrafting',
      selection: doc(['nvidia', 'openai'], {
        forgeDrafting: { mode: 'custom', chain: [{ provider: 'anthropic', model: null }], thenGlobal: false },
      }),
      catalog: catalogue(),
      availability: everything,
    });
    expect(providersOf(chain)).toEqual(['anthropic']);
  });

  it('4. global: Priority 1 first, with each row\'s model where one is named', () => {
    const { chain } = selectChain({
      task: 'telegram',
      selection: doc([{ provider: 'anthropic', model: 'claude-sonnet-5-6' }, 'foundry', 'openai']),
      catalog: catalogue(),
      availability: everything,
    });
    expect(steps(chain)).toEqual(['anthropic:claude-sonnet-5-6', 'foundry:-', 'openai:-']);
    expect(chain.map((c) => c.why)).toEqual([
      'Priority 1 · model claude-sonnet-5-6',
      "Priority 2 · model: the provider's default for the call's purpose (gpt-5-nano for text)",
      "Priority 3 · model: the provider's default for the call's purpose (gpt-5-nano for text)",
    ]);
  });

  it('the selection sources are the four the usage row may carry', () => {
    expect(SELECTION_SOURCES).toEqual(['explicit', 'recommended', 'custom', 'global']);
  });

  it('every provider in the modality table resolves a null for the modalities it names', () => {
    for (const [provider, table] of Object.entries(RECOMMENDED_BY_MODALITY)) {
      for (const modality of Object.keys(table)) {
        // A media modality needs its own capability, and so does Gemini's text
        // row: it is kept for old records, and no task may use it.
        const needs = ['tts', 'image'].includes(modality) ? [modality] : ['text'];
        if (provider === 'gemini' && needs[0] === 'text') continue;
        const task = { id: null, label: 't', modality, needs, public: false, recommended: null };
        // Every known provider keyed, the media ones included (slice 5).
        const known = { keyed: [...KNOWN_PROVIDERS], enabled: [...KNOWN_PROVIDERS] };
        const { chain } = selectChain({ task, selection: doc([provider]), catalog: null, availability: known });
        expect(chain[0]?.modalityModel, `${provider}/${modality}`).toBe(table[modality].model);
      }
    }
  });
});
