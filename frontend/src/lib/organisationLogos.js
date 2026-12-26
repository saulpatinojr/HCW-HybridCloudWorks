/**
 * The logo of an organisation that runs a program, by the organisation's name.
 *
 * A program stores the organisation's name as free text (its `provider`), so
 * the table is read by name: capitals and the spaces round a name are
 * ignored, nothing else is. A name that is not here has no logo, and the
 * screen then draws the name's first letter in a grey box
 * (`OrganisationLogo`), so a program the owner adds for any organisation
 * still gets a tile of the same size.
 *
 * Each entry has a file for a light surface and one for a dark surface, the
 * way `providerLogos.js` does, and for the same reason: a black mark is lost
 * on the dark theme. Where the organisation is also one of the site's
 * providers, its entry there is used, so one organisation has one logo.
 *
 * Each SVG in `/icons/organisations/` names its source in a comment at its
 * top. The logos are the organisations' trademarks; they are shown beside
 * the organisation's own name and never recoloured within a theme.
 */
import { PROVIDER_LOGOS } from '@/lib/providerLogos';

const DIR = '/icons/organisations/';

/** The same file on both surfaces. */
const either = (file) => Object.freeze({ light: `${DIR}${file}`, dark: `${DIR}${file}` });

/** One file for a light surface, another for a dark one. */
const pair = (light, dark) => Object.freeze({ light: `${DIR}${light}`, dark: `${DIR}${dark}` });

const BRANDS_DIR = '/icons/brands/';

/** A brand's file in `/icons/brands/`, the same on both surfaces. */
const brand = (file) =>
  Object.freeze({ light: `${BRANDS_DIR}${file}`, dark: `${BRANDS_DIR}${file}` });

/** A brand's near-black mark, with its near-white file for a dark surface. */
const inkBrand = (name) =>
  Object.freeze({ light: `${BRANDS_DIR}${name}.svg`, dark: `${BRANDS_DIR}${name}-on-dark.svg` });

const MICROSOFT = either('microsoft.svg');

/**
 * Keys are names in lower case: an organisation's name, or the name of a
 * product or service the admin portal shows (a cloud, a social network, an
 * AI service). The other spellings a screen may hold (a service's id, a
 * longer name) are in `ALIASES` below.
 */
export const ORGANISATION_LOGOS = Object.freeze({
  microsoft: MICROSOFT,
  aws: PROVIDER_LOGOS.aws,
  github: PROVIDER_LOGOS.github,
  docker: PROVIDER_LOGOS.docker,
  hashicorp: pair('hashicorp.svg', 'hashicorp-on-dark.svg'),
  coder: pair('coder.svg', 'coder-on-dark.svg'),
  gitkraken: either('gitkraken.svg'),
  // The brand's own wordmark, the same two files the public pages show.
  'broadcom (vmware)': PROVIDER_LOGOS.vmware,
  vmware: PROVIDER_LOGOS.vmware,
  // The site's other providers, from the files the public pages already use.
  azure: PROVIDER_LOGOS.azure,
  gcp: PROVIDER_LOGOS.gcp,
  terraform: PROVIDER_LOGOS.terraform,
  ansible: PROVIDER_LOGOS.ansible,
  finops: PROVIDER_LOGOS.finops,
  // AI services.
  anthropic: brand('claude.svg'),
  gemini: brand('gemini.svg'),
  nvidia: brand('nvidia.svg'),
  elevenlabs: inkBrand('elevenlabs'),
  replicate: inkBrand('replicate'),
  notebooklm: inkBrand('notebooklm'),
  // Services the site connects to.
  google: brand('google.svg'),
  telegram: brand('telegram.svg'),
  resend: inkBrand('resend'),
  cloudflare: brand('cloudflare.svg'),
  tailscale: inkBrand('tailscale'),
  hostinger: brand('hostinger.svg'),
  credly: brand('credly.svg'),
  sessionize: brand('sessionize.svg'),
  qlty: inkBrand('qlty'),
  'github copilot': inkBrand('github-copilot'),
  portainer: brand('portainer.svg'),
  obsidian: brand('obsidian.svg'),
  brave: brand('brave.svg'),
  caddy: brand('caddy.svg'),
  'draw.io': brand('drawio.svg'),
  openai: inkBrand('openai'),
  perplexity: brand('perplexity.svg'),
  firecrawl: brand('firecrawl.svg'),
  aikido: brand('aikido.svg'),
  publer: brand('publer.svg'),
  linkie: inkBrand('linkie'),
  podbean: brand('podbean.svg'),
  streamyard: brand('streamyard.svg'),
  plaud: brand('plaud.svg'),
  'community-days': brand('community-days.svg'),
  // Social networks.
  linkedin: brand('linkedin.svg'),
  youtube: brand('youtube.svg'),
  facebook: brand('facebook.svg'),
  instagram: brand('instagram.svg'),
  threads: inkBrand('threads'),
  x: inkBrand('x'),
  wordpress: brand('wordpress.svg'),
  pinterest: brand('pinterest.svg'),
  tiktok: inkBrand('tiktok'),
  mastodon: brand('mastodon.svg'),
  bluesky: brand('bluesky.svg'),
  // Certification issuers.
  cncf: inkBrand('cncf'),
  comptia: brand('comptia.svg'),
  cisco: brand('cisco.svg'),
});

