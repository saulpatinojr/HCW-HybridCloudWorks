/**
 * Presets (presets.js) against the resolver (select.js).
 *
 * The promise these hold: a preset is a faster way to make choices the page
 * already offers, never a way round a rule. Whatever a preset says, built-in
 * or saved, every task still resolves to providers its own rules allow, and
 * the task table's locks are the ones it had.
 */
import { describe, it, expect } from 'vitest';
import { AI_TASKS, TASK_NAMES, defaultEntryFor } from './tasks.js';
import { KNOWN_PROVIDERS, providerCarries } from './provider-order.js';
import { GROUNDING_PROVIDERS, TRIAL_TIER_PROVIDERS, selectChain } from './select.js';
import { validateSelection } from './selection.js';
import {
  BUILT_IN_PRESETS,
  MAX_CUSTOM_PRESETS,
  MAX_HISTORY,
  applyPreset,
  cleanChange,
  cleanHistoryRow,
  cleanStoredPreset,
  findPreset,
  nameError,
  orderOf,
  presetFromSelection,
  presetView,
  previewChange,
  restoredSelection,
  sameChoices,
  withHistoryRow,
} from './presets.js';

const EVERYONE = [...KNOWN_PROVIDERS];
const availability = { keyed: EVERYONE, enabled: EVERYONE };
const CONNECTED = TASK_NAMES.filter((task) => !AI_TASKS[task].planned);

/** A document as a fresh site has it: the default Priority list, no task touched. */
const fresh = () => ({
  version: 2,
  global: { priority: ['anthropic', 'foundry', 'openai', 'nvidia'].map((provider) => ({ provider, model: null })) },
  tasks: {},
  updatedAt: 'r1',
});

/** A task's resolved order in one line: `provider:model`, `-` for the provider's own default. */
const orderIn = (task, selection) =>
  selectChain({ task, selection, catalog: null, availability })
    .chain.map((step) => `${step.provider}:${step.model || '-'}`)
    .join(' > ');

/** The providers a task's own rules allow, worked out from the task table and the resolver's locks. */
function allowedFor(task) {
  const def = AI_TASKS[task];
  return EVERYONE.filter((provider) => {
    if (Array.isArray(def.only) && !def.only.includes(provider)) return false;
    if (def.needs.includes('grounding') && !GROUNDING_PROVIDERS.includes(provider)) return false;
    if (def.public && (TRIAL_TIER_PROVIDERS.includes(provider) || provider === 'foundry')) return false;
    return providerCarries(provider, def.needs.filter((need) => need !== 'grounding'));
  });
}

const providersIn = (task, selection) =>
  selectChain({ task, selection, catalog: null, availability }).chain.map((step) => step.provider);

describe('the locks are the ones the task table had', () => {
  it('the tasks held to named providers', () => {
    const only = Object.fromEntries(TASK_NAMES.filter((t) => AI_TASKS[t].only).map((t) => [t, AI_TASKS[t].only]));
    expect(only).toEqual({
      brainAssistant: ['foundry'],
      draftWriter: ['anthropic'],
      documentScan: ['foundry'],
      documentNotes: ['anthropic', 'foundry'],
      deepReview: ['anthropic'],
      deepReviewSources: ['anthropic'],
      sourceGrounding: ['anthropic'],
      listenAndLearnSpeech: ['elevenlabs'],
      podcastVoice: ['elevenlabs'],
      articleVoice: ['elevenlabs'],
      coverArt: ['replicate'],
      manualImages: ['replicate'],
      recordingTranscript: ['plaud'],
    });
  });

  it('the tasks whose backup is asked when the first provider refuses the request', () => {
    expect(TASK_NAMES.filter((t) => AI_TASKS[t].failoverOnRequestRefusal)).toEqual(['documentNotes', 'altText']);
  });
});

