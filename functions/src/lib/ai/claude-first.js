/**
 * claude-first.js — the one-time change of the saved AI settings to Claude
 * (owner decision 2026-12-26). migrate-selection.js applies it; this file is
 * the rule itself, and has no input or output of its own.
 *
 * WHY IT IS NEEDED. The saved document (`admin_settings/ai-routing`) overrides
 * the defaults in the code, and it says Foundry or Gemini first. New defaults
 * alone would have changed nothing on the live site.
 *
 * WHAT IT DOES, once per document:
 *   - Gemini leaves the Priority list and every chain. It was there as the old
 *     default; the owner can add it again, and a marked document keeps it.
 *   - The Priority list starts with Claude, then Foundry; the others keep
 *     their order behind them.
 *   - Every task whose own order starts with Claude (tasks.js `defaultChain`)
 *     gets that order. A provider the owner had added stays behind it as a
 *     further backup, and a model the owner had picked for Claude or Foundry
 *     stays picked.
 *   - A Claude model that is one of the old shipped defaults becomes its
 *     successor.
 *
 * WHAT IT NEVER TOUCHES: `exclude` lists, the providers' on/off switches and
 * the feature switches (they live in other documents), and the tasks locked to
 * Microsoft Foundry.
 *
 * WHY IT RUNS ONCE. The document gets a mark (`claudeFirst`). Until the first
 * save the change is worked out again on every read, always with the same
 * result; the first save stores the result with the mark, and a marked
 * document is never changed again, so what the owner sets later stays. The
 * live page does not know the mark, so the save route writes it
 * (`savedSelection` below), whatever the page sent.
 *
 * WHY `updatedAt` MOVES BY A MILLISECOND. A page opened before the deploy
 * still holds the old settings. Its next save must be refused as out of date,
 * or it would write the old order back and mark it as done. The save route
 * compares `updatedAt`, so the changed document has to carry another one.
 */
import { AI_TASKS, TASK_NAMES, defaultEntryFor } from './tasks.js';
import { CHOSEN_ONLY_PROVIDERS, providerCarries } from './provider-order.js';
import { CLAUDE_FIRST_MARK, isClaudeFirst, normalizeSelection } from './selection-normalize.js';

/** The Claude models this site shipped as defaults before the change, and what replaces each. */
export const OLD_CLAUDE_DEFAULTS = Object.freeze({
  'claude-sonnet-4-6': 'claude-sonnet-5-6',
  'claude-haiku-4-5': 'claude-haiku-5-5',
  'claude-haiku-4-5-20251001': 'claude-haiku-5-5',
});

/** Document notes had Claude first already, so an order the owner saved for it is a choice, not an old default. */
export const KEEPS_A_SAVED_ORDER = Object.freeze(['documentNotes']);

const leadsWithClaude = (task) => AI_TASKS[task]?.defaultChain?.[0]?.provider === 'anthropic';

/** The tasks the change gives a new order. */
export const CLAUDE_FIRST_TASKS = Object.freeze(TASK_NAMES.filter(leadsWithClaude));

const upToDate = ({ provider, model }) => ({
  provider,
  model: (provider === 'anthropic' && OLD_CLAUDE_DEFAULTS[model]) || model || null,
});

/** The list with the two leaders first; everyone else keeps their place behind them. */
function priorityWithClaudeFirst(priority) {
  const steps = priority.filter(({ provider }) => !CHOSEN_ONLY_PROVIDERS.includes(provider)).map(upToDate);
  const leaders = ['anthropic', 'foundry'].map(
    (id) => steps.find(({ provider }) => provider === id) || { provider: id, model: null }
  );
  return [...leaders, ...steps.filter(({ provider }) => !leaders.some((l) => l.provider === provider))];
}

/** May this step stay in the task's chain: not an old default, what it can do, and the task's own lock. */
const mayServe = (def) => ({ provider }) =>
  !CHOSEN_ONLY_PROVIDERS.includes(provider) &&
  providerCarries(provider, def.needs) && (!def.only || def.only.includes(provider));

const withExclude = (entry, saved) => (saved?.exclude?.length ? { ...entry, exclude: saved.exclude } : entry);

/** The task's new order, with what the owner had saved for it kept behind or inside it. */
function claudeEntry(task, saved) {
  const def = AI_TASKS[task];
  const savedChain = (saved?.chain || []).map(upToDate);
  const lead = defaultEntryFor(def).chain.map((step) => ({
    provider: step.provider,
    model: savedChain.find(({ provider }) => provider === step.provider)?.model || step.model,
  }));
  // A task with a lock, or one visitors use, has nothing behind its own order.
  const closed = Boolean(def.only) || def.public;
  const extra = closed
    ? []
    : savedChain.filter((step) => mayServe(def)(step) && !lead.some(({ provider }) => provider === step.provider));
  return withExclude(
    { mode: 'custom', chain: [...lead, ...extra], thenGlobal: closed ? false : saved?.thenGlobal !== false },
    saved
  );
}

/**
 * Any other saved entry: chain steps that can no longer serve the task go. A
 * chain left empty by that would block every later save ("this task would
 * have no model"), so the task then returns to its default.
 */
function tidiedEntry(task, saved) {
  if (saved.mode !== 'custom') return saved;
  const def = AI_TASKS[task];
  const chain = saved.chain.map(upToDate).filter(mayServe(def));
  if (chain.length) return { ...saved, chain };
  return withExclude(defaultEntryFor(def), saved);
}

function changedTasks(tasks) {
  const out = Object.fromEntries(Object.entries(tasks).map(([task, saved]) => [task, tidiedEntry(task, saved)]));
  for (const task of CLAUDE_FIRST_TASKS) {
    if (tasks[task]?.mode === 'custom' && KEEPS_A_SAVED_ORDER.includes(task)) continue;
    out[task] = claudeEntry(task, tasks[task]);
  }
  return out;
}

/** One millisecond later than the saved time; the day of the change when there is none to read. */
function nextStamp(updatedAt) {
  const at = Date.parse(updatedAt ?? '');
  return new Date(Number.isFinite(at) ? at + 1 : Date.parse(CLAUDE_FIRST_MARK)).toISOString();
}

/**
 * The document with the change applied, or the document itself when it
 * already carries the mark.
 *
 * @param {object} document - a version 2 document, as it is stored
 */
export function applyClaudeFirst(document) {
  if (isClaudeFirst(document)) return document;
  const selection = normalizeSelection(document);
  return {
    ...selection,
    global: { priority: priorityWithClaudeFirst(selection.global.priority) },
    tasks: changedTasks(selection.tasks),
    updatedAt: nextStamp(selection.updatedAt),
    claudeFirst: CLAUDE_FIRST_MARK,
  };
}

/**
 * What a save stores: the page's document with the mark on it. The page leaves
 * a task out when the owner sets it to follow the Priority list, but a task
 * with an order of its own would read that gap as "use your own order". So a
 * task the page was shown and did not send back is written down as `global`.
 *
 * @param {object} next - the normalised document the page sent
 * @param {object} current - the document the page was shown
 */
export function savedSelection(next, current) {
  const dropped = CLAUDE_FIRST_TASKS.filter((task) => current.tasks[task] && !next.tasks[task]);
  return {
    ...next,
    tasks: { ...next.tasks, ...Object.fromEntries(dropped.map((task) => [task, { mode: 'global' }])) },
    claudeFirst: CLAUDE_FIRST_MARK,
  };
}
