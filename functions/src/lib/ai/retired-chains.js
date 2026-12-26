/**
 * retired-chains.js — stored choices of a provider that a task no longer
 * uses (ADR 0055: Gemini for Listen & Learn speech and for recording
 * transcripts). migrate-selection.js leaves them behind on every read.
 */
import { AI_TASKS } from './tasks.js';

const TASKS_WITH_RETIRED_CHAINS = ['listenAndLearnSpeech', 'recordingTranscript'];

/** Whether a stored entry is a custom chain that names only providers its task refuses. */
function isRetired(task, entry) {
  if (entry?.mode !== 'custom' || !entry.chain?.length) return false;
  return entry.chain.every((step) => !AI_TASKS[task].only.includes(step.provider));
}

/**
 * The document without a custom chain that names only providers a task no
 * longer uses (ADR 0055: Gemini for Listen & Learn speech and for recording
 * transcripts). Such an entry can serve nothing, and it would make every save
 * on the Tasks tab fail, so the task goes back to its default. The same
 * object comes back when there is none.
 */
export function withoutRetiredChains(selection) {
  const retired = TASKS_WITH_RETIRED_CHAINS.filter((task) => isRetired(task, selection?.tasks?.[task]));
  if (!retired.length) return selection;
  const kept = Object.entries(selection.tasks).filter(([task]) => !retired.includes(task));
  return { ...selection, tasks: Object.fromEntries(kept) };
}

/**
 * Whether a stored speech model still chooses something: it differs from the
 * recommendation, and is not a Gemini voice for a task ElevenLabs now reads.
 */
export const isOwnVoiceModel = (recommended, model) =>
  Boolean(model && recommended) &&
  model !== recommended.model &&
  !(recommended.provider === 'elevenlabs' && /^gemini-/i.test(model));
