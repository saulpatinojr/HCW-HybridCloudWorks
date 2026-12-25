/**
 * Every provider's logo, once for a light surface and once for a dark one.
 *
 * ONE TABLE, BECAUSE THERE WERE TWO. The home page's provider strip carried
 * `logo`/`logoDark` in `providerGuide.js`, and the home page's design cards had
 * a `getProviderLogoSrc` of their own. Only GitHub had a dark variant in
 * either, and the cards asked for `/icons/providers/terraform.png`, which has
 * never existed. `providerLogos.test.js` now checks every file here is on disk.
 *
 * WHY SOME PROVIDERS NEED TWO (2026-09-28):
 *   - aws.png is the AWS logo reversed, white lettering over an orange smile.
 *     On the light theme only the smile showed. aws-on-light.svg is the one-
 *     colour logo AWS draws in its own header on white. AWS's trademark
 *     guidelines forbid recolouring the logo, so this is AWS's rendering, not
 *     ours.
 *   - ansible.svg is a near-black disc with a white A, and on the dark theme
 *     the disc disappears into the page. ansible-on-dark.svg is the reversed
 *     mark: a white disc with the A cut out.
 *   - GitHub's Invertocat comes in black and white from GitHub's own kit.
 *   - VMware's own logo is a wordmark (the word in its lettering), in grey.
 *     vmware-on-dark.svg is the same mark in a lighter grey. The admin portal
 *     shows the same two files. Until 2026-12-25 the public pages showed
 *     the site's own drawing of a cloud.
 *   - FinOps and Terraform (2026-12-25): finops-mark.png is the cube cut out
 *     of the FinOps Foundation's own logo file (FinOps.png beside it), and
 *     terraform.svg is the current mark in its purple. Until then the pages
 *     showed the site's own drawing of the cube and the pre-2021 Terraform
 *     mark in its old colour.
 * Each SVG names its source in a comment at its top.
 *
 * THE THEME IS CHOSEN BY CSS, NOT BY REACT. See `ProviderLogo`: both variants
 * are in the markup and `.dark` on <html> hides one. Choosing in React put the
 * pre-renderer's theme into the static HTML, where hydration keeps it.
 */

const DIR = '/icons/providers/';

/** The same file on both surfaces. */
const either = (file) => Object.freeze({ light: `${DIR}${file}`, dark: `${DIR}${file}` });

export const PROVIDER_LOGOS = Object.freeze({
  azure: either('azure.png'),
  aws: Object.freeze({ light: `${DIR}aws-on-light.svg`, dark: `${DIR}aws.png` }),
  gcp: either('gcp.png'),
  vmware: Object.freeze({ light: `${DIR}vmware.svg`, dark: `${DIR}vmware-on-dark.svg` }),
  github: Object.freeze({
    light: `${DIR}GitHub_Invertocat_Black_Clearspace.svg`,
    dark: `${DIR}GitHub_Invertocat_White_Clearspace.svg`,
  }),
  finops: either('finops-mark.png'),
  terraform: either('terraform.svg'),
  docker: either('docker.svg'),
  ansible: Object.freeze({ light: `${DIR}ansible.svg`, dark: `${DIR}ansible-on-dark.svg` }),
});

/**
 * Providers whose logo is a wordmark: about five times as wide as it is
 * tall. A screen that sizes logos by height gives these a smaller height,
 * so the word is no wider than the logos beside it.
 */
export const WORDMARK_PROVIDERS = Object.freeze(new Set(['vmware']));