describe('the built-in presets', () => {
  it('are three, each with a name and a line about it', () => {
    expect(BUILT_IN_PRESETS.map((p) => p.id)).toEqual(['site-defaults', 'backup-first', 'priority-list']);
    for (const preset of BUILT_IN_PRESETS) {
      expect(presetView(preset)).toMatchObject({ id: preset.id, name: preset.name, builtIn: true });
      expect(preset.about.length).toBeGreaterThan(40);
    }
  });

  // The resolver's own answer for every connected task, with every provider
  // keyed and switched on. `-` is the provider's default model for the call.
  const SONNET = 'anthropic:claude-sonnet-5-6';
  const HAIKU = 'anthropic:claude-haiku-5-5';
  const MINI = 'foundry:gpt-5-mini';
  const NANO = 'openai:gpt-5-nano';
  const LIST = 'anthropic:- > foundry:- > openai:- > nvidia:-';
  // What no preset moves: one provider, by a lock or by what the provider can do.
  const HELD = {
    brainAssistant: 'foundry:-',
    draftWriter: SONNET,
    documentScan: 'foundry:-',
    deepReview: SONNET,
    deepReviewSources: SONNET,
    sourceGrounding: SONNET,
    listenAndLearnSpeech: 'elevenlabs:eleven_v3',
    podcastVoice: 'elevenlabs:eleven_v3',
    articleVoice: 'elevenlabs:eleven_v4',
    coverArt: 'replicate:google/imagen-4-fast',
    manualImages: 'replicate:google/imagen-4-fast',
    // Plaud does this outside the router, so the resolver has nobody to name.
    recordingTranscript: '',
  };
  const SONNET_TASKS = ['inspector', 'critique', 'forgeDrafting', 'forgeGrading', 'voiceCalibration', 'listenAndLearn', 'podcastScript', 'forgeAssist', 'interviewDrafting'];
  const HAIKU_TASKS = ['altText', 'telegram', 'socialCaption', 'coverBrief', 'speakingEstimate'];
  const PUBLIC = ['pricingExplain', 'landingZoneExplain'];
  const each = (tasks, order) => Object.fromEntries(tasks.map((task) => [task, order]));

  const EXPECTED = {
    'site-defaults': {
      ...HELD,
      documentNotes: `${HAIKU} > ${MINI}`,
      ...each(SONNET_TASKS, `${SONNET} > ${MINI}`),
      ...each(HAIKU_TASKS, `${HAIKU} > ${MINI}`),
      ...each(PUBLIC, `${HAIKU} > ${NANO}`),
    },
    'backup-first': {
      ...HELD,
      documentNotes: `${MINI} > ${HAIKU}`,
      ...each(SONNET_TASKS, `${MINI} > ${SONNET}`),
      ...each(HAIKU_TASKS, `${MINI} > ${HAIKU}`),
      ...each(PUBLIC, `${NANO} > ${HAIKU}`),
    },
    'priority-list': {
      ...HELD,
      // Locked to Claude and Microsoft Foundry, so it keeps its own order.
      documentNotes: `${HAIKU} > ${MINI}`,
      ...each(SONNET_TASKS, LIST),
      ...each(HAIKU_TASKS, LIST),
      // It reads a picture, which the trial tier cannot.
      altText: 'anthropic:- > foundry:- > openai:-',
      // Visitors: never the trial tier, never Microsoft Foundry.
      ...each(PUBLIC, 'anthropic:- > openai:-'),
    },
  };

  it.each(BUILT_IN_PRESETS.map((preset) => [preset.id, preset]))('%s: what the resolver answers for every task', (id, preset) => {
    const { next } = applyPreset(preset, fresh());
    const resolved = Object.fromEntries(CONNECTED.map((task) => [task, orderIn(task, next)]));
    expect(resolved).toEqual(EXPECTED[id]);
  });

  it.each(BUILT_IN_PRESETS.map((preset) => [preset.id, preset]))('%s: every task stays on providers its own rules allow', (_id, preset) => {
    const { next } = applyPreset(preset, fresh());
    for (const task of CONNECTED) {
      for (const provider of providersIn(task, next)) expect(allowedFor(task), `${task} via ${provider}`).toContain(provider);
    }
  });

  it.each(BUILT_IN_PRESETS.map((preset) => [preset.id, preset]))('%s: is a document the Tasks tab could have saved', (_id, preset) => {
    const { next } = applyPreset(preset, fresh());
    expect(validateSelection({ ...next, updatedAt: null }, { availability, catalog: null })).toEqual([]);
    // Only the three modes and the fields the page writes.
    for (const entry of Object.values(next.tasks)) {
      expect(['recommended', 'global', 'custom']).toContain(entry.mode);
      expect(Object.keys(entry).filter((key) => !['mode', 'chain', 'thenGlobal', 'exclude'].includes(key))).toEqual([]);
    }
  });

  it('say why a task is left alone, in a word the page puts into a sentence', () => {
    expect(applyPreset(findPreset('backup-first', []), fresh()).kept.deepReview).toEqual({ code: 'one-provider' });
    const { kept } = applyPreset(findPreset('priority-list', []), fresh());
    expect(kept.documentNotes).toEqual({ code: 'locked', only: ['anthropic', 'foundry'] });
    expect(kept.podcastVoice).toEqual({ code: 'media' });
    expect(kept.pageOcr).toEqual({ code: 'planned' });
    expect(applyPreset(findPreset('site-defaults', []), fresh()).kept).toEqual({});
  });

  it('"Site defaults" leaves the Priority list alone and writes every task’s shipped order out, never a missing entry', () => {
    const before = { ...fresh(), tasks: { telegram: { mode: 'global' }, inspector: { mode: 'custom', chain: [{ provider: 'openai', model: null }], thenGlobal: false } } };
    const { next } = applyPreset(findPreset('site-defaults', []), before);
    expect(next.global).toEqual(before.global);
    expect(Object.keys(next.tasks).sort()).toEqual([...TASK_NAMES].sort());
    // A task with no entry before gets exactly the entry it ships with.
    expect(next.tasks.critique).toEqual(defaultEntryFor(AI_TASKS.critique));
    expect(next.tasks.podcastVoice).toEqual({ mode: 'recommended' });
    // The owner had said "no Priority list behind it" for this one: still none.
    expect(next.tasks.inspector).toEqual(defaultEntryFor(AI_TASKS.inspector));
    // This one followed the Priority list: the list stays behind its shipped order.
    expect(next.tasks.telegram).toEqual({ ...defaultEntryFor(AI_TASKS.telegram), thenGlobal: true });
  });
});

