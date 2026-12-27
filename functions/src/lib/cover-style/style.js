/**
 * style.js — the HCW cover style, written down once.
 *
 * The owner picked this look on 2026-12-27 from a cover drawn by hand:
 * "one everyday object tells the story". The left half carries a short tag,
 * the title with its last line in colour, one plain sentence and the site
 * name. The right half carries one object that stands for the article's idea,
 * with a stamp and a small meter when the article has a real result or real
 * limits to show. docs/content/cover-style.md explains it to a reader.
 *
 * Who does what: a text model chooses the object and the words (brief.js), an
 * image model draws the object and nothing else, and code draws every word,
 * the stamp, the meter and the site name (layout.js). An image model
 * misspells words and cannot copy the site's lettering, so it is never asked
 * to.
 */

export const COVER_WIDTH = 1200;
export const COVER_HEIGHT = 630;

export const COLORS = Object.freeze({
  navy: '#072947',
  azureDeep: '#00589c',
  azure: '#00a8ff',
  sky: '#29bdff',
  green: '#00c98a',
  greenInk: '#052e22',
  amber: '#ffac03',
  red: '#ff4940',
  redText: '#ff6a60',
  redLabel: '#ff877d',
  stampFill: '#061f37',
  white: '#ffffff',
});

/** Everything on the picture leans this way, in degrees. */
export const TILT = -7;

/**
 * The room the object gets, in the right half. It is scaled to fill as much
 * of it as its own shape allows, and is less tall when a meter sits under it.
 * It ends left of the provider's logo (ICON_BOX), so the two never touch.
 */
export const ART_ZONES = Object.freeze({
  meter: Object.freeze({ centerX: 832, centerY: 250, width: 440, height: 330 }),
  plain: Object.freeze({ centerX: 832, centerY: 310, width: 440, height: 450 }),
});

/** The site's own look: Figtree, and no icon beside the site's logo. */
const HOUSE_FONTS = Object.freeze({ title: 'house/800', tag: 'house/700', label: 'house/600', body: 'house/500' });
const boldAndRegular = (file) =>
  Object.freeze({ title: `${file}/bold`, tag: `${file}/bold`, label: `${file}/bold`, body: `${file}/regular` });

/**
 * What an article's provider changes: the font of the words, and the
 * provider's own logo in the top right corner. Keys are the provider slugs of
 * cms/image-prompts/pages.js. The fonts follow the site's provider themes
 * (frontend/src/index.css) where the licence lets the server carry them:
 *   - Azure's theme is Segoe UI, which may not be passed on. Selawik is the
 *     free font Microsoft made to Segoe UI's measurements.
 *   - AWS's is Amazon Ember, whose maker does not allow changes, so its
 *     covers keep Figtree.
 *   - The other themes have no font of the provider's own.
 * The logo files are the website's (frontend/public/icons/providers/), the
 * ones for a dark background; a test holds the two copies equal. Azure's is
 * the one exception: the website has it as a picture, and the owner asked for
 * the drawing, so it is Microsoft's own SVG, from docs/public/product-icons/
 * in its public repository microsoft/agent-academy.
 */
const PROVIDER_LOOKS = Object.freeze({
  azure: { fonts: Object.freeze({ ...boldAndRegular('azure'), label: 'azure/semibold' }), icon: 'azure.svg' },
  aws: { fonts: HOUSE_FONTS, icon: 'aws.png' },
  gcp: { fonts: boldAndRegular('gcp'), icon: 'gcp.png' },
  github: { fonts: boldAndRegular('github'), icon: 'GitHub_Invertocat_White_Clearspace.svg' },
  docker: { fonts: HOUSE_FONTS, icon: 'docker.svg' },
  finops: { fonts: HOUSE_FONTS, icon: 'finops-mark.svg' },
  terraform: { fonts: HOUSE_FONTS, icon: 'terraform.svg' },
  ansible: { fonts: HOUSE_FONTS, icon: 'ansible-on-dark.svg' },
  // A name in one flat line: at the width of the others it would be 10 pixels high.
  vmware: { fonts: HOUSE_FONTS, icon: 'vmware-on-dark.svg', iconWidth: 96 },
});

/** The fonts and icon for a provider slug; the site's own look for none or an unknown one. */
export const lookFor = (provider) =>
  Object.hasOwn(PROVIDER_LOOKS, provider || '') ? PROVIDER_LOOKS[provider] : { fonts: HOUSE_FONTS, icon: '' };

/**
 * The box in the top right corner the provider's logo is fitted into, against
 * its top and right edges: 72 pixels from both, the margin of the words on the
 * left. The logo is a little see-through, so it stays behind the object.
 */
export const ICON_BOX = Object.freeze({ right: 1128, top: 72, width: 64, height: 58, opacity: 0.9 });

/** The name of the built-in set, and of its one prompt. */
export const HCW_COVER_SET = 'HCW cover';
export const HCW_COVER_PROMPT = 'Everyday object';

/** The mark on a set that says its hero is composed in this style. */
export const HCW_COVER_LAYOUT = 'hcw-cover';

/**
 * The style as an image prompt set, the shape Admin → Image Prompts edits.
 * Every site has it without anyone creating it: it is what a cover is made
 * from when no other set is assigned. Saving it there stores the owner's own
 * wording over this one; deleting it there brings this one back.
 */
export const BUILTIN_COVER_SET = Object.freeze({
  id: HCW_COVER_SET,
  name: HCW_COVER_SET,
  layout: HCW_COVER_LAYOUT,
  builtIn: true,
  version: 1,
  history: Object.freeze([]),
  purpose:
    'The house cover: one everyday object that stands for the idea of the article. The title, tag, stamp, meter and site name are added by the site afterwards.',
  theme: 'Deep navy, emerald to electric blue, one golden detail, dry humor.',
  primaryPrompt:
    'Flat vector editorial illustration of one single everyday object, drawn large in the middle of the picture and tilted 7 degrees to the left. The object is emerald green (#00bf8f) shading to electric blue (#0a7bff), with one golden (#ffc958) detail and white line details. It stands for the idea of a technical article, with a little dry humor.',
  styleRules:
    'The background is one plain, flat, deep navy (#072947) that reaches every edge, with nothing else on it. One soft offset shadow under the object. Crisp edges, saturated colors, simple shapes, generous empty space on all four sides. Every surface that would carry writing is left blank.',
  negativePrompt:
    'words, letters, numbers, labels, signs, people, hands, faces, robots, vendor logos, brand marks, a second object, scenery, photo texture, 3D render, gradients or patterns in the background, borders, frames',
  aspectRatio: '1:1',
  tags: Object.freeze(['cover', 'house style']),
});

/** The one prompt inside the built-in set. */
export const BUILTIN_COVER_PROMPT = Object.freeze({
  id: HCW_COVER_PROMPT,
  name: HCW_COVER_PROMPT,
  setName: HCW_COVER_SET,
  additionalParameters: '',
  slotTemplates: Object.freeze({}),
  builtIn: true,
});

/** Does this set's hero get the composed cover? */
export const isHcwCoverSet = (set) => set?.layout === HCW_COVER_LAYOUT;
