/**
 * logos.js — the logos the site puts on a pack's pictures: the article's
 * provider and the site's own. A pack only says whether it needs the ones for
 * a light or a dark ground, and where they go; the files are the website's
 * (frontend/public/icons/), placed whole.
 */
import { readFileSync } from 'node:fs';

const PNG = 'image/png';
const SVG = 'image/svg+xml';
/** A logo file, its own size, and the box its ink fills (left, top, right, bottom). */
const logo = (file, width, height, ink, type = SVG) => Object.freeze({ file, width, height, ink: Object.freeze(ink), type });
const both = (one) => Object.freeze({ light: one, dark: one });

const LOGOS = Object.freeze({
  azure: both(logo('azure.svg', 96, 96, [4, 6.5, 92, 89.5])),
  aws: Object.freeze({ light: logo('aws-on-light.svg', 109, 64, [0, 0, 108.8, 64]), dark: logo('aws.png', 1265, 760, [6, 4, 1259, 754], PNG) }),
  gcp: both(logo('gcp.png', 1067, 859, [0, 0, 1067, 859], PNG)),
  github: Object.freeze({
    light: logo('GitHub_Invertocat_Black_Clearspace.svg', 64, 64, [4, 4, 60, 59.1]),
    dark: logo('GitHub_Invertocat_White_Clearspace.svg', 64, 64, [4, 4, 60, 59.1]),
  }),
  terraform: both(logo('terraform.svg', 24, 24, [1.44, 0, 22.56, 24])),
  docker: both(logo('docker.svg', 24, 24, [0, 3.38, 24, 20.62])),
  finops: both(logo('finops-mark.svg', 46.52, 46.52, [2.21, 0, 44.31, 46.52])),
  ansible: Object.freeze({ light: logo('ansible.svg', 64, 64, [0, 0, 64, 64]), dark: logo('ansible-on-dark.svg', 24, 24, [0, 0, 24, 24]) }),
  vmware: Object.freeze({ light: logo('vmware.svg', 24, 5, [0, 0.6, 24, 4.4]), dark: logo('vmware-on-dark.svg', 24, 5, [0, 0.6, 24, 4.4]) }),
});

/** The providers a picture can be for; `none` is an article without one. */
export const PROVIDERS = Object.freeze([...Object.keys(LOGOS), 'none']);
export const knownProvider = (provider) => (Object.hasOwn(LOGOS, provider || '') ? provider : 'none');

/** The logo files. Named here one by one so that the check on the CI filters (scripts/ci-filters.test.mjs) can see which files this module reads. */
const ICON_FILES = [
  'azure.svg', 'aws-on-light.svg', 'aws.png', 'gcp.png', 'GitHub_Invertocat_Black_Clearspace.svg', 'GitHub_Invertocat_White_Clearspace.svg', 'terraform.svg',
  'docker.svg', 'finops-mark.svg', 'ansible.svg', 'ansible-on-dark.svg', 'vmware.svg', 'vmware-on-dark.svg',
];

let icons = null;
/** Every logo file as base64, read the first time a picture is drawn and then kept. */
function readIcons() {
  const read = {};
  for (const file of ICON_FILES) read[file] = readFileSync(new URL(`../../cover-style/assets/icons/${file}`, import.meta.url)).toString('base64');
  return read;
}

let siteArtwork = null;
/** The site's own logo file, read once. */
function siteLogoFile() {
  siteArtwork ??= readFileSync(new URL('../../cover-style/assets/logo-wide-on-dark.svg', import.meta.url), 'utf8').trim();
  return siteArtwork;
}

/** The provider's logo, its ink filling the box. */
export function providerLogo(provider, ground, { x, y, width, height }) {
  const { file, width: wide, height: high, ink: [left, top, right, bottom], type } = LOGOS[provider][ground];
  icons ??= readIcons();
  const picture = `data:${type};base64,${icons[file]}`;
  return `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${left} ${top} ${right - left} ${bottom - top}"><image width="${wide}" height="${high}" xlink:href="${picture}"/></svg>`;
}

/** The site's own logo, `width` wide, for a dark ground, or in the one color `ink`. */
export function siteLogo({ x, y, width }, ink = '') {
  const whole = siteLogoFile();
  const drawing = ink ? whole.replace(/fill="[^"]*"/g, `fill="${ink}"`) : whole;
  return drawing.replace('<svg ', `<svg x="${x}" y="${y}" width="${width}" height="${(width * 64) / 432.8}" `);
}