describe('a built-in preset never takes a backup step away', () => {
  // The tasks the change to Claude left with the Priority list behind their own order.
  const OPEN = TASK_NAMES.filter((task) => {
    const def = AI_TASKS[task];
    return def.defaultChain?.length === 2 && !def.only && !def.public;
  });
  const listed = () => ({
    ...fresh(),
    tasks: Object.fromEntries(OPEN.map((task) => [task, { ...defaultEntryFor(AI_TASKS[task]), thenGlobal: true }])),
  });
  const TWO = { keyed: ['anthropic', 'foundry'], enabled: ['anthropic', 'foundry'] };
  const FOUR = { keyed: ['anthropic', 'foundry', 'openai', 'nvidia'], enabled: ['anthropic', 'foundry', 'openai', 'nvidia'] };
  const reach = (task, selection, can) =>
    selectChain({ task, selection, catalog: null, availability: can }).chain.map((step) => step.provider);

  it('starts from fourteen tasks that have the Priority list behind them', () => {
    expect(OPEN).toHaveLength(14);
  });

  describe.each([
    ['two providers eligible', TWO],
    ['four providers eligible', FOUR],
  ])('%s', (_name, can) => {
    it.each(['site-defaults', 'backup-first'])('%s keeps "then the Priority list" on all fourteen, and every provider each could reach', (id) => {
      const current = listed();
      const { next, kept } = applyPreset(findPreset(id, []), current);
      for (const task of OPEN) {
        expect(next.tasks[task].thenGlobal, task).toBe(true);
        expect(reach(task, next, can).sort(), task).toEqual(reach(task, current, can).sort());
      }
      const preview = previewChange({ current, next, kept, catalog: null, availability: can });
      expect(preview.removesFallback).toBe(0);
      expect(preview.tasks.filter((row) => row.removes)).toEqual([]);
    });

    it('"Follow the Priority list" loses no provider either: the list is the whole order', () => {
      const current = listed();
      const { next, kept } = applyPreset(findPreset('priority-list', []), current);
      expect(previewChange({ current, next, kept, catalog: null, availability: can }).removesFallback).toBe(0);
    });

    it('a saved preset that would drop the step is marked on every row, and counted, before anything is stored', () => {
      const current = listed();
      const saved = cleanStoredPreset(presetFromSelection(fresh(), { id: 'p1', name: 'Mine', at: 't', by: 'someone' }));
      const { next } = applyPreset(saved, current);
      const preview = previewChange({ current, next, catalog: null, availability: can });
      expect(preview.removesFallback).toBe(14);
      const lost = can === FOUR ? ['openai', 'nvidia'] : [];
      for (const row of preview.tasks.filter((r) => OPEN.includes(r.task))) {
        // NVIDIA cannot read a picture, so the picture task never had it.
        const providers = row.task === 'altText' ? lost.filter((p) => p !== 'nvidia') : lost;
        expect(row.removes, row.task).toEqual({ providers, list: true });
        expect(row.changed, row.task).toBe(true);
      }
      expect(preview.tasks.find((r) => r.task === 'deepReview').removes).toBeNull();
    });

    it('an undo that would drop the step is marked the same way', () => {
      const [row] = withHistoryRow([], { id: 'h1', at: 't', by: 'someone', change: { kind: 'edit' }, previous: fresh() });
      const preview = previewChange({ current: listed(), next: restoredSelection(row), catalog: null, availability: can });
      expect(preview.removesFallback).toBe(14);
    });
  });

  it('a task that had no Priority list behind it gets none: a preset adds no step either', () => {
    const { next } = applyPreset(findPreset('backup-first', []), fresh());
    for (const task of OPEN) expect(next.tasks[task].thenGlobal, task).toBe(false);
  });

  it('marks a provider lost when a change takes it out of a chain, whatever the list does', () => {
    const current = { ...fresh(), tasks: { telegram: { mode: 'custom', chain: [{ provider: 'openai', model: null }, { provider: 'anthropic', model: null }], thenGlobal: false } } };
    const next = { ...fresh(), tasks: { telegram: { mode: 'custom', chain: [{ provider: 'anthropic', model: null }], thenGlobal: false } } };
    const row = previewChange({ current, next, catalog: null, availability: FOUR }).tasks.find((r) => r.task === 'telegram');
    expect(row.removes).toEqual({ providers: ['openai'], list: false });
  });
});

