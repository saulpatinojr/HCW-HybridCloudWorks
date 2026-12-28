/**
 * The image prompt sets every site has without creating them: the two house
 * styles, Folio and Neo-flat (lib/cover-style/style.js). They read like any
 * stored set. Once the owner saves one, the stored fields win over the shipped
 * ones, field by field; deleting the stored copy brings the shipped one back.
 * They cannot be renamed or archived, because Folio is what pictures are made
 * in when no other set applies, and an article may name either.
 */
import { BUILTIN_SETS, HOUSE_PROMPT, housePromptOf } from '../../cover-style/style.js';

const shippedSet = (name) => BUILTIN_SETS.find((set) => set.name === name) || null;

export const isBuiltinSet = (name) => Boolean(shippedSet(name));

const withShippedFields = (shipped, stored) => ({ ...shipped, ...stored, layout: shipped.layout, builtIn: true });

/** A set by name: the stored one, or the built-in one, or null. */
export async function readPromptSet(store, name) {
  const stored = await store.readDoc('image_prompt_sets', name, name);
  const shipped = shippedSet(name);
  return shipped ? withShippedFields(shipped, stored) : stored;
}

/** A prompt of a set: the stored one, or a built-in set's own, or null. */
export async function readSetPrompt(store, setName, promptName) {
  const stored = await store.readDoc('image_prompt_sets_prompts', promptName, setName);
  if (stored) return stored;
  return isBuiltinSet(setName) && promptName === HOUSE_PROMPT ? housePromptOf(setName) : null;
}

/** The library's sets with the built-in ones among them, stored or not. */
export function withBuiltinSets(sets) {
  const others = sets.filter((set) => !isBuiltinSet(set.id));
  return [...others, ...BUILTIN_SETS.map((shipped) => withShippedFields(shipped, sets.find((set) => set.id === shipped.id)))];
}

/** The library's prompts, with each built-in set's own when it is not stored. */
export function withBuiltinPrompts(prompts) {
  const missing = BUILTIN_SETS.filter((set) => !prompts.some(({ setName, name }) => setName === set.name && name === HOUSE_PROMPT));
  return [...prompts, ...missing.map((set) => housePromptOf(set.name))];
}
