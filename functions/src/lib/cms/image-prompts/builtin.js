/**
 * The one image prompt set every site has without creating it: "HCW cover",
 * the house style (lib/cover-style/style.js). It reads like any stored set.
 * Once the owner saves it, the stored fields win over the shipped ones, field
 * by field; deleting the stored copy brings the shipped one back. It cannot be
 * renamed or archived, because it is what a cover is made from when no other
 * set applies.
 *
 * A style pack the owner installed (lib/style-packs/) gives a set too. That one
 * is read as it is: it is changed by adding a new version of the pack.
 */
import { BUILTIN_COVER_PROMPT, BUILTIN_COVER_SET, HCW_COVER_SET } from '../../cover-style/style.js';
import { readPackSet } from '../../style-packs/library.js';

export const isBuiltinSet = (name) => name === HCW_COVER_SET;

const withBuiltinFields = (stored) => ({
  ...BUILTIN_COVER_SET,
  ...stored,
  layout: BUILTIN_COVER_SET.layout,
  builtIn: true,
});

/** A set by name: the stored one, the built-in one, a style pack's, or null. */
export async function readPromptSet(store, name) {
  const stored = await store.readDoc('image_prompt_sets', name, name);
  if (isBuiltinSet(name)) return withBuiltinFields(stored);
  return stored || readPackSet(store, name);
}

/** A prompt of a set: the stored one, or the built-in set's own, or null. */
export async function readSetPrompt(store, setName, promptName) {
  const stored = await store.readDoc('image_prompt_sets_prompts', promptName, setName);
  if (stored) return stored;
  return isBuiltinSet(setName) && promptName === BUILTIN_COVER_PROMPT.name ? BUILTIN_COVER_PROMPT : null;
}

/** The library's sets with the built-in one among them, stored or not. */
export function withBuiltinSet(sets) {
  const stored = sets.find((set) => isBuiltinSet(set.id));
  return [...sets.filter((set) => set !== stored), withBuiltinFields(stored)];
}

/** The library's prompts, with the built-in set's own when it is not stored. */
export function withBuiltinPrompt(prompts) {
  const has = prompts.some(({ setName, name }) => isBuiltinSet(setName) && name === BUILTIN_COVER_PROMPT.name);
  return has ? prompts : [...prompts, BUILTIN_COVER_PROMPT];
}