describe('a preset never changes a "never use" tick', () => {
  const ticked = () => ({
    ...fresh(),
    tasks: {
      forgeDrafting: { mode: 'custom', chain: [{ provider: 'anthropic', model: null }], thenGlobal: true, exclude: ['openai'] },
      telegram: { mode: 'global', exclude: ['foundry'] },
    },
  });

  it.each(BUILT_IN_PRESETS.map((preset) => [preset.id, preset]))('%s', (_id, preset) => {
    const { next } = applyPreset(preset, ticked());
    expect(next.tasks.forgeDrafting.exclude).toEqual(['openai']);
    expect(next.tasks.telegram.exclude).toEqual(['foundry']);
    expect(providersIn('forgeDrafting', next)).not.toContain('openai');
    expect(providersIn('telegram', next)).not.toContain('foundry');
  });

  it('a saved preset carries no ticks of its own', () => {
    const preset = presetFromSelection(ticked(), { id: 'p1', name: 'Mine', at: 't', by: 'someone' });
    expect(JSON.stringify(preset)).not.toContain('exclude');
    const { next } = applyPreset(preset, { ...fresh(), tasks: { telegram: { mode: 'global', exclude: ['openai'] } } });
    expect(next.tasks.telegram).toEqual({ mode: 'global', exclude: ['openai'] });
  });
});

