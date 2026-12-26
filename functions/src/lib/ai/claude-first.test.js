/**
 * The one-time change of the saved AI settings to Claude (claude-first.js):
 * what it does to a saved document, that it runs once, and that what the
 * owner had shut stays shut.
 */
import { describe, it, expect } from 'vitest';
import { CLAUDE_FIRST_TASKS, applyClaudeFirst, savedSelection } from './claude-first.js';
import { migrateSelection } from './migrate-selection.js';
import { normalizeSelection } from './selection.js';
import { selectChain } from './select.js';
import { AI_TASKS } from './tasks.js';

const step = (provider, model = null) => ({ provider, model });
const SONNET = step('anthropic', 'claude-sonnet-5-6');
const HAIKU = step('anthropic', 'claude-haiku-5-5');
const MINI = step('foundry', 'gpt-5-mini');

/** A document as the live page saved it: Foundry first, Gemini in it, no mark. */
const saved = (extra = {}) => ({
  id: 'ai-routing',
  version: 2,
  global: { priority: [step('foundry'), step('nvidia'), step('gemini'), step('openai'), step('anthropic', 'claude-sonnet-4-6')] },
  tasks: {
    forgeDrafting: { mode: 'custom', chain: [step('foundry')], thenGlobal: true },
    critique: { mode: 'custom', chain: [step('gemini', 'gemini-3.6-flash'), step('openai', 'gpt-4o')], thenGlobal: false, exclude: ['nvidia'] },
    telegram: { mode: 'global', exclude: ['foundry'] },
    pricingExplain: { mode: 'global', exclude: ['nvidia', 'foundry'] },
  },
  updatedAt: '2026-12-20T10:00:00.000Z',
  updatedBy: 'owner',
  ...extra,
});
const read = (doc) => migrateSelection({ routing: normalizeSelection(doc) });

describe('the change', () => {
  it('puts Claude first and Foundry second, drops Gemini, and keeps the others in their order', () => {
    expect(read(saved()).global.priority).toEqual([SONNET, step('foundry'), step('nvidia'), step('openai')]);
  });

  it('gives every Claude-led task its order, and keeps an extra provider behind it', () => {
    const { tasks } = read(saved());
    expect(tasks.forgeDrafting).toEqual({ mode: 'custom', chain: [SONNET, MINI], thenGlobal: true });
    expect(tasks.critique).toEqual({
      mode: 'custom',
      chain: [SONNET, MINI, step('openai', 'gpt-4o')],
      thenGlobal: false,
      exclude: ['nvidia'],
    });
    for (const task of CLAUDE_FIRST_TASKS) expect(tasks[task].chain[0].provider, task).toBe('anthropic');
    expect(JSON.stringify(tasks)).not.toContain('gemini');
  });

  it('keeps every exclusion, and an excluded provider stays unused', () => {
    const selection = read(saved());
    expect(selection.tasks.telegram.exclude).toEqual(['foundry']);
    expect(selection.tasks.pricingExplain.exclude).toEqual(['nvidia', 'foundry']);
    const everyone = ['anthropic', 'foundry', 'openai', 'nvidia', 'gemini'];
    const { chain } = selectChain({
      task: 'telegram',
      selection,
      catalog: null,
      availability: { keyed: everyone, enabled: everyone },
    });
    expect(chain.map((c) => c.provider)).toEqual(['anthropic', 'nvidia', 'openai']);
  });

  it('a provider switched off on its card stays off: Claude off means Foundry serves', () => {
    const { chain } = selectChain({
      task: 'forgeDrafting',
      selection: read(saved()),
      catalog: null,
      availability: { keyed: ['anthropic', 'foundry'], enabled: ['foundry'] },
    });
    expect(chain.map((c) => c.provider)).toEqual(['foundry']);
  });

  it('keeps a model the owner picked and moves only the old shipped ones', () => {
    const { tasks } = read(
      saved({
        tasks: {
          inspector: { mode: 'custom', chain: [step('anthropic', 'claude-opus-4-6'), step('foundry', 'gpt-5-nano')], thenGlobal: true },
          telegram: { mode: 'custom', chain: [step('anthropic', 'claude-haiku-4-5-20251001')], thenGlobal: true },
          documentNotes: { mode: 'custom', chain: [step('foundry', 'gpt-5-mini'), step('anthropic', 'claude-haiku-4-5')], thenGlobal: false },
        },
      })
    );
    expect(tasks.inspector.chain).toEqual([step('anthropic', 'claude-opus-4-6'), step('foundry', 'gpt-5-nano')]);
    expect(tasks.telegram.chain[0]).toEqual(HAIKU);
    // Its saved order was chosen when Claude already led by default, so it stays.
    expect(tasks.documentNotes.chain).toEqual([MINI, HAIKU]);
  });

  it('never touches a task locked to Foundry', () => {
    const tasks = {
      brainAssistant: { mode: 'custom', chain: [step('foundry', 'gpt-5-nano')], thenGlobal: false },
      draftWriter: { mode: 'recommended' },
    };
    const after = read(saved({ tasks })).tasks;
    expect(after.brainAssistant).toEqual(tasks.brainAssistant);
    expect(after.draftWriter).toEqual(tasks.draftWriter);
    expect(after.documentScan).toBeUndefined();
    for (const task of ['brainAssistant', 'draftWriter', 'documentScan']) expect(CLAUDE_FIRST_TASKS).not.toContain(task);
  });

  it('a locked or public task has nothing behind its own order', () => {
    const { tasks } = read(saved({ tasks: { landingZoneExplain: { mode: 'custom', chain: [step('nvidia')], thenGlobal: true } } }));
    for (const task of CLAUDE_FIRST_TASKS.filter((id) => AI_TASKS[id].only || AI_TASKS[id].public)) {
      expect(tasks[task].thenGlobal, task).toBe(false);
      expect(tasks[task].chain, task).toEqual([...AI_TASKS[task].defaultChain].map((s) => ({ ...s })));
    }
  });

  it('works on a site that never saved anything, and on a version 1 document', () => {
    for (const selection of [migrateSelection({}), migrateSelection({ routing: { routes: { telegram: { provider: 'gemini' } } } })]) {
      expect(selection.global.priority.map((s) => s.provider).slice(0, 2)).toEqual(['anthropic', 'foundry']);
      expect(selection.tasks.telegram.chain).toEqual([HAIKU, MINI]);
      expect(JSON.stringify(selection)).not.toContain('gemini');
    }
  });
});

