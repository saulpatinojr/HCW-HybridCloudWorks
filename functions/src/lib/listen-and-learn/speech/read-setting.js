/** read-setting.js — how the speech modules read an app setting. */

/**
 * A Key Vault reference that failed to resolve arrives as the literal
 * `@Microsoft.KeyVault(...)` string. That is not a key — the same rule the AI
 * router applies in `readKey`, repeated here because this directory does not
 * import it.
 */
export function readSetting(env, name) {
  const value = String(env?.[name] || '').trim();
  if (!value || value.startsWith('@Microsoft.KeyVault(')) return '';
  return value;
}

/**
 * Product → the providers that used to read it and no longer do. A stored
 * setting that still names one is treated as not set (index.js, header).
 */
export const RETIRED_SPEECH_PROVIDERS = Object.freeze({
  listenAndLearn: Object.freeze(['gemini', 'azure']),
  podcast: Object.freeze([]),
});

const choiceOf = (value) =>
  String(value || '')
    .trim()
    .toLowerCase();

/** A chosen or pinned provider name, lower-cased; '' for none and for a retired one. */
export function currentChoice(value, product) {
  const name = choiceOf(value);
  return RETIRED_SPEECH_PROVIDERS[product].includes(name) ? '' : name;
}

/** A pin as reported: the `value` in force, or the retired name that is `ignored`. */
export function pinnedChoice(value, product) {
  const pinned = currentChoice(value, product);
  return { value: pinned || null, ignored: pinned ? null : choiceOf(value) || null };
}