describe('a saved preset', () => {
  it('put back on the document it was made from changes nothing', () => {
    const selection = {
      ...fresh(),
      tasks: {
        inspector: { mode: 'custom', chain: [{ provider: 'openai', model: 'gpt-5-mini' }, { provider: 'anthropic', model: null }], thenGlobal: false },
        telegram: { mode: 'global' },
        coverBrief: { mode: 'recommended' },
      },
    };
    const preset = presetFromSelection(selection, { id: 'p1', name: 'Mine', at: 't', by: 'someone' });
    const { next, kept } = applyPreset(cleanStoredPreset(preset), selection);
    expect(sameChoices(next, selection)).toBe(true);
    expect(kept).toEqual({});
  });

  it('puts back orders, and the shipped order where it had none, over later changes', () => {
    const preset = cleanStoredPreset(presetFromSelection({ ...fresh(), tasks: { telegram: { mode: 'global' } } }, { id: 'p1', name: 'Mine', at: 't', by: 'someone' }));
    const later = { ...fresh(), global: { priority: [{ provider: 'openai', model: null }] }, tasks: { inspector: { mode: 'global' } } };
    const { next } = applyPreset(preset, later);
    expect(next.tasks.telegram).toEqual({ mode: 'global' });
    // "The shipped order" is written out, never left as a missing entry.
    expect(next.tasks.inspector).toEqual(defaultEntryFor(AI_TASKS.inspector));
    expect(Object.keys(next.tasks).sort()).toEqual([...TASK_NAMES].sort());
    expect(next.global).toEqual(fresh().global);
  });

  // Every provider, in an order nobody would choose, for every task, with the
  // Priority list behind it: the worst a stored preset can ask for.
  const hostile = () => ({
    id: 'p-hostile',
    name: 'Everything everywhere',
    global: { priority: ['nvidia', 'gemini', 'openai', 'foundry', 'anthropic', 'elevenlabs'].map((provider) => ({ provider, model: null })) },
    tasks: Object.fromEntries(
      TASK_NAMES.map((task) => [
        task,
        { mode: 'custom', chain: ['nvidia', 'gemini', 'openai', 'foundry', 'anthropic', 'elevenlabs', 'replicate'].map((provider) => ({ provider, model: null })), thenGlobal: true, exclude: ['anthropic'] },
      ])
    ),
  });

  it('that names every provider for every task still resolves inside each task’s own rules', () => {
    const { next } = applyPreset(cleanStoredPreset(hostile()), fresh());
    for (const task of CONNECTED) {
      for (const provider of providersIn(task, next)) expect(allowedFor(task), `${task} via ${provider}`).toContain(provider);
    }
    // The locked tasks are where they were.
    expect(providersIn('brainAssistant', next)).toEqual(['foundry']);
    expect(providersIn('draftWriter', next)).toEqual(['anthropic']);
    expect(providersIn('deepReviewSources', next)).toEqual(['anthropic']);
    expect(providersIn('podcastVoice', next)).toEqual(['elevenlabs']);
    expect(providersIn('pricingExplain', next)).not.toContain('nvidia');
    expect(providersIn('pricingExplain', next)).not.toContain('foundry');
    expect(providersIn('documentNotes', next).every((p) => ['anthropic', 'foundry'].includes(p))).toBe(true);
    // The ticks it tried to bring were not kept, and a media provider never joins the Priority list.
    expect(JSON.stringify(next)).not.toContain('exclude');
    expect(next.global.priority.map((s) => s.provider)).not.toContain('elevenlabs');
  });

  it('is read back clean: a task or a provider the code no longer has is dropped', () => {
    const stored = { ...hostile(), tasks: { gone: { mode: 'global' }, telegram: { mode: 'custom', chain: [{ provider: 'nope' }, { provider: 'openai' }] }, inspector: null } };
    const clean = cleanStoredPreset(stored);
    expect(Object.keys(clean.tasks)).toEqual(['inspector', 'telegram']);
    expect(clean.tasks.telegram).toEqual({ mode: 'custom', chain: [{ provider: 'openai', model: null }], thenGlobal: true });
    expect(clean.tasks.inspector).toBeNull();
    for (const bad of [null, 'x', {}, { id: 'a', name: '', tasks: {} }, { id: 'site-defaults', name: 'Fake', tasks: {} }]) {
      expect(cleanStoredPreset(bad)).toBeNull();
    }
  });

  it('needs a name nobody has, and there is room for twenty', () => {
    expect(nameError('', [])).toMatch(/needs a name/);
    expect(nameError('site defaults', [])).toMatch(/already a preset/);
    expect(nameError('Mine', [{ name: 'mine' }])).toMatch(/already a preset/);
    const full = Array.from({ length: MAX_CUSTOM_PRESETS }, (_, i) => ({ name: `p${i}` }));
    expect(nameError('One more', full)).toMatch(/Delete one first/);
    expect(nameError('Mine', [])).toBeNull();
  });
});