/**
 * Other spellings of a name above: the id a service or an AI provider has
 * in the admin's own lists, and the longer names some screens store. Each
 * points at a key of `ORGANISATION_LOGOS`, so a brand has one logo and one
 * colour however a screen spells it.
 */
export const ALIASES = Object.freeze({
  'amazon web services': 'aws',
  'aws-skill-builder': 'aws',
  'aws-knowledge-mcp': 'aws',
  'microsoft azure': 'azure',
  foundry: 'azure',
  'microsoft foundry': 'azure',
  'azure-speech': 'azure',
  'azure ai speech': 'azure',
  'microsoft-learn': 'microsoft',
  'microsoftdocs-mcp': 'microsoft',
  'microsoft entra id': 'microsoft',
  'google cloud': 'gcp',
  'google gemini': 'gemini',
  'gemini (google ai)': 'gemini',
  'google-developer': 'google',
  claude: 'anthropic',
  'claude (anthropic)': 'anthropic',
  'claude (anthropic api)': 'anthropic',
  'claude-subscription': 'anthropic',
  'github-copilot': 'github copilot',
  'nvidia api': 'nvidia',
  'replicate-mcp': 'replicate',
  'hostinger-mcp': 'hostinger',
  'drawio-mcp': 'draw.io',
  'copilot-review': 'github copilot',
  twitter: 'x',
  broadcom: 'broadcom (vmware)',
  'finops foundation': 'finops',
});

/**
 * Each organisation's own colour, for a light surface and for a dark one.
 *
 * It is drawn as an edge, a soft wash and a ring round the logo tile
 * (`organisationAccent`), never as text and never as a state. A colour
 * that is near black on a light surface is near white on a dark one, the
 * way the organisation's mark is. Where a value came from:
 *   - microsoft: the blue square of the icon microsoft.com serves.
 *   - docker, hashicorp, coder, gitkraken: the fill of that logo's file.
 *   - github, broadcom, vmware: Simple Icons 16.41.0's colour for the brand.
 *   - aws, finops: a colour of the logo file the site already ships.
 *   - azure: the blue the admin's service badge already uses for it.
 *   - every other name: Simple Icons 16.41.0's colour for the brand, which
 *     is also the fill of its file in `/icons/brands/`. A mark that is
 *     black there is drawn in the portal's own near black and near white.
 *
 * A LIGHT BRAND COLOUR IS DARKENED ON THE LIGHT THEME (owner request
 * 2026-12-24). A colour that was under 3 to 1 against the light page (an
 * orange, a light blue) made an edge that was hard to see, so its light
 * value is the same hue taken darker until it reaches 3 to 1; the dark
 * theme keeps the brand's own value. The logo itself is a picture file and
 * is never recoloured.
 */
const NEAR_WHITE = '#FAFAFA';
/** The near black a single-colour mark is drawn in on a light surface. */
const INK = '#18181B';
const tone = (light, dark = light) => Object.freeze({ light, dark });