describe('it runs once', () => {
  it('gives the same answer on every read until the first save', () => {
    expect(read(saved())).toEqual(read(saved()));
  });

  it('a marked document is never changed again: the owner may put Foundry first', () => {
    const later = normalizeSelection({
      ...saved(),
      claudeFirst: '2026-12-26',
      tasks: { forgeDrafting: { mode: 'custom', chain: [MINI, SONNET], thenGlobal: false } },
    });
    expect(applyClaudeFirst(later)).toBe(later);
    expect(read(later)).toEqual(later);
  });

  it('moves updatedAt by a millisecond, so a page opened before the deploy is refused', () => {
    expect(read(saved()).updatedAt).toBe('2026-12-20T10:00:00.001Z');
    expect(read(saved({ updatedAt: null })).updatedAt).toBe('2026-12-26T00:00:00.000Z');
    expect(read(saved({ updatedAt: 'not a date' })).updatedAt).toBe('2026-12-26T00:00:00.000Z');
  });

  it('keeps Gemini once the owner has added it after the change', () => {
    const chosen = {
      ...migrateSelection({}),
      global: { priority: [{ provider: 'anthropic', model: null }, { provider: 'gemini', model: null }] },
    };
    expect(applyClaudeFirst(chosen)).toBe(chosen);
    expect(migrateSelection({ routing: chosen }).global.priority.map((step) => step.provider)).toEqual(['anthropic', 'gemini']);
  });

  it('a save carries the mark although the page does not know it, and is then left alone', () => {
    const shown = read(saved());
    // What the live page sends: the fields it knows, and no entry for a task set to Global.
    const sent = normalizeSelection({
      version: 2,
      global: shown.global,
      tasks: { critique: { mode: 'custom', chain: [MINI, SONNET], thenGlobal: true } },
    });
    const stored = savedSelection(sent, shown);
    expect(stored.claudeFirst).toBe('2026-12-26');
    const next = read(stored);
    expect(next.tasks.critique.chain).toEqual([MINI, SONNET]);
    // A task the owner set to follow the Priority list keeps doing that.
    expect(next.tasks.forgeDrafting).toEqual({ mode: 'global' });
    // And again, from the second document on.
    expect(savedSelection(normalizeSelection({ ...sent, tasks: next.tasks }), next).tasks).toEqual(next.tasks);
  });
});
