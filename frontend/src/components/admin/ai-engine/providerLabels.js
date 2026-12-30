// How a provider is named on the AI engine page. Re-exported by
// selectionModel.js, where the rest of the page's rules live.

/**
 * The media providers' names (ADR 0034 slice 5, #860). They have no
 * provider document (a stored key is what makes one work), so none carries a
 * name for them; these are provider names, not model ids, which never appear in UI code.
 */
export const MEDIA_PROVIDER_LABELS = Object.freeze({
  elevenlabs: 'ElevenLabs',
  plaud: 'Plaud',
  replicate: 'Replicate',
});

/** A provider's display name: the card's, else a media provider's, else the id. */
export function providerLabel(id, providers = []) {
  return providers.find((p) => p.id === id)?.name || MEDIA_PROVIDER_LABELS[id] || id;
}

/**
 * The chat providers' short names, for a line that has no provider cards to
 * read a name from (the model line beside a feature's AI button).
 */
export const CHAT_PROVIDER_LABELS = Object.freeze({
  anthropic: 'Claude',
  foundry: 'Microsoft Foundry',
  openai: 'OpenAI',
  nvidia: 'NVIDIA',
  gemini: 'Gemini',
});

/** A provider's short name with no cards at hand: a chat provider's, a media provider's, else the id. */
export const providerShortName = (id) =>
  CHAT_PROVIDER_LABELS[id] || MEDIA_PROVIDER_LABELS[id] || id;

/** A chain in words: "Claude (model), then Microsoft Foundry". "No provider" for an empty one. */
export function chainInWords(steps, providers = []) {
  if (!steps?.length) return 'No provider';
  return steps
    .map(
      ({ provider, model }) => `${providerLabel(provider, providers)}${model ? ` (${model})` : ''}`
    )
    .join(', then ');
}

/**
 * True when the Priority list is behind a task's order: always for a task
 * that follows the list or the recommendation, and for a chain of its own
 * when its "then the Priority list" is on.
 */
export const followsList = (entry) => entry?.mode !== 'custom' || entry.thenGlobal !== false;