export const ORGANISATION_COLOURS = Object.freeze({
  microsoft: tone('#0098DD', '#00A4EF'),
  aws: tone('#D17D00', '#FF9900'),
  github: tone('#181717', NEAR_WHITE),
  docker: tone('#1D63ED'),
  hashicorp: tone('#000000', NEAR_WHITE),
  coder: tone('#090B0B', NEAR_WHITE),
  gitkraken: tone('#179287'),
  'broadcom (vmware)': tone('#E31837'),
  vmware: tone('#607078', '#A9B4BA'),
  azure: tone('#0078D4'),
  gcp: tone('#4285F4'),
  terraform: tone('#844FBA'),
  ansible: tone('#EE0000'),
  finops: tone('#21A388', '#28C3A2'),
  anthropic: tone('#D97555', '#D97757'),
  gemini: tone('#8E75B2'),
  nvidia: tone('#669F00', '#76B900'),
  elevenlabs: tone(INK, NEAR_WHITE),
  replicate: tone(INK, NEAR_WHITE),
  notebooklm: tone(INK, NEAR_WHITE),
  google: tone('#4285F4'),
  telegram: tone('#1B99D8', '#26A5E4'),
  resend: tone(INK, NEAR_WHITE),
  cloudflare: tone('#E66F0C', '#F38020'),
  tailscale: tone(INK, NEAR_WHITE),
  hostinger: tone('#673DE6'),
  credly: tone('#F06500', '#FF6B00'),
  sessionize: tone('#18A387', '#1AB394'),
  qlty: tone(INK, NEAR_WHITE),
  'github copilot': tone(INK, NEAR_WHITE),
  portainer: tone('#059BCF', '#13BEF9'),
  obsidian: tone('#7C3AED'),
  brave: tone('#FB542B'),
  caddy: tone('#1F88C0'),
  'draw.io': tone('#D77904', '#F08705'),
  openai: tone(INK, NEAR_WHITE),
  perplexity: tone('#20808D'),
  firecrawl: tone('#FF4D00'),
  aikido: tone('#6551F3'),
  publer: tone('#00A19B', '#00CEC7'),
  linkie: tone('#289CBC', '#30BCE2'),
  podbean: tone('#6F9C32', '#8CC63F'),
  streamyard: tone('#005FFF'),
  plaud: tone(INK, NEAR_WHITE),
  'community-days': tone('#F1297E'),
  linkedin: tone('#0A66C2'),
  youtube: tone('#FF0000'),
  facebook: tone('#0866FF'),
  instagram: tone('#FF0069'),
  threads: tone(INK, NEAR_WHITE),
  x: tone(INK, NEAR_WHITE),
  wordpress: tone('#21759B'),
  pinterest: tone('#BD081C'),
  tiktok: tone(INK, NEAR_WHITE),
  mastodon: tone('#6364FF'),
  bluesky: tone('#1185FE'),
  cncf: tone(INK, NEAR_WHITE),
  comptia: tone('#C8202F'),
  cisco: tone('#1A9BD0', '#1BA0D7'),
});

/** An organisation's name as the tables are keyed; '' for what is not a name. */
const keyOf = (name) => {
  const key = typeof name === 'string' ? name.trim().toLowerCase() : '';
  return Object.hasOwn(ALIASES, key) ? ALIASES[key] : key;
};

/**
 * @param {unknown} name an organisation's name as a program stores it
 * @returns {{light: string, dark: string}|null} its colour, or null when the name has none
 */
export function organisationColour(name) {
  const key = keyOf(name);
  return Object.hasOwn(ORGANISATION_COLOURS, key) ? ORGANISATION_COLOURS[key] : null;
}

/**
 * What an element needs to be drawn in an organisation's colour: the class
 * the style sheet keys on (`org-row` for a table row, `org-card` for a card,
 * `org-tile` for the logo tile) and the two colours as CSS variables, which
 * the style sheet picks between by theme. An organisation with no colour
 * gets neither, so it stays grey.
 *
 * @param {unknown} name the organisation's name
 * @param {'org-row'|'org-card'|'org-tile'} className what is being drawn
 * @returns {{className: string, style: object|undefined}}
 */
export function organisationAccent(name, className) {
  const colour = organisationColour(name);
  if (!colour) return { className: '', style: undefined };
  return {
    className,
    style: { '--org-accent': colour.light, '--org-accent-dark': colour.dark },
  };
}

/**
 * @param {unknown} name an organisation's name as a program stores it
 * @returns {{light: string, dark: string}|null} its logo, or null when the name has none
 */
export function organisationLogo(name) {
  const key = keyOf(name);
  return Object.hasOwn(ORGANISATION_LOGOS, key) ? ORGANISATION_LOGOS[key] : null;
}

/** The letter drawn when an organisation has no logo; '' when it has no name. */
export function organisationInitial(name) {
  if (typeof name !== 'string') return '';
  const first = [...name.trim()][0] || '';
  return first.toUpperCase();
}
