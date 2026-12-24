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

/** Keys are organisation names in lower case. */
export const ORGANISATION_LOGOS = Object.freeze({
  microsoft: either('microsoft.svg'),
  aws: PROVIDER_LOGOS.aws,
  github: PROVIDER_LOGOS.github,
  docker: PROVIDER_LOGOS.docker,
  hashicorp: pair('hashicorp.svg', 'hashicorp-on-dark.svg'),
  coder: pair('coder.svg', 'coder-on-dark.svg'),
  gitkraken: either('gitkraken.svg'),
  'broadcom (vmware)': PROVIDER_LOGOS.vmware,
  vmware: PROVIDER_LOGOS.vmware,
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
 *   - aws: the orange of the logo file the site already ships.
 */
const NEAR_WHITE = '#FAFAFA';
const tone = (light, dark = light) => Object.freeze({ light, dark });

export const ORGANISATION_COLOURS = Object.freeze({
  microsoft: tone('#00A4EF'),
  aws: tone('#FF9900'),
  github: tone('#181717', NEAR_WHITE),
  docker: tone('#1D63ED'),
  hashicorp: tone('#000000', NEAR_WHITE),
  coder: tone('#090B0B', NEAR_WHITE),
  gitkraken: tone('#179287'),
  'broadcom (vmware)': tone('#E31837'),
  vmware: tone('#607078'),
});

/** An organisation's name as the tables are keyed; '' for what is not a name. */
const keyOf = (name) => (typeof name === 'string' ? name.trim().toLowerCase() : '');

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
