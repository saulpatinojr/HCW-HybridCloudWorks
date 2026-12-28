/**
 * style.js — the two house styles as image prompt sets, the shape
 * Admin → Image Prompts edits.
 *
 * "Folio" and "Neo-flat" are the owner's names (2026-12-28). Every site has
 * both without anyone creating them, and Folio is what an article's pictures
 * are made in when no other set is assigned. Unlike any other set they have
 * no prompt for an image model: the pictures are drawn by code from a library
 * (kit/), and the text in the set tells the text model that fills in the form
 * how to choose (brief.js). docs/content/cover-style.md explains it.
 */
import { STYLES } from './kit/values.js';

/** The mark on a set that says its pictures are drawn by the kit, and in which style. */
const LAYOUTS = Object.freeze({
  folio: STYLES.folio,
  'neo-flat': STYLES.neo,
  // What Neo-flat was called until 2026-12-28, for a set saved or copied before then.
  'hcw-cover': STYLES.neo,
});

/** The one prompt inside each built-in set. */
export const HOUSE_PROMPT = 'House style';

const houseSet = (name, layout, fields) =>
  Object.freeze({ id: name, name, layout, builtIn: true, version: 1, history: Object.freeze([]), aspectRatio: '', tags: Object.freeze(['cover', 'house style']), ...fields });

const CHOOSING =
  'Choose the one object that behaves the way the idea behaves, with a little dry humor. Do not take the first object that shares a word with the title. Give every mini picture an object of its own.';

export const FOLIO_SET = houseSet(STYLES.folio, 'folio', {
  purpose: 'The default for articles: a cover, a square version and mini pictures, drawn by the site from its own library. No image model, so no image charge.',
  theme: "One flat color for each provider, white shapes in thick black line, wide heavy type, and Bob the robot.",
  primaryPrompt: CHOOSING,
  styleRules: 'One color in an article, with black and white. One object in a picture. Three words or fewer in a mini picture. Bob appears sometimes, never in every picture.',
  negativePrompt: 'vendor logos on an object or a shirt, numbers that are not in the article',
});

export const NEO_FLAT_SET = houseSet(STYLES.neo, 'neo-flat', {
  purpose: 'For security, architecture and client-facing articles: the same pictures as Folio, from the same library, in the navy style.',
  theme: 'Deep navy, emerald to electric blue, one golden detail, dry humor.',
  primaryPrompt: CHOOSING,
  styleRules: 'One object in a picture. Three words or fewer in a mini picture. Bob belongs to Folio and does not appear here.',
  negativePrompt: 'vendor logos on an object, numbers that are not in the article',
});

/** Every set the site has without anyone creating it. The first one is the default. */
export const BUILTIN_SETS = Object.freeze([FOLIO_SET, NEO_FLAT_SET]);

export const housePromptOf = (setName) =>
  Object.freeze({ id: HOUSE_PROMPT, name: HOUSE_PROMPT, setName, additionalParameters: '', slotTemplates: Object.freeze({}), builtIn: true });

/** The kit style this set's pictures are drawn in, or '' for a set an image model draws. */
export const styleOf = (set) => (Object.hasOwn(LAYOUTS, set?.layout || '') ? LAYOUTS[set.layout] : '');
