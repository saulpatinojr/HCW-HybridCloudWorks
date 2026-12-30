/**
 * Which provider and model would answer an AI task right now, for the small
 * line a feature shows beside its AI button (ModelIndicator.jsx).
 *
 * ONE READ, SHARED. Every indicator on every admin page reads the same
 * answer: `GET cms/ai-routing/effective`, the resolver's own choice for
 * every task (the route the AI Engine's Tasks tab already shows, editor
 * role). It is asked for once and kept for a minute, so a page with five AI
 * buttons sends one request, and a render sends none.
 *
 * IT FAILS QUIET. A reader below the editor role, a server that is down or
 * one that answers something else gets `null`, and the indicator then draws
 * nothing: the feature works exactly as it did before this line existed.
 * The failure is kept for the same minute, so it is not asked again on
 * every render either.
 *
 * ADMIN ONLY. This file and the component live under components/admin; a
 * public page never names a provider or a model
 * (frontend/src/public-copy.test.js).
 */
import { getJSON } from '@/lib/api';
import { MEDIA_PROVIDER_LABELS } from '@/components/admin/ai-engine/providerLabels';

const KEEP_MS = 60_000;

/** How the chat providers are named beside a feature: the short name, not the card's full title. */
const PROVIDER_NAMES = Object.freeze({
  anthropic: 'Claude',
  foundry: 'Microsoft Foundry',
  openai: 'OpenAI',
  nvidia: 'NVIDIA',
  gemini: 'Gemini',
  ...MEDIA_PROVIDER_LABELS,
});

export const providerName = (id) => PROVIDER_NAMES[id] || id;

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** The answer, or null for anything that is not one. Never throws. */
async function read() {
  try {
    const answer = await getJSON('cms/ai-routing/effective');
    return isObject(answer?.tasks) ? answer : null;
  } catch {
    return null;
  }
}

let held = null;

/**
 * The resolver's answer for every task, or null. Asked for at most once a
 * minute however many callers there are.
 *
 * @param {number} [now]
 * @returns {Promise<object|null>}
 */
export function readTaskModels(now = Date.now()) {
  if (!held || now - held.at >= KEEP_MS) held = { at: now, answer: read() };
  return held.answer;
}

/** Drop what is kept, so the next caller asks again (a test, or after the AI choices were saved). */
export function forgetTaskModels() {
  held = null;
}

/** The provider the task's own setting asks for first, leaving out the ones the owner ticked off. */
function askedFirst(resolved, effective) {
  const entry = resolved.entry || {};
  const off = Array.isArray(entry.exclude) ? entry.exclude : [];
  const asked = {
    custom: () => (entry.chain || []).map((step) => step.provider),
    recommended: () => [resolved.recommended?.provider],
    global: () => (effective.priority || []).map((row) => row.provider),
  };
  const order = (asked[entry.mode] || asked.global)();
  return order.find((provider) => provider && !off.includes(provider)) || null;
}

/**
 * What to say about one task, or null when there is nothing to say (no
 * answer, a task the answer does not have, or one that is not connected).
 *
 * `standing` is `locked` when the task is held to one provider in code,
 * `first` when the provider is the one the task's setting asks for first,
 * `backup` when that one cannot answer and a later one will, and `none`
 * when no provider can answer.
 *
 * @param {object|null} effective  what readTaskModels resolved to
 * @param {string} task
 */
export function taskModelOf(effective, task) {
  const resolved =
    isObject(effective?.tasks) && Object.hasOwn(effective.tasks, task)
      ? effective.tasks[task]
      : null;
  if (!isObject(resolved) || resolved.planned) return null;
  const first = Array.isArray(resolved.chain) ? resolved.chain[0] : null;
  if (!first) return { standing: 'none', provider: null, model: null };
  const model = first.model || (resolved.media ? first.modalityModel : null) || null;
  const lockedToOne = Array.isArray(resolved.only) && resolved.only.length === 1;
  const wanted = askedFirst(resolved, effective);
  let standing = 'first';
  if (lockedToOne) standing = 'locked';
  else if (wanted && wanted !== first.provider) standing = 'backup';
  return { standing, provider: first.provider, model };
}

const STANDING_WORDS = {
  first: 'the first choice',
  locked: 'the only provider for this, by a lock',
  backup: 'the backup, because the first choice cannot answer right now',
};

/** The line the indicator shows. */
export function taskModelWords(found) {
  if (!found) return '';
  if (found.standing === 'none') return 'No AI provider can answer this right now.';
  const model = found.model || 'its default model';
  return `Answers now: ${providerName(found.provider)}, ${model} (${STANDING_WORDS[found.standing]}).`;
}