describe('the preview', () => {
  it('gives the order today and the order after for every connected task, from the resolver', () => {
    const current = fresh();
    const { next, kept } = applyPreset(findPreset('backup-first', []), current);
    const preview = previewChange({ current, next, kept, catalog: null, availability });
    expect(preview.tasks.map((row) => row.task)).toEqual(CONNECTED);
    for (const row of preview.tasks) {
      const steps = (selection) =>
        selectChain({ task: row.task, selection, catalog: null, availability }).chain.map(({ provider }) => provider);
      expect(row.before.map((s) => s.provider), row.task).toEqual(steps(current));
      expect(row.after.map((s) => s.provider), row.task).toEqual(steps(next));
    }
    const drafting = preview.tasks.find((row) => row.task === 'forgeDrafting');
    expect(drafting).toMatchObject({
      label: 'Forge drafting',
      group: 'writing',
      changed: true,
      kept: null,
      only: null,
      before: [{ provider: 'anthropic', model: 'claude-sonnet-5-6' }, { provider: 'foundry', model: 'gpt-5-mini' }],
      after: [{ provider: 'foundry', model: 'gpt-5-mini' }, { provider: 'anthropic', model: 'claude-sonnet-5-6' }],
    });
    const review = preview.tasks.find((row) => row.task === 'deepReview');
    expect(review).toMatchObject({ changed: false, kept: { code: 'one-provider' }, only: ['anthropic'] });
    expect(review.before).toEqual(review.after);
    expect(preview.changed).toBe(preview.tasks.filter((row) => row.changed).length);
    expect(preview.priority.changed).toBe(false);
    expect(preview.errors).toEqual([]);
  });

  it('shows a step a lock turns away, with the resolver’s sentence, and leaves the task where it was', () => {
    const current = fresh();
    const next = { ...current, tasks: { draftWriter: { mode: 'custom', chain: [{ provider: 'foundry', model: null }, { provider: 'anthropic', model: null }], thenGlobal: false } } };
    const row = previewChange({ current, next, catalog: null, availability }).tasks.find((r) => r.task === 'draftWriter');
    expect(row.turnedAway).toEqual([{ provider: 'foundry', why: 'not eligible: Draft writer is served by anthropic only' }]);
    expect(row.after.map((s) => s.provider)).toEqual(['anthropic']);
  });

  it('says beforehand when the save would be refused', () => {
    const current = fresh();
    const next = { ...current, tasks: { telegram: { mode: 'custom', chain: [{ provider: 'openai', model: null }], thenGlobal: false } } };
    const preview = previewChange({ current, next, catalog: null, availability: { keyed: ['anthropic'], enabled: ['anthropic'] } });
    expect(preview.errors).toHaveLength(1);
    expect(preview.errors[0]).toMatch(/would have no model/);
  });

  it('shows a changed Priority list', () => {
    const current = fresh();
    const next = { ...current, global: { priority: [{ provider: 'openai', model: null }] } };
    expect(previewChange({ current, next, catalog: null, availability }).priority).toMatchObject({ changed: true, after: [{ provider: 'openai', model: null }] });
  });
});

describe('the history', () => {
  const row = (n, previous = fresh()) => ({ id: `h${n}`, at: `t${n}`, by: 'someone', change: { kind: 'preset', label: 'Backup first' }, previous });

  it('keeps the earlier document at its head, newest first, and no more than twenty', () => {
    let history = [];
    for (let n = 1; n <= MAX_HISTORY + 5; n += 1) history = withHistoryRow(history, row(n));
    expect(history).toHaveLength(MAX_HISTORY);
    expect(history[0].id).toBe(`h${MAX_HISTORY + 5}`);
    expect(history.at(-1).id).toBe('h6');
    expect(history[0]).toMatchObject({ at: `t${MAX_HISTORY + 5}`, by: 'someone', kind: 'preset', label: 'Backup first' });
  });

  it('keeps the choices only, and gives them back exactly', () => {
    const previous = {
      ...fresh(),
      updatedBy: 'someone',
      tasks: { inspector: { mode: 'custom', chain: [{ provider: 'openai', model: 'gpt-5-mini' }], thenGlobal: false, exclude: ['nvidia'] } },
    };
    const [kept] = withHistoryRow([], row(1, previous));
    expect(Object.keys(kept.selection).sort()).toEqual(['global', 'tasks', 'updatedAt', 'updatedBy']);
    const back = restoredSelection(cleanHistoryRow(JSON.parse(JSON.stringify(kept))));
    expect(JSON.stringify(back.global)).toBe(JSON.stringify(previous.global));
    expect(JSON.stringify(back.tasks)).toBe(JSON.stringify(previous.tasks));
  });

  it('records what made the change in a fixed word and a short label', () => {
    expect(cleanChange({ kind: 'group', label: '  Writing \n group ' })).toEqual({ kind: 'group', label: 'Writing group' });
    expect(cleanChange({ kind: 'drop table', label: 'x'.repeat(500) })).toMatchObject({ kind: 'edit' });
    expect(cleanChange({ label: 'x'.repeat(500) }).label.length).toBeLessThanOrEqual(80);
    expect(cleanChange(null)).toEqual({ kind: 'edit', label: '' });
    expect(cleanHistoryRow({ id: 'h', selection: 'no' })).toBeNull();
  });

  it('orderOf leaves the ticks behind', () => {
    expect(orderOf({ mode: 'global', exclude: ['openai'] })).toEqual({ mode: 'global' });
    expect(orderOf({ mode: 'custom', chain: [{ provider: 'openai' }], exclude: ['nvidia'] })).toEqual({ mode: 'custom', chain: [{ provider: 'openai', model: null }], thenGlobal: true });
  });
});
