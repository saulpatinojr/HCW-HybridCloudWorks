/**
 * values.js — every fixed value of the two styles, in one place.
 *
 * Folio: one flat colour a picture, white shapes in thick black line, wide
 * heavy type, and Bob. Neo-flat: the navy cover the owner approved on
 * 2026-12-27, with emerald to blue objects and one golden part. The names are
 * the owner's (2026-12-28). docs/content/cover-style.md shows both.
 *
 * kit.test.js holds these values. Changing one changes every new picture, so
 * change the test in the same pull request, with the owner's yes.
 */

export const STYLES = Object.freeze({ folio: 'Folio', neo: 'Neo-flat' });

/** The pictures of one article, in pixels. */
export const SIZES = Object.freeze({
  cover: Object.freeze({ width: 1200, height: 630 }),
  square: Object.freeze({ width: 1080, height: 1080 }),
  mini: Object.freeze({ width: 960, height: 720 }),
  grid: Object.freeze({ width: 1200, height: 900 }),
});

/** The empty edge of a cover, and how far objects lean, in degrees. */
export const MARGIN = 72;
export const TILT = -7;

/** Folio's one colour for each provider; `none` is an article without one. */
export const FOLIO_FIELDS = Object.freeze({
  azure: '#5cc8ff',
  aws: '#ff9d2e',
  gcp: '#ff7a66',
  github: '#1c1c1c',
  terraform: '#7a3ff2',
  docker: '#2456e6',
  finops: '#61e3d8',
  ansible: '#c8202f',
  vmware: '#b7e541',
  none: '#ffd624',
});

export const NEO_COLORS = Object.freeze({
  navy: '#072947',
  navyEnd: '#00589c',
  panel: '#0b3a63',
  azure: '#00a8ff',
  sky: '#29bdff',
  green: '#00c98a',
  greenInk: '#052e22',
  objectFrom: '#00bf8f',
  objectTo: '#0a7bff',
  gold: '#ffc958',
  goldLine: '#7a5410',
  amber: '#ffac03',
  red: '#ff4940',
  redText: '#ff6a60',
  redLabel: '#ff877d',
  deep: '#061f37',
  white: '#ffffff',
});

const PNG = 'image/png';
const SVG = 'image/svg+xml';
/** A logo file, its own size, and the box its ink fills (left, top, right, bottom). */
const logo = (file, width, height, ink, type = SVG) => Object.freeze({ file, width, height, ink: Object.freeze(ink), type });

/**
 * The provider logos: `light` for Folio's white tile, `dark` for Neo-flat's
 * navy. They are the website's files (frontend/public/icons/providers/),
 * placed whole and never recoloured; Azure's is Microsoft's own SVG.
 */
const AZURE = logo('azure.svg', 96, 96, [4, 6.5, 92, 89.5]);
const GCP = logo('gcp.png', 1067, 859, [0, 0, 1067, 859], PNG);
const TERRAFORM = logo('terraform.svg', 24, 24, [1.44, 0, 22.56, 24]);
const DOCKER = logo('docker.svg', 24, 24, [0, 3.38, 24, 20.62]);
const FINOPS = logo('finops-mark.svg', 46.52, 46.52, [2.21, 0, 44.31, 46.52]);
export const LOGOS = Object.freeze({
  azure: { light: AZURE, dark: AZURE },
  aws: { light: logo('aws-on-light.svg', 109, 64, [0, 0, 108.8, 64]), dark: logo('aws.png', 1265, 760, [6, 4, 1259, 754], PNG) },
  gcp: { light: GCP, dark: GCP },
  github: {
    light: logo('GitHub_Invertocat_Black_Clearspace.svg', 64, 64, [4, 4, 60, 59.1]),
    dark: logo('GitHub_Invertocat_White_Clearspace.svg', 64, 64, [4, 4, 60, 59.1]),
  },
  terraform: { light: TERRAFORM, dark: TERRAFORM },
  docker: { light: DOCKER, dark: DOCKER },
  finops: { light: FINOPS, dark: FINOPS },
  ansible: { light: logo('ansible.svg', 64, 64, [0, 0, 64, 64]), dark: logo('ansible-on-dark.svg', 24, 24, [0, 0, 24, 24]) },
  vmware: { light: logo('vmware.svg', 24, 5, [0, 0.6, 24, 4.4]), dark: logo('vmware-on-dark.svg', 24, 5, [0, 0.6, 24, 4.4]) },
});

/**
 * Neo-flat's words follow the provider where the licence lets the server
 * carry the font (style.js has the reasons). Folio has one font for all.
 */
const boldAndRegular = (file) => ({ title: `${file}/bold`, tag: `${file}/bold`, label: `${file}/bold`, body: `${file}/regular` });
const NEO_FONTS = Object.freeze({
  azure: { ...boldAndRegular('azure'), label: 'azure/semibold' },
  gcp: boldAndRegular('gcp'),
  github: boldAndRegular('github'),
  none: { title: 'house/800', tag: 'house/700', label: 'house/600', body: 'house/500' },
});
export const neoFonts = (provider) => (Object.hasOwn(NEO_FONTS, provider || '') ? NEO_FONTS[provider] : NEO_FONTS.none);
export const FOLIO_FONTS = Object.freeze({ title: 'folio/title', tag: 'folio/label', label: 'folio/label', body: 'folio/body' });

/** The provider slug the kit knows, or `none`. */
export const knownProvider = (provider) => (Object.hasOwn(LOGOS, provider || '') ? provider : 'none');
