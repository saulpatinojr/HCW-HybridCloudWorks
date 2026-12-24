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
 * @param {unknown} name an organisation's name as a program stores it
 * @returns {{light: string, dark: string}|null} its logo, or null when the name has none
 */
export function organisationLogo(name) {
  if (typeof name !== 'string') return null;
  const key = name.trim().toLowerCase();
  return Object.hasOwn(ORGANISATION_LOGOS, key) ? ORGANISATION_LOGOS[key] : null;
}

/** The letter drawn when an organisation has no logo; '' when it has no name. */
export function organisationInitial(name) {
  if (typeof name !== 'string') return '';
  const first = [...name.trim()][0] || '';
  return first.toUpperCase();
}
